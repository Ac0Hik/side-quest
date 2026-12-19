import { useState } from 'react';
import { brokenRequirements, validateLadder, type LevelDraft } from '../core/actions';
import { plural } from '../core/format';
import { UNIT_MAX } from '../core/reducer';
import { bodyFromLevels, templateLadder } from '../core/templates';
import type { EventDraft, PracticeUnit, Template } from '../core/types';
import { newId } from '../store/db';
import { useStore } from '../store/store';
import { BackLink, ConfirmButton, Empty, ScreenHead, SectionLabel, Segmented } from '../ui/bits';
import { ImportPanel } from '../ui/importer';
import { LadderEditor, PRACTICE_OPTIONS } from '../ui/ladder';
import { navigate } from '../ui/router';
import { useToast } from '../ui/toast';

interface TemplateDraft {
  name: string;
  practice: PracticeUnit;
  unit: string;
  levels: LevelDraft[];
}

function Editor({ existing }: { existing: Template | null }) {
  const { state, dispatch } = useStore();
  const flash = useToast();
  const [draft, setDraft] = useState<TemplateDraft>(() =>
    existing
      ? { name: existing.name, practice: existing.practice, unit: existing.unit, levels: templateLadder(existing, newId) }
      : { name: '', practice: 'time', unit: '', levels: [] },
  );
  const [saving, setSaving] = useState(false);
  // Set once the user has seen that saving drops requirements a move left behind.
  const [confirmDrop, setConfirmDrop] = useState(false);
  const update = (patch: Partial<TemplateDraft>): void => {
    setDraft((d) => ({ ...d, ...patch }));
    setConfirmDrop(false);
  };
  const broken = brokenRequirements(draft.levels);
  // A template cannot start from itself.
  const others = state.templates.filter((t) => t.id !== existing?.id);

  const save = (): void => {
    if (saving) return;
    const name = draft.name.trim();
    const problem = !name
      ? 'Give the template a name'
      : draft.practice === 'count' && !draft.unit.trim()
        ? 'Name what practice counts (games, pages…)'
        : validateLadder(draft.levels);
    if (problem) {
      flash(problem);
      return;
    }
    if (broken > 0 && !confirmDrop) {
      setConfirmDrop(true);
      return;
    }
    const body = bodyFromLevels(draft.levels, draft.practice, draft.unit);
    const drafts: EventDraft[] = [];
    if (!existing) {
      drafts.push({ type: 'template.create', p: { templateId: newId(), name, body } });
    } else {
      if (name !== existing.name) drafts.push({ type: 'template.set', p: { templateId: existing.id, field: 'name', value: name } });
      const { practice, unit, levels } = existing;
      if (JSON.stringify(body) !== JSON.stringify({ practice, unit, levels })) {
        drafts.push({ type: 'template.set', p: { templateId: existing.id, field: 'body', value: body } });
      }
    }
    setSaving(true);
    dispatch(drafts).then(
      () => {
        navigate({ name: 'config' }, { replace: true });
        flash(existing ? 'Template saved' : `${name} added to templates`);
      },
      () => {
        setSaving(false);
        flash('Could not save. Try again');
      },
    );
  };

  const remove = (): void => {
    if (!existing) return;
    void dispatch([{ type: 'template.delete', p: { templateId: existing.id } }]).then(() => {
      navigate({ name: 'config' }, { replace: true });
      flash(`${existing.name} deleted`);
    });
  };

  return (
    <div className="stack narrow">
      <BackLink to={{ name: 'config' }}>SETTINGS</BackLink>
      <ScreenHead kicker={existing ? '// EDIT TEMPLATE' : '// NEW TEMPLATE'} title={existing ? 'Edit template' : 'New template'} />
      <p className="muted small">Skills already made from this template are never changed by editing it.</p>

      {/* A skill file's "why" and "tags" have no place in a template and are left out. */}
      {!existing && <ImportPanel onImport={({ name, practice, unit, levels }) => update({ name, practice, unit, levels })} />}

      <label className="field">
        <span className="mono-label">TEMPLATE NAME</span>
        <input type="text" value={draft.name} onChange={(e) => update({ name: e.target.value })} placeholder="Collector ladder, moves to unlock…" maxLength={60} />
      </label>

      <div className="stack-sm">
        <SectionLabel>PRACTICE MEASURED IN</SectionLabel>
        <Segmented label="Practice measured in" value={draft.practice} options={PRACTICE_OPTIONS} onChange={(practice) => update({ practice })} />
        {draft.practice === 'count' && (
          <label className="field">
            <span className="mono-label">WHAT YOU COUNT</span>
            <input type="text" value={draft.unit} onChange={(e) => update({ unit: e.target.value })} placeholder="games, pages, drawings…" maxLength={UNIT_MAX} autoCapitalize="none" />
          </label>
        )}
      </div>

      <LadderEditor levels={draft.levels} onChange={(levels) => update({ levels })} templates={others} onPick={({ levels, practice }) => update({ levels, ...practice })} />

      {confirmDrop && (
        <p className="warn-box" role="alert">
          Saving drops {plural(broken, 'requirement')} that no longer point above their quest. Press Save again to confirm.
        </p>
      )}

      <button type="button" className="btn-primary" onClick={save} disabled={saving}>
        {confirmDrop ? 'Save anyway' : 'Save template'}
      </button>
      {existing && <ConfirmButton label="DELETE TEMPLATE" confirmLabel="TAP AGAIN TO DELETE" onConfirm={remove} />}
    </div>
  );
}

export function TemplateEditor({ id }: { id: string }) {
  const { state } = useStore();
  const existing = id === 'new' ? null : state.templates.find((t) => t.id === id);
  if (existing === undefined) {
    return (
      <div className="stack narrow">
        <BackLink to={{ name: 'config' }}>SETTINGS</BackLink>
        <Empty>This template no longer exists.</Empty>
      </div>
    );
  }
  return <Editor key={id} existing={existing} />;
}
