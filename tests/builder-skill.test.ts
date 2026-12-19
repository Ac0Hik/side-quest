// The side-quest-builder skill ships its own copy of the format guide and a
// Python checker for the Claude app. Both must agree with what the app accepts.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IMPORT_EXAMPLE, IMPORT_GUIDE, parseSkillFile } from '../src/core/importer';
import { nextId } from './helpers';

const SKILL = 'skills/side-quest-builder';
const python = ['python3', 'python'].find((cmd) => spawnSync(cmd, ['--version']).status === 0);

function check(text: string): string[] {
  const r = spawnSync(python!, [`${SKILL}/scripts/validate.py`], { input: text, encoding: 'utf8' });
  const lines = r.stdout.trim().split(/\r?\n/);
  return r.status === 0 ? [] : lines;
}

const appErrors = (text: string): string[] => {
  const r = parseSkillFile(text, nextId);
  return r.ok ? [] : r.errors;
};

const base = { format: 'side-quest-skill/1', name: 'Chess', levels: [{ name: 'Rank E', quests: [{ title: 'Learn the moves', type: 'output' }] }] };
const lv = (quests: unknown[], extra = {}) => ({ ...base, levels: [{ name: 'E', quests: [{ title: 'A', type: 'output' }, { title: 'B', type: 'output' }] }, { name: 'D', quests }], ...extra });

const CASES: [string, string][] = [
  ['the example', IMPORT_EXAMPLE],
  ['a code fence', '```json\n' + JSON.stringify(base) + '\n```'],
  ['broken JSON', '{ nope'],
  ['a list', '[]'],
  ['the wrong format', JSON.stringify({ ...base, format: 'other' })],
  ['unknown fields', JSON.stringify({ ...base, difficulty: 'hard', levels: [{ name: 'E', xp: 1 }] })],
  ['no levels', JSON.stringify({ ...base, levels: [] })],
  ['practice without unit', JSON.stringify({ ...base, practice: 'count' })],
  ['unit without count', JSON.stringify({ ...base, unit: 'games' })],
  ['bad tags', JSON.stringify({ ...base, tags: ['ok', ''] })],
  ['long text with emoji', JSON.stringify({ ...base, name: '🎯'.repeat(20) + 'x'.repeat(21) })],
  ['whole-number float', JSON.stringify(lv([{ title: 'C', type: 'count', target: 7 }])).replace('"target":7', '"target":7.0')],
  [
    'bad quests',
    JSON.stringify(
      lv([
        { title: 'C', type: 'count' },
        { title: 'D', type: 'rating', target: 11 },
        { title: 'E', type: 'output', target: 3, carry: true },
        { title: 'F', type: 'boss', points: 5 },
        { title: 'f', type: 'count', target: 2.5, carry: 'yes' },
        'nope',
      ]),
    ),
  ],
  ['duplicate levels', JSON.stringify({ ...base, levels: [{ name: 'E' }, { name: ' e ' }] })],
  [
    'requirements',
    JSON.stringify(
      lv([
        { title: 'C', type: 'output', requires: [{ level: 'e' }, { level: 'E', quest: 'b' }, { level: 'D', quest: 'C' }] },
        { title: 'G', type: 'output', requires: [{ level: 'D' }, { level: 'Z' }, { level: 'E', quest: 'Z' }, { level: 'E' }, { level: 'E' }, 'E', { level: 'D', quest: 'C' }, { level: 'E', x: 1 }] },
      ]),
    ),
  ],
];

describe('side-quest-builder skill', () => {
  it('ships the same format guide as the app', () => {
    expect(readFileSync(`${SKILL}/references/format.md`, 'utf8')).toBe(IMPORT_GUIDE);
  });

  it.skipIf(!python).each(CASES)('its checker agrees with the app on %s', (_, text) => {
    expect(check(text)).toEqual(appErrors(text));
  });

  it.skipIf(!python)('its checker passes the example and rejects at least one case', () => {
    expect(check(IMPORT_EXAMPLE)).toEqual([]);
    expect(CASES.filter(([, t]) => check(t).length > 0).length).toBeGreaterThan(5);
  });
});
