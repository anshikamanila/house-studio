import { useStore } from 'zustand';
import type { Editor, Tool } from '../plan2d/editor.ts';

const TOOLS: { tool: Tool; name: string; key: string; path: string }[] = [
  { tool: 'select', name: 'Select', key: 'V', path: 'M5 3l12 9-5.2 1L9 18z' },
  { tool: 'wall', name: 'Wall', key: 'W', path: 'M3 15.5 15.5 3l2.5 2.5L5.5 18z' },
  { tool: 'room', name: 'Room', key: 'R', path: 'M3 4h15v13H3zM6 7h9v7H6z' },
  { tool: 'door', name: 'Door', key: 'D', path: 'M4 17V4a13 13 0 0 1 13 13M2 17h17' },
  { tool: 'window', name: 'Window', key: 'N', path: 'M2 8h17v5H2zM2 10.5h17' },
  { tool: 'cutout', name: 'Cut-out', key: 'C', path: 'M2.5 3h16v15h-16zM7 18v-6a3.5 3.5 0 0 1 7 0v6' },
  { tool: 'partition', name: 'Partition', key: 'P', path: 'M2.5 6h16v11h-16zM2.5 9h16M7.8 6v11M13.2 6v11' },
  { tool: 'platform', name: 'Platform', key: 'E', path: 'M2.5 9.5 11 6l7.5 3.5L10 13zM2.5 9.5v4L10 17v-4M10 17l8.5-3.5v-4' },
  { tool: 'ceiling', name: 'False ceiling', key: 'G', path: 'M2 4h17M5 4v5M16 4v5M3 9h15v2.5H3z' },
  { tool: 'column', name: 'Column', key: 'K', path: 'M5 3h11v2.5H5zM7 5.5h7v10H7zM5 15.5h11V18H5z' },
  { tool: 'beam', name: 'Beam', key: 'B', path: 'M2 5h17v5H2zM4 10v8M17 10v8' },
  { tool: 'stair', name: 'Stairs', key: 'S', path: 'M2.5 17.5v-3.5h4v-3.5h4V7h4V3.5h4v14z' },
  { tool: 'item', name: 'Furniture', key: 'I', path: 'M4 10V6.5A2.5 2.5 0 0 1 6.500 4h8A2.500 2.500 0 0 1 17 6.500V10M2 10.500a1.500 1.500 0 0 1 3 0V12h11v-1.500a1.500 1.500 0 0 1 3 0V16H2zM4 16v2M17 16v2' },
  { tool: 'measure', name: 'Measure', key: 'M', path: 'M2 7h17v7H2zM6 7v3M10.5 7v4M15 7v3' },
  { tool: 'tiles', name: 'Tiles', key: 'T', path: 'M3 3h7v7H3zM11.5 3h7v7h-7zM3 11.5h7v7H3zM11.5 11.5h7v7h-7z' },
  { tool: 'paint', name: 'Finishes', key: 'F', path: 'M3 3.5h13v5H3zM16 6h2.5v5H10v3M8.5 14h3v5h-3z' },
];
const BY_KEY = new Map(TOOLS.map(({ key, tool }) => [key.toLowerCase(), tool]));
export const toolForKey = (key: string) => BY_KEY.get(key.toLowerCase());

export function ToolPalette({ editor }: { editor: Editor }) {
  const active = useStore(editor.store, (state) => state.tool);
  return (
    <nav aria-label="Drawing tools" className="chrome flex w-[76px] border-r border-rule shrink-0 flex-col overflow-y-auto p-1.5 [&>*]:shrink-0">
      {TOOLS.map(({ tool, name, key, path }) => (
        <button
          key={tool}
          type="button"
          aria-pressed={active === tool}
          aria-keyshortcuts={key}
          title={`${name} (${key})`}
          onClick={() => { editor.setTool(tool); }}
          className={`flex cursor-pointer flex-col items-center rounded border-2 py-px text-[13px] leading-tight font-medium ${name.length > 11 ? 'text-xs tracking-tight whitespace-nowrap' : ''} ${active === tool ? 'border-accent bg-hover text-accent' : 'border-transparent hover:bg-hover'}`}
        >
          <svg aria-hidden viewBox="0 0 21 21" className="h-[22px] w-[22px] fill-none stroke-current" strokeWidth="1.5" strokeLinejoin="round"><path d={path} /></svg>
          {name}
        </button>
      ))}
    </nav>
  );
}
