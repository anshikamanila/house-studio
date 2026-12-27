import type { AssetId, ProjectId } from '@house/model';
import type { LoadResult } from '@house/persistence';
import { useEffect, useState } from 'react';
import { downloadFile } from '../app/download.ts';
import { DASHBOARD } from '../app/router.ts';
import { describeError, repository, unique } from '../app/services.ts';
import { openSession, type Session } from '../state/session.ts';
import { Button } from '../ui/controls.tsx';
import { Workspace } from './Workspace.tsx';

const DAY = 24 * 60 * 60 * 1000;

type Page =
  | { status: 'loading' }
  | { status: 'open'; session: Session }
  | { status: 'unavailable'; result: Exclude<LoadResult, { status: 'ok' }> }
  | { status: 'failed'; reason: string };

/** Loads a project. The parent gives this a key, so a different project always starts fresh. */
export function WorkspacePage({ id, onReload }: { id: ProjectId; onReload: () => void }) {
  const [page, setPage] = useState<Page>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    repository.load(id).then(
      (result) => {
        if (cancelled) return;
        if (result.status !== 'ok') {
          setPage({ status: 'unavailable', result });
          return;
        }
        setPage({ status: 'open', session: openSession(repository, result, unique) });
        // Tidying up is optional, so a failure here is not worth interrupting anyone for.
        repository.pruneAssets(id, Object.keys(result.project.assets) as AssetId[], new Date(Date.now() - DAY)).catch(() => undefined);
      },
      (error: unknown) => {
        if (!cancelled) setPage({ status: 'failed', reason: describeError(error) });
      },
    );
    return () => { cancelled = true; };
  }, [id]);

  switch (page.status) {
    case 'loading':
      return <p role="status" className="p-12 text-ink-soft">Opening project…</p>;
    case 'open':
      return <Workspace session={page.session} onReload={onReload} />;
    case 'failed':
      return (
        <Message title="This project could not be opened">
          <p>The browser’s storage did not respond ({page.reason}). Nothing has been changed.</p>
          <Button onClick={onReload}>Try again</Button>
        </Message>
      );
    case 'unavailable':
      return <Unavailable result={page.result} />;
  }
}

function Unavailable({ result }: { result: Exclude<LoadResult, { status: 'ok' }> }) {
  if (result.status === 'not-found') {
    return (
      <Message title="Project not found">
        <p>It may have been deleted, or it was created in a different browser.</p>
      </Message>
    );
  }
  const download = <Button onClick={() => { downloadFile('house-studio-project-data.json', JSON.stringify(result.raw, null, 2)); }}>Download project data</Button>;
  if (result.status === 'newer-version') {
    return (
      <Message title="This project needs a newer House Studio">
        <p>It was saved by a later version (file version {result.version}). It has not been changed. Refresh the page to get the latest version.</p>
        {download}
      </Message>
    );
  }
  return (
    <Message title="This project is damaged">
      <p>It cannot be opened safely: {result.reason}</p>
      <p>The stored data has not been changed.</p>
      {download}
    </Message>
  );
}

export function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex max-w-[64ch] flex-col items-start gap-4 p-12">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children}
      <a href={DASHBOARD} className="underline underline-offset-4">Back to projects</a>
    </main>
  );
}
