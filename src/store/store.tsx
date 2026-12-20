import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { buildSyncFile, parseSyncFile, type SyncFile } from '../core/log';
import { replay } from '../core/reducer';
import { photoIds } from '../core/selectors';
import type { AppEvent, AppState, EventDraft } from '../core/types';
import { appendDrafts, loadAll, loadPhoto, markUploaded, mergeEvents, openDb, pendingPhotos, photoKeys, savePhoto, type Db, type NewPhoto } from './db';
import { checkRepo, loadGithub, parseRepo, saveGithub, syncWithGithub, type GithubConfig } from './github';

export interface Cloud {
  /** "owner/repo" of the connected data repo, or null when cloud sync is off. */
  repo: string | null;
  status: 'off' | 'idle' | 'syncing' | 'error';
  error: string | null;
  /** Last successful round trip with the repo, this session. */
  lastAt: number | null;
}

export interface Store {
  state: AppState;
  events: AppEvent[];
  device: string;
  lastSyncAt: number | null;
  /** Current time, refreshed every minute so "2 days ago" labels stay honest. */
  now: number;
  /** Save events, with any new photos they point at. */
  dispatch: (drafts: EventDraft[], photos?: NewPhoto[]) => Promise<void>;
  /** A photo on this device, or null if it has not arrived here. */
  loadPhoto: (id: string) => Promise<Blob | null>;
  /** Goes up whenever photos may have arrived, so missing ones are looked up again. */
  photosVersion: number;
  /** Merge an exported file into this device. Throws an Error with a user-facing message. */
  importFile: (text: string) => Promise<{ added: number; conflicts: number }>;
  /** Snapshot of the whole log, ready to save as a file. */
  exportFile: () => Promise<SyncFile>;
  cloud: Cloud;
  /** Check the repo and token, save them on this device, then sync. Throws an Error with a user-facing message. */
  connectCloud: (repo: string, token: string) => Promise<void>;
  disconnectCloud: () => void;
  syncCloud: () => void;
}

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore must be used inside <StoreProvider>');
  return s;
}

const CHANNEL = 'skill-tracker';
/** Wait this long after the last change before pushing, so a burst of edits is one sync. */
const PUSH_DELAY = 2000;

const repoName = (c: GithubConfig): string => `${c.owner}/${c.repo}`;

interface Loaded {
  events: AppEvent[];
  device: string;
  lastSyncAt: number | null;
}

