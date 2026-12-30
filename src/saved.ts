import file from '../data/saved-drafts.json'
import tones from '../data/saved-tones.json'
import type { Chase, DraftResult, Tone } from './types'
import { check } from './checker'
import { evidence } from './aiInput'
import type { Review } from './review'

/** One person's result from a real run, passed or not. */
export type SavedDraft = {
  name: string
  stage: string
  kind: 'Email' | 'Call note'
  items: number
  seconds: number
  /** The rows exactly as the model saw them. */
  evidence?: unknown
  result?: DraftResult
  error?: string
}
/**
 * Real AI drafts from one dated run of "npm run save-drafts", so the app can be tried without an
 * AI tool or while a live call is slow. Nothing is retried or picked: the first result for each
 * person is the one that is kept. They are always labelled as saved, and one is offered only
 * while the register still says exactly what it said when the draft was written.
 */
export type SavedRun = {
  ranAt: string | null
  label: string
  model: string
  drafts: SavedDraft[]
}
export const savedRun = file as unknown as SavedRun
/** The same kind of run, for "npm run save-tones": each letter in the tone its stage would not give. */
export const savedTones = tones as unknown as SavedRun

export const savedReview = (group: Chase | undefined) => reviewFrom(savedRun, group)
export const savedTone = (group: Chase, tone: Tone) => reviewFrom(savedTones, { ...group, tone })

function reviewFrom(run: SavedRun, group: Chase | undefined): Review | undefined {
  const now = group && JSON.stringify(evidence(group))
  const hit = run.drafts.find((d) => d.result && JSON.stringify(d.evidence) === now)
  if (!group || !hit?.result || !run.ranAt) return
  const { attempts, audit, auditError, calls } = hit.result
  const { draft, findings } = attempts.at(-1)!
  return {
    source: group,
    mode: 'Saved',
    draft,
    attempts,
    // The rules run again now. The AI audit result is the one recorded with the draft.
    findings: [
      ...check(group, draft).map((f) => ({ ...f, source: 'rule' as const })),
      ...findings.filter((f) => f.source === 'ai'),
    ],
    audit,
    auditError,
    calls,
    savedAt: run.ranAt,
  }
}
