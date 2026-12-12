'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useApp } = require('./helpers/load-app');

const MIN = 60000;
const KEY = 'blindson_active_state_v1';

// Quick game on the given schedule (default: the built-in default timeline)
function startGame(app, items, config) {
  const { Store, B } = app();
  Store.state = B.State.createEmptyState('quick');
  if (items) Store.state.config.timeline = B.State.normalizeTimeline(items);
  Object.assign(Store.state.config, config || {});
  B.Timer.startNewGame();
  app().sounds.length = 0;
  return { Store, Timer: B.Timer, timer: () => Store.state.timer };
}

// Advance the fake clock and let the timer process it, as a (possibly late) tick would
function elapse(app, ms) {
  app().clock.advance(ms);
  app().docEvents.dispatch('visibilitychange'); // visible + running -> tick()
}

describe('starting, pausing and resuming', () => {
  const app = useApp();

  it('startNewGame resets the clock, logs the start and plays the start sound', () => {
    const { Store } = app();
    Store.state = app().B.State.createEmptyState('quick');
    Store.state.events = [{ type: 'old' }];
    Store.state.undoStack = [{ label: 'old' }];
    app().B.Timer.startNewGame();
    assert.equal(Store.state.status, 'running');
    assert.equal(Store.state.timer.currentIndex, 0);
    assert.equal(Store.state.timer.remainingMs, 10 * MIN);
    assert.deepEqual(Store.state.events.map((e) => e.type), ['game_start']);
    assert.equal(Store.state.undoStack.length, 0);
    assert.deepEqual(app().sounds, ['playGameStart']);
    assert.equal(JSON.parse(app().storage.getItem(KEY)).status, 'running');
  });

  it('paused time does not count', () => {
    const { Timer, timer, Store } = startGame(app);
    elapse(app, 2 * MIN);
    Timer.pause();
    assert.equal(Store.state.status, 'paused');
    app().clock.advance(30 * MIN);
    Timer.resume();
    elapse(app, MIN);
    assert.equal(timer().remainingMs, 7 * MIN);
    assert.equal(timer().elapsedTotalMs, 3 * MIN);
  });

  it('togglePause switches between running and paused', () => {
    const { Timer, Store } = startGame(app);
    Timer.togglePause();
    assert.equal(Store.state.status, 'paused');
    Timer.togglePause();
    assert.equal(Store.state.status, 'running');
  });

  it('resumeFromSaved pauses a game that was running', () => {
    const { Store, B } = app();
    const saved = B.State.createEmptyState('quick');
    saved.status = 'running';
    saved.timer.lastTickAt = 123;
    B.Timer.resumeFromSaved(saved);
    assert.equal(Store.state.status, 'paused');
    assert.equal(Store.state.timer.lastTickAt, null);
  });

  it('a read-only tab cannot resume', () => {
    const { Timer, Store } = startGame(app);
    Timer.pause();
    const reasons = [];
    Store.subscribe((_s, r) => reasons.push(r));
    Store.readOnly = true;
    Timer.resume();
    assert.equal(Store.state.status, 'paused');
    assert.ok(reasons.includes('read_only'));
  });
});

