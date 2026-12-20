// Importing ladders from a file or pasted text. A valid file fills the editor,
// which is the preview; a file with mistakes fills nothing.

import { useRef, useState, type ReactNode } from 'react';
import type { LevelDraft } from '../core/actions';
import { plural } from '../core/format';
import {
  IMPORT_EXAMPLE,
  IMPORT_GUIDE,
  ladderToQuestsFile,
  parseQuestsFile,
  parseSkillFile,
  QUESTS_EXAMPLE,
  QUESTS_GUIDE,
  type ImportedQuests,
  type ImportedSkill,
} from '../core/importer';
import { newId } from '../store/db';
import { useToast } from './toast';
import { saveText } from './transfer';

/**
 * File picker and paste box. `load` returns the mistakes, or null once the
 * text was taken in. `beside` sits next to the button that opens it.
 */
function FilePanel({
  openLabel,
  heading,
  hint,
  example,
  placeholder,
  load,
  beside,
}: {
  openLabel: string;
  heading: string;
  hint: string;
  example: string;
  placeholder: string;
  load: (text: string) => string[] | null;
  beside?: ReactNode;
}) {
  const flash = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  const take = (raw: string): void => {
    const problems = load(raw);
    if (problems) {
      setErrors(problems);
      return;
    }
    setErrors([]);
    setText('');
    setOpen(false);
  };

  const copyExample = (): void => {
    navigator.clipboard.writeText(example).then(
      () => flash('Example copied'),
      () => {
        // No clipboard access: put it in the box to copy by hand.
        setText(example);
        flash('Example is in the box below');
      },
    );
  };

  if (!open) {
    if (!beside) {
      return (
        <button type="button" className="btn-ghost btn-block" onClick={() => setOpen(true)}>
          {openLabel}
        </button>
      );
    }
    return (
      <div className="btn-row">
        <button type="button" className="btn-ghost grow" onClick={() => setOpen(true)}>
          {openLabel}
        </button>
        {beside}
      </div>
    );
  }

  return (
    <div className="flat-card stack-sm">
      <p className="mono-label">{heading}</p>
      <p className="muted small">{hint}</p>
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
          if (file) void file.text().then(take);
        }}
      />
      <label className="field">
        <span className="mono-label">OR PASTE IT HERE</span>
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} spellCheck={false} autoCapitalize="none" autoCorrect="off" />
      </label>
      <div className="btn-row">
        <button type="button" className="btn-outline grow" disabled={!text.trim()} onClick={() => take(text)}>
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

/** "Import from file or text" at the top of the new skill and new template editors. */
export function ImportPanel({ onImport }: { onImport: (skill: ImportedSkill) => void }) {
  const flash = useToast();
  return (
    <FilePanel
      openLabel="IMPORT FROM FILE OR TEXT"
      heading="IMPORT A SKILL LADDER"
      hint="Pick a .json file or paste its text. It fills in the form below, replacing what is there; nothing is saved until you press Save."
      example={IMPORT_EXAMPLE}
      placeholder='{ "format": "side-quest-skill/1", … }'
      load={(raw) => {
        const result = parseSkillFile(raw, newId);
        if (!result.ok) return result.errors;
        onImport(result.skill);
        flash('Imported. Check it, then save');
        return null;
      }}
    />
  );
}

/**
 * "Import quests" in an existing skill's editor: adds to the ladder being
 * edited. "Copy this ladder" gives out that ladder in the same format.
 */
export function QuestsImportPanel({ levels, onImport }: { levels: LevelDraft[]; onImport: (quests: ImportedQuests) => void }) {
  const flash = useToast();
  // The copied ladder, shown for copying by hand when there is no clipboard access.
  const [shown, setShown] = useState<string | null>(null);

  const copyLadder = (): void => {
    const text = ladderToQuestsFile(levels);
    navigator.clipboard.writeText(text).then(
      () => flash('Ladder copied'),
      () => {
        setShown(text);
        flash('Ladder is in the box below');
      },
    );
  };

  return (
    <>
      <FilePanel
        openLabel="IMPORT QUESTS"
        heading="IMPORT QUESTS INTO THIS SKILL"
        hint="Pick a .json file or paste its text. Quests go to the end of the level with the same name; other levels are added at the bottom. Nothing is saved until you press Save."
        example={QUESTS_EXAMPLE}
        placeholder='{ "format": "side-quest-quests/1", … }'
        load={(raw) => {
          const result = parseQuestsFile(raw, levels, newId);
          if (!result.ok) return result.errors;
          const { added, clashes } = result.quests;
          onImport(result.quests);
          const n = plural(added.length, 'quest');
          flash(clashes.length > 0 ? `Added ${n} · rename ${clashes.length} flagged` : `Added ${n}. Check them, then save`);
          return null;
        }}
        beside={
          <button type="button" className="btn-ghost grow" onClick={copyLadder}>
            COPY THIS LADDER
          </button>
        }
      />
      {shown !== null && (
        <label className="field">
          <span className="mono-label">THIS LADDER</span>
          <textarea rows={6} readOnly value={shown} spellCheck={false} />
        </label>
      )}
    </>
  );
}

const FORMAT_FILES = [
  { label: 'Format guide', hint: 'Every rule, with the example. Give this to an AI along with what you want.', text: IMPORT_GUIDE, name: 'skill-import-format.md', type: 'text/markdown' },
  { label: 'Example file', hint: 'A small skill using every field, to fill in.', text: IMPORT_EXAMPLE, name: 'skill-import-example.json', type: 'application/json' },
  {
    label: 'Quests guide',
    hint: 'Adding quests to a skill you have, from Edit skill & ladder. Give this to an AI with the copied ladder.',
    text: QUESTS_GUIDE,
    name: 'quests-import-format.md',
    type: 'text/markdown',
  },
  { label: 'Quests example', hint: 'Adds to the chess example: one quest, and a new level.', text: QUESTS_EXAMPLE, name: 'quests-import-example.json', type: 'application/json' },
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
