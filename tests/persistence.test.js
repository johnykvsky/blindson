'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useApp } = require('./helpers/load-app');

const KEY = 'blindson_active_state_v1';
const PRESETS_KEY = 'blindson_custom_presets_v1';

function savedGame(app, status) {
  const { Store, B } = app();
  Store.state = B.State.createEmptyState('tournament');
  Store.state.status = status || 'paused';
  ['Ann', 'Bob', 'Cid'].forEach((n) => Store.addPlayer(n));
  Store.save();
  return Store;
}

describe('saving', () => {
  const app = useApp();

  it('only started games are saved', () => {
    const { Store, B, storage } = app();
    Store.state = B.State.createEmptyState('tournament');
    Store.save();
    assert.equal(storage.getItem(KEY), null);
    ['running', 'paused', 'finished'].forEach((status) => {
      Store.state.status = status;
      Store.save();
      assert.equal(JSON.parse(storage.getItem(KEY)).status, status);
    });
  });

  it('setting up a new game never overwrites the saved game', () => {
    const Store = savedGame(app);
    const before = app().storage.getItem(KEY);
    Store.resetForMode('tournament');
    Store.addPlayer('New');
    Store.setDealer(Store.state.players[0].id, 3);
    Store.removePlayerSetup(Store.state.players[0].id);
    Store.state.config.warnBeforeBlindsUp = false;
    Store.save();
    assert.equal(app().storage.getItem(KEY), before);
  });

  it('a read-only tab never writes', () => {
    const Store = savedGame(app);
    const before = app().storage.getItem(KEY);
    Store.readOnly = true;
    Store.recordRebuy(Store.state.players[0].id);
    Store.save();
    assert.equal(app().storage.getItem(KEY), before);
  });

  it('a full storage quota does not throw', () => {
    const Store = savedGame(app);
    app().storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    assert.doesNotThrow(() => Store.save());
    assert.match(app().warnings.join('\n'), /Unable to save state/);
  });

  it('a failing save is flagged once, and cleared when saving works again', () => {
    const Store = savedGame(app);
    const reasons = [];
    Store.subscribe((_s, reason) => reasons.push(reason));
    const realSetItem = app().storage.setItem;
    app().storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    Store.save();
    Store.save();
    assert.equal(Store.saveFailed, true);
    assert.deepEqual(reasons, ['save_status']);
    app().storage.setItem = realSetItem;
    Store.save();
    assert.equal(Store.saveFailed, false);
    assert.deepEqual(reasons, ['save_status', 'save_status']);
  });

  it('clearSaved removes the saved game', () => {
    const Store = savedGame(app);
    Store.clearSaved();
    assert.equal(Store.loadSaved(), null);
  });
});

describe('loading saved games', () => {
  const app = useApp();

  it('round-trips a saved game', () => {
    const Store = savedGame(app, 'running');
    Store.state.players[0].rebuys = 2;
    Store.state.timer.currentIndex = 3;
    Store.save();
    const loaded = Store.loadSaved();
    assert.equal(loaded.status, 'running');
    assert.equal(loaded.players.length, 3);
    assert.equal(loaded.players[0].rebuys, 2);
    assert.equal(loaded.timer.currentIndex, 3);
    assert.equal(loaded.config.timeline.length, Store.state.config.timeline.length);
  });

  it('returns null for missing, unparsable or unusable saves', () => {
    const { Store, storage } = app();
    assert.equal(Store.loadSaved(), null);
    for (const raw of ['{bad json', 'null', '[]', '{"config":{}}', '{"config":{"timeline":[]}}', '{"config":{"timeline":[{"type":"break"}]}}']) {
      storage.setItem(KEY, raw);
      assert.equal(Store.loadSaved(), null, raw);
    }
    assert.match(app().warnings.join('\n'), /Unable to load saved state/);
  });

  it('repairs damaged fields instead of crashing', () => {
    const { Store, storage } = app();
    storage.setItem(
      KEY,
      JSON.stringify({
        status: 'weird',
        config: { timeline: [{ type: 'level', sb: 1, bb: 2 }], buyIn: 'x', dealerPlayerId: 'plr-nobody', mode: 'evil' },
        timer: 'not an object',
        players: [
          { id: 'plr-1', name: '<b>Ann</b>', seat: '<img>', rebuys: '3', status: 'eliminated', finishRank: 2 },
          { id: 'plr-1', name: 'Duplicate' },
          { id: '<bad>', name: 'Bad id' },
          'junk',
        ],
        events: 'x',
        undoStack: [{ players: 'x' }, { label: 'ok', players: [], events: [] }],
        stackCheckups: [],
      })
    );
    const s = Store.loadSaved();
    assert.equal(s.status, 'paused');
    assert.equal(s.config.mode, 'tournament');
    assert.equal(s.config.buyIn, 0);
    assert.equal(s.config.dealerPlayerId, null);
    assert.equal(s.players.length, 1);
    assert.deepEqual(
      [s.players[0].name, s.players[0].seat, s.players[0].rebuys, s.players[0].finishRank],
      ['bAnnb', null, 3, 2]
    );
    assert.equal(s.timer.currentIndex, 0);
    assert.equal(s.timer.remainingMs, 15 * 60000);
    assert.deepEqual(s.events, []);
    assert.equal(s.undoStack.length, 1);
    assert.deepEqual(s.stackCheckups, {});
  });

  it('clamps the timer index and keeps a missing rebuy stack equal to the starting stack', () => {
    const { Store, storage } = app();
    storage.setItem(
      KEY,
      JSON.stringify({
        status: 'paused',
        config: { timeline: [{ type: 'level', sb: 1, bb: 2 }, { type: 'level', sb: 2, bb: 4 }], startingStack: 2500 },
        timer: { currentIndex: 99, remainingMs: -5, overtimeMs: 'x' },
        players: [],
      })
    );
    const s = Store.loadSaved();
    assert.equal(s.timer.currentIndex, 1);
    assert.equal(s.timer.overtimeMs, 0);
    assert.equal(s.config.rebuyStack, 2500);
  });
});

