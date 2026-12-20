// Drives the real app (real reducer, real IndexedDB layer on fake-indexeddb)
// through the flows the spec calls out.

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { IMPORT_EXAMPLE } from '../src/core/importer';
import { buildSyncFile } from '../src/core/log';
import { Device, seedSpanish } from './helpers';

// jsdom has no canvas or object URLs: photos pass through as picked.
vi.mock('../src/ui/shrink', () => ({ shrinkPhoto: async (file: Blob) => file }));
URL.createObjectURL = () => 'blob:photo';
URL.revokeObjectURL = () => undefined;

async function wipe(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('skill-tracker');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('delete blocked'));
  });
}

beforeEach(async () => {
  await wipe();
  localStorage.clear();
  window.location.hash = '#/';
});

async function start() {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole('heading', { name: 'Quest log' });
  return user;
}

/** Create "Spanish" with one level and two quests through the editor. */
async function createSpanish(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('link', { name: '+ NEW SKILL' }));
  await user.type(await screen.findByLabelText('NAME'), 'Spanish');
  await user.type(screen.getByLabelText('WHY I WANT IT'), 'Travel');
  await user.click(screen.getByRole('button', { name: '+ ADD LEVEL' }));
  await user.type(screen.getByLabelText('LEVEL 1'), 'Beginner');
  await user.click(screen.getByRole('button', { name: '+ ADD QUEST TO LEVEL 1' }));
  await user.type(screen.getByLabelText('QUEST 1'), 'Order food without English');
  await user.click(screen.getByRole('button', { name: 'SELF-RATING' }));
  await user.type(screen.getByLabelText(/CLEARED WHEN/), 'I can order a full meal.');
  await user.click(screen.getByRole('button', { name: '+ ADD QUEST TO LEVEL 1' }));
  await user.type(screen.getByLabelText('QUEST 2'), 'Introduce myself on video');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Spanish' });
}

