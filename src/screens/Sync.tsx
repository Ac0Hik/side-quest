import { useState, type FormEvent } from 'react';
import { plural, shortAgo, shortDate } from '../core/format';
import { fieldLabel } from '../core/reducer';
import type { Conflict, DeleteConflict, EventDraft, FieldConflict } from '../core/types';
import { useStore } from '../store/store';
import { BackLink, ConfirmButton, Empty, ScreenHead, SectionLabel } from '../ui/bits';
import { useToast } from '../ui/toast';
import { TransferButtons } from '../ui/transfer';

const VALUE_LABELS: Record<string, string> = {
  wishlist: 'Wishlist',
  active: 'Active',
  paused: 'Paused',
  mastered: 'Mastered',
  dropped: 'Dropped',
  output: 'Output',
  rating: 'Self-rating',
  count: 'Count',
  time: 'Time',
};

function showValue(field: string, value: unknown): string {
  if (Array.isArray(value)) return value.length ? value.join(', ') : '(none)';
  if (field === 'state' || field === 'evidenceType' || field === 'practice') return VALUE_LABELS[String(value)] ?? String(value);
  if (field === 'stallDays') return plural(Number(value), 'day');
  if (field === 'stall') return value === null ? 'Default' : value === 0 ? 'Never' : plural(Number(value), 'day');
  if (field === 'carry') return value ? 'Previous quest' : '0';
  const s = String(value);
  return s === '' ? '(empty)' : s;
}

/** Picking a side is just one more event: it has seen both versions, so it settles them. */
function pickDraft(c: FieldConflict, value: unknown): EventDraft {
  switch (c.entity) {
    case 'skill':
      return { type: 'skill.set', p: { skillId: c.entityId, field: c.field as 'name', value } };
    case 'level':
      return { type: 'level.set', p: { levelId: c.entityId, field: c.field as 'name', value } };
    case 'milestone':
      return { type: 'milestone.set', p: { milestoneId: c.entityId, field: c.field as 'title', value } };
    case 'setting':
      return { type: 'setting.set', p: { key: c.field as 'activeCap', value: value as number } };
  }
}

function deleteDraft(c: DeleteConflict, keep: boolean): EventDraft {
  switch (c.entity) {
    case 'skill':
      return { type: keep ? 'skill.restore' : 'skill.delete', p: { skillId: c.entityId } };
    case 'level':
      return { type: keep ? 'level.restore' : 'level.delete', p: { levelId: c.entityId } };
    case 'milestone':
      return { type: keep ? 'milestone.restore' : 'milestone.delete', p: { milestoneId: c.entityId } };
  }
}

const THING: Record<DeleteConflict['entity'], string> = { skill: 'skill', level: 'level', milestone: 'quest' };

