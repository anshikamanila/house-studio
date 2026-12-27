import type { ProjectId } from '@house/model';
import { projectId } from '@house/model';

export type Route = { page: 'dashboard' } | { page: 'project'; id: ProjectId } | { page: 'unknown' };

export interface LeaveGuard {
  canLeave(): boolean;
  /** Called with the blocked destination, after the address has been put back. */
  onBlocked(to: string): void;
}

export const DASHBOARD = '#/';
export const projectHash = (id: ProjectId) => `#/project/${id}`;

export function parseRoute(hash: string): Route {
  if (hash === '' || hash === '#' || hash === DASHBOARD) return { page: 'dashboard' };
  const match = /^#\/project\/([^/]+)$/.exec(hash);
  const id = projectId.safeParse(match?.[1]);
  return id.success ? { page: 'project', id: id.data } : { page: 'unknown' };
}

let current = typeof location === 'undefined' ? '' : location.hash;
let guard: LeaveGuard | null = null;
const listeners = new Set<() => void>();

function onHashChange() {
  const next = location.hash;
  if (next === current) return;
  if (guard && !guard.canLeave()) {
    history.pushState(null, '', location.pathname + (current || DASHBOARD));
    guard.onBlocked(next);
    return;
  }
  current = next;
  for (const listener of listeners) listener();
}

export function subscribeToRoute(listener: () => void): () => void {
  if (listeners.size === 0) addEventListener('hashchange', onHashChange);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) removeEventListener('hashchange', onHashChange);
  };
}

export const currentHash = () => current;

export function navigate(to: string) {
  location.hash = to;
}

export function setLeaveGuard(next: LeaveGuard): () => void {
  guard = next;
  return () => {
    if (guard === next) guard = null;
  };
}
