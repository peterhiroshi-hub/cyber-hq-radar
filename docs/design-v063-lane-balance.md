# Cyber HQ Radar v0.6.3 — Design Addendum & Scope Ledger

> **Target**: `cyber-hq-radar` `v0.6.3` (branch `PeterHiroshi/feat-v063-rebalance-right-bay`, base `v0.6.2`)  
> **Manifest Constraint**: Zero new permissions (`approval: kept`). In `orca-plugin.json`, keep `capabilities`, `contributes`, `commands`, `panels`, `events`, `settings`, and `statusBarItems` 100% unchanged; bump `"version": "0.6.2"` -> `"0.6.3"` and update `"description"`.  
> **Hygiene Constraint**: Zero CJK characters and zero private hostnames/repositories/IPs in any tracked file.

---

## 1. Layout & Density Architecture

### 1.1 Rebalanced `.deck-grid` Proportions (Right Host Trim & Expanded Center Mesh Corridor)
Owner review of `v0.6.2` on a live `1920x1080` fullscreen wallboard confirmed that Left `BOT BRAINS` (`~24%`, `~461px`) was well proportioned, while Right `HOSTS` (`minmax(760px, 1.55fr)` -> `~58%`, `~1107px`) left excessive dead width inside gauges and worker slots and compressed Center `TAILSCALE MESH` to `~17%` (`~321px`).

We rebalance `.deck-grid, body.wall-mode .deck-grid` across explicit breakpoints so Center `TAILSCALE MESH` roughly doubles into a commanding neural corridor while Right `HOSTS` trims to a crisp ~41.5% (capped at `840px` on ultrawide displays):

| Viewport / Breakpoint | Rule (`.deck-grid` & `body.wall-mode .deck-grid`) | Left `BOT BRAINS` | Center `TAILSCALE MESH` | Right `HOSTS` |
| --- | --- | --- | --- | --- |
| **`1920x1080` (`>= 1440px`)** | `clamp(350px, 24vw, 470px) minmax(360px, 1fr) clamp(580px, 41.5vw, 840px)` (`gap: 10px`) | `~461px` (`24.0%`) | `~604–616px` (`~31.5–32.1%`) | `~797px` (`41.5%`) |
| **`1440px` (`>= 1440px` entry)** | `clamp(350px, 24vw, 470px) minmax(360px, 1fr) clamp(580px, 41.5vw, 840px)` (`gap: 10px`) | `350px` (`24.3%`) | `~419–431px` (`~29–30%`) | `597.6px` (`41.5%`) |
| **`2560x1080` / `2560x1440` (Ultrawide)** | Same `>= 1440px` rule (`max-width: 840px` right clamp) | `470px` (`18.4%`) | `>= 1150px` (`~46.6%`) | `840px` (`32.8%`, capped) |
| **`960px–1439px` (`1175–1180px` & `960px` entry)** | `clamp(256px, 29vw, 370px) minmax(150px, 0.56fr) minmax(436px, 1.04fr)` (`gap: 8px`) | `~278–342px` (`29.0%`) | `~150–280px` (`~16–24%`) | `~436–520px` (`~44–45%`) |
| **`< 960px` Wallboard Fallback (`800px` / `761px`)** | `body.wall-mode .deck-grid`: `clamp(190px, 24vw, 270px) minmax(115px, 0.50fr) minmax(360px, 1.10fr)` (`gap: 8px`); 5-GPU gauges wrap to `repeat(3, minmax(0, 1fr))` at `<= 959px` | `190–270px` | `>= 115px` | `>= 360px` |
| **`320px` Narrow Sidebar (`<= 760px`, non-wallboard)** | `minmax(0, 1fr)` vertical stack (untouched) | `100%` | Compact pill strip | `100%` |

---

## 2. Cyberpunk x Matrix Visual Upgrade (`src/panel.html`)

### 2.1 True Matrix Phosphor Digital Rain Engine (`#meshCanvas`)
- Replaces floating circular `motes` in `drawFrame()` with a deterministic, zero-`shadowBlur`, pre-allocated `136`-column Matrix Phosphor Rain engine (`MATRIX_POOL_SIZE = 136`, `MATRIX_COL_STEP = 20`, `MATRIX_CELL_H = 12`).
- **Glyph Set**: Programmatically assembled `0xFF71-0xFF9D` half-width katakana + `0123456789ABCDEF` + geometric cyber symbols (`◈◇◊⌘`) for zero literal CJK source bytes and crisp monospace rendering.
- **Spatial Zoning for Legibility**:
  - **Center `TAILSCALE MESH` Corridor (`laneBox`)**: Hero phosphor stream (`#e9fff4` / `#7effc2` head at `alpha 0.58–0.72`, cascading `#00ff88` -> `#00b860` -> `#004224` tail).
  - **Left & Right Margins**: Dim ambient rain (`alpha <= 0.085`) strictly underneath `.deck-grid` (`z-index: 1` vs `z-index: 2`) behind high-opacity obsidian surfaces (`rgba(4, 9, 19, 0.95)` on `.brain-bay`/`.host-pod`, `rgba(4, 9, 19, 0.96)` on `.model-mix-strip`, `rgba(6, 11, 22, 0.97)` end-stop on `.needs-you-bar`, and opaque `#040811` on `.compute-bay`).
