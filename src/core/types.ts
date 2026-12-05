export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack' }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }
export type Handoff = { runId: string; at: string; note: string }
export type SlotRef = { id: string; label: string }
export type TicketLine = { id: string; name: string; from: string; to: string; edges: SlotRef[]; verified: boolean }
export type Measure = { id: string; lineId: string; result: '通' | '断'; at: string; retracted: boolean }
export type Ticket = {
  id: string; runId: string; scenario: string; at: string; note: string
  signedAt: string; handoffNote: string
  slots: SlotRef[]; lines: TicketLine[]; measures: Measure[]
  closed?: { at: string; slots: SlotRef[] }
}
export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; tickets: Ticket[]; role: Role }
