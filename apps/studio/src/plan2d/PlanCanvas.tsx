import type { Floor, Project } from '@house/model';
import type Konva from 'konva';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Layer, Shape, Stage } from 'react-konva';
import { useStore } from 'zustand';
import { useTheme } from '../app/theme.ts';
import { isMac } from '../editing/shortcut.ts';
import { usePhotos } from '../materials/textures.ts';
import { preferences } from '../state/preferences.ts';
import { drawOverlay, drawPlan, readColours, type Scene } from './draw.ts';
import { describePlan, floorBelow, type Editor, type Tool } from './editor.ts';

const OVER = { number: 'text', move: 'move', turn: 'grab' };
const heldKeys = (event: React.PointerEvent) => ({ shift: event.shiftKey, alt: event.altKey, mod: event.metaKey || event.ctrlKey });
const CURSOR: Record<Tool, string> = {
  select: 'default', wall: 'crosshair', room: 'crosshair', door: 'crosshair', window: 'crosshair', cutout: 'crosshair', partition: 'crosshair', platform: 'crosshair', ceiling: 'crosshair', column: 'crosshair', beam: 'crosshair', stair: 'crosshair', item: 'copy', measure: 'crosshair', tiles: 'pointer', paint: 'pointer', calibrate: 'crosshair',
};

/** Shows the plan and passes raw input to the editor. Konva only draws; it receives no events. */
export function PlanCanvas({ editor, project, floor, image }: { editor: Editor; project: Project; floor: Floor; image: ImageBitmap | null }) {
  const box = useRef<HTMLDivElement>(null);
  const state = useStore(editor.store);
  const { grid, dimensions, finishes, warnings, below: showBelow, show } = useStore(preferences);
  const below = showBelow ? floorBelow(project, floor.id) : null;
  const theme = useTheme((each) => each.theme);
  const [panning, setPanning] = useState(false);
  const spaceHeld = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const fontReady = useFontReady();
  const photos = usePhotos((each) => each.canvases);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- colours are read from the page, which changes with the theme
  const colours = useMemo(() => readColours(), [theme]);
  const { view, size } = state;
  const scene = useMemo<Scene>(
    () => ({ project, floor, below, view, size, colours, image, grid, dimensions, finishes, warnings: warnings && !state.dragging, show }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- drawn again once a font or a picture has loaded
    [project, floor, below, view, size, colours, image, grid, dimensions, finishes, warnings, state.dragging, show, fontReady, photos],
  );

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => { editor.resize({ width: element.clientWidth, height: element.clientHeight }); });
    observer.observe(element);
    const onWheel = (event: WheelEvent) => {
      event.preventDefault(); // needs a listener that is not passive
      const { left, top } = element.getBoundingClientRect();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      // A trackpad pinch arrives as a wheel event with Ctrl held.
      if (event.ctrlKey || event.metaKey) editor.zoom(Math.exp(-event.deltaY * unit * 0.008), { x: event.clientX - left, y: event.clientY - top });
      else editor.panBy(-event.deltaX * unit, -event.deltaY * unit);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    const onSpace = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      if (event.type === 'keydown' && event.target instanceof Element && event.target.closest('input, select, button, a, summary, dialog, [role=menu]')) return;
      spaceHeld.current = event.type === 'keydown';
      if (spaceHeld.current) event.preventDefault();
    };
    addEventListener('keydown', onSpace);
    addEventListener('keyup', onSpace);
    return () => {
      observer.disconnect();
      element.removeEventListener('wheel', onWheel);
      removeEventListener('keydown', onSpace);
      removeEventListener('keyup', onSpace);
    };
  }, [editor]);

  const position = (event: React.PointerEvent) => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };

  return (
    <div
      ref={box}
      role="img"
      aria-label={`${floor.name} plan: ${describePlan(floor)}`}
      data-testid="plan"
      className="absolute inset-0 touch-none overflow-hidden bg-paper select-none"
      style={{ cursor: panning ? 'grabbing' : editor.readOnly ? 'grab' : state.over && state.tool === 'select' ? OVER[state.over] : CURSOR[state.tool] }}
      onPointerDown={(event) => {
        // On a Mac, Ctrl and a click opens the menu.
        if (event.button > 1 || (isMac && event.ctrlKey)) return;
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); // applies a value being typed
        event.currentTarget.setPointerCapture(event.pointerId);
        const at = position(event);
        if (event.button === 1 || spaceHeld.current || editor.readOnly) {
          event.preventDefault();
          last.current = at;
          setPanning(true);
        } else {
          editor.pointerDown(at, heldKeys(event));
        }
      }}
      onPointerMove={(event) => {
        const at = position(event);
        if (last.current) {
          editor.panBy(at.x - last.current.x, at.y - last.current.y);
          last.current = at;
        } else {
          editor.pointerMove(at, heldKeys(event));
        }
      }}
      onPointerUp={(event) => {
        if (last.current) {
          last.current = null;
          setPanning(false);
        } else if (event.button === 0) {
          editor.pointerUp(position(event), heldKeys(event));
        }
      }}
      onPointerCancel={() => {
        last.current = null;
        setPanning(false);
        editor.cancel();
      }}
      onDoubleClick={() => { if (!editor.readOnly) editor.doubleClick(); }}
      onContextMenu={(event) => {
        event.preventDefault();
        if (editor.readOnly) return;
        const { left, top } = event.currentTarget.getBoundingClientRect();
        editor.openMenu({ x: event.clientX - left, y: event.clientY - top });
      }}
      onPointerLeave={() => { editor.pointerLeave(); }}
    >
      {size.width > 0 && (
        <Stage width={size.width} height={size.height} listening={false}>
          <PlanLayer scene={scene} />
          <Layer listening={false}>
            <Shape sceneFunc={(context: Konva.Context) => { drawOverlay(context._context, scene, state); }} />
          </Layer>
        </Stage>
      )}
    </div>
  );
}

/** Redrawn only when the plan or the view changes, not on every pointer move. */
const PlanLayer = memo(function PlanLayer({ scene }: { scene: Scene }) {
  return (
    <Layer listening={false}>
      <Shape sceneFunc={(context: Konva.Context) => { drawPlan(context._context, scene); }} />
    </Layer>
  );
});

function useFontReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    Promise.all([500, 600, 700].map((weight) => document.fonts.load(`${weight} 12px "Hanken Grotesk Variable"`)))
      .then(() => { setReady(true); }, () => undefined);
  }, []);
  return ready;
}
