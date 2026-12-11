# Cyber HQ Radar v0.8.0 — Full-Screen `REX WAR ROOM` Command Center

> **Target**: `cyber-hq-radar` `v0.8.0` (branch `PeterHiroshi/feat-v080-rex-war-room`, base `origin/main` @ `4010537`)
> **Manifest Constraint**: Keep `orca-plugin.json` `execution`, `capabilities`, `engines`, and `contributes` (`panels`, `commands`, `statusBarItems`, `settings`, `events`) 100% identical to `v0.7.0` (`approval: kept`, `needsReconsent: false`). Update only `version` (`"0.8.0"`) and `description`.
> **Telemetry Constraint**: Real telemetry only — zero fabricated percentages, mock block outputs, or synthetic `rsi-eval` scores in runtime code. Surface `N/A` or `STANDBY` whenever live values are absent.
> **Interaction Constraint**: Strict read-only War Room (never embed interactive PTY input). Preserve all `v0.6.x` and `v0.7.0` behaviors and tests.
> **Hygiene Constraint**: Clean English only across all repo files, comments, tests, and docs (`0` CJK characters, `0` private hostnames, IPs, paths, or usernames).

---

## 1. Topbar `[COMMAND OS]` <-> `[REX WAR ROOM]` View-Mode State Machine

```
Snapshot received + localStorage['hqRadarViewMode']
  ├── !isRexUiActive(data)  (rexAvailable === false || rex.mode === 'off')
  │     └── Hard Silent Fallback:
  │           • #viewModeSwitch parked inside #rexInactiveTray (display: none, offsetWidth === 0)
  │           • body.classList.remove('war-room-active')
  │           • Locked visually to COMMAND OS
  │           • [W] hotkey is a clean no-op
  │           • Zero alerts, errors, or Rex placeholders
  └── isRexUiActive(data)   (rexAvailable === true && rex.mode !== 'off')
        ├── localStorage['hqRadarViewMode'] === null (first paint) -> 'war-room'
        ├── localStorage['hqRadarViewMode'] === 'war-room'         -> 'war-room'
        └── localStorage['hqRadarViewMode'] === 'command-os'       -> 'command-os'
```

- **Topbar Switcher (`#viewModeSwitch`)**: Segmented toggle (`[COMMAND OS]` | `[REX WAR ROOM]`) rendered inside `.topbar` (`.top-right` / `.brand` adjacent slot) when `isRexUiActive(data)` is true, and moved into `#rexInactiveTray` (`display: none`) when `!isRexUiActive(data)`.
- **Persistence**: Clicking either segment or pressing `[W]` (guarded against `INPUT`/`TEXTAREA`/`SELECT`/contentEditable and `ctrlKey`/`metaKey`/`altKey`) toggles `'war-room'` <-> `'command-os'`, persists to `localStorage['hqRadarViewMode']`, updates `body.war-room-active`, updates the `[TIP]` bar key legend, and triggers `rebuildLayoutCache()` + `applyCockpitFitScale(true)` + `resizeCanvas()`.
- **Mode Isolation**:
  - When `body.war-room-active` is set: `#deckGrid` is `display: none`, `#rexWarRoom` fills `#deckStage` (`display: flex; flex-direction: column; flex: 1; min-height: 0; gap: 8px;`), and `.model-mix-strip` is hidden or kept compact so the 3-band War Room owns the stage cleanly.
  - When `body.war-room-active` is unset: `#rexWarRoom` is `display: none`, `#deckGrid` renders the full `v0.6.x`/`v0.7.0` Command OS cockpit (`#rexEffBtn`, `#rexDrawerOverlay`, `.host-pod`, `.bot-node`, `.worker-slot`) identically.

---

## 2. Extended Protocol Types (`src/protocol.ts`)

1. **`RexBlockInfo`** additions (optional fields for backward compatibility):
   - `tailLines?: string[]` — Last 2–3 sanitized non-empty lines from `rex capture -b <blockId> --trim`.
   - `rawBytes?: number | null` — Byte length of full trimmed capture output (`Buffer.byteLength(rawTrimmedText, 'utf8')`).
   - `tailBytes?: number | null` — Byte length of joined `tailLines` (`Buffer.byteLength(tailLines.join('\n'), 'utf8')`).
2. **`HostRexTelemetry`** additions:
   - `sessions?: Array<{ sessionId: string; label?: string | null }>` — Bounded list of Rex sessions discovered on the host (`boundedSessions.map(s => ({ sessionId: String(s.session_id), label: typeof s.label === 'string' ? s.label : null }))`), ensuring hosts with detached sessions and `0` active blocks still surface clearly in War Room mesh telemetry.

