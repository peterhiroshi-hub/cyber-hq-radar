# Cyber HQ Radar v0.10.0 — Commander Control Loop (`[+ REX TERM]`, `[K]` AI Intent Bar & `WAIT ON YOU` Inline Micro-Decisions)

> **Target**: `cyber-hq-radar` `v0.10.0` (branch `PeterHiroshi/feat-v0100-commander-control-loop`, base `origin/main` @ `36dfb50`, `v0.9.0`)
> **Manifest Constraint**: Keep `orca-plugin.json` `execution`, `capabilities`, `engines`, and ALL keys inside `contributes` (`panels`, `commands`, `statusBarItems`, `settings`, `events`) 100% identical to `v0.9.0` (`approval: kept`, `needsReconsent: false`). Update only `"version": "0.10.0"` and `"description"`.
> **Security Constraint**: Zero shell string interpolation (`sh -c`). Every Rex and Orca CLI invocation uses `execFile` argument arrays with explicit validation (`isValidRexId`, `isValidSshTarget`, `isSafeWorkingDir`, `sanitizeSingleLineInput`, constant-time `crypto.timingSafeEqual` token checks, and `buildSafeSshRexCommand` strict POSIX single-quoting).
> **Silent Fallback Constraint**: When `!isRexUiActive(data)` (Rex absent or `rexIntegration === 'off'`), `[+ TERM]`, `[K] INTENT`, `#cmdIntentOverlay`, and War Room micro-decision controls remain completely hidden (`display: none`, `offsetWidth === 0`) and `[K]` is a strict no-op.
> **Hygiene Constraint**: Clean English only across all repo files, comments, docs, and tests (`0` CJK characters, `0` private hostnames/IPs/paths/usernames).

---

## 1. Three-Layer Commander Control Loop Architecture

`v0.10.0` transforms `REX WAR ROOM` from a read-only situational cockpit into a bounded, fail-closed **Commander Control Loop** across three complementary control planes:

### Layer 1: `[+ TERM]` Native Interactive Shell (`hq.launchRexTerminal`)
- **Surface**: Compact `[+ TERM]` action button (`data-wr-action="launch-term"`) on every online `.wr-host-node` in `#wrHostBay` and every `.wr-block-card` in `#wrBlockBay` (pre-populating `cwd` from `blk.cwd` or worker workspace path), plus an interactive launch action inside the `@host` mode of `[K] INTENT`.
- **Execution (`src/worker.ts`)**:
  1. Validates `host` (`local` or `isValidRexId`), resolves `rexHostLabel` / `sshTarget`, validates optional `cwd` (`isSafeWorkingDir`) and `sessionLabel` (sanitized slug fallback `cmd-<slug>`).
  2. Spawns an interactive Rex session via `execFile` argv:
     `rex [-S <rexHostLabel>] new <label> [-c <cwd>] --interactive --json`
     (or via `buildSafeSshRexCommand` POSIX-single-quoted SSH argv if only `sshTarget` is configured).
  3. Parses `session_id`, `initial_windows[0].window_id`, and `initial_windows[0].block_ids[0]` from Rex `1.0.1` JSON output.
  4. When `attachGui !== false`, checks connected GUI clients (`isRexGuiClient`) on the target host; if remote and no GUI client is attached on the target yet, checks local `client ls --json` and connects local `Rex.app` (`kind === 'app'`) via `['-C', localAppCid, 'do', 'client.host.connect', 'host=' + rexHostLabel]`, then runs `['-C', guiCid, 'do', 'session.select', 'session_id=' + sessionId, ...(windowId ? ['window_id=' + windowId] : [])]`. On macOS (`darwin`), activates `Rex.app` via `open -b com.superlogical.rex` / `open -a Rex`.
  5. Logs `LAUNCHED REX TERM :: ...` and triggers a non-blocking snapshot refresh.

### Layer 2: `[K]` AI-Native Intent Bar (`hq.dispatchCommanderIntent`)
- **Surface**: `#cmdIntentBtn` (`[K] INTENT`) inside `#rexWarRoom`, global `[K]` hotkey (strictly guarded against `<input>`, `<textarea>`, `<select>`, `contenteditable`, modifier keys, open modals, and `!isRexUiActive(snap)`), and `#cmdIntentOverlay` tactical palette:
  - Target selector across `@AUTO COORDINATOR`, active Orca Bots (`bot:<name>`), and online Hosts (`@host:<label>`).
  - **Bot / Auto Mode**: Commander mission textarea + quick AI intent chips -> `[DISPATCH INTENT ↗]`.
  - **Host Mode**: Mode-aware panel offering `[+ LAUNCH REX TERM]` (with optional `cwd`) and 4 bounded read-only probe preset buttons (`HEALTH`, `GPU VRAM`, `DISK & LOAD`, `GIT STATUS`) — never a misleading raw shell input box.
