# Cyber HQ Radar v0.6.0 — Design & Scope Ledger

> **Target**: `cyber-hq-radar` `v0.6.0` (branch `PeterHiroshi/feat-v060-command-hq`, base `v0.5.4`)  
> **Manifest Constraint**: Zero new permissions (`approval: kept`). Only `"version": "0.5.4"` -> `"0.6.0"` changes in `orca-plugin.json`.  
> **Hygiene Constraint**: Zero CJK characters and zero private hostnames/repositories/IPs in any tracked file. Zero fabricated telemetry.

---

## 1. Architecture Overview

Cyber HQ Radar v0.6.0 preserves the existing trusted-worker + HTML panel + loopback SSE wallboard (`127.0.0.1:19769`) architecture while adding three cohesive command-center pillars:

1. **Flat Single-Level Custom Squads & iPhone SpringBoard Drag-and-Drop**
   - Persistent `HqLayoutConfig` stored in `orca.storage` under `'hq.layout.v1'`.
   - Real-time bidirectional sync between the Orca sidebar panel (`orca.panels.handle` / `orca.panels.post`) and the standalone Chrome Fullscreen Wallboard (`POST /api/layout`, `POST /api/layout/reset`, SSE `event: snapshot`).
2. **Universal Session & Job Progress Extraction (`progressPct`)**
   - Pure server-side extractor `extractProgressPercentage()` reading real Orca telemetry fields (`worktree.comment`, `agent.lastAssistantMessage`, `agent.taskTitle`, `agent.activity.title`) with strict anti-false-positive guards.
   - Conditional UI rendering: progress badge and bar appear only when `typeof progressPct === 'number'` (`0..100`), omitted completely when `null`.
3. **War-Room Command Center & Monitoring Hub**
   - Top tactical readiness HUD (`DEFCON ALERT` / `ACTIVE OPS` / `NOMINAL`), live fleet active-progress rollup badge, tactical filters (`ALL` | `ACTIVE` | `ALERTS` | `STALLED`), and `/` live search.
   - Real-time bounded transition feed (`opsFeed`, max 60 entries) generated from genuine snapshot deltas (never fake startup boot flood).
   - Tabbed right command column (`LIVE JOBS` | `OPS FEED` | `ALERT DESK`) with click-to-inspect/jump.
   - Host saturation warnings (`>=85%` amber, `>=93%` crimson), offline elapsed timer, host click-to-filter, 30-minute worker stall detection (`stalled: true`), `NEED ME` wait timers + 15-minute snooze (`hq.snoozeNeedsYou` / `POST /api/snooze-needs-you`), keyboard shortcuts, and optional Web Audio alert chime (`sfxEnabled: false` default).

---

## 2. Pillar 1: Flat Single-Level Squad Model & Storage Schema

### 2.1 Canonical Data Types (`src/protocol.ts`)

```ts
export type HqSquadColor = 'cyan' | 'emerald' | 'amber' | 'magenta' | 'violet' | 'slate'

export type HqSquad = {
  id: string
  name: string
  color?: HqSquadColor
  collapsed?: boolean
  botKeys: string[]
}

export type HqRailItem =
  | { kind: 'bot'; botKey: string }
  | { kind: 'squad'; squadId: string }

export type HqLayoutConfig = {
  version: 1
  items: HqRailItem[]
  squads: HqSquad[]
  sfxEnabled?: boolean
}
```

### 2.2 Strict 1-Level Invariants & Server-Side Sanitizer

`normalizeLayoutConfig(raw, knownBots)` enforces:
- **Zero nesting**: Any entry in `squad.botKeys` that matches a squad ID, starts with `squad:`, or is non-string is rejected. Squads only contain flat `botKeys` strings; `items` only contains top-level `{ kind: 'bot', botKey }` or `{ kind: 'squad', squadId }`.
- **Global deduplication**: Each `botKey` appears at most once across all `squads` and top-level `items`.
- **Resilient member preservation**: Unknown `botKeys` inside existing squads or top-level `items` are preserved so transiently disconnected remote bots do not lose their grouping.
- **Empty squad pruning**: Any squad with `0` remaining `botKeys` is removed; any dangling `{ kind: 'squad', squadId }` item referencing a nonexistent squad is dropped.
- **Auto-discovery append**: Newly discovered bots from `knownBots` not yet present in `seenBots` are appended cleanly at the end of `items`. On first boot (`raw == null`), bots retain natural default ordering (`command` first, then alphabetical by squad/role).

### 2.3 Pure Layout Operations & iPhone SpringBoard Semantics

