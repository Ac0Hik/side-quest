// IndexedDB persistence for the event log. Events are only ever added.
// The clock is updated in the same transaction as the events it stamps, so two
// open windows on one device can never hand out the same sequence number.
// Photos live in their own store, keyed by the id the log points at, so the
// log (and every sync file) stays small text.

import { openDB, type IDBPDatabase } from 'idb';
import { absorb, EMPTY_CLOCK, missingFrom, stamp, type Clock } from '../core/log';
import type { AppEvent, EventDraft } from '../core/types';

const DB_NAME = 'skill-tracker';
const DB_VERSION = 2;
const EVENTS = 'events';
const META = 'meta';
const PHOTOS = 'photos';

/** A photo to store with the log that points at it. */
export interface NewPhoto {
  id: string;
  blob: Blob;
}

/** Stored as bytes, not a Blob: some browsers have trouble keeping Blobs in IndexedDB. */
interface StoredPhoto {
  data: ArrayBuffer;
  type: string;
  /** Already in the cloud repo, or came from it. */
  uploaded: boolean;
}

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
      if (!d.objectStoreNames.contains(PHOTOS)) d.createObjectStore(PHOTOS);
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

function blobBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
}

/**
 * Stamp drafts and append them, with any photos they point at, all in one
 * transaction: a log is never saved without its photos. Returns the events written.
 */
export async function appendDrafts(db: Db, drafts: readonly EventDraft[], now: number, photos: readonly NewPhoto[] = []): Promise<AppEvent[]> {
  if (drafts.length === 0) return [];
  // Read the photos first: a transaction closes if it waits on anything but IndexedDB.
  const stored = await Promise.all(photos.map(async (p) => ({ id: p.id, data: await blobBytes(p.blob), type: p.blob.type || 'image/jpeg' })));
  const tx = db.transaction([EVENTS, META, PHOTOS], 'readwrite');
  const meta = tx.objectStore(META);
  const device = (await meta.get('device')) as string;
  const clock = ((await meta.get('clock')) as Clock | undefined) ?? EMPTY_CLOCK;
  const stamped = stamp(drafts, device, clock, now, newId);
  await Promise.all([
    ...stamped.events.map((e) => tx.objectStore(EVENTS).add(e)),
    ...stored.map((p) => tx.objectStore(PHOTOS).put({ data: p.data, type: p.type, uploaded: false } satisfies StoredPhoto, p.id)),
    meta.put(stamped.clock, 'clock'),
    tx.done,
  ]);
  return stamped.events;
}

/** A photo on this device, or null if it is not here (yet). */
export async function loadPhoto(db: Db, id: string): Promise<Blob | null> {
  const p = (await db.get(PHOTOS, id)) as StoredPhoto | undefined;
  return p ? new Blob([p.data], { type: p.type }) : null;
}

/** Ids of every photo on this device. */
export async function photoKeys(db: Db): Promise<string[]> {
  return (await db.getAllKeys(PHOTOS)) as string[];
}

/** Photos taken here that the cloud repo does not have yet. */
export async function pendingPhotos(db: Db): Promise<{ id: string; data: Uint8Array }[]> {
  const tx = db.transaction(PHOTOS, 'readonly');
  const out: { id: string; data: Uint8Array }[] = [];
  for (let c = await tx.store.openCursor(); c; c = await c.continue()) {
    const p = c.value as StoredPhoto;
    if (!p.uploaded) out.push({ id: c.key as string, data: new Uint8Array(p.data) });
  }
  await tx.done;
  return out;
}

export async function markUploaded(db: Db, id: string): Promise<void> {
  const tx = db.transaction(PHOTOS, 'readwrite');
  const p = (await tx.store.get(id)) as StoredPhoto | undefined;
  if (p) await tx.store.put({ ...p, uploaded: true }, id);
  await tx.done;
}

/** Keep a photo that came from the cloud repo. */
export async function savePhoto(db: Db, id: string, data: Uint8Array, type = 'image/jpeg'): Promise<void> {
  const copy = data.slice().buffer;
  await db.put(PHOTOS, { data: copy, type, uploaded: true } satisfies StoredPhoto, id);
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
