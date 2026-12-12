'use strict';

/**
 * A whole tournament through the real UI: set it up (settings, blind schedule with a
 * break and an unlimited final level, players, planned payouts), play it to overtime
 * with rebuys and knockouts, then settle prizes and check the results survive a reload.
 *
 * Levels are set in whole minutes, so the browser clock is faked: the page runs with
 * 1-2 minute levels while the test moves time forward in an instant and checks the
 * clock, blinds and planned end to the second.
 */

const { test, expect } = require('@playwright/test');
const {
  APP_URL,
  scheduleRow: row,
  setCell,
  selectByText,
  clearScheduleToOneLevel,
  activePlayer,
  knockOut,
  clockScreen,
  freezeClock,
} = require('./helpers');

const START = new Date('2026-12-12T20:00:00Z');
const SEC = 1000;

test('full tournament: setup, play with fake time, settle prizes', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await freezeClock(page, START);
  await page.goto(APP_URL);

  // ---------------- Setup ----------------
  await page.locator('#btn-setup-tournament').click();
  await expect(page.locator('#view-setup')).toBeVisible();

  await page.locator('#input-game-name').fill('E2E Friday');
  await page.locator('#input-starting-stack').fill('5000');
  await page.locator('#input-buyin').fill('20');
  await expect(page.locator('#input-rebuy-cost')).toHaveValue('20'); // follows buy-in
  await page.locator('#chk-bounty-enabled').check();
  await page.locator('#input-bounty-value').fill('5');
  await page.locator('#chk-ante-enabled').check();

  // Schedule: clear the default down to one level, then build it up
  await clearScheduleToOneLevel(page);
  await setCell(page, 0, 'sb', 25);
  await setCell(page, 0, 'bb', 50);
  await setCell(page, 0, 'ante', 0); // the kept default level had an ante; added levels double it
  for (let i = 0; i < 3; i++) await page.locator('#btn-add-level').click();
  // Added levels double the blinds: 50/100, 100/200, 200/400
  await page.locator('#input-fill-duration').fill('1');
  await page.locator('#btn-fill-duration').click();
  await setCell(page, 1, 'durationMin', 2); // level 2 runs 2 minutes
  await row(page, 1).locator('[data-act="insert-break"]').click();
  await setCell(page, 2, 'label', 'Pizza');
  await setCell(page, 2, 'durationMin', 1);
  await setCell(page, 3, 'ante', 25); // level 3 gets an ante
  await row(page, 4).locator('[data-field="unlimited"]').check(); // final level: no limit

  // L1 25/50 1m, L2 50/100 2m, Pizza break 1m, L3 100/200 ante 25 1m, L4 200/400 no limit
  const timeline = await page.evaluate(() =>
    window.Blindson.State.Store.state.config.timeline.map((x) =>
      x.type === 'level'
        ? [x.sb, x.bb, x.ante, x.unlimited ? 'no limit' : x.durationMin]
        : [x.label, x.durationMin]
    )
  );
  expect(timeline).toEqual([
    [25, 50, 0, 1],
    [50, 100, 0, 2],
    ['Pizza', 1],
    [100, 200, 25, 1],
    [200, 400, 0, 'no limit'],
  ]);
  await expect(page.locator('#setup-timeline-summary')).toHaveText(
    '4 levels (final unlimited) • 1 break • Until final level: 5m'
  );
  await expect(page.locator('#setup-timeline-issues')).toBeHidden();

  // Players
  await page.locator('#input-new-player').fill('Ann, Bob, Cid, Dee');
  await page.locator('#btn-add-player').click();
  await expect(page.locator('#setup-player-count')).toHaveText('4');

  // Planned payout: 3 places, 50% / 30% / rest, rounded to 10
  await page.locator('#input-setup-paid-places').fill('3');
  await page.locator('#input-setup-paid-places').press('Tab');
  const ruleRows = page.locator('#setup-rules-list .rule-row');
  await expect(ruleRows).toHaveCount(3);
  await ruleRows.nth(0).locator('input').fill('50');
  await ruleRows.nth(1).locator('input').fill('30');
  await expect(ruleRows.nth(2).locator('select')).toHaveValue('remainder');
  await expect(page.locator('#select-setup-rounding')).toHaveValue('10');
  await expect(page.locator('#setup-payout-pool-note')).toHaveText(
    'Estimated pool: 80 (4 players × 20, before rebuys)'
  );
  await expect(page.locator('#setup-rules-status')).toHaveText('✓ Fully allocated: 80 of 80');

  // ---------------- Play ----------------
  await page.locator('#btn-start-game').click();
  await expect(page.locator('#view-game')).toBeVisible();
  await expect(page.locator('#game-title-label')).toHaveText('E2E Friday');

  // t = 0: level 1
  expect(await clockScreen(page)).toEqual({
    badge: 'LEVEL 1 OF 4',
    clock: '01:00',
    blinds: '25 / 50',
    nextLabel: 'NEXT BLINDS',
    next: '50 / 100',
    nextSub: '2 min',
    endTitle: 'Until Final Level',
    endVal: '05:00',
    endClock: '(~20:05)',
    nextBreak: 'in 03:00',
    elapsed: '00:00',
  });
  await expect(page.locator('#stat-prize-pool')).toHaveText('80');

  // t = 30 s
  await page.clock.runFor(30 * SEC);
  let s = await clockScreen(page);
  expect([s.clock, s.endVal, s.endClock, s.elapsed]).toEqual(['00:30', '04:30', '(~20:05)', '00:30']);

  // A 60 s pause: the clock stops, the planned end moves a minute later
  await page.locator('#btn-toggle-pause').click();
  await expect(page.locator('#paused-ribbon')).toBeVisible();
  await page.clock.runFor(60 * SEC);
  s = await clockScreen(page);
  expect([s.clock, s.endVal, s.endClock, s.elapsed]).toEqual(['00:30', '04:30', '(~20:06)', '00:30']);
  await page.locator('#btn-toggle-pause').click();
  await expect(page.locator('#paused-ribbon')).toBeHidden();

  // Play time 61 s: level 2, break next
  await page.clock.runFor(31 * SEC);
  expect(await clockScreen(page)).toEqual({
    badge: 'LEVEL 2 OF 4',
    clock: '01:59',
    blinds: '50 / 100',
    nextLabel: 'UP NEXT: BREAK',
    next: 'Pizza (1 min)',
    nextSub: (await page.locator('#next-primary-sub').textContent()).trim(), // random break note
    endTitle: 'Until Final Level',
    endVal: '03:59',
    endClock: '(~20:06)',
    nextBreak: 'in 01:59',
    elapsed: '01:01',
  });
  await expect(page.locator('#next-secondary-label')).toHaveText('BLINDS AFTER BREAK');
  await expect(page.locator('#next-secondary-value')).toHaveText('100 / 200');

  // Bob rebuys; Ann knocks out Dee
  await activePlayer(page, 'Bob').locator('[data-act="rebuy"]').click();
  await knockOut(page, 'Dee', 'Ann');
  await expect(page.locator('#stat-players')).toHaveText('3 / 4');
  await expect(page.locator('#stat-rebuys')).toHaveText('1');
  await expect(page.locator('#stat-prize-pool')).toHaveText('100');
  await expect(page.locator('#game-eliminated-players')).toContainText('Dee');

  // Play time 181 s: the Pizza break
  await page.clock.runFor(120 * SEC);
  s = await clockScreen(page);
  expect(s).toMatchObject({
    badge: 'Pizza',
    clock: '00:59',
    blinds: 'Time remaining until play resumes',
    nextLabel: 'RESUMING BLINDS',
    next: '100 / 200',
    nextSub: 'Ante 25 • 1 min',
    endVal: '01:59',
    endClock: '(~20:06)',
    nextBreak: 'On Break Now',
    elapsed: '03:01',
  });
  await expect(page.locator('#current-blinds-label')).toHaveText('TOURNAMENT BREAK');
  await expect(page.locator('#btn-stack-checkup')).toBeVisible();

  // Play time 241 s: level 3 with ante
  await page.clock.runFor(60 * SEC);
  s = await clockScreen(page);
  expect(s).toMatchObject({
    badge: 'LEVEL 3 OF 4',
    clock: '00:59',
    blinds: '100 / 200',
    next: '200 / 400',
    nextSub: 'No limit (Final)',
    endVal: '00:59',
    endClock: '(~20:06)',
    nextBreak: 'None',
    elapsed: '04:01',
  });
  await expect(page.locator('#current-ante-pill')).toHaveText('ANTE 25');

  // Bob knocks out Cid
  await knockOut(page, 'Cid', 'Bob');
  await expect(page.locator('#stat-players')).toHaveText('2 / 4');

  // Play time 301 s: final level, no time limit
  await page.clock.runFor(60 * SEC);
  s = await clockScreen(page);
  expect(s).toMatchObject({
    badge: 'LEVEL 4 • FINAL LEVEL (OVERTIME)',
    clock: '+00:01',
    blinds: '200 / 400',
    next: 'Final Level',
    endTitle: 'Schedule',
    endVal: 'Overtime',
    endClock: '',
    elapsed: '05:01',
  });
  await expect(page.locator('#current-ante-pill')).toBeHidden();

  // ---------------- Finish ----------------
  await page.locator('#btn-finish-game').click();
  await expect(page.locator('#view-finish')).toBeVisible();
  await expect(page.locator('#finish-step-1')).toBeVisible();
  await expect(page.locator('#input-paid-places')).toHaveValue('3'); // from the plan
  await expect(page.locator('#input-main-pool-1')).toHaveValue('100');
  const places = page.locator('#finish-places-list select');
  await expect(places).toHaveCount(3);
  await selectByText(places.nth(0), 'Bob');
  await selectByText(places.nth(1), 'Ann');
  await selectByText(places.nth(2), 'Cid');
  await page.locator('#btn-step1-next').click();

  // Step 2 starts from the planned split
  await expect(page.locator('#finish-step-2')).toBeVisible();
  await expect(page.locator('#select-rounding')).toHaveValue('10');
  const wizardRules = page.locator('#finish-rules-list .rule-row');
  await expect(wizardRules.nth(0).locator('input')).toHaveValue('50');
  await expect(wizardRules.nth(1).locator('input')).toHaveValue('30');
  await expect(wizardRules.nth(2).locator('select')).toHaveValue('remainder');
  await expect(page.locator('#finish-rules-status')).toHaveText('✓ Fully allocated: 100 of 100');
  await page.locator('#btn-step2-next').click();

  // Step 3: pool 4 x 20 + 1 rebuy x 20 = 100 -> 50 / 30 / 20; bounties 5 per KO
  await expect(page.locator('#finish-step-3')).toBeVisible();
  const settlement = await page.locator('#finish-settlement-body tr').evaluateAll((trs) =>
    trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()))
  );
  // place, player, rebuys, prize, bounties, total payout, invested, net
  expect(settlement).toEqual([
    ['1st', 'Bob', '1', '50', '1 (5)', '55', '40', '+15'],
    ['2nd', 'Ann', '0', '30', '1 (5)', '35', '20', '+15'],
    ['3rd', 'Cid', '0', '20', '0 (0)', '20', '25', '-5'],
    ['4th', 'Dee', '0', '0', '0 (0)', '0', '25', '-25'],
  ]);
  await expect(page.locator('.settle-foot-prize')).toHaveText('100');
  await expect(page.locator('.settle-foot-bounty')).toHaveText('10');
  await expect(page.locator('.settle-foot-payout')).toHaveText('110');

  // Results are saved: a reload offers them on the home screen
  await page.reload();
  await expect(page.locator('#resume-banner')).toBeVisible();
  await expect(page.locator('#resume-badge')).toHaveText('Finished Game — Results Saved');
  await expect(page.locator('#resume-title')).toHaveText('E2E Friday');
  await expect(page.locator('#btn-resume-saved')).toHaveText('View Results');
  await page.locator('#btn-resume-saved').click();
  await expect(page.locator('#finish-step-3')).toBeVisible();
  await expect(page.locator('#finish-settlement-body tr').first()).toContainText('Bob');

  expect(errors).toEqual([]);
});
