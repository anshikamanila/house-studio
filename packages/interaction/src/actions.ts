import type { Floor } from '@house/model';
import { isLocked, lockable, turnable, unitCount, wallsIn, type Alignment } from './edits.ts';
import { groupOf, type Selection } from './selection.ts';

export type ActionId =
  | 'edit' | 'cut' | 'copy' | 'paste' | 'duplicate' | 'delete' | 'lock' | 'unlock' | 'group' | 'ungroup' | 'turnLeft' | 'turnRight'
  | 'flipHinge' | 'flipSwing' | 'spaceAcross' | 'spaceUp' | 'selectAll' | `align-${Alignment}`;

export interface ActionContext {
  floor: Floor;
  selected: readonly Selection[];
  canPaste: boolean;
}

export interface Action {
  id: ActionId;
  name: string;
  /** Written with Mod for Ctrl or Command. */
  shortcut?: string;
  /** Items in the same section sit together in a menu. */
  section: 'main' | 'change' | 'arrange' | 'space' | 'general';
  /** Shown on the small toolbar as well as in the menu. */
  common?: boolean;
  applies: (context: ActionContext) => boolean;
}

const some = ({ selected }: ActionContext) => selected.length > 0;
const single = (kind: Selection['kind']) => ({ selected }: ActionContext) => selected.length === 1 && selected[0]?.kind === kind;
const solid = ({ selected }: ActionContext) => selected.some((item) => item.kind === 'wall' || item.kind === 'opening' || item.kind === 'element' || item.kind === 'room');
const turns = ({ floor, selected }: ActionContext) => wallsIn(floor, selected).length + turnable(floor, selected).length > 0;
const door = (context: ActionContext) => {
  const [item] = context.selected;
  return context.selected.length === 1 && item?.kind === 'opening' && context.floor.openings[item.id]?.kind === 'door';
};
const units = (least: number) => ({ floor, selected }: ActionContext) => unitCount(floor, selected) >= least;
/** One whole group and nothing else. */
const oneGroup = ({ floor, selected }: ActionContext) => {
  const [first] = selected;
  const group = first && groupOf(floor, first);
  return group !== undefined && selected.every((item) => groupOf(floor, item) === group);
};

/** The only list of actions. The menu, the toolbar, the keyboard and the shortcut list all read it. */
export const ACTIONS: readonly Action[] = [
  { id: 'edit', name: 'Edit details', shortcut: 'Enter', section: 'main', common: true, applies: some },
  { id: 'duplicate', name: 'Duplicate', shortcut: 'Mod+D', section: 'main', common: true, applies: solid },
  { id: 'cut', name: 'Cut', shortcut: 'Mod+X', section: 'main', applies: solid },
  { id: 'copy', name: 'Copy', shortcut: 'Mod+C', section: 'main', applies: solid },
  { id: 'paste', name: 'Paste', shortcut: 'Mod+V', section: 'main', applies: ({ canPaste }) => canPaste },
  { id: 'turnLeft', name: 'Turn 90° left', shortcut: 'Shift+,', section: 'change', applies: turns },
  { id: 'turnRight', name: 'Turn 90° right', shortcut: 'Shift+.', section: 'change', applies: turns },
  { id: 'flipHinge', name: 'Swap hinge side', shortcut: 'H', section: 'change', common: true, applies: door },
  { id: 'flipSwing', name: 'Swap opening side', shortcut: 'O', section: 'change', common: true, applies: door },
  { id: 'group', name: 'Group', shortcut: 'Mod+G', section: 'arrange', common: true, applies: (context) => lockable(context.selected).length > 1 && !oneGroup(context) },
  { id: 'ungroup', name: 'Ungroup', shortcut: 'Mod+Shift+G', section: 'arrange', common: true, applies: ({ floor, selected }) => selected.some((item) => groupOf(floor, item)) },
  { id: 'lock', name: 'Lock', shortcut: 'L', section: 'arrange', common: true, applies: ({ floor, selected }) => lockable(selected).length > 0 && !selected.some((item) => isLocked(floor, item)) },
  { id: 'unlock', name: 'Unlock', shortcut: 'L', section: 'arrange', common: true, applies: ({ floor, selected }) => selected.some((item) => isLocked(floor, item)) },
  { id: 'align-left', name: 'Align left', section: 'space', applies: units(2) },
  { id: 'align-centre', name: 'Align centres', section: 'space', applies: units(2) },
  { id: 'align-right', name: 'Align right', section: 'space', applies: units(2) },
  { id: 'align-top', name: 'Align top', section: 'space', applies: units(2) },
  { id: 'align-middle', name: 'Align middles', section: 'space', applies: units(2) },
  { id: 'align-bottom', name: 'Align bottom', section: 'space', applies: units(2) },
  { id: 'spaceAcross', name: 'Space evenly across', section: 'space', applies: units(3) },
  { id: 'spaceUp', name: 'Space evenly up', section: 'space', applies: units(3) },
  { id: 'selectAll', name: 'Select all', shortcut: 'Mod+A', section: 'general', applies: ({ floor }) => Object.keys(floor.walls).length + Object.keys(floor.elements).length > 0 },
  { id: 'delete', name: 'Delete', shortcut: 'Delete', section: 'general', common: true, applies: (context) => some(context) && !single('vertex')(context) },
  { id: 'delete', name: 'Join into one wall', shortcut: 'Delete', section: 'general', applies: single('vertex') },
];

