#!/usr/bin/env node
/**
 * Cyber HQ Radar — Zero-Config Recursive Hub Telemetry Relay
 *
 * Run on any paired hub machine (macOS or Linux) without sudo or an SSH daemon:
 *   node scripts/hub-relay.mjs --host <tailscale-ip>
 *
 * Features:
 * - Zero-config Tailscale WhoIs auth: automatically trusts requests from devices
 *   signed into the SAME Tailscale account (returns 403 for all other IPs/accounts).
 *   Also accepts Authorization: Bearer <token> (and --require-token to enforce token only).
 * - Zero idle polling: refreshes on-demand with stale-while-revalidate caching.
 * - Recursive multi-level discovery: automatically chains through downstream hubs
 *   running hub-relay on the same port (with visited-set loop guard & maxDepth=4).
 * - Full hub context: exports hub hardware metrics, hub-hosted Orca Bots, hub
 *   worktree ps attribution, and all downstream paired compute nodes.
 */
import { execFile } from 'node:child_process'
import * as crypto from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as http from 'node:http'
import * as os from 'node:os'
import * as path from 'node:path'

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--host' && argv[i + 1]) out.host = argv[++i]
    else if (a === '--port' && argv[i + 1]) out.port = Number(argv[++i])
    else if (a === '--token' && argv[i + 1]) out.token = argv[++i]
    else if (a === '--env-name' && argv[i + 1]) out.envName = argv[++i]
    else if (a === '--require-token') out.requireToken = true
    else if (a === '--allow-any') out.allowAny = true
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const BIND_HOST = args.host || process.env.HQ_RELAY_HOST || '127.0.0.1'
const BIND_PORT = Number(args.port || process.env.HQ_RELAY_PORT || 19768)
const EXPLICIT_TOKEN = (args.token || process.env.HQ_RELAY_TOKEN || '').trim()
const TOKEN = EXPLICIT_TOKEN || crypto.randomBytes(24).toString('hex')
const REQUIRE_TOKEN = Boolean(args.requireToken || process.env.HQ_RELAY_REQUIRE_TOKEN === '1')
const ENV_HINT = args.envName || process.env.HQ_RELAY_ENV_NAME || os.hostname().replace(/\.local$/i, '')

if ((BIND_HOST === '0.0.0.0' || BIND_HOST === '::') && !args.allowAny) {
  console.error('Refusing to bind 0.0.0.0 without --allow-any. Pass your Tailscale or LAN IP via --host.')
  process.exit(1)
}

function isTailscaleIp(ip) {
  const clean = String(ip || '').replace(/^::ffff:/, '')
  const m = clean.match(/^100\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!m) return false
  const second = Number(m[1])
  return second >= 64 && second <= 127
}

function execFileAsync(file, fileArgs, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, fileArgs, options, (err, stdout, stderr) => {
      if (err) reject(err)
      else resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
    })
  })
}

function defaultOrcaBin() {
  return process.env.ORCA_CLI_COMMAND || '/Applications/Orca.app/Contents/Resources/bin/orca'
}

const TAILSCALE_BINS = ['tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale']
let resolvedTailscaleBin = null

async function runTailscaleJson(tsArgs) {
  const candidates = resolvedTailscaleBin ? [resolvedTailscaleBin] : TAILSCALE_BINS
  const tsEnv = { ...process.env, TERM: process.env.TERM || 'dumb' }
  delete tsEnv.XPC_SERVICE_NAME
  for (const bin of candidates) {
    try {
      const { stdout } = await execFileAsync(bin, tsArgs, { timeout: 4000, maxBuffer: 2 * 1024 * 1024, env: tsEnv })
      resolvedTailscaleBin = bin
      return JSON.parse(stdout.trim())
    } catch {}
  }
  return null
}

let selfTailscaleUserId = null
let selfTailscaleResolvedAt = 0
const whoisCache = new Map() // ip -> { allowed: boolean, expiresAt: number }

async function getSelfTailscaleUserId() {
  const now = Date.now()
  if (selfTailscaleUserId && now - selfTailscaleResolvedAt < 300_000) return selfTailscaleUserId
  const st = await runTailscaleJson(['status', '--json'])
  const uid = st?.Self?.UserID
  if (uid) {
    selfTailscaleUserId = String(uid)
    selfTailscaleResolvedAt = now
  }
  return selfTailscaleUserId
}

async function isSameTailscaleUser(remoteIp) {
  if (REQUIRE_TOKEN || !isTailscaleIp(BIND_HOST)) return false
  const ip = String(remoteIp || '').replace(/^::ffff:/, '')
  if (!isTailscaleIp(ip)) return false
  const now = Date.now()
  const cached = whoisCache.get(ip)
  if (cached && cached.expiresAt > now) return cached.allowed

  const [selfUid, whois] = await Promise.all([
    getSelfTailscaleUserId(),
    runTailscaleJson(['whois', '--json', ip])
  ])
  const peerUid = whois?.UserProfile?.ID ? String(whois.UserProfile.ID) : null
  const allowed = Boolean(selfUid && peerUid && selfUid === peerUid)
  whoisCache.set(ip, { allowed, expiresAt: now + (allowed ? 300_000 : 30_000) })
  return allowed
}

async function runOrcaJson(cliArgs, timeoutMs = 15000) {
  try {
    const cleanEnv = { ...process.env }
    delete cleanEnv.ORCA_BOT_TOOLS_TOKEN
    delete cleanEnv.ORCA_AGENT_SESSION_ID
    delete cleanEnv.ORCA_AGENT_SESSION_SPAWN_TOKEN
    const { stdout } = await execFileAsync(defaultOrcaBin(), cliArgs, {
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      env: cleanEnv
    })
    const trimmed = stdout.trim()
    if (!trimmed) return null
    const parsed = JSON.parse(trimmed)
    return parsed && parsed.ok !== false ? (parsed.result ?? parsed) : null
  } catch {
    return null
  }
}

const VALID_REX_OSC_STATES = new Set(['idle', 'working', 'done', 'blocked', 'error'])
const VALID_REX_OSC_KINDS = new Set(['permission', 'question', 'auth'])
let cachedRelayRexBin

function isValidRexId(raw) {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (trimmed.length < 1 || trimmed.length > 128) return false
  if (trimmed.startsWith('-')) return false
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return false
  return /^[a-zA-Z0-9][a-zA-Z0-9:._-]{0,127}$/.test(trimmed)
}

function normalizeRexPwdPath(rawPwd) {
  if (typeof rawPwd !== 'string') return null
  const trimmed = rawPwd.trim()
  if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) return null
  let p = trimmed
  if (/^file:\/\//i.test(p)) {
    try {
      const u = new URL(p)
      p = decodeURIComponent(u.pathname || '')
      if (/^\/[a-zA-Z]:\//.test(p)) p = p.slice(1)
    } catch {
      return null
    }
  }
  p = p.replace(/\\/g, '/')
  if (p.length > 1) p = p.replace(/\/+$/, '')
  return p || null
}

async function resolveRelayRexBin() {
  if (cachedRelayRexBin !== undefined) return cachedRelayRexBin
  const candidates = []
  if (process.env.REX_BIN) candidates.push(process.env.REX_BIN)
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    candidates.push(path.join(dir, 'rex'))
  }
  candidates.push(
    path.join(os.homedir(), '.local', 'bin', 'rex'),
    '/opt/homebrew/bin/rex',
    '/usr/local/bin/rex',
    '/usr/bin/rex'
  )
  for (const c of candidates) {
    try {
      await fs.access(c, fs.constants.X_OK)
      cachedRelayRexBin = c
      return c
    } catch {}
  }
  cachedRelayRexBin = null
  return null
}

async function runRelayRexText(rexArgs, timeoutMs = 2400) {
  const rexBin = await resolveRelayRexBin()
  if (!rexBin) return null
  try {
    const { stdout } = await execFileAsync(
      rexBin,
      ['--autostart=false', '--timeout', '2s', ...rexArgs],
      { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024 }
    )
    return stdout
  } catch {
    return null
  }
}

async function runRelayRexJson(rexArgs, timeoutMs = 2400) {
  const out = await runRelayRexText(rexArgs, timeoutMs)
  if (!out) return null
  const trimmed = out.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    return null
  }
}

