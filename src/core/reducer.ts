// Rebuilds the current state by replaying the whole event log in timestamp order.
// Pure: same set of events in, same state out, whatever order they arrived in.

import {
  DEFAULT_SETTINGS,
  SKILL_STATES,
  type AppEvent,
  type AppState,
  type Conflict,
  type ConflictOption,
  type DeleteConflict,
  type EntityKind,
  type Evidence,
  type EvidenceType,
  type Level,
  type Milestone,
  type PracticeUnit,
  type Requirement,
  type Session,
  type SettingKey,
  type Skill,
  type SkillState,
  type Template,
  type TemplateBody,
  type TemplateLevel,
  type TemplateRequirement,
} from './types';

export const RATING_MIN = 1;
export const RATING_MAX = 10;
export const CAP_MIN = 1;
export const CAP_MAX = 20;
export const STALL_MIN = 1;
export const STALL_MAX = 365;
/** Largest target for a count quest, and largest single count log. */
export const COUNT_MAX = 10000;
export const MINUTES_MAX = 24 * 60;
export const UNIT_MAX = 30;
export const TEMPLATE_LEVELS_MAX = 50;
export const TEMPLATE_QUESTS_MAX = 100;
export const REQUIRES_MAX = 50;
/** Photo ids end up in file names, so only plain ids are allowed. */
const PHOTO_ID = /^[A-Za-z0-9-]{1,64}$/;

/** Total order used for replay: timestamp, then device, then per-device sequence. */
export function compareEvents(a: AppEvent, b: AppEvent): number {
  if (a.ts !== b.ts) return a.ts - b.ts;
  if (a.device !== b.device) return a.device < b.device ? -1 : 1;
  return a.seq - b.seq;
}

/** True when the device that wrote `e` had already seen `other`. */
export function covers(e: AppEvent, other: AppEvent): boolean {
  return (e.vv[other.device] ?? 0) >= other.seq;
}

function concurrent(a: AppEvent, b: AppEvent): boolean {
  return !covers(a, b) && !covers(b, a);
}

/**
 * A field that remembers every write nobody has overwritten yet.
 * One live write = settled. Two or more with different values = conflict;
 * until it is resolved the latest write counts as current.
 */
class Register<T> {
  private live: { ev: AppEvent; value: T }[] = [];

  set(ev: AppEvent, value: T): void {
    this.live = this.live.filter((l) => !covers(ev, l.ev));
    this.live.push({ ev, value });
  }

  get value(): T {
    return this.live[this.live.length - 1].value;
  }

  get lastEvent(): AppEvent {
    return this.live[this.live.length - 1].ev;
  }

  /** Distinct competing values, oldest first. Length > 1 means a conflict. */
  options(): ConflictOption[] {
    const byValue = new Map<string, ConflictOption>();
    for (const l of this.live) {
      const k = JSON.stringify(l.value);
      byValue.delete(k);
      byValue.set(k, { eventId: l.ev.id, value: l.value, device: l.ev.device, ts: l.ev.ts });
    }
    return [...byValue.values()];
  }
}

interface RSkill {
  id: string;
  createdAt: number;
  name: Register<string>;
  why: Register<string>;
  tags: Register<string[]>;
  state: Register<SkillState>;
  practice: Register<PracticeUnit>;
  unit: Register<string>;
  stall: Register<number | null>;
  deletedBy: AppEvent | null;
  keptAt: number | null;
}

interface RLevel {
  id: string;
  skillId: string;
  name: Register<string>;
  description: Register<string>;
  order: Register<number>;
  deletedBy: AppEvent | null;
}

/** One quest log. `e` is replaced, never mutated, when the log is corrected. */
interface REvidence {
  e: Evidence;
  m: RMilestone;
  src: AppEvent;
  deleted: boolean;
  /** Which reopen-separated stretch of the quest it was logged in. */
  epoch: number;
}

/** The bar a quest cleared against, kept so a later correction can be judged by it. */
interface Bar {
  type: EvidenceType;
  target: number;
}

interface RMilestone {
  id: string;
  levelId: string;
  title: Register<string>;
  description: Register<string>;
  evidenceType: Register<EvidenceType>;
  criterion: Register<string>;
  target: Register<number>;
  order: Register<number>;
  carry: Register<boolean>;
  /** null = an older quest that needs the level before its own. */
  requires: Register<Requirement[] | null>;
  deletedBy: AppEvent | null;
  evidence: REvidence[];
  epoch: number;
  done: boolean;
  doneAt: number | null;
  bar: Bar | null;
  /** Progress, type and target as of the last settle, to tell what an event changed. */
  seen: { logged: number; type: EvidenceType; target: number } | null;
  own: number;
  logged: number;
}

