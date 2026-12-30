import type { Chase, Issue, Stage } from './types'
import type { Review } from './review'

export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The next step of an item, named the same on every page. The Settings sheet calls the first two 1 and 2. */
export const STAGE: Partial<Record<Stage, string>> = {
  'Reminder 1': 'First reminder',
  'Reminder 2': 'Second reminder',
}

/** Why someone is on the list, in the register's own facts. It knows what was sent, never what was read. */
export function lateness(g: Chase): string {
  const [worst] = [...g.items].sort((a, b) => (b.late ?? 0) - (a.late ?? 0))
  const sent = worst.reminders ? plural(worst.reminders, 'reminder') + ' sent' : 'no reminder yet'
  const late = plural(worst.late ?? 0, 'day') + ' late'
  // With several items the count belongs to the oldest one, so the line says so.
  return g.items.length === 1
    ? `${late}, ${sent}`
    : `${g.items.length} items, oldest ${late}, ${sent}`
}
/** What happens next with this person, by the reminder rules. */
export function nextStep(g: Chase): string {
  if (!g.email) return 'Call'
  if (g.stage === 'Escalate') return g.ccName ? `Escalate, copy ${g.ccName}` : 'Escalate'
  return STAGE[g.stage] ?? g.stage
}
const SHORT: Record<string, string> = {
  cc: 'Nobody to copy',
  email: 'No email on file',
  due: 'No due date',
  conflict: 'Due date to check',
}
/** What a red mark beside a name stands for, in a few words. The most pressing gap comes first. */
export function gap(issues: Issue[]): string {
  const first = ['cc', 'email', 'conflict', 'due'].flatMap((k) =>
    issues.filter((i) => i.kind === k),
  )[0]
  const issue = first ?? issues[0]
  return issue ? (SHORT[issue.kind] ?? issue.title) : ''
}

export type Tick = { state: 'done' | 'found' | 'kept' | 'none'; text: string }
/** The two checks of a letter in one line. A tick is only for a check that ran and passed. */
export function verdicts(r: Review): Tick[] {
  const of = (source: 'rule' | 'ai') => r.findings.filter((f) => f.source === source)
  const open = (source: 'rule' | 'ai') => of(source).filter((f) => !f.kept).length
  const model = (job: 'draft' | 'audit') => r.calls?.filter((c) => c.job === job).at(-1)?.model
  // The audit is always a second call. It is only called a second AI when it is another model.
  const second = !!model('audit') && !!model('draft') && model('audit') !== model('draft')
  const reader = second ? 'second AI' : 'AI audit'
  const rule: Tick = open('rule')
    ? { state: 'found', text: `${plural(open('rule'), 'problem')} against the register` }
    : of('rule').length
      ? { state: 'kept', text: 'Rule check overruled by you' }
      : { state: 'done', text: 'Checked against the register' }
  const ai: Tick =
    r.audit === 'failed'
      ? { state: 'found', text: `The ${reader} did not finish` }
      : r.audit !== 'done'
        ? { state: 'none', text: 'Not read by the AI audit' }
        : open('ai')
          ? { state: 'found', text: `The ${reader} found ${plural(open('ai'), 'problem')}` }
          : of('ai').length
            ? { state: 'kept', text: `The ${reader} overruled by you` }
            : {
                state: 'done',
                text: second ? 'Checked by a second AI' : 'Read again by the AI audit',
              }
  return [rule, ai]
}
/** Who wrote this letter, and when. The model behind it is one press away. */
export function writtenBy(r?: Review): string {
  if (!r || r.mode === 'Saved') return ''
  const call = r.calls?.find((c) => c.job === 'draft')
  if (r.mode === 'Manual' || !call) return 'Written by hand'
  return `Written live by ${call.label}${r.edited ? ', then edited' : ''}`
}
