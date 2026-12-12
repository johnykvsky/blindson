'use strict';

/**
 * Crash / refresh recovery: a tournament in progress survives a page reload. The home
 * screen offers to resume it, and it comes back paused exactly where it was (level,
 * time left, elapsed time, players, rebuys, knockouts, bounties, undo) and carries on
 * correctly. Discarding the saved game removes it for good.
 */

const { test, expect } = require('@playwright/test');
const { APP_URL, activePlayer, knockOut, clockScreen, textOf, freezeClock } = require('./helpers');

const MIN = 60000;
const SEC = 1000;

test('a game in progress survives a reload and resumes where it was', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await freezeClock(page, new Date('2026-12-12T20:00:00Z'));
  await page.goto(APP_URL);

  // Default schedule (L1 5/10 10 min, L2 10/20 15 min, ...), bounty 5, buy-in 10
  await page.locator('#btn-setup-tournament').click();
  await page.locator('#input-game-name').fill('Reload Night');
  await page.locator('#chk-bounty-enabled').check();
  await page.locator('#input-new-player').fill('Ann, Bob, Cid');
  await page.locator('#btn-add-player').click();
  await page.locator('#btn-start-game').click();
  await expect(page.locator('#view-game')).toBeVisible();

  // 13 min in: level 2 with 12:00 left; then a rebuy, a knockout and +1 min
  await page.clock.runFor(13 * MIN);
  await activePlayer(page, 'Bob').locator('[data-act="rebuy"]').click();
  await knockOut(page, 'Cid', 'Ann');
  await page.locator('#btn-plus-1m').click();
  await page.clock.runFor(5 * SEC);
  let s = await clockScreen(page);
  expect([s.badge, s.blinds, s.clock, s.elapsed]).toEqual([
    'LEVEL 2 OF 10',
    '10 / 20',
    '12:55',
    '13:05',
  ]);

  // ---- Reload while the clock is running ----
  await page.reload();
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#resume-banner')).toBeVisible();
  await expect(page.locator('#resume-badge')).toHaveText('Unfinished Game Found');
  await expect(page.locator('#resume-title')).toHaveText('Reload Night');
  await expect(page.locator('#resume-meta')).toHaveText('Level 2 (10/20) • 3 players');
  await expect(page.locator('#btn-resume-saved')).toHaveText('Resume Game');

  // Time spent on the home screen does not count: the game comes back paused
  await page.clock.runFor(2 * MIN);
  await page.locator('#btn-resume-saved').click();
  await expect(page.locator('#view-game')).toBeVisible();
  await expect(page.locator('#paused-ribbon')).toBeVisible();
  s = await clockScreen(page);
  expect([s.badge, s.blinds, s.clock, s.elapsed, s.next]).toEqual([
    'LEVEL 2 OF 10',
    '10 / 20',
    '12:55',
    '13:05',
    '25 / 50',
  ]);

  // Players, money and history are all back
  expect(await textOf(page, 'game-title-label')).toBe('Reload Night');
  await expect(page.locator('#stat-players')).toHaveText('2 / 3');
  await expect(page.locator('#stat-rebuys')).toHaveText('1');
  await expect(page.locator('#stat-prize-pool')).toHaveText('40');
  await expect(page.locator('#stat-bounty-claimed')).toHaveText('1 KO');
  await expect(activePlayer(page, 'Bob')).toContainText('Rebuys: 1');
  await expect(activePlayer(page, 'Ann')).toContainText('🎯 1');
  await expect(page.locator('#game-eliminated-players li').filter({ hasText: 'Cid' })).toContainText(
    'KO by Ann'
  );
  await expect(page.locator('#btn-undo-action')).toBeEnabled();

  // Resume and carry on: the clock continues from 12:55 into level 3
  await page.locator('#btn-toggle-pause').click();
  await expect(page.locator('#paused-ribbon')).toBeHidden();
  await page.clock.runFor(55 * SEC);
  expect(await textOf(page, 'clock-time')).toBe('12:00');
  await page.clock.runFor(12 * MIN + SEC);
  s = await clockScreen(page);
  expect([s.badge, s.blinds, s.clock, s.elapsed]).toEqual(['LEVEL 3 OF 10', '25 / 50', '09:59', '26:01']);

  // Undo still works after the reload: the knockout from before is undone
  await page.locator('#btn-undo-action').click(); // undoes the Cid knockout (last undoable action)
  await expect(page.locator('#stat-players')).toHaveText('3 / 3');
  await expect(activePlayer(page, 'Cid')).toBeVisible();

  // ---- Reload again, this time discard the saved game ----
  await page.reload();
  await expect(page.locator('#resume-meta')).toHaveText('Level 3 (25/50) • 3 players');
  await page.locator('#btn-discard-saved').click();
  await expect(page.locator('#resume-banner')).toBeHidden();
  await page.reload();
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#resume-banner')).toBeHidden();

  expect(errors).toEqual([]);
});
