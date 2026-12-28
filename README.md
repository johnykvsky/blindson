# ♠ Blindson

**Blindson** is a zero-dependency, offline-first poker blinds clock and home tournament manager built with plain HTML, CSS, and JavaScript. Open `index.html` directly in any modern browser—no build step, server, or internet connection required.


![Screenshot](blindson.jpg)

---

## Features

### Two Play Modes
- **Quick Blinds** — Start a blinds timer immediately using the default 10-level structure and breaks, or customize the schedule first without configuring players or buy-ins.
- **Full Tournament** — Manage a complete home poker tournament with tournament name, starting & rebuy stacks, optional antes, buy-in & rebuy tracking, knockout bounties, player roster, random seat draw, and end-of-game payout settlement.

### Customizable Blinds & Breaks Schedule
- **Built-in Presets**:
  - *Default 10-Level (2 Breaks)* — Timed blinds from `5/10` to `1000/2000` (10/15-minute levels) with two 10-minute color-up breaks.
  - *Default 10-Level (No Breaks)* — Same blind progression without scheduled breaks.
  - *Turbo Night (8 min levels)* — Fast 8-level structure (all 8-minute levels) with one 5-minute break.
- **Inline Schedule Editor** — Edit small blind, big blind, ante, duration, break labels/notes, insert breaks after any level, reorder rows, set every level to the same time with **Fill all**, and optionally mark the final level as **No limit (Overtime)**.
- **Setup Is Never Lost** — Everything filled in on the setup screen (settings, players, schedule, payout plan) is kept in the browser, separately for Full Tournament and Quick Blinds, and comes back after leaving the screen or reloading the page. **↺ Clear Setup** starts from scratch; starting the game ends the draft; importing a file replaces it.
- **Edit the Schedule Mid-Game** — The 📋 Schedule button on the game screen opens the same editor during play: upcoming levels and breaks can be changed, inserted, added or removed and take effect at once (clock, next level and planned end follow). Played rows and the current one are locked (use −1 / +1 min for the current one). Adding a level while in overtime moves play on to it.
- **Custom Presets & JSON Import/Export** — Save reusable blind structures in browser storage or export/import the whole tournament setup as JSON (name, buy-in, rebuys, stacks, ante/bounty, players with seats, fixed dealer and schedule) in a versioned `blindson-tournament` file.
- **Live Schedule Preview** — View the complete schedule (completed, current, and upcoming levels/breaks) at any time during a game.

### Table-Ready Live Clock
- **High-Contrast Display & Auto/Light/Dark Theme** — Large clock digits, level progress bar, current blinds & ante, and an "Up Next" strip (including "Blinds After Break" when a break is coming up), with automatic OS theme detection (`Auto`) and a one-click `Auto / Light / Dark` cycle toggle across all views.
- **Live Telemetry** — Tracks remaining scheduled time with estimated wall-clock finish time, time until next break, and total elapsed time.
- **Effortless Pause & Host Controls** — Click anywhere on the clock stage (or press `Space`) to pause/resume. Use the bottom transport bar to jump levels (`⏮ Prev` / `Next ⏭`—automatically disabled and grayed out on the first and last level respectively) or nudge the current level by `-1m` / `+1m`.
- **Validated Numeric Inputs** — All numeric fields (blinds, durations, buy-ins, stacks, paid places, and manual Main Prize Pool) enforce numbers-only input—blocking letters, spaces, and disallowed symbols (including decimals on whole-number fields) and showing an inline `⚠ Numbers only` error cue if invalid characters are entered or pasted.
- **Fullscreen & Screen Wake Lock** — Fullscreen mode (`F`) plus automatic Wake Lock support while the clock is running, and while a paused clock is shown fullscreen, to prevent the screen from sleeping.
- **Problems Are Shown, Not Swallowed** — The game's top bar shows **⚠ Not saving** when the browser refuses to save (storage full or blocked) and **🔅 Screen may sleep** when the browser refuses or doesn't support keeping the screen awake, with a one-time explanation. Coming back to a tab that was hidden while the clock ran shows a one-time tip that sounds can be late in background tabs (the clock itself stays exact).
- **Crash & Refresh Recovery** — Game state auto-saves to `localStorage` every 3 seconds, on every action, and when the page is hidden or closed, displaying an **Unfinished Game Found** resume banner on the Home screen. Starting a new game asks before replacing a saved one, and if the same game is opened in a second tab, the older tab stops saving and offers a reload.

