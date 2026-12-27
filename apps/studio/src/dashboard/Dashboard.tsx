import type { ProjectSummary } from '@house/persistence';
import { useCallback, useEffect, useState } from 'react';
import { navigate, projectHash } from '../app/router.ts';
import { describeError, repository } from '../app/services.ts';
import { Button, Dialog, DialogActions, ErrorText } from '../ui/controls.tsx';
import { ThemeButton } from '../ui/ThemeButton.tsx';
import { createNew, duplicate, remove, rename } from './actions.ts';
import { NameDialog } from './NameDialog.tsx';

type List = { status: 'loading' } | { status: 'ready'; projects: ProjectSummary[] } | { status: 'failed'; reason: string };
type Open = { dialog: 'new' } | { dialog: 'rename' | 'delete'; project: ProjectSummary } | null;

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function Dashboard() {
  const [list, setList] = useState<List>({ status: 'loading' });
  const [open, setOpen] = useState<Open>(null);
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [mayBeCleared, setMayBeCleared] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setList({ status: 'ready', projects: await repository.list() });
    } catch (error) {
      setList({ status: 'failed', reason: describeError(error) });
    }
  }, []);

  useEffect(() => {
    document.title = 'House Studio';
    const onFocus = () => void refresh(); // picks up changes made in other tabs
    onFocus();
    navigator.storage.persisted().then((kept) => { setMayBeCleared(!kept); }, () => { setMayBeCleared(true); });
    addEventListener('focus', onFocus);
    return () => { removeEventListener('focus', onFocus); };
  }, [refresh]);

  const close = () => { setOpen(null); };

  const onCreate = async (name: string) => {
    const result = await createNew(name);
    if (!result.ok) return result.message;
    void navigator.storage.persist().catch(() => false); // the dashboard reports the outcome
    navigate(projectHash(result.value));
    return null;
  };

  const onDuplicate = async (project: ProjectSummary) => {
    const result = await duplicate(project.id);
    setMessage(result.ok ? { tone: 'info', text: `Created “${result.value}”.` } : { tone: 'error', text: result.message });
    await refresh();
  };

  return (
    <div className="grid min-h-screen grid-cols-[264px_1fr]">
      <header className="flex flex-col justify-between border-r border-rule p-8">
        <h1 className="text-[34px] leading-[1.02] font-semibold tracking-[-0.025em]">House<br />Studio</h1>
        <div className="-ml-3"><ThemeButton /></div>
      </header>

      <main className="bg-sheet px-12 pt-8 pb-16">
        <div className="mb-8 flex items-center justify-between gap-6">
          <h2 className="text-2xl font-semibold tracking-[-0.01em]">Projects</h2>
          <Button variant="primary" onClick={() => { setOpen({ dialog: 'new' }); }}>New project</Button>
        </div>

        <div role="status">{message?.tone === 'info' && <p className="mb-4">{message.text}</p>}</div>
        {message?.tone === 'error' && <div className="mb-4"><ErrorText>{message.text}</ErrorText></div>}

        {list.status === 'failed' && (
          <div role="alert" className="max-w-[60ch]">
            <p className="mb-4">Your projects could not be read from this browser’s storage ({list.reason}). Nothing has been deleted.</p>
            <Button onClick={() => void refresh()}>Try again</Button>
          </div>
        )}
        {list.status === 'ready' && list.projects.length === 0 && (
          <p className="max-w-[60ch] border-t border-rule pt-6 text-ink-soft">No projects yet. A new project starts with one empty ground floor and is saved in this browser.</p>
        )}
        {list.status === 'ready' && list.projects.length > 0 && (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-control-line text-sm text-ink-soft [&>th]:pb-2 [&>th]:font-medium">
                <th scope="col">Name</th>
                <th scope="col" className="w-24">Floors</th>
                <th scope="col" className="w-36">Created</th>
                <th scope="col" className="w-52">Last changed</th>
                <th scope="col" className="w-64"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {list.projects.map((project) => (
                <tr key={project.id} className="border-b border-rule [&>td]:py-3">
                  <td className="max-w-0 pr-6">
                    <a href={projectHash(project.id)} className="block truncate text-lg font-medium underline-offset-4 hover:underline">{project.name}</a>
                  </td>
                  <td>{project.floorCount}</td>
                  <td>{date.format(new Date(project.createdAt))}</td>
                  <td>{dateTime.format(new Date(project.updatedAt))}</td>
                  <td>
                    <div className="-mr-3 flex justify-end">
                      <Button variant="quiet" aria-label={`Rename ${project.name}`} onClick={() => { setOpen({ dialog: 'rename', project }); }}>Rename</Button>
                      <Button variant="quiet" aria-label={`Duplicate ${project.name}`} onClick={() => void onDuplicate(project)}>Duplicate</Button>
                      <Button variant="quiet" aria-label={`Delete ${project.name}`} onClick={() => { setOpen({ dialog: 'delete', project }); }}>Delete</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {list.status === 'ready' && list.projects.length > 0 && mayBeCleared && (
          <p className="mt-6 max-w-[70ch] text-sm text-ink-soft">Projects are saved only in this browser. It may clear them if the computer runs low on space, or if you clear its site data.</p>
        )}
      </main>

      {open?.dialog === 'new' && <NameDialog title="New project" action="Create project" initial="" onSubmit={onCreate} onClose={close} />}
      {open?.dialog === 'rename' && (
        <NameDialog
          title="Rename project"
          action="Rename"
          initial={open.project.name}
          onClose={close}
          onSubmit={async (name) => {
            const result = await rename(open.project.id, name);
            if (!result.ok) return result.message;
            close();
            await refresh();
            return null;
          }}
        />
      )}
      {open?.dialog === 'delete' && (
        <DeleteDialog
          project={open.project}
          onClose={close}
          onDeleted={() => {
            close();
            setMessage({ tone: 'info', text: `Deleted “${open.project.name}”.` });
            void refresh();
          }}
        />
      )}
    </div>
  );
}

function DeleteDialog({ project, onClose, onDeleted }: { project: ProjectSummary; onClose: () => void; onDeleted: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    const result = await remove(project.id);
    if (result.ok) onDeleted();
    else setError(result.message);
  };
  return (
    <Dialog title={`Delete “${project.name}”?`} onClose={onClose}>
      <p>The project and its images will be removed from this browser. This cannot be undone.</p>
      {error && <ErrorText>{error}</ErrorText>}
      <DialogActions>
        <Button variant="quiet" autoFocus onClick={onClose}>Keep project</Button>
        <Button variant="danger" onClick={() => void confirm()}>Delete project</Button>
      </DialogActions>
    </Dialog>
  );
}
