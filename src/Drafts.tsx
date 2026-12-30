import { useEffect, useRef, useState } from 'react'
import type { Actions } from './Workspace'

import { api, changeDraft, prepareDraft, ServiceError } from './api'
import type { Wish } from './AskAI'
import { check } from './checker'
import { rankedChases } from './briefData'
import { Compare, ownTone, slot, type Side } from './Compare'
import { formatDate } from './dates'
import { Flag } from './Overview'
import { Desk, type Status } from './Desk'
import { useLeaveWarning } from './leave'
import { Log } from './Log'

import { ended, type Kept } from './kept'
import { savedReview } from './saved'
import { follow, type Run } from './Steps'
import type { Chase, Draft, Report, Tone, Verified } from './types'
import {
  blockers,
  carryKept,
  choose,
  open,
  sameRows,
  stale,
  type Approval,
  type Attempt,
  type Choices,
  type Review,
} from './review'
import './drafts.css'

/** One turn at the AI: write a draft, correct one, or read an edited text a second time. */
type Job = { key: string; from?: Attempt; audit?: Draft; request?: string }
/** A person's second letter, in the other tone, waits beside the first under its own key. */
const personOf = (k: string) => k.replace(/\|(friendly|firm)$/, '')
const toneOf = (k: string) => k.slice(personOf(k).length + 1) as Tone | ''

