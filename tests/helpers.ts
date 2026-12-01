import { absorb, EMPTY_CLOCK, missingFrom, stamp, type Clock } from '../src/core/log';
import { replay } from '../src/core/reducer';
import type { AppEvent, AppState, EventDraft } from '../src/core/types';

let counter = 0;
export const nextId = (): string => `id-${++counter}`;

export const T0 = Date.UTC(2026, 10, 1, 12);
export const DAY = 24 * 60 * 60 * 1000;

/** A simulated device: its own log and clock, like one browser's IndexedDB. */
export class Device {
  events: AppEvent[] = [];
  clock: Clock = EMPTY_CLOCK;
  now = T0;

  constructor(readonly id: string) {}

  do(...drafts: EventDraft[]): AppEvent[] {
    const out = stamp(drafts, this.id, this.clock, this.now, nextId);
    this.clock = out.clock;
    this.events.push(...out.events);
    this.now += 1000;
    return out.events;
  }

  /** Take in whatever `other` has that this device is missing. */
  pull(other: Device): number {
    const added = missingFrom(this.events, other.events);
    this.events.push(...added);
    this.clock = absorb(this.clock, this.id, added);
    return added.length;
  }

  get state(): AppState {
    return replay(this.events);
  }
}

export function sync(a: Device, b: Device): void {
  a.pull(b);
  b.pull(a);
}

/** Spanish with two levels; returns the ids used. */
export function seedSpanish(d: Device) {
  const ids = { skill: 'sk-es', l1: 'lv-1', l2: 'lv-2', m1: 'm-1', m2: 'm-2', m3: 'm-3' };
  d.do(
    { type: 'skill.create', p: { skillId: ids.skill, name: 'Spanish', why: 'Travel', tags: ['language'], state: 'active' } },
    { type: 'level.create', p: { levelId: ids.l1, skillId: ids.skill, name: 'Beginner', description: '', order: 0 } },
    { type: 'level.create', p: { levelId: ids.l2, skillId: ids.skill, name: 'Conversational', description: '', order: 1 } },
    { type: 'milestone.create', p: { milestoneId: ids.m1, levelId: ids.l1, title: 'Learn 500 core words', evidenceType: 'rating', criterion: 'I know them', target: 7, order: 0 } },
    { type: 'milestone.create', p: { milestoneId: ids.m2, levelId: ids.l1, title: 'Introduce myself on video', evidenceType: 'output', criterion: '', target: 7, order: 1 } },
    { type: 'milestone.create', p: { milestoneId: ids.m3, levelId: ids.l2, title: 'Order food without English', evidenceType: 'rating', criterion: 'Full meal', target: 7, order: 0 } },
  );
  return ids;
}

export function shuffled<T>(list: readonly T[], seed: number): T[] {
  const out = [...list];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
