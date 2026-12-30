import { city } from './city'
import { flagId } from './validation'
import { ExportView } from './ExportView'
import { CityContext } from './CityContext'
import { Replies } from './ReplyPanel'
import { STAGE } from './plain'
import { Results } from './Results'
import './results.css'
import { Drafts } from './Drafts'
import { nothingKept, onlyApproved } from './kept'
import { Timeline } from './Timeline'
import { Evidence, saveDue } from './Evidence'
import { CrossSection } from './CrossSection'
import { Overview } from './Overview'
import { Brief } from './Brief'
import type { Approval } from './review'
import { Brand } from './Brand'
import { useState, useMemo, useEffect, useRef } from 'react'
import type { Loaded } from './main'
import type { Book, Result, Report, Chase, Issue } from './types'
import type { Choices } from './review'
import { analyze } from './engine'
import { compare, receive } from './changes'
import { dayNumber, formatDate } from './dates'
import { useLeaveWarning } from './leave'
import { useReturnFocus } from './focus'
import { calm, openingMs } from './motion'
import { Guard } from './Guard'

export type Actions = {
  book: Book
  report: Report
  inspect: (id: string) => void
  apply: (book: Book, message: string) => void
}
const VIEWS = ['Overview', 'Drafts', 'Needs attention'] as const
const MORE = ['Replies', 'Evaluation'] as const
type View = (typeof VIEWS)[number] | (typeof MORE)[number]

