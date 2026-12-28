import { Component, type ErrorInfo, type ReactNode } from 'react'

export interface ErrorBoundaryProps {
  children: ReactNode
  label?: string
  resetKey?: string | number
}

interface ErrorBoundaryState {
  hasError: boolean
  message: string
  prevResetKey?: string | number
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
    prevResetKey: this.props.resetKey,
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    }
  }

  static getDerivedStateFromProps(
    props: ErrorBoundaryProps,
    state: ErrorBoundaryState,
  ): Partial<ErrorBoundaryState> | null {
    if (props.resetKey !== state.prevResetKey) {
      return {
        hasError: false,
        message: '',
        prevResetKey: props.resetKey,
      }
    }
    return null
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error is displayed directly to the user in the fallback UI.
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, message: '' })
  }

  handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload()
    }
  }

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <section
        role="alert"
        className="rounded-xl border border-danger/50 bg-ink-elevated p-6 space-y-3"
      >
        <h2 className="font-display text-lg font-semibold text-text">
          {this.props.label ? `${this.props.label} hit a snag` : 'Something went wrong'}
        </h2>
        <p className="text-xs text-text-muted break-words">{this.state.message}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={this.handleRetry}
            className="studio-btn-primary text-xs"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={this.handleReload}
            className="studio-btn-outline text-xs"
          >
            Reload
          </button>
        </div>
      </section>
    )
  }
}
