# Cyber HQ Radar v0.6.2 — Design Addendum & Scope Ledger

> **Target**: `cyber-hq-radar` `v0.6.2` (branch `PeterHiroshi/feat-v062-wider-bot-host-lanes`, base `v0.6.1`)  
> **Manifest Constraint**: Zero new permissions (`approval: kept`). In `orca-plugin.json`, keep `capabilities`, `contributes`, `commands`, `panels`, `events`, and `statusBarItems` 100% unchanged; bump `"version": "0.6.1"` -> `"0.6.2"` and update `"description"`.  
> **Hygiene Constraint**: Zero CJK characters and zero private hostnames/repositories/IPs in any tracked file.

---

## 1. Layout & Density Architecture

### 1.1 Rebalanced `.deck-grid` Column Sizing (Normal Panel & Wallboard)
Previously, `.deck-grid` capped Left `BOT BRAINS` at `185px` (`325px` in wallboard) and Right `HOSTS` at `320px` (`780px` in wallboard), leaving the `1fr` center `TAILSCALE MESH` lane to consume 40–74% of wide viewports as empty space.

We rebalance `.deck-grid, body.wall-mode .deck-grid` across explicit breakpoints (matching specificity for `body.wall-mode`):
- **Narrow Sidebar (`<= 760px`, non-wallboard)**: Single-column vertical stack (`minmax(0, 1fr)`) with zero horizontal overflow (`gridScrollWidth <= gridWidth` at `320px`).
- **Compact Desktop (`761px–959px`)**: `clamp(195px, 27vw, 270px) minmax(90px, 0.40fr) minmax(320px, 1.50fr)` (`gap: 6px`).
- **Medium / Wide Orca Panel (`960px–1439px`, e.g. `1175px` / `1180px`)**: `clamp(280px, 29.5vw, 370px) minmax(130px, 0.40fr) minmax(460px, 1.55fr)` (`gap: 8px`). At `1180px`, Bots (`~348px`) + Hosts (`~629px`) take ~84% combined width while the center radar lane stays compact (`~162px`).
- **1080p / Ultrawide (`>= 1440px`, e.g. `1920px`)**: `clamp(380px, 24vw, 470px) minmax(240px, 0.45fr) minmax(760px, 1.55fr)` (`gap: 10px`). At `1920px`, Left Bots reaches `~461px` (`>= 380px`) and Right Hosts reaches `~1097px` (`>= 760px`), while center mesh stays proportional (`~318px`).

### 1.2 Vertical Real Estate & Multi-Line Card Content
- Trim outer padding/gaps slightly on `body`, `.hud`, `.topbar`, `.deck-stage`, `.deck-head`, `.model-mix-strip`, and `.needs-you-bar`, and raise `.ops-feed-list, .alert-desk-list` `max-height` from `460px` to `68vh` (`80vh` in wallboard).
- Remove the `.slice(0, 4)` cap in `panel.html` host worker rendering while keeping `worker.ts`'s `5-per-host` fairness rule (and all working workers) intact, so all returned workers display cleanly without clipping.
- Update `.bot-task` (and `.ws-task`) to 2-line wrapping (`display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.35;`) and raise `pickAgentSummary` truncation in `src/worker.ts` from `72` to `120` chars so wider lanes show substantially more task context.
- Observe `deckStage`, `deckGrid`, `brainBay`, and `computeBay` via `ResizeObserver` to recompute conduits (`resizeCanvas()` -> `rebuildLayoutCache()`) on any column resize, and scale radar `maxR` (`Math.min(115, Math.max(32, laneWidth * 0.42))`) so the radar rings fit cleanly inside the tightened center lane.

