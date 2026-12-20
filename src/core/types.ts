// Event log + derived state types.
// Data stays named Skill / Level / Milestone in code; the UI says "quest".

export type SkillState = 'wishlist' | 'active' | 'paused' | 'mastered' | 'dropped';
export type EvidenceType = 'output' | 'rating' | 'count';
/** How a skill's practice adds up: minutes, or a count of something the user names. */
export type PracticeUnit = 'time' | 'count';

export const SKILL_STATES: readonly SkillState[] = ['wishlist', 'active', 'paused', 'mastered', 'dropped'];

export type SkillField = 'name' | 'why' | 'tags' | 'state' | 'practice' | 'unit' | 'stall';
export type LevelField = 'name' | 'description' | 'order';
export type MilestoneField = 'title' | 'description' | 'evidenceType' | 'criterion' | 'target' | 'order' | 'carry' | 'requires';

/** Something a quest needs cleared before it can be logged: a whole level, or one quest. */
export type Requirement = { kind: 'level'; id: string } | { kind: 'quest'; id: string };
export type SettingKey = 'activeCap' | 'stallDays';

export interface Payloads {
  /** `practice` and `unit` were added later; older events leave them out and mean time. */
  'skill.create': {
    skillId: string;
    name: string;
    why: string;
    tags: string[];
    state: SkillState;
    practice?: PracticeUnit;
    unit?: string;
    /** See `Skill.stall`. */
    stall?: number | null;
  };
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
    /** Count quests only: start from the previous count quest's total. Older events leave it out. */
    carry?: boolean;
    /** Optional flavor text; older events leave it out. */
    description?: string;
    /**
     * What must be cleared first. Older events leave it out: levels were
     * strictly in order then, so those quests need the level before theirs.
     */
    requires?: Requirement[];
  };
  'milestone.set': { milestoneId: string; field: MilestoneField; value: unknown };
  'milestone.delete': { milestoneId: string };
  'milestone.restore': { milestoneId: string };
  /**
   * Self-rating evidence. `target` is the target the rating was judged against.
   * Every quest log may carry `minutes`, which counts as practice time, and
   * `at`, when it happened if that was before it was logged.
   */
  'milestone.rate': { milestoneId: string; rating: number; target: number; minutes?: number; at?: number };
  /**
   * Output evidence. `photos` are photo ids; the pictures themselves are stored
   * outside the log (see store/db.ts). Older events leave it out.
   */
  'milestone.complete': { milestoneId: string; link: string; note: string; photos?: string[]; minutes?: number; at?: number };
  /** Count evidence: adds `amount` toward the quest's target. */
  'milestone.count': { milestoneId: string; amount: number; note: string; minutes?: number; at?: number };
  /** Correct a quest log. Only the fields given change; `minutes: null` removes the time. */
  'evidence.edit': {
    evidenceId: string;
    rating?: number;
    amount?: number;
    link?: string;
    note?: string;
    /** Output logs: the whole new list of photo ids. */
    photos?: string[];
    minutes?: number | null;
    at?: number;
  };
  'evidence.delete': { evidenceId: string };
  'milestone.reopen': { milestoneId: string };
  'session.log': { sessionId: string; skillId: string; minutes: number; note: string; at?: number };
  /** Practice on a count skill, in the skill's unit. */
  'session.count': { sessionId: string; skillId: string; amount: number; note: string; at?: number };
  /** Correct a practice log: `minutes` for timed ones, `amount` for counted ones. */
  'session.edit': { sessionId: string; minutes?: number; amount?: number; note?: string; at?: number };
  'session.delete': { sessionId: string };
  'setting.set': { key: SettingKey; value: number };
  /** A reusable ladder. `body` is stored whole; edits replace it. */
  'template.create': { templateId: string; name: string; body: TemplateBody };
  'template.set': { templateId: string; field: 'name' | 'body'; value: unknown };
  'template.delete': { templateId: string };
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
  /** When it happened: the log time, or the earlier date it was backdated to. */
  ts: number;
  device: string;
  rating?: number;
  target?: number;
  link?: string;
  note?: string;
  /** Output evidence only: ids of photos attached as proof. Left out when there are none. */
  photos?: string[];
  /** Count evidence only. */
  amount?: number;
  /** Practice time logged with the entry, if any. */
  minutes?: number;
  /**
   * True when this entry met the bar: any output, a rating at/above target,
   * or the count log that took the quest to its target.
   */
  cleared: boolean;
}

export interface Milestone {
  id: string;
  levelId: string;
  title: string;
  /** Optional flavor text, separate from the rule in `criterion`. */
  description: string;
  evidenceType: EvidenceType;
  criterion: string;
  target: number;
  order: number;
  /** Count quests: start from the previous count quest's total instead of 0. */
  carry: boolean;
  /** Only ever earlier levels or quests on the ladder; anything else is left out. */
  requires: Requirement[];
  /**
   * False for quests from before dependencies existed: `requires` is then
   * worked out from the ladder (the nearest level above with quests).
   */
  requiresSet: boolean;
  evidence: Evidence[];
  /** This quest's own logs: a count log adds its amount, any other log adds 1. */
  own: number;
  /** Progress toward `target`: `own`, plus the previous count quest's total when carrying. */
  logged: number;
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
  /** 0 for count sessions. */
  minutes: number;
  /** Set for count sessions, null for timed ones. */
  amount: number | null;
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
  practice: PracticeUnit;
  /** What a count skill counts ("games", "pages"). Kept when switching back to time. */
  unit: string;
  /** Days without progress before this skill is flagged: null = the global setting, 0 = never. */
  stall: number | null;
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

/** A requirement as a template stores it: by position, since templates have no ids. */
export type TemplateRequirement = { kind: 'level'; level: number } | { kind: 'quest'; level: number; quest: number };

/** A quest as a template stores it: no progress, no ids. */
export interface TemplateQuest {
  title: string;
  description: string;
  evidenceType: EvidenceType;
  criterion: string;
  target: number;
  carry: boolean;
  requires: TemplateRequirement[];
}

export interface TemplateLevel {
  name: string;
  description: string;
  quests: TemplateQuest[];
}

export interface TemplateBody {
  practice: PracticeUnit;
  unit: string;
  levels: TemplateLevel[];
}

export interface Template extends TemplateBody {
  id: string;
  name: string;
  createdAt: number;
}

export interface AppState {
  skills: Skill[];
  /** The user's own templates, oldest first. Built-in rank sets live in code. */
  templates: Template[];
  settings: Settings;
  conflicts: Conflict[];
}
