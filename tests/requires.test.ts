import { describe, expect, it } from 'vitest';
import {
  brokenRequirements,
  diffSkill,
  draftFromSkill,
  requirePreviousLevels,
  withoutBrokenRequirements,
  type LevelDraft,
  type SkillDraft,
} from '../src/core/actions';
import { parseTemplateBody } from '../src/core/reducer';
import { findMilestone, progress, requirementLabel, unmetRequirements } from '../src/core/selectors';
import { bodyFromLevels, bodyFromSkill, templateLadder } from '../src/core/templates';
import type { EventDraft, Requirement } from '../src/core/types';
import { Device, nextId, seedSpanish, sync } from './helpers';

/** Letter ranks E–S with one output quest each, all open, created the way the editor does. */
function seedRanks(d: Device, requires: Record<string, Requirement[]> = {}) {
  const ranks = ['E', 'D', 'C', 'B', 'A', 'S'];
  const drafts: EventDraft[] = [{ type: 'skill.create', p: { skillId: 'sk', name: 'Chess', why: '', tags: [], state: 'active' } }];
  ranks.forEach((r, i) => {
    drafts.push({ type: 'level.create', p: { levelId: `lv-${r}`, skillId: 'sk', name: `Rank ${r}`, description: '', order: i } });
    drafts.push({
      type: 'milestone.create',
      p: { milestoneId: `q-${r}`, levelId: `lv-${r}`, title: `${r} quest`, evidenceType: 'output', criterion: '', target: 7, order: 0, requires: requires[r] ?? [] },
    });
  });
  d.do(...drafts);
}

const clear = (d: Device, milestoneId: string) => d.do({ type: 'milestone.complete', p: { milestoneId, link: '', note: 'Done' } });
const skillOf = (d: Device) => d.state.skills[0];
const needs = (d: Device, id: string) => unmetRequirements(skillOf(d), findMilestone(d.state, id)!.milestone);

describe('open ladders and rank', () => {
  it('lets you clear a high level first: rank jumps, lower levels stay open with their progress', () => {
    const d = new Device('pc');
    seedRanks(d);
    expect(needs(d, 'q-S')).toEqual([]);
    clear(d, 'q-S');
    const p = progress(skillOf(d));
    expect(p.rank).toBe(5);
    expect(p.rankLevel?.name).toBe('Rank S');
    expect(p.complete).toBe(false);
    // The next quest is the first open one from the bottom.
    expect(p.next?.id).toBe('q-E');
    expect(p.li).toBe(0);
    expect(p.left).toBe(5);
  });

  it('is complete only when every quest is cleared, skipped ones included', () => {
    const d = new Device('pc');
    seedRanks(d);
    for (const r of ['S', 'A', 'B', 'C', 'D']) clear(d, `q-${r}`);
    expect(progress(skillOf(d)).complete).toBe(false);
    clear(d, 'q-E');
    expect(progress(skillOf(d)).complete).toBe(true);
  });

  it('has no rank until a level with quests is fully cleared', () => {
    const d = new Device('pc');
    seedRanks(d);
    expect(progress(skillOf(d)).rank).toBe(-1);
    expect(progress(skillOf(d)).rankLevel).toBeNull();
  });
});

