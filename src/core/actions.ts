// Turns what the user did in the skill editor into the smallest set of events.
// Only fields that actually changed produce an event, so edits to different
// fields on two devices merge without a conflict.

import { COUNT_MAX, normalizeTags, RATING_MAX, RATING_MIN } from './reducer';
import type { EventDraft, EvidenceType, PracticeUnit, Requirement, Skill, SkillState } from './types';

/** A requirement in the editor: points at a level's or quest's draft key. */
export interface RequirementDraft {
  kind: 'level' | 'quest';
  key: string;
}

export interface MilestoneDraft {
  /** Set for milestones that already exist. */
  id?: string;
  /** Stable key for React lists. */
  key: string;
  title: string;
  description: string;
  evidenceType: EvidenceType;
  criterion: string;
  target: number;
  /** Count quests: start from the previous count quest's total. */
  carry: boolean;
  requires: RequirementDraft[];
}

export interface LevelDraft {
  id?: string;
  key: string;
  name: string;
  description: string;
  milestones: MilestoneDraft[];
}

export interface SkillDraft {
  name: string;
  why: string;
  /** Comma-separated, as typed. */
  tags: string;
  /** Only used when creating. */
  state: SkillState;
  practice: PracticeUnit;
  unit: string;
  /** null = the global setting, 0 = never flag. */
  stall: number | null;
  levels: LevelDraft[];
}

export const DEFAULT_TARGET = 7;

export function parseTags(text: string): string[] {
  return normalizeTags(text.split(',')) ?? [];
}

export function draftFromSkill(skill: Skill): SkillDraft {
  return {
    name: skill.name,
    why: skill.why,
    tags: skill.tags.join(', '),
    state: skill.state,
    practice: skill.practice,
    unit: skill.unit,
    stall: skill.stall,
    levels: skill.levels.map((l) => ({
      id: l.id,
      key: l.id,
      name: l.name,
      description: l.description,
      milestones: l.milestones.map((m) => ({
        id: m.id,
        key: m.id,
        title: m.title,
        description: m.description,
        evidenceType: m.evidenceType,
        criterion: m.criterion,
        target: m.target,
        carry: m.carry,
        // Saved skills use ids as draft keys, so requirements map straight across.
        requires: m.requires.map((r) => ({ kind: r.kind, key: r.id })),
      })),
    })),
  };
}

/**
 * Whether `r` may be required by the quest at `li`/`mi`: a level above it, or a
 * quest before it on the ladder. That rule keeps requirements from ever looping.
 */
export function requirementAllowed(levels: LevelDraft[], li: number, mi: number, r: RequirementDraft): boolean {
  if (r.kind === 'level') {
    const at = levels.findIndex((l) => l.key === r.key);
    return at !== -1 && at < li;
  }
  for (const [j, l] of levels.entries()) {
    const k = l.milestones.findIndex((m) => m.key === r.key);
    if (k !== -1) return j < li || (j === li && k < mi);
  }
  return false;
}

/** Requirements that a move or removal left pointing nowhere valid; saving drops them. */
export function brokenRequirements(levels: LevelDraft[]): number {
  let n = 0;
  levels.forEach((l, li) => l.milestones.forEach((m, mi) => (n += m.requires.filter((r) => !requirementAllowed(levels, li, mi, r)).length)));
  return n;
}

export function withoutBrokenRequirements(levels: LevelDraft[]): LevelDraft[] {
  return levels.map((l, li) => ({
    ...l,
    milestones: l.milestones.map((m, mi) => ({ ...m, requires: m.requires.filter((r) => requirementAllowed(levels, li, mi, r)) })),
  }));
}

/** Every quest also needs the level right above its own, as ladders worked before dependencies. */
export function requirePreviousLevels(levels: LevelDraft[]): LevelDraft[] {
  return levels.map((l, li) => {
    if (li === 0) return l;
    const key = levels[li - 1].key;
    return {
      ...l,
      milestones: l.milestones.map((m) =>
        m.requires.some((r) => r.kind === 'level' && r.key === key) ? m : { ...m, requires: [...m.requires, { kind: 'level', key }] },
      ),
    };
  });
}

/**
 * Which of the `watched` quests share a title with another quest on their level
 * (ignoring case). Only imported quests are watched, so ladders that already
 * have repeats keep saving as before.
 */
