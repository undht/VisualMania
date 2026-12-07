import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
  compact?: boolean;
  resetKey?: string | number | null;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  handleReset = () => {
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;
    const msg = this.state.error.message || 'Unexpected render error';
    if (this.props.compact) {
      return (
        <div
          role="alert"
          className="h-full min-h-[120px] flex flex-col items-center justify-center gap-2 bg-panel p-4 text-center text-xs text-secondary"
        >
          <p className="font-medium text-primary m-0">
            {this.props.fallbackTitle ?? 'Visualization failed to render'}
          </p>
          <p className="font-mono text-[11px] text-muted max-w-md truncate m-0">{msg}</p>
          <button
            type="button"
            onClick={this.handleReset}
            className="h-7 px-3 rounded-md bg-control text-primary hover:bg-hover font-medium"
          >
            Retry
          </button>
        </div>
      );
    }
    return (
      <div
        role="alert"
        className="min-h-screen flex flex-col items-center justify-center gap-3 bg-canvas text-primary p-6 text-center"
      >
        <h1 className="text-base font-semibold m-0">
          {this.props.fallbackTitle ?? 'VisualMania encountered an unexpected error'}
        </h1>
        <p className="font-mono text-xs text-secondary max-w-lg break-words m-0">{msg}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={this.handleReset}
            className="h-8 px-3 rounded-md bg-control text-primary text-xs font-medium hover:bg-hover"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-8 px-3 rounded-md bg-accent-run text-white text-xs font-medium hover:opacity-90"
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}
