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

  /**
   * Safety guard after standard nearest-step rounding of earlier places:
   * Only kicks in if rounding pushed the sum to/above the pool (leaving the
   * last place with 0 or less when its unrounded share was > 0). In that case,
   * round down the place(s) rounded up the most until the last place is paid.
   */
  function ensureRemainderPayout(amounts, exactAmounts, adjustableIndices, targetSum, pool, rawRem, step) {
    if (!step || step <= 0 || adjustableIndices.length === 0) return;

    function currentSum() {
      let s = 0;
      for (let i = 0; i < amounts.length; i++) s += amounts[i];
      return Math.round(s * 100) / 100;
    }

    const maxIter = adjustableIndices.length * 4 + 10;
    for (let iter = 0; iter < maxIter; iter++) {
      const sum = currentSum();
      const exceedsPool = targetSum <= pool + 0.01 && sum > pool + 1e-6;
      const starvesLastPlace = rawRem > 0.01 && sum >= pool - 1e-6;

      if (!exceedsPool && !starvesLastPlace) {
        break;
      }

      let bestIdx = -1;
      let bestErr = -Infinity;
      // Pick the place rounded up the most (breaking ties toward lower places)
      for (let k = adjustableIndices.length - 1; k >= 0; k--) {
        const idx = adjustableIndices[k];
        if (amounts[idx] < step - 1e-6) continue;
        const err = amounts[idx] - exactAmounts[idx];
        if (err > bestErr + 1e-9) {
          bestErr = err;
          bestIdx = idx;
        }
      }
      if (bestIdx === -1) break;
      amounts[bestIdx] = Math.round((amounts[bestIdx] - step) * 100) / 100;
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

    if (remainderIndices.length > 0) {
      const adjustableIndices = [];
      let rawNonRemSum = 0;

      for (let i = 0; i < rules.length; i++) {
        if (!rules[i] || rules[i].type === 'remainder') continue;
        rawNonRemSum += exactAmounts[i];
        rawAmounts[i] = roundToStep(exactAmounts[i], step);
        if (rules[i].type !== 'fixed') {
          adjustableIndices.push(i);
        }
      }

      if (errors.length === 0 && step > 0) {
        const rawRem = Math.max(0, pool - rawNonRemSum);
        ensureRemainderPayout(
          rawAmounts,
          exactAmounts,
          adjustableIndices,
          rawNonRemSum,
          pool,
          rawRem,
          step
        );
      }

      const allocatedBeforeRem = rawAmounts.reduce(function (a, b) {
        return a + b;
      }, 0);
      const remaining = Math.round((pool - allocatedBeforeRem) * 100) / 100;
      const share = Math.max(0, remaining) / remainderIndices.length;
      let distributed = 0;
      for (let k = 0; k < remainderIndices.length; k++) {
        const idx = remainderIndices[k];
        if (k === remainderIndices.length - 1) {
          // Last place takes the exact leftover so total equals the pool
          rawAmounts[idx] = Math.max(0, Math.round((remaining - distributed) * 100) / 100);
        } else {
          const r = roundToStep(share, step);
          rawAmounts[idx] = r;
          distributed += r;
        }
      }
    } else if (lastAbsorbsRounding) {
      const lastIdx = rules.length - 1;
      const adjustableIndices = [];
      let rawPrefixSum = 0;

      for (let i = 0; i < lastIdx; i++) {
        if (!rules[i]) continue;
        rawPrefixSum += exactAmounts[i];
        rawAmounts[i] = roundToStep(exactAmounts[i], step);
        if (rules[i].type !== 'fixed') {
          adjustableIndices.push(i);
        }
      }

      if (step > 0) {
        ensureRemainderPayout(
          rawAmounts,
          exactAmounts,
          adjustableIndices,
          rawPrefixSum,
          pool,
          exactAmounts[lastIdx],
          step
        );
      }

      const prefixAllocated = rawAmounts.reduce(function (a, b) {
        return a + b;
      }, 0);
      rawAmounts[lastIdx] = Math.max(0, Math.round((pool - prefixAllocated) * 100) / 100);
    } else {
      for (let i = 0; i < rules.length; i++) {
        if (!rules[i]) continue;
        rawAmounts[i] = roundToStep(exactAmounts[i], step);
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

  Blindson.Prizes = {
    parseFractionValue: parseFractionValue,
    getDefaultPercentages: getDefaultPercentages,
    createPresetRules: createPresetRules,
    calculatePrizeSplit: calculatePrizeSplit,
    getSuggestedStandings: getSuggestedStandings,
    buildSettlement: buildSettlement,
  };
})(window);
