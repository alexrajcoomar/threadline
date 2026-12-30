import type { Wish } from './AskAI'
import type { Approval, Review } from './review'
import type { Draft } from './types'

/** What the Drafts page holds. The workspace keeps a copy, so a fault on the page never costs a letter. */
export type Kept = {
  reviews: Record<string, Review>
  history: Approval[]
  edits: Record<string, Draft | undefined>
  wishes: Record<string, Wish[]>
}
export const nothingKept = (): Kept => ({ reviews: {}, history: [], edits: {}, wishes: {} })
/** After a second fault only the approvals come back, in case a letter in progress is the cause. */
export const onlyApproved = (k: Kept): Kept => ({
  ...nothingKept(),
  history: k.history,
  reviews: Object.fromEntries(Object.entries(k.reviews).filter(([, r]) => r.approved)),
})
/** A request that was under way when the page broke has no answer coming. */
export const ended = (wishes: Kept['wishes']): Kept['wishes'] =>
  Object.fromEntries(
    Object.entries(wishes).map(([k, list]) => [
      k,
      list.map((w) =>
        ['waiting', 'running'].includes(w.state) ? { ...w, state: 'cancelled' as const } : w,
      ),
    ]),
  )