describe('requirements', () => {
  it('lock a quest until the level or quest it needs is cleared', () => {
    const d = new Device('pc');
    seedRanks(d, { C: [{ kind: 'level', id: 'lv-D' }], B: [{ kind: 'quest', id: 'q-E' }] });
    expect(needs(d, 'q-C').map((r) => requirementLabel(skillOf(d), r))).toEqual(['LV 2 · Rank D']);
    expect(needs(d, 'q-B').map((r) => requirementLabel(skillOf(d), r))).toEqual(['E quest']);
    clear(d, 'q-D');
    clear(d, 'q-E');
    expect(needs(d, 'q-C')).toEqual([]);
    expect(needs(d, 'q-B')).toEqual([]);
  });

  it('lock again when what they need is reopened, but a cleared quest stays cleared', () => {
    const d = new Device('pc');
    seedRanks(d, { C: [{ kind: 'quest', id: 'q-D' }], B: [{ kind: 'quest', id: 'q-D' }] });
    clear(d, 'q-D');
    clear(d, 'q-C');
    d.do({ type: 'milestone.reopen', p: { milestoneId: 'q-D' } });
    expect(findMilestone(d.state, 'q-C')!.milestone.done).toBe(true);
    expect(needs(d, 'q-B')).toHaveLength(1);
  });

  it('only count when they point up the ladder, so nothing can wait on itself', () => {
    const d = new Device('pc');
    seedRanks(d, {
      D: [{ kind: 'level', id: 'lv-C' }, { kind: 'quest', id: 'q-D' }, { kind: 'level', id: 'lv-D' }, { kind: 'quest', id: 'gone' }],
    });
    expect(findMilestone(d.state, 'q-D')!.milestone.requires).toEqual([]);
    // Moving C above D later makes the requirement count.
    d.do({ type: 'level.set', p: { levelId: 'lv-C', field: 'order', value: 0.5 } });
    expect(findMilestone(d.state, 'q-D')!.milestone.requires).toEqual([{ kind: 'level', id: 'lv-C' }]);
  });

  it('can be changed later and sync like any other field', () => {
    const pc = new Device('pc');
    const phone = new Device('phone');
    seedRanks(pc);
    sync(pc, phone);
    phone.do({ type: 'milestone.set', p: { milestoneId: 'q-S', field: 'requires', value: [{ kind: 'level', id: 'lv-A' }] } });
    pc.do({ type: 'milestone.set', p: { milestoneId: 'q-S', field: 'requires', value: [{ kind: 'quest', id: 'q-E' }] } });
    sync(pc, phone);
    expect(pc.state).toEqual(phone.state);
    expect(pc.state.conflicts).toEqual([]);
    // Bad values are ignored.
    pc.do({ type: 'milestone.set', p: { milestoneId: 'q-S', field: 'requires', value: [{ kind: 'skill', id: 'x' }] } });
    expect(findMilestone(pc.state, 'q-S')!.milestone.requires).toEqual(findMilestone(phone.state, 'q-S')!.milestone.requires);
  });
});

describe('ladders from before requirements', () => {
  it('keep their order: each quest needs the nearest level above it with quests', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do(
      { type: 'level.create', p: { levelId: 'lv-empty', skillId: ids.skill, name: 'Empty', description: '', order: 0.5 } },
      { type: 'level.create', p: { levelId: 'lv-3', skillId: ids.skill, name: 'Fluent', description: '', order: 2 } },
      { type: 'milestone.create', p: { milestoneId: 'm-4', levelId: 'lv-3', title: 'Watch a film', evidenceType: 'output', criterion: '', target: 7, order: 0 } },
    );
    const m = (id: string) => findMilestone(d.state, id)!.milestone;
    expect(m(ids.m1).requires).toEqual([]);
    expect(m(ids.m3).requires).toEqual([{ kind: 'level', id: ids.l1 }]);
    expect(m('m-4').requires).toEqual([{ kind: 'level', id: ids.l2 }]);
    expect(m(ids.m3).requiresSet).toBe(false);
    expect(needs(d, ids.m3)).toHaveLength(1);
  });

  it('are not changed by a save that leaves the ladder alone', () => {
    const d = new Device('pc');
    seedSpanish(d);
    const draft = draftFromSkill(skillOf(d));
    draft.name = 'Español';
    expect(diffSkill(skillOf(d), draft, nextId).drafts).toEqual([{ type: 'skill.set', p: { skillId: 'sk-es', field: 'name', value: 'Español' } }]);
  });

  it('get written down when the ladder changes shape, the same on every device', () => {
    const pc = new Device('pc');
    const phone = new Device('phone');
    const ids = seedSpanish(pc);
    sync(pc, phone);
    for (const d of [pc, phone]) {
      const draft = draftFromSkill(skillOf(d));
      draft.levels.unshift({ key: 'new', name: 'Warm-up', description: '', milestones: [] });
      d.do(...diffSkill(skillOf(d), draft, nextId).drafts);
    }
    sync(pc, phone);
    const m3 = findMilestone(pc.state, ids.m3)!.milestone;
    expect(m3.requiresSet).toBe(true);
    expect(m3.requires).toEqual([{ kind: 'level', id: ids.l1 }]);
    // Level 1's quests were open and stay open, even though a level now sits above them.
    expect(findMilestone(pc.state, ids.m1)!.milestone.requires).toEqual([]);
    expect(pc.state.conflicts).toEqual([]);
  });
});