function parseRelayOscRecords(raw, ctx) {
  const list = Array.isArray(raw?.records) ? raw.records : []
  const out = []
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    if (typeof item.state !== 'string' || !item.state.trim()) continue
    const st = item.state.trim().toLowerCase()
    const state = VALID_REX_OSC_STATES.has(st) ? st : 'idle'
    const kd = typeof item.kind === 'string' ? item.kind.trim().toLowerCase() : ''
    const kind = VALID_REX_OSC_KINDS.has(kd) ? kd : null
    const prog = typeof item.progress === 'number' && Number.isFinite(item.progress) && item.progress >= 0 && item.progress <= 100
      ? Math.round(item.progress)
      : null
    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 120) : null,
      blockId: ctx.blockId,
      blockLabel: ctx.blockLabel ?? null,
      sessionId: ctx.sessionId,
      sessionLabel: ctx.sessionLabel ?? null,
      state,
      kind,
      progress: prog,
      app: typeof item.effective_app === 'string' && item.effective_app.trim()
        ? item.effective_app.trim()
        : (typeof item.app === 'string' && item.app.trim() ? item.app.trim() : null),
      title: typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 140) : null,
      msg: typeof item.msg === 'string' && item.msg.trim() ? item.msg.trim().slice(0, 220) : null,
      cwd: ctx.cwd ?? null,
      updatedAt: typeof item.updated_at === 'string' && item.updated_at.trim() ? item.updated_at.trim() : null
    })
  }
  return out
}

const REX_ANSI_OSC_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g
const REX_ANSI_8BIT_OSC_RE = /\x9d[^\x07\x9c]*(?:\x07|\x9c)/g
const REX_ANSI_CSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g
const REX_ANSI_8BIT_CSI_RE = /\x9b[0-9;?]*[ -/]*[@-~]/g
const REX_ANSI_STR_RE = /\x1b[PX^_][^\x1b]*(?:\x1b\\|\x07)/g
const REX_ANSI_ESC_RE = /\x1b[@-Z\\-_]/g
const REX_CTRL_CHARS_RE = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g

function stripAnsiEscapes(rawText) {
  if (!rawText) return ''
  return String(rawText)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(REX_ANSI_OSC_RE, '')
    .replace(REX_ANSI_8BIT_OSC_RE, '')
    .replace(REX_ANSI_CSI_RE, '')
    .replace(REX_ANSI_8BIT_CSI_RE, '')
    .replace(REX_ANSI_STR_RE, '')
    .replace(REX_ANSI_ESC_RE, '')
    .replace(REX_CTRL_CHARS_RE, '')
    .replace(/\t/g, '  ')
}

function redactRexSecrets(rawText) {
  if (!rawText) return ''
  return String(rawText)
    .replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/\s:@'"]+:)([^/\s@'"]+)(@)/g, '$1[REDACTED]$3')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [REDACTED]')
    .replace(/\b(?:sk|pk)-(?:proj-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,})\b/g, '[REDACTED]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED]')
    .replace(
      /(^|[^A-Za-z0-9])([A-Za-z0-9_.-]*(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|secret[_-]?access[_-]?key|secret[_-]?key|client[_-]?secret|secret|password|passwd|pwd|token)\s*[:=]\s*['"]?)([^'"\s,;]{6,})(['"]?)/gi,
      '$1$2[REDACTED]$4'
    )
}

function sanitizeRexTailLines(rawText, maxLines = 3) {
  if (typeof rawText !== 'string' || !rawText) return []
  const limit = Math.max(0, Math.floor(maxLines))
  if (limit === 0) return []
  const stripped = stripAnsiEscapes(rawText)
  const rawLines = stripped.split('\n').map((l) => l.replace(/\s+$/, ''))
  while (rawLines.length > 0 && rawLines[rawLines.length - 1].trim() === '') rawLines.pop()
  const nonEmpty = rawLines.filter((l) => l.trim().length > 0)
  if (nonEmpty.length === 0) return []
  return nonEmpty.slice(-limit).map((line) => {
    const clean = redactRexSecrets(line).replace(/\s+$/, '')
    return clean.length > 160 ? `${clean.slice(0, 159)}…` : clean
  })
}

function rexOscStateRank(state) {
  if (state === 'blocked') return 5
  if (state === 'error') return 4
  if (state === 'working') return 3
  if (state === 'done') return 2
  if (state === 'idle') return 1
  return 0
}

function pickPrimaryOscRecord(records) {
  if (!records.length) return null
  return [...records].sort((a, b) => rexOscStateRank(b.state) - rexOscStateRank(a.state))[0] || null
}

async function collectLocalRexTelemetry() {
  const t0 = Date.now()
  const [whoami, lsRaw, clientsRaw] = await Promise.all([
    runRelayRexJson(['whoami', '--json']),
    runRelayRexJson(['ls', '--json']),
    runRelayRexJson(['client', 'ls', '--json'])
  ])
  if (!whoami || typeof whoami !== 'object') return null

  const version = typeof whoami.rex_version === 'string' ? whoami.rex_version : null
  const sessionsList = Array.isArray(lsRaw?.sessions) ? lsRaw.sessions : []
  const sessionCount = sessionsList.length > 0 ? sessionsList.length : (typeof whoami.session_count === 'number' ? whoami.session_count : 0)
  const clientsArr = Array.isArray(clientsRaw?.clients) ? clientsRaw.clients : []
  const hasGuiClient = clientsArr.some((c) => Boolean(c && c.info?.kind === 'app' && c.connection_state !== 'lost'))

  const boundedSessions = sessionsList.slice(0, 8).filter((s) => isValidRexId(s?.session_id))
  const sessions = boundedSessions.map((s) => ({
    sessionId: String(s.session_id),
    label: typeof s.label === 'string' && s.label.trim() ? s.label.trim() : null
  }))
  const sessionViews = await mapConcurrent(boundedSessions, 4, async (sess) => {
    const sid = String(sess.session_id)
    const view = await runRelayRexJson(['session', 'inspect', sid, '--json'])
    return { sid, sLabel: typeof sess.label === 'string' ? sess.label : null, view }
  })

  const collectedBlocks = []
  const seenBlockIds = new Set()
  for (const sv of sessionViews) {
    if (!sv.view || typeof sv.view !== 'object') continue
    const windows = Array.isArray(sv.view.windows)
      ? sv.view.windows
      : (Array.isArray(sv.view.session?.windows) ? sv.view.session.windows : [])
    for (const win of windows) {
      const layers = Array.isArray(win?.layers) ? win.layers : []
      for (const layer of layers) {
        const blkArr = Array.isArray(layer?.blocks) ? layer.blocks : []
        for (const b of blkArr) {
          const bid = typeof b?.block_id === 'string' ? b.block_id : (typeof b?.id === 'string' ? b.id : '')
          if (!isValidRexId(bid) || seenBlockIds.has(bid)) continue
          const creator = typeof b?.creator_name === 'string' ? b.creator_name : ''
          if (creator && !creator.includes('terminal')) continue
          seenBlockIds.add(bid)
          collectedBlocks.push({
            blockId: bid,
            sessionId: sv.sid,
            sessionLabel: sv.sLabel,
            label: typeof b?.label === 'string' && b.label.trim() ? b.label.trim() : bid.slice(0, 12)
          })
          if (collectedBlocks.length >= 12) break
        }
        if (collectedBlocks.length >= 12) break
      }
      if (collectedBlocks.length >= 12) break
    }
    if (collectedBlocks.length >= 12) break
  }

  const blockDetails = await mapConcurrent(collectedBlocks, 4, async (blk) => {
    const [statusRaw, resumeRaw, pwdRaw] = await Promise.all([
      runRelayRexJson(['block', 'call', '-b', blk.blockId, 'program_status', '{}']),
      runRelayRexJson(['block', 'call', '-b', blk.blockId, 'program_resume_records', '{}']),
      runRelayRexJson(['block', 'call', '-b', blk.blockId, 'pwd', '{}'])
    ])
    return { blk, statusRaw, resumeRaw, pwdRaw }
  })

  const oscCounts = { working: 0, blocked: 0, done: 0, error: 0 }
  let restoreTrustedCount = 0
  let restoreTotalCount = 0
  const blocks = []
  const records = []

  for (const { blk, statusRaw, resumeRaw, pwdRaw } of blockDetails) {
    const resRecs = Array.isArray(resumeRaw?.records) ? resumeRaw.records : []
    let chosen = null
    for (const rr of resRecs) {
      if (!rr || typeof rr !== 'object') continue
      restoreTotalCount += 1
      if (rr.trusted === true) restoreTrustedCount += 1
      if (!chosen || rr.chosen === true) chosen = rr
    }
    const restoreTrusted = chosen ? Boolean(chosen.trusted === true) : null
    const restoreRule = restoreTrusted && typeof chosen?.rule === 'string' ? chosen.rule : null
    const pwdPath = normalizeRexPwdPath(pwdRaw?.pwd) || normalizeRexPwdPath(chosen?.cwd)
    const procName = typeof pwdRaw?.owner?.name === 'string' ? pwdRaw.owner.name : null

    const parsedRecs = parseRelayOscRecords(statusRaw, {
      blockId: blk.blockId,
      blockLabel: blk.label,
      sessionId: blk.sessionId,
      sessionLabel: blk.sessionLabel,
      cwd: pwdPath
    })
    records.push(...parsedRecs)
    const primary = pickPrimaryOscRecord(parsedRecs)
    if (primary) {
      if (primary.state === 'working') oscCounts.working += 1
      else if (primary.state === 'blocked') oscCounts.blocked += 1
      else if (primary.state === 'done') oscCounts.done += 1
      else if (primary.state === 'error') oscCounts.error += 1
    }
    blocks.push({
      blockId: blk.blockId,
      sessionId: blk.sessionId,
      sessionLabel: blk.sessionLabel,
      label: blk.label,
      cwd: pwdPath,
      processName: procName,
      oscState: primary?.state ?? null,
      oscKind: primary?.kind ?? null,
      oscProgress: primary?.progress ?? null,
      oscTitle: primary?.title ?? null,
      oscMsg: primary?.msg ?? null,
      oscApp: primary?.app ?? null,
      restoreTrusted,
      restoreRule
    })
  }

  const captureTargets = [...blocks]
    .sort((a, b) => rexOscStateRank(b.oscState) - rexOscStateRank(a.oscState))
    .slice(0, 6)
  await mapConcurrent(captureTargets, 4, async (blk) => {
    const rawCap = await runRelayRexText(['capture', '-b', blk.blockId, '--trim'], 1500).catch(() => null)
    if (typeof rawCap !== 'string' || !rawCap) return
    const tailLines = sanitizeRexTailLines(rawCap, 3)
    if (tailLines.length === 0) return
    blk.tailLines = tailLines
    blk.rawBytes = Buffer.byteLength(rawCap, 'utf8')
    blk.tailBytes = Buffer.byteLength(tailLines.join('\n'), 'utf8')
  })

  const latencyMs = Math.max(1, Date.now() - t0)
  const restorePct = restoreTotalCount > 0 ? Math.round((restoreTrustedCount / restoreTotalCount) * 100) : null
  return {
    available: true,
    version,
    sessionCount,
    blockCount: blocks.length,
    latencyMs,
    restoreTrustedCount,
    restoreTotalCount,
    restorePct,
    oscCounts,
    hasGuiClient,
    sessions,
    blocks,
    records
  }
}

