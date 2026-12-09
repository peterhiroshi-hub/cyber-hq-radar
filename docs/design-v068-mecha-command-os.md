# Cyber HQ Radar v0.6.8 — Gundam x EVA NERV MAGI Central Command OS & One-Click Adaptive Screen Resolution

> **Target**: `cyber-hq-radar` `v0.6.8` (branch `feat-v068-mecha-command-os`, base `origin/main` `d12d522`)
> **Manifest Constraint**: Zero new permissions (`approval: kept`). In `orca-plugin.json`, `capabilities`, `contributes`, `panels`, `commands`, `statusBarItems`, `settings`, and `events` remain 100% identical; only `"version": "0.6.7"` -> `"0.6.8"` and `"description"` are updated.
> **Hygiene Constraint**: Zero CJK characters and zero private hostnames, IPs, repo names, or owner names in any tracked file.

---

## 1. Overview & Architecture

Cyber HQ Radar `v0.6.8` layers a toggleable **Gundam x EVA NERV MAGI Central Command OS** tactical HUD and a **One-Click Adaptive Screen Resolution (`AUTO` / `[F]`)** scaler onto the existing `v0.6.5`–`v0.6.7` cockpit without breaking layout geometry, port anchoring, scroll containers, or 1080p export performance:

1. **Toggleable MAGI Command OS Layer (`hudOsEnabled`, `[H]`, `MAGI ON`)**:
   - Enabled by default (`true`), persisted in `localStorage['hqRadarHudOs']` (`'1'` / `'0'`).
   - Controlled via `#hudOsToggleBtn` in `.tac-right` (immediately before `#matrixToggleBtn`) and bare `[H]` keyboard shortcut (strictly guarded against typing inputs, modifier keys such as `Ctrl+H`, and open modals).
   - Toggling updates `body.hud-os-on` / `body.hud-os-off`, `#hudOsToggleBtn`, `#deckOsBadge`, and immediately repaints `#meshCanvas`.

2. **One-Click Adaptive Screen Resolution (`fitResActive`, `AUTO`, `[F]`)**:
   - Adds `<button type="button" class="zoom-btn zoom-auto" id="zoomAutoBtn" title="One-click adapt UI scale to screen resolution (F)">AUTO</button>` inside `.zoom-ctrl` immediately after `#zoomInBtn`.
   - Default initial boot remains `userZoom = 1.00`, `fitResActive = false` unless persisted `'hqRadarFitRes' === '1'` in `localStorage`.
   - `computeOptimalResolutionZoom(vpW, vpH)` computes `Math.min(vpW / 1920, vpH / 1080)` snapped to `0.05` steps and clamped to `[0.65, 1.80]` (`1280x720 -> 0.65`, `1440x900 -> 0.75`, `1512x982 -> 0.80`, `1920x1080 -> 1.00`, `2560x1440 -> 1.35`, `3840x2160 -> 1.80`, `2560x1080 -> 1.00`).
   - `applyAutoScreenFit(announce)` activates `FIT SCREEN` (`densityCompact = true`), enables `fitResActive` (`html.fit-screen-res` / `body.fit-screen-res`), applies `targetZoom` via `applyUserZoom(targetZoom, false, true)`, runs a single refinement step-down (`-0.10`, floor `0.65`) if either bay still overflows vertically, and auto-re-adapts on `window` `resize` while `fitResActive` is active.
   - CSS `body.density-compact.fit-screen-res` preserves the `100vh` zero-scrollbar cockpit lock at 2K/4K (`userZoom > 1.001`), while `html.user-zoomed-in:not(.fit-screen-res)` / `body.user-zoomed-in:not(.fit-screen-res)` preserve `v0.6.7` scrolling behavior whenever the user manually zooms (`#zoomInBtn`, `#zoomOutBtn`, `#zoomResetBtn`, Wheel, `+/-`, `0`), which clears `fitResActive`.
   - Bare `[F]` hotkey triggers `#zoomAutoBtn` (guarded against typing inputs, `Ctrl/Cmd+F`, and open modals).

