(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});

  const TEXT_LIMITS = {
    playerName: 32,
    tournamentName: 60,
    breakLabel: 32,
    breakNote: 80,
    maxTimelineItems: 200,
    maxImportBytes: 100 * 1024,
    maxBlindValue: 1000000000,
    maxDurationMin: 1440,
  };

  const BREAK_NOTES = [
    'Refill drinks & practice poker face',
    'Blame the dealer for a few minutes',
    'Stretch legs, hide your tells',
    'Bathroom break - no peeking at decks',
    'Grab snacks before the river hurts again',
    'Time to complain about bad beats',
    'Hydrate & rethink that bluff',
    'Shuffle snacks, rest the poker face',
    'Cool down from that last river card',
    'Refuel - your chips will still be here',
  ];

  const TRANSLITERATE_MAP = {
    '\u00DF': 'ss',
    '\u1E9E': 'SS',
    '\u00C6': 'AE',
    '\u00E6': 'ae',
    '\u0152': 'OE',
    '\u0153': 'oe',
    '\u00D8': 'O',
    '\u00F8': 'o',
    '\u0141': 'L',
    '\u0142': 'l',
    '\u0110': 'D',
    '\u0111': 'd',
    '\u00D0': 'D',
    '\u00F0': 'd',
    '\u00DE': 'TH',
    '\u00FE': 'th',
    '\u2013': '-',
    '\u2014': '-',
    '\u2212': '-',
    '\u2018': "'",
    '\u2019': "'",
    '\u201A': "'",
    '\u2026': '...',
    '\u00A0': ' ',
  };

  function transliterateToAscii(raw) {
    let str = String(raw == null ? '' : raw);
    str = str.replace(
      /[\u00DF\u1E9E\u00C6\u00E6\u0152\u0153\u00D8\u00F8\u0141\u0142\u0110\u0111\u00D0\u00F0\u00DE\u00FE\u2013\u2014\u2212\u2018\u2019\u201A\u2026\u00A0]/g,
      function (ch) {
        return TRANSLITERATE_MAP[ch] || '';
      }
    );
    if (typeof str.normalize === 'function') {
      str = str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }
    return str;
  }

  // Typographic punctuation is mapped to plain equivalents; letters are kept as-is.
  const PUNCTUATION_MAP = {
    '\u2013': '-',
    '\u2014': '-',
    '\u2212': '-',
    '\u2018': "'",
    '\u2019': "'",
    '\u201A': "'",
    '\u2026': '...',
    '\u00A0': ' ',
  };

  const UNICODE_PATTERNS = {
    name: /[^\p{L}\p{M}\p{N} .'\-_#()]/gu,
    name_list: /[^\p{L}\p{M}\p{N} .'\-_#(),;\n]/gu,
    text: /[^\p{L}\p{M}\p{N} .,'\-_&#!?:/()+]/gu,
  };

  // Older engines without Unicode property escapes fall back to ASCII transliteration
  let supportsUnicodeProps = true;
  try {
    new RegExp('\\p{L}', 'u');
  } catch (err) {
    supportsUnicodeProps = false;
  }

  /**
   * Strict character filter. Letters, combining marks and digits from any script are
   * allowed (so names like "Łukasz", "Дмитрий" or "李雷" survive); markup characters,
   * control characters and other symbols are removed.
   * mode:
   * - 'name':       player names (letters, digits, space, . ' - _ # ( ))
   * - 'name_list':  setup player paste field (same as 'name' plus , ; \n delimiters)
   * - 'text':       tournament name, preset name, break label/note
   */
  function stripUnsafeChars(raw, mode) {
    const key = mode === 'name' ? 'name' : mode === 'name_list' || mode === true ? 'name_list' : 'text';
    if (!supportsUnicodeProps) {
      const ascii = transliterateToAscii(raw);
      if (key === 'name') return ascii.replace(/[^A-Za-z0-9 .'\-_#()]/g, '');
      if (key === 'name_list') return ascii.replace(/[^A-Za-z0-9 .'\-_#(),;\n]/g, '');
      return ascii.replace(/[^A-Za-z0-9 .,'\-_&#!?:/()+]/g, '');
    }
    let str = String(raw == null ? '' : raw);
    if (typeof str.normalize === 'function') str = str.normalize('NFC');
    str = str.replace(/[\u2013\u2014\u2212\u2018\u2019\u201A\u2026\u00A0]/g, function (ch) {
      return PUNCTUATION_MAP[ch] || '';
    });
    return str.replace(UNICODE_PATTERNS[key], '');
  }

  function sanitizeText(raw, maxLen, mode) {
    let str = stripUnsafeChars(raw, mode || 'text').replace(/\s+/g, ' ').trim();
    if (typeof maxLen === 'number' && maxLen > 0 && str.length > maxLen) {
      str = str.slice(0, maxLen).trim();
    }
    return str;
  }

  /**
   * Cryptographically secure unbiased random integer in [0, maxExclusive).
   * Uses Web Crypto API (crypto.getRandomValues) with rejection sampling to
   * eliminate modulo bias, falling back to Math.random() if unavailable.
   */
  function randomInt(maxExclusive) {
    const bound = Math.floor(Number(maxExclusive) || 0);
    if (bound <= 1) return 0;

    const cryptoObj = global.crypto || global.msCrypto;
    if (
      cryptoObj &&
      typeof cryptoObj.getRandomValues === 'function' &&
      typeof Uint32Array === 'function'
    ) {
      const range = 0x100000000; // 2^32
      const limit = range - (range % bound);
      const buf = new Uint32Array(1);
      let x;
      do {
        cryptoObj.getRandomValues(buf);
        x = buf[0];
      } while (x >= limit);
      return x % bound;
    }

    return Math.floor(Math.random() * bound);
  }

  function getRandomBreakNote(excludeNotes) {
    const excluded = {};
    (excludeNotes || []).forEach(function (n) {
      const key = sanitizeText(n, TEXT_LIMITS.breakNote).toLowerCase();
      if (key) excluded[key] = true;
    });
    const candidates = BREAK_NOTES.filter(function (note) {
      return !excluded[note.toLowerCase()];
    });
    const pool = candidates.length > 0 ? candidates : BREAK_NOTES;
    return pool[randomInt(pool.length)];
  }

  function uid(prefix) {
    return (
      prefix +
      '-' +
      Math.random().toString(36).slice(2, 8) +
      '-' +
      Date.now().toString(36)
    );
  }

  function createDefaultTimeline() {
    const breakNote1 = getRandomBreakNote();
    const breakNote2 = getRandomBreakNote([breakNote1]);
    return [
      { id: 'lvl-1', type: 'level', sb: 5, bb: 10, ante: 0, durationMin: 10, unlimited: false },
      { id: 'lvl-2', type: 'level', sb: 10, bb: 20, ante: 0, durationMin: 15, unlimited: false },
      { id: 'lvl-3', type: 'level', sb: 25, bb: 50, ante: 0, durationMin: 10, unlimited: false },
      { id: 'lvl-4', type: 'level', sb: 50, bb: 100, ante: 0, durationMin: 15, unlimited: false },
      { id: 'brk-1', type: 'break', label: 'Break 1', durationMin: 10, note: breakNote1 },
      { id: 'lvl-5', type: 'level', sb: 100, bb: 200, ante: 25, durationMin: 10, unlimited: false },
      { id: 'lvl-6', type: 'level', sb: 150, bb: 300, ante: 25, durationMin: 15, unlimited: false },
      { id: 'lvl-7', type: 'level', sb: 200, bb: 400, ante: 50, durationMin: 10, unlimited: false },
      { id: 'lvl-8', type: 'level', sb: 250, bb: 500, ante: 50, durationMin: 15, unlimited: false },
      { id: 'brk-2', type: 'break', label: 'Break 2', durationMin: 10, note: breakNote2 },
      { id: 'lvl-9', type: 'level', sb: 500, bb: 1000, ante: 100, durationMin: 10, unlimited: false },
      { id: 'lvl-10', type: 'level', sb: 1000, bb: 2000, ante: 200, durationMin: 15, unlimited: false },
    ];
  }

  function createDefaultConfig(mode) {
    return {
      mode: mode || 'tournament', // 'quick' | 'tournament'
      name: 'Home Poker Night',
      anteEnabled: false,
      bountyEnabled: false,
      bountyValue: 5, // per KO, paid by hand when knocked out (used when bountyEnabled is true)
      dealerPlayerId: null, // fixed dealer player ID (excluded from seat shuffle)
      dealerSeat: 5, // fixed table seat (1..max(10, players)) for dealer
      buyIn: 10,
      rebuyCost: 10,
      progressiveRebuy: false,
      startingStack: 1000,
      rebuyStack: 1000, // chips received per rebuy (synced with starting stack until changed)
      warnBeforeBlindsUp: true, // 5s warning before blinds go up (enabled by default)
      // Planned prize split, used to start the Finish wizard (still editable there).
      // rules: one { type, value } per paid place; empty = standard split.
      payout: { paidPlaces: 5, roundingStep: 10, rules: [] },
      timeline: createDefaultTimeline(),
    };
  }

  function createBuiltInPresets() {
    return [
      {
        id: 'preset-default',
        name: 'Default 10-Level (2 Breaks)',
        builtIn: true,
        timeline: createDefaultTimeline(),
      },
      {
        id: 'preset-default-no-breaks',
        name: 'Default 10-Level (No Breaks)',
        builtIn: true,
        timeline: createDefaultTimeline().filter(function (item) {
          return item.type === 'level';
        }),
      },
      {
        id: 'preset-turbo',
        name: 'Turbo Night (8 min levels)',
        builtIn: true,
        timeline: [
          { id: 't-1', type: 'level', sb: 5, bb: 10, ante: 0, durationMin: 8, unlimited: false },
          { id: 't-2', type: 'level', sb: 10, bb: 20, ante: 0, durationMin: 8, unlimited: false },
          { id: 't-3', type: 'level', sb: 25, bb: 50, ante: 0, durationMin: 8, unlimited: false },
          { id: 't-4', type: 'level', sb: 50, bb: 100, ante: 10, durationMin: 8, unlimited: false },
          { id: 't-b1', type: 'break', label: 'Quick Break', durationMin: 5, note: getRandomBreakNote() },
          { id: 't-5', type: 'level', sb: 100, bb: 200, ante: 25, durationMin: 8, unlimited: false },
          { id: 't-6', type: 'level', sb: 200, bb: 400, ante: 50, durationMin: 8, unlimited: false },
          { id: 't-7', type: 'level', sb: 500, bb: 1000, ante: 100, durationMin: 8, unlimited: false },
          { id: 't-8', type: 'level', sb: 1000, bb: 2000, ante: 200, durationMin: 8, unlimited: false },
        ],
      },
    ];
  }

  Blindson.Defaults = {
    APP_VERSION: 'v0.1.0',
    STORAGE_KEY_STATE: 'blindson_active_state_v1',
    STORAGE_KEY_PRESETS: 'blindson_custom_presets_v1',
    STORAGE_KEY_AUDIO: 'blindson_audio_prefs_v1',
    STORAGE_KEY_THEME: 'blindson_theme_v1',
    STORAGE_KEY_TIPS: 'blindson_tips_v1',
    // Unfinished setups (before Start Game), one per mode; never the saved game
    STORAGE_KEY_SETUP_DRAFT: 'blindson_setup_draft_v1',
    TEXT_LIMITS: TEXT_LIMITS,
    BREAK_NOTES: BREAK_NOTES,
    transliterateToAscii: transliterateToAscii,
    stripUnsafeChars: stripUnsafeChars,
    sanitizeText: sanitizeText,
    randomInt: randomInt,
    getRandomBreakNote: getRandomBreakNote,
    uid: uid,
    createDefaultTimeline: createDefaultTimeline,
    createDefaultConfig: createDefaultConfig,
    createBuiltInPresets: createBuiltInPresets,
  };
})(window);