async function collectLocalMetrics() {
  try {
    const plat = os.platform()
    const totalBytes = os.totalmem()
    const totalGb = Number((totalBytes / 1024 ** 3).toFixed(1))
    const load1 = Number((os.loadavg()[0] || 0).toFixed(2))
    const cores = Math.max(1, os.cpus().length)

    if (plat === 'darwin') {
      const [topRes, vmRes, dfRes] = await Promise.all([
        execFileAsync('top', ['-l', '2', '-n', '0', '-s', '0'], { timeout: 3000 }).catch(() => null),
        execFileAsync('vm_stat', [], { timeout: 2000 }).catch(() => null),
        execFileAsync('df', ['-k', '/System/Volumes/Data'], { timeout: 2000 })
          .catch(() => execFileAsync('df', ['-k', '/'], { timeout: 2000 }))
          .catch(() => null)
      ])

      let cpuPct = Math.min(100, Math.round((load1 / cores) * 100))
      if (topRes?.stdout) {
        const matches = [...topRes.stdout.matchAll(/CPU usage:\s*[\d.]+%\s*user,\s*[\d.]+%\s*sys,\s*([\d.]+)%\s*idle/g)]
        const last = matches[matches.length - 1]
        if (last) cpuPct = Math.max(0, Math.min(100, Math.round(100 - Number(last[1]))))
      }

      let ramUsedGb = Number(((totalBytes - os.freemem()) / 1024 ** 3).toFixed(1))
      if (vmRes?.stdout) {
        const psMatch = vmRes.stdout.match(/page size of (\d+) bytes/)
        const pageSize = psMatch ? Number(psMatch[1]) : 16384
        const grab = (lbl) => {
          const m = vmRes.stdout.match(new RegExp(`${lbl}:\\s+(\\d+)\\.`))
          return m ? Number(m[1]) : 0
        }
        const usedBytes =
          (grab('Pages active') + grab('Pages wired down') + grab('Pages occupied by compressor')) * pageSize
        if (usedBytes > 0) ramUsedGb = Number((usedBytes / 1024 ** 3).toFixed(1))
      }
      const ramPct = totalGb > 0 ? Math.min(100, Math.round((ramUsedGb / totalGb) * 100)) : 0

      let diskPct = 0
      let diskFreeGb = 0
      if (dfRes?.stdout) {
        const line = dfRes.stdout.trim().split('\n').pop() || ''
        const cols = line.trim().split(/\s+/)
        const availKb = Number(cols[3] || 0)
        const capStr = cols.find((c) => c.endsWith('%')) || '0%'
        diskPct = Math.min(100, Math.max(0, parseInt(capStr, 10) || 0))
        diskFreeGb = Number((availKb / 1024 ** 2).toFixed(1))
      }
      return { cpuPct, ramPct, ramUsedGb, ramTotalGb: totalGb, diskPct, diskFreeGb, load1, cores, osName: 'macOS', gpu: null }
    }

    const dfRes = await execFileAsync('df', ['-k', '/'], { timeout: 2000 }).catch(() => null)
    const cpuPct = Math.min(100, Math.round((load1 / cores) * 100))
    const ramUsedGb = Number(((totalBytes - os.freemem()) / 1024 ** 3).toFixed(1))
    const ramPct = totalGb > 0 ? Math.min(100, Math.round((ramUsedGb / totalGb) * 100)) : 0
    let diskPct = 0
    let diskFreeGb = 0
    if (dfRes?.stdout) {
      const line = dfRes.stdout.trim().split('\n').pop() || ''
      const cols = line.trim().split(/\s+/)
      const availKb = Number(cols[3] || 0)
      const capStr = cols.find((c) => c.endsWith('%')) || '0%'
      diskPct = Math.min(100, Math.max(0, parseInt(capStr, 10) || 0))
      diskFreeGb = Number((availKb / 1024 ** 2).toFixed(1))
    }
    return { cpuPct, ramPct, ramUsedGb, ramTotalGb: totalGb, diskPct, diskFreeGb, load1, cores, osName: plat, gpu: null }
  } catch {
    return null
  }
}