interface RSession extends Session {
  deleted: boolean;
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is string => isStr(v) && v.length > 0;

/** A list of photo ids, without repeats; null if it is not one. */
function parsePhotos(v: unknown): string[] | null {
  if (!Array.isArray(v) || !v.every((x) => isStr(x) && PHOTO_ID.test(x))) return null;
  return [...new Set(v as string[])];
}

const withPhotos = (photos: string[]): { photos?: string[] } => (photos.length > 0 ? { photos } : {});
const isName = (v: unknown): v is string => isStr(v) && v.trim().length > 0;
const isState = (v: unknown): v is SkillState => SKILL_STATES.includes(v as SkillState);
const isEvidenceType = (v: unknown): v is EvidenceType => v === 'output' || v === 'rating' || v === 'count';
const isPractice = (v: unknown): v is PracticeUnit => v === 'time' || v === 'count';
const isUnit = (v: unknown): v is string => isStr(v) && v.trim().length <= UNIT_MAX;
const isIntIn = (v: unknown, min: number, max: number): v is number =>
  isNum(v) && Number.isInteger(v) && v >= min && v <= max;
/** Rating quests use 1–10 (the editor enforces that); count quests go higher. */
const isTarget = (v: unknown): v is number => isIntIn(v, 1, COUNT_MAX);
const isRating = (v: unknown): v is number => isIntIn(v, RATING_MIN, RATING_MAX);
/** Optional practice minutes on a quest log; anything invalid is dropped, not the whole log. */
const withMinutes = (v: unknown): { minutes?: number } =>
  isNum(v) && v > 0 && v <= MINUTES_MAX ? { minutes: Math.round(v) } : {};
const isMinutes = (v: unknown): v is number => isNum(v) && v > 0 && v <= MINUTES_MAX;
/** A backdated time: never after the event that records it. */
const isAt = (v: unknown, ev: AppEvent): v is number => isNum(v) && v >= 0 && v <= ev.ts;
const isStall = (v: unknown): v is number | null => v === null || isIntIn(v, 0, STALL_MAX);

/** A requirement list from disk, without duplicates, or null if anything in it is off. */
export function parseRequires(v: unknown): Requirement[] | null {
  if (!Array.isArray(v) || v.length > REQUIRES_MAX) return null;
  const out: Requirement[] = [];
  for (const raw of v as unknown[]) {
    const r = raw as Record<string, unknown> | null;
    if (!r || (r.kind !== 'level' && r.kind !== 'quest') || !isId(r.id)) return null;
    if (!out.some((o) => o.kind === r.kind && o.id === r.id)) out.push({ kind: r.kind, id: r.id });
  }
  return out;
}

/** Template requirements for the quest at `level`/`quest`, keeping only ones that point back up the ladder. */
function parseTemplateRequires(v: unknown, level: number, quest: number, levels: TemplateLevel[]): TemplateRequirement[] {
  if (!Array.isArray(v)) return [];
  const out: TemplateRequirement[] = [];
  for (const raw of (v as unknown[]).slice(0, REQUIRES_MAX)) {
    const r = raw as Record<string, unknown> | null;
    if (!r || !isIntIn(r.level, 0, level)) continue;
    if (r.kind === 'level' && r.level < level) {
      if (!out.some((o) => o.kind === 'level' && o.level === r.level)) out.push({ kind: 'level', level: r.level });
    } else if (r.kind === 'quest' && isIntIn(r.quest, 0, TEMPLATE_QUESTS_MAX)) {
      const inRange = r.level < level ? r.quest < levels[r.level].quests.length : r.quest < quest;
      if (inRange && !out.some((o) => o.kind === 'quest' && o.level === r.level && o.quest === r.quest)) {
        out.push({ kind: 'quest', level: r.level, quest: r.quest });
      }
    }
  }
  return out;
}

/** A template body from disk, cleaned up, or null if anything in it is off. */
export function parseTemplateBody(v: unknown): TemplateBody | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!isPractice(o.practice) || !isUnit(o.unit) || !Array.isArray(o.levels) || o.levels.length > TEMPLATE_LEVELS_MAX) return null;
  const levels: TemplateLevel[] = [];
  for (const raw of o.levels as unknown[]) {
    const l = raw as Record<string, unknown> | null;
    if (!l || !isName(l.name) || !isStr(l.description) || !Array.isArray(l.quests) || l.quests.length > TEMPLATE_QUESTS_MAX) return null;
    const quests = [];
    for (const rq of l.quests as unknown[]) {
      const q = rq as Record<string, unknown> | null;
      if (!q || !isName(q.title) || !isEvidenceType(q.evidenceType) || !isStr(q.criterion) || !isTarget(q.target)) return null;
      quests.push({
        title: q.title.trim(),
        description: isStr(q.description) ? q.description : '',
        evidenceType: q.evidenceType,
        criterion: q.criterion,
        target: q.target,
        carry: q.carry === true,
        requires: parseTemplateRequires(q.requires, levels.length, quests.length, levels),
      });
    }
    levels.push({ name: l.name.trim(), description: l.description, quests });
  }
  return { practice: o.practice, unit: o.unit.trim(), levels };
}