---

## 3. Safe Trimmed Capture Pipeline (`src/worker.ts` & `scripts/hub-relay.mjs`)

1. **Pure Sanitization Helpers** (`stripAnsiEscapes` + `redactRexSecrets` + `sanitizeRexTailLines(rawText, maxLines = 3)` in `src/worker.ts`, mirrored in `scripts/hub-relay.mjs`):
   - Strip all 7-bit (`\x1b...`) and 8-bit (`\x9b...` / `\x9d...`) ANSI/OSC/CSI/DCS/control escape sequences FIRST via `stripAnsiEscapes` before redacting secrets (applied consistently across `sanitizeRexTailLines`, `captureBlock`, and `/v1/inspect-session`).
   - Split lines, trim trailing whitespace/blank lines, filter to non-empty lines, and slice the last `maxLines` (`3` by default).
   - Scrub secret token patterns via `redactRexSecrets`: embedded URL/SSH/DB credentials (`https://user:pass@host`, `ssh://user:pass@host`, `postgres://user:pass@host`), `Bearer`/`Basic`, `sk-`/`pk-`, `gh..._`/`github_pat_`, `xox...`, `AKIA...`, `AIza...`, and underscore-prefixed env vars / bare secrets (`OPENAI_API_KEY=...`, `GITHUB_TOKEN=...`, `DB_PASSWORD=...`, `AWS_SECRET_ACCESS_KEY=...`, `secret=...`) to `[REDACTED]`.
   - Cap each line cleanly at `160` characters (`line.slice(0, 159) + '…'` when `> 160` or `<= 160` slice) so War Room cards never overflow horizontally.
2. **Severity-Prioritized Capture in `probeHost` & `collectLocalRexTelemetry`**:
   - Sort `collectedBlocks` after metadata probing (`program_status`, `program_resume_records`, `pwd`) by OSC 7501 severity: `blocked` (5) > `error` (4) > `working` (3) > `done` (2) > `idle` (1).
   - Pick up to `6` top blocks per host and fetch `rex --autostart=false --timeout 2s capture -b <blockId> --trim` concurrently (concurrency limit `4`, bounded timeout `1500ms`).
   - Attach `tailLines`, `rawBytes`, and `tailBytes` to each captured `RexBlockInfo`; skip gracefully on CLI error or empty output without failing `probeHost` or `collectLocalRexTelemetry`.
3. **Honest Live Token Savings Accumulation in `collectHqSnapshot`**:
   - When `rexIntegration !== 'off'` and `rexAvailable`:
     - Count genuine OSC 7501 active observations (`working` / `blocked` / `done` / `error`) toward `waitAvoidedTurns`.
     - Accumulate real observed byte reductions across captured blocks (`tailLines.length > 0 && rawBytes > 0`): increment `capturesCount`, increment `failOnlyCapturesCount` ONLY when `oscState === 'error' || oscState === 'blocked'`, add `tailBytes` to `capturedTrimBytes`, and add `Math.max(rawBytes, tailBytes)` to `estimatedRawBytes` so `capturedTrimBytes <= estimatedRawBytes` always holds without fabricating scores.
     - Preserve `computeRexTokenSavings()` unit test contracts untouched.

---

## 4. Full-Screen 3-Band Gundam x EVA NERV MAGI `REX WAR ROOM` Layout

Inside `#deckStage` when `body.war-room-active` is set:

1. **Band 1 — Constant Main-Screen EVA Synchro & RSI Energy Gauges (`#wrEnergyStrip`)**:
   4 permanent SVG/segmented telemetry cards directly on the main screen (zero drawer click required):
   - **TOKEN SAVINGS**: Energy % bar + radial SVG gauge + byte diff (`capturedTrimBytes` vs `estimatedRawBytes`) + fail-only/trimmed captures count (`N/M`).
   - **OSC 7501 SYNC // NO-POLL**: Avoided poll cycles (`waitAvoidedTurns`) + segmented color distribution bar (`W` / `B` / `D` / `E`).
   - **RSI CONTROLLABILITY & EFFICIENCY**: EVA Synchro bar with visible `80` redline tick (`>= 80 REDLINE PASS` vs `< 80 ALERT` vs `N/A`), Efficiency `%`, Token Economy `%`, `Depth<=2 %`, and Hard Gate Violations count.
   - **SESSION RESTORE & MESH RTT**: Restore `%` gauge (`restoreTrustedCount/restoreTotalCount`) + average/max RTT `ms` + active host/session/block summary.

