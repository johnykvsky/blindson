'use strict';

/**
 * Problems the host must know about are shown, not swallowed:
 *  - the browser refusing (or not supporting) keeping the screen awake
 *  - the browser refusing to save the game
 *  - a one-time tip when coming back to a tab that was hidden while the clock ran
 */

const { test, expect } = require('@playwright/test');
const { APP_URL } = require('./helpers');

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

// Replace the Wake Lock API before the app loads: 'grant', or 'missing'
async function stubWakeLock(page, mode) {
  await page.addInitScript((m) => {
    if (m === 'missing') {
      Object.defineProperty(Navigator.prototype, 'wakeLock', { get: () => undefined, configurable: true });
      return;
    }
    Object.defineProperty(Navigator.prototype, 'wakeLock', {
      configurable: true,
      get: () => ({
        request: () =>
          Promise.resolve({ release: () => Promise.resolve(), addEventListener: () => {} }),
      }),
    });
  }, mode);
}

const wakeBadge = (page) => page.locator('#status-wake-warning');
const saveBadge = (page) => page.locator('#status-save-warning');

test('no warnings when the screen can be kept awake and saving works', async ({ page }) => {
  const errors = watchErrors(page);
  await stubWakeLock(page, 'grant');
  await page.goto(APP_URL);
  await page.locator('#btn-quick-start-now').click();
  await expect(page.locator('#view-game')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(wakeBadge(page)).toBeHidden();
  await expect(saveBadge(page)).toBeHidden();
  expect(errors).toEqual([]);
});

test('a refused screen-awake request is shown while the screen should stay on', async ({ page }) => {
  // Headless Chromium refuses screen wake locks, like a battery saver would
  const errors = watchErrors(page);
  await page.goto(APP_URL);
  await page.locator('#btn-quick-start-now').click();
  await expect(wakeBadge(page)).toBeVisible();
  await expect(wakeBadge(page)).toHaveText('🔅 Screen may sleep');
  await expect(wakeBadge(page)).toHaveAttribute('title', /refused to keep the screen awake/);
  await expect(page.locator('#toast-container')).toContainText('refused to keep the screen awake');

  // Paused (not fullscreen) the screen may sleep anyway: no warning
  await page.locator('#btn-toggle-pause').click();
  await expect(wakeBadge(page)).toBeHidden();
  await page.locator('#btn-toggle-pause').click();
  await expect(wakeBadge(page)).toBeVisible();
  // The message is shown once, the badge stays
  await expect(page.locator('#toast-container .toast', { hasText: 'refused' })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a browser without screen-awake support is shown', async ({ page }) => {
  const errors = watchErrors(page);
  await stubWakeLock(page, 'missing');
  await page.goto(APP_URL);
  await page.locator('#btn-quick-start-now').click();
  await expect(wakeBadge(page)).toBeVisible();
  await expect(wakeBadge(page)).toHaveAttribute('title', /cannot keep the screen awake/);
  expect(errors).toEqual([]);
});

test('a browser refusing to save is shown until saving works again', async ({ page }) => {
  const errors = watchErrors(page);
  await stubWakeLock(page, 'grant');
  await page.goto(APP_URL);
  await page.locator('#btn-quick-start-now').click();
  await expect(saveBadge(page)).toBeHidden();

  await page.evaluate(() => {
    window.__realSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      throw new DOMException('Storage full', 'QuotaExceededError');
    };
  });
  await page.locator('#btn-plus-1m').click(); // any change saves
  await expect(saveBadge(page)).toBeVisible();
  await expect(saveBadge(page)).toHaveText('⚠ Not saving');
  await expect(page.locator('#toast-container')).toContainText('not saving the game');

  await page.evaluate(() => {
    Storage.prototype.setItem = window.__realSetItem;
  });
  await page.locator('#btn-minus-1m').click();
  await expect(saveBadge(page)).toBeHidden();
  expect(errors).toEqual([]);
});

test('coming back to a hidden tab shows the background-sound tip once', async ({ page }) => {
  const errors = watchErrors(page);
  await stubWakeLock(page, 'grant');
  await page.goto(APP_URL);
  await page.locator('#btn-quick-start-now').click();
  const setVisibility = (state) =>
    page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  const tips = page.locator('#toast-container .toast', { hasText: 'Tip: keep this tab visible' });

  await setVisibility('hidden');
  await setVisibility('visible');
  await expect(tips).toHaveCount(1);
  await expect(tips).toContainText('the clock itself stays exact');

  // Not again, even after a reload
  await setVisibility('hidden');
  await setVisibility('visible');
  await page.waitForTimeout(200);
  await expect(tips).toHaveCount(1);
  await page.reload();
  await page.locator('#btn-resume-saved').click();
  await page.locator('#btn-toggle-pause').click();
  await setVisibility('hidden');
  await setVisibility('visible');
  await expect(tips).toHaveCount(0);
  expect(errors).toEqual([]);
});
