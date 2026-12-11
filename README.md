# Cyber HQ Radar

> **A Cyberpunk All-in-One Fleet Command Dashboard for [Orca](https://github.com/stablyai/orca)**  
> *Built with deep respect and admiration for the Orca team and community — making multi-agent orchestration, distributed compute, and autonomous Bot fleets transparent at a single glance.*

[![License: MIT](https://img.shields.io/badge/License-MIT-00f0ff.svg)](./LICENSE)
[![Orca Plugin](https://img.shields.io/badge/Orca%20Plugin-%3E%3D1.4.274-ff2a85.svg)](https://github.com/stablyai/orca)

![Cyber HQ Radar v0.6.9+ — Gundam × EVA MAGI Command OS Cockpit](./assets/cover.webp)

<details>
<summary>Visual Showcase: Wallboard ACTIVE OPS, GPU Host Spotlight, Session Inspector & 12-Color Squad Popover</summary>

#### Fullscreen Wallboard (`ACTIVE OPS`)
![Cyber HQ Radar — Fullscreen Wallboard ACTIVE OPS](./assets/screenshot-wallboard-active.webp)

#### Interactive Host Spotlight (`Click any Host Pod to Isolate Its Bot-to-Worker Conduits`)
![Cyber HQ Radar — Interactive Host Spotlight Mode](./assets/screenshot-spotlight.webp)

#### Alert Desk & Session Inspector (`Live Terminal Tail, Quick-Reply Options & Bot Chats`)
![Cyber HQ Radar — Session Inspector Drawer](./assets/screenshot-alert-inspector.webp)

#### Live Ops Feed & 12-Color Squad Custom Hex Popover
![Cyber HQ Radar — Ops Feed & Squad Color Picker](./assets/screenshot-ops-squad-colors.webp)

</details>

---

## Tribute to Orca

**Cyber HQ Radar** is an open-source community tribute to **[Orca (`stablyai/orca`)](https://github.com/stablyai/orca)**.

Orca redefined what an AI-native multi-agent IDE can be: turning isolated terminals into orchestrated Bot teams, paired cross-machine runtimes, and extensible plugin workspaces. This project was born out of running a real multi-machine Orca fleet every day and wanting a mission-control glass cockpit that brings Orca's hidden symphony—Bot brains, cross-host worker dispatches, mixed AI engines, and real hardware load—vividly to life.

Huge thanks to the **Orca** builders for shipping such a clean, hackable plugin architecture (`trusted-worker`, HTML panels, live host events, and paired environments).

---

## Features

- **All-in-One 3-Layer Live Topology (Rebalanced Wide Lanes)**
  - **Left Bay (Bot Brains & Flat Squads)**: Every Orca Bot with live status (`LIVE` / `UNREAD` / `NEED ME` / `READY`), 2-line task & tool summary, color-coded engine/model badges with inline SVG icons (`AGY`, `CODEX`, `OPENCODE`, `CLAUDE`, `CURSOR`), and **iPhone-style flat 1-level Squads**: drag a Bot onto another Bot to merge into a Squad, drag to reorder, collapse/expand, rename inline, eject, or focus/isolate a Squad's conduits.
  - **12-Color Squad Palette & Custom Hex Popover**: Click any Squad's color swatch to open an anchored popover featuring 12 tactical cyberpunk presets (`cyan`, `sky`, `cobalt`, `indigo`, `violet`, `magenta`, `rose`, `crimson`, `orange`, `amber`, `lime`, `emerald`) plus a custom `#RRGGBB` color wheel & hex input (with legacy `slate` preserved safely).
  - **Center Arena (Compact Tailscale Mesh Radar & Fiber Conduits)**: Zero-reflow 60fps holographic radar scaled cleanly to a compact center corridor with animated Bezier conduits, neon comet packets, arrival shockwaves, and live oscilloscope heartbeat linking each Bot straight to its active Workers across paired servers.
  - **Right Bay (War-Room Command Center · `LIVE JOBS` / `OPS FEED` / `ALERT DESK`)**:
    - **`LIVE JOBS`**: Compute pods with live SVG arc gauges (`CPU`, `RAM`, `DISK`, plus NVIDIA `GPU` / `VRAM` / Temp / Power via `nvidia-smi`), rolling `CPU/GPU WAVE` sparklines, saturation warnings, offline timers, and up to 5 hosted Workers per host (plus all working workers) displaying unbroken status pills, progress bars, and 2-line task summaries.
    - **`OPS FEED`**: Real-time transition stream tracking job starts/completions, Bot state changes, `NEED ME` escalations, and host online/offline deltas without startup noise.
    - **`ALERT DESK` & Stall Radar**: Aggregates active `NEED ME` approvals, failed jobs, host saturation/offline alerts, and `STALLED` workers (inactive >= 30m) with one-click Jump, Session Inspector, and 15m Snooze controls.
- **DEFCON Readiness HUD & Tactical Filter Bar**: Live readiness pill (`NOMINAL` / `ACTIVE OPS` / `DEFCON ALERT`), quick filter pills (`ALL`, `ACTIVE`, `ALERTS`, `STALLED`), `/` instant keyboard search across Bots/Squads/Jobs/Hosts, optional Web Audio alert chimes (`SFX`), and an average Fleet Progress chip.
- **Universal Progress % Badges**: Parses explicit progress percentages (JSON fields, progress bars, and task/assistant percentage markers while rejecting unrelated CPU/RAM/confidence prose) into crisp inline progress bars on Bot, Squad, and Worker cards.
- **Session Inspector & One-Click Jump to Orca Session**: Click `(i)` on any Bot or Worker to inspect live terminal tail, recent Bot chats, and dispatch metadata in a zero-shift slide-over drawer, or click any card to jump straight into its Orca workspace/session.
- **Engine Mix Chart**: Real-time segmented distribution bar & icon counters across all Bots and Workers (with exact sub-model tags like `AGY·4-NEON`).
- **Fullscreen Wallboard (`⛶ FULLSCREEN`)**: Launches a dedicated loopback-only (`127.0.0.1` + random 128-bit per-session token) live SSE command wall scaled to `100vw × 100vh` for secondary monitors or TVs.
- **One-Click 1080p Showcase Video Export (`● REC 1080P`)**: Exports a deterministic, zero-stutter 8-second `1920×1080 @ 30.000fps` constant-frame-rate (CFR) H.264 faststart MP4 directly to `~/Downloads` via WebCodecs (`VideoEncoder` + pure-JS ISO-BMFF muxer, `isRecording` snapshot lock, zero `shadowBlur`, offscreen `staticCanvas`, and hardened `MediaRecorder` fallback).
- **Multi-Modal UI Zoom (`0.50×–2.00×`) & One-Click Adaptive Screen Resolution (`AUTO` / `[F]`)**: Zoom cleanly via Tactical Bar controls (`−` / `100%` / `+` / `AUTO`), `Ctrl/Cmd + Mouse Wheel`, native trackpad pinch (`ctrlKey + wheel`), or keyboard shortcuts (`+`/`=`, `-`, `0`, `F`, and `Ctrl/Cmd + +/-/0`) with automatic resolution scaling (`65%–180%`) and full `#meshCanvas` conduit alignment across both `FIT SCREEN` and `SCROLL 1:1`.
- **Gundam × EVA NERV MAGI Command OS (`MAGI ON` / `[H]`)**: Live 3-core MAGI Consensus Triad (`MELCHIOR·1 // INFRA`, `BALTHASAR·2 // FLEET`, `CASPER·3 // GATE`), AT-Field hexagonal radar matrices, optical gimbal arcs, target-lock corner reticles, dual-phase EVA Synchro oscilloscope (`SYNCH // XX.X%`), and NERV Pattern Amber hazard chevrons across both the live deck and `REC 1080P` export.
- **Multi-Host Rex Terminal Telemetry & Full-Screen `REX WAR ROOM` (`rexIntegration`, `[W]`)**: When a local or paired [Rex](https://www.superlogical.com/rex) multiplexer server is running (controlled by `rexIntegration: auto | on | off`, silently hidden when absent), defaults to a 3-band Gundam × EVA MAGI **Rex War Room** with a topbar `[COMMAND OS]` <-> `[REX WAR ROOM]` switcher (`[W]` hotkey), 4 constant main-screen EVA Synchro & RSI Energy gauges (Token Savings, OSC 7501 Sync, RSI Controllability `>= 80` redline, Session Restore & Mesh RTT), a 3-column unoccluded Mesh cockpit linking paired Rex host nodes to strict 1-column Block cards with read-only 2–3 line trimmed tails (`rex capture -b <blockId> --trim`), OSC 7501 `Program Status` escalation in `NEED ME` and `ALERT DESK`, and one-click `OPEN IN REX.APP ↗`.
- **Remote Console Mode (Zero Overhead on Your Control Host)**: Install Cyber HQ Radar on a separate monitoring laptop to watch a remote Mac mini / Linux cluster over paired Orca environments + SSH or Hub Relay without adding UI rendering load to your Bot host.

---

## Release Highlights

- **v0.10.0 — Commander Control Loop (`[+ TERM]`, `[K]` AI Intent Bar & `WAIT ON YOU` Inline Micro-Decisions)**:
  - **`[+ TERM]` Interactive Rex Terminal Launcher (`hq.launchRexTerminal`)**: Adds `+ TERM` controls on every online Mesh Host node, Block card, and `@HOST` palette inside `REX WAR ROOM` (pre-populating `cwd`), spawning `rex [-S <host>] new <label> [-c <cwd>] --interactive --json`, auto-connecting local `Rex.app` (`client.host.connect` + `session.select`) with strict `isSafeWorkingDir` and POSIX-single-quoted SSH validation.
  - **`[K]` AI-Native Commander Intent Bar (`hq.dispatchCommanderIntent`, `#cmdIntentOverlay`)**: Press `[K]` or click `[K] INTENT` inside `REX WAR ROOM` to route free-form commander missions via `execFile` (`orca orchestration send`) to `@AUTO COORDINATOR` or any active Orca Bot, or switch to `@HOST` for `[+ LAUNCH REX TERM]` and 4 allowlisted read-only host probes (`health-probe`, `gpu-vram`, `disk-df`, `git-status` — zero raw shell execution).
  - **`WAIT ON YOU` Inline Micro-Decisions (`hq.sendRexDecision`)**: Adds `[APPROVE y]`, `[DENY n]`, and `[REPLY...]` controls on `oscState === 'blocked'` cards inside `COMMANDER DECISION LOCK` with an explicit 2-step safety arm (`Click once -> CONFIRM SEND?` within 4s), sending sanitized single-line input + `enter` (`rex send` + `send-key enter`) strictly to verified `blocked` blocks.
  - **Hardened Wallboard CSRF & Loopback Security**: Enforces `isTrustedLoopbackMutation(req)` (loopback peer IP, `crypto.timingSafeEqual` on `X-HQ-Token` header — query token alone rejected with `403`, `Sec-Fetch-Site`, and `Origin` checks) on `/api/launch-rex-terminal`, `/api/commander-intent`, and `/api/rex-decision`, and returns `204` for `/favicon.ico` before auth.
- **v0.9.0 — Commander-Grade `REX WAR ROOM` (3D Holographic Core, Phase-Lock Sync & Bot/Item Attribution)**:
  - **Distinct Commander `#meshCanvas` Core (`commander-octahedron`) & Phase-Lock Calibration**: Separates `REX WAR ROOM` canvas rendering cleanly from `COMMAND OS` circular radar — introducing a subtle tactical blueprint grid, a 3D perspective-projected rotating **Holographic Octahedron Core** framed by 4-corner Gundam optical target-lock reticles, dual-pass **Commander Beam Conduits** with animated directional chevrons and impact ripples (`0` `shadowBlur`), and a genuine **Phase-Lock Calibration** sequence (`calibrating` -> `locked`, triggered on War Room entry and `[R]` / `SCAN` refresh flight) with contracting octagonal phase rings, a corridor telemetry scan sweep wave, and MAGI phase-check indicators.
  - **Commander Priority Decision Spotlight & `[ORCA ↗]` Action**: Partitions `#wrBlockBay` into `COMMANDER DECISION LOCK` (`blocked` / `error` pinned at top with NERV amber/crimson highlight) and `FLEET EXECUTION MATRIX`, while adding `[ORCA ↗]` (`hq.openNeedsYou` / `hq.openSession`) alongside `[(i) INSPECT]` and `[REX.APP ↗]`.
  - **Real Orca Bot/Branch/Item Attribution (`src/protocol.ts`, `src/worker.ts`)**: Enriches correlated `HostRexTelemetry.blocks[]` items in `collectHqSnapshot` with genuine `matchedWorkerId`, `matchedWorkerTitle`, `matchedBranch`, `matchedBotName`, `matchedBotId`, `matchedBotSquad`, `matchedWorkspaceId`, `matchedNeedsYouId`, and `matchedItemNumber` from `matchWorkerToRexBlock` and `needsYou` (leaving standalone shell blocks cleanly unattributed with `null`/`undefined`).
- **v0.8.0 — Full-Screen `REX WAR ROOM` Command Center (`[W]`) & Live Trimmed Block Tails**:
  - **Topbar `[COMMAND OS]` <-> `[REX WAR ROOM]` Switcher (`#viewModeSwitch`, `[W]` hotkey, `localStorage['hqRadarViewMode']`)**: Automatically opens in `REX WAR ROOM` on first paint when Rex is active (`isRexUiActive(data)`), switches cleanly to `COMMAND OS` on `[W]` or click, and enforces a hard silent fallback (`display: none`, `offsetWidth === 0` inside `#rexInactiveTray`, `[W]` no-op, zero Rex placeholders) whenever Rex is absent or `rexIntegration === 'off'`.
  - **Constant Main-Screen EVA Synchro & RSI Energy Strip (`#wrEnergyStrip`)**: Surfaces 4 permanent telemetry gauges directly on the main screen without drawer clicks — Token Savings (`capturedTrimBytes` vs `estimatedRawBytes`), OSC 7501 Sync // No-Poll (`waitAvoidedTurns` + segmented `W`/`B`/`D`/`E` bar), RSI Controllability (`>= 80 REDLINE PASS` tick + Efficiency / Token Economy / `Depth<=2` / Hard Gate Violations, or `N/A` when absent), and Session Restore % & Mesh RTT.
  - **Unoccluded 3-Column Rex Mesh Cockpit (`#wrCockpitGrid`)**: Connects all paired/discovered Mesh Host nodes (`#wrHostBay`, click-to-filter/highlight) across an unobstructed central `#meshCanvas` Matrix + AT-Field Hex + MAGI Triad corridor (`#wrMeshCorridor`) to strict 1-column Block & Standby Session cards (`#wrBlockBay`) with OSC 7501 lamps, Restore trust badges (`TRUSTED` / `UNVERIFIED`), Session Inspector & `REX.APP ↗` actions, and read-only 2–3 line sanitized trimmed tails (`sanitizeRexTailLines`).
  - **Real Trimmed Capture Pipeline (`src/worker.ts`, `scripts/hub-relay.mjs`, `src/protocol.ts`)**: Extends `RexBlockInfo` (`tailLines`, `rawBytes`, `tailBytes`) and `HostRexTelemetry.sessions`, prioritizes up to 6 blocks per host by OSC severity (`blocked > error > working > done > idle`), strips ANSI sequences & scrubs secret tokens, and accumulates honest live byte reductions in `collectHqSnapshot`.
- **v0.7.0 — Multi-Host Rex Telemetry, OSC 7501, RSI Effectiveness Drawer & Silent Fallback**:
  - **Silent Dual-Mode Probing (`rexIntegration`: `auto` | `on` | `off`)**: Probes local and paired Rex (`--autostart=false --timeout 2s`) across direct local servers, `rex hosts list --json` targets, SSH fallbacks, and Zero-SSH `scripts/hub-relay.mjs` nodes. When `rexIntegration === 'off'` or no Rex server is running, hides `#rexEffBtn`, `#rexDrawerOverlay`, `.rex-host-pill`, and `.rex-worker-pill` with zero UI footprint, zero `opsFeed` noise, and 100% native Orca behavior.
  - **OSC 7501 Program Status & Session Restore**: Correlates workers with Rex blocks by exact workspace `cwd` or `dispatchId`/label, surfaces `blocked` (`permission`/`question`/`auth`) states into `NEED ME` and `ALERT DESK` (with `[OSC 7501]` and `REX.APP ↗`), emits `crit` `opsFeed` deltas on `error` transitions, and tracks `program_resume_records` Session Restore trust percentages without logging secrets.
  - **Trimmed Block Capture & Token Savings (`rex capture -b <block> --trim`)**: Prioritizes trimmed Rex capture in Session Inspector (`CAPTURE SOURCE: REX --TRIM` + live `REX OSC 7501` banner + `OPEN IN REX.APP ↗` via `hq.openRexSession`), falls back seamlessly to native `orca terminal read`, and computes honest OSC 7501 wait-avoidance & fail-only/trimmed byte savings.
  - **On-Demand Rex & RSI Effectiveness Drawer (`#rexEffBtn` / `#rexDrawerOverlay`)**: Displays Token Savings %, `rsi-eval audit --json` Controllability (`>= 80 REDLINE PASS` badge, 60s TTL stale-while-revalidate cache, graceful `N/A` when absent), Session Restore %, Cross-Host RTT, and the Multi-Host Rex Mesh table alongside `1080p` Cinema export parity.
- **v0.6.10 — Updated Plugin Marketplace Showcase & Gallery Refresh**:
  - Replaced legacy v0.1 preview images with five fresh `1600×1000` (`16:10`) captures of the current cockpit (`assets/cover.webp`, `screenshot-wallboard-active.webp`, `screenshot-spotlight.webp`, `screenshot-alert-inspector.webp`, and `screenshot-ops-squad-colors.webp`), showcasing the Gundam × EVA MAGI Consensus Triad, AT-Field hex radar, Matrix digital rain, strict 1-column Host Pods, Session Inspector, Ops Feed, and 12-color Squad custom hex picker.
  - Refreshed `orca-plugin.json` marketplace description, captions, and `README.md` gallery while preserving `capabilities` and `contributes` unchanged (`approval: kept`).
- **v0.6.9 — Zero-Stutter Deterministic CFR MP4 Export (`● REC 1080P`)**:
  - **Deterministic WebCodecs H.264 + Pure-JS Faststart CFR MP4 Muxer**: Replaces wall-clock VFR `MediaRecorder` capture as the primary pipeline with `VideoEncoder` (`avc1.640028` / `avc1.4D4028` / `avc1.42E028`, `latencyMode: 'realtime'`) + `muxAvcChunksToMp4()` + `normalizeAvcDecoderConfigRecord()`, emitting an exact 240-frame (`8.000s @ 30.000fps`, `timescale = 90000`, `stts sample_delta = 3000`, BT.709 `colr` `nclx`, `ftyp` + `moov` + `mdat` faststart) MP4 with zero frame drops or startup freezes.
  - **Recording Snapshot Lock (`isInteractionLocked`)**: Locks incoming SSE/poll `applyIncomingSnapshot()` updates into `pendingSnapshot` while `isRecording` is true and calls `flushPendingSnapshot()` in `exportCinemaVideo()`'s `finally` block so background DOM reflows never contend with encoding.
  - **Hardened `MediaRecorder` Fallback**: Uses `recordOnceMediaRecorder()` only when WebCodecs is unavailable, adding a `requestAnimationFrame` settle before timing starts and removing `250ms` fragment timeslices (`recorder.start()`) to prevent encoder initialization stalls.
  - **Live Oscilloscope `globalAlpha` Leak Fix**: Resets `ctx.globalAlpha = 1` after live shockwave ripples in `drawFrame()` and isolates `save()` / `globalAlpha = 1` / `restore()` inside `drawEvaSynchroOscilloscope()`, `drawMagiTriadHud()`, and `drawMechaRadarOverlay()`, eliminating container/label flicker when arrival ripples fade.
- **v0.6.8 — Gundam × EVA NERV MAGI Central Command OS & One-Click Adaptive Screen Resolution (`[H]` / `[F]`)**:
  - **MAGI Command OS Toggle (`#hudOsToggleBtn`, `[H]` hotkey, persisted in `localStorage['hqRadarHudOs']`)**: Layers toggleable Gundam × EVA NERV tactical chrome onto the live cockpit and `● REC 1080P` cinema export (`MAGI ON` default, reverting cleanly to minimal base cockpit on `MAGI OFF`), with bare `[H]` guarded against typing inputs, `Ctrl+H`, and open modals.
  - **CSS Tactical OS Chrome**: Adds NERV diagonal hazard caution chevrons on `.topbar`, `.needs-you-bar`, and `.wall-offline-bar` during `PATTERN AMBER` / DEFCON / offline alerts (`hq-pattern-amber`, `has-defcon`, `hq-alert-caution`), inline zero-network SVG hexagonal AT-Field lattice background, 4-corner Gundam reticle ticks on `.deck-stage`, and `#deckOsBadge` (`MAGI-03 // AT-SYNC`) without clipping external conduit ports.
  - **Shared 60fps Zero-`shadowBlur` Canvas Renderers**: `computeMagiConsensus()`, `drawMagiTriadHud()`, `drawMechaRadarOverlay()`, `drawTargetLockReticles()`, and `drawEvaSynchroOscilloscope()` power both live `#meshCanvas` (`drawFrame()`) and offscreen `exportCinemaVideo()` (`REC 1080P`) with live `MELCHIOR·1` / `BALTHASAR·2` / `CASPER·3` consensus telemetry, dual counter-breathing AT-Field hexagons, 4 diagonal optical gimbal arcs, target-lock corner brackets, and dual-phase `SYNCH // XX.X%` oscilloscope waves.
  - **One-Click Adaptive Screen Resolution (`#zoomAutoBtn` `AUTO`, `[F]` hotkey, persisted in `localStorage['hqRadarFitRes']`)**: Computes `computeOptimalResolutionZoom(vpW, vpH)` relative to `1920×1080` snapped to `0.05` steps in `[0.65, 1.80]`, activates `FIT SCREEN`, locks `100vh` zero-scrollbar scaling on 2K/4K displays (`2560×1440 -> 135%`, `3840×2160 -> 180%`) and compact laptops (`1440×900 -> 75%`, `1280×720 -> 65%`), auto-re-adapts on window resize, and cleanly yields to manual zoom controls (`−`, `100%`, `+`, Wheel).
- **v0.6.7 — Multi-Modal UI Zoom (Mouse, Keyboard & Trackpad)**:
  - Added unified `userZoom` (`0.50`–`2.00`, step `0.10`, persisted in `localStorage` under `hqRadarUserZoom`) driven by `--hq-user-zoom` on `.hud` while keeping `● REC 1080P` (`exportCinemaVideo()`) unaffected at `1920×1080`.
  - **Mouse & Trackpad Controls**: Added compact Tactical Bar `.zoom-ctrl` buttons (`#zoomOutBtn` `−`, `#zoomResetBtn` `100%` pill highlighted when `!== 1`, `#zoomInBtn` `+`) alongside `Ctrl/Cmd + Mouse Wheel` (discrete `±0.10` steps) and smooth trackpad pinch (`ctrlKey + wheel`), while preserving unmodified scroll inside bays and lists.
  - **Keyboard Shortcuts**: Added bare (`+`/`=`/`NumpadAdd`, `-`/`NumpadSubtract`, `0`/`Numpad0`) and `Ctrl/Cmd`-modified zoom shortcuts with input/modal guards so typing `+`, `-`, or `0` inside `#hqSearchInput` or inputs never triggers bare zoom.
  - **Layout & `#meshCanvas` Alignment**: Zooming out (`<= 1.0`) scales `.hud` height cleanly (`calc((100vh - 10px) / var(--hq-user-zoom, 1))`) to fill 100% of the viewport with zero dead margins; zooming in (`> 1.0`) activates `body.user-zoomed-in` to unlock page scroll and genuinely enlarge cards/text without `applyCockpitFitScale()` canceling the zoom; updated `resizeCanvas()` and `rebuildLayoutCache()` (`ctx.setTransform(dpr * userZoom, ...)` + `1 / userZoom` bounding-rect math) so radar centering, canvas crispness, and conduit endpoints stay pixel-aligned across `0.50×–2.00×`.
- **v0.6.6 — 1080p Video Export Layout Parity (`v0.6.5+`) & Zero-Stutter Cinema Pipeline**:
  - Synced `● REC 1080P` (`exportCinemaVideo()`) 1:1 with the live `v0.6.5+` dashboard layout and active UI state (`activeTacFilter`, `focusedSquadId`, `searchQuery`, `FIT SCREEN` / `SCROLL 1:1`, `MATRIX ON/OFF`, `LIVE JOBS | OPS FEED | ALERT DESK`, and `expandedDoneHosts`):
    - **Topbar, Tactical Bar & Alerts**: Renders `DEFCON ALERT` / `ACTIVE OPS` / `NOMINAL` readiness, `FLEET %` rollup, Tactical filter & density pills, `ENGINE MIX`, and `ACTION REQUIRED` alert strip.
    - **Left Bay (`BOT BRAINS`)**: Renders Expanded Squad Boxes (12-color palette + custom hex), Collapsed Squad Cards (`2x2` status dot grid, `N RUN`, `N NEED`, avg `progressPct` bar, unified `portOut`), Standalone Bot cards (with idle compression in `FIT SCREEN` and `progressPct` bars), and per-bay vertical auto-fit scaling (`>= 0.42`).
    - **Right Command Bay**: Honors `LIVE JOBS | OPS FEED | ALERT DESK` tabs and renders strict 1-column zero-occlusion Host Pods (`hostAccentMeta` role chips, saturation pills, 5-gauge GPU or 3-gauge CPU/RAM/DISK rows, `CPU/GPU WAVE` sparklines, `STANDBY · 0W · CLICK → SESSION` compact strips, and `✓ N COMPLETED / IDLE · SHOW` folded worker summaries with `progressPct` bars).
    - **Center Arena**: Renders Matrix digital rain (`matrixRainEnabled`), `N/E/S/W` crosshair reticle, 24 counter-rotating degree ticks, dual-color sweep, pulse ping, dual-pass neon conduits, and `dt`-driven comet packets/ripples.
  - Eliminated export stutter and lag: pauses the live `#meshCanvas` `drawFrame()` loop while recording (resuming cleanly in `finally`), pre-renders the entire static `1920×1080` layer onto an offscreen `staticCanvas` once, removes all `shadowBlur` calls (using dual-circle halos & dual-pass strokes), and replaces `setInterval` with a `dt`-driven `requestAnimationFrame` loop + `captureStream(0)` / `track.requestFrame()` 30fps pacing (`5.2 Mbps` with codec/bitrate fallback).
- **v0.6.5 — Strict 1-Column Zero-Occlusion, Per-Bay CSS Zoom `FIT SCREEN` & Unified `SCROLL 1:1`**:
  - Enforced strict 1-host-per-row and 1-worker-per-row vertical stacking across all desktop widths (`960px`, `1440px`, `1920px`, `2560px`), eliminating 2-column `.host-half` / `.host-workers.two-col` conduit occlusion so every `.host-port-in` and `.w-port-in` sits unobstructed along the open left corridor.
  - Upgraded `[D]` toggle (`#densityToggleBtn`) into **`FIT SCREEN`** vs **`SCROLL 1:1`**:
    - **`FIT SCREEN`** (default `>= 960px`): dynamically computes per-bay CSS `zoom` (`0.42–1.0`) on `#brainScale` and `#computeScale` so large 22+ Bot / 5+ Host fleets fill 100% bay width and fit onscreen with zero scrollbars and pixel-exact `#meshCanvas` conduit alignment.
    - **`SCROLL 1:1`**: clears `zoom` and removes inner bay scrollbars for a single unified page scrollbar while pinning `.mesh-lane` (`position: sticky`) so the holographic radar stays centered in the viewport while scrolling.
- **v0.6.4 — 100vh Zero-Page-Scroll Cockpit, Smart Signal Folding & Adaptive 2-Col Host Grid**:
  - Added an instant `FIT 1080P` / `FULL VIEW` toggle (`#densityToggleBtn`, `[D]` hotkey, persisted in `localStorage` under `hqRadarDensityMode`, defaulting to `'compact'`) while keeping `[Filter...] | FIT 1080P | MATRIX ON | SFX OFF` on a single desktop horizontal row.
  - Locked desktop (`>= 960px`) `FIT 1080P` mode to `100vh` (`overflow-y: hidden`) with independent cyan-scrollbar bay scrolling (`BOT BRAINS`, `HOSTS`, `OPS FEED`, `ALERT DESK`) so the Topbar, Tactical Bar, Engine Mix, Action Required, Center Radar, and Bottom Telemetry Ticker remain anchored in one 1080p screen even for large 22+ Bot / 5+ Host / 20+ Worker fleets.
  - Added signal-first folding and compression in `FIT 1080P` mode: idle Bot summaries collapse cleanly (retaining tooltips & Inspector details while keeping working/alert Bots at 2 lines), completed/idle workers collapse behind stateful `.hw-done-toggle` buttons, `0W` non-GPU standby hosts compact into horizontal micro-gauge strips, and `>= 1440px` hosts arrange into an adaptive 2-column grid (`.host-wide` with 2-col internal workers vs `.host-half` with zero orphan holes).
  - Upgraded `#meshCanvas` with viewport-centered radar `cy` + oscilloscope positioning, rAF-throttled independent-scroll conduit endpoint clamping/skipping, and strict `.deck-grid` vertical canvas clipping so curves never leak onto surrounding HUD chrome.
- **v0.6.3 — Balanced Right Host Lane, Expanded Center Mesh Corridor, Cyberpunk × Matrix Rain & Instant Hotkeys**:
  - Rebalanced `.deck-grid` proportions across `>= 1440px` (`24% / 32.6% / 41.5%` at `1920px`, with an `840px` Right Host cap on `2560px` ultrawide displays), `960px–1439px` (`29.5% / 23.7% / 44.1%` at `1180px`), and `< 960px` wallboard fallback while keeping `320px` single-column rendering overflow-free.
  - Replaced floating motes in `#meshCanvas` and the `1080p` cinema exporter with a zero-`shadowBlur` Matrix Phosphor Digital Rain engine (`0xFF71–0xFF9D` katakana + hex + cyber glyphs) featuring spatial corridor zoning, active-worker cyan/magenta packet glitches, and `prefers-reduced-motion` static snapshot support.
  - Upgraded the widened center corridor into a 4-ring Holographic Radar with `N / E / S / W` crosshair reticle, 24 counter-rotating degree ticks, dual-color Matrix/cyan sweep, expanding pulse ping, amber `NEED ME` ring alerts, obsidian HUD framing, and backlit `.mesh-pill` transponders.
  - Added a 1-click `MATRIX ON / OFF` toggle pill (`#matrixToggleBtn`, persisted in `localStorage`) and instant power-user hotkeys: `1`/`2`/`3` (`LIVE JOBS` / `OPS FEED` / `ALERT DESK`), `N` (`NEED ME` jump), and `M` (Matrix rain toggle).
- **v0.6.2 — Wider Bot & Host Lanes, Unbreakable Pills, Zero Clipping & Truthful `NEED ME` Jump**:
  - Rebalanced `.deck-grid` across wide sidebar (`960–1439px`) and 1080p/ultrawide (`>= 1440px`) breakpoints in both Orca panel and fullscreen wallboard modes, reclaiming excess center mesh void so Left `BOT BRAINS` and Right `HOSTS` display markedly more content.
  - Enabled 2-line wrapped task summaries on Bot and Worker cards, raised Ops Feed / Alert Desk viewport height, lifted the 4-worker UI slice cap so all returned workers (5-per-host fairness + all working workers) render cleanly, and automatically recomputed conduits via `ResizeObserver`.
  - Fixed pill line-wrapping (e.g., `STALLED 50m`) and right-edge card/header clipping across `320px`, `1175px`, and `1920px` viewports with `white-space: nowrap; flex-shrink: 0;` badges and resilient flex-wrap rows.
  - Fixed silent false-positive `! NEED ME` jumps on unverified remote Bot folders (`agents.list: selector_not_found`) and Wallboard/Settings dead-ends, added exact local chat tab focusing (`orca bot chats open --focus`), and upgraded Session Inspector to show full `NEED ME` prompts, options, `doneMeans`, chat thread, and `--environment` CLI commands.
- **v0.6.1 — Crisp SVG Controls, 12-Color Squad Popover & Host Spotlight**:
  - Replaced blurry Unicode glyphs with crisp `14px`/`13.5px` inline SVG controls, expanded the Squad palette to 12 tactical presets + custom `#RRGGBB` popover with viewport clamping & interaction lock, added distinct Squad/Host banner hierarchy, and restored Host card click-to-pin Spotlight conduits.
- **v0.6.0 — War-Room Command Center & Flat SpringBoard Squads**:
  - Introduced iPhone-style flat 1-level Squad drag-and-drop, universal explicit progress % detection, `DEFCON` Readiness HUD, `LIVE JOBS` / `OPS FEED` / `ALERT DESK` tabs, 30m `STALLED` detection, `/` search filter, and Web Audio alert chimes.

---

## Installation

Install directly from GitHub via the Orca CLI:

```bash
orca plugin install peterhiroshi-hub/cyber-hq-radar
```

Orca will print the exact capability grants (`trusted-worker`, `workspace:read`, `workspace:write`, `agent:read`, `storage:own`, `settings:own`) and an approval fingerprint. After reviewing, re-run with `--approve <fingerprint>`:

```bash
orca plugin install peterhiroshi-hub/cyber-hq-radar --approve <fingerprint>
```

Open the panel in Orca's right sidebar:

```bash
orca plugin open peterhiroshi-hub.cyber-hq-radar --panel cyber-hq-radar
```

---

## Remote Console Mode (Monitoring a Cluster from Another Machine)

To run Cyber HQ Radar on your laptop while keeping your Bot control plane on another machine (for example, a Mac mini + paired Linux servers):

1. Pair your control host (and worker servers) in Orca on your monitoring laptop (`orca environment add ...`).
2. Ensure passwordless SSH (e.g. via Tailscale or `~/.ssh/config`) works from your laptop to the servers you want hardware telemetry for.
3. Open **Orca Settings → Plugins → Cyber HQ Radar** and optionally configure:

| Setting | Default | Description |
| --- | --- | --- |
| `controlEnvironment` | `""` (auto) | Paired Orca environment name hosting your Bots (auto-detected if local Orca has no Bots). |
| `sshTargets` | `""` | Optional comma-separated `envName=user@host` overrides for SSH CPU/RAM/Disk/GPU telemetry and SSH hub relay discovery. |
| `hubRelays` | `""` (auto) | Optional override `envName=http://100.x.y.z:19768#token`. On Tailscale, paired hubs running `scripts/hub-relay.mjs` on port `19768` are discovered automatically with zero config. |
| `showLocalHost` | `true` | Set `false` on a dedicated monitoring laptop to hide the laptop itself and show only remote cluster machines. |
| `pollIntervalSec` | `10` | Sweep interval in seconds (`5–120`). |
| `rexIntegration` | `"auto"` | Rex multiplexer telemetry mode (`"auto"` enables silently when a running Rex server is detected; `"on"` probes across hosts; `"off"` hides all Rex UI and falls back to native Orca). |

### Zero-Config Recursive Hub Relay (No SSH / No Token Config Needed on Tailscale)

If a paired hub machine (e.g. a Mac mini) does not have SSH enabled—or if you have multi-level topologies (`Laptop → Hub A → Hub B → GPU Workers`)—run the bundled zero-dependency relay on each hub:

```bash
node scripts/hub-relay.mjs --host <your-tailscale-ip>
```

- **Zero-config discovery**: Cyber HQ Radar automatically probes `:19768` on every paired Tailscale environment—no need to fill in `hubRelays` or paste tokens.
- **Tailscale WhoIs identity auth**: Requests from devices signed into the same Tailscale account are trusted automatically; all other IPs/accounts receive `403` (Bearer token auth is also supported via `--require-token`).
- **Recursive multi-level mesh**: Hubs automatically chain through downstream hubs (with loop protection & max depth 4), surfacing hub-hosted Bot ownership, live hardware/GPU gauges, and downstream worker attribution in a single stale-while-revalidate response with zero idle polling.

---

## Security & Permissions

- **Why `trusted-worker`**: Needed to invoke the local `orca` CLI for Bot/environment/worker status, collect host CPU/RAM/Disk/GPU metrics locally or via SSH (`BatchMode=yes`), save exported videos to `~/Downloads`, and serve the loopback-only (`127.0.0.1`) Fullscreen Wallboard with a random per-session auth token.
- **No external telemetry**: All data stays strictly on your local machine and your own paired Orca/SSH hosts.

## Development

```bash
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin dev load . --json
```

## License

MIT © 2026 [peterhiroshi-hub](https://github.com/peterhiroshi-hub)
