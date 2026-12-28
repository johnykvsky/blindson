(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});
  const Store = Blindson.State.Store;
  const Timer = Blindson.Timer;
  const Audio = Blindson.Audio;
  const Util = Blindson.Util;

  let activeView = 'view-home';

  function showView(viewId) {
    if (viewId !== 'view-game' && Blindson.UIGame && Blindson.UIGame.exitFullscreen) {
      Blindson.UIGame.exitFullscreen();
    }
    if (viewId === 'view-home' && Store.readOnly) {
      // Leaving a game another tab took over: drop the outdated copy, so this tab can
      // save again when it opens the current game or starts a new one
      Timer.stopCompletely();
      Store.resetForMode('tournament');
      Store.readOnly = false;
    }
    activeView = viewId;
    document.querySelectorAll('.view').forEach(function (v) {
      v.classList.toggle('active', v.id === viewId);
    });
    if (viewId === 'view-home') {
      renderHomeResumeBanner();
    } else if (viewId === 'view-setup') {
      Blindson.UISetup.render();
    } else if (viewId === 'view-game') {
      Blindson.UIGame.render();
    }
  }

  function isResumableStatus(status) {
    return status === 'running' || status === 'paused' || status === 'finished';
  }

  function renderHomeResumeBanner() {
    const saved = Store.loadSaved();
    const banner = document.getElementById('resume-banner');
    if (!saved || !isResumableStatus(saved.status)) {
      banner.classList.add('hidden');
      return;
    }
    const isFinished = saved.status === 'finished';
    document.getElementById('resume-badge').textContent = isFinished
      ? 'Finished Game — Results Saved'
      : 'Unfinished Game Found';
    document.getElementById('btn-resume-saved').textContent = isFinished
      ? 'View Results'
      : 'Resume Game';

    const tl = saved.config.timeline || [];
    const cur = tl[saved.timer.currentIndex] || tl[0];
    const label = cur
      ? cur.type === 'break'
        ? cur.label || 'Break'
        : 'Level ' + cur.levelNumber + ' (' + cur.sb + '/' + cur.bb + ')'
      : 'Active game';

    document.getElementById('resume-title').textContent =
      saved.config.mode === 'quick' ? 'Quick Blinds Session' : (saved.config.name || 'Poker Tournament');
    document.getElementById('resume-meta').textContent =
      (isFinished ? 'Finished' : label) +
      ' • ' +
      (saved.config.mode === 'tournament'
        ? saved.players.length + ' players'
        : 'Quick Blinds mode');
    banner.classList.remove('hidden');
  }

  function openSoundModal() {
    document.getElementById('chk-sound-mute').checked = Audio.isMuted();
    const volPct = Math.round(Audio.getVolume() * 100);
    document.getElementById('range-sound-volume').value = String(volPct);
    document.getElementById('lbl-sound-volume').textContent = volPct + '%';
    document.getElementById('chk-sound-warn-blinds').checked =
      activeView === 'view-home'
        ? Audio.getWarnDefault()
        : !!Store.state.config.warnBeforeBlindsUp;
    Util.openModal('modal-sound');
  }

  function initSoundModal() {
    document.getElementById('chk-sound-mute').addEventListener('change', function (e) {
      Audio.setMuted(e.target.checked);
      if (activeView === 'view-game') Blindson.UIGame.render();
    });

    document.getElementById('range-sound-volume').addEventListener('input', function (e) {
      const pct = Number(e.target.value) || 0;
      document.getElementById('lbl-sound-volume').textContent = pct + '%';
      Audio.setVolume(pct / 100);
      document.getElementById('chk-sound-mute').checked = Audio.isMuted();
      if (activeView === 'view-game') Blindson.UIGame.render();
    });

    document.getElementById('chk-sound-warn-blinds').addEventListener('change', function (e) {
      if (activeView === 'view-home') {
        // No game on screen: this is the default for the next one
        Store.setWarnDefault(e.target.checked);
        return;
      }
      Store.state.config.warnBeforeBlindsUp = e.target.checked;
      Store.save();
      if (activeView === 'view-setup') Store.saveSetupDraft();
    });

    document.querySelectorAll('[data-test-sound]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        Audio.unlock();
        const kind = btn.getAttribute('data-test-sound');
        if (kind === 'start') Audio.playGameStart();
        else if (kind === 'blinds') Audio.playBlindsUp();
        else if (kind === 'break_start') Audio.playBreakStart();
        else if (kind === 'countdown') Audio.playCountdownTick(3);
        else if (kind === 'break_end') Audio.playBreakEnd();
        else if (kind === 'end') Audio.playTournamentEnd();
      });
    });

    ['btn-home-sound-test', 'btn-setup-sound-test', 'btn-game-sound'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', openSoundModal);
    });
  }

  function initGlobalModalsAndShortcuts() {
    // Modal close buttons & backdrop click
    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        Util.closeModal(btn.getAttribute('data-close-modal'));
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach(function (backdrop) {
      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) {
          backdrop.classList.add('hidden');
        }
      });
    });

    // Global keyboard shortcuts
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        const openModals = document.querySelectorAll('.modal-backdrop:not(.hidden)');
        if (openModals.length > 0) {
          openModals.forEach(function (m) {
            m.classList.add('hidden');
          });
          return;
        }
        if (Blindson.UIGame && Blindson.UIGame.isFullscreen && Blindson.UIGame.isFullscreen()) {
          Blindson.UIGame.exitFullscreen();
        }
        return;
      }

      const tag = (e.target && e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || Util.isAnyModalOpen()) {
        return;
      }

      if (activeView === 'view-game') {
        // Leave browser shortcuts such as Ctrl+F alone
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const onClock = e.target === document.getElementById('clock-stage');
        if (e.code === 'Space' || (e.key === 'Enter' && onClock)) {
          e.preventDefault();
          if (!e.repeat) Timer.togglePause(); // holding the key toggles once
        } else if (e.key === 'f' || e.key === 'F') {
          e.preventDefault();
          if (!e.repeat) document.getElementById('btn-fullscreen').click();
        }
      }
    });
  }

  let pendingNewGameAction = null;

  function getResumableSavedGame() {
    const saved = Store.loadSaved();
    if (saved && isResumableStatus(saved.status)) {
      return saved;
    }
    return null;
  }

  // Run `action` right away, or after confirmation if it would replace a saved game.
  function confirmReplaceSavedGame(action) {
    const saved = getResumableSavedGame();
    if (!saved) {
      action();
      return;
    }
    pendingNewGameAction = action;
    document.getElementById('confirm-new-game-name').textContent =
      saved.config.mode === 'quick'
        ? '(Quick Blinds session)'
        : '"' + (saved.config.name || 'Poker Tournament') + '"';
    Util.openModal('modal-confirm-new-game');
  }

  function initNavigation() {
    document.getElementById('btn-confirm-new-game').addEventListener('click', function () {
      const action = pendingNewGameAction;
      pendingNewGameAction = null;
      Util.closeModal('modal-confirm-new-game');
      if (action) action();
    });

    // Home actions
    document.getElementById('btn-quick-start-now').addEventListener('click', function () {
      confirmReplaceSavedGame(function () {
        Store.resetForMode('quick');
        Timer.startNewGame();
        showView('view-game');
      });
    });

    // Open setup for `mode`, bringing back an unfinished setup if there is one
    function openSetup(mode) {
      Store.resetForMode(mode);
      const restored = Store.restoreSetupDraft(mode);
      showView('view-setup');
      if (restored) {
        Util.toast('Restored your unfinished setup ("Clear Setup" starts from scratch)');
      } else {
        Store.markSetupUntouched();
      }
    }

    document.getElementById('btn-quick-customize').addEventListener('click', function () {
      openSetup('quick');
    });

    document.getElementById('btn-setup-tournament').addEventListener('click', function () {
      openSetup('tournament');
    });

    document.getElementById('btn-resume-saved').addEventListener('click', function () {
      const saved = Store.loadSaved();
      if (!saved) return;
      Timer.resumeFromSaved(saved);
      if (saved.status === 'finished') {
        if (Blindson.UIFinish.restore()) {
          showView('view-finish');
        }
        return;
      }
      showView('view-game');
      Util.toast('Resumed saved game (paused — click clock to continue)');
    });

    document.getElementById('btn-discard-saved').addEventListener('click', function () {
      // Also forget the copy in memory: it would be saved again when the page closes
      Timer.stopCompletely();
      Store.resetForMode('tournament');
      Store.clearSaved();
      renderHomeResumeBanner();
      Util.toast('Discarded saved game');
    });

    // Setup actions
    document.getElementById('btn-setup-back').addEventListener('click', function () {
      showView('view-home');
    });

    document.getElementById('btn-start-game').addEventListener('click', function () {
      const cfg = Store.state.config;
      if (!cfg.timeline || cfg.timeline.filter(function (x) { return x.type === 'level'; }).length === 0) {
        Util.toast('Please add at least one blind level.');
        return;
      }
      const issues = Blindson.State.validateTimeline(cfg.timeline);
      if (issues.length > 0) {
        Util.toast('Fix the schedule first: ' + issues[0].message);
        return;
      }
      confirmReplaceSavedGame(function () {
        const mode = Store.state.config.mode;
        Timer.startNewGame();
        Store.clearSetupDraft(mode); // it is a game now
        showView('view-game');
      });
    });

    // Clear Setup: back to a blank setup for the current mode
    document.getElementById('btn-setup-clear').addEventListener('click', function () {
      Util.openModal('modal-clear-setup');
    });
    document.getElementById('btn-confirm-clear-setup').addEventListener('click', function () {
      const mode = Store.state.config.mode;
      Util.closeModal('modal-clear-setup');
      Store.clearSetupDraft(mode);
      Store.resetForMode(mode);
      Blindson.UISetup.render();
      Store.markSetupUntouched();
      Util.toast('Setup cleared');
    });

    // Game actions
    document.getElementById('btn-finish-game').addEventListener('click', function () {
      if (Blindson.UIFinish.open()) {
        showView('view-finish');
      }
    });

    document.getElementById('btn-quit-game').addEventListener('click', function () {
      Util.openModal('modal-quit-game');
    });

    document.getElementById('btn-confirm-quit-game').addEventListener('click', function () {
      Util.closeModal('modal-quit-game');
      if (Blindson.UIGame && Blindson.UIGame.exitFullscreen) {
        Blindson.UIGame.exitFullscreen();
      }
      Timer.pause();
      showView('view-home');
    });

    // Finish actions
    document.getElementById('btn-finish-back-to-game').addEventListener('click', function () {
      Store.reopenFinished();
      showView('view-game');
    });

    document.getElementById('btn-new-game-after-finish').addEventListener('click', function () {
      Timer.stopCompletely();
      // After another tab took over, the saved game is that tab's: leave it alone
      if (!Store.readOnly) Store.clearSaved();
      Store.resetForMode('tournament');
      showView('view-home');
      Util.toast('Ready for a new game!');
    });
  }

  /**
   * Another tab changed or removed the saved game. A tab with that game open must stop
   * writing (it would overwrite the newer game) and offer a reload; a tab showing the
   * home screen just refreshes its banner.
   */
  function initMultiTabGuard() {
    global.addEventListener('storage', function (e) {
      if (!e || e.key !== Blindson.Defaults.STORAGE_KEY_STATE) return;

      if (activeView === 'view-home' || activeView === 'view-setup') {
        if (isResumableStatus(Store.state.status)) {
          // Drop the in-memory copy of the old game so nothing can save it again
          Timer.stopCompletely();
          Store.resetForMode('tournament');
        }
        if (activeView === 'view-home') renderHomeResumeBanner();
        return;
      }

      if (Store.readOnly) return;
      Store.readOnly = true;
      Timer.stopCompletely();
      if (Store.state.status === 'running') {
        Store.state.status = 'paused';
        Store.state.timer.lastTickAt = null;
        Store.emit('pause');
      }
      Util.openModal('modal-stale-tab');
    });

    Store.subscribe(function (_state, reason) {
      if (reason === 'read_only') Util.openModal('modal-stale-tab');
    });

    document.getElementById('btn-stale-tab-reload').addEventListener('click', function () {
      global.location.reload();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    const versionEl = document.getElementById('app-version');
    if (versionEl && Blindson.Defaults && Blindson.Defaults.APP_VERSION) {
      versionEl.textContent = Blindson.Defaults.APP_VERSION;
    }
    if (Blindson.Theme && Blindson.Theme.init) {
      Blindson.Theme.init();
    }
    Blindson.UISetup.init();
    Blindson.UIGame.init();
    Blindson.UIFinish.init();
    initSoundModal();
    initGlobalModalsAndShortcuts();
    initNavigation();
    initMultiTabGuard();
    showView('view-home');
  });
})(window);
