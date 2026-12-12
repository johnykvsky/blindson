'use strict';

/**
 * Loads the browser scripts from js/ into Node with small fakes for the browser APIs
 * they touch (localStorage, document, navigator.wakeLock, Web Audio, timers).
 *
 * Every call returns a fresh, isolated copy of the app, because the modules keep
 * module-level state (the Store singleton, the timer interval, the wake lock).
 * Call `app.cleanup()` when done (the `useApp` helper does this automatically).
 */

const path = require('node:path');

const JS_DIR = path.join(__dirname, '..', '..', 'js');

// Load order matches index.html
const DEFAULT_MODULES = ['defaults', 'theme', 'state', 'audio', 'timer', 'prizes', 'ui-setup'];

function createStorage(initial) {
  const data = Object.assign({}, initial || {});
  return {
    data: data,
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem: function (key, value) {
      data[key] = String(value);
    },
    removeItem: function (key) {
      delete data[key];
    },
  };
}

function createEventTarget() {
  const listeners = {};
  return {
    listeners: listeners,
    addEventListener: function (type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener: function (type, fn) {
      listeners[type] = (listeners[type] || []).filter(function (f) {
        return f !== fn;
      });
    },
    dispatch: function (type, event) {
      (listeners[type] || []).slice().forEach(function (fn) {
        fn(event || { type: type });
      });
    },
  };
}

// Wake Lock API fake whose requests stay pending until the test resolves them
function createWakeLock() {
  const pending = [];
  const wakeLock = {
    requests: 0,
    released: 0,
    pending: pending,
    request: function () {
      wakeLock.requests++;
      return new Promise(function (resolve) {
        pending.push(function () {
          resolve({
            release: function () {
              wakeLock.released++;
              return Promise.resolve();
            },
            addEventListener: function () {},
          });
        });
      });
    },
    resolveAll: async function () {
      while (pending.length) pending.shift()();
      // let the awaiting code in timer.js run
      await new Promise(function (r) {
        setImmediate(r);
      });
    },
  };
  return wakeLock;
}

function loadApp(options) {
  const opts = options || {};
  const modules = opts.modules || DEFAULT_MODULES;
  const saved = {};
  function setGlobal(name, value) {
    saved[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {
      value: value,
      configurable: true,
      writable: true,
      enumerable: false,
    });
  }

  const storage = createStorage(opts.storage);
  const windowEvents = createEventTarget();
  const docEvents = createEventTarget();
  const wakeLock = createWakeLock();
  const sounds = [];

  // The app logs expected failures (bad saves, full storage) with console.warn;
  // capture them so tests stay quiet and can assert on them.
  const warnings = [];
  const realWarn = console.warn;
  console.warn = function () {
    warnings.push(Array.prototype.join.call(arguments, ' '));
  };

  // Controllable clock: `app.clock.now` is what Date.now() returns while loaded
  const realNow = Date.now;
  const clock = {
    now: opts.now || 1700000000000,
    advance: function (ms) {
      clock.now += ms;
    },
  };
  Date.now = function () {
    return clock.now;
  };

  const document = {
    visibilityState: 'visible',
    documentElement: { setAttribute: function () {} },
    body: null,
    addEventListener: docEvents.addEventListener,
    removeEventListener: docEvents.removeEventListener,
    querySelector: function () {
      return null;
    },
    querySelectorAll: function () {
      return [];
    },
    getElementById: function () {
      return null;
    },
    createElement: function () {
      return { setAttribute: function () {}, classList: { add() {}, remove() {}, toggle() {} } };
    },
  };

  // Intervals started by timer.js must never keep the test process alive
  const realSetInterval = setInterval;
  const intervals = [];

  setGlobal('window', globalThis);
  setGlobal('localStorage', storage);
  setGlobal('document', document);
  setGlobal('navigator', { wakeLock: wakeLock });
  setGlobal('addEventListener', windowEvents.addEventListener);
  setGlobal('removeEventListener', windowEvents.removeEventListener);
  setGlobal('matchMedia', function () {
    return { matches: false, addEventListener: function () {} };
  });
  setGlobal('setInterval', function () {
    const handle = realSetInterval.apply(null, arguments);
    if (handle && typeof handle.unref === 'function') handle.unref();
    intervals.push(handle);
    return handle;
  });
  setGlobal('Blindson', undefined);
  delete globalThis.Blindson;

  modules.forEach(function (name) {
    const file = path.join(JS_DIR, name + '.js');
    delete require.cache[require.resolve(file)];
    require(file);
  });

  const B = globalThis.Blindson;

  // Record sounds instead of synthesizing them
  if (B.Audio) {
    Object.keys(B.Audio).forEach(function (key) {
      if (key.indexOf('play') === 0) {
        B.Audio[key] = function (arg) {
          sounds.push(arg === undefined ? key : key + ':' + arg);
        };
      }
    });
    B.Audio.unlock = function () {};
  }

  return {
    B: B,
    Store: B.State && B.State.Store,
    storage: storage,
    clock: clock,
    sounds: sounds,
    warnings: warnings,
    wakeLock: wakeLock,
    document: document,
    windowEvents: windowEvents,
    docEvents: docEvents,
    cleanup: function () {
      if (B.Timer) B.Timer.stopCompletely();
      intervals.forEach(function (h) {
        clearInterval(h);
      });
      Date.now = realNow;
      console.warn = realWarn;
      Object.keys(saved).forEach(function (name) {
        if (saved[name]) {
          Object.defineProperty(globalThis, name, saved[name]);
        } else {
          delete globalThis[name];
        }
      });
      delete globalThis.Blindson;
    },
  };
}

/**
 * Use inside a describe() block: returns a getter for a fresh app per test.
 *   const app = useApp();  ...  it('x', () => { app().Store ... })
 */
function useApp(options) {
  const { beforeEach, afterEach } = require('node:test');
  let current = null;
  beforeEach(function () {
    current = loadApp(typeof options === 'function' ? options() : options);
  });
  afterEach(function () {
    if (current) current.cleanup();
    current = null;
  });
  return function () {
    return current;
  };
}

// Values created by the app, compared structurally (strips undefined / prototypes)
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

module.exports = { loadApp: loadApp, useApp: useApp, plain: plain };
