import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * The last line of defence.
 *
 * The copy matters as much as the mechanism. A crash in an app with no account
 * reads as "my data is gone" unless it explicitly says otherwise — and here it
 * genuinely is not, because answers are written to IndexedDB as they are made,
 * not on unload. Saying so is the difference between a bug and a disaster.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Checkpoint crashed:', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-5 px-6 py-10">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">Something broke.</h1>
          <p className="text-sm leading-relaxed text-ink-300">
            Your answers are safe — they are saved to this device as you make them, not when the app
            closes. Reloading should pick up where you left off.
          </p>
        </div>
        <button
          onClick={() => window.location.reload()}
          className="clip-btn h-12 bg-accent-500 font-semibold text-ink-950 hover:bg-accent-400"
        >
          Reload
        </button>
        <details className="text-xs text-ink-500">
          <summary className="cursor-pointer">Technical details</summary>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">{this.state.error.message}</pre>
        </details>
      </div>
    )
  }
}
