import { useState } from 'react'
import { Link } from 'react-router-dom'
import { diagnose, ticketStatus } from '../domain/diagnosis'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import { Button, StatusPill } from '../library'
import MetricsStrip from '../components/MetricsStrip'
import SectionHead from '../components/SectionHead'
import type { Ticket, TicketLine } from '../core/types'

function linePath(line: TicketLine) {
  return line.edges.length ? line.edges.map(edge => edge.label).join(' → ') : '交接中无可用走线'
}

function LineRow({ ticket, line, canWork, canReview }: { ticket: Ticket; line: TicketLine; canWork: boolean; canReview: boolean }) {
  const [editing, setEditing] = useState(false)
  const [checked, setChecked] = useState<string[]>(line.edges.map(edge => edge.id))
  const [error, setError] = useState('')
  const records = ticket.measures.filter(measure => measure.lineId === line.id)
  const held = records.find(measure => !measure.retracted)
  const effective = line.verified ? held?.result : undefined
  const closed = Boolean(ticket.closed)
  function confirm() {
    const message = workspace.verifyLine(ticket.id, line.id, checked)
    setError(message)
    if (!message) setEditing(false)
  }
  return <li className="patrol-line">
    <div className="patrol-line-head">
      <div>
        <h3>{line.name} <small>{line.from} → {line.to}</small></h3>
        <p className="patrol-path">{linePath(line)}</p>
      </div>
      <div className="patrol-pills">
        <StatusPill tone={line.verified ? 'good' : 'warn'}>{line.verified ? '走线认清' : '待核实'}</StatusPill>
        <StatusPill tone={effective === '断' ? 'warn' : effective === '通' ? 'good' : 'neutral'}>
          {line.verified ? (effective ?? '未测') : held ? held.result + '（未纳入）' : '未测'}
        </StatusPill>
      </div>
    </div>
    {!line.verified && <p className="patrol-hint">旧交接里认不准的走线，先核实再纳入诊断。</p>}
    {!closed && canWork && <div className="actions">
      {!line.verified && <Button onClick={() => { setEditing(!editing); setError('') }}>{editing ? '取消核实' : '核实走线'}</Button>}
      <Button disabled={held?.result === '通'} onClick={() => setError(workspace.measure(ticket.id, line.id, '通'))}>录通</Button>
      <Button disabled={held?.result === '断'} onClick={() => setError(workspace.measure(ticket.id, line.id, '断'))}>录断</Button>
    </div>}
    {editing && !closed && <fieldset className="checklist"><legend>核实实际经过的线槽</legend>
      {ticket.slots.map(slot => <label key={slot.id}>
        <input type="checkbox" checked={checked.includes(slot.id)}
          onChange={() => setChecked(checked.includes(slot.id) ? checked.filter(id => id !== slot.id) : [...checked, slot.id])} />
        {slot.label}
      </label>)}
      <div className="actions action-row"><Button primary onClick={confirm}>确认核实</Button></div>
    </fieldset>}
    {records.length > 0 && <ul className="patrol-records">
      {records.map(measure => {
        const isHeld = held?.id === measure.id
        const conflict = !measure.retracted && !isHeld && held && measure.result !== held.result
        return <li key={measure.id} className="patrol-record">
          <strong>{measure.result}</strong><small>{rowTime(measure.at)}</small>
          {measure.retracted ? <StatusPill>已撤回</StatusPill> : isHeld ? <StatusPill tone="good">有效</StatusPill> :
            conflict ? <StatusPill tone="warn">冲突未生效</StatusPill> : <StatusPill>未生效</StatusPill>}
          {!measure.retracted && !closed && canReview &&
            <Button className="small-button" onClick={() => setError(workspace.retractMeasure(ticket.id, measure.id))}>撤回误报</Button>}
        </li>
      })}
    </ul>}
    {error && <p className="feedback" role="alert">{error}</p>}
  </li>
}

