'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useApp, plain } = require('./helpers/load-app');

// A tournament set up with every option changed from its default
function configuredSetup(app) {
  const { Store, B } = app();
  Store.state = B.State.createEmptyState('tournament');
  const cfg = Store.state.config;
  Object.assign(cfg, {
    name: 'Friday Night',
    anteEnabled: true,
    bountyEnabled: true,
    bountyValue: 7,
    buyIn: 25,
    rebuyCost: 20,
    progressiveRebuy: true,
    startingStack: 5000,
    rebuyStack: 3000,
    warnBeforeBlindsUp: false,
    payout: {
      paidPlaces: 3,
      roundingStep: 5,
      rules: [
        { type: 'percent_total', value: '50' },
        { type: 'fraction_rest', value: '3/5' },
        { type: 'remainder', value: '' },
      ],
    },
  });
  cfg.timeline = B.State.normalizeTimeline([
    { type: 'level', sb: 25, bb: 50, ante: 5, durationMin: 12 },
    { type: 'break', label: 'Pizza', durationMin: 15, note: 'Order early' },
    { type: 'level', sb: 50, bb: 100, ante: 10, durationMin: 12, unlimited: true },
  ]);
  ['Ann', 'Bob', 'Cid', 'Dee'].forEach((n) => Store.addPlayer(n));
  Store.shuffleSeats();
  Store.setDealer(Store.state.players.find((p) => p.name === 'Cid').id, 7);
  return Store;
}

// What a user sees in setup, ignoring generated ids
function setupView(state) {
  const dealer = state.players.find((p) => p.id === state.config.dealerPlayerId);
  const cfg = Object.assign({}, state.config);
  delete cfg.dealerPlayerId;
  cfg.timeline = cfg.timeline.map((it) => {
    const c = Object.assign({}, it);
    delete c.id;
    return c;
  });
  return plain({
    config: cfg,
    dealer: dealer ? dealer.name : null,
    players: state.players.map((p) => ({ name: p.name, seat: p.seat })),
  });
}

function roundTrip(app, exported) {
  const { Store, B } = app();
  const file = JSON.parse(JSON.stringify(exported));
  Store.state = B.State.createEmptyState('tournament');
  const res = B.State.validateImportedSetup(file);
  assert.equal(res.ok, true, res.error);
  Store.applyImportedSetup(res);
  return Store.state;
}

// A minimal valid file; `patch` changes or removes (undefined) top-level parts
function file(app, patch) {
  const { B } = app();
  const base = B.State.buildSetupExport(B.State.createEmptyState('tournament'));
  base.players = [{ name: 'Ann', seat: 1 }, { name: 'Bob', seat: 2 }];
  base.timeline = [{ type: 'level', sb: 1, bb: 2, durationMin: 10 }];
  return JSON.parse(JSON.stringify(Object.assign(base, patch || {})));
}

