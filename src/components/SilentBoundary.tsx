"use client";

import { Component, type ReactNode } from "react";

/**
 * Error boundary for optional islands (the 3D scene, Chip, the radio). If one
 * throws, it renders the fallback (nothing by default) so the page itself
 * stays readable, and reports the error once through onError.
 */
export class SilentBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode; onError?: (error: unknown) => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    this.props.onError?.(error);
  }

  render(): ReactNode {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}
