(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});
  const Store = Blindson.State.Store;
  const Timer = Blindson.Timer;
  const Audio = Blindson.Audio;
  const Util = Blindson.Util;

  let koVictimId = null;
  const KO_NO_KILLER = '__none__';
  let sidebarOpen = true;
  let activeStackBreakItem = null;
  // Unsaved stack entries per break id ({ playerId: rawValue }). Kept when the modal is
  // closed without saving (Esc, backdrop, ✕) so typed counts are never lost.
  const stackDrafts = {};
  let isClockFullscreen = false;
  let enteredNativeFullscreen = false;

  function getNativeFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function applyFullscreenClasses(active) {
    document.body.classList.toggle('clock-fullscreen', active);
    const gameView = document.getElementById('view-game');
    if (gameView) {
      gameView.classList.toggle('is-fullscreen', active);
    }
    const fsBtn = document.getElementById('btn-fullscreen');
    if (fsBtn) {
      fsBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
      fsBtn.title = active ? 'Exit Fullscreen (Esc / F)' : 'Toggle Fullscreen (F)';
    }
    // A paused clock shown fullscreen keeps the screen awake too
    Blindson.Timer.setClockFullscreen(active);
  }

  function enterFullscreen() {
    isClockFullscreen = true;
    enteredNativeFullscreen = false;
    applyFullscreenClasses(true);

    // Progressive enhancement: also request native browser fullscreen when supported
    const root = document.documentElement;
    const req = root.requestFullscreen || root.webkitRequestFullscreen;
    if (typeof req === 'function' && !getNativeFullscreenElement()) {
      try {
        const res = req.call(root);
        if (res && typeof res.catch === 'function') {
          res.catch(function () {
            // Stay in CSS fullscreen focus mode (e.g. iOS Safari / WebView)
          });
        }
      } catch (err) {
        // Stay in CSS fullscreen focus mode
      }
    }
  }

  function exitFullscreen() {
    if (!isClockFullscreen && !getNativeFullscreenElement()) return;
    isClockFullscreen = false;
    enteredNativeFullscreen = false;
    applyFullscreenClasses(false);

    if (getNativeFullscreenElement()) {
      const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
      if (typeof exitFn === 'function') {
        try {
          const res = exitFn.call(document);
          if (res && typeof res.catch === 'function') {
            res.catch(function () {});
          }
        } catch (err) {
          // ignore
        }
      }
    }
  }

  function toggleFullscreen() {
    if (isClockFullscreen) {
      exitFullscreen();
    } else {
      enterFullscreen();
    }
  }

  function handleNativeFullscreenChange() {
    if (getNativeFullscreenElement()) {
      enteredNativeFullscreen = true;
      const gameView = document.getElementById('view-game');
      if (gameView && gameView.classList.contains('active') && !isClockFullscreen) {
        isClockFullscreen = true;
        applyFullscreenClasses(true);
      }
    } else if (enteredNativeFullscreen && isClockFullscreen) {
      isClockFullscreen = false;
      enteredNativeFullscreen = false;
      applyFullscreenClasses(false);
    }
  }

  const WAKE_PROBLEM_TEXT = {
    unsupported:
      'This browser cannot keep the screen awake. Set a longer screen timeout in the device settings, or keep touching the screen.',
    denied:
      'The browser refused to keep the screen awake (battery saver, or the page is not opened over https / localhost). Set a longer screen timeout in the device settings.',
  };

  // Warning badges in the top bar
  function renderStatusWarnings() {
    const saveEl = document.getElementById('status-save-warning');
    if (saveEl) saveEl.classList.toggle('hidden', !Store.saveFailed);
    const wakeEl = document.getElementById('status-wake-warning');
    if (wakeEl) {
      const problem = Timer.getScreenAwakeProblem();
      wakeEl.classList.toggle('hidden', !problem);
      wakeEl.title = problem ? WAKE_PROBLEM_TEXT[problem] : '';
    }
  }

  // Show a tip only once per browser
  function showTipOnce(key, message) {
    const storageKey = Blindson.Defaults.STORAGE_KEY_TIPS;
    try {
      const seen = JSON.parse(localStorage.getItem(storageKey) || '{}') || {};
      if (seen[key]) return false;
      seen[key] = true;
      localStorage.setItem(storageKey, JSON.stringify(seen));
    } catch (err) {
      // storage unavailable: show it anyway
    }
    Util.toast(message, 10000);
    return true;
  }

  // Remaining planned time & estimated wall-clock end
  function renderPlannedEnd() {
    const plan = Store.getPlannedEnd(Date.now());
    const endTitleEl = document.getElementById('lbl-planned-end-title');
    const endValEl = document.getElementById('lbl-planned-end-val');
    const endClockEl = document.getElementById('lbl-planned-end-clock');
    if (!endTitleEl || !endValEl || !endClockEl) return;

    if (plan.overtime) {
      endTitleEl.textContent = 'Schedule';
      endValEl.textContent = 'Overtime';
      endClockEl.textContent = '';
    } else {
      endTitleEl.textContent = plan.untilFinalLevel ? 'Until Final Level' : 'Planned End';
      endValEl.textContent = Util.formatClockMs(plan.remainingMs, true);
      endClockEl.textContent = '(~' + Util.formatWallClock(plan.endsAt) + ')';
    }
  }

  function renderClockDisplay() {
    const state = Store.state;
    const cfg = state.config;
    const timer = state.timer;
    const current = Store.getCurrentItem();
    if (!current) return;

    const stage = document.getElementById('clock-stage');
    const isPaused = state.status === 'paused';
    const isBreak = current.type === 'break';
    const isOvertime = !!timer.inOvertime || !!current.unlimited;

    const secLeft = Math.ceil((timer.remainingMs || 0) / 1000);
    const inCountdown =
      !isOvertime &&
      !isPaused &&
      secLeft >= 1 &&
      secLeft <= 5 &&
      (isBreak || !!cfg.warnBeforeBlindsUp);

    stage.classList.toggle('state-paused', isPaused);
    stage.classList.toggle('state-break', isBreak);
    stage.classList.toggle('state-overtime', !isBreak && isOvertime);
    stage.classList.toggle('state-countdown', inCountdown);

    document.getElementById('paused-ribbon').classList.toggle('hidden', !isPaused);
    document.getElementById('btn-toggle-pause').textContent = isPaused ? '▶ Resume' : '⏸ Pause';

    // Topbar info
    document.getElementById('game-mode-badge').textContent =
      cfg.mode === 'quick' ? 'QUICK BLINDS' : 'TOURNAMENT';
    document.getElementById('game-title-label').textContent =
      cfg.mode === 'quick' ? 'Blinds Timer' : (cfg.name || 'Poker Tournament');

    renderPlannedEnd();
    renderStatusWarnings();

    // Next Break pill
    const nextBreakEl = document.getElementById('lbl-next-break-val');
    if (isBreak) {
      nextBreakEl.textContent = 'On Break Now';
    } else {
      const nb = Store.getNextBreakInfo();
      if (!nb) {
        nextBreakEl.textContent = 'None';
      } else {
        nextBreakEl.textContent = 'in ' + Util.formatClockMs(nb.msUntil, true);
      }
    }

    // Elapsed total
    document.getElementById('lbl-elapsed-val').textContent = Util.formatClockMs(
      timer.elapsedTotalMs || 0,
      false
    );

    // Stage badge & note
    const badgeEl = document.getElementById('stage-level-badge');
    const noteEl = document.getElementById('stage-status-note');

    if (isBreak) {
      badgeEl.textContent = current.label || 'BREAK';
      if (current.note) {
        noteEl.textContent = current.note;
        noteEl.classList.remove('hidden');
      } else {
        noteEl.classList.add('hidden');
      }
    } else if (isOvertime) {
      badgeEl.textContent = 'LEVEL ' + current.levelNumber + ' • FINAL LEVEL (OVERTIME)';
      noteEl.textContent = 'No time limit';
      noteEl.classList.remove('hidden');
    } else {
      const totalLevels = cfg.timeline.filter(function (x) {
        return x.type === 'level';
      }).length;
      badgeEl.textContent = 'LEVEL ' + current.levelNumber + ' OF ' + totalLevels;
      noteEl.classList.add('hidden');
    }

    // Big Clock Digits & Progress Bar
    const clockEl = document.getElementById('clock-time');
    const barEl = document.getElementById('clock-progress-bar');

    if (isOvertime) {
      clockEl.textContent = '+' + Util.formatClockMs(timer.overtimeMs || 0, false);
      barEl.style.width = '100%';
    } else {
      clockEl.textContent = Util.formatClockMs(timer.remainingMs, true);
      const totalMs = Blindson.State.getItemDurationMs(current);
      const pct = totalMs > 0 ? Math.max(0, Math.min(100, (timer.remainingMs / totalMs) * 100)) : 0;
      barEl.style.width = pct.toFixed(2) + '%';
    }

    // Current Blinds or Break Message
    const blindsLbl = document.getElementById('current-blinds-label');
    const blindsVal = document.getElementById('current-blinds-value');
    const antePill = document.getElementById('current-ante-pill');
    const showAnte = cfg.mode !== 'quick' && !!cfg.anteEnabled;

    if (isBreak) {
      blindsLbl.textContent = 'TOURNAMENT BREAK';
      blindsVal.textContent = 'Time remaining until play resumes';
      antePill.classList.add('hidden');
    } else {
      blindsLbl.textContent = 'CURRENT BLINDS';
      blindsVal.textContent = Util.formatNumber(current.sb) + ' / ' + Util.formatNumber(current.bb);
      if (showAnte && current.ante > 0) {
        antePill.textContent = 'ANTE ' + Util.formatNumber(current.ante);
        antePill.classList.remove('hidden');
      } else {
        antePill.classList.add('hidden');
      }
    }

    // Break-only Stack Checkup button (Tournament mode)
    const breakBar = document.getElementById('break-actions-bar');
    const stackBtn = document.getElementById('btn-stack-checkup');
    const showStackBtn = isBreak && cfg.mode !== 'quick';
    if (breakBar) {
      breakBar.classList.toggle('hidden', !showStackBtn);
    }
    if (showStackBtn && stackBtn) {
      const existingCheckup = Store.getStackCheckup(current.id);
      stackBtn.textContent = existingCheckup
        ? '📊 Stack Checkup ✓'
        : '📊 Stack Checkup';
    }

    // Next Up Strip
    const nextItem = Store.getNextItem();
    const nextPrimaryLbl = document.getElementById('next-primary-label');
    const nextPrimaryVal = document.getElementById('next-primary-value');
    const nextPrimarySub = document.getElementById('next-primary-sub');
    const nextSecCard = document.getElementById('next-secondary-card');
    const nextSecLbl = document.getElementById('next-secondary-label');
    const nextSecVal = document.getElementById('next-secondary-value');
    const nextSecSub = document.getElementById('next-secondary-sub');

    nextSecCard.classList.add('hidden');

    if (!nextItem) {
      nextPrimaryLbl.textContent = 'NEXT BLINDS';
      nextPrimaryVal.textContent = 'Final Level';
      nextPrimarySub.textContent = 'Stays in overtime';
    } else if (nextItem.type === 'break') {
      nextPrimaryLbl.textContent = 'UP NEXT: BREAK';
      nextPrimaryVal.textContent =
        (nextItem.label || 'Break') + ' (' + nextItem.durationMin + ' min)';
      nextPrimarySub.textContent = nextItem.note || 'Rest & chip up';

      const lvlAfterBreak = Store.getNextLevelAfter(timer.currentIndex + 1);
      if (lvlAfterBreak) {
        nextSecCard.classList.remove('hidden');
        nextSecLbl.textContent = 'BLINDS AFTER BREAK';
        nextSecVal.textContent =
          Util.formatNumber(lvlAfterBreak.sb) + ' / ' + Util.formatNumber(lvlAfterBreak.bb);
        nextSecSub.textContent =
          (showAnte && lvlAfterBreak.ante > 0
            ? 'Ante ' + Util.formatNumber(lvlAfterBreak.ante) + ' • '
            : '') +
          (lvlAfterBreak.unlimited ? 'No limit' : lvlAfterBreak.durationMin + ' min');
      }
    } else {
      nextPrimaryLbl.textContent = isBreak ? 'RESUMING BLINDS' : 'NEXT BLINDS';
      nextPrimaryVal.textContent =
        Util.formatNumber(nextItem.sb) + ' / ' + Util.formatNumber(nextItem.bb);
      nextPrimarySub.textContent =
        (showAnte && nextItem.ante > 0
          ? 'Ante ' + Util.formatNumber(nextItem.ante) + ' • '
          : '') +
        (nextItem.unlimited ? 'No limit (Final)' : nextItem.durationMin + ' min');
    }

    // Disable Prev on first item and Next on last item
    const isFirstItem = timer.currentIndex <= 0;
    const isLastItem = timer.currentIndex >= cfg.timeline.length - 1;
    const prevBtn = document.getElementById('btn-prev-level');
    const nextBtn = document.getElementById('btn-next-level');
    if (prevBtn) {
      prevBtn.disabled = isFirstItem;
      prevBtn.title = isFirstItem ? 'Already on the first level' : 'Previous level / break';
    }
    if (nextBtn) {
      nextBtn.disabled = isLastItem;
      nextBtn.title = isLastItem ? 'Already on the last level' : 'Skip to next level / break';
    }

    // Update sound icon
    document.getElementById('btn-game-sound').textContent = Audio.isMuted() ? '🔇' : '🔊';
  }

  function renderTournamentPanel() {
    const state = Store.state;
    const cfg = state.config;
    const isQuick = cfg.mode === 'quick';

    const workspace = document.getElementById('game-workspace');
    const toggleBtn = document.getElementById('btn-toggle-sidebar');
    const finishBtn = document.getElementById('btn-finish-game');

    toggleBtn.classList.toggle('hidden', isQuick);
    finishBtn.classList.toggle('hidden', isQuick);
    workspace.classList.toggle('sidebar-hidden', isQuick || !sidebarOpen);

    if (isQuick) return;

    const stats = Store.getTournamentStats();
    document.getElementById('stat-players').textContent =
      stats.activeCount + ' / ' + stats.totalPlayers;
    document.getElementById('stat-rebuys').textContent = String(stats.totalRebuys);
    document.getElementById('stat-avg-stack').textContent = Util.formatNumber(stats.avgStack);
    document.getElementById('stat-avg-bb').textContent =
      stats.avgStackBB > 0 ? stats.avgStackBB.toFixed(1) + ' BB' : '—';
    document.getElementById('stat-total-chips').textContent = Util.formatNumber(stats.totalChips);
    document.getElementById('stat-prize-pool').textContent = Util.formatMoney(
      stats.mainPrizePool
    );

    const bountyEnabled = Blindson.State.isBountyEnabled(cfg);
    const effectiveBountyVal = Blindson.State.getEffectiveBountyValue(cfg);
    const hasBounty = effectiveBountyVal > 0;
    const bountyBox = document.getElementById('stat-bounty-box');
    bountyBox.classList.toggle('hidden', !hasBounty);
    if (hasBounty) {
      document.getElementById('stat-bounty-pool').textContent = Util.formatMoney(
        stats.bountyPool
      );
      document.getElementById('stat-bounty-claimed').textContent =
        stats.totalBountiesClaimed + (stats.totalBountiesClaimed === 1 ? ' KO' : ' KOs');
    }

    // Undo button
    const undoBtn = document.getElementById('btn-undo-action');
    const undoStack = state.undoStack || [];
    if (undoStack.length > 0) {
      undoBtn.disabled = false;
      undoBtn.title = 'Undo: ' + undoStack[undoStack.length - 1].label;
      undoBtn.textContent = '↩ Undo';
    } else {
      undoBtn.disabled = true;
      undoBtn.title = 'Nothing to undo';
      undoBtn.textContent = '↩ Undo';
    }

    // Players lists
    const activeUl = document.getElementById('game-active-players');
    const elimUl = document.getElementById('game-eliminated-players');
    const elimTitle = document.getElementById('eliminated-section-title');

    const activePlayers = state.players.filter(function (p) {
      return p.status === 'active';
    });
    const eliminatedPlayers = state.players
      .filter(function (p) {
        return p.status === 'eliminated';
      })
      .sort(function (a, b) {
        return (b.eliminatedAt || 0) - (a.eliminatedAt || 0);
      });

    const isProgressive = !!cfg.progressiveRebuy;
    const hasRebuyCost = (Number(cfg.rebuyCost) || 0) > 0;

    activeUl.innerHTML = '';
    if (activePlayers.length === 0) {
      activeUl.innerHTML =
        '<li class="muted small" style="padding:6px 2px;">No active players. Click "+ Late Player" to add players.</li>';
    } else {
      activePlayers.forEach(function (p) {
        const li = document.createElement('li');
        li.className = 'game-player-card';

        const bountyCash = hasBounty
          ? Util.formatMoney(p.bountiesWon * effectiveBountyVal)
          : '';
        const nextRebuyNum = (p.rebuys || 0) + 1;
        const nextRebuyCost = Blindson.State.getNextRebuyCost(p.rebuys || 0, cfg);
        const rebuyTotal = Blindson.State.getPlayerRebuyTotal(p.rebuys || 0, cfg);
        const rebuyBtnText =
          isProgressive && hasRebuyCost
            ? '+Rebuy (' + Util.formatMoney(nextRebuyCost) + ')'
            : '+Rebuy';
        const rebuyBtnTitle =
          isProgressive && hasRebuyCost
            ? 'Add ' + Util.ordinal(nextRebuyNum) + ' rebuy (' + Util.formatMoney(nextRebuyCost) + ')'
            : 'Add Rebuy';

        const isDealer = !!cfg.dealerPlayerId && p.id === cfg.dealerPlayerId;
        li.innerHTML =
          '<div class="player-card-top">' +
          '<div class="player-name-wrap">' +
          '<span class="seat-pill">S' +
          (p.seat || '?') +
          '</span>' +
          '<span class="player-name-text">' +
          Util.escapeHtml(p.name) +
          '</span>' +
          (isDealer ? '<span class="dealer-badge" title="Fixed Dealer">D</span>' : '') +
          '</div>' +
          '<div class="player-card-actions">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-act="rebuy" title="' +
          Util.escapeHtml(rebuyBtnTitle) +
          '">' +
          Util.escapeHtml(rebuyBtnText) +
          '</button>' +
          (bountyEnabled
            ? '<button type="button" class="btn btn-danger btn-xs" data-act="ko" title="Knock out player">KO</button>'
            : '<button type="button" class="btn btn-out btn-xs" data-act="out" title="Mark player as out">Out</button>') +
          '</div>' +
          '</div>' +
          '<div class="player-card-badges">' +
          (p.rebuys > 0
            ? '<span class="mini-tag mini-tag-rebuy">Rebuys: ' +
              p.rebuys +
              (isProgressive && hasRebuyCost ? ' (' + Util.formatMoney(rebuyTotal) + ')' : '') +
              '</span>'
            : '') +
          (hasBounty
            ? '<span class="mini-tag mini-tag-bounty">🎯 ' +
              p.bountiesWon +
              (p.bountiesWon > 0 ? ' (' + bountyCash + ')' : '') +
              '</span>'
            : '') +
          '</div>';

        const koBtn = li.querySelector('[data-act="ko"]');
        if (koBtn) {
          koBtn.addEventListener('click', function () {
            openKnockoutModal(p.id);
          });
        }
        const outBtn = li.querySelector('[data-act="out"]');
        if (outBtn) {
          outBtn.addEventListener('click', function () {
            const wasDealer = Store.state.config.dealerPlayerId === p.id;
            const dSeat = Store.state.config.dealerSeat;
            Store.markPlayerOut(p.id);
            Util.toast(
              p.name +
                ' marked out' +
                (wasDealer ? ' • stays Dealer at Seat ' + dSeat : '')
            );
            const remaining = Store.state.players.filter(function (pl) {
              return pl.status === 'active';
            });
            if (remaining.length === 1 && Store.state.players.length >= 2) {
              Util.toast(
                '🏆 ' +
                  remaining[0].name +
                  ' is the last player standing! Click "Finish / Prizes" to settle payouts.'
              );
            }
          });
        }
        li.querySelector('[data-act="rebuy"]').addEventListener('click', function () {
          const rebuyNum = (p.rebuys || 0) + 1;
          const cost = Blindson.State.getNextRebuyCost(p.rebuys || 0, Store.state.config);
          Store.recordRebuy(p.id);
          if (Store.state.config.progressiveRebuy && (Number(Store.state.config.rebuyCost) || 0) > 0) {
            Util.toast(
              'Recorded ' +
                Util.ordinal(rebuyNum) +
                ' rebuy for ' +
                p.name +
                ' (' +
                Util.formatMoney(cost) +
                ')'
            );
          } else {
            Util.toast('Recorded rebuy for ' + p.name);
          }
        });

        activeUl.appendChild(li);
      });
    }

    elimTitle.classList.toggle('hidden', eliminatedPlayers.length === 0);
    elimUl.innerHTML = '';
    eliminatedPlayers.forEach(function (p) {
      const killer = p.knockedOutBy
        ? state.players.find(function (x) {
            return x.id === p.knockedOutBy;
          })
        : null;
      const nextRebuyNum = (p.rebuys || 0) + 1;
      const nextRebuyCost = Blindson.State.getNextRebuyCost(p.rebuys || 0, cfg);
      const rebuyTotal = Blindson.State.getPlayerRebuyTotal(p.rebuys || 0, cfg);
      const reenterBtnText =
        isProgressive && hasRebuyCost
          ? 'Re-enter (' + Util.formatMoney(nextRebuyCost) + ')'
          : 'Re-enter';
      const reenterBtnTitle =
        isProgressive && hasRebuyCost
          ? 'Re-enter with ' +
            Util.ordinal(nextRebuyNum) +
            ' rebuy (' +
            Util.formatMoney(nextRebuyCost) +
            ')'
          : 'Re-enter with a rebuy';

      const isElimDealer = !!cfg.dealerPlayerId && p.id === cfg.dealerPlayerId;
      const li = document.createElement('li');
      li.className = 'game-player-card eliminated';
      li.innerHTML =
        '<div class="player-card-top">' +
        '<div class="player-name-wrap">' +
        '<span class="mini-tag">#' +
        (p.finishRank || '?') +
        '</span>' +
        '<span class="player-name-text">' +
        Util.escapeHtml(p.name) +
        '</span>' +
        (isElimDealer
          ? '<span class="dealer-badge" title="Still fixed Dealer at Seat ' +
            (cfg.dealerSeat || p.seat || 5) +
            '">D · S' +
            (cfg.dealerSeat || p.seat || 5) +
            '</span>'
          : '') +
        '</div>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="reenter" title="' +
        Util.escapeHtml(reenterBtnTitle) +
        '">' +
        Util.escapeHtml(reenterBtnText) +
        '</button>' +
        '</div>' +
        '<div class="player-card-badges">' +
        (killer ? '<span class="mini-tag">KO by ' + Util.escapeHtml(killer.name) + '</span>' : '') +
        (p.rebuys > 0
          ? '<span class="mini-tag mini-tag-rebuy">Rebuys: ' +
            p.rebuys +
            (isProgressive && hasRebuyCost ? ' (' + Util.formatMoney(rebuyTotal) + ')' : '') +
            '</span>'
          : '') +
        (hasBounty && p.bountiesWon > 0
          ? '<span class="mini-tag mini-tag-bounty">🎯 ' + p.bountiesWon + '</span>'
          : '') +
        '</div>';

      li.querySelector('[data-act="reenter"]').addEventListener('click', function () {
        const rebuyNum = (p.rebuys || 0) + 1;
        const cost = Blindson.State.getNextRebuyCost(p.rebuys || 0, Store.state.config);
        Store.recordRebuy(p.id);
        if (Store.state.config.progressiveRebuy && (Number(Store.state.config.rebuyCost) || 0) > 0) {
          Util.toast(
            p.name +
              ' re-entered (' +
              Util.ordinal(rebuyNum) +
              ' rebuy: ' +
              Util.formatMoney(cost) +
              ')'
          );
        } else {
          Util.toast(p.name + ' re-entered the tournament (+1 rebuy)');
        }
      });

      elimUl.appendChild(li);
    });
  }

  function openKnockoutModal(victimId) {
    const state = Store.state;
    const victim = state.players.find(function (p) {
      return p.id === victimId;
    });
    if (!victim) return;

    koVictimId = victimId;
    document.getElementById('ko-victim-name').textContent = victim.name;

    const select = document.getElementById('select-ko-killer');
    select.innerHTML = '';

    const otherActive = state.players.filter(function (p) {
      return p.status === 'active' && p.id !== victimId;
    });

    // No pre-selected eliminator: a quick confirm must not award the bounty to whoever
    // happens to be listed first.
    const noneOpt = document.createElement('option');
    noneOpt.value = KO_NO_KILLER;
    noneOpt.textContent =
      otherActive.length === 0 ? 'No other active player' : '— No one / Unassigned (no bounty) —';

    if (otherActive.length === 0) {
      select.appendChild(noneOpt);
      select.value = KO_NO_KILLER;
    } else {
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = '— Select who knocked them out —';
      placeholder.disabled = true;
      select.appendChild(placeholder);
      otherActive.forEach(function (p) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name + (p.seat ? ' (Seat ' + p.seat + ')' : '');
        select.appendChild(opt);
      });
      select.appendChild(noneOpt);
      select.value = '';
    }

    const rebuyChk = document.getElementById('chk-ko-immediate-rebuy');
    rebuyChk.checked = false;

    const explain = document.getElementById('ko-rebuy-explain');
    const isProgressive = !!state.config.progressiveRebuy;
    const hasRebuyCost = (Number(state.config.rebuyCost) || 0) > 0;
    const nextRebuyNum = (victim.rebuys || 0) + 1;
    const nextRebuyCost = Blindson.State.getNextRebuyCost(victim.rebuys || 0, state.config);
    const rebuyDesc =
      isProgressive && hasRebuyCost
        ? Util.ordinal(nextRebuyNum) + ' rebuy (' + Util.formatMoney(nextRebuyCost) + ')'
        : '+1 rebuy';
    const effectiveBounty = Blindson.State.getEffectiveBountyValue(state.config);
    if (effectiveBounty > 0) {
      explain.textContent =
        'Eliminator receives the ' +
        Util.formatMoney(effectiveBounty) +
        ' bounty from this player; player stays active with ' +
        rebuyDesc +
        '.';
    } else {
      explain.textContent = 'Player stays active with ' + rebuyDesc + ' added.';
    }

    Util.openModal('modal-ko');
  }

  // Summary line and problem list above the in-game schedule editor
  function renderLiveScheduleSummary() {
    const tl = Store.state.config.timeline;
    const levels = tl.filter(function (x) { return x.type === 'level'; });
    const breaks = tl.filter(function (x) { return x.type === 'break'; });
    const hasUnlimited = levels.some(function (l) { return l.unlimited; });
    const summaryEl = document.getElementById('live-schedule-summary');
    if (summaryEl) {
      summaryEl.textContent =
        levels.length +
        ' levels' +
        (hasUnlimited ? ' (final unlimited)' : '') +
        ' • ' +
        breaks.length +
        (breaks.length === 1 ? ' break' : ' breaks') +
        ' • ' +
        (hasUnlimited ? 'Until final level: ' : 'Total planned: ') +
        Util.formatDurationHuman(Store.getTotalPlannedMs(tl));
    }

    const issues = Blindson.State.validateTimeline(tl);
    const listEl = document.getElementById('live-schedule-issues');
    if (listEl) {
      listEl.innerHTML = '';
      issues.forEach(function (issue) {
        const li = document.createElement('li');
        li.textContent = '⚠ ' + issue.message;
        listEl.appendChild(li);
      });
      listEl.classList.toggle('hidden', issues.length === 0);
    }
    const bad = {};
    issues.forEach(function (issue) { bad[issue.index] = true; });
    const tbody = document.getElementById('live-schedule-body');
    if (tbody) {
      Array.prototype.forEach.call(tbody.rows, function (tr, idx) {
        tr.classList.toggle('row-invalid', !!bad[idx]);
      });
    }
  }

  function applyLiveScheduleEdit(timeline, rerender) {
    const res = Timer.applyScheduleEdit(timeline);
    if (res.advanced) {
      Util.toast('Overtime ended: playing on to the next row');
    }
    if (rerender || res.advanced) {
      renderLiveSchedulePreview();
    } else {
      renderLiveScheduleSummary();
    }
  }

  // The schedule editor in the game: upcoming rows editable, played/current locked
  function renderLiveSchedulePreview() {
    const state = Store.state;
    const cfg = state.config;
    const curIdx = state.timer.currentIndex;
    Blindson.UISetup.renderScheduleTable(
      document.getElementById('live-schedule-body'),
      document.getElementById('live-schedule-table'),
      cfg.timeline,
      {
        anteEnabled: cfg.mode !== 'quick' && !!cfg.anteEnabled,
        currentIndex: curIdx,
        lockedThrough: curIdx,
        getTimeline: function () {
          return Store.state.config.timeline;
        },
        onChange: function (rerender) {
          applyLiveScheduleEdit(Store.state.config.timeline, rerender);
        },
      }
    );
    renderLiveScheduleSummary();
  }

  // Redraw the open editor because the game moved on (e.g. next level), keeping the
  // cell being typed in, unless its row just got locked
  function refreshLiveSchedule() {
    const tbody = document.getElementById('live-schedule-body');
    const active = document.activeElement;
    const row = active && tbody.contains(active) ? active.closest('tr') : null;
    const field = row ? active.getAttribute('data-field') : null;
    if (!field || active.type !== 'text') {
      renderLiveSchedulePreview();
      return;
    }

    const rowId = row.getAttribute('data-row-id');
    function savedValue() {
      const item = Store.state.config.timeline.find(function (x) { return x.id === rowId; });
      return item ? String(item[field]) : '';
    }
    const typed = active.value;
    const selStart = active.selectionStart;
    const selEnd = active.selectionEnd;
    // Removing a focused input fires "change": don't let it store a half-typed value
    active.value = savedValue();
    renderLiveSchedulePreview();

    const newRow = Array.prototype.find.call(tbody.rows, function (tr) {
      return tr.getAttribute('data-row-id') === rowId;
    });
    const inp = newRow && newRow.querySelector('[data-field="' + field + '"]');
    if (!inp || inp.disabled) return;
    inp.focus();
    inp.value = typed;
    inp.setSelectionRange(selStart, selEnd);
    // Text put back by script doesn't fire "change" on its own when leaving the cell
    inp.addEventListener('blur', function () {
      if (inp.value !== savedValue()) inp.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  function openLiveScheduleModal() {
    renderLiveSchedulePreview();
    Util.openModal('modal-schedule');
  }

  function getPlayersOrderedForStackCheckup() {
    const players = Store.state.players || [];
    const active = players.filter(function (p) {
      return p.status === 'active';
    });
    const eliminated = players.filter(function (p) {
      return p.status === 'eliminated';
    });
    return active.concat(eliminated);
  }

  function updateStackCheckupSummary() {
    const summaryEl = document.getElementById('stack-checkup-summary');
    if (!summaryEl) return;
    const inputs = document.querySelectorAll('#stack-checkup-body .stack-check-input');
    let enteredSum = 0;
    let filledCount = 0;
    inputs.forEach(function (inp) {
      const raw = String(inp.value || '').trim();
      if (raw !== '') {
        const num = Number(raw);
        if (isFinite(num) && num >= 0) {
          enteredSum += num;
          filledCount++;
        }
      }
    });
    const stats = Store.getTournamentStats();
    const diff = enteredSum - stats.totalChips;
    let diffText = '';
    if (filledCount > 0 && stats.totalChips > 0) {
      if (Math.abs(diff) < 0.01) {
        diffText = ' • ✓ Matches total chips in play';
      } else {
        diffText =
          ' • Difference vs chips in play: ' +
          (diff > 0 ? '+' : '') +
          Util.formatNumber(diff);
      }
    }
    summaryEl.textContent =
      'Entered total: ' +
      Util.formatNumber(enteredSum) +
      ' chips (total chips in play: ' +
      Util.formatNumber(stats.totalChips) +
      ')' +
      diffText;
  }

  function openStackCheckupModal() {
    const current = Store.getCurrentItem();
    if (!current || current.type !== 'break') return;

    const players = getPlayersOrderedForStackCheckup();
    if (players.length === 0) {
      Util.toast('Add players first to record stack checkups.');
      return;
    }

    activeStackBreakItem = current;
    const breakLabel = (current.label || '').trim() || 'Break ' + (current.breakNumber || '');
    const previousCheckups = Store.getOrderedStackCheckups(Store.state.timer.currentIndex);
    const existingCurrent = Store.getStackCheckup(current.id);
    const savedStacks = (existingCurrent && existingCurrent.stacks) || {};
    const draft = stackDrafts[current.id] || null;

    document.getElementById('stack-checkup-title').textContent =
      '📊 Stack Checkup — ' + breakLabel;
    document.getElementById('stack-checkup-subtitle').textContent =
      previousCheckups.length > 0
        ? 'Previous break checkups are read-only. Enter or update each player\'s current table chip stack.'
        : 'Enter each player\'s current table chip stack (chips on the table only).';

    const thead = document.getElementById('stack-checkup-head');
    const tbody = document.getElementById('stack-checkup-body');

    let headHtml = '<tr><th>Player</th>';
    previousCheckups.forEach(function (prev) {
      headHtml += '<th>' + Util.escapeHtml(prev.label || 'Previous Break') + '</th>';
    });
    headHtml += '<th>' + Util.escapeHtml(breakLabel) + ' (Current)</th></tr>';
    thead.innerHTML = headHtml;

    tbody.innerHTML = '';
    const inputList = [];

    players.forEach(function (p) {
      const tr = document.createElement('tr');
      if (p.status === 'eliminated') {
        tr.classList.add('stack-row-eliminated');
      }

      const nameTd = document.createElement('td');
      nameTd.innerHTML =
        '<strong>' +
        Util.escapeHtml(p.name) +
        '</strong>' +
        (p.status === 'eliminated'
          ? ' <span class="mini-tag">Eliminated</span>'
          : '');
      tr.appendChild(nameTd);

      // Previous break checkups as read-only text (no editing)
      previousCheckups.forEach(function (prev) {
        const td = document.createElement('td');
        td.className = 'stack-prev-cell';
        const val = prev.stacks && Object.prototype.hasOwnProperty.call(prev.stacks, p.id)
          ? prev.stacks[p.id]
          : null;
        td.textContent = val !== null && val !== undefined ? Util.formatNumber(val) : '—';
        tr.appendChild(td);
      });

      // Editable input for current break
      const inputTd = document.createElement('td');
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.setAttribute('inputmode', 'numeric');
      inp.setAttribute('pattern', '[0-9]*');
      inp.setAttribute('autocomplete', 'off');
      inp.className = 'input input-sm stack-check-input';
      inp.setAttribute('data-player-id', p.id);
      inp.placeholder = '0';
      if (draft && Object.prototype.hasOwnProperty.call(draft, p.id)) {
        inp.value = draft[p.id];
      } else if (Object.prototype.hasOwnProperty.call(savedStacks, p.id)) {
        inp.value = String(savedStacks[p.id]);
      }

      Util.attachNumericGuard(inp);
      inp.addEventListener('input', function () {
        const breakId = current.id;
        if (!stackDrafts[breakId]) {
          stackDrafts[breakId] = {};
          inputList.forEach(function (other) {
            stackDrafts[breakId][other.getAttribute('data-player-id')] = other.value;
          });
        }
        stackDrafts[breakId][p.id] = inp.value;
        updateStackCheckupSummary();
      });
      inputTd.appendChild(inp);
      tr.appendChild(inputTd);
      tbody.appendChild(tr);
      inputList.push(inp);
    });

    // Enter key moves to next player's stack input for fast entry
    inputList.forEach(function (inp, idx) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (idx + 1 < inputList.length) {
            inputList[idx + 1].focus();
            inputList[idx + 1].select && inputList[idx + 1].select();
          }
        }
      });
    });

    updateStackCheckupSummary();
    Util.openModal('modal-stack-checkup');
    if (draft) {
      Util.toast('Restored your unsaved entries. Press Save to record them.');
    }
    if (inputList.length > 0) {
      setTimeout(function () {
        inputList[0].focus();
      }, 50);
    }
  }

  function saveStackCheckupFromModal() {
    if (!activeStackBreakItem) return;
    const inputs = document.querySelectorAll('#stack-checkup-body .stack-check-input');
    const stacks = {};
    inputs.forEach(function (inp) {
      const playerId = inp.getAttribute('data-player-id');
      const raw = String(inp.value || '').trim();
      if (playerId && raw !== '') {
        const val = parseFloat(raw);
        if (isFinite(val) && val >= 0) {
          stacks[playerId] = val;
        }
      }
    });

    const breakLabel =
      (activeStackBreakItem.label || '').trim() ||
      'Break ' + (activeStackBreakItem.breakNumber || '');
    Store.saveStackCheckup(activeStackBreakItem, stacks);
    delete stackDrafts[activeStackBreakItem.id];
    activeStackBreakItem = null;
    Util.closeModal('modal-stack-checkup');
    Util.toast('Saved stack checkup for ' + breakLabel);
  }

  function populateDealerSelects(dealerSel, seatSel, seatLabelEl) {
    if (!dealerSel || !seatSel) return;
    const cfg = Store.state.config;
    const players = Store.state.players || [];
    const active = players.filter(function (p) {
      return p.status === 'active';
    });
    const eliminated = players.filter(function (p) {
      return p.status !== 'active';
    });
    const ordered = active.concat(eliminated);
    const dealer = Store.getDealerPlayer();
    const maxSeats = Store.getTableSeatCount(true);

    dealerSel.innerHTML = '<option value="">— None (shuffle all) —</option>';
    ordered.forEach(function (p) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.status === 'active' ? p.name : p.name + ' (Out)';
      dealerSel.appendChild(opt);
    });

    if (seatLabelEl) {
      seatLabelEl.textContent = 'Seat (1–' + maxSeats + ')';
    }
    seatSel.innerHTML = '';
    for (let s = 1; s <= maxSeats; s++) {
      const opt = document.createElement('option');
      opt.value = String(s);
      opt.textContent = 'Seat ' + s;
      seatSel.appendChild(opt);
    }

    dealerSel.value = dealer ? dealer.id : '';
    const dSeat = cfg.dealerSeat >= 1 && cfg.dealerSeat <= maxSeats ? cfg.dealerSeat : 5;
    seatSel.value = String(dSeat);
    seatSel.disabled = !dealer;
  }

  function openChangeDealerModal() {
    const players = Store.state.players || [];
    if (players.length === 0) {
      Util.toast('Add players first to assign a dealer.');
      return;
    }
    const dealerSel = document.getElementById('select-live-dealer');
    const seatSel = document.getElementById('select-live-dealer-seat');
    const seatLbl = document.getElementById('lbl-live-dealer-seat');
    const subEl = document.getElementById('dealer-modal-subtitle');

    populateDealerSelects(dealerSel, seatSel, seatLbl);

    const dealer = Store.getDealerPlayer();
    if (subEl) {
      if (dealer) {
        subEl.textContent =
          'Currently: ' +
          dealer.name +
          (dealer.status !== 'active' ? ' (Out)' : '') +
          ' at Seat ' +
          (Store.state.config.dealerSeat || dealer.seat || 5);
      } else {
        subEl.textContent = 'No fixed dealer currently assigned';
      }
    }

    Util.openModal('modal-dealer');
  }

  function renderShufflePlayersList(animate) {
    const listEl = document.getElementById('shuffle-players-list');
    const subEl = document.getElementById('shuffle-players-subtitle');
    const shuffleBtn = document.getElementById('btn-do-shuffle-players');
    const dealerSel = document.getElementById('select-modal-dealer');
    const seatSel = document.getElementById('select-modal-dealer-seat');
    const seatLabel = document.getElementById('lbl-modal-dealer-seat');
    if (!listEl) return;

    const cfg = Store.state.config;
    const activePlayers = (Store.state.players || []).filter(function (p) {
      return p.status === 'active';
    });
    const dealer = Store.getDealerPlayer();
    const maxSeats = Store.getTableSeatCount(true);
    const dealerSeat =
      dealer && cfg.dealerSeat >= 1 && cfg.dealerSeat <= maxSeats ? cfg.dealerSeat : 5;

    populateDealerSelects(dealerSel, seatSel, seatLabel);

    if (subEl) {
      if (activePlayers.length < 2) {
        subEl.textContent = 'At least 2 active players are needed to shuffle seats';
      } else if (dealer) {
        subEl.textContent =
          activePlayers.length +
          ' active players • ' +
          dealer.name +
          (dealer.status !== 'active' ? ' (Out)' : '') +
          ' locked at Seat ' +
          dealerSeat;
      } else {
        subEl.textContent =
          activePlayers.length + ' active players • table seats 1–' + maxSeats;
      }
    }
    if (shuffleBtn) {
      shuffleBtn.disabled = activePlayers.length < 2;
    }

    listEl.classList.remove('is-shuffled');
    listEl.innerHTML = '';

    if (activePlayers.length === 0 && !dealer) {
      listEl.innerHTML =
        '<li class="muted small" style="padding:8px 4px;">No active players to shuffle.</li>';
      return;
    }

    const bySeat = {};
    let maxSeat = maxSeats;
    activePlayers.forEach(function (p) {
      if (p.seat > 0) {
        bySeat[p.seat] = p;
        if (p.seat > maxSeat) maxSeat = p.seat;
      }
    });
    if (dealer && dealer.status !== 'active') {
      bySeat[dealerSeat] = dealer;
      if (dealerSeat > maxSeat) maxSeat = dealerSeat;
    }

    for (let seatNum = 1; seatNum <= maxSeat; seatNum++) {
      const p = bySeat[seatNum] || null;
      const isDealer = !!(p && dealer && p.id === dealer.id);
      const isElim = !!(p && p.status !== 'active');
      const li = document.createElement('li');
      li.className = 'player-setup-item';
      if (isDealer) {
        li.classList.add('shuffle-seat-dealer');
      } else if (!p) {
        li.classList.add('shuffle-seat-empty');
      }

      if (p) {
        li.innerHTML =
          '<div><span class="seat-pill">Seat ' +
          seatNum +
          '</span><strong>' +
          Util.escapeHtml(p.name) +
          '</strong>' +
          (isDealer ? '<span class="dealer-badge">Dealer</span>' : '') +
          (isElim ? ' <span class="mini-tag">Out</span>' : '') +
          '</div>';
      } else {
        li.innerHTML =
          '<div><span class="seat-pill">Seat ' +
          seatNum +
          '</span><span class="muted small">Empty</span></div>';
      }
      listEl.appendChild(li);
    }

    if (animate) {
      void listEl.offsetWidth;
      listEl.classList.add('is-shuffled');
    }
  }

  function openShufflePlayersModal() {
    const activePlayers = (Store.state.players || []).filter(function (p) {
      return p.status === 'active';
    });
    if (activePlayers.length === 0) {
      Util.toast('Add players first to shuffle seats.');
      return;
    }
    renderShufflePlayersList(false);
    Util.openModal('modal-shuffle-players');
  }

  function initGameUI() {
    // Click anywhere on clock stage to pause / resume
    const stage = document.getElementById('clock-stage');
    stage.addEventListener('click', function () {
      Timer.togglePause();
    });

    // Prevent clicks on host-bar & break-actions-bar from bubbling to clock-stage
    document.getElementById('host-bar').addEventListener('click', function (e) {
      e.stopPropagation();
    });
    document.getElementById('break-actions-bar').addEventListener('click', function (e) {
      e.stopPropagation();
    });

    document.getElementById('btn-stack-checkup').addEventListener('click', openStackCheckupModal);
    document
      .getElementById('btn-save-stack-checkup')
      .addEventListener('click', saveStackCheckupFromModal);
    document
      .getElementById('btn-shuffle-players')
      .addEventListener('click', openShufflePlayersModal);
    const modalDealerSel = document.getElementById('select-modal-dealer');
    const modalDealerSeatSel = document.getElementById('select-modal-dealer-seat');
    if (modalDealerSel && modalDealerSeatSel) {
      modalDealerSel.addEventListener('change', function () {
        const seatNum = parseInt(modalDealerSeatSel.value, 10) || 5;
        Store.setDealer(modalDealerSel.value || null, seatNum, { pushUndo: true });
        renderShufflePlayersList(false);
      });
      modalDealerSeatSel.addEventListener('change', function () {
        const seatNum = parseInt(modalDealerSeatSel.value, 10) || 5;
        if (Store.state.config.dealerPlayerId) {
          Store.setDealer(Store.state.config.dealerPlayerId, seatNum, { pushUndo: true });
        } else {
          Store.state.config.dealerSeat = seatNum;
          Store.save();
        }
        renderShufflePlayersList(false);
      });
    }

    // Mid-game Change Dealer modal
    const changeDealerBtn = document.getElementById('btn-change-dealer');
    if (changeDealerBtn) {
      changeDealerBtn.addEventListener('click', openChangeDealerModal);
    }
    const liveDealerSel = document.getElementById('select-live-dealer');
    const liveDealerSeatSel = document.getElementById('select-live-dealer-seat');
    if (liveDealerSel && liveDealerSeatSel) {
      liveDealerSel.addEventListener('change', function () {
        liveDealerSeatSel.disabled = !liveDealerSel.value;
      });
    }
    const confirmDealerBtn = document.getElementById('btn-confirm-dealer');
    if (confirmDealerBtn) {
      confirmDealerBtn.addEventListener('click', function () {
        const dealerId = liveDealerSel ? liveDealerSel.value || null : null;
        const seatNum = liveDealerSeatSel ? parseInt(liveDealerSeatSel.value, 10) || 5 : 5;
        Store.setDealer(dealerId, seatNum, { pushUndo: true });
        Util.closeModal('modal-dealer');
        const dealer = Store.getDealerPlayer();
        if (dealer) {
          Util.toast(
            dealer.name + ' set as Dealer at Seat ' + Store.state.config.dealerSeat
          );
        } else {
          Util.toast('Cleared fixed dealer');
        }
      });
    }

    document
      .getElementById('btn-do-shuffle-players')
      .addEventListener('click', function () {
        if (!Store.shuffleActiveSeats()) {
          Util.toast('Need at least 2 active players to shuffle');
          return;
        }
        renderShufflePlayersList(true);
        Util.toast('Random seat draw complete!');
      });

    document.getElementById('btn-toggle-pause').addEventListener('click', function () {
      Timer.togglePause();
    });
    document.getElementById('btn-minus-1m').addEventListener('click', function () {
      Timer.adjustCurrentTimeMs(-60 * 1000);
    });
    document.getElementById('btn-plus-1m').addEventListener('click', function () {
      Timer.adjustCurrentTimeMs(60 * 1000);
    });
    document.getElementById('btn-prev-level').addEventListener('click', function () {
      Timer.prevStep();
    });
    document.getElementById('btn-next-level').addEventListener('click', function () {
      Timer.nextStep();
    });

    // Toggle Tournament side panel
    document.getElementById('btn-toggle-sidebar').addEventListener('click', function () {
      sidebarOpen = !sidebarOpen;
      renderTournamentPanel();
      if (sidebarOpen && global.innerWidth <= 980) {
        const panel = document.getElementById('tournament-panel');
        if (panel && typeof panel.scrollIntoView === 'function') {
          panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    });

    // Fullscreen focus mode toggle (works on iOS/mobile via CSS fullscreen + native Fullscreen API when available)
    document.getElementById('btn-fullscreen').addEventListener('click', function () {
      toggleFullscreen();
    });

    const exitFsBtn = document.getElementById('btn-exit-fullscreen');
    if (exitFsBtn) {
      exitFsBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        exitFullscreen();
      });
    }

    document.addEventListener('fullscreenchange', handleNativeFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleNativeFullscreenChange);

    // Live schedule preview modal (read-only)
    document.getElementById('btn-game-edit').addEventListener('click', openLiveScheduleModal);
    document.getElementById('btn-live-add-level').addEventListener('click', function () {
      applyLiveScheduleEdit(Blindson.State.appendLevel(Store.state.config.timeline), true);
    });

    // Confirm KO
    document.getElementById('btn-confirm-ko').addEventListener('click', function () {
      if (!koVictimId) return;
      const killerSelect = document.getElementById('select-ko-killer');
      if (!killerSelect.value) {
        Util.toast('Choose who knocked them out (or "No one").');
        killerSelect.focus();
        return;
      }
      const killerId = killerSelect.value === KO_NO_KILLER ? null : killerSelect.value;
      const immediateRebuy = document.getElementById('chk-ko-immediate-rebuy').checked;
      const victim = Store.state.players.find(function (p) { return p.id === koVictimId; });
      const killer = killerId
        ? Store.state.players.find(function (p) { return p.id === killerId; })
        : null;

      const nextRebuyNum = victim ? (victim.rebuys || 0) + 1 : 1;
      const nextRebuyCost = victim
        ? Blindson.State.getNextRebuyCost(victim.rebuys || 0, Store.state.config)
        : 0;

      Store.recordKnockout(koVictimId, killerId, immediateRebuy);
      Util.closeModal('modal-ko');

      if (immediateRebuy) {
        const isProgressive = !!Store.state.config.progressiveRebuy;
        const hasRebuyCost = (Number(Store.state.config.rebuyCost) || 0) > 0;
        const rebuyInfo =
          isProgressive && hasRebuyCost
            ? ' (' + Util.ordinal(nextRebuyNum) + ' rebuy: ' + Util.formatMoney(nextRebuyCost) + ')'
            : '';
        Util.toast(
          victim.name +
            ' rebought immediately' +
            rebuyInfo +
            (killer && Blindson.State.getEffectiveBountyValue(Store.state.config) > 0
              ? ' • Bounty to ' + killer.name
              : '')
        );
      } else {
        const wasDealer = victim && Store.state.config.dealerPlayerId === victim.id;
        Util.toast(
          victim.name +
            ' eliminated' +
            (killer ? ' by ' + killer.name : '') +
            (wasDealer ? ' • stays Dealer at Seat ' + Store.state.config.dealerSeat : '')
        );
        const remaining = Store.state.players.filter(function (p) {
          return p.status === 'active';
        });
        if (remaining.length === 1 && Store.state.players.length >= 2) {
          Util.toast(
            '🏆 ' +
              remaining[0].name +
              ' is the last player standing! Click "Finish / Prizes" to settle payouts.'
          );
        }
      }
      koVictimId = null;
    });

    // Late player modal
    const latePlayerInp = document.getElementById('input-late-player-name');
    document.getElementById('btn-late-player').addEventListener('click', function () {
      latePlayerInp.value = '';
      Util.clearNumericError(latePlayerInp);
      Util.openModal('modal-late-player');
      setTimeout(function () { latePlayerInp.focus(); }, 50);
    });

    function submitLatePlayer() {
      const name = Blindson.Defaults.sanitizeText(
        latePlayerInp.value,
        Blindson.Defaults.TEXT_LIMITS.playerName,
        'name'
      );
      if (!name) {
        latePlayerInp.value = '';
        return;
      }
      latePlayerInp.value = name;
      if (Store.hasPlayerName(name)) {
        Util.showNumericError(latePlayerInp, '⚠ Already added');
        Util.toast('Player "' + name + '" is already in the tournament.');
        latePlayerInp.focus();
        if (typeof latePlayerInp.select === 'function') latePlayerInp.select();
        return;
      }
      const added = Store.addPlayer(name, true);
      if (!added) return;
      Util.clearNumericError(latePlayerInp);
      Util.closeModal('modal-late-player');
      Util.toast('Added late entry: ' + added.name);
    }

    document.getElementById('btn-confirm-late-player').addEventListener('click', submitLatePlayer);
    latePlayerInp.addEventListener('input', function (e) {
      if (e && e.isComposing) return;
      const cleaned = Blindson.Defaults.stripUnsafeChars(latePlayerInp.value, 'name');
      if (cleaned !== latePlayerInp.value) {
        latePlayerInp.value = cleaned;
      }
      Util.clearNumericError(latePlayerInp);
    });
    latePlayerInp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitLatePlayer();
      }
    });

    // Undo
    document.getElementById('btn-undo-action').addEventListener('click', function () {
      const undone = Store.undoLastAction();
      if (undone) {
        Util.toast('Undid: ' + undone);
      }
    });

    // The clock doesn't tick while paused, but each paused minute moves the planned
    // end a minute later: keep its wall-clock time current.
    setInterval(function () {
      const gameView = document.getElementById('view-game');
      if (Store.state.status !== 'paused' || !gameView || !gameView.classList.contains('active')) {
        return;
      }
      renderPlannedEnd();
    }, 1000);

    // Coming back to a tab that was hidden while the clock ran: explain, once, that
    // sounds can be late in background tabs (the clock itself stays exact)
    let hiddenWhileRunning = false;
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') {
        hiddenWhileRunning = Store.state.status === 'running';
        return;
      }
      if (hiddenWhileRunning && Store.state.status === 'running') {
        showTipOnce(
          'background_tab',
          'Tip: keep this tab visible during play. Browsers slow down background tabs, ' +
            'so level-change sounds can be up to a minute late (the clock itself stays exact).'
        );
      }
      hiddenWhileRunning = false;
    });

    // First time each problem appears, say so (the top bar badge stays while it lasts)
    let toldSaveFailed = false;
    let toldWakeProblem = false;
    Store.subscribe(function (_state, reason) {
      if (reason === 'save_status') {
        if (Store.saveFailed && !toldSaveFailed) {
          toldSaveFailed = true;
          Util.toast(
            '⚠ This browser is not saving the game (storage full or blocked). ' +
              'It keeps running, but a reload would lose it.',
            10000
          );
        }
        renderStatusWarnings();
      } else if (reason === 'wake_lock_status') {
        const problem = Timer.getScreenAwakeProblem();
        if (problem && !toldWakeProblem) {
          toldWakeProblem = true;
          Util.toast('🔅 ' + WAKE_PROBLEM_TEXT[problem], 10000);
        }
        renderStatusWarnings();
      }
    });

    // Subscribe to state ticks & changes
    Store.subscribe(function (_state, reason) {
      const gameView = document.getElementById('view-game');
      if (!gameView || !gameView.classList.contains('active')) return;
      renderClockDisplay();
      if (reason !== 'tick') {
        renderTournamentPanel();
        const schedModal = document.getElementById('modal-schedule');
        // The editor redraws itself after its own edits (keeps focus while typing)
        if (reason !== 'schedule_edit' && schedModal && !schedModal.classList.contains('hidden')) {
          refreshLiveSchedule();
        }
      }
    });
  }

  function renderFullGame() {
    renderClockDisplay();
    renderTournamentPanel();
  }

  Blindson.UIGame = {
    init: initGameUI,
    render: renderFullGame,
    enterFullscreen: enterFullscreen,
    exitFullscreen: exitFullscreen,
    toggleFullscreen: toggleFullscreen,
    isFullscreen: function () {
      return isClockFullscreen;
    },
  };
})(window);