describe('finished games', () => {
  const app = useApp();

  function finish(Store) {
    const ids = Store.state.players.map((p) => p.id);
    Store.markFinished({
      winnerIds: ids.slice(0, 2),
      rules: [{ type: 'percent_total', value: '60' }, { type: 'remainder', value: '' }],
      roundingStep: 10,
      customMainPrizePool: 25,
    });
    return ids;
  }

  it('markFinished saves the status and prize choices', () => {
    const Store = savedGame(app);
    const ids = finish(Store);
    const loaded = Store.loadSaved();
    assert.equal(loaded.status, 'finished');
    assert.deepEqual([...loaded.prizeSetup.winnerIds], ids.slice(0, 2));
    assert.equal(loaded.prizeSetup.customMainPrizePool, 25);
    assert.equal(loaded.prizeSetup.rules[0].type, 'percent_total');
  });

  it('invalid saved prize choices are dropped', () => {
    const Store = savedGame(app);
    finish(Store);
    const raw = JSON.parse(app().storage.getItem(KEY));
    const variants = [
      (p) => (p.winnerIds = ['plr-unknown', p.winnerIds[1]]),
      (p) => (p.rules = [p.rules[0]]),
      (p) => (p.rules[0].type = 'steal'),
      (p) => (p.winnerIds = []),
    ];
    variants.forEach((mutate) => {
      const copy = JSON.parse(JSON.stringify(raw));
      mutate(copy.prizeSetup);
      app().storage.setItem(KEY, JSON.stringify(copy));
      assert.equal(Store.loadSaved().prizeSetup, null);
    });
  });

  it('reopenFinished returns the game to paused', () => {
    const Store = savedGame(app);
    finish(Store);
    Store.reopenFinished();
    assert.equal(Store.state.status, 'paused');
    assert.equal(Store.loadSaved().status, 'paused');
    Store.reopenFinished(); // no-op when not finished
    assert.equal(Store.state.status, 'paused');
  });
});

describe('custom presets', () => {
  const app = useApp();

  it('saves, lists after the built-ins, and deletes presets', () => {
    const { Store, B } = app();
    const preset = Store.saveCustomPreset('  Deep <Stack>  ', B.Defaults.createDefaultTimeline());
    assert.equal(preset.name, 'Deep Stack');
    assert.equal(preset.builtIn, false);
    const all = Store.getAllPresets();
    assert.equal(all.length, 4);
    assert.equal(all[3].id, preset.id);
    Store.deleteCustomPreset(preset.id);
    assert.equal(Store.getAllPresets().length, 3);
  });

  it('an unnamed preset gets a default name', () => {
    const { Store, B } = app();
    assert.equal(Store.saveCustomPreset('<>', B.Defaults.createDefaultTimeline()).name, 'Custom Structure');
  });

  it('ignores corrupted preset storage', () => {
    const { Store, storage } = app();
    storage.setItem(PRESETS_KEY, '{oops');
    assert.deepEqual(Store.getCustomPresets(), []);
    storage.setItem(PRESETS_KEY, '{"not":"a list"}');
    assert.deepEqual(Store.getCustomPresets(), []);
  });
});

