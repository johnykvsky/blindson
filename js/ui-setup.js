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
    const digits = Number.isInteger(val) ? 0 : 2;
    return val.toLocaleString(undefined, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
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

  function toast(message, durationMs) {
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
    }, durationMs > 0 ? durationMs : 3200);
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
    // Integer digits only. Pasted digit groups like "10,000", "1.000" or "10 000" are
    // thousands separators; a decimal like "550.75" keeps its integer part "550".
    let clean;
    if (/^\s*\d{1,3}(?:([.,\u00A0\u202F ])\d{3})(?:\1\d{3})*\s*$/.test(str)) {
      // Valid number, just reformatted: no error sign
      return { clean: str.replace(/[^0-9]/g, ''), hadInvalid: false, reformatted: true };
    } else if (/^\s*\d+[.,]\d+\s*$/.test(str)) {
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
      if (res.reformatted) {
        inputEl.value = res.clean;
        clearNumericError(inputEl);
      } else if (res.hadInvalid) {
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
    // Rows up to this index (played and current, during a game) are read-only, and
    // nothing can be moved above them
    const lockedThrough = typeof opts.lockedThrough === 'number' ? opts.lockedThrough : -1;

    table.classList.toggle('hide-ante', !anteEnabled);
    tbody.innerHTML = '';

    // The owner may replace the timeline (and its row objects) after any change, e.g.
    // by normalizing it, while these rows stay on screen. Handlers therefore always
    // find their row by id in the live timeline instead of keeping the object they
    // were rendered from; otherwise later edits would land on discarded copies.
    function liveTimeline() {
      return opts.getTimeline ? opts.getTimeline() : timeline;
    }

    // Find last level index so only last level gets the "No limit" checkbox
    let lastLevelIdx = -1;
    for (let i = 0; i < timeline.length; i++) {
      if (timeline[i].type === 'level') lastLevelIdx = i;
    }

    timeline.forEach(function (item, idx) {
      const itemId = item.id;
      function liveIndex() {
        const tl = liveTimeline();
        for (let i = 0; i < tl.length; i++) {
          if (tl[i].id === itemId) return i;
        }
        return -1;
      }
      const tr = document.createElement('tr');
      tr.setAttribute('data-row-id', itemId);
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
          '<input type="text" class="input input-sm break-label-input" data-field="label" maxlength="' +
          Defaults.TEXT_LIMITS.breakLabel +
          '" value="' +
          escapeHtml(item.label) +
          '" placeholder="Break label" />' +
          '<input type="text" class="input input-sm break-note-input" data-field="note" maxlength="' +
          Defaults.TEXT_LIMITS.breakNote +
          '" value="' +
          escapeHtml(item.note || '') +
          '" placeholder="Optional break text" />' +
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

      if (idx <= lockedThrough) {
        tr.classList.add('locked-row');
        if (idx < lockedThrough) tr.classList.add('completed-live-row');
        tr.querySelectorAll('input').forEach(function (inp) {
          inp.disabled = true;
        });
        tr.querySelectorAll('button[data-act]').forEach(function (btn) {
          // A break can still be inserted right after the current level
          if (btn.getAttribute('data-act') === 'insert-break' && idx === lockedThrough) return;
          btn.disabled = true;
        });
      } else if (lockedThrough >= 0 && idx === lockedThrough + 1) {
        const upBtn = tr.querySelector('button[data-act="up"]');
        if (upBtn) upBtn.disabled = true;
      }

      // Bind inputs
      tr.querySelectorAll('input').forEach(function (inp) {
        const field = inp.getAttribute('data-field');
        if (field === 'sb' || field === 'bb' || field === 'ante' || field === 'durationMin') {
          attachNumericGuard(inp);
        } else if (field === 'label' || field === 'note') {
          inp.addEventListener('input', function (e) {
            if (e && e.isComposing) return;
            const cleaned = Defaults.stripUnsafeChars(inp.value, 'text');
            if (cleaned !== inp.value) {
              inp.value = cleaned;
            }
          });
        }
        inp.addEventListener('change', function () {
          const pos = liveIndex();
          if (pos === -1) return;
          const cur = liveTimeline()[pos];
          if (field === 'unlimited') {
            cur.unlimited = inp.checked;
            if (!cur.unlimited && (!cur.durationMin || cur.durationMin < 1)) {
              cur.durationMin = 15;
            }
            if (opts.onChange) opts.onChange(true);
            return;
          }
          if (field === 'label') {
            const cleanLabel = Defaults.sanitizeText(inp.value, Defaults.TEXT_LIMITS.breakLabel, 'text');
            cur.label = cleanLabel || 'Break ' + (cur.breakNumber || 1);
            inp.value = cur.label;
          } else if (field === 'note') {
            cur.note = Defaults.sanitizeText(inp.value, Defaults.TEXT_LIMITS.breakNote, 'text');
            inp.value = cur.note;
          } else {
            const minVal = field === 'durationMin' ? 1 : 0;
            const parsed = parseInt(inp.value, 10);
            cur[field] = Math.max(minVal, isFinite(parsed) ? parsed : minVal);
            inp.value = String(cur[field]);
          }
          if (opts.onChange) opts.onChange(false);
        });
      });

      // Bind row action buttons
      tr.querySelectorAll('button[data-act]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const act = btn.getAttribute('data-act');
          const tl = liveTimeline();
          const pos = liveIndex();
          if (pos === -1) return;
          if (act === 'up' && pos > 0) {
            const tmp = tl[pos - 1];
            tl[pos - 1] = tl[pos];
            tl[pos] = tmp;
            if (opts.onChange) opts.onChange(true);
          } else if (act === 'down' && pos < tl.length - 1) {
            const tmp = tl[pos + 1];
            tl[pos + 1] = tl[pos];
            tl[pos] = tmp;
            if (opts.onChange) opts.onChange(true);
          } else if (act === 'del') {
            tl.splice(pos, 1);
            if (opts.onChange) opts.onChange(true);
          } else if (act === 'insert-break') {
            const existingBreaks = tl.filter(function (x) {
              return x.type === 'break';
            });
            const usedNotes = existingBreaks.map(function (b) {
              return b.note || '';
            });
            tl.splice(pos + 1, 0, {
              id: Defaults.uid('brk'),
              type: 'break',
              label: 'Break ' + (existingBreaks.length + 1),
              durationMin: 10,
              note: Defaults.getRandomBreakNote(usedNotes),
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
  let rebuyStackSyncedWithStart = true;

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
    renderTimelineIssues();
  }

  // Highlight rows that make the schedule unplayable and list the problems
  function renderTimelineIssues() {
    const issues = Blindson.State.validateTimeline(Store.state.config.timeline);
    const listEl = document.getElementById('setup-timeline-issues');
    if (listEl) {
      listEl.innerHTML = '';
      issues.forEach(function (issue) {
        const li = document.createElement('li');
        li.textContent = '⚠ ' + issue.message;
        listEl.appendChild(li);
      });
      listEl.classList.toggle('hidden', issues.length === 0);
    }
    const badRows = {};
    issues.forEach(function (issue) {
      badRows[issue.index] = true;
    });
    const tbody = document.getElementById('setup-schedule-body');
    if (tbody) {
      Array.prototype.forEach.call(tbody.rows, function (tr, idx) {
        tr.classList.toggle('row-invalid', !!badRows[idx]);
      });
    }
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

  function renderSetupDealerControls() {
    const row = document.getElementById('setup-dealer-row');
    const dealerSel = document.getElementById('select-setup-dealer');
    const seatSel = document.getElementById('select-setup-dealer-seat');
    if (!row || !dealerSel || !seatSel) return;

    const players = Store.state.players || [];
    const cfg = Store.state.config;
    const maxSeats = Store.getTableSeatCount(false);
    row.classList.toggle('hidden', players.length === 0);

    dealerSel.innerHTML = '<option value="">— None (shuffle all) —</option>';
    players.forEach(function (p) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      dealerSel.appendChild(opt);
    });

    const seatLabel = document.getElementById('lbl-setup-dealer-seat');
    if (seatLabel) seatLabel.textContent = 'Seat (1–' + maxSeats + ')';
    seatSel.innerHTML = '';
    for (let s = 1; s <= maxSeats; s++) {
      const opt = document.createElement('option');
      opt.value = String(s);
      opt.textContent = 'Seat ' + s;
      seatSel.appendChild(opt);
    }

    const hasDealer =
      !!cfg.dealerPlayerId &&
      players.some(function (p) {
        return p.id === cfg.dealerPlayerId;
      });
    dealerSel.value = hasDealer ? cfg.dealerPlayerId : '';
    const clampedSeat =
      cfg.dealerSeat >= 1 && cfg.dealerSeat <= maxSeats ? cfg.dealerSeat : 5;
    seatSel.value = String(clampedSeat);
    seatSel.disabled = !hasDealer;
  }

  function renderSetupPlayers() {
    const list = document.getElementById('setup-player-list');
    const countEl = document.getElementById('setup-player-count');
    const players = Store.state.players;
    const dealerId = Store.state.config.dealerPlayerId;

    if (countEl) countEl.textContent = String(players.length);
    renderSetupDealerControls();
    refreshSetupPayoutPreview();
    if (!list) return;

    list.innerHTML = '';
    if (players.length === 0) {
      list.innerHTML =
        '<li class="muted small" style="padding:8px 4px;">No players added yet. Add friends above before starting (or add late entries mid-game).</li>';
      return;
    }

    players.forEach(function (p) {
      const isDealer = !!dealerId && p.id === dealerId;
      const li = document.createElement('li');
      li.className = 'player-setup-item';
      li.innerHTML =
        '<div><span class="seat-pill">Seat ' +
        (p.seat || '?') +
        '</span><strong>' +
        escapeHtml(p.name) +
        '</strong>' +
        (isDealer ? '<span class="dealer-badge">Dealer</span>' : '') +
        '</div>' +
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

  // ---- Planned prize payouts ----
  let setupRulesEditor = null;

  // The payout in settings, with one concrete rule per paid place
  function getSetupPayout() {
    const cfg = Store.state.config;
    if (!cfg.payout || typeof cfg.payout !== 'object') {
      cfg.payout = Blindson.State.sanitizePayout(null);
    }
    const payout = cfg.payout;
    if (!Array.isArray(payout.rules) || payout.rules.length !== payout.paidPlaces) {
      payout.rules = Blindson.Prizes.createPresetRules(payout.paidPlaces, 'standard');
    }
    return payout;
  }

  // Players x buy-in: what the pool will be without rebuys
  function getEstimatedPool() {
    const cfg = Store.state.config;
    return (Store.state.players || []).length * Math.max(0, Number(cfg.buyIn) || 0);
  }

  function renderPayoutPoolNote() {
    const note = document.getElementById('setup-payout-pool-note');
    if (!note) return;
    const count = (Store.state.players || []).length;
    const pool = getEstimatedPool();
    note.textContent =
      pool > 0
        ? 'Estimated pool: ' +
          formatMoney(pool) +
          ' (' + count + (count === 1 ? ' player' : ' players') + ' × ' +
          formatMoney(Store.state.config.buyIn) + ', before rebuys)'
        : 'Shares of the prize pool; amounts appear once players and buy-in are set';
  }

  function renderPayoutWarning() {
    const el = document.getElementById('setup-payout-warning');
    if (!el) return;
    const msgs = Blindson.Prizes.planWarnings(
      getSetupPayout(),
      (Store.state.players || []).length,
      getEstimatedPool()
    );
    el.textContent = msgs.length ? '⚠ ' + msgs.join(' ') : '';
    el.classList.toggle('hidden', msgs.length === 0);
  }

  function renderSetupPayout() {
    const list = document.getElementById('setup-rules-list');
    if (!list || !Blindson.UIFinish) return;
    const payout = getSetupPayout();
    document.getElementById('input-setup-paid-places').value = String(payout.paidPlaces);
    document.getElementById('select-setup-rounding').value = String(payout.roundingStep);
    if (!setupRulesEditor) {
      setupRulesEditor = Blindson.UIFinish.createRulesEditor({
        listEl: list,
        statusEl: document.getElementById('setup-rules-status'),
        getRules: function () { return getSetupPayout().rules; },
        getPool: getEstimatedPool,
        getRoundingStep: function () { return getSetupPayout().roundingStep; },
        onChange: renderPayoutWarning,
      });
    }
    renderPayoutPoolNote();
    setupRulesEditor.render();
    renderPayoutWarning();
  }

  // Players or buy-in changed: only the amounts move
  function refreshSetupPayoutPreview() {
    if (!setupRulesEditor) return;
    renderPayoutPoolNote();
    setupRulesEditor.refresh();
    renderPayoutWarning();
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
    const toggleGroup = document.getElementById('schedule-toggle-group');
    if (toggleGroup) toggleGroup.classList.toggle('hidden', isQuick);
    document.getElementById('lbl-ante-toggle').classList.toggle('hidden', isQuick);
    document.getElementById('lbl-bounty-toggle').classList.toggle('hidden', isQuick);

    const showAnte = !isQuick && !!cfg.anteEnabled;
    const showBounty = !isQuick && !!cfg.bountyEnabled;
    document.getElementById('chk-ante-enabled').checked = showAnte;
    document.getElementById('chk-bounty-enabled').checked = showBounty;

    const bountyField = document.getElementById('field-bounty-value');
    if (bountyField) bountyField.classList.toggle('hidden', !showBounty);

    // Tournament fields
    document.getElementById('input-game-name').value = cfg.name || '';
    document.getElementById('input-starting-stack').value = cfg.startingStack;
    document.getElementById('input-rebuy-stack').value = cfg.rebuyStack;
    rebuyStackSyncedWithStart = cfg.rebuyStack === cfg.startingStack;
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
      getTimeline: function () {
        return Store.state.config.timeline;
      },
      onChange: function (rerender) {
        const cfg = Store.state.config;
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
    renderSetupPayout();
  }

  function addPlayersFromInput() {
    const inp = document.getElementById('input-new-player');
    const raw = Defaults.stripUnsafeChars(inp.value || '', 'name_list').trim();
    if (!raw) {
      inp.value = '';
      return;
    }

    const names = raw
      .split(/[,\n;]+/)
      .map(function (s) {
        return Defaults.sanitizeText(s, Defaults.TEXT_LIMITS.playerName, 'name');
      })
      .filter(Boolean);

    if (names.length === 0) {
      inp.value = '';
      return;
    }

    let addedCount = 0;
    const duplicates = [];
    const seenDupKeys = Object.create(null);

    names.forEach(function (name) {
      if (Store.hasPlayerName(name)) {
        const key = name.toLowerCase();
        if (!seenDupKeys[key]) {
          seenDupKeys[key] = true;
          duplicates.push(name);
        }
        return;
      }
      if (Store.addPlayer(name, false)) {
        addedCount++;
      }
    });

    if (addedCount > 0) {
      inp.value = '';
      clearNumericError(inp);
      renderSetupPlayers();
    }

    if (duplicates.length > 0) {
      if (addedCount === 0) {
        showNumericError(inp, '⚠ Already added');
        toast(
          duplicates.length === 1
            ? 'Player "' + duplicates[0] + '" is already added.'
            : 'Already added: ' + duplicates.join(', ')
        );
        inp.focus();
        if (typeof inp.select === 'function') inp.select();
      } else {
        toast('Skipped duplicate ' + (duplicates.length === 1 ? 'player' : 'players') + ': ' + duplicates.join(', '));
        inp.focus();
      }
      return;
    }

    inp.focus();
  }

  // e.g. "Friday Night!" -> blindson-friday-night.json
  function exportFileName(name) {
    const slug = String(name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    return 'blindson-' + (slug || 'tournament') + '.json';
  }

  // Save the unfinished setup after the current event's handlers have run
  let draftSavePending = false;
  function scheduleSetupDraftSave() {
    if (draftSavePending) return;
    draftSavePending = true;
    setTimeout(function () {
      draftSavePending = false;
      Store.saveSetupDraft();
    }, 0);
  }

  function initSetupUI() {
    const setupView = document.getElementById('view-setup');
    ['input', 'change', 'click'].forEach(function (type) {
      setupView.addEventListener(type, scheduleSetupDraftSave);
    });

    // Mode switcher pills
    function switchMode(mode) {
      if (Store.state.config.mode === mode) return;
      const storeOnlyOnceEdited = Store.switchSetupMode(mode);
      renderSetupView();
      if (storeOnlyOnceEdited) Store.markSetupUntouched();
    }
    document.getElementById('btn-switch-quick').addEventListener('click', function () {
      switchMode('quick');
    });

    document.getElementById('btn-switch-tournament').addEventListener('click', function () {
      switchMode('tournament');
    });

    // Toggles
    document.getElementById('chk-ante-enabled').addEventListener('change', function (e) {
      Store.state.config.anteEnabled = e.target.checked;
      renderSetupView();
    });

    document.getElementById('chk-bounty-enabled').addEventListener('change', function (e) {
      Store.state.config.bountyEnabled = e.target.checked;
      renderSetupView();
    });

    // Add Level
    document.getElementById('btn-add-level').addEventListener('click', function () {
      Store.state.config.timeline = Blindson.State.appendLevel(Store.state.config.timeline);
      renderSetupView();
    });

    // Planned prize payouts
    const paidPlacesInp = document.getElementById('input-setup-paid-places');
    attachNumericGuard(paidPlacesInp);
    paidPlacesInp.addEventListener('change', function () {
      const payout = getSetupPayout();
      const maxPlaces = Blindson.State.MAX_PAID_PLACES;
      const next = Math.min(maxPlaces, Math.max(1, parseInt(paidPlacesInp.value, 10) || 1));
      if (next !== payout.paidPlaces) {
        payout.paidPlaces = next;
        payout.rules = Blindson.Prizes.createPresetRules(next, 'standard');
      }
      renderSetupPayout();
    });
    document.getElementById('select-setup-rounding').addEventListener('change', function (e) {
      getSetupPayout().roundingStep = Number(e.target.value) || 0;
      renderSetupPayout();
    });
    document.querySelectorAll('[data-setup-split-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const payout = getSetupPayout();
        payout.rules = Blindson.Prizes.createPresetRules(
          payout.paidPlaces,
          btn.getAttribute('data-setup-split-preset')
        );
        renderSetupPayout();
      });
    });

    // Fill every level with the same time
    const fillInp = document.getElementById('input-fill-duration');
    attachNumericGuard(fillInp);
    function fillAllLevels() {
      const maxDur = Defaults.TEXT_LIMITS.maxDurationMin || 1440;
      const minutes = parseInt(fillInp.value, 10);
      const filled = Blindson.State.fillLevelDurations(Store.state.config.timeline, minutes);
      if (!filled) {
        toast('Enter level time in minutes (1–' + maxDur + ')');
        fillInp.focus();
        return;
      }
      Store.state.config.timeline = filled;
      renderSetupView();
      const count = filled.filter(function (x) { return x.type === 'level'; }).length;
      toast('All ' + count + ' levels set to ' + minutes + ' min');
    }
    document.getElementById('btn-fill-duration').addEventListener('click', fillAllLevels);
    fillInp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        fillAllLevels();
      }
    });

    // Add Break
    document.getElementById('btn-add-break').addEventListener('click', function () {
      const tl = Store.state.config.timeline;
      const existingBreaks = tl.filter(function (x) { return x.type === 'break'; });
      const usedNotes = existingBreaks.map(function (b) { return b.note || ''; });
      // Insert right before the final level, so the schedule never ends on a break
      let lastLevelIdx = -1;
      for (let i = tl.length - 1; i >= 0; i--) {
        if (tl[i].type === 'level') {
          lastLevelIdx = i;
          break;
        }
      }
      if (lastLevelIdx <= 0) {
        toast('Add another level first: a break goes between two levels.');
        return;
      }
      const insertIdx = lastLevelIdx;
      tl.splice(insertIdx, 0, {
        id: Defaults.uid('brk'),
        type: 'break',
        label: 'Break ' + (existingBreaks.length + 1),
        durationMin: 10,
        note: Defaults.getRandomBreakNote(usedNotes),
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
      const name = Defaults.sanitizeText(
        inp ? inp.value : '',
        Defaults.TEXT_LIMITS.tournamentName,
        'text'
      );
      if (!name) {
        toast('Please enter a preset name.');
        if (inp) {
          inp.value = '';
          inp.focus();
        }
        return;
      }
      const saved = Store.saveCustomPreset(name, Store.state.config.timeline);
      if (!saved) {
        toast('⚠ This browser refused to save the preset (storage full or blocked)', 6000);
        return;
      }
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
      presetNameInp.addEventListener('input', function (e) {
        if (e && e.isComposing) return;
        const cleaned = Defaults.stripUnsafeChars(presetNameInp.value, 'text');
        if (cleaned !== presetNameInp.value) {
          presetNameInp.value = cleaned;
        }
      });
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
      if (!Store.deleteCustomPreset(id)) {
        toast('⚠ This browser refused the change (storage blocked)', 6000);
        return;
      }
      sel.value = '';
      renderPresetsDropdown();
      toast('Preset deleted');
    });

    // JSON Export / Import
    document.getElementById('btn-export-json').addEventListener('click', function () {
      const payload = Blindson.State.buildSetupExport(Store.state);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = exportFileName(Store.state.config.name);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast('Exported tournament setup');
    });

    document.getElementById('input-import-json').addEventListener('change', function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const maxBytes = Defaults.TEXT_LIMITS.maxImportBytes || 100 * 1024;
      if (file.size > maxBytes) {
        toast('Import file is too large (max ' + Math.round(maxBytes / 1024) + ' KB)');
        e.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = function () {
        try {
          if (typeof reader.result !== 'string' || reader.result.length > maxBytes) {
            throw new Error('Import file is too large');
          }
          const parsed = JSON.parse(reader.result);
          const validated = Blindson.State.validateImportedSetup(parsed);
          if (!validated.ok) {
            toast(validated.error || 'Invalid tournament file');
            e.target.value = '';
            return;
          }
          Store.applyImportedSetup(validated); // also replaces the stored setup
          renderSetupView();
          toast('Imported tournament (' + validated.players.length + ' players)');
        } catch (err) {
          toast('Invalid tournament file');
        }
        e.target.value = '';
      };
      reader.onerror = function () {
        toast('Could not read file');
        e.target.value = '';
      };
      reader.readAsText(file);
    });

    // Tournament config inputs
    const gameNameInp = document.getElementById('input-game-name');
    gameNameInp.addEventListener('input', function (e) {
      if (e && e.isComposing) return;
      const cleaned = Defaults.stripUnsafeChars(gameNameInp.value, 'text');
      if (cleaned !== gameNameInp.value) {
        gameNameInp.value = cleaned;
      }
      Store.state.config.name = Defaults.sanitizeText(
        cleaned,
        Defaults.TEXT_LIMITS.tournamentName,
        'text'
      );
    });
    gameNameInp.addEventListener('blur', function () {
      Store.state.config.name = Defaults.sanitizeText(
        gameNameInp.value,
        Defaults.TEXT_LIMITS.tournamentName,
        'text'
      );
      gameNameInp.value = Store.state.config.name;
    });

    const startStackInp = document.getElementById('input-starting-stack');
    const rebuyStackInp = document.getElementById('input-rebuy-stack');
    const buyInInp = document.getElementById('input-buyin');
    const rebuyInp = document.getElementById('input-rebuy-cost');
    const bountyInp = document.getElementById('input-bounty-value');

    [startStackInp, rebuyStackInp, buyInInp, rebuyInp, bountyInp].forEach(function (el) {
      attachNumericGuard(el);
    });

    startStackInp.addEventListener('input', function (e) {
      const val = Math.max(0, parseInt(e.target.value, 10) || 0);
      Store.state.config.startingStack = val;
      if (rebuyStackSyncedWithStart) {
        Store.state.config.rebuyStack = val;
        rebuyStackInp.value = String(val);
      }
    });
    rebuyStackInp.addEventListener('input', function (e) {
      const val = Math.max(0, parseInt(e.target.value, 10) || 0);
      Store.state.config.rebuyStack = val;
      rebuyStackSyncedWithStart = val === Store.state.config.startingStack;
    });
    rebuyStackInp.addEventListener('blur', function () {
      rebuyStackInp.value = String(Store.state.config.rebuyStack);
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
      refreshSetupPayoutPreview();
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
    const newPlayerInp = document.getElementById('input-new-player');
    document.getElementById('btn-add-player').addEventListener('click', addPlayersFromInput);
    newPlayerInp.addEventListener('input', function (e) {
      if (e && e.isComposing) return;
      const cleaned = Defaults.stripUnsafeChars(newPlayerInp.value, 'name_list');
      if (cleaned !== newPlayerInp.value) {
        newPlayerInp.value = cleaned;
      }
      clearNumericError(newPlayerInp);
    });
    newPlayerInp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        addPlayersFromInput();
      }
    });

    const setupDealerSel = document.getElementById('select-setup-dealer');
    const setupDealerSeatSel = document.getElementById('select-setup-dealer-seat');
    if (setupDealerSel && setupDealerSeatSel) {
      setupDealerSel.addEventListener('change', function () {
        const seatNum = parseInt(setupDealerSeatSel.value, 10) || 5;
        Store.setDealer(setupDealerSel.value || null, seatNum);
        renderSetupPlayers();
      });
      setupDealerSeatSel.addEventListener('change', function () {
        const seatNum = parseInt(setupDealerSeatSel.value, 10) || 5;
        if (Store.state.config.dealerPlayerId) {
          Store.setDealer(Store.state.config.dealerPlayerId, seatNum);
        } else {
          Store.state.config.dealerSeat = seatNum;
        }
        renderSetupPlayers();
      });
    }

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
