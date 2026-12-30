import { Guard } from './Guard'
import { createRoot } from 'react-dom/client'
import { useState, useRef } from 'react'
import type { Book } from './types'
import { contactFields, registerFields, settingNames } from './columns'
import { Workspace } from './Workspace'
import { Brand } from './Brand'
import sample from '../data/sample-data.xlsx?url'
import './style.css'
import './round.css'

export interface Loaded {
  book: Book
  bytes: ArrayBuffer
  name: string
}
function Problems({ message }: { message: string }) {
  const lines = message.split('\n')
  return (
    <section className="fileProblems" role="alert">
      <div className="micro">Workbook check · Import stopped</div>
      <h2>
        {lines.length} {lines.length === 1 ? 'problem' : 'problems'} to review in Excel
      </h2>
      <p>Correct the file, save a copy and open it again. No changes applied.</p>
      <ol>
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ol>
    </section>
  )
}
/** What a workbook of one's own needs, before trying it. The lists are the ones the reader itself uses. */
function OwnRegister() {
  const sheets = [
    ['Register', 'one row for each item', Object.keys(registerFields)],
    ['Contacts', 'one row for each person', Object.keys(contactFields)],
    ['Settings', 'a Setting and a Value column', settingNames],
  ] as const
  return (
    <details className="ownRegister">
      <summary>Using your own register</summary>
      <p>
        It needs three sheets with these headers in row 1, in any order. If something is missing,
        Threadline says which cell to fix, and it never changes your file.{' '}
        <a href={sample} download="threadline-template.xlsx">
          Download the sample as a template
        </a>
      </p>
      <dl>
        {sheets.map(([name, what, columns]) => (
          <div key={name}>
            <dt>
              {name} <small>{what}</small>
            </dt>
            <dd>{columns.join(', ')}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
function App() {
  const [revision, setRevision] = useState(0)
  const [loaded, setLoaded] = useState<Loaded>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  async function load(file?: File) {
    setBusy(true)
    setError('')
    try {
      const bytes = file ? await file.arrayBuffer() : await (await fetch(sample)).arrayBuffer()
      const { readBook } = await import('./workbook')
      const book = await readBook(bytes)
      if (
        loaded &&
        !confirm(
          'Replace this workbook? Unsaved changes and reviews in this session will be cleared.',
        )
      )
        return
      setRevision((n) => n + 1)
      setLoaded({ book, bytes, name: file?.name ?? 'sample-data.xlsx' })
    } catch (e) {
      window.scrollTo(0, 0)
      setError(
        e instanceof Error
          ? e.message
          : 'Could not read the workbook. Please choose a valid .xlsx file.',
      )
    } finally {
      setBusy(false)
    }
  }
  const picker = (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept=".xlsx"
        aria-label="Excel register"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void load(file)
          e.target.value = ''
        }}
      />
      <button
        className={loaded ? 'outline' : 'primary'}
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy ? 'Reading workbook' : loaded ? 'Change file' : 'Open Excel file'}
      </button>
    </>
  )
  if (loaded)
    return (
      <>
        {error && <Problems message={error} />}
        <Workspace key={revision} loaded={loaded} picker={picker} reload={() => load()} />
      </>
    )
  return (
    <>
      <header>
        <Brand />
        <div className="meta">
          <span>Runs on this computer. AI reads one person’s rows at a time</span>
        </div>
      </header>
      <main>
        {error && <Problems message={error} />}
        <section className="start">
          <h1>See what is late, who to chase and what to say.</h1>
          <p>
            For project managers waiting on drawings, reports and sign-offs. Threadline reads your
            Excel register, has AI write one letter for each person, and checks every sentence
            against the rows. You approve each letter. Nothing sends.
          </p>
          <div className="tools">
            {picker}
            <button className="outline" disabled={busy} onClick={() => load()}>
              Use sample workbook
            </button>
          </div>
          <p className="note">
            New here? The sample has 42 items on five projects. Its people and firms are made up.
          </p>
          <OwnRegister />
          <img src="/assets/paper.png" alt="Five documents converging into one envelope" />
        </section>
      </main>
    </>
  )
}
createRoot(document.getElementById('root')!).render(
  <Guard
    words="Your Excel file has not been changed. Opening it again starts from what it says."
    way={{ label: 'Start again', go: () => location.reload() }}
  >
    <App />
  </Guard>,
)
import './small.css'
import './candidate.css'
import './motion.css'
import './clear.css'
