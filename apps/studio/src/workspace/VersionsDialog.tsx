import { nameProblem, readProject, type Project } from '@house/model';
import type { VersionId, VersionResult, VersionSummary } from '@house/persistence';
import { useCallback, useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { describeError, describeSaveProblem, repository, unique } from '../app/services.ts';
import { createEditor, type Editor } from '../plan2d/editor.ts';
import { PlanCanvas } from '../plan2d/PlanCanvas.tsx';
import { useImage } from '../plan2d/useImage.ts';
import { preferences } from '../state/preferences.ts';
import { openSession, type Session } from '../state/session.ts';
import { Button, Dialog, DialogActions, ErrorText, inputClass } from '../ui/controls.tsx';
import { PlanThumbnail } from '../ui/PlanThumbnail.tsx';
import { FloorTabs } from './FloorBar.tsx';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const describe = (result: Exclude<VersionResult, { status: 'ok' }>) =>
  result.status === 'not-found' ? 'This project was deleted in another tab, so a version cannot be saved.' : describeSaveProblem(result);

interface Viewing {
  summary: VersionSummary;
  project: Project;
}

export function VersionsDialog({ session, editor, onClose }: { session: Session; editor: Editor; onClose: () => void }) {
  const projectId = session.store.getState().history.project.id;
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setVersions(await repository.listVersions(projectId));
    } catch (reason) {
      setError(`Saved versions could not be read (${describeError(reason)}).`);
    }
  }, [projectId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after storage has answered
    void refresh();
  }, [refresh]);

  /** Returns the reason if the version could not be saved. */
  const saveVersion = async (name: string): Promise<string | null> => {
    const document = session.store.getState().history.project;
    const result = await repository.saveVersion(projectId, { id: `version_${unique()}`, name: name.trim(), createdAt: new Date().toISOString(), document }).catch(
      (reason: unknown): VersionResult => ({ status: 'failed', reason: describeError(reason) }),
    );
    return result.status === 'ok' ? null : describe(result);
  };

  const open = async (summary: VersionSummary) => {
    setError(null);
    try {
      const stored = await repository.getVersion(projectId, summary.id);
      const read = stored && readProject(stored.document);
      if (read?.status === 'ok') setViewing({ summary, project: read.project });
      else if (read?.status === 'corrupt') setError(`“${summary.name}” is damaged and cannot be opened: ${read.reason}`);
      else setError(read ? `“${summary.name}” was saved by a newer House Studio.` : `“${summary.name}” was already deleted, probably in another tab.`);
    } catch (reason) {
      setError(`“${summary.name}” could not be read (${describeError(reason)}).`);
    }
  };

  const remove = async (id: VersionId) => {
    try {
      await repository.removeVersion(projectId, id);
    } catch (reason) {
      setError(`The version could not be deleted (${describeError(reason)}).`);
    }
    await refresh();
  };

  if (viewing) {
    return (
      <VersionPreview
        key={viewing.summary.id}
        {...viewing}
        session={session}
        onBack={() => { setViewing(null); }}
        onRestore={async (keepCurrent) => {
          if (keepCurrent) {
            const problem = await saveVersion(`Before restoring ${viewing.summary.name}`.slice(0, 120));
            if (problem) return `Nothing was restored. ${problem}`;
          }
          const problem = editor.runFromField({ type: 'project.restore', document: viewing.project });
          if (problem) return problem;
          onClose();
          editor.fit();
          return null;
        }}
      />
    );
  }
  return (
    <Dialog wide title="Versions" onClose={onClose}>
      <SaveForm onSave={async (name) => {
        const problem = await saveVersion(name);
        if (!problem) await refresh();
        return problem;
      }} />
      {error && <ErrorText>{error}</ErrorText>}
      {versions?.length === 0 && <p className="mt-5 max-w-[60ch] text-ink-soft">No versions yet. Save one before a big change, so that you can look back at it or restore it.</p>}
      {versions && versions.length > 0 && (
        <ul className="mt-5 max-h-[50vh] overflow-y-auto border-t border-rule">
          {versions.map((version) => <VersionRow key={version.id} version={version} onOpen={() => void open(version)} onDelete={() => void remove(version.id)} />)}
        </ul>
      )}
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

function SaveForm({ onSave }: { onSave: (name: string) => Promise<string | null> }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const problem = nameProblem(name);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    const failed = await onSave(name);
    setBusy(false);
    setError(failed);
    if (!failed) setName('');
  };
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (!busy) void submit(); }}>
      <div className="flex items-end gap-2">
        <label className="grow text-sm font-medium text-ink-soft">
          <span className="mb-1.5 block">Save the current plan as</span>
          <input autoFocus autoComplete="off" className={inputClass} value={name} aria-invalid={error !== null} onChange={(event) => { setName(event.target.value); setError(null); }} />
        </label>
        <Button variant="primary" type="submit" disabled={busy}>Save version</Button>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </form>
  );
}

