# Cyber HQ Radar v0.6.7 — Multi-Modal UI Zoom (Mouse, Keyboard & Trackpad)

> **Target**: `cyber-hq-radar` `v0.6.7` (branch `PeterHiroshi/feat-v067-ui-zoom`, base `origin/main` `512ed26`)
> **Manifest Constraint**: Zero new permissions (`approval: kept`). In `orca-plugin.json`, `capabilities`, `contributes`, `commands`, `panels`, `events`, `settings`, and `statusBarItems` remain 100% unchanged; only `"version": "0.6.6"` -> `"0.6.7"` and `"description"` are updated.
> **Hygiene Constraint**: Zero CJK characters and zero private hostnames, repositories, IPs, or owner names in any tracked file.

---

## 1. Problem Statement

Previously, Cyber HQ Radar UI scaling relied solely on native trackpad pinch zoom or browser-level zoom:
- Mouse and keyboard users had no in-app zoom controls (`Ctrl/Cmd + Mouse Wheel`, clickable HUD zoom controls, or keyboard zoom shortcuts).
- Inside locked `100vh` `FIT SCREEN` (`body.density-compact`) or embedded Orca plugin panels, standard browser zoom either failed to expand the viewport cleanly or caused `applyCockpitFitScale()` to shrink bay contents back down.
- Applying CSS `zoom` on `.hud` without adjusting Blink `getBoundingClientRect()` deltas and `#meshCanvas` transform scaling caused canvas conduits, radar centering, and clipping bounds to drift away from DOM port anchors.

---

## 2. Scope Ledger

| File | Planned Change | Status |
| --- | --- | --- |
| `docs/design-v067-ui-zoom.md` | Gate 1 design doc: multi-modal zoom controls, CSS `zoom` & `#meshCanvas` coordinate math, persistence, CDP test plan | Done |
| `src/panel.html` | Unified `userZoom` state (`0.50`–`2.00`), `hqRadarUserZoom` persistence, `.zoom-ctrl` Tactical Bar buttons, `Ctrl/Cmd + Wheel` & trackpad pinch handler, bare + `Ctrl/Cmd` keyboard shortcuts, `body.user-zoomed-in` layout rules, Blink CSS zoom `#meshCanvas` math | Done |
| `src/worker.test.ts` | Headless Chromium CDP test for `v0.6.7`: button/wheel/keyboard zoom, input guards, `#meshCanvas` conduit alignment & canvas crispness at `0.8x` and `1.3x` in `FIT SCREEN` & `SCROLL 1:1` | Done |
| `orca-plugin.json` | Bump `"version": "0.6.6"` -> `"0.6.7"` and update `"description"` (`approval: kept`) | Done |
| `README.md` | Add `v0.6.7` release highlights and multi-modal UI zoom controls documentation | Done |

---

## 3. Multi-Modal Zoom Controls & State

### 3.1 Unified Zoom State (`userZoom`) & Persistence
- **Bounds & Step**: `USER_ZOOM_MIN = 0.50`, `USER_ZOOM_MAX = 2.00`, `USER_ZOOM_STEP = 0.10`, default `1.00`.
- **Clamping & Rounding**: `clampUserZoom(v)` clamps to `[0.50, 2.00]` and rounds to 2 decimal places (`Math.round(clamped * 100) / 100`).
- **Persistence**: Reads initial `userZoom` from `window.localStorage.getItem('hqRadarUserZoom')` inside `try/catch` and writes updated values back to `'hqRadarUserZoom'` inside `try/catch`.
- **`applyUserZoom(nextZoom, announce)`** (exposed in panel scope and on `window.applyUserZoom`):
  1. Updates `userZoom = clampUserZoom(nextZoom)`.
  2. Sets `--hq-user-zoom` on `document.documentElement` and `.hud`.
  3. Toggles `user-zoomed-in` on both `document.documentElement` and `document.body` when `userZoom > 1.001`.
  4. Updates `#zoomResetBtn` label (`Math.round(userZoom * 100) + '%'`), active highlight (`.on` when `userZoom !== 1`), and disabled states on `#zoomOutBtn` (`<= 0.50`) / `#zoomInBtn` (`>= 2.00`).
  5. Persists `userZoom` to `localStorage['hqRadarUserZoom']` inside `try/catch`.
  6. Shows a non-intrusive toast (`ZOOM 120%`, etc.) when `announce` is true.
  7. Runs and rAF-schedules `applyCockpitFitScale(true)` + `resizeCanvas()` (and repositions open `#sqColorPopover` if needed) so DOM bays and `#meshCanvas` stay synchronized immediately and post-paint.
  8. Keeps `exportCinemaVideo()` completely unaffected at `1920x1080` (cinema export draws to its own offscreen `1920x1080` canvas).

