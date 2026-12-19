import { describe, expect, it } from 'vitest';
import { diffSkill, draftFromSkill } from '../src/core/actions';
import { bodyFromSkill, counterProblem, gentleTargets, RANK_SETS, rankLadder, roman, templateLadder } from '../src/core/templates';
import type { TemplateBody } from '../src/core/types';
import { Device, nextId, sync } from './helpers';

const guild = RANK_SETS.find((r) => r.key === 'guild')!;
const letter = RANK_SETS.find((r) => r.key === 'letter')!;

const newSkill = (levels: ReturnType<typeof rankLadder>) =>
  diffSkill(null, { name: 'Books', why: '', tags: '', state: 'active', practice: 'count', unit: 'books', stall: null, levels }, nextId);

describe('gentle-start targets', () => {
  it('grow slowly first and faster later, ending on the goal', () => {
    expect(gentleTargets(100, 10)).toEqual([1, 4, 9, 16, 25, 36, 49, 64, 81, 100]);
    expect(gentleTargets(10, 10)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const [goal, steps] of [
      [500, 14],
      [7, 6],
      [10000, 60],
    ]) {
      const t = gentleTargets(goal, steps);
      expect(t).toHaveLength(steps);
      expect(t[steps - 1]).toBe(goal);
      t.slice(1).forEach((v, i) => expect(v).toBeGreaterThan(t[i]));
      // Gaps never shrink much: later steps are at least as big as early ones.
      expect(t[steps - 1] - t[steps - 2]).toBeGreaterThanOrEqual(t[1] - t[0]);
    }
  });

  it('needs at least one step per rank and a goal no smaller than the steps', () => {
    expect(counterProblem(guild, 100, 12)).toBeNull();
    expect(counterProblem(guild, 100, 5)).toMatch(/at least one per rank/);
    expect(counterProblem(guild, 8, 10)).toMatch(/at least the number of steps/);
    expect(counterProblem(guild, 0, 6)).toMatch(/final goal/);
  });
});

describe('built-in rank sets', () => {
  it('include classic, guild and letter ranks up to SS', () => {
    expect(RANK_SETS.map((r) => r.key)).toEqual(['classic', 'guild', 'letter']);
    expect(guild.levels).toEqual(['Novice', 'Apprentice', 'Journeyman', 'Veteran', 'Master', 'Grandmaster']);
    expect(letter.levels.at(-1)).toBe('Rank SS');
    expect(roman(4)).toBe('IV');
    expect(roman(14)).toBe('XIV');
  });

  it('give ranks only unless count quests are turned on', () => {
    const levels = rankLadder(guild, null, nextId);
    expect(levels.map((l) => l.name)).toEqual(guild.levels);
    expect(levels[0].description).toMatch(/^Just signed the guild roster/);
    expect(rankLadder(letter, null, nextId).at(-1)!.description).toMatch(/^Legend tier/);
    // Every set has one description per level, short enough for the editor field.
    for (const r of RANK_SETS) {
      expect(r.descriptions).toHaveLength(r.levels.length);
      r.descriptions.forEach((d) => expect(d.length).toBeLessThanOrEqual(200));
    }
    expect(levels.every((l) => l.milestones.length === 0)).toBe(true);
  });

  it('spread count quests across ranks with generic titles, each continuing the last', () => {
    const levels = rankLadder(guild, { goal: 100, steps: 10 }, nextId);
    expect(levels.map((l) => l.milestones.length)).toEqual([2, 2, 2, 2, 1, 1]);
    const quests = levels.flatMap((l) => l.milestones);
    expect(quests.map((m) => m.title).slice(0, 3)).toEqual(['Novice I', 'Novice II', 'Apprentice I']);
    expect(quests.at(-1)).toMatchObject({ title: 'Grandmaster I', target: 100, evidenceType: 'count' });
    expect(quests.map((m) => m.carry)).toEqual([false, ...Array(9).fill(true)]);
    expect(rankLadder(letter, { goal: 70, steps: 7 }, nextId)[0].milestones[0].title).toBe('E-Rank I');
  });

  it('make a working skill: progress runs on from quest to quest', () => {
    const d = new Device('pc');
    d.do(...newSkill(rankLadder(guild, { goal: 100, steps: 10 }, nextId)).drafts);
    const [first, second] = d.state.skills[0].levels[0].milestones;
    d.do({ type: 'milestone.count', p: { milestoneId: first.id, amount: 3, note: '' } });
    const [a, b] = d.state.skills[0].levels[0].milestones;
    expect(a).toMatchObject({ logged: 3, done: true });
    expect(b).toMatchObject({ logged: 3, target: 4, done: false });
    expect(second.id).toBe(b.id);
  });
});

