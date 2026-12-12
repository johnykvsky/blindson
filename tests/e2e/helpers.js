'use strict';

const path = require('node:path');
const { expect } = require('@playwright/test');

const APP_URL = 'file://' + path.join(__dirname, '..', '..', 'index.html');

const scheduleRow = (page, i) => page.locator('#setup-schedule-body tr').nth(i);

// Type into a schedule cell and leave it, as a user would (commits on change)
async function setCell(page, rowIdx, field, value) {
  const inp = scheduleRow(page, rowIdx).locator(`[data-field="${field}"]`);
  await inp.fill(String(value));
  await inp.press('Tab');
}

// Pick the option whose text contains `text`
async function selectByText(select, text) {
  const value = await select.evaluate((el, t) => {
    const opt = [...el.options].find((o) => o.textContent.includes(t));
    return opt ? opt.value : null;
  }, text);
  expect(value, `option containing "${text}"`).not.toBeNull();
  await select.selectOption(value);
}

// Delete schedule rows until a single level is left
async function clearScheduleToOneLevel(page) {
  const delButtons = page.locator('#setup-schedule-body [data-act="del"]:not([disabled])');
  while ((await page.locator('#setup-schedule-body tr').count()) > 1) {
    await delButtons.first().click();
  }
}

function activePlayer(page, name) {
  return page.locator('#game-active-players li').filter({ hasText: name });
}

async function knockOut(page, victim, killer) {
  await activePlayer(page, victim).locator('[data-act="ko"]').click();
  await expect(page.locator('#ko-victim-name')).toHaveText(victim);
  await selectByText(page.locator('#select-ko-killer'), killer);
  await page.locator('#btn-confirm-ko').click();
  await expect(page.locator('#modal-ko')).toBeHidden();
}

// Everything the clock screen shows, in one object
async function clockScreen(page) {
  const text = async (id) => (await page.locator('#' + id).textContent()).trim();
  return {
    badge: await text('stage-level-badge'),
    clock: await text('clock-time'),
    blinds: await text('current-blinds-value'),
    nextLabel: await text('next-primary-label'),
    next: await text('next-primary-value'),
    nextSub: await text('next-primary-sub'),
    endTitle: await text('lbl-planned-end-title'),
    endVal: await text('lbl-planned-end-val'),
    endClock: await text('lbl-planned-end-clock'),
    nextBreak: await text('lbl-next-break-val'),
    elapsed: await text('lbl-elapsed-val'),
  };
}

/**
 * Fake the page clock and stop it at `date`: time then moves only when the test calls
 * page.clock.runFor(), so slow test steps can't shift the game clock.
 */
async function freezeClock(page, date) {
  await page.clock.install({ time: new Date(date.getTime() - 60000) });
  await page.clock.pauseAt(date);
}

// Trimmed text content of an element by id
async function textOf(page, id) {
  return ((await page.locator('#' + id).textContent()) || '').trim();
}

module.exports = {
  APP_URL,
  scheduleRow,
  setCell,
  selectByText,
  clearScheduleToOneLevel,
  activePlayer,
  knockOut,
  clockScreen,
  textOf,
  freezeClock,
};

