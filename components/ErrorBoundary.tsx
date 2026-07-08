'use client'

import { Component, type ReactNode } from 'react'

type Props = { fallback: ReactNode; children: ReactNode }
type State = { hasError: boolean }

// Small client-side error boundary. Used to isolate the dynamically-imported
// odds chart so a chunk-load or render failure can't take down the whole
// CandidatePanel — the rest of the sidebar still renders.
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: unknown) {
    console.error('[ErrorBoundary] caught:', error)
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children
  }
}
