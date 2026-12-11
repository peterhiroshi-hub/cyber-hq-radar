# Cyber HQ Radar v0.7.0 — Multi-Host Rex Telemetry, OSC 7501, RSI Effectiveness Drawer & Silent Fallback

> **Target**: `cyber-hq-radar` `v0.7.0` (branch `PeterHiroshi/feat-v070-rex-telemetry`, base `origin/main` `f2f2b6e`)
> **Manifest Constraint**: Preserve `execution`, `capabilities`, `panels`, `commands`, `events`, `statusBarItems`, `engines`, and `author` 100% identical to `v0.6.10` (`approval: kept`). Add only the `rexIntegration` setting under `contributes.settings` and update `version` + `description`.
> **Layout Constraint**: Zero embedded interactive PTY terminal inside Cyber HQ Radar. Preserve the 3-column Command OS layout (`100vh FIT SCREEN`, `SCROLL 1:1`, MAGI Command OS, Matrix Rain, Flat Squads, Mesh Conduits, strict 1-column Host Pods).
> **Hygiene Constraint**: Zero CJK characters and zero private hostnames, IPs, paths, emails, or tokens in any tracked file.

---

## 1. Verified Rex v1.0.1 CLI / API Surface

Verified against live `rex 1.0.1` (`api: revision 31`) CLI and server API schemas (`rex api describe ...`):

| Capability | Command / Method | Key Verified Fields |
| --- | --- | --- |
| Non-intrusive probe | `rex --autostart=false --timeout 2s whoami --json` | `rex_version`, `api_revision`, `host_id`, `session_count`, `endpoint` |
| Host discovery | `rex --autostart=false --timeout 2s hosts list --json` | `home`, `hosts[].host.{id, label, endpoints[]}` |
| Session listing | `rex --autostart=false --timeout 2s ls --json` | `sessions[].{session_id, label}` |
| Layout / block discovery | `rex --autostart=false --timeout 2s session inspect <sid> --json` | `session_id`, `active_window_id`, `windows[].layers[].blocks[].{block_id, label, creator_name, flavor, host_id}` |
| OSC 7501 Program Status | `rex --autostart=false --timeout 2s block call -b <bid> program_status '{}'` | `records[].{id, state, kind, progress, app, effective_app, title, msg, updated_at, owner}` |
| Session Restore (OSC 7577) | `rex --autostart=false --timeout 2s block call -b <bid> program_resume_records '{}'` | `records[].{program, command, cwd, chosen, trusted, rule, untrusted_reason, reported_at}` (never log `env`/`command` secrets) |
| Working directory (OSC 7) | `rex --autostart=false --timeout 2s block call -b <bid> pwd '{}'` | `pwd` (`file://` URL or plain path), `owner.{name, pid}` |
| Trimmed screen capture | `rex --autostart=false --timeout 2s capture -b <bid> --trim` | Plain-text scrollback/screen trimmed of trailing blank lines |
| Connected GUI clients | `rex --autostart=false --timeout 2s client ls --json` | `clients[].{client_id, info.{kind, platform, name, version}, connection_state}` |
| Focus session/block in Rex.app | `rex --autostart=false -C <clientId> do session.select session_id=<sid>` + `rex --autostart=false -C <clientId> focus <bid>` | Selects target session and/or focuses block in connected GUI `'app'` client |

Additionally, background `rsi-eval` telemetry checks `~/.local/bin/rsi-eval` (`python3 <bin> audit --json`) on a non-blocking 60s stale-while-revalidate TTL cache, extracting `fleet.{bot_count, avg_controllability, avg_efficiency, avg_token_economy, avg_composite, hard_gate_violations_total}` and `telemetry.orchestration_db` (`depth<=2` percentage). When `~/.local/bin/rsi-eval` is absent or returns non-zero, it degrades silently to `null`.

---

## 2. Dual-Mode State Machine (Active Telemetry vs Silent Degradation)

```
readPluginConfig().rexIntegration
  ├── 'off'  ─────────────────────────────────────────────► Mode B (Silent Off)
  └── 'auto' | 'on'
        │
        ▼  Probe local + relay + paired Rex (--autostart=false --timeout 2s)
        ├── rexAvailable === false ───────────────────────► Mode B (Silent Off)
        └── rexAvailable === true  ───────────────────────► Mode A (Rex Active)
```

- **Mode B (`!data.rex || !data.rex.rexAvailable || data.rex.mode === 'off'`)**:
  - `isRexUiActive(data)` returns `false`.
  - `#rexEffBtn` is `display: none` (`offsetWidth === 0`), `#rexDrawerOverlay` remains closed, `0` `.rex-host-pill` badges, `0` `.rex-worker-pill` tags, `0` `"Rex Not Installed"` or error banners, `0` `opsFeed`/`needsYou` noise.
  - `computeMagiConsensus()` and `exportCinemaVideo()` render identically to `v0.6.10`.
  - `handleInspectSession()` executes native `orca terminal read` / hub-relay inspection (`captureSource: 'orca'`).
