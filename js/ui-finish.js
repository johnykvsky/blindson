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

    // Start from the payout planned in settings (fewer places if fewer players)
    const payout = Store.state.config.payout || {};
    numPaidPlaces = Math.min(Math.max(1, payout.paidPlaces || 5), totalPlayers);

    customMainPrizePool = null;

    winnerIds = [];
    for (let i = 0; i < numPaidPlaces; i++) {
      winnerIds.push(suggested[i] ? suggested[i].id : '');
    }

    rules = plannedRulesFor(numPaidPlaces);
    roundingStep = payout.roundingStep === undefined ? 10 : payout.roundingStep;

    const paidInput = document.getElementById('input-paid-places');
    paidInput.max = String(totalPlayers);
    paidInput.value = String(numPaidPlaces);
    const roundingSel = document.getElementById('select-rounding');
    roundingSel.value = String(roundingStep);
    if (roundingSel.value !== String(roundingStep)) {
      roundingStep = 10;
      roundingSel.value = '10';
    }

    renderPoolBanners();
    renderPlanNote(payout, totalPlayers);
    renderStep1Places();
    setStep(1);
    return true;
  }

  // Say why the wizard doesn't use the planned payout as it is
  function renderPlanNote(payout, totalPlayers) {
    const el = document.getElementById('finish-plan-note');
    if (!el) return;
    let text = '';
    const planned = Math.max(1, payout.paidPlaces || 5);
    if (planned > totalPlayers) {
      text =
        'Planned ' + planned + ' paid places, but only ' + totalPlayers +
        (totalPlayers === 1 ? ' player' : ' players') + ': paying ' + numPaidPlaces +
        (numPaidPlaces === 1 ? ' place' : ' places') + ' with the standard split.';
    } else {
      const pool = getEffectiveMainPrizePool();
      const calc = Prizes.calculatePrizeSplit(pool, rules, roundingStep);
      if (calc.errors.length > 0) {
        text =
          'The planned split does not fit this prize pool (' + Util.formatMoney(pool) + '): ' +
          calc.errors[0] + '. Adjust it in the next step or pick a preset.';
      }
    }
    el.textContent = text ? '⚠ ' + text : '';
    el.classList.toggle('hidden', !text);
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

  const RULE_TYPES = [
    { val: 'fraction_total', text: 'Fraction of total' },
    { val: 'fraction_rest', text: 'Fraction of rest' },
    { val: 'percent_total', text: '% of total' },
    { val: 'percent_rest', text: '% of rest' },
    { val: 'fixed', text: 'Fixed amount' },
    { val: 'remainder', text: 'Remainder (rest)' },
  ];

  const RULE_TYPE_DEFAULTS = {
    fraction_total: '1/2',
    fraction_rest: '1/3',
    percent_total: '30',
    percent_rest: '50',
    fixed: '50',
    remainder: '',
  };

  // Used to show percentages when the real pool isn't known yet (setup)
  const NOTIONAL_POOL = 1000;

  /**
   * Prize split rule editor, shared by the Finish wizard and tournament setup.
   *   listEl, statusEl  where the rule rows and the status line go
   *   getRules()        live array of { type, value }, edited in place
   *   getPool()         prize pool to preview; 0 = unknown (show shares only)
   *   getRoundingStep()
   *   getPlaceNote(i)   optional text after "1st", e.g. the winner's name
   *   onChange()        optional, after every edit
   * Returns { render, refresh }: render rebuilds the rows, refresh only the previews.
   */
  function createRulesEditor(opts) {
    function compute() {
      const pool = opts.getPool();
      const known = pool > 0;
      return {
        pool: pool,
        known: known,
        calc: Prizes.calculatePrizeSplit(
          known ? pool : NOTIONAL_POOL,
          opts.getRules(),
          known ? opts.getRoundingStep() : 0
        ),
      };
    }

    function previewHtml(res, idx) {
      const amount = res.calc.amounts[idx] || 0;
      if (res.known) return formatRulePreviewHtml(amount, res.pool);
      const rule = opts.getRules()[idx];
      if (rule && rule.type === 'fixed') {
        return Util.escapeHtml(Util.formatMoney(amount));
      }
      const pct = (amount / NOTIONAL_POOL) * 100;
      const pctText =
        Math.abs(pct - Math.round(pct)) < 0.05 ? String(Math.round(pct)) : pct.toFixed(1);
      return '<span class="rule-preview-pct">' + pctText + '%</span>';
    }

    function renderStatus(res) {
      const statusEl = opts.statusEl;
      const calc = res.calc;
      const places = opts.getRules().length;
      if (calc.errors.length > 0) {
        statusEl.className = 'split-status err';
        statusEl.textContent = '⚠ ' + calc.errors[0];
        return;
      }
      if (Math.abs(calc.unallocated) < 0.01 && res.known && calc.zeroPaidPlaces > 0) {
        statusEl.className = 'split-status warn';
        statusEl.textContent =
          '⚠ ' +
          calc.zeroPaidPlaces +
          (calc.zeroPaidPlaces === 1 ? ' paid place gets' : ' paid places get') +
          ' nothing: the pool is too small for ' +
          places +
          ' places at this rounding. Reduce paid places or rounding.';
      } else if (Math.abs(calc.unallocated) < 0.01) {
        statusEl.className = 'split-status ok';
        statusEl.textContent = res.known
          ? '✓ Fully allocated: ' +
            Util.formatMoney(calc.totalAllocated) +
            ' of ' +
            Util.formatMoney(res.pool)
          : '✓ Splits the whole prize pool';
      } else if (calc.unallocated > 0) {
        statusEl.className = 'split-status warn';
        statusEl.textContent =
          'Unallocated remainder' +
          (res.known ? ': ' + Util.formatMoney(calc.unallocated) : '') +
          ' (set the last place to "Remainder" to allocate 100%).';
      } else {
        statusEl.className = 'split-status err';
        statusEl.textContent = res.known
          ? 'Over-allocated by ' + Util.formatMoney(Math.abs(calc.unallocated))
          : 'Over-allocated: the places add up to more than the prize pool';
      }
    }

    function changed() {
      if (opts.onChange) opts.onChange();
    }

    function refresh() {
      const res = compute();
      opts.listEl.querySelectorAll('.rule-preview').forEach(function (el, idx) {
        el.innerHTML = previewHtml(res, idx);
      });
      renderStatus(res);
    }

    function render() {
      const rules = opts.getRules();
      const listEl = opts.listEl;
      listEl.innerHTML = '';
      const res = compute();

      rules.forEach(function (rule, i) {
        const row = document.createElement('div');
        row.className = 'rule-row';

        const whoDiv = document.createElement('div');
        const note = opts.getPlaceNote ? opts.getPlaceNote(i) : '';
        whoDiv.innerHTML =
          '<strong>' +
          Util.ordinal(i + 1) +
          '</strong>' +
          (note ? ' <span class="muted">(' + Util.escapeHtml(note) + ')</span>' : '');

        const typeSel = document.createElement('select');
        typeSel.className = 'input input-sm';
        typeSel.setAttribute('aria-label', Util.ordinal(i + 1) + ' place split type');
        RULE_TYPES.forEach(function (rt) {
          const opt = document.createElement('option');
          opt.value = rt.val;
          opt.textContent = rt.text;
          if (rt.val === rule.type) opt.selected = true;
          typeSel.appendChild(opt);
        });

        const valInp = document.createElement('input');
        valInp.type = 'text';
        valInp.setAttribute('autocomplete', 'off');
        valInp.setAttribute('aria-label', Util.ordinal(i + 1) + ' place split value');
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
        previewEl.innerHTML = previewHtml(res, i);

        typeSel.addEventListener('change', function () {
          const cur = opts.getRules()[i];
          if (!cur) return;
          cur.type = typeSel.value;
          cur.value = RULE_TYPE_DEFAULTS[cur.type] || '';
          changed();
          render();
        });

        valInp.addEventListener('input', function () {
          const cur = opts.getRules()[i];
          if (!cur) return;
          cur.value = valInp.value;
          changed();
          refresh();
        });

        row.appendChild(whoDiv);
        row.appendChild(typeSel);
        row.appendChild(valInp);
        row.appendChild(previewEl);
        listEl.appendChild(row);
      });

      renderStatus(res);
    }

    return { render: render, refresh: refresh };
  }

  let wizardRulesEditor = null;
  function getWizardRulesEditor() {
    if (!wizardRulesEditor) {
      wizardRulesEditor = createRulesEditor({
        listEl: document.getElementById('finish-rules-list'),
        statusEl: document.getElementById('finish-rules-status'),
        getRules: function () { return rules; },
        getPool: getEffectiveMainPrizePool,
        getRoundingStep: function () { return roundingStep; },
        getPlaceNote: function (i) {
          const player = Store.state.players.find(function (p) {
            return p.id === winnerIds[i];
          });
          return player ? player.name : '?';
        },
      });
    }
    return wizardRulesEditor;
  }

  // The planned split for `count` places (from settings), else the standard split
  function plannedRulesFor(count) {
    const payout = Store.state.config.payout;
    if (payout && Array.isArray(payout.rules) && payout.rules.length === count) {
      return payout.rules.map(function (r) {
        return { type: r.type, value: r.value };
      });
    }
    return Prizes.createPresetRules(count, 'standard');
  }

  function renderStep2Rules() {
    if (rules.length !== numPaidPlaces) {
      rules = plannedRulesFor(numPaidPlaces);
    }
    getWizardRulesEditor().render();
  }

  function updateStep2PreviewsOnly() {
    getWizardRulesEditor().refresh();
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
        Util.formatMoney(getEffectiveMainPrizePool()) +
        (Math.abs(getEffectiveMainPrizePool() - lastSettlement.totals.prizes) >= 0.01
          ? ' (paid out: ' + Util.formatMoney(lastSettlement.totals.prizes) + ')'
          : '') +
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
      rules = plannedRulesFor(numPaidPlaces);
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
        Store.markFinished({
          winnerIds: winnerIds,
          rules: rules,
          roundingStep: roundingStep,
          customMainPrizePool: customMainPrizePool,
        });
      }
    });

    document.getElementById('btn-step3-back').addEventListener('click', function () {
      setStep(2);
    });

    document.getElementById('btn-copy-summary').addEventListener('click', copySummaryToClipboard);
  }

  /**
   * Show the saved results of a finished game (after a reload). Falls back to the
   * normal wizard when the saved prize choices are missing or no longer valid.
   */
  function restoreFinishedResults() {
    const setup = Store.state.prizeSetup;
    const players = Store.state.players;
    if (!setup || players.length === 0) {
      return openFinishWizard();
    }

    numPaidPlaces = Math.min(setup.winnerIds.length, players.length);
    winnerIds = setup.winnerIds.slice(0, numPaidPlaces);
    rules = setup.rules.slice(0, numPaidPlaces).map(function (r) {
      return { type: r.type, value: r.value };
    });
    roundingStep = setup.roundingStep;
    customMainPrizePool = setup.customMainPrizePool;

    const paidInput = document.getElementById('input-paid-places');
    paidInput.max = String(players.length);
    paidInput.value = String(numPaidPlaces);
    const roundingSel = document.getElementById('select-rounding');
    roundingSel.value = String(roundingStep);
    if (roundingSel.value !== String(roundingStep)) {
      roundingStep = 10;
      roundingSel.value = '10';
    }

    renderPoolBanners();
    const planNote = document.getElementById('finish-plan-note');
    if (planNote) planNote.classList.add('hidden');
    renderStep1Places();
    renderStep2Rules();
    if (!renderStep3Results()) {
      setStep(1);
      return true;
    }
    setStep(3);
    return true;
  }

  Blindson.UIFinish = {
    init: initFinishUI,
    open: openFinishWizard,
    restore: restoreFinishedResults,
    createRulesEditor: createRulesEditor,
  };
})(window);
