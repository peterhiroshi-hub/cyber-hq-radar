# Cyber HQ Radar v0.6.2 — Root-Cause Fix for `! NEED ME` Click-Jump & Needs-You Inspector

> **Target**: `cyber-hq-radar` `v0.6.2` (branch `PeterHiroshi/feat-v062-wider-bot-host-lanes`, layered on `4f24593`)  
> **Manifest Constraint**: Keep `orca-plugin.json` `capabilities` 100% unchanged (`approval: kept`, zero new permissions).  
> **Hygiene Constraint**: Zero CJK characters and zero private hostnames, repositories, or IP addresses in any tracked file.

---

## 1. Verified Root Causes (Orca Runtime & Plugin Investigation)

Clicking a remote `! NEED ME` Bot card, `.ny-pill`, or Alert Desk `JUMP` button from a client window (both Chrome Fullscreen Wallboard `/?wall=1` and the Orca panel) failed to navigate to the waiting Bot conversation and instead popped Orca forward stuck on its current/Settings view. Live inspection of Orca 1.4.293 and plugin logs proved five linked flaws:

1. **Silent false-positive in `openResolvedWorkspace` (`src/worker.ts`)**: `orca.host.call('workspace.open', { workspaceId: 'folder:...' })` returns `{ opened: true }` blindly even when the `folder:` workspace does not exist in the viewing client's runtime (`agents.list({ workspaceId })` immediately rejects with `selector_not_found`, and Orca's `openFolderWorkspace` also ignores `activeView === 'settings'` and lacks `executionHostId` / `chatId` routing). `openResolvedWorkspace` caught and swallowed `agents.list` errors and still returned `{ opened: true, mode: 'opened' }`, blocking the Session Inspector fallback and causing Chrome Wallboard (`POST /api/open-needs-you`) to execute `open -a Orca` into a non-navigated window.
2. **Unverified direct `folder:` calls & cross-host name collisions (`src/worker.ts`)**: Both `handleOpenNeedsYou` and `handleOpenSession` called `openResolvedWorkspace` directly on unverified remote `folder:...` IDs absent from `workspace.list` (`folderWorkspace.list` in Orca is `not-shared`). In addition, `findWorkspaceInList`, `collectHqSnapshot` (`folderWorkspaceByTitle`), and `handleOpenNeedsYou` fell back to host-unscoped name matching (`lowerBot` / `lowerChat`, e.g. `"Home"`), risking matching a local `"Home"` folder for a remote Bot.
3. **`workspace.openBoard` cannot display Bot Items (`kind: 'item'`)**: Orca's Agent Dashboard (`commands.run({ action: 'workspace.openBoard' })`) is a no-op when Orca is in `settings`, only aggregates `activeWorktrees` / `agentStatusByPaneKey` (`interactivePrompt` worker permissions), never shows Bot `needs_you` items, and cannot render inside Chrome Wallboard.
4. **Missing `chatId` propagation & exact local chat focus**: UI cards (`.ny-pill`, `.alert-card`, `.bot-node.needs-you`, `#kpiNeedsChip`) did not pass `chatId`, and `handleOpenNeedsYou` did not call `orca bot chats open <chatId> --bot <name> --focus --json` when `host === 'local'`.
5. **Generic `NEED ME` Inspector fallback**: `handleInspectSession` and `renderInspectorResult` treated `kind: 'bot'` generically without fetching/surfacing `needsYouItems`, full item question/options/`doneMeans`, `--environment <host>` `bot item show` `cliHint`, or the amber `NEED YOU` status pill.

---

## 2. Whole-Class Fix Architecture

### 2.1 Additive Protocol Contracts (`src/protocol.ts` & `src/worker.ts`)
- `OpenNeedsYouInput`: add `chatId?: string | null`.
- `OpenNeedsYouOutput`: add `'inspector'` to `mode` union and optional `reason?: string`.
- `InspectSessionInput`: add `chatId?: string | null`, `chatTitle?: string | null`, `itemNumber?: number | null`.
- Export `NeedsYouInspectOption` (`{ label, detail?, recommended? }`) and `NeedsYouInspectDetail` (`{ id, kind, number, bot, host, title, question, doneMeans?, chatId, chatTitle, replyCount, options?, updatedAt }`).
- `InspectSessionOutput`: add `needsYouItems?: NeedsYouInspectDetail[]`.
- `HubRelayInspectPayload` / `HubRelayInspectResponse` (`src/worker.ts`): add `itemNumber?: number | null` and `needsYouDetail?: NeedsYouInspectDetail | null`.

