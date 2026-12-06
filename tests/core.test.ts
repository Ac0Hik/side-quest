import { describe, expect, it } from 'vitest';
import { releaseLabel } from '../src/core/format';
import { replay } from '../src/core/reducer';
import { findMilestone, idleDays, isStalled, progress, weeklyReview } from '../src/core/selectors';
import { DAY, Device, seedSpanish, shuffled, T0 } from './helpers';

describe('levels and milestones', () => {
  it('starts on level 1 with the first milestone as the next quest', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    const p = progress(d.state.skills[0]);
    expect(p.li).toBe(0);
    expect(p.total).toBe(2);
    expect(p.done).toBe(0);
    expect(p.next?.id).toBe(ids.m1);
  });

  it('a rating below target is kept as history but does not clear the quest', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 6, target: 7 } });
    const m = findMilestone(d.state, ids.m1)!.milestone;
    expect(m.done).toBe(false);
    expect(m.evidence).toHaveLength(1);
    expect(m.evidence[0].rating).toBe(6);
  });

  it('a rating at target clears it; reaching a level needs every milestone', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 7, target: 7 } });
    expect(findMilestone(d.state, ids.m1)!.milestone.done).toBe(true);
    expect(progress(d.state.skills[0]).li).toBe(0);

    d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: 'https://example.com/video', note: '' } });
    const p = progress(d.state.skills[0]);
    expect(p.li).toBe(1);
    expect(p.level?.name).toBe('Conversational');
    expect(p.next?.id).toBe(ids.m3);
  });

  it('clearing everything completes the ladder', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do(
      { type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 9, target: 7 } },
      { type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: 'Did it' } },
      { type: 'milestone.rate', p: { milestoneId: ids.m3, rating: 8, target: 7 } },
    );
    const p = progress(d.state.skills[0]);
    expect(p.complete).toBe(true);
    expect(p.li).toBe(2);
  });

  it('output evidence needs a link or a note', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '  ', note: '' } });
    expect(findMilestone(d.state, ids.m2)!.milestone.done).toBe(false);
  });

  it('reopen undoes a clear but keeps the history', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 9, target: 7 } });
    d.do({ type: 'milestone.reopen', p: { milestoneId: ids.m1 } });
    let m = findMilestone(d.state, ids.m1)!.milestone;
    expect(m.done).toBe(false);
    expect(m.evidence).toHaveLength(1);
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 8, target: 7 } });
    m = findMilestone(d.state, ids.m1)!.milestone;
    expect(m.done).toBe(true);
    expect(m.evidence).toHaveLength(2);
  });

  it('a skill with no quests is empty, not complete', () => {
    const d = new Device('pc');
    d.do({ type: 'skill.create', p: { skillId: 's', name: 'Chess', why: '', tags: [], state: 'wishlist' } });
    const p = progress(d.state.skills[0]);
    expect(p.empty).toBe(true);
    expect(p.complete).toBe(false);
  });

  it('ignores malformed events instead of crashing', () => {
    const d = new Device('pc');
    seedSpanish(d);
    d.do(
      { type: 'skill.set', p: { skillId: 'sk-es', field: 'name', value: 42 } },
      { type: 'skill.set', p: { skillId: 'sk-es', field: 'state', value: 'flying' } },
      { type: 'milestone.rate', p: { milestoneId: 'm-1', rating: 99, target: 7 } },
      { type: 'milestone.rate', p: { milestoneId: 'nope', rating: 5, target: 7 } },
      { type: 'setting.set', p: { key: 'activeCap', value: 0 } },
      { type: 'made.up', p: {} } as never,
    );
    const s = d.state;
    expect(s.skills[0].name).toBe('Spanish');
    expect(s.skills[0].state).toBe('active');
    expect(findMilestone(s, 'm-1')!.milestone.evidence).toHaveLength(0);
    expect(s.settings.activeCap).toBe(3);
  });

  it('replay does not depend on the order events arrive in', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 5, target: 7 } });
    d.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Español' } });
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 8, target: 7 } });
    d.do({ type: 'milestone.delete', p: { milestoneId: ids.m2 } });
    const expected = d.state;
    for (let seed = 1; seed <= 20; seed++) expect(replay(shuffled(d.events, seed))).toEqual(expected);
  });
});