export function Workspace({
  loaded,
  picker,
}: {
  loaded: Loaded
  picker: React.ReactNode
  reload?: () => void
}) {
  const [preview, showPreview] = useState(false)
  const [approvals, onHistory] = useState<Approval[]>([])
  const kept = useRef(nothingKept())
  const [exportError, notify] = useState('')
  const [exporting, start] = useState(false)
  async function download() {
    notify('')
    start(true)
    try {
      const { writeBook } = await import('./workbook')
      const bytes = await writeBook(loaded.bytes, book, approvals)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(
        new Blob([bytes], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      )
      a.download = loaded.name.replace(/\.xlsx$/i, '') + '-updated.xlsx'
      a.click()
      setExported(book)
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not export this workbook.')
    } finally {
      start(false)
    }
  }
  // Keep a window's address stable through edits and undo.
  const buildings = useMemo(() => city(analyze(loaded.book).rows), [loaded.book])
  // Once for each workbook. Any press or key ends it at once and still does what it was meant to do.
  const [opening, setOpening] = useState(() => !calm())
  useEffect(() => {
    if (!opening) return
    const end = () => setOpening(false)
    const late = analyze(loaded.book).rows.filter((r) => r.overdue).length
    const t = setTimeout(end, openingMs(late))
    window.addEventListener('pointerdown', end, true)
    window.addEventListener('keydown', end, true)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pointerdown', end, true)
      window.removeEventListener('keydown', end, true)
    }
  }, [opening])
  const [timeline, setTimeline] = useState([{ book: loaded.book, message: '' }])
  const [view, setView] = useState<View>('Overview')
  const [layout, setLayout] = useState(
    new URLSearchParams(location.search).get('layout') || 'Sites',
  )
  const [wasLate, setWasLate] = useState(false)
  const [justClosed, setJustClosed] = useState('')
  useEffect(() => {
    if (justClosed) {
      const t = setTimeout(() => setJustClosed(''), 5200)
      return () => clearTimeout(t)
    }
  }, [justClosed])
  const [side, setSide] = useState(false)
  const [replaying, setReplaying] = useState(false)
  const [selected, setSelected] = useState(loaded.book.items[0]?.id || '')
  const [inspecting, inspect] = useState('')
  const [focusKey, setFocusKey] = useState('')
  // What the manager decided about gaps in the register, per person.
  const [options, setOptions] = useState<Record<string, Choices>>({})
  const [settings, showSettings] = useState(false)
  const [intervalOpen, setIntervalOpen] = useState(false)
  const [list, setList] = useState<{ title: string; rows: Result[] } | null>(null)
  const current = timeline.at(-1)
  const book = current?.book || loaded.book
  const message = current?.message || ''
  const undo = () => {
    setJustClosed('')
    setTimeline((history) => (history.length > 1 ? history.slice(0, -1) : history))
  }
  // An export keeps the register changes, so only what has changed since then can be lost.
  const [exported, setExported] = useState(loaded.book)
  useLeaveWarning(book !== exported)
  const report = useMemo(() => analyze(book), [book])
  const row = report.rows.find((r) => r.id === inspecting)
  const apply = (next: Book, note: string) => {
    setTimeline((history) => [...history.slice(-49), { book: next, message: note }])
  }
  const actions = { book, report, inspect, apply }
  const unsettled = report.issues.filter((issue) => !settled(issue, options[issue.key])).length
  const late = report.rows.filter((r) => r.overdue)
  const focusRow = report.rows.find((item) => item.id === selected) || late[0] || report.rows[0]
  const replay = view === 'Overview' && replaying && !!focusRow
  useEffect(() => {
    document.body.classList.toggle('section', replay)
    return () => document.body.classList.remove('section')
  }, [replay])
  const goto = (next: View) => {
    setOpening(false)
    if (next === 'Overview') setLayout('Sites')
    setView(next)
    setReplaying(false)
    window.scrollTo(0, 0)
  }
  const openPerson = (key: string) => {
    setFocusKey(key)
    setSide(false)
    goto('Drafts')
  }
  const openReplay = (id: string) => {
    setSelected(id)
    inspect('')
    setView('Overview')
    setReplaying(true)
    window.scrollTo(0, 0)
  }
  const openItem = (id: string) => {
    setSelected(id)
    const group = report.groups.find((entry) => entry.items.some((member) => member.id === id))
    if (group) openPerson(group.key)
    else inspect(id)
  }
  const mark = (id: string) => {
    setSelected(id)
    setOpening(false)
    setWasLate(late.some((i) => i.id === id))
    setJustClosed(id)
    apply(receive(book, id), `${id} marked received`)
  }
  const gapNote = (gap: number) => `Now ${gap} days between reminders`
  const changeGap = (gap: number) => {
    if (gap === book.settings.gap) return
    const next = { book: { ...book, settings: { ...book.settings, gap } }, message: gapNote(gap) }
    setTimeline((history) => {
      // Dragging passes through every day on the way. All of it is one change, with one Undo.
      const last = history.at(-1)
      const dragging = !!last && last.message === gapNote(last.book.settings.gap)
      const before = dragging ? history.slice(0, -1) : history
      const back = dragging && before.at(-1)?.book.settings.gap === gap
      return back ? before : [...before.slice(-49), next]
    })
  }
  const asOf = (
    <span title={loaded.name}>
      <b>{formatDate(book.settings.today, true)}</b>
    </span>
  )
  return (
    <>
      <header>
        <Brand onClick={() => goto('Overview')} />
        <nav aria-label="Main">
          {VIEWS.map((item) => (
            <button key={item} aria-pressed={view === item} onClick={() => goto(item)}>
              {item === 'Drafts' ? 'Letters' : item}
              {item === 'Needs attention' && unsettled > 0 && (
                <span className="nav-count">{unsettled}</span>
              )}
            </button>
          ))}
          <More view={view} goto={goto} rules={() => showSettings(true)} />
        </nav>
        <div className="meta">
          {timeline.length > 1 ? (
            <Changed key={timeline.length} message={message} onUndo={undo}>
              {asOf}
            </Changed>
          ) : (
            asOf
          )}
          <button onClick={() => showPreview(true)} disabled={exporting}>
            {exporting ? 'Preparing' : 'Export'}
          </button>
          {picker}
        </div>
      </header>
      <CityContext.Provider value={buildings}>
        {preview && (
          <Guard way={{ label: 'Close it', go: () => showPreview(false) }}>
            <ExportView
              book={book}
              approvals={approvals}
              close={() => showPreview(false)}
              download={download}
              busy={exporting}
              error={exportError}
            />
          </Guard>
        )}
        <main className="shell" data-opening={opening || undefined}>
          {exportError && (
            <p className="notice" role="alert">
              {exportError}
            </p>
          )}
          {settings && (
            <Modal label="Reminder rules" onClose={() => showSettings(false)}>
              <SettingsPanel {...actions} initial={loaded.book} close={() => showSettings(false)} />
            </Modal>
          )}
          {view === 'Overview' && !replay && (
            <Guard way={{ label: 'Go to Letters', go: () => goto('Drafts') }}>
              <Overview
                justClosed={justClosed}
                wasLate={wasLate}
                layout={layout}
                change={(layout) => {
                  setOpening(false)
                  setLayout(layout)
                }}
                report={report}
                book={book}
                inspect={(id) => {
                  setSelected(id)
                  inspect(id)
                }}
                openPerson={openPerson}
                mark={mark}
                replay={openReplay}
                attention={() => goto('Needs attention')}
                scores={() => goto('Evaluation')}
                compare={() => {
                  setFocusKey(
                    report.groups.find(
                      (g) => g.email && g.items.length === 1 && g.stage === 'Reminder 2',
                    )?.key ?? '',
                  )
                  setSide(true)
                  goto('Drafts')
                }}
                onSoon={(rows) => setList({ title: 'Coming due', rows })}
              />
              {layout === 'Brief' && (
                <Brief report={report} onSelect={inspect} onDraft={openPerson} />
              )}
              {layout === 'Timeline' && (
                <Timeline
                  book={book}
                  report={report}
                  selected={
                    late.some((item) => item.id === selected) ? selected : late[0]?.id || ''
                  }
                  onSelect={setSelected}
                  onOpen={openItem}
                  onProject={(project) =>
                    setList({
                      title: project,
                      rows: late.filter((item) => item.project === project),
                    })
                  }
                  onPerson={openPerson}
                  onStage={(stage) =>
                    setList({
                      title: STAGE[stage] ?? stage,
                      rows: late.filter((item) => item.stage === stage),
                    })
                  }
                  onGap={changeGap}
                  onReceive={mark}
                  onInterval={() => setIntervalOpen(true)}
                  onEvidence={inspect}
                />
              )}
            </Guard>
          )}
          {replay && (
            <Guard way={{ label: 'Back to the overview', go: () => setReplaying(false) }}>
              <CrossSection
                book={book}
                report={report}
                row={focusRow}
                onBack={() => setReplaying(false)}
                onReceive={mark}
              />
            </Guard>
          )}
          <div hidden={view !== 'Replies'}>
            <Guard
              hidden={view !== 'Replies'}
              way={{ label: 'Go to the overview', go: () => goto('Overview') }}
            >
              <Replies {...actions} />
            </Guard>
          </div>
          <Guard
            hidden={view !== 'Drafts'}
            onAgain={(times) => {
              if (times > 1) kept.current = onlyApproved(kept.current)
            }}
            way={{ label: 'Go to the overview', go: () => goto('Overview') }}
          >
            <Drafts
              {...actions}
              kept={kept}
              onHistory={onHistory}
              onExport={() => showPreview(true)}
              onOverview={() => goto('Overview')}
              active={view === 'Drafts'}
              compare={side}
              onCompare={setSide}
              focusKey={focusKey}
              receive={(id) => {
                mark(id)

                if (
                  side ||
                  approvals.some((a) => !a.withdrawn && a.group.items.some((i) => i.id === id))
                )
                  goto('Overview')
              }}
              options={options}
              setOptions={setOptions}
            />
          </Guard>
          {view === 'Evaluation' && (
            <Guard way={{ label: 'Go to the overview', go: () => goto('Overview') }}>
              <Results />
            </Guard>
          )}
          {view === 'Needs attention' && (
            <Guard way={{ label: 'Go to the overview', go: () => goto('Overview') }}>
              <Issues {...actions} openPerson={openPerson} options={options} />
            </Guard>
          )}
          {row && (
            <Guard key={row.id} way={{ label: 'Close it', go: () => inspect('') }}>
              <Evidence
                book={book}
                report={report}
                row={row}
                onClose={() => inspect('')}
                onReceive={mark}
                onReview={(id) => {
                  inspect('')
                  openItem(id)
                }}
                onSaveDue={(id, due) => {
                  apply(saveDue(book, id, due), `Due date saved for ${id}`)
                  inspect('')
                }}
                onCrossSection={openReplay}
              />
            </Guard>
          )}
          {list && (
            <Modal label={list.title} onClose={() => setList(null)}>
              <div className="split">
                <h2>{list.title}</h2>
                <button onClick={() => setList(null)}>Close</button>
              </div>
              {list.rows.map((item) => (
                <button
                  className="row"
                  key={item.id}
                  onClick={() => {
                    setList(null)
                    setSelected(item.id)
                    inspect(item.id)
                  }}
                >
                  <span>
                    <small>
                      {item.id}, {item.name}
                    </small>
                    {item.title}
                  </span>
                  <strong>
                    {item.late === null
                      ? `Due ${formatDate(item.due)}`
                      : `${STAGE[item.stage] ?? item.stage}, ${item.late} days late`}
                  </strong>
                </button>
              )) || <p>No items here.</p>}
            </Modal>
          )}
          {intervalOpen && (
            <IntervalDialog
              book={book}
              report={report}
              original={loaded.book}
              onGap={changeGap}
              close={() => setIntervalOpen(false)}
            />
          )}
        </main>
      </CityContext.Provider>
    </>
  )
}

