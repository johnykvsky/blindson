'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useApp } = require('./helpers/load-app');

// Fresh tournament with the given players; status 'running' unless told otherwise
function setup(app, names, opts) {
  const o = opts || {};
  const { Store, B } = app();
  Store.state = B.State.createEmptyState(o.mode || 'tournament');
  Object.assign(Store.state.config, o.config || {});
  Store.state.status = o.status || 'running';
  (names || []).forEach((n) => Store.addPlayer(n, false));
  return Store;
}

const byName = (Store, name) => Store.state.players.find((p) => p.name === name);
const seats = (Store) => Object.fromEntries(Store.state.players.map((p) => [p.name, p.seat]));

describe('adding and removing players', () => {
  const app = useApp();

  it('adds sanitized names in seat order and rejects duplicates case-insensitively', () => {
    const Store = setup(app, []);
    assert.ok(Store.addPlayer('  Ann  '));
    assert.ok(Store.addPlayer('Bob'));
    assert.equal(Store.addPlayer('ann'), null);
    assert.equal(Store.addPlayer('<>'), null);
    assert.deepEqual(seats(Store), { Ann: 1, Bob: 2 });
    assert.equal(Store.hasPlayerName('BOB'), true);
    assert.equal(Store.hasPlayerName(''), false);
  });

  it('late entries are undoable and logged', () => {
    const Store = setup(app, ['Ann']);
    Store.addPlayer('Late', true);
    assert.equal(Store.state.events.at(-1).type, 'late_entry');
    assert.equal(Store.state.undoStack.length, 1);
    assert.equal(Store.undoLastAction(), 'Add player Late');
    assert.equal(byName(Store, 'Late'), undefined);
  });

  it('removing a player in setup keeps everyone else in their seat', () => {
    const Store = setup(app, ['A', 'B', 'C', 'D', 'E'], { status: 'setup' });
    Store.shuffleSeats();
    const before = seats(Store);
    Store.removePlayerSetup(byName(Store, 'C').id);
    const after = seats(Store);
    assert.equal(after.C, undefined);
    ['A', 'B', 'D', 'E'].forEach((n) => assert.equal(after[n], before[n], n));
  });

  it('removing the dealer clears the fixed dealer', () => {
    const Store = setup(app, ['A', 'B', 'C'], { status: 'setup' });
    Store.setDealer(byName(Store, 'B').id, 7);
    Store.removePlayerSetup(byName(Store, 'B').id);
    assert.equal(Store.state.config.dealerPlayerId, null);
  });

  it('seats beyond a shrinking table are moved into free seats', () => {
    const names = Array.from({ length: 12 }, (_, i) => 'P' + (i + 1));
    const Store = setup(app, names, { status: 'setup' });
    assert.equal(byName(Store, 'P12').seat, 12);
    Store.removePlayerSetup(byName(Store, 'P1').id);
    Store.removePlayerSetup(byName(Store, 'P2').id);
    const used = Store.state.players.map((p) => p.seat);
    assert.equal(new Set(used).size, used.length);
    used.forEach((s) => assert.ok(s >= 1 && s <= 10, String(s)));
  });
});

