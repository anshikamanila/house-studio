import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';

const VARIANTS = {
  primary: 'bg-action text-on-action hover:opacity-90',
  outline: 'border border-control-line bg-paper hover:bg-hover',
  quiet: 'hover:bg-hover',
  danger: 'border border-danger text-danger hover:bg-hover',
};

export function Button({ variant = 'outline', className = '', ...props }: ComponentProps<'button'> & { variant?: keyof typeof VARIANTS }) {
  return (
    <button
      type="button"
      className={`h-9 shrink-0 cursor-pointer rounded px-3 font-medium whitespace-nowrap disabled:cursor-default disabled:opacity-45 ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

/** The row of controls above a view. It wraps when the view is narrow, and tells what floats over the view how tall it is. */
export function ViewOptions({ children }: { children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const own = row.current;
    const area = own?.closest<HTMLElement>('[data-views]');
    if (!own || !area) return;
    const observer = new ResizeObserver(() => { area.style.setProperty('--view-options', `${own.offsetHeight}px`); });
    observer.observe(own);
    return () => { observer.disconnect(); };
  }, []);
  return <div ref={row} className="flex min-h-11 shrink-0 flex-wrap items-center gap-1 border-b border-rule bg-sheet px-2 py-1 text-sm">{children}</div>;
}

/** A modal dialog. The browser supplies focus trapping, Escape and focus return. */
export function Dialog({ title, wide = false, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        // This event arrives late. If the dialog is open again (StrictMode mounts twice), it is out of date.
        if (!ref.current || ref.current.open) return;
        // Browsers close a dialog on repeated Escape even if that was prevented. Reopen it if it is still needed.
        onClose();
        setTimeout(() => {
          if (ref.current && !ref.current.open) ref.current.showModal();
        });
      }}
      className={`${wide ? 'w-[880px]' : 'w-[440px]'} max-w-[calc(100vw-2rem)] rounded-md border border-control-line bg-sheet p-6 text-ink`}
    >
      <h2 id={titleId} className="mb-3 text-xl font-semibold text-balance">{title}</h2>
      {children}
    </dialog>
  );
}

export const DialogActions = ({ children }: { children: ReactNode }) => <div className="mt-6 flex justify-end gap-2">{children}</div>;

export const ErrorText = ({ id, children }: { id?: string; children: ReactNode }) => (
  <p id={id} role="alert" className="mt-1.5 text-sm text-danger">{children}</p>
);

export const inputClass = 'h-9 w-full rounded border border-control-line bg-paper px-2.5 text-ink aria-invalid:border-danger';

/**
 * A text field that applies its value on Enter or when it loses focus, and restores it on Escape.
 * `onCommit` returns a message if the value was refused; the typed text is then kept for correction.
 */
export function CommitField({ label, hint, value, placeholder, onCommit }: {
  label: string;
  hint?: string;
  placeholder?: string | undefined;
  value: string;
  onCommit: (text: string) => string | null;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');

  const finish = () => {
    const problem = cancelled.current || draft === null || draft === value ? null : onCommit(draft);
    cancelled.current = false;
    setError(problem);
    if (!problem) setDraft(null);
  };

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink-soft">{label}</label>
      <input
        id={id}
        className={inputClass}
        value={draft ?? value}
        placeholder={placeholder}
        autoComplete="off"
        aria-invalid={error !== null}
        aria-describedby={describedBy || undefined}
        onChange={(event) => { setDraft(event.target.value); }}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            cancelled.current = true;
            event.currentTarget.blur();
          }
        }}
      />
      {error && <ErrorText id={`${id}-error`}>{error}</ErrorText>}
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-sm text-ink-soft">{hint}</p>}
    </div>
  );
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded px-3 font-medium whitespace-nowrap hover:bg-hover">
      <input type="checkbox" className="h-4 w-4 accent-action" checked={checked} onChange={(event) => { onChange(event.target.checked); }} />
      {label}
    </label>
  );
}

/** A few choices side by side, of which one applies. */
export function Segments<T extends string>({ label, value, options, fill = false, onChange }: {
  label: string; value: T | null; options: readonly (readonly [T, string])[]; fill?: boolean; onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className={`flex rounded border border-control-line bg-paper p-0.5 text-sm ${fill ? 'w-full shrink-0' : 'flex-wrap'}`}>
      {options.map(([each, name]) => (
        <button
          key={each} type="button" aria-pressed={each === value} onClick={() => { onChange(each); }}
          className={`h-7 cursor-pointer rounded-sm px-2.5 font-medium whitespace-nowrap ${fill ? 'flex-1' : ''} ${each === value ? 'bg-action text-on-action' : 'hover:bg-hover'}`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