### 3.2 Mouse & Trackpad Controls
1. **Tactical Bar `.zoom-ctrl` Group** inside `.tac-right` (immediately before `#densityToggleBtn`):
   - `#zoomOutBtn` (`−`, `title="Zoom Out (- or Ctrl/Cmd+Wheel)"`): decrements `userZoom` by `0.10`.
   - `#zoomResetBtn` (`100%`, `title="Reset Zoom to 100% (0 or Ctrl/Cmd+0)"`): resets `userZoom` to `1.00`, highlighted (`.on`) whenever `userZoom !== 1`.
   - `#zoomInBtn` (`+`, `title="Zoom In (+ or Ctrl/Cmd+Wheel)"`): increments `userZoom` by `0.10`.
   - `.tac-right` maintains `flex-wrap: nowrap` on desktop (`>= 960px`) and wraps cleanly on narrow screens (`<= 760px`).
2. **Mouse Wheel + Modifier & Trackpad Pinch (`window` `wheel` listener with `{ passive: false }`)**:
   - Triggers only when `(ev.ctrlKey || ev.metaKey) && !ev.altKey`.
   - Calls `ev.preventDefault()` to prevent native browser page scaling from fighting in-app zoom.
   - Normalizes `ev.deltaY` by `deltaMode` (lines/pages to pixels):
     - Discrete notched mouse wheel (`Math.abs(dy) >= 40`, e.g., `±120`): clears sub-step accumulator and steps by `-Math.sign(dy) * 0.10`.
     - Smooth trackpad pinch (`Math.abs(dy) < 40`, e.g., `ctrlKey: true` small `deltaY`): accumulates fractional delta (`-dy * 0.004`) and applies smooth `0.01` increments as the threshold is crossed.
   - Unmodified `wheel` events (`!ev.ctrlKey && !ev.metaKey`) return immediately without `preventDefault()`, preserving native scroll in `.brain-bay`, `.compute-bay`, `.ops-feed-list`, `.alert-desk-list`, and page body.

### 3.3 Keyboard Shortcuts & Input Guards
In the global `document` `keydown` handler:
1. **`Ctrl` / `Cmd` Modified Shortcuts (`(ev.ctrlKey || ev.metaKey) && !ev.altKey`)**:
   - Handled before the bare-key `isTyping` early return (unless `ev.defaultPrevented` or `ev.target?.isContentEditable`):
     - `+`, `=`, `NumpadAdd` -> zoom in (`+0.10`, `ev.preventDefault()`).
     - `-`, `_`, `NumpadSubtract` -> zoom out (`-0.10`, `ev.preventDefault()`).
     - `0`, `Numpad0` -> reset to `100%` (`ev.preventDefault()`).
2. **Bare Single-Key Shortcuts**:
   - Guarded by existing `if (isTyping || ev.metaKey || ev.ctrlKey || ev.altKey) return;` and `if (isColorPickerOpen() || isSquadModalOpen() || isInspectorOpen()) return;`:
     - `+`, `=`, `NumpadAdd` -> zoom in (`+0.10`).
     - `-`, `NumpadSubtract` -> zoom out (`-0.10`).
     - `0`, `Numpad0` -> reset to `100%`.
   - Typing `+`, `-`, or `0` inside `#hqSearchInput` or any `<input>` / `<textarea>` / `<select>` / `contentEditable` never triggers bare zoom shortcuts.

---

## 4. CSS `zoom` Layout & Blink `#meshCanvas` Coordinate Math

### 4.1 `.hud` Zoom Scaling (`FIT SCREEN` vs `SCROLL 1:1`)
- `.hud` applies `zoom: var(--hq-user-zoom, 1);`.
- **Zoomed Out / Normal (`userZoom <= 1.001`)**:
  - In `FIT SCREEN` (`@media (min-width: 960px)` `body.density-compact:not(.user-zoomed-in)`), `.hud` uses `height: calc((100vh - 10px) / var(--hq-user-zoom, 1))` (and `12px` in `wall-mode`) so `.hud` spans 100% of the viewport width and height with zero dead margins.
  - In `SCROLL 1:1`, `.hud` uses `min-height: calc((100vh - 10px) / var(--hq-user-zoom, 1))` (and `12px` in `wall-mode`), and sticky `.mesh-lane` uses `max-height: calc((100vh - 16px) / var(--hq-user-zoom, 1))`.
- **Zoomed In (`userZoom > 1.001`, `user-zoomed-in` on `html` and `body`)**:
  - Unlocks viewport scrolling solely on `html.user-zoomed-in` (`overflow: auto; max-width: none;`), while keeping `body.user-zoomed-in` (`max-width: none; overflow: visible; height: auto; min-height: 100vh;`) as a non-scrolling container so `document.documentElement` remains the single scroll root for both `window.scrollX` horizontal scrolling and `position: sticky` on `.mesh-lane` in `SCROLL 1:1`.
  - Sets `.hud` to `height: auto; min-height: calc(100vh - 10px); min-width: min-content; overflow: visible;` (and `min-height: calc(100vh - 12px)` in `wall-mode`).
  - Because `.hud` keeps at least unzoomed `100vh - 10px` local height instead of dividing by `userZoom`, `applyCockpitFitScale()` does not shrink `#brainScale`/`#computeScale` to cancel the zoom; cards, gauges, and typography genuinely scale up by `userZoom` with clean vertical and horizontal page scrolling.

