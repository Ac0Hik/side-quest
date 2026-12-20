import { useEffect, useRef, useState } from 'react';
import { dayKey, dayToAt, duration, plural, practiceAmount, relativeDay, safeUrl, shortDate } from '../core/format';
import { COUNT_MAX, MINUTES_MAX } from '../core/reducer';
import { allEvidence, levelCleared, practiceTotal, progress, proofLabel, requirementLabel, unmetRequirements } from '../core/selectors';
import { bodyFromSkill } from '../core/templates';
import type { Evidence, EventDraft, Milestone, Skill, SkillState } from '../core/types';
import { newId } from '../store/db';
import { useStore } from '../store/store';
import { useActivation } from '../ui/activation';
import { PhotoStrip } from '../ui/photos';
import { BackLink, ConfirmButton, DayField, Empty, Link, SectionLabel } from '../ui/bits';
import { navigate } from '../ui/router';
import { useToast } from '../ui/toast';

const STATE_LABEL: Record<SkillState, string> = {
  wishlist: 'ON THE WISHLIST',
  active: 'ACTIVE',
  paused: 'PAUSED',
  mastered: 'MASTERED',
  dropped: 'DROPPED',
};

/** Mono line under a quest title, e.g. "SELF-RATING · Last 6/10 · clears at 7/10". */
export function milestoneMeta(m: Milestone): string {
  if (m.evidenceType === 'count') return `COUNT · ${m.logged}/${m.target}${m.carry ? ' · continues' : ''}${m.done ? ' · cleared' : ''}`;
  const kind = m.evidenceType === 'rating' ? 'SELF-RATING' : 'OUTPUT';
  const last = m.evidence[m.evidence.length - 1];
  let note: string;
  if (m.done) {
    const clearedBy = [...m.evidence].reverse().find((e) => e.cleared) ?? last;
    note = !clearedBy
      ? 'Cleared'
      : clearedBy.type === 'rating'
        ? `Rated ${clearedBy.rating}/10`
        : clearedBy.type === 'count'
          ? `Logged ${m.logged}`
          : proofLabel(clearedBy);
  } else if (m.evidenceType === 'rating') {
    note = last?.type === 'rating' ? `Last ${last.rating}/10 · clears at ${m.target}/10` : `Clears at ${m.target}/10`;
  } else {
    note = m.criterion || 'Attach proof';
  }
  return `${kind} · ${note}`;
}

function EvidenceLine({ e }: { e: Evidence }) {
  const url = e.link ? safeUrl(e.link) : null;
  return (
    <li className="ev-line">
      <span className="ev-date">{shortDate(e.ts)}</span>
      <span className="ev-body">
        {e.type === 'rating' ? (
          <span>
            Rated {e.rating}/10 <span className="muted">· target {e.target}/10</span>
          </span>
        ) : e.type === 'count' ? (
          <span>
            +{e.amount}
            {e.note && <span className="muted"> · {e.note}</span>}
          </span>
        ) : (
          <>
            {e.link &&
              (url ? (
                <a href={url} target="_blank" rel="noopener noreferrer" className="ev-link">
                  {e.link}
                </a>
              ) : (
                <span className="ev-text">{e.link}</span>
              ))}
            {e.note && <span className="ev-text">{e.note}</span>}
            {e.photos && <PhotoStrip ids={e.photos} />}
          </>
        )}
        {e.minutes !== undefined && <span className="muted">{duration(e.minutes)}</span>}
      </span>
    </li>
  );
}

/** Rating trend: one point per self-rating, with the target as a dashed line. */
function RatingTrend({ m }: { m: Milestone }) {
  const ratings = m.evidence.filter((e) => e.type === 'rating');
  if (ratings.length < 2) return null;
  const W = 240;
  const H = 48;
  const x = (i: number): number => 4 + (i * (W - 8)) / (ratings.length - 1);
  const y = (r: number): number => H - 4 - ((r - 1) * (H - 8)) / 9;
  return (
    <svg className="trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Rating trend: ${ratings.map((e) => e.rating).join(', ')} out of 10`}>
      <line className="trend-target" x1="0" x2={W} y1={y(m.target)} y2={y(m.target)} />
      <polyline className="trend-line" points={ratings.map((e, i) => `${x(i)},${y(e.rating!)}`).join(' ')} />
      {ratings.map((e, i) => (
        <circle key={e.id} className="trend-dot" cx={x(i)} cy={y(e.rating!)} r="3" />
      ))}
    </svg>
  );
}

