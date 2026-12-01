// Activating a skill, with the soft cap on Active skills:
// when every slot is full, ask to pause one first, but allow going over.

import { useState, type ReactNode } from 'react';
import { activeSkills } from '../core/selectors';
import type { EventDraft, Skill } from '../core/types';
import { useStore } from '../store/store';
import { useToast } from './toast';

const setState = (skillId: string, value: Skill['state']): EventDraft => ({
  type: 'skill.set',
  p: { skillId, field: 'state', value },
});

export function useActivation(): { activate: (skill: Skill) => void; prompt: ReactNode } {
  const { state, dispatch } = useStore();
  const flash = useToast();
  const [pendingId, setPendingId] = useState<string | null>(null);

  const active = activeSkills(state);
  const cap = state.settings.activeCap;
  const pending = pendingId ? state.skills.find((s) => s.id === pendingId && s.state !== 'active') : undefined;

  const done = (skill: Skill, extra: EventDraft[] = []): void => {
    const verb = skill.state === 'paused' ? 'resumed' : 'activated';
    setPendingId(null);
    void dispatch([...extra, setState(skill.id, 'active')]).then(() => flash(`${skill.name} ${verb}`));
  };

  const activate = (skill: Skill): void => {
    if (active.length >= cap) setPendingId(skill.id);
    else done(skill);
  };

  const prompt = pending ? (
    <div className="warn-box" role="alert">
      <p className="warn-text">
        {cap === 1 ? 'Your 1 slot is full.' : `All ${cap} slots are full.`} Pause a skill first to make room for{' '}
        {pending.name}.
      </p>
      <div className="cap-list">
        {active.map((s) => (
          <div key={s.id} className="cap-row">
            <span className="cap-name">{s.name}</span>
            <button type="button" className="btn-ghost" onClick={() => done(pending, [setState(s.id, 'paused')])}>
              PAUSE
            </button>
          </div>
        ))}
      </div>
      <div className="btn-row">
        <button type="button" className="btn-ghost" onClick={() => done(pending)}>
          ACTIVATE ANYWAY
        </button>
        <button type="button" className="btn-ghost" onClick={() => setPendingId(null)}>
          CANCEL
        </button>
      </div>
    </div>
  ) : null;

  return { activate, prompt };
}
