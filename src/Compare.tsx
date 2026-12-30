import { Badge } from './Badge'
import { formatDate } from './dates'
import { stale, type Review } from './review'
import { savedReview, savedTone } from './saved'
import { Clock, engineOf, type Run } from './Steps'
import type { Status } from './Desk'
import type { Chase, Tone } from './types'

/** The tone a letter has by the rules: friendly for a first reminder, firm after that. */
export const ownTone = (g: Chase): Tone => (g.stage === 'Reminder 1' ? 'friendly' : 'firm')
/** Where the letter in the other tone is kept, beside the person's own. */
export const slot = (key: string, tone?: Tone) => (tone ? `${key}|${tone}` : key)
/** Only a letter that both checks passed outright, and that still fits the rows, is called passed. */
export const checked = (r: Review | undefined, g?: Chase): r is Review =>
  !!r && !stale(r, g) && r.audit === 'done' && !r.planted && !r.findings.length

type Letters = Record<string, Review>
export type Side = { tone: Tone; g: Chase; review?: Review; slot: string }

const TONES: Tone[] = ['friendly', 'firm']
const chaseable = (g?: Chase): g is Chase =>
  !!g?.email && ['Reminder 1', 'Reminder 2'].includes(g.stage)

/** One person in both tones. Without live AI this needs two saved letters that passed both checks. */
export function sides(g: Chase, letters: Letters): Side[] {
  const fresh = (r?: Review) => (r && !stale(r, g) ? r : undefined)
  const main = fresh(letters[g.key])
  return TONES.map((tone) => {
    // Only what the AI wrote is compared. A letter the manager edited stays on its own page.
    const fits = (r?: Review) =>
      !!r && r.mode !== 'Manual' && !r.edited && (r.source.tone ?? ownTone(g)) === tone
    const own = tone === ownTone(g)
    const at = own && (!main || fits(main)) ? g.key : slot(g.key, tone)
    const mine = [main, fresh(letters[slot(g.key, tone)])].find(fits)
    return { tone, g, slot: at, review: mine ?? (own ? savedReview(g) : savedTone(g, tone)) }
  })
}
/** A first reminder beside a second one, both real letters that passed both checks. */
export function twoPeople(groups: Chase[], letters: Letters): Side[] | undefined {
  const found = TONES.map((tone) => {
    const list = groups
      .filter((g) => chaseable(g) && ownTone(g) === tone)
      .flatMap((g) => sides(g, letters).filter((s) => s.tone === tone))
      .filter((s) => checked(s.review, s.g))
    return list.find((s) => s.g.items.length === 1) ?? list[0]
  })
  return found.every(Boolean) ? found : undefined
}

const first = (g: Chase) => g.name.split(' ')[0]
const reminded = (g: Chase) => {
  const n = Math.max(...g.items.map((i) => i.reminders))
  return n === 0 ? 'no reminder yet' : n === 1 ? 'one reminder already' : `${n} reminders already`
}

export function Compare({
  groups,
  letters,
  runs,
  errors,
  queued,
  status,
  chosen,
  onChoose,
  write,
  stop,
  use,
}: {
  /** Everyone due a follow-up, with the manager's choices already applied. */
  groups: Chase[]
  letters: Letters
  runs: Record<string, Run>
  errors: Record<string, string>
  queued: string[]
  status?: Status
  chosen?: string
  onChoose: (key: string) => void
  write: (sides: Side[]) => void
  stop: (slots: string[]) => void
  /** Open this letter beside its rows, where it can be approved. */
  use: (side: Side) => void
}) {
  const live = !!status?.configured
  const people = groups.filter(chaseable)
  const both = (g: Chase) => sides(g, letters).every((s) => checked(s.review, g))
  const offered = live ? people : people.filter(both)
  const person =
    offered.find((g) => g.key === chosen) ??
    offered.find((g) => g.stage === 'Reminder 2' && g.items.length === 1) ??
    offered[0]
  const pair = person ? sides(person, letters) : twoPeople(groups, letters)
  if (!pair) return <p>No friendly and firm letters are due side by side today.</p>

  // A saved example can be written afresh here too, unless the manager has already approved it.
  const missing = pair.filter((s) => !s.review || (s.review.mode === 'Saved' && !s.review.approved))
  const busy = pair.filter((s) => runs[s.slot] || queued.includes(s.slot))
  const done = pair.every((s) => checked(s.review, s.g))
  const [soft, firm] = pair
  return (
    <section className="comparison">
      <header className="compareHead">
        <h1>Friendly beside firm</h1>
        {person && offered.length > 1 && (
          <select
            aria-label="Compare tones for"
            value={person.key}
            onChange={(e) => onChoose(e.target.value)}
          >
            {offered.map((g) => (
              <option key={g.key} value={g.key}>
                {g.name}
              </option>
            ))}
          </select>
        )}
        {live && missing.length > 0 && !busy.length && (
          <button className="primary" onClick={() => write(missing)}>
            {missing.length === 2
              ? 'Write both with AI'
              : `Write the ${missing[0].tone} one with AI`}
          </button>
        )}
        {busy.length > 0 && (
          <button className="outline" onClick={() => stop(busy.map((s) => s.slot))}>
            Stop
          </button>
        )}
      </header>
      <p className="compareWhy">
        {person
          ? `Same person, same facts, two tones. ${done ? 'AI wrote both, and both passed the two checks. You choose.' : 'AI writes each one from the same rows, and each has to pass the two checks.'}`
          : `Two people, two histories: ${first(soft.g)} has had ${reminded(soft.g)}, ${first(firm.g)} has had ${reminded(firm.g)}. With live AI, this page writes both tones for one person.`}
      </p>
      <div className="tonePair">
        {pair.map((s) => (
          <ToneLetter
            key={s.tone}
            side={s}
            run={runs[s.slot]}
            waiting={queued.includes(s.slot)}
            error={errors[s.slot]}
            limit={status?.seconds}
            use={() => use(s)}
            named={!person}
          />
        ))}
      </div>
    </section>
  )
}

