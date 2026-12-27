import {
  MAX_NAME_LENGTH, copyName, copyProject, displayUnitSchema, formatLength, parseLength, type Command, type DisplayUnit, type Floor,
} from '@house/model';
import { useEffect, useId, useState } from 'react';
import { useStore } from 'zustand';
import { DASHBOARD, navigate, projectHash, setLeaveGuard } from '../app/router.ts';
import { describeSaveProblem, repository, unique } from '../app/services.ts';
import type { SaveStatus } from '../state/autosave.ts';
import type { Session } from '../state/session.ts';
import { Button, CommitField, Dialog, DialogActions, ErrorText, inputClass } from '../ui/controls.tsx';
import { ThemeButton } from '../ui/ThemeButton.tsx';

const UNIT_NAMES: Record<DisplayUnit, string> = { mm: 'Millimetres (mm)', cm: 'Centimetres (cm)', m: 'Metres (m)' };
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });

export function Workspace({ session, onReload }: { session: Session; onReload: () => void }) {
  const { store, autosave } = session;
  const { history, save, run, undo, redo } = useStore(store);
  const { project } = history;
  const [leaveTo, setLeaveTo] = useState<string | null>(null);

  useEffect(() => { document.title = `${project.name} - House Studio`; }, [project.name]);

  useEffect(() => {
    const removeGuard = setLeaveGuard({
      canLeave: () => !autosave.hasUnsavedChanges,
      onBlocked: (to) => {
        void autosave.flush().then(() => {
          if (autosave.hasUnsavedChanges) setLeaveTo(to);
          else navigate(to);
        });
      },
    });
    const onHide = () => {
      if (document.visibilityState === 'hidden') void autosave.flush();
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      if (!autosave.hasUnsavedChanges) return;
      void autosave.flush();
      event.preventDefault();
    };
    document.addEventListener('visibilitychange', onHide);
    addEventListener('beforeunload', onUnload);
    return () => {
      removeGuard();
      autosave.dispose();
      document.removeEventListener('visibilitychange', onHide);
      removeEventListener('beforeunload', onUnload);
    };
  }, [autosave]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Text fields and dialogs keep the browser's own undo.
      if (event.target instanceof Element && event.target.closest('input, select, textarea, dialog')) return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    };
    addEventListener('keydown', onKey);
    return () => { removeEventListener('keydown', onKey); };
  }, [undo, redo]);

  const discardAndGo = (action: () => void) => {
    setLeaveGuard({ canLeave: () => true, onBlocked: () => undefined });
    action();
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-14 items-center gap-2 border-b border-rule bg-sheet px-4">
        <a href={DASHBOARD} className="flex h-9 items-center rounded px-3 font-medium hover:bg-olive-wash">Projects</a>
        <span aria-hidden className="mr-2 h-5 w-px bg-rule" />
        <h1 className="min-w-0 truncate text-lg font-semibold">{project.name}</h1>
        <SaveIndicator status={save} onRetry={() => void autosave.flush()} />
        <div className="ml-auto flex items-center gap-1">
          <Button variant="quiet" disabled={history.past.length === 0} onClick={undo} title="Ctrl+Z or ⌘Z">Undo</Button>
          <Button variant="quiet" disabled={history.future.length === 0} onClick={redo} title="Ctrl+Shift+Z or ⇧⌘Z">Redo</Button>
          <ThemeButton />
        </div>
      </header>
      <p className="viewport-notice border-b border-rule bg-olive-wash px-7 py-2 text-sm">This window is smaller than House Studio is designed for. Use at least 1280 × 720.</p>

      <main className="p-8">
        <div className="mx-auto max-w-[1120px] border border-control-line bg-sheet">
          <ProjectSheet
            unit={project.settings.displayUnit}
            name={project.name}
            createdAt={project.createdAt}
            floors={project.floorOrder.flatMap((id) => project.floors[id] ?? [])}
            run={(command) => run(command)?.message ?? null}
          />
        </div>
      </main>

      {save.state === 'conflict' && (
        <ConflictDialog session={session} deleted={save.current === null} onReload={() => { discardAndGo(onReload); }} onLeave={(to) => { discardAndGo(() => { navigate(to); }); }} />
      )}
      {leaveTo !== null && save.state !== 'conflict' && (
        <Dialog title="Leave without saving?" onClose={() => { setLeaveTo(null); }}>
          <p>Your latest changes could not be saved. If you leave now, they will be lost.</p>
          <DialogActions>
            <Button variant="danger" onClick={() => { discardAndGo(() => { navigate(leaveTo); }); }}>Leave and lose changes</Button>
            <Button variant="primary" autoFocus onClick={() => { setLeaveTo(null); }}>Stay</Button>
          </DialogActions>
        </Dialog>
      )}
    </div>
  );
}

