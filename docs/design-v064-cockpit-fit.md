# Cyber HQ Radar v0.6.4 — 100vh Zero-Page-Scroll Cockpit, Smart Signal Folding & Adaptive 2-Col Host Grid

> **Target**: `cyber-hq-radar` `v0.6.4` (branch `PeterHiroshi/feat-v064-cockpit-fit`, base `origin/main` `8d4748d`)  
> **Manifest Constraint**: Zero new permissions (`approval: kept`). In `orca-plugin.json`, `capabilities`, `contributes`, `commands`, `panels`, `events`, `settings`, and `statusBarItems` remain 100% unchanged; only `"version": "0.6.3"` -> `"0.6.4"` and `"description"` are updated.  
> **Hygiene Constraint**: Zero CJK characters and zero private hostnames/repositories/IPs/owners in any tracked file.

---

## 1. Problem Statement & Cockpit Fit Architecture

On large fleets (~22 Bots across 6 Squads, 5 Compute Hosts, and ~20 Workers with `11 WORKING + 5 SUCCEEDED + standby`), the unconstrained page grows beyond `2200px` vertically at `1920x1080`:
- Historical `SUCCEEDED` / `IDLE` worker rows and `0W` standby pods push live compute nodes below the fold.
- Idle Bot cards consume excess vertical space across multiple Squads.
- The center Holographic Radar (`cy`) and bottom `// LIVE TELEMETRY STREAM` drop below `y = 1080px`.

`v0.6.4` solves this with **100vh Zero-Page-Scroll Cockpit Fit** (`FIT 1080P`, default `'compact'`) paired with an instant **`FULL VIEW`** toggle (`#densityToggleBtn` / `[D]` hotkey).

---

## 2. Density Toggle (`#densityToggleBtn`, Key `D`)

- Placed in `.tac-right` immediately before `#matrixToggleBtn` and `#sfxToggleBtn`:
  - `FIT 1080P` (`body.density-compact`, default) vs `FULL VIEW` (`!density-compact`).
  - Persists to `localStorage` under `'hqRadarDensityMode'` (`'compact'` | `'full'`) inside `try/catch`.
  - `.tac-search-wrap` uses `min-width: 115px; flex: 1 1 130px; max-width: 195px;` so `[Filter...] | FIT 1080P | MATRIX ON | SFX OFF` remain on a single horizontal row on `> 760px` viewports (`1920x1080`, `1440x900`, `1180px`) while wrapping cleanly on `<= 760px` (`320px`, `760px`).
  - Key `d` / `D` toggles `#densityToggleBtn` under the full modifier/typing/modal guard (`!isTyping && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !isColorPickerOpen() && !isSquadModalOpen() && !isInspectorOpen()`).

---

## 3. 100vh Locked Shell & Independent Scroll Bays (`@media (min-width: 960px)`)

When `body.density-compact` is active at `>= 960px`:
- Root `body` locks to `height: 100vh; overflow-y: hidden;` (`.hud` `calc(100vh - 10px)` or `calc(100vh - 12px)` in `wall-mode`).
- `.deck-stage`, `.deck-grid`, `.command-bay`, and `.cmd-view.active` flex cleanly with `min-height: 0; overflow: hidden;` while `.brain-bay`, `#cmdViewJobs > .compute-bay`, `.ops-feed-list`, and `.alert-desk-list` scroll independently with thin cyan translucent scrollbars.
- `.ticker` compacts to `padding: 4px 8px` and `.log-list` to `max-height: 36px` (2 visible telemetry lines) so all HUD bars remain pinned on-screen.
- Below `960px` (`320px`, `760px`, `800px`) and in `FULL VIEW`, page scroll remains unconstrained (`overflow-y` never locked).

---

## 4. Signal-First Folding, Idle Compression & Adaptive 2-Col Host Grid

1. **Left Bay (`BOT BRAINS`)**:
   - In `density-compact`, idle Bot cards (`:not(.working):not(.needs-you):not(.unread)`) hide `.bot-task` (full summary remains in card `title` tooltip & Session Inspector) and tighten padding; `working`, `needs-you`, and `unread` Bots retain full 2-line `.bot-task` summaries and laser/progress indicators.
2. **Right Bay (`HOSTS`)**:
   - **Stateful Done/Idle Folding (`expandedDoneHosts`)**: In `density-compact` with `activeTacFilter === 'all'` and empty `searchQuery`, live workers (`working`, `permission`, `failed`, `stalled`) always render immediately; completed/idle workers collapse behind `.hw-done-toggle` (`✓ N COMPLETED / IDLE · SHOW ▾` / `✓ HIDE N COMPLETED / IDLE ▴`). Clicking `.hw-done-toggle` stops propagation so Host Spotlight is never triggered. Switching to `FULL VIEW` or filtering/searching uncollapses all matching workers immediately.
   - **`0W` Compact Standby Strip (`.host-standby-compact`)**: Non-GPU hosts with `0` workers in `density-compact` omit the verbose empty block and sparkline, keeping crisp horizontal micro-gauges and a 1-line `STANDBY · 0W · CLICK → SESSION` footer (~105–125px tall).
   - **Adaptive 2-Col Grid (`@media (min-width: 1440px)`)**: `.compute-bay` renders a 2-column CSS grid where GPU hosts, `>= 2` visible worker hosts, offline/saturated hosts, or single-host views span full width (`.host-wide`, with `.host-workers.two-col` rendering workers in 2 columns when `visibleWorkers.length >= 2`), and standby/single-worker healthy hosts pair as `.host-half` cards. Contiguous odd-length `.host-half` runs promote their trailing item to `.host-wide` (**Zero Orphan Hole Rule**).

---

## 5. Scroll-Aware Conduits & Viewport-Centered Radar (`#meshCanvas`)

- **Viewport-Centered Radar & Oscilloscope**: `rebuildLayoutCache()` clamps `cy` to the visible intersection of `.mesh-lane` and `window.innerHeight` (`[visTop, visBot]`) and passes `visBot` to `drawFrame()` so the radar and live oscilloscope (`visBot - 42`) stay visible in both `FIT 1080P` and tall `FULL VIEW` pages.
- **Scroll Conduit Clamping & Clipping**:
  - `rAF`-throttled `scroll` listeners on `.brain-bay`, `.compute-bay`, and `window` refresh cached geometry smoothly.
  - Conduits with off-screen endpoints (`y < vpTop - 2 || y > vpBottom + 2`) skip low-priority lines (`standby`, `history`, `worker-recent`) and softly clamp priority/highlighted conduits (`working`, `bot-live`, `needs-you`, `highlighted`) to `vpTop + 6` / `vpBottom - 6` at `alpha = 0.24` dashed (`edgeClamped: true`, zero halo spike).
  - `drawFrame()` clips spine, radar, conduits, packets, ripples, and oscilloscope strictly inside `.deck-grid` vertical bounds via `ctx.clip()`.
