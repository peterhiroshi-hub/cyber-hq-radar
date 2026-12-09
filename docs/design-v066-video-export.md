# Cyber HQ Radar v0.6.6 — 1080p Cinema Video Export Parity & Zero-Stutter Pipeline

> **Target**: `cyber-hq-radar` `v0.6.6` (branch `PeterHiroshi/feat-v066-video-export`, base `origin/main` `45b8b16`)  
> **Manifest Constraint**: Zero new permissions (`approval: kept`). In `orca-plugin.json`, `capabilities`, `contributes`, `commands`, `panels`, `events`, `settings`, and `statusBarItems` remain 100% unchanged; only `"version": "0.6.5"` -> `"0.6.6"` and `"description"` are updated.  
> **Hygiene Constraint**: Zero CJK characters and zero private hostnames, repositories, IPs, or owner names in any tracked file.

---

## 1. Root Cause Analysis

Inspection of the `● REC 1080P` showcase video pipeline (`exportCinemaVideo()` in `src/panel.html`) revealed two distinct root causes behind the reported issues:

### 1.1 Outdated Layout (`v0.5.x` Mockup vs `v0.6.5+` Live UI)
`exportCinemaVideo()` still rendered an early `v0.5.x` hardcoded layout rather than mirroring the live `v0.6.5+` command cockpit:
- **Missing HUD & State Controls**: No DEFCON Readiness pill (`DEFCON ALERT` / `ACTIVE OPS` / `NOMINAL`), no `FLEET %` KPI chip, no Tactical Bar (`ALL | ACTIVE | ALERTS | STALLED`, focused Squad scope chip, `FIT SCREEN` / `SCROLL 1:1`, `MATRIX ON/OFF`, `SFX ON/OFF`), no `// LIVE TEAM TOPOLOGY` legend strip, no `NEEDS YOU` action bar, and no Right Bay `LIVE JOBS | OPS FEED | ALERT DESK` tab bar.
- **Wrong Proportions**: Used `botLeftX=56, botW=430` and `hostX=1130, hostW=754` instead of the balanced `@media (min-width: 1440px)` 3-column cockpit proportions (`Left Bay 460px`, `Center Corridor 620px`, `Right Command Bay 780px` with `10px` gaps).
- **Missing Left Bay Squad Architecture**: Ignored `botVisible()` filtering and flattened all Bots into uniform cards without Expanded Squad Boxes (12+ `squadColorCssVars` tints, `▼` header, `N BOTS`, `N RUN`, vertical guide rail), Collapsed Squad Cards (2x2 status dot matrix, `▸`, member/run/need counts, avg `progressPct` bar, unified `portOut`), idle Bot summary compression in `FIT SCREEN`, or Bot `progressPct` bars.
- **Missing Right Bay v0.6.5+ Features**: Ignored `activeCmdTab` (`OPS FEED` / `ALERT DESK` / `LIVE JOBS`), `hostAccentMeta` role chips/accent borders, saturation pills (`>= 85%`), CPU/GPU mini sparklines, `0W` compact standby strip (`STANDBY · 0W · CLICK → SESSION`), 5-gauge GPU row (`CPU / RAM / DISK / GPU / VRAM`), worker `progressPct` bars, and `✓ N COMPLETED / IDLE · SHOW` worker folding (`expandedDoneHosts`).
- **Outdated Center Arena**: Missing `N/E/S/W` crosshair reticle, counter-rotating degree hash marks, dual-color emerald/cyan sweep, expanding pulse ping, Matrix status readout, and `matrixRainEnabled` toggle respect.

