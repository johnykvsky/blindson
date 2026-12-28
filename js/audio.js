(function (global) {
  'use strict';

  const Blindson = (global.Blindson = global.Blindson || {});
  const Defaults = Blindson.Defaults;

  let ctx = null;
  let muted = false;
  let volume = 0.75;
  // Default for new games; each game keeps its own setting
  let warnBeforeBlindsUp = true;

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(Defaults.STORAGE_KEY_AUDIO);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.muted === 'boolean') muted = parsed.muted;
        if (typeof parsed.warnBeforeBlindsUp === 'boolean') {
          warnBeforeBlindsUp = parsed.warnBeforeBlindsUp;
        }
        if (typeof parsed.volume === 'number') {
          volume = Math.min(1, Math.max(0, parsed.volume));
        }
      }
    } catch (err) {
      // ignore
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(
        Defaults.STORAGE_KEY_AUDIO,
        JSON.stringify({
          muted: muted,
          volume: volume,
          warnBeforeBlindsUp: warnBeforeBlindsUp,
        })
      );
    } catch (err) {
      // ignore
    }
  }

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function playTone(freq, startOffset, duration, type, peakGain, freqEnd) {
    const audio = ensureContext();
    if (!audio || muted || volume <= 0) return;

    const now = audio.currentTime + (startOffset || 0);
    const osc = audio.createOscillator();
    const gain = audio.createGain();

    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
    }

    const level = Math.max(0.0001, (peakGain || 0.3) * volume);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(audio.destination);

    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  const AudioEngine = {
    init: function () {
      loadPrefs();
    },

    unlock: function () {
      ensureContext();
    },

    isMuted: function () {
      return muted;
    },

    getVolume: function () {
      return volume;
    },

    setMuted: function (val) {
      muted = !!val;
      savePrefs();
    },

    setVolume: function (val) {
      volume = Math.min(1, Math.max(0, Number(val) || 0));
      if (volume > 0 && muted) muted = false;
      savePrefs();
    },

    getWarnDefault: function () {
      return warnBeforeBlindsUp;
    },

    setWarnDefault: function (val) {
      warnBeforeBlindsUp = !!val;
      savePrefs();
    },

    // 1. Game Start: bright ascending poker chime (C5 -> E5 -> G5 -> C6)
    playGameStart: function () {
      playTone(523.25, 0.0, 0.25, 'triangle', 0.35);
      playTone(659.25, 0.11, 0.25, 'triangle', 0.35);
      playTone(783.99, 0.22, 0.28, 'triangle', 0.38);
      playTone(1046.5, 0.34, 0.55, 'sine', 0.42);
    },

    // 2. Blinds Up: crisp double bell / gong chime
    playBlindsUp: function () {
      // First resonant bell hit
      playTone(880, 0.0, 0.45, 'sine', 0.42);
      playTone(1760, 0.0, 0.22, 'triangle', 0.16);
      // Second higher hit
      playTone(1174.66, 0.22, 0.65, 'sine', 0.48);
      playTone(2349.32, 0.22, 0.28, 'triangle', 0.16);
    },

    // 3. Break Start: mellow descending relaxation gong (G5 -> E5 -> C5)
    playBreakStart: function () {
      playTone(783.99, 0.0, 0.42, 'sine', 0.34);
      playTone(659.25, 0.22, 0.48, 'sine', 0.34);
      playTone(523.25, 0.44, 0.85, 'sine', 0.38);
      playTone(261.63, 0.44, 0.9, 'triangle', 0.18);
    },

    // 4. Countdown tick (5, 4, 3, 2, 1 seconds before break end or blinds up)
    playCountdownTick: function (secondsLeft) {
      const isUrgent = secondsLeft <= 2;
      const freq = isUrgent ? 987.77 : 740;
      playTone(freq, 0.0, 0.13, 'square', isUrgent ? 0.24 : 0.18);
    },

    // 5. Break End: distinct energetic 3-pulse "back to seats" fanfare
    playBreakEnd: function () {
      playTone(659.25, 0.0, 0.16, 'sawtooth', 0.2);
      playTone(659.25, 0.18, 0.16, 'sawtooth', 0.2);
      playTone(987.77, 0.36, 0.55, 'triangle', 0.46);
      playTone(1318.51, 0.36, 0.6, 'sine', 0.36);
    },

    // 6. Tournament End: celebratory final cadence & resonant major chord when last level completes
    playTournamentEnd: function () {
      // Ceremonial fanfare lead-in (G4/G5 -> C5/C6 -> E5 -> D5)
      playTone(392.0, 0.0, 0.2, 'triangle', 0.3);
      playTone(783.99, 0.0, 0.22, 'sine', 0.22);
      playTone(523.25, 0.16, 0.2, 'triangle', 0.32);
      playTone(1046.5, 0.16, 0.22, 'sine', 0.24);
      playTone(659.25, 0.32, 0.22, 'triangle', 0.34);
      playTone(587.33, 0.48, 0.16, 'triangle', 0.28);
      // Warm sustained finale chord (C4 + G4 + C5 + E5 + G5 + C6)
      playTone(261.63, 0.62, 1.15, 'sine', 0.28);
      playTone(392.0, 0.62, 1.05, 'triangle', 0.24);
      playTone(523.25, 0.62, 1.1, 'sine', 0.34);
      playTone(659.25, 0.62, 1.05, 'sine', 0.28);
      playTone(783.99, 0.62, 0.95, 'sine', 0.22);
      playTone(1046.5, 0.62, 0.9, 'triangle', 0.2);
    },
  };

  AudioEngine.init();
  Blindson.Audio = AudioEngine;
})(window);
