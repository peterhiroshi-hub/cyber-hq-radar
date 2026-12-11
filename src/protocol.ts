export type HostId = 'local' | string

export type GpuMetrics = {
  name: string
  utilPct: number
  vramUsedMiB: number
  vramTotalMiB: number
  tempC: number
  powerW: number
}

export type HostMetrics = {
  cpuPct: number
  ramPct: number
  ramUsedGb: number
  ramTotalGb: number
  diskPct: number
  diskFreeGb: number
  load1: number
  cores?: number
  osName?: string
  gpu?: GpuMetrics | null
}

export type RexIntegrationMode = 'auto' | 'on' | 'off'
export type RexOscState = 'idle' | 'working' | 'done' | 'blocked' | 'error'
export type RexOscKind = 'permission' | 'question' | 'auth'

export type RexProgramStatusRecord = {
  id?: string | null
  blockId: string
  blockLabel?: string | null
  sessionId: string
  sessionLabel?: string | null
  state: RexOscState
  kind?: RexOscKind | null
  progress?: number | null
  app?: string | null
  title?: string | null
  msg?: string | null
  cwd?: string | null
  updatedAt?: string | null
}

export type RexBlockInfo = {
  blockId: string
  sessionId: string
  sessionLabel?: string | null
  label: string
  cwd?: string | null
  processName?: string | null
  oscState?: RexOscState | null
  oscKind?: RexOscKind | null
  oscProgress?: number | null
  oscTitle?: string | null
  oscMsg?: string | null
  oscApp?: string | null
  restoreTrusted?: boolean | null
  restoreRule?: string | null
  tailLines?: string[]
  rawBytes?: number | null
  tailBytes?: number | null
  matchedWorkerId?: string | null
  matchedWorkerTitle?: string | null
  matchedBranch?: string | null
  matchedBotName?: string | null
  matchedBotId?: string | null
  matchedBotSquad?: string | null
  matchedNeedsYouId?: string | null
  matchedItemNumber?: number | null
  matchedWorkspaceId?: string | null
}

export type HostRexTelemetry = {
  available: boolean
  version?: string | null
  sessionCount: number
  blockCount: number
  latencyMs?: number | null
  restoreTrustedCount: number
  restoreTotalCount: number
  restorePct?: number | null
  oscCounts: {
    working: number
    blocked: number
    done: number
    error: number
  }
  hasGuiClient?: boolean
  sessions?: Array<{ sessionId: string; label?: string | null }>
  blocks?: RexBlockInfo[]
  records?: RexProgramStatusRecord[]
}

export type RsiEvalMetrics = {
  available: boolean
  generatedAt?: string | null
  botCount?: number
  controllability?: number | null
  efficiency?: number | null
  tokenEconomy?: number | null
  composite?: number | null
  hardGateViolations?: number
  depthLe2Pct?: number | null
}

export type RexFleetOverview = {
  mode: RexIntegrationMode
  rexAvailable: boolean
  enabledHosts: number
  totalHosts: number
  totalSessions: number
  totalBlocks: number
  avgLatencyMs: number | null
  maxLatencyMs: number | null
  restoreTrustedCount: number
  restoreTotalCount: number
  restorePct: number | null
  oscCounts: {
    working: number
    blocked: number
    done: number
    error: number
  }
  tokenSavingsPct: number | null
  capturedTrimBytes: number
  estimatedRawBytes: number
  waitAvoidedTurns: number
  capturesCount: number
  failOnlyCapturesCount: number
  hosts: Array<{
    hostId: HostId
    label: string
    available: boolean
    version?: string | null
    sessionCount: number
    blockCount: number
    latencyMs: number | null
    restorePct: number | null
    oscBlocked: number
    oscWorking: number
    oscError: number
  }>
  rsiEval?: RsiEvalMetrics | null
}

