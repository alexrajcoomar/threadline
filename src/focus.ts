import { useEffect } from 'react'

/** When a dialog closes, put the keyboard back where it was. Call this before the dialog opens. */
export function useReturnFocus() {
  useEffect(() => {
    const from = document.activeElement as HTMLElement | SVGElement | null
    return () => {
      requestAnimationFrame(() => {
        // Whatever opened the dialog may be gone, or something else may have taken over since.
        const free = !document.activeElement || document.activeElement === document.body
        if (from?.isConnected && from !== document.body && free) from.focus({ preventScroll: true })
      })
    }
  }, [])
}
