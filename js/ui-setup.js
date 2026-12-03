(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});
  const Store = Blindson.State.Store;
  const Defaults = Blindson.Defaults;

  // ==================== SHARED UI UTILITIES ====================
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(n) {
    const num = Number(n) || 0;
    return num.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }

  function formatMoney(amount) {
    const val = Math.round((Number(amount) || 0) * 100) / 100;
    return Number.isInteger(val) ? val.toLocaleString() : val.toFixed(2);
  }

  function formatClockMs(ms, ceilMode) {
    const safeMs = Math.max(0, Number(ms) || 0);
    const totalSec = ceilMode ? Math.ceil(safeMs / 1000) : Math.floor(safeMs / 1000);
    const hours = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = function (v) {
      return v < 10 ? '0' + v : String(v);
    };
    if (hours > 0) {
      return hours + ':' + pad(mins) + ':' + pad(secs);
    }
    return pad(mins) + ':' + pad(secs);
  }

  function formatDurationHuman(ms) {
    const totalMin = Math.round(Math.max(0, ms) / 60000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h > 0 && m > 0) return h + 'h ' + m + 'm';
    if (h > 0) return h + 'h';
    return m + 'm';
  }

  function formatWallClock(timestampMs) {
    const d = new Date(timestampMs);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return hh + ':' + mm;
  }

  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  function toast(message) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    container.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 260);
    }, 3200);
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('hidden');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  }

  function isAnyModalOpen() {
    return !!document.querySelector('.modal-backdrop:not(.hidden)');
  }

  // ---- Strict Numeric Input Guard with Inline Error Sign ----
  let errorSignEl = null;
  let errorSignOwner = null;
  let errorSignTimer = null;

  function clearNumericError(inputEl) {
    if (inputEl) {
      inputEl.classList.remove('input-invalid');
    }
    if (errorSignEl && (!inputEl || errorSignOwner === inputEl)) {
      errorSignEl.classList.add('hidden');
      errorSignOwner = null;
      if (errorSignTimer) {
        clearTimeout(errorSignTimer);
        errorSignTimer = null;
      }
    }
  }

  function showNumericError(inputEl, message) {
    if (!inputEl) return;
    // Re-trigger shake animation cleanly
    inputEl.classList.remove('input-invalid');
    if (typeof inputEl.offsetWidth === 'number') {
      void inputEl.offsetWidth;
    }
    inputEl.classList.add('input-invalid');

    if (typeof document !== 'undefined' && document.body && document.body.appendChild) {
      if (!errorSignEl) {
        errorSignEl = document.createElement('div');
        errorSignEl.className = 'input-error-sign hidden';
        errorSignEl.setAttribute('role', 'alert');
        document.body.appendChild(errorSignEl);
      }
      errorSignEl.textContent = message || '⚠ Numbers only';
      errorSignEl.classList.remove('hidden', 'below');

      if (typeof inputEl.getBoundingClientRect === 'function') {
        const rect = inputEl.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const showBelow = rect.top < 42;
        errorSignEl.classList.toggle('below', showBelow);
        errorSignEl.style.left = Math.max(70, Math.min((global.innerWidth || 1000) - 70, centerX)) + 'px';
        errorSignEl.style.top = (showBelow ? rect.bottom + 6 : rect.top - 6) + 'px';
      }
      errorSignOwner = inputEl;
    }

    if (errorSignTimer) {
      clearTimeout(errorSignTimer);
    }
    errorSignTimer = setTimeout(function () {
      clearNumericError(inputEl);
    }, 1800);
  }

  function sanitizeNumericString(raw, allowDecimal, allowSlash) {
    const str = String(raw == null ? '' : raw);
    if (allowSlash) {
      let seenSlash = false;
      let out = '';
      for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (ch >= '0' && ch <= '9') {
          out += ch;
        } else if (ch === '/' && !seenSlash) {
          seenSlash = true;
          out += ch;
        }
      }
      return { clean: out, hadInvalid: out !== str };
    }
    if (allowDecimal) {
      let seenDot = false;
      let out = '';
      for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (ch >= '0' && ch <= '9') {
          out += ch;
        } else if (ch === '.' && !seenDot) {
          seenDot = true;
          out += ch;
        }
      }
      return { clean: out, hadInvalid: out !== str };
    }
    // Integer digits only; if pasted as a decimal like "550.75", keep integer part "550"
    let clean;
    if (/^\s*\d+[.,]\d+\s*$/.test(str)) {
      clean = str.trim().split(/[.,]/)[0].replace(/[^0-9]/g, '');
    } else {
      clean = str.replace(/[^0-9]/g, '');
    }
    return { clean: clean, hadInvalid: clean !== str };
  }

  function attachNumericGuard(inputEl, options) {
    if (!inputEl) return;
    const opts = options || {};
    const allowDecimal = !!opts.allowDecimal;
    const allowSlash = !!opts.allowSlash;
    const msg =
      opts.errorMessage ||
      (allowSlash ? '⚠ Numbers and "/" only' : '⚠ Numbers only');

    const allowedControlKeys = [
      'Backspace',
      'Delete',
      'Tab',
      'Escape',
      'Enter',
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
      'Dead',
      'Process',
      'Unidentified',
    ];

    inputEl.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!e.key || allowedControlKeys.indexOf(e.key) !== -1) return;
      if (e.key.length !== 1) return;

      const isDigit = e.key >= '0' && e.key <= '9';
      const isAllowedDot = allowDecimal && e.key === '.' && String(inputEl.value || '').indexOf('.') === -1;
      const isAllowedSlash = allowSlash && e.key === '/' && String(inputEl.value || '').indexOf('/') === -1;

      if (!isDigit && !isAllowedDot && !isAllowedSlash) {
        e.preventDefault();
        showNumericError(inputEl, msg);
      }
    });

    inputEl.addEventListener('input', function () {
      const res = sanitizeNumericString(inputEl.value, allowDecimal, allowSlash);
      if (res.hadInvalid) {
        inputEl.value = res.clean;
        showNumericError(inputEl, msg);
      } else {
        clearNumericError(inputEl);
      }
    });

    inputEl.addEventListener('blur', function () {
      clearNumericError(inputEl);
    });
  }

  Blindson.Util = {
    escapeHtml: escapeHtml,
    formatNumber: formatNumber,
    formatMoney: formatMoney,
    formatClockMs: formatClockMs,
    formatDurationHuman: formatDurationHuman,
    formatWallClock: formatWallClock,
    ordinal: ordinal,
    toast: toast,
    openModal: openModal,
    closeModal: closeModal,
    isAnyModalOpen: isAnyModalOpen,
    attachNumericGuard: attachNumericGuard,
    showNumericError: showNumericError,
    clearNumericError: clearNumericError,
  };

  // ==================== REUSABLE SCHEDULE TABLE EDITOR ====================
  function renderScheduleTable(tbody, table, timeline, options) {
    const opts = options || {};
    const anteEnabled = !!opts.anteEnabled;
    const highlightIndex = typeof opts.currentIndex === 'number' ? opts.currentIndex : -1;

    table.classList.toggle('hide-ante', !anteEnabled);
    tbody.innerHTML = '';

    // Find last level index so only last level gets the "No limit" checkbox
    let lastLevelIdx = -1;
    for (let i = 0; i < timeline.length; i++) {
      if (timeline[i].type === 'level') lastLevelIdx = i;
    }

    timeline.forEach(function (item, idx) {
      const tr = document.createElement('tr');
      if (item.type === 'break') tr.classList.add('break-row');
      if (idx === highlightIndex) tr.classList.add('current-live-row');

      if (item.type === 'level') {
        const isLastLevel = idx === lastLevelIdx;
        tr.classList.add('level-row');
        if (isLastLevel) tr.classList.add('has-unlimited-toggle');
        tr.innerHTML =
          '<td class="cell-badge"><span class="badge">L' +
          item.levelNumber +
          '</span></td>' +
          '<td class="cell-sb" data-label="Small Blind"><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="input input-sm input-num" data-field="sb" value="' +
          item.sb +
          '" /></td>' +
          '<td class="cell-bb" data-label="Big Blind"><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="input input-sm input-num" data-field="bb" value="' +
          item.bb +
          '" /></td>' +
          '<td class="col-ante cell-ante" data-label="Ante"><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="input input-sm input-num" data-field="ante" value="' +
          item.ante +
          '" /></td>' +
          '<td class="cell-duration" data-label="Duration (min)"><div class="duration-cell">' +
          '<input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="input input-sm input-num" data-field="durationMin" value="' +
          (item.unlimited ? '' : item.durationMin) +
          '" placeholder="∞" ' +
          (item.unlimited ? 'disabled' : '') +
          ' />' +
          (isLastLevel
            ? '<label class="checkbox-label unlimited-toggle" title="Final level runs without time limit (overtime)"><input type="checkbox" data-field="unlimited" ' +
              (item.unlimited ? 'checked' : '') +
              ' /> No limit</label>'
            : '') +
          '</div></td>' +
          '<td class="cell-actions"><div class="row-actions">' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="insert-break" title="Insert break after Level ' +
          item.levelNumber +
          '">☕+Break</button>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="up" ' +
          (idx === 0 ? 'disabled' : '') +
          ' title="Move up">↑</button>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="down" ' +
          (idx === timeline.length - 1 ? 'disabled' : '') +
          ' title="Move down">↓</button>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="del" ' +
          (timeline.filter(function (x) { return x.type === 'level'; }).length <= 1 ? 'disabled' : '') +
          ' title="Delete">✕</button>' +
          '</div></td>';
      } else {
        tr.innerHTML =
          '<td class="cell-badge"><span class="badge badge-break">BREAK</span></td>' +
          '<td class="cell-break-info" data-label="Break Details" colspan="' +
          (anteEnabled ? 3 : 2) +
          '"><div class="break-inputs-wrap">' +
          '<input type="text" class="input input-sm break-label-input" data-field="label" value="' +
          escapeHtml(item.label) +
          '" placeholder="Break label" />' +
          '<input type="text" class="input input-sm break-note-input" data-field="note" value="' +
          escapeHtml(item.note || '') +
          '" placeholder="Optional note (e.g. Color up 5s)" />' +
          '</div></td>' +
          '<td class="cell-duration" data-label="Duration (min)"><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="input input-sm input-num" data-field="durationMin" value="' +
          item.durationMin +
          '" /></td>' +
          '<td class="cell-actions"><div class="row-actions">' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="up" ' +
          (idx === 0 ? 'disabled' : '') +
          ' title="Move up">↑</button>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="down" ' +
          (idx === timeline.length - 1 ? 'disabled' : '') +
          ' title="Move down">↓</button>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="del" title="Delete break">✕</button>' +
          '</div></td>';
      }

      // Bind inputs
      tr.querySelectorAll('input').forEach(function (inp) {
        const field = inp.getAttribute('data-field');
        if (field === 'sb' || field === 'bb' || field === 'ante' || field === 'durationMin') {
          attachNumericGuard(inp);
        }
        inp.addEventListener('change', function () {
          if (field === 'unlimited') {
            item.unlimited = inp.checked;
            if (!item.unlimited && (!item.durationMin || item.durationMin < 1)) {
              item.durationMin = 15;
            }
            if (opts.onChange) opts.onChange(true);
            return;
          }
          if (field === 'label' || field === 'note') {
            item[field] = inp.value;
          } else {
            const minVal = field === 'durationMin' ? 1 : 0;
            const parsed = parseInt(inp.value, 10);
            item[field] = Math.max(minVal, isFinite(parsed) ? parsed : minVal);
            inp.value = String(item[field]);
          }
          if (opts.onChange) opts.onChange(false);
        });
      });

      // Bind row action buttons
      tr.querySelectorAll('button[data-act]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const act = btn.getAttribute('data-act');
          if (act === 'up' && idx > 0) {
            const tmp = timeline[idx - 1];
            timeline[idx - 1] = timeline[idx];
            timeline[idx] = tmp;
            if (opts.onChange) opts.onChange(true);
          } else if (act === 'down' && idx < timeline.length - 1) {
            const tmp = timeline[idx + 1];
            timeline[idx + 1] = timeline[idx];
            timeline[idx] = tmp;
            if (opts.onChange) opts.onChange(true);
          } else if (act === 'del') {
            timeline.splice(idx, 1);
            if (opts.onChange) opts.onChange(true);
          } else if (act === 'insert-break') {
            const breakCount = timeline.filter(function (x) {
              return x.type === 'break';
            }).length;
            timeline.splice(idx + 1, 0, {
              id: Defaults.uid('brk'),
              type: 'break',
              label: 'Break ' + (breakCount + 1),
              durationMin: 10,
              note: '',
            });
            if (opts.onChange) opts.onChange(true);
          }
        });
      });

      tbody.appendChild(tr);
    });
  }

  // ==================== SETUP VIEW CONTROLLER ====================
  let rebuySyncedWithBuyIn = true;

  function renderTimelineSummary() {
    const tl = Store.state.config.timeline;
    const levels = tl.filter(function (i) { return i.type === 'level'; });
    const breaks = tl.filter(function (i) { return i.type === 'break'; });
    const hasUnlimited = levels.some(function (l) { return l.unlimited; });
    const plannedMs = Store.getTotalPlannedMs(tl);

    const summaryEl = document.getElementById('setup-timeline-summary');
    if (!summaryEl) return;

    const parts = [
      levels.length + ' levels' + (hasUnlimited ? ' (final unlimited)' : ''),
      breaks.length + (breaks.length === 1 ? ' break' : ' breaks'),
      (hasUnlimited ? 'Until final level: ' : 'Total planned: ') + formatDurationHuman(plannedMs),
    ];
    summaryEl.textContent = parts.join(' • ');
  }

  function renderPresetsDropdown() {
    const sel = document.getElementById('select-preset');
    const delBtn = document.getElementById('btn-delete-preset');
    if (!sel) return;

    const prevVal = sel.value;
    const presets = Store.getAllPresets();
    sel.innerHTML = '<option value="">— Presets —</option>';
    presets.forEach(function (p) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = (p.builtIn ? '' : '★ ') + p.name;
      sel.appendChild(opt);
    });
    if (prevVal && presets.some(function (p) { return p.id === prevVal; })) {
      sel.value = prevVal;
    }
    const chosen = presets.find(function (p) { return p.id === sel.value; });
    if (delBtn) delBtn.classList.toggle('hidden', !chosen || chosen.builtIn);
  }

  function renderSetupPlayers() {
    const list = document.getElementById('setup-player-list');
    const countEl = document.getElementById('setup-player-count');
    const players = Store.state.players;

    if (countEl) countEl.textContent = String(players.length);
    if (!list) return;

    list.innerHTML = '';
    if (players.length === 0) {
      list.innerHTML =
        '<li class="muted small" style="padding:8px 4px;">No players added yet. Add friends above before starting (or add late entries mid-game).</li>';
      return;
    }

    players.forEach(function (p) {
      const li = document.createElement('li');
      li.className = 'player-setup-item';
      li.innerHTML =
        '<div><span class="seat-pill">Seat ' +
        (p.seat || '?') +
        '</span><strong>' +
        escapeHtml(p.name) +
        '</strong></div>' +
        '<button type="button" class="btn btn-ghost btn-xs" title="Remove player">✕</button>';
      li.querySelector('button').addEventListener('click', function () {
        Store.removePlayerSetup(p.id);
        renderSetupPlayers();
      });
      list.appendChild(li);
    });
  }

  function renderProgressiveRebuyHint() {
    const cfg = Store.state.config;
    const hintEl = document.getElementById('progressive-rebuy-hint');
    if (!hintEl) return;
    if (!cfg.progressiveRebuy) {
      hintEl.classList.add('hidden');
      hintEl.textContent = '';
      return;
    }
    const base = Math.max(0, Number(cfg.rebuyCost) || 0);
    if (base > 0) {
      hintEl.textContent =
        '1st: ' +
        formatMoney(base) +
        ' • 2nd: ' +
        formatMoney(base * 2) +
        ' • 3rd: ' +
        formatMoney(base * 3) +
        ' • 4th: ' +
        formatMoney(base * 4) +
        '…';
    } else {
      hintEl.textContent = 'Each rebuy adds the base rebuy cost (1×, 2×, 3×, 4×…).';
    }
    hintEl.classList.remove('hidden');
  }

  function renderSetupView() {
    const cfg = Store.state.config;
    const isQuick = cfg.mode === 'quick';

    document.getElementById('setup-heading').textContent = isQuick
      ? 'Quick Blinds Setup'
      : 'Tournament Setup';
    document.getElementById('btn-switch-quick').classList.toggle('active', isQuick);
    document.getElementById('btn-switch-tournament').classList.toggle('active', !isQuick);

    document.getElementById('setup-layout').classList.toggle('quick-mode', isQuick);
    document.getElementById('setup-tournament-col').classList.toggle('hidden', isQuick);
    document.getElementById('lbl-ante-toggle').classList.toggle('hidden', isQuick);

    const showAnte = !isQuick && !!cfg.anteEnabled;
    document.getElementById('chk-ante-enabled').checked = showAnte;
    document.getElementById('chk-warn-blinds').checked = !!cfg.warnBeforeBlindsUp;

    // Tournament fields
    document.getElementById('input-game-name').value = cfg.name || '';
    document.getElementById('input-starting-stack').value = cfg.startingStack;
    document.getElementById('input-buyin').value = cfg.buyIn;
    document.getElementById('input-rebuy-cost').value = cfg.rebuyCost;
    document.getElementById('input-bounty-value').value = cfg.bountyValue;
    rebuySyncedWithBuyIn = cfg.rebuyCost === cfg.buyIn;
    const progRebuyChk = document.getElementById('chk-progressive-rebuy');
    if (progRebuyChk) progRebuyChk.checked = !!cfg.progressiveRebuy;
    renderProgressiveRebuyHint();

    renderPresetsDropdown();

    const tbody = document.getElementById('setup-schedule-body');
    const table = document.getElementById('setup-schedule-table');
    renderScheduleTable(tbody, table, cfg.timeline, {
      anteEnabled: showAnte,
      onChange: function (rerender) {
        cfg.timeline = Blindson.State.normalizeTimeline(cfg.timeline);
        if (rerender) {
          renderSetupView();
        } else {
          renderTimelineSummary();
        }
      },
    });

    renderTimelineSummary();
    renderSetupPlayers();
  }

  function addPlayersFromInput() {
    const inp = document.getElementById('input-new-player');
    const raw = (inp.value || '').trim();
    if (!raw) return;

    const names = raw
      .split(/[,\n;]+/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);

    names.forEach(function (name) {
      Store.addPlayer(name, false);
    });
    inp.value = '';
    inp.focus();
    renderSetupPlayers();
  }

  function initSetupUI() {
    // Mode switcher pills
    document.getElementById('btn-switch-quick').addEventListener('click', function () {
      Store.state.config.mode = 'quick';
      Store.state.config.anteEnabled = false;
      renderSetupView();
    });

    document.getElementById('btn-switch-tournament').addEventListener('click', function () {
      Store.state.config.mode = 'tournament';
      renderSetupView();
    });

    // Toggles
    document.getElementById('chk-ante-enabled').addEventListener('change', function (e) {
      Store.state.config.anteEnabled = e.target.checked;
      renderSetupView();
    });

    document.getElementById('chk-warn-blinds').addEventListener('change', function (e) {
      Store.state.config.warnBeforeBlindsUp = e.target.checked;
    });

    // Add Level
    document.getElementById('btn-add-level').addEventListener('click', function () {
      const tl = Store.state.config.timeline;
      let lastLevel = null;
      for (let i = tl.length - 1; i >= 0; i--) {
        if (tl[i].type === 'level') {
          lastLevel = tl[i];
          break;
        }
      }
      const nextSb = lastLevel ? lastLevel.sb * 2 : 5;
      const nextBb = lastLevel ? lastLevel.bb * 2 : 10;
      const nextAnte = lastLevel && lastLevel.ante > 0 ? lastLevel.ante * 2 : 0;
      const wasUnlimited = lastLevel ? !!lastLevel.unlimited : false;
      if (lastLevel && lastLevel.unlimited) {
        lastLevel.unlimited = false;
        lastLevel.durationMin = 15;
      }
      tl.push({
        id: Defaults.uid('lvl'),
        type: 'level',
        sb: nextSb,
        bb: nextBb,
        ante: nextAnte,
        durationMin: wasUnlimited ? 0 : 15,
        unlimited: wasUnlimited,
      });
      Store.state.config.timeline = Blindson.State.normalizeTimeline(tl);
      renderSetupView();
    });

    // Add Break
    document.getElementById('btn-add-break').addEventListener('click', function () {
      const tl = Store.state.config.timeline;
      const breakCount = tl.filter(function (x) { return x.type === 'break'; }).length;
      // Insert right before the last level if there's more than 1 item, else at end
      const insertIdx = Math.max(0, tl.length - 1);
      tl.splice(insertIdx, 0, {
        id: Defaults.uid('brk'),
        type: 'break',
        label: 'Break ' + (breakCount + 1),
        durationMin: 10,
        note: '',
      });
      Store.state.config.timeline = Blindson.State.normalizeTimeline(tl);
      renderSetupView();
    });

    // Reset Defaults
    document.getElementById('btn-reset-defaults').addEventListener('click', function () {
      Store.state.config.timeline = Blindson.State.normalizeTimeline(Defaults.createDefaultTimeline());
      renderSetupView();
      toast('Restored default 10-level blinds & breaks');
    });

    // Presets
    document.getElementById('select-preset').addEventListener('change', function (e) {
      const id = e.target.value;
      const presets = Store.getAllPresets();
      const preset = presets.find(function (p) { return p.id === id; });
      const delBtn = document.getElementById('btn-delete-preset');
      if (delBtn) delBtn.classList.toggle('hidden', !preset || preset.builtIn);
      if (!preset) return;
      Store.state.config.timeline = Blindson.State.normalizeTimeline(preset.timeline);
      renderSetupView();
      toast('Loaded preset: ' + preset.name);
    });

    function submitSavePreset() {
      const inp = document.getElementById('input-preset-name');
      const name = (inp ? inp.value : '').trim();
      if (!name) {
        toast('Please enter a preset name.');
        if (inp) inp.focus();
        return;
      }
      const saved = Store.saveCustomPreset(name, Store.state.config.timeline);
      closeModal('modal-save-preset');
      renderPresetsDropdown();
      document.getElementById('select-preset').value = saved.id;
      document.getElementById('btn-delete-preset').classList.remove('hidden');
      toast('Saved preset: ' + saved.name);
    }

    document.getElementById('btn-save-preset').addEventListener('click', function () {
      const inp = document.getElementById('input-preset-name');
      if (inp) inp.value = '';
      openModal('modal-save-preset');
      if (inp) {
        setTimeout(function () { inp.focus(); }, 50);
      }
    });

    const confirmSavePresetBtn = document.getElementById('btn-confirm-save-preset');
    if (confirmSavePresetBtn) {
      confirmSavePresetBtn.addEventListener('click', submitSavePreset);
    }
    const presetNameInp = document.getElementById('input-preset-name');
    if (presetNameInp) {
      presetNameInp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitSavePreset();
        }
      });
    }

    document.getElementById('btn-delete-preset').addEventListener('click', function () {
      const sel = document.getElementById('select-preset');
      const id = sel.value;
      if (!id) return;
      Store.deleteCustomPreset(id);
      sel.value = '';
      renderPresetsDropdown();
      toast('Preset deleted');
    });

    // JSON Export / Import
    document.getElementById('btn-export-json').addEventListener('click', function () {
      const payload = {
        name: Store.state.config.name,
        anteEnabled: Store.state.config.anteEnabled,
        timeline: Store.state.config.timeline,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'blindson-structure.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast('Exported blind structure JSON');
    });

    document.getElementById('input-import-json').addEventListener('change', function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const parsed = JSON.parse(reader.result);
          const tl = Array.isArray(parsed) ? parsed : parsed.timeline;
          if (!Array.isArray(tl) || tl.length === 0) {
            throw new Error('No timeline array found');
          }
          Store.state.config.timeline = Blindson.State.normalizeTimeline(tl);
          if (typeof parsed.anteEnabled === 'boolean') {
            Store.state.config.anteEnabled = parsed.anteEnabled;
          }
          renderSetupView();
          toast('Imported blind structure!');
        } catch (err) {
          toast('Invalid JSON structure file');
        }
        e.target.value = '';
      };
      reader.readAsText(file);
    });

    // Tournament config inputs
    document.getElementById('input-game-name').addEventListener('input', function (e) {
      Store.state.config.name = e.target.value;
    });

    const startStackInp = document.getElementById('input-starting-stack');
    const buyInInp = document.getElementById('input-buyin');
    const rebuyInp = document.getElementById('input-rebuy-cost');
    const bountyInp = document.getElementById('input-bounty-value');

    [startStackInp, buyInInp, rebuyInp, bountyInp].forEach(function (el) {
      attachNumericGuard(el);
    });

    startStackInp.addEventListener('input', function (e) {
      Store.state.config.startingStack = Math.max(0, parseInt(e.target.value, 10) || 0);
    });
    startStackInp.addEventListener('blur', function () {
      startStackInp.value = String(Store.state.config.startingStack);
    });

    buyInInp.addEventListener('input', function (e) {
      const val = Math.max(0, parseInt(e.target.value, 10) || 0);
      Store.state.config.buyIn = val;
      if (rebuySyncedWithBuyIn) {
        Store.state.config.rebuyCost = val;
        rebuyInp.value = String(val);
        renderProgressiveRebuyHint();
      }
    });
    buyInInp.addEventListener('blur', function () {
      buyInInp.value = String(Store.state.config.buyIn);
    });

    rebuyInp.addEventListener('input', function (e) {
      const val = Math.max(0, parseInt(e.target.value, 10) || 0);
      Store.state.config.rebuyCost = val;
      rebuySyncedWithBuyIn = val === Store.state.config.buyIn;
      renderProgressiveRebuyHint();
    });
    rebuyInp.addEventListener('blur', function () {
      rebuyInp.value = String(Store.state.config.rebuyCost);
      renderProgressiveRebuyHint();
    });

    const progRebuyChk = document.getElementById('chk-progressive-rebuy');
    if (progRebuyChk) {
      progRebuyChk.addEventListener('change', function (e) {
        Store.state.config.progressiveRebuy = e.target.checked;
        renderProgressiveRebuyHint();
      });
    }

    bountyInp.addEventListener('input', function (e) {
      Store.state.config.bountyValue = Math.max(0, parseInt(e.target.value, 10) || 0);
    });
    bountyInp.addEventListener('blur', function () {
      bountyInp.value = String(Store.state.config.bountyValue);
    });

    // Players
    document.getElementById('btn-add-player').addEventListener('click', addPlayersFromInput);
    document.getElementById('input-new-player').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        addPlayersFromInput();
      }
    });

    document.getElementById('btn-shuffle-seats').addEventListener('click', function () {
      if (Store.state.players.length < 2) {
        toast('Add at least 2 players to shuffle seats');
        return;
      }
      Store.shuffleSeats();
      renderSetupPlayers();
      toast('Random seat draw complete!');
    });
  }

  Blindson.UISetup = {
    init: initSetupUI,
    render: renderSetupView,
    renderScheduleTable: renderScheduleTable,
  };
})(window);
