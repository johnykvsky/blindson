'use strict';

/**
 * Safety checks around starting and keeping games:
 *  - a broken schedule blocks Start Game, with the problem listed and its row marked
 *  - starting a new game over a saved one asks first, and "Keep Saved Game" keeps it
 *  - custom presets save, load, survive a reload and delete
 *  - a second tab taking over the game stops the first tab from overwriting it
 */

const { test, expect } = require('@playwright/test');
const { APP_URL, scheduleRow: row, setCell, clearScheduleToOneLevel, activePlayer, textOf } = require('./helpers');

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

test('a broken schedule blocks Start Game until it is fixed', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(APP_URL);
  await page.locator('#btn-setup-tournament').click();
  const issues = page.locator('#setup-timeline-issues');
  const toasts = page.locator('#toast-container');
  const start = page.locator('#btn-start-game');
  await expect(issues).toBeHidden();

  // Default schedule rows: L1..L4, Break 1, L5..L8, Break 2, L9, L10

  // Small blind above big blind
  await setCell(page, 0, 'sb', 20);
  await setCell(page, 0, 'bb', 10);
  await expect(issues).toBeVisible();
  await expect(issues).toHaveText('⚠ Level 1: small blind (20) is larger than big blind (10)');
  await expect(row(page, 0)).toHaveClass(/row-invalid/);
  await start.click();
  await expect(toasts).toContainText(
    'Fix the schedule first: Level 1: small blind (20) is larger than big blind (10)'
  );
  await expect(page.locator('#view-setup')).toBeVisible();
  await setCell(page, 0, 'sb', 5);
  await expect(issues).toBeHidden();
  await expect(row(page, 0)).not.toHaveClass(/row-invalid/);

  // Big blind of zero
  await setCell(page, 1, 'bb', 0);
  await expect(issues).toHaveText('⚠ Level 2: big blind must be greater than 0');
  await expect(row(page, 1)).toHaveClass(/row-invalid/);
  await start.click();
  await expect(toasts).toContainText('Fix the schedule first: Level 2: big blind must be greater than 0');
  await expect(page.locator('#view-setup')).toBeVisible();
  await setCell(page, 1, 'bb', 20);
  await expect(issues).toBeHidden();

  // Ending on a break: move Break 2 below the last two levels
  await row(page, 9).locator('[data-act="down"]').click();
  await row(page, 10).locator('[data-act="down"]').click();
  await expect(issues).toHaveText(
    '⚠ Schedule ends with a break: add a level after it or remove the break'
  );
  await expect(row(page, 11)).toHaveClass(/row-invalid/);
  await start.click();
  await expect(toasts).toContainText('Fix the schedule first: Schedule ends with a break');
  await expect(page.locator('#view-setup')).toBeVisible();

  // Several problems are all listed
  await setCell(page, 0, 'sb', 50);
  await expect(issues.locator('li')).toHaveCount(2);

  // Fixed: the game starts
  await setCell(page, 0, 'sb', 5);
  await row(page, 11).locator('[data-act="del"]').click();
  await expect(issues).toBeHidden();
  await start.click();
  await expect(page.locator('#view-game')).toBeVisible();

  // ---- A saved game is not replaced without asking ----
  await page.locator('#btn-quit-game').click();
  await page.locator('#btn-confirm-quit-game').click();
  await expect(page.locator('#resume-title')).toHaveText('Home Poker Night');
  await page.locator('#btn-setup-tournament').click();
  await page.locator('#input-game-name').fill('Another Night');
  await start.click();
  await expect(page.locator('#modal-confirm-new-game')).toBeVisible();
  await expect(page.locator('#confirm-new-game-name')).toHaveText('"Home Poker Night"');
  await page.locator('#modal-confirm-new-game').getByRole('button', { name: 'Keep Saved Game' }).click();
  await expect(page.locator('#modal-confirm-new-game')).toBeHidden();
  await expect(page.locator('#view-setup')).toBeVisible();
  await page.locator('#btn-setup-back').click();
  await expect(page.locator('#resume-title')).toHaveText('Home Poker Night');

  // Confirming replaces it
  await page.locator('#btn-setup-tournament').click();
  await page.locator('#input-game-name').fill('Another Night');
  await start.click();
  await page.locator('#btn-confirm-new-game').click();
  await expect(page.locator('#view-game')).toBeVisible();
  expect(await textOf(page, 'game-title-label')).toBe('Another Night');

  expect(errors).toEqual([]);
});

