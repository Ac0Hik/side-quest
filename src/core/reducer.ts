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
  type Session,
  type SettingKey,
  type Skill,
  type SkillState,
} from './types';

export const RATING_MIN = 1;
export const RATING_MAX = 10;
export const CAP_MIN = 1;
export const CAP_MAX = 20;
export const STALL_MIN = 1;
export const STALL_MAX = 365;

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

type MilestoneLogItem = { kind: 'evidence'; evidence: Evidence; src: AppEvent } | { kind: 'reopen' };

interface RMilestone {
  id: string;
  levelId: string;
  title: Register<string>;
  evidenceType: Register<EvidenceType>;
  criterion: Register<string>;
  target: Register<number>;
  order: Register<number>;
  deletedBy: AppEvent | null;
  log: MilestoneLogItem[];
}

interface RSession extends Session {
  deleted: boolean;
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is string => isStr(v) && v.length > 0;
const isName = (v: unknown): v is string => isStr(v) && v.trim().length > 0;
const isState = (v: unknown): v is SkillState => SKILL_STATES.includes(v as SkillState);
const isEvidenceType = (v: unknown): v is EvidenceType => v === 'output' || v === 'rating';
const isIntIn = (v: unknown, min: number, max: number): v is number =>
  isNum(v) && Number.isInteger(v) && v >= min && v <= max;
const isTarget = (v: unknown): v is number => isIntIn(v, RATING_MIN, RATING_MAX);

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
  description: 'Description',
  title: 'Title',
  evidenceType: 'Evidence type',
  criterion: 'Cleared when',
  target: 'Target score',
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

