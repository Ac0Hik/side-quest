import { useState } from 'react';
import { safeUrl } from '../core/format';
import { RATING_MAX, RATING_MIN } from '../core/reducer';
import { findMilestone, progress } from '../core/selectors';
import type { EventDraft } from '../core/types';
import { useStore } from '../store/store';
import { BackLink, Empty } from '../ui/bits';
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
  const { state, dispatch } = useStore();
  const flash = useToast();
  const [rating, setRating] = useState<number | null>(null);
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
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
  const isRating = m.evidenceType === 'rating';
  const lastRating = [...m.evidence].reverse().find((e) => e.type === 'rating')?.rating;

  const save = (): void => {
    if (saving) return;
    let draft: EventDraft;
    let cleared: boolean;
    if (isRating) {
      if (rating === null) {
        flash('Pick a rating first');
        return;
      }
      draft = { type: 'milestone.rate', p: { milestoneId: m.id, rating, target: m.target } };
      cleared = rating >= m.target;
    } else {
      if (!link.trim() && !note.trim()) {
        flash('Add a link or note as proof');
        return;
      }
      draft = { type: 'milestone.complete', p: { milestoneId: m.id, link: tidyLink(link), note: note.trim() } };
      cleared = true;
    }

    // Work out the toast from what this log changes: quest, level or whole skill.
    let msg: string;
    if (!cleared) {
      msg = `Logged ${rating}/10 · ${m.target - rating!} to go`;
    } else {
      const before = progress(skill);
      const after = progress({
        ...skill,
        levels: skill.levels.map((l) => ({ ...l, milestones: l.milestones.map((x) => (x.id === m.id ? { ...x, done: true } : x)) })),
      });
      if (after.complete) msg = 'Skill mastered';
      else if (after.li > before.li) msg = `Level up · ${after.level!.name}`;
      else msg = 'Quest cleared';
    }

    setSaving(true);
    dispatch([draft]).then(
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
      </header>

      {m.criterion && (
        <div className="flat-card">
          <p className="mono-label">CLEARED WHEN</p>
          <p className="crit">{m.criterion}</p>
        </div>
      )}

      {isRating ? (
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
          <label className="field">
            <span className="mono-label">PROOF LINK</span>
            <input type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Recording, repo, photo…" maxLength={2000} />
          </label>
          <label className="field">
            <span className="mono-label">NOTE</span>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you make?" maxLength={2000} />
          </label>
          <p className="mono-note">A LINK OR A NOTE COUNTS AS PROOF</p>
        </div>
      )}

      <button type="button" className="btn-primary" onClick={save} disabled={saving}>
        Save
      </button>
    </div>
  );
}
