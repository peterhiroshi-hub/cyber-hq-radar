import { execFile } from 'node:child_process'
import * as crypto from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as http from 'node:http'
import * as https from 'node:https'
import * as os from 'node:os'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { OrcaWorkerApi } from 'orca/worker'
import type {
  BotChatPreview,
  BotNodeInfo,
  BotRole,
  BotSquad,
  DispatchCommanderIntentInput,
  DispatchCommanderIntentOutput,
  GpuMetrics,
  HostId,
  HostMetrics,
  HostNodeInfo,
  HostProbePreset,
  HostRexTelemetry,
  HqEventEntry,
  HqLayoutConfig,
  HqOpsFeedEntry,
  HqRailItem,
  HqSnapshot,
  HqSquad,
  HqSquadColor,
  InspectSessionInput,
  InspectSessionOutput,
  LaunchRexTerminalInput,
  LaunchRexTerminalOutput,
  NeedsYouInspectDetail,
  NeedsYouInspectOption,
  NeedsYouItem,
  OpenNeedsYouInput,
  OpenNeedsYouOutput,
  OpenRexSessionInput,
  OpenRexSessionOutput,
  OpenSessionInput,
  OpenSessionOutput,
  OpenWallOutput,
  RexBlockInfo,
  RexFleetOverview,
  RexIntegrationMode,
  RexOscKind,
  RexOscState,
  RexProgramStatusRecord,
  RsiEvalMetrics,
  SaveEndpointOutput,
  SaveVideoInput,
  SaveVideoOutput,
  SendRexDecisionInput,
  SendRexDecisionOutput,
  SnoozeNeedsYouInput,
  SnoozeNeedsYouOutput,
  WorkerNodeInfo,
  WorkerShowDetail
} from './protocol'

function execFileAsync(
  file: string,
  args: readonly string[],
  options: { timeout?: number; maxBuffer?: number; env?: Record<string, string | undefined> } = {}
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      if (error) reject(error)
      else resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
    })
  })
}

export type CliRunner = (args: string[]) => Promise<unknown | null>
export type RelayCliRunner = (hubSshTarget: string, args: string[]) => Promise<unknown | null>
export type MetricsRunner = (hostId: string, sshTarget?: string | null, hubSshTarget?: string | null) => Promise<HostMetrics | null>
export type VideoSaver = (input: SaveVideoInput) => Promise<SaveVideoOutput>
export type WallOpener = (url: string) => Promise<boolean>

export type RexDiscoveredHost = {
  label: string
  endpointHost?: string | null
}

export type RexUsageStats = {
  waitAvoidedTurns: number
  capturesCount: number
  failOnlyCapturesCount: number
  capturedTrimBytes: number
  estimatedRawBytes: number
}

export type CommanderDispatchRunner = (params: {
  botName: string
  botHost: HostId
  subject: string
  body: string
}) => Promise<{ dispatched: boolean; messageId?: string | null; detail: string }>

export type RexHostProbeRunner = {
  discoverHosts?: () => Promise<RexDiscoveredHost[]>
  probeHost: (params: {
    hostId: HostId
    isLocal: boolean
    sshTarget?: string | null
    rexHostLabel?: string | null
  }) => Promise<HostRexTelemetry | null>
  captureBlock?: (params: {
    hostId: HostId
    isLocal: boolean
    sshTarget?: string | null
    rexHostLabel?: string | null
    blockId: string
  }) => Promise<{ lines: string[]; rawBytes: number; oscStatus?: RexProgramStatusRecord | null } | null>
  openSession?: (params: {
    hostId: HostId
    isLocal: boolean
    sshTarget?: string | null
    rexHostLabel?: string | null
    sessionId?: string | null
    blockId?: string | null
  }) => Promise<OpenRexSessionOutput>
  launchTerminal?: (params: {
    hostId: HostId
    isLocal: boolean
    sshTarget?: string | null
    rexHostLabel?: string | null
    cwd?: string | null
    sessionLabel?: string | null
    attachGui?: boolean
  }) => Promise<LaunchRexTerminalOutput>
  sendBlockInput?: (params: {
    hostId: HostId
    isLocal: boolean
    sshTarget?: string | null
    rexHostLabel?: string | null
    blockId: string
    text: string
  }) => Promise<{ sent: boolean; detail: string }>
  runHostProbe?: (params: {
    hostId: HostId
    isLocal: boolean
    sshTarget?: string | null
    rexHostLabel?: string | null
    preset: HostProbePreset
    cmd: readonly string[]
    label: string
  }) => Promise<{ launched: boolean; sessionId: string | null; blockId: string | null; detail: string }>
}

export type RsiEvalRunner = () => Promise<RsiEvalMetrics | null>

export type HubRelayTarget = {
  baseUrl: string
  token: string
}

export type RawBotDispatch = {
  bot: string
  dispatchId?: string | null
  workspace?: string | null
  server?: string | null
  title?: string | null
  comment?: string | null
  state?: string | null
  startedAt?: number | null
}

export type RawNeedsYouItem = {
  id?: string | null
  uid?: string | null
  number?: number | null
  bot?: string | null
  botId?: string | null
  owner?: { botId?: string | null; name?: string | null } | null
  title?: string | null
  status?: string | null
  question?:
    | string
    | {
        eventId?: string | null
        text?: string | null
        gist?: string | null
        decisions?: Array<{
          question?: string | null
          replies?: Array<{ label?: string | null; recommended?: boolean }> | null
        }> | null
      }
    | null
  replyCount?: number | null
  chatId?: string | null
  chatTitle?: string | null
  chat?: { id?: string | null; kind?: string | null; title?: string | null } | null
  snoozedUntil?: number | null
  updatedAt?: number | null
  lastActivityAt?: number | null
}

export type HubRelayChildPayload = {
  env?: RawEnv
  envName?: string
  viaChain?: string
  ok?: boolean
  workers?: RawRemoteWorker[]
  remotePs?: RawWorktreePs[]
  bots?: RawBot[]
  dispatches?: RawBotDispatch[]
  needsYou?: RawNeedsYouItem[]
  metrics?: HostMetrics | null
  rex?: HostRexTelemetry | null
}

export type HubRelaySnapshotPayload = {
  ok?: boolean
  host?: {
    hostname?: string
    metrics?: HostMetrics | null
    bots?: RawBot[]
    worktrees?: RawWorktreePs[]
    dispatches?: RawBotDispatch[]
    needsYou?: RawNeedsYouItem[]
    rex?: HostRexTelemetry | null
  }
  children?: HubRelayChildPayload[]
}

export type HubRelayInspectPayload = {
  host?: string | null
  dispatchId?: string | null
  workspaceId?: string | null
  workspacePath?: string | null
  terminalId?: string | null
  botName?: string | null
  itemNumber?: number | null
  rexBlockId?: string | null
  rexSessionId?: string | null
}

export type HubRelayInspectResponse = {
  ok?: boolean
  workerShow?: WorkerShowDetail | null
  terminalTail?: string[]
  terminalStatus?: string | null
  botChats?: BotChatPreview[]
  needsYouDetail?: NeedsYouInspectDetail | null
  worktreeExists?: boolean | null
  rexBlockId?: string | null
  rexSessionId?: string | null
  rexOscStatus?: RexProgramStatusRecord | null
  captureSource?: 'rex' | 'orca' | null
}

export type HubRelayClient = {
  fetchSnapshot: (target: HubRelayTarget) => Promise<HubRelaySnapshotPayload | null>
  activateWorktree: (target: HubRelayTarget, host: string, selector: string) => Promise<boolean>
  inspectSession?: (target: HubRelayTarget, payload: HubRelayInspectPayload) => Promise<HubRelayInspectResponse | null>
}

export type PluginConfig = {
  controlEnvironment: string
  sshTargets: Record<string, string>
  hubRelays: Record<string, HubRelayTarget>
  showLocalHost: boolean
  pollIntervalSec: number
  rexIntegration: RexIntegrationMode
}

function isTailscaleIp(ip: string | null | undefined): boolean {
  if (!ip) return false
  const m = ip.trim().match(/^100\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!m) return false
  const second = Number(m[1])
  return second >= 64 && second <= 127
}

export function parseHubRelays(raw: string | undefined | null): Record<string, HubRelayTarget> {
  const out: Record<string, HubRelayTarget> = {}
  if (!raw) return out
  for (const part of String(raw).split(/[,;\n]/)) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    const rest = trimmed.slice(eq + 1).trim()
    const sepIdx = rest.includes('#') ? rest.indexOf('#') : rest.indexOf('|')
    const baseUrl = (sepIdx > 0 ? rest.slice(0, sepIdx) : rest).trim().replace(/\/+$/, '')
    const token = sepIdx > 0 ? rest.slice(sepIdx + 1).trim() : ''
    if (!key || !/^https?:\/\/[^/\s]+/i.test(baseUrl)) continue
    const entry: HubRelayTarget = { baseUrl, token }
    out[key] = entry
    out[key.toLowerCase()] = entry
  }
  return out
}

function httpJsonRequest(
  url: string,
  method: 'GET' | 'POST',
  token: string,
  bodyObj?: unknown,
  timeoutMs = 5500
): Promise<unknown | null> {
  return new Promise((resolve) => {
    const isHttps = url.toLowerCase().startsWith('https://')
    const mod = isHttps ? https : http
    const bodyStr = bodyObj !== undefined ? JSON.stringify(bodyObj) : null
    const headers: Record<string, string> = {
      Accept: 'application/json'
    }
    if (token) headers.Authorization = `Bearer ${token}`
    if (bodyStr !== null) {
      headers['Content-Type'] = 'application/json'
      headers['Content-Length'] = String(Buffer.from(bodyStr, 'utf8').length)
    }
    let settled = false
    const done = (val: unknown | null) => {
      if (settled) return
      settled = true
      resolve(val)
    }
    try {
      const req = mod.request(url, { method, headers, timeout: timeoutMs }, (res) => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          done(null)
          return
        }
        let raw = ''
        let total = 0
        res.on('data', (chunk) => {
          const s = typeof chunk === 'string' ? chunk : String(chunk)
          total += s.length
          if (total > 8 * 1024 * 1024) {
            done(null)
            return
          }
          raw += s
        })
        res.on('end', () => {
          try {
            done(raw ? JSON.parse(raw) : null)
          } catch {
            done(null)
          }
        })
      })
      req.on('error', () => done(null))
      req.on('timeout', () => {
        try { req.destroy() } catch {}
        done(null)
      })
      if (bodyStr !== null) req.write(bodyStr)
      req.end()
    } catch {
      done(null)
    }
  })
}

export const defaultHubRelayClient: HubRelayClient = {
  async fetchSnapshot(target) {
    const res = await httpJsonRequest(`${target.baseUrl}/v1/relay-snapshot`, 'GET', target.token, undefined, 10000)
    return res && typeof res === 'object' ? (res as HubRelaySnapshotPayload) : null
  },
  async activateWorktree(target, host, selector) {
    const res = await httpJsonRequest(
      `${target.baseUrl}/v1/activate-worktree`,
      'POST',
      target.token,
      { host, selector },
      4500
    )
    return Boolean(res && (res as { activated?: boolean }).activated)
  },
  async inspectSession(target, payload) {
    const res = await httpJsonRequest(
      `${target.baseUrl}/v1/inspect-session`,
      'POST',
      target.token,
      payload,
      12000
    )
    return res && typeof res === 'object' ? (res as HubRelayInspectResponse) : null
  }
}

export function parseSshTargets(raw: string | undefined | null): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw) return out
  for (const part of String(raw).split(/[,;\n]/)) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    const val = trimmed.slice(eq + 1).trim()
    if (key && val) {
      out[key] = val
      out[key.toLowerCase()] = val
    }
  }
  return out
}

function lookupSshTarget(cfg: PluginConfig, envName: string, endpointHost: string | null): string {
  return cfg.sshTargets[envName] || cfg.sshTargets[envName.toLowerCase()] || endpointHost || envName
}

export function defaultOrcaBin(): string {
  return process.env.ORCA_CLI_COMMAND || '/Applications/Orca.app/Contents/Resources/bin/orca'
}

export async function runOrcaCliJson(args: string[]): Promise<unknown | null> {
  try {
    const cleanEnv: Record<string, string | undefined> = { ...process.env }
    delete cleanEnv.ORCA_BOT_TOOLS_TOKEN
    delete cleanEnv.ORCA_AGENT_SESSION_ID
    delete cleanEnv.ORCA_AGENT_SESSION_SPAWN_TOKEN
    const { stdout } = await execFileAsync(defaultOrcaBin(), args, {
      timeout: 4500,
      maxBuffer: 4 * 1024 * 1024,
      env: cleanEnv
    })
    const trimmed = stdout.trim()
    if (!trimmed) return null
    const parsed = JSON.parse(trimmed) as { ok?: boolean; result?: unknown }
    return parsed && parsed.ok !== false ? (parsed.result ?? parsed) : null
  } catch {
    return null
  }
}

export function isValidSshTarget(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  return raw.length > 0 && !/^-/.test(raw) && /^[a-zA-Z0-9][a-zA-Z0-9._@-]*$/.test(raw)
}

export async function runRelayedOrcaCliJson(hubSshTarget: string, args: string[]): Promise<unknown | null> {
  if (!isValidSshTarget(hubSshTarget)) return null
  if (!args.every((a) => /^[a-zA-Z0-9._:/@-]+$/.test(a))) return null
  const quotedArgs = args.map((a) => `'${a}'`).join(' ')
  const cmd = `PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"; ORCA=$(command -v orca 2>/dev/null || echo /Applications/Orca.app/Contents/Resources/bin/orca); "$ORCA" ${quotedArgs}`
  try {
    const { stdout } = await execFileAsync(
      'ssh',
      [
        '-o', 'BatchMode=yes',
        '-o', 'ConnectTimeout=2',
        '-o', 'ControlMaster=auto',
        '-o', 'ControlPersist=120',
        '-o', 'ControlPath=/tmp/orca-hq-ssh-%C',
        '--',
        hubSshTarget,
        cmd
      ],
      { timeout: 6000, maxBuffer: 4 * 1024 * 1024 }
    )
    const trimmed = stdout.trim()
    if (!trimmed) return null
    const parsed = JSON.parse(trimmed) as { ok?: boolean; result?: unknown }
    return parsed && parsed.ok !== false ? (parsed.result ?? parsed) : null
  } catch {
    return null
  }
}

export type DeepLinkOpener = (url: string) => Promise<boolean>

export async function defaultDeepLinkOpener(deepLink: string): Promise<boolean> {
  if (
    !/^orca:\/\/bot\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\?botItem=[1-9][0-9]{0,9})?$/i.test(
      deepLink
    )
  ) {
    return false
  }
  try {
    const plat = os.platform()
    if (plat === 'darwin') {
      await execFileAsync('open', [deepLink], { timeout: 3500 })
      return true
    }
    if (plat === 'linux') {
      await execFileAsync('xdg-open', [deepLink], { timeout: 3500 })
      return true
    }
    if (plat === 'win32') {
      await execFileAsync('cmd', ['/c', 'start', '', deepLink], { timeout: 3500 })
      return true
    }
    return false
  } catch {
    return false
  }
}

export async function defaultWallOpener(url: string): Promise<boolean> {
  const chromeApp = '/Applications/Google Chrome.app'
  try {
    await fs.access(chromeApp)
    await execFileAsync(
      'open',
      ['-na', 'Google Chrome', '--args', `--app=${url}`, '--start-fullscreen'],
      { timeout: 4000 }
    )
    return true
  } catch {
    try {
      await execFileAsync('open', [url], { timeout: 4000 })
      return true
    } catch {
      return false
    }
  }
}

export function stripBase64DataUrl(input: string | undefined | null): string {
  return String(input || '').replace(/^data:[^,]*;base64,/i, '').trim()
}

export async function defaultVideoSaver(input: SaveVideoInput): Promise<SaveVideoOutput> {
  const isMp4 = (input.mimeType || '').toLowerCase().includes('mp4')
  const format: 'mp4' | 'webm' = isMp4 ? 'mp4' : 'webm'
  const rawBase64 = stripBase64DataUrl(input.base64)
  if (!rawBase64) {
    return { saved: false, path: null, bytes: 0, format, error: 'Empty video payload' }
  }
  const bytesBuf = Buffer.from(rawBase64, 'base64')
  if (bytesBuf.length === 0 || bytesBuf.length > 64 * 1024 * 1024) {
    return { saved: false, path: null, bytes: bytesBuf.length, format, error: 'Video size out of bounds' }
  }
  const now = new Date()
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}_${pad2(now.getHours())}-${pad2(now.getMinutes())}-${pad2(now.getSeconds())}`
  const cleanName = input.filename
    ? path.basename(input.filename).replace(/[^a-zA-Z0-9._-]/g, '_')
    : `cyber-hq-radar-${stamp}.${format}`
  const finalName = cleanName.endsWith(`.${format}`) ? cleanName : `${cleanName}.${format}`
  const candidateDirs = [
    path.join(os.homedir(), 'Downloads'),
    path.join(os.homedir(), 'CyberHQ-Videos')
  ]
  let outPath = ''
  let lastErr: unknown = null
  for (const dir of candidateDirs) {
    try {
      await fs.mkdir(dir, { recursive: true })
      const targetPath = path.join(dir, finalName)
      await fs.writeFile(targetPath, bytesBuf)
      outPath = targetPath
      break
    } catch (err) {
      lastErr = err
    }
  }
  if (!outPath) {
    return {
      saved: false,
      path: null,
      bytes: 0,
      format,
      error: lastErr instanceof Error ? lastErr.message : 'Unable to write video file to disk'
    }
  }
  if (input.reveal !== false && os.platform() === 'darwin') {
    await execFileAsync('open', ['-R', outPath], { timeout: 3000 }).catch(() => null)
  }
  return { saved: true, path: outPath, bytes: bytesBuf.length, format }
}

export async function collectLocalMetrics(): Promise<HostMetrics | null> {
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
        if (last) {
          cpuPct = Math.max(0, Math.min(100, Math.round(100 - Number(last[1]))))
        }
      }

      let ramUsedGb = Number(((totalBytes - os.freemem()) / 1024 ** 3).toFixed(1))
      if (vmRes?.stdout) {
        const pageSizeMatch = vmRes.stdout.match(/page size of (\d+) bytes/)
        const pageSize = pageSizeMatch ? Number(pageSizeMatch[1]) : 16384
        const grab = (label: string) => {
          const m = vmRes.stdout.match(new RegExp(`${label}:\\s+(\\d+)\\.`))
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
        const capStr = cols.find((c: string) => c.endsWith('%')) || '0%'
        diskPct = Math.min(100, Math.max(0, parseInt(capStr, 10) || 0))
        diskFreeGb = Number((availKb / 1024 ** 2).toFixed(1))
      }

      return { cpuPct, ramPct, ramUsedGb, ramTotalGb: totalGb, diskPct, diskFreeGb, load1, cores, osName: 'macOS', gpu: null }
    }

    // Local Linux fallback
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
      const capStr = cols.find((c: string) => c.endsWith('%')) || '0%'
      diskPct = Math.min(100, Math.max(0, parseInt(capStr, 10) || 0))
      diskFreeGb = Number((availKb / 1024 ** 2).toFixed(1))
    }
    return { cpuPct, ramPct, ramUsedGb, ramTotalGb: totalGb, diskPct, diskFreeGb, load1, cores, osName: plat, gpu: null }
  } catch {
    return null
  }
}

export async function collectRemoteHostMetrics(
  sshTarget: string,
  viaHubSsh?: string | null
): Promise<HostMetrics | null> {
  if (!isValidSshTarget(sshTarget)) return null
  if (viaHubSsh && !isValidSshTarget(viaHubSsh)) return null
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

  const sshBase = [
    '-o', 'BatchMode=yes',
    '-o', 'ConnectTimeout=2',
    '-o', 'ControlMaster=auto',
    '-o', 'ControlPersist=120',
    '-o', 'ControlPath=/tmp/orca-hq-ssh-%C'
  ]
  const b64Script = Buffer.from(remoteScript, 'utf8').toString('base64')
  const relayedCmd = `ssh -o BatchMode=yes -o ConnectTimeout=2 -- ${sshTarget} 'printf %s ${b64Script} | (base64 -d 2>/dev/null || base64 -D) | sh'`
  const execArgs = viaHubSsh
    ? [...sshBase, '--', viaHubSsh, relayedCmd]
    : [...sshBase, '--', sshTarget, remoteScript]

  try {
    const { stdout } = await execFileAsync('ssh', execArgs, { timeout: viaHubSsh ? 6000 : 4500 })
    const lines = stdout.trim().split('\n').map((s: string) => s.trim()).filter(Boolean)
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
      const capStr = dfCols.find((col: string) => col.endsWith('%')) || '0%'
      const diskPct = Math.min(100, Math.max(0, parseInt(capStr, 10) || 0))
      const diskFreeGb = Number((availKb / 1024 ** 2).toFixed(1))
      return { cpuPct, ramPct, ramUsedGb, ramTotalGb, diskPct, diskFreeGb, load1, cores, osName: 'macOS', gpu: null }
    }

    // Linux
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
    const capStr = dfCols.find((col: string) => col.endsWith('%')) || '0%'
    const diskPct = Math.min(100, Math.max(0, parseInt(capStr, 10) || 0))
    const diskFreeGb = Number((availKb / 1024 ** 2).toFixed(1))

    let gpu: GpuMetrics | null = null
    const gpuLine = lines[7] || 'NO_GPU'
    if (gpuLine && gpuLine !== 'NO_GPU') {
      const parts = gpuLine.split(',').map((s: string) => s.trim())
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

export async function defaultMetricsRunner(
  hostId: string,
  sshTarget?: string | null,
  hubSshTarget?: string | null
): Promise<HostMetrics | null> {
  if (hostId === 'local') return collectLocalMetrics()
  const target = sshTarget || hostId
  const direct = await collectRemoteHostMetrics(target)
  if (direct) return direct
  if (sshTarget && sshTarget !== hostId) {
    const byAlias = await collectRemoteHostMetrics(hostId)
    if (byAlias) return byAlias
  }
  if (hubSshTarget) {
    const viaHubAlias = await collectRemoteHostMetrics(hostId, hubSshTarget)
    if (viaHubAlias) return viaHubAlias
    if (target !== hostId) {
      return collectRemoteHostMetrics(target, hubSshTarget)
    }
  }
  return null
}

export function classifyRole(name: string | null | undefined): BotRole {
  const n = (name || '').toLowerCase()
  if (n.includes('copilot') || n.includes('orchestrator') || n.includes('master')) return 'copilot'
  if (n.includes('leader') || n.includes('lead')) return 'leader'
  if (n.includes('product') || n.includes('pm')) return 'product'
  if (n.includes('delivery') || n.includes('dev') || n.includes('eng') || n.includes('build')) return 'delivery'
  if (n.includes('qa') || n.includes('review') || n.includes('test')) return 'qa'
  if (n.includes('release') || n.includes('ops') || n.includes('deploy')) return 'release'
  return 'other'
}

export function stripOsHomePrefix(rawPath: string | null | undefined): string {
  const s = String(rawPath || '')
  const wsIdx = s.toLowerCase().indexOf('/workspaces/')
  if (wsIdx >= 0) return s.slice(wsIdx + '/workspaces/'.length)
  return s.replace(/^\/(?:Users|home)\/[^/]+\/?/i, '')
}

export function classifySquad(name: string | null | undefined, knownSquads?: Iterable<string>): BotSquad {
  const raw = (name || '').trim()
  if (!raw) return 'fleet'
  const lower = raw.toLowerCase()
  if (lower.includes('copilot') || lower.includes('orchestrator') || lower.includes('hq')) return 'command'
  if (knownSquads) {
    const tokens = lower.split(/[^a-z0-9]+/).filter((t) => t.length >= 3)
    for (const sq of knownSquads) {
      if (!sq || sq === 'command' || sq === 'fleet') continue
      if (tokens.includes(sq) || lower.includes(sq)) return sq
      // Match abbreviated repo/ticket prefixes (e.g. 4+ char prefix of a known squad name)
      if (tokens.some((t) => t.length >= 4 && sq.startsWith(t))) return sq
    }
  }
  const wsMatch = lower.match(/\/workspaces\/([^/]+)/)
  if (wsMatch?.[1]) return wsMatch[1].split(/[_-]/)[0] || wsMatch[1]
  const words = raw.split(/[\s/_-]+/).filter(Boolean)
  if (words.length >= 2) {
    const first = words[0].toLowerCase()
    if (!['the', 'my', 'orca', 'ai', 'bot', 'home', 'users', 'var', 'tmp', 'opt'].includes(first)) return first
  }
  return 'fleet'
}

export const HQ_LAYOUT_STORAGE_KEY = 'hq.layout.v1'
export const HQ_SNOOZE_STORAGE_KEY = 'hq.snoozed.v1'
export const STALL_THRESHOLD_MS = 30 * 60 * 1000
export const SQUAD_COLORS = [
  'cyan',
  'sky',
  'cobalt',
  'indigo',
  'violet',
  'magenta',
  'rose',
  'crimson',
  'orange',
  'amber',
  'lime',
  'emerald'
] as const
const VALID_SQUAD_COLORS = new Set<string>(SQUAD_COLORS)
const LEGACY_SQUAD_COLORS = new Set<string>(['slate'])
const SQUAD_HEX_COLOR_RE = /^#[0-9a-f]{6}$/

export function normalizeSquadColor(raw: unknown): HqSquadColor {
  if (typeof raw !== 'string') return 'cyan'
  const c = raw.trim().toLowerCase()
  if (VALID_SQUAD_COLORS.has(c) || LEGACY_SQUAD_COLORS.has(c)) return c as HqSquadColor
  if (SQUAD_HEX_COLOR_RE.test(c)) return c as `#${string}`
  return 'cyan'
}

export type KnownBotRef = string | { id?: string | null; name: string }

function normalizeKnownBotList(knownBots: KnownBotRef[]): { names: string[]; idToName: Map<string, string> } {
  const names: string[] = []
  const seen = new Set<string>()
  const idToName = new Map<string, string>()
  for (const entry of knownBots || []) {
    const name = typeof entry === 'string' ? entry.trim() : String(entry?.name || '').trim()
    if (!name) continue
    if (!seen.has(name)) {
      seen.add(name)
      names.push(name)
    }
    if (typeof entry !== 'string' && entry?.id) {
      const idStr = String(entry.id).trim()
      if (idStr) idToName.set(idStr, name)
    }
  }
  return { names, idToName }
}

export function normalizeLayoutConfig(raw: unknown, knownBots: KnownBotRef[] = []): HqLayoutConfig {
  const { names: knownNames, idToName } = normalizeKnownBotList(knownBots)
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
  const sfxEnabled = Boolean(obj?.sfxEnabled)

  const rawSquads = Array.isArray(obj?.squads) ? obj.squads : []
  const rawSquadIds = new Set<string>()
  for (const s of rawSquads) {
    if (!s || typeof s !== 'object') continue
    const rec = s as Record<string, unknown>
    const sid = typeof rec.id === 'string' ? rec.id.trim() : ''
    if (sid && !sid.startsWith('bot:')) rawSquadIds.add(sid)
  }

  const resolveBotKey = (v: unknown): string | null => {
    if (typeof v !== 'string') return null
    const trimmed = v.trim()
    if (!trimmed) return null
    if (rawSquadIds.has(trimmed) || trimmed.startsWith('squad:')) return null
    return idToName.get(trimmed) || trimmed
  }

  const seenBots = new Set<string>()
  const squads: HqSquad[] = []
  const squadMap = new Map<string, HqSquad>()

  for (const s of rawSquads) {
    if (!s || typeof s !== 'object') continue
    const rec = s as Record<string, unknown>
    const sid = typeof rec.id === 'string' ? rec.id.trim() : ''
    if (!sid || sid.startsWith('bot:') || squadMap.has(sid)) continue
    const rawMembers = Array.isArray(rec.botKeys) ? rec.botKeys : []
    const botKeys: string[] = []
    for (const m of rawMembers) {
      const bk = resolveBotKey(m)
      if (!bk || seenBots.has(bk)) continue
      seenBots.add(bk)
      botKeys.push(bk)
    }
    if (botKeys.length === 0) continue
    const rawName = typeof rec.name === 'string' ? rec.name.replace(/\s+/g, ' ').trim() : ''
    const name = (rawName || 'Squad').slice(0, 40)
    const color: HqSquadColor = normalizeSquadColor(rec.color)
    const sq: HqSquad = {
      id: sid,
      name,
      color,
      collapsed: Boolean(rec.collapsed),
      botKeys
    }
    squads.push(sq)
    squadMap.set(sid, sq)
  }

  const items: HqRailItem[] = []
  const placedSquads = new Set<string>()
  const rawItems = Array.isArray(obj?.items) ? obj.items : []
  for (const it of rawItems) {
    if (!it || typeof it !== 'object') continue
    const rec = it as Record<string, unknown>
    if (rec.kind === 'squad') {
      const sid = typeof rec.squadId === 'string' ? rec.squadId.trim() : ''
      if (sid && squadMap.has(sid) && !placedSquads.has(sid)) {
        placedSquads.add(sid)
        items.push({ kind: 'squad', squadId: sid })
      }
    } else if (rec.kind === 'bot') {
      const bk = resolveBotKey(rec.botKey)
      if (bk && !seenBots.has(bk)) {
        seenBots.add(bk)
        items.push({ kind: 'bot', botKey: bk })
      }
    }
  }

  for (const sq of squads) {
    if (!placedSquads.has(sq.id)) {
      placedSquads.add(sq.id)
      items.push({ kind: 'squad', squadId: sq.id })
    }
  }

  for (const bk of knownNames) {
    if (!seenBots.has(bk)) {
      seenBots.add(bk)
      items.push({ kind: 'bot', botKey: bk })
    }
  }

  return {
    version: 1,
    items,
    squads,
    sfxEnabled
  }
}

function inferSquadName(botA: string, botB: string, existingSquads: HqSquad[]): string {
  const genericTokens = new Set(['the', 'my', 'orca', 'ai', 'bot', 'copilot', 'agent'])
  const firstToken = (s: string): string => {
    const parts = s.trim().split(/[\s/_-]+/).filter(Boolean)
    return parts[0] || ''
  }
  const tA = firstToken(botA)
  const tB = firstToken(botB)
  const existingNames = new Set(existingSquads.map((s) => s.name.trim().toLowerCase()))
  if (tA && tB && tA.toLowerCase() === tB.toLowerCase() && tA.length >= 2 && !genericTokens.has(tA.toLowerCase())) {
    const cap = tA.charAt(0).toUpperCase() + tA.slice(1)
    const candidate = `${cap} Squad`
    if (!existingNames.has(candidate.toLowerCase())) return candidate
    let n = 2
    while (existingNames.has(`${candidate} ${n}`.toLowerCase())) n += 1
    return `${candidate} ${n}`
  }
  let n = 1
  while (existingNames.has(`squad ${n}`)) n += 1
  return `Squad ${n}`
}

function detachBotFromLayout(
  items: HqRailItem[],
  squads: HqSquad[],
  botKey: string
): { items: HqRailItem[]; squads: HqSquad[] } {
  const nextItems = items.filter((it) => !(it.kind === 'bot' && it.botKey === botKey))
  const nextSquads: HqSquad[] = []
  const dissolved = new Map<string, string | null>()
  for (const sq of squads) {
    const filtered = sq.botKeys.filter((k) => k !== botKey)
    if (filtered.length <= 1) {
      dissolved.set(sq.id, filtered[0] ?? null)
    } else {
      nextSquads.push({ ...sq, botKeys: filtered })
    }
  }
  const finalItems: HqRailItem[] = []
  for (const it of nextItems) {
    if (it.kind === 'squad' && dissolved.has(it.squadId)) {
      const rem = dissolved.get(it.squadId)
      if (rem) finalItems.push({ kind: 'bot', botKey: rem })
    } else {
      finalItems.push(it)
    }
  }
  return { items: finalItems, squads: nextSquads }
}

export function mergeBotsIntoSquad(
  rawLayout: unknown,
  targetBotKey: string,
  draggedBotKey: string,
  knownBots: KnownBotRef[] = [],
  squadIdOverride?: string
): HqLayoutConfig {
  const layout = normalizeLayoutConfig(rawLayout, knownBots)
  if (!targetBotKey || !draggedBotKey || targetBotKey === draggedBotKey) return layout

  // If target is already inside a squad, add draggedBotKey to that flat squad (never nest)
  const targetOwnerSquad = layout.squads.find((s) => s.botKeys.includes(targetBotKey))
  if (targetOwnerSquad) {
    return moveBotIntoSquad(layout, draggedBotKey, targetOwnerSquad.id, knownBots)
  }

  const detached = detachBotFromLayout(layout.items, layout.squads, draggedBotKey)
  const existingIds = new Set(detached.squads.map((s) => s.id))
  let squadId = squadIdOverride && !existingIds.has(squadIdOverride)
    ? squadIdOverride
    : `sq_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`
  while (existingIds.has(squadId)) {
    squadId = `sq_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`
  }

  const newSquad: HqSquad = {
    id: squadId,
    name: inferSquadName(targetBotKey, draggedBotKey, detached.squads),
    color: 'cyan',
    collapsed: false,
    botKeys: [targetBotKey, draggedBotKey]
  }

  const nextItems: HqRailItem[] = []
  let replaced = false
  for (const it of detached.items) {
    if (it.kind === 'bot' && it.botKey === targetBotKey) {
      nextItems.push({ kind: 'squad', squadId })
      replaced = true
    } else {
      nextItems.push(it)
    }
  }
  if (!replaced) nextItems.push({ kind: 'squad', squadId })

  return normalizeLayoutConfig(
    {
      version: 1,
      items: nextItems,
      squads: [...detached.squads, newSquad],
      sfxEnabled: layout.sfxEnabled
    },
    knownBots
  )
}

export function moveBotIntoSquad(
  rawLayout: unknown,
  botKey: string,
  targetSquadId: string,
  knownBots: KnownBotRef[] = [],
  insertIndex?: number
): HqLayoutConfig {
  const layout = normalizeLayoutConfig(rawLayout, knownBots)
  if (!botKey || !targetSquadId) return layout
  const targetExists = layout.squads.some((s) => s.id === targetSquadId)
  if (!targetExists) return layout

  const currentOwner = layout.squads.find((s) => s.botKeys.includes(botKey))
  if (currentOwner && currentOwner.id === targetSquadId && insertIndex === undefined) {
    return layout
  }

  const detached = detachBotFromLayout(layout.items, layout.squads, botKey)
  const nextSquads = detached.squads.map((sq) => {
    if (sq.id !== targetSquadId) return sq
    const nextKeys = [...sq.botKeys]
    const idx =
      typeof insertIndex === 'number' && Number.isFinite(insertIndex)
        ? Math.max(0, Math.min(nextKeys.length, Math.floor(insertIndex)))
        : nextKeys.length
    nextKeys.splice(idx, 0, botKey)
    return { ...sq, botKeys: nextKeys }
  })

  return normalizeLayoutConfig(
    { version: 1, items: detached.items, squads: nextSquads, sfxEnabled: layout.sfxEnabled },
    knownBots
  )
}

export function reorderRailItem(
  rawLayout: unknown,
  source: { kind: 'bot' | 'squad'; key: string },
  target: { kind: 'bot' | 'squad'; key: string },
  position: 'before' | 'after',
  knownBots: KnownBotRef[] = []
): HqLayoutConfig {
  const layout = normalizeLayoutConfig(rawLayout, knownBots)
  if (!source?.key || !target?.key) return layout
  if (source.kind === target.kind && source.key === target.key) return layout

  let items = [...layout.items]
  let squads = [...layout.squads]

  if (source.kind === 'bot') {
    const detached = detachBotFromLayout(items, squads, source.key)
    items = detached.items
    squads = detached.squads
  } else {
    items = items.filter((it) => !(it.kind === 'squad' && it.squadId === source.key))
  }

  let targetIdx = items.findIndex((it) =>
    target.kind === 'squad'
      ? (it.kind === 'squad' && it.squadId === target.key)
      : (it.kind === 'bot' && it.botKey === target.key)
  )
  // If target bot was inside a squad that was NOT dissolved, place relative to its squad
  if (targetIdx < 0 && target.kind === 'bot') {
    const ownerSq = squads.find((s) => s.botKeys.includes(target.key))
    if (ownerSq) {
      targetIdx = items.findIndex((it) => it.kind === 'squad' && it.squadId === ownerSq.id)
    }
  }
  const newItem: HqRailItem =
    source.kind === 'squad' ? { kind: 'squad', squadId: source.key } : { kind: 'bot', botKey: source.key }
  if (targetIdx < 0) {
    items.push(newItem)
  } else {
    items.splice(position === 'after' ? targetIdx + 1 : targetIdx, 0, newItem)
  }

  return normalizeLayoutConfig({ version: 1, items, squads, sfxEnabled: layout.sfxEnabled }, knownBots)
}

export function reorderBotInSquad(
  rawLayout: unknown,
  squadId: string,
  sourceBotKey: string,
  targetBotKey: string,
  position: 'before' | 'after',
  knownBots: KnownBotRef[] = []
): HqLayoutConfig {
  const layout = normalizeLayoutConfig(rawLayout, knownBots)
  if (!squadId || !sourceBotKey || !targetBotKey || sourceBotKey === targetBotKey) return layout
  const sq = layout.squads.find((s) => s.id === squadId)
  if (!sq || !sq.botKeys.includes(targetBotKey)) return layout

  // Same-squad reorder (including 2-member squads): never detach/dissolve the squad first
  const fromIdx = sq.botKeys.indexOf(sourceBotKey)
  if (fromIdx >= 0) {
    const keys = [...sq.botKeys]
    const rawTargetIdx = keys.indexOf(targetBotKey)
    let insertIdx = position === 'after' ? rawTargetIdx + 1 : rawTargetIdx
    if (fromIdx < insertIdx) insertIdx -= 1
    keys.splice(fromIdx, 1)
    keys.splice(Math.max(0, Math.min(keys.length, insertIdx)), 0, sourceBotKey)
    const nextSquads = layout.squads.map((s) => (s.id === squadId ? { ...s, botKeys: keys } : s))
    return normalizeLayoutConfig(
      { version: 1, items: layout.items, squads: nextSquads, sfxEnabled: layout.sfxEnabled },
      knownBots
    )
  }

  const detached = detachBotFromLayout(layout.items, layout.squads, sourceBotKey)
  const targetSq = detached.squads.find((s) => s.id === squadId)
  if (!targetSq) {
    return layout
  }
  const keys = targetSq.botKeys.filter((k) => k !== sourceBotKey)
  const tIdx = keys.indexOf(targetBotKey)
  if (tIdx < 0) keys.push(sourceBotKey)
  else keys.splice(position === 'after' ? tIdx + 1 : tIdx, 0, sourceBotKey)

  const nextSquads = detached.squads.map((s) => (s.id === squadId ? { ...s, botKeys: keys } : s))
  return normalizeLayoutConfig(
    { version: 1, items: detached.items, squads: nextSquads, sfxEnabled: layout.sfxEnabled },
    knownBots
  )
}

