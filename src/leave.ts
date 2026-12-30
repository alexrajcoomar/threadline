import { useEffect } from 'react'

/** Ask before the page closes or reloads while there is work on it that would be lost. */
export function useLeaveWarning(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return
    // Opening the mail app leaves this page where it is, so there is nothing to ask.
    let mailed = 0
    const mail = (e: MouseEvent) => {
      if ((e.target as Element).closest('a[href^="mailto:"]')) mailed = Date.now()
    }
    const ask = (e: BeforeUnloadEvent) => {
      if (Date.now() - mailed > 1000) e.preventDefault()
    }
    window.addEventListener('click', mail, true)
    window.addEventListener('beforeunload', ask)
    return () => {
      window.removeEventListener('click', mail, true)
      window.removeEventListener('beforeunload', ask)
    }
  }, [unsaved])
}