### Synthesized Audio Alerts (Web Audio API)
No external MP3/WAV files required—all sounds are synthesized in-browser with volume control, mute toggle, and a built-in sound tester:
- **Game Start** — Ascending chime
- **Blinds Up** — Double bell chime
- **Break Start** — Descending gong
- **5-Second Countdown Ticks** — Plays at the end of breaks and (enabled by default) before blind increases
- **Break End** — 3-pulse "back to seats" fanfare
- **Tournament End** — Celebratory finale fanfare & chord when the last scheduled level finishes

### Live Tournament & Player Management
- **Real-Time Stats** — Active/total players, total rebuys, average stack (in chips and Big Blinds), total chips in play, main prize pool, and bounty pool/KOs.
- **Fast Roster Entry, Fixed Dealer & Seat Shuffling** — Add players one by one or paste a comma-, semicolon-, or newline-separated list (with duplicate prevention; names in any script such as `Łukasz`, `Дмитрий` or `李雷` are kept, while markup and control characters are stripped); optionally lock a **Dealer** to a fixed seat (`1–10`, expanding to `1–X` for more than 10 seated players—including keeping a knocked-out dealer at their fixed seat or switching dealers mid-game via **♠ Dealer**); redraw table seats before the game or during breaks via **Shuffle Players**; add late entries mid-game.
  - **Cryptographically Secure Shuffling** — Seat draws use an unbiased **Fisher-Yates shuffle** powered by the browser's **Web Crypto API (`crypto.getRandomValues`)** with rejection sampling (eliminating modulo bias) by default, and automatically fall back to `Math.random()` only on older environments where `crypto.getRandomValues` is unavailable.
