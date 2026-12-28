import type { Floor, Project } from '@house/model';
import { useCallback, useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { downloadFile } from '../app/download.ts';
import { useTheme } from '../app/theme.ts';
import { usePhotos } from '../materials/textures.ts';
import { isOpeningTool, type Editor } from '../plan2d/editor.ts';
import { useModelScenes } from '../models/scenes.ts';
import { preferences } from '../state/preferences.ts';
import { Button, Check, Segments, ViewOptions } from '../ui/controls.tsx';
import { Stage, type CameraPlace } from './Stage.ts';

/** Where the camera was, so that it is there again after looking at a wall or at the plan. */
const places = new WeakMap<Editor, CameraPlace>();

export default function View3D({ editor, project, base, floor }: { editor: Editor; project: Project; base: Project; floor: Floor }) {
  const [stage, setStage] = useState<Stage | null>(null);
  const [failed, setFailed] = useState(false);
  const [walking, setWalking] = useState(false);
  const selected = useStore(editor.store, (state) => state.selected);
  const tool = useStore(editor.store, (state) => state.tool);
  const { view3d, snap } = useStore(preferences);
  const held = useStore(editor.store, (state) => state.held);
  const models = useModelScenes((state) => state.scenes);
  const theme = useTheme((state) => state.theme);
  const photos = usePhotos((state) => state.canvases);
  const set = (change: Partial<typeof view3d>) => { preferences.setState({ view3d: { ...view3d, ...change } }); };

  const host = useCallback((element: HTMLDivElement) => {
    let made: Stage;
    try {
      made = new Stage(element, {
        onPick: ({ item, floorId, ...options }) => {
          if (item && floorId !== editor.store.getState().floorId) editor.setFloor(floorId);
          editor.pick(item, options);
        },
        onOpen: ({ item, floorId, face }) => {
          if (floorId !== editor.store.getState().floorId) return;
          if (face) made.faceWall(face, () => { editor.openWall(face); });
          else if (item) editor.act('edit');
        },
        onHover: editor.tryHeld,
        onDrag: (plan, done) => {
          editor.tryPlan(done ? null : plan);
          if (done) editor.carry(plan);
        },
        onDragCancelled: () => { editor.tryPlan(null); },
        onFloor: editor.setFloor,
        onWalk: (inside) => {
          setWalking(inside);
          if (!inside) return;
          editor.setTool('select'); // nothing is edited while walking
          editor.select();
        },
      }, places.get(editor) ?? null);
    } catch {
      setFailed(true); // no WebGL
      return;
    }
    setStage(made);
    return () => {
      const { place } = made;
      if (place) places.set(editor, place);
      made.dispose();
      setStage(null);
    };
  }, [editor]);

  useEffect(() => {
    const style = getComputedStyle(document.documentElement);
    const read = (name: string) => style.getPropertyValue(`--${name}`).trim();
    stage?.setColours({ scene: read('scene'), ground: read('ground'), plaster: read('plaster'), floor: read('bare-floor'), accent: read('accent') });
  }, [stage, theme]);

  useEffect(() => {
    stage?.update({ project, base, floorId: floor.id, selected, editing: tool === 'select', placing: tool === 'item' && held !== null, snap: snap.grid, ...view3d });
  }, [stage, project, base, floor.id, selected, tool, held, snap.grid, view3d, photos, models]);

  const roomId = selected.find((item) => item.kind === 'room')?.id ?? null;
  return (
    <section aria-label="3D view" className="flex h-full min-w-0 flex-col">
      <ViewOptions>
        {walking ? (
          <>
            <p className="px-2">W, A, S and D or the arrow keys walk. Drag to look around. Walk onto stairs to change floor.</p>
            <Button className="ml-auto h-8" onClick={() => { stage?.stopWalking(); }}>Leave walk</Button>
          </>
        ) : (
          <>
            <Segments label="Walls" value={view3d.walls} options={[['near', 'Hide near walls'], ['cut', 'Cut low'], ['whole', 'Whole']]} onChange={(walls) => { set({ walls }); }} />
            {project.floorOrder.length > 1 && <Check label="All floors" checked={view3d.allFloors} onChange={(allFloors) => { set({ allFloors }); }} />}
            {Object.values(floor.elements).some((element) => element.kind === 'ceiling') && <Check label="False ceilings" checked={view3d.ceilings} onChange={(ceilings) => { set({ ceilings }); }} />}
            <Check label="Open doors" checked={view3d.openDoors} onChange={(openDoors) => { set({ openDoors }); }} />
            {Object.values(floor.elements).some((element) => element.kind === 'item') && <Check label="Open furniture" checked={view3d.openItems} onChange={(openItems) => { set({ openItems }); }} />}
            <Button variant="quiet" className="ml-auto h-8" onClick={() => { stage?.fit(); }}>Fit house</Button>
            <Button variant="quiet" className="h-8" onClick={() => { if (stage && !stage.startWalking(roomId)) editor.showNotice('Draw a room first, then walk through it.'); }}>Walk inside</Button>
            <Button
              variant="quiet" className="h-8"
              onClick={() => { void stage?.picture().then((picture) => { if (picture) downloadFile(`${project.name}.png`, picture); }); }}
            >
              Save picture
            </Button>
          </>
        )}
      </ViewOptions>
      <div className="relative min-h-0 flex-1">
        <div ref={host} data-testid="view3d" className="absolute inset-0" style={{ cursor: tool === 'select' ? 'default' : isOpeningTool(tool) ? 'crosshair' : tool === 'item' ? 'copy' : 'pointer' }} />
        {failed && <p className="absolute inset-0 grid place-items-center p-8 text-center">This browser cannot show 3D. Turn on hardware acceleration in its settings, then reload the page.</p>}
      </div>
    </section>
  );
}