- **Execution (`src/worker.ts`)**:
  - **Rule A — Free-Form Intent -> Orca Bot / Coordinator (`targetType === 'auto' | 'bot'`)**:
    - Sanitizes and bounds `intent` (`1..1200` chars).
    - Resolves target bot strictly against real `latestSnapshot?.bots` (if `botName` is supplied, it must match a known bot; if `'auto'`, selects the control-plane `copilot` bot or single active `copilot` bot — never accepts arbitrary untrusted strings).
    - Executes `orca` CLI via `execFile` argv (zero shell):
      `['orchestration', 'send', ...(botHost !== 'local' && isValidRexId(botHost) ? ['--on', botHost] : []), '--to', 'bot:' + safeBotName, '--type', 'handoff', '--subject', safeSubject, '--body', fullBody, '--json']`
      (including optional selected `input.host` context line in the body).
  - **Rule B — Bounded Host Probe (`targetType === 'host'`)**:
    - Requires `probePreset` in the static `ALLOWED_HOST_PROBES` dictionary (`'health-probe' | 'gpu-vram' | 'disk-df' | 'git-status'`).
    - Rejects missing or non-allowlisted `probePreset` values (`dispatched: false`, HTTP `400`). Never executes free-form `intent` text as a host shell command.
    - Executes `rex [-S <host>] run --label <presetLabel> --keep-open --json -- <staticCmd...>`.

### Layer 3: `WAIT ON YOU` Inline Micro-Decisions (`hq.sendRexDecision`)
- **Surface**: On `oscState === 'blocked'` cards inside `COMMANDER DECISION LOCK`, renders a compact micro-decision strip (`[APPROVE y]`, `[DENY n]`, `[REPLY...]`) using an explicit **2-step safety arm** (`Click once -> CONFIRM SEND?` within a 4-second arm window, then click again to send) so accidental clicks never inject terminal input.
- **Execution (`src/worker.ts`)**:
  - Validates `host` (`local` or `isValidRexId`), `blockId` (`isValidRexId`), and `decision` (`'approve' | 'deny' | 'custom'`).
  - When `latestSnapshot?.hosts` is populated, verifies that `blockId` exists on `host` and currently has `oscState === 'blocked'`; rejects unknown or non-blocked blocks (`sent: false`, HTTP `400`).
  - Maps `'approve' -> 'y'`, `'deny' -> 'n'`, `'custom' -> sanitizeSingleLineInput(text, 240)` (rejects empty custom payloads after sanitization).
  - Sends input safely via `execFile` argv: `['send', '-b', blockId, '--', payload]` followed by `['send-key', '-b', blockId, 'enter']`.

---

## 2. Trust Boundary & `isTrustedLoopbackMutation(req)` Matrix

All mutating HTTP wallboard endpoints (`/api/launch-rex-terminal`, `/api/commander-intent`, `/api/rex-decision`) enforce strict loopback + CSRF + header-token validation via `isTrustedLoopbackMutation(req, activeToken, wallPort)`:

| Check | Requirement | Failure Behavior |
| --- | --- | --- |
| Peer IP (`req.socket.remoteAddress`) | Loopback only (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`) | `403 Forbidden` |
| Auth Token (`X-HQ-Token` header) | Present in `req.headers['x-hq-token']` and matches `activeToken` via `crypto.timingSafeEqual` (query `?token=...` alone is rejected) | `403 Forbidden` |
| `Sec-Fetch-Site` header (if present) | Must be `'same-origin'` or `'none'` (rejects `'cross-site'`, `'same-site'`, etc.) | `403 Forbidden` |
| `Origin` header (if present) | Must match `http://127.0.0.1:${wallPort}` or `http://localhost:${wallPort}` | `403 Forbidden` |
| `/favicon.ico` (`GET`) | Handled before auth check | `204 No Content` |
| Desktop IPC (`orca.plugin.request`) | Native trusted-worker IPC bridge | Executed directly |
| Free-form text on `@host` | Strictly disallowed | `400 Bad Request` (`dispatched: false`) |
| Non-blocked `blockId` decision | Rejected against active snapshot state | `400 Bad Request` (`sent: false`) |

---

## 3. Scope Ledger

| # | Item | Target | Status |
| --- | --- | --- | --- |
| 1 | Gate 1 architecture & security design doc | `docs/design-v0100-commander-control-loop.md` | Done |
| 2 | Add `v0.10.0` Commander Control Loop protocol types & `PluginRequests` contracts | `src/protocol.ts` | Done |
| 3 | Implement safe validators, `buildSafeSshRexCommand`, `RexHostProbeRunner` extensions, `handleLaunchRexTerminal`, `handleDispatchCommanderIntent`, `handleSendRexDecision`, `/favicon.ico` `204`, and `isTrustedLoopbackMutation` HTTP wallboard routes | `src/worker.ts` | Done |
| 4 | Implement `[+ TERM]`, `[K] INTENT` bar & `#cmdIntentOverlay`, 2-step armed `WAIT ON YOU` micro-decisions, wallboard `apiRequest` routes, and silent fallback preservation | `src/panel.html` | Done |
| 5 | Bump manifest version `0.10.0` & description (identical `capabilities`/`execution`/`engines`/`contributes`) + update `README.md` | `orca-plugin.json`, `README.md` | Done |
| 6 | Add unit, injection/security, CSRF/auth, and Chrome 146 CDP E2E tests | `src/worker.test.ts` | Done |
| 7 | Validate manifest, strip-types/JS syntax checks, full test suite, and CJK/private-string hygiene scan; mark ledger `Done` and commit | All tracked files | Done |
