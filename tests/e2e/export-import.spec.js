'use strict';

/**
 * Export / import round trip through the real UI: set up a tournament with every
 * option changed from its default, export it (the real downloaded file), start a
 * fresh empty tournament, import the file, and check the setup matches exactly.
 */

const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const {
  APP_URL,
  scheduleRow: row,
  setCell,
  selectByText,
  clearScheduleToOneLevel,
} = require('./helpers');

// Everything the setup holds, without generated ids (they are new after an import)
function setupSnapshot(page) {
  return page.evaluate(() => {
    const state = window.Blindson.State.Store.state;
    const cfg = JSON.parse(JSON.stringify(state.config));
    const dealer = state.players.find((p) => p.id === cfg.dealerPlayerId);
    delete cfg.dealerPlayerId;
    cfg.timeline.forEach((item) => delete item.id);
    return {
      config: cfg,
      dealer: dealer ? dealer.name : null,
      players: state.players.map((p) => ({ name: p.name, seat: p.seat, status: p.status })),
    };
  });
}

async function setRule(page, idx, type, value) {
  const r = page.locator('#setup-rules-list .rule-row').nth(idx);
  await r.locator('select').selectOption(type);
  if (value !== undefined) await r.locator('input').fill(value);
}

test('export a full setup, start fresh, import it back: everything matches', async ({ page }, testInfo) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(APP_URL);

  // ---------------- 1. Set up a tournament (every option off its default) ----------------
  await page.locator('#btn-setup-tournament').click();
  await page.locator('#input-game-name').fill('Export Night');
  await page.locator('#input-starting-stack').fill('7500');
  await page.locator('#input-rebuy-stack').fill('4000');
  await page.locator('#input-buyin').fill('25');
  await page.locator('#input-rebuy-cost').fill('30');
  await page.locator('#chk-progressive-rebuy').check();
  await page.locator('#chk-bounty-enabled').check();
  await page.locator('#input-bounty-value').fill('10');
  await page.locator('#chk-ante-enabled').check();

  // Schedule: L1 10/20 12m, Coffee break 7m, L2 20/40 ante 5, L3 40/80 ante 10 no limit
  await clearScheduleToOneLevel(page);
  await setCell(page, 0, 'sb', 10);
  await setCell(page, 0, 'bb', 20);
  await setCell(page, 0, 'ante', 0);
  await setCell(page, 0, 'durationMin', 12);
  await page.locator('#btn-add-level').click();
  await page.locator('#btn-add-level').click();
  await row(page, 0).locator('[data-act="insert-break"]').click();
  await setCell(page, 1, 'label', 'Coffee');
  await setCell(page, 1, 'note', 'Refill');
  await setCell(page, 1, 'durationMin', 7);
  await setCell(page, 2, 'ante', 5);
  await setCell(page, 3, 'ante', 10);
  await setCell(page, 3, 'durationMin', 20);
  await row(page, 3).locator('[data-field="unlimited"]').check();

  // Players, random seats, fixed dealer
  await page.locator('#input-new-player').fill('Ann, Bob, Cid, Dee, Eve');
  await page.locator('#btn-add-player').click();
  await page.locator('#btn-shuffle-seats').click();
  await selectByText(page.locator('#select-setup-dealer'), 'Cid');
  await page.locator('#select-setup-dealer-seat').selectOption('7');

  // Planned payout: 4 places, every kind of rule, rounding to 5
  await page.locator('#input-setup-paid-places').fill('4');
  await page.locator('#input-setup-paid-places').press('Tab');
  await page.locator('#select-setup-rounding').selectOption('5');
  await setRule(page, 0, 'fraction_total', '1/2');
  await setRule(page, 1, 'fraction_rest', '1/2');
  await setRule(page, 2, 'fixed', '10');
  await setRule(page, 3, 'remainder');

  // Sound settings: no warning before blinds go up
  await page.locator('#btn-setup-sound-test').click();
  await page.locator('#chk-sound-warn-blinds').uncheck();
  await page.locator('#modal-sound').getByRole('button', { name: 'Done' }).click();

  const before = await setupSnapshot(page);
  expect(before.config).toMatchObject({
    mode: 'tournament',
    name: 'Export Night',
    startingStack: 7500,
    rebuyStack: 4000,
    buyIn: 25,
    rebuyCost: 30,
    progressiveRebuy: true,
    bountyEnabled: true,
    bountyValue: 10,
    anteEnabled: true,
    warnBeforeBlindsUp: false,
    dealerSeat: 7,
    payout: {
      paidPlaces: 4,
      roundingStep: 5,
      rules: [
        { type: 'fraction_total', value: '1/2' },
        { type: 'fraction_rest', value: '1/2' },
        { type: 'fixed', value: '10' },
        { type: 'remainder', value: '' },
      ],
    },
  });
  expect(
    before.config.timeline.map((x) =>
      x.type === 'level'
        ? [x.sb, x.bb, x.ante, x.durationMin, x.unlimited]
        : [x.label, x.note, x.durationMin]
    )
  ).toEqual([
    [10, 20, 0, 12, false],
    ['Coffee', 'Refill', 7],
    [20, 40, 5, 15, false],
    [40, 80, 10, 20, true],
  ]);
  expect(before.dealer).toBe('Cid');
  expect(before.players.find((p) => p.name === 'Cid').seat).toBe(7);
  expect(before.players.map((p) => p.name).sort()).toEqual(['Ann', 'Bob', 'Cid', 'Dee', 'Eve']);

  // ---------------- 2. Export ----------------
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#btn-export-json').click(),
  ]);
  expect(download.suggestedFilename()).toBe('blindson-export-night.json');
  const filePath = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(filePath);
  const file = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  expect(file).toMatchObject({
    format: 'blindson-tournament',
    version: 1,
    settings: { name: 'Export Night', buyIn: 25, payout: { paidPlaces: 4 } },
    dealer: { player: 'Cid', seat: 7 },
  });
  expect(file.players).toHaveLength(5);
  expect(file.timeline).toHaveLength(4);

  // ---------------- 3. Start a fresh, empty tournament ----------------
  // Leaving and coming back restores the unfinished setup...
  await page.locator('#btn-setup-back').click();
  await expect(page.locator('#view-home')).toBeVisible();
  await page.locator('#btn-setup-tournament').click();
  await expect(page.locator('#input-game-name')).toHaveValue('Export Night');
  // ...so start over with Clear Setup
  await page.locator('#btn-setup-clear').click();
  await page.locator('#btn-confirm-clear-setup').click();
  await expect(page.locator('#input-game-name')).toHaveValue('Home Poker Night');
  await expect(page.locator('#setup-player-count')).toHaveText('0');
  await expect(page.locator('#input-buyin')).toHaveValue('10');
  await expect(page.locator('#input-setup-paid-places')).toHaveValue('5');
  await expect(page.locator('#chk-bounty-enabled')).not.toBeChecked();
  const fresh = await setupSnapshot(page);
  expect(fresh.players).toEqual([]);
  expect(fresh.config).not.toEqual(before.config);

  // ---------------- 4. Import ----------------
  await page.locator('#input-import-json').setInputFiles(filePath);
  await expect(page.locator('#toast-container')).toContainText('Imported tournament (5 players)');

  // The whole setup is back, seats and dealer included
  const after = await setupSnapshot(page);
  expect(after).toEqual(before);

  // ...and the screen shows it
  await expect(page.locator('#input-game-name')).toHaveValue('Export Night');
  await expect(page.locator('#input-starting-stack')).toHaveValue('7500');
  await expect(page.locator('#input-rebuy-stack')).toHaveValue('4000');
  await expect(page.locator('#input-buyin')).toHaveValue('25');
  await expect(page.locator('#input-rebuy-cost')).toHaveValue('30');
  await expect(page.locator('#chk-progressive-rebuy')).toBeChecked();
  await expect(page.locator('#chk-bounty-enabled')).toBeChecked();
  await expect(page.locator('#input-bounty-value')).toHaveValue('10');
  await expect(page.locator('#chk-ante-enabled')).toBeChecked();

  await expect(page.locator('#setup-timeline-summary')).toHaveText(
    '3 levels (final unlimited) • 1 break • Until final level: 34m'
  );
  const cell = (r, f) => row(page, r).locator(`[data-field="${f}"]`);
  await expect(cell(0, 'sb')).toHaveValue('10');
  await expect(cell(0, 'bb')).toHaveValue('20');
  await expect(cell(0, 'durationMin')).toHaveValue('12');
  await expect(cell(1, 'label')).toHaveValue('Coffee');
  await expect(cell(1, 'note')).toHaveValue('Refill');
  await expect(cell(1, 'durationMin')).toHaveValue('7');
  await expect(cell(2, 'ante')).toHaveValue('5');
  await expect(cell(3, 'ante')).toHaveValue('10');
  await expect(cell(3, 'unlimited')).toBeChecked();
  await expect(cell(3, 'durationMin')).toBeDisabled();

  await expect(page.locator('#setup-player-count')).toHaveText('5');
  const dealerSel = page.locator('#select-setup-dealer');
  await expect(dealerSel.locator('option:checked')).toHaveText('Cid');
  await expect(page.locator('#select-setup-dealer-seat')).toHaveValue('7');

  await expect(page.locator('#input-setup-paid-places')).toHaveValue('4');
  await expect(page.locator('#select-setup-rounding')).toHaveValue('5');
  const rules = page.locator('#setup-rules-list .rule-row');
  await expect(rules).toHaveCount(4);
  await expect(rules.nth(0).locator('select')).toHaveValue('fraction_total');
  await expect(rules.nth(0).locator('input')).toHaveValue('1/2');
  await expect(rules.nth(1).locator('select')).toHaveValue('fraction_rest');
  await expect(rules.nth(1).locator('input')).toHaveValue('1/2');
  await expect(rules.nth(2).locator('select')).toHaveValue('fixed');
  await expect(rules.nth(2).locator('input')).toHaveValue('10');
  await expect(rules.nth(3).locator('select')).toHaveValue('remainder');
  await expect(page.locator('#setup-payout-pool-note')).toHaveText(
    'Estimated pool: 125 (5 players × 25, before rebuys)'
  );

  await page.locator('#btn-setup-sound-test').click();
  await expect(page.locator('#chk-sound-warn-blinds')).not.toBeChecked();
  await page.locator('#modal-sound').getByRole('button', { name: 'Done' }).click();

  expect(errors).toEqual([]);
});