Pure helpers exported from `src/worker.ts` (and mirrored optimistically in `src/panel.html`):
- `mergeBotsIntoSquad(layout, targetBotKey, draggedBotKey, knownBots)`:
  - Drops onto center ~50% overlap zone of a standalone top-level bot.
  - Creates a new flat squad in `targetBotKey`'s top-level slot containing `[targetBotKey, draggedBotKey]`.
  - Intelligent auto-naming: if both share a leading word token (e.g. `"Alpha Leader"` + `"Alpha QA"` -> `"Alpha Squad"`), uses `"<Token> Squad"`; otherwise `"Squad N"`.
  - Dissolves source squad automatically if `draggedBotKey` came from a squad that drops to `<= 1` member.
- `reorderRailItem(layout, sourceRef, targetRef, position, knownBots)`:
  - Top/bottom ~25% edges reorder top-level bots and squads (or eject a member bot out to top-level, dissolving any `<= 1` member squad).
  - Inside an expanded squad, dragging over sibling bots ONLY reorders within `squad.botKeys` (top/bottom 50% zones) and never creates nested sub-squads.
- `moveBotIntoSquad(layout, botKey, targetSquadId, insertIndex, knownBots)` and `ejectBotFromSquad(layout, botKey, knownBots)` and `disbandSquad(layout, squadId, knownBots)`.
- **Conduit anchor integrity**: When a squad is collapsed, `rebuildLayoutCache()` in `src/panel.html` maps each hidden member bot's conduit source port to the visible collapsed `.squad-card` `.port-out` dot (never `(0,0)`).

### 2.4 Persistence & Sync Endpoints

- Storage keys in `orca.storage`:
  - `'hq.layout.v1'`: `HqLayoutConfig`
  - `'hq.snoozed.v1'`: `Record<string, number>` (item key -> snooze expiration epoch ms)
- RPC handlers (`orca.panels.handle`):
  - `'hq.saveLayout'`: validates via `normalizeLayoutConfig`, writes `'hq.layout.v1'`, updates `latestSnapshot.layout`, posts `'hq.snapshot'`, broadcasts SSE `snapshot`, returns updated `HqSnapshot`.
  - `'hq.resetLayout'`: clears squads and top-level custom order while preserving `sfxEnabled`, normalizes against current bots, saves, posts & broadcasts.
  - `'hq.snoozeNeedsYou'`: snoozes an item for `durationMs` (default 15 minutes), persists `'hq.snoozed.v1'`, filters `latestSnapshot.needsYou`, updates bot badges & readiness counts, posts & broadcasts.
- Wallboard HTTP endpoints (authenticated by `wall.token` query/header):
  - `POST /api/layout`
  - `POST /api/layout/reset`
  - `POST /api/snooze-needs-you`

---

## 3. Pillar 2: Progress Extraction & Anti-False-Positive Rules

`extractProgressPercentage({ comment, lastAssistantMessage, taskTitle, activityTitle })`:
- **Priority order**:
  1. `worktree.comment` -> `progressSource: 'worktree.comment'`
  2. `agent.lastAssistantMessage` -> `progressSource: 'agent.lastAssistantMessage'`
  3. `agent.taskTitle` -> `progressSource: 'agent.taskTitle'`
  4. `agent.activity.title` -> `progressSource: 'agent.activity'`
- **Anti-false-positive masking (applied before matching)**:
  - Strip read-only markers: `100% RO`, `100% READ-ONLY`, `100% readonly`, and Unicode-escaped `100% \u53ea\u8bfb` (plus reversed `\u53ea\u8bfb 100%`).
  - Strip hardware/test/metric percentages: percentages paired with `CPU`, `RAM`, `MEM`, `MEMORY`, `DISK`, `GPU`, `VRAM`, `LOAD`, `TEMP`, `COVERAGE`, `COV`, `PASS RATE`, `HIT RATE`, `UPTIME`, `SUCCESS RATE`, `ERROR RATE`, `BATTERY`, `UTIL`, `UTILIZATION`, `USAGE`, `THRESHOLD`, `LIMIT`, `ACCURACY`, `CONFIDENCE`, `DISCOUNT`, `TAX`, `FEE` (in either `KEYWORD N%` or `N% KEYWORD` order).
