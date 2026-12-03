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

  function renderHomeResumeBanner() {
    const saved = Store.loadSaved();
    const banner = document.getElementById('resume-banner');
    if (!saved || (saved.status !== 'running' && saved.status !== 'paused')) {
      banner.classList.add('hidden');
      return;
    }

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
      label +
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
    document.getElementById('chk-sound-warn-blinds').checked = !!Store.state.config.warnBeforeBlindsUp;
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
      Store.state.config.warnBeforeBlindsUp = e.target.checked;
      const setupChk = document.getElementById('chk-warn-blinds');
      if (setupChk) setupChk.checked = e.target.checked;
      Store.save();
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
        if (e.code === 'Space') {
          e.preventDefault();
          Timer.togglePause();
        } else if (e.key === 'f' || e.key === 'F') {
          e.preventDefault();
          document.getElementById('btn-fullscreen').click();
        }
      }
    });
  }

  function initNavigation() {
    // Home actions
    document.getElementById('btn-quick-start-now').addEventListener('click', function () {
      Store.resetForMode('quick');
      Timer.startNewGame();
      showView('view-game');
    });

    document.getElementById('btn-quick-customize').addEventListener('click', function () {
      Store.resetForMode('quick');
      showView('view-setup');
    });

    document.getElementById('btn-setup-tournament').addEventListener('click', function () {
      Store.resetForMode('tournament');
      showView('view-setup');
    });

    document.getElementById('btn-resume-saved').addEventListener('click', function () {
      const saved = Store.loadSaved();
      if (!saved) return;
      Timer.resumeFromSaved(saved);
      showView('view-game');
      Util.toast('Resumed saved game (paused — click clock to continue)');
    });

    document.getElementById('btn-discard-saved').addEventListener('click', function () {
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
      Timer.startNewGame();
      showView('view-game');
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
      showView('view-game');
    });

    document.getElementById('btn-new-game-after-finish').addEventListener('click', function () {
      Timer.stopCompletely();
      Store.clearSaved();
      Store.resetForMode('tournament');
      showView('view-home');
      Util.toast('Ready for a new game!');
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    const versionEl = document.getElementById('app-version');
    if (versionEl && Blindson.Defaults && Blindson.Defaults.APP_VERSION) {
      versionEl.textContent = Blindson.Defaults.APP_VERSION;
    }
    Blindson.UISetup.init();
    Blindson.UIGame.init();
    Blindson.UIFinish.init();
    initSoundModal();
    initGlobalModalsAndShortcuts();
    initNavigation();
    showView('view-home');
  });
})(window);
