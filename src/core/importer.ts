// Reads a skill ladder from a JSON file or pasted text. The format is strict:
// anything it does not describe is a mistake, and any mistake means nothing is
// imported. The result fills the skill or template editor, which is the preview.
//
// Two formats share the level and quest rules:
// - side-quest-skill/1: a whole new skill.
// - side-quest-quests/1: quests to add to a skill being edited. Levels are
//   matched by name; requirements may point at what the skill already has.

import { DEFAULT_TARGET, type LevelDraft, type MilestoneDraft, type RequirementDraft } from './actions';
import { COUNT_MAX, RATING_MAX, RATING_MIN, REQUIRES_MAX, TEMPLATE_LEVELS_MAX, TEMPLATE_QUESTS_MAX, UNIT_MAX } from './reducer';
import type { EvidenceType, PracticeUnit } from './types';
import exampleText from '../../docs/skill-import-example.json?raw';
import guideText from '../../docs/skill-import-format.md?raw';
import questsExampleText from '../../docs/quests-import-example.json?raw';
import questsGuideText from '../../docs/quests-import-format.md?raw';

export const IMPORT_FORMAT = 'side-quest-skill/1';
export const QUESTS_FORMAT = 'side-quest-quests/1';

/** Same limits as the editor fields. */
const MAX = { name: 60, why: 300, tags: 200, levelName: 60, levelDescription: 200, title: 120, description: 600, criterion: 400 };

export interface ImportedSkill {
  name: string;
  why: string;
  tags: string[];
  practice: PracticeUnit;
  unit: string;
  levels: LevelDraft[];
}

export type ImportResult = { ok: true; skill: ImportedSkill } | { ok: false; errors: string[] };

export interface ImportedQuests {
  /** The whole ladder with the new levels and quests merged in. */
  levels: LevelDraft[];
  /** Keys of the quests the file added. */
  added: string[];
  /** Keys of added quests whose title is already taken in their level: renamed in the preview before saving. */
  clashes: string[];
}

export type QuestsResult = { ok: true; quests: ImportedQuests } | { ok: false; errors: string[] };

/** A small file using every field, to copy and fill in by hand or with an AI. */
export const IMPORT_EXAMPLE = exampleText;

/** Every rule of the format with the example at the end: what to hand an AI along with the request. */
export const IMPORT_GUIDE = guideText;

/** A quests file adding to the Chess example. */
export const QUESTS_EXAMPLE = questsExampleText;

/** The quests format's rules, with its example at the end. */
export const QUESTS_GUIDE = questsGuideText;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
const quote = (s: string): string => `"${s.trim()}"`;

/** Pasted text often comes wrapped in a ```json fence; that is not part of the file. */
function unfence(text: string): string {
  const m = /^\s*```[a-z]*\s*\n([\s\S]*?)\n\s*```\s*$/i.exec(text);
  return m ? m[1] : text;
}

/** Collects every mistake, with where it is. */
class Checker {
  errors: string[] = [];

  fail(where: string, what: string): void {
    this.errors.push(where ? `${where}: ${what}` : what);
  }

  unknownKeys(o: Obj, allowed: string[], where: string): void {
    for (const k of Object.keys(o)) if (!allowed.includes(k)) this.fail(where, `unknown field "${k}"`);
  }

  /** A string field, trimmed. `required` fields must also be non-empty. */
  field(o: Obj, key: string, max: number, where: string, required: boolean): string {
    const v = o[key];
    if (v === undefined) {
      if (required) this.fail(where, `"${key}" is missing`);
      return '';
    }
    if (typeof v !== 'string') {
      this.fail(where, `"${key}" must be text`);
      return '';
    }
    if (required && !v.trim()) this.fail(where, `"${key}" is empty`);
    if (v.trim().length > max) this.fail(where, `"${key}" is longer than ${max} characters`);
    return v.trim();
  }
}