export function normalizeTags(v: unknown): string[] | null {
  if (!Array.isArray(v) || !v.every(isStr)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of v) {
    const t = raw.trim();
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

function reg<T>(ev: AppEvent, value: T): Register<T> {
  const r = new Register<T>();
  r.set(ev, value);
  return r;
}

const byOrder = <T extends { order: number; id: string }>(a: T, b: T): number =>
  a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const FIELD_LABELS: Record<string, string> = {
  name: 'Name',
  why: 'Why',
  tags: 'Tags',
  state: 'State',
  practice: 'Practice measured in',
  unit: 'Practice unit',
  stall: 'Flag this skill as stalled after',
  carry: 'Count starts from',
  description: 'Description',
  title: 'Title',
  evidenceType: 'Evidence type',
  criterion: 'Cleared when',
  target: 'Target',
  activeCap: 'Active skill slots',
  stallDays: 'Flag as stalled after',
};

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

export function replay(events: readonly AppEvent[]): AppState {
  const skills = new Map<string, RSkill>();
  const levels = new Map<string, RLevel>();
  const milestones = new Map<string, RMilestone>();
  const sessions = new Map<string, RSession>();
  const settings: Partial<Record<SettingKey, Register<number>>> = {};
  const levelsOfSkill = new Map<string, RLevel[]>();
  const milestonesOfLevel = new Map<string, RMilestone[]>();
  const evidenceById = new Map<string, REvidence>();
  // Templates take the latest write; a ladder is not worth a conflict screen.
  const templates = new Map<string, { id: string; createdAt: number; name: string; body: TemplateBody; deleted: boolean }>();

  const ordered = [...events].sort(compareEvents);

  const skillOf = (m: RMilestone): string => levels.get(m.levelId)!.skillId;

  /** Work out every quest's progress in one skill, walking the ladder top to bottom. */
  const computeProgress = (skillId: string): void => {
    for (const l of levelsOfSkill.get(skillId) ?? []) {
      for (const m of milestonesOfLevel.get(l.id) ?? []) {
        m.own = 0;
        for (const r of m.evidence) if (!r.deleted) m.own += r.e.type === 'count' ? r.e.amount! : 1;
        m.logged = m.own;
      }
    }
    // Carrying quests start from the nearest count quest above them, even in an earlier level.
    const ladder = (levelsOfSkill.get(skillId) ?? [])
      .filter((l) => !l.deletedBy)
      .sort((a, b) => byOrder({ order: a.order.value, id: a.id }, { order: b.order.value, id: b.id }));
    let previous: number | null = null;
    for (const l of ladder) {
      const ms = (milestonesOfLevel.get(l.id) ?? [])
        .filter((m) => !m.deletedBy)
        .sort((a, b) => byOrder({ order: a.order.value, id: a.id }, { order: b.order.value, id: b.id }));
      for (const m of ms) {
        if (m.evidenceType.value !== 'count') continue;
        if (m.carry.value && previous !== null) m.logged += previous;
        previous = m.logged;
      }
    }
  };

  /** Still meets the bar it cleared against, counting only logs since its last reopen. */
  const meetsBar = (m: RMilestone, bar: Bar): boolean =>
    bar.type === 'count'
      ? m.logged >= bar.target
      : m.evidence.some((r) => !r.deleted && r.epoch === m.epoch && r.e.type !== 'count' && r.e.cleared);

  /**
   * Update which quests in a skill are cleared after an event.
   * - Quests clear when a log meets the bar, or when a count quest's progress
   *   or target changes and it now reaches the target.
   * - Only a reopen or a correction (`fix`) takes a cleared quest back to
   *   open. A correction reopens it if it no longer meets the bar it cleared
   *   against, so a mistake never keeps a quest cleared. Raising a target,
   *   changing a type or reordering never reopens anything.
   * `fresh` is the log the event added or corrected, if any.
   */
  const settle = (skillId: string, ev: AppEvent, fix: boolean, fresh: REvidence | null): void => {
    computeProgress(skillId);
    for (const l of levelsOfSkill.get(skillId) ?? []) {
      for (const m of milestonesOfLevel.get(l.id) ?? []) {
        const type = m.evidenceType.value;
        const target = m.target.value;
        const changed = !m.seen || m.seen.logged !== m.logged || m.seen.type !== type || m.seen.target !== target;
        m.seen = { logged: m.logged, type, target };
        if (m.deletedBy) continue;
        if (m.done) {
          if (fix && !meetsBar(m, m.bar!)) {
            m.done = false;
            m.doneAt = null;
            m.bar = null;
          }
          continue;
        }
        const own = fresh && !fresh.deleted && fresh.m === m ? fresh : null;
        let clears: boolean;
        if (type === 'count') clears = changed && m.logged >= target;
        else clears = own !== null && own.epoch === m.epoch && own.e.type !== 'count' && own.e.cleared;
        if (!clears) continue;
        m.done = true;
        m.doneAt = own ? own.e.ts : ev.ts;
        m.bar = { type, target };
        if (own && own.e.type === 'count') own.e = { ...own.e, cleared: true };
      }
    }
  };

  const addEvidence = (m: RMilestone, ev: AppEvent, e: Evidence): void => {
    const r: REvidence = { e, m, src: ev, deleted: false, epoch: m.epoch };
    m.evidence.push(r);
    evidenceById.set(e.id, r);
    settle(skillOf(m), ev, false, r);
  };

  for (const ev of ordered) {
    // Payloads come from disk or an imported file, so nothing is trusted here.
    const p = ev.p as unknown as Record<string, unknown>;
    if (!p || typeof p !== 'object') continue;

    switch (ev.type) {
      case 'skill.create': {
        const tags = normalizeTags(p.tags);
        if (!isId(p.skillId) || skills.has(p.skillId)) break;
        if (!isName(p.name) || !isStr(p.why) || !tags || !isState(p.state)) break;
        skills.set(p.skillId, {
          id: p.skillId,
          createdAt: ev.ts,
          name: reg(ev, p.name.trim()),
          why: reg(ev, p.why),
          tags: reg(ev, tags),
          state: reg(ev, p.state),
          practice: reg(ev, isPractice(p.practice) ? p.practice : 'time'),
          unit: reg(ev, isUnit(p.unit) ? p.unit.trim() : ''),
          stall: reg(ev, isStall(p.stall) ? p.stall : null),
          deletedBy: null,
          keptAt: null,
        });
        break;
      }
      case 'skill.set': {
        const s = isId(p.skillId) ? skills.get(p.skillId) : undefined;
        if (!s) break;
        if (p.field === 'name' && isName(p.value)) s.name.set(ev, p.value.trim());
        else if (p.field === 'why' && isStr(p.value)) s.why.set(ev, p.value);
        else if (p.field === 'tags') {
          const tags = normalizeTags(p.value);
          if (tags) s.tags.set(ev, tags);
        } else if (p.field === 'state' && isState(p.value)) s.state.set(ev, p.value);
        else if (p.field === 'practice' && isPractice(p.value)) s.practice.set(ev, p.value);
        else if (p.field === 'unit' && isUnit(p.value)) s.unit.set(ev, p.value.trim());
        else if (p.field === 'stall' && isStall(p.value)) s.stall.set(ev, p.value);
        break;
      }
      case 'skill.delete': {
        const s = isId(p.skillId) ? skills.get(p.skillId) : undefined;
        if (s) s.deletedBy = ev;
        break;
      }
      case 'skill.restore': {
        const s = isId(p.skillId) ? skills.get(p.skillId) : undefined;
        if (s) s.deletedBy = null;
        break;
      }
      case 'skill.keep': {
        const s = isId(p.skillId) ? skills.get(p.skillId) : undefined;
        if (s) s.keptAt = ev.ts;
        break;
      }
      case 'level.create': {
        if (!isId(p.levelId) || levels.has(p.levelId)) break;
        if (!isId(p.skillId) || !skills.has(p.skillId)) break;
        if (!isName(p.name) || !isStr(p.description) || !isNum(p.order)) break;
        const l: RLevel = {
          id: p.levelId,
          skillId: p.skillId,
          name: reg(ev, p.name.trim()),
          description: reg(ev, p.description),
          order: reg(ev, p.order),
          deletedBy: null,
        };
        levels.set(l.id, l);
        const list = levelsOfSkill.get(l.skillId);
        if (list) list.push(l);
        else levelsOfSkill.set(l.skillId, [l]);
        break;
      }
      case 'level.set': {
        const l = isId(p.levelId) ? levels.get(p.levelId) : undefined;
        if (!l) break;
        if (p.field === 'name' && isName(p.value)) l.name.set(ev, p.value.trim());
        else if (p.field === 'description' && isStr(p.value)) l.description.set(ev, p.value);
        else if (p.field === 'order' && isNum(p.value)) {
          l.order.set(ev, p.value);
          settle(l.skillId, ev, false, null);
        }
        break;
      }
      case 'level.delete': {
        const l = isId(p.levelId) ? levels.get(p.levelId) : undefined;
        if (!l) break;
        l.deletedBy = ev;
        settle(l.skillId, ev, false, null);
        break;
      }
      case 'level.restore': {
        const l = isId(p.levelId) ? levels.get(p.levelId) : undefined;
        if (!l) break;
        l.deletedBy = null;
        settle(l.skillId, ev, false, null);
        break;
      }
      case 'milestone.create': {
        if (!isId(p.milestoneId) || milestones.has(p.milestoneId)) break;
        if (!isId(p.levelId) || !levels.has(p.levelId)) break;
        if (!isName(p.title) || !isEvidenceType(p.evidenceType) || !isStr(p.criterion)) break;
        if (!isTarget(p.target) || !isNum(p.order)) break;
        const m: RMilestone = {
          id: p.milestoneId,
          levelId: p.levelId,
          title: reg(ev, p.title.trim()),
          description: reg(ev, isStr(p.description) ? p.description : ''),
          evidenceType: reg(ev, p.evidenceType),
          criterion: reg(ev, p.criterion),
          target: reg(ev, p.target),
          order: reg(ev, p.order),
          carry: reg(ev, p.carry === true),
          requires: reg(ev, p.requires === undefined ? null : (parseRequires(p.requires) ?? [])),
          deletedBy: null,
          evidence: [],
          epoch: 0,
          done: false,
          doneAt: null,
          bar: null,
          seen: null,
          own: 0,
          logged: 0,
        };
        milestones.set(m.id, m);
        const list = milestonesOfLevel.get(m.levelId);
        if (list) list.push(m);
        else milestonesOfLevel.set(m.levelId, [m]);
        settle(skillOf(m), ev, false, null);
        break;
      }
      case 'milestone.set': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (!m) break;
        if (p.field === 'title' && isName(p.value)) m.title.set(ev, p.value.trim());
        else if (p.field === 'description' && isStr(p.value)) m.description.set(ev, p.value);
        else if (p.field === 'evidenceType' && isEvidenceType(p.value)) m.evidenceType.set(ev, p.value);
        else if (p.field === 'criterion' && isStr(p.value)) m.criterion.set(ev, p.value);
        else if (p.field === 'target' && isTarget(p.value)) m.target.set(ev, p.value);
        else if (p.field === 'order' && isNum(p.value)) m.order.set(ev, p.value);
        else if (p.field === 'carry' && typeof p.value === 'boolean') m.carry.set(ev, p.value);
        else if (p.field === 'requires') {
          const requires = parseRequires(p.value);
          if (!requires) break;
          m.requires.set(ev, requires);
          // Requirements only lock logging; they never change progress.
          break;
        } else break;
        if (p.field !== 'title' && p.field !== 'description' && p.field !== 'criterion') settle(skillOf(m), ev, false, null);
        break;
      }
      case 'milestone.delete': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (!m) break;
        m.deletedBy = ev;
        settle(skillOf(m), ev, false, null);
        break;
      }
      case 'milestone.restore': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (!m) break;
        m.deletedBy = null;
        settle(skillOf(m), ev, false, null);
        break;
      }
      case 'milestone.rate': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (!m || !isRating(p.rating) || !isRating(p.target)) break;
        addEvidence(m, ev, {
          id: ev.id,
          type: 'rating',
          ts: isAt(p.at, ev) ? p.at : ev.ts,
          device: ev.device,
          rating: p.rating,
          target: p.target,
          ...withMinutes(p.minutes),
          cleared: p.rating >= p.target,
        });
        break;
      }
      case 'milestone.complete': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (!m || !isStr(p.link) || !isStr(p.note)) break;
        const photos = p.photos === undefined ? [] : parsePhotos(p.photos);
        if (!photos) break;
        if (!p.link.trim() && !p.note.trim() && photos.length === 0) break;
        addEvidence(m, ev, {
          id: ev.id,
          type: 'output',
          ts: isAt(p.at, ev) ? p.at : ev.ts,
          device: ev.device,
          link: p.link.trim(),
          note: p.note.trim(),
          ...withPhotos(photos),
          ...withMinutes(p.minutes),
          cleared: true,
        });
        break;
      }
      case 'milestone.count': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (!m || !isIntIn(p.amount, 1, COUNT_MAX) || !isStr(p.note)) break;
        addEvidence(m, ev, {
          id: ev.id,
          type: 'count',
          ts: isAt(p.at, ev) ? p.at : ev.ts,
          device: ev.device,
          amount: p.amount,
          note: p.note.trim(),
          ...withMinutes(p.minutes),
          // Set when this log is the one that takes the quest to its target.
          cleared: false,
        });
        break;
      }
      case 'milestone.reopen': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (!m) break;
        m.done = false;
        m.doneAt = null;
        m.bar = null;
        m.epoch += 1;
        break;
      }
      case 'evidence.edit': {
        const r = isId(p.evidenceId) ? evidenceById.get(p.evidenceId) : undefined;
        if (!r || r.deleted) break;
        const next: Evidence = { ...r.e };
        // Any invalid field rejects the whole correction.
        if (p.rating !== undefined) {
          if (next.type !== 'rating' || !isRating(p.rating)) break;
          next.rating = p.rating;
          next.cleared = p.rating >= next.target!;
        }
        if (p.amount !== undefined) {
          if (next.type !== 'count' || !isIntIn(p.amount, 1, COUNT_MAX)) break;
          next.amount = p.amount;
        }
        if (p.link !== undefined) {
          if (next.type !== 'output' || !isStr(p.link)) break;
          next.link = p.link.trim();
        }
        if (p.note !== undefined) {
          if (next.type === 'rating' || !isStr(p.note)) break;
          next.note = p.note.trim();
        }
        if (p.photos !== undefined) {
          const photos = parsePhotos(p.photos);
          if (next.type !== 'output' || !photos) break;
          delete next.photos;
          Object.assign(next, withPhotos(photos));
        }
        if (p.minutes === null) delete next.minutes;
        else if (p.minutes !== undefined) {
          if (!isMinutes(p.minutes)) break;
          next.minutes = Math.round(p.minutes);
        }
        if (p.at !== undefined) {
          if (!isAt(p.at, ev)) break;
          next.ts = p.at;
        }
        if (next.type === 'output' && !next.link && !next.note && !next.photos) break;
        r.e = next;
        settle(skillOf(r.m), ev, true, r);
        break;
      }
      case 'evidence.delete': {
        const r = isId(p.evidenceId) ? evidenceById.get(p.evidenceId) : undefined;
        if (!r || r.deleted) break;
        r.deleted = true;
        settle(skillOf(r.m), ev, true, null);
        break;
      }
      case 'session.log': {
        if (!isId(p.sessionId) || sessions.has(p.sessionId)) break;
        if (!isId(p.skillId) || !skills.has(p.skillId)) break;
        if (!isNum(p.minutes) || p.minutes <= 0 || !isStr(p.note)) break;
        sessions.set(p.sessionId, {
          id: p.sessionId,
          skillId: p.skillId,
          ts: isAt(p.at, ev) ? p.at : ev.ts,
          minutes: p.minutes,
          amount: null,
          note: p.note,
          deleted: false,
        });
        break;
      }
      case 'session.count': {
        if (!isId(p.sessionId) || sessions.has(p.sessionId)) break;
        if (!isId(p.skillId) || !skills.has(p.skillId)) break;
        if (!isIntIn(p.amount, 1, COUNT_MAX) || !isStr(p.note)) break;
        sessions.set(p.sessionId, {
          id: p.sessionId,
          skillId: p.skillId,
          ts: isAt(p.at, ev) ? p.at : ev.ts,
          minutes: 0,
          amount: p.amount,
          note: p.note,
          deleted: false,
        });
        break;
      }
      case 'session.edit': {
        const s = isId(p.sessionId) ? sessions.get(p.sessionId) : undefined;
        if (!s || s.deleted) break;
        const next = { ...s };
        if (p.minutes !== undefined) {
          if (s.amount !== null || !isMinutes(p.minutes)) break;
          next.minutes = Math.round(p.minutes);
        }
        if (p.amount !== undefined) {
          if (s.amount === null || !isIntIn(p.amount, 1, COUNT_MAX)) break;
          next.amount = p.amount;
        }
        if (p.note !== undefined) {
          if (!isStr(p.note)) break;
          next.note = p.note.trim();
        }
        if (p.at !== undefined) {
          if (!isAt(p.at, ev)) break;
          next.ts = p.at;
        }
        sessions.set(s.id, next);
        break;
      }
      case 'session.delete': {
        const s = isId(p.sessionId) ? sessions.get(p.sessionId) : undefined;
        if (s) s.deleted = true;
        break;
      }
      case 'template.create': {
        if (!isId(p.templateId) || templates.has(p.templateId) || !isName(p.name)) break;
        const body = parseTemplateBody(p.body);
        if (!body) break;
        templates.set(p.templateId, { id: p.templateId, createdAt: ev.ts, name: p.name.trim(), body, deleted: false });
        break;
      }
      case 'template.set': {
        const t = isId(p.templateId) ? templates.get(p.templateId) : undefined;
        if (!t) break;
        if (p.field === 'name' && isName(p.value)) t.name = p.value.trim();
        else if (p.field === 'body') {
          const body = parseTemplateBody(p.value);
          if (body) t.body = body;
        }
        break;
      }
      case 'template.delete': {
        const t = isId(p.templateId) ? templates.get(p.templateId) : undefined;
        if (t) t.deleted = true;
        break;
      }
      case 'setting.set': {
        if (p.key === 'activeCap' && isIntIn(p.value, CAP_MIN, CAP_MAX)) {
          (settings.activeCap ??= new Register<number>()).set(ev, p.value);
        } else if (p.key === 'stallDays' && isIntIn(p.value, STALL_MIN, STALL_MAX)) {
          (settings.stallDays ??= new Register<number>()).set(ev, p.value);
        }
        break;
      }
      default:
        // Unknown event types (from a newer version) are kept in the log but ignored.
        break;
    }
  }

  // ----- Build the visible tree -----

  const levelVisible = (l: RLevel): boolean => !l.deletedBy && !skills.get(l.skillId)!.deletedBy;
  const milestoneVisible = (m: RMilestone): boolean => !m.deletedBy && levelVisible(levels.get(m.levelId)!);

  const milestonesByLevel = new Map<string, Milestone[]>();
  const rawRequires = new Map<string, Requirement[] | null>();
  for (const m of milestones.values()) {
    if (m.deletedBy) continue;
    // Shown oldest first by when it happened, so backdated logs fall into place.
    const evidence = m.evidence
      .filter((r) => !r.deleted)
      .map((r) => r.e)
      .sort((a, b) => a.ts - b.ts);
    const built: Milestone = {
      id: m.id,
      levelId: m.levelId,
      title: m.title.value,
      description: m.description.value,
      evidenceType: m.evidenceType.value,
      criterion: m.criterion.value,
      target: m.target.value,
      order: m.order.value,
      carry: m.carry.value,
      requires: [],
      requiresSet: m.requires.value !== null,
      evidence,
      own: m.own,
      logged: m.logged,
      done: m.done,
      doneAt: m.doneAt,
    };
    rawRequires.set(m.id, m.requires.value);
    const list = milestonesByLevel.get(m.levelId);
    if (list) list.push(built);
    else milestonesByLevel.set(m.levelId, [built]);
  }

  /**
   * Fill in each quest's requirements now the ladder order is known. Only
   * levels above and quests before it count, so nothing can ever wait on
   * itself, even after reorders on two devices.
   */
  const resolveRequires = (ladder: Level[]): void => {
    const levelAt = new Map(ladder.map((l, i) => [l.id, i]));
    const questAt = new Map(ladder.flatMap((l, i) => l.milestones.map((m, k) => [m.id, [i, k]] as const)));
    ladder.forEach((l, li) => {
      l.milestones.forEach((m, mi) => {
        const raw = rawRequires.get(m.id) ?? null;
        if (raw === null) {
          const above = ladder.slice(0, li).reverse().find((x) => x.milestones.length > 0);
          m.requires = above ? [{ kind: 'level', id: above.id }] : [];
          return;
        }
        m.requires = raw.filter((r) => {
          if (r.kind === 'level') return (levelAt.get(r.id) ?? li) < li;
          const at = questAt.get(r.id);
          return at !== undefined && (at[0] < li || (at[0] === li && at[1] < mi));
        });
      });
    });
  };

  const levelsBySkill = new Map<string, Level[]>();
  for (const l of levels.values()) {
    if (l.deletedBy) continue;
    const built: Level = {
      id: l.id,
      skillId: l.skillId,
      name: l.name.value,
      description: l.description.value,
      order: l.order.value,
      milestones: (milestonesByLevel.get(l.id) ?? []).sort(byOrder),
    };
    const list = levelsBySkill.get(l.skillId);
    if (list) list.push(built);
    else levelsBySkill.set(l.skillId, [built]);
  }

  const sessionsBySkill = new Map<string, Session[]>();
  for (const s of sessions.values()) {
    if (s.deleted) continue;
    const built: Session = { id: s.id, skillId: s.skillId, ts: s.ts, minutes: s.minutes, amount: s.amount, note: s.note };
    const list = sessionsBySkill.get(s.skillId);
    if (list) list.push(built);
    else sessionsBySkill.set(s.skillId, [built]);
  }

  const outSkills: Skill[] = [];
  for (const s of skills.values()) {
    if (s.deletedBy) continue;
    const ladder = (levelsBySkill.get(s.id) ?? []).sort(byOrder);
    resolveRequires(ladder);
    outSkills.push({
      id: s.id,
      name: s.name.value,
      why: s.why.value,
      tags: s.tags.value,
      state: s.state.value,
      createdAt: s.createdAt,
      stateSince: s.state.lastEvent.ts,
      keptAt: s.keptAt,
      practice: s.practice.value,
      unit: s.unit.value,
      stall: s.stall.value,
      levels: ladder,
      sessions: (sessionsBySkill.get(s.id) ?? []).sort((a, b) => a.ts - b.ts),
    });
  }
  outSkills.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));

  // ----- Conflicts -----

  const conflicts: Conflict[] = [];

  const fieldConflict = (
    entity: EntityKind | 'setting',
    entityId: string,
    field: string,
    label: string,
    r: Register<unknown>,
  ): void => {
    const options = r.options();
    if (options.length > 1) {
      conflicts.push({ kind: 'field', key: `field:${entity}:${entityId}:${field}`, entity, entityId, field, label, options });
    }
  };

  const skillLabel = (s: RSkill): string => s.name.value;
  const levelLabel = (l: RLevel): string => `${skillLabel(skills.get(l.skillId)!)} › ${l.name.value}`;
  const milestoneLabel = (m: RMilestone): string =>
    `${skillLabel(skills.get(levels.get(m.levelId)!.skillId)!)} › ${m.title.value}`;

  // `order` and `requires` are left out on purpose: concurrent edits just take the latest.
  for (const s of skills.values()) {
    if (s.deletedBy) continue;
    fieldConflict('skill', s.id, 'name', skillLabel(s), s.name);
    fieldConflict('skill', s.id, 'why', skillLabel(s), s.why);
    fieldConflict('skill', s.id, 'tags', skillLabel(s), s.tags);
    fieldConflict('skill', s.id, 'state', skillLabel(s), s.state);
    fieldConflict('skill', s.id, 'practice', skillLabel(s), s.practice);
    fieldConflict('skill', s.id, 'unit', skillLabel(s), s.unit);
    fieldConflict('skill', s.id, 'stall', skillLabel(s), s.stall);
  }
  for (const l of levels.values()) {
    if (!levelVisible(l)) continue;
    fieldConflict('level', l.id, 'name', levelLabel(l), l.name);
    fieldConflict('level', l.id, 'description', levelLabel(l), l.description);
  }
  for (const m of milestones.values()) {
    if (!milestoneVisible(m)) continue;
    fieldConflict('milestone', m.id, 'title', milestoneLabel(m), m.title);
    fieldConflict('milestone', m.id, 'description', milestoneLabel(m), m.description);
    fieldConflict('milestone', m.id, 'evidenceType', milestoneLabel(m), m.evidenceType);
    fieldConflict('milestone', m.id, 'criterion', milestoneLabel(m), m.criterion);
    fieldConflict('milestone', m.id, 'target', milestoneLabel(m), m.target);
    fieldConflict('milestone', m.id, 'carry', milestoneLabel(m), m.carry);
  }
  if (settings.activeCap) fieldConflict('setting', 'activeCap', 'activeCap', 'Settings', settings.activeCap);
  if (settings.stallDays) fieldConflict('setting', 'stallDays', 'stallDays', 'Settings', settings.stallDays);

  // Evidence logged on one device for something the other device deleted
  // (the quest itself, its level, or its whole skill).
  const deleteConflicts = new Map<string, DeleteConflict>();
  const noteDelete = (entity: EntityKind, entityId: string, label: string, d: AppEvent, evidence: Evidence): void => {
    const key = `delete:${entity}:${entityId}`;
    let c = deleteConflicts.get(key);
    if (!c) {
      c = { kind: 'delete', key, entity, entityId, label, deletedOn: d.device, deletedAt: d.ts, evidence: [] };
      deleteConflicts.set(key, c);
    }
    c.evidence.push(evidence);
  };
  for (const m of milestones.values()) {
    const l = levels.get(m.levelId)!;
    const s = skills.get(l.skillId)!;
    for (const item of m.evidence) {
      if (item.deleted) continue;
      if (m.deletedBy && concurrent(m.deletedBy, item.src)) {
        noteDelete('milestone', m.id, milestoneLabel(m), m.deletedBy, item.e);
      }
      if (l.deletedBy && concurrent(l.deletedBy, item.src)) {
        noteDelete('level', l.id, levelLabel(l), l.deletedBy, item.e);
      }
      if (s.deletedBy && concurrent(s.deletedBy, item.src)) {
        noteDelete('skill', s.id, skillLabel(s), s.deletedBy, item.e);
      }
    }
  }
  conflicts.push(...deleteConflicts.values());
  conflicts.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const outTemplates: Template[] = [...templates.values()]
    .filter((t) => !t.deleted)
    .map((t) => ({ id: t.id, name: t.name, createdAt: t.createdAt, ...t.body }))
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));

  return {
    skills: outSkills,
    templates: outTemplates,
    settings: {
      activeCap: settings.activeCap?.value ?? DEFAULT_SETTINGS.activeCap,
      stallDays: settings.stallDays?.value ?? DEFAULT_SETTINGS.stallDays,
    },
    conflicts,
  };
}
