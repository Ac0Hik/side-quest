// Read-only views over the derived state: level progress, stalls, the weekly review.

import type { AppState, Evidence, Level, Milestone, Skill } from './types';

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

export function isStalled(skill: Skill, stallDays: number, now: number): boolean {
  return skill.state === 'active' && idleDays(skill, now) >= stallDays;
}

export function totalMinutes(skill: Skill, since = 0): number {
  return skill.sessions.reduce((sum, s) => (s.ts >= since ? sum + s.minutes : sum), 0);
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
  minutes: number;
  /** Stalled active skills that still need a keep / pause / drop answer. */
  needsDecision: Skill[];
  /** Other active skills with nothing logged this week. */
  quiet: Skill[];
}

export function weeklyReview(state: AppState, now: number): Review {
  const from = now - REVIEW_DAYS * DAY;
  const entries: ReviewEntry[] = [];
  let questsCleared = 0;
  let minutes = 0;
  const loggedSkills = new Set<string>();

  for (const skill of state.skills) {
    minutes += totalMinutes(skill, from);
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

  return { from, to: now, entries, logs: entries.length, questsCleared, minutes, needsDecision, quiet };
}
