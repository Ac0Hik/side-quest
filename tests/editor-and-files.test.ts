import { describe, expect, it } from 'vitest';
import { diffSkill, draftFromSkill, evidenceLostBy, validateDraft } from '../src/core/actions';
import { safeUrl } from '../src/core/format';
import { buildSyncFile, parseSyncFile } from '../src/core/log';
import { findMilestone } from '../src/core/selectors';
import { Device, nextId, seedSpanish, T0 } from './helpers';

describe('skill editor diff', () => {
  it('creates a whole skill from a draft', () => {
    const d = new Device('pc');
    const { skillId, drafts } = diffSkill(
      null,
      {
        name: ' Rust ',
        why: 'Systems',
        tags: 'code, Code, systems',
        state: 'active',
        practice: 'time',
        unit: '',
        stall: null,
        levels: [
          {
            key: 'a',
            name: 'Basics',
            description: '',
            milestones: [{ key: 'b', title: 'Build a CLI', description: '', evidenceType: 'output', criterion: 'Link the repo', target: 7, carry: false, requires: [] }],
          },
        ],
      },
      nextId,
    );
    d.do(...drafts);
    const s = d.state.skills[0];
    expect(s.id).toBe(skillId);
    expect(s.name).toBe('Rust');
    expect(s.tags).toEqual(['code', 'systems']);
    expect(s.levels[0].milestones[0].title).toBe('Build a CLI');
  });

  it('emits events only for what changed', () => {
    const d = new Device('pc');
    seedSpanish(d);
    const skill = d.state.skills[0];
    const draft = draftFromSkill(skill);
    expect(diffSkill(skill, draft, nextId).drafts).toEqual([]);

    draft.name = 'Español';
    draft.levels[0].milestones[0].target = 8;
    expect(diffSkill(skill, draft, nextId).drafts).toEqual([
      { type: 'skill.set', p: { skillId: 'sk-es', field: 'name', value: 'Español' } },
      { type: 'milestone.set', p: { milestoneId: 'm-1', field: 'target', value: 8 } },
    ]);
  });

  it('reorders, adds and removes levels and quests', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    const skill = d.state.skills[0];
    const draft = draftFromSkill(skill);
    draft.levels.reverse();
    draft.levels[1].milestones.shift();
    draft.levels[1].milestones.push({ key: 'n', title: 'New quest', description: '', evidenceType: 'rating', criterion: 'x', target: 6, carry: false, requires: [] });
    d.do(...diffSkill(skill, draft, nextId).drafts);
    const after = d.state.skills[0];
    expect(after.levels.map((l) => l.name)).toEqual(['Conversational', 'Beginner']);
    expect(after.levels[1].milestones.map((m) => m.title)).toEqual(['Introduce myself on video', 'New quest']);
    expect(findMilestone(d.state, ids.m1)).toBeUndefined();
  });

  it('warns before deleting quests that hold evidence, and validates names', () => {
    const d = new Device('pc');
    const ids = seedSpanish(d);
    d.do({ type: 'milestone.rate', p: { milestoneId: ids.m1, rating: 5, target: 7 } });
    const skill = d.state.skills[0];
    const draft = draftFromSkill(skill);
    expect(evidenceLostBy(skill, draft)).toBe(0);
    draft.levels.shift();
    expect(evidenceLostBy(skill, draft)).toBe(1);

    expect(validateDraft(draft)).toBeNull();
    draft.levels[0].milestones[0].title = '  ';
    expect(validateDraft(draft)).toMatch(/Name every quest/);
    draft.name = '';
    expect(validateDraft(draft)).toMatch(/name/);
  });
});

describe('export files', () => {
  it('round-trips the log', () => {
    const d = new Device('pc');
    seedSpanish(d);
    const text = JSON.stringify(buildSyncFile(d.events, 'pc', T0));
    expect(parseSyncFile(text).events).toEqual(d.events);
  });

  it('rejects files that are not ours or are damaged, with a readable message', () => {
    expect(() => parseSyncFile('nope')).toThrow(/not valid JSON/);
    expect(() => parseSyncFile('{"hello":1}')).toThrow(/not a Skill Tracker export/);
    expect(() => parseSyncFile(JSON.stringify({ format: 'skill-tracker-events', version: 99, events: [] }))).toThrow(/newer version/);
    const ev = { id: 'x', device: 'pc', seq: 1, ts: 1, vv: {}, type: 't', p: {} };
    const file = (e: object): string => JSON.stringify({ format: 'skill-tracker-events', version: 1, events: [e] });
    expect(parseSyncFile(file(ev)).events).toHaveLength(1);
    expect(() => parseSyncFile(file({ ...ev, device: '__proto__' }))).toThrow(/damaged/);
    expect(() => parseSyncFile(file({ ...ev, seq: undefined }))).toThrow(/damaged/);
    expect(() => parseSyncFile(file({ ...ev, vv: { pc: -1 } }))).toThrow(/damaged/);
    expect(() => parseSyncFile(file({ ...ev, p: null }))).toThrow(/damaged/);
  });

  it('only http(s) proof links become links', () => {
    expect(safeUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,hi')).toBeNull();
    expect(safeUrl('just a note')).toBeNull();
  });
});
