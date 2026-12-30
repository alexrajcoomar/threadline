/** People are drafted one after another. `ahead` tells a waiting caller how many are in front. */
export function createQueue() {
  let tail: Promise<unknown> = Promise.resolve()
  let waiting = 0
  return function enqueue<T>(work: () => Promise<T>, onWait?: (ahead: number) => void): Promise<T> {
    if (waiting) onWait?.(waiting)
    waiting++
    const next = tail.then(work, work).finally(() => {
      waiting--
    })
    tail = next.catch(() => {})
    return next
  }
}
