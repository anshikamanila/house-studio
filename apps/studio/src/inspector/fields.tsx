import { formatLength, parseLength, type DisplayUnit, type Floor, type Project } from '@house/model';
import type { Editor } from '../plan2d/editor.ts';
import { CommitField } from '../ui/controls.tsx';

export interface PanelProps {
  editor: Editor;
  project: Project;
  floor: Floor;
}

/** A length field that shows the display unit and turns typed text into millimetres. */
export function LengthField({ label, value, unit, hint, onCommit }: {
  label: string; value: number; unit: DisplayUnit; hint?: string; onCommit: (mm: number) => string | null;
}) {
  return (
    <CommitField
      label={`${label} (${unit})`}
      value={formatLength(value, unit)}
      {...(hint ? { hint } : {})}
      onCommit={(text) => {
        const mm = parseLength(text, unit);
        return mm === null ? 'Enter a length, such as 150 or 0.15 m.' : onCommit(mm);
      }}
    />
  );
}