describe('level changes', () => {
  const app = useApp();
  const schedule = [
    { type: 'level', sb: 1, bb: 2, durationMin: 10 },
    { type: 'level', sb: 2, bb: 4, durationMin: 15 },
    { type: 'break', durationMin: 5 },
    { type: 'level', sb: 4, bb: 8, durationMin: 10 },
  ];

  it('advances to the next level with the blinds-up sound', () => {
    const { timer } = startGame(app, schedule);
    elapse(app, 10 * MIN + 2000);
    assert.equal(timer().currentIndex, 1);
    assert.equal(timer().remainingMs, 15 * MIN - 2000);
    assert.ok(app().sounds.includes('playBlindsUp'));
  });

  it('carries leftover time across several levels after a long gap (sleep / hidden tab)', () => {
    const { timer } = startGame(app, schedule);
    elapse(app, 27 * MIN); // 10 + 15 + 2 min into the break
    assert.equal(timer().currentIndex, 2);
    assert.equal(timer().remainingMs, 3 * MIN);
    // one sound for the final transition only
    assert.deepEqual(app().sounds, ['playBreakStart']);
  });

  it('plays the break-end sound when a break finishes', () => {
    const { Timer, timer } = startGame(app, schedule);
    Timer.nextStep();
    Timer.nextStep();
    assert.equal(timer().currentIndex, 2);
    app().sounds.length = 0;
    elapse(app, 5 * MIN);
    assert.equal(timer().currentIndex, 3);
    assert.deepEqual(app().sounds, ['playBreakEnd']);
  });

  it('enters overtime after the final timed level, counting the leftover', () => {
    const { timer } = startGame(app, schedule);
    elapse(app, 40 * MIN + 30000);
    assert.equal(timer().currentIndex, 3);
    assert.equal(timer().inOvertime, true);
    assert.equal(timer().overtimeMs, 30000);
    assert.ok(app().sounds.includes('playTournamentEnd'));
    elapse(app, MIN);
    assert.equal(timer().overtimeMs, 90000);
  });

  it('an unlimited final level runs in overtime from the start', () => {
    const items = schedule.slice();
    items[3] = Object.assign({}, items[3], { unlimited: true });
    const { timer } = startGame(app, items);
    elapse(app, 30 * MIN + 5000);
    assert.equal(timer().currentIndex, 3);
    assert.equal(timer().inOvertime, true);
    assert.equal(timer().overtimeMs, 5000);
  });

  it('countdown ticks in the last 5 seconds when warnings are on', () => {
    startGame(app, schedule, { warnBeforeBlindsUp: true });
    elapse(app, 10 * MIN - 5000);
    for (let i = 0; i < 4; i++) elapse(app, 1000); // 4, 3, 2, 1 seconds left
    assert.deepEqual(app().sounds, [
      'playCountdownTick:5',
      'playCountdownTick:4',
      'playCountdownTick:3',
      'playCountdownTick:2',
      'playCountdownTick:1',
    ]);
  });

  it('no level countdown when warnings are off, but breaks still count down', () => {
    const { Timer } = startGame(app, schedule, { warnBeforeBlindsUp: false });
    elapse(app, 10 * MIN - 3000);
    assert.deepEqual(app().sounds, []);
    Timer.nextStep();
    Timer.nextStep(); // -> break
    elapse(app, 5 * MIN - 3000);
    assert.deepEqual(app().sounds, ['playCountdownTick:3']);
  });

  it('prev/next steps stay within the schedule and are silent', () => {
    const { Timer, timer } = startGame(app, schedule);
    Timer.prevStep();
    assert.equal(timer().currentIndex, 0);
    for (let i = 0; i < 10; i++) Timer.nextStep();
    assert.equal(timer().currentIndex, 3);
    Timer.prevStep();
    assert.equal(timer().currentIndex, 2);
    assert.equal(timer().remainingMs, 5 * MIN);
    assert.deepEqual(app().sounds, []);
  });

  it('adjusting time adds freely but never drops below one second', () => {
    const { Timer, timer } = startGame(app, schedule);
    Timer.adjustCurrentTimeMs(MIN);
    assert.equal(timer().remainingMs, 11 * MIN);
    Timer.adjustCurrentTimeMs(-60 * MIN);
    assert.equal(timer().remainingMs, 1000);
  });

  it('time cannot be adjusted in overtime', () => {
    const { Timer, timer } = startGame(app, schedule);
    elapse(app, 41 * MIN);
    const before = timer().overtimeMs;
    Timer.adjustCurrentTimeMs(MIN);
    assert.equal(timer().overtimeMs, before);
    assert.equal(timer().remainingMs, 0);
  });
});

