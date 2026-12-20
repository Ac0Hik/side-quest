import { useEffect, useMemo, useRef, useState } from 'react';
import { dayKey, dayToAt, duration, plural, practiceAmount, safeUrl, shortDate } from '../core/format';
import { COUNT_MAX, MINUTES_MAX, RATING_MAX, RATING_MIN } from '../core/reducer';
import { DAY, historyEntries, proofLabel, type HistoryEntry } from '../core/selectors';
import type { EventDraft, Skill } from '../core/types';
import { useStore } from '../store/store';
import { BackLink, ConfirmButton, DayField, Empty, ScreenHead, Segmented } from '../ui/bits';
import { PhotoField, PhotoStrip, usePickedPhotos } from '../ui/photos';
import { useToast } from '../ui/toast';

type Kind = 'all' | 'practice' | 'quest';
type Range = '7' | '30' | 'all' | 'custom';
type Order = 'new' | 'old';

const PAGE = 30;

/** "NOV 11", or "NOV 11 2025" outside the current year. */
function entryDate(ts: number, now: number): string {
  const y = new Date(ts).getFullYear();
  return y === new Date(now).getFullYear() ? shortDate(ts) : `${shortDate(ts)} ${y}`;
}

function title(h: HistoryEntry): string {
  return h.kind === 'practice' ? 'Practice' : h.milestone.title;
}

function detail(h: HistoryEntry, skill: Skill): string {
  const parts: string[] = [];
  if (h.kind === 'practice') {
    const s = h.session;
    parts.push(s.amount === null ? duration(s.minutes) : `${s.amount} ${skill.unit || 'times'}`);
  } else {
    const e = h.evidence;
    if (e.type === 'rating') parts.push(`Rated ${e.rating}/10`);
    else if (e.type === 'count') parts.push(`+${e.amount}`);
    else parts.push(proofLabel(e));
    if (e.minutes !== undefined) parts.push(duration(e.minutes));
    if (e.cleared) parts.push('cleared');
  }
  return parts.join(' · ');
}

