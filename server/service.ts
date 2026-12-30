import { mkdir, appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  AiCall,
  Chase,
  Draft,
  DraftEvent,
  DraftResult,
  Finding,
  Revision,
  Verified,
} from '../src/types'
import { check } from '../src/checker.ts'
import { REQUEST_LIMIT } from '../src/request.ts'
import { audit, generate, revise } from './ai.ts'
import { AiError, type CallContext, type CallMeta } from './providers.ts'

type StepEvent = Extract<DraftEvent, { type: 'step' }>
type Dependencies = {
  generate: (g: Chase, previous?: Draft, findings?: Finding[], ctx?: CallContext) => Promise<Draft>
  audit: (g: Chase, draft: Draft, ctx?: CallContext, request?: string) => Promise<Finding[]>
  revise?: typeof revise
  check: (g: Chase, draft: Draft) => Finding[]
  log: (event: FailureEvent) => Promise<void>
}
type Options = {
  logFailures?: boolean
  signal?: AbortSignal
  emit?: (event: DraftEvent) => void
  /** What the manager asked for, when the letter was changed at their request. */
  request?: string
}
type FailureEvent = { source: 'rule' | 'ai'; category: string; sentence: number | null }

// Never write user-provided text, draft text, or provider errors to the log.
// Coarse categories retain a useful record without copying potential secrets.
function category(reason: string): string {
  const text = reason.toLowerCase()
  if (/date|deadline/.test(text)) return 'date'
  if (/item|missing|omitted|extra/.test(text)) return 'item coverage'
  if (/reminder|previous|earlier|history/.test(text)) return 'reminder history'
  if (/block|holding|consequence/.test(text)) return 'blocking claim'
  if (/tone|firm|friendly/.test(text)) return 'tone'
  if (/delivery|promise/.test(text)) return 'delivery request'
  if (/number|count/.test(text)) return 'number'
  return 'unsupported or other claim'
}

async function logFailure(event: FailureEvent) {
  try {
    const directory = join(process.cwd(), '.local')
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await appendFile(
      join(directory, 'failures.jsonl'),
      JSON.stringify({ at: new Date().toISOString(), ...event }) + '\n',
      { encoding: 'utf8', mode: 0o600 },
    )
  } catch {
    // The log is a convenience. Drafting must not fail because of it.
  }
}

const mark = (source: 'rule' | 'ai', findings: Finding[]): Finding[] =>
  findings.map((f) => ({ ...f, source }))
const plain = (e: unknown) =>
  e instanceof AiError ? e.message : 'The AI request did not finish. Try again.'