- **Live Fleet Coupling**:
  - When `activeWorkers > 0`, 11–14% of corridor drops flash cyber-cyan (`#00f0ff`) / neon-magenta (`#ff2a85`) packet glitches and rain speed accelerates by `+25%`.
  - When `needsYouCount > 0`, the outer radar perimeter ring and status readout switch to amber warning phosphor (`#ffb800`).
- **Holographic Radar Upgrade**:
  - `4` concentric rings (dashed inner tracks), cardinal crosshair reticle (`N / E / S / W`), `24` counter-rotating degree ticks, dual-color Matrix emerald + cyber-cyan sweep sector, expanding center pulse ping, and a bottom radar readout clearing `.mesh-pill` and the oscilloscope wave.
- **Accessibility & Export Parity**:
  - Respects `prefers-reduced-motion: reduce` (renders a single crisp static Matrix + radar frame without continuous `requestAnimationFrame` churn) and pauses when `document.hidden`.
  - Upgrades `renderCinemaAt()` in the 1080p showcase exporter with deterministic Matrix phosphor columns across the center corridor.

### 2.2 Tactical Hardware HUD Surface
- Refines `:root` tokens (`--bg: #02060b`, `--panel: rgba(5, 11, 21, 0.92)`, `--panel-deep: rgba(3, 8, 16, 0.96)`, `--matrix: #00ff88`, `--text: #eef9ff`, `--muted: #8cb2d4`).
- Upgrades `body::before` / `body::after` to a subtle `24px` Matrix-emerald + cyber-cyan dual micro-grid and razor-thin CRT scanlines (`pointer-events: none`).
- Adds crisp top phosphor highlights across `.box`, `.brain-bay`, `.host-pod`, `.squad-box`, `.gauge`, `.spark-wrap`, `.inspector`, and backlit `.mesh-pill` transponder badges while keeping active hosts/bots unmistakably highlighted.

---

## 3. Direct Usability Polish
- **1-Click `MATRIX ON / OFF` Toggle (`#matrixToggleBtn`)**: Placed next to `#sfxToggleBtn` in `.tactical-bar` (`.tac-right` uses `flex-wrap: nowrap` on desktop `> 760px` with `max-width: 225px` search input so filter + `MATRIX ON` + `SFX OFF` stay on a single horizontal row, wrapping cleanly at `<= 760px`); toggles `body.matrix-off` and persists in `localStorage` (`hqRadarMatrixRain`).
- **Power-User Hotkeys** (`!isTyping && !ev.metaKey && !ev.ctrlKey && !ev.altKey` and guarded against `!isColorPickerOpen() && !isSquadModalOpen() && !isInspectorOpen()` so modals/drawers and `Ctrl+/`/`Cmd+/`/`Alt+/` shortcuts are never hijacked):
  - `1` / `2` / `3`: Switch Right Pane tab (`LIVE JOBS` / `OPS FEED` / `ALERT DESK`).
  - `N`: Trigger `#kpiNeedsChip` / top `NEED ME` jump (or show `"No pending NEED ME decisions"` toast when empty).
  - `M`: Toggle `#matrixToggleBtn`.
  - `/`, `Esc`, `R`, `[` / `]`: Preserved unchanged.
- **Interactive Affordance**: Clear `↗ SESSION` cue on `.worker-slot` rows and updated `[TIP]` legend in `.inspector`.

---

## 4. Scope Ledger

| File | Planned Change | Status |
| --- | --- | --- |
| `docs/design-v063-lane-balance.md` | Gate 1 design addendum & scope ledger | Done |
| `orca-plugin.json` | Bump `"version": "0.6.2"` -> `"0.6.3"` and update `"description"` (zero capability/contributes changes) | Done |
| `README.md` | Add `v0.6.3` release highlights for rebalanced lanes, Matrix rain engine, and hotkeys | Done |
| `src/panel.html` | Rebalance `.deck-grid` & `wall-mode` columns, Matrix digital rain + radar upgrade, obsidian/phosphor HUD polish, `#matrixToggleBtn`, `[1/2/3/N/M]` hotkeys, `renderCinemaAt` Matrix columns | Done |
| `src/worker.test.ts` | Update `v0.6.3` CDP geometry checks (`320px`, `1175px`, `1180px`, `1920px`, `2560px` ultrawide) + interactive `#matrixToggleBtn`, `M`, and `1`/`2`/`3` hotkey verification | Done |