describe('requirements in the editor', () => {
  const ladder = (): LevelDraft[] => [
    { key: 'L1', name: 'One', description: '', milestones: [{ key: 'a', title: 'A', description: '', evidenceType: 'output', criterion: '', target: 7, carry: false, requires: [] }] },
    {
      key: 'L2',
      name: 'Two',
      description: '',
      milestones: [
        { key: 'b', title: 'B', description: '', evidenceType: 'output', criterion: '', target: 7, carry: false, requires: [{ kind: 'quest', key: 'a' }] },
        { key: 'c', title: 'C', description: '', evidenceType: 'output', criterion: '', target: 7, carry: false, requires: [{ kind: 'quest', key: 'b' }, { kind: 'level', key: 'L1' }] },
      ],
    },
  ];
  const skillDraft = (levels: LevelDraft[]): SkillDraft => ({ name: 'X', why: '', tags: '', state: 'active', practice: 'time', unit: '', stall: null, levels });

  it('save as ids, even for quests created in the same save', () => {
    const d = new Device('pc');
    d.do(...diffSkill(null, skillDraft(ladder()), nextId).drafts);
    const [l1, l2] = skillOf(d).levels;
    expect(l2.milestones[0].requires).toEqual([{ kind: 'quest', id: l1.milestones[0].id }]);
    expect(l2.milestones[1].requires).toEqual([
      { kind: 'quest', id: l2.milestones[0].id },
      { kind: 'level', id: l1.id },
    ]);
    // And come back into the editor unchanged.
    const back = draftFromSkill(skillOf(d));
    expect(diffSkill(skillOf(d), back, nextId).drafts).toEqual([]);
    back.levels[1].milestones[1].requires = [];
    expect(diffSkill(skillOf(d), back, nextId).drafts).toEqual([{ type: 'milestone.set', p: { milestoneId: l2.milestones[1].id, field: 'requires', value: [] } }]);
  });

  it('are flagged and dropped when a move leaves them pointing down the ladder', () => {
    const levels = ladder().reverse();
    expect(brokenRequirements(levels)).toBe(2);
    const cleaned = withoutBrokenRequirements(levels);
    expect(cleaned[0].milestones[1].requires).toEqual([{ kind: 'quest', key: 'b' }]);
    expect(cleaned[0].milestones[0].requires).toEqual([]);
    expect(brokenRequirements(cleaned)).toBe(0);
  });

  it('can chain every level to the one before in one go', () => {
    const levels = requirePreviousLevels(ladder());
    expect(levels[0].milestones[0].requires).toEqual([]);
    expect(levels[1].milestones[0].requires).toEqual([{ kind: 'quest', key: 'a' }, { kind: 'level', key: 'L1' }]);
    // Already there: not added twice.
    expect(levels[1].milestones[1].requires).toEqual([{ kind: 'quest', key: 'b' }, { kind: 'level', key: 'L1' }]);
  });

  it('travel through templates by position and come back as fresh keys', () => {
    const body = bodyFromLevels(ladder(), 'time', '');
    expect(body.levels[1].quests[1].requires).toEqual([
      { kind: 'quest', level: 1, quest: 0 },
      { kind: 'level', level: 0 },
    ]);
    expect(parseTemplateBody(JSON.parse(JSON.stringify(body)))).toEqual(body);
    const again = templateLadder(body, nextId);
    expect(again[1].milestones[1].requires).toEqual([
      { kind: 'quest', key: again[1].milestones[0].key },
      { kind: 'level', key: again[0].key },
    ]);
    expect(bodyFromLevels(again, 'time', '')).toEqual(body);
  });

  it('in a template file only count when they point up the ladder; old templates have none', () => {
    const parsed = parseTemplateBody({
      practice: 'time',
      unit: '',
      levels: [
        { name: 'One', description: '', quests: [{ title: 'A', evidenceType: 'output', criterion: '', target: 7, requires: [{ kind: 'level', level: 0 }, { kind: 'quest', level: 0, quest: 0 }] }] },
        { name: 'Two', description: '', quests: [{ title: 'B', evidenceType: 'output', criterion: '', target: 7, requires: [{ kind: 'quest', level: 0, quest: 3 }, { kind: 'level', level: 0 }] }] },
      ],
    });
    expect(parsed!.levels[0].quests[0].requires).toEqual([]);
    expect(parsed!.levels[1].quests[0].requires).toEqual([{ kind: 'level', level: 0 }]);
  });

  it('are kept when an older skill is saved as a template', () => {
    const d = new Device('pc');
    seedSpanish(d);
    expect(bodyFromSkill(skillOf(d)).levels[1].quests[0].requires).toEqual([{ kind: 'level', level: 0 }]);
  });
});
