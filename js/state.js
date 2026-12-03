(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});
  const Defaults = Blindson.Defaults;

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function isPlainObject(val) {
    return !!val && typeof val === 'object' && !Array.isArray(val);
  }

  function clampInt(val, min, max, fallback) {
    if (val === '' || val === null || val === undefined || typeof val === 'boolean') {
      return fallback;
    }
    const num = Number(val);
    if (!isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.floor(num)));
  }

  function isSafeId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(id);
  }

  /**
   * Ensure timeline invariants with strict field allowlisting & finite bounds:
   * - Only valid 'level' and 'break' objects are kept (capped at maxTimelineItems)
   * - Arbitrary extra properties are dropped
   * - IDs are validated & deduplicated (or regenerated when options.regenerateIds is true)
   * - Levels are numbered sequentially; only the last level can be unlimited
   */
  function normalizeTimeline(timeline, options) {
    const opts = options || {};
    const regenerateIds = !!opts.regenerateIds;
    const maxItems = Defaults.TEXT_LIMITS.maxTimelineItems || 200;
    const maxBlind = Defaults.TEXT_LIMITS.maxBlindValue || 1000000000;
    const maxDur = Defaults.TEXT_LIMITS.maxDurationMin || 1440;

    const rawList = Array.isArray(timeline) ? timeline.slice(0, maxItems) : [];
    const filtered = [];
    for (let i = 0; i < rawList.length; i++) {
      const raw = rawList[i];
      if (!isPlainObject(raw)) continue;
      if (raw.type !== 'level' && raw.type !== 'break') continue;
      filtered.push(raw);
    }

    let lastLevelIdx = -1;
    for (let i = 0; i < filtered.length; i++) {
      if (filtered[i].type === 'level') lastLevelIdx = i;
    }

    const seenIds = {};
    const result = [];
    let levelNum = 0;
    let breakNum = 0;

    for (let i = 0; i < filtered.length; i++) {
      const raw = filtered[i];
      const prefix = raw.type === 'break' ? 'brk' : 'lvl';
      let id = !regenerateIds && isSafeId(raw.id) && !seenIds[raw.id]
        ? raw.id
        : Defaults.uid(prefix);
      while (seenIds[id]) {
        id = Defaults.uid(prefix);
      }
      seenIds[id] = true;

      if (raw.type === 'level') {
        levelNum++;
        const unlimited = i === lastLevelIdx && raw.unlimited === true;
        result.push({
          id: id,
          type: 'level',
          levelNumber: levelNum,
          sb: clampInt(raw.sb, 0, maxBlind, 0),
          bb: clampInt(raw.bb, 0, maxBlind, 0),
          ante: clampInt(raw.ante, 0, maxBlind, 0),
          durationMin: unlimited ? 0 : clampInt(raw.durationMin, 1, maxDur, 10),
          unlimited: unlimited,
        });
      } else {
        breakNum++;
        result.push({
          id: id,
          type: 'break',
          breakNumber: breakNum,
          label:
            Defaults.sanitizeText(raw.label, Defaults.TEXT_LIMITS.breakLabel, 'text') ||
            'Break ' + breakNum,
          durationMin: clampInt(raw.durationMin, 1, maxDur, 10),
          note: Defaults.sanitizeText(raw.note, Defaults.TEXT_LIMITS.breakNote, 'text'),
        });
      }
    }

    return result;
  }

  function isValidOptionalNumber(val) {
    if (val === undefined || val === null) return true;
    if (typeof val !== 'number' && typeof val !== 'string') return false;
    if (typeof val === 'string' && val.trim() === '') return false;
    const num = Number(val);
    return isFinite(num) && num >= 0;
  }

  function validateImportedSchedule(parsed) {
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Invalid JSON structure file' };
    }
    const rawTimeline = Array.isArray(parsed) ? parsed : parsed.timeline;
    if (!Array.isArray(rawTimeline) || rawTimeline.length === 0) {
      return { ok: false, error: 'Invalid JSON: missing timeline array' };
    }
    const maxItems = Defaults.TEXT_LIMITS.maxTimelineItems || 200;
    if (rawTimeline.length > maxItems) {
      return { ok: false, error: 'Schedule too large (max ' + maxItems + ' rows)' };
    }

    let levelCount = 0;
    for (let i = 0; i < rawTimeline.length; i++) {
      const item = rawTimeline[i];
      if (!isPlainObject(item)) {
        return { ok: false, error: 'Invalid row in schedule at position ' + (i + 1) };
      }
      if (item.type === 'level') {
        levelCount++;
        if (
          !isValidOptionalNumber(item.sb) ||
          !isValidOptionalNumber(item.bb) ||
          !isValidOptionalNumber(item.ante) ||
          !isValidOptionalNumber(item.durationMin)
        ) {
          return { ok: false, error: 'Invalid numeric values in level ' + levelCount };
        }
      } else if (item.type === 'break') {
        if (!isValidOptionalNumber(item.durationMin)) {
          return { ok: false, error: 'Invalid break duration at position ' + (i + 1) };
        }
      } else {
        return { ok: false, error: 'Unsupported row type at position ' + (i + 1) };
      }
    }

    if (levelCount === 0) {
      return { ok: false, error: 'Schedule must contain at least one blind level' };
    }

    const timeline = normalizeTimeline(rawTimeline, { regenerateIds: true });
    const anteEnabled =
      !Array.isArray(parsed) && typeof parsed.anteEnabled === 'boolean'
        ? parsed.anteEnabled
        : null;

    return { ok: true, timeline: timeline, anteEnabled: anteEnabled };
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

  function isBountyEnabled(config) {
    return !!(config && config.mode !== 'quick' && config.bountyEnabled);
  }

  function getEffectiveBountyValue(config) {
    if (!isBountyEnabled(config)) return 0;
    return Math.max(0, Number(config.bountyValue) || 0);
  }

  function normalizePlayerName(name) {
    return Defaults.sanitizeText(name, Defaults.TEXT_LIMITS.playerName, 'name').toLowerCase();
  }

  function createPlayer(name, seatNumber) {
    return {
      id: Defaults.uid('plr'),
      name: Defaults.sanitizeText(name, Defaults.TEXT_LIMITS.playerName, 'name'),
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
        parsed.config.name = Defaults.sanitizeText(
          parsed.config.name,
          Defaults.TEXT_LIMITS.tournamentName
        );
        parsed.config.progressiveRebuy = !!parsed.config.progressiveRebuy;
        if (typeof parsed.config.bountyEnabled !== 'boolean') {
          parsed.config.bountyEnabled = (Number(parsed.config.bountyValue) || 0) > 0;
        }
        if (typeof parsed.config.dealerPlayerId !== 'string') {
          parsed.config.dealerPlayerId = null;
        }
        const savedMaxSeats = Math.max(
          10,
          Array.isArray(parsed.players) ? parsed.players.length : 0
        );
        parsed.config.dealerSeat = clampInt(parsed.config.dealerSeat, 1, savedMaxSeats, 5);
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
      nextState.config.name = Defaults.sanitizeText(
        nextState.config.name,
        Defaults.TEXT_LIMITS.tournamentName
      );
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
        name:
          Defaults.sanitizeText(name, Defaults.TEXT_LIMITS.tournamentName, 'text') ||
          'Custom Structure',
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
        dealerPlayerId: this.state.config.dealerPlayerId || null,
        dealerSeat: this.state.config.dealerSeat,
      };
      this.state.undoStack.push(snapshot);
      if (this.state.undoStack.length > 30) {
        this.state.undoStack.shift();
      }
    },

    hasPlayerName: function (name) {
      const key = normalizePlayerName(name);
      if (!key) return false;
      return this.state.players.some(function (p) {
        return normalizePlayerName(p.name) === key;
      });
    },

    getDealerPlayer: function () {
      const cfg = this.state.config;
      if (!cfg || !cfg.dealerPlayerId) return null;
      return (
        this.state.players.find(function (p) {
          return p.id === cfg.dealerPlayerId;
        }) || null
      );
    },

    getTableSeatCount: function (activeOnly) {
      const players = this.state.players || [];
      if (!activeOnly) {
        return Math.max(10, players.length);
      }
      const activeCount = players.filter(function (p) {
        return p.status === 'active';
      }).length;
      const dealer = this.getDealerPlayer();
      const extraEliminatedDealerSeat = dealer && dealer.status !== 'active' ? 1 : 0;
      return Math.max(10, activeCount + extraEliminatedDealerSeat);
    },

    _getNextAvailableSeat: function (excludePlayerId) {
      const used = {};
      const cfg = this.state.config;
      const maxSeat = this.getTableSeatCount(true);
      const dealer = this.getDealerPlayer();
      if (dealer && dealer.id !== excludePlayerId) {
        const dSeat = clampInt(cfg.dealerSeat, 1, maxSeat, 5);
        used[dSeat] = true;
      }
      this.state.players.forEach(function (p) {
        if (p.id !== excludePlayerId && p.status === 'active' && p.seat > 0) {
          used[p.seat] = true;
        }
      });
      let s = 1;
      while (used[s]) s++;
      return s;
    },

    _sortPlayersBySeat: function () {
      const active = this.state.players
        .filter(function (p) {
          return p.status === 'active';
        })
        .sort(function (a, b) {
          return (a.seat || 9999) - (b.seat || 9999);
        });
      const eliminated = this.state.players.filter(function (p) {
        return p.status !== 'active';
      });
      this.state.players = active.concat(eliminated);
    },

    _assignShuffledTableSeats: function (targetPlayers) {
      const cfg = this.state.config;
      const dealer = this.getDealerPlayer();
      const dealerInTarget = !!(
        dealer &&
        targetPlayers.some(function (p) {
          return p.id === dealer.id;
        })
      );
      const seatedCount = targetPlayers.length + (dealer && !dealerInTarget ? 1 : 0);
      const tableSize = Math.max(10, seatedCount);
      const dealerSeat = clampInt(cfg.dealerSeat, 1, tableSize, 5);
      cfg.dealerSeat = dealerSeat;

      const availableSeats = [];
      for (let s = 1; s <= tableSize; s++) {
        if (dealer && s === dealerSeat) continue;
        availableSeats.push(s);
      }

      // Fisher-Yates shuffle of available table spaces (1..10, or 1..X if >10 seated)
      for (let i = availableSeats.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = availableSeats[i];
        availableSeats[i] = availableSeats[j];
        availableSeats[j] = tmp;
      }

      if (dealer) {
        dealer.seat = dealerSeat;
      }

      const others = targetPlayers.filter(function (p) {
        return !dealer || p.id !== dealer.id;
      });
      others.forEach(function (p, idx) {
        p.seat = availableSeats[idx];
      });

      targetPlayers.sort(function (a, b) {
        return (a.seat || 9999) - (b.seat || 9999);
      });
    },

    setDealer: function (playerId, seatNumber, options) {
      const opts = options || {};
      const cfg = this.state.config;
      const maxSeat = Math.max(
        this.getTableSeatCount(false),
        this.getTableSeatCount(true)
      );

      if (!playerId) {
        if (opts.pushUndo && cfg.dealerPlayerId) {
          this._pushUndoSnapshot('Clear fixed dealer');
        }
        cfg.dealerPlayerId = null;
        if (seatNumber !== undefined && seatNumber !== null) {
          cfg.dealerSeat = clampInt(seatNumber, 1, maxSeat, clampInt(cfg.dealerSeat, 1, maxSeat, 5));
        }
        this.save();
        this.emit('players');
        return true;
      }

      const player = this.state.players.find(function (p) {
        return p.id === playerId;
      });
      if (!player) {
        cfg.dealerPlayerId = null;
        this.save();
        this.emit('players');
        return false;
      }

      const clampedSeat = clampInt(
        seatNumber,
        1,
        Math.max(
          10,
          this.state.players.filter(function (p) {
            return p.status === 'active';
          }).length + (player.status !== 'active' ? 1 : 0)
        ),
        clampInt(cfg.dealerSeat, 1, maxSeat, 5)
      );

      if (opts.pushUndo) {
        this._pushUndoSnapshot('Dealer: ' + player.name + ' (Seat ' + clampedSeat + ')');
      }

      cfg.dealerPlayerId = player.id;
      cfg.dealerSeat = clampedSeat;

      const prevSeat = player.seat;
      const occupant = this.state.players.find(function (p) {
        return p.id !== player.id && p.status === 'active' && p.seat === clampedSeat;
      });
      player.seat = clampedSeat;
      if (occupant) {
        if (player.status === 'active' && prevSeat && prevSeat !== clampedSeat) {
          occupant.seat = prevSeat;
        } else {
          occupant.seat = this._getNextAvailableSeat(occupant.id);
        }
      }

      this._sortPlayersBySeat();
      this.save();
      this.emit('players');
      return true;
    },

    addPlayer: function (name, isLateEntry) {
      const clean = Defaults.sanitizeText(name, Defaults.TEXT_LIMITS.playerName, 'name');
      if (!clean) return null;
      if (this.hasPlayerName(clean)) return null;
      if (isLateEntry) {
        this._pushUndoSnapshot('Add player ' + clean);
      }
      const nextSeat = this._getNextAvailableSeat(null);
      const player = createPlayer(clean, nextSeat);
      this.state.players.push(player);
      this._sortPlayersBySeat();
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
      const cfg = this.state.config;
      if (cfg.dealerPlayerId === playerId) {
        cfg.dealerPlayerId = null;
      }
      this.state.players = this.state.players.filter(function (p) {
        return p.id !== playerId;
      });
      const maxSeat = this.getTableSeatCount(false);
      const dealerSeat = cfg.dealerPlayerId
        ? clampInt(cfg.dealerSeat, 1, maxSeat, 5)
        : null;
      if (dealerSeat !== null) {
        cfg.dealerSeat = dealerSeat;
      }
      let nextSeat = 1;
      this.state.players.forEach(function (p) {
        if (cfg.dealerPlayerId && p.id === cfg.dealerPlayerId) {
          p.seat = dealerSeat;
          return;
        }
        if (dealerSeat !== null && nextSeat === dealerSeat) {
          nextSeat++;
        }
        p.seat = nextSeat;
        nextSeat++;
      });
      this._sortPlayersBySeat();
      this.emit('players');
    },

    shuffleSeats: function () {
      const arr = this.state.players.slice();
      if (arr.length === 0) return;
      this._assignShuffledTableSeats(arr);
      this.state.players = arr;
      this.emit('players');
    },

    shuffleActiveSeats: function () {
      const active = this.state.players.filter(function (p) {
        return p.status === 'active';
      });
      if (active.length < 2) return false;

      const eliminated = this.state.players.filter(function (p) {
        return p.status !== 'active';
      });

      this._pushUndoSnapshot('Shuffle players');

      this._assignShuffledTableSeats(active);

      this.state.players = active.concat(eliminated);
      this.state.events.push({
        id: Defaults.uid('evt'),
        type: 'shuffle_seats',
        at: Date.now(),
      });
      this.save();
      this.emit('players');
      return true;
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

      if (isBountyEnabled(this.state.config) && killer && killer.id !== victim.id) {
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

    markPlayerOut: function (playerId) {
      const player = this.state.players.find(function (p) {
        return p.id === playerId;
      });
      if (!player || player.status !== 'active') return false;

      this._pushUndoSnapshot(player.name + ' out');

      const activeCount = this.state.players.filter(function (p) {
        return p.status === 'active';
      }).length;
      player.status = 'eliminated';
      player.finishRank = activeCount;
      player.knockedOutBy = null;
      player.eliminatedAt = Date.now();

      this.state.events.push({
        id: Defaults.uid('evt'),
        type: 'player_out',
        playerId: player.id,
        playerName: player.name,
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
        const cfg = this.state.config;
        const maxSeat = this.getTableSeatCount(true);
        const dealer = this.getDealerPlayer();
        const dealerSeat = dealer ? clampInt(cfg.dealerSeat, 1, maxSeat, 5) : null;
        const desiredSeat =
          cfg.dealerPlayerId === player.id ? dealerSeat : player.seat;
        const seatTaken =
          (dealer && dealer.id !== player.id && desiredSeat === dealerSeat) ||
          this.state.players.some(function (other) {
            return other.id !== player.id && other.status === 'active' && other.seat === desiredSeat;
          });
        if (!desiredSeat || seatTaken) {
          player.seat = this._getNextAvailableSeat(player.id);
        } else {
          player.seat = desiredSeat;
        }
        this._sortPlayersBySeat();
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
      if (Object.prototype.hasOwnProperty.call(snap, 'dealerPlayerId')) {
        this.state.config.dealerPlayerId = snap.dealerPlayerId;
      }
      if (typeof snap.dealerSeat === 'number') {
        this.state.config.dealerSeat = snap.dealerSeat;
      }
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
      const bountyVal = getEffectiveBountyValue(cfg);

      const totalRebuyAmount = players.reduce(function (sum, p) {
        return sum + getPlayerRebuyTotal(p.rebuys || 0, cfg);
      }, 0);
      const mainPrizePool = totalPlayers * buyIn + totalRebuyAmount;
      const totalBountiesClaimed = isBountyEnabled(cfg)
        ? players.reduce(function (sum, p) {
            return sum + (p.bountiesWon || 0);
          }, 0)
        : 0;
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
    validateImportedSchedule: validateImportedSchedule,
    createEmptyState: createEmptyState,
    createPlayer: createPlayer,
    getItemDurationMs: getItemDurationMs,
    getNextRebuyCost: getNextRebuyCost,
    getPlayerRebuyTotal: getPlayerRebuyTotal,
    isBountyEnabled: isBountyEnabled,
    getEffectiveBountyValue: getEffectiveBountyValue,
  };
})(window);