### 1.2 Frame Stutter & Jitter
Three compounding bottlenecks caused visible stuttering in exported `1080p` clips:
1. **Concurrent Dual Render Loops**: The live `#meshCanvas` `drawFrame()` loop kept executing at 60fps in the background while `exportCinemaVideo()` ran a second `1920x1080` Canvas2D pipeline via `setInterval(..., 33)`.
2. **Heavy Per-Frame Redraw + `shadowBlur`**: `renderCinemaAt()` recreated radial/linear gradients, executed 270 scanline `fillRect` calls, repainted every static HUD/card/gauge/text element from scratch every frame, and triggered expensive Gaussian `shadowBlur` passes across conduits, comet packets, radar core, beacon, gauges, oscilloscope, and command spine.
3. **Fixed-Step / Wall-Clock Desync**: `cinPackets` and `cinRipples` advanced by fixed per-call steps while `tSec` and Matrix rain used wall-clock `elapsed`, causing velocity surges and frame stutter whenever `setInterval` drifted or frames dropped.

---

## 2. v0.6.6 1080p Cinema Renderer Layout Parity & Scope Ledger

### 2.1 Live UI State Parity
`exportCinemaVideo()` captures a consistent snapshot (`data`) and respects live UI state:
- `activeTacFilter` (`'all' | 'active' | 'alerts' | 'stalled'`)
- `focusedSquadId`
- `searchQuery`
- `densityCompact` (`FIT SCREEN` vs `SCROLL 1:1`)
- `matrixRainEnabled`
- `activeCmdTab` (`'jobs' | 'feed' | 'alerts'`)
- `expandedDoneHosts`

### 2.2 1920×1080 Geometry & Chrome
- **Topbar (`y=16, h=58`)**: Beacon, `CYBER HQ // ALL-IN-ONE COMMAND`, subtitle (`LIVE SWEEP ... · TAILSCALE MESH`), Readiness pill (`DEFCON ALERT` / `ACTIVE OPS` / `NOMINAL`), KPI chips (`NEED ME`, `BOTS`, `NODES`, `ACTIVE`, and `FLEET %` when explicit active progress exists), plus live `00:0X.X` REC timecode pill.
- **Tactical Bar (`y=80, h=30`)**: `ALL | ACTIVE | ALERTS | STALLED`, active `SQUAD: <name> ×` scope chip if set, search query preview, `FIT SCREEN` / `SCROLL 1:1`, `MATRIX ON/OFF`, `SFX ON/OFF`.
- **Deck Stage (`y=116, h=902`)**:
  - `// LIVE TEAM TOPOLOGY` header + `NEED ME / WORKING / DONE` legend (`22px`).
  - `ENGINE MIX` segmented distribution bar & engine chips (`26px`).
  - `NEEDS YOU` action strip (`● ACTION REQUIRED (N)` + pills) when `nyCount > 0` (`28px`).
  - **3-Column Deck Grid (`y=deckGridTop .. 1010`)**:
    - **Left Bay (`x=26, w=460`)**: `BOT BRAINS` banner + `@host` / `MULTI-HOST` pill, flat Squads & Standalone Bots filtered by `botVisible`, supporting:
      - Expanded Squad Boxes with all 12 `SQUAD_COLOR_MAP` colors + custom `#RRGGBB` hex (`squadAccentHex`), header tint, left 4px accent bar, `▼` chevron, `N BOTS`, `N RUN`, vertical guide line, and nested Bot cards.
      - Collapsed Squad Cards with `2x2` status dot grid, Squad name + `▸`, member count, `N RUN`, `N NEED`, avg `progressPct` bar, and unified `portOut`.
      - Standalone & nested Bot cards with LED, `shortName`, `[AGENT]` badge, route tag, task/need summary (idle compressed when `densityCompact`), explicit `progressPct` bar, per-frame laser sweep when working, and `portOut`.
      - Uniform aspect-preserving per-bay auto-fit scaling (`scale <= 1.0`, floor `0.42`, logical width `bayW / scale`) so 22+ Bots across 5+ Squads render cleanly with zero clipping.
    - **Center Corridor (`x=496, w=620`)**:
      - `TAILSCALE MESH` transponder pill (top) and live status pill (`! N NEED YOU` / `N LIVE FLOWS` / `MESH READY`, bottom).
      - Matrix phosphor digital rain (`matrixRainEnabled`), bright inside corridor with subtle bay backdrop.
      - Left Bay command spine + moving spark.
      - Holographic Cyber × Matrix Radar (`4` concentric rings, amber outer alert ring when `nyCount > 0`, `N/E/S/W` crosshair reticle, 24 counter-rotating degree ticks, dual-color emerald/cyan sweep, expanding pulse ping, dual-circle core, status readout) and dual-pass oscilloscope heartbeat wave.
      - Dual-pass neon conduits (zero `shadowBlur`) from collapsed Squad `portOut` or visible Bot `portOut` to Host `portIn` / Worker `portIn` when `activeCmdTab === 'jobs'`, honoring `focusedSquadId` / active focus dimming.
    - **Right Command Bay (`x=1126, w=780`)**:
      - Tab strip: `LIVE JOBS <cnt> | OPS FEED <cnt> | ALERT DESK <cnt>` honoring `activeCmdTab`.
      - `OPS FEED` / `ALERT DESK` views when those tabs are active (with auto-fit scaling).
      - `LIVE JOBS` strict 1-column zero-occlusion Host Pods: `hostAccentMeta` role chip & accent border, saturation badge (`>= 85%`), `ONLINE · NW` / `OFFLINE`, specs, endpoint, owner line, 5-gauge GPU row (`CPU/RAM/DISK/GPU/VRAM`) or 3-gauge row (`CPU/RAM/DISK`) + `CPU/GPU WAVE` sparkline (omitted on `isCompactStandby`), `STANDBY · 0W · CLICK → SESSION` compact footer for `isCompactStandby`, or Hosted Workers dock with live workers + `✓ N COMPLETED / IDLE · SHOW` folded summary (or expanded when `expandedDoneHosts.has(h.id)` / `!isFoldedMode`), worker `progressPct` bars, and `portIn` anchors, with uniform per-bay auto-fit scaling so 5+ Hosts fit with zero clipping.