export function ejectBotFromSquad(
  rawLayout: unknown,
  botKey: string,
  knownBots: KnownBotRef[] = []
): HqLayoutConfig {
  const layout = normalizeLayoutConfig(rawLayout, knownBots)
  const owner = layout.squads.find((s) => s.botKeys.includes(botKey))
  if (!owner) return layout
  const sqIdx = layout.items.findIndex((it) => it.kind === 'squad' && it.squadId === owner.id)
  const detached = detachBotFromLayout(layout.items, layout.squads, botKey)
  const nextItems = [...detached.items]
  const insertAt = sqIdx >= 0 ? Math.min(nextItems.length, sqIdx + 1) : nextItems.length
  nextItems.splice(insertAt, 0, { kind: 'bot', botKey })
  return normalizeLayoutConfig(
    { version: 1, items: nextItems, squads: detached.squads, sfxEnabled: layout.sfxEnabled },
    knownBots
  )
}

export function disbandSquad(
  rawLayout: unknown,
  squadId: string,
  knownBots: KnownBotRef[] = []
): HqLayoutConfig {
  const layout = normalizeLayoutConfig(rawLayout, knownBots)
  const target = layout.squads.find((s) => s.id === squadId)
  if (!target) return layout
  const nextSquads = layout.squads.filter((s) => s.id !== squadId)
  const nextItems: HqRailItem[] = []
  for (const it of layout.items) {
    if (it.kind === 'squad' && it.squadId === squadId) {
      for (const bk of target.botKeys) {
        nextItems.push({ kind: 'bot', botKey: bk })
      }
    } else {
      nextItems.push(it)
    }
  }
  return normalizeLayoutConfig(
    { version: 1, items: nextItems, squads: nextSquads, sfxEnabled: layout.sfxEnabled },
    knownBots
  )
}

const PROGRESS_NOISE_RE_LIST: RegExp[] = [
  /\b\d+(?:\.\d+)?\s*%\s*(?:RO|READ[- ]?ONLY|readonly)\b/gi,
  /\b(?:RO|READ[- ]?ONLY|readonly)\s*\(?\s*\d+(?:\.\d+)?\s*%\s*\)?/gi,
  /\d+(?:\.\d+)?\s*%\s*\u53ea\u8bfb/g,
  /\u53ea\u8bfb\s*\d+(?:\.\d+)?\s*%/g,
  // Pure telemetry / rate / quality metric clauses (e.g. "pass rate is around 98%", "coverage: 99%", "Disk usage reached 92%")
  /\b(?:coverage|cov|pass\s*rate|hit\s*rate|success\s*rate|error\s*rate|failure\s*rate|uptime|sla|latency|usage|util(?:ization)?|accuracy|confidence|threshold|limit|discount|tax|fee)\b(?:(?!\b(?:progress|overall|complete(?:d)?|completion)\b)[^.!?\n;,]){0,48}?-?\d{1,3}(?:\.\d+)?\s*%\)?/gi,
  // Hardware/resource nouns ONLY when directly tied to a reading via optional telemetry sub-noun, connector/verb, hedge/~, and number (NOT task descriptions like "GPU migration is about 70% done" or "Disk cleanup progress: 65%")
  /\b(?:cpu|ram|mem(?:ory)?|disk|gpu|vram|load|temp(?:erature)?|battery)\b(?:\s+(?:load|usage|utilization|util|level|pressure|temp|temperature|rate|capacity|free|used)){0,2}(?:\s*[:=~\(\u2014]\s*|\s+-\s+|\s+(?:is|was|are|at|peaked\s+at|spiked\s+to|dropped\s+to|rose\s+to|climbed\s+to|fell\s+to|reached|hit|stayed\s+at|averaging|avg|running\s+at)\s+|\s+)(?:(?:is|was|are|at|to|of|around|about|approx\.?|roughly|nearly|almost|over|under)\s+|~\s*){0,4}(?:-?\d{1,3}(?:\.\d+)?)\s*%\)?/gi,
  /(?:-?\d+(?:\.\d+)?)\s*%\s*(?:CPU|RAM|MEM|MEMORY|DISK|GPU|VRAM|LOAD|TEMP|TEMPERATURE|COVERAGE|COV|PASS\s+RATE|HIT\s+RATE|UPTIME|SUCCESS\s+RATE|ERROR\s+RATE|FAILURE\s+RATE|BATTERY|UTIL(?:IZATION)?|USAGE|THRESHOLD|LIMIT|ACCURACY|CONFIDENCE|DISCOUNT|TAX|FEE|PASS)\b/gi
]

function extractProgressFromText(raw: string | null | undefined, allowBareBrackets: boolean): number | null {
  if (!raw || typeof raw !== 'string') return null
  let cleaned = raw
  for (const re of PROGRESS_NOISE_RE_LIST) {
    cleaned = cleaned.replace(re, ' ')
  }

  const parseValid = (numStr: string): number | null => {
    const val = Number(numStr)
    if (!Number.isFinite(val) || val < 0 || val > 100) return null
    return Math.round(val)
  }

  // 1. Unicode-escaped progress prefixes (e.g. overall progress / completed / closed)
  const cjkPrefixMatch = cleaned.match(
    /(?:\u6574\u4f53\u8fdb\u5ea6|\u8fdb\u5ea6|\u5b8c\u6210\u5ea6|\u5df2\u5b8c\u6210|\u5b8c\u6210|\u7ed3\u5355|\u95ed\u73af)(?:\s*[:=~\(\u2014]\s*|\s+-\s+|\s+)*(?:\u7ea6|\u5927\u7ea6)?\s*(-?\d+(?:\.\d+)?)\s*%/
  )
  if (cjkPrefixMatch) return parseValid(cjkPrefixMatch[1])

  // 2. Unicode-escaped progress suffixes (e.g. 100% done / closed)
  const cjkSuffixMatch = cleaned.match(
    /(?:\u5df2\s*)?(-?\d+(?:\.\d+)?)\s*%\s*(?:\u5b8c\u6210|\u7ed3\u5355|\u95ed\u73af|\u8fdb\u5ea6)/
  )
  if (cjkSuffixMatch) return parseValid(cjkSuffixMatch[1])

  // 3. Explicit English progress prefixes (preserve negative sign on -N%)
  const enPrefixMatch = cleaned.match(
    /\b(?:progress|overall|complete(?:d)?|completion|done|status|stage|phase|wave|milestone|in[- ]review|about|around|approx\.?|roughly)\b(?:\s*[:=~\(\u2014]\s*|\s+-\s+|\s+)*(?:is|at|of|about|around|approx\.?|~)?\s*(-?\d+(?:\.\d+)?)\s*%/i
  )
  if (enPrefixMatch) return parseValid(enPrefixMatch[1])

  // 4. Tilde-prefixed approx percentage (~80%)
  const tildeMatch = cleaned.match(/~\s*(-?\d+(?:\.\d+)?)\s*%/)
  if (tildeMatch) return parseValid(tildeMatch[1])

  // 5. Percentage followed by completion word (e.g. "100% Done", "75% complete")
  const enSuffixMatch = cleaned.match(
    /(-?\d+(?:\.\d+)?)\s*%\s*(?:done|complete(?:d)?|finished|progress|overall|ready)\b/i
  )
  if (enSuffixMatch) return parseValid(enSuffixMatch[1])

  // 6. Parenthesized or bracketed percentage in structured labels (worktree.comment / taskTitle / activityTitle)
  if (allowBareBrackets) {
    const bracketMatch = cleaned.match(/[\(\[]\s*(-?\d+(?:\.\d+)?)\s*%(?:\s+[a-zA-Z]+)?\s*[\)\]]/)
    if (bracketMatch) return parseValid(bracketMatch[1])
  }

  return null
}

export type ProgressExtractionSources = {
  comment?: string | null
  lastAssistantMessage?: string | null
  taskTitle?: string | null
  activityTitle?: string | null
}

export function extractProgressPercentage(
  sources: ProgressExtractionSources | string | null | undefined
): { progressPct: number | null; progressSource: string | null } {
  if (!sources) return { progressPct: null, progressSource: null }
  if (typeof sources === 'string') {
    const pct = extractProgressFromText(sources, true)
    return { progressPct: pct, progressSource: pct !== null ? 'text' : null }
  }
  const candidates: Array<{ key: string; text: string | null | undefined; allowBareBrackets: boolean }> = [
    { key: 'worktree.comment', text: sources.comment, allowBareBrackets: true },
    { key: 'agent.lastAssistantMessage', text: sources.lastAssistantMessage, allowBareBrackets: false },
    { key: 'agent.taskTitle', text: sources.taskTitle, allowBareBrackets: true },
    { key: 'agent.activity', text: sources.activityTitle, allowBareBrackets: true }
  ]
  for (const c of candidates) {
    const pct = extractProgressFromText(c.text, c.allowBareBrackets)
    if (pct !== null) {
      return { progressPct: pct, progressSource: c.key }
    }
  }
  return { progressPct: null, progressSource: null }
}

export function isWorkerStalled(
  state: WorkerNodeInfo['state'] | string | null | undefined,
  lastActivityAt: number | null | undefined,
  nowMs = Date.now()
): boolean {
  if (state !== 'working') return false
  if (typeof lastActivityAt !== 'number' || !Number.isFinite(lastActivityAt) || lastActivityAt <= 0) return false
  return nowMs - lastActivityAt >= STALL_THRESHOLD_MS
}

function maxHostMetricSaturation(m: HostMetrics | null | undefined): { metric: string; pct: number } | null {
  if (!m) return null
  const checks: Array<{ metric: string; pct: number }> = [
    { metric: 'CPU', pct: m.cpuPct },
    { metric: 'RAM', pct: m.ramPct },
    { metric: 'DISK', pct: m.diskPct }
  ]
  if (m.gpu) {
    checks.push({ metric: 'GPU', pct: m.gpu.utilPct })
    if (m.gpu.vramTotalMiB > 0) {
      checks.push({ metric: 'VRAM', pct: Math.round((m.gpu.vramUsedMiB / m.gpu.vramTotalMiB) * 100) })
    }
  }
  let worst: { metric: string; pct: number } | null = null
  for (const c of checks) {
    if (Number.isFinite(c.pct) && (!worst || c.pct > worst.pct)) worst = c
  }
  return worst
}

export function diffSnapshotOpsFeed(
  prevSnap: HqSnapshot | null,
  nextSnap: HqSnapshot,
  existingFeed: HqOpsFeedEntry[] = [],
  nowMs = Date.now(),
  workersOverride?: { prevWorkers?: WorkerNodeInfo[]; nextWorkers?: WorkerNodeInfo[] }
): HqOpsFeedEntry[] {
  if (!prevSnap) {
    return existingFeed.slice(0, 60)
  }

  const additions: HqOpsFeedEntry[] = []
  let seq = 0
  const mkEntry = (
    severity: HqOpsFeedEntry['severity'],
    category: HqOpsFeedEntry['category'],
    message: string,
    extra?: Partial<HqOpsFeedEntry>
  ) => {
    seq += 1
    additions.push({
      id: `ops_${nowMs}_${seq}`,
      ts: nowMs,
      severity,
      category,
      message,
      ...extra
    })
  }

  // 1. Worker / job transitions (diff full untrimmed worker lists when supplied)
  const prevWorkerList = workersOverride?.prevWorkers ?? prevSnap.workers ?? []
  const nextWorkerList = workersOverride?.nextWorkers ?? nextSnap.workers ?? []
  const prevWorkers = new Map(prevWorkerList.map((w) => [w.id, w]))
  for (const w of nextWorkerList) {
    const pw = prevWorkers.get(w.id)
    const hostLabel = w.host ? w.host.toUpperCase() : 'LOCAL'
    const baseExtra: Partial<HqOpsFeedEntry> = {
      host: w.host,
      bot: w.bot,
      workerId: w.id,
      workspaceId: w.workspaceId,
      dispatchId: w.dispatchId ?? null
    }
    if (!pw && w.state === 'working') {
      mkEntry('info', 'job', `JOB STARTED · ${w.title} on ${hostLabel}`, baseExtra)
    } else if (pw && pw.state !== w.state) {
      if (w.state === 'working') {
        mkEntry('info', 'job', `JOB STARTED · ${w.title} on ${hostLabel}`, baseExtra)
      } else if (w.state === 'succeeded') {
        mkEntry('ok', 'job', `JOB SUCCEEDED · ${w.title} on ${hostLabel}`, baseExtra)
      } else if (w.state === 'failed') {
        mkEntry('crit', 'job', `JOB FAILED · ${w.title} on ${hostLabel}`, baseExtra)
      } else if (w.state === 'permission') {
        mkEntry('warn', 'job', `PERMISSION NEEDED · ${w.title} on ${hostLabel}`, baseExtra)
      } else if (w.state === 'stopped') {
        mkEntry('warn', 'job', `JOB STOPPED · ${w.title} on ${hostLabel}`, baseExtra)
      }
    }
    if (w.stalled && !pw?.stalled) {
      mkEntry('warn', 'job', `JOB STALLED · ${w.title} on ${hostLabel} (inactive >=30m)`, baseExtra)
    }
  }

  // 2. Bot state transitions (idle <-> working)
  const prevBots = new Map((prevSnap.bots || []).map((b) => [b.name, b]))
  for (const b of nextSnap.bots || []) {
    const pb = prevBots.get(b.name)
    if (!pb) continue
    if (pb.state !== 'working' && b.state === 'working') {
      mkEntry('info', 'bot', `BOT ACTIVE · ${b.name} started working`, { host: b.botHost, bot: b.name, workspaceId: b.workspaceId })
    } else if (pb.state === 'working' && b.state !== 'working') {
      mkEntry('ok', 'bot', `BOT IDLE · ${b.name} finished active run`, { host: b.botHost, bot: b.name, workspaceId: b.workspaceId })
    }
  }

  // 3. Needs-you transitions
  const prevNy = new Map((prevSnap.needsYou || []).map((ny) => [ny.id, ny]))
  const nextNy = new Map((nextSnap.needsYou || []).map((ny) => [ny.id, ny]))
  for (const ny of nextSnap.needsYou || []) {
    if (!prevNy.has(ny.id)) {
      mkEntry('warn', 'needs_you', `NEED ME · ${ny.bot}: ${ny.title}`, {
        host: ny.host,
        bot: ny.bot,
        workspaceId: ny.workspaceId
      })
    }
  }
  for (const ny of prevSnap.needsYou || []) {
    if (!nextNy.has(ny.id)) {
      mkEntry('ok', 'needs_you', `RESOLVED · ${ny.bot}: ${ny.title}`, {
        host: ny.host,
        bot: ny.bot,
        workspaceId: ny.workspaceId
      })
    }
  }

  // 4. Host online/offline & saturation transitions
  const prevHosts = new Map((prevSnap.hosts || []).map((h) => [h.id, h]))
  for (const h of nextSnap.hosts || []) {
    const ph = prevHosts.get(h.id)
    if (ph) {
      if (ph.online && !h.online) {
        mkEntry('crit', 'host', `HOST OFFLINE · ${h.label}`, { host: h.id })
      } else if (!ph.online && h.online) {
        mkEntry('ok', 'host', `HOST RECOVERED · ${h.label}`, { host: h.id })
      }
      const prevMax = maxHostMetricSaturation(ph.metrics)
      const nextMax = maxHostMetricSaturation(h.metrics)
      if (nextMax && nextMax.pct >= 85 && (!prevMax || prevMax.pct < 85 || (nextMax.pct >= 93 && prevMax.pct < 93))) {
        mkEntry(
          nextMax.pct >= 93 ? 'crit' : 'warn',
          'host',
          `HOST SATURATION · ${h.label} ${nextMax.metric} at ${nextMax.pct}%`,
          { host: h.id }
        )
      }
      if (nextSnap.rex?.rexAvailable && nextSnap.rex.mode !== 'off') {
        const prevErr = ph.rex?.oscCounts?.error ?? 0
        const nextErr = h.rex?.oscCounts?.error ?? 0
        if (nextErr > prevErr) {
          const errRec =
            h.rex?.records?.find((r) => r.state === 'error') ||
            h.rex?.blocks?.find((b) => b.oscState === 'error')
          const errLabel =
            (errRec && 'title' in errRec ? errRec.title : undefined) ||
            (errRec && 'oscTitle' in errRec ? errRec.oscTitle : undefined) ||
            (errRec && 'sessionLabel' in errRec ? errRec.sessionLabel : undefined) ||
            (errRec && 'label' in errRec ? errRec.label : undefined) ||
            'Rex Terminal'
          mkEntry('crit', 'host', `REX OSC ERROR · ${errLabel} on ${h.label}`, { host: h.id })
        }
      }
    }
  }

  if (additions.length === 0) return existingFeed.slice(0, 60)
  return [...additions, ...existingFeed].slice(0, 60)
}

export function formatWorktreeTitle(
  displayName?: string | null,
  repo?: string | null,
  branch?: string | null,
  fallback = 'workspace'
): string {
  const cleanBranch = branch ? branch.replace(/^refs\/heads\//, '').trim() : ''
  const dn = (displayName || '').trim()
  const rp = (repo || '').trim()
  const base = dn || cleanBranch || rp || fallback
  if (
    rp &&
    base &&
    rp.toLowerCase() !== base.toLowerCase() &&
    (/^(?:main|master|develop|dev|staging|prod|release)$/i.test(base) || (cleanBranch && base === cleanBranch))
  ) {
    return `${rp} / ${base}`
  }
  return base
}

export function shortBotLabel(name: string): string {
  const words = name.trim().split(/\s+/)
  if (words.length >= 3) {
    const prefix = words[0].slice(0, 3).toUpperCase()
    const tail = words[words.length - 1]
    return `${prefix} ${tail}`
  }
  if (words.length === 2 && words[0].length > 5 && !/^copilot$/i.test(words[1])) {
    return `${words[0].slice(0, 3).toUpperCase()} ${words[1]}`
  }
  return name.length > 16 ? `${name.slice(0, 15)}…` : name
}

export function mapWorkerState(
  rawState: string | undefined,
  liveness?: string,
  agentState?: string
): WorkerNodeInfo['state'] {
  if (agentState === 'working' || rawState === 'working') return 'working'
  if (rawState === 'permission' || rawState === 'blocked' || agentState === 'blocked') return 'permission'
  if (rawState === 'succeeded' || rawState === 'done') return 'succeeded'
  if (rawState === 'failed') return 'failed'
  if (rawState === 'stopped') return 'stopped'
  if (
    liveness === 'live' &&
    rawState !== 'inactive' &&
    rawState !== 'idle' &&
    rawState !== 'succeeded' &&
    rawState !== 'done' &&
    rawState !== 'failed' &&
    rawState !== 'stopped'
  ) {
    return 'working'
  }
  return 'idle'
}

function normalizeNeedsYouText(raw: string | null | undefined, maxLen = 110): string | null {
  const s = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!s) return null
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s
}

function extractNeedsYouQuestion(q: RawNeedsYouItem['question']): { question: string | null; replyCount: number } {
  if (!q) return { question: null, replyCount: 0 }
  if (typeof q === 'string') {
    return { question: normalizeNeedsYouText(q, 110), replyCount: 0 }
  }
  const decisions = Array.isArray(q.decisions) ? q.decisions : []
  const replyCount = decisions.reduce(
    (acc, d) => acc + (Array.isArray(d?.replies) ? d.replies.length : 0),
    0
  )
  const firstDecQ = decisions[0]?.question
  if (typeof firstDecQ === 'string' && firstDecQ.trim()) {
    return { question: normalizeNeedsYouText(firstDecQ, 110), replyCount }
  }
  if (typeof q.gist === 'string' && q.gist.trim()) {
    return { question: normalizeNeedsYouText(q.gist, 110), replyCount }
  }
  if (typeof q.text === 'string' && q.text.trim()) {
    const firstLine = q.text.split(/\r?\n/).map((line) => line.trim()).find(Boolean)
    if (firstLine) return { question: normalizeNeedsYouText(firstLine, 110), replyCount }
  }
  return { question: null, replyCount }
}

function extractEndpointHost(endpoint: string | undefined): string | null {
  if (!endpoint) return null
  const bracketed = endpoint.match(/^(?:wss?|https?):\/\/\[([^\]]+)\]/i)
  if (bracketed?.[1]) return bracketed[1]
  const m = endpoint.match(/^(?:wss?|https?):\/\/([^:/]+)/i)
  return m?.[1] || null
}

export function collectLocalNetworkIps(): Set<string> {
  const ips = new Set<string>()
  try {
    const ifaces = os.networkInterfaces()
    for (const entries of Object.values(ifaces || {})) {
      if (!Array.isArray(entries)) continue
      for (const info of entries) {
        if (!info || info.internal || !info.address) continue
        const clean = String(info.address).trim().replace(/%.*$/, '').toLowerCase()
        if (clean) ips.add(clean)
      }
    }
  } catch {
    // ignore network interface probe failures
  }
  return ips
}

function cleanLocalHostLabel(): string {
  const hn = (os.hostname() || 'LOCAL').replace(/\.local$/i, '').replace(/['’]/g, '')
  return hn.toUpperCase().slice(0, 18) || 'LOCAL'
}

function formatHostSpecs(m: HostMetrics | null, fallbackOs = 'Host'): string {
  if (!m) return fallbackOs
  const parts: string[] = []
  if (m.cores) parts.push(`${m.cores}C`)
  if (m.ramTotalGb) parts.push(`${Math.round(m.ramTotalGb)}GB`)
  if (m.gpu?.name) parts.push(m.gpu.name)
  else if (m.osName) parts.push(m.osName)
  return parts.join(' · ') || fallbackOs
}

type RawBot = {
  id?: string
  name?: string
  agent?: string
  paused?: boolean
  chats?: { count?: number }
}

type RawEnv = {
  id?: string
  name?: string
  runtimeId?: string
  endpoints?: { endpoint?: string }[]
}

function truncateInspectText(raw: unknown, maxLen: number): string | null {
  if (raw === null || raw === undefined) return null
  const s = String(raw).trim()
  if (!s) return null
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s
}

function mapWorkerShowDetail(raw: unknown): WorkerShowDetail | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const w = (
    obj.worker && typeof obj.worker === 'object'
      ? obj.worker
      : (obj.dispatch && typeof obj.dispatch === 'object' ? obj.dispatch : obj)
  ) as Record<string, unknown>
  if (!w || typeof w !== 'object') return null
  const hasAny = Boolean(
    w.dispatchId || w.taskId || w.runId || w.state || w.stage || w.liveness || w.terminal || w.workspace
  )
  if (!hasAny) return null
  const termObj = w.terminal && typeof w.terminal === 'object' ? (w.terminal as Record<string, unknown>) : null
  const termHandle = typeof w.terminal === 'string'
    ? w.terminal
    : (typeof termObj?.handle === 'string' ? termObj.handle : null)
  const termState = typeof w.terminalState === 'string'
    ? w.terminalState
    : (typeof termObj?.state === 'string'
        ? termObj.state
        : (typeof termObj?.status === 'string' ? termObj.status : null))
  const obs = w.observation && typeof w.observation === 'object' ? (w.observation as Record<string, unknown>) : null
  const agentWait = obs?.agentWait
  const agentWaitObj = agentWait && typeof agentWait === 'object' ? (agentWait as Record<string, unknown>) : null
  const waiting = typeof w.waitingOnHuman === 'string'
    ? w.waitingOnHuman
    : (typeof agentWait === 'string'
        ? agentWait
        : (typeof agentWaitObj?.summary === 'string'
            ? agentWaitObj.summary
            : (typeof agentWaitObj?.kind === 'string' ? agentWaitObj.kind : null)))
  const coordObj = w.coordinatedFrom && typeof w.coordinatedFrom === 'object'
    ? (w.coordinatedFrom as Record<string, unknown>)
    : null
  const coordinated = typeof w.coordinatedFrom === 'string'
    ? w.coordinatedFrom
    : (typeof coordObj?.label === 'string'
        ? coordObj.label
        : (typeof coordObj?.address === 'string' ? coordObj.address : null))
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

function mapBotChatsPreview(raw: unknown): BotChatPreview[] {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
  const list = Array.isArray(obj?.chats) ? obj.chats : (Array.isArray(raw) ? raw : [])
  return list
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object' && !(c as Record<string, unknown>).closed))
    .sort((a, b) => (Number(b.lastActivityAt) || 0) - (Number(a.lastActivityAt) || 0))
    .slice(0, 3)
    .map((c, idx) => {
      const askedObj = c.lastAsked && typeof c.lastAsked === 'object' ? (c.lastAsked as Record<string, unknown>) : null
      const saidObj = c.lastSaid && typeof c.lastSaid === 'object' ? (c.lastSaid as Record<string, unknown>) : null
      const askedRaw = typeof c.lastAsked === 'string' ? c.lastAsked : (typeof askedObj?.text === 'string' ? askedObj.text : null)
      const saidRaw = typeof c.lastSaid === 'string' ? c.lastSaid : (typeof saidObj?.text === 'string' ? saidObj.text : null)
      const item: BotChatPreview = {
        id: String(c.id || `chat-${idx}`),
        title: truncateInspectText(c.title || c.id || 'Chat', 140) || 'Chat',
        lastActivityAt: typeof c.lastActivityAt === 'number' ? c.lastActivityAt : null,
        lastAsked: truncateInspectText(askedRaw, 360),
        lastSaid: truncateInspectText(saidRaw, 420)
      }
      if (typeof c.home === 'boolean') item.home = c.home
      return item
    })
}

function isFolderWorkspaceId(id: string | null | undefined): boolean {
  return Boolean(id && (id.startsWith('folder:') || id.includes(':folder:')))
}

function parseValidChatId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (
    trimmed.length < 1 ||
    trimmed.length > 160 ||
    trimmed.startsWith('-') ||
    /[\x00-\x1f\x7f]/.test(trimmed) ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$/.test(trimmed)
  ) {
    return null
  }
  return trimmed
}

function isValidCliBotName(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  return (
    trimmed.length >= 1 &&
    trimmed.length <= 120 &&
    !trimmed.startsWith('-') &&
    !/[\x00-\x1f\x7f]/.test(trimmed)
  )
}

function isValidCliHost(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  return (
    trimmed.length >= 1 &&
    trimmed.length <= 120 &&
    !trimmed.startsWith('-') &&
    !/[\x00-\x1f\x7f]/.test(trimmed) &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(trimmed)
  )
}

function parseValidBotUuid(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)
    ? trimmed.toLowerCase()
    : null
}

function parsePositiveItemNumber(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isInteger(raw) && raw > 0 && raw <= 1_000_000_000
    ? raw
    : null
}

function extractNeedsYouDetailFromItemShow(
  rawShow: unknown,
  fallbackHost: HostId,
  fallbackBotName?: string | null,
  fallbackItem?: NeedsYouItem | null
): NeedsYouInspectDetail | null {
  const obj = rawShow && typeof rawShow === 'object' ? (rawShow as Record<string, unknown>) : null
  if (!obj) return null
  const item = obj.item && typeof obj.item === 'object' ? (obj.item as Record<string, unknown>) : obj
  const hasIdentity =
    typeof item.number === 'number' ||
    typeof item.title === 'string' ||
    typeof item.uid === 'string' ||
    typeof item.id === 'string'
  if (!hasIdentity) return null

  const events = Array.isArray(obj.events) ? obj.events : []
  const options: NeedsYouInspectOption[] = []
  let questionText: string | null = null

  const rawQ = item.question
  let targetEventId: string | null = null
  if (typeof rawQ === 'string' && rawQ.trim()) {
    questionText = truncateInspectText(rawQ, 900)
  } else if (rawQ && typeof rawQ === 'object') {
    const qObj = rawQ as Record<string, unknown>
    if (typeof qObj.eventId === 'string' && qObj.eventId) targetEventId = qObj.eventId
    const decisions = Array.isArray(qObj.decisions) ? qObj.decisions : []
    const firstDec = decisions[0] && typeof decisions[0] === 'object' ? (decisions[0] as Record<string, unknown>) : null
    if (firstDec) {
      if (typeof firstDec.question === 'string' && firstDec.question.trim()) {
        questionText = truncateInspectText(firstDec.question, 900)
      }
      const replies = Array.isArray(firstDec.replies) ? firstDec.replies : []
      for (const rep of replies) {
        if (!rep || typeof rep !== 'object') continue
        const r = rep as Record<string, unknown>
        const label = typeof r.label === 'string' ? r.label.trim() : ''
        if (!label) continue
        const detail = typeof r.detail === 'string' && r.detail.trim()
          ? truncateInspectText(r.detail, 260)
          : (typeof r.description === 'string' && r.description.trim() ? truncateInspectText(r.description, 260) : null)
        options.push({
          label,
          ...(detail ? { detail } : {}),
          ...(r.recommended === true ? { recommended: true } : {})
        })
      }
    }
    if (!questionText) {
      if (typeof qObj.text === 'string' && qObj.text.trim()) {
        questionText = truncateInspectText(qObj.text, 900)
      } else if (typeof qObj.gist === 'string' && qObj.gist.trim()) {
        questionText = truncateInspectText(qObj.gist, 900)
      }
    }
  }

  let matchedAsk: Record<string, unknown> | null = null
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i]
    if (!ev || typeof ev !== 'object') continue
    const eObj = ev as Record<string, unknown>
    const data = eObj.data && typeof eObj.data === 'object' ? (eObj.data as Record<string, unknown>) : null
    const ask = data?.ask && typeof data.ask === 'object' ? (data.ask as Record<string, unknown>) : null
    if (!ask) continue
    if (targetEventId && eObj.id === targetEventId) {
      matchedAsk = ask
      break
    }
    if (!matchedAsk) matchedAsk = ask
  }

  if (matchedAsk) {
    const askQs = Array.isArray(matchedAsk.questions) ? matchedAsk.questions : []
    const firstAskQ = askQs[0] && typeof askQs[0] === 'object' ? (askQs[0] as Record<string, unknown>) : null
    if (!questionText) {
      if (typeof firstAskQ?.question === 'string' && firstAskQ.question.trim()) {
        questionText = truncateInspectText(firstAskQ.question, 900)
      } else if (typeof matchedAsk.question === 'string' && matchedAsk.question.trim()) {
        questionText = truncateInspectText(matchedAsk.question, 900)
      } else if (typeof matchedAsk.text === 'string' && matchedAsk.text.trim()) {
        questionText = truncateInspectText(matchedAsk.text, 900)
      }
    }
    const rawAskOpts = Array.isArray(firstAskQ?.options)
      ? firstAskQ.options
      : (Array.isArray(firstAskQ?.replies) ? firstAskQ.replies : [])
    if (options.length === 0) {
      for (const opt of rawAskOpts) {
        if (!opt || typeof opt !== 'object') continue
        const o = opt as Record<string, unknown>
        const label = typeof o.label === 'string'
          ? o.label.trim()
          : (typeof o.title === 'string' ? o.title.trim() : '')
        if (!label) continue
        const detail = typeof o.description === 'string' && o.description.trim()
          ? truncateInspectText(o.description, 260)
          : (typeof o.detail === 'string' && o.detail.trim() ? truncateInspectText(o.detail, 260) : null)
        options.push({
          label,
          ...(detail ? { detail } : {}),
          ...(o.recommended === true ? { recommended: true } : {})
        })
      }
    } else if (rawAskOpts.length > 0) {
      for (const existing of options) {
        if (existing.detail) continue
        const matchOpt = rawAskOpts.find((opt) => {
          if (!opt || typeof opt !== 'object') return false
          const o = opt as Record<string, unknown>
          const lbl = typeof o.label === 'string' ? o.label.trim() : (typeof o.title === 'string' ? o.title.trim() : '')
          return lbl.toLowerCase() === existing.label.toLowerCase()
        }) as Record<string, unknown> | undefined
        if (matchOpt) {
          const det = typeof matchOpt.description === 'string' && matchOpt.description.trim()
            ? truncateInspectText(matchOpt.description, 260)
            : (typeof matchOpt.detail === 'string' && matchOpt.detail.trim() ? truncateInspectText(matchOpt.detail, 260) : null)
          if (det) existing.detail = det
        }
      }
    }
  }

  const chatObj = item.chat && typeof item.chat === 'object' ? (item.chat as Record<string, unknown>) : null
  const ownerObj = item.owner && typeof item.owner === 'object' ? (item.owner as Record<string, unknown>) : null
  const bot =
    (typeof item.bot === 'string' && item.bot.trim())
      ? item.bot.trim()
      : (typeof ownerObj?.name === 'string' && ownerObj.name.trim())
        ? ownerObj.name.trim()
        : (fallbackItem?.bot || fallbackBotName || 'Bot')
  const num = typeof item.number === 'number' ? item.number : (fallbackItem?.number ?? null)
  const id = String(item.uid || item.id || fallbackItem?.id || (num !== null ? `item-${num}` : `${bot}-item`))
  const title = truncateInspectText(item.title, 180) || fallbackItem?.title || 'Needs your decision'
  const doneMeans = typeof item.doneMeans === 'string' && item.doneMeans.trim()
    ? truncateInspectText(item.doneMeans, 420)
    : null
  const chatId =
    (typeof item.chatId === 'string' && item.chatId) ||
    (typeof chatObj?.id === 'string' && chatObj.id) ||
    fallbackItem?.chatId ||
    null
  const chatTitle =
    (typeof item.chatTitle === 'string' && item.chatTitle) ||
    (typeof chatObj?.title === 'string' && chatObj.title) ||
    fallbackItem?.chatTitle ||
    null
  const updatedAt =
    typeof item.updatedAt === 'number'
      ? item.updatedAt
      : (typeof item.lastActivityAt === 'number' ? item.lastActivityAt : (fallbackItem?.updatedAt ?? null))
  const replyCount = options.length > 0
    ? options.length
    : (typeof item.replyCount === 'number' ? item.replyCount : (fallbackItem?.replyCount ?? 0))

  return {
    id,
    kind: 'item',
    number: num,
    bot,
    host: fallbackItem?.host || fallbackHost,
    title,
    question: questionText ?? fallbackItem?.question ?? null,
    ...(doneMeans ? { doneMeans } : {}),
    chatId,
    chatTitle,
    replyCount,
    ...(options.length > 0 ? { options } : {}),
    updatedAt
  }
}

