'use strict';

/**
 * Managing players during a tournament: late entry (and a duplicate name refused),
 * progressive rebuys, marking a player out (no bounties), re-entry, undo of each step,
 * changing the fixed dealer, and a seat reshuffle on a break (undoable, dealer stays put).
 */

const { test, expect } = require('@playwright/test');
const { APP_URL, activePlayer, selectByText, textOf, freezeClock } = require('./helpers');

const seatOf = (page, name) => activePlayer(page, name).locator('.seat-pill');

function players(page) {
  return page.evaluate(() => {
    const st = window.Blindson.State.Store.state;
    return st.players.map((p) => ({
      name: p.name,
      seat: p.seat,
      status: p.status,
      rebuys: p.rebuys,
      dealer: p.id === st.config.dealerPlayerId,
    }));
  });
}

test('late entry, rebuys, out, re-entry, undo, dealer change and seat shuffle', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await freezeClock(page, new Date('2026-12-12T20:00:00Z'));
  await page.goto(APP_URL);

  // Buy-in and rebuy 10, progressive rebuys, no bounties; seats 1-4 in order
  await page.locator('#btn-setup-tournament').click();
  await page.locator('#chk-progressive-rebuy').check();
  await page.locator('#input-new-player').fill('Ann, Bob, Cid, Dee');
  await page.locator('#btn-add-player').click();
  await page.locator('#btn-start-game').click();
  await expect(page.locator('#view-game')).toBeVisible();
  await expect(page.locator('#stat-players')).toHaveText('4 / 4');
  await expect(page.locator('#stat-prize-pool')).toHaveText('40');
  await expect(page.locator('#btn-undo-action')).toBeDisabled();
  // Without bounties a player is marked "Out", not knocked out
  await expect(activePlayer(page, 'Ann').locator('[data-act="out"]')).toBeVisible();
  await expect(activePlayer(page, 'Ann').locator('[data-act="ko"]')).toHaveCount(0);

  // ---- Late entry ----
  await page.locator('#btn-late-player').click();
  await page.locator('#input-late-player-name').fill('Eve');
  await page.locator('#btn-confirm-late-player').click();
  await expect(page.locator('#modal-late-player')).toBeHidden();
  await expect(page.locator('#stat-players')).toHaveText('5 / 5');
  await expect(page.locator('#stat-prize-pool')).toHaveText('50');
  await expect(seatOf(page, 'Eve')).toHaveText('S5');

  // A name already in the game is refused (case-insensitive), the dialog stays open
  await page.locator('#btn-late-player').click();
  await page.locator('#input-late-player-name').fill('ann');
  await page.locator('#btn-confirm-late-player').click();
  await expect(page.locator('#toast-container')).toContainText('"ann" is already in the tournament');
  await expect(page.locator('#modal-late-player')).toBeVisible();
  await page.locator('#modal-late-player .modal-close').click();
  await expect(page.locator('#stat-players')).toHaveText('5 / 5');

  // ---- Progressive rebuys: 10, then 20 ----
  const bobRebuy = activePlayer(page, 'Bob').locator('[data-act="rebuy"]');
  await expect(bobRebuy).toHaveText('+Rebuy (10)');
  await bobRebuy.click();
  await expect(bobRebuy).toHaveText('+Rebuy (20)');
  await expect(activePlayer(page, 'Bob')).toContainText('Rebuys: 1 (10)');
  await bobRebuy.click();
  await expect(activePlayer(page, 'Bob')).toContainText('Rebuys: 2 (30)');
  await expect(page.locator('#stat-rebuys')).toHaveText('2');
  await expect(page.locator('#stat-prize-pool')).toHaveText('80');

  // ---- Dee is out, then re-enters with a rebuy ----
  await activePlayer(page, 'Dee').locator('[data-act="out"]').click();
  const deeOut = page.locator('#game-eliminated-players li').filter({ hasText: 'Dee' });
  await expect(deeOut).toContainText('#5'); // first out of five
  await expect(page.locator('#stat-players')).toHaveText('4 / 5');
  await deeOut.locator('[data-act="reenter"]').click();
  await expect(activePlayer(page, 'Dee')).toContainText('Rebuys: 1 (10)');
  await expect(seatOf(page, 'Dee')).toHaveText('S4'); // back in her own seat
  await expect(page.locator('#stat-players')).toHaveText('5 / 5');
  await expect(page.locator('#stat-prize-pool')).toHaveText('90');

  // ---- Undo, one step at a time ----
  const undo = page.locator('#btn-undo-action');
  await undo.click(); // the re-entry
  await expect(page.locator('#game-eliminated-players li').filter({ hasText: 'Dee' })).toBeVisible();
  await expect(page.locator('#stat-prize-pool')).toHaveText('80');
  await undo.click(); // the out
  await expect(activePlayer(page, 'Dee')).toBeVisible();
  await expect(page.locator('#stat-players')).toHaveText('5 / 5');
  await undo.click(); // Bob's second rebuy
  await expect(activePlayer(page, 'Bob')).toContainText('Rebuys: 1 (10)');
  await expect(page.locator('#stat-prize-pool')).toHaveText('60');

  // ---- Change the fixed dealer: Cid to seat 1 (Ann moves to Cid's seat 3) ----
  await page.locator('#btn-change-dealer').click();
  await selectByText(page.locator('#select-live-dealer'), 'Cid');
  await page.locator('#select-live-dealer-seat').selectOption('1');
  await page.locator('#btn-confirm-dealer').click();
  await expect(page.locator('#toast-container')).toContainText('Cid set as Dealer at Seat 1');
  await expect(seatOf(page, 'Cid')).toHaveText('S1');
  await expect(seatOf(page, 'Ann')).toHaveText('S3');
  await expect(activePlayer(page, 'Cid').locator('.dealer-badge')).toBeVisible();

  // ---- Seat shuffle on a break: everyone moves except the dealer; undoable ----
  for (let i = 0; i < 4; i++) await page.locator('#btn-next-level').click();
  expect(await textOf(page, 'stage-level-badge')).toBe('Break 1');
  await expect(page.locator('#break-actions-bar')).toBeVisible();
  const beforeShuffle = await players(page);
  await page.locator('#btn-shuffle-players').click();
  await expect(page.locator('#modal-shuffle-players')).toBeVisible();
  await page.locator('#btn-do-shuffle-players').click();
  await expect(page.locator('#toast-container')).toContainText('Random seat draw complete!');
  await page.locator('#modal-shuffle-players .modal-close').click();
  const afterShuffle = await players(page);
  const seats = afterShuffle.map((p) => p.seat);
  expect(new Set(seats).size).toBe(5); // unique seats
  seats.forEach((seat) => expect(seat).toBeGreaterThanOrEqual(1));
  seats.forEach((seat) => expect(seat).toBeLessThanOrEqual(10));
  expect(afterShuffle.find((p) => p.name === 'Cid')).toMatchObject({ seat: 1, dealer: true });
  await undo.click();
  const sortByName = (list) => list.slice().sort((a, b) => a.name.localeCompare(b.name));
  expect(sortByName(await players(page))).toEqual(sortByName(beforeShuffle));

  expect(errors).toEqual([]);
});
