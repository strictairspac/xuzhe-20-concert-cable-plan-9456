import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { buildTicket, diagnose } from '../domain/diagnosis'
import { readState, writeState } from './storage'
import { createSnapshot } from './snapshots'
import { validateFields } from './validation'
import type { Item, Parameters, Role, State, Ticket } from './types'

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], tickets: [], role: 'operator' }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run = createSnapshot(items, parameters, scenario)
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
    openTicket(runId: string, note: string) {
      if (current.role === 'reader') return '访客仅可查看已有排障单。'
      const run = current.runs.find(row => row.id === runId)
      const handoff = current.handoffs.find(row => row.runId === runId)
      if (!run || !handoff) return '只能按已签发的交接开排障单。'
      if (current.tickets.some(ticket => ticket.runId === runId)) return '这份交接已经开过排障单。'
      const ticket = buildTicket(run, handoff, current.items, note.trim())
      return commit({ ...current, tickets: [ticket, ...current.tickets] })
    },
    verifyLine(ticketId: string, lineId: string, edgeIds: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有排障单。'
      const ticket = current.tickets.find(row => row.id === ticketId)
      if (!ticket) return '排障单不存在。'
      if (ticket.closed) return '排障单已结案，不能再核实走线。'
      const edges = edgeIds.map(id => ticket.slots.find(slot => slot.id === id)).filter(Boolean) as Ticket['slots']
      const lines = ticket.lines.map(line => line.id === lineId ? { ...line, edges, verified: true } : line)
      return commit({ ...current, tickets: current.tickets.map(row => row.id === ticketId ? { ...ticket, lines } : row) })
    },
    measure(ticketId: string, lineId: string, result: '通' | '断') {
      if (current.role === 'reader') return '访客仅可查看已有排障单。'
      const ticket = current.tickets.find(row => row.id === ticketId)
      if (!ticket) return '排障单不存在。'
      if (ticket.closed) return '排障单已结案，不能再录测量。'
      if (!ticket.lines.some(line => line.id === lineId)) return '这条线路不在排障单里。'
      const held = ticket.measures.find(measure => measure.lineId === lineId && !measure.retracted)
      if (held && held.result === result) return '该线路已有相同的有效通断记录。'
      const measures = [...ticket.measures, { id: crypto.randomUUID(), lineId, result, at: new Date().toISOString(), retracted: false }]
      return commit({ ...current, tickets: current.tickets.map(row => row.id === ticketId ? { ...ticket, measures } : row) })
    },
    retractMeasure(ticketId: string, measureId: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后撤回误报。'
      const ticket = current.tickets.find(row => row.id === ticketId)
      if (!ticket) return '排障单不存在。'
      if (ticket.closed) return '排障单已结案，不能再撤回记录。'
      if (!ticket.measures.some(measure => measure.id === measureId && !measure.retracted)) return '这条测量记录不存在或已撤回。'
      const measures = ticket.measures.map(measure => measure.id === measureId ? { ...measure, retracted: true } : measure)
      return commit({ ...current, tickets: current.tickets.map(row => row.id === ticketId ? { ...ticket, measures } : row) })
    },
    closeTicket(ticketId: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后结案。'
      const ticket = current.tickets.find(row => row.id === ticketId)
      if (!ticket) return '排障单不存在。'
      if (ticket.closed) return '排障单已结案。'
      const diagnosis = diagnose(ticket)
      if (diagnosis.unverifiedDowns.length) return '还有断线走线未认清，先核实再结案。'
      if (!diagnosis.consistent) return '有效通断记录相互矛盾，请撤回误报后重判。'
      if (diagnosis.candidates.length !== 1) return '最少坏槽组合不唯一，继续测量或留待查。'
      const slots = diagnosis.candidates[0].map(id => ticket.slots.find(slot => slot.id === id)).filter(Boolean) as Ticket['slots']
      const closed = { at: new Date().toISOString(), slots }
      return commit({ ...current, tickets: current.tickets.map(row => row.id === ticketId ? { ...ticket, closed } : row) })
    },
  }
}

export const workspace = createWorkspace()