describe('tournament setup export / import', () => {
  const app = useApp();

  it('exports a versioned file with settings, dealer, players and schedule', () => {
    const Store = configuredSetup(app);
    const exported = app().B.State.buildSetupExport(Store.state);
    assert.equal(exported.format, 'blindson-tournament');
    assert.equal(exported.version, 1);
    assert.equal(typeof exported.exportedAt, 'string');
    assert.deepEqual(exported.dealer, { player: 'Cid', seat: 7 });
    assert.equal(exported.settings.buyIn, 25);
    assert.equal(exported.players.length, 4);
    exported.timeline.forEach((row) => assert.equal('id' in row, false));
  });

  it('round-trips every setting, the players with seats, the dealer and the schedule', () => {
    const Store = configuredSetup(app);
    const before = setupView(Store.state);
    const exported = app().B.State.buildSetupExport(Store.state);
    const after = setupView(roundTrip(app, exported));
    assert.deepEqual(after, before);
  });

  it('imported players get fresh ids and are ready to play', () => {
    const Store = configuredSetup(app);
    const oldIds = Store.state.players.map((p) => p.id);
    const exported = app().B.State.buildSetupExport(Store.state);
    const state = roundTrip(app, exported);
    state.players.forEach((p) => {
      assert.equal(oldIds.includes(p.id), false);
      assert.equal(p.status, 'active');
      assert.equal(p.rebuys, 0);
    });
    assert.equal(state.players.find((p) => p.id === state.config.dealerPlayerId).seat, 7);
  });

  it('replaces the players already in setup', () => {
    configuredSetup(app);
    const { Store, B } = app();
    Store.applyImportedSetup(B.State.validateImportedSetup(file(app)));
    assert.deepEqual(Store.state.players.map((p) => p.name), ['Ann', 'Bob']);
    assert.equal(Store.state.config.dealerPlayerId, null);
  });

  it('does not write to storage while setting up', () => {
    const Store = configuredSetup(app);
    const exported = app().B.State.buildSetupExport(Store.state);
    roundTrip(app, exported);
    assert.equal(app().storage.getItem('blindson_active_state_v1'), null);
  });

  it('seats players whose seats clash or do not fit the table', () => {
    const { Store, B } = app();
    const res = B.State.validateImportedSetup(
      file(app, {
        players: [
          { name: 'Ann', seat: 3 },
          { name: 'Bob', seat: null },
          { name: 'Cid', seat: 3 },
          { name: 'Dee', seat: 99 },
        ],
        dealer: { player: null, seat: 4 },
      })
    );
    assert.equal(res.ok, true, res.error);
    Store.applyImportedSetup(res);
    const seats = Store.state.players.map((p) => [p.name, p.seat]);
    assert.deepEqual(seats, [['Bob', 1], ['Cid', 2], ['Ann', 3], ['Dee', 4]]);
    assert.equal(Store.state.config.dealerSeat, 4);
  });

  it('a quick-blinds file turns off ante and bounty', () => {
    const { Store, B } = app();
    const f = file(app);
    Object.assign(f.settings, { mode: 'quick', anteEnabled: true, bountyEnabled: true });
    Store.applyImportedSetup(B.State.validateImportedSetup(f));
    assert.equal(Store.state.config.mode, 'quick');
    assert.equal(Store.state.config.anteEnabled, false);
    assert.equal(Store.state.config.bountyEnabled, false);
  });

  it('rejects anything that is not a complete current-format file', () => {
    const { B } = app();
    const tl = file(app).timeline;
    const settings = (patch) => Object.assign(file(app).settings, patch);
    const bad = [
      null,
      42,
      tl, // bare schedule array (old format)
      { name: 'x', anteEnabled: true, timeline: tl }, // old schedule-only export
      file(app, { format: 'something-else' }),
      file(app, { version: 2 }),
      file(app, { settings: undefined }),
      file(app, { settings: settings({ buyIn: -5 }) }),
      file(app, { settings: settings({ startingStack: '1000' }) }),
      file(app, { settings: settings({ bountyEnabled: 'yes' }) }),
      file(app, { settings: settings({ mode: 'cash' }) }),
      file(app, { settings: settings({ warnBeforeBlindsUp: undefined }) }),
      file(app, { players: undefined }),
      file(app, { players: 'Ann, Bob' }),
      file(app, { players: ['Ann'] }),
      file(app, { players: [{ name: '  ', seat: 1 }] }),
      file(app, { players: [{ name: 'Ann', seat: 1 }, { name: 'ann', seat: 2 }] }),
      file(app, { players: [{ name: 'Ann', seat: 0 }] }),
      file(app, { players: Array.from({ length: 201 }, (_, i) => ({ name: 'P' + i, seat: null })) }),
      file(app, { settings: settings({ payout: undefined }) }),
      file(app, { settings: settings({ payout: { paidPlaces: 0, roundingStep: 10, rules: [] } }) }),
      file(app, { settings: settings({ payout: { paidPlaces: 101, roundingStep: 10, rules: [] } }) }),
      file(app, { settings: settings({ payout: { paidPlaces: 3, roundingStep: 7, rules: [] } }) }),
      file(app, {
        settings: settings({
          payout: { paidPlaces: 2, roundingStep: 10, rules: [{ type: 'remainder', value: '' }] },
        }),
      }),
      file(app, {
        settings: settings({
          payout: {
            paidPlaces: 1,
            roundingStep: 10,
            rules: [{ type: 'everything', value: '' }],
          },
        }),
      }),
      file(app, { dealer: undefined }),
      file(app, { dealer: { player: null, seat: 0 } }),
      file(app, { dealer: { player: 'Zed', seat: 3 } }),
      file(app, { timeline: [] }),
      file(app, { timeline: [{ type: 'break', durationMin: 5 }] }),
      file(app, { timeline: [{ type: 'level', sb: 'abc', bb: 2 }] }),
      file(app, { timeline: [{ type: 'level', sb: -1, bb: 2 }] }),
      file(app, { timeline: [{ type: 'level', sb: 1, bb: 2 }, { type: 'chips' }] }),
      file(app, { timeline: [{ type: 'level', sb: 1, bb: 2 }, 'row'] }),
      file(app, { timeline: Array.from({ length: 201 }, () => ({ type: 'level', sb: 1, bb: 2 })) }),
    ];
    bad.forEach((input, i) => {
      const res = B.State.validateImportedSetup(input);
      assert.equal(res.ok, false, 'case ' + i + ': ' + JSON.stringify(input).slice(0, 80));
      assert.equal(typeof res.error, 'string');
    });
  });

  it('exports and imports the planned payout', () => {
    const Store = configuredSetup(app);
    const exported = app().B.State.buildSetupExport(Store.state);
    assert.deepEqual(exported.settings.payout, {
      paidPlaces: 3,
      roundingStep: 5,
      rules: [
        { type: 'percent_total', value: '50' },
        { type: 'fraction_rest', value: '3/5' },
        { type: 'remainder', value: '' },
      ],
    });
    const state = roundTrip(app, exported);
    assert.deepEqual(state.config.payout, exported.settings.payout);
  });

  it('a payout without rules (standard split) is accepted', () => {
    const { B } = app();
    const f = file(app);
    f.settings.payout = { paidPlaces: 4, roundingStep: 0, rules: [] };
    const res = B.State.validateImportedSetup(f);
    assert.equal(res.ok, true, res.error);
    assert.deepEqual(res.settings.payout, { paidPlaces: 4, roundingStep: 0, rules: [] });
  });

  it('regenerates schedule ids on import', () => {
    const { B } = app();
    const res = B.State.validateImportedSetup(
      file(app, { timeline: [{ id: 'lvl-1', type: 'level', sb: 1, bb: 2 }] })
    );
    assert.equal(res.ok, true);
    assert.notEqual(res.timeline[0].id, 'lvl-1');
  });
});