export function StoreProvider({ children, fallback }: { children: ReactNode; fallback: (error: string | null) => ReactNode }) {
  const dbRef = useRef<Db | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [photosVersion, setPhotosVersion] = useState(0);
  const configRef = useRef<GithubConfig | null>(loadGithub());
  const [cloud, setCloud] = useState<Cloud>(() => {
    const c = configRef.current;
    return { repo: c ? repoName(c) : null, status: c ? 'idle' : 'off', error: null, lastAt: null };
  });
  const syncingRef = useRef(false);
  const againRef = useRef(false);
  const pushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // One round at a time; a request during a round runs one more round after it.
  const syncCloud = useCallback((): void => {
    const config = configRef.current;
    const db = dbRef.current;
    if (!config || !db) return;
    if (syncingRef.current) {
      againRef.current = true;
      return;
    }
    syncingRef.current = true;
    setCloud((c) => ({ ...c, status: 'syncing', error: null }));
    void (async () => {
      try {
        const { device } = await loadAll(db);
        await syncWithGithub(config, {
          device,
          merge: async (incoming) => (await mergeEvents(db, incoming, Date.now())).length,
          load: async () => (await loadAll(db)).events,
          now: Date.now,
          photos: {
            pending: () => pendingPhotos(db),
            uploaded: (id) => markUploaded(db, id),
            missing: async () => {
              const have = new Set(await photoKeys(db));
              return photoIds(replay((await loadAll(db)).events)).filter((id) => !have.has(id));
            },
            save: (id, data) => savePhoto(db, id, data),
          },
        });
        if (dbRef.current !== db) return;
        setLoaded(await loadAll(db));
        setNow(Date.now());
        setPhotosVersion((v) => v + 1);
        channelRef.current?.postMessage('changed');
        if (configRef.current === config) setCloud((c) => ({ ...c, status: 'idle', error: null, lastAt: Date.now() }));
      } catch (e) {
        if (configRef.current === config) setCloud((c) => ({ ...c, status: 'error', error: e instanceof Error ? e.message : String(e) }));
      } finally {
        syncingRef.current = false;
        if (againRef.current) {
          againRef.current = false;
          syncCloud();
        }
      }
    })();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const reload = async (): Promise<void> => {
      if (!dbRef.current) return;
      const snap = await loadAll(dbRef.current);
      if (cancelled) return;
      setLoaded(snap);
      setPhotosVersion((v) => v + 1);
    };
    (async () => {
      try {
        const db = await openDb();
        if (cancelled) {
          db.close();
          return;
        }
        dbRef.current = db;
        await reload();
        syncCloud();
        // Ask the browser not to evict our data under storage pressure.
        void navigator.storage?.persist?.().catch(() => undefined);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();

    // Another window of the app on this device wrote something: pick it up.
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL);
      ch.onmessage = () => void reload();
      channelRef.current = ch;
    }
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    // Coming back to the app (or back online) is when the other device's changes are most likely waiting.
    const onVisible = (): void => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      syncCloud();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', syncCloud);

    return () => {
      cancelled = true;
      clearInterval(tick);
      if (pushTimer.current) clearTimeout(pushTimer.current);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', syncCloud);
      channelRef.current?.close();
      channelRef.current = null;
      dbRef.current?.close();
      dbRef.current = null;
    };
  }, []);

  const dispatch = useCallback(async (drafts: EventDraft[], photos: NewPhoto[] = []) => {
    const db = dbRef.current;
    if (!db || drafts.length === 0) return;
    await appendDrafts(db, drafts, Date.now(), photos);
    setLoaded(await loadAll(db));
    setNow(Date.now());
    channelRef.current?.postMessage('changed');
    if (configRef.current) {
      if (pushTimer.current) clearTimeout(pushTimer.current);
      pushTimer.current = setTimeout(syncCloud, PUSH_DELAY);
    }
  }, [syncCloud]);

  const connectCloud = useCallback(
    async (repo: string, token: string) => {
      const parsed = parseRepo(repo);
      if (!parsed) throw new Error('Enter the repo as owner/name, for example ac0hik/side-quest-data.');
      if (!token.trim()) throw new Error('Paste the access token.');
      const config = { ...parsed, token: token.trim() };
      await checkRepo(config);
      saveGithub(config);
      configRef.current = config;
      setCloud({ repo: repoName(config), status: 'idle', error: null, lastAt: null });
      syncCloud();
    },
    [syncCloud],
  );

  const disconnectCloud = useCallback(() => {
    saveGithub(null);
    configRef.current = null;
    if (pushTimer.current) clearTimeout(pushTimer.current);
    setCloud({ repo: null, status: 'off', error: null, lastAt: null });
  }, []);

  const events = loaded?.events;
  const state = useMemo(() => replay(events ?? []), [events]);

  const importFile = useCallback(async (text: string) => {
    const db = dbRef.current;
    if (!db) throw new Error('Storage is not ready yet.');
    const file = parseSyncFile(text);
    const at = Date.now();
    const added = await mergeEvents(db, file.events, at);
    const snap = await loadAll(db);
    setLoaded(snap);
    setNow(Date.now());
    channelRef.current?.postMessage('changed');
    return { added: added.length, conflicts: replay(snap.events).conflicts.length };
  }, []);

  const getPhoto = useCallback(async (id: string) => (dbRef.current ? loadPhoto(dbRef.current, id) : null), []);

  const exportFile = useCallback(async () => {
    const db = dbRef.current;
    if (!db) throw new Error('Storage is not ready yet.');
    const snap = await loadAll(db);
    return buildSyncFile(snap.events, snap.device, Date.now());
  }, []);

  if (!loaded) return <>{fallback(error)}</>;

  const value: Store = {
    state,
    events: loaded.events,
    device: loaded.device,
    lastSyncAt: loaded.lastSyncAt,
    now,
    dispatch,
    loadPhoto: getPhoto,
    photosVersion,
    importFile,
    exportFile,
    cloud,
    connectCloud,
    disconnectCloud,
    syncCloud,
  };
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
