import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diffSkill, draftFromSkill, titleClashes, type LevelDraft } from '../src/core/actions';
import { IMPORT_EXAMPLE, ladderToQuestsFile, parseQuestsFile, parseSkillFile, QUESTS_EXAMPLE, QUESTS_GUIDE } from '../src/core/importer';
import { Device, nextId } from './helpers';

/** The chess example as an editor ladder. */
function chess(): LevelDraft[] {
  const r = parseSkillFile(IMPORT_EXAMPLE, nextId);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.skill.levels;
}

const file = (levels: unknown) => JSON.stringify({ format: 'side-quest-quests/1', levels });
const errorsOf = (text: string, base = chess()): string[] => {
  const r = parseQuestsFile(text, base, nextId);
  return r.ok ? [] : r.errors;
};

describe('quests import', () => {
  it('adds to levels by name and new levels at the bottom, with requirements on what the skill has', () => {
    const base = chess();
    const r = parseQuestsFile(QUESTS_EXAMPLE, base, nextId);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const { levels, added, clashes } = r.quests;
    const [e, d, s, ss] = levels;
    expect(levels.map((l) => l.name)).toEqual(['Rank E', 'Rank D', 'Rank S', 'Rank SS']);
    // Existing levels keep their key, description and quests; new quests go at the end.
    expect(d.key).toBe(base[1].key);
    expect(d.description).toBe('Plays with a plan.');
    expect(d.milestones.map((m) => m.title)).toEqual(['Play 50 games', 'Explain three openings', 'Solve 30 tactics puzzles']);
    expect(d.milestones[2]).toMatchObject({ evidenceType: 'count', target: 30, requires: [{ kind: 'quest', key: e.milestones[0].key }] });
    expect(ss).toMatchObject({ name: 'Rank SS', description: 'Tournament player.' });
    expect(ss.milestones[0].requires).toEqual([{ kind: 'level', key: s.key }]);
    expect(ss.milestones[1]).toMatchObject({ evidenceType: 'rating', target: 8, requires: [{ kind: 'quest', key: ss.milestones[0].key }] });
    expect(added).toEqual([d.milestones[2].key, ss.milestones[0].key, ss.milestones[1].key]);
    expect(clashes).toEqual([]);
    // The ladder it was given is not changed.
    expect(base[1].milestones).toHaveLength(2);
  });

  it('saves onto a skill with progress: only new events, and nothing logged is touched', () => {
    const dev = new Device('pc');
    const skill = parseSkillFile(IMPORT_EXAMPLE, nextId);
    if (!skill.ok) throw new Error();
    dev.do(...diffSkill(null, { ...skill.skill, tags: '', state: 'active', stall: null }, nextId).drafts);
    const saved = dev.state.skills[0];
    dev.do({ type: 'milestone.complete', p: { milestoneId: saved.levels[0].milestones[0].id, link: '', note: 'Done' } });

    const draft = draftFromSkill(dev.state.skills[0]);
    const r = parseQuestsFile(QUESTS_EXAMPLE, draft.levels, nextId);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const { drafts } = diffSkill(dev.state.skills[0], { ...draft, levels: r.quests.levels }, nextId);
    expect(drafts.map((x) => x.type)).toEqual(['milestone.create', 'level.create', 'milestone.create', 'milestone.create']);
    dev.do(...drafts);

    const after = dev.state.skills[0];
    expect(after.levels.map((l) => l.name)).toEqual(['Rank E', 'Rank D', 'Rank S', 'Rank SS']);
    expect(after.levels[0].milestones[0].done).toBe(true);
    const puzzles = after.levels[1].milestones[2];
    expect(puzzles.requires).toEqual([{ kind: 'quest', id: after.levels[0].milestones[0].id }]);
    expect(after.levels[3].milestones[0].requires).toEqual([{ kind: 'level', id: after.levels[2].id }]);
  });

  it('flags a title the level already has instead of refusing the file', () => {
    const r = parseQuestsFile(file([{ name: 'rank d', quests: [{ title: 'play 50 GAMES', type: 'output' }, { title: 'New one', type: 'output' }] }]), chess(), nextId);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const d = r.quests.levels[1];
    expect(r.quests.clashes).toEqual([d.milestones[2].key]);
    // The editor works it out live: renaming clears it; old repeats are not watched.
    const watched = new Set(r.quests.added);
    expect([...titleClashes(r.quests.levels, watched)]).toEqual([d.milestones[2].key]);
    const renamed = r.quests.levels.map((l, i) => (i === 1 ? { ...l, milestones: l.milestones.map((m, j) => (j === 2 ? { ...m, title: 'Play 50 blitz games' } : m)) } : l));
    expect(titleClashes(renamed, watched).size).toBe(0);
  });

  it('refuses anything else, listing every mistake', () => {
    expect(errorsOf(JSON.stringify({ format: 'side-quest-skill/1', name: 'Chess', levels: [{ name: 'Rank D' }] }))).toEqual([
      'unknown field "name"',
      '"format" must be "side-quest-quests/1"',
    ]);
    expect(errorsOf(file([]))).toEqual(['"levels" must be a list with at least one level']);
    expect(
      errorsOf(
        file([
          { name: 'Rank Z', quests: [{ title: 'A', type: 'output', requires: [{ level: 'Rank Y' }, { level: 'Rank D', quest: 'Nope' }] }] },
          { name: 'Rank Y', quests: [{ title: 'B', type: 'output', requires: [{ level: 'Rank Z', quest: 'A' }, { level: 'Rank S' }, { level: 'Rank S' }] }] },
          { name: 'rank z' },
          { name: 'Rank E', quests: [{ title: 'C', type: 'output', requires: [{ level: 'Rank D' }, { level: 'Rank E', quest: 'Play 10 games' }] }] },
        ]),
      ),
    ).toEqual([
      'Level 1, quest 1, requirement 1: level "Rank Y" is not above this quest',
      'Level 1, quest 1, requirement 2: level "Rank D" has no quest called "Nope"',
      'Level 2, quest 1, requirement 3: is listed twice',
      'Level 3: another level is already called "rank z"',
      'Level 4, quest 1, requirement 1: level "Rank D" is not above this quest',
    ]);
  });

  it('counts the quests and levels the skill already has against the limits', () => {
    const quests = Array.from({ length: 99 }, (_, i) => ({ title: `Q${i}`, type: 'output' }));
    expect(errorsOf(file([{ name: 'Rank E', quests }]))).toEqual(['Level 1: at most 100 quests per level, counting the 2 it has']);
    const levels = Array.from({ length: 48 }, (_, i) => ({ name: `New ${i}` }));
    expect(errorsOf(file(levels))).toEqual(['at most 50 levels in the skill, counting the ones it has']);
  });

  it('copies a ladder in the same format, which rebuilds it, and which clashes in full on the same skill', () => {
    const base = chess();
    const text = ladderToQuestsFile(base);
    const fresh = parseQuestsFile(text, [], nextId);
    if (!fresh.ok) throw new Error(fresh.errors.join('\n'));
    const shape = (levels: LevelDraft[]) =>
      levels.map((l) => ({
        name: l.name,
        description: l.description,
        quests: l.milestones.map((m) => ({
          ...m,
          key: undefined,
          requires: m.requires.map((r) => (r.kind === 'level' ? levels.find((x) => x.key === r.key)!.name : levels.flatMap((x) => x.milestones).find((x) => x.key === r.key)!.title)),
        })),
      }));
    expect(shape(fresh.quests.levels)).toEqual(shape(base));
    const again = parseQuestsFile(text, base, nextId);
    expect(again.ok && again.quests.clashes.length).toBe(5);
  });

  it('ends the quests guide with the same example', () => {
    expect(QUESTS_GUIDE).toBe(readFileSync('docs/quests-import-format.md', 'utf8'));
    const block = /## Example[\s\S]*?```json\r?\n([\s\S]*?)```/.exec(QUESTS_GUIDE)![1];
    expect(JSON.parse(block)).toEqual(JSON.parse(QUESTS_EXAMPLE));
  });
});