- **Bottom Telemetry Ticker (`y=1024, h=40`)**: `// LIVE TELEMETRY STREAM`, `N WORKERS TRACKED`, and latest event lines.

### 2.3 Scope Ledger

| File | Planned Change | Status |
| --- | --- | --- |
| `docs/design-v066-video-export.md` | Gate 1 design doc, root causes, parity spec, and zero-stutter architecture | Done |
| `src/panel.html` | Pause/resume live `drawFrame()`, `staticCanvas` pre-render, v0.6.5+ 1080p cinema layout renderer, zero `shadowBlur`, `dt`-driven `rAF`, `captureStream(0)` + `requestFrame()` pacing | Pending |
| `src/worker.test.ts` | Headless Chrome CDP 1080p video export regression test (`fillText` & `shadowBlur` spies, pause/resume check, v0.6.5+ elements) | Pending |
| `orca-plugin.json` | Bump `"version": "0.6.5"` -> `"0.6.6"` and update `"description"` (`approval: kept`) | Pending |
| `README.md` | Add `v0.6.6` release highlights for synced 1080p video export & zero-stutter pipeline | Pending |

---

## 3. Zero-Stutter Rendering Architecture

1. **Live `#meshCanvas` Pause/Resume**:
   - `drawFrame()` immediately returns and clears `rafId = 0` whenever `isRecording` is true.
   - `exportCinemaVideo()` cancels any pending `rafId` before starting capture and calls `startLoop()` in `finally` (when `!isStackedLayout()`) so live animation cleanly resumes after export.
