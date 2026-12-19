import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diffSkill } from '../src/core/actions';
import { IMPORT_EXAMPLE, IMPORT_GUIDE, parseSkillFile } from '../src/core/importer';
import { progress } from '../src/core/selectors';
import { Device, nextId } from './helpers';

const base = { format: 'side-quest-skill/1', name: 'Chess', levels: [{ name: 'Rank E', quests: [{ title: 'Learn the moves', type: 'output' }] }] };
const parse = (v: unknown) => parseSkillFile(typeof v === 'string' ? v : JSON.stringify(v), nextId);
const errorsOf = (v: unknown): string[] => {
  const r = parse(v);
  return r.ok ? [] : r.errors;
};

describe('skill import', () => {
  it('reads the example, requirements included, into a skill that works once saved', () => {
    const r = parse(IMPORT_EXAMPLE);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const { skill } = r;
    expect(skill).toMatchObject({ name: 'Chess', why: 'Hold my own at the club', tags: ['games', 'strategy'], practice: 'count', unit: 'games' });
    expect(skill.levels.map((l) => l.name)).toEqual(['Rank E', 'Rank D', 'Rank S']);
    const [e, d] = skill.levels;
    expect(d.milestones[0]).toMatchObject({ evidenceType: 'count', target: 50, carry: true, requires: [{ kind: 'level', key: e.key }] });
    expect(d.milestones[1].requires).toEqual([{ kind: 'quest', key: e.milestones[0].key }]);

    const dev = new Device('pc');
    dev.do(...diffSkill(null, { ...skill, tags: skill.tags.join(', '), state: 'wishlist', stall: null }, nextId).drafts);
    const saved = dev.state.skills[0];
    expect(saved.state).toBe('wishlist');
    expect(saved.levels[1].milestones[1].requires).toEqual([{ kind: 'quest', id: saved.levels[0].milestones[0].id }]);
    expect(progress(saved).next?.title).toBe('Learn how every piece moves');
  });

  it('ends the format guide with the same example', () => {
    expect(IMPORT_GUIDE).toBe(readFileSync('docs/skill-import-format.md', 'utf8'));
    const block = /## Example\s+```json\r?\n([\s\S]*?)```/.exec(IMPORT_GUIDE)![1];
    expect(JSON.parse(block)).toEqual(JSON.parse(IMPORT_EXAMPLE));
  });

  it('fills defaults for optional fields and accepts a pasted code fence', () => {
    const r = parse('```json\n' + JSON.stringify({ ...base, levels: [{ name: 'Rank E', quests: [{ title: 'Rate it', type: 'rating' }] }, { name: 'Empty' }] }) + '\n```');
    expect(r.ok && r.skill).toMatchObject({ why: '', tags: [], practice: 'time', unit: '' });
    expect(r.ok && r.skill.levels[0].milestones[0]).toMatchObject({ target: 7, carry: false, requires: [], description: '', criterion: '' });
    expect(r.ok && r.skill.levels[1].milestones).toEqual([]);
  });

  it('refuses anything that is not the format', () => {
    expect(errorsOf('{ nope')).toEqual(['This is not valid JSON. Check for missing commas, quotes or brackets.']);
    expect(errorsOf('[]')).toEqual(['The file must be one JSON object, starting with {.']);
    expect(errorsOf({ ...base, format: 'other' })).toEqual(['"format" must be "side-quest-skill/1"']);
    expect(errorsOf({ ...base, difficulty: 'hard' })).toEqual(['unknown field "difficulty"']);
    expect(errorsOf({ ...base, levels: [] })).toEqual(['"levels" must be a list with at least one level']);
    expect(errorsOf({ ...base, name: ' ' })).toEqual(['"name" is empty']);
    expect(errorsOf({ ...base, practice: 'count' })).toEqual(['"unit" is missing']);
    expect(errorsOf({ ...base, unit: 'games' })).toEqual(['"unit" is only for "practice": "count"']);
  });

  it('lists every mistake in quests with where it is', () => {
    const errors = errorsOf({
      ...base,
      levels: [
        {
          name: 'Rank E',
          quests: [
            { title: 'A', type: 'count' },
            { title: 'B', type: 'rating', target: 11 },
            { title: 'C', type: 'output', target: 3, carry: true },
            { title: 'D', type: 'boss', points: 5 },
          ],
        },
      ],
    });
    expect(errors).toEqual([
      'Level 1, quest 1: "target" is missing (how many clears it)',
      'Level 1, quest 2: "target" must be a whole number from 1 to 10',
      'Level 1, quest 3: "target" is only for "rating" and "count" quests',
      'Level 1, quest 3: "carry" is only for "count" quests',
      'Level 1, quest 4: unknown field "points"',
      'Level 1, quest 4: "type" must be "output", "rating" or "count"',
    ]);
  });

  it('allows the same quest title on different levels but not twice in one, and level names only once', () => {
    const quest = { title: 'Win a game', type: 'output' };
    expect(errorsOf({ ...base, levels: [{ name: 'E', quests: [quest] }, { name: 'D', quests: [quest] }] })).toEqual([]);
    expect(errorsOf({ ...base, levels: [{ name: 'E', quests: [quest, { ...quest, title: 'win a game ' }] }] })).toEqual([
      'Level 1, quest 2: another quest in this level is already called "win a game"',
    ]);
    expect(errorsOf({ ...base, levels: [{ name: 'E' }, { name: 'e' }] })).toEqual(['Level 2: another level is already called "e"']);
  });

  it('only accepts requirements that exist and sit above the quest', () => {
    const levels = (requires: unknown) => [
      { name: 'E', quests: [{ title: 'A', type: 'output' }, { title: 'B', type: 'output' }] },
      { name: 'D', quests: [{ title: 'C', type: 'output', requires }] },
    ];
    expect(errorsOf({ ...base, levels: levels([{ level: 'e' }, { level: 'E', quest: 'b' }, { level: 'D', quest: 'C' }]) })).toEqual([
      'Level 2, quest 1, requirement 3: quest "C" is not above this quest',
    ]);
    expect(errorsOf({ ...base, levels: levels([{ level: 'D' }, { level: 'Z' }, { level: 'E', quest: 'Z' }, { level: 'E' }, { level: 'E' }, 'E']) })).toEqual([
      'Level 2, quest 1, requirement 1: level "D" is not above this quest',
      'Level 2, quest 1, requirement 2: there is no level called "Z"',
      'Level 2, quest 1, requirement 3: level "E" has no quest called "Z"',
      'Level 2, quest 1, requirement 5: is listed twice',
      'Level 2, quest 1, requirement 6: must look like { "level": "Rank E" } or { "level": "Rank E", "quest": "Quest title" }',
    ]);
    // An earlier quest on the same level is fine.
    const same = [{ name: 'E', quests: [{ title: 'A', type: 'output' }, { title: 'B', type: 'output', requires: [{ level: 'E', quest: 'A' }] }] }];
    expect(errorsOf({ ...base, levels: same })).toEqual([]);
  });
});