async function collectRemoteMetrics(sshTarget) {
  if (!sshTarget || /^-/.test(sshTarget) || !/^[a-zA-Z0-9][a-zA-Z0-9._@-]*$/.test(sshTarget)) return null
  const remoteScript = [
    'OS=$(uname -s); echo "OS:$OS";',
    'if [ "$OS" = "Darwin" ]; then',
    '  sysctl -n hw.ncpu; sysctl -n hw.memsize;',
    '  top -l 2 -n 0 -s 0 | awk \'/CPU usage:/{line=$0} END{print line}\';',
    '  vm_stat | awk \'/page size of/{ps=$8} /Pages active:/{a=$3} /Pages wired down:/{w=$4} /Pages occupied by compressor:/{c=$5} END{gsub(/\\./,"",a);gsub(/\\./,"",w);gsub(/\\./,"",c); print ps,a,w,c}\';',
    '  sysctl -n vm.loadavg;',
    '  df -k /System/Volumes/Data 2>/dev/null | tail -n1 || df -k / | tail -n1;',
    'else',
    '  nproc;',
    '  awk \'/^cpu /{u=$2+$4; t=$2+$3+$4+$5+$6+$7+$8; print u,t}\' /proc/stat;',
    '  sleep 0.15;',
    '  awk \'/^cpu /{u=$2+$4; t=$2+$3+$4+$5+$6+$7+$8; print u,t}\' /proc/stat;',
    '  cat /proc/loadavg;',
    '  free -m | awk \'/^Mem:/ {print $2,$3,$7}\';',
    '  df -k / | tail -n1;',
    '  nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw --format=csv,noheader,nounits 2>/dev/null || echo NO_GPU;',
    'fi'
  ].join(' ')

  try {
    const { stdout } = await execFileAsync(
      'ssh',
      [
        '-o', 'BatchMode=yes',
        '-o', 'ConnectTimeout=2',
        '-o', 'ControlMaster=auto',
        '-o', 'ControlPersist=120',
        '-o', 'ControlPath=/tmp/orca-hq-relay-ssh-%C',
        '--',
        sshTarget,
        remoteScript
      ],
      { timeout: 6000 }
    )
    const lines = stdout.trim().split('\n').map((s) => s.trim()).filter(Boolean)
    if (lines.length < 5) return null

    if (lines[0] === 'OS:Darwin') {
      const cores = Math.max(1, parseInt(lines[1] || '1', 10) || 1)
      const totalBytes = Number(lines[2] || 0)
      const ramTotalGb = Number((totalBytes / 1024 ** 3).toFixed(1))
      const cpuMatch = (lines[3] || '').match(/([\d.]+)%\s*idle/)
      const cpuPct = cpuMatch ? Math.max(0, Math.min(100, Math.round(100 - Number(cpuMatch[1])))) : 0
      const [ps, a, w, c] = (lines[4] || '').split(/\s+/).map(Number)
      const usedBytes = (ps || 16384) * ((a || 0) + (w || 0) + (c || 0))
      const ramUsedGb = Number((usedBytes / 1024 ** 3).toFixed(1))
      const ramPct = ramTotalGb > 0 ? Math.min(100, Math.round((ramUsedGb / ramTotalGb) * 100)) : 0
      const loadMatch = (lines[5] || '').match(/([\d.]+)/)
      const load1 = Number((Number(loadMatch?.[1] || 0)).toFixed(2))
      const dfCols = (lines[6] || '').split(/\s+/)
      const availKb = Number(dfCols[3] || 0)
      const capStr = dfCols.find((col) => col.endsWith('%')) || '0%'
      const diskPct = Math.min(100, Math.max(0, parseInt(capStr, 10) || 0))
      const diskFreeGb = Number((availKb / 1024 ** 2).toFixed(1))
      return { cpuPct, ramPct, ramUsedGb, ramTotalGb, diskPct, diskFreeGb, load1, cores, osName: 'macOS', gpu: null }
    }

    const cores = Math.max(1, parseInt(lines[1] || '1', 10) || 1)
    const [u1, t1] = (lines[2] || '').split(/\s+/).map(Number)
    const [u2, t2] = (lines[3] || '').split(/\s+/).map(Number)
    const dt = t2 - t1
    const cpuPct = dt > 0 ? Math.max(0, Math.min(100, Math.round(((u2 - u1) / dt) * 100))) : 0
    const load1 = Number((Number((lines[4] || '').split(/\s+/)[0]) || 0).toFixed(2))
    const [memTotalMb, , memAvailMb] = (lines[5] || '').split(/\s+/).map(Number)
    const ramTotalGb = Number(((memTotalMb || 0) / 1024).toFixed(1))
    const ramUsedGb = Number((((memTotalMb || 0) - (memAvailMb || 0)) / 1024).toFixed(1))
    const ramPct = memTotalMb > 0 ? Math.min(100, Math.round(((memTotalMb - memAvailMb) / memTotalMb) * 100)) : 0
    const dfCols = (lines[6] || '').split(/\s+/)
    const availKb = Number(dfCols[3] || 0)
    const capStr = dfCols.find((col) => col.endsWith('%')) || '0%'
    const diskPct = Math.min(100, Math.max(0, parseInt(capStr, 10) || 0))
    const diskFreeGb = Number((availKb / 1024 ** 2).toFixed(1))

    let gpu = null
    const gpuLine = lines[7] || 'NO_GPU'
    if (gpuLine && gpuLine !== 'NO_GPU') {
      const parts = gpuLine.split(',').map((s) => s.trim())
      if (parts.length >= 6) {
        gpu = {
          name: parts[0].replace(/^NVIDIA GeForce\s+/i, ''),
          utilPct: Math.round(Number(parts[1]) || 0),
          vramUsedMiB: Math.round(Number(parts[2]) || 0),
          vramTotalMiB: Math.round(Number(parts[3]) || 0),
          tempC: Math.round(Number(parts[4]) || 0),
          powerW: Number((Number(parts[5]) || 0).toFixed(1))
        }
      }
    }
    return { cpuPct, ramPct, ramUsedGb, ramTotalGb, diskPct, diskFreeGb, load1, cores, osName: 'Linux', gpu }
  } catch {
    return null
  }
}

function extractEndpointHost(ep) {
  if (!ep) return null
  const m = String(ep).match(/^[a-z]+:\/\/([^:/]+)/i)
  return m ? m[1] : null
}

function fetchChildRelay(epHost, depth, visitedSet) {
  return new Promise((resolve) => {
    if (!epHost || depth > 4) { resolve(null); return }
    const visited = [...visitedSet].join(',')
    const url = `http://${epHost}:${BIND_PORT}/v1/relay-snapshot?depth=${depth}&visited=${encodeURIComponent(visited)}`
    let settled = false
    const done = (v) => { if (!settled) { settled = true; resolve(v) } }
    try {
      const req = http.request(url, { method: 'GET', timeout: 2500 }, (res) => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) { done(null); return }
        let raw = ''
        res.on('data', (ch) => { raw += String(ch); if (raw.length > 8 * 1024 * 1024) done(null) })
        res.on('end', () => { try { done(JSON.parse(raw)) } catch { done(null) } })
      })
      req.on('error', () => done(null))
      req.on('timeout', () => { try { req.destroy() } catch {} done(null) })
      req.end()
    } catch {
      done(null)
    }
  })
}

let cachedSnapshot = null
let cachedAt = 0
let inflight = null
let lastKnownEnvs = []
let lastKnownBots = []
let lastKnownWorktrees = []
let lastKnownDispatches = []
const lastKnownNeedsYouByBot = new Map()

function normalizePromptText(raw, maxLen = 110) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!s) return null
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s
}

function extractQuestionPrompt(q) {
  if (!q || typeof q !== 'object') return null
  const firstDecision = Array.isArray(q.decisions) && q.decisions.length > 0 ? q.decisions[0] : null
  if (firstDecision && typeof firstDecision.question === 'string' && firstDecision.question.trim()) {
    return normalizePromptText(firstDecision.question, 110)
  }
  if (typeof q.gist === 'string' && q.gist.trim()) {
    return normalizePromptText(q.gist, 110)
  }
  if (typeof q.text === 'string' && q.text.trim()) {
    const firstLine = q.text.split(/\r?\n/).map((line) => line.trim()).find(Boolean)
    if (firstLine) return normalizePromptText(firstLine, 110)
  }
  return null
}