/** Parse the JSON and check it is an object of the given format. */
function open(text: string, format: string, fields: string[], c: Checker): Obj | null {
  let data: unknown;
  try {
    data = JSON.parse(unfence(text));
  } catch {
    c.errors.push('This is not valid JSON. Check for missing commas, quotes or brackets.');
    return null;
  }
  if (!isObj(data)) {
    c.errors.push('The file must be one JSON object, starting with {.');
    return null;
  }
  c.unknownKeys(data, fields, '');
  if (data.format !== format) c.fail('', `"format" must be "${format}"`);
  return data;
}

/**
 * The file's levels and quests, merged onto `base` (empty for a new skill).
 * A file level whose name is in `base` adds its quests to the end of that
 * level; any other becomes a new level at the bottom. Returns null after
 * recording the mistake when there is no level list at all.
 */
function parseLevels(value: unknown, base: readonly LevelDraft[], newKey: () => string, c: Checker): ImportedQuests | null {
  if (!Array.isArray(value) || value.length === 0) {
    c.fail('', '"levels" must be a list with at least one level');
    return null;
  }
  const raw = value as unknown[];

  // First pass: names, so requirements can point at any level or quest above.
  const fileNames = raw.map((l) => (isObj(l) && typeof l.name === 'string' ? l.name : ''));
  const fileTitles = raw.map((l) =>
    isObj(l) && Array.isArray(l.quests) ? (l.quests as unknown[]).map((q) => (isObj(q) && typeof q.title === 'string' ? q.title : '')) : [],
  );
  // A name used twice in the file is a mistake; the repeat still gets checked, in a slot of its own.
  const dup = fileNames.map((n, li) => n.trim() !== '' && fileNames.findIndex((m) => same(m, n)) < li);
  // Where each file level lands in the merged ladder.
  let next = base.length;
  const at = fileNames.map((n, li) => {
    const own = n.trim() && !dup[li] ? base.findIndex((l) => same(l.name, n)) : -1;
    return own !== -1 ? own : next++;
  });
  if (next > TEMPLATE_LEVELS_MAX) c.fail('', `at most ${TEMPLATE_LEVELS_MAX} levels${base.length > 0 ? ' in the skill, counting the ones it has' : ''}`);

  const merged: LevelDraft[] = base.map((l) => ({ ...l, milestones: [...l.milestones] }));
  const fileKeys = raw.map((_, li) => ({ level: at[li] < base.length ? base[at[li]].key : newKey(), quests: fileTitles[li].map(() => newKey()) }));
  // Names and keys in merged order, for resolving requirements.
  const names: string[] = [...base.map((l) => l.name)];
  const levelKeys: string[] = [...base.map((l) => l.key)];
  const titles: string[][] = base.map((l) => l.milestones.map((m) => m.title));
  const questKeys: string[][] = base.map((l) => l.milestones.map((m) => m.key));
  raw.forEach((_, li) => {
    const j = at[li];
    if (j >= base.length) {
      names[j] = fileNames[li];
      levelKeys[j] = fileKeys[li].level;
      titles[j] = [];
      questKeys[j] = [];
    }
    titles[j].push(...fileTitles[li]);
    questKeys[j].push(...fileKeys[li].quests);
  });

  const added: string[] = [];
  const clashes: string[] = [];
  raw.forEach((rl, li) => {
    const lw = `Level ${li + 1}`;
    if (!isObj(rl)) {
      c.fail(lw, 'must be an object with a "name"');
      return;
    }
    c.unknownKeys(rl, ['name', 'description', 'quests'], lw);
    const lname = c.field(rl, 'name', MAX.levelName, lw, true);
    if (lname && dup[li]) c.fail(lw, `another level is already called ${quote(lname)}`);
    // A level the skill already has keeps its own description.
    const ldesc = c.field(rl, 'description', MAX.levelDescription, lw, false);
    const T = at[li];
    const offset = T < base.length ? base[T].milestones.length : 0;

    if (rl.quests !== undefined && !Array.isArray(rl.quests)) c.fail(lw, '"quests" must be a list');
    const rq = Array.isArray(rl.quests) ? (rl.quests as unknown[]) : [];
    if (offset + rq.length > TEMPLATE_QUESTS_MAX) {
      c.fail(lw, offset > 0 ? `at most ${TEMPLATE_QUESTS_MAX} quests per level, counting the ${offset} it has` : `at most ${TEMPLATE_QUESTS_MAX} quests per level`);
    }

    const milestones: MilestoneDraft[] = [];
    rq.forEach((q, mi) => {
      const qw = `${lw}, quest ${mi + 1}`;
      if (!isObj(q)) {
        c.fail(qw, 'must be an object with a "title" and a "type"');
        return;
      }
      c.unknownKeys(q, ['title', 'description', 'type', 'criterion', 'target', 'carry', 'requires'], qw);
      const title = c.field(q, 'title', MAX.title, qw, true);
      const key = fileKeys[li].quests[mi];
      if (title && fileTitles[li].findIndex((t) => same(t, title)) < mi) c.fail(qw, `another quest in this level is already called ${quote(title)}`);
      else if (title && offset > 0 && base[T].milestones.some((m) => same(m.title, title))) clashes.push(key);
      const description = c.field(q, 'description', MAX.description, qw, false);
      const criterion = c.field(q, 'criterion', MAX.criterion, qw, false);

      let type: EvidenceType = 'output';
      if (q.type === 'output' || q.type === 'rating' || q.type === 'count') type = q.type;
      else c.fail(qw, '"type" must be "output", "rating" or "count"');

      let target = DEFAULT_TARGET;
      if (type === 'count' && q.target === undefined) c.fail(qw, '"target" is missing (how many clears it)');
      else if (type === 'output' && q.target !== undefined) c.fail(qw, '"target" is only for "rating" and "count" quests');
      else if (q.target !== undefined) {
        const [min, max] = type === 'count' ? [1, COUNT_MAX] : [RATING_MIN, RATING_MAX];
        if (typeof q.target !== 'number' || !Number.isInteger(q.target) || q.target < min || q.target > max) c.fail(qw, `"target" must be a whole number from ${min} to ${max}`);
        else target = q.target;
      }

      let carry = false;
      if (q.carry !== undefined) {
        if (typeof q.carry !== 'boolean') c.fail(qw, '"carry" must be true or false');
        else if (q.carry && type !== 'count') c.fail(qw, '"carry" is only for "count" quests');
        else carry = q.carry;
      }

      const requires: RequirementDraft[] = [];
      if (q.requires !== undefined && !Array.isArray(q.requires)) c.fail(qw, '"requires" must be a list');
      const rr = Array.isArray(q.requires) ? (q.requires as unknown[]) : [];
      if (rr.length > REQUIRES_MAX) c.fail(qw, `at most ${REQUIRES_MAX} requirements`);
      rr.forEach((r, ri) => {
        const rw = `${qw}, requirement ${ri + 1}`;
        if (!isObj(r) || typeof r.level !== 'string' || (r.quest !== undefined && typeof r.quest !== 'string')) {
          c.fail(rw, 'must look like { "level": "Rank E" } or { "level": "Rank E", "quest": "Quest title" }');
          return;
        }
        c.unknownKeys(r, ['level', 'quest'], rw);
        // Positions in the merged ladder: the level, and this quest within it.
        const j = names.findIndex((n) => same(n, r.level as string));
        if (j === -1) {
          c.fail(rw, `there is no level called ${quote(r.level)}`);
          return;
        }
        let found: RequirementDraft;
        if (r.quest === undefined) {
          if (j >= T) {
            c.fail(rw, `level ${quote(r.level)} is not above this quest`);
            return;
          }
          found = { kind: 'level', key: levelKeys[j] };
        } else {
          const k = titles[j].findIndex((t) => same(t, r.quest as string));
          if (k === -1) {
            c.fail(rw, `level ${quote(r.level)} has no quest called ${quote(r.quest)}`);
            return;
          }
          if (j > T || (j === T && k >= offset + mi)) {
            c.fail(rw, `quest ${quote(r.quest)} is not above this quest`);
            return;
          }
          found = { kind: 'quest', key: questKeys[j][k] };
        }
        if (requires.some((x) => x.kind === found.kind && x.key === found.key)) c.fail(rw, 'is listed twice');
        else requires.push(found);
      });

      milestones.push({ key, title, description, evidenceType: type, criterion, target, carry, requires });
      added.push(key);
    });

    if (T < base.length) merged[T].milestones.push(...milestones);
    else merged[T] = { key: fileKeys[li].level, name: lname, description: ldesc, milestones };
  });

  return { levels: merged, added, clashes };
}

