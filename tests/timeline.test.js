'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useApp, plain } = require('./helpers/load-app');

describe('normalizeTimeline', () => {
  const app = useApp();
  const normalize = (tl, opts) => app().B.State.normalizeTimeline(tl, opts);

  it('drops invalid rows and unknown fields, numbers levels and breaks', () => {
    const tl = normalize([
      null,
      'x',
      { type: 'level', sb: 5, bb: 10, durationMin: 10, evil: '<b>' },
      { type: 'other' },
      { type: 'break', durationMin: 5 },
      { type: 'level', sb: 10, bb: 20, durationMin: 10 },
    ]);
    assert.equal(tl.length, 3);
    assert.deepEqual(
      tl.map((x) => [x.type, x.levelNumber || x.breakNumber]),
      [['level', 1], ['break', 1], ['level', 2]]
    );
    assert.equal('evil' in tl[0], false);
    assert.equal(tl[1].label, 'Break 1');
  });

  it('clamps numbers and applies duration fallbacks', () => {
    const [lvl, brk] = normalize([
      { type: 'level', sb: -5, bb: 1e12, ante: 'abc', durationMin: 0 },
      { type: 'break', durationMin: 99999 },
      { type: 'level', sb: 1, bb: 2 },
    ]);
    assert.equal(lvl.sb, 0);
    assert.equal(lvl.bb, 1000000000);
    assert.equal(lvl.ante, 0);
    assert.equal(lvl.durationMin, 15);
    assert.equal(brk.durationMin, 1440);
  });

  it('keeps safe unique ids, replaces unsafe or duplicate ones', () => {
    const tl = normalize([
      { id: 'lvl-a', type: 'level', sb: 1, bb: 2 },
      { id: 'lvl-a', type: 'level', sb: 2, bb: 4 },
      { id: '<bad id>', type: 'level', sb: 3, bb: 6 },
    ]);
    assert.equal(tl[0].id, 'lvl-a');
    assert.notEqual(tl[1].id, 'lvl-a');
    assert.match(tl[2].id, /^lvl-/);
    assert.equal(new Set(tl.map((x) => x.id)).size, 3);
    const regen = normalize([{ id: 'lvl-a', type: 'level', sb: 1, bb: 2 }], { regenerateIds: true });
    assert.notEqual(regen[0].id, 'lvl-a');
  });

  it('caps the number of rows', () => {
    const many = Array.from({ length: 500 }, () => ({ type: 'level', sb: 1, bb: 2 }));
    assert.equal(normalize(many).length, 200);
  });

  it('"No limit" always belongs to the final level', () => {
    let tl = normalize([
      { type: 'level', sb: 1, bb: 2, durationMin: 10 },
      { type: 'level', sb: 2, bb: 4, durationMin: 12, unlimited: true },
      { type: 'level', sb: 4, bb: 8, durationMin: 20 },
    ]);
    assert.deepEqual(
      tl.map((x) => [x.durationMin, x.unlimited]),
      [[10, false], [12, false], [20, true]]
    );
  });

  it('moving the unlimited level keeps its duration and the flag on the last level', () => {
    const B = app().B;
    let tl = normalize(B.Defaults.createDefaultTimeline());
    tl[tl.length - 1].unlimited = true;
    tl = normalize(tl);
    const last = tl.pop();
    tl.splice(tl.length - 1, 0, last); // move it up one row
    tl = normalize(tl);
    const levels = tl.filter((x) => x.type === 'level');
    assert.deepEqual(
      levels.slice(-2).map((x) => [x.durationMin, x.unlimited]),
      [[15, false], [10, true]]
    );
    // turning "No limit" off restores the stored duration
    levels[levels.length - 1].unlimited = false;
    tl = normalize(tl);
    assert.deepEqual([tl[tl.length - 1].durationMin, tl[tl.length - 1].unlimited], [10, false]);
  });

  it('sanitizes break labels and notes', () => {
    const [, brk] = normalize([
      { type: 'level', sb: 1, bb: 2 },
      { type: 'break', label: '<img src=x>', note: 'Snacks & drinks!' },
      { type: 'level', sb: 1, bb: 2 },
    ]);
    assert.equal(brk.label, 'img srcx');
    assert.equal(brk.note, 'Snacks & drinks!');
  });
});

describe('validateTimeline', () => {
  const app = useApp();

  it('flags zero big blinds, small blind above big blind, and a trailing break', () => {
    const { normalizeTimeline, validateTimeline } = app().B.State;
    const tl = normalizeTimeline([
      { type: 'level', sb: 20, bb: 10 },
      { type: 'level', sb: 5, bb: 0 },
      { type: 'level', sb: 10, bb: 10 },
      { type: 'break' },
    ]);
    const issues = validateTimeline(tl);
    assert.deepEqual(issues.map((i) => i.index), [0, 1, 3]);
    issues.forEach((i) => assert.equal(typeof i.message, 'string'));
  });

  it('accepts sb == bb, a zero small blind and a leading break', () => {
    const { normalizeTimeline, validateTimeline } = app().B.State;
    const tl = normalizeTimeline([
      { type: 'break' },
      { type: 'level', sb: 0, bb: 10 },
      { type: 'level', sb: 10, bb: 10 },
    ]);
    assert.deepEqual(validateTimeline(tl), []);
    assert.deepEqual(validateTimeline([]), []);
  });
});

