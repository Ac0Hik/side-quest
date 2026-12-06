import { describe, expect, it } from 'vitest';
import { diffSkill, draftFromSkill, questsClearedBy } from '../src/core/actions';
import { findMilestone, historyEntries, idleDays, isStalled, practiceTotal, progress, weeklyReview } from '../src/core/selectors';
import type { EventDraft } from '../src/core/types';
import { DAY, Device, nextId, seedSpanish, T0 } from './helpers';

const quest = (d: Device, id: string) => findMilestone(d.state, id)!.milestone;
const count = (milestoneId: string, amount = 1, extra: { at?: number } = {}): EventDraft => ({
  type: 'milestone.count',
  p: { milestoneId, amount, note: '', ...extra },
});
const edit = (evidenceId: string, changes: Record<string, unknown>): EventDraft =>
  ({ type: 'evidence.edit', p: { evidenceId, ...changes } }) as EventDraft;
const del = (evidenceId: string): EventDraft => ({ type: 'evidence.delete', p: { evidenceId } });
const setQuest = (milestoneId: string, field: string, value: unknown): EventDraft =>
  ({ type: 'milestone.set', p: { milestoneId, field, value } }) as EventDraft;

/** Movies: L1 "Watch 3" (from 0), a rating quest, then L2 "Watch 6" that continues. */
function seedMovies(d: Device, carry = true) {
  const ids = { skill: 'mv', l1: 'mv-1', l2: 'mv-2', three: 'q3', taste: 'qt', six: 'q6' };
  d.do(
    { type: 'skill.create', p: { skillId: ids.skill, name: 'Movies', why: '', tags: [], state: 'active', practice: 'count', unit: 'movies' } },
    { type: 'level.create', p: { levelId: ids.l1, skillId: ids.skill, name: 'Casual', description: '', order: 0 } },
    { type: 'level.create', p: { levelId: ids.l2, skillId: ids.skill, name: 'Buff', description: '', order: 1 } },
    { type: 'milestone.create', p: { milestoneId: ids.three, levelId: ids.l1, title: 'Watch 3 movies', evidenceType: 'count', criterion: '', target: 3, order: 0 } },
    { type: 'milestone.create', p: { milestoneId: ids.taste, levelId: ids.l1, title: 'Know my taste', evidenceType: 'rating', criterion: '', target: 7, order: 1 } },
    { type: 'milestone.create', p: { milestoneId: ids.six, levelId: ids.l2, title: 'Watch 6 movies', evidenceType: 'count', criterion: '', target: 6, order: 0, carry } },
  );
  return ids;
}

