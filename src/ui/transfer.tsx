// Moving the event log in and out as a JSON file. The same file is both the
// manual backup and the sync file: importing only ever adds missing events.

import { useRef, useState } from 'react';
import { plural } from '../core/format';
import type { SyncFile } from '../core/log';
import { useStore } from '../store/store';
import { useToast } from './toast';

function fileName(file: SyncFile): string {
  const d = new Date(file.exportedAt);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `skill-tracker-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
}

/** On a phone, open the share sheet (AirDrop, Files, iCloud); elsewhere, download. */
export async function saveText(name: string, text: string, type: string, title: string): Promise<void> {
  const isTouch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (isTouch && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
    const shareFile = new File([text], name, { type });
    if (navigator.canShare({ files: [shareFile] })) {
      try {
        await navigator.share({ files: [shareFile], title });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        // Sharing failed for another reason: fall through to a plain download.
      }
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function saveFile(file: SyncFile): Promise<void> {
  return saveText(fileName(file), JSON.stringify(file), 'application/json', 'Skill Tracker sync file');
}

export function TransferButtons({ exportLabel, importLabel }: { exportLabel: string; importLabel: string }) {
  const { exportFile, importFile } = useStore();
  const flash = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const onExport = (): void => {
    setError(null);
    exportFile()
      .then(saveFile)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Export failed.'));
  };

  const onPick = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setError(null);
    try {
      const { added, conflicts } = await importFile(await file.text());
      if (conflicts > 0) flash(`${plural(conflicts, 'conflict')} to resolve`);
      else flash(added === 0 ? 'Already up to date' : `${plural(added, 'change')} merged`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed.');
    }
  };

  return (
    <>
      <div className="btn-row">
        <button type="button" className="btn-outline grow" onClick={onExport}>
          {exportLabel}
        </button>
        <button type="button" className="btn-outline grow" onClick={() => input.current?.click()}>
          {importLabel}
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="visually-hidden"
        aria-label={importLabel}
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          void onPick(file);
        }}
      />
      {error && (
        <p className="warn-box" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
