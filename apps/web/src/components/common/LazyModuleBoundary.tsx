"use client";

import { Component, Fragment, type ReactNode } from "react";

type LazyModuleBoundaryProps = {
  children: ReactNode;
  fallback: ReactNode | ((retry: () => void) => ReactNode);
};

type LazyModuleBoundaryState = {
  hasError: boolean;
  attempt: number;
};

/**
 * Small client error boundary for lazily loaded below-fold modules. Chunk-load
 * or render failures replace the dynamic child with an honest retryable
 * fallback; retry clears the error and remounts the child via a new key.
 */
export class LazyModuleBoundary extends Component<LazyModuleBoundaryProps, LazyModuleBoundaryState> {
  state: LazyModuleBoundaryState = { hasError: false, attempt: 0 };

  static getDerivedStateFromError(): Partial<LazyModuleBoundaryState> {
    return { hasError: true };
  }

  private retry = () => {
    this.setState((current) => ({ hasError: false, attempt: current.attempt + 1 }));
  };

  render() {
    if (this.state.hasError) {
      const { fallback } = this.props;
      return typeof fallback === "function" ? fallback(this.retry) : fallback;
    }
    return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
  }
}