function SaveIndicator({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  const text = {
    saved: 'Saved',
    pending: 'Unsaved changes',
    saving: 'Saving…',
    conflict: 'Not saved: changed in another tab',
    failed: 'Not saved.',
  }[status.state];
  const problem = status.state === 'failed' || status.state === 'conflict';
  return (
    <div className="ml-3 flex min-w-0 items-center gap-2 text-sm">
      <p role="status" className={`min-w-0 truncate ${problem ? 'font-medium text-danger' : 'text-ink-soft'}`}>
        {text}{status.state === 'failed' && ` ${describeSaveProblem(status.problem)}`}
      </p>
      {status.state === 'failed' && <Button onClick={onRetry}>Try again</Button>}
    </div>
  );
}

/** Project details, laid out like the title block on a drawing. */
function ProjectSheet({ name, unit, createdAt, floors, run }: {
  name: string;
  unit: DisplayUnit;
  createdAt: string;
  floors: Floor[];
  run: (command: Command) => string | null;
}) {
  const unitId = useId();
  return (
    <section aria-label="Project details">
      <div className="grid grid-cols-[2fr_1fr_1fr] divide-x divide-rule [&>*]:p-5">
        <CommitField label="Project name" value={name} onCommit={(text) => run({ type: 'project.rename', name: text })} />
        <div>
          <label htmlFor={unitId} className="mb-1.5 block text-sm font-medium text-ink-soft">Show lengths in</label>
          <select
            id={unitId}
            className={inputClass}
            value={unit}
            onChange={(event) => { run({ type: 'project.setDisplayUnit', unit: displayUnitSchema.parse(event.target.value) }); }}
          >
            {displayUnitSchema.options.map((option) => <option key={option} value={option}>{UNIT_NAMES[option]}</option>)}
          </select>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium text-ink-soft">Created</p>
          <p className="flex h-9 items-center">{date.format(new Date(createdAt))}</p>
        </div>
      </div>
      {floors.map((floor) => (
        <div key={floor.id} className="grid grid-cols-[2fr_2fr] divide-x divide-rule border-t border-rule [&>*]:p-5">
          <CommitField label="Floor name" value={floor.name} onCommit={(text) => run({ type: 'floor.rename', floorId: floor.id, name: text })} />
          <CommitField
            label={`Floor level (${unit})`}
            hint="Height of the finished floor above the project’s zero level."
            value={formatLength(floor.elevation, unit)}
            onCommit={(text) => {
              const elevation = parseLength(text, unit);
              if (elevation === null) return 'Enter a length, such as 150 or 0.15 m.';
              return run({ type: 'floor.setElevation', floorId: floor.id, elevation });
            }}
          />
        </div>
      ))}
    </section>
  );
}

function ConflictDialog({ session, deleted, onReload, onLeave }: {
  session: Session;
  deleted: boolean;
  onReload: () => void;
  onLeave: (to: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const saveCopy = async () => {
    setBusy(true);
    const mine = session.store.getState().history.project;
    const copy = copyProject(mine, { name: copyName(mine.name, MAX_NAME_LENGTH), now: new Date(), unique });
    const result = await repository.saveCopy(copy, mine.id);
    setBusy(false);
    if (result.status === 'ok') onLeave(projectHash(copy.id));
    else setError(describeSaveProblem(result));
  };

  return (
    <Dialog title={deleted ? 'This project was deleted in another tab' : 'This project was changed in another tab'} onClose={() => undefined}>
      <p>
        {deleted
          ? 'Your version is still open here. Save it as a new project to keep it.'
          : 'Your latest changes here have not been saved. Save them as a separate copy, or discard them and open the other version.'}
      </p>
      {error && <ErrorText>{error}</ErrorText>}
      <DialogActions>
        {deleted
          ? <Button variant="danger" onClick={() => { onLeave(DASHBOARD); }}>Discard my version</Button>
          : <Button variant="danger" onClick={onReload}>Discard my changes</Button>}
        <Button variant="primary" autoFocus disabled={busy} onClick={() => void saveCopy()}>Save as a copy</Button>
      </DialogActions>
    </Dialog>
  );
}