/**
 * `highlighted`: the quest in focus on its level, the next quest unless another
 * was tapped. It carries the LOG button. `needs` lists what still locks the
 * quest; empty when it can be logged.
 */
function QuestRow({
  m,
  highlighted,
  canLog,
  needs,
  onSelect,
}: {
  m: Milestone;
  highlighted: boolean;
  canLog: boolean;
  needs: string[];
  onSelect: () => void;
}) {
  const { dispatch } = useStore();
  const flash = useToast();
  const [open, setOpen] = useState(false);
  const dot = m.done ? (highlighted ? 'dot done' : 'dot done faded') : highlighted ? 'dot next' : 'dot';

  return (
    <div className="quest">
      <div className="quest-row">
        <button
          type="button"
          className="quest-main"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            onSelect();
          }}
        >
          <span className={dot} aria-hidden="true" />
          <span className="quest-text">
            <span className={highlighted ? 'quest-title' : m.done ? 'quest-title cleared' : 'quest-title dim'}>{m.title}</span>
            {m.description && !open && <span className="quest-desc">{m.description}</span>}
            <span className="quest-meta">{milestoneMeta(m)}</span>
            {needs.length > 0 && <span className="quest-meta one-line">LOCKED · NEEDS {needs.join(', ')}</span>}
          </span>
        </button>
        {highlighted && !m.done && canLog && (
          <Link to={{ name: 'log', id: m.id }} className="btn-log" label={`Log progress: ${m.title}`}>
            LOG
          </Link>
        )}
      </div>
      {open && (
        <div className="quest-detail">
          {m.description && <p className="quest-desc-full">{m.description}</p>}
          {m.criterion && (
            <p className="quest-crit">
              <span className="mono-label">CLEARED WHEN</span> {m.criterion}
            </p>
          )}
          <RatingTrend m={m} />
          {needs.length > 0 && m.evidence.length > 0 && (
            <p className="muted small">
              Locked until {needs.join(', ')} {needs.length === 1 ? 'is' : 'are'} cleared.
            </p>
          )}
          {m.evidence.length > 0 ? (
            <ul className="ev-list">
              {m.evidence.map((e) => (
                <EvidenceLine key={e.id} e={e} />
              ))}
            </ul>
          ) : (
            <p className="muted small">{needs.length > 0 ? `Locked until ${needs.join(', ')} ${needs.length === 1 ? 'is' : 'are'} cleared.` : 'Nothing logged yet.'}</p>
          )}
          <div className="btn-row">
            {m.done && (
              <ConfirmButton
                label="REOPEN"
                confirmLabel="TAP AGAIN TO REOPEN"
                className="btn-ghost"
                onConfirm={() => void dispatch([{ type: 'milestone.reopen', p: { milestoneId: m.id } }]).then(() => flash('Quest reopened'))}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Sessions({ skill }: { skill: Skill }) {
  const { dispatch, now } = useStore();
  const flash = useToast();
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [day, setDay] = useState(() => dayKey(now));
  const counting = skill.practice === 'count';
  const recent = [...skill.sessions].reverse().slice(0, 5);

  const save = (): void => {
    const n = Number(value);
    const when = dayToAt(day, Date.now());
    if (!when) {
      flash('Pick today or an earlier day');
      return;
    }
    let draft: EventDraft;
    if (counting) {
      if (!Number.isInteger(n) || n < 1 || n > COUNT_MAX) {
        flash(`Enter how many ${skill.unit || 'times'}`);
        return;
      }
      draft = { type: 'session.count', p: { sessionId: newId(), skillId: skill.id, amount: n, note: note.trim(), ...when } };
    } else {
      if (!Number.isFinite(n) || n <= 0 || n > MINUTES_MAX) {
        flash('Enter minutes practiced');
        return;
      }
      draft = { type: 'session.log', p: { sessionId: newId(), skillId: skill.id, minutes: Math.round(n), note: note.trim(), ...when } };
    }
    void dispatch([draft]).then(() => {
      setValue('');
      setNote('');
      setDay(dayKey(Date.now()));
      flash('Session logged');
    });
  };

  return (
    <section className="stack-sm">
      <SectionLabel>PRACTICE · {practiceAmount(skill, practiceTotal(skill)).toUpperCase()} · CONTEXT, NOT PROGRESS</SectionLabel>
      <div className="session-form">
        <label className="field session-min">
          <span className="mono-label">{counting ? (skill.unit || 'times').toUpperCase() : 'MINUTES'}</span>
          <input
            type="number"
            inputMode="numeric"
            min="1"
            max={counting ? COUNT_MAX : MINUTES_MAX}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={counting ? '1' : '30'}
          />
        </label>
        <label className="field session-note">
          <span className="mono-label">NOTE (OPTIONAL)</span>
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you practice?" maxLength={200} />
        </label>
        <div className="session-day">
          <DayField value={day} max={dayKey(now)} onChange={setDay} />
        </div>
        <button type="button" className="btn-ghost session-save" onClick={save}>
          LOG SESSION
        </button>
      </div>
      {recent.length > 0 && (
        <ul className="ev-list">
          {recent.map((s) => (
            <li key={s.id} className="ev-line">
              <span className="ev-date">{relativeDay(s.ts, now).toUpperCase()}</span>
              <span className="ev-body">
                <span>
                  {s.amount === null ? duration(s.minutes) : `${s.amount} ${skill.unit || 'times'}`}
                  {s.note && <span className="muted"> · {s.note}</span>}
                </span>
              </span>
              <ConfirmButton
                label="✕"
                confirmLabel="DELETE?"
                className="icon-btn"
                onConfirm={() => void dispatch([{ type: 'session.delete', p: { sessionId: s.id } }])}
              />
            </li>
          ))}
        </ul>
      )}
      <Link to={{ name: 'history', id: skill.id }} className="btn-ghost btn-block">
        FULL HISTORY · EDIT OR FIX LOGS
      </Link>
    </section>
  );
}

/**
 * ALL, then one chip per level, pinned under the title. A level chip scrolls
 * to its level and ALL back to the top. While scrolling, the chip of the level
 * whose header is pinned under the bar is filled (ALL above the first level).
 * Fades at the right edge while more chips are off screen.
 */
function LevelBar({
  levels,
  onJump,
}: {
  levels: { id: string; name: string; i: number; status: string | null }[];
  /** Called before scrolling to a level, so a folded one can open first. */
  onJump: (id: string) => void;
}) {
  const bar = useRef<HTMLElement>(null);
  const [more, setMore] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const ids = levels.map((l) => l.id).join();

  const measure = (): void => {
    const el = bar.current;
    if (el) setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  };

  // Follow the page: the last level whose top has reached the bar is the one in view.
  useEffect(() => {
    const scroller = bar.current?.closest('.screen');
    if (!scroller) return;
    let frame = 0;
    const spy = (): void => {
      frame = 0;
      const edge = (bar.current?.getBoundingClientRect().bottom ?? 0) + 2;
      let current: string | null = null;
      for (const id of ids.split(',')) {
        const el = document.getElementById(`level-${id}`);
        if (el && el.getBoundingClientRect().top <= edge) current = id;
      }
      setActive(current);
    };
    const onScroll = (): void => {
      if (!frame) frame = requestAnimationFrame(spy);
    };
    spy();
    measure();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
    };
  }, [ids]);

  // Keep the filled chip in sight when the row is wider than the screen.
  useEffect(() => {
    const el = bar.current;
    const chip = el?.querySelector<HTMLElement>('.level-chip.on');
    if (!el || !chip) return;
    const fade = 32;
    if (chip.offsetLeft < el.scrollLeft) el.scrollLeft = chip.offsetLeft - 4;
    else if (chip.offsetLeft + chip.offsetWidth > el.scrollLeft + el.clientWidth - fade) el.scrollLeft = chip.offsetLeft + chip.offsetWidth - el.clientWidth + fade;
  }, [active]);

  const jump = (id: string | null): void => {
    if (id === null) {
      bar.current?.closest('.screen')?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    onJump(id);
    // After an unfold renders, so the level is at full height; it lands just under the bar.
    requestAnimationFrame(() => document.getElementById(`level-${id}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <nav ref={bar} className={more ? 'level-bar more' : 'level-bar'} aria-label="Levels" onScroll={measure}>
      <button
        type="button"
        className={active === null ? 'level-chip all on' : 'level-chip all'}
        aria-label="Go to the top"
        aria-current={active === null ? 'location' : undefined}
        onClick={() => jump(null)}
      >
        ALL
      </button>
      {levels.map(({ id, name, i, status }) => (
        <button
          key={id}
          type="button"
          className={`level-chip ${status ?? 'open'}${active === id ? ' on' : ''}`}
          aria-label={`Go to level ${i + 1} · ${name}`}
          aria-current={active === id ? 'location' : undefined}
          onClick={() => jump(id)}
        >
          LV {i + 1}
          {status === 'cleared' ? ' ✓' : status === 'locked' ? ' · LOCKED' : ''}
        </button>
      ))}
    </nav>
  );
}

export function SkillDetail({ id }: { id: string }) {
  const { state, dispatch } = useStore();
  const flash = useToast();
  const { activate, prompt } = useActivation();
  // The last quest tapped; until then each level highlights its next quest.
  const [selected, setSelected] = useState<string | null>(null);
  // Cleared levels start folded; these are the ones opened since arriving.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set());
  const skill = state.skills.find((s) => s.id === id);

  if (!skill) {
    return (
      <div className="stack">
        <BackLink to={{ name: 'home' }}>QUEST LOG</BackLink>
        <Empty>This skill no longer exists.</Empty>
      </div>
    );
  }

  const p = progress(skill);
  const isActive = skill.state === 'active';
  const parked = skill.state !== 'active';
  const history = allEvidence(skill).reverse();

  // Copies the ladder (not the progress) and opens it, ready to rename or adapt.
  const saveAsTemplate = (): void => {
    const templateId = newId();
    void dispatch([{ type: 'template.create', p: { templateId, name: skill.name, body: bodyFromSkill(skill) } }]).then(() => {
      navigate({ name: 'template', id: templateId });
      flash('Saved as a template');
    });
  };

  const setState = (value: SkillState, toast: string): void => {
    void dispatch([{ type: 'skill.set', p: { skillId: skill.id, field: 'state', value } }]).then(() => flash(toast));
  };

  const quests = skill.levels.reduce((n, l) => n + l.milestones.length, 0);
  // Each level's status, shared by the level bar and the level cards.
  const rows = skill.levels.map((lv, i) => {
    const needs = new Map(lv.milestones.map((m) => [m.id, m.done ? [] : unmetRequirements(skill, m).map((r) => requirementLabel(skill, r))]));
    const open = lv.milestones.filter((m) => !m.done);
    const cleared = levelCleared(lv);
    // Below your rank but not cleared: you jumped past it. Its quests stay open.
    const skipped = !cleared && open.length > 0 && i < p.rank;
    const current = i === p.li && !p.empty && !p.complete;
    const locked = open.length > 0 && open.every((m) => needs.get(m.id)!.length > 0);
    const status = cleared ? 'cleared' : skipped ? 'skipped' : current ? 'current' : locked ? 'locked' : open.length > 0 ? 'open' : null;
    return { lv, i, needs, current, locked, status };
  });
  const summary = p.complete
    ? 'Every level cleared'
    : p.empty
      ? 'No quests yet. Build the ladder to start.'
      : `${p.rankLevel ? `Reached LV ${p.rank + 1} · ${p.rankLevel.name}` : 'No level cleared yet'} · ${quests - p.left} of ${quests} quests cleared`;

  return (
    // With a level bar, level headers pin just below it.
    <div className={skill.levels.length > 1 ? 'stack narrow has-level-bar' : 'stack narrow'}>
      <BackLink to={parked ? { name: 'wishlist' } : { name: 'home' }}>{parked ? 'WISHLIST' : 'QUEST LOG'}</BackLink>

      <header className="head">
        {parked && <p className="kicker state-chip">{`// ${STATE_LABEL[skill.state]}`}</p>}
        <h1 className="title title-lg">{skill.name}</h1>
        <p className="head-sub">{summary}</p>
        {parked && !p.empty && !p.complete && <p className="head-sub">Activate it to log progress.</p>}
        {skill.why && <p className="why">{skill.why}</p>}
        {skill.tags.length > 0 && (
          <p className="tags">
            {skill.tags.map((t) => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
          </p>
        )}
      </header>

      {prompt}

      {p.complete && isActive && (
        <button type="button" className="btn-primary" onClick={() => setState('mastered', 'Skill mastered')}>
          Mark mastered
        </button>
      )}

      {skill.levels.length > 1 && (
        <LevelBar
          levels={rows.map(({ lv, i, status }) => ({ id: lv.id, name: lv.name, i, status }))}
          onJump={(levelId) => setUnfolded((u) => new Set([...u, levelId]))}
        />
      )}

      {rows.map(({ lv, i, needs, current, locked, status }) => {
        const cleared = status === 'cleared';
        const folded = cleared && !unfolded.has(lv.id);
        const toggle = (): void =>
          setUnfolded((u) => {
            const next = new Set(u);
            if (next.has(lv.id)) next.delete(lv.id);
            else next.add(lv.id);
            return next;
          });
        // A tapped quest takes the highlight on its level; other levels keep the default.
        const selectedHere = lv.milestones.some((m) => m.id === selected);
        return (
          <section key={lv.id} id={`level-${lv.id}`} className={current ? 'cut cut-14 level current' : folded ? 'cut cut-14 level folded' : 'cut cut-14 level'}>
            <div className="cut-inner cut-14 level-inner">
              {cleared ? (
                // Cleared levels fold to this one line; tapping it opens or folds the level.
                <h2 className="level-pin">
                  <button type="button" className="level-head level-toggle" aria-expanded={!folded} onClick={toggle}>
                    <span className="level-name">
                      LV {i + 1} · {lv.name}
                    </span>
                    <span className="level-status cleared">
                      CLEARED · {lv.milestones.length}/{lv.milestones.length} {folded ? '▸' : '▾'}
                    </span>
                  </button>
                </h2>
              ) : (
                <div className="level-head level-pin">
                  <h2 className={locked ? 'level-name dim' : 'level-name'}>
                    LV {i + 1} · {lv.name}
                  </h2>
                  {status && <span className={`level-status ${status}`}>{status.toUpperCase()}</span>}
                </div>
              )}
              {!folded && lv.description && <p className="level-desc">{lv.description}</p>}
              {!folded &&
                lv.milestones.map((m) => (
                  <QuestRow
                    key={m.id}
                    m={m}
                    highlighted={selectedHere ? m.id === selected : m === p.next}
                    canLog={isActive && needs.get(m.id)!.length === 0}
                    needs={needs.get(m.id)!}
                    onSelect={() => setSelected(m.id)}
                  />
                ))}
              {lv.milestones.length === 0 && <p className="muted small level-empty">No quests in this level yet.</p>}
            </div>
          </section>
        );
      })}

      {skill.levels.length === 0 && <Empty>No levels yet. Edit the skill to build its ladder.</Empty>}

      <Link to={{ name: 'edit', id: skill.id }} className="btn-outline btn-block">
        EDIT SKILL &amp; LADDER
      </Link>
      {skill.levels.length > 0 && (
        <button type="button" className="btn-ghost btn-block" onClick={saveAsTemplate}>
          SAVE LADDER AS TEMPLATE
        </button>
      )}

      <Sessions skill={skill} />

      <section className="stack-sm">
        <SectionLabel>HISTORY · {plural(history.length, 'ENTRY', 'ENTRIES')}</SectionLabel>
        {history.length === 0 ? (
          <p className="muted small">Ratings and proof you log show up here.</p>
        ) : (
          <ul className="ev-list">
            {history.map(({ milestone, evidence }) => (
              <li key={evidence.id} className="ev-line">
                <span className="ev-date">{shortDate(evidence.ts)}</span>
                <span className="ev-body">
                  <span>{milestone.title}</span>
                  <span className="muted">
                    {evidence.type === 'rating'
                      ? `Rated ${evidence.rating}/10${evidence.cleared ? ' · cleared' : ''}`
                      : evidence.type === 'count'
                        ? `+${evidence.amount}${evidence.cleared ? ' · cleared' : ''}`
                        : `${proofLabel(evidence)} · cleared`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="stack-sm">
        <SectionLabel>STATE · {STATE_LABEL[skill.state]}</SectionLabel>
        <div className="btn-row">
          {skill.state === 'active' && (
            <>
              <button type="button" className="btn-ghost" onClick={() => setState('paused', `${skill.name} paused`)}>
                PAUSE
              </button>
              <button type="button" className="btn-ghost" onClick={() => setState('mastered', 'Skill mastered')}>
                MASTERED
              </button>
            </>
          )}
          {skill.state !== 'active' && (
            <button type="button" className="btn-outline" onClick={() => activate(skill)}>
              {skill.state === 'paused' ? 'RESUME' : skill.state === 'wishlist' ? 'ACTIVATE' : 'REACTIVATE'}
            </button>
          )}
          {(skill.state === 'dropped' || skill.state === 'mastered') && (
            <button type="button" className="btn-ghost" onClick={() => setState('wishlist', `${skill.name} parked`)}>
              TO WISHLIST
            </button>
          )}
          {skill.state !== 'dropped' && skill.state !== 'mastered' && (
            <button type="button" className="btn-ghost" onClick={() => setState('dropped', `${skill.name} dropped`)}>
              DROP
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