describe('my templates', () => {
  const body: TemplateBody = {
    practice: 'count',
    unit: 'moves',
    levels: [{ name: 'Novice', description: 'Basics', quests: [{ title: 'Front lever', description: 'Hold it level', evidenceType: 'output', criterion: '5s hold', target: 7, carry: false, requires: [] }] }],
  };

  it('are created, renamed, rewritten and deleted through events, and sync', () => {
    const pc = new Device('pc');
    const phone = new Device('phone');
    pc.do({ type: 'template.create', p: { templateId: 't1', name: ' Calisthenics ', body } });
    sync(pc, phone);
    expect(phone.state.templates).toEqual([{ id: 't1', name: 'Calisthenics', createdAt: expect.any(Number), ...body }]);

    const bigger = { ...body, levels: [...body.levels, { name: 'Adept', description: '', quests: [] }] };
    phone.do({ type: 'template.set', p: { templateId: 't1', field: 'name', value: 'Street workout' } }, { type: 'template.set', p: { templateId: 't1', field: 'body', value: bigger } });
    sync(pc, phone);
    expect(pc.state.templates[0]).toMatchObject({ name: 'Street workout', levels: [{ name: 'Novice' }, { name: 'Adept' }] });

    pc.do({ type: 'template.delete', p: { templateId: 't1' } });
    expect(pc.state.templates).toEqual([]);
  });

  it('reject a malformed body', () => {
    const d = new Device('pc');
    const bad = { ...body, levels: [{ name: 'X', description: '', quests: [{ title: '', evidenceType: 'output', criterion: '', target: 7 }] }] };
    d.do(
      { type: 'template.create', p: { templateId: 't1', name: 'Bad', body: bad as never } },
      { type: 'template.create', p: { templateId: 't2', name: 'Good', body } },
      { type: 'template.set', p: { templateId: 't2', field: 'body', value: { practice: 'sometimes' } } },
    );
    expect(d.state.templates.map((t) => t.name)).toEqual(['Good']);
    expect(d.state.templates[0].levels).toEqual(body.levels);
  });

  it('copy a skill ladder without its progress, and a skill made from it is independent', () => {
    const d = new Device('pc');
    d.do(...newSkill(rankLadder(guild, { goal: 30, steps: 6 }, nextId)).drafts);
    const src = d.state.skills[0];
    d.do({ type: 'milestone.count', p: { milestoneId: src.levels[0].milestones[0].id, amount: 5, note: '' } });
    const tpl = bodyFromSkill(d.state.skills[0]);
    expect(tpl.levels[0].quests[0]).toEqual({ title: 'Novice I', description: '', evidenceType: 'count', criterion: '', target: 1, carry: false, requires: [] });
    expect(tpl).toMatchObject({ practice: 'count', unit: 'books' });

    d.do({ type: 'template.create', p: { templateId: 't', name: 'Books ladder', body: tpl } });
    const made = diffSkill(null, { name: 'Comics', why: '', tags: '', state: 'active', practice: 'count', unit: 'comics', stall: null, levels: templateLadder(d.state.templates[0], nextId) }, nextId);
    d.do(...made.drafts);
    const copy = d.state.skills.find((s) => s.id === made.skillId)!;
    expect(copy.levels.flatMap((l) => l.milestones.map((m) => [m.title, m.target, m.carry, m.logged]))).toEqual(
      tpl.levels.flatMap((l) => l.quests.map((q) => [q.title, q.target, q.carry, 0])),
    );
  });
});

describe('quest descriptions', () => {
  it('default to empty for older events, and save through the editor diff', () => {
    const d = new Device('pc');
    d.do(...newSkill(rankLadder(guild, { goal: 12, steps: 6 }, nextId)).drafts);
    const skill = d.state.skills[0];
    expect(skill.levels[0].milestones[0].description).toBe('');

    const draft = draftFromSkill(skill);
    draft.levels[0].milestones[0].description = '  Your first steps into the dark.  ';
    const { drafts } = diffSkill(skill, draft, nextId);
    expect(drafts).toEqual([
      { type: 'milestone.set', p: { milestoneId: skill.levels[0].milestones[0].id, field: 'description', value: 'Your first steps into the dark.' } },
    ]);
    d.do(...drafts);
    expect(d.state.skills[0].levels[0].milestones[0].description).toBe('Your first steps into the dark.');
  });

  it('travel with templates, both ways', () => {
    const d = new Device('pc');
    d.do(...newSkill(rankLadder(guild, null, nextId)).drafts);
    const levelId = d.state.skills[0].levels[0].id;
    d.do({ type: 'milestone.create', p: { milestoneId: 'm', levelId, title: 'Front lever', description: 'Hold it level', evidenceType: 'output', criterion: '', target: 7, order: 0 } });
    const body = bodyFromSkill(d.state.skills[0]);
    expect(body.levels[0].quests[0].description).toBe('Hold it level');
    expect(templateLadder(body, nextId)[0].milestones[0].description).toBe('Hold it level');
    // A template written before descriptions existed still loads.
    const old = { practice: 'time', unit: '', levels: [{ name: 'A', description: '', quests: [{ title: 'Q', evidenceType: 'output', criterion: '', target: 7 }] }] };
    d.do({ type: 'template.create', p: { templateId: 'old', name: 'Old', body: old as never } });
    expect(d.state.templates[0].levels[0].quests[0].description).toBe('');
  });
});
