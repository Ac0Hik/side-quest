// IndexedDB persistence for the event log. Events are only ever added.
// The clock is updated in the same transaction as the events it stamps, so two
// open windows on one device can never hand out the same sequence number.

import { openDB, type IDBPDatabase } from 'idb';
import { absorb, EMPTY_CLOCK, missingFrom, stamp, type Clock } from '../core/log';
import type { AppEvent, EventDraft } from '../core/types';

const DB_NAME = 'skill-tracker';
const DB_VERSION = 1;
const EVENTS = 'events';
const META = 'meta';

export type Db = IDBPDatabase;

export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // randomUUID needs a secure context; this covers plain-http dev on a LAN.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export async function openDb(name = DB_NAME): Promise<Db> {
  const db = await openDB(name, DB_VERSION, {
    upgrade(d) {
      if (!d.objectStoreNames.contains(EVENTS)) d.createObjectStore(EVENTS, { keyPath: 'id' });
      if (!d.objectStoreNames.contains(META)) d.createObjectStore(META);
    },
  });
  // The device id lives next to the events: if the browser ever wipes storage,
  // the device comes back with a fresh id and a fresh sequence.
  const tx = db.transaction(META, 'readwrite');
  if (!(await tx.store.get('device'))) await tx.store.put(newId(), 'device');
  await tx.done;
  return db;
}

export interface Snapshot {
  events: AppEvent[];
  device: string;
  /** Last time events from another device were merged in. */
  lastSyncAt: number | null;
}

export async function loadAll(db: Db): Promise<Snapshot> {
  const tx = db.transaction([EVENTS, META], 'readonly');
  const [events, device, lastSyncAt] = await Promise.all([
    tx.objectStore(EVENTS).getAll() as Promise<AppEvent[]>,
    tx.objectStore(META).get('device') as Promise<string>,
    tx.objectStore(META).get('lastSyncAt') as Promise<number | undefined>,
    tx.done,
  ]);
  return { events, device, lastSyncAt: lastSyncAt ?? null };
}

/** Stamp drafts and append them. Returns the events that were written. */
export async function appendDrafts(db: Db, drafts: readonly EventDraft[], now: number): Promise<AppEvent[]> {
  if (drafts.length === 0) return [];
  const tx = db.transaction([EVENTS, META], 'readwrite');
  const meta = tx.objectStore(META);
  const device = (await meta.get('device')) as string;
  const clock = ((await meta.get('clock')) as Clock | undefined) ?? EMPTY_CLOCK;
  const stamped = stamp(drafts, device, clock, now, newId);
  await Promise.all([
    ...stamped.events.map((e) => tx.objectStore(EVENTS).add(e)),
    meta.put(stamped.clock, 'clock'),
    tx.done,
  ]);
  return stamped.events;
}

/** Add the events this device is missing. Returns only the ones that were new. */
export async function mergeEvents(db: Db, incoming: readonly AppEvent[], now: number): Promise<AppEvent[]> {
  const tx = db.transaction([EVENTS, META], 'readwrite');
  const meta = tx.objectStore(META);
  const store = tx.objectStore(EVENTS);
  const device = (await meta.get('device')) as string;
  const clock = ((await meta.get('clock')) as Clock | undefined) ?? EMPTY_CLOCK;
  const have = (await store.getAll()) as AppEvent[];
  const added = missingFrom(have, incoming);
  await Promise.all([
    ...added.map((e) => store.add(e)),
    meta.put(absorb(clock, device, added), 'clock'),
    meta.put(now, 'lastSyncAt'),
    tx.done,
  ]);
  return added;
}