function mapRawNeedsYou(botName, items, botId = null) {
  if (!Array.isArray(items) || items.length === 0) return []
  const now = Date.now()
  const out = []
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (!it || typeof it !== 'object') continue
    const st = typeof it.status === 'string' ? it.status.trim().toLowerCase() : ''
    if (st && st !== 'needs_you' && st !== 'needs-you') continue
    if (typeof it.snoozedUntil === 'number' && it.snoozedUntil > now) continue
    const decisions = Array.isArray(it.question?.decisions) ? it.question.decisions : []
    const replyCount = decisions.reduce(
      (acc, d) => acc + (Array.isArray(d?.replies) ? d.replies.length : 0),
      0
    )
    const ownerName = typeof it.owner?.name === 'string' && it.owner.name.trim() ? it.owner.name.trim() : botName
    const title = normalizePromptText(it.title, 110) || 'Needs your decision'
    const question = extractQuestionPrompt(it.question)
    const updatedAt =
      typeof it.updatedAt === 'number'
        ? it.updatedAt
        : (typeof it.lastActivityAt === 'number' ? it.lastActivityAt : null)
    out.push({
      id: String(it.uid || it.id || (typeof it.number === 'number' ? `item-${it.number}` : `${ownerName}-${i}`)),
      number: typeof it.number === 'number' ? it.number : null,
      bot: ownerName,
      botId: typeof it.owner?.botId === 'string' && it.owner.botId.trim() ? it.owner.botId.trim() : (botId || null),
      title,
      question,
      replyCount,
      chatId: it.chat?.id ? String(it.chat.id) : null,
      chatTitle: it.chat?.title ? String(it.chat.title) : null,
      snoozedUntil: typeof it.snoozedUntil === 'number' ? it.snoozedUntil : null,
      updatedAt
    })
  }
  return out
}

async function mapConcurrent(items, limit, fn) {
  const results = new Array(items.length)
  let nextIdx = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIdx < items.length) {
      const cur = nextIdx++
      results[cur] = await fn(items[cur], cur)
    }
  })
  await Promise.all(workers)
  return results
}

function refreshRelaySnapshot(depth = 0, visited = new Set()) {
  if (depth === 0 && inflight) return inflight

  const run = (async () => {
    const selfId = ENV_HINT.toLowerCase()
    const nextVisited = new Set([...visited, selfId, BIND_HOST.toLowerCase()])

    const [hubMetrics, envsRes, botsRes, localPsRes, hubRex] = await Promise.all([
      collectLocalMetrics(),
      runOrcaJson(['environment', 'list', '--json'], 15000),
      runOrcaJson(['bot', 'list', '--json'], 15000),
      runOrcaJson(['worktree', 'ps', '--since', '7d', '--json'], 15000),
      collectLocalRexTelemetry()
    ])
    const fetchedEnvs = Array.isArray(envsRes?.environments) ? envsRes.environments : []
    if (fetchedEnvs.length > 0) lastKnownEnvs = fetchedEnvs
    const rawEnvs = fetchedEnvs.length > 0 ? fetchedEnvs : lastKnownEnvs

    const fetchedBots = Array.isArray(botsRes?.bots) ? botsRes.bots : []
    if (fetchedBots.length > 0) lastKnownBots = fetchedBots
    const hubBots = fetchedBots.length > 0 ? fetchedBots : lastKnownBots

    const fetchedWorktrees = Array.isArray(localPsRes?.worktrees) ? localPsRes.worktrees : []
    if (fetchedWorktrees.length > 0) lastKnownWorktrees = fetchedWorktrees
    const hubWorktrees = fetchedWorktrees.length > 0 ? fetchedWorktrees : lastKnownWorktrees

    // Collect authoritative per-Bot dispatch records and active needs_you items with bounded concurrency
    const fetchedDispatches = []
    const hubNeedsYou = []
    const perBotResults = await mapConcurrent(hubBots, 3, async (b) => {
      if (!b?.name) return { dispatches: [], needsYou: [] }
      const [wl, nyRes] = await Promise.all([
        runOrcaJson(['bot', 'work', 'list', '--bot', b.name, '--json'], 10000),
        runOrcaJson(['bot', 'item', 'list', '--bot', b.name, '--status', 'needs-you', '--json'], 8000)
      ])
      const items = Array.isArray(wl?.items) ? wl.items : []
      const dispatches = items.slice(0, 20).map((it) => ({
        bot: b.name,
        dispatchId: it.dispatchId || null,
        workspace: it.workspace || null,
        server: it.server || null,
        title: it.title || null,
        comment: typeof it.comment === 'string' ? it.comment : null,
        state: it.state || null,
        startedAt: typeof it.startedAt === 'number' ? it.startedAt : null
      }))
      // Critical cache safety: clear cached needs_you immediately when CLI succeeds with items: []
      let needsYou = []
      if (nyRes !== null && Array.isArray(nyRes.items)) {
        needsYou = mapRawNeedsYou(b.name, nyRes.items, b.id || null)
        lastKnownNeedsYouByBot.set(b.name, needsYou)
      } else {
        const now = Date.now()
        const prev = lastKnownNeedsYouByBot.get(b.name) || []
        needsYou = prev.filter((x) => !(typeof x.snoozedUntil === 'number' && x.snoozedUntil > now))
      }
      return { dispatches, needsYou }
    })
    for (const row of perBotResults) {
      fetchedDispatches.push(...row.dispatches)
      hubNeedsYou.push(...row.needsYou)
    }
    if (fetchedDispatches.length > 0) lastKnownDispatches = fetchedDispatches
    const hubDispatches = fetchedDispatches.length > 0 ? fetchedDispatches : lastKnownDispatches

    const directChildren = await Promise.all(
      rawEnvs.map(async (env) => {
        const envName = env.name || env.id || 'remote'
        const epHost = extractEndpointHost(env.endpoints?.[0]?.endpoint)
        if (nextVisited.has(envName.toLowerCase()) || (epHost && nextVisited.has(epHost.toLowerCase()))) {
          return { child: null, nested: [] }
        }
        nextVisited.add(envName.toLowerCase())
        if (epHost) nextVisited.add(epHost.toLowerCase())

        // Probe if this child is itself a downstream hub running hub-relay (recursive multi-level mesh)
        const childRelay = depth < 4 && epHost ? await fetchChildRelay(epHost, depth + 1, nextVisited) : null
        const [workersRes, psRes, sshMetrics] = await Promise.all([
          runOrcaJson(['orchestration', 'worker-list', '--environment', envName, '--json'], 10000),
          runOrcaJson(['worktree', 'ps', '--environment', envName, '--since', '24h', '--json'], 10000),
          childRelay?.host?.metrics
            ? Promise.resolve(null)
            : collectRemoteMetrics(envName).then((m) => m || (epHost && epHost !== envName ? collectRemoteMetrics(epHost) : null))
        ])

        const workers = Array.isArray(workersRes?.workers) ? workersRes.workers : []
        const remotePs = [
          ...(Array.isArray(psRes?.worktrees) ? psRes.worktrees : []),
          ...(Array.isArray(childRelay?.host?.worktrees) ? childRelay.host.worktrees : [])
        ]
        const metrics = childRelay?.host?.metrics ?? sshMetrics ?? null
        const childBots = Array.isArray(childRelay?.host?.bots) ? childRelay.host.bots : []
        const childDispatches = Array.isArray(childRelay?.host?.dispatches) ? childRelay.host.dispatches : []
        const childNeedsYou = Array.isArray(childRelay?.host?.needsYou) ? childRelay.host.needsYou : []
        const nested = Array.isArray(childRelay?.children)
          ? childRelay.children.map((nc) => ({
              ...nc,
              dispatches: Array.isArray(nc.dispatches) ? nc.dispatches : [],
              needsYou: Array.isArray(nc.needsYou) ? nc.needsYou : [],
              viaChain: nc.viaChain ? `${envName} -> ${nc.viaChain}` : envName
            }))
          : []

        return {
          child: {
            env,
            envName,
            ok: workersRes !== null || psRes !== null || metrics !== null || childRelay !== null,
            workers,
            remotePs,
            bots: childBots,
            dispatches: childDispatches,
            needsYou: childNeedsYou,
            metrics,
            rex: childRelay?.host?.rex ?? null
          },
          nested
        }
      })
    )

    const children = []
    const seenChild = new Set()
    for (const item of directChildren) {
      if (item.child && !seenChild.has(item.child.envName.toLowerCase())) {
        seenChild.add(item.child.envName.toLowerCase())
        children.push(item.child)
      }
      for (const nc of item.nested) {
        const key = String(nc.envName || '').toLowerCase()
        if (key && !seenChild.has(key)) {
          seenChild.add(key)
          children.push(nc)
        }
      }
    }

    const out = {
      ok: true,
      generatedAt: Date.now(),
      host: {
        hostname: os.hostname().replace(/\.local$/i, ''),
        metrics: hubMetrics,
        bots: hubBots,
        worktrees: hubWorktrees,
        dispatches: hubDispatches,
        needsYou: hubNeedsYou,
        rex: hubRex
      },
      children
    }
    if (depth === 0) {
      cachedSnapshot = out
      cachedAt = Date.now()
    }
    return out
  })()

  if (depth === 0) {
    inflight = run
    run.finally(() => { inflight = null })
  }
  return run
}