export function parseSkillFile(text: string, newKey: () => string): ImportResult {
  const c = new Checker();
  const data = open(text, IMPORT_FORMAT, ['format', 'name', 'why', 'tags', 'practice', 'unit', 'levels'], c);
  if (!data) return { ok: false, errors: c.errors };

  const name = c.field(data, 'name', MAX.name, '', true);
  const why = c.field(data, 'why', MAX.why, '', false);

  let tags: string[] = [];
  if (data.tags !== undefined) {
    if (!Array.isArray(data.tags) || !data.tags.every((t) => typeof t === 'string' && t.trim())) c.fail('', '"tags" must be a list of words, like ["games"]');
    else {
      tags = data.tags.map((t: string) => t.trim());
      if (tags.join(', ').length > MAX.tags) c.fail('', `"tags" are longer than ${MAX.tags} characters together`);
    }
  }

  let practice: PracticeUnit = 'time';
  if (data.practice !== undefined) {
    if (data.practice === 'time' || data.practice === 'count') practice = data.practice;
    else c.fail('', '"practice" must be "time" or "count"');
  }
  const unit = c.field(data, 'unit', UNIT_MAX, '', practice === 'count');
  if (practice === 'time' && data.unit !== undefined) c.fail('', '"unit" is only for "practice": "count"');

  const ladder = parseLevels(data.levels, [], newKey, c);
  if (!ladder || c.errors.length > 0) return { ok: false, errors: c.errors };
  return { ok: true, skill: { name, why, tags, practice, unit, levels: ladder.levels } };
}

