import { Component, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Dashboard } from '../dashboard/Dashboard.tsx';
import { Message, WorkspacePage } from '../workspace/WorkspacePage.tsx';
import { currentHash, parseRoute, subscribeToRoute } from './router.ts';

export function App() {
  const hash = useSyncExternalStore(subscribeToRoute, currentHash);
  const [reloads, setReloads] = useState(0);
  const route = parseRoute(hash);
  return (
    <ErrorBoundary key={hash}>
      {route.page === 'dashboard' && <Dashboard />}
      {route.page === 'project' && (
        <WorkspacePage key={`${route.id} ${reloads}`} id={route.id} onReload={() => { setReloads((count) => count + 1); }} />
      )}
      {route.page === 'unknown' && <Message title="Page not found"><p>This address does not match a project.</p></Message>}
    </ErrorBoundary>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <Message title="Something went wrong">
        <p>The page stopped because of an error: {this.state.error.message}</p>
        <p>Projects are kept as they were last saved. Reload the page to continue.</p>
      </Message>
    );
  }
}
