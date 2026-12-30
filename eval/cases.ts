import type { Draft, Finding } from '../src/types'

export type UnseenCase = {
  id: string
  verdict: 'flawed' | 'truthful'
  category: string
  name: string
  items: string[]
  /** The sentence that holds the planted mistake. -1 is the email as a whole. */
  at?: number
  why: string
  draft: Draft
}

/** A mistake counts as caught only when the flagged sentence is the one that holds it. */
export const isRight = (c: UnseenCase, findings: Finding[]) =>
  c.verdict === 'truthful' ? !findings.length : findings.some((f) => f.index === c.at)
