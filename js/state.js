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

  // Positive whole number of minutes, or `fallback` when missing / zero / invalid
  function durationOr(val, max, fallback) {
    if (val === '' || val === null || val === undefined || typeof val === 'boolean') {
      return fallback;
    }
    const num = Math.floor(Number(val));
    if (!isFinite(num) || num < 1) return fallback;
    return Math.min(max, num);
  }

  function isSafeId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(id);
  }

  /**
   * Ensure timeline invariants with strict field allowlisting & finite bounds:
   * - Only valid 'level' and 'break' objects are kept (capped at maxTimelineItems)
   * - Arbitrary extra properties are dropped
   * - IDs are validated & deduplicated (or regenerated when options.regenerateIds is true)
   * - Levels are numbered sequentially; only the last level can be unlimited.
   *   "No limit" belongs to the final position: if any level is flagged unlimited
   *   (e.g. it was moved by reordering), the last level becomes the unlimited one.
   * - Unlimited levels keep their duration so turning "No limit" off restores it.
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
    let anyUnlimited = false;
    for (let i = 0; i < filtered.length; i++) {
      if (filtered[i].type === 'level') {
        lastLevelIdx = i;
        if (filtered[i].unlimited === true) anyUnlimited = true;
      }
    }

    const seenIds = Object.create(null);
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
        const unlimited = i === lastLevelIdx && anyUnlimited;
        result.push({
          id: id,
          type: 'level',
          levelNumber: levelNum,
          sb: clampInt(raw.sb, 0, maxBlind, 0),
          bb: clampInt(raw.bb, 0, maxBlind, 0),
          ante: clampInt(raw.ante, 0, maxBlind, 0),
          durationMin: durationOr(raw.durationMin, maxDur, 15),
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
          durationMin: durationOr(raw.durationMin, maxDur, 10),
          note: Defaults.sanitizeText(raw.note, Defaults.TEXT_LIMITS.breakNote, 'text'),
        });
      }
    }

    return result;
  }

  /**
   * Problems that make a schedule unplayable. Returns [{ index, message }] (empty when
   * the schedule is fine); `index` is the timeline row the problem belongs to.
   */
  function validateTimeline(timeline) {
    const tl = Array.isArray(timeline) ? timeline : [];
    const issues = [];
    tl.forEach(function (item, idx) {
      if (item.type !== 'level') return;
      if (!(item.bb > 0)) {
        issues.push({
          index: idx,
          message: 'Level ' + item.levelNumber + ': big blind must be greater than 0',
        });
      } else if (item.sb > item.bb) {
        issues.push({
          index: idx,
          message:
            'Level ' + item.levelNumber + ': small blind (' + item.sb +
            ') is larger than big blind (' + item.bb + ')',
        });
      }
    });
    if (tl.length > 0 && tl[tl.length - 1].type === 'break') {
      issues.push({
        index: tl.length - 1,
        message: 'Schedule ends with a break: add a level after it or remove the break',
      });
    }
    return issues;
  }

  /**
   * Set every blind level to `minutes` (breaks keep their own time). An unlimited final
   * level stays unlimited but remembers the new time for when "No limit" is turned off.
   * Returns null when `minutes` is not a whole number from 1 to the maximum.
   */
  function fillLevelDurations(timeline, minutes) {
    const maxDur = Defaults.TEXT_LIMITS.maxDurationMin || 1440;
    const min = Number(minutes);
    if (!Number.isInteger(min) || min < 1 || min > maxDur) return null;
    return normalizeTimeline(
      (timeline || []).map(function (item) {
        return item.type === 'level' ? Object.assign({}, item, { durationMin: min }) : item;
      })
    );
  }

  /**
   * Append a level after the last one, doubling its blinds and ante (15 min). If the
   * last level was "No limit", the new level takes that over (the old one keeps its time).
   */
  function appendLevel(timeline) {
    const tl = (timeline || []).slice();
    let last = null;
    for (let i = tl.length - 1; i >= 0; i--) {
      if (tl[i].type === 'level') {
        last = tl[i];
        break;
      }
    }
    const wasUnlimited = !!(last && last.unlimited);
    if (last && wasUnlimited) {
      const idx = tl.indexOf(last);
      tl[idx] = Object.assign({}, last, {
        unlimited: false,
        durationMin: last.durationMin >= 1 ? last.durationMin : 15,
      });
    }
    tl.push({
      id: Defaults.uid('lvl'),
      type: 'level',
      sb: last ? last.sb * 2 : 5,
      bb: last ? last.bb * 2 : 10,
      ante: last && last.ante > 0 ? last.ante * 2 : 0,
      durationMin: 15,
      unlimited: wasUnlimited,
    });
    return normalizeTimeline(tl);
  }

  function isValidOptionalNumber(val) {
    if (val === undefined || val === null) return true;
    if (typeof val !== 'number' && typeof val !== 'string') return false;
    if (typeof val === 'string' && val.trim() === '') return false;
    const num = Number(val);
    return isFinite(num) && num >= 0;
  }

  const EXPORT_FORMAT = 'blindson-tournament';
  const EXPORT_VERSION = 1;
  const MAX_IMPORTED_PLAYERS = 200;
  const NUMERIC_SETTINGS = ['buyIn', 'rebuyCost', 'startingStack', 'rebuyStack', 'bountyValue'];
  const BOOLEAN_SETTINGS = ['progressiveRebuy', 'anteEnabled', 'bountyEnabled', 'warnBeforeBlindsUp'];

  function isNonNegNumber(val) {
    return typeof val === 'number' && isFinite(val) && val >= 0;
  }

  function stripTimelineIds(timeline) {
    return timeline.map(function (item) {
      const copy = Object.assign({}, item);
      delete copy.id;
      return copy;
    });
  }

  /**
   * Everything about a tournament chosen before it starts, as the Export file:
   *   { format, version, exportedAt,
   *     settings: { mode, name, buyIn, rebuyCost, progressiveRebuy, startingStack,
   *                 rebuyStack, anteEnabled, bountyEnabled, bountyValue, warnBeforeBlindsUp,
   *                 payout: { paidPlaces, roundingStep, rules: [{ type, value }] } },
   *     dealer: { player: <name> | null, seat },
   *     players: [{ name, seat }],
   *     timeline: [level / break rows] }
   */
  function buildSetupExport(state) {
    const cfg = state.config;
    const players = state.players || [];
    const dealer = cfg.dealerPlayerId
      ? players.find(function (p) { return p.id === cfg.dealerPlayerId; })
      : null;
    const settings = {
      mode: cfg.mode === 'quick' ? 'quick' : 'tournament',
      name: cfg.name || '',
    };
    NUMERIC_SETTINGS.forEach(function (key) {
      settings[key] = finiteNonNeg(cfg[key], 0);
    });
    BOOLEAN_SETTINGS.forEach(function (key) {
      settings[key] = !!cfg[key];
    });
    const payout = sanitizePayout(cfg.payout);
    settings.payout = {
      paidPlaces: payout.paidPlaces,
      roundingStep: payout.roundingStep,
      rules: payout.rules,
    };
    return {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exportedAt: new Date(Date.now()).toISOString(),
      settings: settings,
      dealer: { player: dealer ? dealer.name : null, seat: cfg.dealerSeat || 5 },
      players: players.map(function (p) {
        return { name: p.name, seat: p.seat || null };
      }),
      timeline: stripTimelineIds(cfg.timeline),
    };
  }

  function validateImportedTimeline(rawTimeline) {
    if (!Array.isArray(rawTimeline) || rawTimeline.length === 0) {
      return { error: 'Missing blind schedule' };
    }
    const maxItems = Defaults.TEXT_LIMITS.maxTimelineItems || 200;
    if (rawTimeline.length > maxItems) {
      return { error: 'Schedule too large (max ' + maxItems + ' rows)' };
    }
    let levelCount = 0;
    for (let i = 0; i < rawTimeline.length; i++) {
      const item = rawTimeline[i];
      if (!isPlainObject(item)) {
        return { error: 'Invalid row in schedule at position ' + (i + 1) };
      }
      if (item.type === 'level') {
        levelCount++;
        if (
          !isValidOptionalNumber(item.sb) ||
          !isValidOptionalNumber(item.bb) ||
          !isValidOptionalNumber(item.ante) ||
          !isValidOptionalNumber(item.durationMin)
        ) {
          return { error: 'Invalid numeric values in level ' + levelCount };
        }
      } else if (item.type === 'break') {
        if (!isValidOptionalNumber(item.durationMin)) {
          return { error: 'Invalid break duration at position ' + (i + 1) };
        }
      } else {
        return { error: 'Unsupported row type at position ' + (i + 1) };
      }
    }
    if (levelCount === 0) {
      return { error: 'Schedule must contain at least one blind level' };
    }
    return { timeline: normalizeTimeline(rawTimeline, { regenerateIds: true }) };
  }

  /**
   * Check a parsed Export file. Returns { ok: true, settings, dealer, players, timeline }
   * with clean values, or { ok: false, error } naming the first problem.
   */
  function validateImportedSetup(parsed) {
    if (!isPlainObject(parsed) || parsed.format !== EXPORT_FORMAT) {
      return { ok: false, error: 'Not a Blindson tournament file' };
    }
    if (parsed.version !== EXPORT_VERSION) {
      return { ok: false, error: 'Unsupported file version: ' + String(parsed.version).slice(0, 10) };
    }

    const raw = parsed.settings;
    if (!isPlainObject(raw)) return { ok: false, error: 'Missing tournament settings' };
    if (raw.mode !== 'quick' && raw.mode !== 'tournament') {
      return { ok: false, error: 'Invalid value for settings.mode' };
    }
    if (typeof raw.name !== 'string') return { ok: false, error: 'Invalid value for settings.name' };
    const settings = {
      mode: raw.mode,
      name: Defaults.sanitizeText(raw.name, Defaults.TEXT_LIMITS.tournamentName),
    };
    for (let i = 0; i < NUMERIC_SETTINGS.length; i++) {
      const key = NUMERIC_SETTINGS[i];
      // The app only works with whole amounts (and pays out a whole pool)
      if (!isNonNegNumber(raw[key]) || !Number.isInteger(raw[key])) return { ok: false, error: 'Invalid value for settings.' + key };
      settings[key] = Math.min(Defaults.TEXT_LIMITS.maxBlindValue, raw[key]);
    }
    for (let i = 0; i < BOOLEAN_SETTINGS.length; i++) {
      const key = BOOLEAN_SETTINGS[i];
      if (typeof raw[key] !== 'boolean') return { ok: false, error: 'Invalid value for settings.' + key };
      settings[key] = raw[key];
    }
    if (settings.mode === 'quick') {
      settings.anteEnabled = false;
      settings.bountyEnabled = false;
    }

    const po = raw.payout;
    if (!isPlainObject(po)) return { ok: false, error: 'Missing settings.payout' };
    if (!(Number.isInteger(po.paidPlaces) && po.paidPlaces >= 1 && po.paidPlaces <= MAX_PAID_PLACES)) {
      return { ok: false, error: 'Invalid value for settings.payout.paidPlaces' };
    }
    if (ROUNDING_STEPS.indexOf(po.roundingStep) === -1) {
      return { ok: false, error: 'Invalid value for settings.payout.roundingStep' };
    }
    if (!Array.isArray(po.rules) || (po.rules.length !== 0 && po.rules.length !== po.paidPlaces)) {
      return { ok: false, error: 'settings.payout.rules must have one rule per paid place' };
    }
    for (let i = 0; i < po.rules.length; i++) {
      const r = po.rules[i];
      if (!cleanPrizeRule(r) || typeof r.value !== 'string') {
        return { ok: false, error: 'Invalid payout rule for place ' + (i + 1) };
      }
    }
    settings.payout = sanitizePayout(po);

    if (!Array.isArray(parsed.players)) return { ok: false, error: 'Missing players list' };
    if (parsed.players.length > MAX_IMPORTED_PLAYERS) {
      return { ok: false, error: 'Too many players (max ' + MAX_IMPORTED_PLAYERS + ')' };
    }
    const players = [];
    const seenNames = Object.create(null);
    for (let i = 0; i < parsed.players.length; i++) {
      const p = parsed.players[i];
      if (!isPlainObject(p) || typeof p.name !== 'string') {
        return { ok: false, error: 'Invalid player at position ' + (i + 1) };
      }
      if (p.seat !== null && !(Number.isInteger(p.seat) && p.seat >= 1)) {
        return { ok: false, error: 'Invalid seat for player ' + (i + 1) };
      }
      const name = Defaults.sanitizeText(p.name, Defaults.TEXT_LIMITS.playerName, 'name');
      const key = normalizePlayerName(name);
      if (!key) return { ok: false, error: 'Player ' + (i + 1) + ' has no name' };
      if (seenNames[key]) return { ok: false, error: 'Duplicate player name: ' + name };
      seenNames[key] = true;
      players.push({ name: name, seat: p.seat });
    }

    const d = parsed.dealer;
    if (!isPlainObject(d) || !(Number.isInteger(d.seat) && d.seat >= 1)) {
      return { ok: false, error: 'Invalid dealer seat' };
    }
    if (d.player !== null && typeof d.player !== 'string') {
      return { ok: false, error: 'Invalid dealer player' };
    }
    const dealerKey = d.player === null ? null : normalizePlayerName(d.player);
    if (dealerKey && !seenNames[dealerKey]) {
      return { ok: false, error: 'Dealer is not in the players list' };
    }
    const dealer = { player: dealerKey ? d.player : null, seat: Math.min(999, d.seat) };

    const tl = validateImportedTimeline(parsed.timeline);
    if (tl.error) return { ok: false, error: tl.error };

    return {
      ok: true,
      settings: settings,
      dealer: dealer,
      players: players,
      timeline: tl.timeline,
    };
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

  function finiteNonNeg(val, fallback) {
    const num = Number(val);
    return val !== null && val !== '' && typeof val !== 'boolean' && isFinite(num) && num >= 0
      ? num
      : fallback;
  }

  function sanitizeSavedPlayers(list) {
    const seen = Object.create(null);
    const out = [];
    (Array.isArray(list) ? list : []).forEach(function (raw) {
      if (!isPlainObject(raw) || !isSafeId(raw.id) || seen[raw.id]) return;
      seen[raw.id] = true;
      const seat = Math.floor(Number(raw.seat));
      const rank = Math.floor(Number(raw.finishRank));
      out.push({
        id: raw.id,
        name: Defaults.sanitizeText(raw.name, Defaults.TEXT_LIMITS.playerName, 'name') || 'Player',
        seat: isFinite(seat) && seat >= 1 ? Math.min(seat, 999) : null,
        status: raw.status === 'eliminated' ? 'eliminated' : 'active',
        rebuys: clampInt(raw.rebuys, 0, 1000000, 0),
        bountiesPaid: clampInt(raw.bountiesPaid, 0, 1000000, 0),
        bountiesWon: clampInt(raw.bountiesWon, 0, 1000000, 0),
        knockedOutBy: isSafeId(raw.knockedOutBy) ? raw.knockedOutBy : null,
        eliminatedAt: finiteNonNeg(raw.eliminatedAt, null),
        finishRank: raw.status === 'eliminated' && isFinite(rank) && rank >= 1 ? rank : null,
      });
    });
    return out;
  }

  const PRIZE_RULE_TYPES = [
    'fraction_total',
    'fraction_rest',
    'percent_total',
    'percent_rest',
    'fixed',
    'remainder',
  ];

  const ROUNDING_STEPS = [0, 1, 5, 10];
  const MAX_PAID_PLACES = 100;

  function cleanPrizeRule(r) {
    if (!isPlainObject(r) || PRIZE_RULE_TYPES.indexOf(r.type) === -1) return null;
    return { type: r.type, value: String(r.value == null ? '' : r.value).slice(0, 20) };
  }

  /**
   * Planned payout from settings: { paidPlaces, roundingStep, rules }. Rules are kept
   * only when there is one valid rule per paid place; otherwise they are empty, which
   * means the standard split.
   */
  function sanitizePayout(raw) {
    const src = isPlainObject(raw) ? raw : {};
    const paidPlaces = clampInt(src.paidPlaces, 1, MAX_PAID_PLACES, 5);
    const step = Number(src.roundingStep);
    const rules = Array.isArray(src.rules) ? src.rules.map(cleanPrizeRule) : [];
    const rulesOk =
      rules.length === paidPlaces && rules.every(function (r) { return r !== null; });
    return {
      paidPlaces: paidPlaces,
      roundingStep: ROUNDING_STEPS.indexOf(step) !== -1 ? step : 10,
      rules: rulesOk ? rules : [],
    };
  }

  // Validate saved Finish-wizard choices; null when unusable
  function sanitizePrizeSetup(raw, players) {
    if (!isPlainObject(raw)) return null;
    const ids = {};
    (players || []).forEach(function (p) {
      ids[p.id] = true;
    });
    const winnerIds = Array.isArray(raw.winnerIds) ? raw.winnerIds : [];
    const rules = Array.isArray(raw.rules) ? raw.rules : [];
    const count = winnerIds.length;
    if (count < 1 || count !== rules.length) return null;
    if (!winnerIds.every(function (id) { return typeof id === 'string' && ids[id]; })) return null;
    const cleanRules = [];
    for (let i = 0; i < rules.length; i++) {
      const r = cleanPrizeRule(rules[i]);
      if (!r) return null;
      cleanRules.push(r);
    }
    const pool = Number(raw.customMainPrizePool);
    return {
      winnerIds: winnerIds.slice(),
      rules: cleanRules,
      roundingStep: finiteNonNeg(raw.roundingStep, 10),
      customMainPrizePool:
        raw.customMainPrizePool === null || !isFinite(pool) || pool < 0 ? null : Math.floor(pool),
    };
  }

  /**
   * Validate a state parsed from localStorage. Returns a safe state, or null when it
   * cannot be used (no usable timeline). Every field the app reads is coerced to the
   * expected type so a damaged or hand-edited save can't crash rendering or resume.
   */
  function sanitizeSavedState(parsed) {
    if (!isPlainObject(parsed) || !isPlainObject(parsed.config)) return null;
    const cfg = parsed.config;
    const timeline = normalizeTimeline(cfg.timeline);
    if (!timeline.some(function (it) { return it.type === 'level'; })) return null;

    const players = sanitizeSavedPlayers(parsed.players);
    const maxSeats = Math.max(10, players.length);
    const config = {
      mode: cfg.mode === 'quick' ? 'quick' : 'tournament',
      name: Defaults.sanitizeText(cfg.name, Defaults.TEXT_LIMITS.tournamentName),
      anteEnabled: cfg.anteEnabled === true,
      bountyEnabled:
        typeof cfg.bountyEnabled === 'boolean'
          ? cfg.bountyEnabled
          : (Number(cfg.bountyValue) || 0) > 0,
      bountyValue: finiteNonNeg(cfg.bountyValue, 0),
      dealerPlayerId: null,
      dealerSeat: clampInt(cfg.dealerSeat, 1, maxSeats, 5),
      buyIn: finiteNonNeg(cfg.buyIn, 0),
      rebuyCost: finiteNonNeg(cfg.rebuyCost, 0),
      progressiveRebuy: !!cfg.progressiveRebuy,
      startingStack: finiteNonNeg(cfg.startingStack, 0),
      rebuyStack: finiteNonNeg(cfg.rebuyStack, finiteNonNeg(cfg.startingStack, 0)),
      warnBeforeBlindsUp: cfg.warnBeforeBlindsUp !== false,
      payout: sanitizePayout(cfg.payout),
      timeline: timeline,
    };
    if (
      typeof cfg.dealerPlayerId === 'string' &&
      players.some(function (p) { return p.id === cfg.dealerPlayerId; })
    ) {
      config.dealerPlayerId = cfg.dealerPlayerId;
    }

    const rawTimer = isPlainObject(parsed.timer) ? parsed.timer : {};
    const currentIndex = clampInt(rawTimer.currentIndex, 0, timeline.length - 1, 0);
    const currentItem = timeline[currentIndex];
    const timer = {
      currentIndex: currentIndex,
      remainingMs: finiteNonNeg(rawTimer.remainingMs, getItemDurationMs(currentItem)),
      inOvertime: rawTimer.inOvertime === true || !!currentItem.unlimited,
      overtimeMs: finiteNonNeg(rawTimer.overtimeMs, 0),
      elapsedTotalMs: finiteNonNeg(rawTimer.elapsedTotalMs, 0),
      lastTickAt: finiteNonNeg(rawTimer.lastTickAt, null),
      lastCountdownSec: null,
    };

    const undoStack = (Array.isArray(parsed.undoStack) ? parsed.undoStack : [])
      .filter(function (snap) {
        return isPlainObject(snap) && Array.isArray(snap.players) && Array.isArray(snap.events);
      })
      .slice(-30)
      .map(function (snap) {
        return {
          label: Defaults.sanitizeText(snap.label, 80) || 'action',
          players: sanitizeSavedPlayers(snap.players),
          events: snap.events.filter(isPlainObject),
          dealerPlayerId: isSafeId(snap.dealerPlayerId) ? snap.dealerPlayerId : null,
          dealerSeat: clampInt(snap.dealerSeat, 1, 999, config.dealerSeat),
        };
      });

    const validStatus = ['setup', 'running', 'paused', 'finished'];
    return {
      version: 1,
      status: validStatus.indexOf(parsed.status) !== -1 ? parsed.status : 'paused',
      startedAt: finiteNonNeg(parsed.startedAt, null),
      config: config,
      players: players,
      events: (Array.isArray(parsed.events) ? parsed.events : []).filter(isPlainObject),
      undoStack: undoStack,
      timer: timer,
      stackCheckups: isPlainObject(parsed.stackCheckups) ? parsed.stackCheckups : {},
      prizeSetup: sanitizePrizeSetup(parsed.prizeSetup, players),
    };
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

  const PERSISTED_STATUSES = ['running', 'paused', 'finished'];

  const Store = {
    state: createEmptyState('tournament'),
    listeners: [],
    // Set when another tab changed the saved game: this tab must stop writing to storage
    readOnly: false,
    // Set while saving fails (storage full or blocked): a reload would lose the game
    saveFailed: false,
    // Setup as it looked before the user touched it (see markSetupUntouched)
    setupBaseline: null,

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
      // Only games that have started are persisted. A setup state is never resumable,
      // and writing it would overwrite a saved game.
      if (this.readOnly || !this.state || PERSISTED_STATUSES.indexOf(this.state.status) === -1) {
        return;
      }
      try {
        localStorage.setItem(Defaults.STORAGE_KEY_STATE, JSON.stringify(this.state));
        if (this.saveFailed) {
          this.saveFailed = false;
          this.emit('save_status');
        }
      } catch (err) {
        console.warn('Unable to save state to localStorage:', err);
        if (!this.saveFailed) {
          this.saveFailed = true;
          this.emit('save_status');
        }
      }
    },

    loadSaved: function () {
      try {
        const raw = localStorage.getItem(Defaults.STORAGE_KEY_STATE);
        if (!raw) return null;
        return sanitizeSavedState(JSON.parse(raw));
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

    /**
     * Record a completed settlement: the game becomes 'finished' and the prize choices
     * are saved, so a reload shows the results instead of a resumable clock.
     */
    markFinished: function (prizeSetup) {
      this.state.status = 'finished';
      this.state.timer.lastTickAt = null;
      this.state.prizeSetup = sanitizePrizeSetup(prizeSetup, this.state.players);
      this.save();
      this.emit('finished');
    },

    // Return a finished game to play (e.g. "Back to Game" from the results)
    reopenFinished: function () {
      if (this.state.status !== 'finished') return;
      this.state.status = 'paused';
      this.state.timer.lastTickAt = null;
      this.save();
      this.emit('pause');
    },

    // ---- Unfinished setup (before Start Game), kept apart from the saved game ----
    _readSetupDrafts: function () {
      try {
        const parsed = JSON.parse(localStorage.getItem(Defaults.STORAGE_KEY_SETUP_DRAFT) || '{}');
        return isPlainObject(parsed) ? parsed : {};
      } catch (err) {
        return {};
      }
    },

    _setupSnapshot: function () {
      return JSON.stringify([this.state.config, this.state.players]);
    },

    // The setup on screen holds nothing worth keeping yet: don't store it until it changes
    markSetupUntouched: function () {
      this.setupBaseline = this._setupSnapshot();
    },

    isSetupUntouched: function () {
      return this.setupBaseline !== null && this.setupBaseline === this._setupSnapshot();
    },

    /**
     * Remember the setup being filled in (settings, players, schedule, payout plan).
     * Returns false only when the browser refused to store it.
     */
    saveSetupDraft: function () {
      if (!this.state || this.state.status !== 'setup') return true;
      const mode = this.state.config.mode === 'quick' ? 'quick' : 'tournament';
      const drafts = this._readSetupDrafts();
      if (!drafts[mode] && this.isSetupUntouched()) return true;
      drafts[mode] = {
        savedAt: Date.now(),
        config: this.state.config,
        players: this.state.players,
      };
      try {
        localStorage.setItem(Defaults.STORAGE_KEY_SETUP_DRAFT, JSON.stringify(drafts));
        return true;
      } catch (err) {
        console.warn('Unable to save the setup draft:', err);
        return false;
      }
    },

    /**
     * Switch the setup screen to the other mode. Each mode keeps its own unfinished
     * setup: the current one is stored and the other one brought back. Without a stored
     * one, what was entered so far carries over (a blank setup just becomes the other
     * mode's blank setup). Returns true when the setup now shown needs no storing until
     * it is edited (it is blank, or a copy of the stored one).
     */
    switchSetupMode: function (mode) {
      const target = mode === 'quick' ? 'quick' : 'tournament';
      if (this.state.config.mode === target) return false;
      if (!this.saveSetupDraft()) {
        // Nothing can be stored: keep everything in this one setup
        this.state.config.mode = target;
        return false;
      }
      if (this.restoreSetupDraft(target)) return false;
      if (this.isSetupUntouched()) {
        this.resetForMode(target);
      } else {
        this.state.config.mode = target;
      }
      return true;
    },

    // Countdown setting chosen on the home screen: for new games and unfinished setups
    setWarnDefault: function (enabled) {
      Blindson.Audio.setWarnDefault(enabled);
      const drafts = this._readSetupDrafts();
      const modes = Object.keys(drafts).filter(function (mode) {
        return isPlainObject(drafts[mode]) && isPlainObject(drafts[mode].config);
      });
      if (modes.length === 0) return;
      modes.forEach(function (mode) {
        drafts[mode].config.warnBeforeBlindsUp = !!enabled;
      });
      try {
        localStorage.setItem(Defaults.STORAGE_KEY_SETUP_DRAFT, JSON.stringify(drafts));
      } catch (err) {
        console.warn('Unable to update the setup draft:', err);
      }
    },

    /**
     * Load the unfinished setup for `mode` into the store (cleaned like a saved game).
     * Returns true when there was one to restore.
     */
    restoreSetupDraft: function (mode) {
      const key = mode === 'quick' ? 'quick' : 'tournament';
      const draft = this._readSetupDrafts()[key];
      if (!isPlainObject(draft) || !isPlainObject(draft.config)) return false;
      const restored = sanitizeSavedState({
        status: 'setup',
        config: Object.assign({}, draft.config, { mode: key }),
        players: draft.players,
      });
      if (!restored) return false;
      restored.players.forEach(function (p) {
        p.status = 'active';
        p.rebuys = 0;
        p.bountiesPaid = 0;
        p.bountiesWon = 0;
        p.knockedOutBy = null;
        p.eliminatedAt = null;
        p.finishRank = null;
      });
      this.setState(restored, 'reset', true);
      return true;
    },

    clearSetupDraft: function (mode) {
      const drafts = this._readSetupDrafts();
      delete drafts[mode === 'quick' ? 'quick' : 'tournament'];
      try {
        if (Object.keys(drafts).length) {
          localStorage.setItem(Defaults.STORAGE_KEY_SETUP_DRAFT, JSON.stringify(drafts));
        } else {
          localStorage.removeItem(Defaults.STORAGE_KEY_SETUP_DRAFT);
        }
      } catch (err) {
        // ignore
      }
    },

    resetForMode: function (mode) {
      const fresh = createEmptyState(mode);
      if (Blindson.Audio) fresh.config.warnBeforeBlindsUp = Blindson.Audio.getWarnDefault();
      this.setState(fresh, 'reset', true);
    },

    // ---- Custom Presets ----
    getCustomPresets: function () {
      try {
        const raw = localStorage.getItem(Defaults.STORAGE_KEY_PRESETS);
        const list = raw ? JSON.parse(raw) : [];
        // Skip damaged entries so they can't break the setup screen
        return (Array.isArray(list) ? list : [])
          .filter(function (p) {
            return (
              isPlainObject(p) &&
              isSafeId(p.id) &&
              Array.isArray(p.timeline) &&
              p.timeline.some(function (it) { return isPlainObject(it) && it.type === 'level'; })
            );
          })
          .map(function (p) {
            return {
              id: p.id,
              name:
                Defaults.sanitizeText(p.name, Defaults.TEXT_LIMITS.tournamentName, 'text') ||
                'Custom Structure',
              builtIn: false,
              timeline: p.timeline,
            };
          });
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
      try {
        localStorage.setItem(Defaults.STORAGE_KEY_PRESETS, JSON.stringify(list));
      } catch (err) {
        console.warn('Unable to save the preset:', err);
        return null; // storage full or blocked
      }
      return preset;
    },

    // Returns false when the browser refused to store the change
    deleteCustomPreset: function (id) {
      const list = this.getCustomPresets().filter(function (p) {
        return p.id !== id;
      });
      try {
        localStorage.setItem(Defaults.STORAGE_KEY_PRESETS, JSON.stringify(list));
        return true;
      } catch (err) {
        console.warn('Unable to delete the preset:', err);
        return false;
      }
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
      // Players keep their seats when others go out, so a seat above the active count
      // (e.g. seat 12 with 9 left) still exists
      const highestSeat = players.reduce(function (max, p) {
        return p.status === 'active' ? Math.max(max, p.seat || 0) : max;
      }, dealer ? this.state.config.dealerSeat || 0 : 0);
      return Math.max(10, activeCount + extraEliminatedDealerSeat, highestSeat);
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

    /**
     * Finish ranks follow elimination order: the most recently eliminated player ranks
     * just below the players still active, the first one out ranks last. Recomputing
     * them (rather than storing a counter at elimination time) keeps ranks unique when
     * late entries join or eliminated players re-enter.
     */
    _recomputeFinishRanks: function () {
      const players = this.state.players;
      const activeCount = players.filter(function (p) {
        return p.status === 'active';
      }).length;
      players
        .filter(function (p) {
          return p.status !== 'active';
        })
        .sort(function (a, b) {
          const timeDiff = (b.eliminatedAt || 0) - (a.eliminatedAt || 0);
          if (timeDiff !== 0) return timeDiff;
          return (a.finishRank || 0) - (b.finishRank || 0);
        })
        .forEach(function (p, idx) {
          p.finishRank = activeCount + idx + 1;
        });
      players.forEach(function (p) {
        if (p.status === 'active') p.finishRank = null;
      });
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
      // A fixed dealer keeps their seat even if the rest now fit at a smaller table
      const dealerSeat = clampInt(
        cfg.dealerSeat,
        1,
        dealer ? Math.max(tableSize, this.getTableSeatCount(true)) : tableSize,
        5
      );
      cfg.dealerSeat = dealerSeat;

      const availableSeats = [];
      for (let s = 1; s <= tableSize; s++) {
        if (dealer && s === dealerSeat) continue;
        availableSeats.push(s);
      }

      // Fisher-Yates shuffle of available table spaces (1..10, or 1..X if >10 seated)
      for (let i = availableSeats.length - 1; i > 0; i--) {
        const j = Defaults.randomInt(i + 1);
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
          this.getTableSeatCount(true),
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
      this._recomputeFinishRanks();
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

    /**
     * Replace the game being set up with a file accepted by validateImportedSetup:
     * settings, schedule, players with their seats and the fixed dealer. Starts from a
     * blank setup (nothing of the old one survives) and replaces the stored unfinished
     * setup with the imported one. A saved game is not touched: Start Game asks first.
     */
    applyImportedSetup: function (imported) {
      const previousMode = this.state && this.state.config ? this.state.config.mode : null;
      this.state = createEmptyState(imported.settings.mode);
      const cfg = this.state.config;
      Object.keys(imported.settings).forEach(function (key) {
        cfg[key] = imported.settings[key];
      });
      cfg.timeline = normalizeTimeline(imported.timeline);

      const list = imported.players.map(function (p) {
        return createPlayer(p.name, null);
      });
      const maxSeat = Math.max(10, list.length);
      const dealerKey = normalizePlayerName(imported.dealer.player);
      const dealer = dealerKey
        ? list.find(function (p) { return normalizePlayerName(p.name) === dealerKey; })
        : null;
      const dealerSeat = clampInt(imported.dealer.seat, 1, maxSeat, 5);
      const taken = {};
      if (dealer) {
        dealer.seat = dealerSeat;
        taken[dealerSeat] = true;
      }
      // Keep the saved seats when they fit and don't clash; seat the rest in order
      const needSeat = [];
      list.forEach(function (p, idx) {
        if (p === dealer) return;
        const seat = imported.players[idx].seat;
        if (seat >= 1 && seat <= maxSeat && !taken[seat]) {
          p.seat = seat;
          taken[seat] = true;
        } else {
          needSeat.push(p);
        }
      });
      needSeat.forEach(function (p) {
        let s = 1;
        while (taken[s]) s++;
        p.seat = s;
        taken[s] = true;
      });

      this.state.players = list;
      cfg.dealerPlayerId = dealer ? dealer.id : null;
      cfg.dealerSeat = dealerSeat;
      this._sortPlayersBySeat();

      if (previousMode) this.clearSetupDraft(previousMode);
      this.clearSetupDraft(cfg.mode);
      this.saveSetupDraft();
      this.emit('players');
    },

    removePlayerSetup: function (playerId) {
      const cfg = this.state.config;
      if (cfg.dealerPlayerId === playerId) {
        cfg.dealerPlayerId = null;
      }
      this.state.players = this.state.players.filter(function (p) {
        return p.id !== playerId;
      });

      // Everyone else keeps their seat (so a random seat draw survives removing a
      // no-show). Only seats that no longer fit the smaller table, or clash, move.
      const maxSeat = this.getTableSeatCount(false);
      const dealer = this.getDealerPlayer();
      if (dealer) {
        cfg.dealerSeat = clampInt(cfg.dealerSeat, 1, maxSeat, 5);
        dealer.seat = cfg.dealerSeat;
      }
      const taken = {};
      if (dealer) taken[dealer.seat] = true;
      const needSeat = [];
      this.state.players.forEach(function (p) {
        if (dealer && p.id === dealer.id) return;
        if (p.seat >= 1 && p.seat <= maxSeat && !taken[p.seat]) {
          taken[p.seat] = true;
        } else {
          needSeat.push(p);
        }
      });
      needSeat.forEach(function (p) {
        let s = 1;
        while (taken[s]) s++;
        p.seat = s;
        taken[s] = true;
      });

      this._sortPlayersBySeat();
      this.save();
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
        victim.status = 'eliminated';
        victim.knockedOutBy = killer ? killer.id : null;
        victim.eliminatedAt = Date.now();
        this._recomputeFinishRanks();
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

      player.status = 'eliminated';
      player.knockedOutBy = null;
      player.eliminatedAt = Date.now();
      this._recomputeFinishRanks();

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
        this._recomputeFinishRanks();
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

    /**
     * What the clock screen shows as the planned end, for wall-clock time `now`:
     *   remainingMs     time left on the schedule (until the final level starts when
     *                   that level has no limit, else until the last level ends)
     *   endsAt          now + remainingMs, as a timestamp
     *   untilFinalLevel the schedule ends in an unlimited level
     *   overtime        nothing planned is left (final level reached / time ran out)
     * While paused the end moves later in real time, so callers refresh it with `now`.
     */
    getPlannedEnd: function (now) {
      const tl = this.state.config.timeline;
      const remainingMs = this.getRemainingPlannedMs();
      const current = tl[this.state.timer.currentIndex];
      const inOvertime = !!this.state.timer.inOvertime || !!(current && current.unlimited);
      return {
        remainingMs: remainingMs,
        endsAt: now + remainingMs,
        untilFinalLevel: tl.some(function (it) { return it.unlimited; }),
        overtime: inOvertime && remainingMs <= 0,
      };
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
      const rebuyStack =
        cfg.rebuyStack === undefined || cfg.rebuyStack === null
          ? startingStack
          : Math.max(0, Number(cfg.rebuyStack) || 0);
      const totalChips = totalPlayers * startingStack + totalRebuys * rebuyStack;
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
    validateTimeline: validateTimeline,
    fillLevelDurations: fillLevelDurations,
    appendLevel: appendLevel,
    sanitizePayout: sanitizePayout,
    ROUNDING_STEPS: ROUNDING_STEPS,
    MAX_PAID_PLACES: MAX_PAID_PLACES,
    validateImportedSetup: validateImportedSetup,
    buildSetupExport: buildSetupExport,
    createEmptyState: createEmptyState,
    createPlayer: createPlayer,
    getItemDurationMs: getItemDurationMs,
    getNextRebuyCost: getNextRebuyCost,
    getPlayerRebuyTotal: getPlayerRebuyTotal,
    isBountyEnabled: isBountyEnabled,
    getEffectiveBountyValue: getEffectiveBountyValue,
  };
})(window);
