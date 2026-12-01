// Cloud sync against a fake GitHub contents API: devices meet only through the repo file.

import { describe, expect, it } from 'vitest';
import { buildSyncFile, parseSyncFile } from '../src/core/log';
import { checkRepo, parseRepo, syncWithGithub, type SyncIo } from '../src/store/github';
import { Device, seedSpanish } from './helpers';

const config = { owner: 'me', repo: 'data', token: 't0ken' };

/** Just enough of api.github.com: repo info, one file, sha checks on write. */
function fakeGithub(opts: { private?: boolean; status?: number; inlineLimit?: number } = {}) {
  const repo = {
    text: null as string | null,
    sha: 1,
    puts: 0,
    /** Runs right before a PUT is applied, to simulate another device racing us. */
    beforePut: null as null | (() => void),
  };
  const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
  const f = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer t0ken');
    if (opts.status) return json({}, opts.status);
    const path = new URL(String(input)).pathname;
    if (path === '/repos/me/data') return json({ private: opts.private ?? true });
    if (path === `/repos/me/data/git/blobs/${repo.sha}`) return json({ content: Buffer.from(repo.text ?? '').toString('base64') });
    if (path !== '/repos/me/data/contents/skill-tracker-events.json') return json({}, 404);
    if (init.method === 'PUT') {
      repo.beforePut?.();
      const body = JSON.parse(String(init.body)) as { content: string; sha?: string };
      if ((body.sha ?? null) !== (repo.text === null ? null : String(repo.sha))) return json({}, 409);
      repo.text = Buffer.from(body.content, 'base64').toString('utf8');
      repo.sha += 1;
      repo.puts += 1;
      return json({});
    }
    if (repo.text === null) return json({}, 404);
    const big = repo.text.length > (opts.inlineLimit ?? Infinity);
    return json({ sha: String(repo.sha), encoding: big ? 'none' : 'base64', content: big ? '' : Buffer.from(repo.text).toString('base64') });
  };
  return { repo, fetch: f as typeof fetch };
}

function io(d: Device, f: typeof fetch): SyncIo {
  return {
    device: d.id,
    merge: async (events) => d.pull({ events } as Device),
    load: async () => d.events,
    now: () => d.now,
    fetch: f,
  };
}

describe('parseRepo', () => {
  it('reads owner/repo and GitHub URLs', () => {
    expect(parseRepo('ac0hik/side-quest-data')).toEqual({ owner: 'ac0hik', repo: 'side-quest-data' });
    expect(parseRepo(' https://github.com/Ac0Hik/data.git ')).toEqual({ owner: 'Ac0Hik', repo: 'data' });
    expect(parseRepo('github.com/a/b/')).toEqual({ owner: 'a', repo: 'b' });
  });

  it('rejects anything else', () => {
    expect(parseRepo('')).toBeNull();
    expect(parseRepo('just-a-name')).toBeNull();
    expect(parseRepo('a/b/c')).toBeNull();
  });
});

describe('checkRepo', () => {
  it('accepts a private repo', async () => {
    await expect(checkRepo(config, fakeGithub().fetch)).resolves.toBeUndefined();
  });

  it('refuses a public repo', async () => {
    await expect(checkRepo(config, fakeGithub({ private: false }).fetch)).rejects.toThrow(/public/);
  });

  it('explains a bad token', async () => {
    await expect(checkRepo(config, fakeGithub({ status: 401 }).fetch)).rejects.toThrow(/rejected the token/);
  });
});

describe('syncWithGithub', () => {
  it('first device fills the empty repo; the second gets everything from it', async () => {
    const gh = fakeGithub();
    const pc = new Device('pc');
    const phone = new Device('phone');
    seedSpanish(pc);

    expect(await syncWithGithub(config, io(pc, gh.fetch))).toBe(0);
    expect(parseSyncFile(gh.repo.text!).events).toHaveLength(pc.events.length);

    expect(await syncWithGithub(config, io(phone, gh.fetch))).toBe(pc.events.length);
    expect(phone.state).toEqual(pc.state);
    expect(gh.repo.puts).toBe(1);
  });

  it('changes on both devices meet in the repo', async () => {
    const gh = fakeGithub();
    const pc = new Device('pc');
    const phone = new Device('phone');
    const ids = seedSpanish(pc);
    await syncWithGithub(config, io(pc, gh.fetch));
    await syncWithGithub(config, io(phone, gh.fetch));

    phone.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 8, target: 7 } });
    pc.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'why', value: 'Moving to Madrid' } });
    await syncWithGithub(config, io(phone, gh.fetch));
    await syncWithGithub(config, io(pc, gh.fetch));
    await syncWithGithub(config, io(phone, gh.fetch));

    expect(phone.events).toHaveLength(pc.events.length);
    expect(phone.state).toEqual(pc.state);
    expect(pc.state.conflicts).toEqual([]);
  });

  it('does not write when the repo already has everything', async () => {
    const gh = fakeGithub();
    const pc = new Device('pc');
    seedSpanish(pc);
    await syncWithGithub(config, io(pc, gh.fetch));
    await syncWithGithub(config, io(pc, gh.fetch));
    expect(gh.repo.puts).toBe(1);
  });

  it('when another device writes first, pulls again and keeps both sides', async () => {
    const gh = fakeGithub();
    const pc = new Device('pc');
    const phone = new Device('phone');
    seedSpanish(pc);
    phone.do({ type: 'skill.create', p: { skillId: 'gt', name: 'Guitar', why: '', tags: [], state: 'wishlist' } });

    // The phone's write lands between the pc's pull and the pc's push.
    gh.repo.beforePut = () => {
      gh.repo.beforePut = null;
      gh.repo.text = JSON.stringify(buildSyncFile(phone.events, phone.id, phone.now));
      gh.repo.sha += 1;
    };

    await syncWithGithub(config, io(pc, gh.fetch));
    await syncWithGithub(config, io(phone, gh.fetch));

    const remote = parseSyncFile(gh.repo.text!).events;
    expect(remote).toHaveLength(pc.events.length);
    expect(pc.state.skills.map((s) => s.name).sort()).toEqual(['Guitar', 'Spanish']);
    expect(phone.state).toEqual(pc.state);
  });

  it('reads files too big to come back inline', async () => {
    const gh = fakeGithub({ inlineLimit: 10 });
    const pc = new Device('pc');
    const phone = new Device('phone');
    seedSpanish(pc);
    await syncWithGithub(config, io(pc, gh.fetch));
    await syncWithGithub(config, io(phone, gh.fetch));
    expect(phone.state).toEqual(pc.state);
  });

  it('keeps non-ASCII text intact through base64', async () => {
    const gh = fakeGithub();
    const pc = new Device('pc');
    const phone = new Device('phone');
    pc.do({ type: 'skill.create', p: { skillId: 'es', name: 'Español 日本語 ✓', why: '', tags: [], state: 'active' } });
    await syncWithGithub(config, io(pc, gh.fetch));
    await syncWithGithub(config, io(phone, gh.fetch));
    expect(phone.state.skills[0].name).toBe('Español 日本語 ✓');
  });
});