function ConflictCard({ c }: { c: Conflict }) {
  const { dispatch, device } = useStore();
  const flash = useToast();
  const where = (d: string): string => (d === device ? 'THIS DEVICE' : 'OTHER DEVICE');
  const resolve = (draft: EventDraft): void => void dispatch([draft]).then(() => flash('Conflict resolved'));

  if (c.kind === 'field') {
    return (
      <div className="flat-card conflict">
        <div>
          <p className="mono-label warn">{fieldLabel(c.field).toUpperCase()} CHANGED ON BOTH DEVICES</p>
          <p className="conflict-label">{c.label}</p>
        </div>
        <div className="conflict-options">
          {c.options.map((o) => (
            <div key={o.eventId} className="conflict-option">
              <p className="mono-label">
                {where(o.device)} · {shortDate(o.ts)}
              </p>
              <p className="conflict-value">{showValue(c.field, o.value)}</p>
              <button type="button" className="btn-outline" onClick={() => resolve(pickDraft(c, o.value))}>
                KEEP THIS
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const thing = THING[c.entity];
  return (
    <div className="flat-card conflict">
      <div>
        <p className="mono-label warn">
          DELETED ON {where(c.deletedOn)} · PROGRESS LOGGED ON THE OTHER
        </p>
        <p className="conflict-label">{c.label}</p>
        <p className="muted small">
          This {thing} was deleted on {shortDate(c.deletedAt)}, but it has {plural(c.evidence.length, 'log')} the deleting device had not seen.
        </p>
      </div>
      <div className="btn-row">
        <button type="button" className="btn-outline grow" onClick={() => resolve(deleteDraft(c, true))}>
          KEEP {thing.toUpperCase()} + EVIDENCE
        </button>
        <button type="button" className="btn-ghost btn-danger grow" onClick={() => resolve(deleteDraft(c, false))}>
          CONFIRM DELETE
        </button>
      </div>
    </div>
  );
}

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

function CloudSync() {
  const { cloud, connectCloud, disconnectCloud, syncCloud, now } = useStore();
  const flash = useToast();
  const [repo, setRepo] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await connectCloud(repo, token);
      setToken('');
      flash('Connected to GitHub');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect.');
    } finally {
      setBusy(false);
    }
  };

  if (cloud.repo === null) {
    return (
      <form className="stack-md" onSubmit={(e) => void connect(e)}>
        <ol className="steps">
          <li>
            On GitHub, create a <strong>private</strong> repo for your data, for example <code>side-quest-data</code>.
          </li>
          <li>
            <a href={TOKEN_URL} target="_blank" rel="noreferrer">
              Create a fine-grained token
            </a>
            : under <em>Only select repositories</em> pick that repo, and set <em>Contents</em> to <em>Read and write</em>.
          </li>
          <li>Paste both here, then do the same on your other device.</li>
        </ol>
        <label className="field">
          <span className="mono-label">DATA REPO</span>
          <input type="text" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/side-quest-data" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </label>
        <label className="field">
          <span className="mono-label">ACCESS TOKEN</span>
          <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" autoComplete="off" spellCheck={false} />
        </label>
        <button type="submit" className="btn-outline" disabled={busy}>
          {busy ? 'CHECKING…' : 'CONNECT'}
        </button>
        {error && (
          <p className="warn-box" role="alert">
            {error}
          </p>
        )}
        <p className="muted small">The token is saved on this device only. It is never part of the app, the website or your synced data.</p>
      </form>
    );
  }

  const status =
    cloud.status === 'syncing' ? 'SYNCING…' : cloud.status === 'error' ? 'SYNC FAILED' : cloud.lastAt === null ? 'CONNECTED' : `SYNCED ${shortAgo(cloud.lastAt, now)}`;
  return (
    <div className="stack-md">
      <div className="flat-card setting-row">
        <span>{cloud.repo}</span>
        <span className={cloud.status === 'error' ? 'mono-label warn' : 'mono-label'}>{status}</span>
      </div>
      {cloud.error && (
        <p className="warn-box" role="alert">
          {cloud.error}
        </p>
      )}
      <div className="btn-row">
        <button type="button" className="btn-outline grow" onClick={syncCloud} disabled={cloud.status === 'syncing'}>
          SYNC NOW
        </button>
      </div>
      <p className="muted small">Syncs on its own when the app opens, when you come back to it, and a moment after each change. Proof photos sync too, into a photos folder in the repo.</p>
      <ConfirmButton label="DISCONNECT" confirmLabel="TAP AGAIN TO DISCONNECT" onConfirm={disconnectCloud} />
    </div>
  );
}

export function Sync() {
  const { state, events, device, lastSyncAt, now } = useStore();
  const conflicts = state.conflicts;

  return (
    <div className="stack narrow">
      <BackLink to={{ name: 'config' }}>CONFIG</BackLink>
      <ScreenHead kicker={`// THIS DEVICE · ${device.slice(0, 8).toUpperCase()}`} title="Sync" />

      <div className="stat-grid">
        <div className="flat-card">
          <p className="stat-num stat-sm">{lastSyncAt === null ? 'NEVER' : shortAgo(lastSyncAt, now)}</p>
          <p className="stat-label">LAST MERGE</p>
        </div>
        <div className="flat-card">
          <p className="stat-num stat-sm">{events.length}</p>
          <p className="stat-label">CHANGES IN LOG</p>
        </div>
      </div>

      <SectionLabel>CLOUD SYNC · GITHUB</SectionLabel>
      <CloudSync />

      <SectionLabel>MANUAL SYNC · FILE</SectionLabel>
      <ol className="steps">
        <li>Export a sync file here and send it to the other device (AirDrop, iCloud, USB).</li>
        <li>Import it there. That device now has everything from this one.</li>
        <li>Export there and import here to bring its changes back.</li>
      </ol>
      <TransferButtons exportLabel="EXPORT SYNC FILE" importLabel="IMPORT SYNC FILE" />
      <p className="muted small">Importing only adds what is missing, so the same file can be imported twice without harm. Sync files carry your logs, not proof photos; those only travel through cloud sync.</p>

      <SectionLabel>CONFLICTS · {conflicts.length}</SectionLabel>
      {conflicts.map((c) => (
        <ConflictCard key={c.key} c={c} />
      ))}
      {conflicts.length === 0 && <Empty>No conflicts. Progress logged on both devices merges on its own.</Empty>}
    </div>
  );
}