### 2.2 Truthful Jump Verification & Host Scoping (`src/worker.ts`)
- **Strict host scoping**: When `targetHost !== 'local'` / `host !== 'local'`, `findWorkspaceInList`, `collectHqSnapshot` (`chatWorkspaceId` lookup), and `handleOpenNeedsYou` never match workspaces on `local` or another host via bare `candidateBotName`, `candidateTitle`, or `lowerChat` (e.g., `"Home"`). Matching requires `hostMatches(w.hostId, targetHost)`.
- **Truthful `openResolvedWorkspace(..., options)`**: Tracks `agentsListOk: boolean` from `orca.host.call('agents.list', { workspaceId })`. For `folder:` workspaces, `opened: true` is returned only when verified (`(verifiedInWorkspaceList && (agentsListOk || !host || host === 'local')) || agentsListOk`). Unverified `folder:` calls where `agents.list` throws (e.g. `selector_not_found`) return `null` instead of logging `OPENED WORKSPACE` or returning a false-positive `{ opened: true }`.
- **`handleOpenSession` whole-class guard**: Passes `{ verifiedInWorkspaceList: true, host }` for `workspace.list` matches and restricts unverified direct `workspace.open` calls to `host === 'local'`, preventing blind `folder:` opens on remote hosts.
- **`handleOpenNeedsYou` split by `kind`**:
  - `kind === 'permission'`: preserves `terminal.focus` -> `handleOpenSession` -> `handleOpenTasksView` (`workspace.openBoard`), since Agent Dashboard displays worker permission prompts.
  - `kind === 'item'` when `host === 'local'`: attempts `orca bot chats open <chatId> --bot <name> --focus --json` first when `chatId && botName` are known; next tries `workspace.list` verified matches (`matchedChat`, `matchedBot`); next tries local unverified `folder:` only if `agentsListOk === true`; otherwise returns `{ opened: false, mode: 'inspector', reason: 'bot_item_inspector' }` without invoking `workspace.openBoard`.
  - `kind === 'item'` when `host !== 'local'`: only opens natively if `matchedChat` or `matchedBot` is listed in `workspace.list` with matching host AND `agents.list` resolves (`agentsListOk === true`); never tries unverified `directChat`/`directBot` and never calls `workspace.openBoard`, returning `{ opened: false, mode: 'inspector', reason: 'remote_bot_item' }` so `/api/open-needs-you` keeps Chrome Wallboard focused while the UI opens the Needs You Inspector.

### 2.3 Rich Needs-You Context (`src/worker.ts` & `scripts/hub-relay.mjs`)
- `scripts/hub-relay.mjs` `/v1/inspect-session` validates optional `itemNumber` (positive integer) and executes `orca bot item show <itemNumber> --json` to extract `needsYouDetail` (`doneMeans`, prompt question, and choice options from `item.question.decisions` or latest unresolved `ask` event `data.ask.questions[0]`).
- `handleInspectSession` collects matching `needsYouItems` from `latestSnapshot.needsYou` (requested `itemNumber` / `chatId` sorted first), enriches the target item via direct CLI (`bot item show <num> [--environment <botHost>] --json`) or Hub Relay `inspectSession`, sets `--environment <botHost>` on `cliHint` for remote Bots (`bot item show` when an item number exists, otherwise `bot chats`), and returns clear actionable guidance.

### 2.4 UI `chatId` Wiring & Needs-You Inspector (`src/panel.html`)
- Propagates `data-chat-id` across `.ny-pill`, `.alert-card`, `.bot-node.needs-you`, `#kpiNeedsChip`, `.bot-inspect`, `jumpToNeedsYou`, and `openSessionInspector`.
- Updates `statusBadgeMeta` to display an amber `NEED YOU` badge whenever `needsYouItems.length > 0`, and renders an **`ACTION REQUIRED · NEEDS YOU`** section above `BOT LATEST CHATS` with item badge (`#N` / `[PERM]`), chat title, relative wait time, full prompt, options (with `RECOMMENDED` tag), and `doneMeans`, wrapped cleanly at both `320px` and `1920px`.

---

## 3. Regression Test Matrix

| Check | Scope | Verification |
| --- | --- | --- |
| `hq.openNeedsYou` remote `kind: 'item'` vs `kind: 'permission'` | `src/worker.test.ts` | Remote `item` returns `{ opened: false, mode: 'inspector' }` without `workspace.openBoard`; remote `permission` still falls back to `workspace.openBoard` (`mode: 'tasks'`). |
| M4 exact failure repro (`selector_not_found` + local `"Home"` trap) | `src/worker.test.ts` | `workspace.list` has local `"Home"` folder, `workspace.open` optimistically returns `{ opened: true }`, `agents.list` rejects `selector_not_found`: `hq.openNeedsYou`, `/api/open-needs-you`, and `hq.openSession` all return `opened: false`. |
| Local `bot chats open --focus` & `hq.inspectSession` rich detail | `src/worker.test.ts` | Local `hq.openNeedsYou` with `chatId` invokes `bot chats open ... --focus --json` -> `mode: 'focused'`; `hq.inspectSession` returns `needsYouItems` (`title`, `question`, `options`, `doneMeans`, `chatTitle`) + `--environment` CLI hint. |
| Hub Relay `/v1/inspect-session` item detail | `scripts/hub-relay.mjs` + `src/worker.test.ts` | Syntax check + unit/relay test for `itemNumber` -> `needsYouDetail`. |
| Headless Chromium CDP UI Inspector verification | `src/worker.test.ts` | Clicking `.bot-node.needs-you`, `.ny-pill`, and Alert Desk `JUMP` when `hq.openNeedsYou` returns `opened: false, mode: 'inspector'` opens `#siOverlay.open`, renders `NEED YOU` badge, options, `chatTitle`, populates `siCurrentCliHint`, and keeps `scrollWidth <= clientWidth` at `320px` and `1920px`. |