- **Mode A (`data.rex && data.rex.rexAvailable && data.rex.mode !== 'off'`)**:
  - Surfaces `#rexEffBtn` in `.tac-right` (compact token-savings or node/session pill with amber/crimson alert indicator), opening the on-demand `#rexDrawerOverlay` modal/drawer (`0` main-viewport footprint).
  - Surfaces `.rex-host-pill` inside `.host-status-grp` on Rex-capable Host Pods and compact `[REX]` tags on matched Worker slots.
  - Maps OSC 7501 `blocked` (`question` -> `item`, `permission`/`auth`/null -> `permission`) into `needsYou` (`rex-osc:<host>:<blockId>`), surfaces `error` counts in Host Pods + `Alert Desk` + `opsFeed` deltas, and fills missing worker `progressPct` (`progressSource: 'rex_osc7501'`).
  - Prioritizes `rex capture -b <blockId> --trim` in `handleInspectSession()` (with real byte-savings and wait-avoidance accounting) and enables `OPEN IN REX.APP ↗` (`hq.openRexSession`).

---

## 3. Security & Anti-Injection Validation

1. **Strict Identifier & SSH Target Validation**:
   - Every Rex host label, client ID, session ID, and block ID passed to `rex` CLI or SSH/HTTP relay MUST pass `isValidRexId(raw)`: non-empty string, `1 <= length <= 128`, no leading `-`, matches `^[a-zA-Z0-9][a-zA-Z0-9:._-]{0,127}$`.
   - Every SSH target passed to `ssh` MUST pass `isValidSshTarget(raw)` (`!/^-/.test(raw) && /^[a-zA-Z0-9][a-zA-Z0-9._@-]*$/.test(raw)`), with `--` always inserted immediately before the SSH target in `ssh` argv.
   - `handleInspectSession`, `handleOpenRexSession`, `POST /api/inspect-session`, and `POST /api/open-rex-session` reject invalid `host` values (`host !== 'local' && !isValidRexId(host)`) before invoking any probe or SSH command (returning HTTP `400` on invalid loopback requests).
2. **Subprocess Invocation Safety**:
   - All subprocess invocations (`rex`, `ssh`, `python3`, `open`) use `execFile` with explicit argument arrays (`shell: false` default) and bounded timeouts (`2000ms` CLI timeout / `<= 3000ms` SSH wrapper timeout for Rex probes, `2800ms` for `rsi-eval`, `2500ms` for `open`).
   - Always pass `--autostart=false` and `--timeout 2s` to `rex` so Cyber HQ Radar never spawns a Rex daemon unexpectedly or blocks the sweep loop.
   - GUI client detection (`isRexGuiClient`) strictly matches `info.kind === 'app' && connection_state !== 'lost'` (excluding `'agent'` and `'cli'` clients).
3. **Secret & Bounded Output Hygiene**:
   - Never log or serialize `program_resume_records` `env`, `command`, or `reported_command` arrays (only extract boolean `trusted`, `rule`, `program`, and normalized `cwd`).
   - Cap inspected sessions per host (`<= 8`), terminal blocks per host (`<= 12`), and captured tail lines (`<= 60`, bounded bytes) to keep sweep latency predictable, and attempt `rexProbeRunner.captureBlock` at most once per inspect request.
4. **Loopback & Relay Validation**:
   - Validate `/api/open-rex-session`, `/api/inspect-session`, and `/v1/inspect-session` JSON inputs before invoking any CLI command; escape all HTML strings via `escapeHtml()` in `src/panel.html`.

---

## 4. Scope Ledger

| # | Item | Target | Status |
| --- | --- | --- | --- |
| 1 | Gate 1 architecture & design doc | `docs/design-v070-rex-telemetry.md` | Done |
| 2 | Add `rexIntegration` setting, bump version `0.7.0`, preserve capabilities/contributes | `orca-plugin.json` | Done |
| 3 | Add Rex telemetry, OSC 7501, RSI eval & `hq.openRexSession` protocol types | `src/protocol.ts` | Done |
| 4 | Implement silent multi-host Rex probing, OSC 7501 correlation, wait/token savings, `rsi-eval` TTL cache, `rex capture --trim`, and `hq.openRexSession` | `src/worker.ts` | Done |
| 5 | Add bounded Rex telemetry & `rex capture --trim` support to Zero-SSH Hub Relay | `scripts/hub-relay.mjs` | Done |
| 6 | Add dual-mode UI gate, `#rexEffBtn`, `#rexDrawerOverlay`, Host/Worker/Alert Desk/Inspector Rex UI, and Cinema export parity | `src/panel.html` | Done |
| 7 | Add unit, integration, and dual-state Chrome 146 CDP E2E tests | `src/worker.test.ts` | Done |
| 8 | Document v0.7.0 release highlights & `rexIntegration` setting | `README.md` | Done |
| 9 | Run syntax/type checks, `orca plugin validate`/`check`, full `src/worker.test.ts`, hygiene scan, and commit | All tracked files | Done |
