import { describe, expect, it } from 'vitest';
import { diffSkill, draftFromSkill, questsClearedBy, validateDraft } from '../src/core/actions';
import { buildSyncFile, missingFrom, parseSyncFile } from '../src/core/log';
import { replay } from '../src/core/reducer';
import { findMilestone, practiceTotal, progress, weeklyReview } from '../src/core/selectors';
import type { AppEvent } from '../src/core/types';
import { DAY, Device, nextId, seedSpanish, T0 } from './helpers';

/** Basketball: one level with a count quest "Play 10 games" and an output quest. */
function seedBasketball(d: Device, practice: 'time' | 'count' = 'time') {
  const ids = { skill: 'sk-bb', l1: 'bb-1', l2: 'bb-2', games: 'q-games', video: 'q-video', next: 'q-next' };
  d.do(
    { type: 'skill.create', p: { skillId: ids.skill, name: 'Basketball', why: '', tags: [], state: 'active', practice, unit: practice === 'count' ? 'games' : '' } },
    { type: 'level.create', p: { levelId: ids.l1, skillId: ids.skill, name: 'Rookie', description: '', order: 0 } },
    { type: 'level.create', p: { levelId: ids.l2, skillId: ids.skill, name: 'Starter', description: '', order: 1 } },
    { type: 'milestone.create', p: { milestoneId: ids.games, levelId: ids.l1, title: 'Play 10 games', evidenceType: 'count', criterion: '', target: 10, order: 0 } },
    { type: 'milestone.create', p: { milestoneId: ids.video, levelId: ids.l1, title: 'Film a game', evidenceType: 'output', criterion: '', target: 7, order: 1 } },
    { type: 'milestone.create', p: { milestoneId: ids.next, levelId: ids.l2, title: 'Score 10 points', evidenceType: 'rating', criterion: '', target: 7, order: 0 } },
  );
  return ids;
}

const quest = (d: Device, id: string) => findMilestone(d.state, id)!.milestone;
const count = (milestoneId: string, amount = 1, extra: { minutes?: number } = {}) =>
  ({ type: 'milestone.count', p: { milestoneId, amount, note: '', ...extra } }) as const;
const setQuest = (milestoneId: string, field: 'evidenceType' | 'target', value: unknown) =>
  ({ type: 'milestone.set', p: { milestoneId, field, value } }) as const;

describe('count quests', () => {
  it('clear once the logged count reaches the target, with any number of logs', () => {
    const d = new Device('pc');
    const ids = seedBasketball(d);
    d.do(count(ids.games), count(ids.games, 3), count(ids.games));
    expect(quest(d, ids.games)).toMatchObject({ logged: 5, done: false });

    d.do(count(ids.games, 4));
    expect(quest(d, ids.games)).toMatchObject({ logged: 9, done: false });
    d.do(count(ids.games, 2));
    const m = quest(d, ids.games);
    expect(m).toMatchObject({ logged: 11, done: true });
    // Only the log that crossed the line is marked as the one that cleared it.
    expect(m.evidence.map((e) => e.cleared)).toEqual([false, false, false, false, true]);
  });

  it('clearing the last count quest in a level levels up', () => {
    const d = new Device('pc');
    const ids = seedBasketball(d);
    d.do({ type: 'milestone.complete', p: { milestoneId: ids.video, link: '', note: 'Filmed it' } });
    d.do(count(ids.games, 10));
    expect(progress(d.state.skills[0]).level?.name).toBe('Starter');
  });

  it('rejects bad amounts and counts as a quest cleared in the weekly review', () => {
    const d = new Device('pc');
    const ids = seedBasketball(d);
    d.do(count(ids.games, 0), count(ids.games, 1.5), count(ids.games, 10));
    expect(quest(d, ids.games).evidence).toHaveLength(1);
    expect(weeklyReview(d.state, d.now).questsCleared).toBe(1);
  });
});