  const ordered = [...events].sort(compareEvents);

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
        levels.set(p.levelId, {
          id: p.levelId,
          skillId: p.skillId,
          name: reg(ev, p.name.trim()),
          description: reg(ev, p.description),
          order: reg(ev, p.order),
          deletedBy: null,
        });
        break;
      }
      case 'level.set': {
        const l = isId(p.levelId) ? levels.get(p.levelId) : undefined;
        if (!l) break;
        if (p.field === 'name' && isName(p.value)) l.name.set(ev, p.value.trim());
        else if (p.field === 'description' && isStr(p.value)) l.description.set(ev, p.value);
        else if (p.field === 'order' && isNum(p.value)) l.order.set(ev, p.value);
        break;
      }
      case 'level.delete': {
        const l = isId(p.levelId) ? levels.get(p.levelId) : undefined;
        if (l) l.deletedBy = ev;
        break;
      }
      case 'level.restore': {
        const l = isId(p.levelId) ? levels.get(p.levelId) : undefined;
        if (l) l.deletedBy = null;
        break;
      }
      case 'milestone.create': {
        if (!isId(p.milestoneId) || milestones.has(p.milestoneId)) break;
        if (!isId(p.levelId) || !levels.has(p.levelId)) break;
        if (!isName(p.title) || !isEvidenceType(p.evidenceType) || !isStr(p.criterion)) break;
        if (!isTarget(p.target) || !isNum(p.order)) break;
        milestones.set(p.milestoneId, {
          id: p.milestoneId,
          levelId: p.levelId,
          title: reg(ev, p.title.trim()),
          evidenceType: reg(ev, p.evidenceType),
          criterion: reg(ev, p.criterion),
          target: reg(ev, p.target),
          order: reg(ev, p.order),
          deletedBy: null,
          log: [],
        });
        break;
      }
      case 'milestone.set': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (!m) break;
        if (p.field === 'title' && isName(p.value)) m.title.set(ev, p.value.trim());
        else if (p.field === 'evidenceType' && isEvidenceType(p.value)) m.evidenceType.set(ev, p.value);
        else if (p.field === 'criterion' && isStr(p.value)) m.criterion.set(ev, p.value);
        else if (p.field === 'target' && isTarget(p.value)) m.target.set(ev, p.value);
        else if (p.field === 'order' && isNum(p.value)) m.order.set(ev, p.value);
        break;
      }
      case 'milestone.delete': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (m) m.deletedBy = ev;
        break;
      }
      case 'milestone.restore': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (m) m.deletedBy = null;
        break;
      }
      case 'milestone.rate': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (!m || !isIntIn(p.rating, RATING_MIN, RATING_MAX) || !isTarget(p.target)) break;
        m.log.push({
          kind: 'evidence',
          src: ev,
          evidence: {
            id: ev.id,
            type: 'rating',
            ts: ev.ts,
            device: ev.device,
            rating: p.rating,
            target: p.target,
            cleared: p.rating >= p.target,
          },
        });
        break;
      }
      case 'milestone.complete': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (!m || !isStr(p.link) || !isStr(p.note)) break;
        if (!p.link.trim() && !p.note.trim()) break;
        m.log.push({
          kind: 'evidence',
          src: ev,
          evidence: {
            id: ev.id,
            type: 'output',
            ts: ev.ts,
            device: ev.device,
            link: p.link.trim(),
            note: p.note.trim(),
            cleared: true,
          },
        });
        break;
      }
      case 'milestone.reopen': {
        const m = isId(p.milestoneId) ? milestones.get(p.milestoneId) : undefined;
        if (m) m.log.push({ kind: 'reopen' });
        break;
      }
      case 'session.log': {
        if (!isId(p.sessionId) || sessions.has(p.sessionId)) break;
        if (!isId(p.skillId) || !skills.has(p.skillId)) break;
        if (!isNum(p.minutes) || p.minutes <= 0 || !isStr(p.note)) break;
        sessions.set(p.sessionId, {
          id: p.sessionId,
          skillId: p.skillId,
          ts: ev.ts,
          minutes: p.minutes,
          note: p.note,
          deleted: false,
        });
        break;
      }
      case 'session.delete': {
        const s = isId(p.sessionId) ? sessions.get(p.sessionId) : undefined;
        if (s) s.deleted = true;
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
  for (const m of milestones.values()) {
    if (m.deletedBy) continue;
    let done = false;
    let doneAt: number | null = null;
    const evidence: Evidence[] = [];
    for (const item of m.log) {
      if (item.kind === 'reopen') {
        done = false;
        doneAt = null;
      } else {
        evidence.push(item.evidence);
        if (item.evidence.cleared && !done) {
          done = true;
          doneAt = item.evidence.ts;
        }
      }
    }
    const built: Milestone = {
      id: m.id,
      levelId: m.levelId,
      title: m.title.value,
      evidenceType: m.evidenceType.value,
      criterion: m.criterion.value,
      target: m.target.value,
      order: m.order.value,
      evidence,
      done,
      doneAt,
    };
    const list = milestonesByLevel.get(m.levelId);
    if (list) list.push(built);
    else milestonesByLevel.set(m.levelId, [built]);
  }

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
    const built: Session = { id: s.id, skillId: s.skillId, ts: s.ts, minutes: s.minutes, note: s.note };
    const list = sessionsBySkill.get(s.skillId);
    if (list) list.push(built);
    else sessionsBySkill.set(s.skillId, [built]);
  }

  const outSkills: Skill[] = [];
  for (const s of skills.values()) {
    if (s.deletedBy) continue;
    outSkills.push({
      id: s.id,
      name: s.name.value,
      why: s.why.value,
      tags: s.tags.value,
      state: s.state.value,
      createdAt: s.createdAt,
      stateSince: s.state.lastEvent.ts,
      keptAt: s.keptAt,
      levels: (levelsBySkill.get(s.id) ?? []).sort(byOrder),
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

  // `order` is left out on purpose: concurrent reorders just take the latest.
  for (const s of skills.values()) {
    if (s.deletedBy) continue;
    fieldConflict('skill', s.id, 'name', skillLabel(s), s.name);
    fieldConflict('skill', s.id, 'why', skillLabel(s), s.why);
    fieldConflict('skill', s.id, 'tags', skillLabel(s), s.tags);
    fieldConflict('skill', s.id, 'state', skillLabel(s), s.state);
  }
  for (const l of levels.values()) {
    if (!levelVisible(l)) continue;
    fieldConflict('level', l.id, 'name', levelLabel(l), l.name);
    fieldConflict('level', l.id, 'description', levelLabel(l), l.description);
  }
  for (const m of milestones.values()) {
    if (!milestoneVisible(m)) continue;
    fieldConflict('milestone', m.id, 'title', milestoneLabel(m), m.title);
    fieldConflict('milestone', m.id, 'evidenceType', milestoneLabel(m), m.evidenceType);
    fieldConflict('milestone', m.id, 'criterion', milestoneLabel(m), m.criterion);
    fieldConflict('milestone', m.id, 'target', milestoneLabel(m), m.target);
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
    for (const item of m.log) {
      if (item.kind !== 'evidence') continue;
      if (m.deletedBy && concurrent(m.deletedBy, item.src)) {
        noteDelete('milestone', m.id, milestoneLabel(m), m.deletedBy, item.evidence);
      }
      if (l.deletedBy && concurrent(l.deletedBy, item.src)) {
        noteDelete('level', l.id, levelLabel(l), l.deletedBy, item.evidence);
      }
      if (s.deletedBy && concurrent(s.deletedBy, item.src)) {
        noteDelete('skill', s.id, skillLabel(s), s.deletedBy, item.evidence);
      }
    }
  }
  conflicts.push(...deleteConflicts.values());
  conflicts.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  return {
    skills: outSkills,
    settings: {
      activeCap: settings.activeCap?.value ?? DEFAULT_SETTINGS.activeCap,
      stallDays: settings.stallDays?.value ?? DEFAULT_SETTINGS.stallDays,
    },
    conflicts,
  };
}