- **Knockouts, Out & Rebuys** — Toggle **Enable Bounty** on/off alongside **Enable Ante** in Tournament Setup. When bounties are enabled, active players show a **KO** button to record eliminations with an eliminator selector (crediting KO bounties) and optional **immediate rebuy**; when bounties are disabled, **KO** is hidden and players can be marked **Out** directly (with Undo and Re-enter support). Supports standalone rebuys (fixed or **Progressive** where each player's 1st, 2nd, 3rd… rebuy escalates by the base rebuy cost) and re-entering eliminated players.
- **Break Stack Checkups** — On every tournament break, open **Stack Checkup** to enter and edit each player's table chip stack; subsequent breaks show previous checkups as read-only columns alongside new inputs, and **Finish / Prizes** provides a read-only **Show Stack Checkups** history modal.
- **Undo History** — Up to 30 steps of undo for player, rebuy, late-entry, and knockout actions.

### 3-Step Prize Split & Settlement Wizard

**Plan payouts ahead:** the **Prize Payouts** panel in Tournament Setup sets paid places, the split rules (same editor and presets as the wizard) and rounding before the game starts, with a preview from the estimated pool (players × buy-in, before rebuys). The wizard opens with that plan; places, split and rounding can still be changed at the end. The plan is saved with the game and included in exported tournament files. Setup warns when more places are planned than there are players, when the split doesn't fit the estimated pool, and that fixed amounts don't scale with the pool; the wizard explains when it can't use the plan as it is.

When the tournament wraps up (or players agree to chop), click **Finish / Prizes** to pause the clock and run settlement:
1. **Paying Places** — Optionally adjust the **Main Prize Pool** manually using whole numbers only (with live sync across Step 1 & Step 2 and a one-click **Reset** back to the auto-calculated total), open **Show Stack Checkups** to inspect read-only chip counts from breaks, select the number of paid places (starts from the planned payout, by default `5`, capped at the number of players), and confirm winners (pre-populated from active players and reverse elimination order).
2. **Splitting Rules** — Apply quick presets (*Standard %*, *Sequential `1/2`, `1/2 of rest…`*, or *Equal Split*) or mix per-place rules, then click **Show final stats →**:
   - Fraction of total (e.g. `1/2`)
   - Fraction of rest (e.g. `1/3`)
   - `%` of total / `%` of rest
   - Fixed amount
   - Remainder (rest)
   - Live payout previews show both currency amounts and effective `%` of the prize pool.
   - **Rounding & Exact Pool Total** — Defaults to **Nearest 10** (also supports Exact 2 decimals, Nearest `1`, or Nearest `5`). Payouts are rounded with the largest-remainder method: every share is rounded down to the step and the leftover steps go to the shares that lost the most, so totals always equal the prize pool and a lower place is never paid more than a higher one. Fixed amounts are paid exactly as entered. If the pool is too small for every paid place at the chosen rounding, a warning shows which places would get `0`.
3. **Final stats** — View podium cards, a reconciled per-player table (Rebuys, Prize Won, Bounties, Total Payout, Invested, Net), manual pool adjustment notes when applicable, and copy a formatted text summary to the clipboard. Results are saved with the game, so after a reload the Home screen offers **View Results**.

#### Default Payout Splits (*Standard %* Preset)
The default split is anchored on **5 paid places (`40 / 30 / 15 / 10 / 5`)** and scales automatically for fewer or more paying places (with the last paid place assigned as `Remainder` so 100% of the pool is always allocated):

| Paid Places | Split (% of Main Prize Pool, 1st → Last) |
| --- | --- |
| **1** | `100%` |
| **2** | `60%, 40%` |
| **3** | `50%, 35%, 15%` |
| **4** | `45%, 30%, 15%, 10%` |
| **5** *(default)* | `40%, 30%, 15%, 10%, 5%` |
| **6** | `38%, 28%, 14%, 10%, 6%, 4%` |
| **7** | `36%, 26%, 14%, 9%, 6%, 5%, 4%` |
| **8** | `35%, 25%, 13%, 9%, 6%, 5%, 4%, 3%` |
| **9** | `33%, 24%, 13%, 9%, 6%, 5%, 4%, 3%, 3%` |
| **10** | `32%, 23%, 13%, 9%, 6%, 5%, 4%, 3%, 3%, 2%` |
| **> 10** | Smooth geometric tail decay extended from the 10-place curve, normalized to `100%` in non-increasing order |

---

## Getting Started

### Option 1: Open Directly (No Server Needed)
1. Clone or download this repository.
2. Double-click `index.html` (or open it in your browser via `file://`).

### Option 2: Run with a Local Static Server
If you prefer serving over HTTP (for example, to access from a tablet/TV on your local network or ensure Clipboard/Wake Lock APIs work on all browsers):

```bash
# Using Python 3
python3 -m http.server 8080
```

Then open `http://localhost:8080` in your browser.

---

## Keyboard Shortcuts

| Key | Context | Action |
| --- | --- | --- |
| `Space` | Live Game | Pause / Resume timer (also `Enter` when the clock is focused) |
| `F` | Live Game | Toggle Fullscreen |
| `Esc` | Anywhere | Close open modal |

---

## Project Structure

```text
blindson/
├── index.html          # Single-page markup (Home, Setup, Live Game, Finish Wizard, Modals)
├── css/
│   └── styles.css      # Auto/Light/Dark poker-table themes, responsive layout, clock states
├── js/
│   ├── defaults.js     # App version (v0.1.1), default 10-level timeline, config factory, presets, storage keys
│   ├── theme.js        # Auto/Light/Dark theme manager, OS color-scheme listener, persisted preference
│   ├── state.js        # Central Store, timeline normalization, player/KO/stack-checkup/undo logic, metrics
│   ├── audio.js        # Web Audio API synthesizer & persisted audio preferences
│   ├── timer.js        # Countdown/overtime loop, level transitions, wake lock, auto-save
│   ├── prizes.js       # Fraction/percent/fixed/remainder prize split, nearest-10 rounding & settlement calculator
│   ├── ui-setup.js     # Shared formatters, numeric input guards, schedule editor, presets & JSON import/export
│   ├── ui-game.js      # Live clock renderer, host transport bar, player sidebar, KO/late & break stack checkup modals
│   ├── ui-finish.js    # 3-step Finish & Prize Split wizard, manual pool override, stack history & clipboard export
│   └── app.js          # View router, resume banner, sound modal, global keyboard shortcuts
├── tests/              # Node test suite (no dependencies)
│   ├── helpers/load-app.js   # Loads js/ into Node with fake browser APIs and a controllable clock
│   ├── *.test.js       # defaults, util, timeline, players, persistence, timer, prizes, editors, export
│   └── e2e/            # Playwright end-to-end test of a whole tournament in Chromium
├── playwright.config.js
└── package.json        # Test scripts; Playwright is a dev dependency for e2e only (the app has no build step or dependencies)
```

> **Note on script loading:** All scripts use the `window.Blindson` namespace inside IIFEs and are loaded in order in `index.html` without ES module bundling so the app works reliably over `file://`.

---

## Running Tests

The logic modules (state, timer, prizes, defaults, input guards) are covered by a test suite that uses Node's built-in test runner, so there is nothing to install. With Node.js 22 or newer:

```bash
npm test
# or, without npm:
node --test "tests/*.test.js"
```

Each test loads a fresh copy of the browser scripts with fake `localStorage`, Wake Lock, timers and a controllable clock (`tests/helpers/load-app.js`).

### End-to-end test

`tests/e2e/tournament.spec.js` plays a whole tournament through the real page in Chromium: it sets up the settings, a blind schedule with a break, an ante and an unlimited final level, four players and a planned payout, then runs the clock through every level, pauses, records a rebuy and knockouts, settles prizes and checks the saved results after a reload. The browser clock is faked, so 1–2 minute levels play out in about three seconds while the clock, blinds, next level, planned end and elapsed time are checked to the second.

`tests/e2e/export-import.spec.js` sets up a tournament with every option changed from its default (stacks, buy-in and rebuys, progressive rebuy, bounty, ante, a schedule with a break and an unlimited final level, shuffled seats, a fixed dealer, a planned payout using every rule type, and the blinds-up warning), exports it, starts a fresh empty tournament, imports the downloaded file, and checks that the setup and the screen match exactly.

- `tests/e2e/reload-recovery.spec.js` reloads the page in the middle of a tournament and checks that it resumes paused exactly where it was (level, time left, elapsed time, players, rebuys, knockouts, bounties, undo) and carries on; discarding the saved game removes it.
- `tests/e2e/quick-blinds.spec.js` covers Quick Blinds: the one-click start, the host controls (±1 minute, next/previous level, click to pause), quitting to home, a customized schedule run into overtime, and the confirmation before replacing a saved game.
- `tests/e2e/player-management.spec.js` covers players during a game: late entry (a duplicate name is refused), progressive rebuys, marking a player out, re-entry, undo of each step, changing the fixed dealer, and an undoable seat shuffle on a break.

- `tests/e2e/safety-checks.spec.js` covers the safety checks: a broken schedule (small blind above big blind, zero big blind, ending on a break) blocks Start Game with the problem listed and its row marked; starting over a saved game asks first and "Keep Saved Game" keeps it; custom presets save (a name is required), load, survive a reload and delete, while built-in presets cannot be deleted; and a second tab taking over the game pauses the first, which stops saving and offers a reload.

- `tests/e2e/live-schedule.spec.js` edits the schedule during a game: played and current rows are locked, upcoming rows change (values, an inserted break, an added and a deleted level) with the clock, next level and planned end following, problems are flagged, and adding a level in overtime plays on.
- `tests/e2e/warnings.spec.js` checks the top-bar warnings (screen-awake refused or unsupported, saving refused and recovered) and the one-time background-tab tip.

- `tests/e2e/setup-draft.spec.js` checks that an unfinished setup survives leaving the screen and a reload (separately per mode), that **Clear Setup** and starting the game end it, and that importing a file replaces it, also when the file is for the other mode.

```bash
npm install                          # installs Playwright (dev only)
npx playwright install chromium      # one-time browser download
npm run test:e2e
```

---

## Browser Storage

Blindson stores all data locally in `localStorage` under six keys—nothing is sent to any external server:

- `blindson_active_state_v1` — Current/resumable game state (config, timer, players, events, break stack checkups, undo stack)
- `blindson_custom_presets_v1` — User-saved blind structure presets
- `blindson_audio_prefs_v1` — Mute state and volume level
- `blindson_theme_v1` — Selected theme mode (`auto`, `light`, or `dark`)
- `blindson_tips_v1` — Which one-time tips have been shown
- `blindson_setup_draft_v1` — The unfinished setup (before Start Game), one per mode: restored when setup is opened again, cleared when the game starts, by **Clear Setup**, and replaced by an import. Kept apart from the saved game, which it never touches

---

## Browser Compatibility

Works in all modern Chromium, Firefox, and Safari browsers. Optional progressive enhancements:
- **Web Crypto API (`crypto.getRandomValues`)** — Used by default for cryptographically secure, unbiased seat shuffling (automatically falls back to `Math.random()` if unavailable).
- **Screen Wake Lock API** — Keeps the display awake while the timer runs, or while it is paused in fullscreen (silently skipped if unsupported or denied).
- **Fullscreen API** — Toggles full-screen table display.
- **Clipboard API** — Powers the one-click "Copy Summary" button on the final settlement screen.