describe('changing a quest type or target', () => {
  it('lowering the target to what is logged clears the quest at once', () => {
    const d = new Device('pc');
    const ids = seedBasketball(d);
    d.do(count(ids.games, 7));
    d.do(setQuest(ids.games, 'target', 8));
    expect(quest(d, ids.games)).toMatchObject({ logged: 7, done: false });
    d.do(setQuest(ids.games, 'target', 5));
    expect(quest(d, ids.games).done).toBe(true);
  });

  it('raising the target never reopens a cleared quest; a manual reopen carries on', () => {
    const d = new Device('pc');
    const ids = seedBasketball(d);
    d.do(count(ids.games, 10));
    d.do(setQuest(ids.games, 'target', 15));
    expect(quest(d, ids.games)).toMatchObject({ logged: 10, target: 15, done: true });

    d.do({ type: 'milestone.reopen', p: { milestoneId: ids.games } });
    expect(quest(d, ids.games)).toMatchObject({ logged: 10, done: false });
    d.do(count(ids.games, 4));
    expect(quest(d, ids.games).done).toBe(false);
    d.do(count(ids.games));
    expect(quest(d, ids.games)).toMatchObject({ logged: 15, done: true });
  });

  it('raising the target on an open quest just moves the goal', () => {
    const d = new Device('pc');
    const ids = seedBasketball(d);
    d.do(count(ids.games, 7), setQuest(ids.games, 'target', 15));
    expect(quest(d, ids.games)).toMatchObject({ logged: 7, target: 15, done: false });
  });

  it('an open quest turned into a count quest counts each earlier log as 1', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    // Two ratings below target: kept as history, quest still open.
    d.do(
      { type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 4, target: 7 } },
      { type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 5, target: 7 } },
    );
    d.do(setQuest(ids.m1, 'evidenceType', 'count'));
    expect(quest(d, ids.m1)).toMatchObject({ logged: 2, done: false });
    d.do(setQuest(ids.m1, 'target', 3));
    expect(quest(d, ids.m1).done).toBe(false);
    d.do(count(ids.m1));
    expect(quest(d, ids.m1)).toMatchObject({ logged: 3, done: true });
  });

  it('switching to count with enough earlier logs clears it right away', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 4, target: 7 } });
    d.do(setQuest(ids.m1, 'target', 1), setQuest(ids.m1, 'evidenceType', 'count'));
    expect(quest(d, ids.m1).done).toBe(true);
  });

  it('a cleared quest stays cleared when its type changes', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: 'Done' } });
    d.do(setQuest(ids.m2, 'evidenceType', 'count'), setQuest(ids.m2, 'target', 20));
    expect(quest(d, ids.m2)).toMatchObject({ logged: 1, done: true });
    d.do(setQuest(ids.m2, 'evidenceType', 'rating'), setQuest(ids.m2, 'target', 7));
    expect(quest(d, ids.m2).done).toBe(true);
    expect(quest(d, ids.m2).evidence).toHaveLength(1);
  });
});

describe('practice in time or count', () => {
  it('a time skill adds session minutes and optional quest-log minutes', () => {
    const d = new Device('pc');
    const ids = seedBasketball(d);
    d.do(
      { type: 'session.log', p: { sessionId: 's1', skillId: ids.skill, minutes: 30, note: '' } },
      count(ids.games, 1, { minutes: 40 }),
      count(ids.games), // no time given: adds nothing
      { type: 'milestone.complete', p: { milestoneId: ids.video, link: '', note: 'Filmed', minutes: 20 } },
    );
    expect(practiceTotal(d.state.skills[0])).toBe(90);
  });

  it('a count skill adds count amounts, and +1 for every other log', () => {
    const d = new Device('pc');
    const ids = seedBasketball(d, 'count');
    d.do(
      { type: 'session.count', p: { sessionId: 's1', skillId: ids.skill, amount: 2, note: 'Pickup' } },
      count(ids.games, 3), // official games: count for the quest and the total
      { type: 'milestone.complete', p: { milestoneId: ids.video, link: '', note: 'Filmed' } },
    );
    const skill = d.state.skills[0];
    expect(practiceTotal(skill)).toBe(6);
    // Practice never feeds a quest.
    expect(quest(d, ids.games).logged).toBe(3);
    expect(skill.unit).toBe('games');
  });

  it('time to count counts each timed session as 1, and switching back restores the minutes', () => {
    const d = new Device('pc');
    const ids = seedBasketball(d);
    d.do(
      { type: 'session.log', p: { sessionId: 's1', skillId: ids.skill, minutes: 20, note: '' } },
      { type: 'session.log', p: { sessionId: 's2', skillId: ids.skill, minutes: 50, note: '' } },
    );
    d.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'practice', value: 'count' } }, { type: 'skill.set', p: { skillId: ids.skill, field: 'unit', value: 'games' } });
    expect(practiceTotal(d.state.skills[0])).toBe(2);

    d.do({ type: 'session.count', p: { sessionId: 's3', skillId: ids.skill, amount: 3, note: '' } });
    expect(practiceTotal(d.state.skills[0])).toBe(5);

    // Count to time: count logs add no minutes but stay in the history.
    d.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'practice', value: 'time' } });
    expect(practiceTotal(d.state.skills[0])).toBe(70);
    expect(d.state.skills[0].sessions).toHaveLength(3);
  });

  it('the weekly review lists practice per skill in its own unit', () => {
    const d = new Device('pc');
    const bb = seedBasketball(d, 'count');
    const es = seedSpanish(d);
    d.do(
      { type: 'session.count', p: { sessionId: 's1', skillId: bb.skill, amount: 4, note: '' } },
      { type: 'session.log', p: { sessionId: 's2', skillId: es.skill, minutes: 45, note: '' } },
    );
    const r = weeklyReview(d.state, d.now);
    expect(r.practice.map((p) => [p.skill.name, p.amount])).toEqual([
      ['Basketball', 4],
      ['Spanish', 45],
    ]);
    expect(weeklyReview(d.state, d.now + 8 * DAY).practice).toEqual([]);
  });
});

