// Read-only views over the derived state: level progress, stalls, the weekly review.

import type { AppState, Evidence, Level, Milestone, Session, Skill } from './types';

export const DAY = 24 * 60 * 60 * 1000;
export const REVIEW_DAYS = 7;

export interface Progress {
  /** No quests defined anywhere on the ladder yet. */
  empty: boolean;
  /** Every quest on every level is cleared. */
  complete: boolean;
  /** Index of the level being worked on (levels.length when complete). */
  li: number;
  level: Level | null;
  done: number;
  total: number;
  /** First open quest in the current level. */
  next: Milestone | null;
}

/** A level is reached once all of its milestones are done; the current level is the first with one open. */
export function progress(skill: Skill): Progress {
  const hasAny = skill.levels.some((l) => l.milestones.length > 0);
  if (!hasAny) {
    return { empty: true, complete: false, li: 0, level: skill.levels[0] ?? null, done: 0, total: 0, next: null };
  }
  const li = skill.levels.findIndex((l) => l.milestones.some((m) => !m.done));
  if (li === -1) {
    return { empty: false, complete: true, li: skill.levels.length, level: null, done: 0, total: 0, next: null };
  }
  const level = skill.levels[li];
  return {
    empty: false,
    complete: false,
    li,
    level,
    done: level.milestones.filter((m) => m.done).length,
    total: level.milestones.length,
    next: level.milestones.find((m) => !m.done) ?? null,
  };
}

export function findSkill(state: AppState, id: string): Skill | undefined {
  return state.skills.find((s) => s.id === id);
}

export function findMilestone(
  state: AppState,
  milestoneId: string,
): { skill: Skill; level: Level; milestone: Milestone } | undefined {
  for (const skill of state.skills) {
    for (const level of skill.levels) {
      const milestone = level.milestones.find((m) => m.id === milestoneId);
      if (milestone) return { skill, level, milestone };
    }
  }
  return undefined;
}

export function activeSkills(state: AppState): Skill[] {
  return state.skills.filter((s) => s.state === 'active');
}

export function allEvidence(skill: Skill): { milestone: Milestone; evidence: Evidence }[] {
  const out: { milestone: Milestone; evidence: Evidence }[] = [];
  for (const l of skill.levels) {
    for (const m of l.milestones) {
      for (const e of m.evidence) out.push({ milestone: m, evidence: e });
    }
  }
  return out.sort((a, b) => a.evidence.ts - b.evidence.ts);
}

/** Time of the last logged milestone progress (a rating or an output), or null. */
export function lastProgressAt(skill: Skill): number | null {
  let last: number | null = null;
  for (const l of skill.levels) {
    for (const m of l.milestones) {
      for (const e of m.evidence) if (last === null || e.ts > last) last = e.ts;
    }
  }
  return last;
}

export function daysBetween(from: number, to: number): number {
  return Math.max(0, Math.floor((to - from) / DAY));
}

/**
 * Whole days without milestone progress. A skill that has just been
 * activated (or resumed) starts counting from that moment, not from zero.
 */
export function idleDays(skill: Skill, now: number): number {
  const last = lastProgressAt(skill);
  return daysBetween(Math.max(last ?? 0, skill.stateSince), now);
}

/** Days before this skill counts as stalled: its own setting, or the global one. 0 = never. */
export function stallLimit(skill: Skill, stallDays: number): number {
  return skill.stall ?? stallDays;
}

export function isStalled(skill: Skill, stallDays: number, now: number): boolean {
  const limit = stallLimit(skill, stallDays);
  return skill.state === 'active' && limit > 0 && idleDays(skill, now) >= limit;
}

/** One row of a skill's full history: a practice log or a quest log. */
export type HistoryEntry =
  | { kind: 'practice'; id: string; ts: number; session: Session; amount: number }
  | { kind: 'quest'; id: string; ts: number; milestone: Milestone; evidence: Evidence; amount: number };

/**
 * Every practice and quest log of a skill, oldest first. `amount` is what the
 * entry adds to practice in the skill's unit: minutes for a time skill, a
 * count for a count skill. Stored logs are never converted: a timed log
 * counts as 1 on a count skill, and a count log adds no minutes on a time skill.
 */
export function historyEntries(skill: Skill): HistoryEntry[] {
  const counting = skill.practice === 'count';
  const out: HistoryEntry[] = [];
  for (const s of skill.sessions) {
    out.push({ kind: 'practice', id: s.id, ts: s.ts, session: s, amount: counting ? (s.amount ?? 1) : s.minutes });
  }
  for (const l of skill.levels) {
    for (const m of l.milestones) {
      for (const e of m.evidence) {
        const amount = counting ? (e.type === 'count' ? e.amount! : 1) : (e.minutes ?? 0);
        out.push({ kind: 'quest', id: e.id, ts: e.ts, milestone: m, evidence: e, amount });
      }
    }
  }
  return out.sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1));
}

/** Practice since `since`, in the skill's unit. Quest logs count as practice too. */
export function practiceTotal(skill: Skill, since = 0): number {
  return historyEntries(skill).reduce((sum, h) => (h.ts >= since ? sum + h.amount : sum), 0);
}

export interface ReviewEntry {
  skill: Skill;
  milestone: Milestone;
  evidence: Evidence;
  /** This entry is the one that cleared the quest. */
  clearedQuest: boolean;
}

export interface Review {
  from: number;
  to: number;
  /** Ratings and outputs logged in the window, newest first. */
  entries: ReviewEntry[];
  logs: number;
  questsCleared: number;
  /** Skills practiced in the window, each in its own unit. */
  practice: { skill: Skill; amount: number }[];
  /** Stalled active skills that still need a keep / pause / drop answer. */
  needsDecision: Skill[];
  /** Other active skills with nothing logged this week. */
  quiet: Skill[];
}

export function weeklyReview(state: AppState, now: number): Review {
  const from = now - REVIEW_DAYS * DAY;
  const entries: ReviewEntry[] = [];
  let questsCleared = 0;
  const practice: { skill: Skill; amount: number }[] = [];
  const loggedSkills = new Set<string>();

  for (const skill of state.skills) {
    const amount = practiceTotal(skill, from);
    if (amount > 0) practice.push({ skill, amount });
    for (const { milestone, evidence } of allEvidence(skill)) {
      if (evidence.ts < from) continue;
      const clearedQuest = milestone.done && milestone.doneAt === evidence.ts && evidence.cleared;
      if (clearedQuest) questsCleared += 1;
      loggedSkills.add(skill.id);
      entries.push({ skill, milestone, evidence, clearedQuest });
    }
  }
  entries.sort((a, b) => b.evidence.ts - a.evidence.ts);

  const active = activeSkills(state);
  const stalled = active.filter((s) => isStalled(s, state.settings.stallDays, now));
  const needsDecision = stalled.filter((s) => s.keptAt === null || s.keptAt < from);
  const quiet = active.filter((s) => !loggedSkills.has(s.id) && !needsDecision.includes(s));

  return { from, to: now, entries, logs: entries.length, questsCleared, practice, needsDecision, quiet };
}
