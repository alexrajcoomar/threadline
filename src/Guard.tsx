import { Component, type ReactNode } from 'react'

type Props = {
  children: ReactNode
  /** Something drawn for the eye only. If it fails, the page simply goes on without it. */
  quiet?: boolean
  /** The part is there but not on screen, so a fault in it is not shown either. */
  hidden?: boolean
  /** Called before the part is opened again, with how often that has been tried. */
  onAgain?: (times: number) => void
  way?: { label: string; go: () => void }
  /** What is still there, when it is not the usual. */
  words?: string
}
/**
 * One part of the page. If it breaks, the rest stays on screen: the header, the export, and every
 * change and approval, which live outside the part.
 */
export class Guard extends Component<Props, { fault?: string; times: number }> {
  state: { fault?: string; times: number } = { times: 0 }
  static getDerivedStateFromError(e: unknown) {
    return { fault: e instanceof Error ? e.message : String(e) }
  }
  render() {
    const { children, quiet, hidden, onAgain, way, words } = this.props
    const { fault, times } = this.state
    if (fault === undefined) return children
    if (quiet || hidden) return null
    return (
      <section className="broke" role="alert">
        <h1>This part of the page stopped working.</h1>
        <p>
          {words ??
            'Your register changes and approvals are still here, and Export works as before.'}
        </p>
        <div className="tools">
          <button
            className="primary"
            onClick={() => {
              onAgain?.(times + 1)
              this.setState({ fault: undefined, times: times + 1 })
            }}
          >
            Open it again
          </button>
          {way && (
            <button className="outline" onClick={way.go}>
              {way.label}
            </button>
          )}
        </div>
        <small>What went wrong: {fault}</small>
      </section>
    )
  }
}
