import { sourceFields } from './sourceFields'
import type { Chase, Draft, Finding } from './types'
import { open, type Review } from './review'

export type Pill =
  'verified' | 'rules' | 'review' | 'checking' | 'planted' | 'kept' | 'plain' | 'doubt'
export const PILL: Record<Pill, string> = {
  verified: '✓',
  rules: 'Rules passed',
  review: 'Problem found',
  checking: 'Checking',
  planted: 'Planted',
  kept: 'Kept by you',
  plain: 'No claim',
  doubt: 'Date in doubt',
}
/** A greeting or a thank you says nothing about the register, so nothing in it was verified. */
const NO_CLAIM =
  /^(?:(?:hi|hello|dear)\b[^.?!\d]{0,40},?|(?:many )?(?:thanks|thank you)(?: very much| again)?[.,!]?)$/i
export function pillFor(
  index: number,
  r: Review | undefined,
  running: boolean,
  doubt: string[] = [],
): Pill {
  const findings = r?.findings.filter((f) => f.index === index) ?? []
  if (findings.some((f) => !f.kept)) return 'review'
  if (r?.planted?.index === index) return 'planted'
  if (running || !r) return 'checking'
  if (findings.length) return 'kept'
  if (statesDoubt(r.draft.sentences[index], doubt)) return 'doubt'
  if (NO_CLAIM.test(r.draft.sentences[index]?.text ?? '')) return 'plain'
  return r.audit === 'done' ? 'verified' : 'rules'
}

/** The sentence gives a due date that the register itself puts in doubt, so no check can settle it. */
export const statesDoubt = (s: Draft['sentences'][number] | undefined, doubt: string[]) =>
  !!s &&
  (s.fields.includes('due') || s.fields.includes('late')) &&
  s.ids.some((id) => doubt.includes(id))

/** Keep a date such as "December 18" on one line. */
const whole = (text: string) =>
  text.replace(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December) (\d)/g,
    '$1\u00a0$2',
  )

/** What the stage asks of a message, for someone writing it by hand. The rules check part of it. */
function needs(g: Chase): string {
  const all = g.items.length > 1 ? ` Name all ${g.items.length} items.` : ''
  if (g.stage === 'Escalate')
    return `An escalation says how many reminders went out and what is held up, and asks for a firm delivery date.${all}`
  if (g.stage === 'Reminder 2')
    return `A second reminder says when you last wrote, and asks for a delivery date.${all}`
  return `A first reminder is friendly, gives the due date, and asks when it might be ready.${all}`
}

/** Mark the exact words a check objected to. */
function Mark({ text, findings }: { text: string; findings: Finding[] }) {
  const spans = findings
    .map((f) => ({ at: f.words ? text.indexOf(f.words) : -1, size: f.words.length }))
    .filter((s) => s.at >= 0 && s.size < text.length)
    .sort((a, b) => a.at - b.at)
  let at = 0
  const parts: React.ReactNode[] = []
  for (const s of spans) {
    if (s.at < at) continue
    parts.push(
      whole(text.slice(at, s.at)),
      <mark key={s.at}>{whole(text.slice(s.at, s.at + s.size))}</mark>,
    )
    at = s.at + s.size
  }
  return (
    <>
      {parts}
      {whole(text.slice(at))}
    </>
  )
}

export function Reason({
  f,
  who = 'you',
  onKeep,
}: {
  f: Finding
  who?: string
  onKeep?: () => void
}) {
  const from = f.source === 'ai' ? 'AI audit' : 'Rule check'
  return (
    <span className="reason" data-kept={f.kept || undefined}>
      {f.reason} <small>{f.kept ? `${from}, overruled by ${who}` : from}</small>
      {onKeep && !f.kept && (
        <button
          onClick={onKeep}
          title="You read the row and the sentence is right. This goes on the record."
        >
          Keep it, I checked
        </button>
      )}
    </span>
  )
}

export function Address({ g }: { g: Chase }) {
  return (
    <dl className="address">
      <div>
        <dt>{g.email ? 'To' : 'Call'}</dt>
        <dd>
          {g.name} <span>{g.email || 'No email address, so this is a phone note'}</span>
        </dd>
      </div>
      {g.email && g.stage === 'Escalate' && (
        <div>
          <dt>Copy</dt>
          <dd>
            {g.ccName || (g.cc ? '' : 'Nobody')}{' '}
            <span>{g.cc || 'No escalation contact on file'}</span>
          </dd>
        </div>
      )}
    </dl>
  )
}

