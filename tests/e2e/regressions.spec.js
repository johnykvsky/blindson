'use strict';

/**
 * Edge cases that once lost data or misbehaved: discarded games coming back, tabs taking
 * over each other's games, switching setup modes, shortcuts, live schedule typing.
 */

const { test, expect } = require('@playwright/test');
const { APP_URL, textOf } = require('./helpers');

const savedGame = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('blindson_active_state_v1') || 'null'));
const status = (page) => page.evaluate(() => window.Blindson.State.Store.state.status);

async function quitToHome(page) {
  await page.locator('#btn-quit-game').click();
  await page.locator('#btn-confirm-quit-game').click();
}

async function viewOnly(page) {
  await expect(page.locator('#modal-stale-tab')).toBeVisible();
  await page.locator('#modal-stale-tab [data-close-modal]').click();
}

test('a discarded game stays discarded after a reload', async ({ page }) => {
  await page.goto(APP_URL);
  await page.locator('#btn-quick-start-now').click();
  await quitToHome(page);
  await page.locator('#btn-discard-saved').click();
  await page.reload();
  await expect(page.locator('#resume-banner')).toBeHidden();
  expect(await savedGame(page)).toBeNull();
});

test('a tab that lost its game to another tab saves a new game again', async ({ context }) => {
  const a = await context.newPage();
  await a.goto(APP_URL);
  await a.locator('#btn-quick-start-now').click();
  const b = await context.newPage();
  await b.goto(APP_URL);
  await b.locator('#btn-resume-saved').click();

  await viewOnly(a);
  await quitToHome(a);
  await a.locator('#btn-setup-tournament').click();
  await a.locator('#input-game-name').fill('Brand New');
  await a.locator('#btn-start-game').click();
  await a.locator('#btn-confirm-new-game').click();
  expect((await savedGame(a)).config.name).toBe('Brand New');
  await expect(b.locator('#modal-stale-tab')).toBeVisible();
});

test('"Start New Game" in an outdated results tab keeps the other tab\'s game', async ({ context }) => {
  const a = await context.newPage();
  await a.goto(APP_URL);
  await a.locator('#btn-setup-tournament').click();
  await a.locator('#input-new-player').fill('Ann, Bob');
  await a.locator('#btn-add-player').click();
  await a.locator('#btn-start-game').click();
  await a.locator('#btn-finish-game').click();
  await a.locator('#btn-step1-next').click();
  await a.locator('#btn-step2-next').click();

  const b = await context.newPage();
  await b.goto(APP_URL);
  await b.locator('#btn-quick-start-now').click();
  await b.locator('#btn-confirm-new-game').click();

  await viewOnly(a);
  await a.locator('#btn-new-game-after-finish').click();
  expect((await savedGame(a)).config.mode).toBe('quick');
  await expect(a.locator('#resume-banner')).toBeVisible();
  await expect(b.locator('#modal-stale-tab')).toBeHidden();
  expect(await status(b)).toBe('running');
});

test('switching setup modes keeps each unfinished setup', async ({ page }) => {
  const minutes = page.locator('#setup-schedule-body [data-field="durationMin"]').first();
  await page.goto(APP_URL);
  await page.locator('#btn-quick-customize').click();
  await page.locator('#input-fill-duration').fill('33');
  await page.locator('#btn-fill-duration').click();
  await page.locator('#btn-setup-back').click();

  await page.locator('#btn-setup-tournament').click();
  await page.locator('#chk-ante-enabled').check();
  await page.locator('#chk-bounty-enabled').check();
  await page.locator('#input-new-player').fill('Ann, Bob');
  await page.locator('#btn-add-player').click();

  await page.locator('#btn-switch-quick').click();
  await expect(minutes).toHaveValue('33');
  await page.locator('#btn-switch-tournament').click();
  await expect(minutes).toHaveValue('10');
  await expect(page.locator('#chk-ante-enabled')).toBeChecked();
  await expect(page.locator('#chk-bounty-enabled')).toBeChecked();
  await expect(page.locator('#setup-player-count')).toHaveText('2');
});

