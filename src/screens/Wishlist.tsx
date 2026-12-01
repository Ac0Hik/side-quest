import type { Skill } from '../core/types';
import { useStore } from '../store/store';
import { useActivation } from '../ui/activation';
import { Empty, Link, ScreenHead, SectionLabel } from '../ui/bits';

function Row({ skill, sub, action, onAction }: { skill: Skill; sub: string; action?: string; onAction?: () => void }) {
  return (
    <div className="flat-card row-card">
      <Link to={{ name: 'skill', id: skill.id }} className="row-main">
        <span className="row-name">{skill.name}</span>
        <span className="row-sub">{sub}</span>
      </Link>
      {action && (
        <button type="button" className="btn-outline" onClick={onAction} aria-label={`${action} ${skill.name}`}>
          {action}
        </button>
      )}
    </div>
  );
}

export function Wishlist() {
  const { state } = useStore();
  const { activate, prompt } = useActivation();
  const wish = state.skills.filter((s) => s.state === 'wishlist');
  const paused = state.skills.filter((s) => s.state === 'paused');
  const mastered = state.skills.filter((s) => s.state === 'mastered');
  const dropped = state.skills.filter((s) => s.state === 'dropped');

  return (
    <div className="stack narrow">
      <ScreenHead kicker="// PARKED SKILLS" title="Wishlist" sub="They wait here so they don't compete for your time." />

      {prompt}

      {wish.map((s) => (
        <Row key={s.id} skill={s} sub={s.why || 'Someday'} action="ACTIVATE" onAction={() => activate(s)} />
      ))}
      {paused.map((s) => (
        <Row key={s.id} skill={s} sub="Paused · progress kept" action="RESUME" onAction={() => activate(s)} />
      ))}
      {wish.length + paused.length === 0 && <Empty>Nothing parked. Add the skills you want to learn someday.</Empty>}

      <Link to={{ name: 'new', state: 'wishlist' }} className="btn-outline btn-block">
        + ADD TO WISHLIST
      </Link>

      {mastered.length + dropped.length > 0 && (
        <>
          <SectionLabel>ARCHIVE</SectionLabel>
          {mastered.map((s) => (
            <Row key={s.id} skill={s} sub="Mastered · every quest kept" />
          ))}
          {dropped.map((s) => (
            <Row key={s.id} skill={s} sub="Dropped · progress kept" />
          ))}
        </>
      )}
    </div>
  );
}
