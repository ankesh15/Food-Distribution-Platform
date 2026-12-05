import { Component } from 'react';
// A failed lazy chunk/render must leave a recoverable screen, without reflecting private error details.
export default class AppErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { console.error('FoodShare page rendering failed.'); }
  render() {
    if (this.state.failed) return <main id="main-content" style={{ maxWidth: 560, margin: '10vh auto', padding: 24 }}>
      <h1>This page could not load</h1><p>Check your connection, then reload FoodShare. Unconfirmed actions have not been marked successful.</p>
      <button type="button" style={{ minHeight: 44, padding: '8px 20px' }} onClick={() => window.location.reload()}>Reload FoodShare</button>
    </main>;
    return this.props.children;
  }
}