### 1.3 Gate 5 Fix: Unbreakable Pills & Zero Right-Edge Clipping
Sweep the full badge/card class to eliminate line-wrapping inside pills and right-edge clipping at `320px`, `1175px`, and `1920px`:
- Apply `white-space: nowrap; flex-shrink: 0;` to all pills/badges: `.pill`, `.pill.stall`, `.sat-pill`, `.host-role-chip`, `.host-pill`, `.agent-badge`, `.route-tag`, `.prog-badge`, `.sq-cnt`, `.sq-run`, `.sq-need`, `.sq-hdr-pill`, `.feed-sev`, `.feed-ts`, `.alert-sq-tag`, `.alert-wait`, `.ny-num`, `.ny-bot`, `.ny-host`, `.ny-opts`, `.ny-jump`, `.readiness-pill`, `.kpi-chip`, `.tac-pill`, `.cmd-tab`, `.cmd-cnt`.
- Refactor `.worker-slot` (both normal mode and `body.wall-mode`, replacing the cramped `flex: 1 1 38%` / `28%` single-row squeeze) into resilient flex-column rows with `min-width: 0; max-width: 100%; overflow: hidden;`:
  - Row 1 (`.ws-top`): `flex-wrap: wrap; gap: 6px;` containing `.ws-title` (`flex: 1 1 130px; min-width: 0;`) and `.ws-badges` (`inline-flex; flex-wrap: wrap; flex-shrink: 0; gap: 4px;`).
  - Row 2 (`.ws-sub`): `flex-wrap: wrap; gap: 6px;` containing `.ws-via` (`flex: 1 1 90px; min-width: 0;`) and `.bot-tags` (`inline-flex; flex-wrap: wrap; flex-shrink: 0; gap: 3px;`).
  - Row 3 (`.ws-task`) + Row 4 (`.prog-row`).
- Refactor `.host-header`, `.host-pod.host-card`, `.bot-node`, `.squad-box`, `.squad-card`, `.feed-item`, and `.alert-card` with `min-width: 0; max-width: 100%; overflow: hidden;` and `flex-wrap: wrap` on `.host-hdr`, `.host-title-grp`, `.host-status-grp`, `.host-meta`, `.bot-top`, `.bot-tags`, `.sq-hdr-left`, `.sq-card-top`, and `.alert-top`. Keep port anchor dots (`.port-out`, `.host-port-in`, `.w-port-in`) inside container bounds (`right: 2px` / `left: 1px–2px` with matching padding) so `scrollWidth <= clientWidth` holds strictly everywhere.

### 1.4 Plugin Store & Release Documentation (`v0.6.2`)
- Update `orca-plugin.json` `"version"` to `"0.6.2"` and `"description"` to summarize all War-Room capabilities cleanly while keeping capabilities and contributes unchanged.
- Update `README.md` with full feature coverage (Squad drag-and-drop & 12-color picker, universal progress %, DEFCON Readiness HUD, Ops Feed, Alert Desk, Stall radar, wider Bot & Host lanes) and a `v0.6.0`–`v0.6.2` release highlights section.

---

## 2. Scope Ledger

| File | Planned Change | Status |
| --- | --- | --- |
| `docs/design-v062-lane-sizing.md` | Gate 1 design addendum & scope ledger | Done |
| `orca-plugin.json` | Bump `"version": "0.6.1"` -> `"0.6.2"` and update `"description"` (zero permission/contributes changes) | Done |
| `README.md` | Update feature overview, War-Room HUD docs, and release highlights through `v0.6.2` | Done |
| `src/worker.ts` | Raise `pickAgentSummary` cap from `72` -> `120` chars while preserving `5-per-host` fairness rule | Done |
| `src/panel.html` | Rebalance `.deck-grid` & `wall-mode` columns, remove `.slice(0, 4)` cap, 2-line `.bot-task`/`.ws-task`, unbreakable pills (`white-space: nowrap; flex-shrink: 0`), zero right-edge clipping across `.worker-slot`/`.host-header`/`.bot-node`/cards, ResizeObserver & radar scaling | Done |
| `src/worker.test.ts` | Add contract + headless Chromium CDP geometry & layout regression tests at `320px`, `1175px`/`1180px`, and `1920px` | Done |