/** The letter: what will be read by the recipient, with each sentence's standing beside it. */
export function Letter({
  g,
  draft,
  review: r,
  running,
  doubt,
  focus,
  onFocus,
  onHover,
  onKeep,
  reverse,
  stamp,
  changed,
}: {
  /** Sentences that the last request changed. */
  changed?: number[]
  /** Who approved it. The stamp repeats what the line under the letter says. */
  stamp?: string
  reverse?: string | null
  g: Chase
  draft: Draft
  review?: Review
  running: boolean
  /** Items whose due date nobody has settled yet. */
  doubt: string[]
  focus: number | null
  onFocus?: (i: number) => void
  onHover?: (i: number | null) => void
  onKeep?: (f: Finding) => void
}) {
  const kept = (f: Finding) => onKeep && (() => onKeep(f))
  const overall = r?.findings.filter((f) => f.index < 0) ?? []
  return (
    <div className="letter">
      <Address g={g} />
      <h2 className="subject">
        <Mark text={draft.subject} findings={r ? open(r).filter((f) => f.index < 0) : []} />
      </h2>
      {overall.map((f, i) => (
        <p className="overall" key={i}>
          <Reason f={f} onKeep={kept(f)} />
        </p>
      ))}
      <ol onMouseLeave={() => onHover?.(null)}>
        {draft.sentences.map((s, i) => {
          const findings = r?.findings.filter((f) => f.index === i) ?? []
          const pill = pillFor(i, r, running, doubt)
          const rows = s.ids.length > 1 ? `${s.ids.length} rows` : s.ids.join(', ')
          return (
            <li
              key={i}
              style={{ '--i': i } as React.CSSProperties}
              data-pill-state={pill}
              data-changed={changed?.includes(i) || undefined}
              data-reverse={
                (reverse &&
                  s.ids.some(
                    (id) =>
                      reverse === `${id}:*` ||
                      s.fields.flatMap(sourceFields).some((field) => `${id}:${field}` === reverse),
                  )) ||
                undefined
              }
              onMouseEnter={() => onHover?.(i)}
            >
              <button
                aria-pressed={focus === i}
                onFocus={() => onHover?.(i)}
                onBlur={() => onHover?.(null)}
                onClick={() => onFocus?.(i)}
              >
                <span className="words">
                  <Mark text={s.text} findings={findings.filter((f) => !f.kept)} />
                </span>
                <span className="pill" data-pill={i} data-state={pill}>
                  <b>{r?.planted?.index === i && pill === 'review' ? 'Conflict' : PILL[pill]}</b>
                  <span className="hidden">
                    {pill === 'verified' && 'Verified against '}
                    {rows}
                  </span>
                </span>
              </button>
              {r?.planted?.index !== i &&
                findings.map((f, n) => <Reason key={n} f={f} onKeep={kept(f)} />)}
              {pill === 'doubt' && (
                <span className="reason">
                  The register has this due before it was requested. Settle that above first.
                </span>
              )}
            </li>
          )
        })}
      </ol>
      <p className="signed">{g.sender}</p>
      {stamp && (
        <div className="stamp" aria-hidden="true">
          Approved
          <small>{stamp}</small>
        </div>
      )}
    </div>
  )
}

/** Writing by hand, with the rule check answering as you type. */
export function LetterEditor({
  g,
  draft,
  findings,
  onChange,
}: {
  g: Chase
  draft: Draft
  findings: Finding[]
  onChange: (d: Draft) => void
}) {
  const set = (i: number, part: Partial<Draft['sentences'][number]>) =>
    onChange({
      ...draft,
      sentences: draft.sentences.map((s, n) => (n === i ? { ...s, ...part } : s)),
    })
  // Nothing is wrong with a page nobody has started writing on.
  const started = draft.sentences.slice(1).some((s) => s.text.trim())
  return (
    <fieldset className="letter editing">
      <legend className="hidden">Edit this letter</legend>
      <Address g={g} />
      <p className="needs">{needs(g)}</p>
      <input
        className="subject"
        aria-label="Subject"
        value={draft.subject}
        placeholder={g.email ? 'Subject' : 'Title for this call'}
        onChange={(e) => onChange({ ...draft, subject: e.target.value })}
      />
      {started &&
        findings
          .filter((f) => f.index < 0)
          .map((f, i) => (
            <p className="overall" key={i}>
              <Reason f={f} />
            </p>
          ))}
      <ol>
        {draft.sentences.map((s, i) => (
          <li key={i}>
            <textarea
              rows={Math.max(1, Math.ceil(s.text.length / 62))}
              aria-label={'Sentence ' + (i + 1)}
              placeholder={
                g.items.find((item) => s.ids.length === 1 && s.ids[0] === item.id)?.title ??
                'Write a sentence'
              }
              value={s.text}
              onChange={(e) => set(i, { text: e.target.value })}
            />
            <div className="cites" role="group" aria-label={'Rows behind sentence ' + (i + 1)}>
              {g.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={s.ids.includes(item.id)}
                  title={item.title}
                  onClick={() =>
                    set(i, {
                      ids: s.ids.includes(item.id)
                        ? s.ids.filter((id) => id !== item.id)
                        : [...s.ids, item.id],
                    })
                  }
                >
                  {item.id}
                </button>
              ))}
              <button
                type="button"
                className="quiet"
                onClick={() =>
                  onChange({ ...draft, sentences: draft.sentences.filter((_, n) => n !== i) })
                }
              >
                Remove
              </button>
            </div>
            {s.text.trim() &&
              findings.filter((f) => f.index === i).map((f, n) => <Reason key={n} f={f} />)}
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="quiet"
        onClick={() =>
          onChange({
            ...draft,
            sentences: [
              ...draft.sentences,
              { text: '', ids: g.items.map((i) => i.id), fields: ['stage'] },
            ],
          })
        }
      >
        Add a sentence
      </button>
      <p className="signed">{g.sender}</p>
    </fieldset>
  )
}
