// Reads a skill ladder from a JSON file or pasted text. The format is strict:
// anything it does not describe is a mistake, and any mistake means nothing is
// imported. The result fills the skill or template editor, which is the preview.

import { DEFAULT_TARGET, type LevelDraft, type MilestoneDraft, type RequirementDraft } from './actions';
import { COUNT_MAX, RATING_MAX, RATING_MIN, REQUIRES_MAX, TEMPLATE_LEVELS_MAX, TEMPLATE_QUESTS_MAX, UNIT_MAX } from './reducer';
import type { EvidenceType, PracticeUnit } from './types';
import exampleText from '../../docs/skill-import-example.json?raw';
import guideText from '../../docs/skill-import-format.md?raw';

export const IMPORT_FORMAT = 'side-quest-skill/1';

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

/** A small file using every field, to copy and fill in by hand or with an AI. */
export const IMPORT_EXAMPLE = exampleText;

/** Every rule of the format with the example at the end: what to hand an AI along with the request. */
export const IMPORT_GUIDE = guideText;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
const quote = (s: string): string => `"${s.trim()}"`;

/** Pasted text often comes wrapped in a ```json fence; that is not part of the file. */
function unfence(text: string): string {
  const m = /^\s*```[a-z]*\s*\n([\s\S]*?)\n\s*```\s*$/i.exec(text);
  return m ? m[1] : text;
}