/** Everything a first visit does not need, one step away. */
function More({
  view,
  goto,
  rules,
}: {
  view: View
  goto: (view: View) => void
  rules: () => void
}) {
  const menu = useRef<HTMLDetailsElement>(null)
  const shut = () => menu.current && (menu.current.open = false)
  useEffect(() => {
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape' || !menu.current?.open) return
        shut()
        menu.current.querySelector('summary')?.focus()
      } else if (!menu.current?.contains(e.target as Node)) shut()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', away)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', away)
    }
  }, [])
  const here = MORE.find((item) => item === view)
  return (
    <details
      className="more"
      ref={menu}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) shut()
      }}
    >
      <summary data-here={!!here || undefined}>{here ?? 'More'}</summary>
      <div>
        {MORE.map((item) => (
          <button
            key={item}
            aria-pressed={view === item}
            onClick={() => {
              shut()
              goto(item)
            }}
          >
            {item}
            <small>{item === 'Replies' ? 'Read an answer' : 'How the checks scored'}</small>
          </button>
        ))}
        <button
          onClick={() => {
            shut()
            // The button is gone with the menu, so the keyboard comes back to the menu itself.
            menu.current?.querySelector('summary')?.focus()
            rules()
          }}
        >
          Reminder rules
          <small>Days between, escalation</small>
        </button>
      </div>
    </details>
  )
}

