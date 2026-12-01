import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/reducer';
import { appendDrafts, loadAll, mergeEvents, openDb } from '../src/store/db';

let n = 0;
const fresh = () => openDb(`test-db-${++n}`);

describe('IndexedDB event log', () => {
  it('gives each install a device id and keeps it', async () => {
    const name = `test-db-${++n}`;
    const a = await openDb(name);
    const first = (await loadAll(a)).device;
    a.close();
    const b = await openDb(name);
    expect((await loadAll(b)).device).toBe(first);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    b.close();
  });

  it('appends events with rising sequence numbers and timestamps, and persists them', async () => {
    const db = await fresh();
    const { device } = await loadAll(db);
    const a = await appendDrafts(db, [{ type: 'skill.create', p: { skillId: 's1', name: 'Rust', why: '', tags: [], state: 'active' } }], 1000);
    // Same wall-clock time again: the timestamp still moves forward.
    const b = await appendDrafts(
      db,
      [
        { type: 'skill.set', p: { skillId: 's1', field: 'name', value: 'Rust!' } },
        { type: 'skill.set', p: { skillId: 's1', field: 'why', value: 'Fun' } },
      ],
      1000,
    );
    expect([...a, ...b].map((e) => e.seq)).toEqual([1, 2, 3]);
    expect([...a, ...b].map((e) => e.ts)).toEqual([1000, 1001, 1002]);
    expect(b[1].vv).toEqual({ [device]: 2 });

    const snap = await loadAll(db);
    expect(snap.events).toHaveLength(3);
    expect(snap.lastSyncAt).toBeNull();
    expect(replay(snap.events).skills[0]).toMatchObject({ name: 'Rust!', why: 'Fun' });
    db.close();
  });

  it('two devices swap logs and end up identical; a second import adds nothing', async () => {
    const pc = await fresh();
    const phone = await fresh();
    await appendDrafts(pc, [{ type: 'skill.create', p: { skillId: 's1', name: 'Rust', why: '', tags: [], state: 'active' } }], 1000);
    expect(await mergeEvents(phone, (await loadAll(pc)).events, 2000)).toHaveLength(1);

    await appendDrafts(phone, [{ type: 'skill.set', p: { skillId: 's1', field: 'name', value: 'Rust (phone)' } }], 500);
    await appendDrafts(pc, [{ type: 'skill.set', p: { skillId: 's1', field: 'tags', value: ['code'] } }], 3000);

    expect(await mergeEvents(pc, (await loadAll(phone)).events, 4000)).toHaveLength(1);
    expect(await mergeEvents(phone, (await loadAll(pc)).events, 4000)).toHaveLength(1);
    expect(await mergeEvents(phone, (await loadAll(pc)).events, 5000)).toHaveLength(0);

    const a = await loadAll(pc);
    const b = await loadAll(phone);
    expect(replay(a.events)).toEqual(replay(b.events));
    expect(replay(a.events).skills[0]).toMatchObject({ name: 'Rust (phone)', tags: ['code'] });
    expect(replay(a.events).conflicts).toEqual([]);
    expect(b.lastSyncAt).toBe(5000);

    // The phone's clock was behind (500), but its edit still lands after the create it had seen.
    const phoneEdit = b.events.find((e) => e.device === b.device)!;
    expect(phoneEdit.ts).toBeGreaterThan(1000);
    expect(phoneEdit.vv[a.device]).toBe(1);
    pc.close();
    phone.close();
  });
});
