import { UNIT_LABELS, formatLength, lengthText, parseLength, type DisplayUnit, type Floor, type Project } from '@house/model';
import { parseColour } from '@house/finishes';
import { useState, type ComponentProps, type ReactNode } from 'react';
import type { Editor } from '../plan2d/editor.ts';
import { Button, Check, CommitField, ErrorText, inputClass } from '../ui/controls.tsx';

export interface PanelProps {
  editor: Editor;
  project: Project;
  floor: Floor;
}

/** A length field that shows the display unit and turns typed text into millimetres. Null means several different values. */
export function LengthField({ label, value, unit, hint, onCommit }: {
  label: string; value: number | null; unit: DisplayUnit; hint?: string; onCommit: (mm: number) => string | null;
}) {
  return (
    <CommitField
      label={`${label} (${UNIT_LABELS[unit]})`}
      value={value === null ? '' : formatLength(value, unit)}
      placeholder={value === null ? 'Mixed' : undefined}
      {...(hint ? { hint } : {})}
      onCommit={(text) => {
        const mm = parseLength(text, unit);
        return mm === null ? `Enter a length, such as ${EXAMPLE[unit]}.` : onCommit(mm);
      }}
    />
  );
}
export const EXAMPLE: Record<DisplayUnit, string> = { mm: '150 or 0.15 m', cm: '15 or 0.15 m', m: '0.15 or 150 mm', in: '6 1/2 or 150 mm', 'ft-in': '14\' 6" or 4.2 m' };

const UNITS: readonly (readonly [DisplayUnit, string, string])[] = [
  ['mm', 'mm', 'Millimetres'], ['cm', 'cm', 'Centimetres'], ['m', 'm', 'Metres'], ['in', 'in', 'Inches'], ['ft-in', 'ft in', 'Feet and inches'],
];

/** Sits above every measurement, so that the unit can be changed wherever lengths are typed. */
export const UnitSwitch = ({ editor, unit }: { editor: Editor; unit: DisplayUnit }) => (
  <div className="sticky -top-4 z-10 -mx-4 -mt-4 mb-4 flex items-center gap-3 border-b border-rule bg-sheet px-4 py-2.5 lg:-top-5 lg:-mx-5 lg:-mt-5 lg:px-5">
    <span className="text-sm font-medium text-ink-soft">Units</span>
    <div role="group" aria-label="Units" className="flex flex-1 rounded border border-control-line bg-paper p-0.5">
      {UNITS.map(([each, label, name]) => (
        <button
          key={each} type="button" aria-label={name} title={name} aria-pressed={each === unit}
          className={`h-7 flex-1 cursor-pointer rounded-sm px-1 text-sm font-medium whitespace-nowrap ${each === unit ? 'bg-action text-on-action' : 'hover:bg-hover'}`}
          onClick={() => { if (each !== unit) editor.run({ type: 'project.setDisplayUnit', unit: each }); }}
        >
          {label}
        </button>
      ))}
    </div>
  </div>
);

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-4 border-t border-rule py-5 first:border-0 first:pt-0">
    <h3 className="font-semibold">{title}</h3>
    {children}
  </section>
);

export const Fact = ({ label, value }: { label: string; value: string }) => (
  <div className="flex justify-between gap-3"><dt className="text-ink-soft">{label}</dt><dd className="font-medium">{value}</dd></div>
);
export const LengthFact = ({ label, value, unit }: { label: string; value: number; unit: DisplayUnit }) => <Fact label={label} value={lengthText(value, unit)} />;

export function TextField({ label, value, onChange, autoFocus = false }: { label: string; value: string; onChange: (text: string) => void; autoFocus?: boolean }) {
  return (
    <label className="block min-w-0 flex-1 text-sm font-medium text-ink-soft">
      <span className="mb-1.5 block">{label}</span>
      <input autoFocus={autoFocus} autoComplete="off" className={inputClass} value={value} onChange={(event) => { onChange(event.target.value); }} />
    </label>
  );
}

