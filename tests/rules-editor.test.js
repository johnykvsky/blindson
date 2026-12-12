'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useApp } = require('./helpers/load-app');

const MODULES = ['defaults', 'theme', 'state', 'audio', 'timer', 'prizes', 'ui-setup', 'ui-game', 'ui-finish'];

// Generic element: children, listeners and attributes, enough for the rules editor
function fakeEl(tag) {
  const handlers = {};
  const el = {
    tag,
    children: [],
    attrs: {},
    className: '',
    value: '',
    disabled: false,
    selected: false,
    textContent: '',
    innerHTML: '',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute: (k, v) => (el.attrs[k] = v),
    getAttribute: (k) => el.attrs[k],
    appendChild(child) {
      el.children.push(child);
      if (tag === 'select' && child.selected) el.value = child.value;
      return child;
    },
    addEventListener: (type, fn) => (handlers[type] = handlers[type] || []).push(fn),
    fire(type) {
      (handlers[type] || []).forEach((fn) => fn({ type, target: el }));
    },
    querySelectorAll(sel) {
      const out = [];
      (function walk(node) {
        node.children.forEach((c) => {
          if (sel === '.rule-preview' && c.className === 'rule-preview') out.push(c);
          walk(c);
        });
      })(el);
      return out;
    },
  };
  return el;
}

function mount(app, rules, pool, step) {
  app().document.createElement = fakeEl;
  const listEl = fakeEl('div');
  const statusEl = fakeEl('div');
  // The editor clears the list by setting innerHTML = ''
  Object.defineProperty(listEl, 'innerHTML', {
    set: () => (listEl.children = []),
    get: () => '',
  });
  let changes = 0;
  const editor = app().B.UIFinish.createRulesEditor({
    listEl,
    statusEl,
    getRules: () => rules,
    getPool: () => pool.value,
    getRoundingStep: () => step,
    onChange: () => changes++,
  });
  editor.render();
  const rows = () => listEl.children;
  return {
    editor,
    statusEl,
    rows,
    previews: () => rows().map((r) => r.children[3].innerHTML),
    typeSel: (i) => rows()[i].children[1],
    valInp: (i) => rows()[i].children[2],
    changes: () => changes,
  };
}

describe('prize split rules editor', () => {
  const app = useApp({ modules: MODULES });

  it('shows amounts and a full-allocation status when the pool is known', () => {
    const rules = app().B.Prizes.createPresetRules(3, 'standard');
    const ed = mount(app, rules, { value: 200 }, 10);
    assert.equal(ed.rows().length, 3);
    assert.match(ed.previews()[0], /^\d/);
    assert.match(ed.previews()[0], /%\)/);
    assert.equal(ed.statusEl.className, 'split-status ok');
    assert.match(ed.statusEl.textContent, /Fully allocated: 200 of 200/);
  });

  it('shows only shares when the pool is not known yet (setup)', () => {
    const rules = [
      { type: 'percent_total', value: '50' },
      { type: 'fraction_rest', value: '3/5' },
      { type: 'remainder', value: '' },
    ];
    const ed = mount(app, rules, { value: 0 }, 10);
    assert.deepEqual(
      ed.previews().map((h) => h.replace(/<[^>]+>/g, '')),
      ['50%', '30%', '20%']
    );
    assert.equal(ed.statusEl.textContent, '✓ Splits the whole prize pool');
  });

  it('edits change the live rules, update previews and report the change', () => {
    const rules = [
      { type: 'percent_total', value: '50' },
      { type: 'remainder', value: '' },
    ];
    const ed = mount(app, rules, { value: 0 }, 0);
    ed.valInp(0).value = '70';
    ed.valInp(0).fire('input');
    assert.equal(rules[0].value, '70');
    assert.deepEqual(
      ed.previews().map((h) => h.replace(/<[^>]+>/g, '')),
      ['70%', '30%']
    );
    ed.typeSel(1).value = 'percent_total';
    ed.typeSel(1).fire('change');
    assert.deepEqual(rules[1], { type: 'percent_total', value: '30' });
    assert.equal(ed.changes(), 2);
  });

  it('flags a split that over-allocates the pool', () => {
    const rules = [
      { type: 'percent_total', value: '80' },
      { type: 'percent_total', value: '40' },
    ];
    const ed = mount(app, rules, { value: 0 }, 0);
    assert.equal(ed.statusEl.className, 'split-status err');
  });
});
