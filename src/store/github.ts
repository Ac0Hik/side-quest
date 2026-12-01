// Cloud sync through a private GitHub repo. The repo holds one file: the same
// sync file the manual export produces. Each device pulls it, merges what it is
// missing, and pushes the file back when the file is the one missing events.
// The repo and token are kept per device in localStorage, never in the event log.

import { buildSyncFile, missingFrom, parseSyncFile } from '../core/log';
import type { AppEvent } from '../core/types';

export interface GithubConfig {
  owner: string;
  repo: string;
  token: string;
}

const STORAGE_KEY = 'skill-tracker.github';
export const REMOTE_PATH = 'skill-tracker-events.json';
const API = 'https://api.github.com';
const NAME = /^[A-Za-z0-9_.-]{1,100}$/;

export function loadGithub(): GithubConfig | null {
  try {
    const o = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<GithubConfig> | null;
    if (!o || typeof o.owner !== 'string' || typeof o.repo !== 'string' || typeof o.token !== 'string') return null;
    return { owner: o.owner, repo: o.repo, token: o.token };
  } catch {
    return null;
  }
}

export function saveGithub(config: GithubConfig | null): void {
  try {
    if (config) localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private mode etc.: sync still works until the app is closed.
  }
}

/** Accepts "owner/repo" or a github.com URL. */
export function parseRepo(text: string): { owner: string; repo: string } | null {
  const m = /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(text.trim());
  if (!m || !NAME.test(m[1]) || !NAME.test(m[2])) return null;
  return { owner: m[1], repo: m[2] };
}

type Fetch = typeof fetch;

/** The remote file changed between our pull and our push. */
class StaleError extends Error {}

function explain(status: number): string {
  switch (status) {
    case 401:
      return 'GitHub rejected the token. It may have expired or been revoked.';
    case 403:
      return 'The token is not allowed to do this. Give it "Contents: Read and write" on the data repo.';
    case 404:
      return 'Repo not found. Check the name, and that the token has access to it.';
    default:
      return `GitHub answered with an error (${status}). Try again later.`;
  }
}

async function call(config: GithubConfig, path: string, f: Fetch, init: RequestInit = {}): Promise<Response> {
  try {
    return await f(`${API}/repos/${config.owner}/${config.repo}${path}`, {
      ...init,
      // GitHub marks API answers cacheable for a minute; a stale pull would miss changes.
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${config.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new Error('Could not reach GitHub. Sync will retry when you are back online.');
  }
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Refuse public repos: the data file would be readable by anyone. */
export async function checkRepo(config: GithubConfig, f: Fetch = fetch): Promise<void> {
  const res = await call(config, '', f);
  if (!res.ok) throw new Error(explain(res.status));
  const info = (await res.json()) as { private?: boolean };
  if (info.private !== true) throw new Error('That repo is public. Use a private repo so only you can read your data.');
}

async function pull(config: GithubConfig, f: Fetch): Promise<{ text: string | null; sha: string | null }> {
  const res = await call(config, `/contents/${REMOTE_PATH}`, f);
  if (res.status === 404) return { text: null, sha: null };
  if (!res.ok) throw new Error(explain(res.status));
  const file = (await res.json()) as { sha: string; content?: string; encoding?: string };
  if (file.encoding === 'base64' && file.content) return { text: fromBase64(file.content), sha: file.sha };
  // Files over 1 MB come back without content; the blob endpoint has no such limit.
  const blob = await call(config, `/git/blobs/${file.sha}`, f);
  if (!blob.ok) throw new Error(explain(blob.status));
  const { content } = (await blob.json()) as { content: string };
  return { text: fromBase64(content), sha: file.sha };
}

async function push(config: GithubConfig, text: string, sha: string | null, device: string, f: Fetch): Promise<void> {
  const body = JSON.stringify({ message: `Sync from ${device.slice(0, 8)}`, content: toBase64(text), ...(sha ? { sha } : {}) });
  const res = await call(config, `/contents/${REMOTE_PATH}`, f, { method: 'PUT', body });
  if (res.status === 409 || res.status === 422) throw new StaleError();
  if (!res.ok) throw new Error(explain(res.status));
}

export interface SyncIo {
  device: string;
  /** Add remote events this device is missing; returns how many were new. */
  merge: (events: AppEvent[]) => Promise<number>;
  /** Every event this device has, after the merge. */
  load: () => Promise<AppEvent[]>;
  now: () => number;
  fetch?: Fetch;
}

/** One full round: pull, merge, push if needed. Returns how many events came in. */
export async function syncWithGithub(config: GithubConfig, io: SyncIo): Promise<number> {
  const f = io.fetch ?? fetch;
  let added = 0;
  // Another device pushing between our pull and push makes the push stale: go again.
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await pull(config, f);
    const remoteEvents = remote.text === null ? [] : parseSyncFile(remote.text).events;
    if (remoteEvents.length > 0) added += await io.merge(remoteEvents);
    const local = await io.load();
    if (missingFrom(remoteEvents, local).length === 0) return added;
    try {
      await push(config, JSON.stringify(buildSyncFile(local, io.device, io.now())), remote.sha, io.device, f);
      return added;
    } catch (e) {
      if (!(e instanceof StaleError)) throw e;
    }
  }
  throw new Error('Another device kept syncing at the same time. Try again in a moment.');
}