### 4.2 Blink `getBoundingClientRect()` & `#meshCanvas` Math
In Blink (Chromium), when `.hud` has `zoom: z`:
- `#meshCanvas` (`position: absolute; inset: 0; width: 100%; height: 100%`) covers `deckStage`'s padding box (`localW = deckStage.clientWidth` by `localH = deckStage.clientHeight` in local CSS pixels), and Blink visually scales it to `(localW * z) × (localH * z)` viewport pixels.
- `el.getBoundingClientRect()` returns **viewport CSS pixels**, already scaled by ancestor `zoom` (`z` for `#meshCanvas` / `deckStage`, and `z * bayScale` for cards inside `#brainScale`/`#computeScale`). Therefore, any delta `(r.left - canvasRect.left)` is scaled by `z` regardless of inner bay scale.
- **`resizeCanvas()`**:
  - Anchors `rect` to `canvas.getBoundingClientRect()` (falling back to `deckStage.getBoundingClientRect()` when hidden in stacked mode).
  - Computes `localW = deckStage.clientWidth || Math.max(320, (rect.width || 450) / z)` and `localH = deckStage.clientHeight || Math.max(420, (rect.height || 520) / z)`.
  - Allocates crisp backing pixels: `canvas.width = Math.max(320, Math.ceil(localW * z * dpr))`, `canvas.height = Math.max(420, Math.ceil(localH * z * dpr))` (`dpr = Math.min(window.devicePixelRatio || 1, 1.5)`).
  - Sets `ctx.setTransform(canvas.width / Math.max(1, localW), 0, 0, canvas.height / Math.max(1, localH), 0, 0)` (which equals `dpr * z` whenever above floor dimensions, and avoids stretch drift if below).
- **`rebuildLayoutCache()`**:
  - Anchors origin `stageRect` to `canvas.getBoundingClientRect()` (with `deckStage.getBoundingClientRect()` fallback when canvas has `0x0` bounds) to eliminate the 1px `.box` border offset (`2px` at `2.0x` zoom).
  - Uses `w = deckStage.clientWidth || (stageRect.width ? stageRect.width / z : 450)` and `h = deckStage.clientHeight || (stageRect.height ? stageRect.height / z : 520)`.
  - Divides all `getBoundingClientRect()` deltas (`relPos`, `laneBox`, `brainBox`, `brainRect`, `computeRect`, `clipRect`) by `z` (`invZ = 1 / z`).
  - Converts viewport vertical bounds to local `.deck-stage` coordinates via `vpTopLocal = (-stageRect.top + 8) * invZ` and `vpBotLocal = (-stageRect.top + window.innerHeight - 8) * invZ` so sticky radar centering (`cx`, `cy`) and oscilloscope (`visBot - 42`) remain viewport-centered across `0.50x..2.00x`.

---

## 5. Headless Chromium CDP Test Plan (`src/worker.test.ts`)

Add a dedicated `v0.6.7` headless Chromium CDP test serving `src/panel.html` at `1920x1080` with live Bots, Squads, Hosts, and Workers:
1. **Mouse Button Controls & Reload Persistence**: Click `#zoomInBtn`, `#zoomOutBtn`, `#zoomResetBtn`; verify `--hq-user-zoom`, `#zoomResetBtn` label (`110%`, `100%`) & `.on` highlight state, `body.user-zoomed-in` toggle, `localStorage['hqRadarUserZoom']`, and `Page.reload` restoration of `--hq-user-zoom` and `#zoomResetBtn` text.
2. **Mouse Wheel & Trackpad Pinch**: Dispatch `WheelEvent('wheel', { ctrlKey: true, deltaY: -120 })` and `{ ctrlKey: true, deltaY: 120 }` plus smooth trackpad pinch (`ctrlKey: true, deltaY: -10`); verify `userZoom` updates cleanly while unmodified `WheelEvent('wheel', { deltaY: 120 })` leaves `userZoom` unchanged.
3. **Keyboard Shortcuts & Input Guards**: Dispatch bare `=`/`+`, `-`, `0` and `Ctrl`/`Meta` + `=`/`-`/`0`; verify zoom in/out/reset, and verify typing `+`, `-`, `0` inside `#hqSearchInput` does NOT change `userZoom`.
4. **`#meshCanvas` Alignment, Sticky Radar & Horizontal Scroll (`0.8x`, `1.3x` & `1.5x` in `FIT SCREEN` & `SCROLL 1:1`)**:
   - Inspect `window.__hqLayoutMetrics()`, `.bot-node .port-out` / `.host-pod .host-port-in` local canvas positions (`(r.left - canvasRect.left + r.width / 2) / userZoom`), and `#meshCanvas.width` / `#meshCanvas.height`.
   - Assert `conduitCount > 0`, conduit `src` / `dst` match actual port local positions within `<= 2.0px` (zero `(0,0)` collapse or border/zoom drift), `canvas.width >= localW * userZoom` and `canvas.height >= localH * userZoom`, horizontal `window.scrollX > 0` works at `1.5x`, sticky `.mesh-lane` (`laneTop >= 0` & viewport-centered radar) holds at `1.3x` in `SCROLL 1:1` after `window.scrollTo(..., 600)`, and zero `pageErrors` / `consoleErrors`.
