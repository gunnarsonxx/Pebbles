// When something in Pebbles breaks, show what happened and a way out instead of a blank window.
import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { CURRENT_BUILD } from '../platform/updater';
import { platformKind } from '../platform';
import { UpdateCard } from './UpdateCard';

/** What to send when reporting it: the error and where in the app it was, never your data. */
export function errorDetails(error: unknown, where = ''): string {
  const e = error as Error | undefined;
  const stack = (e?.stack ?? '').split('\n').slice(0, 8).join('\n');
  return [`Pebbles build ${CURRENT_BUILD || 'dev'} (${platformKind})`, e?.message || String(error), stack, where.trim().split('\n').slice(0, 8).join('\n')].filter(Boolean).join('\n');
}

export function RecoveryCard({ title, details, onRetry }: { title: string; details: string; onRetry?: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="card" role="alert">
      <h2>{title}</h2>
      <p className="small ink2" style={{ margin: '8px 0 14px' }}>
        Your data is still saved. Try again first. If it keeps happening, copy the details below and send them along so it can be fixed.
      </p>
      <div className="row wrap" style={{ gap: 8 }}>
        {onRetry && (
          <button className="btn primary" onClick={onRetry}>
            Try Again
          </button>
        )}
        <button className="btn" onClick={() => location.reload()}>
          Reload Pebbles
        </button>
        <button
          className="btn"
          onClick={() =>
            void navigator.clipboard
              ?.writeText(details)
              .then(() => setCopied(true))
              .catch(() => {})
          }
        >
          {copied ? 'Copied' : 'Copy Details'}
        </button>
      </div>
      <pre className="tiny muted" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text', maxHeight: 220, overflow: 'auto', margin: '14px 0 0' }}>
        {details}
      </pre>
    </div>
  );
}

/** A full window version, for when the app itself can't draw. Updates still work from here. */
export function RecoveryScreen({ title, details, onRetry }: { title: string; details: string; onRetry?: () => void }) {
  return (
    <div className="col gap-l" style={{ maxWidth: 620, margin: '0 auto', padding: '48px 16px' }}>
      <RecoveryCard title={title} details={details} onRetry={onRetry} />
      <UpdateCard />
    </div>
  );
}

/** Catches a drawing error in what's inside it. `screen`: only that screen is replaced, so the tabs keep working. */
export class ErrorBoundary extends Component<{ children: ReactNode; screen?: boolean }, { error: unknown; failed: boolean; where: string }> {
  state = { error: null as unknown, failed: false, where: '' };
  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Pebbles: a screen failed to draw', error);
    this.setState({ where: info.componentStack ?? '' });
  }
  retry = () => this.setState({ error: null, failed: false, where: '' });
  render() {
    if (!this.state.failed) return this.props.children;
    const details = errorDetails(this.state.error, this.state.where);
    return this.props.screen ? (
      <RecoveryCard title="This Screen Hit a Problem" details={details} onRetry={this.retry} />
    ) : (
      <RecoveryScreen title="Pebbles Hit a Problem" details={details} onRetry={this.retry} />
    );
  }
}