describe('focus mechanics', () => {
  it('flags an active skill after N days without milestone progress', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 5, target: 7 } });
    const skill = d.state.skills[0];
    expect(isStalled(skill, 14, T0 + 13 * DAY)).toBe(false);
    expect(isStalled(skill, 14, T0 + 15 * DAY)).toBe(true);
    expect(idleDays(skill, T0 + 15 * DAY)).toBe(14);
  });

  it('sessions are context only and never reset the stall clock', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.now = T0 + 10 * DAY;
    d.do({ type: 'session.log', p: { sessionId: 'se-1', skillId: ids.skill, minutes: 30, note: '' } });
    expect(d.state.skills[0].sessions).toHaveLength(1);
    expect(isStalled(d.state.skills[0], 14, T0 + 15 * DAY)).toBe(true);
    expect(progress(d.state.skills[0]).done).toBe(0);
  });

  it('a freshly resumed skill is not stalled, and paused skills never are', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.now = T0 + 20 * DAY;
    d.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'state', value: 'paused' } });
    expect(isStalled(d.state.skills[0], 14, T0 + 40 * DAY)).toBe(false);
    d.now = T0 + 40 * DAY;
    d.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'state', value: 'active' } });
    expect(isStalled(d.state.skills[0], 14, T0 + 41 * DAY)).toBe(false);
    expect(isStalled(d.state.skills[0], 14, T0 + 55 * DAY)).toBe(true);
  });

  it('weekly review counts the last 7 days and asks about stalled skills once', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'skill.create', p: { skillId: 'gt', name: 'Guitar', why: '', tags: [], state: 'active' } });
    d.now = T0 + 18 * DAY;
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 5, target: 7 } });
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 8, target: 7 } });
    const now = T0 + 20 * DAY;

    let r = weeklyReview(d.state, now);
    expect(r.logs).toBe(2);
    expect(r.questsCleared).toBe(1);
    expect(r.needsDecision.map((s) => s.name)).toEqual(['Guitar']);
    expect(r.quiet).toEqual([]);

    d.now = now;
    d.do({ type: 'skill.keep', p: { skillId: 'gt' } });
    r = weeklyReview(d.state, now + 1000);
    expect(r.needsDecision).toEqual([]);
    expect(r.quiet.map((s) => s.name)).toEqual(['Guitar']);
    // Asked again once the "keep" is more than a week old.
    expect(weeklyReview(d.state, now + 8 * DAY).needsDecision.map((s) => s.name)).toContain('Guitar');
  });

  it('settings come from events, with defaults', () => {
    const d = new Device('pc');
    expect(d.state.settings).toEqual({ activeCap: 3, stallDays: 14 });
    d.do({ type: 'setting.set', p: { key: 'activeCap', value: 2 } }, { type: 'setting.set', p: { key: 'stallDays', value: 21 } });
    expect(d.state.settings).toEqual({ activeCap: 2, stallDays: 21 });
  });
});

describe('release label', () => {
  it('shows the version, commit and local build date and time', () => {
    const ts = new Date(2026, 11, 6, 20, 5).getTime();
    expect(releaseLabel('1.0.0', 'd64d400', ts)).toBe('v1.0.0 · d64d400 · DEC 6 2026 · 20:05');
    expect(__APP_VERSION__).toMatch(/^\d+\.\d+\.\d+$/);
    expect(__BUILD_SHA__).toMatch(/^([0-9a-f]{7}|dev)$/);
    expect(typeof __BUILD_TIME__).toBe('number');
  });
});
