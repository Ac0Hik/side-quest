import { plural, practiceAmount, shortDate } from '../core/format';
import { idleDays, weeklyReview } from '../core/selectors';
import type { Skill, SkillState } from '../core/types';
import { useStore } from '../store/store';
import { Empty, Link, ScreenHead, SectionLabel } from '../ui/bits';
import { useToast } from '../ui/toast';

function Decision({ skill }: { skill: Skill }) {
  const { dispatch, now } = useStore();
  const flash = useToast();
  const days = idleDays(skill, now);

  const setState = (value: SkillState, toast: string): void => {
    void dispatch([{ type: 'skill.set', p: { skillId: skill.id, field: 'state', value } }]).then(() => flash(toast));
  };

  return (
    <div className="flat-card decision">
      <div>
        <p className="decision-name">{skill.name}</p>
        <p className="decision-sub">No progress for {plural(days, 'day')}</p>
      </div>
      <div className="decision-actions">
        <button
          type="button"
          className="btn-fill"
          onClick={() => void dispatch([{ type: 'skill.keep', p: { skillId: skill.id } }]).then(() => flash(`Keeping ${skill.name}`))}
        >
          KEEP
        </button>
        <button type="button" className="btn-ghost" onClick={() => setState('paused', `${skill.name} paused`)}>
          PAUSE
        </button>
        <button type="button" className="btn-ghost" onClick={() => setState('dropped', `${skill.name} dropped`)}>
          DROP
        </button>
      </div>
    </div>
  );
}

export function Review() {
  const { state, now } = useStore();
  const r = weeklyReview(state, now);

  return (
    <div className="stack narrow">
      <ScreenHead kicker={`// ${shortDate(r.from)} – ${shortDate(r.to)}`} title="Weekly review" />

      <div className="stat-grid">
        <div className="flat-card">
          <p className="stat-num">{r.logs}</p>
          <p className="stat-label">PROGRESS LOGS</p>
        </div>
        <div className="flat-card">
          <p className="stat-num">{r.questsCleared}</p>
          <p className="stat-label">QUESTS CLEARED</p>
        </div>
      </div>
      {r.practice.length > 0 && (
        <p className="mono-note">
          PRACTICE THIS WEEK · {r.practice.map(({ skill, amount }) => `${skill.name} ${practiceAmount(skill, amount)}`.toUpperCase()).join(' · ')} · CONTEXT, NOT
          PROGRESS
        </p>
      )}

      <SectionLabel>NEEDS A DECISION</SectionLabel>
      {r.needsDecision.map((s) => (
        <Decision key={s.id} skill={s} />
      ))}
      {r.needsDecision.length === 0 && (
        <Empty>{r.quiet.length === 0 ? 'All clear. Every active skill moved this week.' : 'Nothing stalled. No decisions to make.'}</Empty>
      )}

      {r.quiet.length > 0 && (
        <>
          <SectionLabel>NOTHING LOGGED THIS WEEK</SectionLabel>
          {r.quiet.map((s) => (
            <Link key={s.id} to={{ name: 'skill', id: s.id }} className="flat-card row-card row-main">
              <span className="row-name">{s.name}</span>
              <span className="row-sub">Idle {plural(idleDays(s, now), 'day')}</span>
            </Link>
          ))}
        </>
      )}

      <SectionLabel>LOGGED THIS WEEK</SectionLabel>
      {r.entries.length === 0 ? (
        <p className="muted small">No ratings or proof logged in the last 7 days.</p>
      ) : (
        <ul className="ev-list">
          {r.entries.map(({ skill, milestone, evidence, clearedQuest }) => (
            <li key={evidence.id} className="ev-line">
              <span className="ev-date">{shortDate(evidence.ts)}</span>
              <span className="ev-body">
                <span>
                  {skill.name} · {milestone.title}
                </span>
                <span className={clearedQuest ? 'cleared-text' : 'muted'}>
                  {evidence.type === 'rating' ? `Rated ${evidence.rating}/10` : evidence.type === 'count' ? `+${evidence.amount}` : 'Proof added'}
                  {clearedQuest && ' · quest cleared'}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