export type HostNodeInfo = {
  id: HostId
  label: string
  role: string
  endpoint: string
  online: boolean
  offlineSince?: number | null
  isControlPlane: boolean
  activeWorkers: number
  totalWorkspaces: number
  specs: string
  metrics: HostMetrics | null
  rex?: HostRexTelemetry | null
}

export type BotSquad = string
export type BotRole = 'copilot' | 'leader' | 'product' | 'delivery' | 'qa' | 'release' | 'other'

export type BotNodeInfo = {
  id: string
  name: string
  shortName: string
  squad: BotSquad
  role: BotRole
  botHost: HostId
  primaryHost: HostId
  secondaryHost: HostId | null
  targetHosts?: HostId[]
  activeHosts?: HostId[]
  recentHosts?: HostId[]
  agent: string
  state: 'working' | 'unread' | 'idle' | 'paused'
  chatsCount: number
  workspaceId: string | null
  workspacePath?: string | null
  activeDispatchCount: number
  activeSessionTitle: string | null
  activeToolName: string | null
  lastActivityAt: number | null
  needsYouCount?: number
  needsYouSummary?: string | null
  progressPct?: number | null
  progressSource?: string | null
}

export type NeedsYouItem = {
  id: string
  kind: 'item' | 'permission'
  number: number | null
  bot: string
  botId?: string | null
  host: HostId
  title: string
  question: string | null
  replyCount: number
  chatId: string | null
  chatTitle: string | null
  chatWorkspaceId?: string | null
  workspaceId: string | null
  workspacePath: string | null
  terminalId: string | null
  updatedAt: number | null
  rexSessionId?: string | null
  rexBlockId?: string | null
  rexOscKind?: RexOscKind | null
}

export type WorkerNodeInfo = {
  id: string
  title: string
  host: HostId
  bot: string | null
  parentBotWorkspaceId: string | null
  squad: BotSquad
  agent: string
  state: 'working' | 'permission' | 'succeeded' | 'failed' | 'stopped' | 'idle'
  branch: string | null
  workspaceId: string | null
  workspacePath: string
  sessionId: string | null
  terminalId: string | null
  dispatchId?: string | null
  liveness?: string | null
  sessionTitle: string | null
  activeToolName: string | null
  lastActivityAt: number | null
  progressPct?: number | null
  progressSource?: string | null
  stalled?: boolean
  rexBlockId?: string | null
  rexSessionId?: string | null
  rexOscState?: RexOscState | null
}

export type HqSquadNamedColor =
  | 'cyan'
  | 'sky'
  | 'cobalt'
  | 'indigo'
  | 'violet'
  | 'magenta'
  | 'rose'
  | 'crimson'
  | 'orange'
  | 'amber'
  | 'lime'
  | 'emerald'

export type HqSquadColor = HqSquadNamedColor | 'slate' | `#${string}`

export type HqLayoutPatchInput = {
  kind: 'patchSquad'
  squadId: string
  color?: HqSquadColor | string
  name?: string
  collapsed?: boolean
}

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

export type HqOpsFeedEntry = {
  id: string
  ts: number
  severity: 'info' | 'ok' | 'warn' | 'crit'
  category: 'job' | 'bot' | 'needs_you' | 'host' | 'system'
  message: string
  host?: HostId | null
  bot?: string | null
  workerId?: string | null
  workspaceId?: string | null
  dispatchId?: string | null
}

export type HqEventEntry = {
  ts: number
  kind: 'dispatch' | 'status' | 'workspace' | 'system'
  message: string
}

export type HqSnapshot = {
  generatedAt: number
  controlHostId: HostId
  controlHostLabel: string
  hosts: HostNodeInfo[]
  bots: BotNodeInfo[]
  workers: WorkerNodeInfo[]
  needsYou?: NeedsYouItem[]
  events: HqEventEntry[]
  opsFeed?: HqOpsFeedEntry[]
  layout?: HqLayoutConfig
  rex?: RexFleetOverview | null
  summary: {
    totalBots: number
    workingBots: number
    onlineHosts: number
    activeWorkers: number
    recentWorkers: number
    needsYouCount?: number
  }
}