describe('store events', () => {
  const app = useApp();

  it('subscribers get the reason; unsubscribe works; a failing listener is isolated', () => {
    const { Store } = app();
    const reasons = [];
    const originalError = console.error;
    console.error = () => {};
    try {
      Store.subscribe(() => {
        throw new Error('boom');
      });
      const off = Store.subscribe((_s, r) => reasons.push(r));
      Store.emit('a');
      off();
      Store.emit('b');
    } finally {
      console.error = originalError;
    }
    assert.deepEqual(reasons, ['a']);
  });
});

describe('unfinished setup drafts', () => {
  const app = useApp();
  const DRAFT_KEY = 'blindson_setup_draft_v1';

  function fillSetup(Store, B, mode, name) {
    Store.state = B.State.createEmptyState(mode);
    Store.state.config.name = name;
    Store.state.config.buyIn = 25;
    Store.state.config.payout = { paidPlaces: 2, roundingStep: 5, rules: [] };
    ['Ann', 'Bob'].forEach((n) => Store.addPlayer(n));
  }

  it('saves the setup and restores it, per mode, without touching the saved game', () => {
    const { Store, B, storage } = app();
    fillSetup(Store, B, 'tournament', 'Draft Night');
    Store.saveSetupDraft();
    fillSetup(Store, B, 'quick', 'ignored');
    Store.saveSetupDraft();
    assert.equal(storage.getItem(KEY), null);

    Store.resetForMode('tournament');
    assert.equal(Store.restoreSetupDraft('tournament'), true);
    assert.equal(Store.state.status, 'setup');
    assert.equal(Store.state.config.mode, 'tournament');
    assert.equal(Store.state.config.name, 'Draft Night');
    assert.equal(Store.state.config.buyIn, 25);
    assert.deepEqual(Store.state.config.payout, { paidPlaces: 2, roundingStep: 5, rules: [] });
    assert.deepEqual(Store.state.players.map((p) => [p.name, p.seat]), [['Ann', 1], ['Bob', 2]]);

    Store.resetForMode('quick');
    assert.equal(Store.restoreSetupDraft('quick'), true);
    assert.equal(Store.state.config.mode, 'quick');
  });

  it('only setups are saved as drafts', () => {
    const { Store, B, storage } = app();
    fillSetup(Store, B, 'tournament', 'x');
    Store.state.status = 'running';
    Store.saveSetupDraft();
    assert.equal(storage.getItem(DRAFT_KEY), null);
  });

  it('clearing one mode keeps the other', () => {
    const { Store, B, storage } = app();
    fillSetup(Store, B, 'tournament', 'T');
    Store.saveSetupDraft();
    fillSetup(Store, B, 'quick', 'Q');
    Store.saveSetupDraft();
    Store.clearSetupDraft('tournament');
    assert.equal(Store.restoreSetupDraft('tournament'), false);
    assert.equal(Store.restoreSetupDraft('quick'), true);
    Store.clearSetupDraft('quick');
    assert.equal(storage.getItem(DRAFT_KEY), null);
  });

  it('a damaged or missing draft is ignored', () => {
    const { Store, storage } = app();
    assert.equal(Store.restoreSetupDraft('tournament'), false);
    storage.setItem(DRAFT_KEY, '{not json');
    assert.equal(Store.restoreSetupDraft('tournament'), false);
    storage.setItem(DRAFT_KEY, JSON.stringify({ tournament: { config: { timeline: [] } } }));
    assert.equal(Store.restoreSetupDraft('tournament'), false);
  });

  it('restored players are fresh entries even if the draft says otherwise', () => {
    const { Store, storage } = app();
    storage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        tournament: {
          config: { timeline: [{ type: 'level', sb: 1, bb: 2 }] },
          players: [{ id: 'p1', name: 'Ann', seat: 3, status: 'eliminated', rebuys: 4, finishRank: 2 }],
        },
      })
    );
    assert.equal(Store.restoreSetupDraft('tournament'), true);
    assert.deepEqual(
      Store.state.players.map((p) => [p.name, p.seat, p.status, p.rebuys, p.finishRank]),
      [['Ann', 3, 'active', 0, null]]
    );
  });
});

describe('presets when storage refuses', () => {
  const app = useApp();

  it('saving or deleting a preset reports failure instead of throwing', () => {
    const { Store, B, storage } = app();
    const tl = B.State.normalizeTimeline([{ type: 'level', sb: 1, bb: 2 }]);
    const kept = Store.saveCustomPreset('Kept', tl);
    assert.ok(kept);
    const real = storage.setItem;
    storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    assert.equal(Store.saveCustomPreset('Lost', tl), null);
    assert.equal(Store.deleteCustomPreset(kept.id), false);
    storage.setItem = real;
    assert.deepEqual(Store.getCustomPresets().map((p) => p.name), ['Kept']);
    assert.equal(Store.deleteCustomPreset(kept.id), true);
    assert.deepEqual(Store.getCustomPresets(), []);
  });
});
