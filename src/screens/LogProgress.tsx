import { useState } from 'react';
import { dayKey, dayToAt, safeUrl } from '../core/format';
import { COUNT_MAX, MINUTES_MAX, RATING_MAX, RATING_MIN } from '../core/reducer';
import { findMilestone, progress, requirementLabel, unmetRequirements } from '../core/selectors';
import type { EventDraft } from '../core/types';
import { useStore } from '../store/store';
import { BackLink, DayField, Empty } from '../ui/bits';
import { PhotoField, usePickedPhotos } from '../ui/photos';
import { navigate } from '../ui/router';
import { useToast } from '../ui/toast';

const RATINGS = Array.from({ length: RATING_MAX - RATING_MIN + 1 }, (_, i) => RATING_MIN + i);

/** "github.com/me/repo" becomes a real link; anything that is not a URL is kept as typed. */
function tidyLink(raw: string): string {
  const link = raw.trim();
  if (!link || safeUrl(link)) return link;
  if (!/\s/.test(link) && /^[^/:]+\.[^/:]+/.test(link) && safeUrl(`https://${link}`)) return `https://${link}`;
  return link;
}

export function LogProgress({ id }: { id: string }) {
  const { state, dispatch, now } = useStore();
  const flash = useToast();
  const [rating, setRating] = useState<number | null>(null);
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = usePickedPhotos();
  const [amount, setAmount] = useState('1');
  const [minutes, setMinutes] = useState('');
  const [day, setDay] = useState(() => dayKey(now));
  const [saving, setSaving] = useState(false);

  const found = findMilestone(state, id);
  if (!found || (found.milestone.done && !saving)) {
    return (
      <div className="stack narrow">
        <BackLink to={found ? { name: 'skill', id: found.skill.id } : { name: 'home' }}>{found ? found.skill.name : 'QUEST LOG'}</BackLink>
        <Empty>{found ? 'This quest is already cleared.' : 'This quest no longer exists.'}</Empty>
      </div>
    );
  }
  const { skill, milestone: m } = found;
  const needs = unmetRequirements(skill, m);
  if (needs.length > 0 && !saving) {
    return (
      <div className="stack narrow">
        <BackLink to={{ name: 'skill', id: skill.id }}>{skill.name}</BackLink>
        <Empty>This quest is locked. It needs {needs.map((r) => requirementLabel(skill, r)).join(', ')} cleared first.</Empty>
      </div>
    );
  }
  const isRating = m.evidenceType === 'rating';
  const isCount = m.evidenceType === 'count';
  // On a time skill a quest log can carry how long it took, which counts as practice.
  const askTime = skill.practice === 'time';
  const lastRating = [...m.evidence].reverse().find((e) => e.type === 'rating')?.rating;

  const save = (): void => {
    if (saving) return;
    const when = dayToAt(day, Date.now());
    if (!when) {
      flash('Pick today or an earlier day');
      return;
    }
    let mins: number | undefined;
    if (askTime && minutes.trim()) {
      mins = Number(minutes);
      if (!Number.isFinite(mins) || mins <= 0 || mins > MINUTES_MAX) {
        flash('Minutes must be 1–1440, or leave it empty');
        return;
      }
      mins = Math.round(mins);
    }
    const time = { ...(mins === undefined ? {} : { minutes: mins }), ...when };
    let draft: EventDraft;
    let cleared: boolean;
    let n = 0;
    if (isCount) {
      n = Number(amount);
      if (!Number.isInteger(n) || n < 1 || n > COUNT_MAX) {
        flash(`Enter how many (1–${COUNT_MAX})`);
        return;
      }
      draft = { type: 'milestone.count', p: { milestoneId: m.id, amount: n, note: note.trim(), ...time } };
      cleared = m.logged + n >= m.target;
    } else if (isRating) {
      if (rating === null) {
        flash('Pick a rating first');
        return;
      }
      draft = { type: 'milestone.rate', p: { milestoneId: m.id, rating, target: m.target, ...time } };
      cleared = rating >= m.target;
    } else {
      if (!link.trim() && !note.trim() && photos.length === 0) {
        flash('Add a photo, link or note as proof');
        return;
      }
      const ids = photos.map((p) => p.id);
      draft = { type: 'milestone.complete', p: { milestoneId: m.id, link: tidyLink(link), note: note.trim(), ...(ids.length > 0 ? { photos: ids } : {}), ...time } };
      cleared = true;
    }

    // Work out the toast from what this log changes: quest, level or whole skill.
    let msg: string;
    if (!cleared) {
      msg = isCount ? `Logged +${n} · ${m.target - m.logged - n} to go` : `Logged ${rating}/10 · ${m.target - rating!} to go`;
    } else {
      const before = progress(skill);
      const after = progress({
        ...skill,
        levels: skill.levels.map((l) => ({ ...l, milestones: l.milestones.map((x) => (x.id === m.id ? { ...x, done: true } : x)) })),
      });
      if (after.complete) msg = 'Skill mastered';
      else if (after.rank > before.rank) msg = `Rank up · ${after.rankLevel!.name}`;
      else msg = 'Quest cleared';
    }

    setSaving(true);
    dispatch([draft], isCount || isRating ? [] : photos).then(
      () => {
        navigate({ name: 'skill', id: skill.id }, { replace: true });
        flash(msg);
      },
      () => {
        setSaving(false);
        flash('Could not save. Try again');
      },
    );
  };

  return (
    <div className="stack narrow">
      <BackLink to={{ name: 'skill', id: skill.id }}>{skill.name}</BackLink>
      <header>
        <p className="kicker kicker-label">{'// LOG PROGRESS'}</p>
        <h1 className="log-title">{m.title}</h1>
        {m.description && <p className="quest-desc-full">{m.description}</p>}
      </header>

      {m.criterion && (
        <div className="flat-card">
          <p className="mono-label">CLEARED WHEN</p>
          <p className="crit">{m.criterion}</p>
        </div>
      )}

      {isCount ? (
        <div className="stack-md">
          <label className="setting-row bare">
            <span className="prompt">How many?</span>
            <input
              type="number"
              inputMode="numeric"
              className="count-input"
              aria-label="How many"
              min="1"
              max={COUNT_MAX}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="mono-label">NOTE (OPTIONAL)</span>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Which one?" maxLength={200} />
          </label>
          <p className="mono-note">
            {m.logged}/{m.target} SO FAR · CLEARS AT {m.target}
          </p>
        </div>
      ) : isRating ? (
        <div className="stack-md">
          <p className="prompt">How true is that today?</p>
          <div className="ratings">
            {RATINGS.map((n) => (
              <button
                key={n}
                type="button"
                aria-label={`Rate ${n} out of 10`}
                aria-pressed={rating === n}
                className={rating === n ? 'rate on' : n >= m.target ? 'rate hit' : 'rate'}
                onClick={() => setRating(n)}
              >
                <span className="rate-face">{n}</span>
              </button>
            ))}
          </div>
          <p className="mono-note">
            CLEARS AT {m.target}/10 OR HIGHER{lastRating !== undefined && ` · LAST ${lastRating}/10`}
          </p>
        </div>
      ) : (
        <div className="stack-md">
          <PhotoField picked={photos} onPickedChange={setPhotos} />
          <label className="field">
            <span className="mono-label">PROOF LINK</span>
            <input type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Recording, repo…" maxLength={2000} />
          </label>
          <label className="field">
            <span className="mono-label">NOTE</span>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you make?" maxLength={2000} />
          </label>
          <p className="mono-note">A PHOTO, A LINK OR A NOTE COUNTS AS PROOF</p>
        </div>
      )}

      <DayField value={day} max={dayKey(now)} onChange={setDay} />

      {askTime && (
        <label className="field">
          <span className="mono-label">HOW LONG · MINUTES (OPTIONAL)</span>
          <input type="number" inputMode="numeric" min="1" max={MINUTES_MAX} value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="Adds to practice time" />
        </label>
      )}

      <button type="button" className="btn-primary" onClick={save} disabled={saving}>
        Save
      </button>
    </div>
  );
}
