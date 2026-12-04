# ♠ Blindson (`v0.0.5`)

**Blindson** is a zero-dependency, offline-first poker blinds clock and home tournament manager built with plain HTML, CSS, and JavaScript. Open `index.html` directly in any modern browser—no build step, server, or internet connection required. The current app version (`v0.0.5`) is displayed in the Home screen footer.

---

## Features

### Two Play Modes
- **Quick Blinds** — Start a blinds timer immediately using the default 10-level structure and breaks, or customize the schedule first without configuring players or buy-ins.
- **Full Tournament** — Manage a complete home poker tournament with tournament name, starting stack, optional antes, buy-in & rebuy tracking, knockout bounties, player roster, random seat draw, and end-of-game payout settlement.

### Customizable Blinds & Breaks Schedule
- **Built-in Presets**:
  - *Default 10-Level (2 Breaks)* — Timed blinds from `5/10` to `1000/2000` (10/15-minute levels) with two 10-minute color-up breaks.
  - *Default 10-Level (No Breaks)* — Same blind progression without scheduled breaks.
  - *Turbo Night (8 min levels)* — Fast 8-level structure (all 8-minute levels) with one 5-minute break.
- **Inline Schedule Editor** — Edit small blind, big blind, ante, duration, break labels/notes, insert breaks after any level, reorder rows, and optionally mark the final level as **No limit (Overtime)**.
- **Custom Presets & JSON Import/Export** — Save reusable blind structures in browser storage or export/import schedules as JSON (`blindson-structure.json`).
- **Live Schedule Preview** — View the complete schedule (completed, current, and upcoming levels/breaks) at any time during a game.

### Table-Ready Live Clock
- **High-Contrast Display & Auto/Light/Dark Theme** — Large clock digits, level progress bar, current blinds & ante, and an "Up Next" strip (including "Blinds After Break" when a break is coming up), with automatic OS theme detection (`Auto`) and a one-click `Auto / Light / Dark` cycle toggle across all views.
- **Live Telemetry** — Tracks remaining scheduled time with estimated wall-clock finish time, time until next break, and total elapsed time.
- **Effortless Pause & Host Controls** — Click anywhere on the clock stage (or press `Space`) to pause/resume. Use the bottom transport bar to jump levels (`⏮ Prev` / `Next ⏭`—automatically disabled and grayed out on the first and last level respectively) or nudge the current level by `-1m` / `+1m`.
- **Validated Numeric Inputs** — All numeric fields (blinds, durations, buy-ins, stacks, paid places, and manual Main Prize Pool) enforce numbers-only input—blocking letters, spaces, and disallowed symbols (including decimals on whole-number fields) and showing an inline `⚠ Numbers only` error cue if invalid characters are entered or pasted.
- **Fullscreen & Screen Wake Lock** — Fullscreen mode (`F`) plus automatic Wake Lock support while the clock is running to prevent the screen from sleeping.
- **Crash & Refresh Recovery** — Game state auto-saves to `localStorage` every 3 seconds and on every action, displaying an **Unfinished Game Found** resume banner on the Home screen.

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
- **Fast Roster Entry, Fixed Dealer & Seat Shuffling** — Add players one by one or paste a comma-, semicolon-, or newline-separated list (with duplicate prevention and ASCII transliteration); optionally lock a **Dealer** to a fixed seat (`1–10`, expanding to `1–X` for more than 10 seated players—including keeping a knocked-out dealer at their fixed seat or switching dealers mid-game via **♠ Dealer**); redraw table seats before the game or during breaks via **Shuffle Players**; add late entries mid-game.
  - **Cryptographically Secure Shuffling** — Seat draws use an unbiased **Fisher-Yates shuffle** powered by the browser's **Web Crypto API (`crypto.getRandomValues`)** with rejection sampling (eliminating modulo bias) by default, and automatically fall back to `Math.random()` only on older environments where `crypto.getRandomValues` is unavailable.