describe('fixing mistakes', () => {
  it('deleting a count log that cleared the quest reopens it and drops the level', () => {
    const d = new Device('pc');
    const ids = seedMovies(d, false);
    d.do(count(ids.three, 2));
    const [mistake] = d.do(count(ids.three, 1));
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.taste, rating: 8, target: 7 } });
    expect(progress(d.state.skills[0]).level?.name).toBe('Buff');

    d.do(del(mistake.id));
    expect(quest(d, ids.three)).toMatchObject({ logged: 2, done: false });
    expect(quest(d, ids.three).evidence).toHaveLength(1);
    expect(progress(d.state.skills[0]).level?.name).toBe('Casual');
  });

  it('editing an amount down reopens; editing it back up clears again', () => {
    const d = new Device('pc');
    const ids = seedMovies(d, false);
    const [e] = d.do(count(ids.three, 3));
    d.do(edit(e.id, { amount: 2 }));
    expect(quest(d, ids.three).done).toBe(false);
    d.do(edit(e.id, { amount: 5 }));
    expect(quest(d, ids.three)).toMatchObject({ logged: 5, done: true });
  });

  it('a rating fixed below target reopens, unless another rating since the last reopen still clears it', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    const [high] = d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 8, target: 7 } });
    d.do(edit(high.id, { rating: 5 }));
    expect(quest(d, ids.m1).done).toBe(false);
    expect(quest(d, ids.m1).evidence[0]).toMatchObject({ rating: 5, cleared: false });

    // Fixing it back up counts as meeting the bar again.
    d.do(edit(high.id, { rating: 9 }));
    expect(quest(d, ids.m1).done).toBe(true);

    // A clearing rating from before a reopen does not keep it cleared.
    d.do({ type: 'milestone.reopen', p: { milestoneId: ids.m1 } });
    const [again] = d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 7, target: 7 } });
    expect(quest(d, ids.m1).done).toBe(true);
    d.do(del(again.id));
    expect(quest(d, ids.m1).done).toBe(false);
  });

  it('deleting the proof of an output quest reopens it', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    const [proof] = d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: 'https://x.test', note: '' } });
    d.do(edit(proof.id, { note: 'Recorded on my phone' }));
    expect(quest(d, ids.m2)).toMatchObject({ done: true });
    expect(quest(d, ids.m2).evidence[0].note).toBe('Recorded on my phone');
    d.do(del(proof.id));
    expect(quest(d, ids.m2).done).toBe(false);
  });

  it('a fix is judged against the bar the quest cleared at, not a target raised later', () => {
    const d = new Device('pc');
    const ids = seedMovies(d, false);
    const [e] = d.do(count(ids.three, 3));
    d.do(setQuest(ids.three, 'target', 10));
    d.do(edit(e.id, { amount: 4 }));
    expect(quest(d, ids.three)).toMatchObject({ logged: 4, target: 10, done: true });
    d.do(edit(e.id, { amount: 2 }));
    expect(quest(d, ids.three).done).toBe(false);
  });

  it('invalid corrections change nothing', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    const [rating] = d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 8, target: 7 } });
    const [proof] = d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: 'Done' } });
    d.do(
      edit(rating.id, { rating: 11 }),
      edit(rating.id, { amount: 3 }),
      edit(rating.id, { rating: 2, at: d.now + DAY }),
      edit(proof.id, { note: '' }),
      edit('nope', { rating: 1 }),
    );
    expect(quest(d, ids.m1).evidence[0].rating).toBe(8);
    expect(quest(d, ids.m2).evidence[0].note).toBe('Done');
    expect(quest(d, ids.m1).done && quest(d, ids.m2).done).toBe(true);
  });

  it('practice logs can be corrected and deleted', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'session.log', p: { sessionId: 's1', skillId: ids.skill, minutes: 300, note: 'typo' } });
    d.do({ type: 'session.edit', p: { sessionId: 's1', minutes: 30, note: 'Podcast' } });
    // Amount only applies to counted sessions.
    d.do({ type: 'session.edit', p: { sessionId: 's1', amount: 4 } });
    expect(d.state.skills[0].sessions[0]).toMatchObject({ minutes: 30, amount: null, note: 'Podcast' });
    d.do({ type: 'session.delete', p: { sessionId: 's1' } });
    expect(practiceTotal(d.state.skills[0])).toBe(0);
  });
});

describe('logging past dates', () => {
  it('a backdated log is placed on its day; a future date is ignored', () => {
    const d = new Device('pc');
    const ids = seedMovies(d, false);
    d.now = T0 + 20 * DAY;
    d.do(count(ids.three, 1, { at: T0 + 10 * DAY }), count(ids.three, 1, { at: T0 + 99 * DAY }));
    const [past, future] = quest(d, ids.three).evidence;
    expect(past.ts).toBe(T0 + 10 * DAY);
    expect(future.ts).toBeGreaterThanOrEqual(T0 + 20 * DAY);
    expect(future.ts).toBeLessThan(T0 + 21 * DAY);
    // Ten days ago is outside this week's review.
    expect(weeklyReview(d.state, d.now).logs).toBe(1);
  });

  it('the stall clock and practice history use the date a log happened', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.now = T0 + 30 * DAY;
    d.do(
      { type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 3, target: 7, at: T0 + 25 * DAY } },
      { type: 'session.log', p: { sessionId: 's1', skillId: ids.skill, minutes: 20, note: '', at: T0 + 2 * DAY } },
    );
    const skill = d.state.skills[0];
    expect(idleDays(skill, T0 + 30 * DAY)).toBe(5);
    expect(historyEntries(skill).map((h) => h.kind)).toEqual(['practice', 'quest']);
  });

  it('a log can be moved to another day', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.now = T0 + 9 * DAY;
    const [e] = d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 3, target: 7 } });
    d.do(edit(e.id, { at: T0 + 4 * DAY }));
    expect(quest(d, ids.m1).evidence[0].ts).toBe(T0 + 4 * DAY);
  });
});

