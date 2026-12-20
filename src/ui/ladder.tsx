// The ladder part of the skill and template editors: levels, quests, and
// the template picker shown while a ladder is still empty.

import { useState } from 'react';
import { DEFAULT_TARGET, requirementAllowed, requirePreviousLevels, type LevelDraft, type MilestoneDraft, type RequirementDraft } from '../core/actions';
import { plural } from '../core/format';
import { COUNT_MAX, RATING_MAX, RATING_MIN } from '../core/reducer';
import { counterProblem, gentleTargets, RANK_SETS, rankLadder, STEPS_MAX, templateLadder } from '../core/templates';
import type { EvidenceType, PracticeUnit, Template } from '../core/types';
import { newId } from '../store/db';
import { Empty, SectionLabel, Segmented, Stepper } from './bits';
import { useToast } from './toast';

const EVIDENCE_OPTIONS: { value: EvidenceType; label: string }[] = [
  { value: 'output', label: 'OUTPUT' },
  { value: 'rating', label: 'SELF-RATING' },
  { value: 'count', label: 'COUNT' },
];

const CARRY_OPTIONS: { value: 'zero' | 'carry'; label: string }[] = [
  { value: 'zero', label: 'START FROM 0' },
  { value: 'carry', label: 'CONTINUE' },
];

export const PRACTICE_OPTIONS: { value: PracticeUnit; label: string }[] = [
  { value: 'time', label: 'TIME' },
  { value: 'count', label: 'COUNT' },
];

const CRITERION_LABEL: Record<EvidenceType, string> = {
  output: 'WHAT COUNTS AS PROOF (OPTIONAL)',
  rating: 'CLEARED WHEN',
  count: 'WHAT COUNTS AS ONE (OPTIONAL)',
};

const CRITERION_HINT: Record<EvidenceType, string> = {
  output: 'Link a recording',
  rating: 'I can order a full meal without switching to English.',
  count: 'A full game, start to finish',
};

const blankMilestone = (): MilestoneDraft => ({ key: newId(), title: '', description: '', evidenceType: 'output', criterion: '', target: DEFAULT_TARGET, carry: false, requires: [] });
const blankLevel = (name = ''): LevelDraft => ({ key: newId(), name, description: '', milestones: [] });

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

interface RequirementChoice extends RequirementDraft {
  label: string;
}

const sameRequirement = (a: RequirementDraft, b: RequirementDraft): boolean => a.kind === b.kind && a.key === b.key;