describe('seats and dealer', () => {
  const app = useApp();

  it('shuffleSeats gives unique seats within the table', () => {
    const Store = setup(app, ['A', 'B', 'C', 'D'], { status: 'setup' });
    for (let i = 0; i < 20; i++) {
      Store.shuffleSeats();
      const s = Store.state.players.map((p) => p.seat);
      assert.equal(new Set(s).size, 4);
      s.forEach((x) => assert.ok(x >= 1 && x <= 10));
    }
  });

  it('the fixed dealer keeps their seat through shuffles', () => {
    const Store = setup(app, ['A', 'B', 'C', 'D', 'E']);
    Store.setDealer(byName(Store, 'C').id, 6);
    for (let i = 0; i < 20; i++) {
      assert.equal(Store.shuffleActiveSeats(), true);
      assert.equal(byName(Store, 'C').seat, 6);
      const others = Store.state.players.filter((p) => p.name !== 'C').map((p) => p.seat);
      assert.ok(!others.includes(6));
    }
  });

  it('setDealer swaps seats with the player already sitting there', () => {
    const Store = setup(app, ['A', 'B', 'C']);
    Store.setDealer(byName(Store, 'A').id, 3, { pushUndo: true });
    assert.deepEqual(seats(Store), { A: 3, B: 2, C: 1 });
    assert.equal(Store.getDealerPlayer().name, 'A');
    Store.undoLastAction();
    assert.equal(Store.state.config.dealerPlayerId, null);
    assert.deepEqual(seats(Store), { A: 1, B: 2, C: 3 });
  });

  it('setDealer(null) clears the dealer; unknown ids are rejected', () => {
    const Store = setup(app, ['A', 'B']);
    Store.setDealer(byName(Store, 'A').id, 4);
    assert.equal(Store.setDealer(null, 2), true);
    assert.equal(Store.state.config.dealerPlayerId, null);
    assert.equal(Store.state.config.dealerSeat, 2);
    assert.equal(Store.setDealer('plr-missing', 3), false);
  });

  it('shuffling active seats needs two players and is undoable', () => {
    const Store = setup(app, ['A']);
    assert.equal(Store.shuffleActiveSeats(), false);
    Store.addPlayer('B');
    assert.equal(Store.shuffleActiveSeats(), true);
    assert.equal(Store.state.events.at(-1).type, 'shuffle_seats');
    assert.equal(Store.undoLastAction(), 'Shuffle players');
  });
});

describe('knockouts, outs and rebuys', () => {
  const app = useApp();

  it('a knockout eliminates and pays the bounty only when bounties are on', () => {
    const Store = setup(app, ['A', 'B', 'C'], { config: { bountyEnabled: true, bountyValue: 5 } });
    assert.equal(Store.recordKnockout(byName(Store, 'A').id, byName(Store, 'B').id, false), true);
    const a = byName(Store, 'A');
    assert.equal(a.status, 'eliminated');
    assert.equal(a.knockedOutBy, byName(Store, 'B').id);
    assert.equal(a.bountiesPaid, 1);
    assert.equal(byName(Store, 'B').bountiesWon, 1);
    assert.equal(Store.state.events.at(-1).type, 'knockout');
    // already out
    assert.equal(Store.recordKnockout(a.id, byName(Store, 'B').id, false), false);
  });

  it('no bounty changes hands without bounties or without an eliminator', () => {
    const Store = setup(app, ['A', 'B', 'C']);
    Store.recordKnockout(byName(Store, 'A').id, byName(Store, 'B').id, false);
    assert.equal(byName(Store, 'B').bountiesWon, 0);
    Store.state.config.bountyEnabled = true;
    Store.state.config.bountyValue = 5;
    Store.recordKnockout(byName(Store, 'C').id, null, false);
    assert.equal(byName(Store, 'C').bountiesPaid, 0);
  });

  it('bounties never count in Quick Blinds mode', () => {
    const Store = setup(app, ['A', 'B'], { mode: 'quick', config: { bountyEnabled: true, bountyValue: 5 } });
    Store.recordKnockout(byName(Store, 'A').id, byName(Store, 'B').id, false);
    assert.equal(byName(Store, 'B').bountiesWon, 0);
  });

  it('KO + immediate rebuy keeps the player active with one more rebuy', () => {
    const Store = setup(app, ['A', 'B'], { config: { bountyEnabled: true, bountyValue: 5 } });
    Store.recordKnockout(byName(Store, 'A').id, byName(Store, 'B').id, true);
    const a = byName(Store, 'A');
    assert.equal(a.status, 'active');
    assert.equal(a.rebuys, 1);
    assert.equal(a.bountiesPaid, 1);
    assert.equal(Store.state.events.at(-1).type, 'ko_rebuy');
  });

  it('markPlayerOut eliminates without an eliminator', () => {
    const Store = setup(app, ['A', 'B']);
    assert.equal(Store.markPlayerOut(byName(Store, 'A').id), true);
    assert.equal(byName(Store, 'A').status, 'eliminated');
    assert.equal(byName(Store, 'A').knockedOutBy, null);
    assert.equal(Store.markPlayerOut(byName(Store, 'A').id), false);
    assert.equal(Store.markPlayerOut('plr-missing'), false);
  });

  it('re-entering returns the player to their old seat when it is free', () => {
    const Store = setup(app, ['A', 'B', 'C']);
    const a = byName(Store, 'A');
    Store.markPlayerOut(a.id);
    Store.recordRebuy(a.id);
    assert.equal(a.status, 'active');
    assert.equal(a.seat, 1);
    assert.equal(a.rebuys, 1);
    assert.equal(a.finishRank, null);
  });

  it('re-entering moves to a free seat when the old one was taken', () => {
    const Store = setup(app, ['A', 'B', 'C']);
    const a = byName(Store, 'A');
    Store.markPlayerOut(a.id);
    Store.addPlayer('D'); // takes free seat 1
    assert.equal(byName(Store, 'D').seat, 1);
    Store.recordRebuy(a.id);
    assert.equal(a.seat, 4);
  });

  it('finish ranks stay unique with late entries and re-entries', () => {
    const Store = setup(app, ['A', 'B', 'C', 'D']);
    Store.markPlayerOut(byName(Store, 'A').id);
    app().clock.advance(1000);
    Store.addPlayer('E', true);
    Store.markPlayerOut(byName(Store, 'B').id);
    assert.equal(byName(Store, 'A').finishRank, 5);
    assert.equal(byName(Store, 'B').finishRank, 4);
    app().clock.advance(1000);
    Store.recordRebuy(byName(Store, 'A').id);
    assert.equal(byName(Store, 'A').finishRank, null);
    assert.equal(byName(Store, 'B').finishRank, 5);
    app().clock.advance(1000);
    Store.markPlayerOut(byName(Store, 'C').id);
    const ranks = Store.state.players.filter((p) => p.finishRank).map((p) => p.finishRank);
    assert.deepEqual(ranks.sort(), [4, 5]);
  });

  it('undo restores players, events and dealer; the stack keeps the last 30', () => {
    const Store = setup(app, ['A', 'B', 'C']);
    const snapshot = JSON.stringify(Store.state.players);
    Store.recordRebuy(byName(Store, 'A').id);
    Store.markPlayerOut(byName(Store, 'B').id);
    Store.undoLastAction();
    Store.undoLastAction();
    assert.equal(JSON.stringify(Store.state.players), snapshot);
    assert.equal(Store.undoLastAction(), null);
    for (let i = 0; i < 40; i++) Store.recordRebuy(byName(Store, 'C').id);
    assert.equal(Store.state.undoStack.length, 30);
  });
});