function ToneLetter({
  side: { tone, g, review },
  run,
  waiting,
  error,
  limit,
  use,
  named,
}: {
  side: Side
  run?: Run
  waiting: boolean
  error?: string
  limit?: number
  use: () => void
  /** Two different people are side by side, so the heading says who. */
  named: boolean
}) {
  // Nothing old stands where a new letter is being written.
  const r = run || waiting ? undefined : review
  const good = checked(r, g)
  const item = g.items[0]
  // The sentence that asks for something is where the two tones part.
  const ask = r?.draft.sentences.findLastIndex((s) => /\?$/.test(s.text)) ?? -1
  const verdict = (source: 'rule' | 'ai', ran: boolean) => {
    const objections = r?.findings.filter((f) => f.source === source) ?? []
    if (objections.some((f) => !f.kept)) return 'needs review'
    if (objections.length) return 'objected, overruled by you'
    return ran ? 'passed' : 'not run'
  }
  const steps = [
    ['Rule check', verdict('rule', !!r)],
    ['AI audit', verdict('ai', r?.audit === 'done')],
  ]
  return (
    <article data-tone={tone}>
      <div className="toneTitle">
        <h2>
          {tone === 'friendly' ? 'Friendly' : 'Firm'}
          {named && `, to ${g.name}`}
        </h2>
        <Badge stage={g.stage} />
        <span>
          {g.items.length === 1
            ? `${item.late} days late, ${reminded(g)}`
            : `${g.items.length} items, ${reminded(g)}`}
        </span>
      </div>
      <div className="toneLetter" aria-busy={!!run || undefined}>
        {r ? (
          <>
            <p className="toneTo">To {g.name}</p>
            <h3>{r.draft.subject}</h3>
            {r.draft.sentences.map((s, i) => (
              <p key={i}>{i === ask ? <u>{s.text}</u> : s.text}</p>
            ))}
            <p>{g.sender}</p>
          </>
        ) : (
          <>
            <p className="toneTo">To {g.name}</p>
            <p className="toneEmpty">
              {run ? (
                <Clock since={run.since} limit={limit} />
              ) : waiting ? (
                'Next in line. One letter is written at a time.'
              ) : (
                error || 'Not written yet.'
              )}
            </p>
            {run && [88, 94, 62, 71].map((w) => <i key={w} style={{ width: w + '%' }} />)}
          </>
        )}
      </div>
      {r && (
        <div className="toneAction">
          <p>
            {steps.map(([name, how]) => (
              <span key={name} data-ok={how === 'passed' || undefined}>
                {how === 'passed' ? '✓' : '!'} {name} {how}
              </span>
            ))}
            <span className="toneSource">
              {r.mode === 'Saved'
                ? `Saved example, ${formatDate((r.savedAt ?? '').slice(0, 10), true)}`
                : `Written in this session by ${engineOf(undefined, r)}`}
            </span>
          </p>
          <button className={good ? 'primary' : 'outline'} onClick={use}>
            Review the {tone} one →
          </button>
        </div>
      )}
    </article>
  )
}
