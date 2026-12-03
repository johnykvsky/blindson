(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});
  const Defaults = Blindson.Defaults;

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  /**
   * Ensure timeline invariants:
   * - Levels are numbered sequentially (computed metadata)
   * - Only the last level can be unlimited; any non-last level gets at least 1 min
   */
  function normalizeTimeline(timeline) {
    const list = (timeline || []).map(function (item) {
      return deepClone(item);
    });
    let lastLevelIdx = -1;
    for (let i = 0; i < list.length; i++) {
      if (list[i].type === 'level') lastLevelIdx = i;
    }

    let levelNum = 0;
    let breakNum = 0;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item.id) item.id = Defaults.uid(item.type === 'break' ? 'brk' : 'lvl');
      if (item.type === 'level') {
        levelNum++;
        item.levelNumber = levelNum;
        item.sb = Math.max(0, Number(item.sb) || 0);
        item.bb = Math.max(0, Number(item.bb) || 0);
        item.ante = Math.max(0, Number(item.ante) || 0);
        if (i !== lastLevelIdx) {
          item.unlimited = false;
        }
        if (item.unlimited) {
          item.durationMin = 0;
        } else {
          item.durationMin = Math.max(1, Number(item.durationMin) || 10);
        }
      } else {
        breakNum++;
        item.breakNumber = breakNum;
        item.label = (item.label || '').trim() || 'Break ' + breakNum;
        item.durationMin = Math.max(1, Number(item.durationMin) || 10);
        item.note = (item.note || '').trim();
      }
    }
    return list;
  }

  function createEmptyState(mode) {
    const config = Defaults.createDefaultConfig(mode || 'tournament');
    config.timeline = normalizeTimeline(config.timeline);
    return {
      version: 1,
      status: 'setup', // 'setup' | 'running' | 'paused' | 'finished'
      startedAt: null,
      config: config,
      players: [],
      events: [],
      undoStack: [],
      timer: {
        currentIndex: 0,
        remainingMs: getItemDurationMs(config.timeline[0]),
        inOvertime: !!(config.timeline[0] && config.timeline[0].unlimited),
        overtimeMs: 0,
        elapsedTotalMs: 0,
        lastTickAt: null,
        lastCountdownSec: null,
      },
      stackCheckups: {},
      prizeSetup: null,
    };
  }

  function getItemDurationMs(item) {
    if (!item || item.unlimited) return 0;
    return Math.max(1, Number(item.durationMin) || 1) * 60 * 1000;
  }

  function getNextRebuyCost(currentRebuys, config) {
    const base = Math.max(0, Number(config && config.rebuyCost) || 0);
    const count = Math.max(0, Math.floor(Number(currentRebuys) || 0));
    if (config && config.progressiveRebuy) {
      return base * (count + 1);
    }
    return base;
  }

  function getPlayerRebuyTotal(rebuyCount, config) {
    const base = Math.max(0, Number(config && config.rebuyCost) || 0);
    const count = Math.max(0, Math.floor(Number(rebuyCount) || 0));
    if (count === 0 || base === 0) return 0;
    if (config && config.progressiveRebuy) {
      return (base * count * (count + 1)) / 2;
    }
    return count * base;
  }

  function createPlayer(name, seatNumber) {
    return {
      id: Defaults.uid('plr'),
      name: String(name || '').trim(),
      seat: seatNumber || null,
      status: 'active', // 'active' | 'eliminated'
      rebuys: 0,
      bountiesPaid: 0, // only incremented when knocked out by another player
      bountiesWon: 0,
      knockedOutBy: null,
      eliminatedAt: null,
      finishRank: null,
    };
  }

  const Store = {
    state: createEmptyState('tournament'),
    listeners: [],

    subscribe: function (fn) {
      this.listeners.push(fn);
      return function () {
        Store.listeners = Store.listeners.filter(function (l) {
          return l !== fn;
        });
      };
    },

    emit: function (reason) {
      for (let i = 0; i < this.listeners.length; i++) {
        try {
          this.listeners[i](this.state, reason);
        } catch (err) {
          console.error('State listener error:', err);
        }
      }
    },

    save: function () {
      try {
        localStorage.setItem(Defaults.STORAGE_KEY_STATE, JSON.stringify(this.state));
      } catch (err) {
        console.warn('Unable to save state to localStorage:', err);
      }
    },

    loadSaved: function () {
      try {
        const raw = localStorage.getItem(Defaults.STORAGE_KEY_STATE);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.config || !Array.isArray(parsed.config.timeline)) {
          return null;
        }
        parsed.config.timeline = normalizeTimeline(parsed.config.timeline);
        parsed.config.progressiveRebuy = !!parsed.config.progressiveRebuy;
        if (!parsed.stackCheckups || typeof parsed.stackCheckups !== 'object') {
          parsed.stackCheckups = {};
        }
        return parsed;
      } catch (err) {
        console.warn('Unable to load saved state:', err);
        return null;
      }
    },

    clearSaved: function () {
      try {
        localStorage.removeItem(Defaults.STORAGE_KEY_STATE);
      } catch (err) {
        // ignore
      }
    },

    setState: function (nextState, reason, skipSave) {
      nextState.config.timeline = normalizeTimeline(nextState.config.timeline);
      this.state = nextState;
      if (!skipSave) this.save();
      this.emit(reason || 'update');
    },

    resetForMode: function (mode) {
      const fresh = createEmptyState(mode);
      this.setState(fresh, 'reset', true);
    },

    // ---- Custom Presets ----
    getCustomPresets: function () {
      try {
        const raw = localStorage.getItem(Defaults.STORAGE_KEY_PRESETS);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list : [];
      } catch (err) {
        return [];
      }
    },

    getAllPresets: function () {
      return Defaults.createBuiltInPresets().concat(this.getCustomPresets());
    },

    saveCustomPreset: function (name, timeline) {
      const list = this.getCustomPresets();
      const preset = {
        id: Defaults.uid('preset'),
        name: String(name || 'Custom Structure').trim(),
        builtIn: false,
        timeline: normalizeTimeline(timeline),
      };
      list.push(preset);
      localStorage.setItem(Defaults.STORAGE_KEY_PRESETS, JSON.stringify(list));
      return preset;
    },

    deleteCustomPreset: function (id) {
      const list = this.getCustomPresets().filter(function (p) {
        return p.id !== id;
      });
      localStorage.setItem(Defaults.STORAGE_KEY_PRESETS, JSON.stringify(list));
    },

    // ---- Player & Tournament Mutations (with Undo) ----
    _pushUndoSnapshot: function (label) {
      const snapshot = {
        label: label,
        players: deepClone(this.state.players),
        events: deepClone(this.state.events),
      };
      this.state.undoStack.push(snapshot);
      if (this.state.undoStack.length > 30) {
        this.state.undoStack.shift();
      }
    },

    addPlayer: function (name, isLateEntry) {
      const clean = String(name || '').trim();
      if (!clean) return null;
      if (isLateEntry) {
        this._pushUndoSnapshot('Add player ' + clean);
      }
      const nextSeat = this.state.players.length + 1;
      const player = createPlayer(clean, nextSeat);
      this.state.players.push(player);
      if (isLateEntry) {
        this.state.events.push({
          id: Defaults.uid('evt'),
          type: 'late_entry',
          playerId: player.id,
          playerName: player.name,
          at: Date.now(),
        });
      }
      this.save();
      this.emit('players');
      return player;
    },

    removePlayerSetup: function (playerId) {
      this.state.players = this.state.players.filter(function (p) {
        return p.id !== playerId;
      });
      this.state.players.forEach(function (p, idx) {
        p.seat = idx + 1;
      });
      this.emit('players');
    },

    shuffleSeats: function () {
      const arr = this.state.players;
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      arr.forEach(function (p, idx) {
        p.seat = idx + 1;
      });
      this.emit('players');
    },

    recordKnockout: function (victimId, killerId, immediateRebuy) {
      const victim = this.state.players.find(function (p) {
        return p.id === victimId;
      });
      if (!victim || victim.status !== 'active') return false;

      const killer = killerId
        ? this.state.players.find(function (p) {
            return p.id === killerId;
          })
        : null;

      const label = immediateRebuy
        ? victim.name + ' KO + Rebuy'
        : victim.name + ' eliminated';
      this._pushUndoSnapshot(label);

      if (killer && killer.id !== victim.id) {
        killer.bountiesWon += 1;
        victim.bountiesPaid += 1;
      }

      if (immediateRebuy) {
        victim.rebuys += 1;
        // Player stays active with a fresh stack
      } else {
        const activeCount = this.state.players.filter(function (p) {
          return p.status === 'active';
        }).length;
        victim.status = 'eliminated';
        victim.finishRank = activeCount;
        victim.knockedOutBy = killer ? killer.id : null;
        victim.eliminatedAt = Date.now();
      }

      this.state.events.push({
        id: Defaults.uid('evt'),
        type: immediateRebuy ? 'ko_rebuy' : 'knockout',
        victimId: victim.id,
        victimName: victim.name,
        killerId: killer ? killer.id : null,
        killerName: killer ? killer.name : null,
        immediateRebuy: !!immediateRebuy,
        at: Date.now(),
      });

      this.save();
      this.emit('players');
      return true;
    },

    recordRebuy: function (playerId) {
      const player = this.state.players.find(function (p) {
        return p.id === playerId;
      });
      if (!player) return false;

      this._pushUndoSnapshot('Rebuy for ' + player.name);

      // If player was eliminated and is re-entering manually, revive them
      if (player.status === 'eliminated') {
        player.status = 'active';
        player.finishRank = null;
        player.eliminatedAt = null;
        player.knockedOutBy = null;
      }

      player.rebuys += 1;
      this.state.events.push({
        id: Defaults.uid('evt'),
        type: 'rebuy',
        playerId: player.id,
        playerName: player.name,
        at: Date.now(),
      });

      this.save();
      this.emit('players');
      return true;
    },

    undoLastAction: function () {
      if (!this.state.undoStack || this.state.undoStack.length === 0) return null;
      const snap = this.state.undoStack.pop();
      this.state.players = snap.players;
      this.state.events = snap.events;
      this.save();
      this.emit('players');
      return snap.label;
    },

    // ---- Break Stack Checkups ----
    getStackCheckup: function (breakId) {
      if (!breakId || !this.state.stackCheckups) return null;
      return this.state.stackCheckups[breakId] || null;
    },

    saveStackCheckup: function (breakItem, stacksByPlayerId) {
      if (!breakItem || !breakItem.id) return false;
      if (!this.state.stackCheckups || typeof this.state.stackCheckups !== 'object') {
        this.state.stackCheckups = {};
      }
      const cleanStacks = {};
      Object.keys(stacksByPlayerId || {}).forEach(function (playerId) {
        const val = stacksByPlayerId[playerId];
        if (val !== null && val !== undefined && val !== '' && isFinite(Number(val))) {
          cleanStacks[playerId] = Math.max(0, Number(val));
        }
      });

      this.state.stackCheckups[breakItem.id] = {
        breakId: breakItem.id,
        breakNumber: breakItem.breakNumber || 0,
        label: (breakItem.label || '').trim() || 'Break ' + (breakItem.breakNumber || ''),
        updatedAt: Date.now(),
        stacks: cleanStacks,
      };
      this.save();
      this.emit('stackCheckups');
      return true;
    },

    getOrderedStackCheckups: function (beforeTimelineIndex) {
      const map = this.state.stackCheckups || {};
      const tl = (this.state.config && this.state.config.timeline) || [];
      const limit =
        typeof beforeTimelineIndex === 'number' ? Math.max(0, beforeTimelineIndex) : tl.length;
      const ordered = [];
      const seen = {};

      for (let i = 0; i < Math.min(limit, tl.length); i++) {
        const item = tl[i];
        if (item.type === 'break' && map[item.id]) {
          ordered.push(map[item.id]);
          seen[item.id] = true;
        }
      }

      // If showing all checkups (no index cutoff), include any orphaned records sorted by time
      if (typeof beforeTimelineIndex !== 'number') {
        Object.keys(map)
          .filter(function (id) {
            return !seen[id];
          })
          .map(function (id) {
            return map[id];
          })
          .sort(function (a, b) {
            return (a.breakNumber || 0) - (b.breakNumber || 0) || (a.updatedAt || 0) - (b.updatedAt || 0);
          })
          .forEach(function (rec) {
            ordered.push(rec);
          });
      }

      return ordered;
    },

    // ---- Computed Timeline & Tournament Metrics ----
    getCurrentItem: function () {
      const tl = this.state.config.timeline;
      const idx = Math.min(Math.max(0, this.state.timer.currentIndex), tl.length - 1);
      return tl[idx] || null;
    },

    getNextItem: function () {
      const tl = this.state.config.timeline;
      const nextIdx = this.state.timer.currentIndex + 1;
      return nextIdx < tl.length ? tl[nextIdx] : null;
    },

    getNextLevelAfter: function (index) {
      const tl = this.state.config.timeline;
      for (let i = index + 1; i < tl.length; i++) {
        if (tl[i].type === 'level') return tl[i];
      }
      return null;
    },

    getNextBreakInfo: function () {
      const tl = this.state.config.timeline;
      const curIdx = this.state.timer.currentIndex;
      const current = tl[curIdx];
      if (!current) return null;

      // If currently on a break, look for the break after this one
      let msUntil = current.unlimited ? 0 : Math.max(0, this.state.timer.remainingMs);
      let levelsUntil = 0;

      for (let i = curIdx + 1; i < tl.length; i++) {
        const item = tl[i];
        if (item.type === 'break') {
          return {
            breakItem: item,
            msUntil: msUntil,
            levelsUntil: levelsUntil,
            isImmediateNext: i === curIdx + 1,
          };
        }
        if (item.type === 'level') levelsUntil++;
        if (!item.unlimited) {
          msUntil += getItemDurationMs(item);
        }
      }
      return null;
    },

    getRemainingPlannedMs: function () {
      const tl = this.state.config.timeline;
      const curIdx = this.state.timer.currentIndex;
      const current = tl[curIdx];
      if (!current) return 0;

      let total = 0;
      if (!current.unlimited && !this.state.timer.inOvertime) {
        total += Math.max(0, this.state.timer.remainingMs);
      }
      for (let i = curIdx + 1; i < tl.length; i++) {
        if (!tl[i].unlimited) {
          total += getItemDurationMs(tl[i]);
        }
      }
      return total;
    },

    getTotalPlannedMs: function (timeline) {
      const tl = timeline || this.state.config.timeline;
      let total = 0;
      for (let i = 0; i < tl.length; i++) {
        if (!tl[i].unlimited) {
          total += getItemDurationMs(tl[i]);
        }
      }
      return total;
    },

    getTournamentStats: function () {
      const cfg = this.state.config;
      const players = this.state.players;
      const totalPlayers = players.length;
      const activePlayers = players.filter(function (p) {
        return p.status === 'active';
      });
      const totalRebuys = players.reduce(function (sum, p) {
        return sum + (p.rebuys || 0);
      }, 0);
      const totalEntries = totalPlayers + totalRebuys;
      const startingStack = Math.max(0, Number(cfg.startingStack) || 0);
      const totalChips = totalEntries * startingStack;
      const avgStack = activePlayers.length > 0 ? Math.round(totalChips / activePlayers.length) : 0;

      // Current Big Blind for Avg Stack in BBs
      let currentBB = 0;
      const curItem = this.getCurrentItem();
      if (curItem && curItem.type === 'level') {
        currentBB = curItem.bb;
      } else {
        const nextLvl = this.getNextLevelAfter(this.state.timer.currentIndex);
        if (nextLvl) currentBB = nextLvl.bb;
      }
      const avgStackBB = currentBB > 0 ? avgStack / currentBB : 0;

      const buyIn = Math.max(0, Number(cfg.buyIn) || 0);
      const bountyVal = Math.max(0, Number(cfg.bountyValue) || 0);

      const totalRebuyAmount = players.reduce(function (sum, p) {
        return sum + getPlayerRebuyTotal(p.rebuys || 0, cfg);
      }, 0);
      const mainPrizePool = totalPlayers * buyIn + totalRebuyAmount;
      const totalBountiesClaimed = players.reduce(function (sum, p) {
        return sum + (p.bountiesWon || 0);
      }, 0);
      const bountyPool = totalBountiesClaimed * bountyVal;

      return {
        totalPlayers: totalPlayers,
        activeCount: activePlayers.length,
        eliminatedCount: totalPlayers - activePlayers.length,
        totalRebuys: totalRebuys,
        totalEntries: totalEntries,
        totalChips: totalChips,
        avgStack: avgStack,
        avgStackBB: avgStackBB,
        mainPrizePool: mainPrizePool,
        bountyPool: bountyPool,
        totalPot: mainPrizePool + bountyPool,
        totalBountiesClaimed: totalBountiesClaimed,
      };
    },
  };

  Blindson.State = {
    Store: Store,
    deepClone: deepClone,
    normalizeTimeline: normalizeTimeline,
    createEmptyState: createEmptyState,
    createPlayer: createPlayer,
    getItemDurationMs: getItemDurationMs,
    getNextRebuyCost: getNextRebuyCost,
    getPlayerRebuyTotal: getPlayerRebuyTotal,
  };
})(window);
