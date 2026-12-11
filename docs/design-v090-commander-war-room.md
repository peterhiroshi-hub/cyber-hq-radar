# Cyber HQ Radar v0.9.0 — Commander-Grade `REX WAR ROOM` (3D Holographic Core, Phase-Lock Sync & Bot/Item Attribution)

> **Target**: `cyber-hq-radar` `v0.9.0` (branch `PeterHiroshi/feat-v090-commander-war-room`, base `origin/main` @ `6af1b2e`)
> **Manifest Constraint**: Keep `orca-plugin.json` `execution`, `capabilities`, `engines`, and ALL keys inside `contributes` (`panels`, `commands`, `statusBarItems`, `settings`, `events`) 100% identical to `v0.8.0` (`approval: kept`, `needsReconsent: false`). Update only `"version": "0.9.0"` and `"description"`.
> **Telemetry Constraint**: 100% real data only — zero fabricated percentages, fake Bot names, or synthetic `needsYou` IDs. All animations (including Phase-Lock calibration & active refresh wave) are driven strictly by real view entry transitions, live `hq.refresh` flight state, or active telemetry pulse timing (`prefers-reduced-motion: reduce` respected).
> **Regression Constraint**: Preserve all `v0.6.x`, `v0.7.0`, and `v0.8.0` contracts & tests (`59+` existing + new `v0.9.0` tests).
> **Hygiene Constraint**: Clean English only across all repo files, comments, docs, and tests (`0` CJK characters, `0` private hostnames/IPs/paths/usernames).

---

## 1. Attribution Data Pipeline (`src/protocol.ts` & `src/worker.ts`)

### 1.1 `RexBlockInfo` Protocol Extension (`src/protocol.ts`)
Add optional commander attribution fields to `RexBlockInfo` (all optional for full backward compatibility with relay and legacy snapshots):
- `matchedWorkerId?: string | null`
- `matchedWorkerTitle?: string | null`
- `matchedBranch?: string | null`
- `matchedBotName?: string | null`
- `matchedBotId?: string | null`
- `matchedBotSquad?: string | null`
- `matchedNeedsYouId?: string | null`
- `matchedItemNumber?: number | null`
- `matchedWorkspaceId?: string | null`