2. **Offscreen `staticCanvas` (1920×1080) Pre-Render**:
   - Rendered **once** prior to `recorder.start()`: nebula gradient, radial glows, cyber grid, 270 CRT scanlines, Topbar, Tactical Bar, Deck Head, Engine Mix, Needs You bar, Bay frames, Left Bay Squads/Bots & static text, Right Bay Command Tabs & Host Pods / gauges / sparklines / workers (or Ops Feed / Alert Desk) & static text, Bottom Ticker, static Radar rings & `N/E/S/W` labels, `TAILSCALE MESH` pills, command spine track, and port anchor dots.
   - Static gauges draw dual-pass strokes without `shadowBlur`.
3. **Zero-`shadowBlur` Per-Frame Loop**:
   - Each frame starts with `c.drawImage(staticCanvas, 0, 0)`.
   - Only dynamic elements draw per frame:
     - Matrix phosphor digital rain (spatial zoning, zero `shadowBlur`, respecting `matrixRainEnabled`).
     - Working-bot laser sweep clipped to transformed Bot card bounds.
     - Clipped Left spine spark (dual-circle halo), counter-rotating radar ticks, cached-gradient radial radar sweep, expanding pulse ping, dual-circle radar core, pre-baked `Path2D` dual-pass neon conduits, `dt`-driven comet packets & ripples, dual-pass oscilloscope wave, and `00:0X.X` REC timecode.
   - **Zero** `shadowBlur` assignments anywhere in `drawCinemaGauge`, `staticCanvas`, or `renderCinemaAt`.
4. **`dt`-Driven `requestAnimationFrame` & Stream Pacing**:
   - Replaces `setInterval(..., 33)` with `requestAnimationFrame` tracking real elapsed time and clamped `dt = Math.min(0.05, Math.max(0.001, (now - prevSimMs) / 1000))`.
   - Packet spawn timers, packet velocity (`p.t += p.speedPerSec * dt`), and ripple expansion/fade (`rp.r += 36 * dt; rp.alpha -= 1.25 * dt`) advance strictly by `dt`.
   - Uses `off.captureStream(0)` and `track.requestFrame()` paced at `FPS = 30` (`frameIntervalMs = 1000 / 30`) when `typeof track?.requestFrame === 'function'`, with automatic fallback to `off.captureStream(FPS)`.
   - Uses `videoBitsPerSecond: 5200000` with clean fallback if a codec rejects explicit bitrate options, preserving MP4/WebM fallback and `saveVideoChunked()`.

---

## 4. Verification & Headless Chrome CDP Plan

1. **Automated CDP Regression (`src/worker.test.ts`)**:
   - Serve `src/panel.html` at `1920x1080` with a synthetic fixture containing:
     - Multiple Squads (at least 1 collapsed Squad + 1 expanded Squad with custom colors)
     - Bots and Workers with explicit `progressPct`
     - A `0W` compact standby host (`host-standby-compact`)
     - A GPU 5-gauge host (`CPU / RAM / DISK / GPU / VRAM`)
     - Folded `COMPLETED / IDLE` workers (`✓ N COMPLETED / IDLE · SHOW`)
     - `NEED ME` item triggering `DEFCON ALERT` and `NEEDS YOU` bar
   - Inject spies on `CanvasRenderingContext2D.prototype.fillText` and the `CanvasRenderingContext2D.prototype.shadowBlur` property setter.
   - Click `#recBtn` (or invoke export), observe live `#meshCanvas` `drawFrame()` pauses during `isRecording` and resumes after export, verify zero `shadowBlur > 0` calls during cinema rendering, verify non-empty video Blob download/save and `#recBtn` restoration, and assert rendered `fillText` records contain v0.6.5+ elements (Squad names, collapsed Squad badge/count, `progressPct`, `COMPLETED / IDLE`, Tactical Bar / Readiness HUD).
2. **Local & Host Checks**:
   - Run available TypeScript/node/CDP/manifest checks (`orca plugin validate .`, `tsc --noEmit` if available, standalone headless Chromium CDP verification of `panel.html`, and `node --test` / `orca plugin test .` reporting exact platform availability honestly).