export type OpenNeedsYouInput = {
  host?: HostId | null
  botName?: string | null
  botId?: string | null
  workspaceId?: string | null
  workspacePath?: string | null
  chatId?: string | null
  chatTitle?: string | null
  chatWorkspaceId?: string | null
  terminalId?: string | null
  itemNumber?: number | null
  kind?: 'item' | 'permission'
}

export type OpenNeedsYouOutput = {
  opened: boolean
  mode: 'focused' | 'opened' | 'tasks' | 'activated' | 'fallback' | 'inspector' | 'none'
  detail: string
  reason?: string
}

export type OpenSessionInput = {
  workspaceId?: string | null
  host?: HostId | null
  terminalId?: string | null
  sessionId?: string | null
  workspacePath?: string | null
  botName?: string | null
  botId?: string | null
  title?: string | null
  fallbackWorkspaceId?: string | null
}

export type OpenSessionOutput = {
  opened: boolean
  mode: 'focused' | 'opened' | 'activated' | 'fallback' | 'none'
  detail: string
  reason?: 'archived_worktree' | 'not_paired_locally' | 'bot_chat_unavailable' | 'none'
}

export type BotChatPreview = {
  id: string
  title: string
  lastActivityAt: number | null
  lastAsked: string | null
  lastSaid: string | null
  home?: boolean
}

export type WorkerShowDetail = {
  dispatchId: string | null
  taskId: string | null
  runId: string | null
  state: string | null
  stage: string | null
  liveness: string | null
  terminal: string | null
  terminalState: string | null
  workspace: string | null
  waitingOnHuman: string | null
  coordinatedFrom: string | null
}

export type NeedsYouInspectOption = {
  label: string
  detail?: string | null
  recommended?: boolean
}

export type NeedsYouInspectDetail = {
  id: string
  kind: 'item' | 'permission'
  number: number | null
  bot: string
  botId?: string | null
  host: HostId
  title: string
  question: string | null
  doneMeans?: string | null
  chatId: string | null
  chatTitle: string | null
  replyCount: number
  options?: NeedsYouInspectOption[]
  updatedAt: number | null
}

export type InspectSessionInput = {
  kind?: 'worker' | 'bot'
  host?: HostId | null
  dispatchId?: string | null
  workspaceId?: string | null
  workspacePath?: string | null
  terminalId?: string | null
  botName?: string | null
  title?: string | null
  state?: string | null
  agent?: string | null
  branch?: string | null
  sessionTitle?: string | null
  chatId?: string | null
  chatTitle?: string | null
  itemNumber?: number | null
  rexBlockId?: string | null
  rexSessionId?: string | null
}

export type InspectSessionOutput = {
  ok: boolean
  kind: 'worker' | 'bot'
  host: HostId
  title: string
  state: string | null
  agent: string | null
  botName: string | null
  branch: string | null
  workspaceId: string | null
  workspacePath: string | null
  dispatchId: string | null
  reason: 'archived_worktree' | 'not_paired_locally' | 'bot_chat_unavailable' | 'live_remote' | 'unavailable'
  reasonText: string
  pairedLocally: boolean
  worktreeExists: boolean | null
  workerShow: WorkerShowDetail | null
  terminalTail: string[]
  terminalStatus: string | null
  botChats: BotChatPreview[]
  needsYouItems?: NeedsYouInspectDetail[]
  cliHint: string | null
  progressPct?: number | null
  progressSource?: string | null
  rexBlockId?: string | null
  rexSessionId?: string | null
  rexHost?: HostId | null
  rexOscStatus?: RexProgramStatusRecord | null
  captureSource?: 'rex' | 'orca' | null
  openInRexSupported?: boolean
}

export type OpenRexSessionInput = {
  host?: HostId | null
  sessionId?: string | null
  blockId?: string | null
}

