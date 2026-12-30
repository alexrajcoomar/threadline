import { useState } from 'react'
import type { Evaluation, Reading, UnseenCase } from '../eval/run'
import { isRight } from '../eval/cases'
import set from '../eval/unseen.json'
import firstScore from '../eval/sealed/first-score.json'
import latest from '../results/latest.json'
import { formatDate } from './dates'
import { wrongWeekday } from './language'
import { STAGE } from './plain'
import { savedRun, type SavedDraft } from './saved'
import type { AiCall, Draft, Finding, Stage } from './types'

const data = latest as unknown as Evaluation
/** The date in the sample workbook that all 30 emails are written for. */
const TODAY = '2026-12-29'
const cases = set.cases as UnseenCase[]
const readings = new Map(data.unseen.map((r) => [r.id, r]))
const aiOf = (id: string) => {
  const ai = readings.get(id)?.ai
  return ai && 'right' in ai ? ai : undefined
}
type Mark = boolean | undefined
type Row = { name: string; note: string; mark: (c: UnseenCase) => Mark }

/** An email is stopped when either check stops it, so both have to pass a correct one. */
const either = (rules: Mark, ai: Mark, c: UnseenCase): Mark =>
  rules === undefined || ai === undefined
    ? undefined
    : c.verdict === 'flawed'
      ? rules || ai
      : rules && ai
const first = (c: UnseenCase) => set.right.first.includes(c.id)
/** What the rules said that first time, before any fix. */
const firstReading = (id: string): Reading => ({
  findings: firstScore.results.find((r) => r.id === id)!.findings,
  right: set.right.first.includes(id),
})
const ai = (c: UnseenCase) => aiOf(c.id)?.right
const rules = (c: UnseenCase) => readings.get(c.id)?.rules.right
/** The same AI answers, without the objections that rest on a wrong weekday. */
const aiToday = (c: UnseenCase): Mark => {
  const found = aiOf(c.id)?.findings
  return (
    found &&
    isRight(
      c,
      found.filter((f) => !wrongWeekday(f.reason, TODAY)),
    )
  )
}
const BOTH: Row = {
  name: 'Both checks together',
  note: 'Each check on its first run',
  mark: (c) => either(first(c), ai(c), c),
}
const ROWS: Row[] = [
  {
    name: 'Rules, starting version',
    note: 'Stopped every correct email',
    mark: (c) => set.right.original.includes(c.id),
  },
  { name: 'Rules, first run', note: 'Scored once, before any fix', mark: first },
  { name: 'AI audit, first run', note: 'Run once, not changed since', mark: ai },
  BOTH,
  cases.some((c) => ai(c) !== undefined)
    ? {
        name: 'Both checks today',
        note: 'After fixes, so not a first run',
        mark: (c) => either(rules(c), aiToday(c), c),
      }
    : { name: 'Rules today', note: 'After fixes, so not a first run', mark: rules },
]
const sides = [
  { verdict: 'flawed' as const, title: 'Emails with one mistake', good: 'caught', bad: 'missed' },
  {
    verdict: 'truthful' as const,
    title: 'Good emails',
    good: 'passed',
    bad: 'wrongly stopped',
  },
]
const list = (v: UnseenCase['verdict']) => cases.filter((c) => c.verdict === v)
const tally = (row: Row, v: UnseenCase['verdict']) => {
  const marks = list(v).map(row.mark)
  return { right: marks.filter((m) => m).length, run: marks.filter((m) => m !== undefined).length }
}

/** The two results a manager needs: what was caught, and what was stopped for nothing. All counted, never typed. */
function results() {
  const read = sides.every((s) => tally(BOTH, s.verdict).run === list(s.verdict).length)
  const row = read ? BOTH : ROWS[1]
  const wrong = (r: Row) => list('truthful').filter((c) => r.mark(c) === false).length
  return {
    who: read ? 'the two checks together' : 'the rule check',
    Their: read ? 'Their' : 'Its',
    caught: tally(row, 'flawed').right,
    flawed: list('flawed').length,
    stopped: wrong(row),
    good: list('truthful').length,
    now: wrong(ROWS[4]),
  }
}

