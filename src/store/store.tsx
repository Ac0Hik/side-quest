import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { buildSyncFile, parseSyncFile, type SyncFile } from '../core/log';
import { replay } from '../core/reducer';
import type { AppEvent, AppState, EventDraft } from '../core/types';
import { appendDrafts, loadAll, mergeEvents, openDb, type Db } from './db';

export interface Store {
  state: AppState;
  events: AppEvent[];
  device: string;
  lastSyncAt: number | null;
  /** Current time, refreshed every minute so "2 days ago" labels stay honest. */
  now: number;
  dispatch: (drafts: EventDraft[]) => Promise<void>;
  /** Merge an exported file into this device. Throws an Error with a user-facing message. */
  importFile: (text: string) => Promise<{ added: number; conflicts: number }>;
  /** Snapshot of the whole log, ready to save as a file. */
  exportFile: () => Promise<SyncFile>;
}

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore must be used inside <StoreProvider>');
  return s;
}

const CHANNEL = 'skill-tracker';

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

  useEffect(() => {
    let cancelled = false;
    const reload = async (): Promise<void> => {
      if (!dbRef.current) return;
      const snap = await loadAll(dbRef.current);
      if (!cancelled) setLoaded(snap);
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
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
      channelRef.current?.close();
      channelRef.current = null;
      dbRef.current?.close();
      dbRef.current = null;
    };
  }, []);

  const dispatch = useCallback(async (drafts: EventDraft[]) => {
    const db = dbRef.current;
    if (!db || drafts.length === 0) return;
    await appendDrafts(db, drafts, Date.now());
    setLoaded(await loadAll(db));
    setNow(Date.now());
    channelRef.current?.postMessage('changed');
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
    importFile,
    exportFile,
  };
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
