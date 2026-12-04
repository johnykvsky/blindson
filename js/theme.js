(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});
  const Defaults = Blindson.Defaults;
  const STORAGE_KEY = (Defaults && Defaults.STORAGE_KEY_THEME) || 'blindson_theme_v1';

  const MODES = ['auto', 'light', 'dark'];
  const MODE_META = {
    auto: { icon: '🌓', label: 'Auto' },
    light: { icon: '☀️', label: 'Light' },
    dark: { icon: '🌙', label: 'Dark' },
  };
  const THEME_COLORS = {
    dark: '#0b0f14',
    light: '#f1f5f9',
  };

  let currentMode = 'auto';
  let mediaQuery = null;
  let initialized = false;
  let themeToastTimer = null;

  function normalizeMode(raw) {
    return raw === 'light' || raw === 'dark' || raw === 'auto' ? raw : 'auto';
  }

  function getMediaQuery() {
    if (!mediaQuery && typeof global.matchMedia === 'function') {
      mediaQuery = global.matchMedia('(prefers-color-scheme: light)');
    }
    return mediaQuery;
  }

  function getSystemTheme() {
    const mq = getMediaQuery();
    return mq && mq.matches ? 'light' : 'dark';
  }

  function getResolvedTheme(mode) {
    const m = normalizeMode(mode !== undefined ? mode : currentMode);
    return m === 'auto' ? getSystemTheme() : m;
  }

  function loadMode() {
    try {
      return normalizeMode(localStorage.getItem(STORAGE_KEY));
    } catch (err) {
      return 'auto';
    }
  }

  function saveMode(mode) {
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch (err) {
      // ignore storage errors (e.g. private browsing restrictions)
    }
  }

  function getNextMode(mode) {
    const idx = MODES.indexOf(normalizeMode(mode));
    return MODES[(idx + 1) % MODES.length];
  }

  function formatStatusText(mode, resolved) {
    const meta = MODE_META[mode] || MODE_META.auto;
    if (mode === 'auto') {
      const resolvedLabel = resolved === 'light' ? 'Light' : 'Dark';
      return meta.label + ' (' + resolvedLabel + ')';
    }
    return meta.label;
  }

  function updateToggleButtons() {
    const meta = MODE_META[currentMode] || MODE_META.auto;
    const resolved = getResolvedTheme(currentMode);
    const next = getNextMode(currentMode);
    const nextMeta = MODE_META[next];
    const statusText = formatStatusText(currentMode, resolved);

    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      const style = btn.getAttribute('data-theme-label') || 'short';
      if (style === 'long') {
        btn.textContent = meta.icon + ' Theme: ' + meta.label;
      } else if (style === 'icon') {
        btn.textContent = meta.icon;
      } else {
        btn.textContent = meta.icon + ' ' + meta.label;
      }
      btn.setAttribute('title', 'Theme: ' + statusText + ' — click to switch to ' + nextMeta.label);
      btn.setAttribute('aria-label', 'Theme: ' + statusText + '. Switch to ' + nextMeta.label);
      btn.setAttribute('data-theme-state', currentMode);
    });
  }

  function showThemeToast(message) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    let el = container.querySelector('[data-theme-toast="true"]');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('data-theme-toast', 'true');
      container.appendChild(el);
    }
    el.textContent = message;

    if (themeToastTimer) {
      clearTimeout(themeToastTimer);
    }
    themeToastTimer = setTimeout(function () {
      if (el && el.parentNode) el.remove();
      themeToastTimer = null;
    }, 1800);
  }

  function applyTheme(mode) {
    currentMode = normalizeMode(mode);
    const resolved = getResolvedTheme(currentMode);
    document.documentElement.setAttribute('data-theme', currentMode);
    document.documentElement.setAttribute('data-resolved-theme', resolved);

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_COLORS[resolved] || THEME_COLORS.dark);
    }
    updateToggleButtons();
  }

  function setMode(mode) {
    const normalized = normalizeMode(mode);
    saveMode(normalized);
    applyTheme(normalized);
    return normalized;
  }

  function cycle(opts) {
    const next = getNextMode(currentMode);
    setMode(next);
    if (opts && opts.announce) {
      const resolved = getResolvedTheme(next);
      showThemeToast('Theme: ' + formatStatusText(next, resolved));
    }
    return next;
  }

  function handleSystemThemeChange() {
    if (currentMode === 'auto') {
      applyTheme('auto');
    }
  }

  function init() {
    if (initialized) {
      applyTheme(currentMode);
      return;
    }
    initialized = true;

    applyTheme(loadMode());

    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const isIconOnly = btn.getAttribute('data-theme-label') === 'icon';
        cycle({ announce: isIconOnly });
      });
    });

    const mq = getMediaQuery();
    if (mq) {
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', handleSystemThemeChange);
      } else if (typeof mq.addListener === 'function') {
        mq.addListener(handleSystemThemeChange);
      }
    }

    global.addEventListener('storage', function (e) {
      if (e && e.key === STORAGE_KEY) {
        applyTheme(normalizeMode(e.newValue));
      }
    });
  }

  Blindson.Theme = {
    getMode: function () {
      return currentMode;
    },
    getResolvedTheme: function () {
      return getResolvedTheme(currentMode);
    },
    setMode: setMode,
    cycle: cycle,
    init: init,
  };
})(window);
