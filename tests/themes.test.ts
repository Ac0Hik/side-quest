// "Body text keeps a 4.5:1 contrast ratio or better in every theme.
//  Check each new theme before adding it." This is that check.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_ORDER, THEMES } from '../src/themes';

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 0xff, n & 0xff].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe.each(THEME_ORDER)('theme %s', (key) => {
  const t = THEMES[key];

  it.each([
    ['text', 'bg'],
    ['text', 'card'],
    ['muted', 'bg'],
    ['muted', 'card'],
    ['muted', 'nav'],
    ['dim', 'card'],
    ['warn', 'bg'],
    ['warn', 'card'],
    ['accent', 'bg'],
    ['accent', 'card'],
    ['accent', 'nav'],
    ['label', 'bg'],
    ['label', 'card'],
    ['xp', 'card'],
    ['onAccent', 'accent'],
    ['onAccent', 'label'],
  ] as const)('%s on %s is at least 4.5:1', (fg, bg) => {
    expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
  });
});

describe('theme tokens', () => {
  it('no stylesheet or component hard-codes a color', () => {
    const color = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
    const offenders = walk('src')
      .filter((f) => /\.(css|tsx?)$/.test(f) && !f.endsWith('themes.ts'))
      .filter((f) => readFileSync(f, 'utf8').split('\n').some((line) => color.test(line)));
    expect(offenders).toEqual([]);
  });

  it('every theme defines the same tokens', () => {
    const keys = Object.keys(THEMES.lime).sort();
    for (const key of THEME_ORDER) expect(Object.keys(THEMES[key]).sort()).toEqual(keys);
  });
});
