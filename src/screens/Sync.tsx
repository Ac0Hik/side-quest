import { plural, shortAgo, shortDate } from '../core/format';
import { fieldLabel } from '../core/reducer';
import type { Conflict, DeleteConflict, EventDraft, FieldConflict } from '../core/types';
import { useStore } from '../store/store';
import { BackLink, Empty, ScreenHead, SectionLabel } from '../ui/bits';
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
};

function showValue(field: string, value: unknown): string {
  if (Array.isArray(value)) return value.length ? value.join(', ') : '(none)';
  if (field === 'state' || field === 'evidenceType') return VALUE_LABELS[String(value)] ?? String(value);
  if (field === 'target') return `${String(value)}/10`;
  if (field === 'stallDays') return plural(Number(value), 'day');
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
          <p className="stat-label">LAST IMPORT</p>
        </div>
        <div className="flat-card">
          <p className="stat-num stat-sm">{events.length}</p>
          <p className="stat-label">CHANGES IN LOG</p>
        </div>
      </div>

      <SectionLabel>SYNC NOW</SectionLabel>
      <ol className="steps">
        <li>Export a sync file here and send it to the other device (AirDrop, iCloud, USB).</li>
        <li>Import it there. That device now has everything from this one.</li>
        <li>Export there and import here to bring its changes back.</li>
      </ol>
      <TransferButtons exportLabel="EXPORT SYNC FILE" importLabel="IMPORT SYNC FILE" />
      <p className="muted small">Importing only adds what is missing, so the same file can be imported twice without harm.</p>

      <SectionLabel>CONFLICTS · {conflicts.length}</SectionLabel>
      {conflicts.map((c) => (
        <ConflictCard key={c.key} c={c} />
      ))}
      {conflicts.length === 0 && <Empty>No conflicts. Progress logged on both devices merges on its own.</Empty>}
    </div>
  );
}
