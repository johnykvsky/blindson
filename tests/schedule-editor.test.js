'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useApp } = require('./helpers/load-app');

// Just enough DOM for renderScheduleTable: a row's innerHTML is scanned for the
// inputs (data-field) and buttons (data-act) it creates.
function fakeEl(tag) {
  const handlers = {};
  const el = {
    tag,
    rows: [],
    handlers,
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener: (type, fn) => (handlers[type] = handlers[type] || []).push(fn),
    fire(type) {
      (handlers[type] || []).forEach((fn) => fn({ type }));
    },
    appendChild(child) {
      el.rows.push(child);
    },
    querySelectorAll(sel) {
      return sel === 'input' ? el.inputs || [] : el.buttons || [];
    },
    getAttribute: (name) => (el.attrs || {})[name],
    setAttribute(name, value) {
      el.attrs = Object.assign({}, el.attrs, { [name]: value });
    },
  };
  let html = '';
  Object.defineProperty(el, 'innerHTML', {
    get: () => html,
    set(value) {
      html = value;
      if (value === '') el.rows = [];
      el.inputs = [...value.matchAll(/<input([^>]*)>/g)].map((m) => {
        const inp = fakeEl('input');
        const field = /data-field="([^"]*)"/.exec(m[1]);
        const val = /value="([^"]*)"/.exec(m[1]);
        inp.attrs = { 'data-field': field && field[1] };
        inp.value = val ? val[1] : '';
        inp.checked = / checked/.test(m[1]);
        return inp;
      });
      el.buttons = [...value.matchAll(/<button([^>]*)>/g)].map((m) => {
        const btn = fakeEl('button');
        btn.attrs = { 'data-act': /data-act="([^"]*)"/.exec(m[1])[1] };
        return btn;
      });
    },
  });
  return el;
}

describe('schedule editor', () => {
  const app = useApp();

  // Mirrors the setup screen: every change normalizes (replacing the row objects),
  // and structural changes re-render the table.
  function mountEditor(levels) {
    const { B } = app();
    app().document.createElement = fakeEl;
    const tbody = fakeEl('tbody');
    const table = fakeEl('table');
    const cfg = {
      timeline: B.State.normalizeTimeline(
        levels.map(([sb, bb]) => ({ type: 'level', sb, bb, durationMin: 15 }))
      ),
    };
    function render() {
      B.UISetup.renderScheduleTable(tbody, table, cfg.timeline, {
        anteEnabled: false,
        getTimeline: () => cfg.timeline,
        onChange(rerender) {
          cfg.timeline = B.State.normalizeTimeline(cfg.timeline);
          if (rerender) render();
        },
      });
    }
    render();
    const input = (row, field) =>
      tbody.rows[row].inputs.find((i) => i.attrs['data-field'] === field);
    return {
      cfg,
      render,
      edit(row, field, value) {
        const inp = input(row, field);
        inp.value = String(value);
        inp.fire('change');
      },
      click(row, act) {
        tbody.rows[row].buttons.find((b) => b.attrs['data-act'] === act).fire('click');
      },
      blinds: () => cfg.timeline.filter((x) => x.type === 'level').map((x) => [x.sb, x.bb]),
    };
  }

  it('keeps every edited level when several rows are edited and a level is added', () => {
    const ed = mountEditor([[1, 2], [1, 2], [1, 2], [1, 2]]);
    ed.edit(0, 'sb', 5);
    ed.edit(0, 'bb', 10);
    ed.edit(1, 'sb', 10);
    ed.edit(1, 'bb', 20);
    ed.edit(2, 'sb', 25);
    ed.edit(2, 'bb', 50);
    ed.edit(3, 'sb', 50);
    ed.edit(3, 'bb', 100);
    // "+ Add Level" appends to the live timeline and re-renders
    ed.cfg.timeline.push({ type: 'level', sb: 100, bb: 200, durationMin: 15 });
    ed.cfg.timeline = app().B.State.normalizeTimeline(ed.cfg.timeline);
    ed.render();
    assert.deepEqual(ed.blinds(), [[5, 10], [10, 20], [25, 50], [50, 100], [100, 200]]);
  });

  it('row buttons act on the live schedule after inline edits', () => {
    const ed = mountEditor([[1, 2], [3, 6], [5, 10]]);
    ed.edit(0, 'sb', 7);
    ed.edit(2, 'bb', 99);
    ed.click(2, 'up');
    assert.deepEqual(ed.blinds(), [[7, 2], [5, 99], [3, 6]]);
    ed.edit(0, 'durationMin', 30);
    ed.click(0, 'insert-break');
    assert.equal(ed.cfg.timeline[0].durationMin, 30);
    assert.equal(ed.cfg.timeline[1].type, 'break');
    ed.edit(2, 'sb', 4);
    ed.click(3, 'del');
    assert.deepEqual(ed.blinds(), [[7, 2], [4, 99]]);
  });
});
