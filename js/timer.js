(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});
  const Store = Blindson.State.Store;
  const getItemDurationMs = Blindson.State.getItemDurationMs;
  const Audio = Blindson.Audio;

  let intervalId = null;
  let wakeLockSentinel = null;
  let lastSaveAt = 0;

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', function () {
          wakeLockSentinel = null;
        });
      }
    } catch (err) {
      // Wake lock may be unavailable or denied; fail silently
    }
  }

  function releaseWakeLock() {
    if (wakeLockSentinel) {
      try {
        wakeLockSentinel.release();
      } catch (err) {
        // ignore
      }
      wakeLockSentinel = null;
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && Store.state.status === 'running') {
      requestWakeLock();
      tick();
    }
  });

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
      if (prevItem && prevItem.type === 'break' && nextItem.type === 'level') {
        Audio.playBreakEnd();
      } else if (nextItem.type === 'break') {
        Audio.playBreakStart();
      } else {
        Audio.playBlindsUp();
      }
    }

    Store.save();
    Store.emit('level_change');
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
    const current = tl[state.timer.currentIndex];
    if (!current) return;

    if (current.unlimited || state.timer.inOvertime) {
      state.timer.inOvertime = true;
      state.timer.overtimeMs = (state.timer.overtimeMs || 0) + delta;
    } else {
      state.timer.remainingMs = Math.max(0, state.timer.remainingMs - delta);

      const secLeft = Math.ceil(state.timer.remainingMs / 1000);
      const shouldCountdown =
        current.type === 'break' || !!state.config.warnBeforeBlindsUp;

      if (
        shouldCountdown &&
        secLeft >= 1 &&
        secLeft <= 5 &&
        state.timer.lastCountdownSec !== secLeft
      ) {
        state.timer.lastCountdownSec = secLeft;
        Audio.playCountdownTick(secLeft);
      }

      if (state.timer.remainingMs <= 0) {
        const isLast = state.timer.currentIndex >= tl.length - 1;
        if (isLast) {
          // Final timed level completed -> stay on final blinds in overtime!
          state.timer.inOvertime = true;
          state.timer.overtimeMs = 0;
          state.timer.lastCountdownSec = null;
          if (current.type === 'break') {
            Audio.playBreakEnd();
          } else {
            Audio.playTournamentEnd();
          }
          Store.save();
          Store.emit('overtime_start');
        } else {
          advanceToItem(state.timer.currentIndex + 1, true);
        }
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
      requestWakeLock();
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
      releaseWakeLock();
    },

    pause: function () {
      const state = Store.state;
      if (state.status !== 'running') return;
      tick();
      state.status = 'paused';
      state.timer.lastTickAt = null;
      stopLoop();
      releaseWakeLock();
      Store.save();
      Store.emit('pause');
    },

    resume: function () {
      Audio.unlock();
      const state = Store.state;
      if (state.status !== 'paused') return;
      state.status = 'running';
      state.timer.lastTickAt = Date.now();
      requestWakeLock();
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

    stopCompletely: function () {
      stopLoop();
      releaseWakeLock();
    },
  };

  Blindson.Timer = Timer;
})(window);