describe('rebuy and bounty money', () => {
  const app = useApp();

  it('flat and progressive rebuy costs', () => {
    const { getNextRebuyCost, getPlayerRebuyTotal } = app().B.State;
    const flat = { rebuyCost: 10 };
    const prog = { rebuyCost: 10, progressiveRebuy: true };
    assert.deepEqual([0, 1, 2].map((n) => getNextRebuyCost(n, flat)), [10, 10, 10]);
    assert.deepEqual([0, 1, 2].map((n) => getNextRebuyCost(n, prog)), [10, 20, 30]);
    assert.deepEqual([0, 1, 3].map((n) => getPlayerRebuyTotal(n, flat)), [0, 10, 30]);
    assert.deepEqual([0, 1, 3].map((n) => getPlayerRebuyTotal(n, prog)), [0, 10, 60]);
    assert.equal(getPlayerRebuyTotal(3, { rebuyCost: 0, progressiveRebuy: true }), 0);
  });

  it('effective bounty value', () => {
    const { getEffectiveBountyValue, isBountyEnabled } = app().B.State;
    assert.equal(getEffectiveBountyValue({ mode: 'tournament', bountyEnabled: true, bountyValue: 7 }), 7);
    assert.equal(getEffectiveBountyValue({ mode: 'tournament', bountyEnabled: false, bountyValue: 7 }), 0);
    assert.equal(getEffectiveBountyValue({ mode: 'quick', bountyEnabled: true, bountyValue: 7 }), 0);
    assert.equal(isBountyEnabled(null), false);
  });
});

