'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useApp } = require('./helpers/load-app');

describe('Util formatting', () => {
  const app = useApp();
  const U = () => app().B.Util;

  it('escapeHtml escapes every markup character', () => {
    assert.equal(U().escapeHtml(`<a href="x" onclick='y'>&</a>`), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
    assert.equal(U().escapeHtml(null), '');
  });

  it('formatClockMs pads, shows hours only when needed, and supports ceil mode', () => {
    assert.equal(U().formatClockMs(0), '00:00');
    assert.equal(U().formatClockMs(65000), '01:05');
    assert.equal(U().formatClockMs(3723000), '1:02:03');
    assert.equal(U().formatClockMs(1001, true), '00:02');
    assert.equal(U().formatClockMs(1999, false), '00:01');
    assert.equal(U().formatClockMs(-50), '00:00');
  });

  it('formatDurationHuman', () => {
    assert.equal(U().formatDurationHuman(0), '0m');
    assert.equal(U().formatDurationHuman(45 * 60000), '45m');
    assert.equal(U().formatDurationHuman(120 * 60000), '2h');
    assert.equal(U().formatDurationHuman(135 * 60000), '2h 15m');
  });

  it('formatMoney uses the same grouping with and without cents', () => {
    const whole = U().formatMoney(1234);
    const cents = U().formatMoney(1234.5);
    assert.equal(whole, (1234).toLocaleString());
    assert.equal(
      cents,
      (1234.5).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    );
    assert.ok(cents.startsWith(whole.slice(0, 2)));
    assert.equal(U().formatMoney(10.004), '10');
    assert.equal(U().formatMoney('abc'), '0');
  });

  it('ordinal handles teens and larger numbers', () => {
    const o = U().ordinal;
    assert.deepEqual(
      [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111, 112].map(o),
      ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th', '112th']
    );
  });
});

describe('Util.attachNumericGuard', () => {
  const app = useApp();

  function fakeInput(value) {
    const handlers = {};
    const classes = new Set();
    return {
      value: value || '',
      handlers,
      classes,
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      },
      addEventListener: (type, fn) => (handlers[type] = fn),
      type(value) {
        this.value = value;
        handlers.input();
        return this.value;
      },
      key(key, extra) {
        let prevented = false;
        handlers.keydown(Object.assign({ key, preventDefault: () => (prevented = true) }, extra));
        return prevented;
      },
    };
  }

  it('integer fields: thousands separators are removed, decimals truncated', () => {
    const inp = fakeInput();
    app().B.Util.attachNumericGuard(inp);
    const cases = {
      '10,000': '10000',
      '1.000': '1000',
      '10 000': '10000',
      '1 000': '1000',
      '1,000,000': '1000000',
      '550.75': '550',
      '1,5': '1',
      '12,34': '12',
      abc12: '12',
    };
    Object.keys(cases).forEach((input) => {
      assert.equal(inp.type(input), cases[input], input);
    });
  });

  it('reformatting a pasted thousands number shows no error sign', () => {
    const inp = fakeInput();
    app().B.Util.attachNumericGuard(inp);
    inp.type('10,000');
    assert.equal(inp.classes.has('input-invalid'), false);
    inp.type('12a');
    assert.equal(inp.classes.has('input-invalid'), true);
  });

  it('blocks non-digit keys but allows control keys and shortcuts', () => {
    const inp = fakeInput();
    app().B.Util.attachNumericGuard(inp);
    assert.equal(inp.key('a'), true);
    assert.equal(inp.key('.'), true);
    assert.equal(inp.key('5'), false);
    assert.equal(inp.key('Backspace'), false);
    assert.equal(inp.key('v', { ctrlKey: true }), false);
  });

  it('decimal fields allow a single dot', () => {
    const inp = fakeInput('12');
    app().B.Util.attachNumericGuard(inp, { allowDecimal: true });
    assert.equal(inp.key('.'), false);
    assert.equal(inp.type('12.5.3'), '12.53');
  });

  it('fraction fields allow a single slash', () => {
    const inp = fakeInput('');
    app().B.Util.attachNumericGuard(inp, { allowSlash: true });
    assert.equal(inp.key('/'), false);
    assert.equal(inp.type('1/2/3x'), '1/23');
  });
});
