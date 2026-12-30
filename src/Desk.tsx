import { sourceFields } from './sourceFields'
import { useEffect, useRef, useState } from 'react'
import { flagId, flagsFor } from './validation'
import { AskAI, type Wish } from './AskAI'
import { Badge } from './Badge'
import './proof.css'
import { check } from './checker'
import { Address, Letter, LetterEditor, Reason, statesDoubt } from './Letter'
import { Finish } from './Log'
import { plant } from './plant'
import { Register, type Cell } from './Register'
import {
  approvable,
  blockers,
  keep,
  needsAcknowledgement,
  open,
  stale,
  unsettled,
  type Approval,
  type Attempt,
  type Choices,
  type Review,
  EXCEPTION,
} from './review'
import { savedReview } from './saved'
import { Guard } from './Guard'
import { formatDate } from './dates'
import { plural, writtenBy } from './plain'
import { Checks, Clock, engineOf, Steps, type Run } from './Steps'
import { Threads } from './Threads'
import type { Chase, Draft, Finding } from './types'

export type Status = {
  configured: boolean
  label: string
  /** How long one call may take before it is stopped. */
  seconds: number
  detail: string
  others: { label: string; why: string }[]
}
const count = (n: number, one: string, many = one + 's') => {
  const words = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
  return `${words[n] ?? n} ${n === 1 ? one : many}`
}
const ruleFindings = (g: Chase, d: Draft): Finding[] =>
  check(g, d).map((f) => ({ ...f, source: 'rule' as const }))

/** One sentence a manager can act on, built only from the rows. */
function summary(g: Chase, tone?: Chase['tone']): string {
  const projects = new Set(g.items.map((i) => i.project)).size
  const worst = Math.max(...g.items.map((i) => i.late ?? 0))
  const items =
    g.items.length === 1
      ? `One item on ${g.items[0].project}, ${worst} days late.`
      : `${count(g.items.length, 'item')} on ${count(projects, 'project').toLowerCase()}, up to ${worst} days late.`
  const stage = !g.email
    ? 'No email address, so prepare a call.'
    : tone
      ? `${g.stage === 'Reminder 1' ? 'A first' : 'A second'} reminder, in the ${tone} tone you chose.`
      : g.stage === 'Reminder 1'
        ? 'A first, friendly reminder.'
        : g.stage === 'Reminder 2'
          ? 'A second, firmer reminder.'
          : g.ccName
            ? `Escalate, copying ${g.ccName}.`
            : 'Escalate, nobody on file to copy.'
  return `${items} ${stage}`
}

/** What to say when the words no longer match what they were written from. */
function whyOld(r: Review, opts: Choices, current?: Chase): string {
  const ids = (g?: Chase) => g?.items.map((i) => i.id).join()
  if (current && ids(current) === ids(r.source) && current.sender !== r.source.sender)
    return 'You changed who signs this after it was written.'
  if (opts.omit?.some((id) => r.source.items.some((i) => i.id === id)))
    return 'You left out an item that it mentions.'
  return 'The rows behind this changed after it was written.'
}

const SHOWN = [
  'name',
  'org',
  'id',
  'project',
  'title',
  'due',
  'late',
  'reminders',
  'last',
  'blocking',
  'requested',
  'notes',
]
/**
 * The register cells one sentence rests on. If a check objects to the sentence, the cells turn red,
 * down to the single one that contradicts it where the rule knows which. A sentence the manager
 * kept over an objection is never shown in green.
 */
function cellsBehind(
  g: Chase,
  draft: Draft | undefined,
  focus: number | null,
  r: Review | undefined,
  doubt: string[],
): Cell[] {
  const sentence = focus === null ? undefined : draft?.sentences[focus]
  if (!sentence) return []
  const found = r?.findings.filter((f) => f.index === focus) ?? []
  const unanswered = found.filter((f) => !f.kept)
  const tone = unanswered.length ? 'wrong' : found.length ? 'kept' : 'lit'
  const exact = (unanswered.length ? unanswered : found).find((f) => f.cell)?.cell
  if (exact) return sourceFields(exact.field).map((f) => ({ cell: exact.id + ':' + f, tone }))
  if (!found.length && statesDoubt(sentence, doubt))
    return ['due', 'requested'].map((f) => ({
      cell: `${sentence.ids.find((id) => doubt.includes(id))}:${f}`,
      tone: 'wrong',
    }))
  const rows = g.items.filter((i) => sentence.ids.includes(i.id))
  return rows.flatMap((i) => {
    const usable = [...new Set(sentence.fields.flatMap(sourceFields))].filter(
      (f) => SHOWN.includes(f) && (f !== 'notes' || i.notes || i.promise),
    )
    return usable.map((f) => ({ cell: `${i.id}:${f}`, tone }))
  })
}

