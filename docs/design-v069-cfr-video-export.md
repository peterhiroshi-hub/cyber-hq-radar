# Cyber HQ Radar v0.6.9 — Zero-Stutter Deterministic CFR MP4 Export

> **Target**: `cyber-hq-radar` `v0.6.9` (branch `PeterHiroshi/feat-v069-cfr-video-export`, base `origin/main` `0ad7d52`)
> **Manifest Constraint**: Zero new permissions (`approval: kept`). In `orca-plugin.json`, `capabilities`, `contributes`, `panels`, `commands`, `statusBarItems`, `settings`, and `events` remain 100% identical to `0ad7d52`; only `"version": "0.6.8"` -> `"0.6.9"` and `"description"` are updated.
> **Hygiene Constraint**: Zero CJK characters and zero private hostnames, IPs, paths, or owner names in any tracked file.

---

## 1. Forensic Root Cause Analysis (Why v0.6.8 Video Stuttered)

Inspection of an 8-second `1080p` export captured in `v0.6.8` identified two independent causes of frame drops and stutter:

1. **Wall-Clock VFR Stalls in `MediaRecorder(captureStream)` (`src/panel.html:7850, 9726-9856`)**:
   - `exportCinemaVideo()` relied exclusively on `MediaRecorder` driven by real-time `requestAnimationFrame`.
   - `MediaRecorder` timestamps encoded samples using live wall-clock frame emission times rather than deterministic frame indices. During hardware H.264 encoder initialization (`recorder.start(250)`), Fragment 1 suffered a **2,199ms single-frame freeze gap at t=0.335s**, dropping ~65 frames (emitting only 175 VFR samples in 8.009s instead of 240 CFR frames).
2. **Background Snapshot / DOM Reflow Contention (`src/panel.html:3620-3622, 9887-9892`)**:
   - `isInteractionLocked()` did not include `isRecording`, and `exportCinemaVideo()`'s `finally` block omitted `flushPendingSnapshot()`.
   - Incoming background `hq.snapshot` events, poll updates, or SSE frames triggered `renderDom(snap)` reflows and `rebuildLayoutCache()` on the UI thread mid-recording.
3. **Live Oscilloscope `globalAlpha` Leak in `drawFrame()` (`src/panel.html`)**:
   - In live `drawFrame()`, the Arrival Shockwave Ripples loop set `ctx.globalAlpha = rp.alpha` (`0.02..0.82`) for each fading ripple and omitted `ctx.globalAlpha = 1;` before calling `drawEvaSynchroOscilloscope(...)`.
   - `drawEvaSynchroOscilloscope()` drew its container fill, border, grid, and `SYNCH // ...` / status labels under that leaked `globalAlpha` until `strokeWave()` overwrote it, causing the oscilloscope HUD above `LIVE FLOWS` to dim and flicker whenever ripples faded.
   - Fixed by restoring `ctx.globalAlpha = 1;` immediately after the ripples loop in `drawFrame()`, and hardening `drawEvaSynchroOscilloscope()`, `drawMagiTriadHud()`, and `drawMechaRadarOverlay()` with `targetCtx.save(); targetCtx.globalAlpha = 1; ... targetCtx.restore();` inside `try/finally`.

---

## 2. Dual-Path Export Pipeline

1. **Snapshot Lock & Deferred Flush (`src/panel.html`)**:
   - `isInteractionLocked()` includes `isRecording`:
     `return Boolean(isRecording || dragState || inlineEditingSquadId || isSquadModalOpen() || isColorPickerOpen());`
   - Any external `applyIncomingSnapshot(next)` during recording queues into `pendingSnapshot` instead of mutating the DOM.
   - `exportCinemaVideo()`'s `finally` sets `isRecording = false` and immediately calls `flushPendingSnapshot()` so deferred fleet updates render cleanly once export finishes.

2. **Primary Path — Deterministic WebCodecs H.264 + Pure-JS Faststart CFR MP4 Muxer (`src/panel.html`)**:
   - Guarded by `typeof VideoEncoder === 'function' && typeof VideoFrame === 'function' && typeof VideoEncoder.isConfigSupported === 'function'`.
   - Zero external scripts or CDNs (100% offline & CSP compliant).
   - Candidate H.264 configurations prioritize `latencyMode: 'realtime'` (no B-frames so `DTS === PTS` monotonically without requiring `ctts`), probing `avc1.640028`, `avc1.4D4028`, `avc1.42E028` (`realtime`), and `avc1.42E028` (baseline fallback without `latencyMode`).
   - Renders `totalFrames = Math.round((durationMs / 1000) * fps)` (`240` frames for `8000ms @ 30fps`) deterministically with fixed `stepCinemaSim(1 / fps)` and `renderCinemaAt((frameIdx * 1000) / fps)`, encoding `VideoFrame(off, { timestamp, duration })` with keyframes every `2 * fps` (`60` frames), explicit `vf.close()` cleanup, queue backpressure (`encodeQueueSize > 8`), and strict monotonic timestamp verification.
   - If WebCodecs is unsupported, fails config probing, emits out-of-order timestamps, or fails encoding/muxing, execution cleanly falls back to hardened `MediaRecorder`.