describe('saved game keeps the whole tournament', () => {
  const app = useApp();

  it('keeps the planned payout, and cleans up a damaged one', () => {
    const Store = configuredSetup(app);
    Store.state.status = 'paused';
    Store.save();
    assert.equal(Store.loadSaved().config.payout.paidPlaces, 3);
    assert.equal(Store.loadSaved().config.payout.rules.length, 3);

    const { sanitizePayout } = app().B.State;
    const std = { paidPlaces: 5, roundingStep: 10, rules: [] };
    assert.deepEqual(sanitizePayout(undefined), std);
    assert.deepEqual(sanitizePayout('x'), std);
    // rules that don't match the paid places fall back to the standard split
    assert.deepEqual(
      sanitizePayout({ paidPlaces: 2, roundingStep: 1, rules: [{ type: 'remainder' }] }),
      { paidPlaces: 2, roundingStep: 1, rules: [] }
    );
    assert.deepEqual(
      sanitizePayout({ paidPlaces: 999, roundingStep: 3, rules: null }),
      { paidPlaces: 100, roundingStep: 10, rules: [] }
    );
    assert.deepEqual(
      sanitizePayout({ paidPlaces: 1, roundingStep: 5, rules: [{ type: 'remainder', value: null }] }),
      { paidPlaces: 1, roundingStep: 5, rules: [{ type: 'remainder', value: '' }] }
    );
  });

  it('a save from before payouts existed loads with the default payout', () => {
    const Store = configuredSetup(app);
    Store.state.status = 'paused';
    delete Store.state.config.payout;
    Store.save();
    assert.deepEqual(Store.loadSaved().config.payout, { paidPlaces: 5, roundingStep: 10, rules: [] });
  });

  it('a running tournament with rebuys, knockouts, a break checkup and results survives a reload', () => {
    const Store = configuredSetup(app);
    const { B, storage } = app();
    Store.state.status = 'running';
    Store.state.startedAt = 1700000000000;
    Store.state.timer.currentIndex = 1;
    Store.state.timer.remainingMs = 123456;
    Store.state.timer.elapsedTotalMs = 999000;
    const [ann, bob] = Store.state.players;
    Store.recordRebuy(ann.id);
    Store.recordRebuy(ann.id);
    Store.recordKnockout(bob.id, ann.id, false);
    Store.state.stackCheckups = { [Store.state.config.timeline[1].id]: { at: 1, stacks: { a: 1 } } };
    Store.save();

    const before = plain(Store.state);
    const loaded = Store.loadSaved();
    // lastCountdownSec is transient and reset on load
    before.timer.lastCountdownSec = null;
    assert.deepEqual(plain(loaded), before);
    assert.equal(loaded.players.find((p) => p.id === ann.id).rebuys, 2);
    assert.ok(storage.getItem('blindson_active_state_v1'));
    const savedBob = loaded.players.find((p) => p.id === bob.id);
    assert.equal(savedBob.status, 'eliminated');
    assert.equal(savedBob.knockedOutBy, ann.id);
    assert.ok(loaded.events.length >= 3);
    assert.ok(loaded.undoStack.length >= 3);
  });

  it('a finished tournament keeps its prize choices after a reload', () => {
    const Store = configuredSetup(app);
    Store.state.status = 'paused';
    const ids = Store.state.players.map((p) => p.id);
    const prizeSetup = {
      winnerIds: [ids[0], ids[1]],
      rules: [{ type: 'percent_total', value: '70' }, { type: 'remainder', value: '' }],
      roundingStep: 5,
      customMainPrizePool: 200,
    };
    Store.markFinished(prizeSetup);
    const loaded = Store.loadSaved();
    assert.equal(loaded.status, 'finished');
    assert.deepEqual(plain(loaded.prizeSetup), prizeSetup);
    assert.equal(loaded.config.name, 'Friday Night');
  });
});

