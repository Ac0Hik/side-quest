// Ladder templates: built-in rank sets, the gentle-start counter generator,
// and conversions between templates, skills and editor drafts.

import { withoutBrokenRequirements, type LevelDraft, type RequirementDraft } from './actions';
import type { PracticeUnit, Skill, TemplateBody, TemplateRequirement } from './types';

export interface RankSet {
  key: string;
  name: string;
  /** Level names, lowest rank first. */
  levels: string[];
  /** What each level means, filled into its description. */
  descriptions: string[];
  /** What generated quest titles start with, one per level ("E-Rank" → "E-Rank II"). */
  stems: string[];
}

const LETTERS = ['E', 'D', 'C', 'B', 'A', 'S', 'SS'];
const GUILD = ['Novice', 'Apprentice', 'Journeyman', 'Veteran', 'Master', 'Grandmaster'];
const CLASSIC = ['Beginner', 'Intermediate', 'Advanced'];

export const RANK_SETS: RankSet[] = [
  {
    key: 'classic',
    name: 'Classic',
    levels: CLASSIC,
    stems: CLASSIC,
    descriptions: [
      'Learning the basics; everything is still new.',
      'Comfortable with the fundamentals; building consistency.',
      'Confident and skilled; refining the details.',
    ],
  },
  {
    key: 'guild',
    name: 'Guild ranks',
    levels: GUILD,
    stems: GUILD,
    descriptions: [
      'Just signed the guild roster. Every job is a lesson, and the veterans keep an eye on you.',
      "You've earned a place at the table. The basics hold, and the guild gives you real work.",
      'Trusted to work alone. You take contracts on your own name and deliver.',
      "Scarred and steady. You've seen enough to handle what goes wrong, and newcomers ask for your advice.",
      'A pillar of the guild. Your work sets the standard, and you train the next generation.',
      'A living legend of the craft. Your name is spoken in other guilds, and the ladder ends with you.',
    ],
  },
  {
    key: 'letter',
    name: 'Letter ranks',
    levels: LETTERS.map((l) => `Rank ${l}`),
    stems: LETTERS.map((l) => `${l}-Rank`),
    descriptions: [
      'Fresh recruit. Every task is a lesson, and every mistake is part of the training.',
      "You've survived your first real tests. The basics hold up when it matters.",
      'A dependable hand. You take on solid work without needing someone to check it.',
      'A seasoned regular. Others notice your work, and harder challenges come your way.',
      'Elite. You handle what most people avoid, and you make it look routine.',
      'A name people know. Your level sets the standard others measure against.',
      "Legend tier. Few ever get here; you've gone past where the ladder was meant to end.",
    ],
  },
];

export const STEPS_MAX = 60;

