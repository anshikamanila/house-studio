import { MAX_NAME_LENGTH, copyName, copyProject } from '@house/model';
import { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { DASHBOARD, navigate, projectHash, setLeaveGuard } from '../app/router.ts';
import { describeError, describeSaveProblem, repository, unique } from '../app/services.ts';
import { Inspector } from '../inspector/Inspector.tsx';
import { DrawPanel } from '../plan2d/DrawPanel.tsx';
import { SelectionTools } from '../editing/SelectionTools.tsx';
import { ShortcutsDialog } from '../editing/ShortcutsDialog.tsx';
import { createEditor, floorBelow, isDrawn, type Editor, type Tool } from '../plan2d/editor.ts';
import { readImageFile } from '../plan2d/importImage.ts';
import { ToolOptions } from '../plan2d/ToolOptions.tsx';
import { PlanCanvas } from '../plan2d/PlanCanvas.tsx';
import { useImage } from '../plan2d/useImage.ts';
import { toPlan } from '../plan2d/view.ts';
import { preferences } from '../state/preferences.ts';
import type { SaveStatus } from '../state/autosave.ts';
import type { Session } from '../state/session.ts';
import { Button, Dialog, DialogActions, ErrorText } from '../ui/controls.tsx';
import { ThemeButton } from '../ui/ThemeButton.tsx';
import { ImagesContext } from '../materials/images.ts';
import { useModelFiles } from '../models/scenes.ts';
import { LibraryPanel } from '../library/LibraryPanel.tsx';
import { useMaterialPhotos } from '../materials/textures.ts';
import { WallView } from '../wallview/WallView.tsx';
import { FloorBar } from './FloorBar.tsx';
import { ToolPalette, toolForKey } from './ToolPalette.tsx';
import { MaterialsDialog } from './MaterialsDialog.tsx';
import { VersionsDialog } from './VersionsDialog.tsx';
import { ViewBar } from './ViewBar.tsx';

/** Loaded when it is first shown, because the 3D code is large. */
const View3D = lazy(() => import('../view3d/View3D.tsx'));

export function Workspace({ session, onReload }: { session: Session; onReload: () => void }) {
  const { store, autosave } = session;
  const { history, save, undo, redo } = useStore(store);
  const { project } = history;
  const [editor] = useState(() => createEditor(session, preferences));
  // During a drag every view shows the same preview.
  const shown = useStore(editor.store, (state) => state.preview) ?? project;
  const floorId = useStore(editor.store, (state) => state.floorId);
  const floor = shown.floors[floorId];
  if (!floor) throw new Error('This project has no floor.');
  const { bitmap, missing } = useImage(project.id, floor.underlay?.assetId, session.images);
  const [showVersions, setShowVersions] = useState(false);
  useMaterialPhotos(project.id, project, session.images);
  useModelFiles(project.id, shown, session.images);
  const library = useStore(editor.store, (state) => state.library);
  const mode = useStore(editor.store, (state) => state.mode);
  const face = useStore(editor.store, (state) => state.face);
  const [showMaterials, setShowMaterials] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);

  useEffect(() => preferences.subscribe(editor.dropHidden), [editor]);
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
      const inField = event.target instanceof Element && event.target.closest('input:not([type=checkbox], [type=radio], [type=range]), select, textarea, dialog') !== null;
      if (event.key === 'Escape' && !(event.target instanceof Element && event.target.closest('dialog'))) {
        // In a field, Escape only undoes what was typed there.
        if (inField && !(event.target instanceof Element && event.target.closest('form'))) return;
        editor.escape();
        return;
      }
      // Text fields and dialogs keep the browser's own keys, including undo.
      if (inField) return;
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
      if (arrow?.[0] !== undefined && arrow[1] !== undefined && !event.metaKey && !event.ctrlKey) {
        if (editor.store.getState().selected.length === 0 || (event.target instanceof Element && event.target.closest('input, [role=menu]'))) return;
        event.preventDefault();
        editor.nudge(arrow[0], arrow[1], { shift: event.shiftKey, alt: event.altKey, mod: false });
        return;
      }
      if (event.altKey) return;
      const key = event.key.toLowerCase();
      const onButton = event.target instanceof Element && event.target.closest('button, a, input') !== null;
      if (event.key === '?') {
        event.preventDefault(); // or it would be typed into the list's search box
        editor.cancel();
        setShowShortcuts(true);
        return;
      }
      if (!(key === 'enter' && onButton) && editor.key({ key, mod: event.metaKey || event.ctrlKey, shift: event.shiftKey, alt: event.altKey })) {
        event.preventDefault();
        return;
      }
      if (!(event.metaKey || event.ctrlKey)) {
        const tool = toolForKey(key);
        if (tool) editor.setTool(tool);
        else if (key === 'enter' && !onButton) editor.submitTyped();
        return;
      }
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      editor.cancel();
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    };
    addEventListener('keydown', onKey);
    return () => { removeEventListener('keydown', onKey); };
  }, [editor, undo, redo]);

  const onImport = useCallback(async (file: File) => {
    try {
      const result = await readImageFile(file);
      if (!result.ok) {
        editor.showNotice(result.message);
        return;
      }
      const { meta, asset } = result;
      await repository.putAsset(project.id, asset);
      session.images.set(asset.id, asset);
      const { view, size } = editor.store.getState();
      // Fills most of the view until the real scale is known.
      const scale = Math.min((size.width * 0.85) / meta.pixelWidth, (size.height * 0.85) / meta.pixelHeight);
      const origin = toPlan(view, { x: (size.width - meta.pixelWidth * scale) / 2, y: (size.height - meta.pixelHeight * scale) / 2 });
      if (!editor.run({ type: 'image.set', floorId, asset: meta, origin, mmPerPixel: scale / view.scale })) editor.setTool('calibrate');
    } catch (error) {
      editor.showNotice(`The image could not be stored (${describeError(error)}).`);
    }
  }, [editor, floorId, project.id, session.images]);

  // While something is dragged, the plan is drawn first and the panel follows as time allows.
  // At any other time the panel must be up to date at once, or a clicked checkbox would jump back.
  const latest = useDeferredValue(shown);
  const settled = shown !== project && latest.floors[floorId] ? latest : shown;
  const inspector = useMemo(() => {
    const settledFloor = settled.floors[floorId];
    return settledFloor && <Inspector editor={editor} project={settled} floor={settledFloor} imageMissing={missing} onImport={onImport} />;
  }, [editor, settled, floorId, missing, onImport]);

  const discardAndGo = (action: () => void) => {
    setLeaveGuard({ canLeave: () => true, onBlocked: () => undefined });
    action();
  };

  return (
    <div className="flex h-screen flex-col">
      <header className="chrome flex h-14 border-b border-rule shrink-0 items-center gap-2 px-4">
        <a href={DASHBOARD} className="flex h-9 items-center rounded px-3 font-medium hover:bg-hover">Projects</a>
        <span aria-hidden className="mr-2 h-5 w-px bg-rule" />
        <h1 className="min-w-0 truncate text-lg font-semibold">{project.name}</h1>
        <SaveIndicator status={save} onRetry={() => void autosave.flush()} />
        <div className="ml-auto flex items-center gap-1">
          <Button variant="quiet" title="?" onClick={() => { editor.cancel(); setShowShortcuts(true); }}>Shortcuts</Button>
          <Button variant="quiet" onClick={() => { editor.cancel(); setShowMaterials(true); }}>Materials</Button>
          <Button variant="quiet" onClick={() => { editor.cancel(); setShowVersions(true); }}>Versions</Button>
          <Button variant="quiet" disabled={history.past.length === 0} onClick={undo} title="Ctrl+Z or ⌘Z">Undo</Button>
          <Button variant="quiet" disabled={history.future.length === 0} onClick={redo} title="Ctrl+Shift+Z or ⇧⌘Z">Redo</Button>
          <ThemeButton />
        </div>
      </header>
      <p className="viewport-notice border-b border-rule bg-hover px-7 py-2 text-sm">This window is smaller than House Studio is designed for. Use at least 720 × 600.</p>

      <div className="flex min-h-0 flex-1">
        <ToolPalette editor={editor} />
        <ImagesContext value={session.images}>{library && <LibraryPanel editor={editor} projectId={project.id} unit={shown.settings.displayUnit} />}</ImagesContext>
        <main className="flex min-w-0 flex-1 flex-col">
          <FloorBar editor={editor} project={shown} floorId={floorId} />
          <div data-views className="relative min-h-0 flex-1">
            <div className="absolute inset-0 flex">
              {(mode === 'plan' || mode === 'split') && (
                <div className="relative min-w-0 flex-1">
                  <PlanCanvas editor={editor} project={shown} floor={floor} image={bitmap} />
                  <DrawPanel editor={editor} unit={shown.settings.displayUnit} />
                </div>
              )}
              {(mode === '3d' || mode === 'split') && (
                <div className={`min-w-0 flex-1 ${mode === 'split' ? 'border-l border-rule' : ''}`}>
                  <Suspense fallback={<p role="status" className="p-8 text-ink-soft">Opening the 3D view…</p>}>
                    <View3D editor={editor} project={shown} base={project} floor={floor} />
                  </Suspense>
                </div>
              )}
              {mode === 'wall' && face && <div className="min-w-0 flex-1"><WallView editor={editor} project={shown} base={project} floor={floor} face={face} /></div>}
            </div>
            <ToolOptions editor={editor} unit={shown.settings.displayUnit} />
            <SelectionTools editor={editor} project={shown} floor={floor} />
            <Hint editor={editor} onUndo={undo} empty={Object.keys(floor.walls).length + Object.keys(floor.elements).length === 0 && !floor.underlay} />
          </div>
        </main>
        <ImagesContext value={session.images}>{inspector}</ImagesContext>
      </div>
      <ViewBar editor={editor} floor={floor} hasBelow={floorBelow(shown, floorId) !== null} unit={shown.settings.displayUnit} />

      {showMaterials && <MaterialsDialog editor={editor} project={project} onClose={() => { setShowMaterials(false); }} />}
      {showShortcuts && <ShortcutsDialog onClose={() => { setShowShortcuts(false); }} />}
      {showVersions && save.state !== 'conflict' && <VersionsDialog session={session} editor={editor} onClose={() => { setShowVersions(false); }} />}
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

const HINTS: Partial<Record<Tool, string>> = {
  wall: 'Click to start a wall, then click or type a length for each one. Press Escape to stop.',
  room: 'Drag, or click two opposite corners. Type a size to set it exactly.',
  door: 'Click a wall to place a door.',
  window: 'Click a wall to place a window.',
  cutout: 'Click a wall to cut an opening or a niche in it.',
  partition: 'Click to start a partition, then click or type a length. Press Escape to stop.',
  platform: 'Drag, or click two opposite corners. Give a height below zero afterwards for a sunken area.',
  ceiling: 'Click a room to lower its ceiling, or draw a smaller area.',
  column: 'Click to place a column.',
  beam: 'Click where the beam starts and ends.',
  stair: 'Click where the first step begins. The arrow shows the way up.',
  item: 'Choose something in the library, then click where it goes. Hold Shift to place more of them.',
  measure: 'Click two points to measure between them.',
  tiles: 'Click a room to tile its floor, or a wall to tile that side of it.',
  paint: 'Click a room, a wall, an opening, an item or an element to choose its finish.',
  calibrate: 'Click two points on the image that are a known distance apart.',
};

/** Says why something was refused, or how to use the current tool. */
function Hint({ editor, empty, onUndo }: { editor: Editor; empty: boolean; onUndo: () => void }) {
  const message = useStore(editor.store, (state) => state.message);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => { editor.store.setState({ message: null }); }, 10_000);
    return () => { clearTimeout(timer); };
  }, [message, editor]);
  const notice = useStore(editor.store, (state) => state.notice);
  const tool = useStore(editor.store, (state) => state.tool);
  const chosen = useStore(editor.store, (state) => (state.tool === 'tiles' || state.tool === 'paint') && state.selected.length > 0);
  const drawing = useStore(editor.store, (state) => (isDrawn(state.draft) && state.draft.kind !== 'corners') || state.draft?.kind === 'measure');
  const hint = drawing || chosen ? undefined : HINTS[tool] ?? (empty ? 'Choose Wall or Room to start drawing, or import a plan image to trace.' : undefined);
  const box = 'pointer-events-none absolute bottom-4 left-1/2 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded border bg-sheet px-4 py-2';
  return (
    <>
      <div role="alert">{notice?.message && <p className={`${box} border-danger font-medium text-danger`}>{notice.message}</p>}</div>
      <div role="status">
        {!notice?.message && message && (
          <p className="absolute bottom-4 left-1/2 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded border border-control-line bg-sheet py-1 pr-1 pl-4">
            {message.text}<Button variant="quiet" className="text-action" onClick={onUndo}>Undo</Button>
          </p>
        )}
      </div>
      {!notice?.message && !message && hint && <p className={`${box} border-rule text-ink-soft`}>{hint}</p>}
    </>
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
    const result = await repository.saveCopy(copy, [...session.images.values()].filter((image) => image.id in mine.assets));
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