describe('import and browser storage', () => {
  const app = useApp();
  const DRAFT_KEY = 'blindson_setup_draft_v1';
  const drafts = () => JSON.parse(app().storage.getItem(DRAFT_KEY) || '{}');

  it('import starts from a blank setup and replaces the stored one', () => {
    const { Store, B } = app();
    configuredSetup(app);
    Store.state.events = [{ type: 'leftover' }];
    Store.state.stackCheckups = { x: {} };
    Store.saveSetupDraft();
    assert.equal(drafts().tournament.config.name, 'Friday Night');

    const f = file(app);
    f.settings.name = 'Imported';
    Store.applyImportedSetup(B.State.validateImportedSetup(f));
    assert.equal(Store.state.status, 'setup');
    assert.deepEqual(Store.state.events, []);
    assert.deepEqual(Store.state.stackCheckups, {});
    assert.deepEqual(Store.state.players.map((p) => p.name), ['Ann', 'Bob']);
    const stored = drafts().tournament;
    assert.equal(stored.config.name, 'Imported');
    assert.deepEqual(stored.players.map((p) => p.name), ['Ann', 'Bob']);
  });

  it('importing a quick file from tournament setup clears the old tournament setup', () => {
    const { Store, B } = app();
    configuredSetup(app);
    Store.saveSetupDraft();
    const f = file(app);
    f.settings.mode = 'quick';
    Store.applyImportedSetup(B.State.validateImportedSetup(f));
    assert.deepEqual(Object.keys(drafts()), ['quick']);
    assert.equal(Store.restoreSetupDraft('tournament'), false);
  });

  it('import never touches a saved game', () => {
    const { Store, B, storage } = app();
    configuredSetup(app);
    Store.state.status = 'paused';
    Store.save();
    const savedGame = storage.getItem('blindson_active_state_v1');
    Store.applyImportedSetup(B.State.validateImportedSetup(file(app)));
    assert.equal(storage.getItem('blindson_active_state_v1'), savedGame);
  });
});

describe('import edge cases', () => {
  const app = useApp();

  it('accepts names that match built-in object properties', () => {
    const { B, Store } = app();
    const file = B.State.buildSetupExport(Store.state);
    file.players = [{ name: 'constructor', seat: 1 }, { name: '__proto__', seat: 2 }];
    assert.equal(B.State.validateImportedSetup(file).ok, true);
    file.players.push({ name: 'Constructor', seat: 3 });
    assert.match(B.State.validateImportedSetup(file).error, /Duplicate/);
  });

  it('rejects amounts that are not whole numbers', () => {
    const { B, Store } = app();
    const file = B.State.buildSetupExport(Store.state);
    file.settings.buyIn = 2.5;
    assert.equal(B.State.validateImportedSetup(file).error, 'Invalid value for settings.buyIn');
  });
});