function VersionRow({ version, onOpen, onDelete }: { version: VersionSummary; onOpen: () => void; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="flex min-h-22 items-center gap-4 border-b border-rule py-3">
      <div className="w-24 shrink-0">{version.thumbnail && <PlanThumbnail thumbnail={version.thumbnail} />}</div>
      <div className="min-w-0 grow">
        <p className="font-medium break-words">{version.name}</p>
        <p className="text-sm text-ink-soft">{dateTime.format(new Date(version.createdAt))}{version.floorCount > 1 && `, ${version.floorCount} floors`}</p>
      </div>
      {confirming ? (
        <div role="alert" className="flex items-center gap-2">
          <p className="text-sm">Delete for good?</p>
          <Button variant="quiet" autoFocus onClick={() => { setConfirming(false); }}>Keep</Button>
          <Button variant="danger" onClick={onDelete}>Delete version</Button>
        </div>
      ) : (
        <div className="flex">
          <Button variant="quiet" aria-label={`Preview ${version.name}`} onClick={onOpen}>Preview</Button>
          <Button variant="quiet" aria-label={`Delete ${version.name}`} onClick={() => { setConfirming(true); }}>Delete</Button>
        </div>
      )}
    </li>
  );
}

const neverSaves = { save: () => Promise.resolve({ status: 'failed', reason: 'A preview is not saved.' } as const) };

/** Shows a version with the same canvas as the workspace, but nothing in it can be changed. */
function VersionPreview({ summary, project, session, onBack, onRestore }: Viewing & {
  session: Session;
  onBack: () => void;
  onRestore: (keepCurrent: boolean) => Promise<string | null>;
}) {
  const [viewer] = useState(() => createEditor(openSession(neverSaves, { project, revision: 0 }, unique), preferences, true));
  const floorId = useStore(viewer.store, (state) => state.floorId);
  const floor = project.floors[floorId];
  const { bitmap, missing } = useImage(session.store.getState().history.project.id, floor?.underlay?.assetId, session.images);
  const [keepCurrent, setKeepCurrent] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const restore = async () => {
    setBusy(true);
    setError(await onRestore(keepCurrent));
    setBusy(false);
  };
  return (
    <Dialog wide title={summary.name} onClose={onBack}>
      <div className="mb-2 flex items-center justify-between gap-4">
        <p className="shrink-0 text-ink-soft">Saved {dateTime.format(new Date(summary.createdAt))}</p>
        {project.floorOrder.length > 1 && <FloorTabs project={project} floorId={floorId} onSelect={viewer.setFloor} />}
      </div>
      <div data-testid="version-plan" className="relative h-[46vh] overflow-hidden rounded border border-rule">
        {floor && <PlanCanvas editor={viewer} project={project} floor={floor} image={bitmap} />}
      </div>
      {missing && <p className="mt-2 text-sm text-danger">The plan image for this version is missing from this browser.</p>}
      <p className="mt-4">Restoring replaces every floor with this version. The project keeps its current name, and you can undo it until you close the project.</p>
      <label className="mt-2 flex w-fit cursor-pointer items-center gap-2">
        <input type="checkbox" className="h-4 w-4 accent-action" checked={keepCurrent} onChange={(event) => { setKeepCurrent(event.target.checked); }} />
        Save the current plan as a version first
      </label>
      {error && <ErrorText>{error}</ErrorText>}
      <DialogActions>
        <Button variant="quiet" onClick={onBack}>Back to versions</Button>
        <Button variant="primary" disabled={busy} onClick={() => void restore()}>Restore this version</Button>
      </DialogActions>
    </Dialog>
  );
}