describe('editor', () => {
  it('saves practice settings and count targets above 10', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    const draft = draftFromSkill(d.state.skills[0]);
    draft.practice = 'count';
    expect(validateDraft(draft)).toMatch(/Name what practice counts/);
    draft.unit = ' pages ';
    draft.levels[0].milestones[0] = { ...draft.levels[0].milestones[0], evidenceType: 'count', target: 300 };
    expect(validateDraft(draft)).toBeNull();
    d.do(...diffSkill(d.state.skills[0], draft, nextId).drafts);
    expect(d.state.skills[0]).toMatchObject({ practice: 'count', unit: 'pages' });
    expect(quest(d, ids.m1)).toMatchObject({ evidenceType: 'count', target: 300 });

    // A rating target still has to fit 1–10.
    const again = draftFromSkill(d.state.skills[0]);
    again.levels[0].milestones[0] = { ...again.levels[0].milestones[0], evidenceType: 'rating' };
    expect(validateDraft(again)).toMatch(/1–10/);
  });

  it('warns about quests a save would clear', () => {
    const d = new Device('pc');
    const ids = seedBasketball(d);
    d.do(count(ids.games, 7));
    const draft = draftFromSkill(d.state.skills[0]);
    expect(questsClearedBy(d.state.skills[0], draft)).toBe(0);
    draft.levels[0].milestones[0].target = 8;
    expect(questsClearedBy(d.state.skills[0], draft)).toBe(0);
    draft.levels[0].milestones[0].target = 7;
    expect(questsClearedBy(d.state.skills[0], draft)).toBe(1);
  });
});

describe('existing data and older app versions', () => {
  it('a log written before this change reads as time-based, with nothing cleared differently', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do(
      { type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 8, target: 7 } },
      { type: 'session.log', p: { sessionId: 's1', skillId: ids.skill, minutes: 25, note: '' } },
    );
    const skill = d.state.skills[0];
    expect(skill).toMatchObject({ practice: 'time', unit: '' });
    expect(skill.sessions[0]).toMatchObject({ minutes: 25, amount: null });
    expect(practiceTotal(skill)).toBe(25);
    expect(quest(d, ids.m1)).toMatchObject({ done: true, logged: 1 });
    expect(quest(d, ids.m1).evidence[0]).not.toHaveProperty('minutes');
  });

  it('events this version does not know survive export, import and merge untouched', () => {
    const d = new Device('pc');
    seedSpanish(d);
    const future = { ...d.events[0], id: 'future-1', seq: 99, type: 'skill.someday', p: { anything: true } } as unknown as AppEvent;
    const events = [...d.events, future];
    const parsed = parseSyncFile(JSON.stringify(buildSyncFile(events, 'pc', T0)));
    expect(parsed.events.find((e) => e.id === 'future-1')).toEqual(future);
    expect(missingFrom(d.events, parsed.events).map((e) => e.id)).toEqual(['future-1']);
    expect(replay(events)).toEqual(replay(d.events));
  });
});
