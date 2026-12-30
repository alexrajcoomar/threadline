import { useEffect, useState } from 'react'
import type { Chase, Draft, DraftEvent, Finding, Step } from './types'
import type { Review } from './review'
import { verdicts } from './plain'

type StepState = Extract<DraftEvent, { type: 'step' }>
export type Run = {
  source: Chase
  since: number
  pass: 1 | 2
  steps: Partial<Record<Step, StepState>>
  waiting?: string
  /** The version being checked, as soon as it is written. */
  draft?: Draft
  /** Only the AI audit of an edited text, with nothing to write. */
  auditOnly?: boolean
  /** A change the manager asked for. The letter on the page stays until the new one has passed. */
  asked?: boolean
  controller: AbortController
}

/** Fold one server event into what the strip shows. Nothing here is a timer or a guess. */
export function follow(run: Run, event: DraftEvent): Run {
  if (event.type === 'queued')
    return { ...run, waiting: `Waiting for ${event.ahead} ahead. One letter is written at a time.` }
  if (event.type === 'wait')
    return { ...run, waiting: `${event.reason}, about ${event.seconds} s.` }
  if (event.type !== 'step') return { ...run, waiting: undefined }
  const restart = event.pass > run.pass && event.step === 'draft'
  return {
    ...run,
    waiting: undefined,
    pass: event.pass,
    since: event.state === 'start' ? Date.now() : run.since,
    steps: { ...(restart ? { read: run.steps.read } : run.steps), [event.step]: event },
  }
}

const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' s'
const problems = (list: Finding[] = []) => {
  const kept = list.filter((f) => f.kept).length
  const n = list.length - kept
  return n ? `${n} problem${n === 1 ? '' : 's'}` : kept ? `${kept} overruled` : 'Passed'
}

const NAMES: { step: Step; name: string; by: 'Code' | 'AI' }[] = [
  { step: 'read', name: 'Reading rows', by: 'Code' },
  { step: 'draft', name: 'Writing', by: 'AI' },
  { step: 'rules', name: 'Rule check', by: 'Code' },
  { step: 'audit', name: 'AI audit', by: 'AI' },
]

function describe(step: Step, s: StepState | undefined, now: number, since: number): string {
  if (!s) return ''
  if (s.state === 'start') return seconds(Math.max(0, now - since))
  if (s.state === 'skipped') return 'Skipped'
  if (s.state === 'failed') return 'Did not finish'
  if (step === 'read') return `${s.note} row${s.note === '1' ? '' : 's'}`
  if (step === 'draft') return s.ms ? seconds(s.ms) : 'Done'
  if (step === 'rules') return problems(s.findings)
  return problems(s.findings)
}

/** The same four steps after the run, rebuilt from the saved result. */
function finished(r: Review): Run['steps'] {
  const findings = (source: 'rule' | 'ai') => r.findings.filter((f) => f.source === source)
  const call = (job: 'draft' | 'audit') => r.calls?.filter((c) => c.job === job).at(-1)
  const pass = 1 as const
  return {
    read: { type: 'step', step: 'read', state: 'done', pass, note: String(r.source.items.length) },
    ...(r.mode === 'Manual'
      ? {}
      : { draft: { type: 'step', step: 'draft', state: 'done', pass, ms: call('draft')?.ms } }),
    rules: { type: 'step', step: 'rules', state: 'done', pass, findings: findings('rule') },
    ...(r.audit === 'none'
      ? {}
      : {
          audit: {
            type: 'step',
            step: 'audit',
            state: r.audit === 'done' ? 'done' : r.audit,
            pass,
            findings: findings('ai'),
            ms: call('audit')?.ms,
          },
        }),
  }
}

/** Which AI wrote this, as the tool itself reported it. */
export function engineOf(run?: Run, review?: Review): string {
  if (run) return run.steps.draft?.note ?? ''
  const call = review?.calls?.find((c) => c.job === 'draft')
  return call ? `${call.label}, ${call.model}` : review ? 'Written by hand' : ''
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
/** Time spent on the call that is running now, against the limit that will stop it. */
export function Clock({ since, limit, what }: { since: number; limit?: number; what?: string }) {
  const [now, tick] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 250)
    return () => clearInterval(id)
  }, [])
  const gone = Math.max(0, now - since) / 1000
  return (
    <span className="clock" role="timer" aria-live="off">
      <b>{clock(gone)}</b>
      {!!limit && ` ${what ? what + ', ' : ''}stops by itself at ${clock(limit)}`}
      {!!limit && <i style={{ width: Math.min(100, (gone / limit) * 100) + '%' }} />}
    </span>
  )
}

export function Steps({ run, review }: { run?: Run; review?: Review }) {
  const [now, tick] = useState(Date.now())
  useEffect(() => {
    if (!run) return
    const id = setInterval(() => tick(Date.now()), 100)
    return () => clearInterval(id)
  }, [!!run])
  const steps = run ? run.steps : review ? finished(review) : {}
  // The manager overruled the rules, so the AI audit is no longer on its way.
  const stopped = !run && !!review && !review.findings.some((f) => !f.kept)
  const corrected = run ? run.pass === 2 : (review?.attempts.length ?? 0) > 1
  return (
    <div className="steps">
      <ol aria-label="How this letter was made">
        {NAMES.map(({ step, name, by }, n) => {
          const s = steps[step]
          const found = !!s?.findings?.some((f) => !f.kept)
          const kept = !found && !!s?.findings?.length
          const state = !s
            ? 'idle'
            : s.state === 'start'
              ? 'active'
              : found
                ? 'found'
                : kept
                  ? 'kept'
                  : s.state
          return (
            <li
              key={step}
              data-state={state}
              aria-current={state === 'active' ? 'step' : undefined}
            >
              <i aria-hidden="true">
                {state === 'done' ? '✓' : ['found', 'kept'].includes(state) ? '!' : n + 1}
              </i>
              <b>{name}</b>
              <small>
                {by}
                <span>
                  {stopped && s?.state === 'skipped'
                    ? 'Not run'
                    : describe(step, s, now, run?.since ?? now)}
                </span>
              </small>
            </li>
          )
        })}
      </ol>
      <p aria-live="polite">
        {run?.waiting ??
          (corrected
            ? run
              ? 'The checks sent the last version back. Writing a new one.'
              : 'The checks sent the first version back once. This is the second.'
            : !run &&
              review?.repaired &&
              'The planted mistake was sent back, and the AI took it out.')}
      </p>
    </div>
  )
}

const SIGN = { done: '✓', found: '!', kept: '!', none: '' }
/** What came of the checks, in one line. How it was made, with the times and the models, is behind Details. */
export function Checks({ review }: { review: Review }) {
  const model = (job: 'draft' | 'audit') => {
    const call = review.calls?.filter((c) => c.job === job).at(-1)
    return call && `${call.label}, ${call.model}`
  }
  const models = [
    model('draft') && `Written by ${model('draft')}.`,
    model('audit') && `Audited by ${model('audit')}.`,
  ].filter(Boolean)
  return (
    <div className="checks">
      <p>
        {verdicts(review).map(({ state, text }) => (
          <span key={text} data-state={state}>
            {SIGN[state] && <i aria-hidden="true">{SIGN[state]}</i>}
            {text}
          </span>
        ))}
      </p>
      <details>
        <summary>Details</summary>
        <Steps review={review} />
        {models.length > 0 && <p>{models.join(' ')}</p>}
      </details>
    </div>
  )
}
