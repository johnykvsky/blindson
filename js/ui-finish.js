(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});
  const Store = Blindson.State.Store;
  const Prizes = Blindson.Prizes;
  const Util = Blindson.Util;

  let currentStep = 1;
  let numPaidPlaces = 5;
  let winnerIds = [];
  let rules = [];
  let roundingStep = 10;
  let customMainPrizePool = null; // null = use auto-calculated pool; number = manual override
  let lastSettlement = null;

  function getEffectiveMainPrizePool() {
    const stats = Store.getTournamentStats();
    if (customMainPrizePool !== null && isFinite(customMainPrizePool)) {
      return Math.max(0, Math.floor(customMainPrizePool));
    }
    return Math.max(0, Math.round(stats.mainPrizePool));
  }

  function isMainPrizePoolAdjusted() {
    if (customMainPrizePool === null || !isFinite(customMainPrizePool)) return false;
    const stats = Store.getTournamentStats();
    return Math.abs(Math.max(0, customMainPrizePool) - stats.mainPrizePool) >= 0.005;
  }

  function formatRulePreviewHtml(amount, totalPool) {
    const money = Util.formatMoney(amount || 0);
    if (!totalPool || totalPool <= 0) {
      return Util.escapeHtml(money);
    }
    const pct = ((amount || 0) / totalPool) * 100;
    const pctText =
      Math.abs(pct - Math.round(pct)) < 0.05
        ? String(Math.round(pct))
        : pct.toFixed(1);
    return (
      Util.escapeHtml(money) +
      ' <span class="rule-preview-pct muted small">(' +
      pctText +
      '%)</span>'
    );
  }

  function setStep(step) {
    currentStep = step;
    [1, 2, 3].forEach(function (n) {
      document.getElementById('finish-step-' + n).classList.toggle('hidden', n !== step);
      const pill = document.querySelector('.step-pill[data-step="' + n + '"]');
      if (pill) {
        pill.classList.toggle('active', n === step);
        pill.classList.toggle('done', n < step);
      }
    });
  }

  function renderPoolBanners(skipInputId) {
    const cfg = Store.state.config;
    const stats = Store.getTournamentStats();
    const effectivePool = getEffectiveMainPrizePool();
    const adjusted = isMainPrizePoolAdjusted();
    const hasBounty = Blindson.State.getEffectiveBountyValue(cfg) > 0;

    [1, 2].forEach(function (idx) {
      const inp = document.getElementById('input-main-pool-' + idx);
      if (inp && inp.id !== skipInputId) {
        inp.value = String(effectivePool);
      }
      const note = document.getElementById('pool-auto-note-' + idx);
      if (note) {
        note.textContent = '(calculated: ' + Util.formatMoney(stats.mainPrizePool) + ')';
        note.classList.toggle('hidden', !adjusted);
      }
      const resetBtn = document.getElementById('btn-reset-pool-' + idx);
      if (resetBtn) {
        resetBtn.classList.toggle('hidden', !adjusted);
      }
    });

    const metaParts = [];
    if (hasBounty) {
      metaParts.push(
        '<span><strong>Bounties (KOs):</strong> ' +
          Util.formatMoney(stats.bountyPool) +
          ' (' +
          stats.totalBountiesClaimed +
          ')</span>'
      );
    }
    metaParts.push(
      '<span><strong>Total Entries:</strong> ' +
        stats.totalPlayers +
        ' players + ' +
        stats.totalRebuys +
        ' rebuys</span>'
    );
    const metaHtml = metaParts.join('<span>•</span>');

    document.getElementById('finish-pool-meta-1').innerHTML = metaHtml;
    document.getElementById('finish-pool-meta-2').innerHTML = metaHtml;
  }

  function openFinishWizard() {
    const state = Store.state;
    const players = state.players;

    // Pause clock while setting prizes
    if (state.status === 'running') {
      Blindson.Timer.pause();
    }

    const totalPlayers = players.length;
    if (totalPlayers === 0) {
      Util.toast('Add players first to calculate tournament prizes.');
      return false;
    }

    const suggested = Prizes.getSuggestedStandings(players);

    // Default split is 5 paid places; reduce only if fewer players are in the tournament
    numPaidPlaces = Math.min(5, totalPlayers);

    customMainPrizePool = null;

    winnerIds = [];
    for (let i = 0; i < numPaidPlaces; i++) {
      winnerIds.push(suggested[i] ? suggested[i].id : '');
    }

    rules = Prizes.createPresetRules(numPaidPlaces, 'standard');
    roundingStep = 10;

    const paidInput = document.getElementById('input-paid-places');
    paidInput.max = String(totalPlayers);
    paidInput.value = String(numPaidPlaces);
    document.getElementById('select-rounding').value = String(roundingStep);

    renderPoolBanners();
    renderStep1Places();
    setStep(1);
    return true;
  }

  function renderStep1Places() {
    const players = Store.state.players;
    const suggested = Prizes.getSuggestedStandings(players);
    const listEl = document.getElementById('finish-places-list');
    listEl.innerHTML = '';

    // Ensure winnerIds array matches numPaidPlaces
    while (winnerIds.length < numPaidPlaces) {
      const nextUnused = suggested.find(function (p) {
        return winnerIds.indexOf(p.id) === -1;
      });
      winnerIds.push(nextUnused ? nextUnused.id : players[0].id);
    }
    winnerIds = winnerIds.slice(0, numPaidPlaces);

    for (let i = 0; i < numPaidPlaces; i++) {
      const row = document.createElement('div');
      row.className = 'place-assign-row';

      const medal = i === 0 ? '🥇 ' : i === 1 ? '🥈 ' : i === 2 ? '🥉 ' : '';
      const label = document.createElement('strong');
      label.textContent = medal + Util.ordinal(i + 1) + ' Place';

      const select = document.createElement('select');
      select.className = 'input';
      select.setAttribute('data-place-idx', String(i));

      suggested.forEach(function (p) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent =
          p.name +
          (p.status === 'active'
            ? ' (Active)'
            : ' (Eliminated #' + (p.finishRank || '?') + ')');
        if (p.id === winnerIds[i]) opt.selected = true;
        select.appendChild(opt);
      });

      (function (placeIndex) {
        select.addEventListener('change', function () {
          winnerIds[placeIndex] = select.value;
        });
      })(i);

      row.appendChild(label);
      row.appendChild(select);
      listEl.appendChild(row);
    }
  }

  function validateStep1() {
    const seen = {};
    for (let i = 0; i < winnerIds.length; i++) {
      const id = winnerIds[i];
      if (!id) {
        Util.toast('Please select a player for every paid place.');
        return false;
      }
      if (seen[id]) {
        Util.toast('Each player can only be assigned to one paid place.');
        return false;
      }
      seen[id] = true;
    }
    return true;
  }

  function renderStep2Rules() {
    const effectivePool = getEffectiveMainPrizePool();
    const listEl = document.getElementById('finish-rules-list');
    listEl.innerHTML = '';

    if (rules.length !== numPaidPlaces) {
      rules = Prizes.createPresetRules(numPaidPlaces, 'standard');
    }

    const calc = Prizes.calculatePrizeSplit(effectivePool, rules, roundingStep);

    for (let i = 0; i < numPaidPlaces; i++) {
      const rule = rules[i];
      const player = Store.state.players.find(function (p) {
        return p.id === winnerIds[i];
      });
      const row = document.createElement('div');
      row.className = 'rule-row';

      const whoDiv = document.createElement('div');
      whoDiv.innerHTML =
        '<strong>' +
        Util.ordinal(i + 1) +
        '</strong> <span class="muted">(' +
        Util.escapeHtml(player ? player.name : '?') +
        ')</span>';

      const typeSel = document.createElement('select');
      typeSel.className = 'input input-sm';
      const ruleTypes = [
        { val: 'fraction_total', text: 'Fraction of total' },
        { val: 'fraction_rest', text: 'Fraction of rest' },
        { val: 'percent_total', text: '% of total' },
        { val: 'percent_rest', text: '% of rest' },
        { val: 'fixed', text: 'Fixed amount' },
        { val: 'remainder', text: 'Remainder (rest)' },
      ];
      ruleTypes.forEach(function (rt) {
        const opt = document.createElement('option');
        opt.value = rt.val;
        opt.textContent = rt.text;
        if (rt.val === rule.type) opt.selected = true;
        typeSel.appendChild(opt);
      });

      const valInp = document.createElement('input');
      valInp.type = 'text';
      valInp.setAttribute('autocomplete', 'off');
      valInp.className = 'input input-sm';
      valInp.value = rule.type === 'remainder' ? '100% of rest' : rule.value;
      valInp.disabled = rule.type === 'remainder';
      if (rule.type === 'fraction_total') valInp.placeholder = 'e.g. 1/2';
      else if (rule.type === 'fraction_rest') valInp.placeholder = 'e.g. 1/3';
      else if (rule.type === 'percent_total' || rule.type === 'percent_rest') valInp.placeholder = 'e.g. 50';
      else if (rule.type === 'fixed') valInp.placeholder = 'e.g. 50';

      if (rule.type === 'fraction_total' || rule.type === 'fraction_rest') {
        Util.attachNumericGuard(valInp, { allowSlash: true, errorMessage: '⚠ Numbers and "/" only' });
      } else if (rule.type === 'percent_total' || rule.type === 'percent_rest') {
        valInp.setAttribute('inputmode', 'decimal');
        Util.attachNumericGuard(valInp, { allowDecimal: true, errorMessage: '⚠ Numbers only' });
      } else if (rule.type === 'fixed') {
        valInp.setAttribute('inputmode', 'numeric');
        Util.attachNumericGuard(valInp);
      }

      const previewEl = document.createElement('div');
      previewEl.className = 'rule-preview';
      previewEl.innerHTML = formatRulePreviewHtml(calc.amounts[i] || 0, effectivePool);

      (function (idx) {
        typeSel.addEventListener('change', function () {
          const nextType = typeSel.value;
          rules[idx].type = nextType;
          if (nextType === 'fraction_total') rules[idx].value = '1/2';
          else if (nextType === 'fraction_rest') rules[idx].value = '1/3';
          else if (nextType === 'percent_total') rules[idx].value = '30';
          else if (nextType === 'percent_rest') rules[idx].value = '50';
          else if (nextType === 'fixed') rules[idx].value = '50';
          else rules[idx].value = '';
          renderStep2Rules();
        });

        valInp.addEventListener('input', function () {
          rules[idx].value = valInp.value;
          updateStep2PreviewsOnly();
        });
      })(i);

      row.appendChild(whoDiv);
      row.appendChild(typeSel);
      row.appendChild(valInp);
      row.appendChild(previewEl);
      listEl.appendChild(row);
    }

    renderStep2Status(calc);
  }

  function updateStep2PreviewsOnly() {
    const effectivePool = getEffectiveMainPrizePool();
    const calc = Prizes.calculatePrizeSplit(effectivePool, rules, roundingStep);
    const previews = document.querySelectorAll('#finish-rules-list .rule-preview');
    previews.forEach(function (el, idx) {
      el.innerHTML = formatRulePreviewHtml(calc.amounts[idx] || 0, effectivePool);
    });
    renderStep2Status(calc);
  }

  function renderStep2Status(calc) {
    const effectivePool = getEffectiveMainPrizePool();
    const statusEl = document.getElementById('finish-rules-status');

    if (calc.errors.length > 0) {
      statusEl.className = 'split-status err';
      statusEl.textContent = '⚠ ' + calc.errors[0];
      return;
    }

    if (Math.abs(calc.unallocated) < 0.01) {
      statusEl.className = 'split-status ok';
      statusEl.textContent =
        '✓ Fully allocated: ' +
        Util.formatMoney(calc.totalAllocated) +
        ' of ' +
        Util.formatMoney(effectivePool);
    } else if (calc.unallocated > 0) {
      statusEl.className = 'split-status warn';
      statusEl.textContent =
        'Unallocated remainder: ' +
        Util.formatMoney(calc.unallocated) +
        ' (set the last place to "Remainder" to allocate 100%).';
    } else {
      statusEl.className = 'split-status err';
      statusEl.textContent =
        'Over-allocated by ' + Util.formatMoney(Math.abs(calc.unallocated));
    }
  }

  function renderStep3Results() {
    const state = Store.state;
    const cfg = state.config;
    const stats = Store.getTournamentStats();
    const effectivePool = getEffectiveMainPrizePool();
    const calc = Prizes.calculatePrizeSplit(effectivePool, rules, roundingStep);

    if (calc.errors.length > 0) {
      Util.toast(calc.errors[0]);
      return false;
    }

    const hasBounty = Blindson.State.getEffectiveBountyValue(cfg) > 0;
    const settlement = Prizes.buildSettlement(state, winnerIds, calc.amounts);
    lastSettlement = settlement;

    // Podium cards
    const podium = document.getElementById('finish-podium');
    podium.innerHTML = '';
    settlement.rows.slice(0, numPaidPlaces).forEach(function (row) {
      const card = document.createElement('div');
      card.className = 'podium-card place-' + row.place;
      const medal = row.place === 1 ? '🥇' : row.place === 2 ? '🥈' : row.place === 3 ? '🥉' : '🏅';
      card.innerHTML =
        '<div class="podium-medal">' +
        medal +
        ' ' +
        Util.ordinal(row.place) +
        '</div>' +
        '<div class="podium-name">' +
        Util.escapeHtml(row.name) +
        '</div>' +
        '<div class="podium-amount">' +
        Util.formatMoney(row.totalPayout) +
        '</div>' +
        '<div class="muted small">Prize: ' +
        Util.formatMoney(row.prizeWon) +
        (hasBounty
          ? ' + Bounties: ' + Util.formatMoney(row.bountyWonAmount)
          : '') +
        '</div>';
      podium.appendChild(card);
    });

    // Settlement table
    const tbody = document.getElementById('finish-settlement-body');
    const tfoot = document.getElementById('finish-settlement-foot');
    tbody.innerHTML = '';

    document.querySelectorAll('.col-bounty-res').forEach(function (el) {
      el.classList.toggle('hidden', !hasBounty);
    });

    settlement.rows.forEach(function (row) {
      const tr = document.createElement('tr');
      const netClass = row.net > 0 ? 'net-pos' : row.net < 0 ? 'net-neg' : '';
      const netPrefix = row.net > 0 ? '+' : '';
      const bountyDetail =
        row.bountiesKO +
        ' (' +
        Util.formatMoney(row.bountyWonAmount) +
        ')';

      tr.innerHTML =
        '<td class="settle-cell-place"><strong>' +
        Util.ordinal(row.place) +
        '</strong></td>' +
        '<td class="settle-cell-player">' +
        Util.escapeHtml(row.name) +
        '</td>' +
        '<td class="settle-cell-rebuys" data-label="Rebuys">' +
        row.rebuys +
        '</td>' +
        '<td class="settle-cell-prize" data-label="Prize Won">' +
        Util.formatMoney(row.prizeWon) +
        '</td>' +
        '<td class="settle-cell-bounty col-bounty-res ' +
        (!hasBounty ? 'hidden' : '') +
        '" data-label="Bounties">' +
        bountyDetail +
        '</td>' +
        '<td class="settle-cell-payout" data-label="Total Payout"><strong>' +
        Util.formatMoney(row.totalPayout) +
        '</strong></td>' +
        '<td class="settle-cell-invested" data-label="Invested">' +
        Util.formatMoney(row.invested) +
        '</td>' +
        '<td class="settle-cell-net ' +
        netClass +
        '" data-label="Net">' +
        netPrefix +
        Util.formatMoney(row.net) +
        '</td>';

      tbody.appendChild(tr);
    });

    tfoot.innerHTML =
      '<tr>' +
      '<td class="settle-foot-label" colspan="3">Totals</td>' +
      '<td class="settle-foot-prize" data-label="Prizes">' +
      Util.formatMoney(settlement.totals.prizes) +
      '</td>' +
      '<td class="settle-foot-bounty col-bounty-res ' +
      (!hasBounty ? 'hidden' : '') +
      '" data-label="Bounties">' +
      Util.formatMoney(settlement.totals.bounties) +
      '</td>' +
      '<td class="settle-foot-payout" data-label="Total Payout">' +
      Util.formatMoney(settlement.totals.payout) +
      '</td>' +
      '<td class="settle-foot-invested" data-label="Invested">' +
      Util.formatMoney(settlement.totals.invested) +
      '</td>' +
      '<td class="settle-foot-dash">—</td>' +
      '</tr>';

    const diff = Math.round((settlement.totals.invested - settlement.totals.payout) * 100) / 100;
    const noteEl = document.getElementById('finish-reconcile-note');
    const adjustedPrefix = isMainPrizePoolAdjusted()
      ? 'Main Prize Pool manually adjusted to ' +
        Util.formatMoney(effectivePool) +
        ' (calculated: ' +
        Util.formatMoney(stats.mainPrizePool) +
        ') • '
      : '';

    if (Math.abs(diff) < 0.01) {
      noteEl.textContent =
        adjustedPrefix +
        '✓ Pool balanced: ' +
        Util.formatMoney(settlement.totals.invested) +
        ' collected = ' +
        Util.formatMoney(settlement.totals.payout) +
        ' paid out.';
    } else {
      noteEl.textContent =
        adjustedPrefix +
        'Collected: ' +
        Util.formatMoney(settlement.totals.invested) +
        ' • Paid out: ' +
        Util.formatMoney(settlement.totals.payout) +
        ' (difference: ' +
        Util.formatMoney(diff) +
        ').';
    }

    return true;
  }

  function copySummaryToClipboard() {
    if (!lastSettlement) return;
    const cfg = Store.state.config;
    const hasBounty = Blindson.State.getEffectiveBountyValue(cfg) > 0;
    const lines = [
      '🏆 ' + (cfg.name || 'Poker Tournament') + ' — Final Results',
      'Main Prize Pool: ' +
        Util.formatMoney(lastSettlement.totals.prizes) +
        (hasBounty
          ? ' | Bounties: ' + Util.formatMoney(lastSettlement.totals.bounties)
          : ''),
      '',
    ];

    lastSettlement.rows.forEach(function (r) {
      const netStr = (r.net >= 0 ? '+' : '') + Util.formatMoney(r.net);
      lines.push(
        Util.ordinal(r.place) +
          ' ' +
          r.name +
          ' — Payout: ' +
          Util.formatMoney(r.totalPayout) +
          ' (Prize ' +
          Util.formatMoney(r.prizeWon) +
          (hasBounty
            ? ', Bounties ' + Util.formatMoney(r.bountyWonAmount)
            : '') +
          ') | Net: ' +
          netStr
      );
    });

    const text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(function () {
          Util.toast('Summary copied to clipboard!');
        })
        .catch(function () {
          Util.toast('Could not copy automatically.');
        });
    } else {
      Util.toast('Clipboard unavailable in this browser.');
    }
  }

  function openStackHistoryModal() {
    const checkups = Store.getOrderedStackCheckups();
    const emptyEl = document.getElementById('stack-history-empty');
    const wrapEl = document.getElementById('stack-history-table-wrap');
    const thead = document.getElementById('stack-history-head');
    const tbody = document.getElementById('stack-history-body');
    const tfoot = document.getElementById('stack-history-foot');

    if (checkups.length === 0) {
      emptyEl.classList.remove('hidden');
      wrapEl.classList.add('hidden');
      Util.openModal('modal-stack-history');
      return;
    }

    emptyEl.classList.add('hidden');
    wrapEl.classList.remove('hidden');

    const players = Prizes.getSuggestedStandings(Store.state.players || []);
    let headHtml = '<tr><th>Player</th>';
    checkups.forEach(function (c) {
      headHtml += '<th>' + Util.escapeHtml(c.label || 'Break') + '</th>';
    });
    headHtml += '</tr>';
    thead.innerHTML = headHtml;

    const totals = checkups.map(function () {
      return 0;
    });

    tbody.innerHTML = '';
    players.forEach(function (p) {
      const tr = document.createElement('tr');
      let rowHtml =
        '<td><strong>' +
        Util.escapeHtml(p.name) +
        '</strong>' +
        (p.status === 'eliminated'
          ? ' <span class="mini-tag">#' + (p.finishRank || '?') + '</span>'
          : '') +
        '</td>';

      checkups.forEach(function (c, idx) {
        const hasVal = c.stacks && Object.prototype.hasOwnProperty.call(c.stacks, p.id);
        const val = hasVal ? c.stacks[p.id] : null;
        if (val !== null && val !== undefined && isFinite(val)) {
          totals[idx] += val;
          rowHtml += '<td>' + Util.formatNumber(val) + '</td>';
        } else {
          rowHtml += '<td class="muted">—</td>';
        }
      });

      tr.innerHTML = rowHtml;
      tbody.appendChild(tr);
    });

    let footHtml = '<tr><td>Total Chips Recorded</td>';
    totals.forEach(function (sum) {
      footHtml += '<td>' + Util.formatNumber(sum) + '</td>';
    });
    footHtml += '</tr>';
    tfoot.innerHTML = footHtml;

    Util.openModal('modal-stack-history');
  }

  function initFinishUI() {
    document
      .getElementById('btn-show-stack-checkups')
      .addEventListener('click', openStackHistoryModal);

    [1, 2].forEach(function (idx) {
      const poolInput = document.getElementById('input-main-pool-' + idx);
      Util.attachNumericGuard(poolInput);

      poolInput.addEventListener('input', function (e) {
        const digitsOnly = String(e.target.value || '');
        if (digitsOnly === '') {
          customMainPrizePool = 0;
        } else {
          customMainPrizePool = parseInt(digitsOnly, 10) || 0;
        }
        renderPoolBanners(poolInput.id);
        if (currentStep === 2) {
          updateStep2PreviewsOnly();
        }
      });

      poolInput.addEventListener('blur', function () {
        poolInput.value = String(getEffectiveMainPrizePool());
      });

      const resetBtn = document.getElementById('btn-reset-pool-' + idx);
      resetBtn.addEventListener('click', function () {
        customMainPrizePool = null;
        renderPoolBanners();
        if (currentStep === 2) {
          updateStep2PreviewsOnly();
        }
      });
    });

    const paidPlacesInput = document.getElementById('input-paid-places');
    Util.attachNumericGuard(paidPlacesInput);
    paidPlacesInput.addEventListener('change', function (e) {
      const maxP = Math.max(1, Store.state.players.length);
      numPaidPlaces = Math.min(maxP, Math.max(1, parseInt(e.target.value, 10) || 1));
      e.target.value = String(numPaidPlaces);
      rules = Prizes.createPresetRules(numPaidPlaces, 'standard');
      renderStep1Places();
    });
    paidPlacesInput.addEventListener('blur', function () {
      paidPlacesInput.value = String(numPaidPlaces);
    });

    document.getElementById('btn-step1-next').addEventListener('click', function () {
      if (!validateStep1()) return;
      renderStep2Rules();
      setStep(2);
    });

    document.getElementById('btn-step2-back').addEventListener('click', function () {
      setStep(1);
    });

    document.getElementById('select-rounding').addEventListener('change', function (e) {
      roundingStep = Number(e.target.value) || 0;
      renderStep2Rules();
    });

    document.querySelectorAll('[data-split-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const key = btn.getAttribute('data-split-preset');
        rules = Prizes.createPresetRules(numPaidPlaces, key);
        renderStep2Rules();
      });
    });

    document.getElementById('btn-step2-next').addEventListener('click', function () {
      if (renderStep3Results()) {
        setStep(3);
      }
    });

    document.getElementById('btn-step3-back').addEventListener('click', function () {
      setStep(2);
    });

    document.getElementById('btn-copy-summary').addEventListener('click', copySummaryToClipboard);
  }

  Blindson.UIFinish = {
    init: initFinishUI,
    open: openFinishWizard,
  };
})(window);
