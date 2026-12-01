import { useState } from 'react';
import {
  DEFAULT_LADDER,
  DEFAULT_TARGET,
  diffSkill,
  draftFromSkill,
  evidenceLostBy,
  validateDraft,
  type LevelDraft,
  type MilestoneDraft,
  type SkillDraft,
} from '../core/actions';
import { plural } from '../core/format';
import { RATING_MAX, RATING_MIN } from '../core/reducer';
import { activeSkills } from '../core/selectors';
import type { EvidenceType, Skill } from '../core/types';
import { newId } from '../store/db';
import { useStore } from '../store/store';
import { BackLink, ConfirmButton, Empty, ScreenHead, SectionLabel, Segmented, Stepper } from '../ui/bits';
import { navigate, type Route } from '../ui/router';
import { useToast } from '../ui/toast';

const EVIDENCE_OPTIONS: { value: EvidenceType; label: string }[] = [
  { value: 'output', label: 'OUTPUT' },
  { value: 'rating', label: 'SELF-RATING' },
];

const blankMilestone = (): MilestoneDraft => ({ key: newId(), title: '', evidenceType: 'output', criterion: '', target: DEFAULT_TARGET });
const blankLevel = (name = ''): LevelDraft => ({ key: newId(), name, description: '', milestones: [] });

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function MilestoneEditor({
  m,
  index,
  count,
  onChange,
  onMove,
  onRemove,
}: {
  m: MilestoneDraft;
  index: number;
  count: number;
  onChange: (m: MilestoneDraft) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const n = index + 1;
  return (
    <div className="ed-quest">
      <div className="ed-head">
        <label className="mono-label" htmlFor={`quest-${m.key}`}>
          QUEST {n}
        </label>
        <div className="ed-tools">
          <button type="button" className="icon-btn" aria-label={`Move quest ${n} up`} disabled={index === 0} onClick={() => onMove(-1)}>
            ↑
          </button>
          <button type="button" className="icon-btn" aria-label={`Move quest ${n} down`} disabled={index === count - 1} onClick={() => onMove(1)}>
            ↓
          </button>
          <button type="button" className="icon-btn" aria-label={`Remove quest ${n}`} onClick={onRemove}>
            ✕
          </button>
        </div>
      </div>
      <input id={`quest-${m.key}`} type="text" value={m.title} onChange={(e) => onChange({ ...m, title: e.target.value })} placeholder="A concrete achievement" maxLength={120} />
      <Segmented label={`Proof for quest ${n}`} value={m.evidenceType} options={EVIDENCE_OPTIONS} onChange={(evidenceType) => onChange({ ...m, evidenceType })} />
      <label className="field">
        <span className="mono-label">{m.evidenceType === 'rating' ? 'CLEARED WHEN' : 'WHAT COUNTS AS PROOF (OPTIONAL)'}</span>
        <textarea
          rows={2}
          value={m.criterion}
          onChange={(e) => onChange({ ...m, criterion: e.target.value })}
          placeholder={m.evidenceType === 'rating' ? 'I can order a full meal without switching to English.' : 'Link a recording'}
          maxLength={400}
        />
      </label>
      {m.evidenceType === 'rating' && (
        <div className="setting-row bare">
          <span>Clears at</span>
          <Stepper label={`target score for quest ${n}`} value={m.target} min={RATING_MIN} max={RATING_MAX} display={`${m.target}/10`} onChange={(target) => onChange({ ...m, target })} />
        </div>
      )}
    </div>
  );
}

function Editor({ existing, initialState }: { existing: Skill | null; initialState: 'active' | 'wishlist' }) {
  const { state, dispatch } = useStore();
  const flash = useToast();
  const [draft, setDraft] = useState<SkillDraft>(() =>
    existing ? draftFromSkill(existing) : { name: '', why: '', tags: '', state: initialState, levels: [] },
  );
  const [confirmLoss, setConfirmLoss] = useState(false);
  const [saving, setSaving] = useState(false);

  const back: Route = existing ? { name: 'skill', id: existing.id } : initialState === 'wishlist' ? { name: 'wishlist' } : { name: 'home' };
  const overCap = !existing && draft.state === 'active' && activeSkills(state).length >= state.settings.activeCap;

  const update = (patch: Partial<SkillDraft>): void => {
    setDraft((d) => ({ ...d, ...patch }));
    setConfirmLoss(false);
  };
  const setLevel = (i: number, level: LevelDraft): void => update({ levels: draft.levels.map((l, j) => (j === i ? level : l)) });

  const save = (): void => {
    if (saving) return;
    const problem = validateDraft(draft);
    if (problem) {
      flash(problem);
      return;
    }
    const lost = evidenceLostBy(existing, draft);
    if (lost > 0 && !confirmLoss) {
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

  return (
    <div className="stack narrow">
      <BackLink to={back}>{existing ? existing.name : initialState === 'wishlist' ? 'WISHLIST' : 'QUEST LOG'}</BackLink>
      <ScreenHead kicker={existing ? '// EDIT SKILL' : '// NEW SKILL'} title={existing ? 'Edit skill' : 'New skill'} />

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

      <SectionLabel>LADDER · LEVELS AND QUESTS</SectionLabel>
      {draft.levels.length === 0 && (
        <>
          <Empty>No levels yet. Start blank or use a default ladder. You can build it later too.</Empty>
          <button type="button" className="btn-ghost btn-block" onClick={() => update({ levels: DEFAULT_LADDER.map((n) => blankLevel(n)) })}>
            USE {DEFAULT_LADDER.join(' / ').toUpperCase()}
          </button>
        </>
      )}

      {draft.levels.map((l, li) => (
        <section key={l.key} className="ed-level">
          <div className="ed-head">
            <label className="mono-label" htmlFor={`level-${l.key}`}>
              LEVEL {li + 1}
            </label>
            <div className="ed-tools">
              <button type="button" className="icon-btn" aria-label={`Move level ${li + 1} up`} disabled={li === 0} onClick={() => update({ levels: move(draft.levels, li, li - 1) })}>
                ↑
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Move level ${li + 1} down`}
                disabled={li === draft.levels.length - 1}
                onClick={() => update({ levels: move(draft.levels, li, li + 1) })}
              >
                ↓
              </button>
              <button type="button" className="icon-btn" aria-label={`Remove level ${li + 1}`} onClick={() => update({ levels: draft.levels.filter((_, j) => j !== li) })}>
                ✕
              </button>
            </div>
          </div>
          <input id={`level-${l.key}`} type="text" value={l.name} onChange={(e) => setLevel(li, { ...l, name: e.target.value })} placeholder="Beginner, Conversational…" maxLength={60} />
          <label className="field">
            <span className="mono-label">DESCRIPTION (OPTIONAL)</span>
            <input type="text" value={l.description} onChange={(e) => setLevel(li, { ...l, description: e.target.value })} placeholder="What this level means" maxLength={200} />
          </label>
          {l.milestones.map((m, mi) => (
            <MilestoneEditor
              key={m.key}
              m={m}
              index={mi}
              count={l.milestones.length}
              onChange={(next) => setLevel(li, { ...l, milestones: l.milestones.map((x, j) => (j === mi ? next : x)) })}
              onMove={(dir) => setLevel(li, { ...l, milestones: move(l.milestones, mi, mi + dir) })}
              onRemove={() => setLevel(li, { ...l, milestones: l.milestones.filter((_, j) => j !== mi) })}
            />
          ))}
          <button type="button" className="btn-ghost btn-block" onClick={() => setLevel(li, { ...l, milestones: [...l.milestones, blankMilestone()] })}>
            + ADD QUEST TO LEVEL {li + 1}
          </button>
        </section>
      ))}

      <button type="button" className="btn-outline btn-block" onClick={() => update({ levels: [...draft.levels, blankLevel()] })}>
        + ADD LEVEL
      </button>

      {confirmLoss && (
        <p className="warn-box" role="alert">
          Saving removes quests that hold {plural(evidenceLostBy(existing, draft), 'logged entry', 'logged entries')}. Press Save again to confirm.
        </p>
      )}

      <button type="button" className="btn-primary" onClick={save} disabled={saving}>
        {confirmLoss ? 'Save and remove' : 'Save'}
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
