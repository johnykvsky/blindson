(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});

  /**
   * Parse a fraction string like "1/2", "2/3", "0.5", or "50" into a ratio (0..1)
   * when isPercent is false, or percent (0..100) when isPercent is true.
   */
  function parseFractionValue(raw) {
    const str = String(raw || '').trim();
    if (!str) return NaN;
    if (str.indexOf('/') !== -1) {
      const parts = str.split('/');
      if (parts.length !== 2) return NaN;
      const num = parseFloat(parts[0].trim());
      const den = parseFloat(parts[1].trim());
      if (!isFinite(num) || !isFinite(den) || den <= 0 || num < 0) return NaN;
      return num / den;
    }
    const val = parseFloat(str.replace(',', '.'));
    if (!isFinite(val) || val < 0) return NaN;
    return val;
  }

  function roundToStep(amount, step) {
    if (!step || step <= 0) {
      return Math.round(amount * 100) / 100;
    }
    return Math.round(amount / step) * step;
  }

  /**
   * Default standard payout percentages for N paid places.
   * Anchored on 5 places = [40, 30, 15, 10, 5] and adjusted proportionally
   * for fewer or more paying places. Always sums to 100 and stays non-increasing.
   */
  function getDefaultPercentages(numPlaces) {
    const count = Math.max(1, Math.floor(numPlaces || 1));

    const templates = {
      1: [100],
      2: [60, 40],
      3: [50, 35, 15],
      4: [45, 30, 15, 10],
      5: [40, 30, 15, 10, 5],
      6: [38, 28, 14, 10, 6, 4],
      7: [36, 26, 14, 9, 6, 5, 4],
      8: [35, 25, 13, 9, 6, 5, 4, 3],
      9: [33, 24, 13, 9, 6, 5, 4, 3, 3],
      10: [32, 23, 13, 9, 6, 5, 4, 3, 3, 2],
    };

    if (templates[count]) {
      return templates[count].slice();
    }

    // For >10 places: extend smoothly from the 10-place curve with geometric tail decay
    const weights = templates[10].slice();
    for (let i = weights.length; i < count; i++) {
      weights.push(Math.max(0.2, weights[i - 1] * 0.88));
    }

    const totalWeight = weights.reduce(function (sum, w) {
      return sum + w;
    }, 0);

    // Convert to 1-decimal percentages (in tenths of a percent for exact integer arithmetic)
    const tenths = weights.map(function (w) {
      return Math.max(1, Math.round((w / totalWeight) * 1000));
    });

    // Enforce non-increasing order from top to bottom
    for (let i = 1; i < tenths.length; i++) {
      if (tenths[i] > tenths[i - 1]) {
        tenths[i] = tenths[i - 1];
      }
    }

    // Adjust rounding drift so the sum is exactly 1000 tenths (100.0%)
    let diff = 1000 - tenths.reduce(function (sum, v) {
      return sum + v;
    }, 0);
    if (diff > 0) {
      tenths[0] += diff;
    } else if (diff < 0) {
      let idx = 0;
      while (diff < 0 && idx < tenths.length) {
        const minAllowed = idx < tenths.length - 1 ? tenths[idx + 1] : 1;
        const canSub = Math.max(0, tenths[idx] - minAllowed);
        const step = Math.min(-diff, canSub);
        tenths[idx] -= step;
        diff += step;
        idx++;
      }
      if (diff < 0) {
        tenths[0] = Math.max(1, tenths[0] + diff);
      }
    }

    return tenths.map(function (t) {
      return Math.round(t) / 10;
    });
  }

  /**
   * Build default splitting rules for N paid places.
   * mode: 'standard' | 'sequential' | 'equal'
   */
  function createPresetRules(numPlaces, presetKey) {
    const count = Math.max(1, Math.floor(numPlaces || 1));
    const rules = [];

    if (count === 1) {
      return [{ type: 'remainder', value: '' }];
    }

    if (presetKey === 'sequential') {
      // Example: 1st = 1/2 of total, 2nd = 1/3 of rest, ..., last = remainder
      for (let i = 0; i < count; i++) {
        if (i === 0) {
          rules.push({ type: 'fraction_total', value: '1/2' });
        } else if (i === count - 1) {
          rules.push({ type: 'remainder', value: '' });
        } else {
          rules.push({ type: 'fraction_rest', value: '1/2' });
        }
      }
      return rules;
    }

    if (presetKey === 'equal') {
      for (let i = 0; i < count; i++) {
        if (i === count - 1) {
          rules.push({ type: 'remainder', value: '' });
        } else {
          rules.push({ type: 'fraction_total', value: '1/' + count });
        }
      }
      return rules;
    }

    // Default: standard poker payout splits (5 places = 40, 30, 15, 10, 5)
    const pcts = getDefaultPercentages(count);
    for (let i = 0; i < count; i++) {
      if (i === count - 1) {
        rules.push({ type: 'remainder', value: '' });
      } else {
        rules.push({ type: 'percent_total', value: String(pcts[i]) });
      }
    }
    return rules;
  }

  function round2(v) {
    return Math.round(v * 100) / 100;
  }

  /**
   * Round the shares in `indices` to multiples of `step` so that they sum to `target`
   * (largest-remainder / Hamilton method). Every share is floored to the step, then the
   * leftover steps go to the largest fractional parts (ties go to the higher place).
   * Unlike rounding each share on its own, this never pays a lower place more than a
   * higher one when the exact shares are non-increasing. Any sub-step residue goes to
   * `residueIdx`, or to the first place if that would put the residue place above the
   * place before it.
   */
  function apportionToStep(amounts, exactAmounts, indices, target, step, residueIdx) {
    if (indices.length === 0) return;
    // "No rounding" still pays whole cents
    if (!step || step <= 0) step = 0.01;

    const eps = 1e-9;
    let floorSum = 0;
    indices.forEach(function (idx) {
      amounts[idx] = round2(Math.floor(Math.max(0, exactAmounts[idx]) / step + eps) * step);
      floorSum += amounts[idx];
    });

    let leftoverUnits = Math.max(0, Math.floor((target - floorSum) / step + eps));
    const byFraction = indices.slice().sort(function (a, b) {
      const fa = exactAmounts[a] - amounts[a];
      const fb = exactAmounts[b] - amounts[b];
      if (Math.abs(fb - fa) > eps) return fb - fa;
      return a - b;
    });
    for (let k = 0; k < byFraction.length && leftoverUnits > 0; k++) {
      amounts[byFraction[k]] = round2(amounts[byFraction[k]] + step);
      leftoverUnits--;
    }

    let allocated = 0;
    indices.forEach(function (idx) {
      allocated += amounts[idx];
    });
    const residue = round2(target - allocated);
    if (Math.abs(residue) < 0.005) return;

    const pos = indices.indexOf(residueIdx);
    const prevIdx = pos > 0 ? indices[pos - 1] : -1;
    if (prevIdx !== -1 && amounts[residueIdx] + residue > amounts[prevIdx] + eps) {
      amounts[indices[0]] = round2(amounts[indices[0]] + residue);
    } else {
      amounts[residueIdx] = round2(amounts[residueIdx] + residue);
    }
  }

  /**
   * Calculate exact prize payouts for each paid place from rules.
   * Supported rule types:
   * - 'fraction_total': e.g. "1/2" of total prize pool
   * - 'fraction_rest':  e.g. "1/3" of remaining pool after previous places
   * - 'percent_total':  e.g. "50" (% of total pool)
   * - 'percent_rest':   e.g. "30" (% of remaining pool)
   * - 'fixed':          fixed currency amount
   * - 'remainder':      takes all remaining pool (split equally if multiple remainder rows)
   */
  function calculatePrizeSplit(totalPool, rules, roundingStep) {
    const pool = Math.max(0, Number(totalPool) || 0);
    const step = Number(roundingStep) || 0;
    const exactAmounts = new Array(rules.length).fill(0);
    const rawAmounts = new Array(rules.length).fill(0);
    const errors = [];
    let rawRemaining = pool;
    const remainderIndices = [];

    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      if (!rule) continue;

      if (rule.type === 'remainder') {
        remainderIndices.push(i);
        continue;
      }

      let amount = 0;
      if (rule.type === 'fraction_total') {
        const frac = parseFractionValue(rule.value);
        if (!isFinite(frac) || frac > 1) {
          errors.push('Place ' + (i + 1) + ': enter a valid fraction (e.g. 1/2)');
        } else {
          amount = pool * frac;
        }
      } else if (rule.type === 'fraction_rest') {
        const frac = parseFractionValue(rule.value);
        if (!isFinite(frac) || frac > 1) {
          errors.push('Place ' + (i + 1) + ': enter a valid fraction (e.g. 1/3)');
        } else {
          amount = Math.max(0, rawRemaining) * frac;
        }
      } else if (rule.type === 'percent_total') {
        const pct = parseFractionValue(rule.value);
        if (!isFinite(pct) || pct > 100) {
          errors.push('Place ' + (i + 1) + ': enter a valid percentage (0–100)');
        } else {
          amount = pool * (pct / 100);
        }
      } else if (rule.type === 'percent_rest') {
        const pct = parseFractionValue(rule.value);
        if (!isFinite(pct) || pct > 100) {
          errors.push('Place ' + (i + 1) + ': enter a valid percentage (0–100)');
        } else {
          amount = Math.max(0, rawRemaining) * (pct / 100);
        }
      } else if (rule.type === 'fixed') {
        const fixed = parseFloat(String(rule.value || '').replace(',', '.'));
        if (!isFinite(fixed) || fixed < 0) {
          errors.push('Place ' + (i + 1) + ': enter a valid fixed amount');
        } else {
          amount = fixed;
        }
      }

      exactAmounts[i] = amount;
      rawRemaining -= amount;
    }

    const totalExact = exactAmounts.reduce(function (a, b) {
      return a + b;
    }, 0);

    // If no explicit remainder rule was set, but rules allocate 100% of the pool,
    // treat the last place (when not fixed) as absorbing rounding difference so
    // earlier places round cleanly to step (e.g. full 10s) and total === pool.
    const lastAbsorbsRounding =
      remainderIndices.length === 0 &&
      errors.length === 0 &&
      rules.length >= 1 &&
      rules[rules.length - 1] &&
      rules[rules.length - 1].type !== 'fixed' &&
      Math.abs(totalExact - pool) < 0.01;

    // Fixed amounts are paid exactly as entered; every other place is rounded to the step.
    let fixedSum = 0;
    const roundedIndices = [];
    for (let i = 0; i < rules.length; i++) {
      if (!rules[i]) continue;
      if (rules[i].type === 'fixed') {
        rawAmounts[i] = round2(exactAmounts[i]);
        fixedSum += rawAmounts[i];
      } else {
        roundedIndices.push(i);
      }
    }

    if (remainderIndices.length > 0 && errors.length === 0 && totalExact <= pool + 0.01) {
      // Remainder places share whatever the other rules leave over
      const remShare = Math.max(0, pool - totalExact) / remainderIndices.length;
      remainderIndices.forEach(function (idx) {
        exactAmounts[idx] = remShare;
      });
      apportionToStep(
        rawAmounts,
        exactAmounts,
        roundedIndices,
        pool - fixedSum,
        step,
        remainderIndices[remainderIndices.length - 1]
      );
    } else if (lastAbsorbsRounding) {
      apportionToStep(
        rawAmounts,
        exactAmounts,
        roundedIndices,
        pool - fixedSum,
        step,
        rules.length - 1
      );
    } else {
      // Rules don't add up to the pool (or are invalid): round each place independently
      roundedIndices.forEach(function (idx) {
        rawAmounts[idx] = rules[idx].type === 'remainder' ? 0 : roundToStep(exactAmounts[idx], step);
      });
      // Shares that fit the pool must not outgrow it through rounding alone (e.g. three
      // times 33.3% of 50 to the nearest 10): share out only the steps that fit
      const roundedSum = roundedIndices.reduce(function (sum, idx) {
        return sum + rawAmounts[idx];
      }, 0);
      if (
        errors.length === 0 &&
        totalExact <= pool + 0.005 &&
        fixedSum + roundedSum > pool + 0.005
      ) {
        const unit = step > 0 ? step : 0.01;
        const fits = Math.floor((pool - fixedSum) / unit + 1e-9);
        const wanted = Math.round((totalExact - fixedSum) / unit);
        apportionToStep(
          rawAmounts,
          exactAmounts,
          roundedIndices,
          round2(Math.max(0, Math.min(fits, wanted)) * unit),
          step,
          roundedIndices[roundedIndices.length - 1]
        );
      }
    }

    const totalAllocated = Math.round(rawAmounts.reduce(function (a, b) { return a + b; }, 0) * 100) / 100;
    const unallocated = Math.round((pool - totalAllocated) * 100) / 100;

    if (totalAllocated > pool + 0.01) {
      errors.push('Allocated prizes exceed the prize pool by ' + Math.abs(unallocated).toFixed(2));
    }

    return {
      amounts: rawAmounts,
      totalAllocated: totalAllocated,
      unallocated: unallocated,
      errors: errors,
      isExactMatch: Math.abs(unallocated) < 0.01 && errors.length === 0,
      zeroPaidPlaces: rawAmounts.reduce(function (count, amount) {
        return count + (amount <= 0 ? 1 : 0);
      }, 0),
    };
  }

  /**
   * Suggest initial player ordering for Finish Game:
   * active players first, then eliminated players in reverse knockout order.
   */
  function getSuggestedStandings(players) {
    const active = players.filter(function (p) {
      return p.status === 'active';
    });
    const eliminated = players
      .filter(function (p) {
        return p.status === 'eliminated';
      })
      .sort(function (a, b) {
        const rankDiff = (a.finishRank || 9999) - (b.finishRank || 9999);
        if (rankDiff !== 0) return rankDiff;
        return (b.eliminatedAt || 0) - (a.eliminatedAt || 0);
      });
    return active.concat(eliminated);
  }

  /**
   * Build complete settlement table for every player.
   */
  function buildSettlement(state, winnerIds, prizeAmounts) {
    const cfg = state.config;
    const buyIn = Math.max(0, Number(cfg.buyIn) || 0);
    const bountyVal = Blindson.State.getEffectiveBountyValue(cfg);

    // Determine ordered standings: chosen winners first, then remaining players
    const ordered = [];
    const seen = {};

    winnerIds.forEach(function (id, idx) {
      const p = state.players.find(function (pl) {
        return pl.id === id;
      });
      if (p && !seen[p.id]) {
        seen[p.id] = true;
        ordered.push({ player: p, place: idx + 1, prizeWon: prizeAmounts[idx] || 0 });
      }
    });

    const suggested = getSuggestedStandings(state.players);
    suggested.forEach(function (p) {
      if (!seen[p.id]) {
        seen[p.id] = true;
        ordered.push({ player: p, place: ordered.length + 1, prizeWon: 0 });
      }
    });

    let totalInvestedAll = 0;
    let totalPrizesAll = 0;
    let totalBountiesPaidOut = 0;

    const rows = ordered.map(function (entry) {
      const p = entry.player;
      const rebuys = p.rebuys || 0;
      const rebuyTotal = Blindson.State.getPlayerRebuyTotal(rebuys, cfg);
      const bountiesPaidCount = bountyVal > 0 ? (p.bountiesPaid || 0) : 0;
      const invested = buyIn + rebuyTotal + bountiesPaidCount * bountyVal;

      const bountiesKO = p.bountiesWon || 0;
      const bountyWonAmount = bountyVal > 0 ? bountiesKO * bountyVal : 0;

      const totalPayout = Math.round((entry.prizeWon + bountyWonAmount) * 100) / 100;
      const net = Math.round((totalPayout - invested) * 100) / 100;

      totalInvestedAll += invested;
      totalPrizesAll += entry.prizeWon;
      totalBountiesPaidOut += bountyWonAmount;

      return {
        place: entry.place,
        playerId: p.id,
        name: p.name,
        status: p.status,
        rebuys: rebuys,
        bountiesKO: bountiesKO,
        bountiesPaid: bountiesPaidCount,
        bountyWonAmount: bountyWonAmount,
        prizeWon: entry.prizeWon,
        totalPayout: totalPayout,
        invested: invested,
        net: net,
      };
    });

    return {
      rows: rows,
      totals: {
        invested: Math.round(totalInvestedAll * 100) / 100,
        prizes: Math.round(totalPrizesAll * 100) / 100,
        bounties: Math.round(totalBountiesPaidOut * 100) / 100,
        payout: Math.round((totalPrizesAll + totalBountiesPaidOut) * 100) / 100,
      },
    };
  }

  /**
   * Problems with a planned payout ({ paidPlaces, roundingStep, rules }) for
   * `playerCount` players and a prize pool of `pool` (0 = not known yet).
   * Returns a list of messages (empty when the plan fits).
   */
  function planWarnings(payout, playerCount, pool) {
    const out = [];
    const places = Math.max(1, Math.floor(Number(payout && payout.paidPlaces) || 1));
    const players = Math.max(0, Math.floor(Number(playerCount) || 0));
    if (players > 0 && places > players) {
      out.push(
        places + ' paid places planned but only ' + players +
          (players === 1 ? ' player' : ' players') + ': at most ' + players +
          (players === 1 ? ' place' : ' places') + ' can be paid, with the standard split.'
      );
      return out;
    }
    const rules = payout && Array.isArray(payout.rules) && payout.rules.length === places
      ? payout.rules
      : [];
    const hasFixed = rules.some(function (r) { return r.type === 'fixed'; });
    if (pool > 0 && rules.length) {
      const calc = calculatePrizeSplit(pool, rules, payout.roundingStep);
      if (calc.errors.length > 0) {
        out.push('The planned split does not fit a prize pool of ' + pool + ': ' + calc.errors[0] + '.');
        return out;
      }
    }
    if (hasFixed) {
      out.push(
        'Fixed amounts stay the same whatever the pool: if fewer players join or rebuy, ' +
          'they may not fit. Shares (% or fractions) grow and shrink with the pool.'
      );
    }
    return out;
  }

  Blindson.Prizes = {
    planWarnings: planWarnings,
    parseFractionValue: parseFractionValue,
    getDefaultPercentages: getDefaultPercentages,
    createPresetRules: createPresetRules,
    calculatePrizeSplit: calculatePrizeSplit,
    getSuggestedStandings: getSuggestedStandings,
    buildSettlement: buildSettlement,
  };
})(window);