describe('screen wake lock and page lifecycle', () => {
  const app = useApp();

  it('requests a wake lock when the game starts and releases it on pause', async () => {
    const { Timer } = startGame(app);
    assert.equal(app().wakeLock.requests, 1);
    await app().wakeLock.resolveAll();
    Timer.pause();
    assert.equal(app().wakeLock.released, 1);
  });

  it('a lock granted after pausing is released immediately', async () => {
    const { Timer } = startGame(app);
    Timer.pause(); // request still pending
    await app().wakeLock.resolveAll();
    assert.equal(app().wakeLock.released, 1);
  });

  it('does not send a second request while one is pending', () => {
    const { Timer } = startGame(app);
    Timer.pause();
    Timer.resume();
    assert.equal(app().wakeLock.requests, 1);
  });

  it('a paused clock in fullscreen keeps the screen awake', async () => {
    const { Timer } = startGame(app);
    await app().wakeLock.resolveAll();
    Timer.setClockFullscreen(true);
    Timer.pause();
    assert.equal(app().wakeLock.released, 0);
    assert.equal(app().wakeLock.requests, 1);
  });

  it('entering fullscreen while paused takes the lock, leaving it releases it', async () => {
    const { Timer } = startGame(app);
    await app().wakeLock.resolveAll();
    Timer.pause();
    assert.equal(app().wakeLock.released, 1);
    Timer.setClockFullscreen(true);
    assert.equal(app().wakeLock.requests, 2);
    await app().wakeLock.resolveAll();
    Timer.setClockFullscreen(false);
    assert.equal(app().wakeLock.released, 2);
  });

  it('leaving fullscreen while running keeps the lock', async () => {
    const { Timer } = startGame(app);
    await app().wakeLock.resolveAll();
    Timer.setClockFullscreen(true);
    Timer.setClockFullscreen(false);
    assert.equal(app().wakeLock.released, 0);
    assert.equal(app().wakeLock.requests, 1);
  });

  it('a paused fullscreen clock takes the lock again when the tab comes back', async () => {
    const { Timer } = startGame(app);
    await app().wakeLock.resolveAll();
    Timer.setClockFullscreen(true);
    Timer.pause();
    app().document.visibilityState = 'hidden';
    app().docEvents.dispatch('visibilitychange');
    assert.equal(app().wakeLock.released, 1);
    app().document.visibilityState = 'visible';
    app().docEvents.dispatch('visibilitychange');
    assert.equal(app().wakeLock.requests, 2);
  });

  it('fullscreen outside a game (setup, finished) does not take the lock', () => {
    const Timer = app().B.Timer;
    const Store = app().Store;
    Timer.setClockFullscreen(true);
    assert.equal(app().wakeLock.requests, 0);
    Store.state.status = 'finished';
    Timer.setClockFullscreen(true);
    assert.equal(app().wakeLock.requests, 0);
  });

  it('closing the page saves the up-to-date clock', () => {
    const { Store } = startGame(app);
    app().clock.advance(30000);
    app().windowEvents.dispatch('pagehide');
    const saved = JSON.parse(app().storage.getItem(KEY));
    assert.equal(saved.timer.remainingMs, 10 * MIN - 30000);
    assert.equal(Store.state.status, 'running');
  });

  it('hiding the tab saves too', () => {
    startGame(app);
    app().clock.advance(20000);
    app().document.visibilityState = 'hidden';
    app().docEvents.dispatch('visibilitychange');
    assert.equal(JSON.parse(app().storage.getItem(KEY)).timer.remainingMs, 10 * MIN - 20000);
  });
});