export type OpenRexSessionOutput = {
  opened: boolean
  mode: 'client_action' | 'app_launch' | 'none'
  detail: string
}

export type LaunchRexTerminalInput = {
  host?: HostId | null
  cwd?: string | null
  sessionLabel?: string | null
  attachGui?: boolean
}

export type LaunchRexTerminalOutput = {
  launched: boolean
  mode: 'gui_attached' | 'session_created' | 'app_launch' | 'none'
  host: HostId
  sessionId: string | null
  blockId: string | null
  detail: string
}

export type HostProbePreset = 'health-probe' | 'gpu-vram' | 'disk-df' | 'git-status'

export type DispatchCommanderIntentInput = {
  targetType: 'auto' | 'bot' | 'host'
  botName?: string | null
  host?: HostId | null
  intent: string
  probePreset?: HostProbePreset | null
}

export type DispatchCommanderIntentOutput = {
  dispatched: boolean
  route: 'orca_bot' | 'rex_probe' | 'none'
  target: string
  messageId?: string | null
  sessionId?: string | null
  blockId?: string | null
  detail: string
}

export type SendRexDecisionInput = {
  host?: HostId | null
  blockId: string
  decision: 'approve' | 'deny' | 'custom'
  text?: string | null
}

export type SendRexDecisionOutput = {
  sent: boolean
  host: HostId
  blockId: string
  detail: string
}

export type SaveVideoInput = {
  base64: string
  mimeType?: string
  filename?: string
  reveal?: boolean
  uploadId?: string
  chunkIndex?: number
  totalChunks?: number
}

export type SaveVideoOutput = {
  saved: boolean
  path: string | null
  bytes: number
  format: 'mp4' | 'webm'
  chunkAccepted?: boolean
  error?: string
}

export type OpenWallOutput = {
  opened: boolean
  url: string | null
  error?: string
}

export type SaveEndpointOutput = {
  url: string | null
  token: string | null
  error?: string
}

export type SnoozeNeedsYouInput = {
  id: string
  durationMs?: number
}

export type SnoozeNeedsYouOutput = {
  snoozed: boolean
  id: string
  until: number
  snapshot?: HqSnapshot
}

declare module 'orca' {
  interface PluginRequests {
    'hq.getSnapshot': { output: HqSnapshot }
    'hq.refresh': { output: HqSnapshot }
    'hq.saveLayout': { input: HqLayoutConfig | HqLayoutPatchInput | Record<string, unknown>; output: HqSnapshot }
    'hq.resetLayout': { output: HqSnapshot }
    'hq.snoozeNeedsYou': { input: SnoozeNeedsYouInput; output: SnoozeNeedsYouOutput }
    'hq.openWorkspace': { input: { workspaceId: string }; output: { opened: boolean } }
    'hq.openSession': { input: OpenSessionInput; output: OpenSessionOutput }
    'hq.inspectSession': { input: InspectSessionInput; output: InspectSessionOutput }
    'hq.openRexSession': { input: OpenRexSessionInput; output: OpenRexSessionOutput }
    'hq.launchRexTerminal': { input: LaunchRexTerminalInput; output: LaunchRexTerminalOutput }
    'hq.dispatchCommanderIntent': { input: DispatchCommanderIntentInput; output: DispatchCommanderIntentOutput }
    'hq.sendRexDecision': { input: SendRexDecisionInput; output: SendRexDecisionOutput }
    'hq.openNeedsYou': { input: OpenNeedsYouInput; output: OpenNeedsYouOutput }
    'hq.openTasksView': { output: OpenNeedsYouOutput }
    'hq.saveVideo': { input: SaveVideoInput; output: SaveVideoOutput }
    'hq.getSaveEndpoint': { output: SaveEndpointOutput }
    'hq.openFullscreenWall': { output: OpenWallOutput }
  }
  interface PluginPanelEvents {
    'hq.snapshot': HqSnapshot
  }
}
