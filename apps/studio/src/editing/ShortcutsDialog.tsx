import { ACTIONS, OTHER_KEYS } from '@house/interaction';
import { useState } from 'react';
import { Button, Dialog, DialogActions, inputClass } from '../ui/controls.tsx';
import { showShortcut } from './shortcut.ts';

const ALL = [...ACTIONS.flatMap(({ name, shortcut }) => (shortcut ? [{ name, shortcut }] : [])), ...OTHER_KEYS];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const [search, setSearch] = useState('');
  const wanted = search.trim().toLowerCase();
  const found = ALL.filter(({ name, shortcut }) => `${name} ${showShortcut(shortcut)}`.toLowerCase().includes(wanted));
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      <label className="text-sm font-medium text-ink-soft">
        <span className="mb-1.5 block">Search</span>
        <input autoFocus autoComplete="off" className={inputClass} value={search} onChange={(event) => { setSearch(event.target.value); }} />
      </label>
      <dl className="mt-3 h-80 overflow-y-auto">
        {found.map(({ name, shortcut }) => (
          <div key={name} className="flex justify-between gap-4 border-b border-rule py-1.5 pr-2">
            <dt>{name}</dt><dd className="shrink-0 font-medium">{showShortcut(shortcut)}</dd>
          </div>
        ))}
        {found.length === 0 && <p className="py-2 text-ink-soft">No shortcut matches “{search}”.</p>}
      </dl>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}