/** Quests to add to `base`, the ladder in the editor. */
export function parseQuestsFile(text: string, base: readonly LevelDraft[], newKey: () => string): QuestsResult {
  const c = new Checker();
  const data = open(text, QUESTS_FORMAT, ['format', 'levels'], c);
  if (!data) return { ok: false, errors: c.errors };
  const quests = parseLevels(data.levels, base, newKey, c);
  if (!quests || c.errors.length > 0) return { ok: false, errors: c.errors };
  return { ok: true, quests };
}

/**
 * The ladder as a quests file, names and rules only, no progress: to see the
 * exact names to match, or to hand an AI along with a request for more quests.
 * Requirements that no longer point above their quest are left out.
 */
export function ladderToQuestsFile(levels: readonly LevelDraft[]): string {
  const where = new Map<string, { level: string; quest?: string }>();
  for (const l of levels) {
    where.set(l.key, { level: l.name.trim() });
    for (const m of l.milestones) where.set(m.key, { level: l.name.trim(), quest: m.title.trim() });
  }
  const file = {
    format: QUESTS_FORMAT,
    levels: levels.map((l) => ({
      name: l.name.trim(),
      ...(l.description.trim() ? { description: l.description.trim() } : {}),
      quests: l.milestones.map((m) => {
        const requires = m.requires.flatMap((r) => {
          const w = where.get(r.key);
          return w && (r.kind === 'level') === (w.quest === undefined) ? [w] : [];
        });
        return {
          title: m.title.trim(),
          type: m.evidenceType,
          ...(m.evidenceType === 'output' ? {} : { target: m.target }),
          ...(m.criterion.trim() ? { criterion: m.criterion.trim() } : {}),
          ...(m.description.trim() ? { description: m.description.trim() } : {}),
          ...(m.carry && m.evidenceType === 'count' ? { carry: true } : {}),
          ...(requires.length > 0 ? { requires } : {}),
        };
      }),
    })),
  };
  return JSON.stringify(file, null, 2);
}