export default function Patrol() {
  const { runs, handoffs, tickets, role } = useWorkspace()
  const [selected, setSelected] = useState('')
  const [runId, setRunId] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const ticket = tickets.find(row => row.id === selected) ?? tickets[0]
  const diagnosis = ticket ? diagnose(ticket) : undefined
  const canWork = role !== 'reader'
  const canReview = role === 'reviewer'
  const signable = handoffs.filter(handoff => !tickets.some(row => row.runId === handoff.runId))
  const slotLabel = (ticketRef: Ticket, id: string) => ticketRef.slots.find(slot => slot.id === id)?.label ?? id

  function open() {
    const message = workspace.openTicket(runId || signable[0]?.runId || '', note)
    setError(message)
    if (!message) { setNote(''); setRunId('') }
  }

  return <main>
    <SectionHead title={meta.modules[4]} hint="按已签交接开排障单：坏槽会让经过的线路全断，逐线录通断，定位最少坏槽组合。" />
    {handoffs.length ? <div className="work-grid">
      <div className="result-stack">
        <section className="panel"><h2>开排障单</h2>
          {signable.length ? <>
            <label className="field"><span>已签交接</span>
              <select value={runId || signable[0].runId} disabled={!canWork} onChange={event => setRunId(event.target.value)}>
                {signable.map(handoff => {
                  const run = runs.find(row => row.id === handoff.runId)
                  return <option key={handoff.runId} value={handoff.runId}>{run?.scenario ?? handoff.runId} · {rowTime(handoff.at)}</option>
                })}
              </select>
            </label>
            <label className="field"><span>开单说明</span>
              <textarea rows={2} disabled={!canWork} value={note} placeholder="如：彩排时几路信号一起断了" onChange={event => setNote(event.target.value)} />
            </label>
            <div className="actions action-row"><Button primary disabled={!canWork} onClick={open}>开排障单</Button></div>
          </> : <p>所有已签交接都已开单。</p>}
          {!canWork && <p>访客仅可查看已有排障单。</p>}
        </section>
        <section className="panel"><h2>排障单</h2>
          {tickets.length ? <div className="run-list">{tickets.map(row => {
            const status = ticketStatus(row, diagnose(row))
            return <button key={row.id} className="run-choice" aria-pressed={ticket?.id === row.id}
              onClick={() => { setSelected(row.id); setError('') }}>
              <strong>{row.scenario} · {status.label}</strong><small>{rowTime(row.at)} · {row.lines.length} 条线路 · {row.measures.length} 条测量</small>
            </button>
          })}</div> : <p>暂无排障单。</p>}
        </section>
      </div>
      {ticket && diagnosis ? <div className="result-stack">
        <section className="panel">
          <div className="actions"><h2>排障单 · {ticket.scenario}</h2><StatusPill tone={ticketStatus(ticket, diagnosis).tone}>{ticketStatus(ticket, diagnosis).label}</StatusPill></div>
          <p>来源交接签发于 {rowTime(ticket.signedAt)}。{ticket.handoffNote}</p>
          {ticket.note && <p>开单说明:{ticket.note}</p>}
          {ticket.closed ? <p className="signed-note">结案结论:{ticket.closed.slots.length
            ? '坏槽为 ' + ticket.closed.slots.map(slot => slot.label).join('、')
            : '全部线路通,无线槽故障。'}<br /><small>{rowTime(ticket.closed.at)}</small></p> :
            <div className="actions action-row">
              <Button primary disabled={!canReview || !diagnosis.closable} onClick={() => setError(workspace.closeTicket(ticket.id))}>结案</Button>
              {!diagnosis.closable && <small>断线都认清且最少坏槽组合唯一才能结案。</small>}
              {!canReview && <small>请切换到复核员结案。</small>}
            </div>}
          {error && <p className="feedback" role="alert">{error}</p>}
        </section>
        <section className="panel"><h2>诊断</h2>
          <MetricsStrip metrics={[
            { label: '有效断线', value: String(diagnosis.downs.length), detail: '已认清且记录有效' },
            { label: '最少坏槽组合', value: diagnosis.consistent ? String(diagnosis.candidates.length) : '矛盾', detail: '能解释有效通断记录' },
            { label: '待核实断线', value: String(diagnosis.unverifiedDowns.length), detail: '走线未认清的断线' },
            { label: '已录测量', value: String(ticket.measures.filter(measure => !measure.retracted).length), detail: '未撤回的通断记录' },
          ]} />
          <ul className="findings">
            {!diagnosis.consistent && <li><div><h3>有效记录相互矛盾</h3>
              <p>没有坏槽组合能同时解释全部有效通断记录,请核对是否有误报并撤回,撤回后自动重判。</p></div><StatusPill tone="warn">待撤回</StatusPill></li>}
            {diagnosis.consistent && diagnosis.candidates.length > 1 && <li><div><h3>候选组合 {diagnosis.candidates.length} 种</h3>
              <p>{diagnosis.candidates.slice(0, 6).map(combo => combo.map(id => slotLabel(ticket, id)).join(' ＋ ')).join(';')}
                {diagnosis.candidates.length > 6 ? ' 等' : ''}</p></div><StatusPill tone="warn">待区分</StatusPill></li>}
            {diagnosis.suggestion && <li><div><h3>建议测量:{diagnosis.suggestion.name}</h3>
              <p>测断剩 {diagnosis.suggestion.duan} 种候选,测通剩 {diagnosis.suggestion.tong} 种,两边最接近。</p></div><StatusPill tone="good">下一步</StatusPill></li>}
            {diagnosis.indistinguishable && <li><div><h3>测不出区别,留待查</h3>
              <p>{ticket.lines.some(line => !line.verified) ? '认清的未测线路都分不出候选,可先核实认不准的走线再测。' : '剩余未测线路都分不出候选组合。'}</p></div><StatusPill tone="warn">待查</StatusPill></li>}
            {diagnosis.consistent && diagnosis.candidates.length === 1 && <li><div><h3>最少坏槽组合唯一</h3>
              <p>{diagnosis.candidates[0].length ? diagnosis.candidates[0].map(id => slotLabel(ticket, id)).join(' ＋ ') : '无坏槽,全部线路通。'}</p></div><StatusPill tone="good">可结案</StatusPill></li>}
            {diagnosis.unverifiedDowns.length > 0 && <li><div><h3>{diagnosis.unverifiedDowns.length} 条断线走线未认清</h3>
              <p>{diagnosis.unverifiedDowns.map(line => line.name).join('、')} 需先核实走线,结案前必须认清。</p></div><StatusPill tone="warn">待核实</StatusPill></li>}
            {diagnosis.conflicts.map(conflict => <li key={conflict.line.id}><div><h3>{conflict.line.name} 记录冲突</h3>
              <p>已保留原记录「{conflict.held.result}」,后录的「{conflict.incoming.map(measure => measure.result).join('、')}」未生效;撤回误报后重判。</p></div><StatusPill tone="warn">冲突</StatusPill></li>)}
          </ul>
        </section>
        <section className="panel"><h2>线路通断</h2>
          <p>认清的线路先查;认不准的先核实走线,核实前的测量不纳入诊断。</p>
          <ul className="findings">
            {[...ticket.lines.filter(line => line.verified), ...ticket.lines.filter(line => !line.verified)]
              .map(line => <LineRow key={line.id} ticket={ticket} line={line} canWork={canWork} canReview={canReview} />)}
          </ul>
        </section>
      </div> : <section className="empty">暂无排障单,先按已签交接开单。</section>}
    </div> : <section className="empty">暂无已签发的交接。<Link className="app-link" to="/handoff">前往{meta.modules[3]}</Link></section>}
  </main>
}
