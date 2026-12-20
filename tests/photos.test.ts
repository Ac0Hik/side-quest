// Proof photos: ids in the log, pictures beside it on the device and in the repo.

import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/reducer';
import { photoIds } from '../src/core/selectors';
import { appendDrafts, loadAll, loadPhoto, markUploaded, openDb, pendingPhotos, photoKeys, savePhoto } from '../src/store/db';
import { syncWithGithub, type SyncIo } from '../src/store/github';
import { Device, seedSpanish } from './helpers';

const proof = (d: Device, m: string) => d.state.skills[0].levels.flatMap((l) => l.milestones).find((x) => x.id === m)!;

describe('photo proof in the log', () => {
  it('a photo alone proves an output quest; bad photo ids are refused', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: '', photos: ['bad/../id'] } });
    expect(proof(d, ids.m2).done).toBe(false);
    d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: '', photos: [] } });
    expect(proof(d, ids.m2).done).toBe(false);
    d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: '', photos: ['ph-1', 'ph-2', 'ph-1'] } });
    const m = proof(d, ids.m2);
    expect(m.done).toBe(true);
    expect(m.evidence[0].photos).toEqual(['ph-1', 'ph-2']);
    expect(photoIds(d.state)).toEqual(['ph-1', 'ph-2']);
  });

  it('logs without photos have no photos field, as before', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: 'Done' } });
    expect(proof(d, ids.m2).evidence[0]).not.toHaveProperty('photos');
  });

  it('a fix replaces the photo list, but never leaves a log with no proof at all', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    const [log] = d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: '', photos: ['ph-1'] } });
    d.do({ type: 'evidence.edit', p: { evidenceId: log.id, photos: [] } });
    expect(proof(d, ids.m2).evidence[0].photos).toEqual(['ph-1']);
    d.do({ type: 'evidence.edit', p: { evidenceId: log.id, photos: [], note: 'Filmed it' } });
    expect(proof(d, ids.m2).evidence[0]).toMatchObject({ note: 'Filmed it' });
    expect(proof(d, ids.m2).evidence[0]).not.toHaveProperty('photos');
    d.do({ type: 'evidence.edit', p: { evidenceId: log.id, photos: ['ph-2', 'ph-3'] } });
    expect(proof(d, ids.m2).evidence[0].photos).toEqual(['ph-2', 'ph-3']);
  });
});

let n = 0;
const fresh = () => openDb(`photo-db-${++n}`);
const jpeg = (byte: number) => new Blob([new Uint8Array([0xff, 0xd8, byte])], { type: 'image/jpeg' });

describe('photo storage', () => {
  it('saves photos in the same write as the log, and tracks what is uploaded', async () => {
    const db = await fresh();
    await appendDrafts(db, [{ type: 'skill.create', p: { skillId: 's1', name: 'Art', why: '', tags: [], state: 'active' } }], 1000, [
      { id: 'ph-1', blob: jpeg(1) },
      { id: 'ph-2', blob: jpeg(2) },
    ]);
    expect((await loadAll(db)).events).toHaveLength(1);
    expect((await photoKeys(db)).sort()).toEqual(['ph-1', 'ph-2']);
    const back = await loadPhoto(db, 'ph-2');
    expect(back?.type).toBe('image/jpeg');
    expect([...new Uint8Array(await back!.arrayBuffer())]).toEqual([0xff, 0xd8, 2]);
    expect(await loadPhoto(db, 'nope')).toBeNull();

    expect((await pendingPhotos(db)).map((p) => p.id).sort()).toEqual(['ph-1', 'ph-2']);
    await markUploaded(db, 'ph-1');
    await savePhoto(db, 'ph-3', new Uint8Array([9]));
    expect((await pendingPhotos(db)).map((p) => p.id)).toEqual(['ph-2']);
    db.close();
  });
});

/** api.github.com for the data file and the photos folder. */
function fakeRepo() {
  const files = new Map<string, string>();
  let sha = 0;
  const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
  const f = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const path = decodeURIComponent(new URL(String(input)).pathname).replace('/repos/me/data/contents/', '');
    if (init.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as { content: string; sha?: string };
      if (files.has(path) && !body.sha) return json({}, 422);
      files.set(path, body.content);
      sha += 1;
      return json({});
    }
    const content = files.get(path);
    return content === undefined ? json({}, 404) : json({ sha: String(++sha), encoding: 'base64', content });
  };
  return { files, fetch: f as typeof fetch };
}

/** A device with its photo store in memory. */
function device(id: string, f: typeof fetch) {
  const d = new Device(id);
  const photos = new Map<string, { data: Uint8Array; uploaded: boolean }>();
  const io: SyncIo = {
    device: id,
    merge: async (events) => d.pull({ events } as Device),
    load: async () => d.events,
    now: () => d.now,
    fetch: f,
    photos: {
      pending: async () => [...photos].filter(([, p]) => !p.uploaded).map(([pid, p]) => ({ id: pid, data: p.data })),
      uploaded: async (pid) => void (photos.get(pid)!.uploaded = true),
      missing: async () => photoIds(replay(d.events)).filter((pid) => !photos.has(pid)),
      save: async (pid, data) => void photos.set(pid, { data, uploaded: true }),
    },
  };
  return { d, photos, io };
}

describe('photo sync through GitHub', () => {
  it('uploads new photos once and the other device downloads the ones its logs point at', async () => {
    const repo = fakeRepo();
    const config = { owner: 'me', repo: 'data', token: 't' };
    const pc = device('pc', repo.fetch);
    const phone = device('phone', repo.fetch);
    const ids = seedSpanish(phone.d);
    phone.d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: '', photos: ['ph-1'] } });
    phone.photos.set('ph-1', { data: new Uint8Array([1, 2, 3]), uploaded: false });
    // A photo nobody uploaded yet: the other device just skips it for now.
    phone.d.do({ type: 'milestone.complete', p: { milestoneId: ids.m2, link: '', note: '', photos: ['ph-lost'] } });

    await syncWithGithub(config, phone.io);
    expect([...repo.files.keys()].sort()).toEqual(['photos/ph-1.jpg', 'skill-tracker-events.json']);
    expect(phone.photos.get('ph-1')!.uploaded).toBe(true);

    await syncWithGithub(config, pc.io);
    expect(proof(pc.d, ids.m2).done).toBe(true);
    expect([...pc.photos.get('ph-1')!.data]).toEqual([1, 2, 3]);
    expect(pc.photos.has('ph-lost')).toBe(false);

    // An upload whose answer was lost is retried; the repo already has it, which counts as done.
    phone.photos.get('ph-1')!.uploaded = false;
    await syncWithGithub(config, phone.io);
    expect(phone.photos.get('ph-1')!.uploaded).toBe(true);
  });
});