/** Inject dependencies to exercise orchestration without a model call or production log. */
export function createService(deps: Dependencies) {
  async function record(source: FailureEvent['source'], findings: Finding[], opts: Options) {
    if (opts.logFailures === false) return
    for (const finding of findings)
      await deps.log({
        source,
        category: category(finding.reason),
        sentence: Number.isInteger(finding.index) && finding.index >= 0 ? finding.index : null,
      })
  }

  function context(job: AiCall['job'], calls: AiCall[], opts: Options): CallContext {
    return {
      signal: opts.signal,
      onCall: (meta: CallMeta) => calls.push({ job, ...meta }),
      onWait: (seconds, reason) => opts.emit?.({ type: 'wait', seconds, reason }),
    }
  }

  async function rules(group: Chase, draft: Draft, opts: Options) {
    const findings = mark('rule', deps.check(group, draft))
    await record('rule', findings, opts)
    return findings
  }
  async function second(group: Chase, draft: Draft, calls: AiCall[], opts: Options) {
    const findings = mark(
      'ai',
      await deps.audit(group, draft, context('audit', calls, opts), opts.request),
    )
    await record('ai', findings, opts)
    return findings
  }

  /** Both checks on text a person wrote or edited. A failed audit is reported, never passed over. */
  async function verify(group: Chase, draft: Draft, opts: Options = {}): Promise<Verified> {
    const calls: AiCall[] = []
    const findings = await rules(group, draft, opts)
    try {
      return {
        findings: [...findings, ...(await second(group, draft, calls, opts))],
        audit: 'done',
        calls,
      }
    } catch (e) {
      if (e instanceof AiError && e.kind === 'cancelled') throw e
      return { findings, audit: 'failed', auditError: plain(e), calls }
    }
  }

  /**
   * Draft, check, and correct once. The rules run first because they are instant and exact. When
   * they already found a problem, the draft goes straight back to be corrected, and the AI audit
   * is saved for the version that could be approved.
   */
  async function prepare(
    group: Chase,
    opts: Options & { from?: DraftResult['attempts'][number] } = {},
  ): Promise<DraftResult> {
    const emit = opts.emit ?? (() => {})
    const calls: AiCall[] = []
    // Correcting an existing draft starts on the second pass, with its findings in hand.
    const attempts: DraftResult['attempts'] = opts.from ? [opts.from] : []
    let auditError: string | undefined
    emit({ type: 'step', step: 'read', state: 'done', pass: 1, note: String(group.items.length) })

    for (const pass of opts.from ? ([2] as const) : ([1, 2] as const)) {
      const previous = attempts.at(-1)
      emit({ type: 'step', step: 'draft', state: 'start', pass })
      let draft: Draft
      try {
        draft = await deps.generate(
          group,
          previous?.draft,
          previous?.findings,
          context('draft', calls, opts),
        )
      } catch (e) {
        // A first draft that never arrives is a failure. A failed correction keeps the first draft,
        // with everything the checks found in it.
        if (!previous || (e instanceof AiError && e.kind === 'cancelled')) throw e
        return { attempts, audit: 'skipped', correctionError: plain(e), calls }
      }
      const drafted = calls.at(-1)
      emit({ type: 'draft', pass, draft })
      emit({
        type: 'step',
        step: 'draft',
        state: 'done',
        pass,
        ms: drafted?.ms,
        note: drafted && `${drafted.label} · ${drafted.model}`,
      })

      emit({ type: 'step', step: 'rules', state: 'start', pass })
      const findings = await rules(group, draft, opts)
      attempts.push({ draft, findings })
      emit({ type: 'step', step: 'rules', state: 'done', pass, findings })
      if (findings.length) {
        emit({ type: 'step', step: 'audit', state: 'skipped', pass })
        if (pass === 1) continue
        return { attempts, audit: 'skipped', calls }
      }

      emit({ type: 'step', step: 'audit', state: 'start', pass })
      try {
        const concerns = await second(group, draft, calls, opts)
        findings.push(...concerns)
        emit({
          type: 'step',
          step: 'audit',
          state: 'done',
          pass,
          findings: concerns,
          ms: calls.at(-1)?.ms,
        })
      } catch (e) {
        if (e instanceof AiError && e.kind === 'cancelled') throw e
        auditError = plain(e)
        emit({ type: 'step', step: 'audit', state: 'failed', pass, note: auditError })
        return { attempts, audit: 'failed', auditError, calls }
      }
      if (!findings.length) break
    }
    return { attempts, audit: 'done', calls }
  }

  /**
   * Change a letter the way the manager asked. The new one goes through both checks like any other,
   * and nothing replaces the letter on the page unless it passed them.
   */
  async function change(
    group: Chase,
    previous: Draft,
    asked: unknown,
    opts: Options = {},
  ): Promise<Revision> {
    const request = String(asked ?? '').trim()
    if (!request) throw new AiError('failed', 'Say what to change first.')
    if (request.length > REQUEST_LIMIT)
      throw new AiError('failed', `Keep it under ${REQUEST_LIMIT} characters.`)
    const emit = opts.emit ?? (() => {})
    const calls: AiCall[] = []
    const began = Date.now()
    const done = () => ({ calls, ms: Date.now() - began })
    const step = (step: 'draft' | 'rules' | 'audit', rest: Partial<StepEvent>) =>
      emit({ type: 'step', step, state: 'done', pass: 1, ...rest })
    emit({ type: 'step', step: 'read', state: 'done', pass: 1, note: String(group.items.length) })
    step('draft', { state: 'start' })
    const answer = await deps.revise!(group, previous, request, context('draft', calls, opts))
    if ('refusal' in answer)
      return { outcome: 'refused', reason: answer.refusal, cell: answer.cell, ...done() }
    const { draft } = answer
    const before = new Set(previous.sentences.map((s) => s.text))
    const at = draft.sentences.flatMap((s, i) => (before.has(s.text) ? [] : [i]))
    const words = (d: Draft) => [d.subject, ...d.sentences.map((s) => s.text)].join('\n')
    if (words(draft) === words(previous))
      return { outcome: 'refused', reason: 'The AI found nothing to change for that.', ...done() }
    const wrote = calls.at(-1)
    step('draft', { ms: wrote?.ms, note: wrote && `${wrote.label} · ${wrote.model}` })
    step('rules', { state: 'start' })
    const wrong = await rules(group, draft, opts)
    step('rules', { findings: wrong })
    if (wrong.length) return { outcome: 'stopped', draft, findings: wrong, ...done() }
    step('audit', { state: 'start' })
    try {
      const found = await second(group, draft, calls, { ...opts, request })
      if (found.length) return { outcome: 'stopped', draft, findings: found, ...done() }
    } catch (e) {
      if (e instanceof AiError && e.kind === 'cancelled') throw e
      return { outcome: 'unread', reason: plain(e), ...done() }
    }
    return { outcome: 'changed', draft, at, ...done() }
  }
  return { prepare, verify, change }
}

const service = createService({ check, audit, generate, revise, log: logFailure })
export const prepare = service.prepare
export const verify = service.verify
export const change = service.change