export function titleClashes(levels: LevelDraft[], watched: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const l of levels) {
    for (const m of l.milestones) {
      if (!watched.has(m.key) || !m.title.trim()) continue;
      const t = m.title.trim().toLowerCase();
      if (l.milestones.some((o) => o !== m && o.title.trim().toLowerCase() === t)) out.add(m.key);
    }
  }
  return out;
}

/** First problem that blocks saving, or null. */
export function validateDraft(draft: SkillDraft): string | null {
  if (!draft.name.trim()) return 'Give the skill a name';
  if (draft.practice === 'count' && !draft.unit.trim()) return 'Name what practice counts (games, pages…)';
  return validateLadder(draft.levels);
}

/** First problem in a ladder of levels and quests, or null. Shared by skills and templates. */
export function validateLadder(levels: LevelDraft[]): string | null {
  for (const [i, l] of levels.entries()) {
    if (!l.name.trim()) return `Name level ${i + 1}`;
    for (const m of l.milestones) {
      if (!m.title.trim()) return `Name every quest in ${l.name.trim()}`;
      const [min, max] = m.evidenceType === 'count' ? [1, COUNT_MAX] : [RATING_MIN, RATING_MAX];
      if (!Number.isInteger(m.target) || m.target < min || m.target > max) {
        return `Target for ${m.title.trim()} must be ${min}–${max}`;
      }
    }
  }
  return null;
}

const sameTags = (a: string[], b: string[]): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Events that take `existing` (null = new skill) to `draft`.
 * Returns the skill id alongside so callers can navigate to it.
 */
export function diffSkill(
  existing: Skill | null,
  draft: SkillDraft,
  newId: () => string,
): { skillId: string; drafts: EventDraft[] } {
  const out: EventDraft[] = [];
  const name = draft.name.trim();
  const why = draft.why.trim();
  const tags = parseTags(draft.tags);
  const unit = draft.unit.trim();
  const skillId = existing?.id ?? newId();

  if (!existing) {
    out.push({ type: 'skill.create', p: { skillId, name, why, tags, state: draft.state, practice: draft.practice, unit, stall: draft.stall } });
  } else {
    if (name !== existing.name) out.push({ type: 'skill.set', p: { skillId, field: 'name', value: name } });
    if (why !== existing.why) out.push({ type: 'skill.set', p: { skillId, field: 'why', value: why } });
    if (!sameTags(tags, existing.tags)) out.push({ type: 'skill.set', p: { skillId, field: 'tags', value: tags } });
    if (draft.practice !== existing.practice) out.push({ type: 'skill.set', p: { skillId, field: 'practice', value: draft.practice } });
    if (unit !== existing.unit) out.push({ type: 'skill.set', p: { skillId, field: 'unit', value: unit } });
    if (draft.stall !== existing.stall) out.push({ type: 'skill.set', p: { skillId, field: 'stall', value: draft.stall } });
  }

  const oldLevels = new Map((existing?.levels ?? []).map((l) => [l.id, l]));
  const keptLevels = new Set<string>();
  // Draft key → saved id, filled in ladder order; requirements only point back, so they are always known.
  const idOf = new Map<string, string>();
  // Older quests whose requirements still follow the ladder, for pinning if the ladder's shape changes.
  const unpinned: EventDraft[] = [];
  const requiresOf = (md: MilestoneDraft): Requirement[] =>
    md.requires.flatMap((r) => {
      const id = idOf.get(r.key);
      return id ? [{ kind: r.kind, id }] : [];
    });

  withoutBrokenRequirements(draft.levels).forEach((ld, li) => {
    const lname = ld.name.trim();
    const ldesc = ld.description.trim();
    const old = ld.id ? oldLevels.get(ld.id) : undefined;
    const levelId = old?.id ?? newId();
    idOf.set(ld.key, levelId);
    if (!old) {
      out.push({ type: 'level.create', p: { levelId, skillId, name: lname, description: ldesc, order: li } });
    } else {
      keptLevels.add(old.id);
      if (lname !== old.name) out.push({ type: 'level.set', p: { levelId, field: 'name', value: lname } });
      if (ldesc !== old.description) out.push({ type: 'level.set', p: { levelId, field: 'description', value: ldesc } });
      if (li !== old.order) out.push({ type: 'level.set', p: { levelId, field: 'order', value: li } });
    }

    const oldMs = new Map((old?.milestones ?? []).map((m) => [m.id, m]));
    const keptMs = new Set<string>();
    ld.milestones.forEach((md, mi) => {
      const title = md.title.trim();
      const description = md.description.trim();
      const criterion = md.criterion.trim();
      const oldM = md.id ? oldMs.get(md.id) : undefined;
      const requires = requiresOf(md);
      if (!oldM) {
        const milestoneId = newId();
        idOf.set(md.key, milestoneId);
        out.push({
          type: 'milestone.create',
          p: { milestoneId, levelId, title, description, evidenceType: md.evidenceType, criterion, target: md.target, order: mi, carry: md.carry, requires },
        });
        return;
      }
      const milestoneId = oldM.id;
      idOf.set(md.key, milestoneId);
      keptMs.add(milestoneId);
      if (title !== oldM.title) out.push({ type: 'milestone.set', p: { milestoneId, field: 'title', value: title } });
      if (description !== oldM.description) {
        out.push({ type: 'milestone.set', p: { milestoneId, field: 'description', value: description } });
      }
      if (md.evidenceType !== oldM.evidenceType) {
        out.push({ type: 'milestone.set', p: { milestoneId, field: 'evidenceType', value: md.evidenceType } });
      }
      if (criterion !== oldM.criterion) {
        out.push({ type: 'milestone.set', p: { milestoneId, field: 'criterion', value: criterion } });
      }
      if (md.target !== oldM.target) out.push({ type: 'milestone.set', p: { milestoneId, field: 'target', value: md.target } });
      if (mi !== oldM.order) out.push({ type: 'milestone.set', p: { milestoneId, field: 'order', value: mi } });
      if (md.carry !== oldM.carry) out.push({ type: 'milestone.set', p: { milestoneId, field: 'carry', value: md.carry } });
      const set: EventDraft = { type: 'milestone.set', p: { milestoneId, field: 'requires', value: requires } };
      if (JSON.stringify(requires) !== JSON.stringify(oldM.requires)) out.push(set);
      else if (!oldM.requiresSet) unpinned.push(set);
    });
    for (const m of old?.milestones ?? []) {
      if (!keptMs.has(m.id)) out.push({ type: 'milestone.delete', p: { milestoneId: m.id } });
    }
  });

  for (const l of existing?.levels ?? []) {
    if (!keptLevels.has(l.id)) out.push({ type: 'level.delete', p: { levelId: l.id } });
  }

  // An older quest needs the nearest level above it with quests. If levels or
  // quests come and go or move, write that down so it stays what the editor showed.
  const reshaped = out.some(
    (d) =>
      d.type === 'level.create' ||
      d.type === 'level.delete' ||
      d.type === 'milestone.create' ||
      d.type === 'milestone.delete' ||
      (d.type === 'level.set' && d.p.field === 'order'),
  );
  if (reshaped) out.push(...unpinned);

  return { skillId, drafts: out };
}