export const actionsFor = (context: ActionContext) => ACTIONS.filter((action) => action.applies(context));

export interface KeyPress { key: string; mod: boolean; shift: boolean; alt: boolean }

/** Finds the action for a key press. Backspace does the same as Delete. */
export function actionForKey(press: KeyPress, context: ActionContext): Action | undefined {
  if (press.alt) return undefined;
  return ACTIONS.find((action) => action.shortcut !== undefined && matches(action.shortcut, press) && action.applies(context));
}

// Shift changes the character that some keys give.
const PLAIN: Record<string, string> = { '<': ',', '>': '.', backspace: 'delete' };

function matches(shortcut: string, press: KeyPress): boolean {
  const parts = shortcut.toLowerCase().split('+');
  const key = press.key.toLowerCase();
  return parts.at(-1) === (PLAIN[key] ?? key) && parts.includes('mod') === press.mod && parts.includes('shift') === press.shift;
}

/** Keys that are not actions on a selection, for the shortcut list. */
export const OTHER_KEYS: readonly { name: string; shortcut: string }[] = [
  { name: 'Select tool', shortcut: 'V' }, { name: 'Wall tool', shortcut: 'W' }, { name: 'Room tool', shortcut: 'R' },
  { name: 'Door tool', shortcut: 'D' }, { name: 'Window tool', shortcut: 'N' }, { name: 'Measure tool', shortcut: 'M' },
  { name: 'Tiles tool', shortcut: 'T' }, { name: 'Finishes tool', shortcut: 'F' }, { name: 'Partition tool', shortcut: 'P' }, { name: 'Cut-out tool', shortcut: 'C' },
  { name: 'Platform tool', shortcut: 'E' }, { name: 'Ceiling tool', shortcut: 'G' }, { name: 'Column tool', shortcut: 'K' }, { name: 'Beam tool', shortcut: 'B' }, { name: 'Stairs tool', shortcut: 'S' }, { name: 'Furniture tool', shortcut: 'I' },
  { name: 'Undo', shortcut: 'Mod+Z' }, { name: 'Redo', shortcut: 'Mod+Shift+Z' },
  { name: 'Leave the current mode, then clear the selection', shortcut: 'Escape' },
  { name: 'Move by one grid step', shortcut: 'Arrow keys' }, { name: 'Move by ten grid steps', shortcut: 'Shift+Arrow keys' }, { name: 'Move by 1 mm', shortcut: 'Alt+Arrow keys' },
  { name: 'Add to or remove from the selection', shortcut: 'Shift+Click' }, { name: 'Choose the next item underneath', shortcut: 'Click again' },
  { name: 'Turn what is being placed', shortcut: 'Shift+, or .' }, { name: 'Place several of the same item', shortcut: 'Shift+Click' },
  { name: 'Duplicate while dragging', shortcut: 'Alt+Drag' }, { name: 'Drag or draw without snapping', shortcut: 'Mod+Drag' },
  { name: 'Move the view', shortcut: 'Space+Drag' }, { name: 'Zoom', shortcut: 'Mod+Scroll' }, { name: 'Show this list', shortcut: '?' },
];