2. **Band 2 — Unoccluded 3-Column Mesh Cockpit (`#wrCockpitGrid`)**:
   - **Left (`#wrHostBay` -> `#wrHostScale`)**: All paired/discovered Mesh hosts (`rex.hosts` joined with `snap.hosts`) rendering online dot, host label, RTT `ms`, `XS / YB` counts, Restore `%` bar, OSC mini badges, click-to-filter/highlight host, and `.wr-port-out` on the right edge.
   - **Center (`#wrMeshCorridor`)**: Clean unobstructed central holographic corridor where `#meshCanvas` draws Matrix Digital Rain + central AT-Field Hex Radar + MAGI 3-core Triad + **live animated energy conduits with comet pulse packets** connecting `.wr-host-node .wr-port-out` to `.wr-block-card .wr-port-in` (colored by OSC 7501 severity). Zero DOM cards inside `#wrMeshCorridor` (`0px` conduit occlusion).
   - **Right (`#wrBlockBay` -> `#wrBlockScale`)**: Strict **1-column** stacked tactical cards for all active/recent Rex Blocks (sorted by severity `blocked > error > working > done > idle`), plus standby cards for idle Rex Sessions on hosts with `0` blocks (omitting `REX.APP` and synthetic `sessionId` values when `sessions[]` is empty). Each `.wr-block-card` contains:
     - Left `.wr-port-in` aligned cleanly to `#meshCanvas`.
     - Header: OSC 7501 state lamp (`WAIT ON YOU` / `ERROR` / `WORKING` / `DONE` / `IDLE`), host badge, `sessionLabel / block.label`, Restore trust badge (`TRUSTED` / `UNVERIFIED`), `(i) INSPECT` (`hq.inspectSession`), and `REX.APP` (`hq.openRexSession`). Clicking the card opens Session Inspector; clicking `REX.APP` focuses `Rex.app`.
     - Subline: `cwd` + `oscApp` / `processName` + OSC message / progress bar.
     - Read-only Trimmed Live Tail box (`2–3` monospace lines from `block.tailLines`, or quiet standby note if empty).

3. **Shared Controls & Zero-Overflow Guarantee**:
   - Search filter (`/`), tactical pills (`ALL` / `ACTIVE` / `ALERTS` / `STALLED`), `[D]` (`FIT SCREEN` vs `SCROLL 1:1` calling `applyBayFitScale` on `#wrHostBay` & `#wrBlockBay` + `ResizeObserver` + scroll listeners), `[F]` (`AUTO` scale), `[H]` (`MAGI`), `[M]` (`MATRIX`), and `rebuildLayoutCache()` operate seamlessly in both modes with zero overflow (`scrollHeight <= innerHeight + 1` in `FIT SCREEN`) at `1920x1080` and `1280x800`.

---

## 5. Scope Ledger

| # | Item | Target | Status |
| --- | --- | --- | --- |
| 1 | Gate 1 architecture & design doc | `docs/design-v080-rex-war-room.md` | Done |
| 2 | Add `tailLines`, `rawBytes`, `tailBytes` to `RexBlockInfo` & `sessions` to `HostRexTelemetry` | `src/protocol.ts` | Done |
| 3 | Add `sanitizeRexTailLines`, bounded severity-sorted `capture --trim` in `probeHost`, and honest capture savings in `collectHqSnapshot` | `src/worker.ts` | Done |
| 4 | Mirror `sanitizeRexTailLines`, `sessions`, and bounded `capture --trim` in Hub Relay | `scripts/hub-relay.mjs` | Done |
| 5 | Implement `#viewModeSwitch` (`[W]`), silent fallback, `#wrEnergyStrip`, `#wrCockpitGrid` (`#wrHostBay`, `#wrMeshCorridor`, `#wrBlockBay`), conduit routing, BayFitScale, and Cinema parity | `src/panel.html` | Done |
| 6 | Bump manifest version `0.8.0` & description (preserve `capabilities`/`contributes`/`execution`/`engines`) + update `README.md` | `orca-plugin.json`, `README.md` | Done |
| 7 | Add unit, relay, and Chrome 146 CDP dual-state E2E tests + update v0.7.0 CDP test for `[COMMAND OS]` switch | `src/worker.test.ts` | Done |
| 8 | Run `orca plugin validate .`, strip-types `--check`, `node --check`, `panel.html` script check, `tsc`, full `src/worker.test.ts`, and CJK/private-string hygiene scan | All tracked files | Done |