test('a schedule carries over to a mode without its own setup', async ({ page }) => {
  await page.goto(APP_URL);
  await page.locator('#btn-quick-customize').click();
  await page.locator('#input-fill-duration').fill('33');
  await page.locator('#btn-fill-duration').click();
  await page.locator('#btn-switch-tournament').click();
  await expect(page.locator('#setup-schedule-body [data-field="durationMin"]').first()).toHaveValue('33');
});

test('switching modes loses nothing when the browser cannot store', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new Error('blocked'); };
  });
  await page.goto(APP_URL);
  await page.locator('#btn-setup-tournament').click();
  await page.locator('#chk-bounty-enabled').check();
  await page.locator('#input-new-player').fill('Ann, Bob');
  await page.locator('#btn-add-player').click();
  await page.locator('#btn-switch-quick').click();
  await page.locator('#btn-switch-tournament').click();
  await expect(page.locator('#setup-player-count')).toHaveText('2');
  await expect(page.locator('#chk-bounty-enabled')).toBeChecked();
});

test('an untouched setup is not announced as unfinished', async ({ page }) => {
  await page.goto(APP_URL);
  await page.locator('#btn-setup-tournament').click();
  await page.locator('#btn-setup-back').click();
  await page.waitForTimeout(50);
  await page.locator('#btn-setup-tournament').click();
  expect(await textOf(page, 'toast-container')).toBe('');
});

test('the countdown setting chosen on Home applies to new games', async ({ page }) => {
  await page.goto(APP_URL);
  await page.locator('#btn-home-sound-test').click();
  await page.locator('#chk-sound-warn-blinds').uncheck();
  await page.locator('#modal-sound .modal-footer button').click();
  await page.reload();
  await page.locator('#btn-quick-start-now').click();
  expect((await savedGame(page)).config.warnBeforeBlindsUp).toBe(false);
});

test('keyboard: Ctrl+F is left alone, held Space toggles once, Enter works on the clock', async ({ page }) => {
  await page.goto(APP_URL);
  await page.locator('#btn-quick-start-now').click();
  await page.keyboard.press('Control+f');
  await expect(page.locator('body')).not.toHaveClass(/clock-fullscreen/);

  await page.keyboard.down('Space');
  await page.keyboard.down('Space'); // auto-repeat
  await page.keyboard.up('Space');
  expect(await status(page)).toBe('paused');

  await page.locator('#clock-stage').focus();
  await page.keyboard.press('Enter');
  expect(await status(page)).toBe('running');
});

test('typing in the live schedule survives a level change', async ({ page }) => {
  await page.goto(APP_URL);
  await page.locator('#btn-quick-start-now').click();
  await page.locator('#btn-game-edit').click();
  const cell = (i) => page.locator('#live-schedule-body tr').nth(i).locator('[data-field="sb"]');
  const sb = (i) =>
    page.evaluate((n) => window.Blindson.State.Store.state.config.timeline[n].sb, i);
  const nextLevel = () => page.evaluate(() => window.Blindson.Timer.nextStep());

  await cell(5).fill('12');
  await nextLevel();
  await expect(cell(5)).toBeFocused();
  expect(await sb(5)).toBe(100); // half-typed: not stored yet
  await page.keyboard.type('3');
  await expect(cell(5)).toHaveValue('123');
  await nextLevel();
  await cell(5).blur(); // leaving without typing more still stores it
  expect(await sb(5)).toBe(123);

  // The row being typed in becomes the current one: it is locked and keeps its value
  await cell(3).fill('7');
  await nextLevel();
  await expect(cell(3)).toBeDisabled();
  await expect(cell(3)).toHaveValue('50');
  expect(await sb(3)).toBe(50);
});

test('damaged custom presets are skipped', async ({ page }) => {
  await page.goto(APP_URL);
  await page.evaluate(() =>
    localStorage.setItem('blindson_custom_presets_v1', JSON.stringify([null, { id: 'x' }, 5]))
  );
  await page.locator('#btn-setup-tournament').click();
  await expect(page.locator('#setup-schedule-body tr')).toHaveCount(12);
  await expect(page.locator('#select-preset option')).toHaveCount(4);
});

test('warning badges use the light colors in Auto theme on a light system', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(APP_URL);
  await expect(page.locator('#status-save-warning')).toHaveCSS('color', 'rgb(146, 64, 14)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('#status-save-warning')).toHaveCSS('color', 'rgb(253, 230, 138)');
});
