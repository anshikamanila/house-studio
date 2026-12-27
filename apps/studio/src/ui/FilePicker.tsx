import { useId } from 'react';

/** A button that opens the browser's file chooser. */
export function FilePicker({ label, accept = 'image/png,image/jpeg,image/webp', onPick }: { label: string; accept?: string; onPick: (file: File) => Promise<void> }) {
  const id = useId();
  return (
    <div className="relative flex">
      <input
        id={id} type="file" accept={accept} className="peer absolute inset-0 w-full cursor-pointer opacity-0"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ''; // lets the same file be chosen again
          if (file) void onPick(file);
        }}
      />
      <label htmlFor={id} className="flex h-9 grow cursor-pointer items-center justify-center rounded border border-control-line bg-paper px-3 font-medium whitespace-nowrap peer-hover:bg-olive-wash peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink">{label}</label>
    </div>
  );
}
