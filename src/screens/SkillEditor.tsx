import { useState } from 'react';
import { brokenRequirements, diffSkill, draftFromSkill, evidenceLostBy, questsClearedBy, titleClashes, validateDraft, type SkillDraft } from '../core/actions';
import { plural } from '../core/format';
import { STALL_MAX, STALL_MIN, UNIT_MAX } from '../core/reducer';
import { activeSkills } from '../core/selectors';
import type { Skill } from '../core/types';
import { newId } from '../store/db';
import { useStore } from '../store/store';
import { BackLink, ConfirmButton, Empty, ScreenHead, SectionLabel, Segmented, Stepper } from '../ui/bits';
import { ImportPanel, QuestsImportPanel } from '../ui/importer';
import { LadderEditor, PRACTICE_OPTIONS } from '../ui/ladder';
import { navigate, type Route } from '../ui/router';
import { useToast } from '../ui/toast';

function Editor({ existing, initialState }: { existing: Skill | null; initialState: 'active' | 'wishlist' }) {
  const { state, dispatch } = useStore();
  const flash = useToast();
  const [draft, setDraft] = useState<SkillDraft>(() =>
    existing ? draftFromSkill(existing) : { name: '', why: '', tags: '', state: initialState, practice: 'time', unit: '', stall: null, levels: [] },
  );
  // Set once the user has seen the warnings about removed entries, quests this save clears or requirements it drops.
  const [confirmLoss, setConfirmLoss] = useState(false);
  const [saving, setSaving] = useState(false);
  // Quests added by IMPORT QUESTS: their titles must not repeat on their level.
  const [imported, setImported] = useState<ReadonlySet<string>>(() => new Set());
  const clashes = titleClashes(draft.levels, imported);

  const back: Route = existing ? { name: 'skill', id: existing.id } : initialState === 'wishlist' ? { name: 'wishlist' } : { name: 'home' };
  const overCap = !existing && draft.state === 'active' && activeSkills(state).length >= state.settings.activeCap;

  const update = (patch: Partial<SkillDraft>): void => {
    setDraft((d) => ({ ...d, ...patch }));
    setConfirmLoss(false);
  };

  const save = (): void => {
    if (saving) return;
    const problem = validateDraft(draft) ?? (clashes.size > 0 ? `Rename ${plural(clashes.size, 'flagged quest')}: each title can appear once per level` : null);
    if (problem) {
      flash(problem);
      return;
    }
    const lost = evidenceLostBy(existing, draft);
    const clears = questsClearedBy(existing, draft);
    const broken = brokenRequirements(draft.levels);
    if ((lost > 0 || clears > 0 || broken > 0) && !confirmLoss) {
      setConfirmLoss(true);
      return;
    }
    const { skillId, drafts } = diffSkill(existing, draft, newId);
    setSaving(true);
    dispatch(drafts).then(
      () => {
        const parked = !existing && draft.state === 'wishlist';
        navigate(parked ? { name: 'wishlist' } : { name: 'skill', id: skillId }, { replace: true });
        flash(existing ? 'Skill saved' : parked ? `${draft.name.trim()} parked` : `${draft.name.trim()} added`);
      },
      () => {
        setSaving(false);
        flash('Could not save. Try again');
      },
    );
  };

  const remove = (): void => {
    if (!existing) return;
    void dispatch([{ type: 'skill.delete', p: { skillId: existing.id } }]).then(() => {
      navigate({ name: 'home' }, { replace: true });
      flash(`${existing.name} deleted`);
    });
  };

  const lostCount = evidenceLostBy(existing, draft);
  const clearCount = questsClearedBy(existing, draft);
  const brokenCount = brokenRequirements(draft.levels);
  const globalStall = state.settings.stallDays;
  const stallMode = draft.stall === null ? 'default' : draft.stall === 0 ? 'never' : 'custom';

  return (
    <div className="stack narrow">
      <BackLink to={back}>{existing ? existing.name : initialState === 'wishlist' ? 'WISHLIST' : 'QUEST LOG'}</BackLink>
      <ScreenHead kicker={existing ? '// EDIT SKILL' : '// NEW SKILL'} title={existing ? 'Edit skill' : 'New skill'} />

      {/* Imported skills start on the wishlist; the filled-in form is the preview. */}
      {!existing && <ImportPanel onImport={(s) => update({ ...s, tags: s.tags.join(', '), stall: null, state: 'wishlist' })} />}

      <label className="field">
        <span className="mono-label">NAME</span>
        <input type="text" value={draft.name} onChange={(e) => update({ name: e.target.value })} placeholder="Spanish, guitar, Rust…" maxLength={60} />
      </label>
      <label className="field">
        <span className="mono-label">WHY I WANT IT</span>
        <textarea rows={2} value={draft.why} onChange={(e) => update({ why: e.target.value })} placeholder="What will this let you do?" maxLength={300} />
      </label>
      <label className="field">
        <span className="mono-label">TAGS (COMMA-SEPARATED)</span>
        <input type="text" value={draft.tags} onChange={(e) => update({ tags: e.target.value })} placeholder="language, music" maxLength={200} autoCapitalize="none" />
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
        {existing && existing.practice === 'time' && draft.practice === 'count' && (
          <p className="mono-note">PAST TIMED SESSIONS COUNT AS 1 EACH. NOTHING LOGGED IS CHANGED.</p>
        )}
      </div>

      <div className="stack-sm">
        <SectionLabel>FLAG AS STALLED AFTER</SectionLabel>
        <Segmented
          label="Flag as stalled after"
          value={stallMode}
          options={[
            { value: 'default', label: `DEFAULT · ${globalStall}D` },
            { value: 'custom', label: 'CUSTOM' },
            { value: 'never', label: 'NEVER' },
          ]}
          onChange={(mode) => update({ stall: mode === 'default' ? null : mode === 'never' ? 0 : (draft.stall || globalStall) })}
        />
        {stallMode === 'custom' && (
          <div className="setting-row bare">
            <span>Days without progress</span>
            <Stepper
              label="days before this skill is flagged"
              value={draft.stall!}
              min={STALL_MIN}
              max={STALL_MAX}
              display={plural(draft.stall!, 'day')}
              onChange={(stall) => update({ stall })}
            />
          </div>
        )}
      </div>

      {!existing && (
        <div className="stack-sm">
          <SectionLabel>START AS</SectionLabel>
          <Segmented
            label="Start as"
            value={draft.state === 'wishlist' ? 'wishlist' : 'active'}
            options={[
              { value: 'active', label: 'ACTIVE' },
              { value: 'wishlist', label: 'WISHLIST' },
            ]}
            onChange={(s) => update({ state: s })}
          />
          {overCap && (
            <p className="warn-box">
              {state.settings.activeCap === 1 ? 'Your 1 slot is full.' : `All ${state.settings.activeCap} slots are full.`} Saving as Active goes over your cap. Park it on the
              wishlist to stay focused.
            </p>
          )}
        </div>
      )}

      {existing && (
        <QuestsImportPanel
          levels={draft.levels}
          onImport={({ levels, added }) => {
            update({ levels });
            setImported((s) => new Set([...s, ...added]));
          }}
        />
      )}

      <LadderEditor
        levels={draft.levels}
        onChange={(levels) => update({ levels })}
        templates={state.templates}
        onPick={({ levels, practice }) => update({ levels, ...practice })}
        clashes={clashes}
      />

      {confirmLoss && (
        <p className="warn-box" role="alert">
          {[
            lostCount > 0 && `Saving removes quests that hold ${plural(lostCount, 'logged entry', 'logged entries')}.`,
            clearCount > 0 && `Saving this clears ${plural(clearCount, 'quest')}.`,
            brokenCount > 0 && `Saving drops ${plural(brokenCount, 'requirement')} that no longer point above their quest.`,
          ]
            .filter(Boolean)
            .join(' ')}{' '}
          Press Save again to confirm.
        </p>
      )}

      <button type="button" className="btn-primary" onClick={save} disabled={saving}>
        {confirmLoss ? (lostCount > 0 ? 'Save and remove' : clearCount > 0 ? 'Save and clear' : 'Save anyway') : 'Save'}
      </button>

      {existing && <ConfirmButton label="DELETE SKILL" confirmLabel="TAP AGAIN TO DELETE FOR GOOD" onConfirm={remove} />}
    </div>
  );
}

export function SkillEditor({ id, initialState = 'active' }: { id?: string; initialState?: 'active' | 'wishlist' }) {
  const { state } = useStore();
  const existing = id ? state.skills.find((s) => s.id === id) : undefined;
  if (id && !existing) {
    return (
      <div className="stack narrow">
        <BackLink to={{ name: 'home' }}>QUEST LOG</BackLink>
        <Empty>This skill no longer exists.</Empty>
      </div>
    );
  }
  // Keyed so that switching between skills never reuses another skill's draft.
  return <Editor key={id ?? `new-${initialState}`} existing={existing ?? null} initialState={initialState} />;
}
