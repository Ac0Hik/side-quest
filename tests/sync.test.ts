// One test per row of the spec's sync table, plus the worked example.

import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/reducer';
import { findMilestone } from '../src/core/selectors';
import type { DeleteConflict, FieldConflict } from '../src/core/types';
import { Device, seedSpanish, shuffled, sync } from './helpers';

/** PC seeds Spanish, then both devices sync so they start equal. */
function pair() {
  const pc = new Device('pc');
  const phone = new Device('phone');
  const ids = seedSpanish(pc);
  sync(pc, phone);
  return { pc, phone, ids };
}

describe('sync', () => {
  it('worked example: progress logged on both devices merges with nothing to choose', () => {
    const { pc, phone, ids } = pair();
    pc.do({ type: 'skill.create', p: { skillId: 'gt', name: 'Guitar', why: '', tags: [], state: 'active' } });
    pc.do({ type: 'level.create', p: { levelId: 'gl', skillId: 'gt', name: 'Beginner', description: '', order: 0 } });
    pc.do({ type: 'milestone.create', p: { milestoneId: 'gm', levelId: 'gl', title: 'Play a song', evidenceType: 'output', criterion: '', target: 7, order: 0 } });
    sync(pc, phone);

    phone.do({ type: 'milestone.rate', p: { milestoneId: ids.m3, rating: 6, target: 7 } });
    pc.do({ type: 'milestone.complete', p: { milestoneId: 'gm', link: 'https://example.com/x', note: '' } });
    sync(pc, phone);

    expect(pc.events).toHaveLength(phone.events.length);
    expect(pc.state).toEqual(phone.state);
    expect(pc.state.conflicts).toEqual([]);
    expect(findMilestone(pc.state, ids.m3)!.milestone.evidence.map((e) => e.rating)).toEqual([6]);
    expect(findMilestone(pc.state, 'gm')!.milestone.done).toBe(true);
  });

  it('edits to different fields of the same skill merge without a prompt', () => {
    const { pc, phone, ids } = pair();
    phone.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Español' } });
    pc.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'tags', value: ['language', 'travel'] } });
    sync(pc, phone);

    expect(pc.state.conflicts).toEqual([]);
    expect(pc.state.skills[0].name).toBe('Español');
    expect(pc.state.skills[0].tags).toEqual(['language', 'travel']);
    expect(phone.state).toEqual(pc.state);
  });

  it('the same field edited on both is a conflict: both versions offered, pick one', () => {
    const { pc, phone, ids } = pair();
    phone.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Español' } });
    pc.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Castellano' } });
    sync(pc, phone);

    expect(pc.state).toEqual(phone.state);
    expect(pc.state.conflicts).toHaveLength(1);
    const c = pc.state.conflicts[0] as FieldConflict;
    expect(c.kind).toBe('field');
    expect(c.field).toBe('name');
    expect(c.options.map((o) => o.value).sort()).toEqual(['Castellano', 'Español']);
    expect(c.options.map((o) => o.device).sort()).toEqual(['pc', 'phone']);

    // Resolving is one more event; it reaches the other device like any other.
    phone.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Español' } });
    expect(phone.state.conflicts).toEqual([]);
    sync(pc, phone);
    expect(pc.state.conflicts).toEqual([]);
    expect(pc.state.skills[0].name).toBe('Español');
  });

  it('the same edit made on both devices is not a conflict', () => {
    const { pc, phone, ids } = pair();
    phone.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Español' } });
    pc.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Español' } });
    sync(pc, phone);
    expect(pc.state.conflicts).toEqual([]);
  });

  it('an edit made after seeing the other side is not a conflict', () => {
    const { pc, phone, ids } = pair();
    phone.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Español' } });
    sync(pc, phone);
    pc.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Castellano' } });
    sync(pc, phone);
    expect(phone.state.conflicts).toEqual([]);
    expect(phone.state.skills[0].name).toBe('Castellano');
  });

  it('completed on one device, deleted on the other: conflict, and "keep" restores quest and evidence', () => {
    const { pc, phone, ids } = pair();
    phone.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: 'https://example.com/v', note: '' } });
    pc.do({ type: 'milestone.delete', p: { milestoneId: ids.m2 } });
    sync(pc, phone);

    expect(pc.state).toEqual(phone.state);
    expect(findMilestone(pc.state, ids.m2)).toBeUndefined();
    expect(pc.state.conflicts).toHaveLength(1);
    const c = pc.state.conflicts[0] as DeleteConflict;
    expect(c.kind).toBe('delete');
    expect(c.entity).toBe('milestone');
    expect(c.deletedOn).toBe('pc');
    expect(c.evidence).toHaveLength(1);

    pc.do({ type: 'milestone.restore', p: { milestoneId: ids.m2 } });
    sync(pc, phone);
    expect(phone.state.conflicts).toEqual([]);
    const m = findMilestone(phone.state, ids.m2)!.milestone;
    expect(m.done).toBe(true);
    expect(m.evidence[0].link).toBe('https://example.com/v');
  });

  it('completed on one device, deleted on the other: "confirm delete" settles it too', () => {
    const { pc, phone, ids } = pair();
    phone.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: 'done' } });
    pc.do({ type: 'milestone.delete', p: { milestoneId: ids.m2 } });
    sync(pc, phone);
    expect(phone.state.conflicts).toHaveLength(1);

    phone.do({ type: 'milestone.delete', p: { milestoneId: ids.m2 } });
    sync(pc, phone);
    expect(pc.state.conflicts).toEqual([]);
    expect(findMilestone(pc.state, ids.m2)).toBeUndefined();
  });

  it('progress logged under a level or skill deleted elsewhere is caught as well', () => {
    const { pc, phone, ids } = pair();
    phone.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 8, target: 7 } });
    pc.do({ type: 'skill.delete', p: { skillId: ids.skill } });
    sync(pc, phone);

    expect(pc.state.skills).toEqual([]);
    const c = pc.state.conflicts[0] as DeleteConflict;
    expect(c.entity).toBe('skill');
    pc.do({ type: 'skill.restore', p: { skillId: ids.skill } });
    sync(pc, phone);
    expect(phone.state.conflicts).toEqual([]);
    expect(findMilestone(phone.state, ids.m1)!.milestone.done).toBe(true);
  });

  it('deleting something whose progress you had already seen is not a conflict', () => {
    const { pc, phone, ids } = pair();
    phone.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: 'done' } });
    sync(pc, phone);
    pc.do({ type: 'milestone.delete', p: { milestoneId: ids.m2 } });
    sync(pc, phone);
    expect(phone.state.conflicts).toEqual([]);
  });

  it('rated on both: both ratings kept as history, the latest counts as current', () => {
    const { pc, phone, ids } = pair();
    phone.now = pc.now + 60_000;
    pc.do({ type: 'milestone.rate', p: { milestoneId: ids.m3, rating: 4, target: 7 } });
    phone.do({ type: 'milestone.rate', p: { milestoneId: ids.m3, rating: 6, target: 7 } });
    sync(pc, phone);

    expect(pc.state).toEqual(phone.state);
    expect(pc.state.conflicts).toEqual([]);
    const m = findMilestone(pc.state, ids.m3)!.milestone;
    expect(m.evidence.map((e) => e.rating)).toEqual([4, 6]);
    expect(m.evidence[m.evidence.length - 1].rating).toBe(6);
    expect(m.done).toBe(false);
  });

  it('importing the same events twice changes nothing', () => {
    const { pc, phone, ids } = pair();
    phone.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 8, target: 7 } });
    expect(pc.pull(phone)).toBe(1);
    const before = pc.state;
    expect(pc.pull(phone)).toBe(0);
    expect(pc.state).toEqual(before);
  });

  it('both devices converge whatever order the events are stored in', () => {
    const { pc, phone, ids } = pair();
    phone.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Español' } });
    pc.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Castellano' } });
    phone.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 9, target: 7 } });
    pc.do({ type: 'milestone.delete', p: { milestoneId: ids.m1 } });
    pc.do({ type: 'setting.set', p: { key: 'activeCap', value: 2 } });
    phone.do({ type: 'setting.set', p: { key: 'activeCap', value: 5 } });
    sync(pc, phone);

    const expected = pc.state;
    expect(expected.conflicts.map((c) => c.key)).toEqual([
      `delete:milestone:${ids.m1}`,
      'field:setting:activeCap:activeCap',
      `field:skill:${ids.skill}:name`,
    ]);
    expect(phone.state).toEqual(expected);
    for (let seed = 1; seed <= 20; seed++) expect(replay(shuffled(pc.events, seed))).toEqual(expected);
  });

  it('events written after a sync are always ordered after what was received, even with a slow clock', () => {
    const { pc, phone, ids } = pair();
    phone.now = pc.now + 3_600_000; // phone clock runs an hour ahead
    phone.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Español' } });
    sync(pc, phone);
    pc.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Castellano' } });
    sync(pc, phone);
    expect(phone.state.skills[0].name).toBe('Castellano');
    expect(phone.state.conflicts).toEqual([]);
  });
});