export function parseSkillFile(text: string, newKey: () => string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(unfence(text));
  } catch {
    return { ok: false, errors: ['This is not valid JSON. Check for missing commas, quotes or brackets.'] };
  }

  const errors: string[] = [];
  const fail = (where: string, what: string): void => {
    errors.push(where ? `${where}: ${what}` : what);
  };
  const unknownKeys = (o: Obj, allowed: string[], where: string): void => {
    for (const k of Object.keys(o)) if (!allowed.includes(k)) fail(where, `unknown field "${k}"`);
  };
  /** A string field, trimmed. `required` fields must also be non-empty. */
  const field = (o: Obj, key: string, max: number, where: string, required: boolean): string => {
    const v = o[key];
    if (v === undefined) {
      if (required) fail(where, `"${key}" is missing`);
      return '';
    }
    if (typeof v !== 'string') {
      fail(where, `"${key}" must be text`);
      return '';
    }
    if (required && !v.trim()) fail(where, `"${key}" is empty`);
    if (v.trim().length > max) fail(where, `"${key}" is longer than ${max} characters`);
    return v.trim();
  };

  if (!isObj(data)) return { ok: false, errors: ['The file must be one JSON object, starting with {.'] };
  unknownKeys(data, ['format', 'name', 'why', 'tags', 'practice', 'unit', 'levels'], '');
  if (data.format !== IMPORT_FORMAT) fail('', `"format" must be "${IMPORT_FORMAT}"`);

  const name = field(data, 'name', MAX.name, '', true);
  const why = field(data, 'why', MAX.why, '', false);

  let tags: string[] = [];
  if (data.tags !== undefined) {
    if (!Array.isArray(data.tags) || !data.tags.every((t) => typeof t === 'string' && t.trim())) fail('', '"tags" must be a list of words, like ["games"]');
    else {
      tags = data.tags.map((t: string) => t.trim());
      if (tags.join(', ').length > MAX.tags) fail('', `"tags" are longer than ${MAX.tags} characters together`);
    }
  }

  let practice: PracticeUnit = 'time';
  if (data.practice !== undefined) {
    if (data.practice === 'time' || data.practice === 'count') practice = data.practice;
    else fail('', '"practice" must be "time" or "count"');
  }
  const unit = field(data, 'unit', UNIT_MAX, '', practice === 'count');
  if (practice === 'time' && data.unit !== undefined) fail('', '"unit" is only for "practice": "count"');

  if (!Array.isArray(data.levels) || data.levels.length === 0) {
    fail('', '"levels" must be a list with at least one level');
    return { ok: false, errors };
  }
  if (data.levels.length > TEMPLATE_LEVELS_MAX) fail('', `at most ${TEMPLATE_LEVELS_MAX} levels`);

  // First pass: names, so requirements can point at any level or quest above.
  const raw = data.levels as unknown[];
  const levelNames = raw.map((l) => (isObj(l) && typeof l.name === 'string' ? l.name : ''));
  const questTitles = raw.map((l) =>
    isObj(l) && Array.isArray(l.quests) ? (l.quests as unknown[]).map((q) => (isObj(q) && typeof q.title === 'string' ? q.title : '')) : [],
  );
  const keys = raw.map((_, li) => ({ level: newKey(), quests: questTitles[li].map(() => newKey()) }));

  const levels: LevelDraft[] = [];
  raw.forEach((rl, li) => {
    const lw = `Level ${li + 1}`;
    if (!isObj(rl)) {
      fail(lw, 'must be an object with a "name"');
      return;
    }
    unknownKeys(rl, ['name', 'description', 'quests'], lw);
    const lname = field(rl, 'name', MAX.levelName, lw, true);
    if (lname && levelNames.findIndex((n) => same(n, lname)) < li) fail(lw, `another level is already called ${quote(lname)}`);
    const ldesc = field(rl, 'description', MAX.levelDescription, lw, false);

    const milestones: MilestoneDraft[] = [];
    if (rl.quests !== undefined && !Array.isArray(rl.quests)) fail(lw, '"quests" must be a list');
    const rq = Array.isArray(rl.quests) ? (rl.quests as unknown[]) : [];
    if (rq.length > TEMPLATE_QUESTS_MAX) fail(lw, `at most ${TEMPLATE_QUESTS_MAX} quests per level`);

    rq.forEach((q, mi) => {
      const qw = `${lw}, quest ${mi + 1}`;
      if (!isObj(q)) {
        fail(qw, 'must be an object with a "title" and a "type"');
        return;
      }
      unknownKeys(q, ['title', 'description', 'type', 'criterion', 'target', 'carry', 'requires'], qw);
      const title = field(q, 'title', MAX.title, qw, true);
      if (title && questTitles[li].findIndex((t) => same(t, title)) < mi) fail(qw, `another quest in this level is already called ${quote(title)}`);
      const description = field(q, 'description', MAX.description, qw, false);
      const criterion = field(q, 'criterion', MAX.criterion, qw, false);

      let type: EvidenceType = 'output';
      if (q.type === 'output' || q.type === 'rating' || q.type === 'count') type = q.type;
      else fail(qw, '"type" must be "output", "rating" or "count"');

      let target = DEFAULT_TARGET;
      if (type === 'count' && q.target === undefined) fail(qw, '"target" is missing (how many clears it)');
      else if (type === 'output' && q.target !== undefined) fail(qw, '"target" is only for "rating" and "count" quests');
      else if (q.target !== undefined) {
        const [min, max] = type === 'count' ? [1, COUNT_MAX] : [RATING_MIN, RATING_MAX];
        if (typeof q.target !== 'number' || !Number.isInteger(q.target) || q.target < min || q.target > max) fail(qw, `"target" must be a whole number from ${min} to ${max}`);
        else target = q.target;
      }

      let carry = false;
      if (q.carry !== undefined) {
        if (typeof q.carry !== 'boolean') fail(qw, '"carry" must be true or false');
        else if (q.carry && type !== 'count') fail(qw, '"carry" is only for "count" quests');
        else carry = q.carry;
      }

      const requires: RequirementDraft[] = [];
      if (q.requires !== undefined && !Array.isArray(q.requires)) fail(qw, '"requires" must be a list');
      const rr = Array.isArray(q.requires) ? (q.requires as unknown[]) : [];
      if (rr.length > REQUIRES_MAX) fail(qw, `at most ${REQUIRES_MAX} requirements`);
      rr.forEach((r, ri) => {
        const rw = `${qw}, requirement ${ri + 1}`;
        if (!isObj(r) || typeof r.level !== 'string' || (r.quest !== undefined && typeof r.quest !== 'string')) {
          fail(rw, 'must look like { "level": "Rank E" } or { "level": "Rank E", "quest": "Quest title" }');
          return;
        }
        unknownKeys(r, ['level', 'quest'], rw);
        const j = levelNames.findIndex((n) => same(n, r.level as string));
        if (j === -1) {
          fail(rw, `there is no level called ${quote(r.level)}`);
          return;
        }
        let found: RequirementDraft;
        if (r.quest === undefined) {
          if (j >= li) {
            fail(rw, `level ${quote(r.level)} is not above this quest`);
            return;
          }
          found = { kind: 'level', key: keys[j].level };
        } else {
          const k = questTitles[j].findIndex((t) => same(t, r.quest as string));
          if (k === -1) {
            fail(rw, `level ${quote(r.level)} has no quest called ${quote(r.quest)}`);
            return;
          }
          if (j > li || (j === li && k >= mi)) {
            fail(rw, `quest ${quote(r.quest)} is not above this quest`);
            return;
          }
          found = { kind: 'quest', key: keys[j].quests[k] };
        }
        if (requires.some((x) => x.kind === found.kind && x.key === found.key)) fail(rw, 'is listed twice');
        else requires.push(found);
      });

      milestones.push({ key: keys[li].quests[mi], title, description, evidenceType: type, criterion, target, carry, requires });
    });

    levels.push({ key: keys[li].level, name: lname, description: ldesc, milestones });
  });

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, skill: { name, why, tags, practice, unit, levels } };
}