const secs = (ms: number) => (ms / 1000).toFixed(0)
function spread(ms: number[]) {
  const sorted = [...ms].sort((a, b) => a - b)
  if (!sorted.length) return ''
  return `${secs(sorted[0])} to ${secs(sorted.at(-1)!)} s, half of them within ${secs(sorted[Math.floor(sorted.length / 2)])} s`
}
const passed = (d: SavedDraft) =>
  d.result?.audit === 'done' && !d.result.attempts.at(-1)!.findings.length

function Said({ who, reading, missing }: { who: string; reading?: Reading; missing: string }) {
  return (
    <div className="said">
      <dt>{who}</dt>
      <dd data-right={reading?.right}>
        {!reading
          ? missing
          : reading.findings.length
            ? reading.findings.map((f, i) => <p key={i}>{f.reason}</p>)
            : 'Found nothing wrong.'}
      </dd>
    </div>
  )
}
const reasonFor = (id: string) => {
  const ai = readings.get(id)?.ai
  return ai && 'error' in ai ? `Did not finish. ${ai.error}` : 'Not run yet.'
}

export function Results() {
  // Open on a miss, not on a success.
  const start =
    cases.find((c) => BOTH.mark(c) === false) ?? cases.find((c) => rules(c) === false) ?? cases[0]
  const [picked, pick] = useState(start)
  const [from, setFrom] = useState(BOTH)
  const { drafts } = savedRun
  const calls = (job: AiCall['job']) =>
    drafts.flatMap((d) => d.result?.calls.filter((c) => c.job === job).map((c) => c.ms) ?? [])
  const took = drafts.map((d) => d.seconds)
  const r = results()
  const fine = drafts.filter(passed)
  const corrected = fine.filter((d) => d.result!.attempts.length > 1).length
  const letters = !drafts.length
    ? 'Real letters have not been measured yet'
    : `${fine.length === drafts.length ? 'All ' + drafts.length : `${fine.length} of ${drafts.length}`} letters that AI wrote passed both checks` +
      (corrected ? `, ${corrected} of them after a correction` : '')
  return (
    <section className="results">
      <h1>How well the checks work</h1>
      <p className="lead">
        {r.Their} first run over {cases.length} test emails, {r.flawed} of them with a planted
        mistake, by {r.who}.{' '}
        <small>
          A separate AI agent wrote the emails without seeing the checks. They were sealed before
          the rules were finished.
        </small>
      </p>
      <div className="verdicts">
        <p data-good>
          <b>
            Caught {r.caught} of {r.flawed}
          </b>{' '}
          planted mistakes
        </p>
        <p>
          <b>
            Wrongly stopped {r.stopped} of {r.good}
          </b>{' '}
          good emails
          <small>
            {r.now} of {r.good} after fixes. Those are the same emails, so that is not a fresh test.
          </small>
        </p>
      </div>
      <div className="live">
        <div>
          <h2>{letters}</h2>
          {drafts.length > 0 ? (
            <details className="each">
              <summary>See each letter</summary>
              <p>
                One run for everyone due a chase, by {savedRun.label} ({savedRun.model}) on{' '}
                {formatDate(savedRun.ranAt!.slice(0, 10), true)}. Nothing was retried or left out.
                Writing took {spread(calls('draft'))}. An audit took {spread(calls('audit'))}.
              </p>
              {drafts.map((d) => (
                <DraftRow key={d.name} d={d} />
              ))}
              {data.replies.length > 0 && <h3>Reading replies</h3>}
              {data.replies.map((r) => (
                <p key={r.name} className="check">
                  <i data-mark={r.passed === null ? 'none' : r.passed} />
                  <b>{r.name}.</b> {r.detail.replace(/\.{2,}/g, '.')}
                </p>
              ))}
            </details>
          ) : (
            <p>{data.reason}</p>
          )}
        </div>
        <div>
          <h2>What doesn’t work yet</h2>
          <ul>
            <li>
              {drafts.length > 0
                ? `Live letters are slow. One with its checks took ${Math.round(Math.min(...took))} to ${Math.round(Math.max(...took))} seconds.`
                : 'Live letters are slow, because each one is written and then read again by AI.'}
            </li>
            <li>Letters about a single item read much alike.</li>
            <li>It reads English, and one Excel layout.</li>
            <li>Approvals last until you close the page. Export keeps them in a log.</li>
            <li>Both checks can be wrong in both directions, so a person approves every letter.</li>
            <li>
              30 emails is a small test. AI wrote them and their mistakes, and the people and
              companies are made up.
            </li>
            <li>
              Run it yourself with <code>npm run evaluate</code>.
            </li>
          </ul>
        </div>
      </div>
      <details className="each">
        <summary>See each email</summary>
        <p>
          Every email under every version of the checks. A round mark is a right answer and a square
          one is a wrong answer. Press any mark to read its email.
        </p>
        <div className="unseen">
          <table>
            <thead>
              <tr>
                <td />
                {sides.map((s) => (
                  <th key={s.verdict} scope="col">
                    {s.title}
                    <span>
                      <i data-mark="true" /> {s.good} <i data-mark="false" /> {s.bad}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.name} data-main={row === BOTH || undefined}>
                  <th scope="row">
                    {row.name}
                    <small>{row.note}</small>
                  </th>
                  {sides.map((s) => {
                    const { right, run } = tally(row, s.verdict)
                    return (
                      <td key={s.verdict}>
                        <div className="marks">
                          {list(s.verdict).map((c) => {
                            const mark = row.mark(c)
                            return (
                              <button
                                key={c.id}
                                data-mark={mark === undefined ? 'none' : mark}
                                aria-pressed={picked.id === c.id}
                                aria-label={`${row.name}, ${c.id}, ${c.category}: ${mark === undefined ? 'not run' : mark ? s.good : s.bad}`}
                                title={`${c.id}, ${c.category}`}
                                onClick={() => (pick(c), setFrom(row))}
                              />
                            )
                          })}
                        </div>
                        <b>{run ? `${right} of ${run}` : 'Not run yet'}</b>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <article aria-live="polite">
            <small>
              {picked.id} to {picked.name}
            </small>
            <h2>
              {picked.verdict === 'truthful'
                ? 'A correct email'
                : picked.category.replace(/^./, (l) => l.toUpperCase())}
            </h2>
            <div className="mail">
              {picked.draft.sentences.map((s, i) => (
                <span key={i} data-planted={picked.at === i || undefined}>
                  {s.text}{' '}
                </span>
              ))}
            </div>
            <dl>
              {picked.verdict === 'flawed' && (
                <div className="said">
                  <dt>The mistake</dt>
                  <dd>{picked.why.replace(/^Wrong words: /, '')}</dd>
                </div>
              )}
              {from === ROWS[0] && (
                <div className="said">
                  <dt>Rules, starting version</dt>
                  <dd data-right={ROWS[0].mark(picked)}>
                    {ROWS[0].mark(picked) === (picked.verdict === 'flawed')
                      ? 'Stopped it.'
                      : 'Let it through.'}{' '}
                    Its reasons were not kept.
                  </dd>
                </div>
              )}
              <Said who="Rules, first run" reading={firstReading(picked.id)} missing="Not run." />
              <Said who="AI audit" reading={aiOf(picked.id)} missing={reasonFor(picked.id)} />
              <Said who="Rules today" reading={readings.get(picked.id)?.rules} missing="Not run." />
            </dl>
          </article>
        </div>
      </details>
    </section>
  )
}

function DraftRow({ d }: { d: SavedDraft }) {
  const attempts = d.result?.attempts ?? []
  const last = attempts.at(-1)
  const ok = passed(d)
  const outcome = d.error
    ? d.error
    : !ok
      ? last?.findings.length
        ? 'Held for a person'
        : 'The AI audit did not finish'
      : attempts.length > 1
        ? 'Passed after one correction'
        : 'Passed first time'
  const words = (draft: Draft) => draft.sentences.map((s) => s.text).join(' ')
  const why = (f: Finding, i: number) => (
    <p key={i} className="warn">
      {f.reason} <small>{f.source === 'ai' ? 'AI audit' : 'Rule check'}</small>
    </p>
  )
  return (
    <details>
      <summary>
        <i data-mark={ok} />
        <b>{d.name}</b> {STAGE[d.stage as Stage] ?? d.stage}, {d.kind.toLowerCase()}, {d.items} item
        {d.items === 1 ? '' : 's'}
        <span>
          {outcome}, {d.seconds} s
        </span>
      </summary>
      {attempts.map((a, i) => (
        <div key={i}>
          <small>{attempts.length > 1 ? `Version ${i + 1}` : 'As written'}</small>
          <div className="mail">{words(a.draft)}</div>
          {a.findings.map(why)}
        </div>
      ))}
    </details>
  )
}