- **Explicit progress matching**:
  - Keyword-anchored progress (`progress`, `overall`, `complete`, `completed`, `done`, `completion`, `stage`, `phase`, `wave`, `milestone`, `in-review`, `about`, `around`, `approx`, `roughly`, `~`) plus Unicode-escaped progress tokens (`\u8fdb\u5ea6`, `\u6574\u4f53\u8fdb\u5ea6`, `\u5b8c\u6210\u5ea6`, `\u5b8c\u6210`, `\u5df2\u5b8c\u6210`, `\u7ed3\u5355`, `\u95ed\u73af`).
  - Bracketed/parenthesized percentages (`(75%)`, `[100% Done]`, `Task (40%)`, `in-review (98%)`) in `comment` / `taskTitle` / `activityTitle` (and status-tagged `in-review (98%)` in `lastAssistantMessage`).
  - Negative sign capture (`-5%`) and range validation: reject any number `< 0` or `> 100`; round valid floats to integer `0..100`. Return `{ progressPct: null, progressSource: null }` when no explicit progress marker is found.
- **Telemetry mapping**:
  - `WorkerNodeInfo` carries `progressPct` and `progressSource`.
  - `BotNodeInfo` derives `progressPct` and `progressSource` from its primary active/most-recent worker with explicit progress, or from its own home session fields if present, else `null`.

---

## 4. Pillar 3: War-Room Command Center & Monitoring Hub

1. **Readiness & Filtering**:
   - Readiness pill: `DEFCON ALERT` (needs-you > 0, offline host, or failed worker), `ACTIVE OPS` (working workers or bots > 0), `NOMINAL` (otherwise).
   - Fleet rollup chip: mean `progressPct` across active (`working`) sessions/jobs with explicit progress (hidden if count is 0).
   - Tactical filter pills (`ALL`, `ACTIVE`, `ALERTS`, `STALLED`) + live search input (`/`) across bots, squads, jobs/workers, and hosts.
2. **Real-Time Transition Feed (`opsFeed`)**:
   - `diffSnapshotOpsFeed(prevSnap, nextSnap, existingFeed, nowMs)` records genuine deltas only (no boot flood when `prevSnap === null`): job started/succeeded/failed/permission/stalled, bot idle<->working, needs_you raised/resolved, host offline/recovered/saturation (`>=85%`, `>=93%`). Bounded to 60 entries.
3. **Host Saturation, Offline Timer & Host Filter**:
   - `offlineSince` tracked in `worker.ts` per host.
   - Metric badges warn at `>=85%` (amber) and `>=93%` (crimson).
   - Clicking a host pod filters conduits and jobs to that host (toggleable, cleared via pill or `Esc`).
4. **Stall Detection & Alert Desk**:
   - `isWorkerStalled(state, lastActivityAt, nowMs)` flags `working` workers inactive for `>= 30 minutes`.
   - Right command column hosts tabs: `LIVE JOBS` | `OPS FEED` | `ALERT DESK`, with live counts and click-to-inspect/jump.
   - `NEED ME` items display wait elapsed time (`WAIT Xm`), squad tag, and `JUMP` / `INSPECT` / `SNOOZE 15m` actions.
5. **Shortcuts & Optional Web Audio Chime**:
   - `/` focus search, `Esc` close drawer/modal or clear filters, `r` manual sweep, `[` / `]` cycle squad focus (suppressed when typing in inputs).
   - `SFX OFF` / `SFX ON` toggle persisted in `layout.sfxEnabled`, synthesizing a clean Web Audio dual-tone alert only on newly arrived `needs_you` or `failed` job events.

---

## 5. Scope Ledger

| File | Planned Change | Status |
| --- | --- | --- |
| `docs/design-v060-command-hq.md` | Gate 1 architecture & scope ledger | Done |
| `orca-plugin.json` | Bump `"version": "0.5.4"` -> `"0.6.0"` only (zero permission changes) | Done |
| `src/protocol.ts` | Add `HqLayoutConfig`, `HqSquad`, `HqRailItem`, `HqOpsFeedEntry`, `progressPct`, `progressSource`, `stalled`, `offlineSince`, RPC signatures | Done |
| `src/worker.ts` | Add `normalizeLayoutConfig`, flat squad helpers, `extractProgressPercentage`, `diffSnapshotOpsFeed`, `isWorkerStalled`, `orca.storage` persistence, RPC & wallboard HTTP routes | Done |
| `scripts/hub-relay.mjs` | Preserve worktree `comment`, agent `lastAssistantMessage`, and dispatch `comment` | Done |
| `src/panel.html` | iPhone SpringBoard flat squad drag-drop + inline controls, conditional progress bars/badges, war-room HUD, tactical filters/search, tabbed right pane (`LIVE JOBS`/`OPS FEED`/`ALERT DESK`), host saturation/offline/filter, stall & alert desk actions, shortcuts & SFX toggle | Done |
| `src/worker.test.ts` | Unit + contract tests for flat squads, progress extraction & anti-false-positives, `opsFeed` deltas, stall detection, `/api/layout` auth/SSE, `panel.html` syntax & contract checks | Done |