describe('planned length and end time', () => {
  const app = useApp();

  // 10 + 10 + 5 (break) + 10 = 35 min until the unlimited final level
  const WITH_UNLIMITED = [
    { type: 'level', sb: 5, bb: 10, durationMin: 10 },
    { type: 'level', sb: 10, bb: 20, durationMin: 10 },
    { type: 'break', durationMin: 5 },
    { type: 'level', sb: 25, bb: 50, durationMin: 10 },
    { type: 'level', sb: 50, bb: 100, durationMin: 20, unlimited: true },
  ];
  // 10 + 5 (break) + 15 = 30 min
  const ALL_TIMED = [
    { type: 'level', sb: 5, bb: 10, durationMin: 10 },
    { type: 'break', durationMin: 5 },
    { type: 'level', sb: 10, bb: 20, durationMin: 15 },
  ];

  // The planned remaining time always equals the sum of the durations shown in the
  // schedule for the rows still to come, plus what is left on the current one.
  function expectedRemaining(Store) {
    const tl = Store.state.config.timeline;
    const t = Store.state.timer;
    let ms = tl[t.currentIndex].unlimited || t.inOvertime ? 0 : t.remainingMs;
    tl.slice(t.currentIndex + 1).forEach((it) => {
      if (!it.unlimited) ms += it.durationMin * MIN;
    });
    return ms;
  }

  it('total planned time is the sum of the timed rows; an unlimited final level is excluded', () => {
    const { Store, B } = app();
    const norm = B.State.normalizeTimeline;
    assert.equal(Store.getTotalPlannedMs(norm(WITH_UNLIMITED)), 35 * MIN);
    assert.equal(Store.getTotalPlannedMs(norm(ALL_TIMED)), 30 * MIN);
  });

  it('the setup and schedule summaries format the total as hours and minutes', () => {
    const fmt = app().B.Util.formatDurationHuman;
    assert.equal(fmt(35 * MIN), '35m');
    assert.equal(fmt(150 * MIN), '2h 30m');
    assert.equal(fmt(120 * MIN), '2h');
  });

  it('counts down through levels and breaks until the final unlimited level', () => {
    const { Store } = startGame(app, WITH_UNLIMITED);
    const t0 = app().clock.now;
    assert.deepEqual(Store.getPlannedEnd(t0), {
      remainingMs: 35 * MIN,
      endsAt: t0 + 35 * MIN,
      untilFinalLevel: true,
      overtime: false,
    });

    // While running the end time stays fixed and matches the schedule rows
    [4 * MIN, 6 * MIN, 3 * MIN, 9 * MIN, 30000, 7 * MIN, 5 * MIN].forEach((ms) => {
      elapse(app, ms);
      const plan = Store.getPlannedEnd(app().clock.now);
      assert.equal(plan.remainingMs, expectedRemaining(Store));
      assert.equal(plan.endsAt, t0 + 35 * MIN);
    });

    // 34.5 min in: level 3, 30 s left before the final level
    assert.equal(Store.getCurrentItem().levelNumber, 3);
    assert.equal(Store.getPlannedEnd(app().clock.now).remainingMs, 30000);

    elapse(app, 30000);
    assert.equal(Store.getCurrentItem().levelNumber, 4);
    const plan = Store.getPlannedEnd(app().clock.now);
    assert.equal(plan.remainingMs, 0);
    assert.equal(plan.overtime, true);
  });

  it('a fully timed schedule ends when its last level ends, then shows overtime', () => {
    const { Store } = startGame(app, ALL_TIMED);
    const t0 = app().clock.now;
    let plan = Store.getPlannedEnd(t0);
    assert.equal(plan.untilFinalLevel, false);
    assert.equal(plan.endsAt, t0 + 30 * MIN);

    elapse(app, 12 * MIN); // on the break, 3 min left
    assert.equal(Store.getCurrentItem().type, 'break');
    assert.equal(Store.getPlannedEnd(app().clock.now).remainingMs, 18 * MIN);

    elapse(app, 18 * MIN - 1000);
    plan = Store.getPlannedEnd(app().clock.now);
    assert.equal(plan.remainingMs, 1000);
    assert.equal(plan.overtime, false);

    elapse(app, 2000);
    plan = Store.getPlannedEnd(app().clock.now);
    assert.equal(plan.remainingMs, 0);
    assert.equal(plan.overtime, true);
  });

  it('pausing pushes the end time back by the paused time', () => {
    const { Store, Timer } = startGame(app, ALL_TIMED);
    const t0 = app().clock.now;
    elapse(app, 4 * MIN);
    Timer.pause();
    app().clock.advance(15 * MIN);
    let plan = Store.getPlannedEnd(app().clock.now);
    assert.equal(plan.remainingMs, 26 * MIN);
    assert.equal(plan.endsAt, t0 + 45 * MIN);
    Timer.resume();
    elapse(app, 6 * MIN);
    plan = Store.getPlannedEnd(app().clock.now);
    assert.equal(plan.endsAt, t0 + 45 * MIN);
  });

  it('adding or removing time and skipping levels moves the end accordingly', () => {
    const { Store, Timer } = startGame(app, ALL_TIMED);
    const t0 = app().clock.now;
    elapse(app, 2 * MIN);
    Timer.adjustCurrentTimeMs(MIN);
    assert.equal(Store.getPlannedEnd(app().clock.now).endsAt, t0 + 31 * MIN);
    Timer.adjustCurrentTimeMs(-3 * MIN);
    assert.equal(Store.getPlannedEnd(app().clock.now).endsAt, t0 + 28 * MIN);
    // Skipping to the break drops what was left of level 1
    Timer.nextStep();
    assert.equal(Store.getPlannedEnd(app().clock.now).remainingMs, 20 * MIN);
    // Going back restarts level 1 in full
    Timer.prevStep();
    assert.equal(Store.getPlannedEnd(app().clock.now).remainingMs, 30 * MIN);
  });

  it('next break counts the current level and the levels before the break', () => {
    const { Store } = startGame(app, WITH_UNLIMITED);
    elapse(app, 3 * MIN);
    let nb = Store.getNextBreakInfo();
    assert.equal(nb.msUntil, 17 * MIN);
    assert.equal(nb.levelsUntil, 1);
    elapse(app, 17 * MIN + 1000); // on the break: no later break
    assert.equal(Store.getCurrentItem().type, 'break');
    assert.equal(Store.getNextBreakInfo(), null);
  });
});