describe('count quests that continue from the previous one', () => {
  it('start from the previous count quest total, across levels and past other quest types', () => {
    const d = new Device('pc');
    const ids = seedMovies(d);
    d.do(count(ids.three, 3));
    expect(quest(d, ids.six)).toMatchObject({ own: 0, logged: 3, done: false });
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.taste, rating: 8, target: 7 } });
    d.do(count(ids.six, 3));
    expect(quest(d, ids.six)).toMatchObject({ own: 3, logged: 6, done: true });
    expect(progress(d.state.skills[0]).complete).toBe(true);
  });

  it('start-from-0 quests ignore what came before; overflow carries over', () => {
    const d = new Device('pc');
    const fresh = seedMovies(d, false);
    d.do(count(fresh.three, 4));
    expect(quest(d, fresh.six).logged).toBe(0);

    const e = new Device('phone');
    const ids = seedMovies(e);
    e.do(count(ids.three, 4));
    expect(quest(e, ids.six).logged).toBe(4);
  });

  it('enough overflow clears the next quest too', () => {
    const d = new Device('pc');
    const ids = seedMovies(d);
    d.do(count(ids.three, 7));
    expect(quest(d, ids.six).done).toBe(true);
  });

  it('a fix on the earlier quest reopens the later one if it falls short', () => {
    const d = new Device('pc');
    const ids = seedMovies(d);
    const [first] = d.do(count(ids.three, 3));
    d.do(count(ids.six, 3));
    expect(quest(d, ids.six).done).toBe(true);
    d.do(edit(first.id, { amount: 2 }));
    expect(quest(d, ids.six)).toMatchObject({ logged: 5, done: false });
  });

  it('a move that lowers the starting point keeps it cleared; one that raises it can clear it', () => {
    const d = new Device('pc');
    const ids = seedMovies(d);
    d.do(count(ids.three, 3), count(ids.six, 3));
    // Turning carry off drops it to 3/6, but that is a goal change, not a mistake.
    d.do(setQuest(ids.six, 'carry', false));
    expect(quest(d, ids.six)).toMatchObject({ logged: 3, done: true });

    const e = new Device('phone');
    const more = seedMovies(e, false);
    e.do(count(more.three, 3), count(more.six, 3));
    expect(quest(e, more.six).done).toBe(false);
    e.do(setQuest(more.six, 'carry', true));
    expect(quest(e, more.six)).toMatchObject({ logged: 6, done: true });
  });

  it('a reopened quest at its target stays open until something changes', () => {
    const d = new Device('pc');
    const ids = seedMovies(d, false);
    d.do(count(ids.three, 3), { type: 'milestone.reopen', p: { milestoneId: ids.three } });
    d.do(setQuest(ids.three, 'title', 'Watch three movies'), setQuest(ids.taste, 'order', 5));
    expect(quest(d, ids.three)).toMatchObject({ logged: 3, done: false });
    d.do(count(ids.three));
    expect(quest(d, ids.three).done).toBe(true);
  });

  it('the editor saves carry and warns when it would clear a quest', () => {
    const d = new Device('pc');
    const ids = seedMovies(d, false);
    d.do(count(ids.three, 3), count(ids.six, 3));
    const draft = draftFromSkill(d.state.skills[0]);
    expect(questsClearedBy(d.state.skills[0], draft)).toBe(0);
    draft.levels[1].milestones[0].carry = true;
    expect(questsClearedBy(d.state.skills[0], draft)).toBe(1);
    d.do(...diffSkill(d.state.skills[0], draft, nextId).drafts);
    expect(quest(d, ids.six)).toMatchObject({ carry: true, done: true });
  });
});

describe('stall setting per skill', () => {
  it('uses the global setting by default, a custom number of days, or never', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    const at = T0 + 20 * DAY;
    expect(isStalled(d.state.skills[0], 14, at)).toBe(true);

    d.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'stall', value: 60 } });
    expect(isStalled(d.state.skills[0], 14, at)).toBe(false);
    expect(isStalled(d.state.skills[0], 14, T0 + 61 * DAY)).toBe(true);

    d.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'stall', value: 0 } });
    expect(isStalled(d.state.skills[0], 14, T0 + 900 * DAY)).toBe(false);

    d.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'stall', value: null } });
    expect(d.state.skills[0].stall).toBeNull();
    expect(isStalled(d.state.skills[0], 14, at)).toBe(true);
  });

  it('the editor sends the stall setting only when it changes', () => {
    const d = new Device('pc');
    seedSpanish(d);
    const draft = draftFromSkill(d.state.skills[0]);
    expect(diffSkill(d.state.skills[0], draft, nextId).drafts).toEqual([]);
    draft.stall = 45;
    expect(diffSkill(d.state.skills[0], draft, nextId).drafts).toEqual([
      { type: 'skill.set', p: { skillId: 'sk-es', field: 'stall', value: 45 } },
    ]);
  });
});