### 1.2 Real-Entity Correlation in `collectHqSnapshot` (`src/worker.ts`)
After `workers` are correlated via `matchWorkerToRexBlock` and `needsYou` (including `rex-osc:<host>:<blockId>` entries) is built and sorted:
1. Build per-host lookup indices from real Orca entities:
   - `workerByHostBlock`: keyed by `${hostId}::${rexBlockId}` (plus exact fallback evaluation via `matchWorkerToRexBlock(w, [blk])` on the same host when a worker wasn't already bound to a different block, matching on `rexBlockId`, `dispatchId`, `id`, or normalized `cwd`).
   - `needsYouByHostBlock`: keyed by `${ny.host}::${ny.rexBlockId}` for `needsYou` items with a `rexBlockId`.
   - `realBotByNameLower`: from `rawBots` + `botMetaByNameLower` + `classifySquad(name)` (containing only real Orca Bots — never `rec.app` or `'Rex'` fallback strings).
   - `needsYouByBotLower`: real `needsYou` items grouped by lowercase bot name.
2. For each available host in `hostRexByHost` and each `blk` in `hr.blocks`:
   - Match `w` (`WorkerNodeInfo | null`) on `${hostId}::${blk.blockId}` (or `matchWorkerToRexBlock` on `hostId`).
   - Match `nyDirect` (`NeedsYouItem | null`) on `${hostId}::${blk.blockId}`.
   - Resolve `realBot` strictly from `w?.bot` (if present in `realBotByNameLower` or as a real worker's `bot`) or from `nyDirect?.bot` ONLY when `nyDirect.bot` exists in `realBotByNameLower`.
   - If `realBot` exists and `nyDirect` is absent, look up `nyBot` in `needsYouByBotLower` (preferring matching `hostId` or `workspaceId` when multiple exist).
   - Populate `blk` fields ONLY when the corresponding real entity exists (`undefined`/`null` when uncorrelated):
     - `matchedWorkerId`: `w?.id ?? null`
     - `matchedWorkerTitle`: `w?.title ?? null`
     - `matchedBranch`: `w?.branch ?? null`
     - `matchedBotName`: `realBot?.name ?? w?.bot ?? null`
     - `matchedBotId`: `realBot?.botId ?? nyDirect?.botId ?? null`
     - `matchedBotSquad`: `realBot?.squad ?? (w?.bot ? w.squad : null) ?? null`
     - `matchedWorkspaceId`: `w?.workspaceId ?? nyDirect?.workspaceId ?? nyDirect?.chatWorkspaceId ?? realBot?.workspaceId ?? null`
     - `matchedNeedsYouId`: `nyDirect?.id ?? nyBot?.id ?? null`
     - `matchedItemNumber`: `typeof (nyDirect?.number ?? nyBot?.number) === 'number' ? (nyDirect?.number ?? nyBot?.number) : null`
   - Standalone shell blocks without any matched Orca worker or `needsYou` entry leave all attribution fields unset (`null`/`undefined`), guaranteeing zero fabricated Bot names or item numbers.

---

## 2. Distinct Commander `#meshCanvas` Architecture (`src/panel.html`)

### 2.1 Mode Branching inside `drawFrame()`
`drawFrame()` branches cleanly on `const isWarRoom = document.body.classList.contains('war-room-active')`:
- **`COMMAND OS` (`!isWarRoom`)**: Preserves the existing circular 4-ring radar, Matrix phosphor rain, `drawMechaRadarOverlay`, `drawMagiTriadHud`, thin dual-pass neon conduits, comet packets, and `drawEvaSynchroOscilloscope` 100% untouched.
- **`REX WAR ROOM` (`isWarRoom`)**:
  1. **Tactical Blueprint Grid & Subdued Matrix Rain**: Renders a crisp subtle orthogonal blueprint grid (`40px` minor + `160px` major crosshair ticks) in the corridor and lowers Matrix rain alpha so the central 3D holographic core and energy lances pop unmistakably.
  2. **Phase-Lock Calibration & Live Refresh State (`wrRefreshInFlight`, `wrSyncUntil`)**:
     - `triggerWrSync(durationMs)` sets `wrSyncUntil = Math.max(wrSyncUntil, Date.now() + durationMs)` and triggers an immediate frame/pill sync (`startLoop()` / `drawFrame()`).
     - `wrSyncState` is `'calibrating'` whenever `wrRefreshInFlight || Date.now() < wrSyncUntil`, and `'locked'` otherwise.
     - Trigger points:
       - `1100ms` calibration phase when entering `REX WAR ROOM` (first active transition into `'war-room'` or toggling via `[W]` / `#viewModeSwitch`).
       - Continuous calibration while `#scanBtn` / `[R]` live `hq.refresh` is in flight (`wrRefreshInFlight = true` wrapped in `try/finally`), followed by `800ms` lock-in pulse upon completion.
     - Visual rendering during `calibrating`:
       - Counter-rotating segmented octagonal phase rings contracting toward `(cx, cy)`.
       - Vertical/radial **Telemetry Scan Sweep Wave** traversing `#wrMeshCorridor` height (`clipTop..clipBottom`).
       - Stepping MAGI phase-check readout (`CHECKING -> LOCKING -> TARGET LOCKED`) inside the corridor and live `#wrMeshStatusPill` text (`PHASE SYNC // SCANNING` -> `COMMAND LOCKED` / live OSC alert status).
  3. **Steady-State Commander Centerpiece (`drawCommanderOctahedronCore`)** (zero `shadowBlur`):
     - True 3D perspective-projected rotating **Holographic Octahedron Core** (`6` vertices: `(±1, 0, 0)`, `(0, ±1, 0)`, `(0, 0, ±1)`, rotated around Y & X axes and depth-sorted by rotated `z` over 12 triangular edges + 6 glowing vertex nodes + pulsing inner reactor core) centered at `(cx, cy)`.
     - Surrounded by **4-Corner Gundam Optical Target-Lock Reticles**, outer orbital azimuth arc ticks, and the **Commander Synchro Core** dual-phase bottom waveform (`drawEvaSynchroOscilloscope`).
     - Respects `prefers-reduced-motion: reduce` by clamping rotation/phase increments and rendering a crisp static snapshot.
  4. **High-Energy Commander Beam Conduits** (zero `shadowBlur`):
     - Dual-pass energy lances across `#wrMeshCorridor` from `.wr-host-node .wr-port-out` to `.wr-block-card .wr-port-in`: soft outer bloom band (`globalAlpha: 0.16`) + sharp high-contrast inner beam + animated directional chevron arrows / dual energy packets streaming along the Bezier curve + expanding impact ripple rings on `blocked` / `error` targets.
  5. **Layout Telemetry (`window.__hqLayoutMetrics()`)**:
     - Expose `isWarRoom`, `wrCoreKind: isWarRoom ? 'commander-octahedron' : 'mesh-radar'`, and `wrSyncState: (wrRefreshInFlight || Date.now() < wrSyncUntil) ? 'calibrating' : 'locked'`, alongside all existing metrics (`conduitCount`, `clampedCount`, `brainScrollable`, `computeScrollable`, etc.).

### 2.2 Cinema `REC 1080P` Export Parity (`exportCinemaVideo`)
Update `exportCinemaVideo()` canvas centerpiece/conduits when `isWarRoomActive()` is true so `● REC 1080P` renders the Commander Octahedron Core, subtle blueprint grid, and War Room bay/conduit topology seamlessly.

---

## 3. Commander Priority Decision Spotlight & `[ORCA ↗]` Action (`src/panel.html`)

### 3.1 Partitioned `#wrBlockBay` (`renderRexWarRoom`)
Inside `#wrBlockScale` (preserving strict **1-column** layout and `applyBayFitScale` zero-scrollbar guarantee):
- Partition `visibleItems` into:
  - **Priority Decision Spotlight** (`blocked` / `error` items): rendered under a NERV amber/crimson `COMMANDER DECISION LOCK · N` section header whenever `priorityItems.length > 0`.
  - **Execution Matrix** (`working` / `done` / `idle` / standby sessions): rendered under a `FLEET EXECUTION MATRIX` header (or unified list header if `priorityItems.length === 0`).

### 3.2 Real Attribution Pills & `[ORCA ↗]` Dispatch
- On each `.wr-block-card`, render genuine attribution pills ONLY when real correlated values exist:
  - Bot badge (`blk.matchedBotName || item.worker?.bot`, accented with squad color if `matchedBotSquad` / `worker.squad` is present)
  - Branch pill (`blk.matchedBranch || item.worker?.branch`)
  - Item number pill (`#<number>` when `blk.matchedItemNumber != null`)
- Add `[ORCA ↗]` action button (`data-wr-action="open-orca"`) whenever `blk.matchedNeedsYouId`, `blk.matchedWorkspaceId`, `blk.matchedBotName`, `item.worker`, or `blk.oscState === 'blocked'` is present:
  - Store real correlation attributes cleanly on `.wr-block-card` (`data-wr-ny-id`, `data-wr-item-num`, `data-wr-bot`, `data-wr-bot-id`, `data-wr-ws`).
  - Clicking `[ORCA ↗]` dispatches:
    - `hq.openNeedsYou` when `blk.oscState === 'blocked'` or `blk.matchedNeedsYouId` or `blk.matchedItemNumber != null` (passing matching `NeedsYouItem` context from `snap.needsYou` if present, or card correlation fields).
    - `hq.openSession` otherwise (passing correlated worker/bot `workspaceId`, `host`, `botName`, `botId`, `terminalId`, `sessionId`, `workspacePath`).
  - Updates `#jumpToast` with honest open/focus feedback (falling back to Session Inspector only if `hq.openNeedsYou`/`hq.openSession` reports unavailable).
- Preserve all existing actions & controls: `(i) INSPECT`, `REX.APP ↗`, `/`, tactical pills, `wrHostFilter` clear on `Escape`/blank click, `[W]`/`[D]`/`[F]`/`[H]`/`[M]`/`[R]` hotkeys, and 100% invisible No-Rex / `off` silent fallback.

---

## 4. Scope Ledger

| # | Item | Target | Status |
| --- | --- | --- | --- |
| 1 | Gate 1 architecture & design doc | `docs/design-v090-commander-war-room.md` | Done |
| 2 | Add optional Commander attribution fields to `RexBlockInfo` | `src/protocol.ts` | Planned |
| 3 | Correlate matched workers, bots, branches, workspaces & `needsYou` onto `HostRexTelemetry.blocks[]` (strictly real entities) | `src/worker.ts` | Planned |
| 4 | Branch `drawFrame()` for War Room blueprint grid, `calibrating`/`locked` Phase-Lock sync, 3D Octahedron Core, chevron beam conduits, and `__hqLayoutMetrics()` | `src/panel.html` | Planned |
| 5 | Partition `#wrBlockBay` (`COMMANDER DECISION LOCK` / `FLEET EXECUTION MATRIX`), render real attribution pills, wire `[ORCA ↗]`, and update `REC 1080P` parity | `src/panel.html` | Planned |
| 6 | Bump manifest version `0.9.0` & description (identical `capabilities`/`execution`/`contributes`) + update `README.md` | `orca-plugin.json`, `README.md` | Planned |
| 7 | Add `v0.9.0` unit attribution tests & Chrome 146 CDP E2E assertions | `src/worker.test.ts` | Planned |
| 8 | Validate manifest, strip-types/JS syntax checks, full test suite, and CJK/private-string hygiene scan | All tracked files | Planned |