describe('timeline metrics', () => {
  const app = useApp();

  function setTimeline(items) {
    const { Store, B } = app();
    Store.state = B.State.createEmptyState('quick');
    Store.state.config.timeline = B.State.normalizeTimeline(items);
    Store.state.timer.currentIndex = 0;
    Store.state.timer.remainingMs = B.State.getItemDurationMs(Store.state.config.timeline[0]);
    return Store;
  }

  it('getItemDurationMs', () => {
    const { getItemDurationMs } = app().B.State;
    assert.equal(getItemDurationMs({ durationMin: 10 }), 600000);
    assert.equal(getItemDurationMs({ durationMin: 10, unlimited: true }), 0);
    assert.equal(getItemDurationMs(null), 0);
    assert.equal(getItemDurationMs({ durationMin: 0 }), 60000);
  });

  it('planned totals skip the unlimited level', () => {
    const Store = setTimeline([
      { type: 'level', sb: 1, bb: 2, durationMin: 10 },
      { type: 'break', durationMin: 5 },
      { type: 'level', sb: 2, bb: 4, durationMin: 20, unlimited: true },
    ]);
    assert.equal(Store.getTotalPlannedMs(), 15 * 60000);
    Store.state.timer.remainingMs = 4 * 60000;
    assert.equal(Store.getRemainingPlannedMs(), 9 * 60000);
  });

  it('next item / next level / next break', () => {
    const Store = setTimeline([
      { type: 'level', sb: 1, bb: 2, durationMin: 10 },
      { type: 'level', sb: 2, bb: 4, durationMin: 10 },
      { type: 'break', durationMin: 5 },
      { type: 'level', sb: 4, bb: 8, durationMin: 10 },
    ]);
    Store.state.timer.remainingMs = 3 * 60000;
    assert.equal(Store.getCurrentItem().levelNumber, 1);
    assert.equal(Store.getNextItem().levelNumber, 2);
    assert.equal(Store.getNextLevelAfter(1).levelNumber, 3);
    const nb = plain(Store.getNextBreakInfo());
    assert.equal(nb.msUntil, 13 * 60000);
    assert.equal(nb.levelsUntil, 1);
    assert.equal(nb.isImmediateNext, false);

    Store.state.timer.currentIndex = 3;
    assert.equal(Store.getNextItem(), null);
    assert.equal(Store.getNextBreakInfo(), null);
    assert.equal(Store.getNextLevelAfter(3), null);
  });

  it('getCurrentItem clamps an out-of-range index', () => {
    const Store = setTimeline([{ type: 'level', sb: 1, bb: 2 }]);
    Store.state.timer.currentIndex = 99;
    assert.equal(Store.getCurrentItem().levelNumber, 1);
  });
});

describe('fillLevelDurations', () => {
  const app = useApp();

  it('sets every level to the given time and leaves breaks, blinds and ids alone', () => {
    const { normalizeTimeline, fillLevelDurations } = app().B.State;
    const tl = normalizeTimeline([
      { type: 'level', sb: 5, bb: 10, ante: 1, durationMin: 10 },
      { type: 'break', label: 'Pizza', durationMin: 7 },
      { type: 'level', sb: 10, bb: 20, durationMin: 25 },
      { type: 'level', sb: 20, bb: 40, durationMin: 15, unlimited: true },
    ]);
    const filled = fillLevelDurations(tl, 12);
    assert.deepEqual(filled.map((x) => x.durationMin), [12, 7, 12, 12]);
    assert.deepEqual(filled.map((x) => x.id), tl.map((x) => x.id));
    assert.deepEqual(filled.map((x) => x.sb), tl.map((x) => x.sb));
    assert.equal(filled[0].ante, 1);
    assert.equal(filled[1].label, 'Pizza');
    // the final "No limit" level stays unlimited but remembers the new time
    assert.equal(filled[3].unlimited, true);
    // the input timeline is not changed
    assert.equal(tl[0].durationMin, 10);
    // planned length follows: 2 timed levels x 12 + 7 min break
    assert.equal(app().Store.getTotalPlannedMs(filled), 31 * 60000);
  });

  it('rejects missing, zero, fractional and too-large times', () => {
    const { normalizeTimeline, fillLevelDurations } = app().B.State;
    const tl = normalizeTimeline([{ type: 'level', sb: 1, bb: 2 }]);
    [NaN, 0, -5, 2.5, 1441, undefined].forEach((v) => {
      assert.equal(fillLevelDurations(tl, v), null, String(v));
    });
    assert.equal(fillLevelDurations(tl, 1440)[0].durationMin, 1440);
  });
});

describe('appendLevel', () => {
  const app = useApp();

  it('doubles the last level and takes over "No limit"', () => {
    const { normalizeTimeline, appendLevel } = app().B.State;
    const tl = normalizeTimeline([
      { type: 'level', sb: 25, bb: 50, ante: 5, durationMin: 12 },
      { type: 'break', durationMin: 5 },
      { type: 'level', sb: 50, bb: 100, ante: 10, durationMin: 20, unlimited: true },
    ]);
    const out = appendLevel(tl);
    assert.equal(out.length, 4);
    assert.deepEqual(
      out.map((x) => [x.sb, x.bb, x.ante, x.durationMin, x.unlimited]),
      [[25, 50, 5, 12, false], [undefined, undefined, undefined, 5, undefined], [50, 100, 10, 20, false], [100, 200, 20, 15, true]]
    );
    assert.equal(tl[2].unlimited, true); // input not changed
    assert.deepEqual(appendLevel([]).map((x) => [x.sb, x.bb]), [[5, 10]]);
  });
});