test('custom presets save, load, survive a reload and delete', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(APP_URL);
  await page.locator('#btn-setup-tournament').click();
  const presetSel = page.locator('#select-preset');
  const deleteBtn = page.locator('#btn-delete-preset');
  const rows = page.locator('#setup-schedule-body tr');

  // A 2-level, 7-minute structure
  await clearScheduleToOneLevel(page);
  await setCell(page, 0, 'sb', 30);
  await setCell(page, 0, 'bb', 60);
  await page.locator('#btn-add-level').click();
  await page.locator('#input-fill-duration').fill('7');
  await page.locator('#btn-fill-duration').click();

  // A preset needs a name
  await page.locator('#btn-save-preset').click();
  await page.locator('#btn-confirm-save-preset').click();
  await expect(page.locator('#toast-container')).toContainText('Please enter a preset name.');
  await expect(page.locator('#modal-save-preset')).toBeVisible();

  await page.locator('#input-preset-name').fill('My Turbo');
  await page.locator('#btn-confirm-save-preset').click();
  await expect(page.locator('#modal-save-preset')).toBeHidden();
  await expect(page.locator('#toast-container')).toContainText('Saved preset: My Turbo');
  await expect(presetSel.locator('option:checked')).toHaveText('★ My Turbo');
  await expect(deleteBtn).toBeVisible();

  // Another schedule, then load the preset back
  await page.locator('#btn-reset-defaults').click();
  await expect(rows).toHaveCount(12);
  await page.reload(); // presets are stored in the browser
  await page.locator('#btn-setup-tournament').click();
  await presetSel.selectOption({ label: '★ My Turbo' });
  await expect(page.locator('#toast-container')).toContainText('Loaded preset: My Turbo');
  await expect(rows).toHaveCount(2);
  await expect(row(page, 0).locator('[data-field="sb"]')).toHaveValue('30');
  await expect(row(page, 0).locator('[data-field="bb"]')).toHaveValue('60');
  await expect(row(page, 1).locator('[data-field="bb"]')).toHaveValue('120');
  await expect(row(page, 1).locator('[data-field="durationMin"]')).toHaveValue('7');
  await expect(page.locator('#setup-timeline-summary')).toHaveText(
    '2 levels • 0 breaks • Total planned: 14m'
  );

  // Built-in presets load too, and cannot be deleted
  await presetSel.selectOption({ label: 'Turbo Night (8 min levels)' });
  await expect(deleteBtn).toBeHidden();
  await expect(row(page, 0).locator('[data-field="durationMin"]')).toHaveValue('8');

  // Delete the custom preset
  await presetSel.selectOption({ label: '★ My Turbo' });
  await expect(deleteBtn).toBeVisible();
  await deleteBtn.click();
  await expect(page.locator('#toast-container')).toContainText('Preset deleted');
  await expect(presetSel.locator('option', { hasText: 'My Turbo' })).toHaveCount(0);
  await page.reload();
  await page.locator('#btn-setup-tournament').click();
  await expect(presetSel.locator('option', { hasText: 'My Turbo' })).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('a second tab taking over the game stops the first from overwriting it', async ({ context }) => {
  const tabA = await context.newPage();
  const errorsA = watchErrors(tabA);
  await tabA.goto(APP_URL);
  await tabA.locator('#btn-setup-tournament').click();
  await tabA.locator('#input-game-name').fill('Two Tabs');
  await tabA.locator('#input-new-player').fill('Ann, Bob');
  await tabA.locator('#btn-add-player').click();
  await tabA.locator('#btn-start-game').click();
  await expect(tabA.locator('#view-game')).toBeVisible();

  // Tab B opens the same game and records a rebuy
  const tabB = await context.newPage();
  const errorsB = watchErrors(tabB);
  await tabB.goto(APP_URL);
  await expect(tabB.locator('#resume-title')).toHaveText('Two Tabs');
  await tabB.locator('#btn-resume-saved').click();
  await expect(tabB.locator('#view-game')).toBeVisible();
  await activePlayer(tabB, 'Ann').locator('[data-act="rebuy"]').click();
  await expect(activePlayer(tabB, 'Ann')).toContainText('Rebuys: 1');

  // Tab A is told, paused, and no longer saves
  await expect(tabA.locator('#modal-stale-tab')).toBeVisible();
  await expect(tabA.locator('#paused-ribbon')).toBeVisible();
  const savedByB = await tabB.evaluate(() => localStorage.getItem('blindson_active_state_v1'));
  await tabA.locator('#modal-stale-tab').getByRole('button', { name: 'View Only' }).click();
  await activePlayer(tabA, 'Bob').locator('[data-act="rebuy"]').click();
  await tabA.locator('#btn-plus-1m').click();
  const savedNow = await tabA.evaluate(() => localStorage.getItem('blindson_active_state_v1'));
  expect(savedNow === savedByB, 'tab A must not overwrite the game saved by tab B').toBe(true);

  // Trying to resume the clock in tab A shows the warning again
  await tabA.locator('#btn-toggle-pause').click();
  await expect(tabA.locator('#modal-stale-tab')).toBeVisible();
  await expect(tabA.locator('#paused-ribbon')).toBeVisible();

  // Reload picks up tab B's game: Ann's rebuy is there, tab A's changes are not
  await tabA.locator('#btn-stale-tab-reload').click();
  await expect(tabA.locator('#resume-title')).toHaveText('Two Tabs');
  await tabA.locator('#btn-resume-saved').click();
  await expect(activePlayer(tabA, 'Ann')).toContainText('Rebuys: 1');
  await expect(activePlayer(tabA, 'Bob')).not.toContainText('Rebuys');
  await expect(tabA.locator('#stat-rebuys')).toHaveText('1');

  expect(errorsA).toEqual([]);
  expect(errorsB).toEqual([]);
});

test('a payout plan that cannot work is flagged in setup and when finishing', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(APP_URL);
  await page.locator('#btn-setup-tournament').click();
  const warning = page.locator('#setup-payout-warning');

  // Default plan: 5 paid places; only 2 players
  await page.locator('#input-new-player').fill('Ann, Bob');
  await page.locator('#btn-add-player').click();
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('5 paid places planned but only 2 players: at most 2 places');

  // Fixed amounts that do not fit the estimated pool (2 x 10 = 20)
  await page.locator('#input-setup-paid-places').fill('2');
  await page.locator('#input-setup-paid-places').press('Tab');
  const rules = page.locator('#setup-rules-list .rule-row');
  await rules.nth(0).locator('select').selectOption('fixed');
  await rules.nth(0).locator('input').fill('30');
  await expect(warning).toContainText('does not fit a prize pool of 20');
  // Fits, but fixed amounts do not scale: a reminder
  await rules.nth(0).locator('input').fill('15');
  await expect(warning).toContainText('Fixed amounts stay the same');
  // Back to shares: no warning
  await page.locator('[data-setup-split-preset="standard"]').click();
  await expect(warning).toBeHidden();

  // Plan 3 places, then one player fewer at the end: the wizard explains
  await page.locator('#input-new-player').fill('Cid');
  await page.locator('#btn-add-player').click();
  await page.locator('#input-setup-paid-places').fill('3');
  await page.locator('#input-setup-paid-places').press('Tab');
  await expect(warning).toBeHidden();
  await page.locator('#setup-player-list li').filter({ hasText: 'Cid' }).locator('button').click();
  await expect(warning).toContainText('3 paid places planned but only 2 players');
  await page.locator('#btn-start-game').click();
  await page.locator('#btn-finish-game').click();
  await expect(page.locator('#finish-plan-note')).toHaveText(
    '⚠ Planned 3 paid places, but only 2 players: paying 2 places with the standard split.'
  );
  await expect(page.locator('#input-paid-places')).toHaveValue('2');

  expect(errors).toEqual([]);
});
