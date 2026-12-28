'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useApp } = require('./helpers/load-app');

describe('Defaults.sanitizeText', () => {
  const app = useApp();
  const sanitize = (raw, max, mode) => app().B.Defaults.sanitizeText(raw, max, mode);

  it('keeps letters from any script', () => {
    assert.equal(sanitize('Łukasz Żółć', 32, 'name'), 'Łukasz Żółć');
    assert.equal(sanitize('Дмитрий', 32, 'name'), 'Дмитрий');
    assert.equal(sanitize('李雷', 32, 'name'), '李雷');
    assert.equal(sanitize('José', 32, 'name'), 'José');
  });

  it('removes markup and invisible control characters', () => {
    assert.equal(sanitize('<script>alert(1)</script>', 60, 'name'), 'scriptalert(1)script');
    assert.equal(sanitize('a​b‮c\u0000d', 32, 'name'), 'abcd');
    assert.equal(sanitize('"quoted" & <b>', 60, 'name'), 'quoted b');
  });

  it('maps typographic punctuation to plain characters', () => {
    assert.equal(sanitize('O’Brien — Jr.', 32, 'name'), "O'Brien - Jr.");
    assert.equal(sanitize('Wait…', 32, 'text'), 'Wait...');
  });

  it('collapses whitespace, trims and truncates to the limit', () => {
    assert.equal(sanitize('  Ann   Lee  ', 32, 'name'), 'Ann Lee');
    assert.equal(sanitize('abcdefghij', 5, 'name'), 'abcde');
    assert.equal(sanitize('abcd efgh', 5, 'name'), 'abcd');
  });

  it('allows the extra punctuation of text mode but not in names', () => {
    assert.equal(sanitize('Fri & Sat: 2/3 + more!?', 60, 'text'), 'Fri & Sat: 2/3 + more!?');
    assert.equal(sanitize('Fri & Sat: 2/3', 60, 'name'), 'Fri Sat 23');
  });

  it('keeps list delimiters only in name_list mode', () => {
    const { stripUnsafeChars } = app().B.Defaults;
    assert.equal(stripUnsafeChars('Ann, Bob;\nCid', 'name_list'), 'Ann, Bob;\nCid');
    assert.equal(stripUnsafeChars('Ann, Bob;\nCid', 'name'), 'Ann BobCid');
  });

  it('treats null and undefined as empty', () => {
    assert.equal(sanitize(null, 10), '');
    assert.equal(sanitize(undefined, 10), '');
  });
});

describe('Defaults.randomInt', () => {
  const app = useApp();

  it('returns 0 for bounds of 1 or less', () => {
    const { randomInt } = app().B.Defaults;
    assert.equal(randomInt(0), 0);
    assert.equal(randomInt(1), 0);
    assert.equal(randomInt(-5), 0);
    assert.equal(randomInt('abc'), 0);
  });

  it('stays within [0, bound) and reaches every value', () => {
    const { randomInt } = app().B.Defaults;
    const seen = new Set();
    for (let i = 0; i < 2000; i++) {
      const v = randomInt(7);
      assert.ok(Number.isInteger(v) && v >= 0 && v < 7, String(v));
      seen.add(v);
    }
    assert.equal(seen.size, 7);
  });
});

describe('Defaults helpers', () => {
  const app = useApp();

  it('uid() produces unique, safe ids with the given prefix', () => {
    const { uid } = app().B.Defaults;
    const ids = new Set();
    for (let i = 0; i < 500; i++) {
      const id = uid('plr');
      assert.match(id, /^plr-[a-z0-9]+-[a-z0-9]+$/);
      ids.add(id);
    }
    assert.equal(ids.size, 500);
  });

  it('getRandomBreakNote() avoids excluded notes while others remain', () => {
    const { getRandomBreakNote, BREAK_NOTES } = app().B.Defaults;
    const exclude = BREAK_NOTES.slice(0, BREAK_NOTES.length - 1);
    for (let i = 0; i < 20; i++) {
      assert.equal(getRandomBreakNote(exclude), BREAK_NOTES[BREAK_NOTES.length - 1]);
    }
    // everything excluded -> still returns a note
    assert.ok(BREAK_NOTES.includes(getRandomBreakNote(BREAK_NOTES)));
  });

  it('default timeline has 10 levels, 2 breaks, increasing blinds and distinct notes', () => {
    const tl = app().B.Defaults.createDefaultTimeline();
    const levels = tl.filter((x) => x.type === 'level');
    const breaks = tl.filter((x) => x.type === 'break');
    assert.equal(levels.length, 10);
    assert.equal(breaks.length, 2);
    assert.notEqual(breaks[0].note, breaks[1].note);
    for (let i = 1; i < levels.length; i++) {
      assert.ok(levels[i].bb > levels[i - 1].bb);
      assert.ok(levels[i].sb <= levels[i].bb);
    }
    assert.equal(tl[tl.length - 1].type, 'level');
  });

  it('default config syncs rebuy cost/stack with buy-in/starting stack', () => {
    const cfg = app().B.Defaults.createDefaultConfig('tournament');
    assert.equal(cfg.mode, 'tournament');
    assert.equal(cfg.rebuyCost, cfg.buyIn);
    assert.equal(cfg.rebuyStack, cfg.startingStack);
    assert.equal(cfg.warnBeforeBlindsUp, true);
    assert.equal(app().B.Defaults.createDefaultConfig('quick').mode, 'quick');
  });

  it('built-in presets all have a playable schedule', () => {
    const { B } = app();
    const presets = B.Defaults.createBuiltInPresets();
    assert.equal(presets.length, 3);
    presets.forEach((p) => {
      assert.equal(p.builtIn, true);
      const tl = B.State.normalizeTimeline(p.timeline);
      assert.deepEqual(B.State.validateTimeline(tl), [], p.name);
    });
  });
});

describe('Audio preferences', () => {
  const app = useApp({ storage: { blindson_audio_prefs_v1: '{"muted":true,"volume":0.4}' } });

  it('loads saved preferences', () => {
    const { Audio } = app().B;
    assert.equal(Audio.isMuted(), true);
    assert.equal(Audio.getVolume(), 0.4);
  });

  it('raising the volume unmutes; values are clamped and saved', () => {
    const { Audio } = app().B;
    Audio.setVolume(5);
    assert.equal(Audio.getVolume(), 1);
    assert.equal(Audio.isMuted(), false);
    Audio.setVolume(-1);
    assert.equal(Audio.getVolume(), 0);
    Audio.setMuted(true);
    assert.deepEqual(JSON.parse(app().storage.getItem('blindson_audio_prefs_v1')), {
      muted: true,
      volume: 0,
      warnBeforeBlindsUp: true,
    });
  });
});
