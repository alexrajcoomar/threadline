export type Stage =
  | 'Escalate'
  | 'Reminder 2'
  | 'Reminder 1'
  | 'Wait'
  | 'Not overdue'
  | 'No due date'
  | 'Received'
  | 'Cancelled'
  | 'Review'
export interface Settings {
  today: string
  gap: number
  threshold: number
  window: number
}
export interface Item {
  row: number
  id: string
  project: string
  title: string
  type: string
  name: string
  org: string
  party: string
  email: string
  sender: string
  requested: string
  due: string
  status: string
  received: string
  reminders: number
  last: string
  priority: string
  blocking: string
  notes: string
  promise?: string
  cellIssues?: { field: string; header: string; raw: string; reason: string }[]
}
export interface Contact {
  row: number
  name: string
  org: string
  party: string
  email: string
  ccName: string
  cc: string
}
export interface Book {
  items: Item[]
  contacts: Contact[]
  settings: Settings
  contactColumns?: Record<string, string>
  columns?: Record<string, string>
}
export interface Result extends Item {
  key: string
  settings: Settings
  stage: Stage
  late: number | null
  since: number | null
  rule: string
  overdue: boolean
}
/** The two ways to write the same follow-up. */
export type Tone = 'friendly' | 'firm'
export interface Chase {
  /** Set only when the manager asks for the tone that the stage would not give. */
  tone?: Tone
  flags?: Issue[]
  key: string
  name: string
  org: string
  email: string
  cc: string
  ccName: string
  sender: string
  senders: string[]
  items: Result[]
  excluded?: { id: string; title: string }[]
  /** Every person, organisation and project in the workbook. Only the checker reads it. */
  known?: { people: string[]; orgs: string[]; projects: string[] }
  stage: Stage
}
export interface Issue {
  place?: string
  ack?: boolean
  kind: string
  id: string
  key: string
  title: string
  reason: string
}
export interface Report {
  rows: Result[]
  groups: Chase[]
  issues: Issue[]
}
export interface Sentence {
  text: string
  ids: string[]
  fields: string[]
}
export interface Draft {
  subject: string
  sentences: Sentence[]
}
export interface Finding {
  index: number
  words: string
  reason: string
  /** Which check raised it: exact code, or the second AI reader. */
  source?: 'rule' | 'ai'
  /** The register cell that settles it, when the rule knows which one. */
  cell?: { id: string; field: string }
  /** The manager read this finding, disagreed, and kept the sentence. It goes on the record. */
  kept?: boolean
}
export interface AiCall {
  job: 'draft' | 'audit'
  provider: string
  label: string
  model: string
  ms: number
}
export interface Verified {
  findings: Finding[]
  /** 'skipped' means the rules had already found a problem, so no AI audit was spent on it. */
  audit: 'done' | 'skipped' | 'failed'
  auditError?: string
  calls: AiCall[]
}
export interface DraftResult extends Omit<Verified, 'findings'> {
  attempts: { draft: Draft; findings: Finding[] }[]
  correctionError?: string
}
export type Step = 'read' | 'draft' | 'rules' | 'audit'
/** Sent one by one while a draft is prepared, so the screen shows work that really happened. */
export type DraftEvent =
  | {
      type: 'step'
      step: Step
      state: 'start' | 'done' | 'skipped' | 'failed'
      pass: 1 | 2
      ms?: number
      note?: string
      findings?: Finding[]
    }
  | { type: 'draft'; pass: 1 | 2; draft: Draft }
  | { type: 'wait'; seconds: number; reason: string }
  | { type: 'queued'; ahead: number }
  | { type: 'result'; result: DraftResult }
  | { type: 'revised'; result: Revision }
  | { type: 'error'; kind: string; message: string }
/** What came of a change the manager asked for. The letter on the page only changes when it passed. */
export type Revision = { calls: AiCall[]; ms: number } & (
  | { outcome: 'changed'; draft: Draft; at: number[] }
  | { outcome: 'refused'; reason: string; cell?: { id: string; field: string } }
  | { outcome: 'stopped'; draft: Draft; findings: Finding[] }
  | { outcome: 'unread'; reason: string }
)
export interface Proposal {
  id: string
  quote: string
  action: 'received' | 'promise' | 'note' | 'clarify'
  value: string
}