function Modal({
  label,
  onClose,
  children,
}: {
  label: string
  onClose: () => void
  children: React.ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useReturnFocus()
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog ref={dialog} className="evidence" aria-label={label} onCancel={onClose}>
      {children}
    </dialog>
  )
}

function SettingsPanel({
  book,
  report,
  apply,
  initial,
  close,
}: Actions & { initial: Book; close: () => void }) {
  const base = analyze({ ...book, settings: initial.settings })
  const diff = compare(base, report)
  const names = (groups: Chase[]) => groups.map((group) => group.name).join(', ')
  function change(key: 'gap' | 'threshold', n: number) {
    if (
      Number.isInteger(n) &&
      n >= (key === 'gap' ? 0 : 1) &&
      n <= 3650 &&
      n !== book.settings[key]
    )
      apply({ ...book, settings: { ...book.settings, [key]: n } }, 'Reminder rules changed')
  }
  return (
    <section className="settings">
      <div className="line">
        <h2>Reminder rules</h2>
        <button onClick={close}>Done</button>
      </div>
      <div className="tools">
        {(['gap', 'threshold'] as const).map((key) => (
          <label key={key}>
            {key === 'gap' ? 'Days between reminders' : 'Reminders before escalation'}{' '}
            <input
              type="number"
              min={key === 'gap' ? 0 : 1}
              max="3650"
              key={key + book.settings[key]}
              defaultValue={book.settings[key]}
              onBlur={(event) => change(key, event.target.valueAsNumber)}
              onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
            />
          </label>
        ))}
        <span>Today is {formatDate(book.settings.today, true)}, from the Settings sheet.</span>
      </div>
      <div aria-live="polite">
        {!!(
          diff.moved.length ||
          diff.removed.length ||
          diff.added.length ||
          diff.changed.length
        ) && (
          <>
            <p>
              <b>{diff.moved.length} stage changes</b> from the workbook rules. People to chase went
              from {base.groups.length} to {report.groups.length}.
            </p>
            <div className="tools">
              {diff.moved.map((moved) => (
                <span key={moved.id}>
                  {moved.id}: {moved.from} to {moved.to}
                </span>
              ))}
            </div>
            {!!diff.removed.length && <p>No longer due: {names(diff.removed)}</p>}
            {!!diff.added.length && <p>Now due: {names(diff.added)}</p>}
            {!!diff.changed.length && <p>Letters that change: {names(diff.changed)}</p>}
          </>
        )}
      </div>
    </section>
  )
}

function IntervalDialog({
  book,
  report,
  original,
  onGap,
  close,
}: {
  book: Book
  report: Report
  original: Book
  onGap: (gap: number) => void
  close: () => void
}) {
  const base = analyze({ ...original, items: book.items, contacts: book.contacts })
  const changed = report.rows.filter((row) => {
    const previous = base.rows.find((item) => item.id === row.id)
    return previous && previous.stage !== row.stage && (row.overdue || previous.overdue)
  })
  return (
    <Modal label="Reminder interval" onClose={close}>
      <div className="split">
        <h2>Reminder interval</h2>
        <button onClick={close}>Close</button>
      </div>
      <p>
        Wait at least this many days after the last reminder. A reminder exactly on the boundary
        qualifies. This changes the working register rules for this session.
      </p>
      <div className="split">
        <button onClick={() => onGap(Math.max(0, book.settings.gap - 1))}>−</button>
        <h2>{book.settings.gap} days</h2>
        <button onClick={() => onGap(book.settings.gap + 1)}>+</button>
      </div>
      <div className="tools">
        <button onClick={() => onGap(7)}>7 days</button>
        <button onClick={() => onGap(10)}>10 days</button>
      </div>
      <p>
        Compared with the loaded workbook, {changed.length} items moved. People to chase went from{' '}
        {base.groups.length} to {report.groups.length}.
      </p>
      {changed.map((row) => {
        const previous = base.rows.find((item) => item.id === row.id)
        return (
          <p key={row.id}>
            {row.id}, {row.name}:{' '}
            {previous ? (STAGE[previous.stage] ?? previous.stage) : 'not in the file'} to{' '}
            {STAGE[row.stage] ?? row.stage}
          </p>
        )
      })}
      <button className="primary" onClick={close}>
        Done
      </button>
    </Modal>
  )
}