describe('editing the schedule during a game', () => {
  const app = useApp();
  const ITEMS = [
    { type: 'level', sb: 5, bb: 10, durationMin: 10 },
    { type: 'level', sb: 10, bb: 20, durationMin: 10 },
    { type: 'level', sb: 20, bb: 40, durationMin: 10 },
  ];
  const clone = (x) => JSON.parse(JSON.stringify(x));

  it('changes upcoming rows and keeps the clock on the current one', () => {
    const { Store, Timer } = startGame(app, ITEMS);
    elapse(app, 13 * MIN); // level 2, 7 min left
    const tl = clone(Store.state.config.timeline);
    tl[2].durationMin = 30;
    tl.splice(2, 0, { id: 'brk-new', type: 'break', durationMin: 5 });
    const res = Timer.applyScheduleEdit(tl);
    assert.deepEqual(res, { ok: true, advanced: false });
    assert.equal(Store.state.timer.currentIndex, 1);
    assert.equal(Store.state.timer.remainingMs, 7 * MIN);
    assert.equal(Store.getRemainingPlannedMs(), (7 + 5 + 30) * MIN);
    // the clock carries on into the new break
    elapse(app, 7 * MIN + 1000);
    assert.equal(Store.getCurrentItem().type, 'break');
    assert.ok(JSON.parse(app().storage.getItem(KEY)).config.timeline.some((x) => x.type === 'break'));
  });

  it('adding a level while in overtime moves play on to it', () => {
    const { Store, Timer } = startGame(app, ITEMS);
    elapse(app, 31 * MIN); // past the last level: overtime
    assert.equal(Store.state.timer.inOvertime, true);
    const res = Timer.applyScheduleEdit(app().B.State.appendLevel(Store.state.config.timeline));
    assert.deepEqual(res, { ok: true, advanced: true });
    assert.equal(Store.getCurrentItem().bb, 80);
    assert.equal(Store.state.timer.inOvertime, false);
    assert.equal(Store.state.timer.remainingMs, 15 * MIN);
    assert.ok(app().sounds.includes('playBlindsUp'));
  });

  it('adding a level after an unlimited final level that is being played starts it', () => {
    const items = clone(ITEMS);
    items[2].unlimited = true;
    const { Store, Timer } = startGame(app, items);
    elapse(app, 25 * MIN); // final no-limit level
    assert.equal(Store.getCurrentItem().unlimited, true);
    const res = Timer.applyScheduleEdit(app().B.State.appendLevel(Store.state.config.timeline));
    assert.equal(res.advanced, true);
    const cur = Store.getCurrentItem();
    assert.deepEqual([cur.bb, cur.unlimited], [80, true]); // new final level keeps "No limit"
  });

  it('a read-only tab cannot change the schedule', () => {
    const { Store, Timer } = startGame(app, ITEMS);
    Store.readOnly = true;
    const before = JSON.stringify(Store.state.config.timeline);
    const res = Timer.applyScheduleEdit(app().B.State.appendLevel(Store.state.config.timeline));
    assert.equal(res.ok, false);
    assert.equal(JSON.stringify(Store.state.config.timeline), before);
  });
});

describe('screen-awake problems are reported', () => {
  const app = useApp();

  it('no problem when the lock is granted', async () => {
    const { Timer } = startGame(app);
    await app().wakeLock.resolveAll();
    assert.equal(Timer.getScreenAwakeProblem(), null);
  });

  it('a refused lock is reported while the screen should stay on', async () => {
    const reasons = [];
    app().Store.subscribe((_s, reason) => reasons.push(reason));
    navigator.wakeLock.request = () => Promise.reject(new Error('NotAllowedError'));
    const { Timer } = startGame(app);
    await new Promise((r) => setImmediate(r));
    assert.equal(Timer.getScreenAwakeProblem(), 'denied');
    assert.ok(reasons.includes('wake_lock_status'));
    Timer.pause(); // paused, not fullscreen: the screen may sleep anyway
    assert.equal(Timer.getScreenAwakeProblem(), null);
  });

  it('a browser without the API is reported', () => {
    delete navigator.wakeLock;
    const { Timer } = startGame(app);
    assert.equal(Timer.getScreenAwakeProblem(), 'unsupported');
  });

  it('a lock dropped by the system is asked for again', async () => {
    let releaseHandler = null;
    let requests = 0;
    navigator.wakeLock.request = () => {
      requests++;
      return Promise.resolve({
        release: () => Promise.resolve(),
        addEventListener: (type, fn) => (releaseHandler = fn),
      });
    };
    startGame(app);
    await new Promise((r) => setImmediate(r));
    assert.equal(requests, 1);
    releaseHandler(); // e.g. battery saver
    await new Promise((r) => setTimeout(r, 1100));
    assert.equal(requests, 2);
  });
});