3. **Tactical OS CSS Chrome (`body.hud-os-on`)**:
   - **NERV Hazard Caution Chevrons**: `2px` `::after` bottom rail on `.topbar` (cyan-emerald in nominal/active states, diagonal amber/black `repeating-linear-gradient(-45deg, ...)` when DEFCON/offline/caution is active) plus chevron caution trims on `.needs-you-bar` and `.wall-offline-bar` — zero layout height shift.
   - **Body Alert State Classes**: `renderDom()` toggles `hq-pattern-amber` (`needsYouCount > 0`), `has-defcon`, and `hq-alert-caution` on `document.body`, and `defcon-active` on `.topbar`.
   - **EVA Hexagonal AT-Field Lattice & 4-Corner Gundam Reticles**: `body.hud-os-on .deck-stage` overlays an inline zero-network SVG honeycomb hexagon lattice (`<= 0.04` stroke opacity) plus 4-corner L-reticle brackets (`pointer-events: none`).
   - **Conduit Port Safety**: Zero `clip-path` and zero `overflow: hidden` on `.bot-node`, `.squad-card`, `.host-pod`, `.host-workers`, or `.worker-slot` so external `.port-out`, `.host-port-in`, and `.w-port-in` anchors remain completely unclipped.

4. **Shared 60fps Zero-`shadowBlur` Canvas Renderers**:
   Both live `#meshCanvas` (`drawFrame()`) and offscreen `exportCinemaVideo()` (`REC 1080P`) call the exact same pure functions:
   - `computeMagiConsensus(snapshot)` -> derives real telemetry states for `melchior` (`MELCHIOR·1 // INFRA`), `balthasar` (`BALTHASAR·2 // FLEET`), `casper` (`CASPER·3 // GATE`), deterministic `syncRatio` in `[38.0, 99.8]`, and `alertLevel` (`PATTERN_AMBER` | `CAUTION` | `ACTIVE` | `NOMINAL`).
   - `drawMagiTriadHud(targetCtx, cx, topY, availH, laneW, magi, phase)` -> renders the canonical 3-node NERV MAGI consensus triangle (`BALTHASAR·2` top, `MELCHIOR·1` bottom-left, `CASPER·3` bottom-right) with circuit traces and animated signal pulse in the upper center corridor when space permits (`laneW >= 165`, `availH >= 64`).
   - `drawMechaRadarOverlay(targetCtx, cx, cy, maxR, wavePhase, ringAngle, sweepAngle, magi)` -> renders dual counter-breathing EVA AT-Field hexagons and 4 balanced `38°` diagonal Gundam optical gimbal arcs (`rArc = maxR + 10`) with orbiting verniers while leaving `0°/90°/180°/270°` clear for `N/E/S/W`.
   - `drawTargetLockReticles(targetCtx, conduits, wavePhase, clipTop, clipBottom)` -> renders `6.5px` rotated Gundam target-lock corner brackets around up to 8 priority non-clamped conduit destinations inside clip bounds.
   - `drawEvaSynchroOscilloscope(targetCtx, cx, bottomY, minTopY, laneW, wavePhase, magi, activeWorkers)` -> renders a chamfered dual-phase harmonic oscilloscope (`SYNCH // XX.X%`) in the lower corridor when `hudOsEnabled && laneW >= 150 && scopeTop >= minTopY`, falling back to the single wave when `MAGI OFF`.

---

## 2. Scope Ledger

