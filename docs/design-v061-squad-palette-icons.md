# Cyber HQ Radar v0.6.1 — Design Addendum & Scope Ledger

> **Target**: `cyber-hq-radar` `v0.6.1` (branch `PeterHiroshi/feat-v061-squad-palette-icons`, base `v0.6.0`)  
> **Manifest Constraint**: Zero new permissions (`approval: kept`). Only `"version": "0.6.0"` -> `"0.6.1"` changes in `orca-plugin.json`.  
> **Hygiene Constraint**: Zero CJK characters and zero private hostnames/repositories/IPs in any tracked file. Zero `window.prompt()` / `window.confirm()` / `window.alert()`.

---

## 1. Visual & UX Upgrades

### 1.1 Crisp Inline SVG Squad & Card Controls
- Replace faint/blurry Unicode glyphs in Squad headers (`▾`, `▸`, `◎`, `✎`, `✕`) with sharp inline `<svg>` icons (`14px` inside `24px × 24px` buttons, `viewBox="0 0 16 16"`, `stroke-width="1.75"`, `stroke-linecap="round"`, `stroke-linejoin="round"`).
- Upgrade the Squad header color trigger to a `24px × 24px` pill/button housing a prominent `16px` glowing swatch dot with a bright outer ring so dark custom colors remain legible.
- Increase Squad header action spacing (`gap: 5px`) while preserving `gridScrollWidth <= gridWidth` at `320px` narrow sidebar width.
- Upgrade Bot and Worker card controls (inspect `i`, eject, and drag grip `⋮⋮`) with crisp `13px`–`14px` inline SVGs and `22px` hit targets while maintaining compact card heights.

### 1.2 Richer 12-Color Tactical Palette + Safe Custom Hex Support
- Expand `HqSquadColor` (`src/protocol.ts`) and `SQUAD_COLORS` (`src/worker.ts`) to 12 distinct tactical cyberpunk colors:
  1. `cyan` (`#22d3ee`)
  2. `sky` (`#38bdf8`)
  3. `cobalt` (`#3b82f6`)
  4. `indigo` (`#818cf8`)
  5. `violet` (`#a78bfa`)
  6. `magenta` (`#e879f9`)
  7. `rose` (`#fb7185`)
  8. `crimson` (`#f87171`)
  9. `orange` (`#fb923c`)
  10. `amber` (`#fbbf24`)
  11. `lime` (`#a3e635`)
  12. `emerald` (`#34d399`)
- Support valid 6-digit `#RRGGBB` custom hex strings in `normalizeLayoutConfig()` (normalized to lowercase `#rrggbb`) while rejecting arbitrary CSS injection strings and invalid color names, defaulting to `'cyan'`.
- Preserve legacy `'slate'` (`#94a3b8` · Steel Slate) from `v0.6.0` in `normalizeSquadColor()`, `normalizeClientSquadColor()`, and `SQUAD_COLOR_MAP` so upgrading from `v0.6.0` never silently flips existing `'slate'` squads to `'cyan'`, while keeping the picker grid focused on the 12 vibrant presets.
- Derive `--sq-accent`, `--sq-bg`, and `--sq-border` CSS custom properties solely from validated palette hexes and parsed RGB channels.
- Update the `+ SQUAD` Builder modal to display all 12 tactical swatches plus a custom `<input type="color">` + hex selector.

### 1.3 Popover Squad Color Picker
- Clicking a Squad's color button opens a custom DOM Color Picker Popover anchored near the trigger and auto-clamped inside the viewport (`320px` sidebar and `1920px` wallboard).
- Displays the 12 tactical swatches in a 4×3 grid with tooltips and active checkmark, plus a compact custom hex / color wheel control (`<input type="color">` + `#RRGGBB` input/apply).
- Selecting a preset swatch or applying a custom hex immediately persists via `saveClientLayout` (`hq.saveLayout` / `/api/layout`), syncing sidebar and SSE wallboard.
- Extends `isInteractionLocked()` so incoming snapshot pushes defer cleanly into `pendingSnapshot` while the color picker popover is open, flushing on close.