export function Drafts({
  kept,
  onHistory,
  onExport,
  onOverview,
  report,
  inspect,
  receive,
  book,
  active,
  compare,
  onCompare,
  focusKey,
  options,
  setOptions,
}: {
  kept: React.RefObject<Kept>
  onHistory: (history: Approval[]) => void
  onExport: () => void
  onOverview: () => void
  active: boolean
  compare: boolean
  onCompare: (on: boolean) => void
  receive: (id: string) => void
  focusKey?: string
  options: Record<string, Choices>
  setOptions: React.Dispatch<React.SetStateAction<Record<string, Choices>>>
} & Actions) {
  const [reviews, setReviews] = useState(kept.current.reviews)
  const [runs, setRuns] = useState<Record<string, Run>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  // What the manager asked for on each letter, and what came of it. It stays on screen.
  const [wishes, setWishes] = useState(() => ended(kept.current.wishes))
  const settle = (k: string, part: Partial<Wish>) =>
    setWishes((all) => {
      const list = all[k] ?? []
      return list.length
        ? { ...all, [k]: [...list.slice(0, -1), { ...list.at(-1)!, ...part }] }
        : all
    })
  const [history, setHistory] = useState(kept.current.history)
  useEffect(() => onHistory(history), [history, onHistory])
  // Text nobody has saved yet, kept per person so that opening someone else never loses it.
  const [edits, setEdits] = useState(kept.current.edits)
  useEffect(() => {
    kept.current = { reviews, history, edits, wishes }
  }, [reviews, history, edits, wishes])
  // Nobody is left to read an answer once the page is gone, so the call is stopped.
  const live = useRef(runs)
  live.current = runs
  useEffect(() => () => Object.values(live.current).forEach((r) => r.controller.abort()), [])
  const [status, setStatus] = useState<Status>()
  const [offline, setOffline] = useState('')
  const [key, select] = useState('')

  const [log, openLog] = useState(false)
  const [keysOn, setKeysOn] = useState(false)
  const [keyMessage, setKeyMessage] = useState('')
  const queueRoot = useRef<HTMLDivElement>(null)
  const lastShortcutApproval = useRef<string | null>(null)
  // One call at a time. The line is kept here so that a person you ask for goes to the front.
  const line = useRef<Job[]>([])
  const running = useRef('')
  const [queued, setQueued] = useState<string[]>([])
  const seen = useRef<Chase>(undefined)

  const refresh = (again = false) =>
    (again ? api<Status>('retry', {}) : api<Status>('status'))
      .then((s) => {
        setStatus(s)
        setOffline('')
      })
      .catch((e) => {
        setStatus({ configured: false, label: 'AI offline', seconds: 0, detail: '', others: [] })
        setOffline(e instanceof Error ? e.message : '')
      })
  useEffect(() => {
    if (active) void refresh()
  }, [active])
  useEffect(() => {
    if (active) {
      openLog(false)
      if (focusKey) select(focusKey)
    }
  }, [focusKey, active])

  const groups = report.groups
  const latest = useRef<(k: string) => Chase | undefined>(() => undefined)
  const written = useRef(reviews)
  written.current = reviews
  const current = (k: string) => {
    const g = groups.find((group) => group.key === k)
    return g && choose(g, options[k] ?? {})
  }
  latest.current = (k) => {
    const g = current(personOf(k))
    const tone = toneOf(k)
    return g && tone && tone !== ownTone(g) ? { ...g, tone } : g
  }
  // A draft being written from rows that have just changed is no use to anyone, so stop it.
  useEffect(() => {
    for (const run of Object.values(runs))
      if (!sameRows(run.source, latest.current(run.source.key))) run.controller.abort()
  }, [report, options])
  const put = (k: string, r: Review) => setReviews((all) => ({ ...all, [k]: r }))
  const edit = (k: string, draft?: Draft) => setEdits((all) => ({ ...all, [k]: draft }))

  function ask(jobs: Job[], front = false) {
    const asked = jobs.filter((j) => j.key !== running.current)
    const others = line.current.filter((l) => !asked.some((a) => a.key === l.key))
    // Something else was asked of the same letter, so a request still in line will never run.
    for (const l of line.current)
      if (l.request && !others.includes(l))
        settle(l.key, { state: 'cancelled', why: 'You did something else with this letter first.' })
    line.current = front ? [...asked, ...others] : [...others, ...asked]
    void next()
  }
  const leave = (keys?: string[]) => {
    for (const l of line.current)
      if (l.request && (!keys || keys.includes(l.key))) settle(l.key, { state: 'cancelled' })
    line.current = keys ? line.current.filter((l) => !keys.includes(l.key)) : []
    setQueued(line.current.map((l) => l.key))
  }
  async function next() {
    if (!running.current) {
      const job = line.current.shift()
      // The register may have changed while this person waited, so read it again now.
      const group = job && latest.current(job.key)
      if (job && group) {
        running.current = job.key
        // A correction or a second reading keeps the tone the letter already has.
        const kept = (job.from || job.audit || job.request) && written.current[job.key]?.source.tone
        const g = kept ? { ...group, tone: kept } : group
        void (
          job.request
            ? change(job.key, g, job.request)
            : job.audit
              ? reread(job.key, g, job.audit)
              : prepare(job.key, g, job.from)
        ).finally(() => {
          running.current = ''
          void next()
        })
      } else if (job) return next()
    }
    setQueued(line.current.map((l) => l.key))
  }
  /** What failed, and whether anyone further down the line can still be served. */
  function failed(k: string, e: unknown) {
    const message = e instanceof Error ? e.message : 'That did not work. Try again.'
    setErrors((all) => ({ ...all, [k]: message }))
    const kind = e instanceof ServiceError ? e.kind : ''
    // One slow or unreadable answer is about this draft. The rest are about the AI tool itself.
    if (['offline', 'signed-out', 'limit', 'not-installed'].includes(kind)) {
      setOffline(message)
      leave()
      void api<Status>('status').then(setStatus, () => {})
    }
  }
  async function prepare(k: string, g: Chase, from?: Attempt) {
    const before = from && written.current[k]
    const controller = new AbortController()
    setErrors((e) => ({ ...e, [k]: '' }))
    setRuns((r) => ({
      ...r,
      [k]: { source: g, since: Date.now(), pass: 1, steps: {}, controller },
    }))
    try {
      const result = await prepareDraft(
        g,
        (event) =>
          setRuns((r) =>
            r[k]
              ? {
                  ...r,
                  [k]: {
                    ...r[k],
                    ...follow(r[k], event),
                    ...(event.type === 'draft' ? { draft: event.draft } : {}),
                  },
                }
              : r,
          ),
        controller.signal,
        from,
        before?.asked?.join(' '),
      )
      const { attempts, correctionError, ...outcome } = result
      if (correctionError && before) {
        // Nothing new was written, so the letter stays exactly as it was, planted mistake included.
        void api<Status>('status').then(setStatus, () => {})
        setErrors((e) => ({ ...e, [k]: `The correction did not finish. ${correctionError}` }))
        return
      }
      const last = attempts.at(-1)
      if (!last) throw new Error('The AI sent back no letter. Try again.')
      const planted = before?.planted && before.draft.sentences[before.planted.index].text
      const still = last.draft.sentences.findIndex((s) => s.text === planted)
      put(k, {
        source: g,
        mode: 'AI',
        ...outcome,
        ...last,
        // A version that the test button spoiled is not something the AI wrote.
        attempts: planted ? attempts.slice(1) : attempts,
        repaired: !!planted && still < 0,
        planted:
          planted && still >= 0 ? { index: still, before: before.planted!.before } : undefined,
        asked: before?.asked,
        // A correction changes a sentence or two. A saved letter is still a saved letter.
        ...(before?.mode === 'Saved'
          ? {
              mode: 'Saved' as const,
              savedAt: before.savedAt,
              edited: true,
              calls: [...(before.calls ?? []).filter((c) => c.job === 'draft'), ...outcome.calls],
            }
          : {}),
      })
      setOffline('')
      if (correctionError)
        setErrors((e) => ({ ...e, [k]: `The correction did not finish. ${correctionError}` }))
    } catch (e) {
      if (controller.signal.aborted) return
      failed(k, e)
    } finally {
      setRuns(({ [k]: _, ...rest }) => rest)
    }
  }
  /**
   * A change the manager asked for. The letter on the page is only replaced by a version that
   * passed both checks, so whatever goes wrong here, the letter is still there.
   */
  async function change(k: string, g: Chase, request: string) {
    const before = written.current[k]
    if (!before || stale(before, g))
      return settle(k, { state: 'cancelled', why: 'The register changed before this began.' })
    const controller = new AbortController()
    settle(k, { state: 'running', before })
    setRuns((r) => ({
      ...r,
      [k]: { source: g, since: Date.now(), pass: 1, steps: {}, asked: true, controller },
    }))
    try {
      const result = await changeDraft(
        g,
        before.draft,
        request,
        (event) => setRuns((r) => (r[k] ? { ...r, [k]: { ...r[k], ...follow(r[k], event) } } : r)),
        controller.signal,
      )
      if (controller.signal.aborted) return settle(k, { state: 'cancelled' })
      setOffline('')
      if (result.outcome === 'refused')
        return settle(k, { state: 'refused', why: result.reason, cell: result.cell })
      if (result.outcome === 'stopped')
        return settle(k, { state: 'stopped', tried: result.draft, findings: result.findings })
      if (result.outcome === 'unread') return settle(k, { state: 'unread', why: result.reason })
      const { draft, at, calls, ms } = result
      put(k, {
        ...before,
        draft,
        findings: [],
        audit: 'done',
        auditError: undefined,
        approved: false,
        acknowledged: false,
        edited: true,
        repaired: false,
        asked: [...(before.asked ?? []), request],
        calls: [...(before.calls ?? []).filter((c) => c.job === 'draft'), ...calls],
      })
      settle(k, { state: 'changed', after: draft, at, seconds: Math.round(ms / 1000) })
    } catch (e) {
      if (controller.signal.aborted) return settle(k, { state: 'cancelled' })
      failed(k, e)
      setErrors((all) => ({ ...all, [k]: '' }))
      settle(k, { state: 'failed', why: e instanceof Error ? e.message : 'Try again.' })
    } finally {
      setRuns(({ [k]: _, ...rest }) => rest)
    }
  }
  /** The AI audit of a text a person wrote or edited. The rules have already passed it. */
  async function reread(k: string, g: Chase, draft: Draft) {
    const controller = new AbortController()
    const at = (step: 'read' | 'rules' | 'audit', state: 'start' | 'done') =>
      ({ type: 'step', step, state, pass: 1, note: String(g.items.length) }) as const
    setRuns((r) => ({
      ...r,
      [k]: {
        source: g,
        since: Date.now(),
        pass: 1,
        auditOnly: true,
        steps: {
          read: at('read', 'done'),
          rules: at('rules', 'done'),
          audit: at('audit', 'start'),
        },
        controller,
      },
    }))
    // Edited again in the meantime? Then this answer is about a text that is gone.
    const answer = (part: Partial<Review>) =>
      setReviews((all) => (all[k]?.draft === draft ? { ...all, [k]: { ...all[k], ...part } } : all))
    try {
      const found = await api<Verified>(
        'verify',
        { group: g, draft, request: written.current[k]?.asked?.join(' ') },
        controller.signal,
      )
      setReviews((all) => {
        const r = all[k]
        if (r?.draft !== draft) return all
        const wrote = r.calls?.filter((c) => c.job === 'draft') ?? []
        return {
          ...all,
          [k]: {
            ...r,
            ...found,
            findings: carryKept(r, draft, found.findings),
            calls: [...wrote, ...found.calls],
          },
        }
      })
    } catch (e) {
      if (controller.signal.aborted) return
      answer({ audit: 'failed', auditError: e instanceof Error ? e.message : '' })
      failed(k, e)
    } finally {
      setRuns(({ [k]: _, ...rest }) => rest)
    }
  }
  /** The rules answer at once. The AI audit waits its turn, and nobody has to wait for it. */
  function save(g: Chase, draft: Draft) {
    // Words written over a draft that no longer fits the rows are the manager's own.
    const last = reviews[g.key]
    const before = last && !stale(last, g) ? last : undefined
    const text = { ...draft, sentences: draft.sentences.filter((s) => s.text.trim()) }
    const findings = carryKept(
      before,
      text,
      check(g, text).map((f) => ({ ...f, source: 'rule' as const })),
    )
    const next: Review = {
      source: before?.source.tone ? { ...g, tone: before.source.tone } : g,
      mode: before?.mode ?? 'Manual',
      edited: true,
      savedAt: before?.savedAt,
      asked: before?.asked,
      attempts: before?.attempts ?? [],
      calls: before?.calls?.filter((c) => c.job === 'draft'),
      draft: text,
      findings,
      audit: open({ findings } as Review).length ? 'skipped' : 'none',
    }
    put(g.key, next)
    edit(g.key)
    setErrors((e) => ({ ...e, [g.key]: '' }))
    if (status?.configured && next.audit === 'none') ask([{ key: g.key, audit: text }], true)
  }
  const withdraw = (k: string) => {
    if (lastShortcutApproval.current === k) lastShortcutApproval.current = null
    setReviews((all) => ({ ...all, [k]: { ...all[k], approved: false } }))
    setHistory((h) => {
      const last = h.findIndex((a) => a.group.key === k && !a.withdrawn)
      return h.map((a, i) => (i === last ? { ...a, withdrawn: true } : a))
    })
  }

  const state = (g: Chase) => {
    const r = reviews[g.key]
    const run = runs[g.key]
    if (edits[g.key]) return 'Editing'
    if (run?.asked) return 'Changing'
    if (run) return run.auditOnly || run.steps.draft?.state === 'done' ? 'Checking' : 'Writing'
    if (queued.includes(g.key)) return 'In line'
    if (!r) return g.email ? 'To write' : 'To call'
    if (stale(r, current(g.key))) return 'Out of date'
    if (r.approved) return 'Approved'
    if (r.skipped) return 'Skipped'
    if (open(r).length || r.planted) return 'Problem found'
    if (blockers(current(g.key) ?? g, options[g.key] ?? {}).length) return 'Needs you'
    if (r.mode === 'Saved' && !r.edited) return 'Example'
    if (r.findings.length) return 'Kept by you'
    return r.audit === 'done' ? 'Verified' : 'Rules passed'
  }
  // Someone whose items have all been received leaves the list. Their approval stays in the log.
  const gone = seen.current?.key === key ? seen.current : undefined
  const selected = groups.find((g) => g.key === key) ?? gone ?? groups[0]
  if (groups.includes(selected)) seen.current = selected
  const outdated = groups.filter((g) => state(g) === 'Out of date')
  // An approval counts while it stands. If the rows change under it, that person is left to do again.
  const standing = history.filter((a) => {
    const g = groups.find((one) => one.key === a.group.key)
    return !a.withdrawn && (!g || state(g) === 'Approved')
  })
  const approved = new Set(standing.map((a) => a.group.key)).size
  const empty = (g: Chase) => !reviews[g.key] && !edits[g.key]
  const undrafted = (list: Chase[]) =>
    list
      .filter((g) => empty(g) || (reviews[g.key]?.mode === 'Saved' && !reviews[g.key].edited))
      .map((g) => g.key)
      .filter((k) => current(k) && !runs[k] && !queued.includes(k))
  const waiting = undrafted(groups)
  // Without an AI tool, real drafts from an earlier run can be opened instead. Always labelled.
  const examples = status?.configured
    ? []
    : groups.flatMap((g) => (empty(g) ? (savedReview(current(g.key)) ?? []) : []))
  const ready = groups.filter((g) =>
    ['Verified', 'Problem found', 'Needs you'].includes(state(g)),
  ).length
  const now = groups.find((g) => Object.keys(runs).some((k) => personOf(k) === g.key))
  const skipped = groups.filter((g) => state(g) === 'Skipped').length
  // Someone whose items all came in has left the list, but was still one of the people to settle.
  const everyone = new Set([...groups.map((g) => g.key), ...standing.map((a) => a.group.key)]).size
  // After an approval, the person who most needs a chase and has not had one yet.
  const urgency: Record<string, number> = { Escalate: 3, 'Reminder 2': 2, 'Reminder 1': 1 }
  const upNext = rankedChases(report)
    .sort((a, b) => urgency[b.stage] - urgency[a.stage])
    .find((g) => g.key !== selected?.key && !['Approved', 'Skipped'].includes(state(g)))
  const go = (g: Chase) => {
    // With no AI to write one, the letter that is already there is opened on the way.
    const saved = !status?.configured && empty(g) ? savedReview(current(g.key)) : undefined
    if (saved) put(g.key, saved)
    select(g.key)
    window.scrollTo(0, 0)
  }
  const left = groups.filter((g) => !['Approved', 'Skipped'].includes(state(g))).length
  // Untouched saved examples can be opened again. Everything else here would be gone.
  useLeaveWarning(
    history.length > 0 ||
      Object.values(edits).some(Boolean) ||
      Object.keys(runs).length > 0 ||
      Object.values(options).some((o) =>
        Object.values(o).some((v) => (Array.isArray(v) ? v.length : v)),
      ) ||
      Object.values(reviews).some((r) => r.mode !== 'Saved' || r.edited || r.skipped),
  )
  const down = !!status && (!status.configured || (!!offline && !now))
  // Once there are letters on screen, the notice shrinks so that they get the room.
  const quiet =
    down &&
    !!status &&
    !status.others.some((o) => /limit/.test(o.why)) &&
    !!Object.keys(reviews).length

  // Shortcuts invoke the same enabled controls used by the pointer. They never recreate the
  // approval rules, and are inactive while the user is in another mode or editing a field.
  useEffect(() => {
    if (!keysOn || !active || compare || log) return
    const handle = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      )
        return
      const target = event.target as HTMLElement | null
      if (
        target?.closest(
          'input, textarea, select, button, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="dialog"]',
        )
      )
        return
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return
      if (Object.values(edits).some(Boolean)) return
      const k = event.key.toLowerCase()
      if (!['j', 'k', 'a', 's', 'e', 'u'].includes(k)) return
      const index = selected ? groups.findIndex((g) => g.key === selected.key) : -1
      const next = () => {
        if (index >= 0 && index < groups.length - 1) select(groups[index + 1].key)
      }
      if (k === 'j' || k === 'k') {
        const n = index + (k === 'j' ? 1 : -1)
        if (index >= 0 && n >= 0 && n < groups.length) {
          event.preventDefault()
          select(groups[n].key)
          setKeyMessage(`Reviewing ${groups[n].name}.`)
        }
        return
      }
      if (k === 'u') {
        const prior = lastShortcutApproval.current
        if (
          prior &&
          reviews[prior]?.approved &&
          history.some((a) => a.group.key === prior && !a.withdrawn)
        ) {
          event.preventDefault()
          withdraw(prior)
          select(prior)
          lastShortcutApproval.current = null
          setKeyMessage('Last shortcut approval taken back.')
        }
        return
      }
      if (index < 0 || !selected) return
      const action = k === 'a' ? 'approve' : k === 's' ? 'skip' : 'edit'
      const button = queueRoot.current?.querySelector<HTMLButtonElement>(
        `[data-queue-action="${action}"]`,
      )
      if (!button || button.disabled) {
        setKeyMessage(
          `${action === 'approve' ? 'Approval' : action === 'skip' ? 'Skip' : 'Edit'} is not available for this draft.`,
        )
        return
      }
      event.preventDefault()
      button.click()
      if (k === 'a') {
        lastShortcutApproval.current = selected.key
        setKeyMessage(`Approved ${selected.name}.`)
        next()
      } else if (k === 's') {
        setKeyMessage(`Skipped ${selected.name}.`)
        next()
      } else setKeyMessage(`Editing ${selected.name}.`)
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [keysOn, active, compare, log, edits, selected, groups, reviews, history])

  /** Put the chosen letter on the person's own page. The other one stays beside it. */
  const use = ({ g, tone, review }: Side) => {
    if (!review) return
    const main = reviews[g.key]
    if (main !== review) {
      const mine = main && !stale(main, g)
      const byHand = mine && (main.edited || main.mode === 'Manual')
      if (byHand && !confirm(`Replace the letter you edited for ${g.name}?`)) return
      if (main?.approved) withdraw(g.key)
      // A letter still on its way to this page would write over the one just chosen.
      leave([g.key])
      runs[g.key]?.controller.abort()
      setReviews((all) => {
        const next = { ...all, [g.key]: review }
        const other = tone === 'friendly' ? 'firm' : 'friendly'
        delete next[slot(g.key, tone)]
        if (mine && !byHand) next[slot(g.key, other)] = { ...main, approved: false }
        return next
      })
    }
    select(g.key)
    onCompare(false)
    window.scrollTo(0, 0)
  }

  const settled = !!selected && !!reviews[selected.key]?.approved && state(selected) === 'Approved'
  useEffect(() => {
    if (!active || compare || log || !settled || !upNext) return
    const one = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement | null
      if (e.key.toLowerCase() !== 'n' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      if (at?.closest('input, textarea, select, [contenteditable]')) return
      if (document.querySelector('dialog[open]')) return
      e.preventDefault()
      go(upNext)
    }
    window.addEventListener('keydown', one)
    return () => window.removeEventListener('keydown', one)
  })

  const panel = (g: Chase) => (
    <Desk
      columns={book.columns}
      key={g.key}
      base={g}
      current={current(g.key)}
      review={reviews[g.key]}
      run={runs[g.key]}
      error={
        errors[g.key] && (errors[g.key] === offline ? 'This one did not finish.' : errors[g.key])
      }
      opts={options[g.key] ?? {}}
      status={status}
      editing={edits[g.key]}
      edit={(draft) => {
        // The words are about to change by hand, so a request about the old ones is dropped.
        if (draft && wishes[g.key]?.at(-1)?.state === 'waiting') leave([g.key])
        edit(g.key, draft)
      }}
      save={save}
      setOpts={(c) => {
        setOptions((o) => ({ ...o, [g.key]: c }))
        // A decision the approval rested on has changed, so it has to be given again.
        if (reviews[g.key]?.approved) withdraw(g.key)
      }}
      set={(r) => put(g.key, r)}
      clearError={() => setErrors((e) => ({ ...e, [g.key]: '' }))}
      ahead={queued.indexOf(g.key) < 0 ? undefined : queued.indexOf(g.key) + (now ? 1 : 0)}
      busyWith={now?.name}
      prepare={(from) => ask([{ key: g.key, from }], true)}
      wishes={wishes[g.key] ?? []}
      onAsk={(request) => {
        setWishes((all) => ({
          ...all,
          [g.key]: [
            ...(all[g.key] ?? []),
            { request, state: 'waiting', before: reviews[g.key] } as Wish,
          ],
        }))
        ask([{ key: g.key, request }], true)
      }}
      onBack={(w) => {
        put(g.key, w.before)
        setWishes((all) => ({
          ...all,
          [g.key]: all[g.key].map((one) => (one === w ? { ...one, undone: true } : one)),
        }))
      }}
      stop={() => (runs[g.key] ? runs[g.key].controller.abort() : leave([g.key]))}
      next={
        upNext && {
          name: upNext.name,
          why: `${upNext.items.length} ${upNext.items.length === 1 ? 'item' : 'items'}, up to ${Math.max(...upNext.items.map((i) => i.late ?? 0))} days late`,
        }
      }
      onNext={() => upNext && go(upNext)}
      onExport={onExport}
      onOverview={onOverview}
      approve={(a) => {
        leave([g.key])
        setHistory((h) => [
          { ...a, audit: reviews[g.key]?.audit, findings: reviews[g.key]?.findings },
          ...h,
        ])
      }}
      withdraw={() => withdraw(g.key)}
      inspect={inspect}
      receive={(id) => {
        select(g.key)
        receive(id)
      }}
    />
  )

  return (
    <div hidden={!active} className="drafts" ref={queueRoot}>
      <style>{`.drafts .key-queue{padding:12px 18px;border-bottom:1px solid #c9c5b9;background:#f4f1e9;color:#24221f;display:flex;align-items:center;gap:16px;flex-wrap:wrap;font-size:13px}.drafts .key-queue button{border:1px solid #bd421f;color:#bd421f;background:transparent;padding:7px 11px;cursor:pointer}.drafts .key-queue button[aria-pressed=true]{background:#bd421f;color:white}.drafts .key-queue progress{accent-color:#bd421f;width:120px;height:7px}.drafts .key-queue small{color:#59574f}.drafts .key-queue kbd{font-weight:bold;color:#bd421f}.drafts .key-queue [role=status]{min-width:1px}@media(max-width:700px){.drafts .key-queue{gap:9px}.drafts .key-queue small{width:100%}}`}</style>
      <div className="draftbar">
        <div className="switch" role="group" aria-label="Layout">
          <button
            aria-pressed={!compare && !log}
            onClick={() => {
              openLog(false)
              onCompare(false)
            }}
          >
            One person
          </button>
          <button
            aria-pressed={compare && !log}
            onClick={() => {
              if (!compare && selected) select(selected.key)
              openLog(false)
              onCompare(true)
            }}
          >
            Friendly beside firm
          </button>
          <button aria-pressed={log} onClick={() => openLog(true)}>
            Approved {approved > 0 && approved}
          </button>
        </div>
        <span className="tally" role="img" aria-label={`${approved} of ${everyone} approved`}>
          <i style={{ transform: `scaleX(${everyone ? approved / everyone : 0})` }} />
        </span>
        <p>
          {now ? (
            <>
              <b className="busy">
                {runs[now.key]?.asked ? 'Changing the letter to' : 'Writing to'} {now.name}
              </b>
              {queued.length > 0 && `, ${queued.length} in line`}
              {ready > 0 && `, ${ready} ready to review`}.
            </>
          ) : (
            `${approved} of ${everyone} approved${skipped ? `, ${skipped} skipped` : ''}.${quiet ? '' : ' Threadline never sends anything.'}`
          )}
          {quiet && (
            <span className="offpill" role="status">
              AI offline
              <button onClick={() => void refresh(true)}>Try again</button>
            </span>
          )}
          {outdated.length > 0 && <b> Out of date: {outdated.map((g) => g.name).join(', ')}.</b>}
        </p>
        {queued.length > 0 ? (
          <button className="outline" onClick={() => leave()}>
            Stop after this one
          </button>
        ) : log || compare ? null : status?.configured ? (
          waiting.length > 0 && (
            <button className="outline" onClick={() => ask(waiting.map((key) => ({ key })))}>
              {waiting.length === groups.length
                ? `Write all ${groups.length}`
                : `Write the other ${waiting.length}`}
            </button>
          )
        ) : (
          examples.length > 0 && (
            <button
              className="outline"
              onClick={() => examples.forEach((r) => put(r.source.key, r))}
            >
              {`Open ${examples.length === groups.length ? `all ${examples.length}` : examples.length} saved examples`}
            </button>
          )
        )}
      </div>

      {down && !quiet && (
        <div className="offline" role="status">
          <p>
            <b>AI offline.</b> No live AI is connected here. The saved examples are real letters
            that AI wrote earlier, shown with what the checks said.
          </p>
          <details>
            <summary>Connection details</summary>
            <span>{offline || status.detail}</span>
            {status.others.map((o) => (
              <span key={o.label}>
                {o.label}: {o.why}
              </span>
            ))}
          </details>
          <button onClick={() => void refresh(true)}>Try again</button>
        </div>
      )}

      {log ? (
        <Log history={history} current={current} />
      ) : compare ? (
        <Compare
          groups={groups.flatMap((g) => current(g.key) ?? [])}
          letters={reviews}
          runs={runs}
          errors={errors}
          queued={queued}
          status={status}
          chosen={key}
          onChoose={select}
          write={(list) => ask(list.map((side) => ({ key: side.slot })))}
          stop={(slots) =>
            slots.forEach((k) => (runs[k] ? runs[k].controller.abort() : leave([k])))
          }
          use={use}
        />
      ) : selected ? (
        <div className="queue">
          <nav aria-label="People to follow up">
            <h2>
              Letters <small>{groups.length}</small>
            </h2>
            {groups.map((g) => {
              const s = state(g)
              return (
                <button
                  key={g.key}
                  aria-pressed={g.key === selected.key}
                  onClick={() => select(g.key)}
                >
                  <span>{g.name}</span>
                  {s !== 'To write' && <small data-state={s}>{s}</small>}
                  <Flag issues={report.issues.filter((i) => i.key === g.key)} />
                </button>
              )
            })}
          </nav>
          {
            <div className="key-queue" aria-label="Keyboard review queue">
              <button
                aria-pressed={keysOn}
                title="Review with the keyboard"
                onClick={(event) => {
                  setKeysOn(!keysOn)
                  setKeyMessage('')
                  event.currentTarget.blur()
                }}
              >
                {keysOn ? 'Keyboard review on' : 'Shortcuts'}
              </button>
              <progress
                value={groups.length - left}
                max={groups.length || 1}
                aria-label="Review progress"
              />
              {keysOn && (
                <span>
                  {groups.length - left} of {groups.length} reviewed
                </span>
              )}
              {keysOn && (
                <small>
                  <kbd>J</kbd> next &nbsp; <kbd>K</kbd> previous &nbsp; <kbd>A</kbd> approve &nbsp;{' '}
                  <kbd>S</kbd> skip &nbsp; <kbd>E</kbd> edit &nbsp; <kbd>U</kbd> undo approval
                </small>
              )}
              <span role="status">{keyMessage}</span>
            </div>
          }
          {groups.includes(selected) ? (
            panel(selected)
          ) : (
            <Done person={selected} report={report} next={groups[0]} onNext={select} />
          )}
        </div>
      ) : (
        <p>Nobody to chase on {formatDate(book.settings.today, true)}.</p>
      )}
    </div>
  )
}

/** The person has left the list: say why, and where the manager can go next. */
function Done({
  person,
  report,
  next,
  onNext,
}: {
  person: Chase
  report: Report
  next?: Chase
  onNext: (key: string) => void
}) {
  const rows = person.items.map((i) => report.rows.find((r) => r.id === i.id))
  const received = rows.every((r) => r?.stage === 'Received')
  const overdue = report.rows.filter((r) => r.overdue).length
  return (
    <section className="done">
      <h1>
        {received
          ? `${person.name} is off the list`
          : `${person.name} is not due a chase under the current rules`}
      </h1>
      <p>
        {received
          ? `${rows.length === 1 ? `${person.items[0].title} was` : `All ${rows.length} items were`} marked received. `
          : ''}
        {overdue} items are still overdue, with {report.groups.length} people to chase.
      </p>
      {next && (
        <button className="primary" onClick={() => onNext(next.key)}>
          Next, {next.name}
        </button>
      )}
    </section>
  )
}