| # | Item | Target | Verdict |
| --- | --- | --- | --- |
| 1 | Gate 1 architecture doc & scope ledger (including `AUTO` / `[F]` addendum) | `docs/design-v068-mecha-command-os.md` | Done |
| 2 | `MAGI ON` button (`#hudOsToggleBtn`), `hqRadarHudOs` persistence, `[H]` hotkey + guards | `src/panel.html` | Done |
| 3 | One-click adaptive screen resolution `#zoomAutoBtn` (`AUTO`), `computeOptimalResolutionZoom`, `applyAutoScreenFit`, `[F]` hotkey, `fit-screen-res` CSS, and `SCROLL 1:1` exit state normalization (R1) | `src/panel.html` | Done |
| 4 | `body.hud-os-on` CSS chrome: NERV chevrons, inline SVG hex lattice, 4-corner Gundam reticles, `#deckOsBadge` (`<= 1120px` hidden), `0px` `box-shadow` `.readiness-pill` brackets (R1), dead `#deckOsChip` cleanup (R1) | `src/panel.html` | Done |
| 5 | Shared Canvas helpers (`computeMagiConsensus` via `hostMaxSaturation()`, `drawMagiTriadHud`, `drawMechaRadarOverlay`, `drawTargetLockReticles`, `drawEvaSynchroOscilloscope`) wired into `drawFrame()`, `exportCinemaVideo()` (including nominal/caution topbar rail parity, R1), and `__hqLayoutMetrics()` | `src/panel.html` | Done |
| 6 | Non-regression of `v0.6.5` (`960x1080` single-row `.topbar` / `.deck-head`, strict 1-col zero-occlusion, `FIT SCREEN`, `SCROLL 1:1`), `v0.6.6` (`REC 1080P`), `v0.6.7` (`0.50x-2.00x` zoom) | `src/panel.html` | Done |
| 7 | Headless Chromium CDP test for `v0.6.8` (MAGI OS + multi-res `AUTO` / `[F]` / `SCROLL 1:1` / `960x1080` / Y-axis alignment / GPU & RAM saturation `WARN`) + manifest/README updates + hygiene & validation | `src/worker.test.ts`, `orca-plugin.json`, `README.md` | Done |

---

## 3. Non-Regression Guarantees

- **v0.6.5**: `FIT SCREEN` keeps `0` scrollbars (`brainScale`/`computeScale`), strict 1-column hosts and workers, `0` occluded conduits, and `SCROLL 1:1` preserves unified scroll with sticky `.mesh-lane`.
- **v0.6.6**: `exportCinemaVideo()` stays zero-`shadowBlur` and zero per-frame text churn on `staticCanvas`, adding the shared MAGI/EVA/Gundam overlays cleanly inside corridor/conduit clip regions.
- **v0.6.7**: Manual `0.50x`–`2.00x` UI zoom clears `fitResActive` and keeps `html.user-zoomed-in:not(.fit-screen-res)` as the sole scroll root, preserving `--hq-user-zoom` scaling across `#meshCanvas`, and keeping `.tac-right` single-row at `960px` / `1440px` / `1920px` and cleanly wrapped at `760px`.

---

## 4. Headless Chromium CDP Verification Plan (`src/worker.test.ts`)

1. Verify default `MAGI ON` state (`#hudOsToggleBtn` text `'MAGI ON'`, `body.hud-os-on`, `localStorage` persistence on toggle) and default `fitResActive === false`.
2. Verify live `magiTriad` telemetry in `__hqLayoutMetrics()` (`melchior === 'OK'`, `balthasar === 'EXEC'`, `casper === 'HOLD'`, `alertLevel === 'PATTERN_AMBER'`, `hq-pattern-amber` on `body`, `syncRatio` in `(38, 99.8]`), and verify computed NERV hazard chevron background on `.needs-you-bar` / `.topbar::after`.
3. Verify `[H]` hotkey toggle (`MAGI ON` <-> `MAGI OFF`), `localStorage['hqRadarHudOs'] === '0'`, and actual `#meshCanvas` `ctx.getImageData` pixel diff `> 0`.
4. Verify hotkey guards (`Ctrl+H`, `Ctrl+F`, typing `'h'`/`'f'` in `#hqSearchInput`, pressing `'h'`/`'f'` with Squad modal open) do not toggle `hudOsEnabled` or `fitResActive`.
5. Verify one-click `AUTO` / `[F]` across `3840x2160` (4K), `2560x1440` (2K), `1440x900`, and `1280x720`: scales `userZoom > 1.25` on 2K/4K and `< 1.0` on `1440x900`/`1280x720`, keeps `documentElement.scrollHeight <= window.innerHeight + 1`, `brainScrollable === false`, `computeScrollable === false`, `0` horizontal overflow, `#meshCanvas` aligned, and `#zoomResetBtn` clears `fitResActive === false` back to `100%`.
6. Verify `.tac-right` single-row layout at `960x800`, `1440x900`, `1920x1080`, clean wrap at `760x800`, and `1920x1080 FIT SCREEN` zero-occlusion / port alignment / zero page & console errors.
7. Verify `exportCinemaVideo` source references `drawMagiTriadHud`, `drawMechaRadarOverlay`, and `drawEvaSynchroOscilloscope`.
