'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useApp, plain } = require('./helpers/load-app');

const sum = (a) => Math.round(a.reduce((x, y) => x + y, 0) * 100) / 100;

describe('parseFractionValue', () => {
  const app = useApp();

  it('parses fractions, decimals and comma decimals', () => {
    const p = app().B.Prizes.parseFractionValue;
    assert.equal(p('1/2'), 0.5);
    assert.equal(p(' 2 / 3 '), 2 / 3);
    assert.equal(p('0.25'), 0.25);
    assert.equal(p('0,5'), 0.5);
    assert.equal(p('50'), 50);
  });

  it('rejects empty, negative, malformed and divide-by-zero input', () => {
    const p = app().B.Prizes.parseFractionValue;
    ['', null, 'abc', '-1', '1/0', '1/2/3', '-1/2', '1/-2'].forEach((v) =>
      assert.ok(Number.isNaN(p(v)), String(v))
    );
  });
});

describe('default payout percentages', () => {
  const app = useApp();

  it('sum to 100% and never increase down the places, for 1 to 40 places', () => {
    const pcts = app().B.Prizes.getDefaultPercentages;
    for (let n = 1; n <= 40; n++) {
      const p = pcts(n);
      assert.equal(p.length, n);
      assert.equal(Math.round(sum(p) * 10) / 10, 100, 'places ' + n);
      for (let i = 1; i < n; i++) assert.ok(p[i] <= p[i - 1], `places ${n} index ${i}`);
      p.forEach((x) => assert.ok(x > 0));
    }
  });

  it('uses the documented 5-place template', () => {
    assert.deepEqual(plain(app().B.Prizes.getDefaultPercentages(5)), [40, 30, 15, 10, 5]);
  });
});

describe('preset rules', () => {
  const app = useApp();

  it('every preset ends with a remainder place', () => {
    const { createPresetRules } = app().B.Prizes;
    ['standard', 'sequential', 'equal'].forEach((key) => {
      for (let n = 1; n <= 10; n++) {
        const rules = createPresetRules(n, key);
        assert.equal(rules.length, n);
        assert.equal(rules[n - 1].type, 'remainder', `${key} ${n}`);
      }
    });
  });

  it('sequential and equal presets use the documented fractions', () => {
    const { createPresetRules } = app().B.Prizes;
    assert.deepEqual(plain(createPresetRules(3, 'sequential')), [
      { type: 'fraction_total', value: '1/2' },
      { type: 'fraction_rest', value: '1/2' },
      { type: 'remainder', value: '' },
    ]);
    assert.deepEqual(plain(createPresetRules(3, 'equal')).map((r) => r.value), ['1/3', '1/3', '']);
  });
});