/** How long the note about a change covers the date. */
const NOTE_MS = 6000
/**
 * Says what just changed, then gives the date its place back. Undo stays for as long as there is a change to take back.
 * The note waits while a pointer or the keyboard is on it.
 */
export function Changed({
  message,
  onUndo,
  children,
}: {
  message: string
  onUndo: () => void
  children: React.ReactNode
}) {
  const [told, setTold] = useState(false)
  const [held, hold] = useState(false)
  useEffect(() => setTold(false), [message])
  useEffect(() => {
    if (told || held) return
    const t = setTimeout(() => setTold(true), NOTE_MS)
    return () => clearTimeout(t)
  }, [told, held, message])
  return (
    <span
      className="changed"
      data-told={told || undefined}
      onPointerEnter={() => hold(true)}
      onPointerLeave={() => hold(false)}
      onFocus={() => hold(true)}
      onBlur={() => hold(false)}
    >
      <span role="status">{told ? '' : message}</span>
      {told && children}
      <button onClick={onUndo} title={message} aria-label={'Undo: ' + message}>
        Undo
      </button>
    </span>
  )
}

const FIX: Record<string, string> = {
  due: 'Add the due date',
  conflict: 'Check the date',
  cc: 'Open the letter',
  email: 'Open the call note',
}

/** How a person settled a gap in this session, or nothing if it is still open. */
function settled(issue: Issue, made: Choices = {}): string {
  if (issue.ack && made.acceptedFlags?.includes(flagId(issue)))
    return 'You accepted it for this letter.'
  if (issue.kind === 'cc')
    return made.cc ? `Copying ${made.cc}.` : made.withoutCc ? 'Nobody is copied this time.' : ''
  if (issue.kind === 'conflict')
    return made.confirmed?.includes(issue.id)
      ? 'You confirmed the due date.'
      : made.omit?.includes(issue.id)
        ? 'Left out of the letter.'
        : ''
  return ''
}

function Issues({
  report,
  inspect,
  openPerson,
  options,
}: Actions & { openPerson: (key: string) => void; options: Record<string, Choices> }) {
  const n = report.issues.filter((issue) => !settled(issue, options[issue.key])).length
  return (
    <section className="issues">
      <h1>
        {n
          ? `${n} ${n === 1 ? 'gap in the register needs' : 'gaps in the register need'} a person`
          : 'No gaps in the register are left to settle'}
      </h1>
      <p>
        {report.issues.length
          ? 'Threadline does not guess. Each gap says what is missing, what it changes and where to settle it.'
          : 'Every open item has what the rules need.'}
      </p>
      {report.issues.map((issue) => {
        const item = report.rows.find((row) => row.id === issue.id)
        const person =
          (issue.ack || issue.kind === 'cc') &&
          report.groups.some((g) => g.key === issue.key && g.items.some((i) => i.id === issue.id))
        const done = settled(issue, options[issue.key])
        return (
          <article key={issue.kind + issue.id} data-done={!!done || undefined}>
            <small>
              {issue.id} · {issue.place}
            </small>
            <h2>{issue.title}</h2>
            <p>
              {done ? (
                <b>Settled. {done}</b>
              ) : (
                issue.reason.replace(/^Row \d+: /, '').replace(/^./, (c) => c.toUpperCase())
              )}
            </p>
            <span>{item && `${item.name}, ${item.title}`}</span>
            <button
              className="outline"
              onClick={() => (person ? openPerson(issue.key) : inspect(issue.id))}
            >
              {person
                ? 'Review letter'
                : FIX[issue.kind] === 'Open the call note'
                  ? 'See the row'
                  : (FIX[issue.kind] ?? 'See the row')}
            </button>
          </article>
        )
      })}
    </section>
  )
}