/** The quest's requirements, and a picker for levels above it and quests before it. */
function RequiresEditor({
  n,
  requires,
  choices,
  labels,
  onChange,
}: {
  n: number;
  requires: RequirementDraft[];
  choices: RequirementChoice[];
  labels: Map<string, string>;
  onChange: (requires: RequirementDraft[]) => void;
}) {
  const available = choices.filter((c) => !requires.some((r) => sameRequirement(r, c)));
  return (
    <div className="stack-sm">
      <span className="mono-label">REQUIRES (OPTIONAL)</span>
      {requires.length > 0 && (
        <ul className="req-list">
          {requires.map((r) => {
            const ok = choices.some((c) => sameRequirement(c, r));
            const label = labels.get(r.key) ?? 'Removed';
            return (
              <li key={`${r.kind}:${r.key}`} className={ok ? 'req-chip' : 'req-chip broken'}>
                <span>{ok ? label : `${label} · no longer above, dropped on save`}</span>
                <button type="button" className="icon-btn" aria-label={`Remove requirement ${label}`} onClick={() => onChange(requires.filter((x) => x !== r))}>
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {available.length > 0 ? (
        <select
          aria-label={`Add a requirement to quest ${n}`}
          value=""
          onChange={(e) => {
            const picked = available.find((c) => `${c.kind}:${c.key}` === e.target.value);
            if (picked) onChange([...requires, { kind: picked.kind, key: picked.key }]);
          }}
        >
          <option value="">+ Add a level or quest it needs…</option>
          {available.map((c) => (
            <option key={`${c.kind}:${c.key}`} value={`${c.kind}:${c.key}`}>
              {c.label}
            </option>
          ))}
        </select>
      ) : (
        requires.length === 0 && <p className="mono-note">NOTHING ABOVE THIS QUEST TO REQUIRE YET</p>
      )}
    </div>
  );
}

function MilestoneEditor({
  m,
  index,
  count,
  afterCount,
  choices,
  labels,
  clash,
  onChange,
  onMove,
  onRemove,
}: {
  m: MilestoneDraft;
  index: number;
  count: number;
  /** A count quest sits above this one on the ladder, so it can carry on from it. */
  afterCount: boolean;
  /** Levels and quests this quest may require. */
  choices: RequirementChoice[];
  labels: Map<string, string>;
  /** Imported, and its title is already taken on this level. */
  clash: boolean;
  onChange: (m: MilestoneDraft) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const n = index + 1;
  return (
    <div className={clash ? 'ed-quest clash' : 'ed-quest'}>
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
      <input
        id={`quest-${m.key}`}
        type="text"
        value={m.title}
        onChange={(e) => onChange({ ...m, title: e.target.value })}
        placeholder="A concrete achievement"
        maxLength={120}
        aria-invalid={clash || undefined}
        aria-describedby={clash ? `clash-${m.key}` : undefined}
      />
      {clash && (
        <p id={`clash-${m.key}`} className="mono-note warn" role="status">
          IMPORTED · THIS LEVEL ALREADY HAS A QUEST WITH THIS TITLE. RENAME ONE TO SAVE.
        </p>
      )}
      <label className="field">
        <span className="mono-label">DESCRIPTION (OPTIONAL)</span>
        <textarea
          rows={2}
          value={m.description}
          onChange={(e) => onChange({ ...m, description: e.target.value })}
          placeholder="The story or flavor of this quest"
          maxLength={600}
        />
      </label>
      <Segmented
        label={`Proof for quest ${n}`}
        value={m.evidenceType}
        options={EVIDENCE_OPTIONS}
        // A count target can be above 10; a rating target cannot.
        onChange={(evidenceType) => onChange({ ...m, evidenceType, target: evidenceType === 'rating' ? Math.min(m.target, RATING_MAX) : m.target })}
      />
      <label className="field">
        <span className="mono-label">{CRITERION_LABEL[m.evidenceType]}</span>
        <textarea
          rows={2}
          value={m.criterion}
          onChange={(e) => onChange({ ...m, criterion: e.target.value })}
          placeholder={CRITERION_HINT[m.evidenceType]}
          maxLength={400}
        />
      </label>
      {m.evidenceType === 'rating' && (
        <div className="setting-row bare">
          <span>Clears at</span>
          <Stepper label={`target score for quest ${n}`} value={m.target} min={RATING_MIN} max={RATING_MAX} display={`${m.target}/10`} onChange={(target) => onChange({ ...m, target })} />
        </div>
      )}
      {m.evidenceType === 'count' && (
        <label className="setting-row bare">
          <span>Clears after</span>
          <input
            type="number"
            inputMode="numeric"
            className="count-input"
            aria-label={`times needed for quest ${n}`}
            min="1"
            max={COUNT_MAX}
            value={Number.isNaN(m.target) ? '' : m.target}
            onChange={(e) => onChange({ ...m, target: e.target.value === '' ? NaN : Number(e.target.value) })}
          />
        </label>
      )}
      {m.evidenceType === 'count' && (
        <div className="stack-sm">
          <span className="mono-label">COUNT STARTS FROM</span>
          <Segmented
            label={`Count for quest ${n} starts from`}
            value={m.carry ? 'carry' : 'zero'}
            options={CARRY_OPTIONS}
            onChange={(v) => onChange({ ...m, carry: v === 'carry' })}
          />
          {m.carry && (
            <p className="mono-note">{afterCount ? 'PICKS UP THE TOTAL OF THE COUNT QUEST ABOVE IT' : 'NO COUNT QUEST ABOVE THIS ONE YET, SO IT STARTS FROM 0'}</p>
          )}
        </div>
      )}
      <RequiresEditor n={n} requires={m.requires} choices={choices} labels={labels} onChange={(requires) => onChange({ ...m, requires })} />
    </div>
  );
}


/** What picking a template gives the editor. Saved templates also bring their practice unit. */
export interface Picked {
  levels: LevelDraft[];
  practice?: { practice: PracticeUnit; unit: string };
}

function TemplatePicker({ templates, onPick }: { templates: Template[]; onPick: (p: Picked) => void }) {
  const flash = useToast();
  const [choice, setChoice] = useState<string>('classic');
  const [counter, setCounter] = useState(false);
  const [goal, setGoal] = useState('100');
  const [steps, setSteps] = useState('');
  const set = RANK_SETS.find((r) => r.key === choice);
  const own = templates.find((t) => t.id === choice);
  const stepCount = steps === '' && set ? set.levels.length * 2 : Number(steps);
  const problem = set && counter ? counterProblem(set, Number(goal), stepCount) : null;
  const preview = set && counter && !problem ? gentleTargets(Number(goal), stepCount) : [];

  const use = (): void => {
    if (own) {
      onPick({ levels: templateLadder(own, newId), practice: { practice: own.practice, unit: own.unit } });
      return;
    }
    if (!set) return;
    if (problem) {
      flash(problem);
      return;
    }
    onPick({ levels: rankLadder(set, counter ? { goal: Number(goal), steps: stepCount } : null, newId) });
  };

  return (
    <div className="stack-sm">
      <Empty>No levels yet. Start from a template, or add levels yourself below.</Empty>
      <div className="pick-list" role="group" aria-label="Templates">
        {RANK_SETS.map((r) => (
          <button key={r.key} type="button" className={choice === r.key ? 'pick-card on' : 'pick-card'} aria-pressed={choice === r.key} onClick={() => setChoice(r.key)}>
            <span className="pick-name">{r.name}</span>
            <span className="pick-sub">{r.levels.join(' → ')}</span>
          </button>
        ))}
        {templates.map((t) => (
          <button key={t.id} type="button" className={choice === t.id ? 'pick-card on' : 'pick-card'} aria-pressed={choice === t.id} onClick={() => setChoice(t.id)}>
            <span className="pick-name">{t.name}</span>
            <span className="pick-sub">
              MY TEMPLATE · {plural(t.levels.length, 'LEVEL', 'LEVELS')} · {plural(t.levels.reduce((n, l) => n + l.quests.length, 0), 'QUEST', 'QUESTS')}
            </span>
          </button>
        ))}
      </div>
      {set && (
        <label className="check-row">
          <input type="checkbox" checked={counter} onChange={(e) => setCounter(e.target.checked)} />
          <span>Also create count quests: small steps first, bigger later</span>
        </label>
      )}
      {set && counter && (
        <div className="stack-sm">
          <div className="pick-counter">
            <label className="field">
              <span className="mono-label">FINAL GOAL</span>
              <input type="number" inputMode="numeric" min="1" max={COUNT_MAX} value={goal} onChange={(e) => setGoal(e.target.value)} />
            </label>
            <label className="field">
              <span className="mono-label">STEPS</span>
              <input
                type="number"
                inputMode="numeric"
                min={set.levels.length}
                max={STEPS_MAX}
                value={steps}
                placeholder={String(set.levels.length * 2)}
                onChange={(e) => setSteps(e.target.value)}
              />
            </label>
          </div>
          <p className="mono-note">{problem ? problem.toUpperCase() : `TARGETS · ${preview.join(', ')}`}</p>
        </div>
      )}
      <button type="button" className="btn-outline btn-block" onClick={use}>
        USE {(set?.name ?? own?.name ?? '').toUpperCase()}
      </button>
    </div>
  );
}

/** Levels and their quests, with the template picker while the ladder is empty. */
export function LadderEditor({
  levels,
  onChange,
  templates,
  onPick,
  clashes,
}: {
  levels: LevelDraft[];
  onChange: (levels: LevelDraft[]) => void;
  templates: Template[];
  onPick: (p: Picked) => void;
  /** Keys of imported quests whose title is already taken on their level. */
  clashes?: ReadonlySet<string>;
}) {
  const setLevel = (i: number, level: LevelDraft): void => onChange(levels.map((l, j) => (j === i ? level : l)));
  // For each quest, in ladder order: is there a count quest above it?
  const afterCount = new Map<string, boolean>();
  let seenCount = false;
  for (const m of levels.flatMap((l) => l.milestones)) {
    afterCount.set(m.key, seenCount);
    if (m.evidenceType === 'count') seenCount = true;
  }
  const labels = new Map<string, string>();
  const all: RequirementChoice[] = [];
  levels.forEach((l, li) => {
    const level: RequirementChoice = { kind: 'level', key: l.key, label: `Level ${li + 1} · ${l.name.trim() || 'Unnamed'} (whole level)` };
    labels.set(l.key, level.label);
    all.push(level);
    for (const m of l.milestones) {
      const quest: RequirementChoice = { kind: 'quest', key: m.key, label: `${m.title.trim() || 'Untitled quest'} · LV ${li + 1}` };
      labels.set(m.key, quest.label);
      all.push(quest);
    }
  });
  const choicesFor = (li: number, mi: number): RequirementChoice[] => all.filter((c) => requirementAllowed(levels, li, mi, c));
  const chained = levels.every((l, li) => li === 0 || l.milestones.every((m) => m.requires.some((r) => r.kind === 'level' && r.key === levels[li - 1].key)));

  return (
    <>
      <SectionLabel>LADDER · LEVELS AND QUESTS</SectionLabel>
      {levels.length === 0 && <TemplatePicker templates={templates} onPick={onPick} />}

      {levels.map((l, li) => (
        <section key={l.key} className="ed-level">
          <div className="ed-head">
            <label className="mono-label" htmlFor={`level-${l.key}`}>
              LEVEL {li + 1}
            </label>
            <div className="ed-tools">
              <button type="button" className="icon-btn" aria-label={`Move level ${li + 1} up`} disabled={li === 0} onClick={() => onChange(move(levels, li, li - 1))}>
                ↑
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Move level ${li + 1} down`}
                disabled={li === levels.length - 1}
                onClick={() => onChange(move(levels, li, li + 1))}
              >
                ↓
              </button>
              <button type="button" className="icon-btn" aria-label={`Remove level ${li + 1}`} onClick={() => onChange(levels.filter((_, j) => j !== li))}>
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
              afterCount={afterCount.get(m.key) ?? false}
              choices={choicesFor(li, mi)}
              labels={labels}
              clash={clashes?.has(m.key) ?? false}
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

      <button type="button" className="btn-outline btn-block" onClick={() => onChange([...levels, blankLevel()])}>
        + ADD LEVEL
      </button>
      {levels.length > 1 && (
        <div className="stack-sm">
          <button type="button" className="btn-ghost btn-block" disabled={chained} onClick={() => onChange(requirePreviousLevels(levels))}>
            {chained ? 'EACH LEVEL ALREADY REQUIRES THE ONE BEFORE' : 'MAKE EACH LEVEL REQUIRE THE ONE BEFORE'}
          </button>
          <p className="mono-note">LEVELS ARE OPEN BY DEFAULT. REQUIREMENTS ARE THE ONLY LOCKS.</p>
        </div>
      )}
    </>
  );
}