3. **Hardened Fallback Path — `recordOnceMediaRecorder` (`src/panel.html`)**:
   - Used only when `recordOnceWebCodecs(...)` returns `null` or throws.
   - Waits one `requestAnimationFrame` settle after constructing `MediaRecorder` before timing begins.
   - Calls `recorder.start()` without `250ms` fragment timeslices to avoid encoder flush stalls on initial frames.

---

## 3. Faststart ISO-BMFF CFR MP4 Box Layout

`muxAvcChunksToMp4(chunks, rawAvcDesc, width, height, fps)` emits a standard faststart MP4 (`video/mp4`) with `timescale = 90000`, `sampleDelta = Math.round(90000 / fps)` (`3000` ticks at `30fps`), and `totalDuration = chunks.length * sampleDelta` (`720000` ticks = `8.000s` for `240` frames):

- **`normalizeAvcDecoderConfigRecord(rawDesc, chunks)`**:
  - Uses `rawDesc` directly when it is already an AVCC `AVCDecoderConfigurationRecord` (`rawDesc[0] === 1 && rawDesc.byteLength >= 7`).
  - Otherwise scans `rawDesc` and the first keyframe chunk for Annex-B start codes (`0x000001` / `0x00000001`), extracts SPS (`nalType === 7`) and PPS (`nalType === 8`) NALUs, constructs a valid `avcC` record, and converts Annex-B sample payloads into 4-byte big-endian length-prefixed AVCC chunks.
- **Box Hierarchy**:
  - `ftyp`: major brand `isom`, minor version `512`, compatible brands `['isom', 'iso2', 'avc1', 'mp41']`.
  - `moov` (before `mdat` for faststart):
    - `mvhd`: `timescale = 90000`, `duration = totalDuration`, unity matrix, `nextTrackId = 2`.
    - `trak` (`tkhd` flags `3`, `trackId = 1`, `duration = totalDuration`, `width << 16`, `height << 16`):
      - `mdia` -> `mdhd` (`timescale = 90000`, `duration = totalDuration`, `0x55c4`) + `hdlr` (`'vide'`, `'VideoHandler\0'`) + `minf`:
        - `vmhd` (`flags = 1`)
        - `dinf` -> `dref` -> `url ` (`flags = 1`)
        - `stbl`:
          - `stsd` -> `avc1` (`1920x1080`, `72dpi`, 32-byte pascal compressor name `Cyber HQ Radar OS`, depth `24`, nested `avcC`, nested `colr` `nclx` BT.709 `primaries=1, transfer=1, matrix=1, fullRange=0`).
          - `stts`: 1 entry (`sample_count = chunks.length`, `sample_delta = 3000`) guaranteeing strict `30.000fps` CFR with `0ms` frame-delta variance.
          - `stss`: 1-based sync sample indices where `chunks[i].isKey` is true.
          - `stsc`: 1 entry (`first_chunk = 1`, `samples_per_chunk = chunks.length`, `sample_description_index = 1`).
          - `stsz`: uniform `0`, `sample_count = chunks.length`, exact byte length per sample.
          - `stco`: single chunk offset computed via two-pass `moov` sizing so `stco[0] === ftyp.byteLength + moov.byteLength + 8`.
  - `mdat`: 8-byte header (`8 + totalMdatBytes`, `'mdat'`) followed by contiguous normalized sample buffers.

---

## 4. Scope Ledger

| # | Item | Target | Status |
| --- | --- | --- | --- |
| 1 | Gate 1 architecture doc & scope ledger | `docs/design-v069-cfr-video-export.md` | Done |
| 2 | Lock `isInteractionLocked()` on `isRecording` and call `flushPendingSnapshot()` in `finally` | `src/panel.html` | Done |
| 3 | Implement `normalizeAvcDecoderConfigRecord`, `muxAvcChunksToMp4` (with `isValidAvccSample` framing check), and `recordOnceWebCodecs` + hardened `recordOnceMediaRecorder` fallback | `src/panel.html` | Done |
| 4 | Fix live `drawFrame()` shockwave ripple `globalAlpha` leak into `drawEvaSynchroOscilloscope()` and isolate `globalAlpha` in `drawEvaSynchroOscilloscope()`, `drawMagiTriadHud()`, and `drawMechaRadarOverlay()` | `src/panel.html` | Done |
| 5 | Add `v0.6.9` headless Chromium CDP verification (ISO-BMFF box parser, `<video>` playback, `isRecording` snapshot lock + deferred flush, and live oscilloscope `globalAlpha === 1` ripple regression check) | `src/worker.test.ts` | Done |
| 6 | Bump version to `0.6.9`, update description (preserving capabilities/contributes/permissions), and document release highlights | `orca-plugin.json`, `README.md` | Done |
| 7 | Validate manifest, syntax/type checks, full `src/worker.test.ts` suite, hygiene scan, and clean branch commit | All tracked files | Done |