describe('calculatePrizeSplit', () => {
  const app = useApp();
  const split = (pool, rules, step) => app().B.Prizes.calculatePrizeSplit(pool, rules, step);

  it('pays the whole pool and never pays a lower place more than a higher one', () => {
    const { createPresetRules } = app().B.Prizes;
    for (const preset of ['standard', 'equal', 'sequential']) {
      for (const places of [1, 2, 3, 4, 5, 6, 8, 10, 12]) {
        for (let pool = 10; pool <= 1000; pool += 15) {
          for (const step of [0, 1, 5, 10, 50]) {
            const r = split(pool, createPresetRules(places, preset), step);
            const label = `${preset} places=${places} pool=${pool} step=${step}`;
            assert.equal(r.errors.length, 0, label);
            assert.equal(sum(r.amounts), pool, label);
            for (let i = 1; i < places; i++) {
              assert.ok(r.amounts[i] <= r.amounts[i - 1] + 1e-9, `${label} -> ${r.amounts}`);
            }
          }
        }
      }
    }
  });

  it('rounds to the step with the documented standard results', () => {
    const { createPresetRules } = app().B.Prizes;
    assert.deepEqual(plain(split(500, createPresetRules(5, 'standard'), 10).amounts), [200, 150, 80, 50, 20]);
    assert.deepEqual(plain(split(100, createPresetRules(3, 'equal'), 10).amounts), [40, 30, 30]);
    assert.deepEqual(plain(split(100, createPresetRules(3, 'sequential'), 10).amounts), [50, 30, 20]);
  });

  it('warns about places that get nothing when the pool is too small', () => {
    const { createPresetRules } = app().B.Prizes;
    const r = split(40, createPresetRules(4, 'standard'), 10);
    assert.deepEqual(plain(r.amounts), [20, 10, 10, 0]);
    assert.equal(r.zeroPaidPlaces, 1);
    assert.equal(split(500, createPresetRules(5, 'standard'), 10).zeroPaidPlaces, 0);
  });

  it('a pool that is not a multiple of the step still adds up exactly', () => {
    const { createPresetRules } = app().B.Prizes;
    const r = split(505, createPresetRules(5, 'standard'), 10);
    assert.equal(sum(r.amounts), 505);
    assert.equal(r.isExactMatch, true);
  });

  it('pays fixed amounts exactly and gives the rest to the remainder', () => {
    const r = split(100, [{ type: 'fixed', value: '25' }, { type: 'remainder', value: '' }], 10);
    assert.deepEqual(plain(r.amounts), [25, 75]);
  });

  it('splits several remainder places evenly', () => {
    const r = split(
      100,
      [{ type: 'percent_total', value: '40' }, { type: 'remainder' }, { type: 'remainder' }],
      10
    );
    assert.deepEqual(plain(r.amounts), [40, 30, 30]);
  });

  it('"of rest" rules apply to what earlier places left', () => {
    const r = split(
      200,
      [
        { type: 'percent_total', value: '50' },
        { type: 'percent_rest', value: '50' },
        { type: 'fraction_rest', value: '1/2' },
        { type: 'remainder' },
      ],
      0
    );
    assert.deepEqual(plain(r.amounts), [100, 50, 25, 25]);
  });

  it('rules adding up to 100% without a remainder let the last place absorb rounding', () => {
    const r = split(
      100,
      [{ type: 'percent_total', value: '33.4' }, { type: 'percent_total', value: '33.3' }, { type: 'percent_total', value: '33.3' }],
      10
    );
    assert.equal(sum(r.amounts), 100);
    assert.equal(r.isExactMatch, true);
  });

  it('reports unallocated money when rules do not cover the pool', () => {
    const r = split(100, [{ type: 'percent_total', value: '50' }, { type: 'percent_total', value: '20' }], 10);
    assert.deepEqual(plain(r.amounts), [50, 20]);
    assert.equal(r.unallocated, 30);
    assert.equal(r.isExactMatch, false);
    assert.equal(r.errors.length, 0);
  });

  it('reports invalid values and over-allocation as errors', () => {
    const errorsFor = (rules) => split(100, rules, 10).errors;
    assert.equal(errorsFor([{ type: 'fraction_total', value: '3/2' }, { type: 'remainder' }]).length, 1);
    assert.equal(errorsFor([{ type: 'percent_total', value: '120' }, { type: 'remainder' }]).length, 1);
    assert.equal(errorsFor([{ type: 'percent_rest', value: 'x' }, { type: 'remainder' }]).length, 1);
    assert.equal(errorsFor([{ type: 'fixed', value: '-5' }, { type: 'remainder' }]).length, 1);
    const over = split(100, [{ type: 'fixed', value: '80' }, { type: 'fixed', value: '80' }], 10);
    assert.ok(over.errors.some((e) => /exceed/.test(e)));
    assert.equal(over.unallocated, -60);
  });

  it('treats a missing or negative pool as zero', () => {
    const { createPresetRules } = app().B.Prizes;
    const r = split(-50, createPresetRules(3, 'standard'), 10);
    assert.deepEqual(plain(r.amounts), [0, 0, 0]);
    assert.equal(r.errors.length, 0);
  });
});

describe('standings and settlement', () => {
  const app = useApp();

  function tournament() {
    const { Store, B } = app();
    Store.state = B.State.createEmptyState('tournament');
    Store.state.status = 'running';
    Object.assign(Store.state.config, {
      buyIn: 20,
      rebuyCost: 10,
      bountyEnabled: true,
      bountyValue: 5,
    });
    ['A', 'B', 'C', 'D'].forEach((n) => Store.addPlayer(n));
    const id = (n) => Store.state.players.find((p) => p.name === n).id;
    Store.recordKnockout(id('D'), id('A'), false);
    app().clock.advance(1000);
    Store.recordRebuy(id('B'));
    Store.recordKnockout(id('C'), id('A'), false);
    return { Store, id };
  }

  it('suggested standings: active players, then by finish place', () => {
    const { Store } = tournament();
    const order = app().B.Prizes.getSuggestedStandings(Store.state.players).map((p) => p.name);
    assert.deepEqual(order, ['A', 'B', 'C', 'D']);
  });

  it('settlement balances money collected against money paid out', () => {
    const { Store, id } = tournament();
    const stats = Store.getTournamentStats();
    assert.equal(stats.mainPrizePool, 90);
    const { amounts } = app().B.Prizes.calculatePrizeSplit(
      stats.mainPrizePool,
      app().B.Prizes.createPresetRules(2, 'standard'),
      10
    );
    const s = app().B.Prizes.buildSettlement(Store.state, [id('A'), id('B')], amounts);
    assert.deepEqual(s.rows.map((r) => [r.place, r.name]), [[1, 'A'], [2, 'B'], [3, 'C'], [4, 'D']]);
    const a = s.rows[0];
    assert.equal(a.bountiesKO, 2);
    assert.equal(a.bountyWonAmount, 10);
    assert.equal(a.totalPayout, amounts[0] + 10);
    assert.equal(s.rows[1].invested, 30); // buy-in + one rebuy
    assert.equal(s.rows[3].invested, 25); // buy-in + bounty paid
    assert.equal(s.totals.invested, s.totals.payout);
    assert.equal(sum(s.rows.map((r) => r.net)), 0);
  });

  it('a winner listed twice only appears once', () => {
    const { Store, id } = tournament();
    const s = app().B.Prizes.buildSettlement(Store.state, [id('A'), id('A')], [50, 40]);
    assert.equal(s.rows.length, 4);
    assert.equal(s.rows.filter((r) => r.name === 'A').length, 1);
  });
});

