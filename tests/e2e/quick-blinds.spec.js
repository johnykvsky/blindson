'use strict';

/**
 * Quick Blinds mode: start in one click with the default schedule, drive the clock
 * with the host controls, quit to home, then customize a short schedule and run it
 * into overtime. Starting a new game over the saved one asks for confirmation.
 */

const { test, expect } = require('@playwright/test');
const { APP_URL, scheduleRow: row, setCell, clearScheduleToOneLevel, clockScreen, textOf, freezeClock } = require('./helpers');

const MIN = 60000;
const SEC = 1000;

test('quick blinds: one-click start, host controls, custom schedule into overtime', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await freezeClock(page, new Date('2026-12-12T20:00:00Z'));
  await page.goto(APP_URL);

  // ---------------- One-click start: default 10-level schedule ----------------
  await page.locator('#btn-quick-start-now').click();
  await expect(page.locator('#view-game')).toBeVisible();
  expect(await textOf(page, 'game-mode-badge')).toBe('QUICK BLINDS');
  expect(await textOf(page, 'game-title-label')).toBe('Blinds Timer');
  // No tournament features
  await expect(page.locator('#btn-finish-game')).toBeHidden();
  await expect(page.locator('#btn-toggle-sidebar')).toBeHidden();
  await expect(page.locator('#game-workspace')).toHaveClass(/sidebar-hidden/);

  // Default schedule: 10 levels + 2 breaks = 145 min
  expect(await clockScreen(page)).toMatchObject({
    badge: 'LEVEL 1 OF 10',
    clock: '10:00',
    blinds: '5 / 10',
    next: '10 / 20',
    nextSub: '15 min',
    endTitle: 'Planned End',
    endVal: '2:25:00',
    endClock: '(~22:25)',
    nextBreak: 'in 50:00',
  });

  await page.clock.runFor(10 * MIN + SEC);
  let s = await clockScreen(page);
  expect([s.badge, s.blinds, s.clock]).toEqual(['LEVEL 2 OF 10', '10 / 20', '14:59']);

  // Host controls: -1 / +1 minute, next / previous level
  await page.locator('#btn-minus-1m').click();
  expect(await textOf(page, 'clock-time')).toBe('13:59');
  await page.locator('#btn-plus-1m').click();
  expect(await textOf(page, 'clock-time')).toBe('14:59');
  await page.locator('#btn-next-level').click();
  s = await clockScreen(page);
  expect([s.badge, s.blinds, s.clock]).toEqual(['LEVEL 3 OF 10', '25 / 50', '10:00']);
  await page.locator('#btn-next-level').click();
  await page.locator('#btn-next-level').click();
  s = await clockScreen(page);
  expect([s.badge, s.clock, s.blinds]).toEqual(['Break 1', '10:00', 'Time remaining until play resumes']);
  await expect(page.locator('#break-actions-bar')).toBeHidden(); // no stack checkup in quick mode
  await page.locator('#btn-next-level').click();
  s = await clockScreen(page);
  expect([s.badge, s.blinds]).toEqual(['LEVEL 5 OF 10', '100 / 200']);
  await expect(page.locator('#current-ante-pill')).toBeHidden(); // antes are a tournament feature
  await page.locator('#btn-prev-level').click();
  expect(await textOf(page, 'stage-level-badge')).toBe('Break 1');

  // Clicking the clock pauses and resumes
  await page.locator('#clock-time').click();
  await expect(page.locator('#paused-ribbon')).toBeVisible();
  await page.clock.runFor(30 * SEC);
  expect(await textOf(page, 'clock-time')).toBe('10:00');
  await page.locator('#clock-time').click();
  await expect(page.locator('#paused-ribbon')).toBeHidden();

  // Quit to home: the session stays saved
  await page.locator('#btn-quit-game').click();
  await page.locator('#btn-confirm-quit-game').click();
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#resume-title')).toHaveText('Quick Blinds Session');
  await expect(page.locator('#resume-meta')).toHaveText('Break 1 • Quick Blinds mode');

  // ---------------- Customize: a 2-level, 1-minute schedule ----------------
  await page.locator('#btn-quick-customize').click();
  await expect(page.locator('#setup-heading')).toHaveText('Quick Blinds Setup');
  await expect(page.locator('#setup-tournament-col')).toBeHidden();
  await expect(page.locator('#lbl-ante-toggle')).toBeHidden();
  await expect(page.locator('#lbl-bounty-toggle')).toBeHidden();
  await clearScheduleToOneLevel(page);
  await setCell(page, 0, 'sb', 50);
  await setCell(page, 0, 'bb', 100);
  await page.locator('#btn-add-level').click();
  await page.locator('#input-fill-duration').fill('1');
  await page.locator('#btn-fill-duration').click();
  await expect(row(page, 1).locator('[data-field="bb"]')).toHaveValue('200');
  await expect(page.locator('#setup-timeline-summary')).toHaveText(
    '2 levels • 0 breaks • Total planned: 2m'
  );

  // Starting asks before replacing the saved session
  await page.locator('#btn-start-game').click();
  await expect(page.locator('#modal-confirm-new-game')).toBeVisible();
  await expect(page.locator('#confirm-new-game-name')).toHaveText('(Quick Blinds session)');
  await page.locator('#btn-confirm-new-game').click();
  await expect(page.locator('#view-game')).toBeVisible();

  s = await clockScreen(page);
  expect(s).toMatchObject({
    badge: 'LEVEL 1 OF 2',
    clock: '01:00',
    blinds: '50 / 100',
    next: '100 / 200',
    endVal: '02:00',
    nextBreak: 'None',
  });
  await page.clock.runFor(MIN + SEC);
  s = await clockScreen(page);
  expect(s).toMatchObject({ badge: 'LEVEL 2 OF 2', clock: '00:59', blinds: '100 / 200', next: 'Final Level' });

  // The last timed level runs out: overtime on the final blinds
  await page.clock.runFor(MIN + 4 * SEC);
  s = await clockScreen(page);
  expect(s).toMatchObject({
    badge: 'LEVEL 2 • FINAL LEVEL (OVERTIME)',
    clock: '+00:05',
    blinds: '100 / 200',
    endTitle: 'Schedule',
    endVal: 'Overtime',
  });

  expect(errors).toEqual([]);
});
