'use strict';

/**
 * Editing the schedule during a game: played and current rows are locked, upcoming
 * rows can be changed (values, inserted break, added / deleted level) and the clock,
 * next level and planned end follow at once. Adding a level in overtime plays on.
 */

const { test, expect } = require('@playwright/test');
const { APP_URL, setCell, clearScheduleToOneLevel, clockScreen, textOf, freezeClock } = require('./helpers');

const MIN = 60000;
const SEC = 1000;

const liveRow = (page, i) => page.locator('#live-schedule-body tr').nth(i);
async function setLiveCell(page, rowIdx, field, value) {
  const inp = liveRow(page, rowIdx).locator(`[data-field="${field}"]`);
  await inp.fill(String(value));
  await inp.press('Tab');
}

test('upcoming rows can be edited during the game; played and current are locked', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await freezeClock(page, new Date('2026-12-12T20:00:00Z'));
  await page.goto(APP_URL);

  // Quick game: 5/10, 10/20, 20/40, one minute each
  await page.locator('#btn-quick-customize').click();
  await clearScheduleToOneLevel(page);
  await setCell(page, 0, 'sb', 5);
  await setCell(page, 0, 'bb', 10);
  await page.locator('#btn-add-level').click();
  await page.locator('#btn-add-level').click();
  await page.locator('#input-fill-duration').fill('1');
  await page.locator('#btn-fill-duration').click();
  await page.locator('#btn-start-game').click();
  await expect(page.locator('#view-game')).toBeVisible();

  await page.clock.runFor(70 * SEC); // level 2, 50 s left
  expect((await clockScreen(page)).badge).toBe('LEVEL 2 OF 3');

  await page.locator('#btn-game-edit').click();
  await expect(page.locator('#modal-schedule')).toBeVisible();
  const rows = page.locator('#live-schedule-body tr');
  await expect(rows).toHaveCount(3);

  // Played and current rows are locked; nothing can move above the current row
  await expect(liveRow(page, 0).locator('[data-field="sb"]')).toBeDisabled();
  await expect(liveRow(page, 0)).toHaveClass(/completed-live-row/);
  await expect(liveRow(page, 1).locator('[data-field="durationMin"]')).toBeDisabled();
  await expect(liveRow(page, 1).locator('[data-act="del"]')).toBeDisabled();
  await expect(liveRow(page, 1)).toHaveClass(/current-live-row/);
  await expect(liveRow(page, 2).locator('[data-act="up"]')).toBeDisabled();
  await expect(liveRow(page, 2).locator('[data-field="sb"]')).toBeEnabled();

  // Edit the next level: two cells in a row both stick
  await setLiveCell(page, 2, 'sb', 25);
  await setLiveCell(page, 2, 'bb', 50);
  await setLiveCell(page, 2, 'durationMin', 2);
  let s = await clockScreen(page);
  expect([s.clock, s.next, s.nextSub, s.endVal]).toEqual(['00:50', '25 / 50', '2 min', '02:50']);

  // A break right after the current level
  await liveRow(page, 1).locator('[data-act="insert-break"]').click();
  await expect(rows).toHaveCount(4);
  await setLiveCell(page, 2, 'label', 'Smoke');
  await setLiveCell(page, 2, 'durationMin', 1);
  s = await clockScreen(page);
  expect([s.nextLabel, s.next, s.endVal, s.nextBreak]).toEqual([
    'UP NEXT: BREAK',
    'Smoke (1 min)',
    '03:50',
    'in 00:50',
  ]);

  // Add a level at the end, then delete it again
  await page.locator('#btn-live-add-level').click();
  await expect(rows).toHaveCount(5);
  await expect(liveRow(page, 4).locator('[data-field="bb"]')).toHaveValue('100');
  await expect(page.locator('#live-schedule-summary')).toContainText('4 levels');
  await liveRow(page, 4).locator('[data-act="del"]').click();
  await expect(rows).toHaveCount(4);
  await expect(page.locator('#live-schedule-summary')).toHaveText(
    '3 levels • 1 break • Total planned: 5m'
  );

  // A problem is flagged, not hidden
  await setLiveCell(page, 3, 'sb', 99);
  await expect(page.locator('#live-schedule-issues')).toContainText(
    'Level 3: small blind (99) is larger than big blind (50)'
  );
  await setLiveCell(page, 3, 'sb', 25);
  await expect(page.locator('#live-schedule-issues')).toBeHidden();
  await page.locator('#modal-schedule').getByRole('button', { name: 'Close' }).click();

  // The game follows the edited schedule
  await page.clock.runFor(51 * SEC);
  s = await clockScreen(page);
  expect([s.badge, s.clock]).toEqual(['Smoke', '00:59']);
  await page.clock.runFor(60 * SEC);
  s = await clockScreen(page);
  expect([s.badge, s.blinds, s.clock]).toEqual(['LEVEL 3 OF 3', '25 / 50', '01:59']);

  // Run out the last level, then add one: play moves on from overtime
  await page.clock.runFor(2 * MIN + 5 * SEC);
  expect(await textOf(page, 'clock-time')).toBe('+00:06'); // 1:59 left + 2:05

  await page.locator('#btn-game-edit').click();
  await page.locator('#btn-live-add-level').click();
  await expect(page.locator('#toast-container')).toContainText('Overtime ended');
  await page.locator('#modal-schedule').getByRole('button', { name: 'Close' }).click();
  s = await clockScreen(page);
  expect([s.badge, s.blinds, s.clock]).toEqual(['LEVEL 4 OF 4', '50 / 100', '15:00']);

  // The edits are saved with the game
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('blindson_active_state_v1')).config.timeline.map((x) => x.label || x.bb)
  );
  expect(saved).toEqual([10, 20, 'Smoke', 50, 100]);

  expect(errors).toEqual([]);
});