- **Knockouts, Out & Rebuys** — Toggle **Enable Bounty** on/off alongside **Enable Ante** in Tournament Setup. When bounties are enabled, active players show a **KO** button to record eliminations with an eliminator selector (crediting KO bounties) and optional **immediate rebuy**; when bounties are disabled, **KO** is hidden and players can be marked **Out** directly (with Undo and Re-enter support). Supports standalone rebuys (fixed or **Progressive** where each player's 1st, 2nd, 3rd… rebuy escalates by the base rebuy cost) and re-entering eliminated players.
- **Break Stack Checkups** — On every tournament break, open **Stack Checkup** to enter and edit each player's table chip stack; subsequent breaks show previous checkups as read-only columns alongside new inputs, and **Finish / Prizes** provides a read-only **Show Stack Checkups** history modal.
- **Undo History** — Up to 30 steps of undo for player, rebuy, late-entry, and knockout actions.

### 3-Step Prize Split & Settlement Wizard
When the tournament wraps up (or players agree to chop), click **Finish / Prizes** to pause the clock and run settlement:
1. **Paying Places** — Optionally adjust the **Main Prize Pool** manually using whole numbers only (with live sync across Step 1 & Step 2 and a one-click **Reset** back to the auto-calculated total), open **Show Stack Checkups** to inspect read-only chip counts from breaks, select the number of paid places (defaults to `5`, or total players when fewer than 5 are in the tournament), and confirm winners (pre-populated from active players and reverse elimination order).
2. **Splitting Rules** — Apply quick presets (*Standard %*, *Sequential `1/2`, `1/2 of rest…`*, or *Equal Split*) or mix per-place rules, then click **Show final stats →**:
   - Fraction of total (e.g. `1/2`)
   - Fraction of rest (e.g. `1/3`)
   - `%` of total / `%` of rest
   - Fixed amount
   - Remainder (rest)
   - Live payout previews show both currency amounts and effective `%` of the prize pool.
   - **Rounding & Exact Pool Total** — Defaults to **Nearest 10** (also supports Exact 2 decimals, Nearest `1`, or Nearest `5`). Earlier places round normally to the nearest `10` (≥ `...5` rounds up), while the last paid place receives the remaining pool so total payouts always equal the prize pool; if rounding would leave the last place with `0` or less, an earlier rounded-up place is stepped down so the last place still gets paid.
3. **Final stats** — View podium cards, a reconciled per-player table (Rebuys, Prize Won, Bounties, Total Payout, Invested, Net), manual pool adjustment notes when applicable, and copy a formatted text summary to the clipboard.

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
| `Space` | Live Game | Pause / Resume timer |
| `F` | Live Game | Toggle Fullscreen |
| `Esc` | Anywhere | Close open modal |

---

## Project Structure

```text
blindson/
├── index.html          # Single-page markup (Home, Setup, Live Game, Finish Wizard, Modals)
├── css/
│   └── styles.css      # Auto/Light/Dark poker-table themes, responsive layout, clock states
└── js/
    ├── defaults.js     # App version (v0.0.5), default 10-level timeline, config factory, presets, storage keys
    ├── theme.js        # Auto/Light/Dark theme manager, OS color-scheme listener, persisted preference
    ├── state.js        # Central Store, timeline normalization, player/KO/stack-checkup/undo logic, metrics
    ├── audio.js        # Web Audio API synthesizer & persisted audio preferences
    ├── timer.js        # Countdown/overtime loop, level transitions, wake lock, auto-save
    ├── prizes.js       # Fraction/percent/fixed/remainder prize split, nearest-10 rounding & settlement calculator
    ├── ui-setup.js     # Shared formatters, numeric input guards, schedule editor, presets & JSON import/export
    ├── ui-game.js      # Live clock renderer, host transport bar, player sidebar, KO/late & break stack checkup modals
    ├── ui-finish.js    # 3-step Finish & Prize Split wizard, manual pool override, stack history & clipboard export
    └── app.js          # View router, resume banner, sound modal, global keyboard shortcuts
```

> **Note on script loading:** All scripts use the `window.Blindson` namespace inside IIFEs and are loaded in order in `index.html` without ES module bundling so the app works reliably over `file://`.

---

## Browser Storage

Blindson stores all data locally in `localStorage` under four keys—nothing is sent to any external server:

- `blindson_active_state_v1` — Current/resumable game state (config, timer, players, events, break stack checkups, undo stack)
- `blindson_custom_presets_v1` — User-saved blind structure presets
- `blindson_audio_prefs_v1` — Mute state and volume level
- `blindson_theme_v1` — Selected theme mode (`auto`, `light`, or `dark`)

---

## Browser Compatibility

Works in all modern Chromium, Firefox, and Safari browsers. Optional progressive enhancements:
- **Web Crypto API (`crypto.getRandomValues`)** — Used by default for cryptographically secure, unbiased seat shuffling (automatically falls back to `Math.random()` if unavailable).
- **Screen Wake Lock API** — Keeps the display awake while the timer runs (silently skipped if unsupported or denied).
- **Fullscreen API** — Toggles full-screen table display.
- **Clipboard API** — Powers the one-click "Copy Summary" button on the final settlement screen.
