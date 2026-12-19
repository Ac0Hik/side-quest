import { plural, relativeDay, shortAgo, shortDate } from '../core/format';
import { activeSkills, idleDays, isStalled, lastProgressAt, progress } from '../core/selectors';
import type { Skill } from '../core/types';
import { useStore } from '../store/store';
import { Empty, HexBadge, Link, XpBar } from '../ui/bits';

function SkillCard({ skill }: { skill: Skill }) {
  const { state, now } = useStore();
  const p = progress(skill);
  const stalled = isStalled(skill, state.settings.stallDays, now);
  const last = lastProgressAt(skill);
  const left = p.total - p.done;
  // Clearing this level finishes the skill when every other open quest is already done.
  const isLastLevel = left === p.left;

  const levelName = p.complete ? 'All levels cleared' : p.empty ? 'No quests yet' : (p.rankLevel?.name ?? 'No level cleared yet');
  const status = stalled
    ? `Idle ${plural(idleDays(skill, now), 'day')} · losing momentum`
    : `${levelName} · ${last === null ? 'No progress yet' : relativeDay(last, now)}`;
  const quest = p.next ? (p.next.evidenceType === 'count' ? `${p.next.title} · ${p.next.logged}/${p.next.target}` : p.next.title) : p.complete ? 'Mark it mastered or add a level' : 'Add your first quest';
  const footer = p.complete
    ? 'ALL LEVELS CLEARED'
    : p.empty
      ? 'LADDER IS EMPTY'
      : p.li < p.rank
        ? `LV ${p.li + 1} SKIPPED · ${left} ${left === 1 ? 'QUEST' : 'QUESTS'} LEFT THERE`
        : `${p.done}/${p.total} CLEARED · ${left} ${left === 1 ? 'QUEST' : 'QUESTS'} TO ${isLastLevel ? 'MASTERY' : `LV ${p.li + 1}`}`;

  return (
    <Link to={{ name: 'skill', id: skill.id }} className={stalled ? 'cut cut-18 skill-card stalled' : 'cut cut-18 skill-card'}>
      <div className="cut-inner cut-18 skill-card-inner">
        <div className="skill-card-top">
          <HexBadge level={p.complete ? null : p.rank + 1} />
          <div className="skill-card-id">
            <span className="skill-name">{skill.name}</span>
            <span className={stalled ? 'skill-status warn' : 'skill-status'}>{status}</span>
          </div>
        </div>
        <XpBar done={p.done} total={p.total} />
        <span className="quest-line">
          <span className="quest-tag">QUEST</span>
          <span className="quest-line-text">
            <span>{quest}</span>
            {p.next?.description && <span className="quest-desc">{p.next.description}</span>}
          </span>
        </span>
        <span className="card-footer">{footer}</span>
      </div>
    </Link>
  );
}

export function Home() {
  const { state, now, lastSyncAt } = useStore();
  const active = activeSkills(state);
  const cap = state.settings.activeCap;
  const conflicts = state.conflicts.length;
  const hasParked = state.skills.some((s) => s.state === 'wishlist' || s.state === 'paused');

  return (
    <div className="stack">
      <header className="head">
        <p className="kicker">
          {`// SKILL.SYS · ${shortDate(now)} · ${lastSyncAt === null ? 'NOT SYNCED YET' : `SYNCED ${shortAgo(lastSyncAt, now)}`}`}
        </p>
        <div className="home-title-row">
          <h1 className="title">Quest log</h1>
          <div className="slots" role="img" aria-label={`${active.length} of ${cap} active skill slots used`}>
            <span className="slots-label">SLOTS</span>
            {Array.from({ length: Math.max(cap, active.length) }, (_, i) => (
              <span key={i} className={i >= cap ? 'slot over' : i < active.length ? 'slot on' : 'slot'} />
            ))}
          </div>
        </div>
      </header>

      {conflicts > 0 && (
        <Link to={{ name: 'sync' }} className="warn-box warn-link">
          {plural(conflicts, 'sync conflict')} to resolve →
        </Link>
      )}

      <div className="card-grid">
        {active.map((s) => (
          <SkillCard key={s.id} skill={s} />
        ))}
      </div>

      {active.length === 0 && (
        <Empty>{hasParked ? 'No active quests. Pick a skill from your wishlist.' : 'No active quests. Add the first skill you want to learn.'}</Empty>
      )}

      <Link to={{ name: 'new', state: 'active' }} className="btn-outline btn-block">
        + NEW SKILL
      </Link>
    </div>
  );
}
