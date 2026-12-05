import type { Handoff, Item, Measure, Snapshot, Ticket, TicketLine } from '../core/types'

const MAX_CANDIDATES = 24
const MAX_SLOTS = 20

export type Diagnosis = {
  effective: Map<string, '通' | '断'>
  downs: TicketLine[]
  ups: TicketLine[]
  unverifiedDowns: TicketLine[]
  conflicts: { line: TicketLine; held: Measure; incoming: Measure[] }[]
  candidates: string[][]
  consistent: boolean
  suggestion?: { lineId: string; name: string; duan: number; tong: number }
  indistinguishable: boolean
  closable: boolean
}

export function buildTicket(run: Snapshot, handoff: Handoff, items: Item[], note: string): Ticket {
  const inputIds = run.inputs.map(text => text.split(' · ').pop() ?? '')
  const slots = items
    .filter(item => inputIds.includes(item.id) && item.values.type === '线槽')
    .map(item => ({ id: item.id, label: item.name }))
  const lines: TicketLine[] = run.result.findings.map(finding => {
    const source = items.find(item => item.id === finding.id)
    const labels = finding.tone === 'good' ? finding.detail.split(' → ') : []
    const edges = labels.map(label => {
      const matches = slots.filter(slot => slot.label === label)
      return matches.length === 1 ? matches[0] : undefined
    })
    const verified = finding.tone === 'good' && labels.length > 0 && edges.every(Boolean)
    return {
      id: finding.id,
      name: finding.title,
      from: String(source?.values.from ?? ''),
      to: String(source?.values.to ?? ''),
      edges: edges.filter(Boolean) as TicketLine['edges'],
      verified,
    }
  })
  return {
    id: crypto.randomUUID(),
    runId: run.id,
    scenario: run.scenario,
    at: new Date().toISOString(),
    note,
    signedAt: handoff.at,
    handoffNote: handoff.note,
    slots, lines, measures: [],
  }
}

export function effectiveReading(line: TicketLine, measures: Measure[]): '通' | '断' | undefined {
  if (!line.verified) return undefined
  return measures.find(measure => measure.lineId === line.id && !measure.retracted)?.result
}

function* combinations(pool: string[], size: number, start = 0, prefix: string[] = []): Generator<string[]> {
  if (prefix.length === size) { yield prefix; return }
  for (let index = start; index <= pool.length - (size - prefix.length); index++) {
    yield* combinations(pool, size, index + 1, [...prefix, pool[index]])
  }
}

export function minimalBadSets(downPaths: string[][], upPaths: string[][]): string[][] {
  const blocked = new Set(upPaths.flat())
  const allowed = [...new Set(downPaths.flat())].filter(id => !blocked.has(id))
  if (allowed.length > MAX_SLOTS) return []
  for (let size = 0; size <= allowed.length; size++) {
    const found: string[][] = []
    for (const combo of combinations(allowed, size)) {
      if (downPaths.every(path => combo.some(id => path.includes(id)))) {
        found.push(combo)
        if (found.length >= MAX_CANDIDATES) break
      }
    }
    if (found.length) return found
  }
  return []
}

export function diagnose(ticket: Ticket): Diagnosis {
  const effective = new Map<string, '通' | '断'>()
  const conflicts: Diagnosis['conflicts'] = []
  for (const line of ticket.lines) {
    const records = ticket.measures.filter(measure => measure.lineId === line.id)
    const held = records.find(measure => !measure.retracted)
    if (!held) continue
    const incoming = records.filter(measure => !measure.retracted && measure.id !== held.id && measure.result !== held.result)
    if (incoming.length) conflicts.push({ line, held, incoming })
    if (!line.verified) continue
    effective.set(line.id, held.result)
  }
  const downs = ticket.lines.filter(line => effective.get(line.id) === '断')
  const ups = ticket.lines.filter(line => effective.get(line.id) === '通')
  const unverifiedDowns = ticket.lines.filter(line =>
    !line.verified && ticket.measures.some(measure => measure.lineId === line.id && !measure.retracted && measure.result === '断'))
  const downPaths = downs.map(line => line.edges.map(edge => edge.id))
  const pathsOk = downPaths.every(path => path.length > 0)
  const candidates = pathsOk ? minimalBadSets(downPaths, ups.map(line => line.edges.map(edge => edge.id))) : []
  const consistent = pathsOk && (downs.length === 0 || candidates.length > 0)

  let suggestion: Diagnosis['suggestion']
  if (candidates.length > 1) {
    const unmeasured = ticket.lines.filter(line => line.verified && !effective.has(line.id))
    let best: { lineId: string; name: string; duan: number; tong: number; gap: number } | undefined
    for (const line of unmeasured) {
      const own = new Set(line.edges.map(edge => edge.id))
      let duan = 0
      let tong = 0
      for (const combo of candidates) (combo.some(id => own.has(id)) ? duan++ : tong++)
      const gap = Math.abs(duan - tong)
      if (!best || gap < best.gap || (gap === best.gap && Math.min(duan, tong) > Math.min(best.duan, best.tong))) {
        best = { lineId: line.id, name: line.name, duan, tong, gap }
      }
    }
    if (best && Math.min(best.duan, best.tong) > 0) suggestion = { lineId: best.lineId, name: best.name, duan: best.duan, tong: best.tong }
  }
  const indistinguishable = candidates.length > 1 && !suggestion
  const closable = unverifiedDowns.length === 0 && candidates.length === 1
  return { effective, downs, ups, unverifiedDowns, conflicts, candidates, consistent, suggestion, indistinguishable, closable }
}

export function ticketStatus(ticket: Ticket, diagnosis: Diagnosis): { label: string; tone: 'good' | 'warn' | 'neutral' } {
  if (ticket.closed) return { label: '已结案', tone: 'good' }
  if (!diagnosis.consistent) return { label: '记录矛盾', tone: 'warn' }
  if (diagnosis.indistinguishable) return { label: '待查', tone: 'warn' }
  return { label: '进行中', tone: 'neutral' }
}
