import { useId, useState } from 'react'
import type { Review } from './review'
import { REQUEST_LIMIT, whereInRegister } from './request'
import { Clock, type Run } from './Steps'
import type { Chase, Draft, Finding } from './types'
import './askai.css'

/** One change the manager asked for, what came of it, and the letter to go back to. */
export type Wish = {
  request: string
  state:
    'waiting' | 'running' | 'changed' | 'refused' | 'stopped' | 'unread' | 'failed' | 'cancelled'
  why?: string
  cell?: { id: string; field: string }
  /** The version a check stopped. It never reached the letter. */
  tried?: Draft
  findings?: Finding[]
  before: Review
  after?: Draft
  at?: number[]
  seconds?: number
  /** The manager put the letter back to how it was before this. */
  undone?: boolean
}

const SHORT = [
  { name: 'Friendlier', request: 'Make it friendlier.' },
  { name: 'Firmer', request: 'Make it firmer.' },
  { name: 'Shorter', request: 'Make it shorter.' },
]
const doing = (run?: Run) =>
  run?.waiting ??
  (run?.steps.audit
    ? 'The AI audit is reading the new version.'
    : run?.steps.rules
      ? 'The rule check is reading the new version.'
      : 'Writing the new version.')

export function AskAI({
  g,
  columns,
  wishes,
  run,
  limit,
  review,
  live,
  why,
  onAsk,
  onStop,
  onBack,
}: {
  g: Chase
  columns?: Record<string, string>
  wishes: Wish[]
  run?: Run
  limit?: number
  review: Review
  /** False while no AI is connected, with the reason beside it. */
  live: boolean
  why?: string
  onAsk: (request: string) => void
  onStop: () => void
  onBack: (wish: Wish) => void
}) {
  const [text, setText] = useState('')
  const id = useId()
  const last = wishes.at(-1)
  const busy = !!run || last?.state === 'waiting'
  const long = text.trim().length > REQUEST_LIMIT
  const send = (request: string) => {
    if (busy || !live || !request.trim() || request.trim().length > REQUEST_LIMIT) return
    onAsk(request.trim())
    setText('')
  }
  return (
    <section className="askai" aria-label="Ask for a change">
      <h3>
        Ask for a change <small>AI rewrites, both checks read it again</small>
      </h3>
      {wishes.length > 0 && (
        <ol aria-live="polite">
          {wishes.slice(-4).map((w, n, shown) => {
            const newest = n === shown.length - 1
            const standing = w.state === 'changed' && !w.undone && w.after === review.draft
            return (
              <li key={wishes.length - shown.length + n} data-state={w.state}>
                <q>{w.request}</q>
                <Answer w={w} g={g} columns={columns} run={newest ? run : undefined} />
                {newest && (w.state === 'running' || w.state === 'waiting') && (
                  <span className="acts">
                    <button onClick={onStop}>Stop</button>
                    {run && <Clock since={run.since} limit={limit} />}
                  </span>
                )}
                {newest && ['failed', 'unread', 'cancelled'].includes(w.state) && live && (
                  <span className="acts">
                    <button disabled={busy} onClick={() => send(w.request)}>
                      Try again
                    </button>
                  </span>
                )}
                {standing && (
                  <>
                    <Difference before={w.before.draft} after={w.after!} />
                    <span className="acts">
                      <button onClick={() => onBack(w)}>Put the old letter back</button>
                    </span>
                  </>
                )}
                {w.state === 'stopped' && w.tried && (
                  <details>
                    <summary>Read the version that was stopped</summary>
                    {w.tried.sentences.map((s, i) => (
                      <p key={i} data-bad={w.findings?.some((f) => f.index === i) || undefined}>
                        {s.text}
                      </p>
                    ))}
                  </details>
                )}
              </li>
            )
          })}
        </ol>
      )}
      {live ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            send(text)
          }}
        >
          <span className="chips">
            {SHORT.map((s) => (
              <button key={s.name} type="button" disabled={busy} onClick={() => send(s.request)}>
                {s.name}
              </button>
            ))}
          </span>
          <label htmlFor={id} className="hidden">
            Say what to change in this letter
          </label>
          <textarea
            id={id}
            rows={1}
            value={text}
            placeholder="Or say it in your own words"
            aria-invalid={long || undefined}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              send(text)
            }}
          />
          <button className="outline" type="submit" disabled={busy || !text.trim() || long}>
            Change it
          </button>
          {long ? (
            <p role="alert">
              That is {text.trim().length} characters. Keep it under {REQUEST_LIMIT}.
            </p>
          ) : (
            busy && text.trim() && <p>One change at a time. Yours stays here until this is done.</p>
          )}
        </form>
      ) : (
        <p className="off">
          This needs live AI. The letter stays as it is, and you can still edit it by hand.
        </p>
      )}
      {!live && why && (
        <details className="off">
          <summary>How to connect it</summary>
          {why}
        </details>
      )}
    </section>
  )
}

function Answer({
  w,
  g,
  columns,
  run,
}: {
  w: Wish
  g: Chase
  columns?: Record<string, string>
  run?: Run
}) {
  if (w.state === 'waiting') return <p>In line. One letter is written at a time.</p>
  if (w.state === 'running') return <p>{doing(run)} Your letter stays until it has passed.</p>
  if (w.undone)
    return (
      <p>
        <b>Put back.</b> The letter is as it was before this request.
      </p>
    )
  if (w.state === 'changed')
    return (
      <p>
        <b>Changed in {w.seconds === 1 ? '1 second' : `${w.seconds} seconds`}.</b> The rule check
        and the AI audit both passed the new version.
      </p>
    )
  if (w.state === 'cancelled')
    return (
      <p>
        <b>Stopped.</b> {w.why ?? 'Nothing changed.'}
      </p>
    )
  if (w.state === 'stopped') {
    const f = w.findings?.[0]
    return (
      <p>
        <b>Not changed.</b> The {f?.source === 'ai' ? 'AI audit' : 'rule check'} stopped the new
        version: {f?.reason}
      </p>
    )
  }
  const place = w.state === 'refused' && whereInRegister(g, w.cell, columns)
  return (
    <p>
      <b>Not changed.</b>{' '}
      {w.state === 'unread' && 'The AI audit did not finish, so the new version was not used. '}
      {w.why} {place && <span className="place">{place}</span>}
    </p>
  )
}

/** Only the sentences that differ: the old words struck, the new ones under them. */
function Difference({ before, after }: { before: Draft; after: Draft }) {
  const had = new Set(before.sentences.map((s) => s.text))
  const has = new Set(after.sentences.map((s) => s.text))
  const gone = before.sentences.filter((s) => !has.has(s.text))
  const come = after.sentences.filter((s) => !had.has(s.text))
  return (
    <details>
      <summary>See what changed</summary>
      {before.subject !== after.subject && (
        <p>
          Subject: <del>{before.subject}</del> <ins>{after.subject}</ins>
        </p>
      )}
      {gone.map((s, i) => (
        <p key={'a' + i}>
          <del>{s.text}</del>
        </p>
      ))}
      {come.map((s, i) => (
        <p key={'b' + i}>
          <ins>{s.text}</ins>
        </p>
      ))}
    </details>
  )
}