describe('planWarnings', () => {
  const app = useApp();
  const plan = (paidPlaces, rules, roundingStep) => ({ paidPlaces, rules: rules || [], roundingStep: roundingStep || 0 });

  it('a plan that fits has no warnings', () => {
    const { planWarnings, createPresetRules } = app().B.Prizes;
    assert.deepEqual(planWarnings(plan(3, createPresetRules(3, 'standard')), 6, 60), []);
    assert.deepEqual(planWarnings(plan(3), 0, 0), []); // nothing known yet
  });

  it('more paid places than players', () => {
    const [msg, ...rest] = app().B.Prizes.planWarnings(plan(5), 3, 30);
    assert.match(msg, /5 paid places planned but only 3 players: at most 3 places/);
    assert.equal(rest.length, 0);
    assert.match(app().B.Prizes.planWarnings(plan(2), 1, 10)[0], /only 1 player: at most 1 place/);
  });

  it('a split that does not fit the pool', () => {
    const rules = [
      { type: 'fixed', value: '50' },
      { type: 'fixed', value: '40' },
      { type: 'remainder', value: '' },
    ];
    const [msg] = app().B.Prizes.planWarnings(plan(3, rules), 4, 80);
    assert.match(msg, /does not fit a prize pool of 80: Allocated prizes exceed the prize pool/);
  });

  it('fixed amounts get a reminder that they do not scale', () => {
    const rules = [
      { type: 'fixed', value: '30' },
      { type: 'remainder', value: '' },
    ];
    const [msg] = app().B.Prizes.planWarnings(plan(2, rules), 0, 0);
    assert.match(msg, /Fixed amounts stay the same/);
  });
});

describe('rounding never outgrows the pool', () => {
  const app = useApp();

  it('shares just under 100% still fit after rounding', () => {
    const { calculatePrizeSplit } = app().B.Prizes;
    const rules = [1, 2, 3].map(() => ({ type: 'percent_total', value: '33.3' }));
    for (const [pool, expected] of [[50, [20, 20, 10]], [100, [30, 30, 30]], [200, [70, 70, 60]]]) {
      const res = calculatePrizeSplit(pool, rules, 10);
      assert.deepEqual(plain(res.errors), []);
      assert.deepEqual(plain(res.amounts), expected);
    }
  });

  it('shares that really exceed the pool are still an error', () => {
    const { calculatePrizeSplit } = app().B.Prizes;
    const rules = [1, 2].map(() => ({ type: 'percent_total', value: '60' }));
    assert.equal(calculatePrizeSplit(100, rules, 10).errors.length, 1);
  });

  it('holds for many pools, splits and roundings', () => {
    const { calculatePrizeSplit } = app().B.Prizes;
    for (const pct of [7, 14.2, 16.6, 24.9, 33.3, 49.9]) {
      const rules = Array.from({ length: Math.floor(100 / pct) }, () => ({ type: 'percent_total', value: String(pct) }));
      for (const step of [0, 1, 5, 10]) {
        for (let pool = 1; pool <= 300; pool += 7) {
          const res = calculatePrizeSplit(pool, rules, step);
          assert.deepEqual(plain(res.errors), [], `${pct}% of ${pool}, step ${step}`);
          assert.ok(res.totalAllocated <= pool + 0.001);
          for (let i = 1; i < rules.length; i++) assert.ok(res.amounts[i] <= res.amounts[i - 1]);
        }
      }
    }
  });
});