function extractTerminalTail(termRes: unknown): { terminalStatus: string | null; terminalTail: string[] } {
  const obj = termRes && typeof termRes === 'object' ? (termRes as Record<string, unknown>) : null
  const term = obj?.terminal && typeof obj.terminal === 'object' ? (obj.terminal as Record<string, unknown>) : null
  const terminalStatus = typeof term?.status === 'string' ? term.status : null
  const rawTail = Array.isArray(term?.tail)
    ? term.tail
    : (typeof term?.tail === 'string' ? term.tail.split(/\r?\n/) : [])
  const nonEmpty = rawTail
    .map((line) => String(line ?? ''))
    .filter((line) => line.trim().length > 0)
    .slice(-40)
  const MAX_BYTES = 8 * 1024
  const kept: string[] = []
  let bytes = 0
  for (let i = nonEmpty.length - 1; i >= 0; i--) {
    let line = nonEmpty[i]
    const lineBytes = Buffer.byteLength(line, 'utf8') + 1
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

const VALID_REX_OSC_STATES = new Set<RexOscState>(['idle', 'working', 'done', 'blocked', 'error'])
const VALID_REX_OSC_KINDS = new Set<RexOscKind>(['permission', 'question', 'auth'])

export function isValidRexId(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (trimmed.length < 1 || trimmed.length > 128) return false
  if (trimmed.startsWith('-')) return false
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return false
  return /^[a-zA-Z0-9][a-zA-Z0-9:._-]{0,127}$/.test(trimmed)
}

export function normalizeRexPwdPath(rawPwd: unknown): string | null {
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

export function normalizePathForMatch(rawPath: unknown): string {
  const normalized = normalizeRexPwdPath(rawPath)
  return normalized ? normalized : ''
}

export function normalizeRexOscState(raw: unknown): RexOscState {
  if (typeof raw !== 'string') return 'idle'
  const lower = raw.trim().toLowerCase()
  return VALID_REX_OSC_STATES.has(lower as RexOscState) ? (lower as RexOscState) : 'idle'
}

export function normalizeRexOscKind(raw: unknown): RexOscKind | null {
  if (typeof raw !== 'string') return null
  const lower = raw.trim().toLowerCase()
  return VALID_REX_OSC_KINDS.has(lower as RexOscKind) ? (lower as RexOscKind) : null
}

function parseOscProgressVal(raw: unknown): number | null {
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN
  if (!Number.isFinite(num) || num < 0 || num > 100) return null
  return Math.round(num)
}

function parseOscColonPairsString(
  rawStr: string,
  ctx: { blockId: string; blockLabel?: string | null; sessionId: string; sessionLabel?: string | null; cwd?: string | null }
): RexProgramStatusRecord[] {
  const trimmed = rawStr.trim()
  if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) return []
  const parts = trimmed.split(/[;:]/).map((s) => s.trim()).filter(Boolean)
  if (parts.length === 0) return []

  const kv: Record<string, string> = {}
  let positionalState: RexOscState | null = null
  let positionalKind: RexOscKind | null = null
  let positionalProgress: number | null = null

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    const eq = part.indexOf('=')
    if (eq > 0) {
      const k = part.slice(0, eq).trim().toLowerCase()
      const v = part.slice(eq + 1).trim()
      if (k && v) kv[k] = v
      continue
    }
    const lower = part.toLowerCase()
    if (
      (lower === 'state' || lower === 'kind' || lower === 'progress' || lower === 'app' || lower === 'title' || lower === 'msg' || lower === 'id') &&
      i + 1 < parts.length
    ) {
      kv[lower] = parts[i + 1].trim()
      i += 1
      continue
    }
    if (!positionalState && VALID_REX_OSC_STATES.has(lower as RexOscState)) {
      positionalState = lower as RexOscState
    } else if (!positionalKind && VALID_REX_OSC_KINDS.has(lower as RexOscKind)) {
      positionalKind = lower as RexOscKind
    } else if (positionalProgress === null && /^\d{1,3}$/.test(lower)) {
      positionalProgress = parseOscProgressVal(lower)
    }
  }

  const rawState = kv.state ?? positionalState
  if (typeof rawState !== 'string' || !VALID_REX_OSC_STATES.has(rawState.trim().toLowerCase() as RexOscState)) {
    return []
  }

  const state = rawState.trim().toLowerCase() as RexOscState
  const kind = normalizeRexOscKind(kv.kind ?? positionalKind)
  const progress = parseOscProgressVal(kv.progress ?? kv.pct ?? positionalProgress)
  return [
    {
      id: kv.id || null,
      blockId: ctx.blockId,
      blockLabel: ctx.blockLabel ?? null,
      sessionId: ctx.sessionId,
      sessionLabel: ctx.sessionLabel ?? null,
      state,
      kind,
      progress,
      app: kv.app || null,
      title: kv.title || null,
      msg: kv.msg || null,
      cwd: ctx.cwd ?? null,
      updatedAt: null
    }
  ]
}

export function parseRexProgramStatusRecords(
  raw: unknown,
  ctx?: { blockId?: string; blockLabel?: string | null; sessionId?: string; sessionLabel?: string | null; cwd?: string | null }
): RexProgramStatusRecord[] {
  const safeCtx = {
    blockId: ctx?.blockId || '',
    blockLabel: ctx?.blockLabel ?? null,
    sessionId: ctx?.sessionId || '',
    sessionLabel: ctx?.sessionLabel ?? null,
    cwd: ctx?.cwd ?? null
  }
  if (raw === null || raw === undefined) return []
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) return []
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return parseRexProgramStatusRecords(JSON.parse(trimmed), safeCtx)
      } catch {
        return []
      }
    }
    return parseOscColonPairsString(trimmed, safeCtx)
  }
  if (typeof raw !== 'object') return []

  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { records?: unknown }).records)
      ? ((raw as { records: unknown[] }).records)
      : []

  const out: RexProgramStatusRecord[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.state !== 'string' || !rec.state.trim()) continue
    const state = normalizeRexOscState(rec.state)
    const kind = normalizeRexOscKind(rec.kind)
    const progress = parseOscProgressVal(rec.progress)
    const app =
      typeof rec.effective_app === 'string' && rec.effective_app.trim()
        ? rec.effective_app.trim()
        : (typeof rec.app === 'string' && rec.app.trim() ? rec.app.trim() : null)
    const title = typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim().slice(0, 140) : null
    const msg = typeof rec.msg === 'string' && rec.msg.trim() ? rec.msg.trim().slice(0, 220) : null
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 120) : null
    const updatedAt = typeof rec.updated_at === 'string' && rec.updated_at.trim() ? rec.updated_at.trim() : null
    out.push({
      id,
      blockId: safeCtx.blockId,
      blockLabel: safeCtx.blockLabel,
      sessionId: safeCtx.sessionId,
      sessionLabel: safeCtx.sessionLabel,
      state,
      kind,
      progress,
      app,
      title,
      msg,
      cwd: safeCtx.cwd,
      updatedAt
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

export function stripAnsiEscapes(rawText: string): string {
  if (!rawText) return ''
  return rawText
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

export function redactRexSecrets(rawText: string): string {
  if (!rawText) return ''
  return rawText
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

export function sanitizeRexTailLines(rawText: unknown, maxLines = 3): string[] {
  if (typeof rawText !== 'string' || !rawText) return []
  const limit = Math.max(0, Math.floor(maxLines))
  if (limit === 0) return []
  const stripped = stripAnsiEscapes(rawText)
  const rawLines = stripped.split('\n').map((l) => l.replace(/\s+$/, ''))
  while (rawLines.length > 0 && rawLines[rawLines.length - 1].trim() === '') {
    rawLines.pop()
  }
  const nonEmpty = rawLines.filter((l) => l.trim().length > 0)
  if (nonEmpty.length === 0) return []
  return nonEmpty.slice(-limit).map((line) => {
    const clean = redactRexSecrets(line).replace(/\s+$/, '')
    return clean.length > 160 ? `${clean.slice(0, 159)}…` : clean
  })
}

export function rexOscStateRank(state: RexOscState | null | undefined): number {
  if (state === 'blocked') return 5
  if (state === 'error') return 4
  if (state === 'working') return 3
  if (state === 'done') return 2
  if (state === 'idle') return 1
  return 0
}

export function pickPrimaryRexStatusRecord(records: RexProgramStatusRecord[]): RexProgramStatusRecord | null {
  if (!records.length) return null
  return [...records].sort((a, b) => rexOscStateRank(b.state) - rexOscStateRank(a.state))[0] || null
}

export function parseRexResumeRecords(raw: unknown): {
  trustedCount: number
  totalCount: number
  trusted: boolean | null
  rule: string | null
  cwd: string | null
} {
  if (!raw || typeof raw !== 'object') {
    return { trustedCount: 0, totalCount: 0, trusted: null, rule: null, cwd: null }
  }
  const records = Array.isArray((raw as { records?: unknown }).records)
    ? ((raw as { records: unknown[] }).records)
    : []
  let trustedCount = 0
  let totalCount = 0
  let chosenRec: Record<string, unknown> | null = null
  let firstRec: Record<string, unknown> | null = null
  for (const item of records) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    totalCount += 1
    if (rec.trusted === true) trustedCount += 1
    if (!firstRec) firstRec = rec
    if (rec.chosen === true && !chosenRec) chosenRec = rec
  }
  const picked = chosenRec || firstRec
  if (!picked) {
    return { trustedCount, totalCount, trusted: null, rule: null, cwd: null }
  }
  const trusted = typeof picked.trusted === 'boolean' ? picked.trusted : false
  const rule = trusted && typeof picked.rule === 'string' && picked.rule.trim() ? picked.rule.trim() : null
  const cwd = normalizeRexPwdPath(picked.cwd)
  return { trustedCount, totalCount, trusted, rule, cwd }
}

export function matchWorkerToRexBlock(
  worker: { id: string; dispatchId?: string | null; workspacePath?: string | null; rexBlockId?: string | null },
  blocks: RexBlockInfo[] | undefined | null
): RexBlockInfo | null {
  if (!Array.isArray(blocks) || blocks.length === 0) return null
  if (worker.rexBlockId) {
    return blocks.find((b) => b.blockId === worker.rexBlockId) || null
  }
  if (worker.dispatchId) {
    const byDisp = blocks.find((b) => b.label && b.label === worker.dispatchId)
    if (byDisp) return byDisp
  }
  if (worker.id) {
    const byWorkerId = blocks.find((b) => b.label && b.label === worker.id)
    if (byWorkerId) return byWorkerId
  }
  const wPath = normalizePathForMatch(worker.workspacePath)
  if (wPath) {
    const byCwd = blocks.find((b) => {
      const bCwd = normalizePathForMatch(b.cwd)
      return Boolean(bCwd && bCwd === wPath)
    })
    if (byCwd) return byCwd
  }
  return null
}

export function computeRexTokenSavings(stats: RexUsageStats): {
  tokenSavingsPct: number | null
  capturedTrimBytes: number
  estimatedRawBytes: number
  waitAvoidedTurns: number
  capturesCount: number
  failOnlyCapturesCount: number
} {
  const waitAvoidedTurns = Math.max(0, Math.round(stats.waitAvoidedTurns || 0))
  const capturesCount = Math.max(0, Math.round(stats.capturesCount || 0))
  const failOnlyCapturesCount = Math.max(0, Math.round(stats.failOnlyCapturesCount || 0))
  const capturedTrimBytes = Math.max(0, Math.round(stats.capturedTrimBytes || 0))
  const estimatedRawBytes = Math.max(0, Math.round(stats.estimatedRawBytes || 0))

  const actual = capturedTrimBytes + waitAvoidedTurns * 160
  const baseline = estimatedRawBytes + waitAvoidedTurns * 2400
  const tokenSavingsPct =
    (capturesCount === 0 && waitAvoidedTurns === 0) || baseline <= 0
      ? null
      : Math.max(0, Math.min(99, Math.round((1 - actual / baseline) * 100)))

  return {
    tokenSavingsPct,
    capturedTrimBytes,
    estimatedRawBytes,
    waitAvoidedTurns,
    capturesCount,
    failOnlyCapturesCount
  }
}

export function parseRsiEvalAuditJson(raw: unknown): RsiEvalMetrics | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  const fleet = obj.fleet && typeof obj.fleet === 'object' ? (obj.fleet as Record<string, unknown>) : null
  if (!fleet) return null

  const numOrNull = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null

  const tel = obj.telemetry && typeof obj.telemetry === 'object' ? (obj.telemetry as Record<string, unknown>) : null
  const orch = tel?.orchestration_db && typeof tel.orchestration_db === 'object'
    ? (tel.orchestration_db as Record<string, unknown>)
    : null
  let depthLe2Pct: number | null = null
  if (orch && typeof orch.bot_requests_total === 'number' && orch.bot_requests_total > 0 && typeof orch.bot_requests_depth_le_2 === 'number') {
    depthLe2Pct = Math.round((orch.bot_requests_depth_le_2 / orch.bot_requests_total) * 1000) / 10
  }

  return {
    available: true,
    generatedAt: typeof obj.generated_at === 'string' ? obj.generated_at : null,
    botCount: typeof fleet.bot_count === 'number' ? fleet.bot_count : undefined,
    controllability: numOrNull(fleet.avg_controllability),
    efficiency: numOrNull(fleet.avg_efficiency),
    tokenEconomy: numOrNull(fleet.avg_token_economy),
    composite: numOrNull(fleet.avg_composite),
    hardGateViolations: typeof fleet.hard_gate_violations_total === 'number' ? fleet.hard_gate_violations_total : 0,
    depthLe2Pct
  }
}

export function computeRexFleetOverview(params: {
  mode: RexIntegrationMode
  hosts: HostNodeInfo[]
  hostRexByHost: Map<HostId, HostRexTelemetry>
  usageStats: RexUsageStats
  rsiEval: RsiEvalMetrics | null
}): RexFleetOverview {
  const { mode, hosts, hostRexByHost, usageStats, rsiEval } = params
  if (mode === 'off') {
    return {
      mode: 'off',
      rexAvailable: false,
      enabledHosts: 0,
      totalHosts: hosts.length,
      totalSessions: 0,
      totalBlocks: 0,
      avgLatencyMs: null,
      maxLatencyMs: null,
      restoreTrustedCount: 0,
      restoreTotalCount: 0,
      restorePct: null,
      oscCounts: { working: 0, blocked: 0, done: 0, error: 0 },
      tokenSavingsPct: null,
      capturedTrimBytes: 0,
      estimatedRawBytes: 0,
      waitAvoidedTurns: 0,
      capturesCount: 0,
      failOnlyCapturesCount: 0,
      hosts: [],
      rsiEval: null
    }
  }

  let enabledHosts = 0
  let totalSessions = 0
  let totalBlocks = 0
  let restoreTrustedCount = 0
  let restoreTotalCount = 0
  const latencies: number[] = []
  const oscCounts = { working: 0, blocked: 0, done: 0, error: 0 }
  const hostRows: RexFleetOverview['hosts'] = []

  for (const h of hosts) {
    const r = hostRexByHost.get(h.id)
    if (r && r.available) {
      enabledHosts += 1
      totalSessions += r.sessionCount || 0
      totalBlocks += r.blockCount || 0
      restoreTrustedCount += r.restoreTrustedCount || 0
      restoreTotalCount += r.restoreTotalCount || 0
      oscCounts.working += r.oscCounts?.working || 0
      oscCounts.blocked += r.oscCounts?.blocked || 0
      oscCounts.done += r.oscCounts?.done || 0
      oscCounts.error += r.oscCounts?.error || 0
      if (typeof r.latencyMs === 'number' && Number.isFinite(r.latencyMs)) {
        latencies.push(r.latencyMs)
      }
      hostRows.push({
        hostId: h.id,
        label: h.label,
        available: true,
        version: r.version ?? null,
        sessionCount: r.sessionCount || 0,
        blockCount: r.blockCount || 0,
        latencyMs: typeof r.latencyMs === 'number' ? Math.round(r.latencyMs) : null,
        restorePct: r.restorePct ?? null,
        oscBlocked: r.oscCounts?.blocked || 0,
        oscWorking: r.oscCounts?.working || 0,
        oscError: r.oscCounts?.error || 0
      })
    } else {
      hostRows.push({
        hostId: h.id,
        label: h.label,
        available: false,
        version: null,
        sessionCount: 0,
        blockCount: 0,
        latencyMs: null,
        restorePct: null,
        oscBlocked: 0,
        oscWorking: 0,
        oscError: 0
      })
    }
  }

  const rexAvailable = enabledHosts > 0
  const avgLatencyMs = latencies.length > 0 ? Math.round(latencies.reduce((a, v) => a + v, 0) / latencies.length) : null
  const maxLatencyMs = latencies.length > 0 ? Math.round(Math.max(...latencies)) : null
  const restorePct = restoreTotalCount > 0 ? Math.round((restoreTrustedCount / restoreTotalCount) * 100) : null
  const savings = computeRexTokenSavings(usageStats)

  return {
    mode,
    rexAvailable,
    enabledHosts,
    totalHosts: hosts.length,
    totalSessions,
    totalBlocks,
    avgLatencyMs,
    maxLatencyMs,
    restoreTrustedCount,
    restoreTotalCount,
    restorePct,
    oscCounts,
    tokenSavingsPct: rexAvailable ? savings.tokenSavingsPct : null,
    capturedTrimBytes: rexAvailable ? savings.capturedTrimBytes : 0,
    estimatedRawBytes: rexAvailable ? savings.estimatedRawBytes : 0,
    waitAvoidedTurns: rexAvailable ? savings.waitAvoidedTurns : 0,
    capturesCount: rexAvailable ? savings.capturesCount : 0,
    failOnlyCapturesCount: rexAvailable ? savings.failOnlyCapturesCount : 0,
    hosts: rexAvailable ? hostRows : [],
    rsiEval: rexAvailable ? rsiEval : null
  }
}

let cachedRexBin: string | null | undefined
async function resolveRexBin(): Promise<string | null> {
  if (process.env.REX_BIN) {
    try {
      await fs.access(process.env.REX_BIN, fs.constants.X_OK)
      return process.env.REX_BIN
    } catch {
      return null
    }
  }
  if (cachedRexBin !== undefined) return cachedRexBin
  const candidates: string[] = []
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean)
  for (const dir of pathDirs) candidates.push(path.join(dir, 'rex'))
  candidates.push(
    path.join(os.homedir(), '.local', 'bin', 'rex'),
    '/opt/homebrew/bin/rex',
    '/usr/local/bin/rex',
    '/usr/bin/rex'
  )
  for (const c of candidates) {
    try {
      await fs.access(c, fs.constants.X_OK)
      cachedRexBin = c
      return c
    } catch {}
  }
  cachedRexBin = null
  return null
}

export function isRexGuiClient(
  client: { client_id?: unknown; info?: { kind?: unknown } | null; connection_state?: unknown } | null | undefined
): boolean {
  return Boolean(client && client.info?.kind === 'app' && client.connection_state !== 'lost')
}

export function isSafeWorkingDir(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  if (/[\x00-\x1f\x7f-\x9f]/.test(raw)) return false
  const trimmed = raw.trim()
  if (trimmed.length < 1 || trimmed.length > 512) return false
  if (trimmed.startsWith('-')) return false
  if (/[;|&$`<>(){}*?!'"]/.test(trimmed)) return false
  if (/(?:^|[\\/])\.\.(?:$|[\\/])/.test(trimmed)) return false
  if (trimmed.startsWith('~')) {
    return (trimmed === '~' || trimmed.startsWith('~/')) && !trimmed.includes('\\')
  }
  return (
    trimmed.startsWith('/') ||
    /^[a-zA-Z]:[\\/]/.test(trimmed) ||
    /^[a-zA-Z0-9._]/.test(trimmed)
  )
}

export function validateStrictDecisionText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  if (/[\r\n\x00-\x1f\x7f-\x9f]/.test(raw)) return null
  const trimmed = raw.trim()
  if (trimmed.length < 1 || trimmed.length > 240) return null
  return trimmed
}

export function sanitizeSingleLineInput(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return ''
  const limit = Math.max(1, Math.floor(maxLen))
  const noAnsi = stripAnsiEscapes(raw)
  const cleaned = noAnsi
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return ''
  return cleaned.length > limit ? cleaned.slice(0, limit).trim() : cleaned
}

export function sanitizeRexSessionLabel(raw: unknown, fallback = 'cmd-shell'): string {
  const cleaned = typeof raw === 'string'
    ? raw.trim().replace(/[^a-zA-Z0-9:._-]+/g, '-').replace(/^[-]+|[-]+$/g, '').slice(0, 48)
    : ''
  if (cleaned && isValidRexId(cleaned)) return cleaned
  return isValidRexId(fallback) ? fallback : 'cmd-shell'
}

export function posixSingleQuote(arg: string): string {
  return `'${arg.replace(/'/g, "'\"'\"'")}'`
}

export function buildSafeSshRexCommand(sshTarget: unknown, args: readonly string[]): { file: 'ssh'; args: string[] } | null {
  if (!isValidSshTarget(sshTarget)) return null
  const safeArgs = ['--autostart=false', '--timeout', '2s', ...args]
  if (!safeArgs.every((a) => typeof a === 'string' && !/[\x00-\x1f\x7f-\x9f]/.test(a))) return null
  const quoted = safeArgs.map((a) => posixSingleQuote(a)).join(' ')
  const cmd = `PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"; REX=$(command -v rex 2>/dev/null); [ -n "$REX" ] && "$REX" ${quoted}`
  return {
    file: 'ssh',
    args: [
      '-o', 'BatchMode=yes',
      '-o', 'ConnectTimeout=2',
      '-o', 'ControlMaster=auto',
      '-o', 'ControlPersist=120',
      '-o', 'ControlPath=/tmp/orca-hq-ssh-%C',
      '--',
      sshTarget,
      cmd
    ]
  }
}

export function buildRexSshExecArgs(sshTarget: unknown, args: readonly string[]): { file: 'ssh'; args: string[] } | null {
  return buildSafeSshRexCommand(sshTarget, args)
}

export const ALLOWED_HOST_PROBES: Record<HostProbePreset, { label: string; cmd: readonly string[] }> = {
  'health-probe': { label: 'probe-health', cmd: ['uptime'] },
  'gpu-vram': { label: 'probe-gpu', cmd: ['nvidia-smi'] },
  'disk-df': { label: 'probe-disk', cmd: ['df', '-h'] },
  'git-status': { label: 'probe-git', cmd: ['git', 'status', '-sb'] }
}

export function isTrustedLoopbackMutation(
  req: http.IncomingMessage,
  expectedToken: string,
  expectedPort: number
): boolean {
  const remote = String(req.socket?.remoteAddress || '')
  if (remote !== '127.0.0.1' && remote !== '::1' && remote !== '::ffff:127.0.0.1') {
    return false
  }
  const rawHdr = req.headers['x-hq-token']
  const hdrTok = Array.isArray(rawHdr) ? rawHdr[0] : rawHdr
  if (typeof hdrTok !== 'string' || !hdrTok || !expectedToken) {
    return false
  }
  const bufA = Buffer.from(hdrTok, 'utf8')
  const bufB = Buffer.from(expectedToken, 'utf8')
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return false
  }
  const rawSfs = req.headers['sec-fetch-site']
  const sfs = (Array.isArray(rawSfs) ? rawSfs[0] : rawSfs || '').trim().toLowerCase()
  if (sfs && sfs !== 'same-origin' && sfs !== 'none') {
    return false
  }
  const rawOrigin = req.headers.origin
  const origin = (Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin || '').trim()
  if (origin) {
    const allowedA = `http://127.0.0.1:${expectedPort}`
    const allowedB = `http://localhost:${expectedPort}`
    if (origin !== allowedA && origin !== allowedB) {
      return false
    }
  }
  return true
}

export async function runRexCliText(
  args: string[],
  opts: { rexHostLabel?: string | null; sshTarget?: string | null; isLocal: boolean; timeoutMs?: number }
): Promise<string | null> {
  const timeout = opts.timeoutMs ?? 2400
  if (opts.isLocal || opts.rexHostLabel) {
    const rexBin = await resolveRexBin()
    if (!rexBin) return null
    const fullArgs = ['--autostart=false', '--timeout', '2s']
    if (!opts.isLocal && opts.rexHostLabel) {
      if (!isValidRexId(opts.rexHostLabel)) return null
      fullArgs.push('-S', opts.rexHostLabel.trim())
    }
    fullArgs.push(...args)
    try {
      const { stdout } = await execFileAsync(rexBin, fullArgs, {
        timeout,
        maxBuffer: 2 * 1024 * 1024
      })
      return stdout
    } catch {
      return null
    }
  }
  const sshSpec = buildRexSshExecArgs(opts.sshTarget, args)
  if (sshSpec) {
    try {
      const { stdout } = await execFileAsync(
        sshSpec.file,
        sshSpec.args,
        { timeout: Math.min(3000, timeout + 400), maxBuffer: 2 * 1024 * 1024 }
      )
      return stdout
    } catch {
      return null
    }
  }
  return null
}

async function runRexCliJson(
  args: string[],
  opts: { rexHostLabel?: string | null; sshTarget?: string | null; isLocal: boolean; timeoutMs?: number }
): Promise<unknown | null> {
  const out = await runRexCliText(args, opts)
  if (!out) return null
  const trimmed = out.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    return null
  }
}

async function mapConcurrentBounded<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let nextIdx = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIdx < items.length) {
      const i = nextIdx++
      results[i] = await fn(items[i])
    }
  })
  await Promise.all(workers)
  return results
}

export const noopRexProbeRunner: RexHostProbeRunner = {
  async discoverHosts() { return [] },
  async probeHost() { return null },
  async captureBlock() { return null },
  async openSession() { return { opened: false, mode: 'none', detail: 'Rex integration disabled' } },
  async launchTerminal({ hostId }) {
    return { launched: false, mode: 'none', host: hostId, sessionId: null, blockId: null, detail: 'Rex integration disabled' }
  },
  async sendBlockInput() { return { sent: false, detail: 'Rex integration disabled' } },
  async runHostProbe() { return { launched: false, sessionId: null, blockId: null, detail: 'Rex integration disabled' } }
}