### 1.4 Host Card Click-to-Filter Removed (Superseding Addendum)
- Removed `v0.6.0` `selectedHostFilter` and the `HOST: <NAME> ×` scope chip so clicking a Host card never filters or hides other hosts, bots, alerts, or jobs.
- Restored the pre-`v0.6.0` (`v0.5.4`) Spotlight `pinned` toggle on Host card click, keeping all cluster hosts visible at all times (users can filter by host name via `/` search or isolate a Squad via Squad Focus).

### 1.5 Squad Header Visual Distinction Addendum
- `.squad-box-hdr` renders a vibrant accent-tinted gradient banner (`linear-gradient(90deg, var(--sq-bg-strong) 0%, var(--sq-bg) 68%, rgba(12, 20, 36, 0.94) 100%)`) with a `3.5px` left accent bar, `1.5px` solid colored bottom divider, high-contrast title (`#f8fafc`, `letter-spacing: 0.04em`), and a compact `N BOTS` pill (plus `N RUN` when active).
- `.squad-box-body` uses a recessed darker track (`rgba(4, 8, 16, 0.65)`, `padding: 7px 7px 7px 12px`) with a left vertical guide line (`--sq-guide`) so child Bot cards visually nest cleanly under the Squad banner.

### 1.6 R1 Concurrency & Host/Squad Visual Hierarchy Polish
- **Popover `SCAN` Interaction Lock (`P1-1`)**: Global outside-click handler exempts `#scanBtn`, `#sfxToggleBtn`, and `#sfxBtn`, keeping `#sqColorPopover` open and deferring `hq.refresh` results into `pendingSnapshot` until the user picks a swatch or dismisses the popover.
- **Concurrent Cross-Surface Mutation Safety (`P1-2`)**:
  - Client UI rebases all layout mutations on `latestSnapshotForMutation()` (`pendingSnapshot || snap`).
  - `hq.saveLayout` and `POST /api/layout` support targeted `HqLayoutPatchInput` (`kind: 'patchSquad'`) inside `enqueueLayoutMutation`, applying only specified fields (`color`, `name`, `collapsed`) onto the worker's authoritative `savedLayout` so concurrent sidebar renames and wallboard color picks never clobber one another.
- **Distinct Host Regions & Outer Separation**:
  - `.compute-bay` separates Host cards with `gap: 14px` (`12px` in wall mode) over `#040811`.
  - `.host-pod.host-card` uses a `1.5px` host-accent border, `4px` left accent bar, dark elevation shadow (`0 6px 20px rgba(0,0,0,0.45)`), an accent-tinted `.host-header` banner with role chip (`CONTROL` / `GPU NODE` / `QA NODE` / `CONSOLE` / `COMPUTE`) + `1.5px` solid divider, and a recessed `.host-workers` sub-deck (`rgba(4, 8, 16, 0.72)`) with a `2px` left guide rail.
  - `.brain-bay` increases outer Squad spacing (`gap: 10px`, `8px` in wall mode) with `1.5px` outer borders and `4px` left accent bars on `.squad-box` and `.squad-card`.

---

## 2. Scope Ledger

| File | Planned Change | Status |
| --- | --- | --- |
| `docs/design-v061-squad-palette-icons.md` | Gate 1 design addendum & scope ledger | Done |
| `orca-plugin.json` | Bump `"version": "0.6.0"` -> `"0.6.1"` only (zero permission changes) | Done |
| `src/protocol.ts` | Expand `HqSquadColor` to 12 named colors + `` `#${string}` `` custom hex type | Done |
| `src/worker.ts` | Export `SQUAD_COLORS` (12 presets) + `normalizeSquadColor` with `#RRGGBB` validation & injection rejection in `normalizeLayoutConfig` | Done |
| `src/panel.html` | Inline SVG icons for Squad header & Bot/Worker cards, distinct Squad banner header vs recessed indented body, 12-color palette + safe CSS custom properties, Color Picker Popover with viewport clamping & interaction lock, updated `+ SQUAD` builder, removed `selectedHostFilter` | Done |
| `src/worker.test.ts` | Add unit & contract tests for 12-color palette, `#RRGGBB` validation, CSS injection rejection, SVG icons, Squad banner hierarchy, color picker popover & interaction lock, and zero host-card click filtering | Done |
