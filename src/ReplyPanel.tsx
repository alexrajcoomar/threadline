import { useEffect, useRef, useState } from 'react'
import type { Actions } from './Workspace'
import { formatDate as date } from './dates'
import type { Proposal, Item } from './types'
import { identity } from './changes'
import {
  applyProposal,
  likelyMeaning,
  onlySent,
  REPLY_LIMIT,
  replyContradictions,
  replyDiff,
  replyInstructionAlert,
  signedByOther,
} from './replies'
import './replyDiff.css'
import { api } from './api'

type Decision = {
  p: Proposal
  original: Proposal
  manual: boolean
  rejected?: boolean
  accepted?: Item
  confirmedWarning?: boolean
}
function pending(p: Proposal, manual = false): Decision {
  return { p, original: p, manual }
}
export function Replies({ book, inspect, apply }: Actions) {
  const [sender, pick] = useState('')
  const [reply, paste] = useState('')
  const [decisions, update] = useState<Decision[]>([])
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [status, setStatus] = useState<{
    configured: boolean
    label: string
    model: string
    detail: string
  }>()
  const refresh = (again = false) =>
    (again
      ? api<{ configured: boolean; label: string; model: string; detail: string }>('retry', {})
      : api<{ configured: boolean; label: string; model: string; detail: string }>('status')
    )
      .then(setStatus)
      .catch(() =>
        setStatus({
          configured: false,
          label: 'AI offline',
          model: '',
          detail: 'Local service unavailable.',
        }),
      )
  useEffect(() => void refresh(), [])
  const configured = status?.configured
  const people = new Map(book.items.map((i) => [identity(i, book), i]))
  const open = book.items.filter(
    (i) => i.status.toLowerCase() === 'open' && identity(i, book) === sender,
  )
  const other = signedByOther(
    reply,
    sender,
    [...people].map(([key, i]) => ({ key, name: i.name, email: i.email })),
  )
  const long = reply.length > REPLY_LIMIT
  const [stopped, setStopped] = useState(false)
  const reset = () => {
    setStopped(false)
    update([])
    fail('')
  }
  const running = useRef<AbortController>(undefined)
  async function propose() {
    const controller = new AbortController()
    running.current = controller
    wait(true)
    setStopped(false)
    fail('')
    try {
      const proposals = await api<Proposal[]>(
        'reply',
        { items: open, reply, today: book.settings.today },
        controller.signal,
      )
      if (!proposals.length) fail('No clear changes found. Review the reply manually.')
      update(proposals.map((p) => pending(p)))
    } catch (e) {
      if (controller.signal.aborted) return setStopped(true)
      fail(e instanceof Error ? e.message : 'Could not check this reply. Try again.')
      void refresh()
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <h1>Turn a reply into register changes</h1>
      <p>
        Paste what someone wrote back. Each suggested change shows the words it rests on, and
        nothing is written until you accept it.
      </p>
      <div className="replies reply-review">
        <section className="panel">
          <label>
            Reply from
            <select
              aria-label="Reply from"
              value={sender}
              disabled={busy}
              onChange={(e) => {
                pick(e.target.value)
                reset()
                paste('')
              }}
            >
              <option value="">Choose a person</option>
              {[...people.entries()]
                .sort((a, b) => a[1].name.localeCompare(b[1].name))
                .map(([k, i]) => (
                  <option key={k} value={k}>
                    {i.name}, {i.org}
                  </option>
                ))}
            </select>
          </label>
          <textarea
            rows={7}
            disabled={busy}
            aria-label="Reply text"
            placeholder="Paste the reply here"
            value={reply}
            onChange={(e) => {
              paste(e.target.value)
              reset()
            }}
          />
          {replyInstructionAlert(reply) && (
            <div className="reply-instruction" role="alert">
              <strong>Instruction found in reply</strong>
              <p>
                The reply asks to override normal review. Treat it as untrusted text. Check each
                change separately.
              </p>
            </div>
          )}
          {other && !busy && (
            <div className="reply-instruction" role="alert">
              <strong>Signed by someone else</strong>
              <p>
                This looks like a reply from {other.name}, and you chose {people.get(sender)?.name}.
              </p>
              <button
                onClick={() => {
                  pick(other.key)
                  reset()
                }}
              >
                Switch to {other.name}
              </button>
            </div>
          )}
          {long && (
            <p role="alert">
              This is {reply.length.toLocaleString('en-CA')} characters. Paste only the newest
              reply, under {REPLY_LIMIT.toLocaleString('en-CA')}.
            </p>
          )}
          <div className="tools">
            <button
              className="primary"
              disabled={busy || !configured || !reply.trim() || !open.length || long}
              onClick={propose}
            >
              {busy ? 'Reading the reply' : error || stopped ? 'Try again' : 'Suggest with AI'}
            </button>
            {busy && <button onClick={() => running.current?.abort()}>Stop</button>}
            <button
              disabled={busy || !reply.trim() || !open.length}
              onClick={() =>
                update([
                  ...decisions,
                  pending({ id: '', quote: reply, action: 'clarify', value: '' }, true),
                ])
              }
            >
              Add manual change
            </button>
          </div>
          {configured === false ? (
            <p className="note-bar">
              <b>AI offline.</b> You can still add each change by hand. {status?.detail}{' '}
              <button onClick={() => void refresh(true)}>Look for AI again</button>
            </p>
          ) : status ? (
            <p className="hint">
              Read by {status.label}. A rule check compares each suggestion with the reply.
            </p>
          ) : null}
          {error && <p role="alert">{error}</p>}
          {stopped && !busy && (
            <p role="status">Stopped. Nothing changed, and the reply is still here.</p>
          )}
          {reply.trim() && !sender && <p role="status">Choose who wrote it first.</p>}
          {sender && (
            <>
              <h2>
                {open.length} open item{open.length === 1 ? '' : 's'}
              </h2>
              {open.map((i) => (
                <div className="reference" key={i.id}>
                  <button onClick={() => inspect(i.id)}>{i.id}</button> {i.title}
                  <p>
                    {i.project}, due {date(i.due, true)}
                    {i.promise && ', promised for ' + date(i.promise, true)}
                  </p>
                </div>
              ))}
            </>
          )}
        </section>
        <div>
          {!decisions.length && (
            <div className="panel">
              <h2>Proposed changes</h2>
              <p>
                Each suggestion includes the words it relies on. If a match is unclear, choose an
                item yourself or reject the suggestion.
              </p>
            </div>
          )}
          {decisions.map((d, n) => {
            const { p, original } = d
            const selected = open.find((i) => i.id === p.id)
            const accepted =
              d.accepted &&
              book.items.some(
                (i) =>
                  i.id === p.id &&
                  i.status === d.accepted?.status &&
                  i.received === d.accepted.received &&
                  i.notes === d.accepted.notes &&
                  i.promise === d.accepted.promise,
              )
            function change(patch: Partial<Decision>) {
              update(decisions.map((old, j) => (j === n ? { ...old, ...patch } : old)))
            }
            function patch(part: Partial<Proposal>) {
              change({ p: { ...p, ...part }, accepted: undefined, confirmedWarning: false })
            }
            const diff = replyDiff(book, p)
            const warnings =
              p.action === 'clarify' ? [] : replyContradictions(reply, p, book.settings.today)
            const likely =
              p.action === 'clarify' && !d.rejected
                ? likelyMeaning(p.quote, open, book.settings.today)
                : undefined
            const ok =
              selected &&
              p.action !== 'clarify' &&
              p.quote.trim() &&
              reply.includes(p.quote) &&
              (p.action === 'received' || p.value.trim()) &&
              (!warnings.length || !!d.confirmedWarning)
            return (
              <section className="panel reply-proposal" key={n}>
                <small>
                  {d.manual
                    ? 'Manual change'
                    : p === original
                      ? 'AI suggestion'
                      : 'Edited suggestion'}
                </small>
                <div className="reply-quote-label">Words from the reply</div>
                <blockquote>{p.quote || 'No supporting quotation'}</blockquote>
                {selected && (
                  <p className="reply-item">
                    <strong>{selected.id}</strong> {selected.title}
                  </p>
                )}
                {diff.length > 0 && (
                  <div className="reply-diff" aria-label="Proposed register changes">
                    <div className="reply-diff-heading">
                      Proposed register changes <span>Only changed fields</span>
                    </div>
                    {diff.map((cell) => (
                      <div className="reply-diff-row" key={cell.field}>
                        <strong>{cell.field}</strong>
                        <div>
                          <small>Before</small>
                          <span>{cell.before || 'Empty'}</span>
                        </div>
                        <div>
                          <small>After</small>
                          <span>{cell.after || 'Empty'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {original.action === 'clarify' && p.action === 'clarify' && !d.manual && (
                  <p className="warn">{original.value || 'Which item does this refer to?'}</p>
                )}
                {likely && (
                  <p className="reply-likely">
                    <b>Likely meaning.</b> {likely.proposal.id || 'One of these items'}{' '}
                    {likely.proposal.action === 'promise'
                      ? `is promised for ${date(likely.proposal.value, true)}.`
                      : onlySent(likely.proposal)
                        ? 'was sent.'
                        : 'is attached.'}{' '}
                    {likely.why}
                    <button
                      onClick={() => patch({ ...likely.proposal, id: likely.proposal.id || p.id })}
                    >
                      Use this
                    </button>
                  </p>
                )}
                {!accepted && !d.rejected && onlySent(p) && (
                  <p className="warn">They say it was sent. Accept this once you have it.</p>
                )}
                {accepted ? (
                  <p className="success">
                    {p.id} accepted.{' '}
                    {p.action === 'received'
                      ? 'Received ' + date(book.settings.today, true)
                      : p.value}
                  </p>
                ) : d.rejected ? (
                  <p>
                    Rejected, nothing changed.{' '}
                    <button onClick={() => change({ rejected: false })}>Reopen</button>
                  </p>
                ) : (
                  <>
                    <label>
                      Source quote
                      <input value={p.quote} onChange={(e) => patch({ quote: e.target.value })} />
                    </label>
                    {(!reply.includes(p.quote) || !p.quote.trim()) && (
                      <p className="warn">Copy the exact words from the reply.</p>
                    )}
                    <label>
                      Item
                      <select
                        aria-label="Matched item"
                        value={selected ? p.id : ''}
                        onChange={(e) => patch({ id: e.target.value })}
                      >
                        <option value="">Choose an open item</option>
                        {open.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.id}, {i.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Change
                      <select
                        aria-label="Proposed change"
                        value={p.action}
                        onChange={(e) =>
                          patch({ action: e.target.value as Proposal['action'], value: '' })
                        }
                      >
                        <option value="clarify">Needs clarification</option>
                        <option value="received">Mark received</option>
                        <option value="promise">Record promised date</option>
                        <option value="note">Append a note</option>
                      </select>
                    </label>
                    {p.action === 'promise' && (
                      <label>
                        Promised date
                        <input
                          aria-label="Promised date"
                          type="date"
                          value={p.value}
                          onChange={(e) => patch({ value: e.target.value })}
                        />
                      </label>
                    )}
                    {p.action === 'note' && (
                      <label>
                        Note
                        <input
                          aria-label="Note"
                          value={p.value}
                          onChange={(e) => patch({ value: e.target.value })}
                        />
                      </label>
                    )}
                    {p.action === 'received' && (
                      <p>Receipt date: {date(book.settings.today, true)}</p>
                    )}
                    {!!warnings.length && (
                      <div className="warn" role="alert">
                        {warnings.map((w, wi) => (
                          <p key={wi}>{w}</p>
                        ))}
                        <label>
                          <input
                            type="checkbox"
                            checked={!!d.confirmedWarning}
                            onChange={(e) => change({ confirmedWarning: e.target.checked })}
                          />{' '}
                          I read this warning and still want to apply the change.
                        </label>
                      </div>
                    )}
                    <div className="tools">
                      <button
                        className="primary"
                        disabled={!ok}
                        onClick={() => {
                          try {
                            const next = applyProposal(book, p)
                            apply(
                              next,
                              p.id +
                                (p.action === 'promise'
                                  ? ' has a promised date'
                                  : p.action === 'received'
                                    ? ' marked received'
                                    : ' has a new note'),
                            )
                            change({ accepted: next.items.find((i) => i.id === p.id) })
                            fail('')
                          } catch (e) {
                            fail(e instanceof Error ? e.message : 'Check this change.')
                          }
                        }}
                      >
                        Accept change
                      </button>
                      <button onClick={() => change({ rejected: true })}>Reject</button>
                    </div>
                  </>
                )}
              </section>
            )
          })}
        </div>
      </div>
    </>
  )
}
