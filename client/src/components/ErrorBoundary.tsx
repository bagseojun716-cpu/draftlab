import { t } from '../../../shared/i18n.ts';
import { Component, type ReactNode } from 'react';

/** Keeps one broken panel from blanking the whole app in the middle of a draft; it retries by itself. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  timer: ReturnType<typeof setTimeout> | undefined;

  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.setState({ error: null }), 2000);
  }
  componentWillUnmount() {
    clearTimeout(this.timer);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <section className="panel">
        <p className="error small">
          {t('화면 일부를 그리지 못했어요. 2초 뒤 다시 시도합니다.', 'Part of the screen could not be drawn. Trying again in 2 seconds.')} ({this.state.error.message})
        </p>
      </section>
    );
  }
}
