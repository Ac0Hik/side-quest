// Event log + derived state types.
// Data stays named Skill / Level / Milestone in code; the UI says "quest".

export type SkillState = 'wishlist' | 'active' | 'paused' | 'mastered' | 'dropped';
export type EvidenceType = 'output' | 'rating';

export const SKILL_STATES: readonly SkillState[] = ['wishlist', 'active', 'paused', 'mastered', 'dropped'];

export type SkillField = 'name' | 'why' | 'tags' | 'state';
export type LevelField = 'name' | 'description' | 'order';
export type MilestoneField = 'title' | 'evidenceType' | 'criterion' | 'target' | 'order';
export type SettingKey = 'activeCap' | 'stallDays';

export interface Payloads {
  'skill.create': { skillId: string; name: string; why: string; tags: string[]; state: SkillState };
  'skill.set': { skillId: string; field: SkillField; value: unknown };
  'skill.delete': { skillId: string };
  'skill.restore': { skillId: string };
  /** "Keep" answer in the weekly review. */
  'skill.keep': { skillId: string };
  'level.create': { levelId: string; skillId: string; name: string; description: string; order: number };
  'level.set': { levelId: string; field: LevelField; value: unknown };
  'level.delete': { levelId: string };
  'level.restore': { levelId: string };
  'milestone.create': {
    milestoneId: string;
    levelId: string;
    title: string;
    evidenceType: EvidenceType;
    criterion: string;
    target: number;
    order: number;
  };
  'milestone.set': { milestoneId: string; field: MilestoneField; value: unknown };
  'milestone.delete': { milestoneId: string };
  'milestone.restore': { milestoneId: string };
  /** Self-rating evidence. `target` is the target the rating was judged against. */
  'milestone.rate': { milestoneId: string; rating: number; target: number };
  /** Output evidence. */
  'milestone.complete': { milestoneId: string; link: string; note: string };
  'milestone.reopen': { milestoneId: string };
  'session.log': { sessionId: string; skillId: string; minutes: number; note: string };
  'session.delete': { sessionId: string };
  'setting.set': { key: SettingKey; value: number };
}

export type EventType = keyof Payloads;

/**
 * One entry in the append-only log.
 * - `seq` counts events per device, starting at 1.
 * - `vv` is what the writing device had seen when it wrote the event
 *   (highest seq per device). Two events are concurrent when neither had
 *   seen the other; that is the only time a conflict can exist.
 * - `ts` is wall-clock ms, nudged forward so it is always later than every
 *   event the device had already seen.
 */
export interface AppEvent<T extends EventType = EventType> {
  id: string;
  device: string;
  seq: number;
  ts: number;
  vv: Record<string, number>;
  type: T;
  p: Payloads[T];
}

export type EventDraft = { [T in EventType]: { type: T; p: Payloads[T] } }[EventType];

export interface Evidence {
  id: string;
  type: EvidenceType;
  ts: number;
  device: string;
  rating?: number;
  target?: number;
  link?: string;
  note?: string;
  /** True when this entry met the bar (any output, or a rating at/above target). */
  cleared: boolean;
}

export interface Milestone {
  id: string;
  levelId: string;
  title: string;
  evidenceType: EvidenceType;
  criterion: string;
  target: number;
  order: number;
  evidence: Evidence[];
  done: boolean;
  doneAt: number | null;
}

export interface Level {
  id: string;
  skillId: string;
  name: string;
  description: string;
  order: number;
  milestones: Milestone[];
}

export interface Session {
  id: string;
  skillId: string;
  ts: number;
  minutes: number;
  note: string;
}

export interface Skill {
  id: string;
  name: string;
  why: string;
  tags: string[];
  state: SkillState;
  createdAt: number;
  /** When the skill entered its current state. */
  stateSince: number;
  /** Last "keep" answer in the weekly review. */
  keptAt: number | null;
  levels: Level[];
  sessions: Session[];
}

export interface Settings {
  activeCap: number;
  stallDays: number;
}

export const DEFAULT_SETTINGS: Settings = { activeCap: 3, stallDays: 14 };

export interface ConflictOption {
  eventId: string;
  value: unknown;
  device: string;
  ts: number;
}

export type EntityKind = 'skill' | 'level' | 'milestone';

/** Both devices changed the same field of the same thing. */
export interface FieldConflict {
  kind: 'field';
  key: string;
  entity: EntityKind | 'setting';
  entityId: string;
  field: string;
  /** Human label for the thing, e.g. "Spanish" or "Spanish › Order food". */
  label: string;
  options: ConflictOption[];
}

/** Progress was logged on one device for something deleted on the other. */
export interface DeleteConflict {
  kind: 'delete';
  key: string;
  entity: EntityKind;
  entityId: string;
  label: string;
  deletedOn: string;
  deletedAt: number;
  evidence: Evidence[];
}

export type Conflict = FieldConflict | DeleteConflict;

export interface AppState {
  skills: Skill[];
  settings: Settings;
  conflicts: Conflict[];
}
