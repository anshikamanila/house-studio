import { checkName } from '@house/model';
import { useId, useState } from 'react';
import { Button, Dialog, DialogActions, ErrorText, inputClass } from '../ui/controls.tsx';

/** `onSubmit` returns a message if the action failed; the dialog then stays open. */
export function NameDialog({ title, action, initial, onSubmit, onClose }: {
  title: string;
  action: string;
  initial: string;
  onSubmit: (name: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const problem = checkName(name)?.message;
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(await onSubmit(name));
    setBusy(false);
  };

  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void submit();
        }}
      >
        <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink-soft">Project name</label>
        <input
          id={id}
          autoFocus
          autoComplete="off"
          className={inputClass}
          value={name}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => { setName(event.target.value); }}
          onFocus={(event) => { event.target.select(); }}
        />
        {error && <ErrorText id={`${id}-error`}>{error}</ErrorText>}
        <DialogActions>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={busy}>{action}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
