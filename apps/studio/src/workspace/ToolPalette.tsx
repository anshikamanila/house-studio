import { useStore } from 'zustand';
import type { Editor, Tool } from '../plan2d/editor.ts';

const TOOLS: { tool: Tool; name: string; key: string; path: string }[] = [
  { tool: 'select', name: 'Select', key: 'V', path: 'M5 3l12 9-5.2 1L9 18z' },
  { tool: 'wall', name: 'Wall', key: 'W', path: 'M3 15.5 15.5 3l2.5 2.5L5.5 18z' },
  { tool: 'room', name: 'Room', key: 'R', path: 'M3 4h15v13H3zM6 7h9v7H6z' },
  { tool: 'door', name: 'Door', key: 'D', path: 'M4 17V4a13 13 0 0 1 13 13M2 17h17' },
  { tool: 'window', name: 'Window', key: 'N', path: 'M2 8h17v5H2zM2 10.5h17' },
  { tool: 'measure', name: 'Measure', key: 'M', path: 'M2 7h17v7H2zM6 7v3M10.5 7v4M15 7v3' },
  { tool: 'tiles', name: 'Tiles', key: 'T', path: 'M3 3h7v7H3zM11.5 3h7v7h-7zM3 11.5h7v7H3zM11.5 11.5h7v7h-7z' },
  { tool: 'paint', name: 'Finishes', key: 'F', path: 'M3 3.5h13v5H3zM16 6h2.5v5H10v3M8.5 14h3v5h-3z' },
];
const BY_KEY = new Map(TOOLS.map(({ key, tool }) => [key.toLowerCase(), tool]));
export const toolForKey = (key: string) => BY_KEY.get(key.toLowerCase());

export function ToolPalette({ editor }: { editor: Editor }) {
  const active = useStore(editor.store, (state) => state.tool);
  return (
    <nav aria-label="Drawing tools" className="chrome flex w-[76px] border-r border-rule shrink-0 flex-col gap-1 overflow-y-auto p-2 [&>*]:shrink-0">
      {TOOLS.map(({ tool, name, key, path }) => (
        <button
          key={tool}
          type="button"
          aria-pressed={active === tool}
          aria-keyshortcuts={key}
          title={`${name} (${key})`}
          onClick={() => { editor.setTool(tool); }}
          className={`flex cursor-pointer flex-col items-center gap-0.5 rounded border-2 py-1.5 text-[13px] font-medium ${active === tool ? 'border-accent bg-hover text-accent' : 'border-transparent hover:bg-hover'}`}
        >
          <svg aria-hidden viewBox="0 0 21 21" className="h-[22px] w-[22px] fill-none stroke-current" strokeWidth="1.5" strokeLinejoin="round"><path d={path} /></svg>
          {name}
        </button>
      ))}
    </nav>
  );
}
