'use strict';

/**
 * An unfinished setup survives leaving the screen and reloading the page, separately
 * for Full Tournament and Quick Blinds. Starting the game or "Clear Setup" ends it, and
 * importing a file replaces it (also when the file is for the other mode).
 */

const { test, expect } = require('@playwright/test');
const { APP_URL, scheduleRow: row, setCell, clearScheduleToOneLevel } = require('./helpers');

const restoredToast = (page) =>
  page.locator('#toast-container .toast', { hasText: 'Restored your unfinished setup' });

async function openTournamentSetup(page) {
  await page.locator('#btn-setup-tournament').click();
  await expect(page.locator('#view-setup')).toBeVisible();
}

test('an unfinished setup survives a reload, per mode, until started or cleared', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(APP_URL);

  // ---- Fill in part of a tournament setup ----
  await openTournamentSetup(page);
  await expect(restoredToast(page)).toHaveCount(0); // nothing to restore yet
  await page.locator('#input-game-name').fill('Draft Night');
  await page.locator('#input-buyin').fill('30');
  await page.locator('#chk-bounty-enabled').check();
  await page.locator('#input-new-player').fill('Ann, Bob, Cid');
  await page.locator('#btn-add-player').click();
  await page.locator('#input-setup-paid-places').fill('2');
  await page.locator('#input-setup-paid-places').press('Tab');
  await setCell(page, 0, 'sb', 15);
  await setCell(page, 0, 'bb', 30);
  await page.locator('#btn-setup-sound-test').click();
  await page.locator('#chk-sound-warn-blinds').uncheck();
  await page.locator('#modal-sound').getByRole('button', { name: 'Done' }).click();

  // ---- Reload: it all comes back when setup is opened again ----
  await page.reload();
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#resume-banner')).toBeHidden(); // a setup is not a saved game
  await openTournamentSetup(page);
  await expect(restoredToast(page)).toHaveCount(1);
  await expect(page.locator('#input-game-name')).toHaveValue('Draft Night');
  await expect(page.locator('#input-buyin')).toHaveValue('30');
  await expect(page.locator('#chk-bounty-enabled')).toBeChecked();
  await expect(page.locator('#setup-player-count')).toHaveText('3');
  await expect(page.locator('#input-setup-paid-places')).toHaveValue('2');
  await expect(row(page, 0).locator('[data-field="bb"]')).toHaveValue('30');
  await page.locator('#btn-setup-sound-test').click();
  await expect(page.locator('#chk-sound-warn-blinds')).not.toBeChecked();
  await page.locator('#modal-sound').getByRole('button', { name: 'Done' }).click();

  // ---- Quick Blinds has its own setup ----
  await page.locator('#btn-setup-back').click();
  await page.locator('#btn-quick-customize').click();
  await expect(page.locator('#setup-heading')).toHaveText('Quick Blinds Setup');
  await clearScheduleToOneLevel(page);
  await setCell(page, 0, 'durationMin', 7);
  await page.locator('#btn-setup-back').click();
  await openTournamentSetup(page);
  await expect(page.locator('#input-game-name')).toHaveValue('Draft Night'); // untouched
  await page.locator('#btn-setup-back').click();
  await page.locator('#btn-quick-customize').click();
  await expect(page.locator('#setup-schedule-body tr')).toHaveCount(1);
  await expect(row(page, 0).locator('[data-field="durationMin"]')).toHaveValue('7');

  // ---- Clear Setup: "Keep Setup" keeps it, confirming clears it for good ----
  await page.locator('#btn-setup-back').click();
  await openTournamentSetup(page);
  await page.locator('#btn-setup-clear').click();
  await page.locator('#modal-clear-setup').getByRole('button', { name: 'Keep Setup' }).click();
  await expect(page.locator('#input-game-name')).toHaveValue('Draft Night');
  await page.locator('#btn-setup-clear').click();
  await page.locator('#btn-confirm-clear-setup').click();
  await expect(page.locator('#input-game-name')).toHaveValue('Home Poker Night');
  await expect(page.locator('#setup-player-count')).toHaveText('0');
  await page.reload();
  await openTournamentSetup(page);
  await expect(page.locator('#input-game-name')).toHaveValue('Home Poker Night');
  await expect(restoredToast(page)).toHaveCount(0);

  // ---- Starting the game ends the setup ----
  await page.locator('#input-game-name').fill('Started Night');
  await page.locator('#btn-start-game').click();
  await expect(page.locator('#view-game')).toBeVisible();
  await page.locator('#btn-quit-game').click();
  await page.locator('#btn-confirm-quit-game').click();
  await openTournamentSetup(page);
  await expect(page.locator('#input-game-name')).toHaveValue('Home Poker Night');
  await expect(page.locator('#resume-banner')).toBeHidden();

  expect(errors).toEqual([]);
});

test('importing replaces the stored setup, also across modes', async ({ page }, testInfo) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(APP_URL);

  // Export a Quick Blinds setup
  await page.locator('#btn-quick-customize').click();
  await clearScheduleToOneLevel(page);
  await setCell(page, 0, 'durationMin', 9);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#btn-export-json').click(),
  ]);
  const quickFile = testInfo.outputPath('quick.json');
  await download.saveAs(quickFile);

  // An unfinished tournament setup
  await page.locator('#btn-setup-back').click();
  await openTournamentSetup(page);
  await page.locator('#input-game-name').fill('Old Draft');
  await page.locator('#input-new-player').fill('Ann, Bob');
  await page.locator('#btn-add-player').click();

  // Import the quick file into it: the old tournament setup is gone, the import is stored
  await page.locator('#input-import-json').setInputFiles(quickFile);
  await expect(page.locator('#setup-heading')).toHaveText('Quick Blinds Setup');
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('blindson_setup_draft_v1'))
  );
  expect(Object.keys(stored)).toEqual(['quick']);
  expect(stored.quick.config.timeline.map((x) => x.durationMin)).toEqual([9]);
  expect(stored.quick.players).toEqual([]);

  await page.reload();
  await openTournamentSetup(page);
  await expect(page.locator('#input-game-name')).toHaveValue('Home Poker Night');
  await expect(page.locator('#setup-player-count')).toHaveText('0');
  await page.locator('#btn-setup-back').click();
  await page.locator('#btn-quick-customize').click();
  await expect(row(page, 0).locator('[data-field="durationMin"]')).toHaveValue('9');

  expect(errors).toEqual([]);
});