/** How many logged entries would disappear with the quests/levels that `draft` removes. */
export function evidenceLostBy(existing: Skill | null, draft: SkillDraft): number {
  if (!existing) return 0;
  const keptLevels = new Set(draft.levels.map((l) => l.id));
  const keptMs = new Set(draft.levels.flatMap((l) => l.milestones.map((m) => m.id)));
  let lost = 0;
  for (const l of existing.levels) {
    for (const m of l.milestones) {
      if (!keptLevels.has(l.id) || !keptMs.has(m.id)) lost += m.evidence.length;
    }
  }
  return lost;
}

/**
 * How many open quests `draft` would clear on save: a lower count target, a
 * switch to count, or a carrying quest whose starting point moved up.
 */
export function questsClearedBy(existing: Skill | null, draft: SkillDraft): number {
  if (!existing) return 0;
  const old = new Map(existing.levels.flatMap((l) => l.milestones).map((m) => [m.id, m]));
  let previous: number | null = null;
  let cleared = 0;
  // The draft lists quests in ladder order, so carrying works as it will after saving.
  for (const md of draft.levels.flatMap((l) => l.milestones)) {
    if (md.evidenceType !== 'count') continue;
    const m = md.id ? old.get(md.id) : undefined;
    const logged: number = (m?.own ?? 0) + (md.carry && previous !== null ? previous : 0);
    previous = logged;
    if (m?.done) continue;
    // Only a change can clear a quest: a reopened quest at 10/10 stays open until something moves.
    const changed = !m || logged !== m.logged || md.evidenceType !== m.evidenceType || md.target !== m.target;
    if (changed && logged >= md.target) cleared += 1;
  }
  return cleared;
}
