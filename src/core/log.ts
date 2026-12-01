// Writing to and merging the append-only event log. Pure functions only;
// persistence lives in src/store/db.ts.

import type { AppEvent, EventDraft } from './types';

/** What a device knows about the log: enough to stamp its next event. */
export interface Clock {
  /** Last sequence number this device used. */
  seq: number;
  /** Highest timestamp seen in any event. */
  lastTs: number;
  /** Highest sequence number seen per device. */
  vv: Record<string, number>;
}

export const EMPTY_CLOCK: Clock = { seq: 0, lastTs: 0, vv: {} };

const DEVICE_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;

export function isDeviceId(v: unknown): v is string {
  return typeof v === 'string' && DEVICE_ID.test(v);
}

/** Turn drafts into real events and advance the clock. */
export function stamp(
  drafts: readonly EventDraft[],
  device: string,
  clock: Clock,
  now: number,
  newId: () => string,
): { events: AppEvent[]; clock: Clock } {
  let { seq, lastTs } = clock;
  const vv = { ...clock.vv };
  const events: AppEvent[] = [];
  for (const d of drafts) {
    seq += 1;
    // Always later than everything already seen, so replay order respects cause and effect.
    lastTs = Math.max(now, lastTs + 1);
    events.push({ id: newId(), device, seq, ts: lastTs, vv: { ...vv }, type: d.type, p: d.p } as AppEvent);
    vv[device] = seq;
  }
  return { events, clock: { seq, lastTs, vv } };
}

/** Advance the clock after taking in events from elsewhere. */
export function absorb(clock: Clock, device: string, incoming: readonly AppEvent[]): Clock {
  const vv = { ...clock.vv };
  let lastTs = clock.lastTs;
  for (const e of incoming) {
    if ((vv[e.device] ?? 0) < e.seq) vv[e.device] = e.seq;
    if (e.ts > lastTs) lastTs = e.ts;
  }
  return { seq: Math.max(clock.seq, vv[device] ?? 0), lastTs, vv };
}

/** Events in `incoming` that `have` is missing. Syncing is just this, both ways. */
export function missingFrom(have: readonly AppEvent[], incoming: readonly AppEvent[]): AppEvent[] {
  const ids = new Set(have.map((e) => e.id));
  const out: AppEvent[] = [];
  for (const e of incoming) {
    if (ids.has(e.id)) continue;
    ids.add(e.id);
    out.push(e);
  }
  return out;
}

export const FILE_FORMAT = 'skill-tracker-events';
export const FILE_VERSION = 1;

export interface SyncFile {
  format: typeof FILE_FORMAT;
  version: number;
  exportedAt: number;
  device: string;
  events: AppEvent[];
}

export function buildSyncFile(events: readonly AppEvent[], device: string, now: number): SyncFile {
  return { format: FILE_FORMAT, version: FILE_VERSION, exportedAt: now, device, events: [...events] };
}

function isEnvelope(e: unknown): e is AppEvent {
  if (!e || typeof e !== 'object') return false;
  const o = e as Record<string, unknown>;
  if (typeof o.id !== 'string' || o.id.length === 0 || o.id.length > 128) return false;
  if (!isDeviceId(o.device)) return false;
  if (typeof o.seq !== 'number' || !Number.isInteger(o.seq) || o.seq < 1) return false;
  if (typeof o.ts !== 'number' || !Number.isFinite(o.ts) || o.ts < 0) return false;
  if (typeof o.type !== 'string' || o.type.length === 0) return false;
  if (!o.p || typeof o.p !== 'object' || Array.isArray(o.p)) return false;
  if (!o.vv || typeof o.vv !== 'object' || Array.isArray(o.vv)) return false;
  for (const [d, n] of Object.entries(o.vv as Record<string, unknown>)) {
    if (!isDeviceId(d)) return false;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return false;
  }
  return true;
}

/** Parse an exported file. Throws an Error with a message fit to show the user. */
export function parseSyncFile(text: string): SyncFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (!data || typeof data !== 'object') throw new Error('That file is not a Skill Tracker export.');
  const o = data as Record<string, unknown>;
  if (o.format !== FILE_FORMAT) throw new Error('That file is not a Skill Tracker export.');
  if (typeof o.version !== 'number' || o.version > FILE_VERSION) {
    throw new Error('That file comes from a newer version of Skill Tracker. Update this device first.');
  }
  if (!Array.isArray(o.events)) throw new Error('That file has no event list.');
  const bad = o.events.findIndex((e) => !isEnvelope(e));
  if (bad !== -1) throw new Error(`That file is damaged (event ${bad + 1} is malformed). Nothing was imported.`);
  // Copy only the known envelope fields.
  const events = (o.events as AppEvent[]).map(
    (e) => ({ id: e.id, device: e.device, seq: e.seq, ts: e.ts, vv: { ...e.vv }, type: e.type, p: e.p }) as AppEvent,
  );
  return {
    format: FILE_FORMAT,
    version: o.version,
    exportedAt: typeof o.exportedAt === 'number' ? o.exportedAt : 0,
    device: isDeviceId(o.device) ? o.device : '',
    events,
  };
}