async function buildRelaySnapshot(depth = 0, visited = new Set()) {
  if (depth > 0) return refreshRelaySnapshot(depth, visited)
  const now = Date.now()
  if (cachedSnapshot) {
    if (now - cachedAt >= 8000) void refreshRelaySnapshot(0)
    return cachedSnapshot
  }
  return refreshRelaySnapshot(0)
}

function hasValidBearer(req) {
  const hdr = String(req.headers.authorization || '')
  const match = hdr.match(/^Bearer\s+(.+)$/i)
  if (!match) return false
  const given = Buffer.from(match[1].trim(), 'utf8')
  const expected = Buffer.from(TOKEN, 'utf8')
  if (given.length !== expected.length) return false
  return crypto.timingSafeEqual(given, expected)
}

async function isAuthorized(req) {
  if (hasValidBearer(req)) return true
  if (await isSameTailscaleUser(req.socket?.remoteAddress)) return true
  return false
}

function truncateText(raw, maxLen) {
  if (raw === null || raw === undefined) return null
  const s = String(raw).trim()
  if (!s) return null
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s
}

function mapWorkerShowDetail(raw) {
  if (!raw || typeof raw !== 'object') return null
  const w = raw.worker && typeof raw.worker === 'object'
    ? raw.worker
    : (raw.dispatch && typeof raw.dispatch === 'object' ? raw.dispatch : raw)
  if (!w || typeof w !== 'object') return null
  const hasAny =
    w.dispatchId || w.taskId || w.runId || w.state || w.stage || w.liveness || w.terminal || w.workspace
  if (!hasAny) return null
  const termHandle = typeof w.terminal === 'string'
    ? w.terminal
    : (w.terminal && typeof w.terminal.handle === 'string' ? w.terminal.handle : null)
  const termState = typeof w.terminalState === 'string'
    ? w.terminalState
    : (w.terminal && typeof w.terminal.state === 'string'
        ? w.terminal.state
        : (w.terminal && typeof w.terminal.status === 'string' ? w.terminal.status : null))
  const waiting = typeof w.waitingOnHuman === 'string'
    ? w.waitingOnHuman
    : (typeof w.observation?.agentWait === 'string'
        ? w.observation.agentWait
        : (typeof w.observation?.agentWait?.summary === 'string'
            ? w.observation.agentWait.summary
            : (typeof w.observation?.agentWait?.kind === 'string' ? w.observation.agentWait.kind : null)))
  const coordinated = typeof w.coordinatedFrom === 'string'
    ? w.coordinatedFrom
    : (typeof w.coordinatedFrom?.label === 'string'
        ? w.coordinatedFrom.label
        : (typeof w.coordinatedFrom?.address === 'string' ? w.coordinatedFrom.address : null))
  return {
    dispatchId: w.dispatchId ? String(w.dispatchId) : null,
    taskId: w.taskId ? String(w.taskId) : null,
    runId: w.runId ? String(w.runId) : null,
    state: w.state ? String(w.state) : null,
    stage: w.stage ? String(w.stage) : null,
    liveness: w.liveness ? String(w.liveness) : null,
    terminal: termHandle,
    terminalState: termState,
    workspace: w.workspace ? String(w.workspace) : null,
    waitingOnHuman: waiting,
    coordinatedFrom: coordinated
  }
}

function mapBotChatsPreview(raw) {
  const list = Array.isArray(raw?.chats) ? raw.chats : (Array.isArray(raw) ? raw : [])
  return list
    .filter((c) => c && typeof c === 'object' && !c.closed)
    .sort((a, b) => (Number(b.lastActivityAt) || 0) - (Number(a.lastActivityAt) || 0))
    .slice(0, 3)
    .map((c, idx) => {
      const askedRaw = typeof c.lastAsked === 'string' ? c.lastAsked : (typeof c.lastAsked?.text === 'string' ? c.lastAsked.text : null)
      const saidRaw = typeof c.lastSaid === 'string' ? c.lastSaid : (typeof c.lastSaid?.text === 'string' ? c.lastSaid.text : null)
      const item = {
        id: String(c.id || `chat-${idx}`),
        title: truncateText(c.title || c.id || 'Chat', 140) || 'Chat',
        lastActivityAt: typeof c.lastActivityAt === 'number' ? c.lastActivityAt : null,
        lastAsked: truncateText(askedRaw, 360),
        lastSaid: truncateText(saidRaw, 420)
      }
      if (typeof c.home === 'boolean') item.home = c.home
      return item
    })
}