/** Inline form that corrects one log. Only fields that changed are sent. */
function EntryEditor({ h, skill, onDone }: { h: HistoryEntry; skill: Skill; onDone: () => void }) {
  const { dispatch, now } = useStore();
  const flash = useToast();
  const e = h.kind === 'quest' ? h.evidence : null;
  const s = h.kind === 'practice' ? h.session : null;
  const [value, setValue] = useState(() => String(s ? (s.amount ?? s.minutes) : e!.type === 'rating' ? e!.rating : (e!.amount ?? '')));
  const [link, setLink] = useState(e?.link ?? '');
  const [note, setNote] = useState((s ? s.note : e!.note) ?? '');
  const [saved, setSaved] = useState<string[]>(e?.photos ?? []);
  const [picked, setPicked] = usePickedPhotos();
  const [minutes, setMinutes] = useState(e?.minutes === undefined ? '' : String(e.minutes));
  const [day, setDay] = useState(() => dayKey(h.ts));
  const showValue = s !== null || e!.type !== 'output';
  const showMinutes = e !== null && (skill.practice === 'time' || e.minutes !== undefined);
  const showNote = s !== null || e!.type !== 'rating';
  const valueLabel = s
    ? s.amount === null
      ? 'MINUTES'
      : (skill.unit || 'times').toUpperCase()
    : e!.type === 'rating'
      ? `RATING (${RATING_MIN}–${RATING_MAX})`
      : 'HOW MANY';

  const save = (): void => {
    const changes: Record<string, unknown> = {};
    if (showValue) {
      const n = Number(value);
      const [min, max, field] = s
        ? s.amount === null
          ? [1, MINUTES_MAX, 'minutes']
          : [1, COUNT_MAX, 'amount']
        : e!.type === 'rating'
          ? [RATING_MIN, RATING_MAX, 'rating']
          : [1, COUNT_MAX, 'amount'];
      if (!Number.isFinite(n) || n < min || n > max || (field !== 'minutes' && !Number.isInteger(n))) {
        flash(`Enter a number from ${min} to ${max}`);
        return;
      }
      const old = s ? (s.amount ?? s.minutes) : e!.type === 'rating' ? e!.rating : e!.amount;
      if (Math.round(n) !== old) changes[field] = Math.round(n);
    }
    if (e?.type === 'output') {
      const photos = [...saved, ...picked.map((p) => p.id)];
      if (!link.trim() && !note.trim() && photos.length === 0) {
        flash('Keep a photo, link or note as proof');
        return;
      }
      if (link.trim() !== (e.link ?? '')) changes.link = link.trim();
      if (photos.join() !== (e.photos ?? []).join()) changes.photos = photos;
    }
    if (showNote && note.trim() !== ((s ? s.note : e!.note) ?? '')) changes.note = note.trim();
    if (showMinutes) {
      if (!minutes.trim()) {
        if (e!.minutes !== undefined) changes.minutes = null;
      } else {
        const m = Number(minutes);
        if (!Number.isFinite(m) || m <= 0 || m > MINUTES_MAX) {
          flash('Minutes must be 1–1440, or leave it empty');
          return;
        }
        if (Math.round(m) !== e!.minutes) changes.minutes = Math.round(m);
      }
    }
    if (day !== dayKey(h.ts)) {
      const when = dayToAt(day, Date.now());
      if (!when) {
        flash('Pick today or an earlier day');
        return;
      }
      changes.at = when.at ?? Date.now();
    }
    if (Object.keys(changes).length === 0) {
      onDone();
      return;
    }
    const draft = (s ? { type: 'session.edit', p: { sessionId: s.id, ...changes } } : { type: 'evidence.edit', p: { evidenceId: e!.id, ...changes } }) as EventDraft;
    void dispatch([draft], picked).then(() => {
      onDone();
      flash('Log fixed');
    });
  };

  const remove = (): void => {
    const draft: EventDraft = s ? { type: 'session.delete', p: { sessionId: s.id } } : { type: 'evidence.delete', p: { evidenceId: e!.id } };
    void dispatch([draft]).then(() => {
      onDone();
      flash('Log deleted');
    });
  };

  return (
    <div className="history-edit stack-sm">
      {showValue && (
        <label className="field">
          <span className="mono-label">{valueLabel}</span>
          <input type="number" inputMode="numeric" value={value} onChange={(ev) => setValue(ev.target.value)} />
        </label>
      )}
      {e?.type === 'output' && <PhotoField saved={saved} onSavedChange={setSaved} picked={picked} onPickedChange={setPicked} />}
      {e?.type === 'output' && (
        <label className="field">
          <span className="mono-label">PROOF LINK</span>
          <input type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" value={link} onChange={(ev) => setLink(ev.target.value)} maxLength={2000} />
        </label>
      )}
      {showNote && (
        <label className="field">
          <span className="mono-label">NOTE</span>
          <input type="text" value={note} onChange={(ev) => setNote(ev.target.value)} maxLength={2000} />
        </label>
      )}
      {showMinutes && (
        <label className="field">
          <span className="mono-label">HOW LONG · MINUTES (OPTIONAL)</span>
          <input type="number" inputMode="numeric" min="1" max={MINUTES_MAX} value={minutes} onChange={(ev) => setMinutes(ev.target.value)} />
        </label>
      )}
      <DayField value={day} max={dayKey(now)} onChange={setDay} />
      <div className="btn-row">
        <button type="button" className="btn-outline" onClick={save}>
          SAVE FIX
        </button>
        <button type="button" className="btn-ghost" onClick={onDone}>
          CANCEL
        </button>
        <ConfirmButton
          label="DELETE"
          confirmLabel={h.kind === 'quest' && h.milestone.done ? 'DELETE? QUEST MAY REOPEN' : 'TAP AGAIN TO DELETE'}
          className="btn-ghost"
          onConfirm={remove}
        />
      </div>
    </div>
  );
}