/** Remembers why the last change was refused, until one succeeds. A change that was refused gives back the reason as text. */
function useRefusal() {
  const [reason, setReason] = useState<string | null>(null);
  return { attempt: (result: unknown) => { setReason(typeof result === 'string' ? result : null); }, message: reason && <ErrorText>{reason}</ErrorText> };
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => unknown }) {
  const { attempt, message } = useRefusal();
  return (
    <div>
      <label className="block text-sm font-medium text-ink-soft">
        <span className="mb-1.5 block">{label}</span>
        <select
          className={`${inputClass} text-[15px] font-normal`}
          value={value}
          onChange={(event) => {
            const chosen = options.find(([each]) => each === event.target.value);
            if (chosen) attempt(onChange(chosen[0]));
          }}
        >
          {options.map(([each, name]) => <option key={each} value={each}>{name}</option>)}
        </select>
      </label>
      {message}
    </div>
  );
}

/** A tick box for a property of the project. */
export function Tick({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => unknown }) {
  const { attempt, message } = useRefusal();
  return <div><Check label={label} checked={checked} onChange={(next) => { attempt(onChange(next)); }} />{message}</div>;
}

/** A button that changes the project. */
export function Change({ children, onClick, ...rest }: Omit<ComponentProps<typeof Button>, 'onClick'> & { onClick: () => unknown }) {
  const { attempt, message } = useRefusal();
  return <div><Button {...rest} onClick={() => { attempt(onClick()); }}>{children}</Button>{message}</div>;
}

/** Two numbers and the buttons that use them. An empty box counts as zero. */
export function PairForm({ labels, unit, actions }: {
  labels: [string, string]; unit: DisplayUnit; actions: { name: string; run: (x: number, y: number) => string | null }[];
}) {
  const [text, setText] = useState<[string, string]>(['', '']);
  const [error, setError] = useState<string | null>(null);
  const submit = (action: (typeof actions)[number]) => {
    const [x, y] = text.map((each) => (each.trim() === '' ? 0 : parseLength(each, unit)));
    if (x === undefined || y === undefined || x === null || y === null) {
      setError(`Enter a length, such as ${EXAMPLE[unit]}.`);
      return;
    }
    const problem = action.run(x, y);
    setError(problem);
    if (!problem) setText(['', '']);
  };
  const empty = text.every((each) => each.trim() === '');
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (actions[0] && !empty) submit(actions[0]);
      }}
    >
      <div className="flex gap-3">
        <TextField label={`${labels[0]} (${UNIT_LABELS[unit]})`} value={text[0]} onChange={(value) => { setText([value, text[1]]); }} />
        <TextField label={`${labels[1]} (${UNIT_LABELS[unit]})`} value={text[1]} onChange={(value) => { setText([text[0], value]); }} />
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex gap-2">
        {actions.map((action, index) => <Button key={action.name} type={index === 0 ? 'submit' : 'button'} disabled={empty} onClick={index === 0 ? undefined : () => { submit(action); }}>{action.name}</Button>)}
      </div>
    </form>
  );
}

export function ColourField({ label, value, onCommit }: { label: string; value: string; onCommit: (colour: string) => string | null }) {
  return (
    <div className="flex items-end gap-1.5 [&>div]:flex-1">
      <CommitField
        label={label} value={value.toUpperCase()}
        onCommit={(text) => {
          const colour = parseColour(text);
          return colour ? onCommit(colour) : 'Enter a colour, such as #B9B9B4 or 185, 185, 180.';
        }}
      />
      <ColourWell label={`${label} picker`} value={value} onPick={onCommit} />
    </div>
  );
}

/** The system's colour chooser. The colour is applied once, when the chooser closes. */
export function ColourWell({ label, value, onPick }: { label: string; value: string; onPick: (colour: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const finish = () => {
    if (draft && draft !== value) onPick(draft);
    setDraft(null);
  };
  return <input type="color" aria-label={label} className="h-9 w-9 shrink-0 cursor-pointer rounded border border-control-line bg-paper p-1" value={draft ?? value} onChange={(event) => { setDraft(event.target.value); }} onBlur={finish} />;
}

/** A number between two limits. */
export function NumberField({ label, value, from, to, whole = false, onCommit }: { label: string; value: number; from: number; to: number; whole?: boolean; onCommit: (value: number) => string | null }) {
  return (
    <CommitField
      label={label} value={String(value)}
      onCommit={(text) => {
        const number = Number(text.replace('%', '').trim());
        return text.trim() === '' || !(number >= from && number <= to) || (whole && !Number.isInteger(number)) ? `Enter a ${whole ? 'whole ' : ''}number from ${from} to ${to}.` : onCommit(number);
      }}
    />
  );
}