describe('tournament stats', () => {
  const app = useApp();

  it('counts players, rebuys, chips, average stack and prize pools', () => {
    const Store = setup(app, ['A', 'B', 'C', 'D'], {
      config: {
        buyIn: 20,
        rebuyCost: 10,
        progressiveRebuy: true,
        startingStack: 1000,
        rebuyStack: 500,
        bountyEnabled: true,
        bountyValue: 5,
      },
    });
    Store.recordRebuy(byName(Store, 'A').id);
    Store.recordRebuy(byName(Store, 'A').id);
    Store.recordKnockout(byName(Store, 'D').id, byName(Store, 'B').id, false);
    const s = Store.getTournamentStats();
    assert.equal(s.totalPlayers, 4);
    assert.equal(s.activeCount, 3);
    assert.equal(s.eliminatedCount, 1);
    assert.equal(s.totalRebuys, 2);
    assert.equal(s.totalChips, 4 * 1000 + 2 * 500);
    assert.equal(s.avgStack, Math.round(5000 / 3));
    assert.equal(s.mainPrizePool, 4 * 20 + 10 + 20);
    assert.equal(s.bountyPool, 5);
    assert.equal(s.totalPot, 115);
  });

  it('rebuy stack defaults to the starting stack for older saves', () => {
    const Store = setup(app, ['A'], { config: { startingStack: 1000 } });
    delete Store.state.config.rebuyStack;
    Store.recordRebuy(byName(Store, 'A').id);
    assert.equal(Store.getTournamentStats().totalChips, 2000);
  });

  it('average stack in big blinds uses the next level during a break', () => {
    const Store = setup(app, ['A', 'B'], { config: { startingStack: 1000 } });
    const tl = Store.state.config.timeline;
    const breakIdx = tl.findIndex((x) => x.type === 'break');
    Store.state.timer.currentIndex = breakIdx;
    const nextBB = tl[breakIdx + 1].bb;
    assert.equal(Store.getTournamentStats().avgStackBB, 1000 / nextBB);
  });

  it('no active players gives a zero average', () => {
    const Store = setup(app, ['A']);
    Store.markPlayerOut(byName(Store, 'A').id);
    assert.equal(Store.getTournamentStats().avgStack, 0);
  });
});

describe('break stack checkups', () => {
  const app = useApp();

  it('saves cleaned values and orders checkups by break', () => {
    const Store = setup(app, ['A', 'B']);
    const tl = Store.state.config.timeline;
    const breaks = tl.filter((x) => x.type === 'break');
    const a = byName(Store, 'A').id;
    const b = byName(Store, 'B').id;
    Store.saveStackCheckup(breaks[1], { [a]: '900', [b]: 'abc' });
    Store.saveStackCheckup(breaks[0], { [a]: 1200, [b]: -5 });
    assert.deepEqual({ ...Store.getStackCheckup(breaks[1].id).stacks }, { [a]: 900 });
    assert.deepEqual({ ...Store.getStackCheckup(breaks[0].id).stacks }, { [a]: 1200, [b]: 0 });
    assert.deepEqual(Store.getOrderedStackCheckups().map((c) => c.breakId), [breaks[0].id, breaks[1].id]);
    // only checkups before the given timeline index
    const idx2 = tl.indexOf(breaks[1]);
    assert.deepEqual(Store.getOrderedStackCheckups(idx2).map((c) => c.breakId), [breaks[0].id]);
    assert.equal(Store.saveStackCheckup(null, {}), false);
    assert.equal(Store.getStackCheckup('nope'), null);
  });

  it('keeps checkups for breaks that were removed from the schedule', () => {
    const Store = setup(app, ['A']);
    Store.saveStackCheckup({ id: 'brk-gone', breakNumber: 9, label: 'Old' }, { x: 1 });
    assert.deepEqual(Store.getOrderedStackCheckups().map((c) => c.breakId), ['brk-gone']);
  });
});

describe('fixed dealer in a seat above the active player count', () => {
  const app = useApp();

  it('keeps seat 12 when players go out, on re-saving, shuffling and re-entry', () => {
    const Store = setup(app, 'ABCDEFGHIJKL'.split(''));
    const dealer = () => byName(Store, 'L');
    Store.setDealer(dealer().id, 12);
    ['A', 'B', 'C'].forEach((n) => Store.markPlayerOut(byName(Store, n).id));
    assert.equal(Store.getTableSeatCount(true), 12);

    Store.setDealer(dealer().id, 12);
    assert.equal(dealer().seat, 12);

    Store.shuffleActiveSeats();
    assert.equal(dealer().seat, 12);
    const taken = Store.state.players.filter((p) => p.status === 'active').map((p) => p.seat);
    assert.equal(new Set(taken).size, 9);

    Store.markPlayerOut(dealer().id);
    Store.recordRebuy(dealer().id);
    assert.equal(dealer().seat, 12);
    assert.equal(Store.state.config.dealerSeat, 12);
  });
});