export const defaultRexProbeRunner: RexHostProbeRunner = {
  async discoverHosts(): Promise<RexDiscoveredHost[]> {
    const raw = await runRexCliJson(['hosts', 'list', '--json'], { isLocal: true })
    if (!raw || typeof raw !== 'object') return []
    const hostsArr = Array.isArray((raw as { hosts?: unknown }).hosts) ? ((raw as { hosts: unknown[] }).hosts) : []
    const out: RexDiscoveredHost[] = []
    for (const entry of hostsArr) {
      const h = entry && typeof entry === 'object' ? (entry as { host?: Record<string, unknown> }).host : null
      if (!h) continue
      const label = typeof h.label === 'string' ? h.label.trim() : ''
      if (!isValidRexId(label)) continue
      const eps = Array.isArray(h.endpoints) ? h.endpoints : []
      const firstEp = typeof eps[0] === 'string' ? eps[0] : ''
      out.push({ label, endpointHost: extractEndpointHost(firstEp) })
    }
    return out
  },
  async probeHost({ isLocal, sshTarget, rexHostLabel }): Promise<HostRexTelemetry | null> {
    const t0 = Date.now()
    const cliOpts = { isLocal, sshTarget, rexHostLabel }
    const [whoamiRaw, lsRaw, clientsRaw] = await Promise.all([
      runRexCliJson(['whoami', '--json'], cliOpts),
      runRexCliJson(['ls', '--json'], cliOpts),
      runRexCliJson(['client', 'ls', '--json'], cliOpts)
    ])
    if (!whoamiRaw || typeof whoamiRaw !== 'object') return null

    const whoami = whoamiRaw as Record<string, unknown>
    const version = typeof whoami.rex_version === 'string' ? whoami.rex_version : null
    const sessionsList = Array.isArray((lsRaw as { sessions?: unknown })?.sessions)
      ? ((lsRaw as { sessions: Array<{ session_id?: string; label?: string }> }).sessions)
      : []
    const sessionCount =
      sessionsList.length > 0
        ? sessionsList.length
        : (typeof whoami.session_count === 'number' ? whoami.session_count : 0)

    const clientsArr = Array.isArray((clientsRaw as { clients?: unknown })?.clients)
      ? ((clientsRaw as { clients: Array<{ info?: { kind?: string }; connection_state?: string }> }).clients)
      : []
    const hasGuiClient = clientsArr.some((c) => isRexGuiClient(c))

    const boundedSessions = sessionsList.slice(0, 8).filter((s) => isValidRexId(s?.session_id))
    const sessions = boundedSessions.map((s) => ({
      sessionId: String(s.session_id),
      label: typeof s.label === 'string' && s.label.trim() ? s.label.trim() : null
    }))
    const sessionViews = await mapConcurrentBounded(boundedSessions, 4, async (sess) => {
      const sid = String(sess.session_id)
      const view = await runRexCliJson(['session', 'inspect', sid, '--json'], cliOpts)
      return { sid, sLabel: typeof sess.label === 'string' ? sess.label : null, view }
    })

    const collectedBlocks: Array<{
      blockId: string
      sessionId: string
      sessionLabel: string | null
      label: string
    }> = []
    const seenBlockIds = new Set<string>()
    for (const sv of sessionViews) {
      if (!sv.view || typeof sv.view !== 'object') continue
      const viewObj = sv.view as Record<string, unknown>
      const innerSession = viewObj.session && typeof viewObj.session === 'object' ? (viewObj.session as Record<string, unknown>) : null
      const windows = Array.isArray(viewObj.windows)
        ? viewObj.windows
        : Array.isArray(innerSession?.windows)
          ? (innerSession!.windows as unknown[])
          : []
      for (const win of windows) {
        if (!win || typeof win !== 'object') continue
        const layers = Array.isArray((win as { layers?: unknown }).layers)
          ? ((win as { layers: Array<{ blocks?: unknown[] }> }).layers)
          : []
        for (const layer of layers) {
          const blocksArr = Array.isArray(layer?.blocks) ? layer.blocks : []
          for (const b of blocksArr) {
            if (!b || typeof b !== 'object') continue
            const bo = b as Record<string, unknown>
            const bid = typeof bo.block_id === 'string' ? bo.block_id : typeof bo.id === 'string' ? bo.id : ''
            if (!isValidRexId(bid) || seenBlockIds.has(bid)) continue
            const creator = typeof bo.creator_name === 'string' ? bo.creator_name : ''
            if (creator && !creator.includes('terminal')) continue
            seenBlockIds.add(bid)
            collectedBlocks.push({
              blockId: bid,
              sessionId: sv.sid,
              sessionLabel: sv.sLabel,
              label: typeof bo.label === 'string' && bo.label.trim() ? bo.label.trim() : bid.slice(0, 12)
            })
            if (collectedBlocks.length >= 12) break
          }
          if (collectedBlocks.length >= 12) break
        }
        if (collectedBlocks.length >= 12) break
      }
      if (collectedBlocks.length >= 12) break
    }

    const oscCounts = { working: 0, blocked: 0, done: 0, error: 0 }
    let restoreTrustedCount = 0
    let restoreTotalCount = 0
    const blocks: RexBlockInfo[] = []
    const records: RexProgramStatusRecord[] = []

    const blockDetails = await mapConcurrentBounded(collectedBlocks, 4, async (blk) => {
      const [statusRaw, resumeRaw, pwdRaw] = await Promise.all([
        runRexCliJson(['block', 'call', '-b', blk.blockId, 'program_status', '{}'], cliOpts),
        runRexCliJson(['block', 'call', '-b', blk.blockId, 'program_resume_records', '{}'], cliOpts),
        runRexCliJson(['block', 'call', '-b', blk.blockId, 'pwd', '{}'], cliOpts)
      ])
      return { blk, statusRaw, resumeRaw, pwdRaw }
    })

    for (const { blk, statusRaw, resumeRaw, pwdRaw } of blockDetails) {
      const resume = parseRexResumeRecords(resumeRaw)
      restoreTrustedCount += resume.trustedCount
      restoreTotalCount += resume.totalCount
      const pwdPath = normalizeRexPwdPath((pwdRaw as { pwd?: unknown } | null)?.pwd) || resume.cwd
      const procName =
        typeof (pwdRaw as { owner?: { name?: unknown } } | null)?.owner?.name === 'string'
          ? String((pwdRaw as { owner: { name: string } }).owner.name)
          : null

      const parsedRecs = parseRexProgramStatusRecords(statusRaw, {
        blockId: blk.blockId,
        blockLabel: blk.label,
        sessionId: blk.sessionId,
        sessionLabel: blk.sessionLabel,
        cwd: pwdPath
      })
      for (const r of parsedRecs) records.push(r)
      const primaryRec = pickPrimaryRexStatusRecord(parsedRecs)
      if (primaryRec) {
        if (primaryRec.state === 'working') oscCounts.working += 1
        else if (primaryRec.state === 'blocked') oscCounts.blocked += 1
        else if (primaryRec.state === 'done') oscCounts.done += 1
        else if (primaryRec.state === 'error') oscCounts.error += 1
      }

      blocks.push({
        blockId: blk.blockId,
        sessionId: blk.sessionId,
        sessionLabel: blk.sessionLabel,
        label: blk.label,
        cwd: pwdPath,
        processName: procName,
        oscState: primaryRec?.state ?? null,
        oscKind: primaryRec?.kind ?? null,
        oscProgress: primaryRec?.progress ?? null,
        oscTitle: primaryRec?.title ?? null,
        oscMsg: primaryRec?.msg ?? null,
        oscApp: primaryRec?.app ?? null,
        restoreTrusted: resume.trusted,
        restoreRule: resume.rule
      })
    }

    const captureTargets = [...blocks]
      .sort((a, b) => rexOscStateRank(b.oscState) - rexOscStateRank(a.oscState))
      .slice(0, 6)
    await mapConcurrentBounded(captureTargets, 4, async (blk) => {
      const rawCap = await runRexCliText(['capture', '-b', blk.blockId, '--trim'], { ...cliOpts, timeoutMs: 1500 }).catch(
        () => null
      )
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
  },
  async captureBlock({ isLocal, sshTarget, rexHostLabel, blockId }) {
    if (!isValidRexId(blockId)) return null
    const cliOpts = { isLocal, sshTarget, rexHostLabel, timeoutMs: 2500 }
    const [text, statusRaw] = await Promise.all([
      runRexCliText(['capture', '-b', blockId.trim(), '--trim'], cliOpts),
      runRexCliJson(['block', 'call', '-b', blockId.trim(), 'program_status', '{}'], cliOpts)
    ])
    if (text === null) return null
    const rawBytes = Buffer.byteLength(text, 'utf8')
    const rawLines = stripAnsiEscapes(text).split('\n').map((l) => l.replace(/\s+$/, ''))
    while (rawLines.length > 0 && rawLines[rawLines.length - 1].trim() === '') {
      rawLines.pop()
    }
    const lines = rawLines.slice(-60).map((l) => redactRexSecrets(l))
    const oscRecs = parseRexProgramStatusRecords(statusRaw, { blockId: blockId.trim() })
    const oscStatus = pickPrimaryRexStatusRecord(oscRecs)
    return { lines, rawBytes, oscStatus }
  },
  async openSession({ isLocal, sshTarget, rexHostLabel, sessionId, blockId }): Promise<OpenRexSessionOutput> {
    if (sessionId && !isValidRexId(sessionId)) {
      return { opened: false, mode: 'none', detail: 'Invalid Rex session ID' }
    }
    if (blockId && !isValidRexId(blockId)) {
      return { opened: false, mode: 'none', detail: 'Invalid Rex block ID' }
    }
    const cliOpts = { isLocal, sshTarget, rexHostLabel, timeoutMs: 2500 }
    const clientsRaw = await runRexCliJson(['client', 'ls', '--json'], cliOpts)
    const clients = Array.isArray((clientsRaw as { clients?: unknown })?.clients)
      ? ((clientsRaw as { clients: Array<{ client_id?: string; info?: { kind?: string }; connection_state?: string }> }).clients)
      : []
    const guiClient = clients.find((c) => isRexGuiClient(c) && isValidRexId(c.client_id))
    if (guiClient && guiClient.client_id && (sessionId || blockId)) {
      const cid = guiClient.client_id.trim()
      let acted = false
      let detail = ''
      if (sessionId) {
        const selOut = await runRexCliText(
          ['-C', cid, 'do', 'session.select', `session_id=${sessionId.trim()}`],
          cliOpts
        )
        if (selOut !== null) {
          acted = true
          detail = `Selected Rex session ${sessionId.trim()}`
        }
      }
      if (blockId) {
        const focusOut = await runRexCliText(
          ['-C', cid, 'focus', blockId.trim()],
          cliOpts
        ).catch(() => null)
        if (focusOut !== null && !acted) {
          acted = true
          detail = `Focused Rex block ${blockId.trim()}`
        }
      }
      if (acted) {
        if (os.platform() === 'darwin') {
          await execFileAsync('open', ['-b', 'com.superlogical.rex'], { timeout: 2500 }).catch(() => null)
        }
        return { opened: true, mode: 'client_action', detail }
      }
    }
    if (os.platform() === 'darwin') {
      try {
        await fs.access('/Applications/Rex.app')
        await execFileAsync('open', ['-a', 'Rex'], { timeout: 2500 })
        return { opened: true, mode: 'app_launch', detail: 'Launched Rex.app' }
      } catch {}
    }
    return { opened: false, mode: 'none', detail: 'No connected Rex GUI client available' }
  },
  async launchTerminal({
    hostId,
    isLocal,
    sshTarget,
    rexHostLabel,
    cwd,
    sessionLabel,
    attachGui = true
  }): Promise<LaunchRexTerminalOutput> {
    if (hostId !== 'local' && !isValidRexId(hostId)) {
      return { launched: false, mode: 'none', host: hostId, sessionId: null, blockId: null, detail: 'Invalid host identifier' }
    }
    const safeCwd = cwd ? (isSafeWorkingDir(cwd) ? cwd.trim() : null) : null
    if (cwd && !safeCwd) {
      return { launched: false, mode: 'none', host: hostId, sessionId: null, blockId: null, detail: 'Invalid working directory path' }
    }
    const safeLabel = sanitizeRexSessionLabel(sessionLabel, `cmd-${hostId === 'local' ? 'local' : hostId}`)
    const cliOpts = { isLocal, sshTarget, rexHostLabel, timeoutMs: 3500 }

    const newArgs = ['new', safeLabel]
    if (safeCwd) newArgs.push('-c', safeCwd)
    newArgs.push('--interactive', '--json')

    const newRes = await runRexCliJson(newArgs, cliOpts)
    if (!newRes || typeof newRes !== 'object') {
      if (os.platform() === 'darwin' && attachGui !== false) {
        try {
          await fs.access('/Applications/Rex.app')
          await execFileAsync('open', ['-a', 'Rex'], { timeout: 2500 })
          return { launched: true, mode: 'app_launch', host: hostId, sessionId: null, blockId: null, detail: 'Launched Rex.app' }
        } catch {}
      }
      return {
        launched: false,
        mode: 'none',
        host: hostId,
        sessionId: null,
        blockId: null,
        detail: `Unable to create Rex session on ${hostId}`
      }
    }

    const resObj = newRes as Record<string, unknown>
    const sessionId = isValidRexId(resObj.session_id) ? resObj.session_id.trim() : null
    const initWins = Array.isArray(resObj.initial_windows) ? resObj.initial_windows : []
    const firstWin = initWins[0] && typeof initWins[0] === 'object' ? (initWins[0] as Record<string, unknown>) : null
    const windowId = firstWin && isValidRexId(firstWin.window_id) ? firstWin.window_id.trim() : null
    const blockIds = firstWin && Array.isArray(firstWin.block_ids) ? firstWin.block_ids : []
    const blockId = isValidRexId(blockIds[0]) ? String(blockIds[0]).trim() : null

    if (!sessionId) {
      return {
        launched: false,
        mode: 'none',
        host: hostId,
        sessionId: null,
        blockId: null,
        detail: 'Rex did not return a valid session_id'
      }
    }

    let guiAttached = false
    if (attachGui !== false) {
      const clientsRaw = await runRexCliJson(['client', 'ls', '--json'], cliOpts)
      const clients = Array.isArray((clientsRaw as { clients?: unknown })?.clients)
        ? ((clientsRaw as { clients: Array<{ client_id?: string; info?: { kind?: string }; connection_state?: string }> }).clients)
        : []
      let guiClient = clients.find((c) => isRexGuiClient(c) && isValidRexId(c.client_id))

      if (!guiClient && !isLocal && rexHostLabel && isValidRexId(rexHostLabel)) {
        const localClientsRaw = await runRexCliJson(['client', 'ls', '--json'], { isLocal: true, timeoutMs: 2500 })
        const localClients = Array.isArray((localClientsRaw as { clients?: unknown })?.clients)
          ? ((localClientsRaw as { clients: Array<{ client_id?: string; info?: { kind?: string }; connection_state?: string }> }).clients)
          : []
        const localAppClient = localClients.find((c) => isRexGuiClient(c) && isValidRexId(c.client_id))
        if (localAppClient?.client_id) {
          await runRexCliText(
            ['-C', localAppClient.client_id.trim(), 'do', 'client.host.connect', `host=${rexHostLabel.trim()}`],
            { isLocal: true, timeoutMs: 2500 }
          ).catch(() => null)
          const recheckRaw = await runRexCliJson(['client', 'ls', '--json'], cliOpts)
          const recheckClients = Array.isArray((recheckRaw as { clients?: unknown })?.clients)
            ? ((recheckRaw as { clients: Array<{ client_id?: string; info?: { kind?: string }; connection_state?: string }> }).clients)
            : []
          guiClient = recheckClients.find((c) => isRexGuiClient(c) && isValidRexId(c.client_id))
        }
      }

      if (guiClient?.client_id) {
        const cid = guiClient.client_id.trim()
        const selArgs = ['-C', cid, 'do', 'session.select', `session_id=${sessionId}`]
        if (windowId) selArgs.push(`window_id=${windowId}`)
        const selOut = await runRexCliText(selArgs, cliOpts)
        if (selOut !== null) {
          guiAttached = true
        }
      }

      if (os.platform() === 'darwin') {
        await execFileAsync('open', ['-b', 'com.superlogical.rex'], { timeout: 2500 }).catch(async () => {
          await execFileAsync('open', ['-a', 'Rex'], { timeout: 2500 }).catch(() => null)
        })
      }
    }

    return {
      launched: true,
      mode: guiAttached ? 'gui_attached' : 'session_created',
      host: hostId,
      sessionId,
      blockId,
      detail: guiAttached
        ? `Launched & attached ${safeLabel} (${sessionId}) in Rex.app`
        : `Created Rex session ${safeLabel} (${sessionId}) on ${hostId}`
    }
  },
  async sendBlockInput({ hostId, isLocal, sshTarget, rexHostLabel, blockId, text }): Promise<{ sent: boolean; detail: string }> {
    if (!isValidRexId(blockId)) {
      return { sent: false, detail: 'Invalid Rex block ID' }
    }
    const validText = validateStrictDecisionText(text)
    if (!validText) {
      return { sent: false, detail: 'Invalid custom decision text' }
    }
    const cliOpts = { isLocal, sshTarget, rexHostLabel, timeoutMs: 2500 }
    const sendOut = await runRexCliText(['send', '-b', blockId.trim(), '--', validText], cliOpts)
    if (sendOut === null) {
      return { sent: false, detail: `Failed to send input to block ${blockId.trim()}` }
    }
    const enterOut = await runRexCliText(['send-key', '-b', blockId.trim(), 'enter'], cliOpts)
    if (enterOut === null) {
      return { sent: false, detail: `Sent text but failed to send Enter to block ${blockId.trim()}` }
    }
    return { sent: true, detail: `Sent decision to ${blockId.trim()} on ${hostId}` }
  },
  async runHostProbe({
    hostId,
    isLocal,
    sshTarget,
    rexHostLabel,
    cmd,
    label
  }): Promise<{ launched: boolean; sessionId: string | null; blockId: string | null; detail: string }> {
    const safeLabel = sanitizeRexSessionLabel(label, 'probe')
    const cliOpts = { isLocal, sshTarget, rexHostLabel, timeoutMs: 3500 }
    const runArgs = ['run', '--label', safeLabel, '--keep-open', '--json', '--', ...cmd]
    const raw = await runRexCliJson(runArgs, cliOpts)
    if (!raw || typeof raw !== 'object') {
      return { launched: false, sessionId: null, blockId: null, detail: `Failed to run probe ${safeLabel} on ${hostId}` }
    }
    const obj = raw as Record<string, unknown>
    const sessionId = isValidRexId(obj.session_id) ? obj.session_id.trim() : null
    const blockId = isValidRexId(obj.block_id) ? obj.block_id.trim() : null
    return {
      launched: true,
      sessionId,
      blockId,
      detail: `Launched ${safeLabel} on ${hostId}${blockId ? ` (${blockId})` : ''}`
    }
  }
}

const RSI_EVAL_TTL_MS = 60_000
let rsiEvalCache: { value: RsiEvalMetrics | null; fetchedAt: number; inflight: Promise<RsiEvalMetrics | null> | null } = {
  value: null,
  fetchedAt: 0,
  inflight: null
}

export function resetRsiEvalCacheForTests(): void {
  rsiEvalCache = { value: null, fetchedAt: 0, inflight: null }
}

async function fetchRsiEvalMetricsOnce(): Promise<RsiEvalMetrics | null> {
  const binPath = path.join(os.homedir(), '.local', 'bin', 'rsi-eval')
  try {
    await fs.access(binPath, fs.constants.R_OK)
  } catch {
    return null
  }
  try {
    const { stdout } = await execFileAsync('python3', [binPath, 'audit', '--json'], {
      timeout: 2800,
      maxBuffer: 2 * 1024 * 1024
    })
    const parsed = JSON.parse(stdout.trim())
    return parseRsiEvalAuditJson(parsed)
  } catch {
    return null
  }
}

export const defaultRsiEvalRunner: RsiEvalRunner = async () => {
  const now = Date.now()
  if (rsiEvalCache.fetchedAt > 0 && now - rsiEvalCache.fetchedAt < RSI_EVAL_TTL_MS) {
    return rsiEvalCache.value
  }
  if (!rsiEvalCache.inflight) {
    rsiEvalCache.inflight = fetchRsiEvalMetricsOnce()
      .then((res) => {
        rsiEvalCache.value = res
        rsiEvalCache.fetchedAt = Date.now()
        return res
      })
      .finally(() => {
        rsiEvalCache.inflight = null
      })
  }
  if (rsiEvalCache.fetchedAt === 0) {
    return rsiEvalCache.inflight
  }
  return rsiEvalCache.value
}

type RawPsAgent = {
  paneKey?: string
  orcaSessionId?: string
  state?: string
  agent?: string
  agentType?: string
  prompt?: string | null
  lastAssistantMessage?: string | null
  toolName?: string | null
  taskTitle?: string | null
  updatedAt?: number | null
  activity?: { title?: string | null; status?: string | null } | null
}

type RawWorktreePs = {
  worktreeId?: string
  hostId?: string
  repo?: string
  path?: string
  branch?: string
  comment?: string | null
  bot?: string | null
  botHome?: boolean
  displayName?: string
  status?: string
  unread?: boolean
  lastActivityAt?: number | null
  crossStoreParent?: {
    parent?: { workspaceKey?: string | null } | null
  } | null
  agents?: RawPsAgent[]
}

type RawRemoteWorker = {
  dispatchId?: string
  taskId?: string
  state?: string
  liveness?: string
  agent?: string
  terminal?: string
  workspace?: string
}

async function readPluginConfig(orca: OrcaWorkerApi): Promise<PluginConfig> {
  const res = await orca.host.call('settings.get').catch(() => null)
  const s = (res?.settings ?? {}) as Record<string, unknown>
  const controlEnvironment = typeof s.controlEnvironment === 'string' ? s.controlEnvironment.trim() : ''
  const sshTargets = parseSshTargets(typeof s.sshTargets === 'string' ? s.sshTargets : '')
  const hubRelays = parseHubRelays(typeof s.hubRelays === 'string' ? s.hubRelays : '')
  const showLocalHost = typeof s.showLocalHost === 'boolean' ? s.showLocalHost : true
  const rawPoll = typeof s.pollIntervalSec === 'number' ? s.pollIntervalSec : 10
  const pollIntervalSec = Math.max(5, Math.min(120, Math.round(rawPoll)))
  const rawRexMode = typeof s.rexIntegration === 'string' ? s.rexIntegration.trim().toLowerCase() : 'auto'
  const rexIntegration: RexIntegrationMode =
    rawRexMode === 'on' || rawRexMode === 'off' ? rawRexMode : 'auto'
  return { controlEnvironment, sshTargets, hubRelays, showLocalHost, pollIntervalSec, rexIntegration }
}

export type CollectSnapshotOptions = {
  rawLayout?: unknown
  snoozedById?: Record<string, number>
  hostOfflineSince?: Map<string, number>
  nowMs?: number
  allWorkersOut?: WorkerNodeInfo[]
  rexProbeRunner?: RexHostProbeRunner
  rsiEvalRunner?: RsiEvalRunner
  rexUsageStats?: RexUsageStats
  rexHostLabelsOut?: Map<string, string>
}

export async function collectHqSnapshot(
  orca: OrcaWorkerApi,
  cli: CliRunner,
  metricsRunner: MetricsRunner,
  eventLog: HqEventEntry[],
  relayCli: RelayCliRunner = runRelayedOrcaCliJson,
  hubSshByHostOut?: Map<string, string>,
  hubRelayClient: HubRelayClient = defaultHubRelayClient,
  hubHttpByHostOut?: Map<string, HubRelayTarget>,
  hostAliasesByNameOut?: Map<string, Set<string>>,
  directPairedHostsOut?: Set<string>,
  selfIps?: Set<string>,
  folderWorkspaceByTitleOut?: Map<string, string>,
  collectOptions?: CollectSnapshotOptions
): Promise<HqSnapshot> {
  const cfg = await readPluginConfig(orca)
  const snapshotNowMs = typeof collectOptions?.nowMs === 'number' ? collectOptions.nowMs : Date.now()
  const storageApi = (orca as unknown as { storage?: { get?: (k: string) => Promise<unknown> } }).storage
  const rawLayoutPromise =
    collectOptions?.rawLayout !== undefined
      ? Promise.resolve(collectOptions.rawLayout)
      : storageApi?.get
        ? storageApi.get(HQ_LAYOUT_STORAGE_KEY).catch(() => null)
        : Promise.resolve(null)
  const rawSnoozePromise =
    collectOptions?.snoozedById !== undefined
      ? Promise.resolve(collectOptions.snoozedById)
      : storageApi?.get
        ? storageApi.get(HQ_SNOOZE_STORAGE_KEY).catch(() => null)
        : Promise.resolve(null)

  const [hostWsRes, envsRes, localBotsRes, storedRawLayout, storedRawSnooze] = await Promise.all([
    orca.host.call('workspace.list', { includeStatus: true }).catch(() => ({ workspaces: [], truncated: false })),
    cli(['environment', 'list', '--json']),
    cfg.controlEnvironment ? Promise.resolve(null) : cli(['bot', 'list', '--json']),
    rawLayoutPromise,
    rawSnoozePromise
  ])

  const hostWorkspaces = hostWsRes?.workspaces ?? []
  const rawEnvs: RawEnv[] = Array.isArray((envsRes as { environments?: unknown })?.environments)
    ? ((envsRes as { environments: RawEnv[] }).environments)
    : []

  const recordHostAliases = (canonicalName: string, envObj?: RawEnv | null, extraAlias?: string | null) => {
    const key = canonicalName.toLowerCase()
    if (!key) return
    if (!hostAliasesByNameOut) return
    let set = hostAliasesByNameOut.get(key)
    if (!set) {
      set = new Set<string>()
      hostAliasesByNameOut.set(key, set)
    }
    const add = (val: string | null | undefined) => {
      const v = typeof val === 'string' ? val.trim().toLowerCase() : ''
      if (v) set!.add(v)
    }
    add(canonicalName)
    if (extraAlias) add(extraAlias)
    if (envObj?.id) {
      add(envObj.id)
      add(`runtime:${envObj.id}`)
    }
    if (envObj?.runtimeId) {
      add(envObj.runtimeId)
      add(`runtime:${envObj.runtimeId}`)
    }
    const epHost = extractEndpointHost(envObj?.endpoints?.[0]?.endpoint)
    if (epHost) add(epHost)
  }

  for (const env of rawEnvs) {
    const envName = env.name || env.id || ''
    if (!envName) continue
    if (directPairedHostsOut) directPairedHostsOut.add(envName.toLowerCase())
    recordHostAliases(envName, env)
  }

  // Resolve Control Plane Environment (local vs paired remote control host such as a remote Mac mini)
  let controlHostId: HostId = cfg.controlEnvironment || 'local'
  let rawBots: RawBot[] = Array.isArray((localBotsRes as { bots?: unknown })?.bots)
    ? ((localBotsRes as { bots: RawBot[] }).bots)
    : []

  if (cfg.controlEnvironment && cfg.controlEnvironment !== 'local') {
    const ctrlBotsRes = await cli(['bot', 'list', '--environment', cfg.controlEnvironment, '--json'])
    rawBots = Array.isArray((ctrlBotsRes as { bots?: unknown })?.bots)
      ? ((ctrlBotsRes as { bots: RawBot[] }).bots)
      : []
  } else if (!cfg.controlEnvironment && rawBots.length === 0 && rawEnvs.length > 0) {
    const probes = await Promise.all(
      rawEnvs.map(async (env) => {
        const envName = env.name || env.id || ''
        if (!envName) return { envName: '', bots: [] as RawBot[] }
        const res = await cli(['bot', 'list', '--environment', envName, '--json'])
        const bots = Array.isArray((res as { bots?: unknown })?.bots) ? ((res as { bots: RawBot[] }).bots) : []
        return { envName, bots }
      })
    )
    const found = probes.find((p) => p.bots.length > 0)
    if (found) {
      controlHostId = found.envName
      rawBots = found.bots
    }
  }

  const includeLocal = cfg.showLocalHost || controlHostId === 'local'
  const [localPsRes, localWorkersRes, localMetrics] = includeLocal
    ? await Promise.all([
        cli(['worktree', 'ps', '--since', '7d', '--json']),
        cli(['orchestration', 'worker-list', '--json']),
        metricsRunner('local', null, null).catch(() => null)
      ])
    : [null, null, null]

  type RemoteHostResult = {
    env: RawEnv
    envName: string
    sshTarget: string
    httpRelay: HubRelayTarget | null
    httpRelaySnap: HubRelaySnapshotPayload | null
    viaHub: string | null
    viaHubSsh: string | null
    ok: boolean
    workers: RawRemoteWorker[]
    remotePs: RawWorktreePs[]
    hostedBots: RawBot[]
    dispatches: RawBotDispatch[]
    needsYou: RawNeedsYouItem[]
    metrics: HostMetrics | null
    rex?: HostRexTelemetry | null
  }

  const directRemoteResults: RemoteHostResult[] = await Promise.all(
    rawEnvs.map(async (env) => {
      const envName = env.name || env.id || 'remote'
      const endpointHost = extractEndpointHost(env.endpoints?.[0]?.endpoint)
      const sshTarget = lookupSshTarget(cfg, envName, endpointHost)
      const explicitRelay = cfg.hubRelays[envName] || cfg.hubRelays[envName.toLowerCase()] || null
      // Zero-config Tailscale WhoIs auto-discovery on default relay port 19768
      const probeRelay: HubRelayTarget | null =
        explicitRelay || (isTailscaleIp(endpointHost) ? { baseUrl: `http://${endpointHost}:19768`, token: '' } : null)
      const [res, remotePsRes, envBotsRes, httpRelaySnap] = await Promise.all([
        cli(['orchestration', 'worker-list', '--environment', envName, '--json']),
        cli(['worktree', 'ps', '--environment', envName, '--since', '7d', '--json']),
        cli(['bot', 'list', '--environment', envName, '--json']),
        probeRelay ? hubRelayClient.fetchSnapshot(probeRelay).catch(() => null) : Promise.resolve(null)
      ])
      const activeHttpRelay = httpRelaySnap ? probeRelay : null
      const metrics =
        httpRelaySnap?.host?.metrics ?? (await metricsRunner(envName, sshTarget, null).catch(() => null))
      const workers = Array.isArray((res as { workers?: unknown })?.workers)
        ? ((res as { workers: RawRemoteWorker[] }).workers)
        : []
      const cliRemotePs = Array.isArray((remotePsRes as { worktrees?: unknown })?.worktrees)
        ? ((remotePsRes as { worktrees: RawWorktreePs[] }).worktrees)
        : []
      const relayWorktrees = Array.isArray(httpRelaySnap?.host?.worktrees) ? httpRelaySnap.host.worktrees : []
      const remotePs = relayWorktrees.length > 0 ? [...relayWorktrees, ...cliRemotePs] : cliRemotePs
      const relayBots = Array.isArray(httpRelaySnap?.host?.bots) ? httpRelaySnap.host.bots : []
      const cliBots = Array.isArray((envBotsRes as { bots?: unknown })?.bots)
        ? ((envBotsRes as { bots: RawBot[] }).bots)
        : []
      const hostedBots = relayBots.length > 0 ? relayBots : cliBots
      const dispatches = Array.isArray(httpRelaySnap?.host?.dispatches) ? httpRelaySnap.host.dispatches : []
      const needsYou = Array.isArray(httpRelaySnap?.host?.needsYou) ? httpRelaySnap.host.needsYou : []
      return {
        env,
        envName,
        sshTarget,
        httpRelay: activeHttpRelay,
        httpRelaySnap,
        viaHub: null,
        viaHubSsh: null,
        ok: res !== null || remotePsRes !== null || httpRelaySnap !== null,
        workers,
        remotePs,
        hostedBots,
        dispatches,
        needsYou,
        metrics,
        rex: httpRelaySnap?.host?.rex ?? null
      }
    })
  )

  // Hub Relay Discovery: prefer Zero-SSH HTTP Hub Relay (explicit or Tailscale auto-discovered), else fall back to SSH Hub Relay
  const effectiveSelfIps = selfIps
    ? new Set([...selfIps].map((ip) => ip.trim().replace(/%.*$/, '').toLowerCase()).filter(Boolean))
    : collectLocalNetworkIps()
  const rawLocalPs: RawWorktreePs[] = Array.isArray((localPsRes as { worktrees?: unknown })?.worktrees)
    ? [...(localPsRes as { worktrees: RawWorktreePs[] }).worktrees]
    : []
  const rawLocalWorkers: RawRemoteWorker[] = Array.isArray((localWorkersRes as { workers?: unknown })?.workers)
    ? [...(localWorkersRes as { workers: RawRemoteWorker[] }).workers]
    : []
  const selfRelayedDispatches: RawBotDispatch[] = []
  const selfRelayedNeedsYou: RawNeedsYouItem[] = []
  const selfRelayedBotNames = new Set<string>()

  const seenEnvNames = new Set<string>(['local', ...directRemoteResults.map((r) => r.envName.toLowerCase())])
  const localHostNorm = cleanLocalHostLabel().toLowerCase()
  const relayedResults: RemoteHostResult[] = []
  const extraEnvAliases: Array<{ alias: string; canonical: string }> = []

  for (const hub of directRemoteResults) {
    if (!hub.httpRelay || !hub.httpRelaySnap) continue
    if (hubHttpByHostOut) hubHttpByHostOut.set(hub.envName, hub.httpRelay)
    if (!Array.isArray(hub.httpRelaySnap.children)) continue
    for (const ch of hub.httpRelaySnap.children) {
      const childName = ch.envName || ch.env?.name || ch.env?.id || ''
      if (!childName) continue
      const lower = childName.toLowerCase()
      const childEpHost = extractEndpointHost(ch.env?.endpoints?.[0]?.endpoint)?.toLowerCase() || null
      const isSelfChild =
        lower === 'local' ||
        lower === localHostNorm ||
        Boolean(childEpHost && effectiveSelfIps.has(childEpHost))

      if (isSelfChild) {
        seenEnvNames.add(lower)
        recordHostAliases('local', ch.env, childName)
        if (lower !== 'local') {
          extraEnvAliases.push({ alias: childName, canonical: 'local' })
        }
        if (ch.env?.id) {
          extraEnvAliases.push({ alias: ch.env.id, canonical: 'local' })
        }
        if (ch.env?.runtimeId) {
          extraEnvAliases.push({ alias: ch.env.runtimeId, canonical: 'local' })
        }
        if (childEpHost) {
          extraEnvAliases.push({ alias: childEpHost, canonical: 'local' })
        }
        if (Array.isArray(ch.bots) && ch.bots.length > 0) {
          const existingBotKeys = new Set(rawBots.map((b) => (b.name || b.id || '').toLowerCase()).filter(Boolean))
          for (const b of ch.bots) {
            if (b.name) selfRelayedBotNames.add(b.name)
            const bk = (b.name || b.id || '').toLowerCase()
            if (bk && !existingBotKeys.has(bk)) {
              existingBotKeys.add(bk)
              rawBots.push(b)
            }
          }
        }
        if (Array.isArray(ch.dispatches) && ch.dispatches.length > 0) {
          const existingDispKeys = new Set(
            selfRelayedDispatches.map((d) => d.dispatchId || `${d.bot}::${d.workspace || ''}::${d.title || ''}`)
          )
          for (const d of ch.dispatches) {
            const dk = d.dispatchId || `${d.bot}::${d.workspace || ''}::${d.title || ''}`
            if (!existingDispKeys.has(dk)) {
              existingDispKeys.add(dk)
              selfRelayedDispatches.push(d)
            }
          }
        }
        if (Array.isArray(ch.needsYou) && ch.needsYou.length > 0) {
          const existingNyKeys = new Set(
            selfRelayedNeedsYou.map((ny) => String(ny.uid || ny.id || ny.number || `${ny.bot || ''}::${ny.title || ''}`))
          )
          for (const ny of ch.needsYou) {
            const nk = String(ny.uid || ny.id || ny.number || `${ny.bot || ''}::${ny.title || ''}`)
            if (!existingNyKeys.has(nk)) {
              existingNyKeys.add(nk)
              selfRelayedNeedsYou.push(ny)
            }
          }
        }
        if (Array.isArray(ch.remotePs) && ch.remotePs.length > 0) {
          const existingPsKeys = new Set(
            rawLocalPs.map((p) => p.worktreeId || p.path || '').filter(Boolean)
          )
          for (const p of ch.remotePs) {
            const pk = p.worktreeId || p.path || ''
            if (!pk || !existingPsKeys.has(pk)) {
              if (pk) existingPsKeys.add(pk)
              rawLocalPs.push(p)
            }
          }
        }
        if (Array.isArray(ch.workers) && ch.workers.length > 0) {
          const existingWkKeys = new Set(
            rawLocalWorkers.map((w) => w.dispatchId || w.workspace || '').filter(Boolean)
          )
          for (const w of ch.workers) {
            const wkKey = w.dispatchId || w.workspace || ''
            if (!wkKey || !existingWkKeys.has(wkKey)) {
              if (wkKey) existingWkKeys.add(wkKey)
              rawLocalWorkers.push(w)
            }
          }
        }
        continue
      }

      const existingDirect = directRemoteResults.find((dr) => {
        if (dr.envName.toLowerCase() === lower) return true
        if (childEpHost) {
          const drEp = extractEndpointHost(dr.env?.endpoints?.[0]?.endpoint)?.toLowerCase() || null
          if (drEp && drEp === childEpHost) return true
        }
        return false
      })

      if (existingDirect) {
        if (!existingDirect.metrics && ch.metrics) {
          existingDirect.metrics = ch.metrics
        }
        if (!existingDirect.rex && ch.rex) {
          existingDirect.rex = ch.rex
        }
        if (hubHttpByHostOut && !existingDirect.httpRelay) {
          hubHttpByHostOut.set(existingDirect.envName, hub.httpRelay)
        }
        let enrichedData = Boolean(ch.ok || ch.metrics)
        if (Array.isArray(ch.bots) && ch.bots.length > 0) {
          const existingBotKeys = new Set(existingDirect.hostedBots.map((b) => (b.name || b.id || '').toLowerCase()).filter(Boolean))
          for (const b of ch.bots) {
            const bk = (b.name || b.id || '').toLowerCase()
            if (bk && !existingBotKeys.has(bk)) {
              existingBotKeys.add(bk)
              existingDirect.hostedBots.push(b)
              enrichedData = true
            }
          }
        }
        if (Array.isArray(ch.dispatches) && ch.dispatches.length > 0) {
          const existingDispKeys = new Set(
            existingDirect.dispatches.map((d) => d.dispatchId || `${d.bot}::${d.workspace || ''}::${d.title || ''}`)
          )
          for (const d of ch.dispatches) {
            const dk = d.dispatchId || `${d.bot}::${d.workspace || ''}::${d.title || ''}`
            if (!existingDispKeys.has(dk)) {
              existingDispKeys.add(dk)
              existingDirect.dispatches.push(d)
              enrichedData = true
            }
          }
        }
        if (Array.isArray(ch.needsYou) && ch.needsYou.length > 0) {
          const existingNyKeys = new Set(
            existingDirect.needsYou.map((ny) => String(ny.uid || ny.id || ny.number || `${ny.bot || ''}::${ny.title || ''}`))
          )
          for (const ny of ch.needsYou) {
            const nk = String(ny.uid || ny.id || ny.number || `${ny.bot || ''}::${ny.title || ''}`)
            if (!existingNyKeys.has(nk)) {
              existingNyKeys.add(nk)
              existingDirect.needsYou.push(ny)
              enrichedData = true
            }
          }
        }
        if (Array.isArray(ch.workers) && ch.workers.length > 0) {
          const existingWkKeys = new Set(
            existingDirect.workers.map((w) => w.dispatchId || w.workspace || '').filter(Boolean)
          )
          for (const w of ch.workers) {
            const wkKey = w.dispatchId || w.workspace || ''
            if (!wkKey || !existingWkKeys.has(wkKey)) {
              if (wkKey) existingWkKeys.add(wkKey)
              existingDirect.workers.push(w)
              enrichedData = true
            }
          }
        }
        if (Array.isArray(ch.remotePs) && ch.remotePs.length > 0) {
          const existingPsKeys = new Set(
            existingDirect.remotePs.map((p) => p.worktreeId || p.path || '').filter(Boolean)
          )
          for (const p of ch.remotePs) {
            const pk = p.worktreeId || p.path || ''
            if (!pk || !existingPsKeys.has(pk)) {
              if (pk) existingPsKeys.add(pk)
              existingDirect.remotePs.push(p)
              enrichedData = true
            }
          }
        }
        existingDirect.viaHub = null
        if (enrichedData) existingDirect.ok = true
        seenEnvNames.add(lower)
        recordHostAliases(existingDirect.envName, ch.env, childName)
        if (lower !== existingDirect.envName.toLowerCase()) {
          extraEnvAliases.push({ alias: childName, canonical: existingDirect.envName })
        }
        if (ch.env?.id) {
          extraEnvAliases.push({ alias: ch.env.id, canonical: existingDirect.envName })
        }
        if (ch.env?.runtimeId) {
          extraEnvAliases.push({ alias: ch.env.runtimeId, canonical: existingDirect.envName })
        }
        continue
      }

      if (seenEnvNames.has(lower)) continue
      seenEnvNames.add(lower)
      if (hubHttpByHostOut) hubHttpByHostOut.set(childName, hub.httpRelay)
      recordHostAliases(childName, ch.env)
      const viaLabel = ch.viaChain ? `${hub.envName} → ${ch.viaChain}` : hub.envName
      relayedResults.push({
        env: ch.env || { name: childName },
        envName: childName,
        sshTarget: childName,
        httpRelay: null,
        httpRelaySnap: null,
        viaHub: viaLabel,
        viaHubSsh: null,
        ok: Boolean(ch.ok || ch.metrics || (ch.workers && ch.workers.length) || (ch.remotePs && ch.remotePs.length)),
        workers: Array.isArray(ch.workers) ? ch.workers : [],
        remotePs: Array.isArray(ch.remotePs) ? ch.remotePs : [],
        hostedBots: Array.isArray(ch.bots) ? ch.bots : [],
        dispatches: Array.isArray(ch.dispatches) ? ch.dispatches : [],
        needsYou: Array.isArray(ch.needsYou) ? ch.needsYou : [],
        metrics: ch.metrics ?? null,
        rex: ch.rex ?? null
      })
    }
  }

  const relayProbes = await Promise.all(
    directRemoteResults
      .filter(
        (hub) =>
          !hub.httpRelay &&
          hub.ok &&
          (hub.metrics !== null || hub.envName === controlHostId || Boolean(cfg.sshTargets[hub.envName.toLowerCase()]))
      )
      .map(async (hub) => {
        const childEnvsRes = await relayCli(hub.sshTarget, ['environment', 'list', '--json']).catch(() => null)
        const childEnvs: RawEnv[] = Array.isArray((childEnvsRes as { environments?: unknown })?.environments)
          ? ((childEnvsRes as { environments: RawEnv[] }).environments)
          : []
        return { hub, childEnvs }
      })
  )

  const relayTasks: Promise<RemoteHostResult>[] = []
  for (const { hub, childEnvs } of relayProbes) {
    for (const childEnv of childEnvs) {
      const childName = childEnv.name || childEnv.id || ''
      if (!childName) continue
      const lower = childName.toLowerCase()
      const rawChildEpHost = extractEndpointHost(childEnv.endpoints?.[0]?.endpoint)
      const childEpHost = rawChildEpHost?.toLowerCase() || null
      const isSelfChild =
        lower === 'local' ||
        lower === localHostNorm ||
        Boolean(childEpHost && effectiveSelfIps.has(childEpHost))
      if (isSelfChild) {
        seenEnvNames.add(lower)
        recordHostAliases('local', childEnv, childName)
        if (lower !== 'local') {
          extraEnvAliases.push({ alias: childName, canonical: 'local' })
        }
        if (childEnv.id) {
          extraEnvAliases.push({ alias: childEnv.id, canonical: 'local' })
        }
        if (childEnv.runtimeId) {
          extraEnvAliases.push({ alias: childEnv.runtimeId, canonical: 'local' })
        }
        if (childEpHost) {
          extraEnvAliases.push({ alias: childEpHost, canonical: 'local' })
        }
        continue
      }
      if (seenEnvNames.has(lower)) continue
      seenEnvNames.add(lower)
      const childSsh = lookupSshTarget(cfg, childName, rawChildEpHost)
      if (hubSshByHostOut) hubSshByHostOut.set(childName, hub.sshTarget)
      relayTasks.push(
        (async (): Promise<RemoteHostResult> => {
          const [res, remotePsRes, metrics] = await Promise.all([
            relayCli(hub.sshTarget, ['orchestration', 'worker-list', '--environment', childName, '--json']).catch(() => null),
            relayCli(hub.sshTarget, ['worktree', 'ps', '--environment', childName, '--since', '24h', '--json']).catch(() => null),
            metricsRunner(childName, childSsh, hub.sshTarget).catch(() => null)
          ])
          const workers = Array.isArray((res as { workers?: unknown })?.workers)
            ? ((res as { workers: RawRemoteWorker[] }).workers)
            : []
          const remotePs = Array.isArray((remotePsRes as { worktrees?: unknown })?.worktrees)
            ? ((remotePsRes as { worktrees: RawWorktreePs[] }).worktrees)
            : []
          return {
            env: childEnv,
            envName: childName,
            sshTarget: childSsh,
            httpRelay: null,
            httpRelaySnap: null,
            viaHub: hub.envName,
            viaHubSsh: hub.sshTarget,
            ok: res !== null || remotePsRes !== null || metrics !== null,
            workers,
            remotePs,
            hostedBots: [],
            dispatches: [],
            needsYou: [],
            metrics,
            rex: null
          }
        })()
      )
    }
  }
  if (relayTasks.length > 0) {
    relayedResults.push(...(await Promise.all(relayTasks)))
  }

  const remoteResults: RemoteHostResult[] = [...directRemoteResults, ...relayedResults]

  // Merge any Bots reported by remote hubs that weren't in local rawBots
  const knownBotNames = new Set(rawBots.map((b) => (b.name || '').toLowerCase()))
  for (const r of remoteResults) {
    for (const hb of r.hostedBots) {
      const k = (hb.name || '').toLowerCase()
      if (k && !knownBotNames.has(k)) {
        knownBotNames.add(k)
        rawBots.push(hb)
      }
    }
  }

  // Index Bot Homes & Environment IDs across ALL machines (stripping runtime: prefix)
  const envNameById = new Map<string, string>()
  for (const r of remoteResults) {
    const name = r.envName
    if (!name) continue
    envNameById.set(name.toLowerCase(), name)
    if (r.env.id) {
      envNameById.set(r.env.id.toLowerCase(), name)
      envNameById.set(`runtime:${r.env.id.toLowerCase()}`, name)
    }
    if (r.env.runtimeId) {
      envNameById.set(r.env.runtimeId.toLowerCase(), name)
      envNameById.set(`runtime:${r.env.runtimeId.toLowerCase()}`, name)
    }
  }
  for (const ea of extraEnvAliases) {
    const al = ea.alias.toLowerCase()
    if (al) {
      if (!envNameById.has(al)) envNameById.set(al, ea.canonical)
      if (!envNameById.has(`runtime:${al}`)) envNameById.set(`runtime:${al}`, ea.canonical)
    }
  }
  const resolveHostId = (rawHostId?: string | null): HostId => {
    if (!rawHostId || rawHostId === 'local') return 'local'
    const lower = rawHostId.toLowerCase()
    const stripped = lower.replace(/^runtime:/, '')
    return envNameById.get(lower) || envNameById.get(stripped) || rawHostId
  }

  const psByBotHome = new Map<string, RawWorktreePs>()
  const botHostByName = new Map<string, HostId>()
  const botNameByWorkspaceId = new Map<string, string>()
  const ambiguousBareWorkspaces = new Set<string>()
  const hostWsByBotName = new Map<string, string>()
  const globalPsByWorkspace = new Map<string, RawWorktreePs>()
  const folderWorkspaceByTitle = new Map<string, string>()
  const folderWorkspaceByHostTitle = new Map<string, string>()

  const registerFolderKey = (
    ownerHost: HostId,
    rawKey: string | null | undefined,
    worktreeId: string,
    force = false
  ) => {
    const k = typeof rawKey === 'string' ? rawKey.trim().toLowerCase() : ''
    if (!k) return
    const scopedKey = `${ownerHost}::${k}`
    if (force || !folderWorkspaceByHostTitle.has(scopedKey)) {
      folderWorkspaceByHostTitle.set(scopedKey, worktreeId)
    }
    const lowerScopedKey = `${ownerHost.toLowerCase()}::${k}`
    if (force || !folderWorkspaceByHostTitle.has(lowerScopedKey)) {
      folderWorkspaceByHostTitle.set(lowerScopedKey, worktreeId)
    }
    if (ownerHost === 'local' && (force || !folderWorkspaceByTitle.has(k))) {
      folderWorkspaceByTitle.set(k, worktreeId)
    }
  }

  const registerFolderWorkspace = (
    ownerHost: HostId,
    worktreeId: string | null | undefined,
    displayName?: string | null,
    botName?: string | null,
    wsPath?: string | null,
    isBotHome = false
  ) => {
    if (!worktreeId || !isFolderWorkspaceId(worktreeId)) return
    if (displayName) registerFolderKey(ownerHost, displayName, worktreeId, !isBotHome)
    if (botName) registerFolderKey(ownerHost, botName, worktreeId, isBotHome)
    if (wsPath) {
      const cleaned = wsPath.replace(/\\/g, '/').replace(/\/+$/, '')
      const base = cleaned.split('/').filter(Boolean).pop()?.trim().toLowerCase() || ''
      if (base) {
        registerFolderKey(ownerHost, base, worktreeId, false)
        const noGroup = base.replace(/^group-/, '')
        if (noGroup && noGroup !== base) {
          registerFolderKey(ownerHost, noGroup, worktreeId, false)
        }
        const spaced = noGroup.replace(/-/g, ' ').replace(/\s+/g, ' ').trim()
        if (spaced && spaced !== base) {
          registerFolderKey(ownerHost, spaced, worktreeId, false)
        }
      }
    }
  }

  const registerBotWorkspace = (ownerHost: HostId, worktreeId: string, botName: string) => {
    if (!worktreeId || !botName) return
    botNameByWorkspaceId.set(`${ownerHost}::${worktreeId}`, botName)
    if (!ambiguousBareWorkspaces.has(worktreeId)) {
      const existingBare = botNameByWorkspaceId.get(worktreeId)
      if (!existingBare) {
        botNameByWorkspaceId.set(worktreeId, botName)
      } else if (existingBare !== botName) {
        ambiguousBareWorkspaces.add(worktreeId)
        botNameByWorkspaceId.delete(worktreeId)
      }
    }
  }

  const lookupBotByWorkspaceId = (
    worktreeId: string | null | undefined,
    ...preferredHosts: (HostId | null | undefined)[]
  ): string | null => {
    if (!worktreeId) return null
    for (const h of preferredHosts) {
      if (!h) continue
      const scoped = botNameByWorkspaceId.get(`${h}::${worktreeId}`)
      if (scoped) return scoped
    }
    return botNameByWorkspaceId.get(worktreeId) || null
  }

  for (const ws of hostWorkspaces) {
    const ownerHost = resolveHostId(ws.hostId)
    if (ws.id && isFolderWorkspaceId(ws.id)) {
      registerFolderWorkspace(ownerHost, ws.id, ws.name, ws.kind === 'folder' ? ws.name : null, ws.path, false)
    }
    if (ws.kind === 'folder' && ws.name) {
      hostWsByBotName.set(ws.name.toLowerCase(), ws.id)
      registerBotWorkspace(ownerHost, ws.id, ws.name)
    }
  }

  const localBotHomes = new Set<string>()
  for (const bName of selfRelayedBotNames) {
    botHostByName.set(bName, 'local')
    localBotHomes.add(bName)
  }
  for (const row of rawLocalPs) {
    if (row.worktreeId && !globalPsByWorkspace.has(row.worktreeId)) {
      globalPsByWorkspace.set(row.worktreeId, row)
    }
    const rowOwnerHost = resolveHostId(row.hostId)
    if (row.worktreeId && isFolderWorkspaceId(row.worktreeId)) {
      registerFolderWorkspace(rowOwnerHost, row.worktreeId, row.displayName, row.bot, row.path, Boolean(row.botHome))
    }
    if (row.botHome && row.bot) {
      psByBotHome.set(row.bot, row)
      botHostByName.set(row.bot, rowOwnerHost)
      if (rowOwnerHost === 'local') localBotHomes.add(row.bot)
      if (row.worktreeId) registerBotWorkspace(rowOwnerHost, row.worktreeId, row.bot)
    }
  }

  // Authoritative Bot ownership from each remote/relayed host's own bot list & botHome records
  for (const { envName, remotePs, hostedBots, httpRelay } of remoteResults) {
    for (const hb of hostedBots) {
      if (hb.name && (httpRelay || !localBotHomes.has(hb.name))) {
        botHostByName.set(hb.name, envName)
      }
    }
    for (const row of remotePs) {
      if (row.worktreeId) {
        const existing = globalPsByWorkspace.get(row.worktreeId)
        if (!existing || (row.bot && !existing.bot) || (row.lastActivityAt ?? 0) > (existing.lastActivityAt ?? 0)) {
          globalPsByWorkspace.set(row.worktreeId, row)
        }
      }
      const rowOwnerHost = row.hostId && row.hostId !== 'local' ? resolveHostId(row.hostId) : envName
      if (row.worktreeId && isFolderWorkspaceId(row.worktreeId)) {
        registerFolderWorkspace(rowOwnerHost, row.worktreeId, row.displayName, row.bot, row.path, Boolean(row.botHome))
      }
      if (row.botHome && row.bot) {
        const ownerHost = rowOwnerHost
        if (ownerHost === 'local') localBotHomes.add(row.bot)
        const existingHost = botHostByName.get(row.bot)
        const existingTs = psByBotHome.get(row.bot)?.lastActivityAt ?? -1
        const nextTs = row.lastActivityAt ?? 0
        const preserveLocalOwner = localBotHomes.has(row.bot) && ownerHost !== 'local'
        if (
          !preserveLocalOwner &&
          (!existingHost || existingHost === ownerHost || (!localBotHomes.has(row.bot) && existingHost === 'local') || nextTs >= existingTs)
        ) {
          if (!psByBotHome.has(row.bot) || existingHost !== ownerHost || nextTs >= existingTs) {
            psByBotHome.set(row.bot, row)
          }
          botHostByName.set(row.bot, ownerHost)
        }
        if (row.worktreeId) registerBotWorkspace(ownerHost, row.worktreeId, row.bot)
      }
    }
  }

  if (folderWorkspaceByTitleOut) {
    for (const [k, v] of folderWorkspaceByTitle.entries()) {
      folderWorkspaceByTitleOut.set(k, v)
    }
    for (const [k, v] of folderWorkspaceByHostTitle.entries()) {
      folderWorkspaceByTitleOut.set(k, v)
    }
  }

  const pickBestAgent = (agents?: RawPsAgent[]): RawPsAgent | null => {
    if (!agents || agents.length === 0) return null
    const working = agents.find((a) => a.state === 'working')
    if (working) return working
    const sorted = [...agents].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    return sorted[0] || null
  }

  const pickAgentSummary = (agent: RawPsAgent | null): string | null => {
    if (!agent) return null
    const candidates = [agent.activity?.title, agent.taskTitle, agent.prompt]
    for (const raw of candidates) {
      if (!raw) continue
      let text = raw.trim()
      if (text.includes('Subject:')) {
        const subjMatch = text.match(/Subject:\s*([^\n]+)/)
        if (subjMatch?.[1]?.trim()) text = subjMatch[1].trim()
      }
      if (/^You are working inside Orca/i.test(text)) {
        const taskMatch = text.match(/(?:Task|Goal|Objective|Subject):\s*([^\n]+)/i)
        if (taskMatch?.[1]?.trim()) text = taskMatch[1].trim()
        else continue
      }
      if (/^─{3,}\s*From:/i.test(text)) continue
      const singleLine = text.replace(/\s+/g, ' ').trim()
      if (!singleLine) continue
      return singleLine.length > 120 ? `${singleLine.slice(0, 119)}…` : singleLine
    }
    return null
  }

  // Collect authoritative real dispatch records (dispatchId -> Bot + server + title) from local Bots + remote hubs
  const dispatchById = new Map<string, RawBotDispatch>()
  const dispatchByWorkspace = new Map<string, RawBotDispatch>()
  const botTrafficServers = new Map<string, { server: string; startedAt: number; state: string | null }[]>()

  const ingestDispatch = (d: RawBotDispatch, sourceHost: HostId) => {
    if (!d?.bot) return
    if (d.dispatchId && !dispatchById.has(d.dispatchId)) {
      dispatchById.set(d.dispatchId, d)
    }
    if (d.workspace && !dispatchByWorkspace.has(d.workspace)) {
      dispatchByWorkspace.set(d.workspace, d)
    }
    const rawSrv = typeof d.server === 'string' ? d.server.trim() : ''
    const resolvedSrv = (!rawSrv || rawSrv.toLowerCase() === 'local') ? sourceHost : resolveHostId(rawSrv)
    if (resolvedSrv) {
      const list = botTrafficServers.get(d.bot) || []
      list.push({ server: resolvedSrv, startedAt: d.startedAt ?? 0, state: d.state || null })
      botTrafficServers.set(d.bot, list)
    }
  }

  const rawNeedsYouEntries: Array<{ raw: RawNeedsYouItem; sourceHost: HostId; fallbackBot?: string }> = []

  for (const r of remoteResults) {
    for (const d of r.dispatches) ingestDispatch(d, r.envName)
    for (const ny of r.needsYou) rawNeedsYouEntries.push({ raw: ny, sourceHost: r.envName })
  }
  for (const d of selfRelayedDispatches) ingestDispatch(d, 'local')
  for (const ny of selfRelayedNeedsYou) rawNeedsYouEntries.push({ raw: ny, sourceHost: 'local' })

  // Also query local Bot work lists & needs-you queues for Bots hosted locally (never guessing from names)
  const localOwnedBots = rawBots.filter((b) => {
    if (!b.name) return false
    const owner = botHostByName.get(b.name) || controlHostId
    return owner === 'local'
  })
  if (includeLocal && localOwnedBots.length > 0) {
    const localBotPolls = await Promise.all(
      localOwnedBots.map(async (b) => {
        const [res, nyRes] = await Promise.all([
          cli(['bot', 'work', 'list', '--bot', b.name!, '--json']).catch(() => null),
          cli(['bot', 'item', 'list', '--bot', b.name!, '--status', 'needs-you', '--json']).catch(() => null)
        ])
        const items = Array.isArray((res as { items?: unknown })?.items)
          ? ((res as { items: Array<{ dispatchId?: string | null; workspace?: string | null; server?: string | null; title?: string | null; comment?: string | null; state?: string | null; startedAt?: number | null }> }).items)
          : []
        const dispatches = items.slice(0, 20).map((it): RawBotDispatch => ({
          bot: b.name!,
          dispatchId: it.dispatchId || null,
          workspace: it.workspace || null,
          server: it.server || null,
          title: it.title || null,
          comment: typeof it.comment === 'string' ? it.comment : null,
          state: it.state || null,
          startedAt: typeof it.startedAt === 'number' ? it.startedAt : null
        }))
        const nyItems = Array.isArray((nyRes as { items?: unknown })?.items)
          ? ((nyRes as { items: RawNeedsYouItem[] }).items)
          : []
        return { botName: b.name!, dispatches, nyItems }
      })
    )
    for (const row of localBotPolls) {
      for (const d of row.dispatches) ingestDispatch(d, 'local')
      for (const ny of row.nyItems) {
        rawNeedsYouEntries.push({ raw: ny, sourceHost: 'local', fallbackBot: row.botName })
      }
    }
  }

  // Direct paired control host without HTTP hub relay: query needs-you items via paired CLI
  if (controlHostId !== 'local') {
    const ctrlRemote = directRemoteResults.find((r) => r.envName === controlHostId)
    if (!ctrlRemote?.httpRelay) {
      const ctrlOwnedBots = rawBots.filter((b) => {
        if (!b.name) return false
        const owner = botHostByName.get(b.name) || controlHostId
        return owner === controlHostId
      })
      if (ctrlOwnedBots.length > 0) {
        const ctrlNyPolls = await Promise.all(
          ctrlOwnedBots.map(async (b) => {
            const nyRes = await cli([
              'bot', 'item', 'list', '--environment', controlHostId, '--bot', b.name!, '--status', 'needs-you', '--json'
            ]).catch(() => null)
            const nyItems = Array.isArray((nyRes as { items?: unknown })?.items)
              ? ((nyRes as { items: RawNeedsYouItem[] }).items)
              : []
            return { botName: b.name!, nyItems }
          })
        )
        for (const row of ctrlNyPolls) {
          for (const ny of row.nyItems) {
            rawNeedsYouEntries.push({ raw: ny, sourceHost: controlHostId, fallbackBot: row.botName })
          }
        }
      }
    }
  }

  const knownSquads = new Set<string>(rawBots.map((b) => classifySquad(b.name)))

  const workers: WorkerNodeInfo[] = []
  const seenWorkspaces = new Set<string>()
  const terminalOrIdleStates = new Set(['inactive', 'idle', 'succeeded', 'done', 'failed', 'stopped'])
  const workerStateScore = (s: WorkerNodeInfo['state']) =>
    s === 'working' ? 3 : s === 'permission' ? 2 : s === 'succeeded' ? 1 : 0
  const rawWorkerPriority = (w: RawRemoteWorker): number => {
    if (w.state === 'working') return 4
    if (w.state === 'permission' || w.state === 'blocked') return 3
    if (w.liveness === 'live' && (!w.state || !terminalOrIdleStates.has(w.state))) return 2
    if (w.state === 'succeeded' || w.state === 'done') return 1
    return 0
  }

  if (includeLocal) {
    const sortedLocalWorkers = [...rawLocalWorkers].sort((a, b) => {
      const pDiff = rawWorkerPriority(b) - rawWorkerPriority(a)
      if (pDiff !== 0) return pDiff
      const aPs = a.workspace ? globalPsByWorkspace.get(a.workspace) : undefined
      const bPs = b.workspace ? globalPsByWorkspace.get(b.workspace) : undefined
      const aAgentWorking = pickBestAgent(aPs?.agents)?.state === 'working' ? 1 : 0
      const bAgentWorking = pickBestAgent(bPs?.agents)?.state === 'working' ? 1 : 0
      if (bAgentWorking !== aAgentWorking) return bAgentWorking - aAgentWorking
      const aTs = Number(
        (a.dispatchId ? dispatchById.get(a.dispatchId)?.startedAt : null) ??
          aPs?.lastActivityAt ??
          (a.workspace ? dispatchByWorkspace.get(a.workspace)?.startedAt : null) ??
          0
      )
      const bTs = Number(
        (b.dispatchId ? dispatchById.get(b.dispatchId)?.startedAt : null) ??
          bPs?.lastActivityAt ??
          (b.workspace ? dispatchByWorkspace.get(b.workspace)?.startedAt : null) ??
          0
      )
      return bTs - aTs
    })

    const localAgentByWs = new Map<string, string>()
    const localWorkerByWs = new Map<string, RawRemoteWorker>()
    for (const lw of sortedLocalWorkers) {
      const ws = lw.workspace || ''
      const wsPath = ws.includes('::') ? ws.split('::')[1] : ws
      if (ws) {
        if (lw.agent && !localAgentByWs.has(ws)) localAgentByWs.set(ws, lw.agent)
        if (!localWorkerByWs.has(ws)) localWorkerByWs.set(ws, lw)
      }
      if (wsPath) {
        if (lw.agent && !localAgentByWs.has(wsPath)) localAgentByWs.set(wsPath, lw.agent)
        if (!localWorkerByWs.has(wsPath)) localWorkerByWs.set(wsPath, lw)
      }
    }

    const seenLocalWorkspaces = new Set<string>()
    const seenLocalDispatchIds = new Set<string>()

    for (const row of rawLocalPs) {
      if (row.botHome && row.bot) continue
      if (row.repo === 'Bots') continue
      const wtId = row.worktreeId || row.path || ''
      if (wtId) {
        seenWorkspaces.add(wtId)
        seenLocalWorkspaces.add(wtId)
      }
      if (row.path) seenLocalWorkspaces.add(row.path)
      const bestAgent = pickBestAgent(row.agents)
      const localW =
        (row.worktreeId ? localWorkerByWs.get(row.worktreeId) : undefined) ||
        (row.path ? localWorkerByWs.get(row.path) : undefined)
      const psState = mapWorkerState(row.status, undefined, bestAgent?.state)
      const localWState = localW ? mapWorkerState(localW.state, localW.liveness, bestAgent?.state) : null
      const state =
        psState === 'idle' && (localWState === 'working' || localWState === 'permission')
          ? localWState
          : psState
      const host = resolveHostId(row.hostId)
      const parentWsKey = row.crossStoreParent?.parent?.workspaceKey || null
      const dispatchRec =
        (localW?.dispatchId && dispatchById.get(localW.dispatchId)) ||
        (row.worktreeId && dispatchByWorkspace.get(row.worktreeId)) ||
        null
      // Strictly real Orca provenance: crossStoreParent, explicit row.bot, or real bot work dispatch
      const bot =
        lookupBotByWorkspaceId(parentWsKey, host, 'local', controlHostId) ||
        row.bot ||
        dispatchRec?.bot ||
        null
      const cleanLocalPath = stripOsHomePrefix(row.path)
      const squad = classifySquad(bot || `${row.displayName || ''} ${row.repo || ''} ${row.branch || ''} ${cleanLocalPath}`, knownSquads)
      const dispId = localW?.dispatchId || dispatchRec?.dispatchId || null
      if (dispId) seenLocalDispatchIds.add(dispId)
      const wLastActivityAt = row.lastActivityAt ?? dispatchRec?.startedAt ?? null
      const wProg = extractProgressPercentage({
        comment: row.comment ?? dispatchRec?.comment,
        lastAssistantMessage: bestAgent?.lastAssistantMessage,
        taskTitle: bestAgent?.taskTitle,
        activityTitle: bestAgent?.activity?.title
      })
      workers.push({
        id: wtId || `${row.repo}:${row.displayName}`,
        title: formatWorktreeTitle(row.displayName, row.repo, row.branch, 'workspace'),
        host,
        bot,
        parentBotWorkspaceId: parentWsKey,
        squad,
        agent:
          (row.worktreeId && localAgentByWs.get(row.worktreeId)) ||
          (row.path && localAgentByWs.get(row.path)) ||
          bestAgent?.agentType ||
          bestAgent?.agent ||
          'antigravity',
        state,
        branch: row.branch ? row.branch.replace(/^refs\/heads\//, '') : null,
        workspaceId: row.worktreeId || null,
        workspacePath: row.path || '',
        sessionId: bestAgent?.orcaSessionId || null,
        terminalId: localW?.terminal || null,
        dispatchId: dispId,
        liveness: localW?.liveness || null,
        sessionTitle: pickAgentSummary(bestAgent) || dispatchRec?.title || null,
        activeToolName: bestAgent?.state === 'working' ? (bestAgent.toolName || null) : null,
        lastActivityAt: wLastActivityAt,
        progressPct: wProg.progressPct,
        progressSource: wProg.progressSource,
        stalled: isWorkerStalled(state, wLastActivityAt, snapshotNowMs)
      })
    }

    for (const w of sortedLocalWorkers) {
      const ws = w.workspace || ''
      const wsPath = ws.includes('::') ? ws.split('::')[1] : ws
      if (ws && (seenLocalWorkspaces.has(ws) || (wsPath && seenLocalWorkspaces.has(wsPath)))) continue
      if (w.dispatchId && seenLocalDispatchIds.has(w.dispatchId)) continue
      const matchedPs = ws ? globalPsByWorkspace.get(ws) : undefined
      if (matchedPs?.botHome || matchedPs?.repo === 'Bots') continue
      if (ws) {
        seenWorkspaces.add(ws)
        seenLocalWorkspaces.add(ws)
      }
      if (wsPath) seenLocalWorkspaces.add(wsPath)
      if (w.dispatchId) seenLocalDispatchIds.add(w.dispatchId)

      const bestAgent = pickBestAgent(matchedPs?.agents)
      const resolvedPath = matchedPs?.path || wsPath
      const shortName = formatWorktreeTitle(
        matchedPs?.displayName,
        matchedPs?.repo,
        matchedPs?.branch,
        resolvedPath.split('/').filter(Boolean).pop() || w.dispatchId || 'worker'
      )
      const mapped = mapWorkerState(w.state, w.liveness, bestAgent?.state)
      const parentWsKey = matchedPs?.crossStoreParent?.parent?.workspaceKey || null
      const dispatchRec = (w.dispatchId && dispatchById.get(w.dispatchId)) || (ws && dispatchByWorkspace.get(ws)) || null
      const bot =
        dispatchRec?.bot ||
        lookupBotByWorkspaceId(parentWsKey, 'local', controlHostId) ||
        matchedPs?.bot ||
        null
      const cleanLocalPath = stripOsHomePrefix(resolvedPath)
      const squad = classifySquad(bot || `${shortName} ${matchedPs?.repo || ''} ${cleanLocalPath}`, knownSquads)
      const wLastActivityAt = matchedPs?.lastActivityAt ?? dispatchRec?.startedAt ?? null
      const wProg = extractProgressPercentage({
        comment: matchedPs?.comment ?? dispatchRec?.comment,
        lastAssistantMessage: bestAgent?.lastAssistantMessage,
        taskTitle: bestAgent?.taskTitle,
        activityTitle: bestAgent?.activity?.title
      })

      workers.push({
        id: w.dispatchId || ws || shortName,
        title: shortName,
        host: 'local',
        bot,
        parentBotWorkspaceId: parentWsKey,
        squad,
        agent: w.agent || bestAgent?.agentType || 'antigravity',
        state: mapped,
        branch: matchedPs?.branch ? matchedPs.branch.replace(/^refs\/heads\//, '') : null,
        workspaceId: ws || null,
        workspacePath: resolvedPath,
        sessionId: bestAgent?.orcaSessionId || null,
        terminalId: w.terminal || null,
        dispatchId: w.dispatchId || dispatchRec?.dispatchId || null,
        liveness: w.liveness || null,
        sessionTitle: pickAgentSummary(bestAgent) || dispatchRec?.title || null,
        activeToolName: bestAgent?.state === 'working' ? (bestAgent.toolName || null) : null,
        lastActivityAt: wLastActivityAt,
        progressPct: wProg.progressPct,
        progressSource: wProg.progressSource,
        stalled: isWorkerStalled(mapped, wLastActivityAt, snapshotNowMs)
      })
    }
  }

  for (const { envName, viaHub, workers: rWorkers, remotePs } of remoteResults) {
    const hubChainHosts = viaHub
      ? viaHub.split(/\s*(?:→|->)\s*/).map((s) => s.trim()).filter(Boolean).reverse()
      : []
    const psByWorkspace = new Map<string, RawWorktreePs>()
    for (const rps of remotePs) {
      if (!rps.worktreeId) continue
      const existing = psByWorkspace.get(rps.worktreeId)
      if (!existing || (rps.bot && !existing.bot) || (rps.lastActivityAt ?? 0) > (existing.lastActivityAt ?? 0)) {
        psByWorkspace.set(rps.worktreeId, rps)
      }
    }

    // Sort rWorkers BEFORE deduplicating/trimming so active working/live workers always win over older exited entries
    const sortedRWorkers = [...rWorkers].sort((a, b) => {
      const pDiff = rawWorkerPriority(b) - rawWorkerPriority(a)
      if (pDiff !== 0) return pDiff
      const aPs = a.workspace ? (psByWorkspace.get(a.workspace) || globalPsByWorkspace.get(a.workspace)) : undefined
      const bPs = b.workspace ? (psByWorkspace.get(b.workspace) || globalPsByWorkspace.get(b.workspace)) : undefined
      const aAgentWorking = pickBestAgent(aPs?.agents)?.state === 'working' ? 1 : 0
      const bAgentWorking = pickBestAgent(bPs?.agents)?.state === 'working' ? 1 : 0
      if (bAgentWorking !== aAgentWorking) return bAgentWorking - aAgentWorking
      const aTs = Number(
        (a.dispatchId ? dispatchById.get(a.dispatchId)?.startedAt : null) ??
          aPs?.lastActivityAt ??
          (a.workspace ? dispatchByWorkspace.get(a.workspace)?.startedAt : null) ??
          0
      )
      const bTs = Number(
        (b.dispatchId ? dispatchById.get(b.dispatchId)?.startedAt : null) ??
          bPs?.lastActivityAt ??
          (b.workspace ? dispatchByWorkspace.get(b.workspace)?.startedAt : null) ??
          0
      )
      return bTs - aTs
    })

    const seenRemoteWs = new Set<string>()
    for (const w of sortedRWorkers) {
      const ws = w.workspace || ''
      if (ws && seenRemoteWs.has(ws)) continue
      if (ws) seenRemoteWs.add(ws)
      const matchedPs = ws ? (psByWorkspace.get(ws) || globalPsByWorkspace.get(ws)) : undefined
      if (matchedPs?.botHome || matchedPs?.repo === 'Bots') continue
      const bestAgent = pickBestAgent(matchedPs?.agents)
      const wsPath = matchedPs?.path || (ws.includes('::') ? ws.split('::')[1] : ws)
      const shortName = formatWorktreeTitle(
        matchedPs?.displayName,
        matchedPs?.repo,
        matchedPs?.branch,
        wsPath.split('/').filter(Boolean).pop() || w.dispatchId || 'worker'
      )
      const mapped = mapWorkerState(w.state, w.liveness, bestAgent?.state)

      const parentWsKey = matchedPs?.crossStoreParent?.parent?.workspaceKey || null
      const dispatchRec = (w.dispatchId && dispatchById.get(w.dispatchId)) || (ws && dispatchByWorkspace.get(ws)) || null
      // Strictly real Orca provenance: real dispatchId, crossStoreParent, or explicit matchedPs.bot (zero name guessing)
      const bot =
        dispatchRec?.bot ||
        lookupBotByWorkspaceId(parentWsKey, envName, ...hubChainHosts, controlHostId) ||
        matchedPs?.bot ||
        null
      const cleanRemotePath = stripOsHomePrefix(wsPath)
      const squad = classifySquad(bot || `${shortName} ${matchedPs?.repo || ''} ${cleanRemotePath}`, knownSquads)
      const wLastActivityAt = matchedPs?.lastActivityAt ?? dispatchRec?.startedAt ?? null
      const wProg = extractProgressPercentage({
        comment: matchedPs?.comment ?? dispatchRec?.comment,
        lastAssistantMessage: bestAgent?.lastAssistantMessage,
        taskTitle: bestAgent?.taskTitle,
        activityTitle: bestAgent?.activity?.title
      })

      workers.push({
        id: w.dispatchId || ws || shortName,
        title: shortName,
        host: envName,
        bot,
        parentBotWorkspaceId: parentWsKey,
        squad,
        agent: w.agent || bestAgent?.agentType || 'antigravity',
        state: mapped,
        branch: matchedPs?.branch ? matchedPs.branch.replace(/^refs\/heads\//, '') : null,
        workspaceId: ws || null,
        workspacePath: wsPath,
        sessionId: bestAgent?.orcaSessionId || null,
        terminalId: w.terminal || null,
        dispatchId: w.dispatchId || null,
        liveness: w.liveness || null,
        sessionTitle: pickAgentSummary(bestAgent) || dispatchRec?.title || null,
        activeToolName: bestAgent?.state === 'working' ? (bestAgent.toolName || null) : null,
        lastActivityAt: wLastActivityAt,
        progressPct: wProg.progressPct,
        progressSource: wProg.progressSource,
        stalled: isWorkerStalled(mapped, wLastActivityAt, snapshotNowMs)
      })
    }

    const sortedRemotePs = [...remotePs].sort((a, b) => {
      const aState = mapWorkerState(a.status, undefined, pickBestAgent(a.agents)?.state)
      const bState = mapWorkerState(b.status, undefined, pickBestAgent(b.agents)?.state)
      const diff = workerStateScore(bState) - workerStateScore(aState)
      if (diff !== 0) return diff
      return (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0)
    })

    for (const rps of sortedRemotePs) {
      const ws = rps.worktreeId || ''
      if (!ws || seenRemoteWs.has(ws)) continue
      if (rps.botHome || rps.repo === 'Bots') continue
      // Skip worktrees whose resolved runtime host belongs to a different paired node (e.g. hub's ps listing a downstream Ubuntu worker)
      const rpsResolvedHost = rps.hostId && rps.hostId !== 'local' ? resolveHostId(rps.hostId) : envName
      if (rpsResolvedHost !== envName) continue
      seenRemoteWs.add(ws)
      const bestAgent = pickBestAgent(rps.agents)
      const mapped = mapWorkerState(rps.status, undefined, bestAgent?.state)
      const parentWsKey = rps.crossStoreParent?.parent?.workspaceKey || null
      const dispatchRec = dispatchByWorkspace.get(ws) || null
      const bot =
        lookupBotByWorkspaceId(parentWsKey, envName, ...hubChainHosts, controlHostId) ||
        rps.bot ||
        dispatchRec?.bot ||
        null
      const cleanRpsPath = stripOsHomePrefix(rps.path)
      const squad = classifySquad(bot || `${rps.displayName || ''} ${rps.repo || ''} ${cleanRpsPath}`, knownSquads)
      const wLastActivityAt = rps.lastActivityAt ?? dispatchRec?.startedAt ?? null
      const wProg = extractProgressPercentage({
        comment: rps.comment ?? dispatchRec?.comment,
        lastAssistantMessage: bestAgent?.lastAssistantMessage,
        taskTitle: bestAgent?.taskTitle,
        activityTitle: bestAgent?.activity?.title
      })
      workers.push({
        id: ws,
        title: formatWorktreeTitle(rps.displayName, rps.repo, rps.branch, 'workspace'),
        host: envName,
        bot,
        parentBotWorkspaceId: parentWsKey,
        squad,
        agent: bestAgent?.agentType || bestAgent?.agent || 'antigravity',
        state: mapped,
        branch: rps.branch ? rps.branch.replace(/^refs\/heads\//, '') : null,
        workspaceId: ws,
        workspacePath: rps.path || '',
        sessionId: bestAgent?.orcaSessionId || null,
        terminalId: null,
        dispatchId: dispatchRec?.dispatchId || null,
        liveness: null,
        sessionTitle: pickAgentSummary(bestAgent) || dispatchRec?.title || null,
        activeToolName: bestAgent?.state === 'working' ? (bestAgent.toolName || null) : null,
        lastActivityAt: wLastActivityAt,
        progressPct: wProg.progressPct,
        progressSource: wProg.progressSource,
        stalled: isWorkerStalled(mapped, wLastActivityAt, snapshotNowMs)
      })
    }
  }

  if (includeLocal && rawLocalPs.length === 0 && hostWorkspaces.length > 0) {
    for (const ws of hostWorkspaces) {
      if (ws.kind !== 'worktree' || seenWorkspaces.has(ws.id)) continue
      const mapped = mapWorkerState(ws.status?.state)
      const host = ws.hostId || 'local'
      const dispatchRec = dispatchByWorkspace.get(ws.id) || null
      const squad = classifySquad(dispatchRec?.bot || ws.project || ws.name || ws.path, knownSquads)
      const wLastActivityAt = ws.status?.lastActivityAt ?? null
      const wProg = extractProgressPercentage({
        comment: dispatchRec?.comment,
        taskTitle: dispatchRec?.title
      })
      workers.push({
        id: ws.id,
        title: ws.name || ws.branch || 'worktree',
        host,
        bot: dispatchRec?.bot || null,
        parentBotWorkspaceId: null,
        squad,
        agent: 'antigravity',
        state: mapped,
        branch: ws.branch,
        workspaceId: ws.id,
        workspacePath: ws.path,
        sessionId: null,
        terminalId: null,
        dispatchId: dispatchRec?.dispatchId || null,
        liveness: null,
        sessionTitle: dispatchRec?.title || null,
        activeToolName: null,
        lastActivityAt: wLastActivityAt,
        progressPct: wProg.progressPct,
        progressSource: wProg.progressSource,
        stalled: isWorkerStalled(mapped, wLastActivityAt, snapshotNowMs)
      })
    }
  }

  const hosts: HostNodeInfo[] = []
  const botCountsByHost = new Map<string, number>()
  for (const ownerHost of botHostByName.values()) {
    botCountsByHost.set(ownerHost, (botCountsByHost.get(ownerHost) || 0) + 1)
  }

  if (includeLocal) {
    const localHasBots = (botCountsByHost.get('local') || 0) > 0 || controlHostId === 'local'
    if (collectOptions?.hostOfflineSince) collectOptions.hostOfflineSince.delete('local')
    hosts.push({
      id: 'local',
      label: cleanLocalHostLabel(),
      role: localHasBots ? 'CONTROL PLANE · LOCAL' : 'MONITORING CONSOLE',
      specs: formatHostSpecs(localMetrics, os.platform() === 'darwin' ? 'macOS' : 'Local'),
      endpoint: 'local',
      online: true,
      offlineSince: null,
      isControlPlane: localHasBots,
      activeWorkers: workers.filter((w) => w.host === 'local' && w.state === 'working').length,
      totalWorkspaces: hostWorkspaces.filter((w) => !w.hostId || w.hostId === 'local').length,
      metrics: localMetrics
    })
  }

  for (const { env, envName, viaHub, ok, metrics } of remoteResults) {
    const isCtrl = envName === controlHostId || (botCountsByHost.get(envName) || 0) > 0
    const hasGpu = Boolean(metrics?.gpu)
    const hubSuffix = viaHub ? ` · VIA ${viaHub.toUpperCase()}` : ''
    let offlineSince: number | null = null
    if (!ok) {
      offlineSince = collectOptions?.hostOfflineSince?.get(envName) ?? snapshotNowMs
      collectOptions?.hostOfflineSince?.set(envName, offlineSince)
    } else {
      collectOptions?.hostOfflineSince?.delete(envName)
    }
    hosts.push({
      id: envName,
      label: envName.toUpperCase(),
      role: isCtrl
        ? 'REMOTE CONTROL PLANE'
        : hasGpu
          ? `GPU COMPUTE NODE${hubSuffix}`
          : `PAIRED COMPUTE NODE${hubSuffix}`,
      specs: formatHostSpecs(metrics, viaHub ? `Relayed via ${viaHub}` : 'Paired Node'),
      endpoint: env.endpoints?.[0]?.endpoint || envName,
      online: ok,
      offlineSince,
      isControlPlane: isCtrl,
      activeWorkers: workers.filter((w) => w.host === envName && w.state === 'working').length,
      totalWorkspaces: workers.filter((w) => w.host === envName).length,
      metrics
    })
  }

  // Multi-host Rex telemetry, OSC 7501 correlation & background rsi-eval (strictly non-intrusive)
  const rexRunner: RexHostProbeRunner =
    collectOptions?.rexProbeRunner ?? (cli === runOrcaCliJson ? defaultRexProbeRunner : noopRexProbeRunner)
  const rsiRunner: RsiEvalRunner =
    collectOptions?.rsiEvalRunner ?? (cli === runOrcaCliJson ? defaultRsiEvalRunner : async () => null)
  const hostRexByHost = new Map<HostId, HostRexTelemetry>()
  let rsiEval: RsiEvalMetrics | null = null

  if (cfg.rexIntegration !== 'off') {
    const discoveredRexHosts = await (rexRunner.discoverHosts ? rexRunner.discoverHosts().catch(() => []) : Promise.resolve([]))
    const rexLabelByHost = new Map<HostId, string>()
    for (const r of remoteResults) {
      const epHost = extractEndpointHost(r.env.endpoints?.[0]?.endpoint)?.toLowerCase() || null
      const match = discoveredRexHosts.find((dh) => {
        if (dh.label.toLowerCase() === r.envName.toLowerCase()) return true
        if (epHost && dh.endpointHost && dh.endpointHost.toLowerCase() === epHost) return true
        return false
      })
      if (match) {
        rexLabelByHost.set(r.envName, match.label)
        if (collectOptions?.rexHostLabelsOut) collectOptions.rexHostLabelsOut.set(r.envName, match.label)
      }
    }

    const probeTasks: Array<Promise<void>> = []
    if (includeLocal) {
      probeTasks.push(
        rexRunner
          .probeHost({ hostId: 'local', isLocal: true })
          .then((res) => {
            if (res && res.available) hostRexByHost.set('local', res)
          })
          .catch(() => {})
      )
    }
    for (const r of remoteResults) {
      if (r.rex && r.rex.available) {
        hostRexByHost.set(r.envName, r.rex)
        continue
      }
      const rexHostLabel = rexLabelByHost.get(r.envName) || null
      const hasSsh = Boolean(
        cfg.sshTargets[r.envName] ||
          cfg.sshTargets[r.envName.toLowerCase()] ||
          (r.sshTarget && r.sshTarget !== r.envName && cfg.rexIntegration === 'on')
      )
      if (!rexHostLabel && !hasSsh && cfg.rexIntegration !== 'on') continue
      probeTasks.push(
        rexRunner
          .probeHost({
            hostId: r.envName,
            isLocal: false,
            sshTarget: r.sshTarget,
            rexHostLabel
          })
          .then((res) => {
            if (res && res.available) hostRexByHost.set(r.envName, res)
          })
          .catch(() => {})
      )
    }
    const rsiPromise = rsiRunner().catch(() => null)
    const [, rsiRes] = await Promise.all([Promise.all(probeTasks), rsiPromise])
    rsiEval = rsiRes
  }

  const rexAvailable = cfg.rexIntegration !== 'off' && [...hostRexByHost.values()].some((r) => r.available)
  let rexReportedActiveOsc = false
  if (rexAvailable) {
    for (const h of hosts) {
      const hr = hostRexByHost.get(h.id)
      if (hr && hr.available) {
        const cloned: HostRexTelemetry = {
          ...hr,
          blocks: Array.isArray(hr.blocks) ? hr.blocks.map((b) => ({ ...b })) : hr.blocks
        }
        h.rex = cloned
        hostRexByHost.set(h.id, cloned)
        if ((cloned.records && cloned.records.length > 0) || (cloned.blocks || []).some((b) => b.oscState && b.oscState !== 'idle')) {
          rexReportedActiveOsc = true
        }
      }
    }
    for (const w of workers) {
      const hr = hostRexByHost.get(w.host)
      if (!hr?.available || !Array.isArray(hr.blocks) || hr.blocks.length === 0) continue
      const matched = matchWorkerToRexBlock(w, hr.blocks)
      if (!matched) continue
      w.rexBlockId = matched.blockId
      w.rexSessionId = matched.sessionId
      w.rexOscState = matched.oscState ?? null
      if (
        (w.progressPct === null || w.progressPct === undefined) &&
        typeof matched.oscProgress === 'number' &&
        (matched.oscState === 'working' || matched.oscState === 'blocked')
      ) {
        w.progressPct = matched.oscProgress
        w.progressSource = 'rex_osc7501'
      }
    }
  }

  workers.sort((a, b) => {
    const diff = workerStateScore(b.state) - workerStateScore(a.state)
    if (diff !== 0) return diff
    return (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0)
  })

  // Fair per-host trimming: always preserve EVERY working worker across all hosts,
  // plus recent workers up to 5 per host, capped at 24 total via round-robin across hosts.
  const hostOrderForTrim = hosts.map((h) => h.id)
  for (const w of workers) {
    if (!hostOrderForTrim.includes(w.host)) hostOrderForTrim.push(w.host)
  }
  const workingWorkers: WorkerNodeInfo[] = []
  const workingCountByHost = new Map<string, number>()
  const recentQueueByHost = new Map<string, WorkerNodeInfo[]>()
  for (const hid of hostOrderForTrim) recentQueueByHost.set(hid, [])
  for (const w of workers) {
    if (w.state === 'working') {
      workingWorkers.push(w)
      workingCountByHost.set(w.host, (workingCountByHost.get(w.host) || 0) + 1)
    } else {
      const q = recentQueueByHost.get(w.host) || []
      q.push(w)
      recentQueueByHost.set(w.host, q)
    }
  }
  const perHostRecentQueues: WorkerNodeInfo[][] = hostOrderForTrim.map((hid) => {
    const wkWorking = workingCountByHost.get(hid) || 0
    const recentAllowance = Math.max(0, 5 - wkWorking)
    return (recentQueueByHost.get(hid) || []).slice(0, recentAllowance)
  })
  const trimmedWorkers: WorkerNodeInfo[] = [...workingWorkers]
  const nonWorkingBudget = Math.max(0, 24 - workingWorkers.length)
  let addedNonWorking = 0
  for (let slot = 0; slot < 5 && addedNonWorking < nonWorkingBudget; slot++) {
    for (const q of perHostRecentQueues) {
      if (addedNonWorking >= nonWorkingBudget) break
      if (slot < q.length) {
        trimmedWorkers.push(q[slot])
        addedNonWorking += 1
      }
    }
  }
  trimmedWorkers.sort((a, b) => {
    const diff = workerStateScore(b.state) - workerStateScore(a.state)
    if (diff !== 0) return diff
    return (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0)
  })

  const validHostIds = new Set(hosts.map((h) => h.id))
  const recentCutoffMs = Date.now() - 6 * 60 * 60 * 1000
  const isLiveDispatchState = (s?: string | null): boolean => {
    const v = (s || '').toLowerCase()
    return v === 'running' || v === 'working'
  }

  // Aggregate fleet-wide Needs You items (real bot item list + permission-blocked workers), deduped & sorted newest first
  const nowMs = snapshotNowMs
  const snoozedMap =
    storedRawSnooze && typeof storedRawSnooze === 'object' && !Array.isArray(storedRawSnooze)
      ? (storedRawSnooze as Record<string, unknown>)
      : {}
  const isLocallySnoozed = (id: string, host: string, kind: string, num: number | null): boolean => {
    const candidates = [id, `${host}:${kind}:${num ?? id}`]
    for (const k of candidates) {
      const until = snoozedMap[k]
      if (typeof until === 'number' && until > nowMs) return true
    }
    return false
  }
  const botMetaByNameLower = new Map<string, { name: string; botId: string | null; workspaceId: string | null; workspacePath: string | null }>()
  for (const b of rawBots) {
    if (!b.name) continue
    const home = psByBotHome.get(b.name)
    const wsId = home?.worktreeId ?? hostWsByBotName.get(b.name.toLowerCase()) ?? null
    const wsPath = home?.path ?? null
    const botId = parseValidBotUuid(b.id) ?? (typeof b.id === 'string' && b.id.trim() ? b.id.trim() : null)
    botMetaByNameLower.set(b.name.toLowerCase(), { name: b.name, botId, workspaceId: wsId, workspacePath: wsPath })
  }

  const dedupedNeedsYou = new Map<string, NeedsYouItem>()
  const upsertNeedsYou = (item: NeedsYouItem) => {
    if (isLocallySnoozed(item.id, item.host, item.kind, item.number)) return
    const key = `${item.host}:${item.kind}:${item.number ?? item.id}`
    const existing = dedupedNeedsYou.get(key)
    if (!existing || (item.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
      dedupedNeedsYou.set(key, item)
    }
  }

  for (let idx = 0; idx < rawNeedsYouEntries.length; idx++) {
    const { raw, sourceHost, fallbackBot } = rawNeedsYouEntries[idx]
    if (!raw || typeof raw !== 'object') continue
    const st = typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : ''
    if (st && st !== 'needs_you' && st !== 'needs-you') continue
    if (typeof raw.snoozedUntil === 'number' && raw.snoozedUntil > nowMs) continue
    const botName =
      (typeof raw.bot === 'string' && raw.bot.trim())
        ? raw.bot.trim()
        : (typeof raw.owner?.name === 'string' && raw.owner.name.trim())
          ? raw.owner.name.trim()
          : (fallbackBot || 'Bot')
    const botMeta = botMetaByNameLower.get(botName.toLowerCase())
    const extracted = extractNeedsYouQuestion(raw.question)
    const replyCount = typeof raw.replyCount === 'number' && raw.replyCount > 0 ? raw.replyCount : extracted.replyCount
    const title = normalizeNeedsYouText(raw.title, 110) || 'Needs your decision'
    const num = typeof raw.number === 'number' ? raw.number : null
    const id = String(raw.uid || raw.id || (num !== null ? `item-${num}` : `${botName}-${idx}`))
    const updatedAt =
      typeof raw.updatedAt === 'number'
        ? raw.updatedAt
        : (typeof raw.lastActivityAt === 'number' ? raw.lastActivityAt : null)
    const chatTitle = raw.chatTitle || raw.chat?.title || null
    const chatTitleLower = chatTitle ? chatTitle.trim().toLowerCase() : ''
    const chatWorkspaceId = chatTitleLower
      ? (folderWorkspaceByHostTitle.get(`${sourceHost}::${chatTitleLower}`) ||
          folderWorkspaceByHostTitle.get(`${sourceHost.toLowerCase()}::${chatTitleLower}`) ||
          (sourceHost === 'local' ? folderWorkspaceByTitle.get(chatTitleLower) : null) ||
          null)
      : null
    const rawBotId =
      (typeof raw.botId === 'string' && raw.botId.trim() ? raw.botId.trim() : null) ??
      (typeof raw.owner?.botId === 'string' && raw.owner.botId.trim() ? raw.owner.botId.trim() : null) ??
      botMeta?.botId ??
      null
    upsertNeedsYou({
      id,
      kind: 'item',
      number: num,
      bot: botMeta?.name || botName,
      botId: rawBotId,
      host: sourceHost,
      title,
      question: extracted.question,
      replyCount,
      chatId: raw.chatId || raw.chat?.id || null,
      chatTitle,
      chatWorkspaceId,
      workspaceId: botMeta?.workspaceId ?? null,
      workspacePath: botMeta?.workspacePath ?? null,
      terminalId: null,
      updatedAt
    })
  }

  for (const w of trimmedWorkers) {
    if (w.state !== 'permission') continue
    const botMeta = w.bot ? botMetaByNameLower.get(w.bot.toLowerCase()) : undefined
    upsertNeedsYou({
      id: `perm:${w.host}:${w.id}`,
      kind: 'permission',
      number: null,
      bot: botMeta?.name || w.bot || w.title,
      botId: botMeta?.botId ?? null,
      host: w.host,
      title: w.title,
      question: normalizeNeedsYouText(w.sessionTitle, 110) || 'Worker awaiting permission approval',
      replyCount: 0,
      chatId: null,
      chatTitle: null,
      chatWorkspaceId: null,
      workspaceId: w.workspaceId || botMeta?.workspaceId || null,
      workspacePath: w.workspacePath || botMeta?.workspacePath || null,
      terminalId: w.terminalId || null,
      updatedAt: w.lastActivityAt
    })
  }

  const effectiveUsageStats: RexUsageStats = collectOptions?.rexUsageStats ?? {
    waitAvoidedTurns: 0,
    capturesCount: 0,
    failOnlyCapturesCount: 0,
    capturedTrimBytes: 0,
    estimatedRawBytes: 0
  }

  if (rexAvailable) {
    const workersByRexBlock = new Map<string, WorkerNodeInfo>()
    for (const w of workers) {
      if (w.rexBlockId) workersByRexBlock.set(`${w.host}:${w.rexBlockId}`, w)
    }
    for (const [hostId, hr] of hostRexByHost.entries()) {
      if (!hr.available) continue
      const recs: RexProgramStatusRecord[] =
        Array.isArray(hr.records) && hr.records.length > 0
          ? hr.records
          : (hr.blocks || [])
              .filter((b) => b.oscState === 'blocked')
              .map((b) => ({
                blockId: b.blockId,
                blockLabel: b.label,
                sessionId: b.sessionId,
                sessionLabel: b.sessionLabel ?? null,
                state: 'blocked' as const,
                kind: b.oscKind ?? null,
                progress: b.oscProgress ?? null,
                app: b.oscApp ?? null,
                title: b.oscTitle ?? null,
                msg: b.oscMsg ?? null,
                cwd: b.cwd ?? null,
                updatedAt: null
              }))
      for (const rec of recs) {
        if (rec.state !== 'blocked') continue
        const matchedW = workersByRexBlock.get(`${hostId}:${rec.blockId}`)
        const botName = matchedW?.bot || rec.app || rec.title || rec.sessionLabel || rec.blockLabel || 'Rex'
        const botMeta = botMetaByNameLower.get(botName.toLowerCase())
        const nyKind: NeedsYouItem['kind'] = rec.kind === 'question' ? 'item' : 'permission'
        const defaultPrompt =
          rec.kind === 'question'
            ? 'Rex session awaiting answer'
            : rec.kind === 'auth'
              ? 'Rex session awaiting authentication'
              : 'Rex session awaiting permission approval'
        const parsedTs = rec.updatedAt ? Date.parse(rec.updatedAt) : NaN
        upsertNeedsYou({
          id: `rex-osc:${hostId}:${rec.blockId}`,
          kind: nyKind,
          number: null,
          bot: botMeta?.name || botName,
          botId: botMeta?.botId ?? null,
          host: hostId,
          title: rec.title || rec.sessionLabel || rec.blockLabel || rec.app || 'Rex Session',
          question: normalizeNeedsYouText(rec.msg, 110) || defaultPrompt,
          replyCount: 0,
          chatId: null,
          chatTitle: rec.sessionLabel || rec.blockLabel || null,
          chatWorkspaceId: null,
          workspaceId: matchedW?.workspaceId || botMeta?.workspaceId || null,
          workspacePath: matchedW?.workspacePath || rec.cwd || botMeta?.workspacePath || null,
          terminalId: matchedW?.terminalId || null,
          updatedAt: Number.isFinite(parsedTs) ? parsedTs : snapshotNowMs,
          rexSessionId: rec.sessionId,
          rexBlockId: rec.blockId,
          rexOscKind: rec.kind ?? null
        })
      }
    }
    if (rexReportedActiveOsc) {
      effectiveUsageStats.waitAvoidedTurns += 1
    }
    for (const hr of hostRexByHost.values()) {
      if (!hr.available || !Array.isArray(hr.blocks)) continue
      for (const blk of hr.blocks) {
        if (!Array.isArray(blk.tailLines) || blk.tailLines.length === 0) continue
        if (typeof blk.rawBytes !== 'number' || !Number.isFinite(blk.rawBytes) || blk.rawBytes <= 0) continue
        const tailBytes =
          typeof blk.tailBytes === 'number' && Number.isFinite(blk.tailBytes) && blk.tailBytes >= 0
            ? Math.round(blk.tailBytes)
            : Buffer.byteLength(blk.tailLines.join('\n'), 'utf8')
        const rawBytes = Math.max(Math.round(blk.rawBytes), tailBytes)
        effectiveUsageStats.capturesCount += 1
        if (blk.oscState === 'error' || blk.oscState === 'blocked') {
          effectiveUsageStats.failOnlyCapturesCount += 1
        }
        effectiveUsageStats.capturedTrimBytes += tailBytes
        effectiveUsageStats.estimatedRawBytes += rawBytes
      }
    }
  }

  const needsYou: NeedsYouItem[] = [...dedupedNeedsYou.values()].sort(
    (a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
  )
  const needsYouByBot = new Map<string, NeedsYouItem[]>()
  for (const ny of needsYou) {
    const k = ny.bot.toLowerCase()
    const list = needsYouByBot.get(k) || []
    list.push(ny)
    needsYouByBot.set(k, list)
  }

  const bots: BotNodeInfo[] = rawBots.map((b) => {
    const name = b.name || 'Bot'
    const role = classifyRole(name)
    const home = psByBotHome.get(name)
    const actualBotHost = botHostByName.get(name) || controlHostId
    const bestAgent = pickBestAgent(home?.agents)
    const botWorkers = trimmedWorkers.filter((w) => w.bot === name)
    const activeDispatchCount = botWorkers.filter((w) => w.state === 'working').length

    // Three-tier 100% real traffic provenance (zero name heuristics):
    // 1. botHost (own Brain host)
    // 2. activeHosts (remote hosts with a live working worker or running/working dispatch)
    // 3. recentHosts (remote hosts with a visible recent worker or completed real dispatch within 6h)
    const activeHosts: HostId[] = []
    const recentHostsRaw: HostId[] = []
    const visibleWorkerHosts: HostId[] = []
    const addUniqueValid = (arr: HostId[], hid: HostId, excludeHost?: HostId) => {
      if (!hid || !validHostIds.has(hid) || (excludeHost && hid === excludeHost) || arr.includes(hid)) return
      arr.push(hid)
    }

    const sortedBotWorkers = [...botWorkers].sort((a, b) => {
      const aLive = a.state === 'working' ? 1 : 0
      const bLive = b.state === 'working' ? 1 : 0
      if (bLive !== aLive) return bLive - aLive
      return (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0)
    })
    for (const w of sortedBotWorkers) {
      addUniqueValid(visibleWorkerHosts, w.host)
      if (w.host !== actualBotHost) {
        if (w.state === 'working') addUniqueValid(activeHosts, w.host, actualBotHost)
        else addUniqueValid(recentHostsRaw, w.host, actualBotHost)
      }
    }

    const botDispatches = [...(botTrafficServers.get(name) || [])].sort((a, b) => b.startedAt - a.startedAt)
    for (const rd of botDispatches) {
      if (isLiveDispatchState(rd.state)) {
        addUniqueValid(activeHosts, rd.server, actualBotHost)
      } else if (!rd.startedAt || rd.startedAt >= recentCutoffMs) {
        addUniqueValid(recentHostsRaw, rd.server, actualBotHost)
      }
    }
    const recentHosts = recentHostsRaw.filter((h) => !activeHosts.includes(h))

    const orderedPrefHosts: HostId[] = []
    for (const h of [...activeHosts, ...visibleWorkerHosts, ...recentHosts, actualBotHost]) {
      addUniqueValid(orderedPrefHosts, h)
    }
    const primaryHost: HostId = activeHosts[0] || visibleWorkerHosts[0] || recentHosts[0] || actualBotHost
    const secondaryHost: HostId | null = orderedPrefHosts.find((h) => h !== primaryHost) || null

    // Always retain the Bot's own hosting machine (actualBotHost) PLUS activeHosts and recentHosts
    const targetHosts: HostId[] = []
    addUniqueValid(targetHosts, actualBotHost)
    for (const h of activeHosts) addUniqueValid(targetHosts, h)
    for (const h of recentHosts) addUniqueValid(targetHosts, h)
    if (targetHosts.length === 0 && primaryHost) targetHosts.push(primaryHost)

    let state: BotNodeInfo['state'] = 'idle'
    if (b.paused) state = 'paused'
    else if (home?.status === 'working' || bestAgent?.state === 'working' || activeDispatchCount > 0) state = 'working'
    else if (home?.unread) state = 'unread'

    const workspaceId = home?.worktreeId ?? hostWsByBotName.get(name.toLowerCase()) ?? null
    const botNeeds = needsYouByBot.get(name.toLowerCase()) || []
    const topNeed = botNeeds[0] || null
    const needsYouSummary = topNeed
      ? (topNeed.kind === 'permission'
          ? `[PERM] ${topNeed.question || topNeed.title}`
          : `${topNeed.number !== null ? `#${topNeed.number} ` : ''}${topNeed.question || topNeed.title}`)
      : null

    const botProgressWorker = sortedBotWorkers.find((w) => typeof w.progressPct === 'number')
    const botProg =
      botProgressWorker && typeof botProgressWorker.progressPct === 'number'
        ? {
            progressPct: botProgressWorker.progressPct,
            progressSource: botProgressWorker.progressSource ?? null
          }
        : extractProgressPercentage({
            comment: home?.comment,
            lastAssistantMessage: bestAgent?.lastAssistantMessage,
            taskTitle: bestAgent?.taskTitle,
            activityTitle: bestAgent?.activity?.title
          })

    return {
      id: b.id || name,
      name,
      shortName: shortBotLabel(name),
      squad: classifySquad(name),
      role,
      botHost: actualBotHost,
      primaryHost,
      secondaryHost,
      targetHosts,
      activeHosts,
      recentHosts,
      agent: b.agent || 'antigravity',
      state,
      chatsCount: b.chats?.count ?? 1,
      workspaceId,
      workspacePath: home?.path ?? null,
      activeDispatchCount,
      activeSessionTitle: pickAgentSummary(bestAgent),
      activeToolName: bestAgent?.state === 'working' ? (bestAgent.toolName || null) : null,
      lastActivityAt: home?.lastActivityAt ?? null,
      needsYouCount: botNeeds.length,
      needsYouSummary,
      progressPct: botProg.progressPct,
      progressSource: botProg.progressSource
    }
  })

  if (rexAvailable) {
    const botInfoByNameLower = new Map<string, BotNodeInfo>()
    for (const b of bots) botInfoByNameLower.set(b.name.toLowerCase(), b)
    const workersByHost = new Map<string, WorkerNodeInfo[]>()
    const workerByHostBlock = new Map<string, WorkerNodeInfo>()
    for (const w of workers) {
      const list = workersByHost.get(w.host) || []
      list.push(w)
      workersByHost.set(w.host, list)
      if (w.rexBlockId && !workerByHostBlock.has(`${w.host}::${w.rexBlockId}`)) {
        workerByHostBlock.set(`${w.host}::${w.rexBlockId}`, w)
      }
    }
    const needsYouByHostBlock = new Map<string, NeedsYouItem>()
    const needsYouByWorkerPerm = new Map<string, NeedsYouItem>()
    for (const ny of needsYou) {
      if (ny.rexBlockId && !needsYouByHostBlock.has(`${ny.host}::${ny.rexBlockId}`)) {
        needsYouByHostBlock.set(`${ny.host}::${ny.rexBlockId}`, ny)
      }
      if (ny.kind === 'permission' && ny.id.startsWith('perm:') && !needsYouByWorkerPerm.has(ny.id)) {
        needsYouByWorkerPerm.set(ny.id, ny)
      }
    }
    for (const h of hosts) {
      const hr = h.rex
      if (!hr?.available || !Array.isArray(hr.blocks)) continue
      const hostWorkers = workersByHost.get(h.id) || []
      for (const blk of hr.blocks) {
        const matchedW =
          workerByHostBlock.get(`${h.id}::${blk.blockId}`) ||
          hostWorkers.find((w) => (!w.rexBlockId || w.rexBlockId === blk.blockId) && matchWorkerToRexBlock(w, [blk]) !== null) ||
          null
        const nyDirect =
          needsYouByHostBlock.get(`${h.id}::${blk.blockId}`) ||
          (matchedW ? needsYouByWorkerPerm.get(`perm:${matchedW.host}:${matchedW.id}`) : undefined) ||
          null
        const botLookupName =
          matchedW?.bot ||
          (nyDirect && botMetaByNameLower.has(nyDirect.bot.toLowerCase()) ? nyDirect.bot : null)
        const botInfo = botLookupName ? botInfoByNameLower.get(botLookupName.toLowerCase()) || null : null
        const botMeta = botLookupName ? botMetaByNameLower.get(botLookupName.toLowerCase()) || null : null
        const botNeedsList = botLookupName
          ? (needsYouByBot.get(botLookupName.toLowerCase()) || []).filter((n) => {
              if (n.host !== h.id) return false
              if (n.rexBlockId && n.rexBlockId !== blk.blockId) return false
              if (n.kind === 'permission' && typeof n.id === 'string' && n.id.startsWith('perm:')) {
                if (!matchedW || n.id !== `perm:${matchedW.host}:${matchedW.id}`) return false
              }
              if (nyDirect && n.id === nyDirect.id) return false
              return true
            })
          : []
        const nyFromBot =
          (matchedW?.workspaceId
            ? botNeedsList.find((n) => n.workspaceId === matchedW.workspaceId || n.chatWorkspaceId === matchedW.workspaceId)
            : undefined) ||
          ((matchedW && (nyDirect || blk.oscState === 'blocked'))
            ? botNeedsList.find((n) => n.number !== null) || botNeedsList[0] || null
            : null)
        const nyResolved = nyDirect || nyFromBot
        const resolvedItemNumber =
          typeof nyDirect?.number === 'number'
            ? nyDirect.number
            : typeof nyFromBot?.number === 'number'
              ? nyFromBot.number
              : null

        blk.matchedWorkerId = matchedW?.id ?? null
        blk.matchedWorkerTitle = matchedW?.title ?? null
        blk.matchedBranch = matchedW?.branch ?? null
        blk.matchedBotName = botInfo?.name ?? botMeta?.name ?? matchedW?.bot ?? null
        blk.matchedBotId = botInfo?.id ?? botMeta?.botId ?? (botLookupName ? nyResolved?.botId ?? null : null)
        blk.matchedBotSquad = botInfo?.squad ?? (matchedW?.bot ? matchedW.squad : null) ?? null
        blk.matchedWorkspaceId =
          matchedW?.workspaceId ??
          (nyDirect ? nyDirect.workspaceId || nyDirect.chatWorkspaceId || null : null) ??
          botInfo?.workspaceId ??
          botMeta?.workspaceId ??
          null
        blk.matchedNeedsYouId = nyResolved?.id ?? null
        blk.matchedItemNumber = resolvedItemNumber
      }
    }
  }

  if (collectOptions?.allWorkersOut) {
    collectOptions.allWorkersOut.length = 0
    collectOptions.allWorkersOut.push(...workers)
  }

  const controlHostLabel = hosts.find((h) => h.id === controlHostId)?.label || controlHostId.toUpperCase()
  const roleOrder: Record<BotRole, number> = {
    copilot: 0,
    leader: 1,
    product: 2,
    delivery: 3,
    qa: 4,
    release: 5,
    other: 6
  }
  const defaultOrderedBots = [...bots].sort((a, b) => {
    if (a.squad === 'command' && b.squad !== 'command') return -1
    if (b.squad === 'command' && a.squad !== 'command') return 1
    const sqDiff = a.squad.localeCompare(b.squad)
    if (sqDiff !== 0) return sqDiff
    return (roleOrder[a.role] ?? 9) - (roleOrder[b.role] ?? 9)
  })
  const layout = normalizeLayoutConfig(
    storedRawLayout,
    defaultOrderedBots.map((b) => ({ id: b.id, name: b.name }))
  )

  const rexOverview = computeRexFleetOverview({
    mode: cfg.rexIntegration,
    hosts,
    hostRexByHost,
    usageStats: effectiveUsageStats,
    rsiEval
  })

  return {
    generatedAt: snapshotNowMs,
    controlHostId,
    controlHostLabel,
    hosts,
    bots,
    workers: trimmedWorkers,
    needsYou,
    events: eventLog.slice(0, 18),
    layout,
    rex: rexOverview,
    summary: {
      totalBots: bots.length,
      workingBots: bots.filter((b) => b.state === 'working').length,
      onlineHosts: hosts.filter((h) => h.online).length,
      activeWorkers: workers.filter((w) => w.state === 'working').length,
      recentWorkers: trimmedWorkers.length,
      needsYouCount: needsYou.length
    }
  }
}

let pollTimer: ReturnType<typeof setInterval> | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let sseHeartbeatTimer: ReturnType<typeof setInterval> | null = null
let wallServer: http.Server | null = null
let wallServerPromise: Promise<string> | null = null
let wallPort = 0
let wallToken = ''
let activeDisposeFn: (() => void) | null = null
const sseClients = new Set<http.ServerResponse>()

export type ActivateOptions = {
  eagerWallServer?: boolean
  sseHeartbeatMs?: number
  deepLinkOpener?: DeepLinkOpener
  rexProbeRunner?: RexHostProbeRunner
  rsiEvalRunner?: RsiEvalRunner
  commanderDispatchRunner?: CommanderDispatchRunner
}

export function getWallServerState(): { port: number; token: string; url: string } | null {
  if (!wallServer || wallPort <= 0 || !wallToken) return null
  return {
    port: wallPort,
    token: wallToken,
    url: `http://127.0.0.1:${wallPort}/?wall=1&token=${wallToken}`
  }
}

function resolvePanelHtmlPath(): string {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url))
    return path.join(dir, 'panel.html')
  } catch {
    return path.join(__dirname || '', 'panel.html')
  }
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = ''
    let total = 0
    let settled = false
    const fail = (err: unknown) => {
      if (settled) return
      settled = true
      reject(err)
    }
    req.on('error', (err) => {
      fail(err)
    })
    req.on('data', (chunk) => {
      if (settled) return
      const s = typeof chunk === 'string' ? chunk : String(chunk)
      total += s.length
      if (total > 64 * 1024 * 1024) {
        try { req.destroy?.() } catch {}
        fail(new Error('Body too large'))
        return
      }
      raw += s
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      try {
        resolve(raw ? JSON.parse(raw) : {})
      } catch (err) {
        reject(err)
      }
    })
  })
}

export default function activate(
  orca: OrcaWorkerApi,
  cli: CliRunner = runOrcaCliJson,
  metricsRunner: MetricsRunner = defaultMetricsRunner,
  videoSaver: VideoSaver = defaultVideoSaver,
  wallOpener: WallOpener = defaultWallOpener,
  relayCli: RelayCliRunner = runRelayedOrcaCliJson,
  hubRelayClient: HubRelayClient = defaultHubRelayClient,
  selfIps?: Set<string>,
  options?: ActivateOptions
): void {
  if (activeDisposeFn) {
    deactivate()
  }
  let disposed = false
  activeDisposeFn = () => {
    disposed = true
  }
  const isProductionRuntime =
    cli === runOrcaCliJson &&
    metricsRunner === defaultMetricsRunner &&
    videoSaver === defaultVideoSaver &&
    wallOpener === defaultWallOpener &&
    relayCli === runRelayedOrcaCliJson &&
    hubRelayClient === defaultHubRelayClient
  const deepLinkOpener: DeepLinkOpener =
    options?.deepLinkOpener ?? (isProductionRuntime ? defaultDeepLinkOpener : async () => false)
  const rexProbeRunner: RexHostProbeRunner =
    options?.rexProbeRunner ?? (isProductionRuntime ? defaultRexProbeRunner : noopRexProbeRunner)
  const rsiEvalRunner: RsiEvalRunner =
    options?.rsiEvalRunner ?? (isProductionRuntime ? defaultRsiEvalRunner : async () => null)

  const defaultCommanderDispatchRunner: CommanderDispatchRunner = async ({ botName, botHost, subject, body }) => {
    const argv = [
      'orchestration',
      'send',
      ...(botHost !== 'local' && isValidRexId(botHost) ? ['--on', botHost] : []),
      '--to',
      `bot:${botName}`,
      '--type',
      'handoff',
      '--subject',
      subject,
      '--body',
      body,
      '--json'
    ]
    if (cli !== runOrcaCliJson) {
      const out = await cli(argv).catch(() => null)
      if (!out || typeof out !== 'object') {
        return { dispatched: false, messageId: null, detail: `Failed to dispatch intent to bot:${botName}` }
      }
      const obj = out as Record<string, unknown>
      if (obj.ok === false) {
        return {
          dispatched: false,
          messageId: null,
          detail: typeof obj.error === 'string' ? obj.error : `Failed to dispatch intent to bot:${botName}`
        }
      }
      const msgId =
        typeof obj.messageId === 'string'
          ? obj.messageId
          : typeof obj.message_id === 'string'
            ? obj.message_id
            : typeof obj.id === 'string'
              ? obj.id
              : null
      return { dispatched: true, messageId: msgId, detail: `Dispatched intent to bot:${botName}` }
    }
    try {
      const cleanEnv: Record<string, string | undefined> = { ...process.env }
      delete cleanEnv.ORCA_BOT_TOOLS_TOKEN
      delete cleanEnv.ORCA_AGENT_SESSION_ID
      delete cleanEnv.ORCA_AGENT_SESSION_SPAWN_TOKEN
      const bin = process.env.ORCA_CLI_COMMAND || (os.platform() === 'darwin' ? '/Applications/Orca.app/Contents/Resources/bin/orca' : 'orca')
      const { stdout } = await execFileAsync(bin, argv, {
        timeout: 6000,
        maxBuffer: 2 * 1024 * 1024,
        env: cleanEnv
      })
      const trimmed = stdout.trim()
      const parsed = trimmed ? (JSON.parse(trimmed) as Record<string, unknown>) : {}
      if (parsed && parsed.ok === false) {
        return { dispatched: false, messageId: null, detail: `Orca rejected dispatch to bot:${botName}` }
      }
      const resObj = (parsed?.result && typeof parsed.result === 'object' ? parsed.result : parsed) as Record<string, unknown>
      const msgId =
        typeof resObj?.messageId === 'string'
          ? resObj.messageId
          : typeof resObj?.message_id === 'string'
            ? resObj.message_id
            : typeof resObj?.id === 'string'
              ? resObj.id
              : null
      return { dispatched: true, messageId: msgId, detail: `Dispatched intent to bot:${botName}` }
    } catch (err) {
      return {
        dispatched: false,
        messageId: null,
        detail: `Failed to dispatch intent to bot:${botName}: ${err instanceof Error ? err.message : 'CLI error'}`
      }
    }
  }
  const commanderDispatchRunner: CommanderDispatchRunner =
    options?.commanderDispatchRunner ?? defaultCommanderDispatchRunner

  const eventLog: HqEventEntry[] = [
    { ts: Date.now(), kind: 'system', message: 'CYBER HQ RADAR ONLINE · LINKED TO ORCA MESH' }
  ]
  let opsFeed: HqOpsFeedEntry[] = []
  let prevAllWorkers: WorkerNodeInfo[] = []
  let savedLayout: HqLayoutConfig | null = null
  let layoutRevision = 0
  let layoutQueue: Promise<unknown> = Promise.resolve()
  let snoozedById: Record<string, number> = {}
  const hostOfflineSince = new Map<string, number>()
  let storageLoaded = false
  let latestSnapshot: HqSnapshot | null = null
  let refreshInflight: Promise<HqSnapshot> | null = null
  let refreshQueued = false
  const hubSshByHost = new Map<string, string>()
  const hubHttpByHost = new Map<string, HubRelayTarget>()
  const hostAliasesByName = new Map<string, Set<string>>()
  const directPairedHosts = new Set<string>()
  const folderWorkspaceByTitle = new Map<string, string>()
  const rexHostLabelsByHost = new Map<string, string>()
  const rexUsageStats: RexUsageStats = {
    waitAvoidedTurns: 0,
    capturesCount: 0,
    failOnlyCapturesCount: 0,
    capturedTrimBytes: 0,
    estimatedRawBytes: 0
  }

  const storageApi = (orca as unknown as {
    storage?: {
      get?: (k: string) => Promise<unknown>
      set?: (k: string, v: unknown) => Promise<void>
    }
  }).storage

  const ensureStorageLoaded = async () => {
    if (storageLoaded) return
    storageLoaded = true
    if (!storageApi?.get) return
    const [rawLayout, rawSnooze] = await Promise.all([
      storageApi.get(HQ_LAYOUT_STORAGE_KEY).catch(() => null),
      storageApi.get(HQ_SNOOZE_STORAGE_KEY).catch(() => null)
    ])
    if (layoutRevision === 0 && !savedLayout && rawLayout && typeof rawLayout === 'object' && !Array.isArray(rawLayout)) {
      savedLayout = normalizeLayoutConfig(rawLayout, [])
    }
    if (rawSnooze && typeof rawSnooze === 'object' && !Array.isArray(rawSnooze)) {
      const now = Date.now()
      const clean: Record<string, number> = {}
      for (const [k, v] of Object.entries(rawSnooze as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > now) clean[k] = v
      }
      snoozedById = { ...clean, ...snoozedById }
    }
  }

  const pruneSnoozes = (now = Date.now()): Record<string, number> => {
    const clean: Record<string, number> = {}
    for (const [k, v] of Object.entries(snoozedById)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > now) clean[k] = v
    }
    snoozedById = clean
    return clean
  }

  const pushLog = (kind: HqEventEntry['kind'], message: string) => {
    const now = Date.now()
    if (eventLog[0] && eventLog[0].kind === kind && eventLog[0].message === message && now - eventLog[0].ts < 15_000) {
      eventLog[0].ts = now
      return
    }
    eventLog.unshift({ ts: now, kind, message })
    if (eventLog.length > 24) eventLog.length = 24
  }

  const broadcastSse = (snap: HqSnapshot) => {
    if (sseClients.size === 0) return
    const payload = `event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`
    for (const res of [...sseClients]) {
      if (res.writableEnded || res.destroyed) {
        sseClients.delete(res)
        continue
      }
      try {
        res.write(payload)
      } catch {
        sseClients.delete(res)
        try { res.end() } catch {}
      }
    }
  }

  const runBackgroundRefresh = (source: string) => {
    if (disposed) return
    void refreshAndBroadcast().catch((err) => {
      orca.log(`refreshAndBroadcast(${source}) failed: ${err instanceof Error ? err.message : String(err)}`)
    })
  }

  const refreshAndBroadcast = (opts?: { queueIfInflight?: boolean }): Promise<HqSnapshot> => {
    if (refreshInflight) {
      if (opts?.queueIfInflight !== false) {
        refreshQueued = true
      }
      return refreshInflight
    }

    let run: Promise<HqSnapshot> | null = null
    run = (async (): Promise<HqSnapshot> => {
      try {
        const nextHubSsh = new Map<string, string>()
        const nextHubHttp = new Map<string, HubRelayTarget>()
        const nextHostAliases = new Map<string, Set<string>>()
        const nextDirectPaired = new Set<string>()
        const nextFolderWorkspaceByTitle = new Map<string, string>()
        const nextRexHostLabels = new Map<string, string>()

        await ensureStorageLoaded()
        const sweepStartRev = layoutRevision
        const activeSnoozes = pruneSnoozes()
        const nextAllWorkers: WorkerNodeInfo[] = []
        const snap = await collectHqSnapshot(
          orca,
          cli,
          metricsRunner,
          eventLog,
          relayCli,
          nextHubSsh,
          hubRelayClient,
          nextHubHttp,
          nextHostAliases,
          nextDirectPaired,
          selfIps,
          nextFolderWorkspaceByTitle,
          {
            rawLayout: savedLayout,
            snoozedById: activeSnoozes,
            hostOfflineSince,
            allWorkersOut: nextAllWorkers,
            rexProbeRunner,
            rsiEvalRunner,
            rexUsageStats,
            rexHostLabelsOut: nextRexHostLabels
          }
        )

        // Atomic swap into live routing maps ONLY after collectHqSnapshot succeeds
        hubSshByHost.clear()
        for (const [k, v] of nextHubSsh.entries()) hubSshByHost.set(k, v)
        hubHttpByHost.clear()
        for (const [k, v] of nextHubHttp.entries()) hubHttpByHost.set(k, v)
        hostAliasesByName.clear()
        for (const [k, v] of nextHostAliases.entries()) hostAliasesByName.set(k, v)
        directPairedHosts.clear()
        for (const h of nextDirectPaired.values()) directPairedHosts.add(h)
        folderWorkspaceByTitle.clear()
        for (const [k, v] of nextFolderWorkspaceByTitle.entries()) folderWorkspaceByTitle.set(k, v)
        rexHostLabelsByHost.clear()
        for (const [k, v] of nextRexHostLabels.entries()) rexHostLabelsByHost.set(k, v)

        const applyActiveSnoozesToSnap = () => {
          const postSnoozes = pruneSnoozes()
          if (Object.keys(postSnoozes).length > 0 && Array.isArray(snap.needsYou)) {
            const filteredNy = snap.needsYou.filter((ny) => {
              const altKey = `${ny.host}:${ny.kind}:${ny.number ?? ny.id}`
              const u1 = postSnoozes[ny.id]
              const u2 = postSnoozes[altKey]
              const nowCheck = Date.now()
              return !(typeof u1 === 'number' && u1 > nowCheck) && !(typeof u2 === 'number' && u2 > nowCheck)
            })
            if (filteredNy.length !== snap.needsYou.length) {
              snap.needsYou = filteredNy
              snap.summary.needsYouCount = filteredNy.length
              const nyByBot = new Map<string, NeedsYouItem[]>()
              for (const ny of filteredNy) {
                const k = ny.bot.toLowerCase()
                const list = nyByBot.get(k) || []
                list.push(ny)
                nyByBot.set(k, list)
              }
              for (const b of snap.bots) {
                const botNeeds = nyByBot.get(b.name.toLowerCase()) || []
                const topNeed = botNeeds[0] || null
                b.needsYouCount = botNeeds.length
                b.needsYouSummary = topNeed
                  ? (topNeed.kind === 'permission'
                      ? `[PERM] ${topNeed.question || topNeed.title}`
                      : `${topNeed.number !== null ? `#${topNeed.number} ` : ''}${topNeed.question || topNeed.title}`)
                  : null
              }
            }
          }
        }

        // Re-apply newest snoozes before statusBar update so status bar count is accurate
        applyActiveSnoozesToSnap()

        const ny = snap.summary.needsYouCount ?? 0
        const activeTotal = snap.summary.activeWorkers + snap.summary.workingBots
        const tone = ny > 0 ? 'warning' : activeTotal > 0 ? 'accent' : 'success'
        const text =
          ny > 0
            ? `HQ · ! ${ny} NEED YOU · ${snap.summary.activeWorkers}W`
            : `HQ · ${snap.summary.onlineHosts}N · ${snap.summary.activeWorkers}W`
        const baseTooltip = `${snap.summary.totalBots} Bots (${snap.summary.workingBots} working) · ${snap.summary.onlineHosts} Hosts online · ${snap.summary.activeWorkers} active workers`
        const tooltip = ny > 0 ? `${ny} item(s) need your decision · ${baseTooltip}` : baseTooltip
        await orca.host
          .call('statusBar.update', {
            id: 'hq-status',
            text,
            tone,
            tooltip
          })
          .catch(() => {})
        if (disposed) return snap

        // Synchronous commit & publish point (zero awaits between reading savedLayout/snoozes and publishing)
        applyActiveSnoozesToSnap()
        const botRefs = (snap.bots || []).map((b) => ({ id: b.id, name: b.name }))
        if (layoutRevision > sweepStartRev || savedLayout !== null) {
          snap.layout = normalizeLayoutConfig(savedLayout, botRefs)
        } else if (snap.layout) {
          savedLayout = snap.layout
        }

        opsFeed = diffSnapshotOpsFeed(latestSnapshot, snap, opsFeed, snap.generatedAt, {
          prevWorkers: prevAllWorkers,
          nextWorkers: nextAllWorkers
        })
        prevAllWorkers = nextAllWorkers
        snap.opsFeed = opsFeed
        latestSnapshot = snap
        orca.panels.post('hq.snapshot', snap)
        broadcastSse(snap)
        return snap
      } finally {
        if (refreshInflight === run) {
          refreshInflight = null
        }
        if (refreshQueued) {
          refreshQueued = false
          if (!disposed) {
            queueMicrotask(() => runBackgroundRefresh('queued'))
          }
        }
      }
    })()

    refreshInflight = run
    return run
  }

  const scheduleRefresh = () => {
    if (disposed) return
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      runBackgroundRefresh('event')
    }, 250)
  }

  orca.panels.handle('hq.getSnapshot', async () => {
    if (latestSnapshot) return latestSnapshot
    return refreshAndBroadcast({ queueIfInflight: false })
  })

  orca.panels.handle('hq.refresh', async () => {
    pushLog('system', 'MANUAL RADAR SWEEP TRIGGERED')
    return refreshAndBroadcast()
  })

  const emitUpdatedSnapshot = (snap: HqSnapshot) => {
    latestSnapshot = snap
    if (!disposed) {
      orca.panels.post('hq.snapshot', snap)
      broadcastSse(snap)
    }
    return snap
  }

  const enqueueLayoutMutation = (fn: () => Promise<HqSnapshot>): Promise<HqSnapshot> => {
    const nextRun = layoutQueue.catch(() => undefined).then(fn)
    layoutQueue = nextRun.catch(() => undefined)
    return nextRun
  }

  const handleSaveLayout = (rawInput: unknown): Promise<HqSnapshot> => {
    return enqueueLayoutMutation(async () => {
      await ensureStorageLoaded()
      const baseSnap = latestSnapshot || (await refreshAndBroadcast({ queueIfInflight: false }))
      const knownBots = (baseSnap.bots || []).map((b) => ({ id: b.id, name: b.name }))
      const rec = rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
        ? (rawInput as Record<string, unknown>)
        : null
      let candidateLayout: unknown = rawInput
      if (rec?.kind === 'patchSquad') {
        const squadId = typeof rec.squadId === 'string' ? rec.squadId.trim() : ''
        const baseLayout = normalizeLayoutConfig(savedLayout || baseSnap.layout, knownBots)
        if (!squadId) {
          candidateLayout = baseLayout
        } else {
          candidateLayout = {
            ...baseLayout,
            squads: baseLayout.squads.map((sq) => {
              if (sq.id !== squadId) return sq
              const nextSq: HqSquad = { ...sq }
              if (rec.color !== undefined) nextSq.color = normalizeSquadColor(rec.color)
              if (typeof rec.name === 'string') {
                const cleanedName = rec.name.replace(/\s+/g, ' ').trim().slice(0, 40)
                if (cleanedName) nextSq.name = cleanedName
              }
              if (typeof rec.collapsed === 'boolean') nextSq.collapsed = rec.collapsed
              return nextSq
            })
          }
        }
      }
      const normalized = normalizeLayoutConfig(candidateLayout, knownBots)
      layoutRevision += 1
      savedLayout = normalized
      if (storageApi?.set) {
        await storageApi.set(HQ_LAYOUT_STORAGE_KEY, normalized).catch(() => {})
      }
      const curSnap = latestSnapshot || baseSnap
      const curBots = (curSnap.bots || []).map((b) => ({ id: b.id, name: b.name }))
      const rebased = normalizeLayoutConfig(normalized, curBots)
      savedLayout = rebased
      const nextSnap: HqSnapshot = {
        ...curSnap,
        layout: rebased,
        opsFeed
      }
      return emitUpdatedSnapshot(nextSnap)
    })
  }

  const handleResetLayout = (): Promise<HqSnapshot> => {
    return enqueueLayoutMutation(async () => {
      await ensureStorageLoaded()
      const baseSnap = latestSnapshot || (await refreshAndBroadcast({ queueIfInflight: false }))
      const knownBots = (baseSnap.bots || []).map((b) => ({ id: b.id, name: b.name }))
      const normalized = normalizeLayoutConfig(
        { version: 1, items: [], squads: [], sfxEnabled: savedLayout?.sfxEnabled ?? false },
        knownBots
      )
      layoutRevision += 1
      savedLayout = normalized
      if (storageApi?.set) {
        await storageApi.set(HQ_LAYOUT_STORAGE_KEY, normalized).catch(() => {})
      }
      pushLog('system', 'RESET SQUAD RAIL LAYOUT TO DEFAULT')
      const curSnap = latestSnapshot || baseSnap
      const nextSnap: HqSnapshot = {
        ...curSnap,
        layout: normalized,
        opsFeed
      }
      return emitUpdatedSnapshot(nextSnap)
    })
  }

  const handleSnoozeNeedsYou = async (input: SnoozeNeedsYouInput): Promise<SnoozeNeedsYouOutput> => {
    await ensureStorageLoaded()
    const now = Date.now()
    const id = typeof input?.id === 'string' ? input.id.trim() : ''
    const dur =
      typeof input?.durationMs === 'number' && Number.isFinite(input.durationMs) && input.durationMs > 0
        ? Math.min(24 * 60 * 60 * 1000, Math.max(60_000, input.durationMs))
        : 15 * 60 * 1000
    const until = now + dur
    if (!id) return { snoozed: false, id: '', until: 0 }
    pruneSnoozes(now)
    snoozedById[id] = until
    if (storageApi?.set) {
      await storageApi.set(HQ_SNOOZE_STORAGE_KEY, snoozedById).catch(() => {})
    }
    if (!latestSnapshot) {
      return { snoozed: true, id, until }
    }
    const filteredNy = (latestSnapshot.needsYou || []).filter((ny) => {
      const altKey = `${ny.host}:${ny.kind}:${ny.number ?? ny.id}`
      return ny.id !== id && altKey !== id
    })
    const nyByBot = new Map<string, NeedsYouItem[]>()
    for (const ny of filteredNy) {
      const k = ny.bot.toLowerCase()
      const list = nyByBot.get(k) || []
      list.push(ny)
      nyByBot.set(k, list)
    }
    const nextBots = (latestSnapshot.bots || []).map((b) => {
      const botNeeds = nyByBot.get(b.name.toLowerCase()) || []
      const topNeed = botNeeds[0] || null
      return {
        ...b,
        needsYouCount: botNeeds.length,
        needsYouSummary: topNeed
          ? (topNeed.kind === 'permission'
              ? `[PERM] ${topNeed.question || topNeed.title}`
              : `${topNeed.number !== null ? `#${topNeed.number} ` : ''}${topNeed.question || topNeed.title}`)
          : null
      }
    })
    const nextSnap: HqSnapshot = {
      ...latestSnapshot,
      needsYou: filteredNy,
      bots: nextBots,
      summary: {
        ...latestSnapshot.summary,
        needsYouCount: filteredNy.length
      }
    }
    emitUpdatedSnapshot(nextSnap)
    return { snoozed: true, id, until, snapshot: nextSnap }
  }

  orca.panels.handle('hq.saveLayout', handleSaveLayout)
  orca.panels.handle('hq.resetLayout', handleResetLayout)
  orca.panels.handle('hq.snoozeNeedsYou', handleSnoozeNeedsYou)

  orca.panels.handle('hq.openWorkspace', async ({ workspaceId }) => {
    if (!workspaceId) return { opened: false }
    const res = await orca.host.call('workspace.open', { workspaceId }).catch(() => null)
    return { opened: Boolean(res?.opened) }
  })

  const hostMatches = (wHostId: string | null | undefined, targetHost: string): boolean => {
    if (targetHost === 'local') return !wHostId || wHostId === 'local'
    if (!wHostId) return false
    const rawW = wHostId.toLowerCase()
    const rawT = targetHost.toLowerCase()
    const normW = rawW.replace(/^runtime:/, '')
    const normT = rawT.replace(/^runtime:/, '')
    if (normW === normT || rawW === rawT) return true
    const aliases = hostAliasesByName.get(normT) || hostAliasesByName.get(rawT)
    if (aliases && (aliases.has(rawW) || aliases.has(normW))) return true
    for (const aliasSet of hostAliasesByName.values()) {
      if ((aliasSet.has(rawT) || aliasSet.has(normT)) && (aliasSet.has(rawW) || aliasSet.has(normW))) {
        return true
      }
    }
    return false
  }

  type ListedWorkspace = {
    id: string
    kind?: string
    name: string
    path?: string
    branch?: string | null
    hostId?: string | null
  }

  const findWorkspaceInList = (
    allWorkspaces: ListedWorkspace[],
    candidateId: string | null,
    candidatePath: string | null,
    candidateBotName: string | null,
    candidateTitle: string | null,
    targetHost: string
  ): ListedWorkspace | null => {
    if (allWorkspaces.length === 0) return null
    if (candidateId) {
      const exactHost = allWorkspaces.find((w) => w.id === candidateId && hostMatches(w.hostId, targetHost))
      if (exactHost) return exactHost
      const suffixHost = allWorkspaces.find(
        (w) =>
          hostMatches(w.hostId, targetHost) &&
          (w.id.endsWith(`:${candidateId}`) ||
            w.id.endsWith(`::${candidateId}`) ||
            candidateId.endsWith(`:${w.id}`))
      )
      if (suffixHost) return suffixHost
    }
    if (candidatePath) {
      const byPathHost = allWorkspaces.find((w) => w.path === candidatePath && hostMatches(w.hostId, targetHost))
      if (byPathHost) return byPathHost
      if (targetHost === 'local') {
        const byPath = allWorkspaces.find((w) => w.path === candidatePath && hostMatches(w.hostId, 'local'))
        if (byPath) return byPath
      }
    }
    if (candidateBotName) {
      const lowerBot = candidateBotName.toLowerCase()
      const byBotHost = allWorkspaces.find(
        (w) => w.kind === 'folder' && w.name.toLowerCase() === lowerBot && hostMatches(w.hostId, targetHost)
      )
      if (byBotHost) return byBotHost
    }
    if (candidateTitle) {
      const cleanTitle = candidateTitle.includes(' / ')
        ? candidateTitle.split(' / ').slice(-1)[0].trim().toLowerCase()
        : candidateTitle.trim().toLowerCase()
      const byTitleHost = allWorkspaces.find(
        (w) =>
          hostMatches(w.hostId, targetHost) &&
          (w.name.toLowerCase() === cleanTitle || (w.branch && w.branch.toLowerCase() === cleanTitle))
      )
      if (byTitleHost) return byTitleHost
    }
    return null
  }

  const openResolvedWorkspace = async (
    resolvedWsId: string,
    label: string,
    preferredTermId: string | null,
    options?: { verifiedInWorkspaceList?: boolean; host?: string }
  ): Promise<OpenSessionOutput | null> => {
    const opened = await orca.host.call('workspace.open', { workspaceId: resolvedWsId }).catch((err) => {
      orca.log(`workspace.open(${resolvedWsId}) failed: ${err instanceof Error ? err.message : String(err)}`)
      return null
    })
    let agentsListOk = false
    let targetTerm = preferredTermId && preferredTermId.startsWith('term_') ? preferredTermId : null
    const agentsRes = await orca.host
      .call('agents.list', { workspaceId: resolvedWsId })
      .then((res) => {
        agentsListOk = true
        return res
      })
      .catch((err) => {
        orca.log(`agents.list(${resolvedWsId}) failed: ${err instanceof Error ? err.message : String(err)}`)
        return null
      })
    if (!targetTerm) {
      const activeAgent = agentsRes?.agents?.find((a) => a.terminalId && a.state === 'working')
        || agentsRes?.agents?.find((a) => a.terminalId)
      if (activeAgent?.terminalId) targetTerm = activeAgent.terminalId
    }
    if (targetTerm) {
      const foc = await orca.host.call('terminal.focus', { terminalId: targetTerm }).catch(() => null)
      if (foc?.focused) {
        pushLog('workspace', `FOCUSED SESSION :: ${label}`)
        return { opened: true, mode: 'focused', detail: 'Focused live Orca session pane' }
      }
    }
    if (opened?.opened) {
      if (isFolderWorkspaceId(resolvedWsId)) {
        const verified = Boolean(options?.verifiedInWorkspaceList)
        const optHost = options?.host
        if (!verified && !agentsListOk) {
          return null
        }
        if (verified && !agentsListOk && optHost && optHost !== 'local') {
          return null
        }
        const canOpenFolder =
          (verified && (agentsListOk || !optHost || optHost === 'local')) || agentsListOk
        if (!canOpenFolder) {
          return null
        }
      }
      pushLog('workspace', `OPENED WORKSPACE :: ${label}`)
      return { opened: true, mode: 'opened', detail: `Opened ${label} in Orca` }
    }
    return null
  }

  const tryOpenBotDeepLink = async (
    rawBotId: string | null | undefined,
    botName: string | null | undefined,
    rawItemNum: number | null | undefined,
    chatTitle: string | null | undefined,
    targetHost: string
  ): Promise<OpenNeedsYouOutput | null> => {
    if (targetHost !== 'local' && !directPairedHosts.has(targetHost.toLowerCase())) {
      return null
    }
    const matchedSnapBot = botName
      ? (latestSnapshot?.bots || []).find((b) => b.name.toLowerCase() === botName.toLowerCase()) || null
      : null
    const validBotId = parseValidBotUuid(rawBotId) || parseValidBotUuid(matchedSnapBot?.id)
    if (!validBotId) return null
    let validItemNum: number | null = null
    if (rawItemNum !== null && rawItemNum !== undefined) {
      validItemNum = parsePositiveItemNumber(rawItemNum)
      if (validItemNum === null) return null
    }
    const deepLink = validItemNum !== null
      ? `orca://bot/${validBotId}?botItem=${validItemNum}`
      : `orca://bot/${validBotId}`
    const ok = await deepLinkOpener(deepLink)
    if (!ok) return null
    pushLog(
      'workspace',
      `DEEP-LINKED BOT :: ${targetHost} · ${botName || validBotId}${validItemNum !== null ? ` #${validItemNum}` : ''}`
    )
    return {
      opened: true,
      mode: 'focused',
      detail: `Focused ${chatTitle || botName || 'Bot'} in Orca`
    }
  }

  const handleOpenSession = async (input: OpenSessionInput): Promise<OpenSessionOutput> => {
    const host = input?.host || 'local'
    const wsId = input?.workspaceId || null
    const wsPath = input?.workspacePath || null
    const botName = input?.botName || null
    const title = input?.title || null
    const termId = input?.terminalId || null
    const fallbackWs = input?.fallbackWorkspaceId || null

    const listRes = await orca.host.call('workspace.list', { includeStatus: false }).catch(() => null)
    const allWorkspaces = (listRes?.workspaces ?? []) as ListedWorkspace[]

    // 1. Try resolving directly against this Orca window's workspace.list (works for local AND directly paired remote workspaces)
    const matched = findWorkspaceInList(allWorkspaces, wsId, wsPath, botName, title, host)
    if (matched) {
      const res = await openResolvedWorkspace(
        matched.id,
        matched.name || wsPath || matched.id,
        host === 'local' ? termId : null,
        { verifiedInWorkspaceList: true, host }
      )
      if (res) return res
    }

    // 2. Direct workspace.open attempt ONLY on local host (never blindly on unverified remote folder:... IDs)
    if (wsId && host === 'local' && (!isFolderWorkspaceId(wsId) || host === 'local')) {
      const direct = await openResolvedWorkspace(
        wsId,
        botName || wsPath || wsId,
        termId,
        { verifiedInWorkspaceList: false, host }
      )
      if (direct) return direct
    }

    // 3. Direct remote terminal switch if a live remote terminal handle is known
    if (host !== 'local' && termId && termId.startsWith('term_')) {
      const switched = await cli(['terminal', 'switch', '--environment', host, '--terminal', termId, '--json'])
      if (switched) {
        pushLog('workspace', `SWITCHED REMOTE SESSION :: ${host} · ${termId}`)
        return { opened: true, mode: 'focused', detail: `Switched to ${host} terminal` }
      }
    }

    // 4. Remote/relayed worktree activation (non-folder worktrees only; folder workspaces cannot be activated via CLI)
    const isFolder = Boolean(isFolderWorkspaceId(wsId) || (matched && (matched.kind === 'folder' || isFolderWorkspaceId(matched.id))))
    const selector = !isFolder && wsId ? `id:${wsId}` : !isFolder && wsPath ? `path:${wsPath}` : null
    let activatedRemotely = false
    if (host !== 'local' && selector) {
      const hubHttp = hubHttpByHost.get(host)
      if (hubHttp) {
        const activated = await hubRelayClient.activateWorktree(hubHttp, host, selector).catch(() => false)
        if (activated) {
          activatedRemotely = true
          pushLog('workspace', `ACTIVATED VIA HUB RELAY :: ${host} · ${wsPath || wsId}`)
        }
      }
      if (!activatedRemotely) {
        const hubSsh = hubSshByHost.get(host)
        const act = hubSsh
          ? await relayCli(hubSsh, ['worktree', 'activate', '--environment', host, '--worktree', selector, '--json'])
          : (directPairedHosts.has(host.toLowerCase())
              ? await cli(['worktree', 'activate', '--environment', host, '--worktree', selector, '--json'])
              : null)
        if (act && (act as { activated?: boolean }).activated !== false) {
          activatedRemotely = true
          pushLog('workspace', `ACTIVATED REMOTE WORKTREE :: ${host} · ${wsPath || wsId}`)
        }
      }
    }

    // 5. Fallback to opening a verified dispatching parent Bot in this Orca window
    if (fallbackWs || (!matched && botName)) {
      const fbMatch = findWorkspaceInList(allWorkspaces, fallbackWs, null, botName, null, host)
      const fbId = fbMatch?.id || (host === 'local' ? fallbackWs : null)
      if (fbId) {
        const fbLabel = fbMatch?.name || botName || fbId
        const fbRes = await openResolvedWorkspace(fbId, fbLabel, null, {
          verifiedInWorkspaceList: Boolean(fbMatch),
          host
        })
        if (fbRes) {
          pushLog('workspace', `OPENED PARENT BOT :: ${fbLabel}`)
          return {
            opened: true,
            mode: activatedRemotely ? 'activated' : 'fallback',
            detail: activatedRemotely
              ? `Activated on ${host} & opened ${fbLabel}`
              : `Opened ${fbLabel} session`
          }
        }
      }
    }

    if (activatedRemotely) {
      return { opened: true, mode: 'activated', detail: `Activated on ${host}` }
    }

    orca.log(`hq.openSession unresolved: host=${host} wsId=${wsId || ''} path=${wsPath || ''} bot=${botName || ''} listed=${allWorkspaces.length}`)
    if (botName && (!wsPath || isFolder)) {
      const deepRes = await tryOpenBotDeepLink(input?.botId, botName, null, title || botName, host)
      if (deepRes) {
        return { opened: true, mode: 'focused', detail: deepRes.detail }
      }
    }
    const isBotRequest = Boolean(isFolder || (!wsId && !wsPath && botName && !title))
    if (isBotRequest) {
      return {
        opened: false,
        mode: 'none',
        reason: 'bot_chat_unavailable',
        detail: 'Opening Bot inspector'
      }
    }
    const matchedSnapWorker = (latestSnapshot?.workers || []).find((w) => {
      if (wsId && w.workspaceId === wsId) return true
      if (wsPath && w.workspacePath === wsPath && w.host === host) return true
      if (title && w.title === title && w.host === host) return true
      return false
    })
    if (
      matchedSnapWorker &&
      (['succeeded', 'failed', 'stopped'].includes(matchedSnapWorker.state) || matchedSnapWorker.liveness === 'exited')
    ) {
      return {
        opened: false,
        mode: 'none',
        reason: 'archived_worktree',
        detail: 'Worktree archived — opening inspector'
      }
    }
    if (host !== 'local' && !directPairedHosts.has(host.toLowerCase())) {
      return {
        opened: false,
        mode: 'none',
        reason: 'not_paired_locally',
        detail: 'Relayed host — opening inspector'
      }
    }
    return {
      opened: false,
      mode: 'none',
      reason: 'none',
      detail: host === 'local'
        ? 'No matching local session'
        : `Session not open in this window (${host}) — opening inspector`
    }
  }

  const handleInspectSession = async (input: InspectSessionInput): Promise<InspectSessionOutput> => {
    const rawHost = input?.host === undefined || input?.host === null ? 'local' : String(input.host).trim()
    const host: HostId = rawHost || 'local'
    const kind: 'worker' | 'bot' = input?.kind === 'bot' ? 'bot' : 'worker'
    if (host !== 'local' && !isValidRexId(host)) {
      return {
        ok: false,
        kind,
        host,
        title: input?.title || input?.botName || 'Session',
        state: input?.state || null,
        agent: input?.agent || null,
        botName: input?.botName || null,
        branch: input?.branch || null,
        workspaceId: input?.workspaceId || null,
        workspacePath: input?.workspacePath || null,
        dispatchId: input?.dispatchId || null,
        reason: 'unavailable',
        reasonText: 'Invalid host identifier',
        pairedLocally: false,
        worktreeExists: null,
        workerShow: null,
        terminalTail: [],
        terminalStatus: null,
        botChats: [],
        needsYouItems: [],
        cliHint: null
      }
    }

    const snapWorker = kind === 'worker'
      ? (latestSnapshot?.workers || []).find((w) => {
          if (input?.dispatchId && (w.dispatchId === input.dispatchId || w.id === input.dispatchId)) return true
          if (input?.workspaceId && w.workspaceId === input.workspaceId) return true
          if (input?.workspacePath && w.workspacePath === input.workspacePath && w.host === host) return true
          return false
        }) || null
      : null

    const rawBotName = input?.botName || snapWorker?.bot || null
    const snapBot = rawBotName
      ? (latestSnapshot?.bots || []).find((b) => b.name.toLowerCase() === rawBotName.toLowerCase()) || null
      : null

    const botName = snapBot?.name || rawBotName
    const dispatchId = input?.dispatchId || snapWorker?.dispatchId || null
    const workspaceId = input?.workspaceId || snapWorker?.workspaceId || snapBot?.workspaceId || null
    const workspacePath = input?.workspacePath || snapWorker?.workspacePath || snapBot?.workspacePath || null
    const terminalId = input?.terminalId || snapWorker?.terminalId || null
    const title = input?.title || snapWorker?.title || botName || workspacePath || 'Session'
    const state = input?.state || snapWorker?.state || snapBot?.state || null
    const agent = input?.agent || snapWorker?.agent || snapBot?.agent || null
    const branch = input?.branch || snapWorker?.branch || null
    const pairedLocally = host === 'local' || directPairedHosts.has(host.toLowerCase())

    const workerHub = hubHttpByHost.get(host) || null
    const botHost: HostId = snapBot?.botHost || latestSnapshot?.controlHostId || 'local'
    const botHub = botName
      ? (hubHttpByHost.get(botHost) ||
          (latestSnapshot?.controlHostId ? hubHttpByHost.get(latestSnapshot.controlHostId) : null) ||
          null)
      : null

    const hasExplicitItemInput = input?.itemNumber !== undefined && input?.itemNumber !== null
    const parsedInputItemNum = parsePositiveItemNumber(input?.itemNumber)
    const matchedSnapshotItems = (latestSnapshot?.needsYou || [])
      .filter((ny) => {
        if (parsedInputItemNum !== null && ny.number === parsedInputItemNum) return true
        if (kind === 'bot') {
          return Boolean(botName && ny.bot.toLowerCase() === botName.toLowerCase())
        }
        if (ny.kind === 'permission') {
          if (terminalId && ny.terminalId === terminalId) return true
          if (workspaceId && ny.workspaceId === workspaceId) return true
          if (botName && ny.bot.toLowerCase() === botName.toLowerCase() && state === 'permission') return true
        }
        return false
      })
      .sort((a, b) => {
        const score = (x: NeedsYouItem) => {
          let s = 0
          if (parsedInputItemNum !== null && x.number === parsedInputItemNum) s += 4
          if (input?.chatId && x.chatId === input.chatId) s += 2
          if (input?.chatTitle && x.chatTitle && x.chatTitle.toLowerCase() === input.chatTitle.toLowerCase()) s += 1
          return s
        }
        return score(b) - score(a) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
      })
    const topSnapNeed = matchedSnapshotItems[0] || null
    const targetItemNum: number | null = hasExplicitItemInput
      ? parsedInputItemNum
      : (topSnapNeed?.kind === 'item' ? parsePositiveItemNumber(topSnapNeed.number) : null)
    const safeBotForCli = isValidCliBotName(botName) ? botName.trim() : null
    const safeBotHostForCli = botHost === 'local' || isValidCliHost(botHost) ? botHost.trim() : null

    let workerShow: WorkerShowDetail | null = null
    let terminalTail: string[] = []
    let terminalStatus: string | null = null
    let botChats: BotChatPreview[] = []
    let worktreeExists: boolean | null = null
    let botHubQueried = false
    let relayedNeedsYouDetail: NeedsYouInspectDetail | null = null
    let rexBlockId: string | null = null
    let rexSessionId: string | null = null
    let rexOscStatus: RexProgramStatusRecord | null = null
    let captureSource: 'rex' | 'orca' | null = null
    let rexCaptureAttempted = false

    const cfgForInspect = await readPluginConfig(orca)
    const rexEnabledForInspect = cfgForInspect.rexIntegration !== 'off'
    const snapHost = (latestSnapshot?.hosts || []).find((h) => h.id === host) || null
    const hostRexBlocks = snapHost?.rex?.blocks || []
    let matchedRexBlock: RexBlockInfo | null = null
    if (rexEnabledForInspect) {
      if (input?.rexBlockId && isValidRexId(input.rexBlockId)) {
        matchedRexBlock =
          hostRexBlocks.find((b) => b.blockId === input.rexBlockId!.trim()) || {
            blockId: input.rexBlockId.trim(),
            sessionId: isValidRexId(input?.rexSessionId) ? input.rexSessionId!.trim() : '',
            label: title
          }
      } else if (snapWorker?.rexBlockId && isValidRexId(snapWorker.rexBlockId)) {
        matchedRexBlock =
          hostRexBlocks.find((b) => b.blockId === snapWorker.rexBlockId) || {
            blockId: snapWorker.rexBlockId,
            sessionId: snapWorker.rexSessionId || '',
            label: snapWorker.title
          }
      } else if (kind === 'worker' && hostRexBlocks.length > 0) {
        matchedRexBlock = matchWorkerToRexBlock(
          { id: snapWorker?.id || '', dispatchId, workspacePath, rexBlockId: null },
          hostRexBlocks
        )
      }
      if (matchedRexBlock) {
        rexBlockId = matchedRexBlock.blockId
        rexSessionId = matchedRexBlock.sessionId || null
        const cachedRec = (snapHost?.rex?.records || []).find((r) => r.blockId === matchedRexBlock!.blockId) || null
        if (cachedRec) rexOscStatus = cachedRec
      }
    }

    const recordRexCaptureStats = (tail: string[], rawBytes: number, oscStateVal?: RexOscState | null) => {
      const effSt = (state || '').toLowerCase()
      rexUsageStats.capturesCount += 1
      if (effSt === 'failed' || oscStateVal === 'error' || oscStateVal === 'blocked') {
        rexUsageStats.failOnlyCapturesCount += 1
      }
      rexUsageStats.capturedTrimBytes += rawBytes
      rexUsageStats.estimatedRawBytes += Math.max(rawBytes * 3, tail.length * 180)
    }

    if (kind === 'worker' && workerHub && hubRelayClient.inspectSession) {
      if (botHub === workerHub) botHubQueried = true
      const relayed = await hubRelayClient
        .inspectSession(workerHub, {
          host,
          dispatchId,
          workspaceId,
          workspacePath,
          terminalId,
          botName: botHub === workerHub ? botName : null,
          ...(targetItemNum !== null && botHub === workerHub ? { itemNumber: targetItemNum } : {}),
          ...(rexEnabledForInspect && rexBlockId ? { rexBlockId, rexSessionId } : {})
        })
        .catch(() => null)
      if (relayed) {
        workerShow = relayed.workerShow ?? null
        terminalTail = Array.isArray(relayed.terminalTail) ? relayed.terminalTail : []
        terminalStatus = relayed.terminalStatus ?? null
        if (Array.isArray(relayed.botChats)) botChats = relayed.botChats
        if (relayed.needsYouDetail) relayedNeedsYouDetail = relayed.needsYouDetail
        worktreeExists = typeof relayed.worktreeExists === 'boolean' ? relayed.worktreeExists : null
        if (rexEnabledForInspect && relayed.captureSource === 'rex' && terminalTail.length > 0) {
          captureSource = 'rex'
          if (relayed.rexBlockId) rexBlockId = relayed.rexBlockId
          if (relayed.rexSessionId) rexSessionId = relayed.rexSessionId
          if (relayed.rexOscStatus) rexOscStatus = relayed.rexOscStatus
          recordRexCaptureStats(terminalTail, Buffer.byteLength(terminalTail.join('\n'), 'utf8'), rexOscStatus?.state)
        } else if (terminalTail.length > 0) {
          captureSource = 'orca'
        }
      }
    } else if (kind === 'bot' && botHub && hubRelayClient.inspectSession) {
      botHubQueried = true
      const relayed = await hubRelayClient
        .inspectSession(botHub, {
          host: botHost || host,
          botName,
          ...(targetItemNum !== null ? { itemNumber: targetItemNum } : {}),
          ...(rexEnabledForInspect && rexBlockId ? { rexBlockId, rexSessionId } : {})
        })
        .catch(() => null)
      if (relayed) {
        if (Array.isArray(relayed.botChats)) botChats = relayed.botChats
        if (relayed.needsYouDetail) relayedNeedsYouDetail = relayed.needsYouDetail
        if (rexEnabledForInspect && relayed.captureSource === 'rex' && Array.isArray(relayed.terminalTail) && relayed.terminalTail.length > 0) {
          terminalTail = relayed.terminalTail
          terminalStatus = relayed.terminalStatus ?? null
          captureSource = 'rex'
          if (relayed.rexBlockId) rexBlockId = relayed.rexBlockId
          if (relayed.rexSessionId) rexSessionId = relayed.rexSessionId
          if (relayed.rexOscStatus) rexOscStatus = relayed.rexOscStatus
          recordRexCaptureStats(terminalTail, Buffer.byteLength(terminalTail.join('\n'), 'utf8'), rexOscStatus?.state)
        }
      }
    } else {
      if (kind === 'worker' && dispatchId) {
        const wsArgs = host === 'local'
          ? ['orchestration', 'worker-show', '--dispatch', dispatchId, '--json']
          : ['orchestration', 'worker-show', '--dispatch', dispatchId, '--environment', host, '--json']
        const rawWs = await cli(wsArgs).catch(() => null)
        workerShow = mapWorkerShowDetail(rawWs)
      }
      if (
        rexEnabledForInspect &&
        matchedRexBlock &&
        isValidRexId(matchedRexBlock.blockId) &&
        (host === 'local' || isValidRexId(host)) &&
        rexProbeRunner.captureBlock
      ) {
        rexCaptureAttempted = true
        const rexTarget = resolveKnownRexHostTarget(cfgForInspect, host)
        const cap = rexTarget.ok
          ? await rexProbeRunner
              .captureBlock({
                hostId: host,
                isLocal: host === 'local',
                sshTarget: rexTarget.sshTarget,
                rexHostLabel: rexTarget.rexHostLabel,
                blockId: matchedRexBlock.blockId
              })
              .catch(() => null)
          : null
        if (cap && cap.lines.length > 0) {
          terminalTail = cap.lines.slice(-60)
          if (cap.oscStatus) rexOscStatus = cap.oscStatus
          terminalStatus = rexOscStatus?.state || terminalStatus
          captureSource = 'rex'
          recordRexCaptureStats(terminalTail, cap.rawBytes, rexOscStatus?.state)
        }
      }
      if (kind === 'worker' && terminalTail.length === 0) {
        const effTerm = terminalId || workerShow?.terminal || null
        if (effTerm && workerShow?.liveness !== 'exited' && workerShow?.terminalState !== 'released') {
          const screenArgs = host === 'local'
            ? ['terminal', 'read', '--terminal', effTerm, '--screen', '--limit', '60', '--json']
            : ['terminal', 'read', '--terminal', effTerm, '--environment', host, '--screen', '--limit', '60', '--json']
          let termRes = await cli(screenArgs).catch(() => null)
          let extracted = extractTerminalTail(termRes)
          if (extracted.terminalTail.length === 0) {
            const streamArgs = host === 'local'
              ? ['terminal', 'read', '--terminal', effTerm, '--limit', '60', '--json']
              : ['terminal', 'read', '--terminal', effTerm, '--environment', host, '--limit', '60', '--json']
            const fallbackRes = await cli(streamArgs).catch(() => null)
            if (fallbackRes) {
              termRes = fallbackRes
              extracted = extractTerminalTail(fallbackRes)
            }
          }
          terminalTail = extracted.terminalTail
          terminalStatus = extracted.terminalStatus
          if (terminalTail.length > 0) captureSource = 'orca'
        }
        if (workerShow?.liveness === 'exited' || workerShow?.terminalState === 'released') {
          worktreeExists = false
        }
      }
      if (safeBotForCli && safeBotHostForCli && (!botHub || !hubRelayClient.inspectSession)) {
        const chatArgs = safeBotHostForCli === 'local'
          ? ['bot', 'chats', '--bot', safeBotForCli, '--json']
          : ['bot', 'chats', '--environment', safeBotHostForCli, '--bot', safeBotForCli, '--json']
        const rawChats = await cli(chatArgs).catch(() => null)
        botChats = mapBotChatsPreview(rawChats)
      }
    }

    if (
      rexEnabledForInspect &&
      !rexCaptureAttempted &&
      captureSource !== 'rex' &&
      terminalTail.length === 0 &&
      matchedRexBlock &&
      isValidRexId(matchedRexBlock.blockId) &&
      (host === 'local' || isValidRexId(host)) &&
      rexProbeRunner.captureBlock
    ) {
      rexCaptureAttempted = true
      const rexTarget = resolveKnownRexHostTarget(cfgForInspect, host)
      const cap = rexTarget.ok
        ? await rexProbeRunner
            .captureBlock({
              hostId: host,
              isLocal: host === 'local',
              sshTarget: rexTarget.sshTarget,
              rexHostLabel: rexTarget.rexHostLabel,
              blockId: matchedRexBlock.blockId
            })
            .catch(() => null)
        : null
      if (cap && cap.lines.length > 0) {
        terminalTail = cap.lines.slice(-60)
        if (cap.oscStatus) rexOscStatus = cap.oscStatus
        terminalStatus = rexOscStatus?.state || terminalStatus
        captureSource = 'rex'
        recordRexCaptureStats(terminalTail, cap.rawBytes, rexOscStatus?.state)
      }
    }

    if (botName && botChats.length === 0) {
      if (!botHubQueried && botHub && botHub !== workerHub && hubRelayClient.inspectSession) {
        const botRelayed = await hubRelayClient
          .inspectSession(botHub, {
            host: botHost || 'local',
            botName,
            ...(targetItemNum !== null ? { itemNumber: targetItemNum } : {})
          })
          .catch(() => null)
        if (botRelayed) {
          if (Array.isArray(botRelayed.botChats)) botChats = botRelayed.botChats
          if (botRelayed.needsYouDetail && !relayedNeedsYouDetail) relayedNeedsYouDetail = botRelayed.needsYouDetail
        }
      } else if (!botHub && safeBotForCli && safeBotHostForCli && (safeBotHostForCli === 'local' || directPairedHosts.has(safeBotHostForCli.toLowerCase()))) {
        const chatArgs = safeBotHostForCli === 'local'
          ? ['bot', 'chats', '--bot', safeBotForCli, '--json']
          : ['bot', 'chats', '--environment', safeBotHostForCli, '--bot', safeBotForCli, '--json']
        const rawChats = await cli(chatArgs).catch(() => null)
        botChats = mapBotChatsPreview(rawChats)
      }
    }

    if (
      targetItemNum !== null &&
      !relayedNeedsYouDetail &&
      !botHub &&
      safeBotHostForCli &&
      (safeBotHostForCli === 'local' || directPairedHosts.has(safeBotHostForCli.toLowerCase()))
    ) {
      const showArgs = safeBotHostForCli === 'local'
        ? ['bot', 'item', 'show', String(targetItemNum), '--json']
        : ['bot', 'item', 'show', String(targetItemNum), '--environment', safeBotHostForCli, '--json']
      const rawShow = await cli(showArgs).catch(() => null)
      relayedNeedsYouDetail = extractNeedsYouDetailFromItemShow(rawShow, safeBotHostForCli, safeBotForCli, topSnapNeed)
    }

    const needsYouItems: NeedsYouInspectDetail[] = matchedSnapshotItems.map((ny) => ({
      id: ny.id,
      kind: ny.kind,
      number: ny.number,
      bot: ny.bot,
      host: ny.host,
      title: ny.title,
      question: ny.question,
      chatId: ny.chatId,
      chatTitle: ny.chatTitle,
      replyCount: ny.replyCount,
      updatedAt: ny.updatedAt
    }))
    if (relayedNeedsYouDetail) {
      const idx = needsYouItems.findIndex(
        (x) =>
          (relayedNeedsYouDetail!.number !== null && x.number === relayedNeedsYouDetail!.number) ||
          x.id === relayedNeedsYouDetail!.id
      )
      if (idx >= 0) {
        const base = needsYouItems[idx]
        needsYouItems[idx] = {
          ...base,
          ...relayedNeedsYouDetail,
          host: base.host || relayedNeedsYouDetail.host,
          question: relayedNeedsYouDetail.question ?? base.question,
          chatId: relayedNeedsYouDetail.chatId ?? base.chatId,
          chatTitle: relayedNeedsYouDetail.chatTitle ?? base.chatTitle,
          replyCount: Math.max(base.replyCount, relayedNeedsYouDetail.replyCount),
          updatedAt: relayedNeedsYouDetail.updatedAt ?? base.updatedAt
        }
      } else {
        needsYouItems.unshift(relayedNeedsYouDetail)
      }
    }

    const effectiveState = (workerShow?.state || state || '').toLowerCase()
    let reason: InspectSessionOutput['reason']
    let reasonText: string
    if (kind === 'bot' && needsYouItems.length > 0) {
      reason = 'bot_chat_unavailable'
      const topNeed = needsYouItems[0]
      const effHost = topNeed.host || botHost || host
      if (effHost !== 'local') {
        reasonText = `Remote Bot "${botName || 'Bot'}" (@${effHost}) is waiting on ${needsYouItems.length} item(s). Cross-host Bot chats open in Orca's left BOTS sidebar${topNeed.chatTitle ? ` -> "${topNeed.chatTitle}"` : ''} — inspect full details or copy the CLI command below.`
      } else {
        reasonText = `Bot "${botName || 'Bot'}" is waiting on ${needsYouItems.length} item(s)${topNeed.chatTitle ? ` in "${topNeed.chatTitle}"` : ''}. Review prompt details below or copy the CLI command.`
      }
    } else if (kind === 'bot') {
      reason = 'bot_chat_unavailable'
      reasonText = 'Bot conversations live in the Orca Bots sidebar (not exposed in workspace.list). Showing latest chat activity.'
    } else if (
      workerShow?.liveness === 'exited' ||
      workerShow?.terminalState === 'released' ||
      snapWorker?.liveness === 'exited' ||
      worktreeExists === false ||
      ['succeeded', 'failed', 'stopped'].includes(effectiveState)
    ) {
      reason = 'archived_worktree'
      reasonText = 'Worker completed and its temporary worktree was cleaned up.'
    } else if (!pairedLocally && host !== 'local') {
      reason = 'not_paired_locally'
      reasonText = 'Host is relayed via hub. Pair this server in Orca for native terminal jump, or inspect live telemetry below.'
    } else {
      reason = 'live_remote'
      reasonText = 'Live session telemetry.'
    }

    const effDispatchId = workerShow?.dispatchId || dispatchId
    const safeBot = safeBotForCli ? safeBotForCli.replace(/"/g, '') : ''
    const topNeedItemNum = needsYouItems.length > 0 ? parsePositiveItemNumber(needsYouItems[0].number) : null
    const rawEffBotHost = (needsYouItems[0]?.host && needsYouItems[0].host !== 'local' ? needsYouItems[0].host : null) || botHost
    const effBotHost = rawEffBotHost === 'local' || isValidCliHost(rawEffBotHost) ? rawEffBotHost.trim() : null
    let cliHint: string | null = null
    if (kind === 'bot' || (topNeedItemNum !== null && parsedInputItemNum !== null)) {
      if (topNeedItemNum !== null && effBotHost) {
        cliHint = effBotHost === 'local'
          ? `orca bot item show ${topNeedItemNum}`
          : `orca bot item show ${topNeedItemNum} --environment ${effBotHost}`
      } else if (safeBot && effBotHost) {
        cliHint = effBotHost === 'local'
          ? `orca bot chats --bot "${safeBot}"`
          : `orca bot chats --environment ${effBotHost} --bot "${safeBot}"`
      }
    } else if (effDispatchId) {
      cliHint = host === 'local'
        ? `orca orchestration worker-show --dispatch ${effDispatchId}`
        : `orca orchestration worker-show --environment ${host} --dispatch ${effDispatchId}`
    } else if (topNeedItemNum !== null && effBotHost) {
      cliHint = effBotHost === 'local'
        ? `orca bot item show ${topNeedItemNum}`
        : `orca bot item show ${topNeedItemNum} --environment ${effBotHost}`
    } else if (safeBot && effBotHost) {
      cliHint = effBotHost === 'local'
        ? `orca bot chats --bot "${safeBot}"`
        : `orca bot chats --environment ${effBotHost} --bot "${safeBot}"`
    }

    if (captureSource === 'rex' && rexBlockId) {
      const rexLabel = rexHostLabelsByHost.get(host) || null
      cliHint = rexLabel
        ? `rex -S ${rexLabel} capture -b ${rexBlockId} --trim`
        : `rex capture -b ${rexBlockId} --trim`
    }

    return {
      ok: true,
      kind,
      host,
      title,
      state: workerShow?.state || state,
      agent,
      botName,
      branch,
      workspaceId,
      workspacePath: workerShow?.workspace || workspacePath,
      dispatchId: effDispatchId,
      reason,
      reasonText,
      pairedLocally,
      worktreeExists,
      workerShow,
      terminalTail,
      terminalStatus,
      botChats,
      needsYouItems,
      cliHint,
      progressPct: snapWorker?.progressPct ?? snapBot?.progressPct ?? null,
      progressSource: snapWorker?.progressSource ?? snapBot?.progressSource ?? null,
      rexBlockId,
      rexSessionId,
      rexHost: rexBlockId ? host : null,
      rexOscStatus,
      captureSource: captureSource || (terminalTail.length > 0 ? 'orca' : null),
      openInRexSupported: Boolean(rexEnabledForInspect && (rexBlockId || rexSessionId))
    }
  }

  const resolveKnownRexHostTarget = (
    cfg: PluginConfig,
    host: HostId,
    snapForHost: HqSnapshot | null = latestSnapshot
  ): { ok: true; sshTarget: string | null; rexHostLabel: string | null } | { ok: false } => {
    if (host === 'local') {
      return { ok: true, sshTarget: null, rexHostLabel: null }
    }
    const snapHost = (snapForHost?.hosts || []).find((h) => h.id === host) || null
    const rexHostLabel = rexHostLabelsByHost.get(host) || null
    const configuredSsh = cfg.sshTargets?.[host] || cfg.sshTargets?.[host.toLowerCase()] || null
    const isKnownHost = Boolean(snapHost || rexHostLabel || configuredSsh)
    if (!isKnownHost) {
      return { ok: false }
    }
    const hostEp = extractEndpointHost(snapHost?.endpoint)
    const candidateSsh = configuredSsh || lookupSshTarget(cfg, host, hostEp)
    const sshTarget = candidateSsh && isValidSshTarget(candidateSsh) ? candidateSsh : null
    if (!rexHostLabel && !sshTarget) {
      return { ok: false }
    }
    return { ok: true, sshTarget, rexHostLabel }
  }

  const handleOpenRexSession = async (input: OpenRexSessionInput): Promise<OpenRexSessionOutput> => {
    const rawHost = input?.host === undefined || input?.host === null ? 'local' : String(input.host).trim()
    const host: HostId = rawHost || 'local'
    if (host !== 'local' && !isValidRexId(host)) {
      return { opened: false, mode: 'none', detail: 'Invalid host identifier' }
    }
    const sessionId = input?.sessionId ? String(input.sessionId).trim() : null
    const blockId = input?.blockId ? String(input.blockId).trim() : null
    if (sessionId && !isValidRexId(sessionId)) {
      return { opened: false, mode: 'none', detail: 'Invalid Rex session ID' }
    }
    if (blockId && !isValidRexId(blockId)) {
      return { opened: false, mode: 'none', detail: 'Invalid Rex block ID' }
    }
    const cfgForOpen = await readPluginConfig(orca)
    if (cfgForOpen.rexIntegration === 'off') {
      return { opened: false, mode: 'none', detail: 'Rex integration is turned off in settings' }
    }
    const rexTarget = resolveKnownRexHostTarget(cfgForOpen, host)
    if (!rexTarget.ok) {
      return { opened: false, mode: 'none', detail: 'Invalid host target' }
    }
    const { sshTarget, rexHostLabel } = rexTarget
    if (!rexProbeRunner.openSession) {
      return { opened: false, mode: 'none', detail: 'Rex session opener unavailable' }
    }
    const out = await rexProbeRunner
      .openSession({
        hostId: host,
        isLocal: host === 'local',
        sshTarget,
        rexHostLabel,
        sessionId,
        blockId
      })
      .catch(() => ({ opened: false, mode: 'none' as const, detail: 'Failed to open Rex session' }))
    if (out.opened) {
      pushLog('workspace', `OPENED IN REX.APP :: ${sessionId || blockId || host}`)
    }
    return out
  }

  const handleLaunchRexTerminal = async (input: LaunchRexTerminalInput): Promise<LaunchRexTerminalOutput> => {
    const rawHost = input?.host === undefined || input?.host === null ? 'local' : String(input.host).trim()
    const host: HostId = rawHost || 'local'
    if (host !== 'local' && !isValidRexId(host)) {
      return { launched: false, mode: 'none', host, sessionId: null, blockId: null, detail: 'Invalid host identifier' }
    }
    let safeCwd: string | null = null
    if (input?.cwd !== undefined && input?.cwd !== null) {
      const rawCwd = String(input.cwd)
      if (rawCwd.trim() !== '') {
        if (!isSafeWorkingDir(rawCwd)) {
          return { launched: false, mode: 'none', host, sessionId: null, blockId: null, detail: 'Invalid working directory path' }
        }
        safeCwd = rawCwd.trim()
      }
    }
    const cfgForLaunch = await readPluginConfig(orca)
    if (cfgForLaunch.rexIntegration === 'off') {
      return { launched: false, mode: 'none', host, sessionId: null, blockId: null, detail: 'Rex integration is turned off in settings' }
    }
    const rexTarget = resolveKnownRexHostTarget(cfgForLaunch, host)
    if (!rexTarget.ok) {
      return { launched: false, mode: 'none', host, sessionId: null, blockId: null, detail: 'Invalid host target' }
    }
    const { sshTarget, rexHostLabel } = rexTarget
    if (!rexProbeRunner.launchTerminal) {
      return { launched: false, mode: 'none', host, sessionId: null, blockId: null, detail: 'Rex terminal launcher unavailable' }
    }
    const safeLabel = input?.sessionLabel
      ? sanitizeRexSessionLabel(input.sessionLabel, `cmd-${host === 'local' ? 'local' : host}`)
      : null
    const out = await rexProbeRunner
      .launchTerminal({
        hostId: host,
        isLocal: host === 'local',
        sshTarget,
        rexHostLabel,
        cwd: safeCwd,
        sessionLabel: safeLabel,
        attachGui: input?.attachGui !== false
      })
      .catch(() => ({
        launched: false,
        mode: 'none' as const,
        host,
        sessionId: null,
        blockId: null,
        detail: 'Failed to launch Rex terminal'
      }))
    if (out.launched) {
      pushLog('workspace', `LAUNCHED REX TERM :: ${host}${out.sessionId ? ` · ${out.sessionId}` : ''}`)
      void refreshAndBroadcast({ queueIfInflight: false }).catch(() => null)
    }
    return out
  }

  const handleDispatchCommanderIntent = async (
    input: DispatchCommanderIntentInput
  ): Promise<DispatchCommanderIntentOutput> => {
    const targetType = input?.targetType
    if (targetType !== 'auto' && targetType !== 'bot' && targetType !== 'host') {
      return { dispatched: false, route: 'none', target: '', detail: 'Invalid target type' }
    }

    if (targetType === 'host') {
      const rawHost = input?.host === undefined || input?.host === null ? 'local' : String(input.host).trim()
      const host: HostId = rawHost || 'local'
      if (host !== 'local' && !isValidRexId(host)) {
        return { dispatched: false, route: 'none', target: host, detail: 'Invalid host identifier' }
      }
      const rawPreset = typeof input?.probePreset === 'string' ? input.probePreset.trim() : ''
      if (!rawPreset || !Object.prototype.hasOwnProperty.call(ALLOWED_HOST_PROBES, rawPreset)) {
        return {
          dispatched: false,
          route: 'none',
          target: host,
          detail: 'Invalid host probe preset: arbitrary host commands are disallowed'
        }
      }
      const preset = rawPreset as HostProbePreset
      const probeSpec = ALLOWED_HOST_PROBES[preset]
      const cfgForProbe = await readPluginConfig(orca)
      if (cfgForProbe.rexIntegration === 'off') {
        return { dispatched: false, route: 'none', target: host, detail: 'Rex integration is turned off in settings' }
      }
      const rexTarget = resolveKnownRexHostTarget(cfgForProbe, host)
      if (!rexTarget.ok) {
        return { dispatched: false, route: 'none', target: host, detail: 'Invalid host target' }
      }
      const { sshTarget, rexHostLabel } = rexTarget
      if (!rexProbeRunner.runHostProbe) {
        return { dispatched: false, route: 'none', target: host, detail: 'Rex host probe runner unavailable' }
      }
      const probeOut = await rexProbeRunner
        .runHostProbe({
          hostId: host,
          isLocal: host === 'local',
          sshTarget,
          rexHostLabel,
          preset,
          cmd: probeSpec.cmd,
          label: probeSpec.label
        })
        .catch(() => ({ launched: false, sessionId: null, blockId: null, detail: 'Host probe failed' }))
      if (probeOut.launched) {
        pushLog('system', `DISPATCHED HOST PROBE :: ${preset} @ ${host}`)
        void refreshAndBroadcast({ queueIfInflight: false }).catch(() => null)
      }
      return {
        dispatched: probeOut.launched,
        route: 'rex_probe',
        target: host,
        sessionId: probeOut.sessionId,
        blockId: probeOut.blockId,
        detail: probeOut.detail
      }
    }

    const rawIntent = typeof input?.intent === 'string' ? input.intent : ''
    const cleanIntent = stripAnsiEscapes(rawIntent).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '').trim()
    if (!cleanIntent) {
      return { dispatched: false, route: 'none', target: '', detail: 'Invalid intent: message cannot be empty' }
    }
    if (cleanIntent.length > 1200) {
      return { dispatched: false, route: 'none', target: '', detail: 'Invalid intent: exceeds 1200 character limit' }
    }

    let ctxHost: HostId | null = null
    if (input?.host !== undefined && input?.host !== null && String(input.host).trim() !== '') {
      const h = String(input.host).trim()
      if (h !== 'local' && !isValidRexId(h)) {
        return { dispatched: false, route: 'none', target: '', detail: 'Invalid host context identifier' }
      }
      ctxHost = h
    }

    const curSnap = latestSnapshot || (await refreshAndBroadcast({ queueIfInflight: false }).catch(() => null))
    const bots = Array.isArray(curSnap?.bots) ? curSnap.bots : []
    let targetBot: BotNodeInfo | null = null
    if (targetType === 'bot') {
      const reqBot = typeof input?.botName === 'string' ? input.botName.trim() : ''
      if (!reqBot || !isValidCliBotName(reqBot)) {
        return { dispatched: false, route: 'none', target: reqBot, detail: 'Invalid bot target' }
      }
      targetBot = bots.find((b) => b.name.toLowerCase() === reqBot.toLowerCase()) || null
      if (!targetBot) {
        return { dispatched: false, route: 'none', target: reqBot, detail: `Invalid bot target: ${reqBot} not found` }
      }
    } else {
      const copilotBots = bots.filter((b) => b.role === 'copilot')
      targetBot =
        copilotBots.find((b) => b.botHost === curSnap?.controlHostId) ||
        (copilotBots.length === 1 ? copilotBots[0] : copilotBots[0]) ||
        bots.find((b) => b.role === 'leader') ||
        (bots.length === 1 ? bots[0] : null)
      if (!targetBot) {
        return { dispatched: false, route: 'none', target: 'auto', detail: 'No control-plane copilot bot available' }
      }
    }

    const safeBotName = isValidCliBotName(targetBot.name) ? targetBot.name.trim() : null
    if (!safeBotName) {
      return { dispatched: false, route: 'none', target: '', detail: 'Invalid resolved bot name' }
    }
    const botHost: HostId = targetBot.botHost || curSnap?.controlHostId || 'local'
    const safeSubject = `Commander: ${sanitizeSingleLineInput(cleanIntent, 64)}`
    const fullBody = ctxHost ? `[Commander Context · Host: ${ctxHost}]\n${cleanIntent}` : cleanIntent

    const dispatchOut = await commanderDispatchRunner({
      botName: safeBotName,
      botHost,
      subject: safeSubject,
      body: fullBody
    }).catch(() => ({ dispatched: false, messageId: null, detail: `Failed to dispatch intent to bot:${safeBotName}` }))

    if (dispatchOut.dispatched) {
      pushLog('dispatch', `COMMANDER INTENT -> bot:${safeBotName} :: ${sanitizeSingleLineInput(cleanIntent, 60)}`)
      void refreshAndBroadcast({ queueIfInflight: false }).catch(() => null)
    }

    return {
      dispatched: dispatchOut.dispatched,
      route: 'orca_bot',
      target: `bot:${safeBotName}`,
      messageId: dispatchOut.messageId ?? null,
      detail: dispatchOut.detail
    }
  }

  const handleSendRexDecision = async (input: SendRexDecisionInput): Promise<SendRexDecisionOutput> => {
    const rawHost = input?.host === undefined || input?.host === null ? 'local' : String(input.host).trim()
    const host: HostId = rawHost || 'local'
    if (host !== 'local' && !isValidRexId(host)) {
      return { sent: false, host, blockId: '', detail: 'Invalid host identifier' }
    }
    const blockId = typeof input?.blockId === 'string' ? input.blockId.trim() : ''
    if (!isValidRexId(blockId)) {
      return { sent: false, host, blockId, detail: 'Invalid Rex block ID' }
    }
    const decision = input?.decision
    if (decision !== 'approve' && decision !== 'deny' && decision !== 'custom') {
      return { sent: false, host, blockId, detail: 'Invalid decision type' }
    }
    const payloadText =
      decision === 'approve'
        ? 'y'
        : decision === 'deny'
          ? 'n'
          : validateStrictDecisionText(input?.text)
    if (!payloadText) {
      return { sent: false, host, blockId, detail: 'Invalid custom decision text' }
    }

    const cfgForDec = await readPluginConfig(orca)
    if (cfgForDec.rexIntegration === 'off') {
      return { sent: false, host, blockId, detail: 'Rex integration is turned off in settings' }
    }

    const curSnap = latestSnapshot || (await refreshAndBroadcast({ queueIfInflight: false }).catch(() => null))
    const rexTarget = resolveKnownRexHostTarget(cfgForDec, host, curSnap)
    if (!rexTarget.ok) {
      return { sent: false, host, blockId, detail: 'Invalid host target' }
    }
    const { sshTarget, rexHostLabel } = rexTarget

    const snapHost = (curSnap?.hosts || []).find((h) => h.id === host) || null
    const snapBlock = snapHost?.rex?.blocks?.find((b) => b.blockId === blockId) || null
    if (!curSnap || !snapBlock) {
      return { sent: false, host, blockId, detail: 'Invalid: block not found on host' }
    }
    if (snapBlock.oscState !== 'blocked') {
      return { sent: false, host, blockId, detail: 'Invalid: block is not in blocked state' }
    }
    if (!rexProbeRunner.sendBlockInput) {
      return { sent: false, host, blockId, detail: 'Rex input sender unavailable' }
    }

    const sendOut = await rexProbeRunner
      .sendBlockInput({
        hostId: host,
        isLocal: host === 'local',
        sshTarget,
        rexHostLabel,
        blockId,
        text: payloadText
      })
      .catch(() => ({ sent: false, detail: 'Failed to send Rex decision' }))

    if (sendOut.sent) {
      pushLog('workspace', `REX DECISION (${decision.toUpperCase()}) :: ${blockId} @ ${host}`)
      void refreshAndBroadcast({ queueIfInflight: false }).catch(() => null)
    }

    return {
      sent: sendOut.sent,
      host,
      blockId,
      detail: sendOut.detail
    }
  }

  const handleOpenTasksView = async (): Promise<OpenNeedsYouOutput> => {
    try {
      const res = await orca.host.call('commands.run', { action: 'workspace.openBoard' })
      const failed =
        res && typeof res === 'object' &&
        ((res as { ok?: boolean }).ok === false || (res as { ran?: boolean }).ran === false)
      if (!failed) {
        pushLog('system', 'OPENED ORCA AGENT DASHBOARD')
        return { opened: true, mode: 'tasks', detail: 'Opened Orca Agent Dashboard' }
      }
    } catch (err) {
      orca.log(`commands.run(workspace.openBoard) failed: ${err instanceof Error ? err.message : String(err)}`)
    }
    return { opened: false, mode: 'none', detail: 'Unable to open Orca Agent Dashboard' }
  }

  const handleOpenNeedsYou = async (input: OpenNeedsYouInput): Promise<OpenNeedsYouOutput> => {
    const host = input?.host || 'local'
    const botName = input?.botName || null
    const wsId = input?.workspaceId || null
    const wsPath = input?.workspacePath || null
    const chatId = input?.chatId || null
    const chatTitle = input?.chatTitle || null
    const termId = input?.terminalId || null
    const kind = input?.kind || 'item'

    // 1. Permission-blocked worker -> focus terminal, open session, or fall back to Orca Agent Dashboard
    if (kind === 'permission') {
      if (termId && termId.startsWith('term_')) {
        const foc = await orca.host.call('terminal.focus', { terminalId: termId }).catch(() => null)
        if (foc?.focused) {
          pushLog('workspace', `FOCUSED PERMISSION WORKER :: ${botName || termId}`)
          return { opened: true, mode: 'focused', detail: 'Focused worker awaiting permission' }
        }
      }
      const sess = await handleOpenSession({
        workspaceId: wsId,
        workspacePath: wsPath,
        botName,
        host,
        terminalId: termId
      })
      if (sess.opened) return sess
      const boardRes = await handleOpenTasksView()
      if (boardRes.opened) return boardRes
      return { opened: false, mode: 'inspector', reason: 'permission_inspector', detail: 'Opening permission inspector' }
    }

    const snapBot = botName
      ? (latestSnapshot?.bots || []).find((b) => b.name.toLowerCase() === botName.toLowerCase()) || null
      : null
    const lowerChat = chatTitle ? chatTitle.trim().toLowerCase() : ''
    const resolvedChatWsId =
      input?.chatWorkspaceId ||
      (lowerChat
        ? (folderWorkspaceByTitle.get(`${host}::${lowerChat}`) ||
            folderWorkspaceByTitle.get(`${host.toLowerCase()}::${lowerChat}`) ||
            (host === 'local' ? folderWorkspaceByTitle.get(lowerChat) : null) ||
            null)
        : null)
    const resolvedBotWsId = wsId || snapBot?.workspaceId || null

    const listRes = await orca.host.call('workspace.list', { includeStatus: false }).catch(() => null)
    const allWorkspaces = (listRes?.workspaces ?? []) as ListedWorkspace[]

    // Strictly host-scoped chat & bot matches in workspace.list
    let matchedChat: ListedWorkspace | null = null
    if (allWorkspaces.length > 0) {
      if (resolvedChatWsId) {
        matchedChat =
          allWorkspaces.find((w) => w.id === resolvedChatWsId && hostMatches(w.hostId, host)) ||
          null
      }
      if (!matchedChat && lowerChat) {
        matchedChat =
          allWorkspaces.find(
            (w) => w.kind === 'folder' && w.name.toLowerCase() === lowerChat && hostMatches(w.hostId, host)
          ) ||
          null
      }
    }
    const matchedBot = findWorkspaceInList(allWorkspaces, resolvedBotWsId, wsPath, botName, null, host)

    // 2. Local Bot needs_you item -> focus exact chat via CLI first, then verified workspace.list / agents.list
    if (host === 'local') {
      const validChatId = parseValidChatId(chatId)
      const validBotName = isValidCliBotName(botName) ? botName.trim() : null
      if (validChatId && validBotName) {
        const chatOpened = await cli(['bot', 'chats', 'open', validChatId, '--bot', validBotName, '--focus', '--json']).catch(() => null)
        const chatObj = chatOpened && typeof chatOpened === 'object' ? (chatOpened as Record<string, unknown>) : null
        const chatOpenSucceeded = Boolean(
          chatObj &&
          chatObj.ok !== false &&
          (chatObj.focused === true || typeof chatObj.chatId === 'string' || chatObj.ok === true)
        )
        if (chatOpenSucceeded) {
          if (matchedBot) {
            await orca.host.call('workspace.open', { workspaceId: matchedBot.id }).catch(() => null)
          }
          pushLog('workspace', `FOCUSED BOT CHAT :: ${validBotName} · ${chatTitle || validChatId}`)
          return { opened: true, mode: 'focused', detail: `Focused ${chatTitle || validBotName} in Orca` }
        }
      }

      if (matchedChat) {
        const res = await openResolvedWorkspace(
          matchedChat.id,
          matchedChat.name || chatTitle || botName || matchedChat.id,
          termId,
          { verifiedInWorkspaceList: true, host: 'local' }
        )
        if (res) return res
      }
      if (matchedBot) {
        const res = await openResolvedWorkspace(
          matchedBot.id,
          matchedBot.name || botName || matchedBot.id,
          termId,
          { verifiedInWorkspaceList: true, host: 'local' }
        )
        if (res) return res
      }

      if (resolvedChatWsId && resolvedChatWsId !== matchedChat?.id && isFolderWorkspaceId(resolvedChatWsId)) {
        const directChat = await openResolvedWorkspace(
          resolvedChatWsId,
          chatTitle || botName || resolvedChatWsId,
          null,
          { verifiedInWorkspaceList: false, host: 'local' }
        )
        if (directChat) {
          return {
            opened: true,
            mode: 'opened',
            detail: `Opened ${chatTitle || 'group chat'} in Orca`
          }
        }
      }

      if (resolvedBotWsId && resolvedBotWsId !== matchedBot?.id && resolvedBotWsId !== resolvedChatWsId) {
        const directBot = await openResolvedWorkspace(
          resolvedBotWsId,
          botName || resolvedBotWsId,
          termId,
          { verifiedInWorkspaceList: false, host: 'local' }
        )
        if (directBot) return directBot
      }

      const isNonFolderTarget = Boolean(
        (resolvedBotWsId && !isFolderWorkspaceId(resolvedBotWsId)) ||
        (!resolvedBotWsId && wsPath)
      )
      if (isNonFolderTarget) {
        const sess = await handleOpenSession({
          workspaceId: resolvedBotWsId,
          workspacePath: wsPath,
          botName,
          botId: input?.botId || snapBot?.id || null,
          host: 'local',
          terminalId: termId
        })
        if (sess.opened) return sess
      }

      const deepRes = await tryOpenBotDeepLink(input?.botId, botName, input?.itemNumber, chatTitle, 'local')
      if (deepRes) return deepRes

      return {
        opened: false,
        mode: 'inspector',
        reason: 'bot_item_inspector',
        detail: `Opening ${botName || 'Bot'} Needs You inspector`
      }
    }

    // 3. Remote Bot needs_you item -> only open when verified in workspace.list + agents.list; never call workspace.openBoard
    if (matchedChat) {
      const res = await openResolvedWorkspace(
        matchedChat.id,
        matchedChat.name || chatTitle || botName || matchedChat.id,
        null,
        { verifiedInWorkspaceList: true, host }
      )
      if (res) return res
    }
    if (matchedBot) {
      const res = await openResolvedWorkspace(
        matchedBot.id,
        matchedBot.name || botName || matchedBot.id,
        null,
        { verifiedInWorkspaceList: true, host }
      )
      if (res) return res
    }

    const remoteDeepRes = await tryOpenBotDeepLink(input?.botId, botName, input?.itemNumber, chatTitle, host)
    if (remoteDeepRes) return remoteDeepRes

    return {
      opened: false,
      mode: 'inspector',
      reason: 'remote_bot_item',
      detail: `Remote Bot @${host} — opening Needs You inspector`
    }
  }

  const pendingVideoUploads = new Map<
    string,
    { chunks: (string | undefined)[]; received: number; total: number; totalLen: number; createdAt: number }
  >()

  const handleSaveVideo = async (input: SaveVideoInput): Promise<SaveVideoOutput> => {
    const format: 'mp4' | 'webm' = (input?.mimeType || '').toLowerCase().includes('mp4') ? 'mp4' : 'webm'
    try {
      const now = Date.now()
      for (const [id, entry] of pendingVideoUploads.entries()) {
        if (now - entry.createdAt > 120_000) pendingVideoUploads.delete(id)
      }

      let finalInput: SaveVideoInput = input
      if (input?.uploadId && typeof input.totalChunks === 'number' && input.totalChunks > 1) {
        const total = Math.floor(input.totalChunks)
        const idx = Math.floor(input.chunkIndex ?? -1)
        if (total > 4096 || idx < 0 || idx >= total) {
          return { saved: false, path: null, bytes: 0, format, error: 'Invalid video chunk metadata' }
        }
        let slot = pendingVideoUploads.get(input.uploadId)
        if (!slot) {
          slot = { chunks: new Array(total), received: 0, total, totalLen: 0, createdAt: now }
          pendingVideoUploads.set(input.uploadId, slot)
        }
        if (slot.total !== total) {
          pendingVideoUploads.delete(input.uploadId)
          return { saved: false, path: null, bytes: 0, format, error: 'Mismatched video chunk total' }
        }
        const piece = typeof input.base64 === 'string' ? input.base64 : ''
        if (slot.chunks[idx] === undefined) {
          slot.received += 1
          slot.totalLen += piece.length
        }
        slot.createdAt = now
        if (slot.totalLen > 90 * 1024 * 1024) {
          pendingVideoUploads.delete(input.uploadId)
          return { saved: false, path: null, bytes: 0, format, error: 'Video upload exceeds size limit' }
        }
        slot.chunks[idx] = piece
        if (slot.received < slot.total) {
          return { saved: false, path: null, bytes: 0, format, chunkAccepted: true }
        }
        pendingVideoUploads.delete(input.uploadId)
        finalInput = {
          base64: slot.chunks.join(''),
          mimeType: input.mimeType,
          filename: input.filename,
          reveal: input.reveal
        }
      }

      const out = await videoSaver(finalInput)
      if (out.saved && out.path) {
        const mb = (out.bytes / (1024 * 1024)).toFixed(2)
        pushLog('system', `EXPORTED VIDEO (${out.format.toUpperCase()} · ${mb}MB) :: ${path.basename(out.path)}`)
      } else if (out.error) {
        pushLog('system', `EXPORT VIDEO FAILED :: ${out.error}`)
      }
      return out
    } catch (err) {
      if (input?.uploadId) pendingVideoUploads.delete(input.uploadId)
      const errMsg = err instanceof Error ? err.message : 'Save video failed'
      pushLog('system', `EXPORT VIDEO FAILED :: ${errMsg}`)
      return {
        saved: false,
        path: null,
        bytes: 0,
        format,
        error: errMsg
      }
    }
  }

  const workerBootId = crypto.randomBytes(8).toString('hex')
  const usePersistentWallEndpoint = isProductionRuntime
  const shouldEagerStartWallServer =
    options?.eagerWallServer !== undefined ? options.eagerWallServer : isProductionRuntime

  const loadOrCreateWallToken = async (): Promise<string> => {
    if (!usePersistentWallEndpoint) {
      return crypto.randomBytes(16).toString('hex')
    }
    const cfgDir = path.join(os.homedir(), '.config', 'cyber-hq-radar')
    const tokFile = path.join(cfgDir, 'wall.token')
    try {
      const existing = (await fs.readFile(tokFile, 'utf8')).trim()
      if (/^[a-f0-9]{32,64}$/i.test(existing)) return existing
    } catch {}
    const fresh = crypto.randomBytes(16).toString('hex')
    try {
      await fs.mkdir(cfgDir, { recursive: true, mode: 0o700 })
      await fs.writeFile(tokFile, `${fresh}\n`, { mode: 0o600 })
      await fs.chmod(tokFile, 0o600).catch(() => {})
    } catch {}
    return fresh
  }

  const ensureWallServer = async (): Promise<string> => {
    if (wallServer && wallPort > 0 && wallToken) {
      return `http://127.0.0.1:${wallPort}/?wall=1&token=${wallToken}`
    }
    if (wallServerPromise) {
      return wallServerPromise
    }

    const startPromise = (async (): Promise<string> => {
      const activeToken = await loadOrCreateWallToken()
      if (disposed) {
        throw new Error('Plugin deactivated')
      }
      const panelPath = resolvePanelHtmlPath()

      const srv = http.createServer((req, res) => {
        const reqUrl = req.url || '/'
        const qIdx = reqUrl.indexOf('?')
        const pathname = qIdx >= 0 ? reqUrl.slice(0, qIdx) : reqUrl
        const queryStr = qIdx >= 0 ? reqUrl.slice(qIdx + 1) : ''
        const params = new Map<string, string>()
        try {
          for (const pair of queryStr.split('&')) {
            if (!pair) continue
            const eq = pair.indexOf('=')
            const k = eq >= 0 ? decodeURIComponent(pair.slice(0, eq)) : decodeURIComponent(pair)
            const v = eq >= 0 ? decodeURIComponent(pair.slice(eq + 1)) : ''
            params.set(k, v)
          }
        } catch {
          res.writeHead(400, { 'Content-Type': 'text/plain' })
          res.end('Bad request')
          return
        }
        if (pathname === '/favicon.ico' && req.method === 'GET') {
          res.writeHead(204)
          res.end('')
          return
        }
        const hdrTok = req.headers['x-hq-token']
        const tok = params.get('token') || (Array.isArray(hdrTok) ? hdrTok[0] : hdrTok) || ''
        const saveCorsHeaders: Record<string, string> = {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-HQ-Token'
        }
        if (pathname === '/api/save-video' && req.method === 'OPTIONS') {
          res.writeHead(204, saveCorsHeaders)
          res.end('')
          return
        }
        if (tok !== activeToken) {
          const denyHeaders: Record<string, string> = pathname === '/api/save-video'
            ? { 'Content-Type': 'text/plain', ...saveCorsHeaders }
            : { 'Content-Type': 'text/plain' }
          res.writeHead(403, denyHeaders)
          res.end('Forbidden')
          return
        }

        if (pathname === '/' && req.method === 'GET') {
          void fs.readFile(panelPath, 'utf8')
            .then((html) => {
              res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
              res.end(html)
            })
            .catch(() => {
              res.writeHead(500, { 'Content-Type': 'text/plain' })
              res.end('Failed to load panel.html')
            })
          return
        }

        if (pathname === '/api/snapshot' && req.method === 'GET') {
          void (latestSnapshot ? Promise.resolve(latestSnapshot) : refreshAndBroadcast({ queueIfInflight: false }))
            .then((s) => {
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
              res.end(JSON.stringify(s))
            })
            .catch(() => {
              res.writeHead(500, { 'Content-Type': 'application/json' })
              res.end('{"error":"snapshot_failed"}')
            })
          return
        }

        if (pathname === '/api/refresh' && req.method === 'POST') {
          void refreshAndBroadcast()
            .then((s) => {
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(s))
            })
            .catch(() => {
              res.writeHead(500, { 'Content-Type': 'application/json' })
              res.end('{"error":"refresh_failed"}')
            })
          return
        }

        if (pathname === '/api/layout' && req.method === 'POST') {
          void readJsonBody(req)
            .then(async (body) => {
              const out = await handleSaveLayout(body)
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"error":"bad_layout"}')
            })
          return
        }

        if (pathname === '/api/layout/reset' && req.method === 'POST') {
          void readJsonBody(req)
            .then(async () => {
              const out = await handleResetLayout()
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"error":"reset_failed"}')
            })
          return
        }

        if (pathname === '/api/snooze-needs-you' && req.method === 'POST') {
          void readJsonBody(req)
            .then(async (body) => {
              const out = await handleSnoozeNeedsYou((body || {}) as SnoozeNeedsYouInput)
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"snoozed":false,"error":"bad_request"}')
            })
          return
        }

        if (pathname === '/api/events' && req.method === 'GET') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive'
          })
          sseClients.add(res)
          res.write(`event: meta\ndata: ${JSON.stringify({ bootId: workerBootId })}\n\n`)
          if (latestSnapshot) {
            res.write(`event: snapshot\ndata: ${JSON.stringify(latestSnapshot)}\n\n`)
          }
          req.on('close', () => { sseClients.delete(res) })
          return
        }

        if (pathname === '/api/open-session' && req.method === 'POST') {
          void readJsonBody(req)
            .then(async (body) => {
              const out = await handleOpenSession((body || {}) as OpenSessionInput)
              if (out.opened && os.platform() === 'darwin') {
                await execFileAsync('open', ['-a', 'Orca'], { timeout: 2500 }).catch(() => null)
              }
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"opened":false,"mode":"none","detail":"Bad request"}')
            })
          return
        }

        if (pathname === '/api/inspect-session' && req.method === 'POST') {
          void readJsonBody(req)
            .then(async (body) => {
              const b = (body || {}) as InspectSessionInput
              if (b.host !== undefined && b.host !== null) {
                const h = String(b.host).trim()
                if (h && h !== 'local' && !isValidRexId(h)) {
                  res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
                  res.end('{"ok":false,"reason":"unavailable","reasonText":"Invalid host identifier"}')
                  return
                }
              }
              const out = await handleInspectSession(b)
              const status = !out.ok && out.reasonText === 'Invalid host identifier' ? 400 : 200
              res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"ok":false,"reason":"unavailable","reasonText":"Bad request"}')
            })
          return
        }

        if (pathname === '/api/open-rex-session' && req.method === 'POST') {
          void readJsonBody(req)
            .then(async (body) => {
              const b = (body || {}) as OpenRexSessionInput
              if (b.host !== undefined && b.host !== null) {
                const h = String(b.host).trim()
                if (h && h !== 'local' && !isValidRexId(h)) {
                  res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
                  res.end('{"opened":false,"mode":"none","detail":"Invalid host identifier"}')
                  return
                }
              }
              const out = await handleOpenRexSession(b)
              const isInvalid = !out.opened && out.detail.startsWith('Invalid ')
              res.writeHead(isInvalid ? 400 : 200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"opened":false,"mode":"none","detail":"Bad request"}')
            })
          return
        }

        if (pathname === '/api/launch-rex-terminal' && req.method === 'POST') {
          const srvAddr = srv.address()
          const boundPort = (typeof srvAddr === 'object' && srvAddr ? srvAddr.port : 0) || wallPort
          if (!isTrustedLoopbackMutation(req, activeToken, boundPort)) {
            res.writeHead(403, { 'Content-Type': 'text/plain' })
            res.end('Forbidden')
            return
          }
          void readJsonBody(req)
            .then(async (body) => {
              const b = (body || {}) as LaunchRexTerminalInput
              const out = await handleLaunchRexTerminal(b)
              const isInvalid = !out.launched && out.detail.startsWith('Invalid ')
              res.writeHead(isInvalid ? 400 : 200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"launched":false,"mode":"none","host":"local","sessionId":null,"blockId":null,"detail":"Bad request"}')
            })
          return
        }

        if (pathname === '/api/commander-intent' && req.method === 'POST') {
          const srvAddr = srv.address()
          const boundPort = (typeof srvAddr === 'object' && srvAddr ? srvAddr.port : 0) || wallPort
          if (!isTrustedLoopbackMutation(req, activeToken, boundPort)) {
            res.writeHead(403, { 'Content-Type': 'text/plain' })
            res.end('Forbidden')
            return
          }
          void readJsonBody(req)
            .then(async (body) => {
              const b = (body || {}) as DispatchCommanderIntentInput
              const out = await handleDispatchCommanderIntent(b)
              const isInvalid = !out.dispatched && out.detail.startsWith('Invalid ')
              res.writeHead(isInvalid ? 400 : 200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"dispatched":false,"route":"none","target":"","detail":"Bad request"}')
            })
          return
        }

        if (pathname === '/api/rex-decision' && req.method === 'POST') {
          const srvAddr = srv.address()
          const boundPort = (typeof srvAddr === 'object' && srvAddr ? srvAddr.port : 0) || wallPort
          if (!isTrustedLoopbackMutation(req, activeToken, boundPort)) {
            res.writeHead(403, { 'Content-Type': 'text/plain' })
            res.end('Forbidden')
            return
          }
          void readJsonBody(req)
            .then(async (body) => {
              const b = (body || {}) as SendRexDecisionInput
              const out = await handleSendRexDecision(b)
              const isInvalid = !out.sent && out.detail.startsWith('Invalid')
              res.writeHead(isInvalid ? 400 : 200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"sent":false,"host":"local","blockId":"","detail":"Bad request"}')
            })
          return
        }

        if (pathname === '/api/open-needs-you' && req.method === 'POST') {
          void readJsonBody(req)
            .then(async (body) => {
              const out = await handleOpenNeedsYou((body || {}) as OpenNeedsYouInput)
              if (out.opened && os.platform() === 'darwin') {
                await execFileAsync('open', ['-a', 'Orca'], { timeout: 2500 }).catch(() => null)
              }
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"opened":false,"mode":"none","detail":"Bad request"}')
            })
          return
        }

        if (pathname === '/api/open-tasks-view' && req.method === 'POST') {
          void readJsonBody(req)
            .then(async () => {
              const out = await handleOpenTasksView()
              if (out.opened && os.platform() === 'darwin') {
                await execFileAsync('open', ['-a', 'Orca'], { timeout: 2500 }).catch(() => null)
              }
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end('{"opened":false,"mode":"none","detail":"Bad request"}')
            })
          return
        }

        if (pathname === '/api/save-video' && req.method === 'POST') {
          void readJsonBody(req)
            .then(async (body) => {
              const out = await handleSaveVideo((body || {}) as SaveVideoInput)
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...saveCorsHeaders })
              res.end(JSON.stringify(out))
            })
            .catch(() => {
              res.writeHead(400, { 'Content-Type': 'application/json', ...saveCorsHeaders })
              res.end('{"saved":false,"path":null,"bytes":0,"format":"webm","error":"Bad request"}')
            })
          return
        }

        res.writeHead(404, { 'Content-Type': 'text/plain' })
        res.end('Not found')
      })

      const listenOnPort = (port: number) =>
        new Promise<void>((resolve, reject) => {
          const onErr = (err?: Error & { code?: string }) => {
            srv.removeAllListeners('listening')
            reject(err || new Error('listen failed'))
          }
          const onListening = () => {
            srv.removeAllListeners('error')
            resolve()
          }
          srv.once('error', onErr)
          srv.once('listening', onListening)
          srv.listen(port, '127.0.0.1')
        })

      if (usePersistentWallEndpoint) {
        try {
          await listenOnPort(19769)
        } catch {
          await listenOnPort(0)
        }
      } else {
        await listenOnPort(0)
      }
      if (disposed) {
        try { srv.close() } catch {}
        throw new Error('Plugin deactivated')
      }
      const addr = srv.address()
      wallToken = activeToken
      wallServer = srv
      wallPort = typeof addr === 'object' && addr ? addr.port : 0
      return `http://127.0.0.1:${wallPort}/?wall=1&token=${wallToken}`
    })()

    wallServerPromise = startPromise
    try {
      return await startPromise
    } finally {
      if (wallServerPromise === startPromise) {
        wallServerPromise = null
      }
    }
  }

  orca.panels.handle('hq.openSession', handleOpenSession)
  orca.panels.handle('hq.inspectSession', handleInspectSession)
  orca.panels.handle('hq.openRexSession', handleOpenRexSession)
  orca.panels.handle('hq.launchRexTerminal', handleLaunchRexTerminal)
  orca.panels.handle('hq.dispatchCommanderIntent', handleDispatchCommanderIntent)
  orca.panels.handle('hq.sendRexDecision', handleSendRexDecision)
  orca.panels.handle('hq.openNeedsYou', handleOpenNeedsYou)
  orca.panels.handle('hq.openTasksView', handleOpenTasksView)
  orca.panels.handle('hq.saveVideo', handleSaveVideo)
  orca.panels.handle('hq.getSaveEndpoint', async (): Promise<SaveEndpointOutput> => {
    try {
      await ensureWallServer()
      if (!wallPort || !wallToken) {
        return { url: null, token: null, error: 'Loopback save server unavailable' }
      }
      return {
        url: `http://127.0.0.1:${wallPort}/api/save-video?token=${encodeURIComponent(wallToken)}`,
        token: wallToken
      }
    } catch (err) {
      return {
        url: null,
        token: null,
        error: err instanceof Error ? err.message : 'Failed to start loopback save server'
      }
    }
  })
  orca.panels.handle('hq.openFullscreenWall', async (): Promise<OpenWallOutput> => {
    try {
      const url = await ensureWallServer()
      const opened = await wallOpener(url)
      if (opened) pushLog('system', `LAUNCHED FULLSCREEN COMMAND WALL :: 127.0.0.1:${wallPort}`)
      return { opened, url }
    } catch (err) {
      return { opened: false, url: null, error: err instanceof Error ? err.message : 'Failed to open fullscreen wall' }
    }
  })

  orca.commands.register('cyber-hq-radar.refresh', async () => {
    const snap = await refreshAndBroadcast()
    return `Cyber HQ refreshed: ${snap.summary.onlineHosts} hosts, ${snap.summary.totalBots} bots, ${snap.summary.activeWorkers} active workers`
  })

  orca.events.on('agent.status.changed', (ev) => {
    const label = ev.title || ev.terminalId || 'agent'
    pushLog('status', `AGENT [${ev.state.toUpperCase()}] :: ${label}`)
    scheduleRefresh()
  })

  orca.events.on('workspace.created', (ev) => {
    pushLog('workspace', `SPAWN WORKTREE :: ${ev.branch || ev.path}`)
    scheduleRefresh()
  })

  orca.events.on('workspace.removed', (ev) => {
    pushLog('workspace', `PURGE WORKTREE :: ${ev.path}`)
    scheduleRefresh()
  })

  if (shouldEagerStartWallServer) {
    void ensureWallServer().catch(() => {})
  }

  const sseHeartbeatMs = Math.max(20, options?.sseHeartbeatMs ?? 25_000)
  if (sseHeartbeatTimer) clearInterval(sseHeartbeatTimer)
  sseHeartbeatTimer = setInterval(() => {
    if (disposed || sseClients.size === 0) return
    for (const res of [...sseClients]) {
      if (res.writableEnded || res.destroyed) {
        sseClients.delete(res)
        continue
      }
      try {
        res.write(': ping\n\n')
      } catch {
        sseClients.delete(res)
        try { res.end() } catch {}
      }
    }
  }, sseHeartbeatMs)

  runBackgroundRefresh('startup')
  void readPluginConfig(orca)
    .then((cfg) => {
      if (disposed) return
      if (pollTimer) clearInterval(pollTimer)
      pollTimer = setInterval(() => {
        runBackgroundRefresh('poll')
      }, cfg.pollIntervalSec * 1000)
    })
    .catch((err) => {
      orca.log(`readPluginConfig failed: ${err instanceof Error ? err.message : String(err)}`)
    })
}

export function deactivate(): void {
  if (activeDisposeFn) {
    activeDisposeFn()
    activeDisposeFn = null
  }
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  if (sseHeartbeatTimer) {
    clearInterval(sseHeartbeatTimer)
    sseHeartbeatTimer = null
  }
  for (const res of [...sseClients]) {
    try { res.end() } catch {}
  }
  sseClients.clear()
  wallServerPromise = null
  if (wallServer) {
    try { wallServer.close() } catch {}
    wallServer = null
    wallPort = 0
    wallToken = ''
  }
}
