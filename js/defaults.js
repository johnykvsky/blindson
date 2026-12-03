(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});

  function uid(prefix) {
    return (
      prefix +
      '-' +
      Math.random().toString(36).slice(2, 8) +
      '-' +
      Date.now().toString(36)
    );
  }

  function createDefaultTimeline() {
    return [
      { id: 'lvl-1', type: 'level', sb: 5, bb: 10, ante: 0, durationMin: 10, unlimited: false },
      { id: 'lvl-2', type: 'level', sb: 10, bb: 20, ante: 0, durationMin: 15, unlimited: false },
      { id: 'lvl-3', type: 'level', sb: 25, bb: 50, ante: 0, durationMin: 10, unlimited: false },
      { id: 'lvl-4', type: 'level', sb: 50, bb: 100, ante: 0, durationMin: 15, unlimited: false },
      { id: 'brk-1', type: 'break', label: 'Break 1', durationMin: 10, note: 'Color up 5 chips' },
      { id: 'lvl-5', type: 'level', sb: 100, bb: 200, ante: 25, durationMin: 10, unlimited: false },
      { id: 'lvl-6', type: 'level', sb: 150, bb: 300, ante: 25, durationMin: 15, unlimited: false },
      { id: 'lvl-7', type: 'level', sb: 200, bb: 400, ante: 50, durationMin: 10, unlimited: false },
      { id: 'lvl-8', type: 'level', sb: 250, bb: 500, ante: 50, durationMin: 15, unlimited: false },
      { id: 'brk-2', type: 'break', label: 'Break 2', durationMin: 10, note: 'Color up 25 chips' },
      { id: 'lvl-9', type: 'level', sb: 500, bb: 1000, ante: 100, durationMin: 10, unlimited: false },
      { id: 'lvl-10', type: 'level', sb: 1000, bb: 2000, ante: 200, durationMin: 15, unlimited: false },
    ];
  }

  function createDefaultConfig(mode) {
    return {
      mode: mode || 'tournament', // 'quick' | 'tournament'
      name: 'Home Poker Night',
      anteEnabled: false,
      bountyValue: 0, // per KO, paid by hand when knocked out (0 = no bounty)
      buyIn: 10,
      rebuyCost: 10,
      progressiveRebuy: false,
      startingStack: 1000,
      warnBeforeBlindsUp: true, // 5s warning before blinds go up (enabled by default)
      timeline: createDefaultTimeline(),
    };
  }

  function createBuiltInPresets() {
    return [
      {
        id: 'preset-default',
        name: 'Default 10-Level (2 Breaks)',
        builtIn: true,
        timeline: createDefaultTimeline(),
      },
      {
        id: 'preset-default-no-breaks',
        name: 'Default 10-Level (No Breaks)',
        builtIn: true,
        timeline: createDefaultTimeline().filter(function (item) {
          return item.type === 'level';
        }),
      },
      {
        id: 'preset-turbo',
        name: 'Turbo Night (8 min levels)',
        builtIn: true,
        timeline: [
          { id: 't-1', type: 'level', sb: 5, bb: 10, ante: 0, durationMin: 8, unlimited: false },
          { id: 't-2', type: 'level', sb: 10, bb: 20, ante: 0, durationMin: 8, unlimited: false },
          { id: 't-3', type: 'level', sb: 25, bb: 50, ante: 0, durationMin: 8, unlimited: false },
          { id: 't-4', type: 'level', sb: 50, bb: 100, ante: 10, durationMin: 8, unlimited: false },
          { id: 't-b1', type: 'break', label: 'Quick Break', durationMin: 5, note: 'Refresh drinks' },
          { id: 't-5', type: 'level', sb: 100, bb: 200, ante: 25, durationMin: 8, unlimited: false },
          { id: 't-6', type: 'level', sb: 200, bb: 400, ante: 50, durationMin: 8, unlimited: false },
          { id: 't-7', type: 'level', sb: 500, bb: 1000, ante: 100, durationMin: 8, unlimited: false },
          { id: 't-8', type: 'level', sb: 1000, bb: 2000, ante: 200, durationMin: 8, unlimited: false },
        ],
      },
    ];
  }

  Blindson.Defaults = {
    APP_VERSION: 'v0.0.3',
    STORAGE_KEY_STATE: 'blindson_active_state_v1',
    STORAGE_KEY_PRESETS: 'blindson_custom_presets_v1',
    STORAGE_KEY_AUDIO: 'blindson_audio_prefs_v1',
    uid: uid,
    createDefaultTimeline: createDefaultTimeline,
    createDefaultConfig: createDefaultConfig,
    createBuiltInPresets: createBuiltInPresets,
  };
})(window);