describe('app', () => {
  it('quest descriptions show trimmed on the cards and in full when opened', async () => {
    const user = await start();
    const long = 'A long walk through every classic of the genre, one ticket at a time, until the lobby knows your name.';
    await user.click(screen.getByRole('link', { name: '+ NEW SKILL' }));
    await user.type(await screen.findByLabelText('NAME'), 'Cinema');
    await user.click(screen.getByRole('button', { name: '+ ADD LEVEL' }));
    await user.type(screen.getByLabelText('LEVEL 1'), 'Novice');
    await user.click(screen.getByRole('button', { name: '+ ADD QUEST TO LEVEL 1' }));
    await user.type(screen.getByLabelText('QUEST 1'), 'Onboarding');
    const box = document.querySelector('.ed-quest textarea') as HTMLTextAreaElement;
    expect(box.placeholder).toBe('The story or flavor of this quest');
    await user.type(box, long);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Cinema' });

    // Collapsed row: one trimmed line.
    expect(screen.getByText(long).className).toBe('quest-desc');
    await user.click(screen.getByRole('button', { name: /Onboarding/ }));
    expect(screen.getByText(long).className).toBe('quest-desc-full');

    await user.click(screen.getByRole('link', { name: /^Log progress/ }));
    expect((await screen.findByText(long)).className).toBe('quest-desc-full');

    await user.click(screen.getByRole('link', { name: 'QUESTS' }));
    expect((await screen.findByText(long)).className).toBe('quest-desc');
  });

  it('templates: guild ranks with count quests, save as template, reuse it for a new skill', async () => {
    const user = await start();
    await user.click(screen.getByRole('link', { name: '+ NEW SKILL' }));
    await user.type(await screen.findByLabelText('NAME'), 'Books');
    await user.click(screen.getByRole('button', { name: /^Guild ranks/ }));
    await user.click(screen.getByLabelText(/Also create count quests/));
    expect(screen.getByText('TARGETS · 1, 3, 6, 11, 17, 25, 34, 44, 56, 69, 84, 100')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'USE GUILD RANKS' }));
    expect((screen.getByLabelText('LEVEL 6') as HTMLInputElement).value).toBe('Grandmaster');
    expect(screen.getAllByDisplayValue('Novice II')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Books' });
    expect(screen.getByText('LV 6 · Grandmaster')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'SAVE LADDER AS TEMPLATE' }));
    expect(await screen.findByRole('heading', { name: 'Edit template' })).toBeTruthy();
    const name = screen.getByLabelText('TEMPLATE NAME');
    await user.clear(name);
    await user.type(name, 'Collector ladder');
    await user.click(screen.getByRole('button', { name: 'Save template' }));
    expect(await screen.findByText('Collector ladder')).toBeTruthy();
    expect(screen.getByText(/6 LEVELS · 12 QUESTS/)).toBeTruthy();

    await user.click(screen.getByRole('link', { name: 'QUESTS' }));
    await user.click(await screen.findByRole('link', { name: '+ NEW SKILL' }));
    await user.type(await screen.findByLabelText('NAME'), 'Comics');
    await user.click(screen.getByRole('button', { name: /^Collector ladder/ }));
    await user.click(screen.getByRole('button', { name: 'USE COLLECTOR LADDER' }));
    expect(screen.getAllByDisplayValue('Apprentice II')).toHaveLength(1);
  });

  it('full history: filter, then fix a mistaken rating so the quest reopens', async () => {
    const user = await start();
    await createSpanish(user);
    await user.click(screen.getByRole('link', { name: /^Log progress/ }));
    // The date defaults to today and cannot go past it.
    const when = (await screen.findByLabelText('WHEN')) as HTMLInputElement;
    expect(when.value).toBe(when.max);
    await user.click(screen.getByRole('button', { name: 'Rate 8 out of 10' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Quest cleared')).toBeTruthy();

    await user.type(screen.getByLabelText('MINUTES'), '25');
    await user.click(screen.getByRole('button', { name: 'LOG SESSION' }));
    await screen.findByText('Session logged');

    await user.click(screen.getByRole('link', { name: /FULL HISTORY/ }));
    await screen.findByRole('heading', { name: 'History' });
    expect(screen.getByText('2 ENTRIES · 25M PRACTICE')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'PRACTICE' }));
    expect(screen.getByText('1 ENTRY · 25M PRACTICE')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'QUESTS' }));
    expect(screen.getByText('Rated 8/10 · cleared')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Order food without English/ }));
    const rating = screen.getByLabelText('RATING (1–10)');
    await user.clear(rating);
    await user.type(rating, '5');
    await user.click(screen.getByRole('button', { name: 'SAVE FIX' }));
    expect(await screen.findByText('Log fixed')).toBeTruthy();
    expect(await screen.findByText('Rated 5/10')).toBeTruthy();

    await user.click(screen.getByRole('link', { name: 'Spanish' }));
    expect(await screen.findByText('SELF-RATING · Last 5/10 · clears at 7/10')).toBeTruthy();
    expect(screen.getByText('No level cleared yet · 0 of 2 quests cleared')).toBeTruthy();
  });

  it('count skill with a count quest: logs add up, feed practice, and clear the quest', async () => {
    const user = await start();
    await user.click(screen.getByRole('link', { name: '+ NEW SKILL' }));
    await user.type(await screen.findByLabelText('NAME'), 'Basketball');
    const practice = screen.getByRole('group', { name: 'Practice measured in' });
    await user.click(within(practice).getByRole('button', { name: 'COUNT' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Name what practice counts/)).toBeTruthy();
    await user.type(screen.getByLabelText('WHAT YOU COUNT'), 'games');
    await user.click(screen.getByRole('button', { name: '+ ADD LEVEL' }));
    await user.type(screen.getByLabelText('LEVEL 1'), 'Rookie');
    await user.click(screen.getByRole('button', { name: '+ ADD QUEST TO LEVEL 1' }));
    await user.type(screen.getByLabelText('QUEST 1'), 'Play 10 official games');
    await user.click(within(screen.getByRole('group', { name: 'Proof for quest 1' })).getByRole('button', { name: 'COUNT' }));
    const times = screen.getByLabelText('times needed for quest 1');
    await user.clear(times);
    await user.type(times, '10');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Basketball' });
    expect(screen.getByText('COUNT · 0/10')).toBeTruthy();

    // A practice game counts toward the total only.
    await user.type(screen.getByLabelText('GAMES'), '2');
    await user.click(screen.getByRole('button', { name: 'LOG SESSION' }));
    expect(await screen.findByText(/PRACTICE · 2 GAMES/)).toBeTruthy();

    await user.click(screen.getByRole('link', { name: /^Log progress/ }));
    const howMany = await screen.findByLabelText('How many');
    expect(screen.queryByText(/HOW LONG/)).toBeNull();
    await user.clear(howMany);
    await user.type(howMany, '3');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Logged +3 · 7 to go')).toBeTruthy();
    expect(await screen.findByText('COUNT · 3/10')).toBeTruthy();
    expect(screen.getByText(/PRACTICE · 5 GAMES/)).toBeTruthy();

    await user.click(screen.getByRole('link', { name: /^Log progress/ }));
    const rest = await screen.findByLabelText('How many');
    await user.clear(rest);
    await user.type(rest, '7');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Skill mastered')).toBeTruthy();
    // A cleared level folds to one line; tapping it opens it.
    const rookie = await screen.findByRole('button', { name: /^LV 1 · Rookie/ });
    expect(rookie.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('COUNT · 10/10 · cleared')).toBeNull();
    await user.click(rookie);
    expect(rookie.getAttribute('aria-expanded')).toBe('true');
    expect(await screen.findByText('COUNT · 10/10 · cleared')).toBeTruthy();
  });

  it('starts empty and points at creating a skill', async () => {
    await start();
    expect(screen.getByText(/No active quests/)).toBeTruthy();
    expect(screen.getByText(/NOT SYNCED YET/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'QUESTS' }).getAttribute('aria-current')).toBe('page');
  });

  it('create a skill, log a low rating, then clear both quests: quest cleared, then mastered', async () => {
    const user = await start();
    await createSpanish(user);
    expect(screen.getByText('No level cleared yet · 0 of 2 quests cleared')).toBeTruthy();
    expect(screen.getByText('SELF-RATING · Clears at 7/10')).toBeTruthy();

    // Home → skill → LOG is the 2-tap path; we are already on the skill.
    await user.click(screen.getByRole('link', { name: /^Log progress/ }));
    expect(await screen.findByText('I can order a full meal.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Pick a rating first')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Rate 5 out of 10' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Logged 5/10 · 2 to go')).toBeTruthy();
    expect(await screen.findByText('SELF-RATING · Last 5/10 · clears at 7/10')).toBeTruthy();

    await user.click(screen.getByRole('link', { name: /^Log progress/ }));
    await user.click(await screen.findByRole('button', { name: 'Rate 8 out of 10' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Quest cleared')).toBeTruthy();
    expect(await screen.findByText('No level cleared yet · 1 of 2 quests cleared')).toBeTruthy();
    expect(screen.getByText('SELF-RATING · Rated 8/10')).toBeTruthy();

    // Second quest is output: needs a link or note.
    await user.click(screen.getByRole('link', { name: /^Log progress/ }));
    await user.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Add a photo, link or note as proof')).toBeTruthy();
    await user.type(screen.getByLabelText('PROOF LINK'), 'example.com/video');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Skill mastered')).toBeTruthy();
    expect(await screen.findByText('Every level cleared')).toBeTruthy();

    // Proof link was tidied into a real https link.
    await user.click(screen.getByRole('button', { name: /^LV 1 · Beginner/ }));
    await user.click(screen.getByRole('button', { name: /Introduce myself on video/ }));
    const link = screen.getByRole('link', { name: 'https://example.com/video' });
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');

    // Home card shows MAX and the review counted the work.
    await user.click(screen.getByRole('link', { name: 'QUESTS' }));
    expect(await screen.findByText('ALL LEVELS CLEARED')).toBeTruthy();
    expect(screen.getByLabelText('All levels cleared')).toBeTruthy();
    await user.click(screen.getByRole('link', { name: 'REVIEW' }));
    await screen.findByRole('heading', { name: 'Weekly review' });
    expect(within(screen.getByText('PROGRESS LOGS').parentElement!).getByText('3')).toBeTruthy();
    expect(within(screen.getByText('QUESTS CLEARED').parentElement!).getByText('2')).toBeTruthy();
  });

  it('quests can require earlier levels; everything else is open, and clearing a high level first skips the ones below', async () => {
    const user = await start();
    await user.click(screen.getByRole('link', { name: '+ NEW SKILL' }));
    await user.type(await screen.findByLabelText('NAME'), 'Chess');
    for (const [n, level, quest] of [
      [1, 'Rank E', 'Learn the moves'],
      [2, 'Rank D', 'Win a game'],
      [3, 'Rank S', 'Beat a master'],
    ] as const) {
      await user.click(screen.getByRole('button', { name: '+ ADD LEVEL' }));
      await user.type(screen.getByLabelText(`LEVEL ${n}`), level);
      await user.click(screen.getByRole('button', { name: `+ ADD QUEST TO LEVEL ${n}` }));
      await user.type(screen.getAllByLabelText('QUEST 1')[n - 1], quest);
    }
    // Only levels above and quests before can be picked.
    const pick = screen.getAllByRole('combobox', { name: 'Add a requirement to quest 1' });
    expect(pick).toHaveLength(2);
    expect(within(pick[0]).getAllByRole('option').map((o) => o.textContent)).toEqual([
      '+ Add a level or quest it needs…',
      'Level 1 · Rank E (whole level)',
      'Learn the moves · LV 1',
    ]);
    await user.selectOptions(pick[0], 'Level 1 · Rank E (whole level)');
    expect(screen.getByRole('button', { name: 'Remove requirement Level 1 · Rank E (whole level)' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Chess' });

    expect(screen.getByText('LOCKED · NEEDS LV 1 · Rank E')).toBeTruthy();
    expect(screen.getByText('LOCKED')).toBeTruthy();
    // Rank S has no requirements, so it can be logged straight away: tapping it
    // highlights it and moves the LOG button to it; other levels keep their default.
    const logLinks = () => screen.getAllByRole('link', { name: /^Log progress/ }).map((a) => a.getAttribute('aria-label'));
    expect(logLinks()).toEqual(['Log progress: Learn the moves']);
    await user.click(screen.getByRole('button', { name: /Beat a master/ }));
    expect(logLinks()).toEqual(['Log progress: Learn the moves', 'Log progress: Beat a master']);
    expect(screen.queryByRole('link', { name: 'LOG THIS QUEST' })).toBeNull();
    await user.click(screen.getByRole('link', { name: 'Log progress: Beat a master' }));
    await user.type(await screen.findByLabelText('NOTE'), 'Beat my coach');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Rank up · Rank S')).toBeTruthy();
    expect(await screen.findByText('Reached LV 3 · Rank S · 1 of 3 quests cleared')).toBeTruthy();
    expect(screen.getAllByText('SKIPPED')).toHaveLength(2);

    // The level bar: ALL, then one chip per level. In ALL, cleared Rank S is folded.
    const bar = screen.getByRole('navigation', { name: 'Levels' });
    const chips = () => within(bar).getAllByRole('button');
    expect(chips().map((b) => b.textContent)).toEqual(['ALL', 'LV 1', 'LV 2', 'LV 3 ✓']);
    expect(chips()[0].getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: /Beat a master/ })).toBeNull();
    // A level chip shows only that level, in full; its cleared quest shows dimmed in place.
    await user.click(within(bar).getByRole('button', { name: 'Show only level 3 · Rank S' }));
    expect(chips()[3].getAttribute('aria-pressed')).toBe('true');
    const master = await screen.findByRole('button', { name: /Beat a master/ });
    expect(master.querySelector('.quest-title')!.classList.contains('cleared')).toBe(true);
    expect(screen.queryByRole('button', { name: /Learn the moves/ })).toBeNull();
    expect(screen.queryByText('SKIPPED')).toBeNull();
    // ALL brings the whole ladder back, folded again.
    await user.click(within(bar).getByRole('button', { name: 'ALL' }));
    expect(screen.getAllByText('SKIPPED')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Beat a master/ })).toBeNull();

    // A locked quest is highlighted when tapped, but offers no way to log it.
    const locked = document.querySelectorAll('.quest')[1];
    await user.click(locked.querySelector('.quest-main') as HTMLElement);
    expect(locked.querySelector('.quest-title')!.classList.contains('dim')).toBe(false);
    expect(locked.querySelector('.btn-log')).toBeNull();

    // Making each level require the one before is one click in the editor.
    await user.click(screen.getByRole('link', { name: 'EDIT SKILL & LADDER' }));
    await user.click(await screen.findByRole('button', { name: 'MAKE EACH LEVEL REQUIRE THE ONE BEFORE' }));
    expect(screen.getByRole('button', { name: 'EACH LEVEL ALREADY REQUIRES THE ONE BEFORE' })).toBeTruthy();
  });

  it('imports a skill file into the editor as a preview, refusing files with mistakes', async () => {
    const user = await start();
    await user.click(screen.getByRole('link', { name: '+ NEW SKILL' }));
    await user.click(await screen.findByRole('button', { name: 'IMPORT FROM FILE OR TEXT' }));
    const box = screen.getByLabelText('OR PASTE IT HERE');

    await user.click(box);
    await user.paste(IMPORT_EXAMPLE.replace('"carry": true', '"carry": "yes"'));
    await user.click(screen.getByRole('button', { name: 'IMPORT TEXT' }));
    expect(screen.getByText('Level 2, quest 1: "carry" must be true or false')).toBeTruthy();
    expect((screen.getByLabelText('NAME') as HTMLInputElement).value).toBe('');

    await user.clear(box);
    await user.paste(IMPORT_EXAMPLE);
    await user.click(screen.getByRole('button', { name: 'IMPORT TEXT' }));
    expect((screen.getByLabelText('NAME') as HTMLInputElement).value).toBe('Chess');
    expect((screen.getByLabelText('LEVEL 3') as HTMLInputElement).value).toBe('Rank S');
    expect(screen.getByRole('button', { name: 'Remove requirement Learn how every piece moves · LV 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'WISHLIST' }).getAttribute('aria-pressed')).toBe('true');

    // It can be changed before saving, and lands on the wishlist.
    await user.clear(screen.getByLabelText('NAME'));
    await user.type(screen.getByLabelText('NAME'), 'Club chess');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Club chess parked')).toBeTruthy();
    expect(await screen.findByText('Club chess')).toBeTruthy();
  });

  it('imports more quests into a skill: copy its ladder, add a level, rename the flagged clash, save', async () => {
    const user = await start();
    await createSpanish(user);
    await user.click(screen.getByRole('link', { name: 'EDIT SKILL & LADDER' }));
    await user.click(await screen.findByRole('button', { name: 'COPY THIS LADDER' }));
    expect(await screen.findByText('Ladder copied')).toBeTruthy();
    const copied = JSON.parse(await navigator.clipboard.readText());
    expect(copied.format).toBe('side-quest-quests/1');
    expect(copied.levels[0].quests.map((q: { title: string }) => q.title)).toEqual(['Order food without English', 'Introduce myself on video']);

    await user.click(screen.getByRole('button', { name: 'IMPORT QUESTS' }));
    await user.click(screen.getByLabelText('OR PASTE IT HERE'));
    await user.paste(
      JSON.stringify({
        format: 'side-quest-quests/1',
        levels: [
          { name: 'beginner', quests: [{ title: 'introduce MYSELF on video', type: 'output' }] },
          { name: 'Conversational', quests: [{ title: 'Talk for 10 minutes', type: 'rating', requires: [{ level: 'Beginner', quest: 'Order food without English' }] }] },
        ],
      }),
    );
    await user.click(screen.getByRole('button', { name: 'IMPORT TEXT' }));
    expect(await screen.findByText('Added 2 quests · rename 1 flagged')).toBeTruthy();
    expect((screen.getByLabelText('LEVEL 2') as HTMLInputElement).value).toBe('Conversational');
    expect(screen.getByRole('button', { name: 'Remove requirement Order food without English · LV 1' })).toBeTruthy();
    expect(screen.getByText(/THIS LEVEL ALREADY HAS A QUEST WITH THIS TITLE/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Rename 1 flagged quest: each title can appear once per level')).toBeTruthy();
    const clash = screen.getByLabelText('QUEST 3') as HTMLInputElement;
    await user.clear(clash);
    await user.type(clash, 'Introduce my family on video');
    expect(screen.queryByText(/THIS LEVEL ALREADY HAS A QUEST WITH THIS TITLE/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Skill saved')).toBeTruthy();
    expect(await screen.findByText('Introduce my family on video')).toBeTruthy();
    expect(screen.getByText('Talk for 10 minutes')).toBeTruthy();
  });

  it('imports the same file as a template; the format guide is always in Config', async () => {
    const user = await start();
    await user.click(screen.getByRole('link', { name: 'CONFIG' }));
    await user.click(await screen.findByRole('button', { name: 'Copy format guide' }));
    expect(await navigator.clipboard.readText()).toMatch(/^# Skill import format/);
    expect(screen.getByRole('button', { name: 'Download example file' })).toBeTruthy();
    await user.click(await screen.findByRole('link', { name: '+ NEW TEMPLATE' }));
    await user.click(await screen.findByRole('button', { name: 'IMPORT FROM FILE OR TEXT' }));
    await user.click(screen.getByLabelText('OR PASTE IT HERE'));
    await user.paste(IMPORT_EXAMPLE);
    await user.click(screen.getByRole('button', { name: 'IMPORT TEXT' }));
    expect((screen.getByLabelText('TEMPLATE NAME') as HTMLInputElement).value).toBe('Chess');
    await user.click(screen.getByRole('button', { name: 'Save template' }));
    expect(await screen.findByText('Chess added to templates')).toBeTruthy();
  });

  it('a photo alone proves an output quest; it shows on the quest and can be removed in history', async () => {
    const user = await start();
    await createSpanish(user);
    await user.click(screen.getByRole('link', { name: /^Log progress/ }));
    await user.click(await screen.findByRole('button', { name: 'Rate 8 out of 10' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Quest cleared');

    await user.click(screen.getByRole('link', { name: /^Log progress/ }));
    expect(await screen.findByText('A PHOTO, A LINK OR A NOTE COUNTS AS PROOF')).toBeTruthy();
    const photo = new File([new Uint8Array([0xff, 0xd8, 1])], 'proof.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText('Add photo'), [photo, photo]);
    expect(await screen.findByText('PHOTOS · 2')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Remove photo 2' }));
    expect(screen.getByText('PHOTOS · 1')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Skill mastered')).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: /^LV 1 · Beginner/ }));
    expect(screen.getByText('OUTPUT · Photo proof')).toBeTruthy();

    // The photo is on the quest, and opens full size.
    await user.click(screen.getByRole('button', { name: /Introduce myself on video/ }));
    await user.click(await screen.findByRole('button', { name: 'Open photo 1' }));
    expect(screen.getByRole('dialog', { name: 'Photo' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'CLOSE' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // Removing the only proof is refused; swapping it for a note is fine.
    await user.click(screen.getByRole('link', { name: /FULL HISTORY/ }));
    await user.click(await screen.findByRole('button', { name: /Introduce myself on video/ }));
    await user.click(screen.getByRole('button', { name: 'Remove photo 1' }));
    await user.click(screen.getByRole('button', { name: 'SAVE FIX' }));
    expect(await screen.findByText('Keep a photo, link or note as proof')).toBeTruthy();
    await user.type(screen.getByLabelText('NOTE'), 'Filmed it');
    await user.click(screen.getByRole('button', { name: 'SAVE FIX' }));
    expect(await screen.findByText('Log fixed')).toBeTruthy();
    expect(screen.getByText('Proof noted · cleared')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open photo 1' })).toBeNull();
  });

  it('data survives a reload', async () => {
    const user = await start();
    await createSpanish(user);
    document.body.innerHTML = '';
    window.location.hash = '#/';
    render(<App />);
    expect(await screen.findByText('Spanish')).toBeTruthy();
    expect(screen.getByText('0/2 CLEARED · 2 QUESTS TO MASTERY')).toBeTruthy();
  });

  it('wishlist respects the active cap as a soft limit', async () => {
    const user = await start();
    await user.click(screen.getByRole('link', { name: 'CONFIG' }));
    await user.click(await screen.findByRole('button', { name: 'Decrease active skill slots' }));
    await user.click(screen.getByRole('button', { name: 'Decrease active skill slots' }));
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'active skill slots' })).getByText('1')).toBeTruthy());

    for (const [name, to] of [
      ['Guitar', 'QUESTS'],
      ['Chess', 'WISHLIST'],
      ['Drawing', 'WISHLIST'],
    ]) {
      await user.click(screen.getByRole('link', { name: to }));
      await user.click(await screen.findByRole('link', { name: to === 'QUESTS' ? '+ NEW SKILL' : '+ ADD TO WISHLIST' }));
      await user.type(await screen.findByLabelText('NAME'), name);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await screen.findByText(to === 'QUESTS' ? `${name} added` : `${name} parked`);
    }

    // Cap is 1 and Guitar is active: activating Chess asks to pause first.
    await screen.findByRole('heading', { name: 'Wishlist' });
    await user.click(screen.getByRole('button', { name: 'ACTIVATE Chess' }));
    expect(await screen.findByText(/Your 1 slot is full/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'PAUSE' }));
    expect(await screen.findByText('Chess activated')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'RESUME Guitar' })).toBeTruthy();

    // Override: go over the cap on purpose.
    await user.click(screen.getByRole('button', { name: 'ACTIVATE Drawing' }));
    await user.click(await screen.findByRole('button', { name: 'ACTIVATE ANYWAY' }));
    expect(await screen.findByText('Drawing activated')).toBeTruthy();

    await user.click(screen.getByRole('link', { name: 'QUESTS' }));
    expect(await screen.findByText('Chess')).toBeTruthy();
    expect(screen.getByText('Drawing')).toBeTruthy();
    expect(screen.queryByText('Guitar')).toBeNull();
    expect(screen.getByLabelText('2 of 1 active skill slots used')).toBeTruthy();
  });

  it('switches theme through tokens and remembers it', async () => {
    const user = await start();
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#C6F432');
    await user.click(screen.getByRole('link', { name: 'CONFIG' }));
    await user.click(await screen.findByRole('button', { name: /Neon grid/ }));
    expect(await screen.findByText('Neon grid on')).toBeTruthy();
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#3DE0FF');
    expect(document.documentElement.style.getPropertyValue('--label')).toBe('#FF4FA3');
    expect(localStorage.getItem('skill-tracker.theme')).toBe('neon');
    expect(screen.getByRole('button', { name: /Neon grid/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('imports a sync file from another device and resolves the conflict it brings', async () => {
    const user = await start();
    await user.click(screen.getByRole('link', { name: 'CONFIG' }));
    await user.click(await screen.findByRole('link', { name: /Sync with another device/ }));
    await screen.findByRole('heading', { name: 'Sync' });

    // Another device ("pc") made Spanish, then pc and "tablet" renamed it differently.
    const pc = new Device('pc');
    const tablet = new Device('tablet');
    const ids = seedSpanish(pc);
    tablet.pull(pc);
    pc.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Castellano' } });
    tablet.do({ type: 'skill.set', p: { skillId: ids.skill, field: 'name', value: 'Español' } });
    pc.pull(tablet);
    const file = new File([JSON.stringify(buildSyncFile(pc.events, 'pc', Date.now()))], 'sync.json', { type: 'application/json' });

    await user.upload(screen.getByLabelText('IMPORT SYNC FILE', { selector: 'input' }), file);
    expect(await screen.findByText('1 conflict to resolve')).toBeTruthy();
    expect(screen.getByText('NAME CHANGED ON BOTH DEVICES')).toBeTruthy();
    // Both versions side by side (the card title shows whichever is current for now).
    const values = [...document.querySelectorAll('.conflict-value')].map((el) => el.textContent);
    expect(values.sort()).toEqual(['Castellano', 'Español']);

    const option = screen.getByText('Español', { selector: '.conflict-value' }).closest('.conflict-option') as HTMLElement;
    await user.click(within(option).getByRole('button', { name: 'KEEP THIS' }));
    expect(await screen.findByText('Conflict resolved')).toBeTruthy();
    expect(await screen.findByText(/No conflicts\./)).toBeTruthy();

    // Same file again: nothing new.
    await user.upload(screen.getByLabelText('IMPORT SYNC FILE', { selector: 'input' }), file);
    expect(await screen.findByText('Already up to date')).toBeTruthy();

    await user.click(screen.getByRole('link', { name: 'QUESTS' }));
    expect(await screen.findByText('Español')).toBeTruthy();
  });

  it('refuses a file that is not an export and says why', async () => {
    const user = await start();
    window.location.hash = '#/sync';
    await screen.findByRole('heading', { name: 'Sync' });
    const junk = new File(['{"hello":1}'], 'junk.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText('IMPORT SYNC FILE', { selector: 'input' }), junk);
    expect((await screen.findByRole('alert')).textContent).toMatch(/not a Skill Tracker export/);
  });
});