function extractNeedsYouDetailFromItemShow(rawShow, fallbackHost, fallbackBotName) {
  if (!rawShow || typeof rawShow !== 'object') return null
  const item = rawShow.item && typeof rawShow.item === 'object' ? rawShow.item : rawShow
  const hasIdentity =
    typeof item.number === 'number' ||
    typeof item.title === 'string' ||
    typeof item.uid === 'string' ||
    typeof item.id === 'string'
  if (!hasIdentity) return null

  const events = Array.isArray(rawShow.events) ? rawShow.events : []
  const options = []
  let questionText = null

  const rawQ = item.question
  let targetEventId = null
  if (typeof rawQ === 'string' && rawQ.trim()) {
    questionText = truncateText(rawQ, 900)
  } else if (rawQ && typeof rawQ === 'object') {
    if (typeof rawQ.eventId === 'string' && rawQ.eventId) targetEventId = rawQ.eventId
    const decisions = Array.isArray(rawQ.decisions) ? rawQ.decisions : []
    const firstDec = decisions[0] && typeof decisions[0] === 'object' ? decisions[0] : null
    if (firstDec) {
      if (typeof firstDec.question === 'string' && firstDec.question.trim()) {
        questionText = truncateText(firstDec.question, 900)
      }
      const replies = Array.isArray(firstDec.replies) ? firstDec.replies : []
      for (const rep of replies) {
        if (!rep || typeof rep !== 'object') continue
        const label = typeof rep.label === 'string' ? rep.label.trim() : ''
        if (!label) continue
        const detail = typeof rep.detail === 'string' && rep.detail.trim()
          ? truncateText(rep.detail, 260)
          : (typeof rep.description === 'string' && rep.description.trim() ? truncateText(rep.description, 260) : null)
        options.push({
          label,
          ...(detail ? { detail } : {}),
          ...(rep.recommended === true ? { recommended: true } : {})
        })
      }
    }
    if (!questionText) {
      if (typeof rawQ.text === 'string' && rawQ.text.trim()) {
        questionText = truncateText(rawQ.text, 900)
      } else if (typeof rawQ.gist === 'string' && rawQ.gist.trim()) {
        questionText = truncateText(rawQ.gist, 900)
      }
    }
  }

  let matchedAsk = null
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i]
    if (!ev || typeof ev !== 'object') continue
    const ask = ev.data?.ask && typeof ev.data.ask === 'object' ? ev.data.ask : null
    if (!ask) continue
    if (targetEventId && ev.id === targetEventId) {
      matchedAsk = ask
      break
    }
    if (!matchedAsk) matchedAsk = ask
  }

  if (matchedAsk) {
    const askQs = Array.isArray(matchedAsk.questions) ? matchedAsk.questions : []
    const firstAskQ = askQs[0] && typeof askQs[0] === 'object' ? askQs[0] : null
    if (!questionText) {
      if (typeof firstAskQ?.question === 'string' && firstAskQ.question.trim()) {
        questionText = truncateText(firstAskQ.question, 900)
      } else if (typeof matchedAsk.question === 'string' && matchedAsk.question.trim()) {
        questionText = truncateText(matchedAsk.question, 900)
      } else if (typeof matchedAsk.text === 'string' && matchedAsk.text.trim()) {
        questionText = truncateText(matchedAsk.text, 900)
      }
    }
    const rawAskOpts = Array.isArray(firstAskQ?.options)
      ? firstAskQ.options
      : (Array.isArray(firstAskQ?.replies) ? firstAskQ.replies : [])
    if (options.length === 0) {
      for (const opt of rawAskOpts) {
        if (!opt || typeof opt !== 'object') continue
        const label = typeof opt.label === 'string'
          ? opt.label.trim()
          : (typeof opt.title === 'string' ? opt.title.trim() : '')
        if (!label) continue
        const detail = typeof opt.description === 'string' && opt.description.trim()
          ? truncateText(opt.description, 260)
          : (typeof opt.detail === 'string' && opt.detail.trim() ? truncateText(opt.detail, 260) : null)
        options.push({
          label,
          ...(detail ? { detail } : {}),
          ...(opt.recommended === true ? { recommended: true } : {})
        })
      }
    } else if (rawAskOpts.length > 0) {
      for (const existing of options) {
        if (existing.detail) continue
        const matchOpt = rawAskOpts.find((opt) => {
          if (!opt || typeof opt !== 'object') return false
          const lbl = typeof opt.label === 'string' ? opt.label.trim() : (typeof opt.title === 'string' ? opt.title.trim() : '')
          return lbl.toLowerCase() === existing.label.toLowerCase()
        })
        if (matchOpt) {
          const det = typeof matchOpt.description === 'string' && matchOpt.description.trim()
            ? truncateText(matchOpt.description, 260)
            : (typeof matchOpt.detail === 'string' && matchOpt.detail.trim() ? truncateText(matchOpt.detail, 260) : null)
          if (det) existing.detail = det
        }
      }
    }
  }

  const bot =
    (typeof item.bot === 'string' && item.bot.trim())
      ? item.bot.trim()
      : (typeof item.owner?.name === 'string' && item.owner.name.trim())
        ? item.owner.name.trim()
        : (fallbackBotName || 'Bot')
  const num = typeof item.number === 'number' ? item.number : null
  const id = String(item.uid || item.id || (num !== null ? `item-${num}` : `${bot}-item`))
  const title = truncateText(item.title, 180) || 'Needs your decision'
  const doneMeans = typeof item.doneMeans === 'string' && item.doneMeans.trim() ? truncateText(item.doneMeans, 420) : null
  const chatId =
    (typeof item.chatId === 'string' && item.chatId) ||
    (typeof item.chat?.id === 'string' && item.chat.id) ||
    null
  const chatTitle =
    (typeof item.chatTitle === 'string' && item.chatTitle) ||
    (typeof item.chat?.title === 'string' && item.chat.title) ||
    null
  const updatedAt =
    typeof item.updatedAt === 'number'
      ? item.updatedAt
      : (typeof item.lastActivityAt === 'number' ? item.lastActivityAt : null)
  const replyCount = options.length > 0 ? options.length : (typeof item.replyCount === 'number' ? item.replyCount : 0)

  return {
    id,
    kind: 'item',
    number: num,
    bot,
    host: fallbackHost || 'local',
    title,
    question: questionText,
    ...(doneMeans ? { doneMeans } : {}),
    chatId,
    chatTitle,
    replyCount,
    ...(options.length > 0 ? { options } : {}),
    updatedAt
  }
}

function extractTerminalTail(termRes) {
  const terminalStatus = typeof termRes?.terminal?.status === 'string' ? termRes.terminal.status : null
  const rawTail = Array.isArray(termRes?.terminal?.tail)
    ? termRes.terminal.tail
    : (typeof termRes?.terminal?.tail === 'string' ? termRes.terminal.tail.split(/\r?\n/) : [])
  const nonEmpty = rawTail
    .map((line) => String(line ?? ''))
    .filter((line) => line.trim().length > 0)
    .slice(-40)
  const MAX_BYTES = 8 * 1024
  const kept = []
  let bytes = 0
  for (let i = nonEmpty.length - 1; i >= 0; i--) {
    let line = nonEmpty[i]
    let lineBytes = Buffer.byteLength(line, 'utf8') + 1
    if (bytes + lineBytes > MAX_BYTES) {
      if (kept.length === 0) {
        line = line.slice(-Math.min(line.length, 1024))
        kept.push(line)
      }
      break
    }
    kept.push(line)
    bytes += lineBytes
  }
  kept.reverse()
  return { terminalStatus, terminalTail: kept }
}

function resolveCachedWorktreeExists(host, isSelfHost, workspaceId, workspacePath, workerWorkspace) {
  if (!cachedSnapshot) return null
  const targets = [workspaceId, workerWorkspace].filter((v) => typeof v === 'string' && v.length > 0)
  const pathTarget = typeof workspacePath === 'string' && workspacePath.length > 0 ? workspacePath : null
  if (targets.length === 0 && !pathTarget) return null
  const matchesList = (list) => {
    if (!Array.isArray(list)) return false
    return list.some((w) => {
      if (!w || typeof w !== 'object') return false
      if (w.worktreeId && targets.includes(w.worktreeId)) return true
      if (pathTarget && w.path && w.path === pathTarget) return true
      return false
    })
  }
  if (isSelfHost) {
    return matchesList(cachedSnapshot.host?.worktrees) ? true : null
  }
  const child = Array.isArray(cachedSnapshot.children)
    ? cachedSnapshot.children.find((c) => String(c?.envName || c?.env?.name || '').toLowerCase() === host.toLowerCase())
    : null
  if (child && matchesList(child.remotePs)) return true
  if (matchesList(cachedSnapshot.host?.worktrees)) return true
  return null
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += String(chunk)
      if (raw.length > 256 * 1024) reject(new Error('Body too large'))
    })
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}) }
      catch (e) { reject(e) }
    })
  })
}