export function History({ id }: { id: string }) {
  const { state, now } = useStore();
  const skill = state.skills.find((s) => s.id === id);
  const [kind, setKind] = useState<Kind>('all');
  const [quest, setQuest] = useState('');
  const [range, setRange] = useState<Range>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [order, setOrder] = useState<Order>('new');
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<string | null>(null);
  const more = useRef<HTMLDivElement>(null);

  const all = useMemo(() => (skill ? historyEntries(skill) : []), [skill]);
  const quests = useMemo(() => (skill ? skill.levels.flatMap((l) => l.milestones.map((m) => ({ id: m.id, label: `${l.name} › ${m.title}` }))) : []), [skill]);

  const filtered = useMemo(() => {
    let lo = -Infinity;
    let hi = Infinity;
    if (range === '7' || range === '30') lo = now - Number(range) * DAY;
    if (range === 'custom') {
      if (from) lo = new Date(`${from}T00:00`).getTime();
      if (to) hi = new Date(`${to}T00:00`).getTime() + DAY;
    }
    const out = all.filter(
      (h) =>
        (kind === 'all' || h.kind === kind) &&
        (!quest || (h.kind === 'quest' && h.milestone.id === quest)) &&
        h.ts >= lo &&
        h.ts < hi,
    );
    return order === 'new' ? out.reverse() : out;
  }, [all, kind, quest, range, from, to, order, now]);

  // A new filter starts from the top of the list again.
  useEffect(() => setShown(PAGE), [kind, quest, range, from, to, order]);

  // Load the next page as the end of the list scrolls into view.
  const hasMore = shown < filtered.length;
  useEffect(() => {
    const el = more.current;
    if (!el || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((seen) => {
      if (seen.some((s) => s.isIntersecting)) setShown((n) => n + PAGE);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, shown]);

  if (!skill) {
    return (
      <div className="stack narrow">
        <BackLink to={{ name: 'home' }}>QUEST LOG</BackLink>
        <Empty>This skill no longer exists.</Empty>
      </div>
    );
  }

  const total = filtered.reduce((sum, h) => sum + h.amount, 0);

  return (
    <div className="stack narrow">
      <BackLink to={{ name: 'skill', id: skill.id }}>{skill.name}</BackLink>
      <ScreenHead kicker="// FULL HISTORY" title="History" />

      <div className="stack-sm">
        <Segmented
          label="Show"
          value={kind}
          options={[
            { value: 'all', label: 'ALL' },
            { value: 'practice', label: 'PRACTICE' },
            { value: 'quest', label: 'QUESTS' },
          ]}
          onChange={(k) => {
            setKind(k);
            if (k === 'practice') setQuest('');
          }}
        />
        {kind !== 'practice' && quests.length > 0 && (
          <label className="field">
            <span className="mono-label">QUEST</span>
            <select value={quest} onChange={(e) => setQuest(e.target.value)}>
              <option value="">All quests</option>
              {quests.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <Segmented
          label="Date range"
          value={range}
          options={[
            { value: '7', label: '7 DAYS' },
            { value: '30', label: '30 DAYS' },
            { value: 'all', label: 'ALL' },
            { value: 'custom', label: 'CUSTOM' },
          ]}
          onChange={setRange}
        />
        {range === 'custom' && (
          <div className="history-dates">
            <DayField label="FROM" value={from} max={to || dayKey(now)} onChange={setFrom} />
            <DayField label="TO" value={to} max={dayKey(now)} onChange={setTo} />
          </div>
        )}
        <Segmented
          label="Sort"
          value={order}
          options={[
            { value: 'new', label: 'NEWEST FIRST' },
            { value: 'old', label: 'OLDEST FIRST' },
          ]}
          onChange={setOrder}
        />
      </div>

      <p className="mono-note" aria-live="polite">
        {plural(filtered.length, 'ENTRY', 'ENTRIES')} · {practiceAmount(skill, total).toUpperCase()} PRACTICE
      </p>

      {filtered.length === 0 ? (
        <Empty>{all.length === 0 ? 'Nothing logged yet.' : 'Nothing matches these filters.'}</Empty>
      ) : (
        <ul className="ev-list">
          {filtered.slice(0, shown).map((h) => {
            const link = h.kind === 'quest' && h.evidence.link ? safeUrl(h.evidence.link) : null;
            const note = h.kind === 'practice' ? h.session.note : h.evidence.note;
            return (
              <li key={h.id} className="ev-line history-line">
                <button type="button" className="history-main" aria-expanded={editing === h.id} onClick={() => setEditing(editing === h.id ? null : h.id)}>
                  <span className="ev-date">{entryDate(h.ts, now)}</span>
                  <span className="ev-body">
                    <span>{title(h)}</span>
                    <span className="muted">{detail(h, skill)}</span>
                    {note && <span className="muted">{note}</span>}
                  </span>
                  <span className="history-edit-tag">{editing === h.id ? 'CLOSE' : 'EDIT'}</span>
                </button>
                {link && (
                  <a href={link} target="_blank" rel="noopener noreferrer" className="ev-link history-link">
                    {h.kind === 'quest' && h.evidence.link}
                  </a>
                )}
                {h.kind === 'quest' && h.evidence.photos && (
                  <div className="history-link">
                    <PhotoStrip ids={h.evidence.photos} />
                  </div>
                )}
                {editing === h.id && <EntryEditor h={h} skill={skill} onDone={() => setEditing(null)} />}
              </li>
            );
          })}
        </ul>
      )}

      {hasMore && (
        <div ref={more}>
          <button type="button" className="btn-ghost btn-block" onClick={() => setShown((n) => n + PAGE)}>
            SHOW MORE · {filtered.length - shown} LEFT
          </button>
        </div>
      )}
    </div>
  );
}
