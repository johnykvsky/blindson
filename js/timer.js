(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});
  const Store = Blindson.State.Store;
  const getItemDurationMs = Blindson.State.getItemDurationMs;
  const Audio = Blindson.Audio;

  let intervalId = null;
  let wakeLockSentinel = null;
  let lastSaveAt = 0;

  let wakeLockPending = false;
  // Set by the game view: the clock is shown fullscreen (e.g. on a TV during a pause)
  let clockFullscreen = false;
  // Why the screen can't be kept awake: null, 'unsupported' or 'denied'
  let wakeLockIssue = null;

  function setWakeLockIssue(issue) {
    if (wakeLockIssue === issue) return;
    wakeLockIssue = issue;
    Store.emit('wake_lock_status');
  }

  // Keep the screen on while the clock runs, and while a paused clock is fullscreen
  function shouldHoldWakeLock() {
    if (document.visibilityState !== 'visible') return false;
    const status = Store.state.status;
    return status === 'running' || (status === 'paused' && clockFullscreen);
  }

  function syncWakeLock() {
    if (shouldHoldWakeLock()) {
      requestWakeLock();
    } else {
      releaseWakeLock();
    }
  }

  async function requestWakeLock() {
    if (!navigator.wakeLock) {
      setWakeLockIssue('unsupported');
      return;
    }
    if (wakeLockSentinel || wakeLockPending) return;
    wakeLockPending = true;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      // The game may have been paused (or the tab hidden) while the request was pending
      if (!shouldHoldWakeLock()) {
        sentinel.release().catch(function () {});
        return;
      }
      wakeLockSentinel = sentinel;
      setWakeLockIssue(null);
      sentinel.addEventListener('release', function () {
        if (wakeLockSentinel !== sentinel) return; // we released it ourselves
        wakeLockSentinel = null;
        // The system dropped it (e.g. battery saver): ask again while it is needed
        if (shouldHoldWakeLock()) setTimeout(requestWakeLock, 1000);
      });
    } catch (err) {
      // Denied (e.g. battery saver, insecure page); the game view shows a warning
      setWakeLockIssue('denied');
    } finally {
      wakeLockPending = false;
    }
  }

  function releaseWakeLock() {
    if (wakeLockSentinel) {
      const sentinel = wakeLockSentinel;
      wakeLockSentinel = null;
      try {
        const res = sentinel.release();
        if (res && typeof res.catch === 'function') res.catch(function () {});
      } catch (err) {
        // ignore
      }
    }
  }

  document.addEventListener('visibilitychange', function () {
    // Browsers drop the lock when the tab is hidden; release ours too and take a
    // new one when the tab is visible again (if the clock still needs it)
    syncWakeLock();
    if (document.visibilityState === 'visible') {
      if (Store.state.status === 'running') {
        tick();
      }
    } else {
      flushState();
    }
  });

  // Bring the clock up to date and persist it, so closing or reloading the page
  // loses no time (the periodic save only runs every few seconds).
  function flushState() {
    if (Store.state.status === 'running') {
      tick();
    }
    Store.save();
  }

  global.addEventListener('pagehide', flushState);

  function startLoop() {
    if (intervalId) return;
    intervalId = setInterval(tick, 100);
  }

  function stopLoop() {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  function advanceToItem(nextIndex, playSound) {
    const state = Store.state;
    const tl = state.config.timeline;
    const prevItem = tl[state.timer.currentIndex];
    const clampedIdx = Math.min(Math.max(0, nextIndex), tl.length - 1);
    const nextItem = tl[clampedIdx];

    state.timer.currentIndex = clampedIdx;
    state.timer.lastCountdownSec = null;

    if (nextItem.unlimited) {
      state.timer.remainingMs = 0;
      state.timer.inOvertime = true;
      state.timer.overtimeMs = 0;
    } else {
      state.timer.remainingMs = getItemDurationMs(nextItem);
      state.timer.inOvertime = false;
      state.timer.overtimeMs = 0;
    }

    if (playSound) {
      playTransitionSound(prevItem, nextItem);
    }

    Store.save();
    Store.emit('level_change');
  }

  function playTransitionSound(prevItem, nextItem) {
    if (prevItem && prevItem.type === 'break' && nextItem.type === 'level') {
      Audio.playBreakEnd();
    } else if (nextItem.type === 'break') {
      Audio.playBreakStart();
    } else {
      Audio.playBlindsUp();
    }
  }

  function tick() {
    const state = Store.state;
    if (state.status !== 'running') return;

    const now = Date.now();
    const last = state.timer.lastTickAt || now;
    const delta = Math.max(0, now - last);
    state.timer.lastTickAt = now;
    state.timer.elapsedTotalMs = (state.timer.elapsedTotalMs || 0) + delta;

    const tl = state.config.timeline;
    if (!tl[state.timer.currentIndex]) return;

    // Consume the elapsed time, carrying any leftover across level boundaries. A hidden
    // tab may tick only once a minute, and a laptop may sleep through several levels;
    // in both cases the clock must land where it would have been in real time.
    let remainingDelta = delta;
    let firstPrevItem = null;
    let lastNextItem = null;
    let overtimeStarted = false;
    let overtimeEndItem = null;

    for (let guard = 0; guard <= tl.length + 1; guard++) {
      const current = tl[state.timer.currentIndex];

      if (current.unlimited || state.timer.inOvertime) {
        state.timer.inOvertime = true;
        state.timer.overtimeMs = (state.timer.overtimeMs || 0) + remainingDelta;
        break;
      }

      if (remainingDelta < state.timer.remainingMs) {
        state.timer.remainingMs -= remainingDelta;
        break;
      }

      remainingDelta -= Math.max(0, state.timer.remainingMs);
      state.timer.remainingMs = 0;

      if (state.timer.currentIndex >= tl.length - 1) {
        // Final timed item completed -> stay on final blinds in overtime
        state.timer.inOvertime = true;
        state.timer.overtimeMs = 0;
        state.timer.lastCountdownSec = null;
        overtimeStarted = true;
        overtimeEndItem = current;
        continue; // the remaining delta counts as overtime
      }

      if (!firstPrevItem) firstPrevItem = current;
      advanceToItem(state.timer.currentIndex + 1, false);
      lastNextItem = tl[state.timer.currentIndex];
    }

    // One sound for the final transition, even if several levels were skipped
    if (overtimeStarted) {
      if (overtimeEndItem.type === 'break') {
        Audio.playBreakEnd();
      } else {
        Audio.playTournamentEnd();
      }
      Store.save();
      Store.emit('overtime_start');
    } else if (lastNextItem) {
      playTransitionSound(firstPrevItem, lastNextItem);
    }

    const active = tl[state.timer.currentIndex];
    if (!state.timer.inOvertime && !active.unlimited) {
      const secLeft = Math.ceil(state.timer.remainingMs / 1000);
      const shouldCountdown = active.type === 'break' || !!state.config.warnBeforeBlindsUp;
      if (
        shouldCountdown &&
        secLeft >= 1 &&
        secLeft <= 5 &&
        state.timer.lastCountdownSec !== secLeft
      ) {
        state.timer.lastCountdownSec = secLeft;
        Audio.playCountdownTick(secLeft);
      }
    }

    // Periodically persist state (every 3s) for crash/refresh recovery
    if (now - lastSaveAt > 3000) {
      lastSaveAt = now;
      Store.save();
    }

    Store.emit('tick');
  }

  const Timer = {
    startNewGame: function () {
      Audio.unlock();
      const state = Store.state;
      const first = state.config.timeline[0];
      if (!first) return;

      state.status = 'running';
      state.startedAt = Date.now();
      state.timer = {
        currentIndex: 0,
        remainingMs: getItemDurationMs(first),
        inOvertime: !!first.unlimited,
        overtimeMs: 0,
        elapsedTotalMs: 0,
        lastTickAt: Date.now(),
        lastCountdownSec: null,
      };
      state.events = [
        {
          id: Blindson.Defaults.uid('evt'),
          type: 'game_start',
          at: Date.now(),
        },
      ];
      state.undoStack = [];
      state.prizeSetup = null;

      Audio.playGameStart();
      syncWakeLock();
      startLoop();
      Store.save();
      Store.emit('game_start');
    },

    resumeFromSaved: function (savedState) {
      Audio.unlock();
      // If it was running before refresh, pause cleanly so players aren't caught off-guard,
      // OR keep paused state ready for 1-click resume.
      if (savedState.status === 'running') {
        savedState.status = 'paused';
        savedState.timer.lastTickAt = null;
      }
      Store.setState(savedState, 'resumed_saved');
      stopLoop();
      syncWakeLock();
    },

    pause: function () {
      const state = Store.state;
      if (state.status !== 'running') return;
      tick();
      state.status = 'paused';
      state.timer.lastTickAt = null;
      stopLoop();
      syncWakeLock();
      Store.save();
      Store.emit('pause');
    },

    resume: function () {
      if (Store.readOnly) {
        Store.emit('read_only');
        return;
      }
      Audio.unlock();
      const state = Store.state;
      if (state.status !== 'paused') return;
      state.status = 'running';
      state.timer.lastTickAt = Date.now();
      syncWakeLock();
      startLoop();
      Store.save();
      Store.emit('resume');
    },

    togglePause: function () {
      if (Store.state.status === 'running') {
        this.pause();
      } else if (Store.state.status === 'paused') {
        this.resume();
      }
    },

    adjustCurrentTimeMs: function (deltaMs) {
      const state = Store.state;
      const current = Store.getCurrentItem();
      if (!current || current.unlimited || state.timer.inOvertime) return;

      const maxMs = Math.max(getItemDurationMs(current), state.timer.remainingMs + Math.max(0, deltaMs));
      state.timer.remainingMs = Math.max(1000, Math.min(maxMs, state.timer.remainingMs + deltaMs));
      state.timer.lastCountdownSec = null;
      Store.save();
      Store.emit('time_adjust');
    },

    nextStep: function () {
      const state = Store.state;
      if (state.timer.currentIndex < state.config.timeline.length - 1) {
        advanceToItem(state.timer.currentIndex + 1, false);
      }
    },

    prevStep: function () {
      const state = Store.state;
      if (state.timer.currentIndex > 0) {
        advanceToItem(state.timer.currentIndex - 1, false);
      }
    },

    /**
     * Apply a schedule edited during the game. Played rows and the current one are
     * locked by the editor, so the clock stays on the same row with its time left.
     * When the game is already in overtime and rows were added after it, play moves on
     * to the next row right away. Returns { ok, advanced }.
     */
    applyScheduleEdit: function (timeline) {
      const state = Store.state;
      if (Store.readOnly) {
        Store.emit('read_only');
        return { ok: false, advanced: false };
      }
      if (state.status === 'running') tick(); // bring the clock up to date first

      const before = state.config.timeline[state.timer.currentIndex];
      const next = Blindson.State.normalizeTimeline(timeline);
      if (!next.some(function (x) { return x.type === 'level'; })) {
        return { ok: false, advanced: false };
      }
      let idx = -1;
      for (let i = 0; i < next.length; i++) {
        if (before && next[i].id === before.id) idx = i;
      }
      if (idx === -1) idx = Math.min(state.timer.currentIndex, next.length - 1);

      state.config.timeline = next;
      state.timer.currentIndex = idx;
      const current = next[idx];
      let advanced = false;
      if (state.timer.inOvertime && !current.unlimited && idx < next.length - 1) {
        advanceToItem(idx + 1, state.status === 'running');
        advanced = true;
      } else if (current.unlimited && !state.timer.inOvertime) {
        state.timer.inOvertime = true;
        state.timer.remainingMs = 0;
        state.timer.overtimeMs = 0;
      }
      Store.save();
      Store.emit('schedule_edit');
      return { ok: true, advanced: advanced };
    },

    // Why the screen may go to sleep while it should stay on: null when all is well,
    // else 'unsupported' or 'denied'
    getScreenAwakeProblem: function () {
      return shouldHoldWakeLock() ? wakeLockIssue : null;
    },

    // Called by the game view whenever the clock enters or leaves fullscreen
    setClockFullscreen: function (active) {
      clockFullscreen = !!active;
      syncWakeLock();
    },

    stopCompletely: function () {
      stopLoop();
      releaseWakeLock();
    },
  };

  Blindson.Timer = Timer;
})(window);