const ROMAN: [number, string][] = [
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

export function roman(n: number): string {
  let out = '';
  for (const [v, s] of ROMAN) {
    while (n >= v) {
      out += s;
      n -= v;
    }
  }
  return out;
}

/**
 * Targets for `steps` count quests ending at `goal`: small gaps early, bigger
 * later (a square curve), always at least 1 apart. 100 in 10 gives
 * 1, 4, 9, 16, 25, 36, 49, 64, 81, 100.
 */
export function gentleTargets(goal: number, steps: number): number[] {
  const out: number[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = Math.round(goal * (i / steps) ** 2);
    out.push(Math.max(t, (out[i - 2] ?? 0) + 1));
  }
  return out;
}

/** First problem with a counter ladder setup, or null. */
export function counterProblem(set: RankSet, goal: number, steps: number): string | null {
  if (!Number.isInteger(goal) || goal < 1) return 'Set a final goal of 1 or more';
  if (!Number.isInteger(steps) || steps < set.levels.length || steps > STEPS_MAX) {
    return `Steps must be ${set.levels.length}–${STEPS_MAX} (at least one per rank)`;
  }
  if (steps > goal) return 'The goal must be at least the number of steps';
  return null;
}

/**
 * Levels for a rank set. With `counter`, also count quests that continue one
 * into the next, spread across the ranks (earlier ranks take any extra), titled
 * by rank and tier: "Novice I", "Novice II", "Apprentice I"…
 */
export function rankLadder(set: RankSet, counter: { goal: number; steps: number } | null, newKey: () => string): LevelDraft[] {
  const targets = counter ? gentleTargets(counter.goal, counter.steps) : [];
  const per = Math.floor(targets.length / set.levels.length);
  const extra = targets.length % set.levels.length;
  let next = 0;
  return set.levels.map((name, li) => {
    const n = counter ? per + (li < extra ? 1 : 0) : 0;
    const milestones = Array.from({ length: n }, (_, k) => {
      const target = targets[next];
      const carry = next > 0;
      next += 1;
      return { key: newKey(), title: `${set.stems[li]} ${roman(k + 1)}`, description: '', evidenceType: 'count' as const, criterion: '', target, carry, requires: [] };
    });
    return { key: newKey(), name, description: set.descriptions[li], milestones };
  });
}

/** Fresh editor levels from a saved template, requirements included. */
export function templateLadder(body: TemplateBody, newKey: () => string): LevelDraft[] {
  const keys = body.levels.map((l) => ({ level: newKey(), quests: l.quests.map(() => newKey()) }));
  const toDraft = (r: TemplateRequirement): RequirementDraft[] => {
    const key = r.kind === 'level' ? keys[r.level]?.level : keys[r.level]?.quests[r.quest];
    return key ? [{ kind: r.kind, key }] : [];
  };
  return body.levels.map((l, li) => ({
    key: keys[li].level,
    name: l.name,
    description: l.description,
    milestones: l.quests.map((q, qi) => ({ key: keys[li].quests[qi], ...q, requires: q.requires.flatMap(toDraft) })),
  }));
}

/** Turns key-based requirements into positions, given each level's key and its quests' keys. */
function positions(levels: { key: string; quests: string[] }[]): (r: { kind: 'level' | 'quest'; key: string }) => TemplateRequirement[] {
  const at = new Map<string, TemplateRequirement>();
  levels.forEach((l, li) => {
    at.set(l.key, { kind: 'level', level: li });
    l.quests.forEach((q, qi) => at.set(q, { kind: 'quest', level: li, quest: qi }));
  });
  return (r) => {
    const p = at.get(r.key);
    return p && p.kind === r.kind ? [p] : [];
  };
}

/** What a template stores from editor levels: titles and settings, no ids. */
export function bodyFromLevels(drafts: LevelDraft[], practice: PracticeUnit, unit: string): TemplateBody {
  const levels = withoutBrokenRequirements(drafts);
  const toPos = positions(levels.map((l) => ({ key: l.key, quests: l.milestones.map((m) => m.key) })));
  return {
    practice,
    unit: unit.trim(),
    levels: levels.map((l) => ({
      name: l.name.trim(),
      description: l.description.trim(),
      quests: l.milestones.map((m) => ({
        title: m.title.trim(),
        description: m.description.trim(),
        evidenceType: m.evidenceType,
        criterion: m.criterion.trim(),
        target: m.target,
        carry: m.carry,
        requires: m.requires.flatMap(toPos),
      })),
    })),
  };
}

/** A template copied from a skill as it is now; progress is left behind. */
export function bodyFromSkill(skill: Skill): TemplateBody {
  const toPos = positions(skill.levels.map((l) => ({ key: l.id, quests: l.milestones.map((m) => m.id) })));
  return {
    practice: skill.practice,
    unit: skill.unit,
    levels: skill.levels.map((l) => ({
      name: l.name,
      description: l.description,
      quests: l.milestones.map((m) => ({
        title: m.title,
        description: m.description,
        evidenceType: m.evidenceType,
        criterion: m.criterion,
        target: m.target,
        carry: m.carry,
        requires: m.requires.flatMap((r) => toPos({ kind: r.kind, key: r.id })),
      })),
    })),
  };
}
