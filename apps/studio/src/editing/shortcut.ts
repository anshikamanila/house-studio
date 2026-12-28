const MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
const NAMES: Record<string, string> = MAC ? { Mod: '⌘', Shift: '⇧', Alt: '⌥' } : { Mod: 'Ctrl' };
export const isMac = MAC;

/** Writes a shortcut the way this computer's keyboard does. */
export const showShortcut = (shortcut: string) => shortcut.split('+').map((part) => NAMES[part] ?? part).join(' ');
