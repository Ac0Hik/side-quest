// "Import from file or text" at the top of the new skill and new template
// editors. A valid file fills the editor; a file with mistakes fills nothing.

import { useRef, useState } from 'react';
import { IMPORT_EXAMPLE, IMPORT_GUIDE, parseSkillFile, type ImportedSkill } from '../core/importer';
import { newId } from '../store/db';
import { useToast } from './toast';
import { saveText } from './transfer';

export function ImportPanel({ onImport }: { onImport: (skill: ImportedSkill) => void }) {
  const flash = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  const load = (raw: string): void => {
    const result = parseSkillFile(raw, newId);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    setText('');
    setOpen(false);
    onImport(result.skill);
    flash('Imported. Check it, then save');
  };

  const copyExample = (): void => {
    navigator.clipboard.writeText(IMPORT_EXAMPLE).then(
      () => flash('Example copied'),
      () => {
        // No clipboard access: put it in the box to copy by hand.
        setText(IMPORT_EXAMPLE);
        flash('Example is in the box below');
      },
    );
  };

  if (!open) {
    return (
      <button type="button" className="btn-ghost btn-block" onClick={() => setOpen(true)}>
        IMPORT FROM FILE OR TEXT
      </button>
    );
  }

  return (
    <div className="flat-card stack-sm">
      <p className="mono-label">IMPORT A SKILL LADDER</p>
      <p className="muted small">Pick a .json file or paste its text. It fills in the form below, replacing what is there; nothing is saved until you press Save.</p>
      <div className="btn-row">
        <button type="button" className="btn-outline grow" onClick={() => input.current?.click()}>
          CHOOSE FILE
        </button>
        <button type="button" className="btn-ghost grow" onClick={copyExample}>
          COPY EXAMPLE
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept="application/json,.json,.txt"
        className="visually-hidden"
        aria-label="Import file"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void file.text().then(load);
        }}
      />
      <label className="field">
        <span className="mono-label">OR PASTE IT HERE</span>
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder='{ "format": "side-quest-skill/1", … }' spellCheck={false} autoCapitalize="none" autoCorrect="off" />
      </label>
      <div className="btn-row">
        <button type="button" className="btn-outline grow" disabled={!text.trim()} onClick={() => load(text)}>
          IMPORT TEXT
        </button>
        <button
          type="button"
          className="btn-ghost"
          onClick={() => {
            setOpen(false);
            setErrors([]);
          }}
        >
          CANCEL
        </button>
      </div>
      {errors.length > 0 && (
        <div className="warn-box" role="alert">
          <p>Nothing was imported. Fix {errors.length === 1 ? 'this' : `these ${errors.length}`} and try again:</p>
          <ul className="import-errors">
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const FORMAT_FILES = [
  { label: 'Format guide', hint: 'Every rule, with the example. Give this to an AI along with what you want.', text: IMPORT_GUIDE, name: 'skill-import-format.md', type: 'text/markdown' },
  { label: 'Example file', hint: 'A small skill using every field, to fill in.', text: IMPORT_EXAMPLE, name: 'skill-import-example.json', type: 'application/json' },
];

/** Config's "Skill file format": the guide and the example, to copy or download any time. */
export function FormatFiles() {
  const flash = useToast();
  return (
    <>
      {FORMAT_FILES.map((f) => (
        <div key={f.name} className="flat-card stack-sm">
          <span>{f.label}</span>
          <p className="muted small">{f.hint}</p>
          <div className="btn-row">
            <button
              type="button"
              className="btn-outline grow"
              aria-label={`Copy ${f.label.toLowerCase()}`}
              onClick={() =>
                navigator.clipboard.writeText(f.text).then(
                  () => flash(`${f.label} copied`),
                  () => flash('Could not copy here. Use Download'),
                )
              }
            >
              COPY
            </button>
            <button
              type="button"
              className="btn-ghost grow"
              aria-label={`Download ${f.label.toLowerCase()}`}
              onClick={() => void saveText(f.name, f.text, f.type, f.label).catch(() => flash('Download failed'))}
            >
              DOWNLOAD
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