const server = http.createServer((req, res) => {
  void isAuthorized(req).then((ok) => {
    if (!ok) {
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end('{"ok":false,"error":"forbidden"}')
      return
    }

    const reqUrl = req.url || '/'
    const qIdx = reqUrl.indexOf('?')
    const pathname = qIdx >= 0 ? reqUrl.slice(0, qIdx) : reqUrl
    const params = new URLSearchParams(qIdx >= 0 ? reqUrl.slice(qIdx + 1) : '')

    if (pathname === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify({ ok: true, hostname: os.hostname(), platform: os.platform(), tailscaleAutoAuth: !REQUIRE_TOKEN && isTailscaleIp(BIND_HOST) }))
      return
    }

    if (pathname === '/v1/relay-snapshot' && req.method === 'GET') {
      const depth = Math.max(0, Math.min(4, parseInt(params.get('depth') || '0', 10) || 0))
      const visitedRaw = params.get('visited') || ''
      const visited = new Set(visitedRaw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))
      void buildRelaySnapshot(depth, visited)
        .then((snap) => {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          res.end(JSON.stringify(snap))
        })
        .catch(() => {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end('{"ok":false,"error":"snapshot_failed"}')
        })
      return
    }

    if (pathname === '/v1/activate-worktree' && req.method === 'POST') {
      void readJsonBody(req)
        .then(async (body) => {
          const host = typeof body?.host === 'string' ? body.host : ''
          const selector = typeof body?.selector === 'string' ? body.selector : ''
          if (!/^[a-zA-Z0-9._-]+$/.test(host) || !/^[a-zA-Z0-9._:/@-]+$/.test(selector)) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end('{"ok":false,"error":"invalid_params"}')
            return
          }
          if (selector.startsWith('folder:') || selector.startsWith('id:folder:')) {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end('{"ok":false,"activated":false,"error":"folder_not_supported_via_cli"}')
            return
          }
          const isKnownChild = lastKnownEnvs.some(
            (e) => String(e?.name || e?.id || '').toLowerCase() === host.toLowerCase()
          )
          const isSelfHost = host === 'local' || host.toLowerCase() === ENV_HINT.toLowerCase() || !isKnownChild
          const cliArgs = isSelfHost
            ? ['worktree', 'activate', '--worktree', selector, '--json']
            : ['worktree', 'activate', '--environment', host, '--worktree', selector, '--json']
          const act = await runOrcaJson(cliArgs, 8000)
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: Boolean(act), activated: Boolean(act && act.activated !== false) }))
        })
        .catch(() => {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end('{"ok":false,"error":"bad_request"}')
        })
      return
    }

    if (pathname === '/v1/inspect-session' && req.method === 'POST') {
      void readJsonBody(req)
        .then(async (body) => {
          const rawHost = body?.host === undefined || body?.host === null ? 'local' : String(body.host).trim()
          const host = rawHost || 'local'
          const dispatchId = body?.dispatchId ? String(body.dispatchId).trim() : ''
          const terminalId = body?.terminalId ? String(body.terminalId).trim() : ''
          const workspaceId = body?.workspaceId ? String(body.workspaceId).trim() : ''
          const workspacePath = body?.workspacePath ? String(body.workspacePath).trim() : ''
          const botName = body?.botName ? String(body.botName).trim() : ''
          const rexBlockId = body?.rexBlockId ? String(body.rexBlockId).trim() : ''
          const rexSessionId = body?.rexSessionId ? String(body.rexSessionId).trim() : ''
          const rawItemNum = body?.itemNumber
          let itemNumber = null
          if (rawItemNum !== undefined && rawItemNum !== null && rawItemNum !== '') {
            if (typeof rawItemNum !== 'number' && typeof rawItemNum !== 'string') {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"ok":false,"error":"invalid_params"}')
              return
            }
            const trimmedNum = typeof rawItemNum === 'string' ? rawItemNum.trim() : null
            if (trimmedNum !== null && !/^\d+$/.test(trimmedNum)) {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"ok":false,"error":"invalid_params"}')
              return
            }
            const parsedNum = trimmedNum !== null ? Number(trimmedNum) : rawItemNum
            if (!Number.isInteger(parsedNum) || parsedNum <= 0 || parsedNum > 1_000_000_000) {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"ok":false,"error":"invalid_params"}')
              return
            }
            itemNumber = parsedNum
          }

          if (host && !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(host)) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end('{"ok":false,"error":"invalid_params"}')
            return
          }
          if (dispatchId && (dispatchId.length > 120 || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(dispatchId))) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end('{"ok":false,"error":"invalid_params"}')
            return
          }
          if (terminalId && (terminalId.length > 160 || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(terminalId))) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end('{"ok":false,"error":"invalid_params"}')
            return
          }
          if (botName && (botName.length > 120 || botName.startsWith('-') || /[\x00-\x1f\x7f]/.test(botName))) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end('{"ok":false,"error":"invalid_params"}')
            return
          }
          if (rexBlockId && !isValidRexId(rexBlockId)) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end('{"ok":false,"error":"invalid_params"}')
            return
          }
          if (rexSessionId && !isValidRexId(rexSessionId)) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end('{"ok":false,"error":"invalid_params"}')
            return
          }

          const isKnownChild = lastKnownEnvs.some(
            (e) => String(e?.name || e?.id || '').toLowerCase() === host.toLowerCase()
          )
          const isSelfHost = host === 'local' || host.toLowerCase() === ENV_HINT.toLowerCase() || !isKnownChild

          const [workerShowRaw, botChatsRaw, itemShowRaw] = await Promise.all([
            dispatchId
              ? runOrcaJson(
                  isSelfHost
                    ? ['orchestration', 'worker-show', '--dispatch', dispatchId, '--json']
                    : ['orchestration', 'worker-show', '--dispatch', dispatchId, '--environment', host, '--json'],
                  7000
                )
              : Promise.resolve(null),
            botName
              ? runOrcaJson(['bot', 'chats', '--bot', botName, '--json'], 7000)
              : Promise.resolve(null),
            itemNumber !== null
              ? runOrcaJson(['bot', 'item', 'show', String(itemNumber), '--json'], 6000)
              : Promise.resolve(null)
          ])

          const workerShow = mapWorkerShowDetail(workerShowRaw)
          const botChats = mapBotChatsPreview(botChatsRaw)
          const needsYouDetail = itemNumber !== null
            ? extractNeedsYouDetailFromItemShow(itemShowRaw, host, botName)
            : null

          let terminalTail = []
          let terminalStatus = null
          let captureSource = null
          let rexOscStatus = null
          if (isSelfHost && rexBlockId) {
            const [capText, statusRaw] = await Promise.all([
              runRelayRexText(['capture', '-b', rexBlockId, '--trim'], 2500),
              runRelayRexJson(['block', 'call', '-b', rexBlockId, 'program_status', '{}'], 2500)
            ])
            const oscRecs = parseRelayOscRecords(statusRaw, { blockId: rexBlockId, sessionId: rexSessionId || '' })
            rexOscStatus = pickPrimaryOscRecord(oscRecs)
            if (typeof capText === 'string') {
              const rawLines = stripAnsiEscapes(capText).split('\n').map((l) => l.replace(/\s+$/, ''))
              while (rawLines.length > 0 && rawLines[rawLines.length - 1].trim() === '') rawLines.pop()
              if (rawLines.length > 0) {
                terminalTail = rawLines.slice(-60).map((l) => redactRexSecrets(l))
                terminalStatus = rexOscStatus?.state || null
                captureSource = 'rex'
              }
            }
          }
          const effTerm = terminalId || workerShow?.terminal || null
          if (
            terminalTail.length === 0 &&
            effTerm &&
            effTerm.length <= 160 &&
            /^[a-zA-Z0-9._:-]+$/.test(effTerm) &&
            workerShow?.liveness !== 'exited' &&
            workerShow?.terminalState !== 'released'
          ) {
            const screenArgs = isSelfHost
              ? ['terminal', 'read', '--terminal', effTerm, '--screen', '--limit', '60', '--json']
              : ['terminal', 'read', '--terminal', effTerm, '--environment', host, '--screen', '--limit', '60', '--json']
            let termRes = await runOrcaJson(screenArgs, 6000)
            let extracted = extractTerminalTail(termRes)
            if (extracted.terminalTail.length === 0) {
              const streamArgs = isSelfHost
                ? ['terminal', 'read', '--terminal', effTerm, '--limit', '60', '--json']
                : ['terminal', 'read', '--terminal', effTerm, '--environment', host, '--limit', '60', '--json']
              const fallbackRes = await runOrcaJson(streamArgs, 6000)
              if (fallbackRes) {
                termRes = fallbackRes
                extracted = extractTerminalTail(fallbackRes)
              }
            }
            terminalTail = extracted.terminalTail
            terminalStatus = extracted.terminalStatus
            if (terminalTail.length > 0) captureSource = 'orca'
          }

          const worktreeExists =
            workerShow?.liveness === 'exited' || workerShow?.terminalState === 'released'
              ? false
              : resolveCachedWorktreeExists(host, isSelfHost, workspaceId, workspacePath, workerShow?.workspace || null)

          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          res.end(
            JSON.stringify({
              ok: true,
              workerShow,
              terminalTail,
              terminalStatus,
              botChats,
              needsYouDetail,
              worktreeExists,
              rexBlockId: rexBlockId || null,
              rexSessionId: rexSessionId || null,
              rexOscStatus,
              captureSource
            })
          )
        })
        .catch(() => {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end('{"ok":false,"error":"bad_request"}')
        })
      return
    }

    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end('{"ok":false,"error":"not_found"}')
  })
})

server.listen(BIND_PORT, BIND_HOST, () => {
  console.log(`Cyber HQ Hub Relay listening on http://${BIND_HOST}:${BIND_PORT}`)
  if (!REQUIRE_TOKEN && isTailscaleIp(BIND_HOST)) {
    console.log('Zero-config Tailscale WhoIs auth enabled (same-account Tailnet peers connect automatically without token).')
  }
  if (!EXPLICIT_TOKEN) {
    console.log(`Optional explicit plugin setting (hubRelays): ${ENV_HINT}=http://${BIND_HOST}:${BIND_PORT}#${TOKEN}`)
  } else {
    console.log(`Optional explicit plugin setting (hubRelays): ${ENV_HINT}=http://${BIND_HOST}:${BIND_PORT}#<your-token>`)
  }
  void getSelfTailscaleUserId()
  void refreshRelaySnapshot(0)
})
