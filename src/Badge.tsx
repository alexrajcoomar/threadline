import { STAGE } from './plain'
import type { Stage } from './types'

/** The next step in words. Without an email address the first one is a call. */
export function Badge({ stage, call }: { stage: Stage; call?: boolean }) {
  return (
    <span className="badge" data-stage={stage}>
      {call ? 'Call' : (STAGE[stage] ?? stage)}
    </span>
  )
}