export function Desk({
  next,
  onNext,
  onExport,
  onOverview,
  base,
  columns,
  current,
  review: r,
  run,
  ahead,
  busyWith,
  error,
  opts,
  status,
  editing,
  edit,
  save,
  setOpts,
  set,
  clearError,
  prepare,
  wishes,
  onAsk,
  onBack,
  stop,
  approve,
  withdraw,
  inspect,
  receive,
}: {
  /** Changes the manager asked the AI for on this letter, oldest first. */
  wishes: Wish[]
  onAsk: (request: string) => void
  onBack: (wish: Wish) => void
  /** Who to open after this one is approved, or nobody if this was the last. */
  next?: { name: string; why: string }
  onNext: () => void
  onExport: () => void
  onOverview: () => void
  base: Chase
  columns?: Record<string, string>
  current?: Chase
  review?: Review
  run?: Run
  /** How many calls come before this one, when it is waiting in line. */
  ahead?: number
  busyWith?: string
  error?: string
  opts: Choices
  status?: Status
  editing?: Draft
  edit: (d?: Draft) => void
  save: (g: Chase, d: Draft) => void
  setOpts: (c: Choices) => void
  set: (r: Review) => void
  clearError: () => void
  prepare: (from?: Attempt) => void
  stop: () => void
  approve: (a: Approval) => void
  withdraw: () => void
  inspect: (id: string) => void
  receive: (id: string) => void
}) {
  const [reverse, setReverse] = useState<string | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const [turn, setTurn] = useState(0)
  const old = !!r && stale(r, current)
  const g = current ?? base
  const held = blockers(g, opts)
  const unanswered = r ? open(r) : []
  const fresh = r && !old ? r : undefined
  const draft = run?.draft ?? fresh?.draft
  // A new version is being read. Until it arrives, the letter on screen keeps its own standing.
  const checking = !!run && (!!run.draft || !!run.auditOnly)

  // Show the thread that matters first: a flagged sentence, else the first one about an item.
  const flagged = unanswered.find((f) => f.index >= 0)?.index
  const first = draft?.sentences.findIndex((s, i) => i > 0 && s.ids.length === 1) ?? -1
  const back = reverse
    ? draft?.sentences.findIndex((s) =>
        s.ids.some(
          (id) =>
            reverse === id + ':*' ||
            s.fields.flatMap(sourceFields).some((field) => reverse === id + ':' + field),
        ),
      )
    : -1
  const focus = reverse
    ? back !== undefined && back >= 0
      ? back
      : null
    : (hover ?? picked ?? flagged ?? (first >= 0 ? first : null))
  const desk = useRef<HTMLDivElement>(null)
  useEffect(() => {
    setReverse(null)
    setPicked(null)
    setHover(null)
    if (r?.planted && !run) {
      if (matchMedia('(max-width:700px)').matches)
        desk.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
      else window.scrollTo(0, 0)
      return
    }
    // Bring a flagged sentence into view, so nobody has to hunt for it.
    if (flagged !== undefined && r && !run)
      desk.current
        ?.querySelector(`[data-pill="${flagged}"]`)
        ?.closest('li')
        ?.scrollIntoView({
          block: 'nearest',
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        })
  }, [r?.draft, base.key])

  const doubt = unsettled(g, opts).map((i) => i.id)
  const savedView = fresh?.mode === 'Saved' && !run?.draft && !editing
  const asked = wishes.at(-1)
  const asking = !!run?.asked || asked?.state === 'waiting'
  // A refused request points at the cell that settles it, until the reader looks at something else.
  const refused =
    asked?.state === 'refused' && asked.cell && !reverse && hover === null && picked === null
      ? asked.cell
      : undefined
  const cells: Cell[] = editing
    ? []
    : refused
      ? sourceFields(refused.field).map((f) => ({ cell: `${refused.id}:${f}`, tone: 'wrong' }))
      : cellsBehind(g, draft, focus, checking ? undefined : fresh, doubt)

  const failure = fresh?.planted && unanswered.find((f) => f.index === fresh.planted?.index)
  const disputed = g.items.find((i) => i.id === failure?.cell?.id)
  const label = (
    {
      reminders: 'Reminders sent',
      due: 'Date due',
      last: 'Last reminder',
      blocking: 'Blocking',
    } as Record<string, string>
  )[failure?.cell?.field ?? '']
  const writeByHand = () =>
    edit({
      subject: '',
      sentences: [
        { text: `Hi ${g.name.split(' ')[0]},`, ids: [g.items[0].id], fields: ['name'] },
        ...g.items.map((i) => ({
          text: '',
          ids: [i.id],
          fields: ['title', 'due', ...(i.blocking ? ['blocking'] : [])],
        })),
      ],
    })

  function plantMistake() {
    if (!r) return
    const before = r.planted?.before ?? r
    const planted = plant(g, before.draft, turn)
    setTurn(turn + 1)
    set({
      ...before,
      approved: false,
      draft: planted.draft,
      findings: ruleFindings(g, planted.draft),
      audit: 'skipped',
      planted: {
        index: planted.index,
        before,
        claimedReminders: planted.claimedReminders,
      },
    })
  }
  const correct = () => prepare({ draft: r!.draft, findings: unanswered })

  const example = (!r || old) && current ? savedReview(current) : undefined
  const mayApprove = !!r && r.audit === 'done' && approvable(r, current, opts) && !run
  const headline = unanswered.length
    ? `${unanswered.length} thing${unanswered.length === 1 ? '' : 's'} to fix`
    : r?.approved
      ? 'Approved. Threadline does not send it, so send it from your own mail.'
      : r?.skipped
        ? 'Skipped for today'
        : (held[0] ?? '')
  const mayCheckByHand =
    r && !r.approved && !r.skipped && !unanswered.length && !r.planted && needsAcknowledgement(r)

  const origin = (of: Review) =>
    (of.mode === 'Manual'
      ? 'Written by hand'
      : `${of.mode === 'Saved' ? 'Saved AI letter' : 'AI letter'} by ${engineOf(undefined, of)}`) +
    (of.source.tone ? `, ${of.source.tone} version` : '') +
    (of.asked?.length
      ? `, changed by AI on request (${of.asked.join(' ')})`
      : of.edited && of.mode !== 'Manual'
        ? ', edited'
        : '')
  const giveApproval = () => {
    if (!mayApprove) return
    approve({
      group: g,
      draft: r!.draft,
      mode: origin(r!),
      by: g.sender,
      approvedAt: new Date().toISOString(),
      date: g.items[0].settings.today,
      time: new Date().toTimeString().slice(0, 5),
      acknowledged: !!r!.acknowledged,
      decisions: [
        ...flagsFor(g).map((f) => `${EXCEPTION}: ${f.title} · ${f.place} · ${f.reason}`),
        ...(opts.confirmed ?? []).map((id) => id + ' date confirmed'),
        ...(opts.omit ?? []).map((id) => id + ' omitted'),
        ...(opts.withoutCc ? ['Approved without Cc'] : []),
      ],
      kept: r!.findings.filter((f) => f.kept),
    })
    set({ ...r!, approved: true })
  }

  const decide = editing ? (
    <div className="decide">
      <button className="primary" onClick={() => save(g, editing)}>
        Save and check
      </button>
      <button onClick={() => edit(undefined)}>Cancel</button>
    </div>
  ) : run?.asked ? null : run ? (
    <div className="decide">
      <button onClick={stop}>Stop</button>
      <Clock since={run.since} limit={status?.seconds} what={run.auditOnly ? 'Reading' : ''} />
      <small>You can open someone else while this runs.</small>
    </div>
  ) : fresh ? (
    <div className="decide">
      {headline && !fresh.planted && (
        <p
          role="status"
          data-good={r?.approved || undefined}
          data-long={(!unanswered.length && !r?.approved && !!held.length) || undefined}
        >
          {headline}
        </p>
      )}
      {fresh.approved ? (
        <>
          {g.items.length > 0 &&
            g.items.map((i) => (
              <button key={i.key} className="outline pairReceipt" onClick={() => receive(i.id)}>
                Mark {i.id} received
              </button>
            ))}

          <button onClick={withdraw}>Take back approval</button>
          {next ? (
            <button className="outline onward" onClick={onNext}>
              Next: {next.name} <small>{next.why}</small> <kbd>N</kbd>
            </button>
          ) : (
            <div className="finished">
              <b>That was the last one.</b> Every letter is approved or skipped.
              <button className="outline" onClick={onExport}>
                Export the register and log
              </button>
              <button onClick={onOverview}>See the overview</button>
            </div>
          )}
        </>
      ) : fresh.skipped ? (
        <button onClick={() => set({ ...fresh, skipped: false })}>Bring back</button>
      ) : fresh.planted ? (
        <>
          {status?.configured && (
            <button className="primary" onClick={correct}>
              Correct with AI
            </button>
          )}
          <button className="primary" disabled>
            Approve
          </button>
          <button className="outline" onClick={() => (clearError(), set(fresh.planted!.before))}>
            Remove the mistake
          </button>
          <button onClick={plantMistake}>Try another</button>
        </>
      ) : (
        <>
          <button
            data-queue-action="approve"
            className="primary"
            disabled={!mayApprove}
            onClick={giveApproval}
          >
            Approve as {g.sender}
          </button>
          {unanswered.length > 0 && status?.configured && (
            <button className="outline" onClick={correct}>
              Correct with AI
            </button>
          )}
          <button data-queue-action="edit" onClick={() => edit(structuredClone(fresh.draft))}>
            Edit
          </button>
          <button data-queue-action="skip" onClick={() => set({ ...fresh, skipped: true })}>
            Skip
          </button>
          <button className="test" onClick={plantMistake}>
            Plant a sample mistake
          </button>
        </>
      )}
      {mayCheckByHand && fresh.audit !== 'done' && (
        <p>
          {status?.configured
            ? 'The AI audit has to read this text before you can approve it.'
            : 'AI is offline. This text can be approved once the AI audit has read it.'}
        </p>
      )}
      {mayCheckByHand && fresh.audit === 'done' && (
        <label>
          <input
            type="checkbox"
            checked={!!fresh.acknowledged}
            onChange={(e) => set({ ...fresh, acknowledged: e.target.checked })}
          />
          I checked this text against the register myself.
        </label>
      )}
    </div>
  ) : null

  return (
    <div className="desk" data-planted={!!fresh?.planted || undefined} ref={desk}>
      <div className="sheet">
        <div className="who">
          <h1>{base.name}</h1>
          <Badge stage={g.stage} call={!g.email} />
          <small>{run ? '' : writtenBy(fresh)}</small>
          {!failure && <p>{summary(g, fresh?.source.tone)}</p>}
        </div>
        {!failure && (run || fresh) && !editing && (
          <>{run ? <Steps run={run} /> : fresh && <Checks review={fresh} />}</>
        )}
        {flagsFor(g).map((f) => {
          const id = flagId(f),
            list = opts.acceptedFlags ?? []
          return (
            <div className="checkFlag" key={id}>
              <b>
                {f.title} · {f.id}
              </b>
              <small>{f.place}</small>
              <p>{f.reason}</p>
              <label>
                <input
                  type="checkbox"
                  disabled={!!run || !!fresh?.approved}
                  checked={list.includes(id)}
                  onChange={(e) =>
                    setOpts({
                      ...opts,
                      acceptedFlags: e.target.checked
                        ? [...list, id]
                        : list.filter((v) => v !== id),
                    })
                  }
                />{' '}
                {f.kind === 'email'
                  ? 'There is no email address, so I will phone.'
                  : `I checked this gap in the register and accept it for ${g.email || 'this call note'}.`}
              </label>
            </div>
          )
        })}
        {savedView && fresh && !failure && (
          <p className="savednote">
            <span>
              <b>Saved example.</b> Recorded on{' '}
              {formatDate((fresh.savedAt ?? '').slice(0, 10), true)}
              {fresh.asked?.length
                ? ', changed since at your request'
                : fresh.edited && ', edited since'}
              .
            </span>
            {status?.configured && !run && ahead === undefined && (
              <button onClick={() => prepare()}>Write it now</button>
            )}
          </p>
        )}
        {failure && !editing && (
          <div role="alert" className="caught">
            <b>Stopped by the {failure.source === 'ai' ? 'AI audit' : 'rule check'}.</b> You planted
            this mistake{savedView ? ' in a saved example' : ''}.
            {fresh?.audit === 'skipped' && <small> The AI audit was not asked.</small>}
            {label &&
            disputed &&
            columns?.[label] &&
            failure.cell?.field === 'reminders' &&
            fresh?.planted &&
            fresh.planted.claimedReminders !== undefined ? (
              <div className="contradiction">
                <span>
                  The letter says{' '}
                  <strong>{plural(fresh.planted.claimedReminders, 'reminder')}</strong>
                </span>
                <i />
                <span>
                  Register cell {columns[label]}
                  {disputed.row} says <strong>{disputed.reminders}</strong>
                </span>
              </div>
            ) : (
              <p>
                {failure.reason}{' '}
                {label && disputed && columns?.[label] && (
                  <>
                    Register {columns[label]}
                    {disputed.row} · {label} ·{' '}
                    {String(disputed[failure.cell!.field as keyof typeof disputed] ?? '')}
                  </>
                )}
              </p>
            )}
          </div>
        )}
        {error && !run && (
          <p className="notice" role="alert">
            {error}{' '}
            {!draft
              ? 'You can write it by hand.'
              : r?.planted
                ? 'The planted mistake is still in the letter below.'
                : 'The text below is still yours to edit.'}
          </p>
        )}
        {old && r && !editing && !run && (
          <p className="notice" role="status">
            Out of date. {whyOld(r, opts, current)}
          </p>
        )}
        {fresh && ahead !== undefined && !run && !editing && !asking && (
          <p className="inline" role="status">
            <span>
              {busyWith ? `Waiting for ${busyWith}. ` : 'Next in line. '}
              {fresh.audit === 'none'
                ? 'Then the AI audit reads your text.'
                : 'Then this one is corrected.'}
            </span>
            <button onClick={stop}>Leave the line</button>
          </p>
        )}
        <Questions base={base} g={g} opts={opts} setOpts={setOpts} locked={!!run || !!editing} />

        {!current ? (
          <p className="notice">You left every item out, so there is nothing to write.</p>
        ) : editing ? (
          <LetterEditor g={g} draft={editing} findings={ruleFindings(g, editing)} onChange={edit} />
        ) : draft ? (
          <Letter
            g={g}
            draft={draft}
            review={checking ? undefined : fresh}
            running={checking}
            doubt={doubt}
            focus={focus}
            onFocus={setPicked}
            onHover={setHover}
            reverse={reverse}
            onKeep={!run && fresh && !fresh.planted ? (f) => set(keep(fresh, f)) : undefined}
            stamp={fresh?.approved ? g.sender : undefined}
            changed={asked?.after && asked.after === fresh?.draft ? asked.at : undefined}
          />
        ) : run ? (
          <div className="letter waiting" aria-busy="true">
            <Address g={g} />
            {example && (
              <p className="inline">
                A saved example from an earlier run is ready.
                <button onClick={() => set(example)}>Show it while you wait</button>
              </p>
            )}
            {[62, 94, 88, 71, 90, 46].slice(0, example ? 4 : 6).map((w, i) => (
              <i key={i} style={{ width: w + '%' }} />
            ))}
          </div>
        ) : (
          <div className="letter unwritten">
            <Address g={g} />
            <div className="split">
              <p>
                <b>Settled by the rules</b>
                Who gets it, the stage, who is copied, and{' '}
                {count(g.items.length, 'row').toLowerCase()} to write from.
              </p>
              <p>
                <b>Left to the AI</b>
                {g.email ? 'One considerate letter' : 'What to say on the phone'}, in words that
                suit this person and this history.
              </p>
            </div>
            <div className="decide">
              {status?.configured ? (
                <button className="primary" disabled={ahead === 0} onClick={() => prepare()}>
                  {ahead !== undefined
                    ? 'Write it next'
                    : old
                      ? 'Write it again with AI'
                      : 'Write it with AI'}
                </button>
              ) : (
                example && (
                  <button className="primary" onClick={() => set(example)}>
                    Open the saved example
                  </button>
                )
              )}
              {ahead !== undefined && <button onClick={stop}>Leave the line</button>}
              {status?.configured && example && (
                <button onClick={() => set(example)}>Open the saved example</button>
              )}
              {ahead === undefined && <button onClick={writeByHand}>Write it by hand</button>}
            </div>
            {ahead !== undefined && (
              <p className="queued" role="status">
                In line with {ahead === 1 ? 'one letter' : `${ahead} letters`} ahead. One runs at a
                time.
              </p>
            )}
          </div>
        )}
        {fresh?.audit === 'failed' && !run && !editing && (
          <p className="notice">
            The AI audit did not finish, so nothing here is called verified. {fresh.auditError}
          </p>
        )}
        {base.senders.length > 1 && !fresh?.approved && !run && !editing && (
          <div className="questions">
            <label>
              Signed by
              <select
                aria-label="Sender"
                value={opts.sender || base.sender}
                onChange={(e) => setOpts({ ...opts, sender: e.target.value })}
              >
                {base.senders.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          </div>
        )}
        {decide}
        {fresh && !fresh.approved && !fresh.skipped && !fresh.planted && !editing && (
          <AskAI
            g={g}
            columns={columns}
            wishes={wishes}
            run={run}
            limit={status?.seconds}
            review={fresh}
            live={!!status?.configured}
            why={status?.detail}
            onAsk={onAsk}
            onStop={stop}
            onBack={onBack}
          />
        )}
        {fresh?.approved && (
          <div className="mailActions">
            <Finish g={g} draft={fresh.draft} />
          </div>
        )}

        {fresh && fresh.attempts.length > 1 && !run && !editing && (
          <details className="versions">
            <summary>What the checks stopped in the first version</summary>
            {fresh.attempts.slice(0, -1).map((a, i) => (
              <div key={i}>
                {a.draft.sentences.map((s, n) => (
                  <p key={n}>{s.text}</p>
                ))}
                {a.findings.map((f, n) => (
                  <Reason key={n} f={f} />
                ))}
              </div>
            ))}
          </details>
        )}
      </div>
      <Register
        group={g}
        cells={cells}
        columns={columns}
        onCell={setReverse}
        onInspect={inspect}
        onReceive={receive}
      />
      {!editing && draft && (
        <Guard quiet>
          <Threads
            from={refused ? null : focus}
            to={cells}
            watch={(run ? 'run' : '') + (r?.draft.sentences.length ?? 0) + unanswered.length}
          />
        </Guard>
      )}
    </div>
  )
}

/** Gaps in the register that only a person can settle. They come before the letter they hold up. */
function Questions({
  base,
  g,
  opts,
  setOpts,
  locked,
}: {
  base: Chase
  g: Chase
  opts: Choices
  setOpts: (c: Choices) => void
  locked: boolean
}) {
  const conflicts = unsettled(base, {})
  const nobody = g.stage === 'Escalate' && g.email && (!g.cc || opts.cc)
  if (!conflicts.length && !nobody) return null
  return (
    <div className="questions ask" data-settled={!blockers(g, opts).length || undefined}>
      {conflicts.map((i) => (
        <label key={i.id}>
          {i.id} is due before it was requested.
          <select
            aria-label={'Date decision ' + i.id}
            disabled={locked}
            value={
              opts.confirmed?.includes(i.id) ? 'keep' : opts.omit?.includes(i.id) ? 'omit' : ''
            }
            onChange={(e) => {
              const pick = (list: string[] = [], value: string) =>
                e.target.value === value
                  ? [...list.filter((id) => id !== i.id), i.id]
                  : list.filter((id) => id !== i.id)
              setOpts({
                ...opts,
                confirmed: pick(opts.confirmed, 'keep'),
                omit: pick(opts.omit, 'omit'),
              })
            }}
          >
            <option value="">Decide first</option>
            <option value="keep">The due date is right</option>
            <option value="omit">Leave this item out</option>
          </select>
        </label>
      ))}
      {nobody && (
        <>
          <label>
            Nobody is on file to copy.
            <input
              type="email"
              placeholder="Address to copy"
              aria-label="Address to copy"
              disabled={locked}
              value={opts.cc ?? ''}
              onChange={(e) => setOpts({ ...opts, cc: e.target.value, withoutCc: false })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              disabled={locked || !!opts.cc}
              checked={!!opts.withoutCc}
              onChange={(e) => setOpts({ ...opts, withoutCc: e.target.checked })}
            />
            Approve without a copy
          </label>
        </>
      )}
    </div>
  )
}
