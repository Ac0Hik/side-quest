import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { newId, type NewPhoto } from '../store/db';
import { useStore } from '../store/store';
import { shrinkPhoto } from './shrink';
import { useToast } from './toast';

/** A photo picked for a log that is not saved yet, with a preview URL. */
export interface PickedPhoto extends NewPhoto {
  url: string;
}

/** New photos for a form; their preview URLs are freed when the form goes away. */
export function usePickedPhotos(): [PickedPhoto[], (next: PickedPhoto[]) => void] {
  const [picked, setPicked] = useState<PickedPhoto[]>([]);
  const ref = useRef(picked);
  ref.current = picked;
  useEffect(() => () => ref.current.forEach((p) => URL.revokeObjectURL(p.url)), []);
  const update = (next: PickedPhoto[]): void => {
    for (const p of picked) if (!next.includes(p)) URL.revokeObjectURL(p.url);
    setPicked(next);
  };
  return [picked, update];
}

/** Full-size view; tap outside or press Escape to close. */
function Viewer({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="photo-viewer" role="dialog" aria-modal="true" aria-label="Photo" onClick={onClose}>
      <img src={url} alt="Proof" onClick={(e) => e.stopPropagation()} />
      <button type="button" className="btn-ghost" onClick={onClose}>
        CLOSE
      </button>
    </div>
  );
}

function Thumb({ url, label }: { url: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="photo-thumb" aria-label={label} onClick={() => setOpen(true)}>
        <img src={url} alt="" />
      </button>
      {open && <Viewer url={url} onClose={() => setOpen(false)} />}
    </>
  );
}

/** A saved photo, loaded from this device. It may not have arrived from the device that took it. */
function SavedThumb({ id, label }: { id: string; label: string }) {
  const { loadPhoto, photosVersion } = useStore();
  const [url, setUrl] = useState<string | null | 'missing'>(null);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    void loadPhoto(id).then((blob) => {
      if (!live) return;
      made = blob && URL.createObjectURL(blob);
      setUrl(made ?? 'missing');
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id, loadPhoto, photosVersion]);
  if (url === null) return <span className="photo-thumb" aria-hidden="true" />;
  if (url === 'missing') {
    return (
      <span className="photo-thumb photo-missing" title="This photo is on another device. It arrives here through cloud sync.">
        NOT ON THIS DEVICE
      </span>
    );
  }
  return <Thumb url={url} label={label} />;
}

/** The photos attached to a log, as thumbnails that open full size. */
export function PhotoStrip({ ids }: { ids: readonly string[] }) {
  if (ids.length === 0) return null;
  return (
    <span className="photo-strip">
      {ids.map((id, i) => (
        <SavedThumb key={id} id={id} label={`Open photo ${i + 1}`} />
      ))}
    </span>
  );
}

/**
 * Photos for a proof log: already saved ones (by id) and newly picked ones.
 * On a phone the button offers both the camera and the gallery.
 */
export function PhotoField({
  saved = [],
  onSavedChange,
  picked,
  onPickedChange,
}: {
  saved?: readonly string[];
  onSavedChange?: (ids: string[]) => void;
  picked: PickedPhoto[];
  onPickedChange: (next: PickedPhoto[]) => void;
}) {
  const flash = useToast();
  const [busy, setBusy] = useState(false);

  const add = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (files.length === 0) return;
    setBusy(true);
    const added: PickedPhoto[] = [];
    let failed = 0;
    for (const file of files) {
      try {
        const blob = await shrinkPhoto(file);
        added.push({ id: newId(), blob, url: URL.createObjectURL(blob) });
      } catch {
        failed += 1;
      }
    }
    setBusy(false);
    if (failed > 0) flash(failed === files.length ? 'Could not read that photo' : `Could not read ${failed} of the photos`);
    if (added.length > 0) onPickedChange([...picked, ...added]);
  };

  const count = saved.length + picked.length;
  return (
    <div className="field">
      <span className="mono-label">PHOTOS{count > 0 && ` · ${count}`}</span>
      {count > 0 && (
        <ul className="photo-grid">
          {saved.map((id, i) => (
            <li key={id}>
              <SavedThumb id={id} label={`Open photo ${i + 1}`} />
              <button type="button" className="icon-btn" aria-label={`Remove photo ${i + 1}`} onClick={() => onSavedChange?.(saved.filter((x) => x !== id))}>
                ✕
              </button>
            </li>
          ))}
          {picked.map((p, i) => (
            <li key={p.id}>
              <Thumb url={p.url} label={`Open photo ${saved.length + i + 1}`} />
              <button type="button" className="icon-btn" aria-label={`Remove photo ${saved.length + i + 1}`} onClick={() => onPickedChange(picked.filter((x) => x !== p))}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className={busy ? 'btn-ghost photo-add busy' : 'btn-ghost photo-add'}>
        {busy ? 'READING PHOTO…' : '+ ADD PHOTO'}
        <input type="file" accept="image/*" multiple className="visually-hidden" disabled={busy} aria-label="Add photo" onChange={(e) => void add(e)} />
      </label>
    </div>
  );
}
