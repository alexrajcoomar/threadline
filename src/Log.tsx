import { useState } from 'react'
import { Address, Reason } from './Letter'
import { approvalStale, asText, mailto, type Approval } from './review'
import type { Chase, Draft } from './types'

/** What the manager does with an approved message. Threadline itself never sends one. */
export function Finish({ g, draft }: { g: Chase; draft: Draft }) {
  const [said, say] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(asText(g, draft))
      say('Copied')
    } catch {
      say('Could not copy')
    }
    setTimeout(() => say(''), 2500)
  }
  return (
    <>
      {g.email && (
        <a className="button primary" href={mailto(g, draft)}>
          Open in your mail app
        </a>
      )}
      <button className={g.email ? '' : 'primary'} onClick={() => void copy()} aria-live="polite">
        {said || 'Copy the text'}
      </button>
    </>
  )
}

export function Log({
  history,
  current,
}: {
  history: Approval[]
  current: (k: string) => Chase | undefined
}) {
  return (
    <section className="log">
      <h1>{history.length ? 'Approved in this session' : 'Nothing approved yet'}</h1>
      <p>
        Approving records your decision. It does not send anything or change a reminder count in the
        register.
      </p>
      {history.map((a, i) => {
        const now = current(a.group.key)
        const state = a.withdrawn
          ? 'Taken back'
          : now && approvalStale(a, now)
            ? 'Out of date'
            : 'Approved'
        return (
          <details key={i}>
            <summary>
              {a.group.name} <span>{a.draft.subject}</span>
              <small data-state={state}>
                {state === 'Taken back' ? 'Taken back, approved' : 'Approved'} by {a.by} at {a.time}
                {state === 'Out of date' && ', the register has changed since'}
                {!now && ', no longer due a chase'}
              </small>
            </summary>
            <div className="copy">
              <Address g={a.group} />
              <h2>{a.draft.subject}</h2>
              <pre>{asText(a.group, a.draft)}</pre>
            </div>
            {a.kept.map((f, n) => (
              <Reason key={n} f={f} who={a.by} />
            ))}
            <div className="line">
              <small>
                {a.mode}
                {a.acknowledged && `, checked against the register by ${a.by}`}
              </small>
              {state === 'Approved' && now && <Finish g={a.group} draft={a.draft} />}
            </div>
          </details>
        )
      })}
    </section>
  )
}
