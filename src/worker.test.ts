import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { HqLayoutConfig, WorkerNodeInfo } from './protocol'
import type { CliRunner, HubRelayClient, MetricsRunner, RelayCliRunner, VideoSaver, WallOpener } from './worker'
import * as main from './worker'

const noopHubRelay: HubRelayClient = {
  async fetchSnapshot() { return null },
  async activateWorktree() { return false }
}

test('collects multi-host bots, workers, and performance metrics, jumps sessions, exports video, and opens fullscreen wall', async () => {
  const host = mockHost({
    results: {
      'settings.get': { settings: {} },
      'workspace.list': {
        workspaces: [
          {
            id: 'ws-local',
            kind: 'worktree',
            name: 'main',
            project: 'cyber-hq-radar',
            projectId: 'p1',
            path: '/Users/dev/workspaces/cyber-hq-radar',
            branch: 'main',
            hostId: 'local',
            status: { state: 'active', unread: false, terminalCount: 1, lastActivityAt: 100 }
          }
        ],
        truncated: false
      },
      'workspace.open': { opened: true },
      'agents.list': {
        agents: [{ terminalId: 'term_live_1', title: 'Alpha Task', agent: 'antigravity', state: 'working', stateStartedAt: 100 }]
      },
      'terminal.focus': { focused: true }
    }
  })

  const mockCli: CliRunner = async (args) => {
    const key = args.slice(0, 3).join(' ')
    if (key === 'bot list --json') {
      return {
        bots: [
          { id: 'b1', name: 'Orion Copilot', agent: 'antigravity', chats: { count: 1 } },
          { id: 'b2', name: 'Alpha Delivery', agent: 'codex', chats: { count: 14 } },
          { id: 'b3', name: 'Alpha QA', agent: 'opencode', chats: { count: 22 } }
        ]
      }
    }
    if (key === 'environment list --json') {
      return {
        environments: [
          { id: 'e1', name: 'gpu-box', endpoints: [{ endpoint: 'ws://100.64.0.10:6768' }] },
          { id: 'e2', name: 'qa-box', endpoints: [{ endpoint: 'ws://100.64.0.20:6768' }] }
        ]
      }
    }
    if (key === 'worktree ps --since') {
      return {
        worktrees: [
          {
            worktreeId: 'folder:copilot',
            repo: 'Bots',
            bot: 'Orion Copilot',
            botHome: true,
            status: 'working',
            lastActivityAt: 200
          }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list' && args[3] === 'gpu-box') {
      return {
        workers: [
          {
            dispatchId: 'ctx_1',
            state: 'working',
            liveness: 'live',
            agent: 'antigravity/gemini-4-neon',
            workspace: 'repo1::/home/worker/orca/workspaces/alpha/feat-x'
          }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list' && args[3] === 'qa-box') {
      return {
        workers: [
          {
            dispatchId: 'ctx_2',
            state: 'succeeded',
            liveness: 'exited',
            agent: 'codex',
            workspace: 'repo2::/home/worker/orca/workspaces/alpha/qa-y'
          }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'work' && args[2] === 'list') {
      const botName = args[4]
      if (botName === 'Alpha Delivery') {
        return { items: [{ dispatchId: 'ctx_1', server: 'gpu-box', title: 'GPU feature build', startedAt: Date.now() }] }
      }
      if (botName === 'Alpha QA') {
        return { items: [{ dispatchId: 'ctx_2', server: 'qa-box', title: 'QA audit pass', startedAt: Date.now() }] }
      }
      return { items: [] }
    }
    if (args[0] === 'worktree' && args[1] === 'activate') {
      return { activated: true }
    }
    return null
  }

  const mockMetrics: MetricsRunner = async (hostId) => {
    if (hostId === 'gpu-box') {
      return {
        cpuPct: 42,
        ramPct: 35,
        ramUsedGb: 11.0,
        ramTotalGb: 32.0,
        diskPct: 55,
        diskFreeGb: 240.0,
        load1: 3.2,
        cores: 16,
        osName: 'Linux',
        gpu: { name: 'RTX 4070', utilPct: 18, vramUsedMiB: 512, vramTotalMiB: 12282, tempC: 41, powerW: 22.5 }
      }
    }
    return {
      cpuPct: 15,
      ramPct: 50,
      ramUsedGb: 8.0,
      ramTotalGb: 16.0,
      diskPct: 60,
      diskFreeGb: 120.0,
      load1: 1.1,
      cores: 10,
      osName: hostId === 'local' ? 'macOS' : 'Linux',
      gpu: null
    }
  }

  const mockVideoSaver: VideoSaver = async (input) => ({
    saved: true,
    path: `/Users/dev/Downloads/${input.filename || 'cyber-hq.mp4'}`,
    bytes: 4096,
    format: (input.mimeType || '').includes('mp4') ? 'mp4' : 'webm'
  })

  let openedWallUrl = ''
  const mockWallOpener: WallOpener = async (url) => {
    openedWallUrl = url
    return true
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, mockVideoSaver, mockWallOpener, undefined, noopHubRelay),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  assert.equal(snap.controlHostId, 'local')
  assert.equal(snap.summary.totalBots, 3)
  assert.equal(snap.summary.onlineHosts, 3)
  assert.equal(snap.summary.activeWorkers, 1)
  assert.equal(snap.hosts.find((h) => h.id === 'gpu-box')?.metrics?.gpu?.name, 'RTX 4070')
  assert.equal(snap.hosts.find((h) => h.id === 'local')?.metrics?.cpuPct, 15)

  const deliveryBot = snap.bots.find((b) => b.name === 'Alpha Delivery')
  const qaBot = snap.bots.find((b) => b.name === 'Alpha QA')
  assert.equal(deliveryBot?.squad, 'alpha')
  assert.equal(deliveryBot?.primaryHost, 'gpu-box')
  assert.equal(deliveryBot?.activeDispatchCount, 1)
  assert.equal(deliveryBot?.state, 'working')
  assert.equal(qaBot?.primaryHost, 'qa-box')
  assert.equal(snap.workers.find((w) => w.id === 'ctx_1')?.bot, 'Alpha Delivery')
  assert.equal(snap.workers.find((w) => w.id === 'ctx_2')?.bot, 'Alpha QA')

  await worker.emit('agent.status.changed', {
    workspaceId: 'ws-local',
    paneKey: 'p1',
    terminalId: 't1',
    title: 'Cyber Worker',
    state: 'working',
    receivedAt: 300
  })

  const refreshed = await worker.request('hq.refresh')
  assert.ok(refreshed.events.some((e) => e.message.includes('Cyber Worker')))
  assert.equal((await worker.request('hq.openWorkspace', { workspaceId: 'ws-local' })).opened, true)

  const localJump = await worker.request('hq.openSession', { workspaceId: 'ws-local', host: 'local' })
  assert.equal(localJump.opened, true)
  assert.equal(localJump.mode, 'focused')

  const remoteJump = await worker.request('hq.openSession', {
    workspaceId: 'repo1::/home/worker/orca/workspaces/alpha/feat-x',
    host: 'gpu-box'
  })
  assert.equal(remoteJump.opened, true)
  assert.equal(remoteJump.mode, 'activated')

  const savedVid = await worker.request('hq.saveVideo', {
    base64: 'AAAA',
    mimeType: 'video/mp4',
    filename: 'cyber-hq-demo.mp4',
    reveal: false
  })
  assert.equal(savedVid.saved, true)
  assert.equal(savedVid.format, 'mp4')

  // Verify chunked upload reassembly for large 1080p video exports
  const c0 = await worker.request('hq.saveVideo', {
    uploadId: 'u1',
    chunkIndex: 0,
    totalChunks: 3,
    base64: 'AA',
    mimeType: 'video/webm',
    filename: 'cyber-hq-chunked.webm',
    reveal: false
  })
  assert.equal(c0.chunkAccepted, true)
  assert.equal(c0.saved, false)
  const c1 = await worker.request('hq.saveVideo', {
    uploadId: 'u1',
    chunkIndex: 1,
    totalChunks: 3,
    base64: 'BB',
    mimeType: 'video/webm',
    filename: 'cyber-hq-chunked.webm',
    reveal: false
  })
  assert.equal(c1.chunkAccepted, true)
  const c2 = await worker.request('hq.saveVideo', {
    uploadId: 'u1',
    chunkIndex: 2,
    totalChunks: 3,
    base64: 'CC',
    mimeType: 'video/webm',
    filename: 'cyber-hq-chunked.webm',
    reveal: false
  })
  assert.equal(c2.saved, true)
  assert.equal(c2.format, 'webm')

  // Verify stripBase64DataUrl correctly strips data URLs containing ;codecs=...;base64,
  const sampleBytes = Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex')
  const codecDataUrl = `data:video/mp4;codecs=avc1.640028;base64,${sampleBytes.toString('base64')}`
  const stripped = main.stripBase64DataUrl(codecDataUrl)
  assert.equal(Buffer.from(stripped, 'base64').length, sampleBytes.length)

  const wall = await worker.request('hq.openFullscreenWall')
  assert.equal(wall.opened, true)
  assert.ok(wall.url && wall.url.startsWith('http://127.0.0.1:'))
  assert.equal(openedWallUrl, wall.url)
  assert.equal(worker.refusals.length, 0)

  await worker.deactivate()
})

test('remote console mode monitors a paired control host and hides local laptop when showLocalHost is false', async () => {
  const host = mockHost({
    results: {
      'settings.get': {
        settings: {
          controlEnvironment: 'ctrl-mac',
          sshTargets: 'ctrl-mac=user@100.64.0.1,gpu-box=user@100.64.0.2',
          showLocalHost: false
        }
      },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const seenSshTargets: Record<string, string | null | undefined> = {}
  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'e0', name: 'ctrl-mac', endpoints: [{ endpoint: 'ws://100.64.0.1:6768' }] },
          { id: 'e1', name: 'gpu-box', endpoints: [{ endpoint: 'ws://100.64.0.2:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list' && args[3] === 'ctrl-mac') {
      return {
        bots: [{ id: 'b1', name: 'Core Copilot', agent: 'antigravity', chats: { count: 3 } }]
      }
    }
    return null
  }

  const mockMetrics: MetricsRunner = async (hostId, sshTarget) => {
    seenSshTargets[hostId] = sshTarget
    return {
      cpuPct: 22,
      ramPct: 45,
      ramUsedGb: 7.2,
      ramTotalGb: 16.0,
      diskPct: 50,
      diskFreeGb: 200.0,
      load1: 1.5,
      cores: 10,
      osName: hostId === 'ctrl-mac' ? 'macOS' : 'Linux',
      gpu: null
    }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, undefined, undefined, noopHubRelay),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  assert.equal(snap.controlHostId, 'ctrl-mac')
  assert.equal(snap.controlHostLabel, 'CTRL-MAC')
  assert.equal(snap.hosts.some((h) => h.id === 'local'), false)
  assert.equal(snap.hosts.length, 2)
  assert.equal(seenSshTargets['ctrl-mac'], 'user@100.64.0.1')
  assert.equal(seenSshTargets['gpu-box'], 'user@100.64.0.2')
  assert.equal(snap.summary.totalBots, 1)

  await worker.deactivate()
})

test('discovers downstream servers via hub SSH relay, attributes multi-host bot ownership accurately, and relays session activation', async () => {
  const host = mockHost({
    results: {
      'settings.get': {
        settings: {
          sshTargets: 'HUB-MAC=hubuser@100.64.0.1'
        }
      },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.64.0.1:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list') {
      if (args.includes('hub-mac')) {
        return {
          bots: [
            { id: 'b-del', name: 'Alpha Delivery', agent: 'antigravity', chats: { count: 8 } },
            { id: 'b-qa', name: 'Alpha QA', agent: 'codex', chats: { count: 5 } }
          ]
        }
      }
      return {
        bots: [
          { id: 'b-local', name: 'Laptop Bot', agent: 'opencode', chats: { count: 2 } },
          { id: 'b-del', name: 'Alpha Delivery', agent: 'antigravity', chats: { count: 8 } },
          { id: 'b-qa', name: 'Alpha QA', agent: 'codex', chats: { count: 5 } }
        ]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && !args.includes('--environment')) {
      return {
        worktrees: [
          {
            worktreeId: 'folder:laptop-bot',
            repo: 'Bots',
            bot: 'Laptop Bot',
            botHome: true,
            status: 'idle',
            lastActivityAt: 100
          }
        ]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && args.includes('hub-mac')) {
      return {
        worktrees: [
          {
            worktreeId: 'folder:alpha-del',
            repo: 'Bots',
            bot: 'Alpha Delivery',
            botHome: true,
            status: 'working',
            lastActivityAt: 300
          },
          {
            worktreeId: 'folder:alpha-qa',
            repo: 'Bots',
            bot: 'Alpha QA',
            botHome: true,
            status: 'idle',
            lastActivityAt: 200
          }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list') {
      return { workers: [] }
    }
    return null
  }

  const relayedCalls: string[] = []
  const mockRelayCli: RelayCliRunner = async (hubSsh, args) => {
    relayedCalls.push(`${hubSsh}:${args.join(' ')}`)
    if (hubSsh !== 'hubuser@100.64.0.1') return null
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-gpu', name: 'gpu-box', endpoints: [{ endpoint: 'ws://100.64.0.10:6768' }] },
          { id: 'env-qa', name: 'qa-box', endpoints: [{ endpoint: 'ws://100.64.0.20:6768' }] }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list' && args.includes('gpu-box')) {
      return {
        workers: [
          {
            dispatchId: 'ctx_relayed_1',
            state: 'working',
            liveness: 'live',
            agent: 'antigravity/gemini-4-neon',
            workspace: 'repo1::/home/worker/orca/workspaces/alpha/feat-relay'
          }
        ]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && args.includes('gpu-box')) {
      return {
        worktrees: [
          {
            worktreeId: 'repo1::/home/worker/orca/workspaces/alpha/feat-relay',
            repo: 'alpha',
            displayName: 'feat-relay',
            path: '/home/worker/orca/workspaces/alpha/feat-relay',
            status: 'working',
            crossStoreParent: { parent: { workspaceKey: 'folder:alpha-del' } },
            lastActivityAt: 400
          }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'work' && args[2] === 'list') {
      const botName = args[4]
      if (botName === 'Alpha Delivery') {
        return { items: [{ dispatchId: 'ctx_1', server: 'gpu-box', title: 'GPU feature build', startedAt: Date.now() }] }
      }
      if (botName === 'Alpha QA') {
        return { items: [{ dispatchId: 'ctx_2', server: 'qa-box', title: 'QA audit pass', startedAt: Date.now() }] }
      }
      return { items: [] }
    }
    if (args[0] === 'worktree' && args[1] === 'activate') {
      return { activated: true }
    }
    return { workers: [], worktrees: [] }
  }

  const seenHubRelays: Record<string, string | null | undefined> = {}
  const mockMetrics: MetricsRunner = async (hostId, _sshTarget, hubSshTarget) => {
    seenHubRelays[hostId] = hubSshTarget
    return {
      cpuPct: 30,
      ramPct: 40,
      ramUsedGb: 12,
      ramTotalGb: 32,
      diskPct: 45,
      diskFreeGb: 200,
      load1: 1.4,
      cores: 16,
      osName: hostId === 'local' || hostId === 'hub-mac' ? 'macOS' : 'Linux',
      gpu:
        hostId === 'gpu-box'
          ? { name: 'RTX 4070', utilPct: 25, vramUsedMiB: 1024, vramTotalMiB: 12282, tempC: 45, powerW: 35 }
          : null
    }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, undefined, mockRelayCli, noopHubRelay),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  // All 4 hosts visible: local laptop + hub-mac + relayed gpu-box & qa-box
  assert.equal(snap.hosts.length, 4)
  assert.ok(snap.hosts.some((h) => h.id === 'gpu-box' && h.metrics?.gpu?.name === 'RTX 4070'))
  assert.ok(snap.hosts.some((h) => h.id === 'qa-box'))
  assert.equal(snap.hosts.find((h) => h.id === 'hub-mac')?.isControlPlane, true)
  assert.equal(seenHubRelays['gpu-box'], 'hubuser@100.64.0.1')
  assert.equal(seenHubRelays['qa-box'], 'hubuser@100.64.0.1')

  // True multi-host Bot ownership
  const laptopBot = snap.bots.find((b) => b.name === 'Laptop Bot')
  const delBot = snap.bots.find((b) => b.name === 'Alpha Delivery')
  const qaBot = snap.bots.find((b) => b.name === 'Alpha QA')
  assert.equal(laptopBot?.botHost, 'local')
  assert.equal(delBot?.botHost, 'hub-mac')
  assert.equal(delBot?.primaryHost, 'gpu-box')
  assert.equal(qaBot?.botHost, 'hub-mac')
  // Alpha QA has zero real dispatches or workers on qa-box -> must stay on its own host (no name guessing)
  assert.equal(qaBot?.primaryHost, 'hub-mac')

  // Relayed worker resolved to Alpha Delivery via crossStoreParent on hub-mac
  const relayedWorker = snap.workers.find((w) => w.id === 'ctx_relayed_1')
  assert.equal(relayedWorker?.bot, 'Alpha Delivery')
  assert.equal(relayedWorker?.host, 'gpu-box')

  // Clicking relayed downstream worker relays worktree activate through hub-mac
  const jump = await worker.request('hq.openSession', {
    workspaceId: 'repo1::/home/worker/orca/workspaces/alpha/feat-relay',
    host: 'gpu-box'
  })
  assert.equal(jump.opened, true)
  assert.equal(jump.mode, 'activated')
  assert.ok(relayedCalls.some((c) => c.includes('worktree activate') && c.includes('gpu-box')))

  await worker.deactivate()
})

test('supports zero-SSH HTTP hub relay for hub metrics, downstream GPU/QA discovery, and worktree activation', async () => {
  const host = mockHost({
    results: {
      'settings.get': {
        settings: {
          hubRelays: 'HUB-MAC=http://100.64.0.1:19768#secret-token-xyz'
        }
      },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.64.0.1:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list') {
      return {
        bots: [
          { id: 'b-hub', name: 'Alpha Delivery', agent: 'antigravity', chats: { count: 4 } }
        ]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && args.includes('hub-mac')) {
      return {
        worktrees: [
          { worktreeId: 'folder:alpha-del', repo: 'Bots', bot: 'Alpha Delivery', botHome: true, status: 'idle', lastActivityAt: 200 }
        ]
      }
    }
    return { workers: [], worktrees: [] }
  }

  let sshCalledForRemote = false
  const mockMetrics: MetricsRunner = async (hostId) => {
    if (hostId !== 'local') {
      sshCalledForRemote = true
      return null
    }
    return { cpuPct: 12, ramPct: 40, ramUsedGb: 25, ramTotalGb: 64, diskPct: 50, diskFreeGb: 200, load1: 1.2, cores: 16, osName: 'macOS', gpu: null }
  }

  let activatedArgs: { host: string; selector: string } | null = null
  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot(target) {
      assert.equal(target.baseUrl, 'http://100.64.0.1:19768')
      assert.equal(target.token, 'secret-token-xyz')
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: { cpuPct: 27, ramPct: 62, ramUsedGb: 9.9, ramTotalGb: 16, diskPct: 78, diskFreeGb: 40, load1: 2.3, cores: 10, osName: 'macOS', gpu: null }
        },
        children: [
          {
            env: { id: 'c1', name: 'gpu-box', endpoints: [{ endpoint: 'ws://100.64.0.10:6768' }] },
            envName: 'gpu-box',
            ok: true,
            workers: [
              { dispatchId: 'ctx_http_1', state: 'working', liveness: 'live', agent: 'antigravity/gemini-4-neon', workspace: 'r1::/work/alpha/gpu-task' }
            ],
            remotePs: [
              { worktreeId: 'r1::/work/alpha/gpu-task', repo: 'alpha', displayName: 'gpu-task', path: '/work/alpha/gpu-task', status: 'working', crossStoreParent: { parent: { workspaceKey: 'folder:alpha-del' } }, lastActivityAt: 500 }
            ],
            metrics: {
              cpuPct: 44, ramPct: 38, ramUsedGb: 12, ramTotalGb: 31, diskPct: 33, diskFreeGb: 88, load1: 3.1, cores: 20, osName: 'Linux',
              gpu: { name: 'RTX 4070', utilPct: 55, vramUsedMiB: 3200, vramTotalMiB: 12282, tempC: 54, powerW: 95 }
            }
          },
          {
            env: { id: 'c2', name: 'qa-box', endpoints: [{ endpoint: 'ws://100.64.0.20:6768' }] },
            envName: 'qa-box',
            ok: true,
            workers: [],
            remotePs: [],
            metrics: { cpuPct: 14, ramPct: 31, ramUsedGb: 4.3, ramTotalGb: 14, diskPct: 25, diskFreeGb: 48, load1: 0.7, cores: 16, osName: 'Linux', gpu: null }
          }
        ]
      }
    },
    async activateWorktree(_target, h, selector) {
      activatedArgs = { host: h, selector }
      return true
    }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, undefined, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  assert.equal(sshCalledForRemote, false)
  assert.equal(snap.hosts.length, 4)
  assert.equal(snap.hosts.find((h) => h.id === 'hub-mac')?.metrics?.cpuPct, 27)
  assert.equal(snap.hosts.find((h) => h.id === 'gpu-box')?.metrics?.gpu?.name, 'RTX 4070')
  assert.equal(snap.hosts.find((h) => h.id === 'qa-box')?.metrics?.cpuPct, 14)
  assert.equal(snap.workers.find((w) => w.id === 'ctx_http_1')?.bot, 'Alpha Delivery')

  const jump = await worker.request('hq.openSession', {
    workspaceId: 'r1::/work/alpha/gpu-task',
    host: 'gpu-box'
  })
  assert.equal(jump.opened, true)
  assert.equal(jump.mode, 'activated')
  assert.deepEqual(activatedArgs, { host: 'gpu-box', selector: 'id:r1::/work/alpha/gpu-task' })

  await worker.deactivate()
})

test('auto-discovers Tailscale hub relay with zero config and accurately attributes hub-hosted bots and multi-hop children', async () => {
  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list' && !args.includes('--environment')) {
      return {
        bots: [
          { id: 'b-local', name: 'Laptop Bot', agent: 'opencode', chats: { count: 1 } },
          { id: 'b-cop', name: 'Orion Copilot', agent: 'antigravity', chats: { count: 5 } },
          { id: 'b-del', name: 'Alpha Delivery', agent: 'antigravity', chats: { count: 3 } }
        ]
      }
    }
    return { workers: [], worktrees: [] }
  }

  const mockMetrics: MetricsRunner = async (hostId) => {
    if (hostId !== 'local') return null
    return { cpuPct: 10, ramPct: 45, ramUsedGb: 28, ramTotalGb: 64, diskPct: 50, diskFreeGb: 200, load1: 1.0, cores: 16, osName: 'macOS', gpu: null }
  }

  let probedUrl = ''
  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot(target) {
      probedUrl = target.baseUrl
      assert.equal(target.token, '')
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: { cpuPct: 21, ramPct: 55, ramUsedGb: 8.8, ramTotalGb: 16, diskPct: 80, diskFreeGb: 40, load1: 1.5, cores: 10, osName: 'macOS', gpu: null },
          bots: [
            { id: 'b-cop', name: 'Orion Copilot', agent: 'antigravity' },
            { id: 'b-del', name: 'Alpha Delivery', agent: 'antigravity' }
          ],
          worktrees: [
            { worktreeId: 'folder:cop', repo: 'Bots', bot: 'Orion Copilot', botHome: true, status: 'working', lastActivityAt: 900 },
            { worktreeId: 'r1::/work/alpha/task-1', hostId: 'runtime:c1', repo: 'alpha', bot: 'Alpha Delivery', displayName: 'task-1', path: '/work/alpha/task-1', status: 'working', lastActivityAt: 950 }
          ]
        },
        children: [
          {
            env: { id: 'c1', name: 'gpu-box', endpoints: [{ endpoint: 'ws://100.80.2.3:6768' }] },
            envName: 'gpu-box',
            ok: true,
            workers: [
              { dispatchId: 'ctx_auto_1', state: 'working', liveness: 'live', agent: 'antigravity', workspace: 'r1::/work/alpha/task-1' }
            ],
            remotePs: [],
            metrics: { cpuPct: 15, ramPct: 30, ramUsedGb: 10, ramTotalGb: 32, diskPct: 40, diskFreeGb: 100, load1: 1.2, cores: 20, osName: 'Linux', gpu: { name: 'RTX 4070', utilPct: 10, vramUsedMiB: 200, vramTotalMiB: 12282, tempC: 40, powerW: 20 } }
          },
          {
            env: { id: 'c2', name: 'tier3-rack', endpoints: [{ endpoint: 'ws://100.80.3.4:6768' }] },
            envName: 'tier3-rack',
            viaChain: 'edge-hub',
            ok: true,
            workers: [],
            remotePs: [],
            metrics: { cpuPct: 8, ramPct: 22, ramUsedGb: 14, ramTotalGb: 64, diskPct: 20, diskFreeGb: 400, load1: 0.5, cores: 32, osName: 'Linux', gpu: null }
          }
        ]
      }
    },
    async activateWorktree() { return true }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, undefined, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  assert.equal(probedUrl, 'http://100.80.1.2:19768')
  assert.equal(snap.hosts.length, 4)
  assert.equal(snap.bots.find((b) => b.name === 'Laptop Bot')?.botHost, 'local')
  assert.equal(snap.bots.find((b) => b.name === 'Orion Copilot')?.botHost, 'hub-mac')
  assert.equal(snap.bots.find((b) => b.name === 'Orion Copilot')?.primaryHost, 'hub-mac')
  assert.equal(snap.bots.find((b) => b.name === 'Alpha Delivery')?.botHost, 'hub-mac')
  assert.equal(snap.bots.find((b) => b.name === 'Alpha Delivery')?.primaryHost, 'gpu-box')
  assert.equal(snap.workers.find((w) => w.id === 'ctx_auto_1')?.bot, 'Alpha Delivery')
  assert.ok(snap.hosts.find((h) => h.id === 'tier3-rack')?.role.includes('HUB-MAC → EDGE-HUB'))

  await worker.deactivate()
})

test('routes strictly by real dispatch traffic with zero name guessing (no fake QA/GPU lines, no unowned worker guessing)', async () => {
  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list' && !args.includes('--environment')) {
      return {
        bots: [
          { id: 'b-mqa', name: 'Studio QA', agent: 'opencode', chats: { count: 2 } },
          { id: 'b-alex', name: 'Alex Local Bot', agent: 'antigravity', chats: { count: 1 } },
          { id: 'b-adel', name: 'Alpha Delivery', agent: 'antigravity', chats: { count: 4 } },
          { id: 'b-aqa', name: 'Alpha QA', agent: 'antigravity', chats: { count: 3 } }
        ]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && !args.includes('--environment')) {
      return {
        worktrees: [
          { worktreeId: 'folder:mqa', repo: 'Bots', bot: 'Studio QA', botHome: true, status: 'idle', lastActivityAt: 100 },
          { worktreeId: 'folder:alex', repo: 'Bots', bot: 'Alex Local Bot', botHome: true, status: 'idle', lastActivityAt: 100 }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list' && args.includes('hub-mac')) {
      return {
        workers: [
          {
            dispatchId: 'ctx_unowned',
            state: 'succeeded',
            liveness: 'exited',
            agent: 'antigravity',
            workspace: 'r1::/Users/alex/orca/workspaces/frontend/alph-490-frontend'
          }
        ]
      }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  const mockMetrics: MetricsRunner = async (hostId) => {
    if (hostId !== 'local') return null
    return { cpuPct: 20, ramPct: 50, ramUsedGb: 32, ramTotalGb: 64, diskPct: 70, diskFreeGb: 100, load1: 2.0, cores: 16, osName: 'macOS', gpu: null }
  }

  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot() {
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: { cpuPct: 18, ramPct: 52, ramUsedGb: 8.3, ramTotalGb: 16, diskPct: 75, diskFreeGb: 45, load1: 1.3, cores: 10, osName: 'macOS', gpu: null },
          bots: [
            { id: 'b-adel', name: 'Alpha Delivery', agent: 'antigravity' },
            { id: 'b-aqa', name: 'Alpha QA', agent: 'antigravity' }
          ],
          worktrees: [],
          dispatches: [
            {
              bot: 'Alpha QA',
              dispatchId: 'ctx_real_qa',
              server: 'qa-linux',
              title: 'Real adversarial QA audit',
              state: 'completed',
              startedAt: Date.now()
            }
          ]
        },
        children: [
          {
            env: { id: 'c-qa', name: 'qa-linux', endpoints: [{ endpoint: 'ws://100.80.2.5:6768' }] },
            envName: 'qa-linux',
            ok: true,
            workers: [
              { dispatchId: 'ctx_real_qa', state: 'succeeded', liveness: 'exited', agent: 'antigravity', workspace: 'r2::/home/qa/orca/workspaces/repo/pr-99' }
            ],
            remotePs: [],
            metrics: { cpuPct: 12, ramPct: 30, ramUsedGb: 4.5, ramTotalGb: 15, diskPct: 20, diskFreeGb: 60, load1: 0.8, cores: 16, osName: 'Linux', gpu: null }
          }
        ]
      }
    },
    async activateWorktree() { return true }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, undefined, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  // Idle Studio QA on laptop has zero real traffic -> stays strictly on local
  const studioQa = snap.bots.find((b) => b.name === 'Studio QA')
  assert.equal(studioQa?.botHost, 'local')
  assert.equal(studioQa?.primaryHost, 'local')
  assert.equal(studioQa?.secondaryHost, null)

  // Idle Alpha Delivery on hub-mac has zero real traffic -> stays strictly on hub-mac
  const alphaDel = snap.bots.find((b) => b.name === 'Alpha Delivery')
  assert.equal(alphaDel?.botHost, 'hub-mac')
  assert.equal(alphaDel?.primaryHost, 'hub-mac')
  assert.equal(alphaDel?.secondaryHost, null)

  // Alpha QA has REAL dispatch ctx_real_qa on qa-linux -> routes to qa-linux with real task title
  const alphaQa = snap.bots.find((b) => b.name === 'Alpha QA')
  assert.equal(alphaQa?.botHost, 'hub-mac')
  assert.equal(alphaQa?.primaryHost, 'qa-linux')
  const realQaWorker = snap.workers.find((w) => w.id === 'ctx_real_qa')
  assert.equal(realQaWorker?.bot, 'Alpha QA')
  assert.equal(realQaWorker?.sessionTitle, 'Real adversarial QA audit')

  // Worker with NO dispatchId/crossStoreParent/row.bot stays bot=null (never guessed from path/name!)
  const unownedWorker = snap.workers.find((w) => w.id === 'ctx_unowned')
  assert.equal(unownedWorker?.bot, null)
  const alexBot = snap.bots.find((b) => b.name === 'Alex Local Bot')
  assert.equal(alexBot?.botHost, 'local')
  assert.equal(alexBot?.primaryHost, 'local')

  await worker.deactivate()
})

test('chunked hq.saveVideo stays strictly under Orca 64 KiB IPC frame limit across consecutive exports', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const panelPath = fileURLToPath(new URL('./panel.html', import.meta.url).href)
  const panelHtml = await fs.readFile(panelPath, 'utf8')
  assert.match(panelHtml, /apiRequest\('hq\.getSaveEndpoint'\)/)
  assert.match(panelHtml, /let chunkSize = viaOrcaIpc \? \(56 \* 1024\) : \(256 \* 1024\)/)
  assert.match(panelHtml, /too many requests\|rate\.\?limit\|429\|throttl/i)

  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const savedPayloads: { filename: string; mimeType: string; bytes: Uint8Array }[] = []
  const mockVideoSaver = async (input: { base64: string; mimeType?: string; filename?: string }) => {
    const buf = Buffer.from(input.base64, 'base64')
    savedPayloads.push({
      filename: input.filename || 'out.mp4',
      mimeType: input.mimeType || 'video/mp4',
      bytes: buf
    })
    return { saved: true, path: `/tmp/${input.filename || 'out.mp4'}`, bytes: buf.length, format: 'mp4' as const }
  }

  const noopCli: CliRunner = async () => ({ bots: [], environments: [], workers: [], worktrees: [], items: [] })
  const noopMetrics: MetricsRunner = async () => null

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, noopCli, noopMetrics, mockVideoSaver, undefined, undefined, noopHubRelay),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })

  const IPC_LIMIT_BYTES = 64 * 1024
  const CHUNK_SIZE = 56 * 1024

  // Perform 2 consecutive chunked uploads simulating Orca's strict 64 KiB JSON-RPC frame cap
  // and verifying idempotent chunk retry after a transient rate-limit error
  for (let run = 1; run <= 2; run++) {
    const rawBytes = Buffer.alloc(180 * 1024, run === 1 ? 0x41 : 0x42)
    const b64 = rawBytes.toString('base64')
    const totalChunks = Math.ceil(b64.length / CHUNK_SIZE)
    const uploadId = `vid_ipc_test_${run}`
    const fname = `cyber-hq-radar-test-${run}.mp4`
    let finalRes: { saved?: boolean; bytes?: number; chunkAccepted?: boolean } | null = null

    for (let i = 0; i < totalChunks; i++) {
      const isLast = i === totalChunks - 1
      const slice = b64.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
      const params = isLast
        ? { uploadId, chunkIndex: i, totalChunks, base64: slice, mimeType: 'video/mp4;codecs=avc1.640028', filename: fname, reveal: true }
        : { uploadId, chunkIndex: i, totalChunks, base64: slice }
      const envelope = JSON.stringify({
        type: 'panel.request',
        id: `req_20261127_${run}_${i}`,
        pluginId: 'peterhiroshi-hub.cyber-hq-radar',
        panelId: 'cyber-hq-radar',
        method: 'hq.saveVideo',
        params
      })
      assert.ok(
        Buffer.byteLength(envelope, 'utf8') <= IPC_LIMIT_BYTES,
        `IPC frame exceeded 64 KiB cap (${Buffer.byteLength(envelope, 'utf8')} bytes)`
      )
      finalRes = await worker.request('hq.saveVideo', params)
      if (!isLast) {
        assert.equal(finalRes?.chunkAccepted, true)
      }
    }

    assert.equal(finalRes?.saved, true)
    assert.equal(finalRes?.bytes, rawBytes.length)
  }

  assert.equal(savedPayloads.length, 2)
  assert.equal(savedPayloads[0].bytes.length, 180 * 1024)
  assert.equal(savedPayloads[1].bytes.length, 180 * 1024)
  assert.equal(savedPayloads[0].bytes[0], 0x41)
  assert.equal(savedPayloads[1].bytes[0], 0x42)

  // Fast loopback endpoint: 1 IPC call -> single-request CORS-safe localhost POST (zero IPC rate limit)
  const ep = await worker.request('hq.getSaveEndpoint')
  assert.ok(ep.url && ep.url.startsWith('http://127.0.0.1:'))
  assert.ok(ep.token && ep.token.length >= 32)

  const http = await import('node:http')
  const postJsonText = (targetUrl: string, body: string) =>
    new Promise<{ status: number; cors: string; body: string }>((resolve, reject) => {
      const req = http.request(
        targetUrl,
        { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' } },
        (res) => {
          let raw = ''
          res.on('data', (c) => { raw += String(c) })
          res.on('end', () => {
            const cors = res.headers['access-control-allow-origin']
            resolve({
              status: res.statusCode || 0,
              cors: Array.isArray(cors) ? cors[0] : (cors || ''),
              body: raw
            })
          })
        }
      )
      req.on('error', reject)
      req.write(body)
      req.end()
    })

  // Unauthorized request without token must be rejected with 403
  const noTokUrl = ep.url.split('?')[0]
  const denied = await postJsonText(noTokUrl, '{}')
  assert.equal(denied.status, 403)

  // Two consecutive full-payload loopback POST exports succeed in 1 request each
  for (let n = 1; n <= 2; n++) {
    const rawBuf = Buffer.alloc(240 * 1024, n === 1 ? 0x51 : 0x52)
    const res = await postJsonText(
      ep.url,
      JSON.stringify({
        base64: rawBuf.toString('base64'),
        mimeType: 'video/mp4;codecs=avc1.640028',
        filename: `loopback-fast-${n}.mp4`,
        reveal: true
      })
    )
    assert.equal(res.status, 200)
    assert.equal(res.cors, '*')
    const parsed = JSON.parse(res.body) as { saved: boolean; bytes: number }
    assert.equal(parsed.saved, true)
    assert.equal(parsed.bytes, rawBuf.length)
  }

  assert.equal(savedPayloads.length, 4)
  assert.equal(savedPayloads[2].bytes[0], 0x51)
  assert.equal(savedPayloads[3].bytes[0], 0x52)

  await worker.deactivate()
})

test('preserves bot home-host conduit alongside 2+ remote targets, disambiguates generic branch titles, and resolves session jump by path/name/suffix', async () => {
  const openedIds: string[] = []
  const host = mockHost({
    results: {
      'settings.get': { settings: {} },
      'workspace.list': {
        workspaces: [
          {
            id: 'runtime:env-hub:folder:copilot-1',
            kind: 'folder',
            name: 'Orion Copilot',
            path: '/Users/dev/.orca/bots/orion-copilot',
            branch: null,
            hostId: 'runtime:env-hub'
          },
          {
            id: 'runtime:env-hub:repo-be::/work/backend',
            kind: 'worktree',
            name: 'develop',
            path: '/work/backend',
            branch: 'develop',
            hostId: 'runtime:env-hub'
          }
        ],
        truncated: false
      },
      'workspace.open': (params: unknown) => {
        const id = (params as { workspaceId?: string })?.workspaceId
        if (id) openedIds.push(id)
        return { opened: true }
      },
      'agents.list': { agents: [] }
    }
  })

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] }
        ]
      }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  const mockMetrics: MetricsRunner = async () => null
  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot() {
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: { cpuPct: 20, ramPct: 50, ramUsedGb: 8, ramTotalGb: 16, diskPct: 70, diskFreeGb: 40, load1: 1.5, cores: 10, osName: 'macOS', gpu: null },
          bots: [{ id: 'b-cop', name: 'Orion Copilot', agent: 'antigravity' }],
          worktrees: [
            { worktreeId: 'folder:copilot-1', repo: 'Bots', bot: 'Orion Copilot', botHome: true, status: 'working', path: '/Users/dev/.orca/bots/orion-copilot', lastActivityAt: 900 },
            { worktreeId: 'repo-be::/work/backend', repo: 'backend', displayName: 'develop', branch: 'refs/heads/develop', status: 'active', path: '/work/backend', lastActivityAt: 800 },
            { worktreeId: 'repo-fe::/work/frontend', repo: 'frontend', displayName: 'develop', branch: 'refs/heads/develop', status: 'active', path: '/work/frontend', lastActivityAt: 700 }
          ],
          dispatches: [
            { bot: 'Orion Copilot', dispatchId: 'd1', server: 'qa-box', title: 'QA audit', startedAt: Date.now() },
            { bot: 'Orion Copilot', dispatchId: 'd2', server: 'gpu-box', title: 'GPU build', startedAt: Date.now() - 1000 }
          ]
        },
        children: [
          { env: { id: 'c1', name: 'qa-box' }, envName: 'qa-box', ok: true, workers: [], remotePs: [], metrics: null },
          { env: { id: 'c2', name: 'gpu-box' }, envName: 'gpu-box', ok: true, workers: [], remotePs: [], metrics: null }
        ]
      }
    },
    async activateWorktree() { return false }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, undefined, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  // Bot with 2 remote traffic hosts MUST still retain its home host (hub-mac) in targetHosts
  const copilot = snap.bots.find((b) => b.name === 'Orion Copilot')
  assert.equal(copilot?.botHost, 'hub-mac')
  assert.ok(copilot?.targetHosts?.includes('hub-mac'))
  assert.ok(copilot?.targetHosts?.includes('qa-box'))
  assert.ok(copilot?.targetHosts?.includes('gpu-box'))

  // Generic branch worktrees include repo prefix to avoid duplicate "develop" cards
  const beWk = snap.workers.find((w) => w.workspacePath === '/work/backend')
  const feWk = snap.workers.find((w) => w.workspacePath === '/work/frontend')
  assert.equal(beWk?.title, 'backend / develop')
  assert.equal(feWk?.title, 'frontend / develop')

  // Clicking remote Bot resolves runtime-prefixed workspace.list id via suffix/name/path
  const jumpBot = await worker.request('hq.openSession', {
    workspaceId: 'folder:copilot-1',
    workspacePath: '/Users/dev/.orca/bots/orion-copilot',
    botName: 'Orion Copilot',
    host: 'hub-mac'
  })
  assert.equal(jumpBot.opened, true)
  assert.equal(openedIds[0], 'runtime:env-hub:folder:copilot-1')

  // Clicking remote worker resolves runtime-prefixed workspace.list id via path
  const jumpWk = await worker.request('hq.openSession', {
    workspaceId: 'repo-be::/work/backend',
    workspacePath: '/work/backend',
    host: 'hub-mac'
  })
  assert.equal(jumpWk.opened, true)
  assert.equal(openedIds[1], 'runtime:env-hub:repo-be::/work/backend')

  await worker.deactivate()
})

test('multi-hop hub relay forwards child.dispatches cleanly and preserves Tier-2/Tier-3 dispatch provenance', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const relayPath = fileURLToPath(new URL('../scripts/hub-relay.mjs', import.meta.url).href)
  const relaySource = await fs.readFile(relayPath, 'utf8')
  assert.match(relaySource, /childRelay\?\.host\?\.dispatches/)
  assert.match(relaySource, /dispatches:\s*childDispatches/)
  assert.match(relaySource, /dispatches:\s*Array\.isArray\(nc\.dispatches\)/)

  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] }
        ]
      }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  const mockMetrics: MetricsRunner = async () => null
  const now = Date.now()
  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot() {
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: null,
          bots: [{ id: 'b-hub', name: 'Orion Copilot', agent: 'antigravity' }],
          worktrees: [],
          dispatches: []
        },
        children: [
          {
            env: { id: 'c-edge', name: 'edge-hub', endpoints: [{ endpoint: 'ws://100.80.2.2:6768' }] },
            envName: 'edge-hub',
            ok: true,
            workers: [],
            remotePs: [],
            bots: [{ id: 'b-edge', name: 'Beta Delivery', agent: 'codex' }],
            dispatches: [
              {
                bot: 'Beta Delivery',
                dispatchId: 'ctx_tier3_1',
                server: 'gpu-tier3',
                title: 'Tier-3 CUDA build',
                state: 'running',
                startedAt: now - 5_000
              }
            ],
            metrics: null
          },
          {
            env: { id: 'c-t3', name: 'gpu-tier3', endpoints: [{ endpoint: 'ws://100.80.3.3:6768' }] },
            envName: 'gpu-tier3',
            viaChain: 'edge-hub',
            ok: true,
            workers: [
              {
                dispatchId: 'ctx_tier3_1',
                state: 'working',
                liveness: 'live',
                agent: 'codex',
                workspace: 'r3::/work/beta/cuda-kernel'
              }
            ],
            remotePs: [],
            bots: [],
            dispatches: [],
            metrics: null
          }
        ]
      }
    },
    async activateWorktree() { return false }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, undefined, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  const betaBot = snap.bots.find((b) => b.name === 'Beta Delivery')
  assert.equal(betaBot?.botHost, 'edge-hub')
  assert.deepEqual(betaBot?.activeHosts, ['gpu-tier3'])
  assert.ok(betaBot?.targetHosts?.includes('edge-hub'))
  assert.ok(betaBot?.targetHosts?.includes('gpu-tier3'))
  const t3Worker = snap.workers.find((w) => w.id === 'ctx_tier3_1')
  assert.equal(t3Worker?.bot, 'Beta Delivery')
  assert.equal(t3Worker?.sessionTitle, 'Tier-3 CUDA build')

  await worker.deactivate()
})

test('resolves remote hub dispatches with server null or local to sourceHost instead of viewing laptop local', async () => {
  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const now = Date.now()
  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list' && !args.includes('--environment')) {
      return {
        bots: [{ id: 'b-local', name: 'Laptop Bot', agent: 'antigravity' }]
      }
    }
    if (args[0] === 'bot' && args[1] === 'work' && args[2] === 'list') {
      return {
        items: [
          { dispatchId: 'd-local-null', server: null, title: 'Local task', state: 'completed', startedAt: now - 10_000 }
        ]
      }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  const mockMetrics: MetricsRunner = async () => null
  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot() {
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: null,
          bots: [{ id: 'b-hub', name: 'Hub Delivery', agent: 'antigravity' }],
          worktrees: [
            { worktreeId: 'folder:hub-del', repo: 'Bots', bot: 'Hub Delivery', botHome: true, status: 'idle', lastActivityAt: now }
          ],
          dispatches: [
            { bot: 'Hub Delivery', dispatchId: 'd-hub-null', server: null, title: 'Hub local build 1', state: 'completed', startedAt: now - 20_000 },
            { bot: 'Hub Delivery', dispatchId: 'd-hub-local', server: 'local', title: 'Hub local build 2', state: 'running', startedAt: now - 5_000 }
          ]
        },
        children: []
      }
    },
    async activateWorktree() { return false }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, undefined, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  const hubBot = snap.bots.find((b) => b.name === 'Hub Delivery')
  assert.equal(hubBot?.botHost, 'hub-mac')
  assert.equal(hubBot?.primaryHost, 'hub-mac')
  assert.equal(hubBot?.secondaryHost, null)
  assert.deepEqual(hubBot?.activeHosts, [])
  assert.deepEqual(hubBot?.recentHosts, [])
  assert.deepEqual(hubBot?.targetHosts, ['hub-mac'])
  assert.equal(hubBot?.targetHosts?.includes('local'), false)

  const laptopBot = snap.bots.find((b) => b.name === 'Laptop Bot')
  assert.equal(laptopBot?.botHost, 'local')
  assert.equal(laptopBot?.primaryHost, 'local')

  await worker.deactivate()
})

test('sorts rWorkers before deduping/slicing so working worker at index 15 wins over exited worker at index 0, and scopes workspace-to-bot lookup per host', async () => {
  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const now = Date.now()
  const sixteenWorkers = [
    {
      dispatchId: 'ctx_old_0',
      state: 'succeeded',
      liveness: 'exited',
      agent: 'codex',
      workspace: 'repo::/work/alpha/reused-wt'
    },
    ...Array.from({ length: 14 }, (_, idx) => ({
      dispatchId: `ctx_done_${idx + 1}`,
      state: 'succeeded',
      liveness: 'exited',
      agent: 'codex',
      workspace: `repo::/work/alpha/done-${idx + 1}`
    })),
    {
      dispatchId: 'ctx_live_15',
      state: 'working',
      liveness: 'live',
      agent: 'antigravity/gemini-4-neon',
      workspace: 'repo::/work/alpha/reused-wt'
    }
  ]

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list' && !args.includes('--environment')) {
      return {
        bots: [{ id: 'b-local', name: 'Local Shared Bot', agent: 'antigravity' }]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && !args.includes('--environment')) {
      return {
        worktrees: [
          { worktreeId: 'folder:shared-id', repo: 'Bots', bot: 'Local Shared Bot', botHome: true, status: 'idle', lastActivityAt: now }
        ]
      }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  const mockMetrics: MetricsRunner = async () => null
  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot() {
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: null,
          bots: [{ id: 'b-hub', name: 'Hub Shared Bot', agent: 'antigravity' }],
          worktrees: [
            { worktreeId: 'folder:shared-id', repo: 'Bots', bot: 'Hub Shared Bot', botHome: true, status: 'idle', lastActivityAt: now }
          ],
          dispatches: []
        },
        children: [
          {
            env: { id: 'c-gpu', name: 'gpu-box', endpoints: [{ endpoint: 'ws://100.80.2.10:6768' }] },
            envName: 'gpu-box',
            ok: true,
            workers: sixteenWorkers,
            remotePs: [
              {
                worktreeId: 'repo::/work/alpha/reused-wt',
                repo: 'alpha',
                displayName: 'reused-wt',
                path: '/work/alpha/reused-wt',
                status: 'working',
                crossStoreParent: { parent: { workspaceKey: 'folder:shared-id' } },
                lastActivityAt: now
              }
            ],
            metrics: null
          }
        ]
      }
    },
    async activateWorktree() { return false }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, undefined, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  const liveWk = snap.workers.find((w) => w.workspaceId === 'repo::/work/alpha/reused-wt')
  assert.ok(liveWk, 'working worker at index 15 must be retained')
  assert.equal(liveWk?.id, 'ctx_live_15')
  assert.equal(liveWk?.state, 'working')
  assert.equal(liveWk?.bot, 'Hub Shared Bot')
  assert.equal(snap.summary.activeWorkers, 1)

  await worker.deactivate()
})

test('maps worktree status active without working agent to idle so activeWorkers is not falsely inflated', async () => {
  assert.equal(main.mapWorkerState('active'), 'idle')
  assert.equal(main.mapWorkerState('active', undefined, 'idle'), 'idle')
  assert.equal(main.mapWorkerState('active', undefined, 'working'), 'working')
  assert.equal(main.mapWorkerState('working'), 'working')
  assert.equal(main.mapWorkerState('succeeded', 'live'), 'succeeded')
  assert.equal(main.mapWorkerState('idle', 'live'), 'idle')
  assert.equal(main.mapWorkerState('running', 'live'), 'working')

  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') return { environments: [] }
    if (args[0] === 'bot' && args[1] === 'list') return { bots: [] }
    if (args[0] === 'worktree' && args[1] === 'ps') {
      return {
        worktrees: [
          {
            worktreeId: 'repo::/work/alpha/open-tab',
            repo: 'alpha',
            displayName: 'open-tab',
            path: '/work/alpha/open-tab',
            status: 'active',
            agents: [{ state: 'idle', agentType: 'antigravity' }],
            lastActivityAt: Date.now()
          }
        ]
      }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, undefined, undefined, noopHubRelay),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  assert.equal(snap.summary.activeWorkers, 0)
  assert.equal(snap.hosts.find((h) => h.id === 'local')?.activeWorkers, 0)
  const wk = snap.workers.find((w) => w.workspaceId === 'repo::/work/alpha/open-tab')
  assert.equal(wk?.state, 'idle')

  await worker.deactivate()
})

test('fairly trims workers per host across 4 hosts with 25+ workers without starving later hosts', async () => {
  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const now = Date.now()
  const makePs = (prefix: string, count: number, baseTs: number) =>
    Array.from({ length: count }, (_, i) => ({
      worktreeId: `${prefix}::/work/${prefix}/wt-${i}`,
      repo: prefix,
      displayName: `${prefix}-wt-${i}`,
      path: `/work/${prefix}/wt-${i}`,
      status: 'idle',
      lastActivityAt: baseTs - i * 100
    }))

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'e1', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] }
        ]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && !args.includes('--environment')) {
      // Local host has 12 very recent idle worktrees (higher timestamps than remote hosts)
      return { worktrees: makePs('local', 12, now) }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot() {
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: null,
          bots: [],
          worktrees: makePs('hub', 7, now - 10_000),
          dispatches: []
        },
        children: [
          {
            env: { id: 'c1', name: 'gpu-box' },
            envName: 'gpu-box',
            ok: true,
            workers: [],
            remotePs: makePs('gpu', 7, now - 20_000),
            metrics: null
          },
          {
            env: { id: 'c2', name: 'qa-box' },
            envName: 'qa-box',
            ok: true,
            workers: [],
            remotePs: makePs('qa', 7, now - 30_000),
            metrics: null
          }
        ]
      }
    },
    async activateWorktree() { return false }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, undefined, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  // 33 total worktrees across 4 hosts -> fair trimming retains 5 per host = 20 total (<= 24)
  assert.ok(snap.workers.length <= 24)
  assert.equal(snap.workers.filter((w) => w.host === 'local').length, 5)
  assert.equal(snap.workers.filter((w) => w.host === 'hub-mac').length, 5)
  assert.equal(snap.workers.filter((w) => w.host === 'gpu-box').length, 5)
  assert.equal(snap.workers.filter((w) => w.host === 'qa-box').length, 5)

  await worker.deactivate()
})

test('separates three-tier semantic traffic (6h recency cutoff, activeHosts vs recentHosts) and verifies panel conduit deduplication', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const panelPath = fileURLToPath(new URL('./panel.html', import.meta.url).href)
  const panelHtml = await fs.readFile(panelPath, 'utf8')
  assert.match(panelHtml, /function hostOwnerInfo\(h, bots, workers\)/)
  assert.match(panelHtml, /botTargetHosts\(b\)\.includes\(h\.id\)/)
  assert.match(panelHtml, /!isOwnHost && visibleBotHostWorkers\.has\(b\.name \+ '::' \+ tHost\)/)
  assert.match(panelHtml, /!isOwnHost && visibleCinemaBotHostWorkers\.has\(b\.name \+ '::' \+ th\)/)
  assert.match(panelHtml, /if \(isHistory\) ctx\.setLineDash\(\[4, 7\]\)/)
  assert.match(panelHtml, /Recent \(≤6h\) →/)

  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const now = Date.now()
  const sevenHoursAgo = now - 7 * 60 * 60 * 1000
  const twoHoursAgo = now - 2 * 60 * 60 * 1000

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] }
        ]
      }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot() {
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: null,
          bots: [{ id: 'b-orion', name: 'Orion Copilot', agent: 'antigravity' }],
          worktrees: [
            { worktreeId: 'folder:orion', repo: 'Bots', bot: 'Orion Copilot', botHome: true, status: 'idle', lastActivityAt: now }
          ],
          dispatches: [
            { bot: 'Orion Copilot', dispatchId: 'd-old', server: 'archive-box', title: 'Old 7h dispatch', state: 'completed', startedAt: sevenHoursAgo },
            { bot: 'Orion Copilot', dispatchId: 'd-recent', server: 'qa-box', title: 'Recent 2h dispatch', state: 'completed', startedAt: twoHoursAgo },
            { bot: 'Orion Copilot', dispatchId: 'd-live', server: 'gpu-box', title: 'Active GPU task', state: 'running', startedAt: now - 30_000 }
          ]
        },
        children: [
          {
            env: { id: 'c1', name: 'gpu-box' },
            envName: 'gpu-box',
            ok: true,
            workers: [
              { dispatchId: 'd-live', state: 'working', liveness: 'live', agent: 'antigravity', workspace: 'r1::/work/orion/gpu-live' }
            ],
            remotePs: [],
            metrics: null
          },
          { env: { id: 'c2', name: 'qa-box' }, envName: 'qa-box', ok: true, workers: [], remotePs: [], metrics: null },
          { env: { id: 'c3', name: 'archive-box' }, envName: 'archive-box', ok: true, workers: [], remotePs: [], metrics: null }
        ]
      }
    },
    async activateWorktree() { return false }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, undefined, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  const orion = snap.bots.find((b) => b.name === 'Orion Copilot')
  assert.equal(orion?.botHost, 'hub-mac')
  assert.deepEqual(orion?.activeHosts, ['gpu-box'])
  assert.deepEqual(orion?.recentHosts, ['qa-box'])
  assert.deepEqual(orion?.targetHosts, ['hub-mac', 'gpu-box', 'qa-box'])
  assert.equal(orion?.targetHosts?.includes('archive-box'), false)
  assert.equal(orion?.recentHosts?.includes('archive-box'), false)
  assert.equal(orion?.primaryHost, 'gpu-box')
  assert.equal(orion?.secondaryHost, 'qa-box')

  await worker.deactivate()
})

test('aggregates multi-host needs_you items, filters snoozed items, includes permission workers, and escalates/clears status bar', async () => {
  const statusUpdates: Array<{ id?: string; text?: string; tone?: string; tooltip?: string }> = []
  const host = mockHost({
    results: {
      'settings.get': { settings: {} },
      'workspace.list': {
        workspaces: [
          {
            id: 'folder:local-lead',
            kind: 'folder',
            name: 'Orion Leader',
            path: '/Users/dev/.orca/bots/orion-leader',
            branch: null,
            hostId: 'local'
          }
        ],
        truncated: false
      },
      'statusBar.update': (params: unknown) => {
        statusUpdates.push((params || {}) as { id?: string; text?: string; tone?: string; tooltip?: string })
        return { updated: true }
      }
    }
  })

  const now = Date.now()
  let clearAllNeedsYou = false

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list' && !args.includes('--environment')) {
      return {
        bots: [
          { id: 'b-local-lead', name: 'Orion Leader', agent: 'antigravity', chats: { count: 2 } }
        ]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && !args.includes('--environment')) {
      return {
        worktrees: [
          {
            worktreeId: 'folder:local-lead',
            repo: 'Bots',
            bot: 'Orion Leader',
            botHome: true,
            path: '/Users/dev/.orca/bots/orion-leader',
            status: 'idle',
            lastActivityAt: now - 5_000
          }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'list') {
      assert.equal(args.includes('--status'), true)
      assert.equal(args.includes('needs-you'), true)
      if (clearAllNeedsYou) return { items: [] }
      return {
        items: [
          {
            uid: 'uid-local-1',
            number: 297,
            owner: { botId: 'b-local-lead', name: 'Orion Leader' },
            title: 'Deploy v0.5.0 canary',
            status: 'needs_you',
            snoozedUntil: null,
            chat: { id: 'chat-local-1', kind: 'chat', title: 'orion-team' },
            question: {
              eventId: 'ev-1',
              text: 'Detailed text line 1\nLine 2',
              gist: 'Approve canary rollout?',
              decisions: [
                {
                  question: 'Ship canary to staging now?',
                  replies: [
                    { label: 'Approve', recommended: true },
                    { label: 'Hold', recommended: false }
                  ]
                }
              ]
            },
            updatedAt: now - 2_000,
            lastActivityAt: now - 2_000
          },
          {
            uid: 'uid-local-snoozed',
            number: 298,
            owner: { botId: 'b-local-lead', name: 'Orion Leader' },
            title: 'Snoozed item must be ignored',
            status: 'needs_you',
            snoozedUntil: now + 3_600_000,
            updatedAt: now - 1_000
          }
        ]
      }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot() {
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: null,
          bots: [{ id: 'b-alpha', name: 'Alpha Delivery', agent: 'codex' }],
          worktrees: [
            {
              worktreeId: 'folder:alpha-del',
              repo: 'Bots',
              bot: 'Alpha Delivery',
              botHome: true,
              path: '/Users/hub/.orca/bots/alpha-delivery',
              status: 'idle',
              lastActivityAt: now - 4_000
            }
          ],
          dispatches: [],
          needsYou: clearAllNeedsYou
            ? []
            : [
                {
                  id: 'uid-hub-1',
                  number: 412,
                  bot: 'Alpha Delivery',
                  status: 'needs-you',
                  title: 'Merge release branch',
                  question: 'Approve production database migration?',
                  replyCount: 3,
                  chatId: 'chat-alpha-team',
                  chatTitle: 'alpha-team',
                  snoozedUntil: null,
                  updatedAt: now - 1_000
                },
                {
                  id: 'uid-hub-snoozed',
                  number: 413,
                  bot: 'Alpha Delivery',
                  status: 'needs_you',
                  title: 'Snoozed remote item',
                  question: 'Later?',
                  snoozedUntil: now + 600_000,
                  updatedAt: now
                }
              ]
        },
        children: [
          {
            env: { id: 'c-gpu', name: 'gpu-box', endpoints: [{ endpoint: 'ws://100.80.2.10:6768' }] },
            envName: 'gpu-box',
            ok: true,
            workers: clearAllNeedsYou
              ? []
              : [
                  {
                    dispatchId: 'ctx_perm_1',
                    state: 'permission',
                    liveness: 'live',
                    agent: 'codex',
                    terminal: 'term_perm_gpu_1',
                    workspace: 'repo::/work/alpha/perm-task'
                  }
                ],
            remotePs: clearAllNeedsYou
              ? []
              : [
                  {
                    worktreeId: 'repo::/work/alpha/perm-task',
                    repo: 'alpha',
                    displayName: 'perm-task',
                    path: '/work/alpha/perm-task',
                    status: 'permission',
                    crossStoreParent: { parent: { workspaceKey: 'folder:alpha-del' } },
                    lastActivityAt: now - 3_000
                  }
                ],
            metrics: null
          }
        ]
      }
    },
    async activateWorktree() { return false }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, undefined, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  // 3 active alerts: hub-mac #412 (newest), local #297, gpu-box permission worker (oldest); both snoozed items excluded
  assert.equal(snap.summary.needsYouCount, 3)
  assert.equal(snap.needsYou?.length, 3)
  assert.equal(snap.needsYou?.[0].host, 'hub-mac')
  assert.equal(snap.needsYou?.[0].number, 412)
  assert.equal(snap.needsYou?.[0].replyCount, 3)
  assert.equal(snap.needsYou?.[0].workspaceId, 'folder:alpha-del')
  assert.equal(snap.needsYou?.[0].workspacePath, '/Users/hub/.orca/bots/alpha-delivery')

  assert.equal(snap.needsYou?.[1].host, 'local')
  assert.equal(snap.needsYou?.[1].number, 297)
  assert.equal(snap.needsYou?.[1].question, 'Ship canary to staging now?')
  assert.equal(snap.needsYou?.[1].replyCount, 2)
  assert.equal(snap.needsYou?.[1].chatTitle, 'orion-team')
  assert.equal(snap.needsYou?.[1].workspaceId, 'folder:local-lead')

  assert.equal(snap.needsYou?.[2].kind, 'permission')
  assert.equal(snap.needsYou?.[2].host, 'gpu-box')
  assert.equal(snap.needsYou?.[2].bot, 'Alpha Delivery')
  assert.equal(snap.needsYou?.[2].terminalId, 'term_perm_gpu_1')

  // Bot badges populated
  const orionBot = snap.bots.find((b) => b.name === 'Orion Leader')
  const alphaBot = snap.bots.find((b) => b.name === 'Alpha Delivery')
  assert.equal(orionBot?.needsYouCount, 1)
  assert.equal(orionBot?.needsYouSummary, '#297 Ship canary to staging now?')
  assert.equal(alphaBot?.needsYouCount, 2)
  assert.equal(alphaBot?.needsYouSummary, '#412 Approve production database migration?')

  // Status bar escalated to warning with NEED YOU
  const escalated = statusUpdates[statusUpdates.length - 1]
  assert.equal(escalated?.tone, 'warning')
  assert.ok(escalated?.text?.includes('3 NEED YOU'))
  assert.ok(escalated?.tooltip?.startsWith('3 item(s) need your decision · '))

  // Once resolved, status bar returns to normal immediately
  clearAllNeedsYou = true
  const clearedSnap = await worker.request('hq.refresh')
  assert.equal(clearedSnap.summary.needsYouCount, 0)
  assert.equal(clearedSnap.needsYou?.length, 0)
  const restored = statusUpdates[statusUpdates.length - 1]
  assert.notEqual(restored?.tone, 'warning')
  assert.equal(restored?.text?.includes('NEED YOU'), false)

  await worker.deactivate()
})

test('collects needs_you from direct paired control host without HTTP hub relay', async () => {
  const host = mockHost({
    results: {
      'settings.get': {
        settings: {
          controlEnvironment: 'ctrl-mac',
          showLocalHost: false
        }
      },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const now = Date.now()
  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'e-ctrl', name: 'ctrl-mac', endpoints: [{ endpoint: 'ws://100.64.0.50:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list' && args.includes('ctrl-mac')) {
      return {
        bots: [{ id: 'b-ctrl', name: 'Beta Leader', agent: 'antigravity', chats: { count: 2 } }]
      }
    }
    if (
      args[0] === 'bot' &&
      args[1] === 'item' &&
      args[2] === 'list' &&
      args.includes('--environment') &&
      args.includes('ctrl-mac')
    ) {
      return {
        items: [
          {
            uid: 'ctrl-item-1',
            number: 88,
            title: 'Confirm QA sign-off',
            status: 'needs_you',
            question: { gist: 'Ready to promote release candidate?' },
            updatedAt: now
          },
          {
            uid: 'ctrl-item-2',
            number: 89,
            title: 'Fallback to text first line',
            status: 'needs_you',
            question: { text: '\n  Confirm rollback threshold?  \nSecond line details' },
            updatedAt: now - 500
          }
        ]
      }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  const noopRelayCli: RelayCliRunner = async () => null
  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, undefined, noopRelayCli, noopHubRelay),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  assert.equal(snap.controlHostId, 'ctrl-mac')
  assert.equal(snap.summary.needsYouCount, 2)
  assert.equal(snap.needsYou?.[0].host, 'ctrl-mac')
  assert.equal(snap.needsYou?.[0].bot, 'Beta Leader')
  assert.equal(snap.needsYou?.[0].number, 88)
  assert.equal(snap.needsYou?.[0].question, 'Ready to promote release candidate?')
  assert.equal(snap.needsYou?.[1].number, 89)
  assert.equal(snap.needsYou?.[1].question, 'Confirm rollback threshold?')

  await worker.deactivate()
})

test('hq.openNeedsYou opens matching group-chat/Bot folder, focuses permission terminal, falls back to workspace.openBoard, and exposes wall routes', async () => {
  const openedIds: string[] = []
  const focusedTerms: string[] = []
  const ranCommands: Array<{ action?: string }> = []

  const host = mockHost({
    results: {
      'settings.get': { settings: {} },
      'workspace.list': {
        workspaces: [
          {
            id: 'folder:alpha-team',
            kind: 'folder',
            name: 'alpha-team',
            path: '/Users/dev/.orca/chats/alpha-team',
            branch: null,
            hostId: 'local'
          },
          {
            id: 'folder:orion-lead',
            kind: 'folder',
            name: 'Orion Leader',
            path: '/Users/dev/.orca/bots/orion-leader',
            branch: null,
            hostId: 'local'
          }
        ],
        truncated: false
      },
      'workspace.open': (params: unknown) => {
        const id = (params as { workspaceId?: string })?.workspaceId
        if (id) openedIds.push(id)
        if (id === 'folder:unreachable-remote') return { opened: false }
        return { opened: true }
      },
      'agents.list': { agents: [] },
      'terminal.focus': (params: unknown) => {
        const tid = (params as { terminalId?: string })?.terminalId
        if (tid) focusedTerms.push(tid)
        return { focused: true }
      },
      'commands.run': (params: unknown) => {
        ranCommands.push((params || {}) as { action?: string })
        return { ran: true }
      }
    }
  })

  const noopCli: CliRunner = async () => ({ bots: [], environments: [], workers: [], worktrees: [], items: [] })
  const mockWallOpener: WallOpener = async () => true
  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, noopCli, async () => null, undefined, mockWallOpener, undefined, noopHubRelay),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })

  // 1. Opens matching group-chat folder (chatTitle) directly when present in workspace.list
  const chatJump = await worker.request('hq.openNeedsYou', {
    host: 'local',
    botName: 'Orion Leader',
    chatTitle: 'alpha-team',
    itemNumber: 297,
    kind: 'item'
  })
  assert.equal(chatJump.opened, true)
  assert.equal(chatJump.mode, 'opened')
  assert.equal(openedIds[0], 'folder:alpha-team')

  // 2. Opens matching Bot folder directly when chatTitle is absent from workspace.list
  const botJump = await worker.request('hq.openNeedsYou', {
    host: 'local',
    botName: 'Orion Leader',
    chatTitle: 'nonexistent-chat',
    itemNumber: 299,
    kind: 'item'
  })
  assert.equal(botJump.opened, true)
  assert.equal(botJump.mode, 'opened')
  assert.equal(openedIds[1], 'folder:orion-lead')

  // 3. Focuses permission-blocked worker terminal directly
  const permJump = await worker.request('hq.openNeedsYou', {
    host: 'local',
    botName: 'Orion Leader',
    terminalId: 'term_blocked_1',
    kind: 'permission'
  })
  assert.equal(permJump.opened, true)
  assert.equal(permJump.mode, 'focused')
  assert.equal(focusedTerms[0], 'term_blocked_1')

  // 4. Remote Bot item whose folder:... cannot be verified -> returns inspector mode (NEVER calls workspace.openBoard)
  const remoteFallback = await worker.request('hq.openNeedsYou', {
    host: 'hub-mac',
    botName: 'Remote Beta Bot',
    workspaceId: 'folder:unreachable-remote',
    chatTitle: 'remote-beta-chat',
    itemNumber: 501,
    kind: 'item'
  })
  assert.equal(remoteFallback.opened, false)
  assert.equal(remoteFallback.mode, 'inspector')
  assert.equal(remoteFallback.reason, 'remote_bot_item')
  assert.equal(ranCommands.length, 0)

  // 4b. Remote permission worker STILL falls back to commands.run({ action: 'workspace.openBoard' })
  const remotePermFallback = await worker.request('hq.openNeedsYou', {
    host: 'hub-mac',
    botName: 'Remote Beta Bot',
    workspaceId: 'r1::/work/perm',
    kind: 'permission'
  })
  assert.equal(remotePermFallback.opened, true)
  assert.equal(remotePermFallback.mode, 'tasks')
  assert.equal(remotePermFallback.detail, 'Opened Orca Agent Dashboard')
  assert.equal(ranCommands[0]?.action, 'workspace.openBoard')

  // 5. Direct hq.openTasksView invokes commands.run({ action: 'workspace.openBoard' })
  const directTasks = await worker.request('hq.openTasksView')
  assert.equal(directTasks.opened, true)
  assert.equal(directTasks.mode, 'tasks')
  assert.equal(directTasks.detail, 'Opened Orca Agent Dashboard')
  assert.equal(ranCommands[1]?.action, 'workspace.openBoard')
  assert.equal(ranCommands.some((c) => c.action === 'view.tasks'), false)

  // 6. Fullscreen wallboard HTTP routes /api/open-needs-you & /api/open-tasks-view work end-to-end
  const wall = await worker.request('hq.openFullscreenWall')
  assert.ok(wall.url)
  const parsedWallUrl = new URL(wall.url!)
  const token = parsedWallUrl.searchParams.get('token') || ''
  const baseUrl = `${parsedWallUrl.protocol}//${parsedWallUrl.host}`
  const http = await import('node:http')
  const postWall = (route: string, body: unknown) =>
    new Promise<{ status: number; json: { opened: boolean; mode: string } }>((resolve, reject) => {
      const payload = JSON.stringify(body)
      const req = http.request(
        `${baseUrl}${route}?token=${encodeURIComponent(token)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(payload, 'utf8')) }
        },
        (res) => {
          let raw = ''
          res.on('data', (c) => { raw += String(c) })
          res.on('end', () => resolve({ status: res.statusCode || 0, json: JSON.parse(raw) }))
        }
      )
      req.on('error', reject)
      req.write(payload)
      req.end()
    })

  const wallNy = await postWall('/api/open-needs-you', { host: 'hub-mac', botName: 'Unpaired Remote Bot', kind: 'item' })
  assert.equal(wallNy.status, 200)
  assert.equal(wallNy.json.opened, false)
  assert.equal(wallNy.json.mode, 'inspector')

  const wallTasks = await postWall('/api/open-tasks-view', {})
  assert.equal(wallTasks.status, 200)
  assert.equal(wallTasks.json.opened, true)
  assert.equal(wallTasks.json.mode, 'tasks')

  await worker.deactivate()
})

test('verifies hub-relay.mjs and panel.html contracts for needs-you collection, cache safety, jump wiring, and visual escalation', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')

  const relayPath = fileURLToPath(new URL('../scripts/hub-relay.mjs', import.meta.url).href)
  const relaySource = await fs.readFile(relayPath, 'utf8')
  assert.match(relaySource, /function extractQuestionPrompt\(q\)/)
  assert.match(relaySource, /function mapRawNeedsYou\(botName, items(?:, botId = null)?\)/)
  assert.match(relaySource, /lastKnownNeedsYouByBot = new Map\(\)/)
  assert.match(relaySource, /'bot', 'item', 'list', '--bot', b\.name, '--status', 'needs-you', '--json'/)
  assert.match(relaySource, /nyRes !== null && Array\.isArray\(nyRes\.items\)/)
  assert.match(relaySource, /lastKnownNeedsYouByBot\.set\(b\.name, needsYou\)/)
  assert.match(relaySource, /snoozedUntil > now/)
  assert.match(relaySource, /needsYou:\s*hubNeedsYou/)
  assert.match(relaySource, /childRelay\?\.host\?\.needsYou/)
  assert.match(relaySource, /needsYou:\s*childNeedsYou/)
  assert.match(relaySource, /needsYou:\s*Array\.isArray\(nc\.needsYou\)/)

  const panelPath = fileURLToPath(new URL('./panel.html', import.meta.url).href)
  const panelHtml = await fs.readFile(panelPath, 'utf8')
  assert.match(panelHtml, /'hq\.openNeedsYou':\s*'\/api\/open-needs-you'/)
  assert.match(panelHtml, /'hq\.openTasksView':\s*'\/api\/open-tasks-view'/)
  assert.match(panelHtml, /id="kpiNeedsChip"/)
  assert.match(panelHtml, /id="needsYouBar"/)
  assert.match(panelHtml, /\.bot-node\.needs-you/)
  assert.match(panelHtml, /\.route-tag\.need/)
  assert.match(panelHtml, /body\.wall-mode \.bot-node:not\(\.working\):not\(\.unread\):not\(\.needs-you\) \.bot-task/)
  assert.match(panelHtml, /target\.closest\('\.ny-pill'\)/)
  assert.match(panelHtml, /kind = 'needs-you'/)
  assert.match(panelHtml, /l:\s*'NEED ME'/)
})

test('enriches directly-paired hosts in place from Hub Relay children and resolves runtime UUID aliases in hostMatches', async () => {
  const openedIds: string[] = []
  const host = mockHost({
    results: {
      'settings.get': { settings: {} },
      'workspace.list': {
        workspaces: [
          {
            id: 'runtime:env-gpu-uuid:repo-ml::/home/worker/orca/workspaces/ml/train-1',
            kind: 'worktree',
            name: 'train-1',
            path: '/home/worker/orca/workspaces/ml/train-1',
            branch: 'feat/train-1',
            hostId: 'runtime:env-gpu-uuid'
          },
          {
            id: 'runtime:rt-gpu-99:repo-ml::/home/worker/orca/workspaces/ml/eval-2',
            kind: 'worktree',
            name: 'eval-2',
            path: '/home/worker/orca/workspaces/ml/eval-2',
            branch: 'feat/eval-2',
            hostId: 'runtime:rt-gpu-99'
          }
        ],
        truncated: false
      },
      'workspace.open': (params: unknown) => {
        const id = (params as { workspaceId?: string })?.workspaceId
        if (id) openedIds.push(id)
        return { opened: true }
      },
      'agents.list': { agents: [] }
    }
  })

  const now = Date.now()
  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub-uuid', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] },
          { id: 'env-gpu-uuid', runtimeId: 'rt-gpu-99', name: 'gpu-node', endpoints: [{ endpoint: 'ws://100.80.2.10:6768' }] }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list' && args.includes('gpu-node')) {
      return {
        workers: [
          {
            dispatchId: 'ctx_direct_1',
            state: 'working',
            liveness: 'live',
            agent: 'codex',
            workspace: 'repo-ml::/home/worker/orca/workspaces/ml/train-1'
          }
        ]
      }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  // Laptop has no SSH access to gpu-node -> metricsRunner returns null for all remote hosts
  const mockMetrics: MetricsRunner = async (hostId) => {
    if (hostId !== 'local') return null
    return { cpuPct: 14, ramPct: 40, ramUsedGb: 12, ramTotalGb: 32, diskPct: 50, diskFreeGb: 200, load1: 1.2, cores: 12, osName: 'macOS', gpu: null }
  }

  let inspectCalls: Array<{ baseUrl: string; host?: string | null; dispatchId?: string | null }> = []
  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot(target) {
      if (target.baseUrl !== 'http://100.80.1.2:19768') return null
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: { cpuPct: 22, ramPct: 55, ramUsedGb: 8.8, ramTotalGb: 16, diskPct: 60, diskFreeGb: 90, load1: 1.4, cores: 10, osName: 'macOS', gpu: null },
          bots: [{ id: 'b-ml', name: 'Alpha Delivery', agent: 'codex' }],
          worktrees: [
            { worktreeId: 'folder:alpha-del', repo: 'Bots', bot: 'Alpha Delivery', botHome: true, status: 'working', lastActivityAt: now }
          ],
          dispatches: [
            { bot: 'Alpha Delivery', dispatchId: 'ctx_direct_1', server: 'gpu-node', title: 'Train vision head', state: 'running', startedAt: now - 5_000 }
          ]
        },
        children: [
          {
            env: { id: 'c-gpu-hub', name: 'gpu-box-alias', endpoints: [{ endpoint: 'ws://100.80.2.10:6768' }] },
            envName: 'gpu-box-alias',
            ok: true,
            workers: [
              { dispatchId: 'ctx_direct_1', state: 'working', liveness: 'live', agent: 'codex', workspace: 'repo-ml::/home/worker/orca/workspaces/ml/train-1' },
              { dispatchId: 'ctx_relayed_extra', state: 'succeeded', liveness: 'exited', agent: 'antigravity', workspace: 'repo-ml::/home/worker/orca/workspaces/ml/eval-2' }
            ],
            remotePs: [
              { worktreeId: 'repo-ml::/home/worker/orca/workspaces/ml/train-1', repo: 'ml', displayName: 'train-1', path: '/home/worker/orca/workspaces/ml/train-1', status: 'working', lastActivityAt: now }
            ],
            dispatches: [
              { bot: 'Alpha Delivery', dispatchId: 'ctx_relayed_extra', server: 'gpu-box-alias', title: 'Eval checkpoint', state: 'completed', startedAt: now - 30_000 }
            ],
            needsYou: [
              { id: 'ny-gpu-1', number: 77, bot: 'Alpha Delivery', status: 'needs_you', title: 'Approve GPU checkpoint upload', question: 'Upload weights?', updatedAt: now }
            ],
            metrics: {
              cpuPct: 48, ramPct: 42, ramUsedGb: 26, ramTotalGb: 64, diskPct: 35, diskFreeGb: 500, load1: 4.1, cores: 24, osName: 'Linux',
              gpu: { name: 'RTX 4070', utilPct: 72, vramUsedMiB: 6400, vramTotalMiB: 12282, tempC: 61, powerW: 145 }
            }
          }
        ]
      }
    },
    async activateWorktree() { return false },
    async inspectSession(target, payload) {
      inspectCalls.push({ baseUrl: target.baseUrl, host: payload.host, dispatchId: payload.dispatchId })
      return { ok: true, workerShow: null, terminalTail: [], terminalStatus: null, botChats: [], worktreeExists: true }
    }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, undefined, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  const snap = await worker.request('hq.getSnapshot')

  // Matched by endpoint IP 100.80.2.10 -> enriched in place (no duplicate gpu-box-alias card!)
  assert.equal(snap.hosts.length, 3)
  const gpuHost = snap.hosts.find((h) => h.id === 'gpu-node')
  assert.ok(gpuHost)
  assert.equal(gpuHost?.online, true)
  assert.equal(gpuHost?.metrics?.cpuPct, 48)
  assert.equal(gpuHost?.metrics?.gpu?.name, 'RTX 4070')
  assert.equal(gpuHost?.role.includes('VIA'), false)

  // Merged workers (deduped ctx_direct_1 + added ctx_relayed_extra) with dispatchId & liveness populated
  const gpuWorkers = snap.workers.filter((w) => w.host === 'gpu-node')
  assert.equal(gpuWorkers.length, 2)
  const liveW = gpuWorkers.find((w) => w.dispatchId === 'ctx_direct_1')
  const doneW = gpuWorkers.find((w) => w.dispatchId === 'ctx_relayed_extra')
  assert.equal(liveW?.liveness, 'live')
  assert.equal(doneW?.liveness, 'exited')
  assert.equal(doneW?.bot, 'Alpha Delivery')

  // Merged needsYou from Hub Relay child
  assert.equal(snap.summary.needsYouCount, 1)
  assert.equal(snap.needsYou?.[0].number, 77)

  // Enriched direct host wired into hubHttpByHost for inspectSession
  await worker.request('hq.inspectSession', { kind: 'worker', host: 'gpu-node', dispatchId: 'ctx_direct_1' })
  assert.equal(inspectCalls.length, 1)
  assert.equal(inspectCalls[0].baseUrl, 'http://100.80.1.2:19768')
  assert.equal(inspectCalls[0].host, 'gpu-node')

  // hostMatches resolves runtime:<env.id> AND runtime:<runtimeId> to targetHost='gpu-node' by title+host
  const jumpById = await worker.request('hq.openSession', {
    title: 'train-1',
    host: 'gpu-node'
  })
  assert.equal(jumpById.opened, true)
  assert.equal(openedIds[0], 'runtime:env-gpu-uuid:repo-ml::/home/worker/orca/workspaces/ml/train-1')

  const jumpByRuntimeId = await worker.request('hq.openSession', {
    title: 'eval-2',
    host: 'gpu-node'
  })
  assert.equal(jumpByRuntimeId.opened, true)
  assert.equal(openedIds[1], 'runtime:rt-gpu-99:repo-ml::/home/worker/orca/workspaces/ml/eval-2')

  await worker.deactivate()
})

test('hq.inspectSession works via HTTP Hub Relay (archived worker, live relayed worker, Bot card, non-misleading openSession, and wallboard route)', async () => {
  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const now = Date.now()
  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] },
          { id: 'env-direct-only', name: 'direct-worker-node', endpoints: [{ endpoint: 'ws://192.168.50.10:6768' }] }
        ]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'activate') {
      return null
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-show' && args.includes('direct-worker-node')) {
      return {
        dispatchId: 'ctx_direct_cross',
        taskId: 'task_cross_1',
        runId: 'run_cross_1',
        state: 'working',
        stage: 'coding',
        liveness: 'live',
        terminal: 'term_cross_1',
        terminalState: 'running',
        workspace: '/home/worker/cross-repo'
      }
    }
    if (args[0] === 'terminal' && args[1] === 'read' && args.includes('direct-worker-node')) {
      return { terminal: { status: 'running', tail: ['[direct] compiling...'] } }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot() {
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: null,
          bots: [{ id: 'b-del', name: 'Alpha Delivery', agent: 'codex' }],
          worktrees: [
            { worktreeId: 'folder:alpha-del', repo: 'Bots', bot: 'Alpha Delivery', botHome: true, status: 'idle', lastActivityAt: now }
          ],
          dispatches: [
            { bot: 'Alpha Delivery', dispatchId: 'ctx_arch_1', server: 'qa-box', title: 'Archived audit', state: 'completed', startedAt: now - 60_000 },
            { bot: 'Alpha Delivery', dispatchId: 'ctx_live_1', server: 'qa-box', title: 'Live soak test', state: 'running', startedAt: now - 5_000 }
          ]
        },
        children: [
          {
            env: { id: 'c-qa', name: 'qa-box' },
            envName: 'qa-box',
            ok: true,
            workers: [
              { dispatchId: 'ctx_arch_1', state: 'succeeded', liveness: 'exited', agent: 'codex', workspace: 'r1::/work/qa/arch-1' },
              { dispatchId: 'ctx_live_1', state: 'working', liveness: 'live', agent: 'codex', terminal: 'term_live_qa', workspace: 'r1::/work/qa/live-1' }
            ],
            remotePs: [],
            metrics: null
          }
        ]
      }
    },
    async activateWorktree() { return false },
    async inspectSession(_target, payload) {
      if (payload.dispatchId === 'ctx_arch_1') {
        return {
          ok: true,
          workerShow: {
            dispatchId: 'ctx_arch_1',
            taskId: 'task_arch_1',
            runId: 'run_1',
            state: 'succeeded',
            stage: 'completed',
            liveness: 'exited',
            terminal: 'term_old',
            terminalState: 'released',
            workspace: '/work/qa/arch-1',
            waitingOnHuman: null,
            coordinatedFrom: 'hub-mac'
          },
          terminalTail: [],
          terminalStatus: null,
          botChats: [
            {
              id: 'chat_1',
              title: 'Alpha Delivery Home',
              lastActivityAt: now - 10_000,
              lastAsked: 'Run full QA pass on v0.5.1',
              lastSaid: 'Completed QA pass with 0 failures.',
              home: true
            }
          ],
          worktreeExists: false
        }
      }
      if (payload.dispatchId === 'ctx_live_1') {
        return {
          ok: true,
          workerShow: {
            dispatchId: 'ctx_live_1',
            taskId: 'task_live_1',
            runId: 'run_2',
            state: 'working',
            stage: 'executing',
            liveness: 'live',
            terminal: 'term_live_qa',
            terminalState: 'running',
            workspace: '/work/qa/live-1',
            waitingOnHuman: null,
            coordinatedFrom: 'hub-mac'
          },
          terminalTail: ['[qa] running integration suite...', '[qa] 14/14 passing'],
          terminalStatus: 'running',
          botChats: [],
          worktreeExists: true
        }
      }
      if (payload.botName === 'Alpha Delivery') {
        return {
          ok: true,
          workerShow: null,
          terminalTail: [],
          terminalStatus: null,
          botChats: [
            {
              id: 'chat_1',
              title: 'Alpha Delivery Home',
              lastActivityAt: now - 10_000,
              lastAsked: 'Ship v0.5.1',
              lastSaid: 'Dispatching QA worker now.',
              home: true
            }
          ],
          worktreeExists: null
        }
      }
      return { ok: true, workerShow: null, terminalTail: [], terminalStatus: null, botChats: [], worktreeExists: null }
    }
  }

  const mockWallOpener: WallOpener = async () => true
  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, mockWallOpener, undefined, mockHubHttp),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  await worker.request('hq.getSnapshot')

  // 1. Non-misleading hq.openSession reasons when unresolved
  const openArch = await worker.request('hq.openSession', {
    workspaceId: 'r1::/work/qa/arch-1',
    workspacePath: '/work/qa/arch-1',
    host: 'qa-box',
    title: 'arch-1'
  })
  assert.equal(openArch.opened, false)
  assert.equal(openArch.reason, 'archived_worktree')
  assert.match(openArch.detail, /archived/i)

  const openRelayed = await worker.request('hq.openSession', {
    workspaceId: 'r1::/work/qa/live-1',
    workspacePath: '/work/qa/live-1',
    host: 'qa-box',
    title: 'live-1'
  })
  assert.equal(openRelayed.opened, false)
  assert.equal(openRelayed.reason, 'not_paired_locally')
  assert.match(openRelayed.detail, /relayed/i)

  const openBot = await worker.request('hq.openSession', {
    workspaceId: 'folder:alpha-del',
    botName: 'Alpha Delivery',
    host: 'hub-mac'
  })
  assert.equal(openBot.opened, false)
  assert.equal(openBot.reason, 'bot_chat_unavailable')

  // 2. Inspect archived worker -> archived_worktree + workerShow + parent botChats
  const inspArch = await worker.request('hq.inspectSession', {
    kind: 'worker',
    host: 'qa-box',
    dispatchId: 'ctx_arch_1',
    botName: 'Alpha Delivery'
  })
  assert.equal(inspArch.ok, true)
  assert.equal(inspArch.reason, 'archived_worktree')
  assert.equal(inspArch.worktreeExists, false)
  assert.equal(inspArch.workerShow?.taskId, 'task_arch_1')
  assert.equal(inspArch.botChats.length, 1)
  assert.equal(inspArch.botChats[0].title, 'Alpha Delivery Home')
  assert.equal(inspArch.cliHint, 'orca orchestration worker-show --environment qa-box --dispatch ctx_arch_1')

  // 3. Inspect live relayed worker -> not_paired_locally + terminalTail
  const inspLive = await worker.request('hq.inspectSession', {
    kind: 'worker',
    host: 'qa-box',
    dispatchId: 'ctx_live_1',
    terminalId: 'term_live_qa'
  })
  assert.equal(inspLive.ok, true)
  assert.equal(inspLive.reason, 'not_paired_locally')
  assert.equal(inspLive.pairedLocally, false)
  assert.equal(inspLive.terminalStatus, 'running')
  assert.deepEqual(inspLive.terminalTail, ['[qa] running integration suite...', '[qa] 14/14 passing'])

  // 4. Inspect Bot card -> bot_chat_unavailable + botChats + --environment bot CLI hint
  const inspBot = await worker.request('hq.inspectSession', {
    kind: 'bot',
    host: 'hub-mac',
    botName: 'Alpha Delivery'
  })
  assert.equal(inspBot.ok, true)
  assert.equal(inspBot.reason, 'bot_chat_unavailable')
  assert.equal(inspBot.botChats.length, 1)
  assert.equal(inspBot.cliHint, 'orca bot chats --environment hub-mac --bot "Alpha Delivery"')

  // 4b. Cross-hub Bot Chats: direct-paired compute server without relay STILL fetches parent Bot chats from hub-mac relay
  const inspCrossHub = await worker.request('hq.inspectSession', {
    kind: 'worker',
    host: 'direct-worker-node',
    dispatchId: 'ctx_direct_cross',
    botName: 'Alpha Delivery'
  })
  assert.equal(inspCrossHub.ok, true)
  assert.equal(inspCrossHub.reason, 'live_remote')
  assert.equal(inspCrossHub.pairedLocally, true)
  assert.equal(inspCrossHub.workerShow?.taskId, 'task_cross_1')
  assert.deepEqual(inspCrossHub.terminalTail, ['[direct] compiling...'])
  assert.equal(inspCrossHub.botChats.length, 1)
  assert.equal(inspCrossHub.botChats[0].title, 'Alpha Delivery Home')

  // 5. Wallboard POST /api/inspect-session route works end-to-end
  const wall = await worker.request('hq.openFullscreenWall')
  assert.ok(wall.url)
  const parsedUrl = new URL(wall.url!)
  const token = parsedUrl.searchParams.get('token') || ''
  const baseUrl = `${parsedUrl.protocol}//${parsedUrl.host}`
  const http = await import('node:http')
  const wallInsp = await new Promise<{ status: number; json: { ok: boolean; reason: string; terminalTail: string[] } }>((resolve, reject) => {
    const payload = JSON.stringify({ kind: 'worker', host: 'qa-box', dispatchId: 'ctx_live_1', terminalId: 'term_live_qa' })
    const req = http.request(
      `${baseUrl}/api/inspect-session?token=${encodeURIComponent(token)}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(payload, 'utf8')) } },
      (res) => {
        let raw = ''
        res.on('data', (c) => { raw += String(c) })
        res.on('end', () => resolve({ status: res.statusCode || 0, json: JSON.parse(raw) }))
      }
    )
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
  assert.equal(wallInsp.status, 200)
  assert.equal(wallInsp.json.ok, true)
  assert.equal(wallInsp.json.reason, 'not_paired_locally')
  assert.equal(wallInsp.json.terminalTail.length, 2)

  await worker.deactivate()
})

test('hq.inspectSession falls back to direct CLI calls when no HTTP Hub Relay is configured', async () => {
  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const cliCalls: string[] = []
  const now = Date.now()
  const mockCli: CliRunner = async (args) => {
    cliCalls.push(args.join(' '))
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-dev', name: 'dev-linux', endpoints: [{ endpoint: 'ws://192.168.1.50:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list' && !args.includes('--environment')) {
      return {
        bots: [{ id: 'b-local', name: 'Orion Copilot', agent: 'antigravity', chats: { count: 2 } }]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && !args.includes('--environment')) {
      return {
        worktrees: [
          { worktreeId: 'folder:orion', repo: 'Bots', bot: 'Orion Copilot', botHome: true, status: 'idle', lastActivityAt: now }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-show') {
      return {
        dispatchId: 'ctx_cli_9',
        taskId: 'task_cli_9',
        runId: 'run_cli_9',
        state: 'working',
        stage: 'testing',
        liveness: 'live',
        terminal: 'term_cli_9',
        terminalState: 'running',
        workspace: '/home/dev/workspaces/demo',
        waitingOnHuman: null,
        coordinatedFrom: 'local'
      }
    }
    if (args[0] === 'terminal' && args[1] === 'read') {
      // Simulate --screen returning empty tail, verifying automatic fallback without --screen
      if (args.includes('--screen')) {
        return { terminal: { status: 'running', tail: [] } }
      }
      return {
        terminal: {
          status: 'running',
          tail: ['', 'Building project...', 'All 12 unit tests passed!']
        }
      }
    }
    if (args[0] === 'bot' && args[1] === 'chats') {
      return {
        chats: [
          { id: 'c-closed', title: 'Old Closed Chat', closed: true, lastActivityAt: now, lastAsked: 'old', lastSaid: 'old' },
          { id: 'c-older', title: 'Older Chat', closed: false, lastActivityAt: now - 50_000, lastAsked: 'check logs', lastSaid: 'logs clean' },
          { id: 'c-newest', title: 'Home Chat', closed: false, home: true, lastActivityAt: now - 5_000, lastAsked: 'deploy build', lastSaid: 'build running on dev-linux' }
        ]
      }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, undefined, async () => null, noopHubRelay),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })
  await worker.request('hq.getSnapshot')

  const res = await worker.request('hq.inspectSession', {
    kind: 'worker',
    host: 'dev-linux',
    dispatchId: 'ctx_cli_9',
    botName: 'Orion Copilot'
  })

  assert.equal(res.ok, true)
  assert.equal(res.reason, 'live_remote')
  assert.equal(res.pairedLocally, true)
  assert.equal(res.workerShow?.taskId, 'task_cli_9')
  assert.equal(res.terminalStatus, 'running')
  assert.deepEqual(res.terminalTail, ['Building project...', 'All 12 unit tests passed!'])
  assert.equal(res.botChats.length, 2)
  assert.equal(res.botChats[0].id, 'c-newest')
  assert.equal(res.botChats[0].home, true)
  assert.ok(cliCalls.some((c) => c.includes('orchestration worker-show --dispatch ctx_cli_9 --environment dev-linux')))
  assert.ok(cliCalls.some((c) => c.includes('terminal read --terminal term_cli_9 --environment dev-linux --screen')))
  assert.ok(cliCalls.some((c) => c.includes('terminal read --terminal term_cli_9 --environment dev-linux --limit 60')))
  assert.ok(cliCalls.some((c) => c.includes('bot chats --bot Orion Copilot')))

  await worker.deactivate()
})

test('verifies hub-relay.mjs and panel.html contracts for Session Inspector endpoint, sanitization, drawer UI, and fallback wiring', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')

  const relayPath = fileURLToPath(new URL('../scripts/hub-relay.mjs', import.meta.url).href)
  const relaySource = await fs.readFile(relayPath, 'utf8')
  assert.match(relaySource, /pathname === '\/v1\/inspect-session' && req\.method === 'POST'/)
  assert.match(relaySource, /\/\[\^?\\x00-\\x1f\\x7f\]\//)
  assert.match(relaySource, /'orchestration', 'worker-show', '--dispatch', dispatchId/)
  assert.match(relaySource, /'terminal', 'read', '--terminal', effTerm/)
  assert.match(relaySource, /'bot', 'chats', '--bot', botName, '--json'/)
  assert.match(relaySource, /workerShow\?\.liveness !== 'exited'/)
  assert.match(relaySource, /workerShow\?\.terminalState !== 'released'/)

  const panelPath = fileURLToPath(new URL('./panel.html', import.meta.url).href)
  const panelHtml = await fs.readFile(panelPath, 'utf8')
  assert.match(panelHtml, /'hq\.inspectSession':\s*'\/api\/inspect-session'/)
  assert.match(panelHtml, /id="siOverlay"/)
  assert.match(panelHtml, /id="siDrawer"/)
  assert.match(panelHtml, /class="ws-inspect"/)
  assert.match(panelHtml, /class="bot-inspect"/)
  assert.match(panelHtml, /data-dispatch-id=/)
  assert.match(panelHtml, /data-worker-state=/)
  assert.match(panelHtml, /data-worker-agent=/)
  assert.match(panelHtml, /data-worker-branch=/)
  assert.match(panelHtml, /data-worker-session-title=/)
  assert.match(panelHtml, /apiRequest\('hq\.inspectSession', inspectInput\)/)
  assert.match(panelHtml, /LIVE TERMINAL TAIL/)
  assert.match(panelHtml, /BOT LATEST CHATS/)
  assert.match(panelHtml, /openSessionInspector\(buildWorkerInspectInput\(wEl\), payload\)/)
  assert.match(panelHtml, /openSessionInspector\(buildBotInspectInput\(bEl\), null\)/)
})

test('deduplicates self-host Hub Relay children by local network IP, preserves mirrored botHome ownership, folds local workers/dispatches, and resolves aliases', async () => {
  const makeDirectOrcaApi = (results: Record<string, unknown>) =>
    ({
      host: {
        call: async (method: string) => results[method] ?? null
      },
      panels: { handle() {}, post() {} },
      commands: { register() {} },
      events: { on() {} },
      log() {}
    }) as unknown as Parameters<typeof main.collectHqSnapshot>[0]

  const now = Date.now()
  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.80.1.2:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list' && !args.includes('--environment')) {
      return {
        bots: [
          { id: 'b-pinned-local', name: 'Pinned Local Bot', agent: 'opencode', chats: { count: 1 } }
        ]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && !args.includes('--environment')) {
      return {
        worktrees: [
          {
            worktreeId: 'folder:pinned-local',
            repo: 'Bots',
            bot: 'Pinned Local Bot',
            botHome: true,
            status: 'idle',
            lastActivityAt: now - 5_000
          },
          {
            worktreeId: 'repo-a::/work/local/already-in-ps',
            repo: 'repo-a',
            displayName: 'already-in-ps',
            path: '/work/local/already-in-ps',
            status: 'active',
            lastActivityAt: now - 8_000
          }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list' && !args.includes('--environment')) {
      return { workers: [] }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  const mockMetrics: MetricsRunner = async (hostId) => {
    if (hostId !== 'local') return null
    return { cpuPct: 18, ramPct: 44, ramUsedGb: 16, ramTotalGb: 36, diskPct: 48, diskFreeGb: 400, load1: 1.5, cores: 14, osName: 'macOS', gpu: null }
  }

  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot() {
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: { cpuPct: 22, ramPct: 51, ramUsedGb: 8.2, ramTotalGb: 16, diskPct: 60, diskFreeGb: 90, load1: 1.1, cores: 10, osName: 'macOS', gpu: null },
          bots: [
            { id: 'b-hub-del', name: 'Hub Delivery', agent: 'codex' },
            { id: 'b-hub-qa', name: 'Hub QA', agent: 'antigravity' }
          ],
          worktrees: [
            {
              worktreeId: 'folder:hub-del',
              repo: 'Bots',
              bot: 'Hub Delivery',
              botHome: true,
              status: 'working',
              lastActivityAt: now - 2_000
            },
            {
              worktreeId: 'folder:hub-qa',
              repo: 'Bots',
              bot: 'Hub QA',
              botHome: true,
              status: 'idle',
              lastActivityAt: now - 3_000
            },
            {
              // Mirrored botHome on Hub pointing via runtime:env-m4-id to the viewing laptop
              worktreeId: 'folder:local-helper',
              hostId: 'runtime:env-m4-id',
              repo: 'Bots',
              bot: 'Local Helper Bot',
              botHome: true,
              status: 'working',
              lastActivityAt: now
            },
            {
              // Mirrored botHome row without hostId must NOT steal Pinned Local Bot from localBotHomes
              worktreeId: 'folder:pinned-local',
              repo: 'Bots',
              bot: 'Pinned Local Bot',
              botHome: true,
              status: 'idle',
              lastActivityAt: now + 10_000
            },
            {
              // Mirrored worktree on Hub belonging to laptop-m4 must NOT appear on hub-mac
              worktreeId: 'repo-b::/work/local/relayed-only',
              hostId: 'runtime:env-m4-id',
              repo: 'repo-b',
              displayName: 'relayed-only',
              path: '/work/local/relayed-only',
              status: 'working',
              lastActivityAt: now - 3_000
            }
          ],
          dispatches: [
            {
              bot: 'Hub Delivery',
              dispatchId: 'ctx_m4_dup',
              server: 'laptop-m4',
              title: 'Live dispatch to laptop',
              state: 'running',
              startedAt: now - 10_000
            },
            {
              bot: 'Hub QA',
              dispatchId: 'ctx_m4_done',
              server: 'laptop-m4',
              title: 'Recent QA check on laptop',
              state: 'completed',
              startedAt: now - 60_000
            }
          ]
        },
        children: [
          {
            env: {
              id: 'env-m4-id',
              runtimeId: 'rt-m4-99',
              name: 'laptop-m4',
              endpoints: [{ endpoint: 'ws://100.64.9.44:6768' }]
            },
            envName: 'laptop-m4',
            ok: true,
            workers: [
              {
                dispatchId: 'ctx_m4_dup',
                state: 'working',
                liveness: 'live',
                agent: 'codex',
                terminal: 'term_m4_dup',
                workspace: 'repo-a::/work/local/already-in-ps'
              },
              {
                dispatchId: 'ctx_m4_only',
                state: 'working',
                liveness: 'live',
                agent: 'antigravity/gemini-4-neon',
                terminal: 'term_m4_only',
                workspace: 'repo-b::/work/local/relayed-only'
              },
              {
                dispatchId: 'ctx_m4_done',
                state: 'succeeded',
                liveness: 'exited',
                agent: 'codex',
                workspace: 'repo-c::/work/local/relayed-done'
              }
            ],
            remotePs: [],
            bots: [
              { id: 'b-local-helper', name: 'Local Helper Bot', agent: 'antigravity' }
            ],
            dispatches: [
              {
                bot: 'Local Helper Bot',
                dispatchId: 'ctx_m4_only',
                server: 'local',
                title: 'Local relayed worker task',
                state: 'running',
                startedAt: now - 5_000
              }
            ],
            needsYou: [
              {
                id: 'ny-self-1',
                number: 512,
                bot: 'Local Helper Bot',
                status: 'needs_you',
                title: 'Approve local build',
                question: 'Proceed on laptop?',
                updatedAt: now - 1_000
              }
            ],
            metrics: null
          },
          {
            env: {
              id: 'env-gpu-id',
              name: 'gpu-box',
              endpoints: [{ endpoint: 'ws://100.64.9.99:6768' }]
            },
            envName: 'gpu-box',
            ok: true,
            workers: [],
            remotePs: [],
            metrics: {
              cpuPct: 31, ramPct: 40, ramUsedGb: 12, ramTotalGb: 32, diskPct: 30, diskFreeGb: 200, load1: 1.8, cores: 16, osName: 'Linux',
              gpu: { name: 'RTX 4070', utilPct: 20, vramUsedMiB: 1024, vramTotalMiB: 12282, tempC: 44, powerW: 38 }
            }
          }
        ]
      }
    },
    async activateWorktree() { return false }
  }

  const hostAliases = new Map<string, Set<string>>()
  const orcaApi = makeDirectOrcaApi({
    'settings.get': { settings: {} },
    'workspace.list': { workspaces: [], truncated: false }
  })

  const snap = await main.collectHqSnapshot(
    orcaApi,
    mockCli,
    mockMetrics,
    [],
    async () => null,
    undefined,
    mockHubHttp,
    undefined,
    hostAliases,
    undefined,
    new Set(['100.64.9.44'])
  )

  // 1. No duplicate laptop-m4 ghost host card (only local + hub-mac + real remote gpu-box)
  assert.deepEqual(snap.hosts.map((h) => h.id).sort(), ['gpu-box', 'hub-mac', 'local'])
  assert.equal(snap.hosts.some((h) => h.id === 'laptop-m4'), false)

  // 2. Host aliases for 'local' include laptop-m4, env-m4-id, rt-m4-99, and 100.64.9.44
  const localAliases = hostAliases.get('local')
  assert.ok(localAliases?.has('laptop-m4'))
  assert.ok(localAliases?.has('env-m4-id'))
  assert.ok(localAliases?.has('rt-m4-99'))
  assert.ok(localAliases?.has('100.64.9.44'))

  // 3. Local Helper Bot & Pinned Local Bot both stay strictly owned by 'local'
  const localHelper = snap.bots.find((b) => b.name === 'Local Helper Bot')
  assert.equal(localHelper?.botHost, 'local')
  const pinnedLocal = snap.bots.find((b) => b.name === 'Pinned Local Bot')
  assert.equal(pinnedLocal?.botHost, 'local')

  // 4. Relayed workers folded into 'local' without duplicating local worktree ps
  const localWorkers = snap.workers.filter((w) => w.host === 'local')
  assert.equal(localWorkers.length, 3)
  assert.equal(snap.workers.filter((w) => w.workspaceId === 'repo-a::/work/local/already-in-ps').length, 1)
  assert.equal(snap.workers.some((w) => w.host === 'laptop-m4'), false)
  assert.equal(snap.workers.some((w) => w.host === 'hub-mac'), false)

  const dupW = localWorkers.find((w) => w.workspaceId === 'repo-a::/work/local/already-in-ps')
  assert.equal(dupW?.dispatchId, 'ctx_m4_dup')
  assert.equal(dupW?.liveness, 'live')
  assert.equal(dupW?.state, 'working')
  assert.equal(dupW?.bot, 'Hub Delivery')
  assert.equal(dupW?.terminalId, 'term_m4_dup')

  const onlyW = localWorkers.find((w) => w.dispatchId === 'ctx_m4_only')
  assert.equal(onlyW?.host, 'local')
  assert.equal(onlyW?.state, 'working')
  assert.equal(onlyW?.liveness, 'live')
  assert.equal(onlyW?.bot, 'Local Helper Bot')
  assert.equal(onlyW?.sessionTitle, 'Local relayed worker task')

  const doneW = localWorkers.find((w) => w.dispatchId === 'ctx_m4_done')
  assert.equal(doneW?.host, 'local')
  assert.equal(doneW?.state, 'succeeded')
  assert.equal(doneW?.liveness, 'exited')
  assert.equal(doneW?.bot, 'Hub QA')

  // 5. Hub dispatches targeting server='laptop-m4' resolve to 'local'
  const hubDel = snap.bots.find((b) => b.name === 'Hub Delivery')
  assert.equal(hubDel?.botHost, 'hub-mac')
  assert.ok(hubDel?.activeHosts?.includes('local'))

  const hubQa = snap.bots.find((b) => b.name === 'Hub QA')
  assert.equal(hubQa?.botHost, 'hub-mac')
  assert.ok(hubQa?.recentHosts?.includes('local'))

  // 6. Self-relayed Needs You folded under host 'local'
  assert.equal(snap.needsYou?.some((ny) => ny.number === 512 && ny.host === 'local'), true)

  // 7. SSH Hub Relay path also deduplicates self-IP child without creating a ghost card
  const sshAliases = new Map<string, Set<string>>()
  const sshRelayCli: RelayCliRunner = async (_hubSsh, args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-m4-ssh', name: 'laptop-m4-ssh', endpoints: [{ endpoint: 'ws://100.64.9.44:6768' }] },
          { id: 'env-qa-ssh', name: 'qa-box', endpoints: [{ endpoint: 'ws://100.64.9.88:6768' }] }
        ]
      }
    }
    return { workers: [], worktrees: [] }
  }
  const sshOrcaApi = makeDirectOrcaApi({
    'settings.get': { settings: { sshTargets: 'hub-mac=hubuser@100.80.1.2' } },
    'workspace.list': { workspaces: [], truncated: false }
  })
  const sshSnap = await main.collectHqSnapshot(
    sshOrcaApi,
    mockCli,
    async () => ({ cpuPct: 10, ramPct: 30, ramUsedGb: 8, ramTotalGb: 32, diskPct: 40, diskFreeGb: 200, load1: 1.0, cores: 10, osName: 'macOS', gpu: null }),
    [],
    sshRelayCli,
    undefined,
    noopHubRelay,
    undefined,
    sshAliases,
    undefined,
    new Set(['100.64.9.44'])
  )
  assert.deepEqual(sshSnap.hosts.map((h) => h.id).sort(), ['hub-mac', 'local', 'qa-box'])
  assert.equal(sshSnap.hosts.some((h) => h.id === 'laptop-m4-ssh'), false)
  assert.ok(sshAliases.get('local')?.has('laptop-m4-ssh'))
  assert.ok(sshAliases.get('local')?.has('env-m4-ssh'))
})

test('compactHostBadge and routeBadgeForBot produce crisp, distinguishable badges in panel.html', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const panelPath = fileURLToPath(new URL('./panel.html', import.meta.url).href)
  const panelHtml = await fs.readFile(panelPath, 'utf8')

  const extractFn = (source: string, fnName: string): string => {
    const start = source.indexOf(`function ${fnName}(`)
    assert.ok(start >= 0, `Missing function ${fnName} in panel.html`)
    let depth = 0
    let bodyStarted = false
    for (let i = start; i < source.length; i++) {
      const ch = source[i]
      if (ch === '{') {
        depth += 1
        bodyStarted = true
      } else if (ch === '}') {
        depth -= 1
        if (bodyStarted && depth === 0) {
          return source.slice(start, i + 1)
        }
      }
    }
    throw new Error(`Unterminated function ${fnName}`)
  }

  const hostShortSrc = extractFn(panelHtml, 'hostShort')
  const compactSrc = extractFn(panelHtml, 'compactHostBadge')
  const routeBadgeSrc = extractFn(panelHtml, 'routeBadgeForBot')

  const buildHelpers = new Function(
    'snap',
    `${hostShortSrc}\n${compactSrc}\n${routeBadgeSrc}\nreturn { compactHostBadge, routeBadgeForBot };`
  ) as (snap: unknown) => {
    compactHostBadge: (label: string) => string
    routeBadgeForBot: (b: Record<string, unknown>) => { text: string; cls: string }
  }

  const mockSnap = {
    controlHostId: 'hub-mac',
    controlHostLabel: 'MAC-MINI-HUB',
    hosts: [
      { id: 'local', label: 'DEV-MACBOOK', isControlPlane: false, metrics: null },
      { id: 'hub-mac', label: 'MAC-MINI-HUB', isControlPlane: true, metrics: null },
      { id: 'm1-node', label: 'MACBOOK-PRO-M1', isControlPlane: false, metrics: null },
      { id: 'm4-node', label: 'MACBOOK-PRO-M4', isControlPlane: false, metrics: null },
      { id: 'gpu-node', label: 'GPU-BOX', isControlPlane: false, metrics: { gpu: { name: 'RTX 4070' } } },
      { id: 'qa-node', label: 'QA-BOX', isControlPlane: false, metrics: null }
    ]
  }

  const { compactHostBadge, routeBadgeForBot } = buildHelpers(mockSnap)

  assert.equal(compactHostBadge('MACBOOK-PRO-M1'), 'M1')
  assert.equal(compactHostBadge('MACBOOK-PRO-M4'), 'M4')
  assert.equal(compactHostBadge('WORKSTATION-M2'), 'M2')
  assert.equal(compactHostBadge('NODE-GPU2'), 'GPU2')
  assert.equal(compactHostBadge('MAC-MINI-HUB'), 'MINI')
  assert.equal(compactHostBadge('MAC-STUDIO-1'), 'STUDIO')
  assert.equal(compactHostBadge('DEV-MACBOOK'), 'MAC')
  assert.ok(['GPU', 'GPUBOX'].includes(compactHostBadge('GPU-BOX')))

  assert.deepEqual(
    routeBadgeForBot({ needsYouCount: 1, state: 'idle', botHost: 'hub-mac', primaryHost: 'hub-mac' }),
    { text: '! NEED ME', cls: 'need' }
  )
  assert.deepEqual(
    routeBadgeForBot({ state: 'working', activeDispatchCount: 2, botHost: 'hub-mac', primaryHost: 'm4-node' }),
    { text: '2W LIVE', cls: 'live' }
  )
  assert.deepEqual(
    routeBadgeForBot({ state: 'idle', role: 'delivery', botHost: 'hub-mac', primaryHost: 'gpu-node' }),
    { text: '→GPU', cls: 'gpu' }
  )
  assert.deepEqual(
    routeBadgeForBot({ state: 'idle', role: 'qa', botHost: 'hub-mac', primaryHost: 'qa-node' }),
    { text: '→QA', cls: 'qa' }
  )
  assert.deepEqual(
    routeBadgeForBot({ state: 'idle', role: 'delivery', botHost: 'hub-mac', primaryHost: 'm1-node' }),
    { text: '→M1', cls: 'qa' }
  )
  assert.deepEqual(
    routeBadgeForBot({ state: 'idle', role: 'delivery', botHost: 'hub-mac', primaryHost: 'm4-node' }),
    { text: '→M4', cls: 'qa' }
  )
  assert.deepEqual(
    routeBadgeForBot({ state: 'idle', role: 'delivery', botHost: 'hub-mac', primaryHost: 'hub-mac' }),
    { text: '@MINI', cls: '' }
  )
  assert.deepEqual(
    routeBadgeForBot({ state: 'idle', role: 'delivery', botHost: 'local', primaryHost: 'local' }),
    { text: '@MAC', cls: '' }
  )
  assert.deepEqual(
    routeBadgeForBot({ state: 'idle', role: 'delivery', botHost: 'm1-node', primaryHost: 'm1-node' }),
    { text: '@M1', cls: '' }
  )
})

test('single-flight refreshAndBroadcast prevents overlapping sweeps, preserves live hubHttpByHost mid-flight and on error, and recovers cleanly', async () => {
  const host = mockHost({
    results: {
      'settings.get': {
        settings: {
          hubRelays: 'hub-mac=http://100.64.10.1:19768#tok-single-flight'
        }
      },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  let inflightSweeps = 0
  let maxConcurrentSweeps = 0
  let sweepCount = 0
  let failNextSweep = false
  let releaseGate: (() => void) | null = null
  let gatePromise: Promise<void> | null = null

  const armGate = () => {
    gatePromise = new Promise<void>((resolve) => {
      releaseGate = resolve
    })
  }

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      sweepCount += 1
      inflightSweeps += 1
      if (inflightSweeps > maxConcurrentSweeps) maxConcurrentSweeps = inflightSweeps
      try {
        if (gatePromise) {
          const p = gatePromise
          gatePromise = null
          await p
        }
        if (failNextSweep) {
          failNextSweep = false
          throw new Error('simulated transient cli failure')
        }
        return {
          environments: [
            { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.64.10.1:6768' }] }
          ]
        }
      } finally {
        inflightSweeps -= 1
      }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  let activatedCount = 0
  const mockHubHttp: HubRelayClient = {
    async fetchSnapshot() {
      return {
        ok: true,
        host: {
          hostname: 'hub-mac',
          metrics: { cpuPct: 12, ramPct: 30, ramUsedGb: 5, ramTotalGb: 16, diskPct: 40, diskFreeGb: 100, load1: 0.9, cores: 8, osName: 'macOS', gpu: null }
        },
        children: [
          {
            env: { id: 'env-gpu', name: 'gpu-node', endpoints: [{ endpoint: 'ws://100.64.10.9:6768' }] },
            envName: 'gpu-node',
            ok: true,
            workers: [],
            remotePs: [],
            metrics: null
          }
        ]
      }
    },
    async activateWorktree(_target, hostName, selector) {
      if (hostName === 'gpu-node' && selector === 'id:r1::/work/demo') {
        activatedCount += 1
        return true
      }
      return false
    }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, undefined, async () => null, mockHubHttp),
    deactivate: main.deactivate
  }

  const worker = await mountWorker(mod, { host })
  const initialSnap = await worker.request('hq.getSnapshot')
  assert.equal(initialSnap.hosts.some((h) => h.id === 'gpu-node'), true)
  const sweepsAfterInit = sweepCount

  // 1. Arm a slow sweep and fire two overlapping hq.refresh requests
  armGate()
  const p1 = worker.request('hq.refresh')
  const p2 = worker.request('hq.refresh')

  // Give the event loop a tick so sweep is actively blocked inside collectHqSnapshot
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(inflightSweeps, 1)
  assert.equal(maxConcurrentSweeps, 1)

  // Live hubHttpByHost MUST still work mid-flight (never cleared before await)
  const midFlightJump = await worker.request('hq.openSession', {
    workspaceId: 'r1::/work/demo',
    host: 'gpu-node'
  })
  assert.equal(midFlightJump.opened, true)
  assert.equal(midFlightJump.mode, 'activated')
  assert.equal(activatedCount, 1)

  // Release the gate and verify both callers resolve and one queued follow-up sweep runs non-concurrently
  ;(releaseGate as (() => void) | null)?.()
  const [r1, r2] = await Promise.all([p1, p2])
  assert.equal(r1.generatedAt, r2.generatedAt)
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(maxConcurrentSweeps, 1)
  assert.equal(sweepCount, sweepsAfterInit + 2)

  // 2. Transient error during refresh MUST NOT clear live maps or poison future refreshes
  failNextSweep = true
  await assert.rejects(() => worker.request('hq.refresh'), /simulated transient cli failure/)

  const afterErrJump = await worker.request('hq.openSession', {
    workspaceId: 'r1::/work/demo',
    host: 'gpu-node'
  })
  assert.equal(afterErrJump.opened, true)
  assert.equal(afterErrJump.mode, 'activated')
  assert.equal(activatedCount, 2)

  const recoveredSnap = await worker.request('hq.refresh')
  assert.equal(recoveredSnap.hosts.some((h) => h.id === 'gpu-node'), true)
  assert.equal(maxConcurrentSweeps, 1)

  await worker.deactivate()
})

test('eager wallboard server starts automatically on activate, serves snapshot & SSE meta/heartbeat, and cleans up on deactivate', async () => {
  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') return { environments: [] }
    if (args[0] === 'bot' && args[1] === 'list') {
      return { bots: [{ id: 'b1', name: 'Wall Bot', agent: 'antigravity', chats: { count: 1 } }] }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  let wallOpenerCalled = false
  const mockWallOpener: WallOpener = async () => {
    wallOpenerCalled = true
    return true
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(
        orca,
        mockCli,
        async () => null,
        async () => ({ saved: true, path: null, bytes: 0, format: 'mp4' }),
        mockWallOpener,
        async () => null,
        noopHubRelay,
        undefined,
        { eagerWallServer: true, sseHeartbeatMs: 50 }
      ),
    deactivate: main.deactivate
  }

  const worker = await mountWorker(mod, { host })

  // Wait briefly for eager wallboard server startup without ever calling hq.openFullscreenWall
  let state = main.getWallServerState()
  for (let i = 0; i < 40 && !state; i++) {
    await new Promise((r) => setTimeout(r, 15))
    state = main.getWallServerState()
  }
  assert.ok(state, 'Expected wallboard HTTP server to start eagerly during activate')
  assert.equal(wallOpenerCalled, false)
  assert.ok(state.port > 0)
  assert.ok(state.token.length >= 16)

  const http = await import('node:http')
  const baseUrl = `http://127.0.0.1:${state.port}`

  // 1. GET /api/snapshot returns 200 JSON snapshot
  const snapRes = await new Promise<{ status: number; json: { summary: { totalBots: number } } }>((resolve, reject) => {
    const req = http.get(`${baseUrl}/api/snapshot?token=${encodeURIComponent(state!.token)}`, (res) => {
      let raw = ''
      res.on('data', (c) => { raw += String(c) })
      res.on('end', () => resolve({ status: res.statusCode || 0, json: JSON.parse(raw) }))
    })
    req.on('error', reject)
  })
  assert.equal(snapRes.status, 200)
  assert.equal(snapRes.json.summary.totalBots, 1)

  // 2. GET /api/events delivers event: meta (with bootId) and : ping heartbeat
  const sseBody = await new Promise<string>((resolve, reject) => {
    let acc = ''
    let settled = false
    const req = http.get(`${baseUrl}/api/events?token=${encodeURIComponent(state!.token)}`, (res) => {
      assert.equal(res.statusCode, 200)
      res.on('data', (chunk) => {
        acc += String(chunk)
        if (!settled && acc.includes('event: meta') && acc.includes('bootId') && acc.includes(': ping\n\n')) {
          settled = true
          req.destroy()
          resolve(acc)
        }
      })
    })
    req.on('error', (err) => {
      if (!settled) reject(err)
    })
    setTimeout(() => {
      if (!settled) {
        settled = true
        req.destroy()
        resolve(acc)
      }
    }, 1500)
  })
  assert.match(sseBody, /event: meta\ndata: \{"bootId":"[a-f0-9]+"\}/)
  assert.ok(sseBody.includes(': ping\n\n'), 'Expected SSE heartbeat ping comment')

  // 3. deactivate() stops server and resets state cleanly
  await worker.deactivate()
  assert.equal(main.getWallServerState(), null)
})

test('panel.html contract includes connectWallSse, self-healing EventSource.CLOSED watchdog, and wall-offline banner wiring', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const panelPath = fileURLToPath(new URL('./panel.html', import.meta.url).href)
  const panelHtml = await fs.readFile(panelPath, 'utf8')

  assert.match(panelHtml, /function connectWallSse\(\)/)
  assert.match(panelHtml, /new EventSource\('\/api\/events\?token=' \+ encodeURIComponent\(wallToken\)\)/)
  assert.match(panelHtml, /EventSource\.CLOSED/)
  assert.match(panelHtml, /\/api\/snapshot\?token=/)
  assert.match(panelHtml, /60_000/)
  assert.match(panelHtml, /setInterval\([\s\S]*?5000\)/)
  assert.match(panelHtml, /wall-offline/)
  assert.match(panelHtml, /OFFLINE · RECONNECTING TO ORCA\.\.\./)
  assert.match(panelHtml, /id="wallRetryBtn"/)
  assert.match(panelHtml, /STALE · LAST SWEEP /)
  assert.match(panelHtml, /document\.body\.classList\.toggle\('wall-offline'/)
})

test('collectHqSnapshot resolves chatWorkspaceId from worktree ps folder rows and hq.openNeedsYou guards unverified remote folders', async () => {
  const openedIds: string[] = []
  const ranCommands: Array<{ action?: string }> = []
  let listedWorkspaces: Array<Record<string, unknown>> = []
  let failOpenBoard = false

  const host = mockHost({
    results: {
      'settings.get': { settings: { showLocalHost: false } },
      'workspace.list': () => ({ workspaces: listedWorkspaces, truncated: false }),
      'workspace.open': (params: unknown) => {
        const id = (params as { workspaceId?: string })?.workspaceId
        if (id) openedIds.push(id)
        return { opened: true }
      },
      'agents.list': { agents: [] },
      'commands.run': (params: unknown) => {
        ranCommands.push((params || {}) as { action?: string })
        return failOpenBoard ? { ran: false } : { ran: true }
      }
    }
  })

  const mockCli: CliRunner = async (args) => {
    const joined = args.join(' ')
    if (joined === 'environment list --json') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'wss://100.64.0.2:443' }] }
        ]
      }
    }
    if (joined === 'bot list --json') return { bots: [] }
    if (joined === 'bot list --environment hub-mac --json') {
      return {
        bots: [
          { id: 'b-alpha', name: 'Alpha Delivery', agent: 'codex', chats: { count: 4 } }
        ]
      }
    }
    if (joined.startsWith('worktree ps --environment hub-mac')) {
      return {
        worktrees: [
          {
            worktreeId: 'folder:alpha-del',
            hostId: 'local',
            repo: 'Bots',
            path: '/Users/hub/.orca/bots/alpha-delivery',
            bot: 'Alpha Delivery',
            botHome: true,
            displayName: 'Alpha Delivery',
            status: 'active',
            lastActivityAt: 2000
          },
          {
            worktreeId: 'folder:group-alpha-1',
            hostId: 'local',
            repo: 'Bots',
            path: '/Users/hub/.orca/chats/group-alpha-team',
            bot: 'Alpha Delivery',
            botHome: false,
            displayName: 'Alpha Team',
            status: 'active',
            lastActivityAt: 2100
          },
          {
            worktreeId: 'folder:group-beta-2',
            hostId: 'local',
            repo: 'Bots',
            path: '/Users/hub/.orca/chats/group-beta-ops',
            bot: null,
            botHome: false,
            displayName: '',
            status: 'active',
            lastActivityAt: 1900
          }
        ]
      }
    }
    if (joined.startsWith('bot item list --environment hub-mac')) {
      return {
        items: [
          {
            uid: 'ny-alpha-1',
            number: 701,
            status: 'needs-you',
            title: 'Approve staging release',
            question: 'Deploy v2.4 to staging?',
            chatTitle: 'Alpha Team',
            updatedAt: 5000
          },
          {
            uid: 'ny-beta-2',
            number: 702,
            status: 'needs-you',
            title: 'Confirm cluster drain',
            question: 'Drain node-3 now?',
            chatTitle: 'Beta Ops',
            updatedAt: 4000
          }
        ]
      }
    }
    return { workers: [], worktrees: [], bots: [], items: [] }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, async () => true, async () => null, noopHubRelay),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })

  // 1. collectHqSnapshot resolves chatWorkspaceId from both displayName and normalized group- basename
  const snap = await worker.request('hq.getSnapshot')
  assert.equal(snap.needsYou?.length, 2)
  assert.equal(snap.needsYou?.[0].chatTitle, 'Alpha Team')
  assert.equal(snap.needsYou?.[0].chatWorkspaceId, 'folder:group-alpha-1')
  assert.equal(snap.needsYou?.[0].workspaceId, 'folder:alpha-del')
  assert.equal(snap.needsYou?.[1].chatTitle, 'Beta Ops')
  assert.equal(snap.needsYou?.[1].chatWorkspaceId, 'folder:group-beta-2')

  // 2. When workspace.list omits remote folders, hq.openNeedsYou MUST NOT blindly call workspace.open or workspace.openBoard
  const unverifiedRemote = await worker.request('hq.openNeedsYou', {
    host: 'hub-mac',
    botName: 'Alpha Delivery',
    workspaceId: 'folder:alpha-del',
    chatTitle: 'Alpha Team',
    chatWorkspaceId: 'folder:group-alpha-1',
    itemNumber: 701,
    kind: 'item'
  })
  assert.equal(unverifiedRemote.opened, false)
  assert.equal(unverifiedRemote.mode, 'inspector')
  assert.equal(unverifiedRemote.reason, 'remote_bot_item')
  assert.deepEqual(openedIds, [])
  assert.equal(ranCommands.length, 0)

  // 3. When remote folder IS verified in workspace.list with matching hostId and agents.list succeeds, opens cleanly
  listedWorkspaces = [
    {
      id: 'runtime:env-hub:folder:group-alpha-1',
      kind: 'folder',
      name: 'Alpha Team',
      path: '/Users/hub/.orca/chats/group-alpha-team',
      branch: null,
      hostId: 'runtime:env-hub'
    }
  ]
  const verifiedRemote = await worker.request('hq.openNeedsYou', {
    host: 'hub-mac',
    botName: 'Alpha Delivery',
    chatTitle: 'Alpha Team',
    itemNumber: 701,
    kind: 'item'
  })
  assert.equal(verifiedRemote.opened, true)
  assert.equal(verifiedRemote.mode, 'opened')
  assert.deepEqual(openedIds, ['runtime:env-hub:folder:group-alpha-1'])
  assert.equal(ranCommands.length, 0)

  // Direct hq.openTasksView still calls workspace.openBoard and never view.tasks
  const directBoard = await worker.request('hq.openTasksView')
  assert.equal(directBoard.opened, true)
  assert.equal(directBoard.mode, 'tasks')
  assert.equal(directBoard.detail, 'Opened Orca Agent Dashboard')
  assert.equal(ranCommands[0]?.action, 'workspace.openBoard')
  assert.equal(ranCommands.some((c) => c.action === 'view.tasks'), false)

  // When workspace.openBoard fails, direct hq.openTasksView returns opened:false cleanly
  failOpenBoard = true
  const failedBoard = await worker.request('hq.openTasksView')
  assert.equal(failedBoard.opened, false)
  assert.equal(failedBoard.mode, 'none')

  await worker.deactivate()
})

test('verifies v0.5.4 panel.html and worker.ts contracts for chatWorkspaceId wiring, inspector fallback, and workspace.openBoard', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')

  const panelPath = fileURLToPath(new URL('./panel.html', import.meta.url).href)
  const panelHtml = await fs.readFile(panelPath, 'utf8')
  assert.match(panelHtml, /data-chat-ws="/)
  assert.match(panelHtml, /chatWorkspaceId:\s*nyEl\.getAttribute\('data-chat-ws'\)\s*\|\|\s*null/)
  assert.match(panelHtml, /chatWorkspaceId:\s*nyItem\?\.chatWorkspaceId\s*\|\|\s*null/)
  assert.match(panelHtml, /chatWorkspaceId:\s*it\.chatWorkspaceId\s*\|\|\s*null/)
  assert.match(panelHtml, /async function jumpToNeedsYou\(payload, label\)[\s\S]*?openSessionInspector\(/)
  assert.match(panelHtml, /Opened Orca Agent Dashboard/)

  const workerPath = fileURLToPath(new URL('./worker.ts', import.meta.url).href)
  const workerSource = await fs.readFile(workerPath, 'utf8')
  assert.match(workerSource, /action:\s*'workspace\.openBoard'/)
  assert.equal(workerSource.includes('view.tasks'), false, 'src/worker.ts must never reference view.tasks')
})

test('normalizeLayoutConfig enforces flat 1-level squads, rejects nesting, dedupes, preserves offline members, and prunes empty squads', () => {
  const raw = {
    version: 1,
    sfxEnabled: true,
    squads: [
      {
        id: 'sq_alpha',
        name: 'Alpha Squad',
        color: 'emerald',
        collapsed: true,
        botKeys: ['Alpha Leader', 'sq_beta', 'squad:nested', 'Alpha QA', 'Alpha Leader', 'Remote Ghost Bot', 42]
      },
      {
        id: 'sq_beta',
        name: 'Beta Empty',
        color: 'invalid-color',
        botKeys: ['Alpha QA', 'sq_alpha']
      }
    ],
    items: [
      { kind: 'squad', squadId: 'sq_beta' },
      { kind: 'bot', botKey: 'Alpha Leader' },
      { kind: 'bot', botKey: 'Orion Copilot' },
      { kind: 'squad', squadId: 'sq_alpha' },
      { kind: 'squad', squadId: 'sq_alpha' },
      { kind: 'bot', botKey: 'sq_alpha' }
    ]
  }

  const normalized = main.normalizeLayoutConfig(raw, ['Orion Copilot', 'Alpha Leader', 'Alpha QA', 'New Bot'])
  assert.equal(normalized.version, 1)
  assert.equal(normalized.sfxEnabled, true)
  // sq_beta had only Alpha QA (already owned by sq_alpha) + nested ref -> 0 bots -> pruned
  assert.equal(normalized.squads.length, 1)
  assert.equal(normalized.squads[0].id, 'sq_alpha')
  assert.equal(normalized.squads[0].collapsed, true)
  assert.equal(normalized.squads[0].color, 'emerald')
  // Preserves Remote Ghost Bot even though absent from knownBots, rejects sq_beta and squad:nested, dedupes Alpha Leader
  assert.deepEqual(normalized.squads[0].botKeys, ['Alpha Leader', 'Alpha QA', 'Remote Ghost Bot'])
  // Top-level items: Orion Copilot, sq_alpha (deduped), and newly discovered New Bot appended at end
  assert.deepEqual(normalized.items, [
    { kind: 'bot', botKey: 'Orion Copilot' },
    { kind: 'squad', squadId: 'sq_alpha' },
    { kind: 'bot', botKey: 'New Bot' }
  ])
})

test('iPhone SpringBoard layout helpers merge, auto-name, reorder, eject, auto-dissolve <=1, and disband squads', () => {
  const bots = ['Orion Copilot', 'Alpha Leader', 'Alpha QA', 'Beta Dev']
  const base = main.normalizeLayoutConfig(null, bots)

  // 1. Merge two bots with shared prefix -> intelligent auto-name "Alpha Squad"
  const mergedAlpha = main.mergeBotsIntoSquad(base, 'Alpha Leader', 'Alpha QA', bots, 'sq_alpha')
  assert.equal(mergedAlpha.squads.length, 1)
  assert.equal(mergedAlpha.squads[0].name, 'Alpha Squad')
  assert.deepEqual(mergedAlpha.squads[0].botKeys, ['Alpha Leader', 'Alpha QA'])
  assert.deepEqual(mergedAlpha.items, [
    { kind: 'bot', botKey: 'Orion Copilot' },
    { kind: 'squad', squadId: 'sq_alpha' },
    { kind: 'bot', botKey: 'Beta Dev' }
  ])

  // 2. Move Beta Dev into sq_alpha and reorder inside squad
  const withBeta = main.moveBotIntoSquad(mergedAlpha, 'Beta Dev', 'sq_alpha', bots)
  assert.deepEqual(withBeta.squads[0].botKeys, ['Alpha Leader', 'Alpha QA', 'Beta Dev'])
  const reorderedInside = main.reorderBotInSquad(withBeta, 'sq_alpha', 'Beta Dev', 'Alpha Leader', 'before', bots)
  assert.deepEqual(reorderedInside.squads[0].botKeys, ['Beta Dev', 'Alpha Leader', 'Alpha QA'])

  // 3. Reorder squad before Orion Copilot
  const movedSq = main.reorderRailItem(
    reorderedInside,
    { kind: 'squad', key: 'sq_alpha' },
    { kind: 'bot', key: 'Orion Copilot' },
    'before',
    bots
  )
  assert.deepEqual(movedSq.items, [
    { kind: 'squad', squadId: 'sq_alpha' },
    { kind: 'bot', botKey: 'Orion Copilot' }
  ])

  // 4. Ejecting down to 2 preserves squad; ejecting down to 1 auto-dissolves squad
  const afterEjectOne = main.ejectBotFromSquad(movedSq, 'Beta Dev', bots)
  assert.equal(afterEjectOne.squads.length, 1)
  assert.deepEqual(afterEjectOne.squads[0].botKeys, ['Alpha Leader', 'Alpha QA'])
  const afterEjectTwo = main.ejectBotFromSquad(afterEjectOne, 'Alpha QA', bots)
  assert.equal(afterEjectTwo.squads.length, 0)
  assert.ok(afterEjectTwo.items.every((it) => it.kind === 'bot'))
  assert.equal(afterEjectTwo.items.length, 4)

  // 5. Merge unrelated bots -> "Squad 1", then disband unwraps both in place
  const mergedUnrelated = main.mergeBotsIntoSquad(base, 'Orion Copilot', 'Beta Dev', bots, 'sq_1')
  assert.equal(mergedUnrelated.squads[0].name, 'Squad 1')
  const disbanded = main.disbandSquad(mergedUnrelated, 'sq_1', bots)
  assert.equal(disbanded.squads.length, 0)
  assert.deepEqual(
    disbanded.items.map((it) => (it.kind === 'bot' ? it.botKey : '')),
    ['Orion Copilot', 'Beta Dev', 'Alpha Leader', 'Alpha QA']
  )
})

test('extractProgressPercentage extracts explicit progress in priority order and rejects false positives', () => {
  // Priority 1: worktree.comment
  assert.deepEqual(
    main.extractProgressPercentage({
      comment: 'Wave M4-C (95%): QA verification',
      lastAssistantMessage: 'about 50%'
    }),
    { progressPct: 95, progressSource: 'worktree.comment' }
  )
  assert.equal(main.extractProgressPercentage({ comment: 'Stage 2 3/4 (75%)' }).progressPct, 75)
  assert.equal(main.extractProgressPercentage({ comment: 'progress: 60%' }).progressPct, 60)
  assert.equal(main.extractProgressPercentage({ comment: 'overall 80%' }).progressPct, 80)

  // Priority 2: lastAssistantMessage (English + Unicode-escaped progress markers)
  assert.deepEqual(
    main.extractProgressPercentage({ lastAssistantMessage: 'about 80% done with migration' }),
    { progressPct: 80, progressSource: 'agent.lastAssistantMessage' }
  )
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'progress: 75%' }).progressPct, 75)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'overall 65%' }).progressPct, 65)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'in-review (98%)' }).progressPct, 98)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'completed 100%' }).progressPct, 100)
  assert.equal(
    main.extractProgressPercentage({
      lastAssistantMessage: '\u6574\u4f53\u8fdb\u5ea6\u7ea6 85%\uff0c\u5269\u4f59\u6536\u5c3e'
    }).progressPct,
    85
  )
  assert.equal(
    main.extractProgressPercentage({ lastAssistantMessage: '\u5df2 100% \u7ed3\u5355' }).progressPct,
    100
  )

  // Priority 3 & 4: taskTitle & activityTitle
  assert.deepEqual(
    main.extractProgressPercentage({ taskTitle: '[100% Done]' }),
    { progressPct: 100, progressSource: 'agent.taskTitle' }
  )
  assert.deepEqual(
    main.extractProgressPercentage({ activityTitle: 'Task (40%)' }),
    { progressPct: 40, progressSource: 'agent.activity' }
  )

  // Anti-false-positive controls -> MUST return null
  const falsePositives = [
    '100% RO',
    '100% READ-ONLY',
    '100% readonly',
    '100% \u53ea\u8bfb',
    'CPU 45%, RAM 76%, DISK 84%',
    'GPU 90%, VRAM 60%',
    'Tests passing with coverage 98% and pass rate 100%',
    'Cache hit rate 95%, 99.9% uptime SLA',
    'progress: 105%',
    'progress: -5%',
    'Working on authentication refactor with zero blockers'
  ]
  for (const text of falsePositives) {
    assert.deepEqual(
      main.extractProgressPercentage({ comment: text, lastAssistantMessage: text }),
      { progressPct: null, progressSource: null },
      `Expected null progress for "${text}"`
    )
  }

  // Noise + explicit progress together -> ignores noise and extracts real progress
  assert.equal(
    main.extractProgressPercentage({ lastAssistantMessage: 'CPU 85%, overall progress: 60%' }).progressPct,
    60
  )
})

test('hq.saveLayout, POST /api/layout auth + SSE broadcast, hq.snoozeNeedsYou, and storage persistence work end-to-end', async () => {
  const host = mockHost({
    storage: {
      [main.HQ_LAYOUT_STORAGE_KEY]: {
        version: 1,
        sfxEnabled: false,
        squads: [{ id: 'sq_saved', name: 'Saved Squad', color: 'violet', collapsed: false, botKeys: ['Alpha Leader', 'Alpha QA'] }],
        items: [{ kind: 'squad', squadId: 'sq_saved' }, { kind: 'bot', botKey: 'Orion Copilot' }]
      }
    },
    results: {
      'settings.get': { settings: {} },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const mockCli: CliRunner = async (args) => {
    const key = args.slice(0, 3).join(' ')
    if (key === 'environment list --json') return { environments: [] }
    if (key === 'bot list --json') {
      return {
        bots: [
          { id: 'b0', name: 'Orion Copilot', agent: 'antigravity', chats: { count: 1 } },
          { id: 'b1', name: 'Alpha Leader', agent: 'codex', chats: { count: 2 } },
          { id: 'b2', name: 'Alpha QA', agent: 'opencode', chats: { count: 3 } }
        ]
      }
    }
    if (key === 'worktree ps --since') {
      return {
        worktrees: [
          {
            worktreeId: 'repo::/work/w1',
            hostId: 'local',
            repo: 'demo',
            path: '/work/w1',
            branch: 'feat/p0',
            comment: 'Wave 2 (85%): QA pass',
            bot: 'Alpha QA',
            status: 'working',
            lastActivityAt: Date.now() - 45 * 60 * 1000,
            agents: [{ state: 'working', agentType: 'opencode', taskTitle: 'Running suite' }]
          }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'list' && args[4] === 'Alpha Leader') {
      return {
        items: [
          { uid: 'ny_1', number: 12, status: 'needs-you', title: 'Approve deploy', question: 'Ship v0.6.0?', updatedAt: Date.now() - 120_000 }
        ]
      }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, undefined, async () => null, noopHubRelay, undefined, { eagerWallServer: true }),
    deactivate: main.deactivate
  }

  const worker = await mountWorker(mod, { host })
  const initial = await worker.request('hq.getSnapshot')
  assert.equal(initial.layout?.squads.length, 1)
  assert.equal(initial.layout?.squads[0].name, 'Saved Squad')
  assert.equal(initial.workers[0].progressPct, 85)
  assert.equal(initial.workers[0].progressSource, 'worktree.comment')
  assert.equal(initial.workers[0].stalled, true)
  assert.equal(initial.bots.find((b) => b.name === 'Alpha QA')?.progressPct, 85)
  assert.equal(initial.needsYou?.length, 1)

  let wall = main.getWallServerState()
  for (let i = 0; i < 40 && !wall; i++) {
    await new Promise((r) => setTimeout(r, 15))
    wall = main.getWallServerState()
  }
  assert.ok(wall)

  const http = await import('node:http')
  const baseUrl = `http://127.0.0.1:${wall!.port}`

  // Unauthorized POST /api/layout returns 403
  const unauthStatus = await new Promise<number>((resolve, reject) => {
    const req = http.request(`${baseUrl}/api/layout?token=wrong`, { method: 'POST' }, (res) => {
      res.on('data', () => {})
      resolve(res.statusCode || 0)
    })
    req.on('error', reject)
    req.write('{}')
    req.end()
  })
  assert.equal(unauthStatus, 403)

  // Connect SSE listener and trigger POST /api/layout with nested attempt -> sanitized & broadcasted
  const sseChunks: string[] = []
  const sseDone = new Promise<void>((resolve) => {
    const req = http.get(`${baseUrl}/api/events?token=${encodeURIComponent(wall!.token)}`, (res) => {
      res.on('data', (chunk) => {
        const s = String(chunk)
        sseChunks.push(s)
        if (sseChunks.join('').includes('Wall Squad')) {
          req.destroy()
          resolve()
        }
      })
    })
    setTimeout(() => { req.destroy(); resolve() }, 1500)
  })

  const postRes = await new Promise<{ status: number; json: { layout?: { squads: Array<{ name: string; botKeys: string[] }> } } }>((resolve, reject) => {
    const body = JSON.stringify({
      version: 1,
      sfxEnabled: true,
      squads: [{ id: 'sq_wall', name: 'Wall Squad', color: 'amber', collapsed: true, botKeys: ['Orion Copilot', 'Alpha Leader', 'sq_wall', 'squad:evil'] }],
      items: [{ kind: 'squad', squadId: 'sq_wall' }]
    })
    const req = http.request(
      `${baseUrl}/api/layout?token=${encodeURIComponent(wall!.token)}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' } },
      (res) => {
        let raw = ''
        res.on('data', (c) => { raw += String(c) })
        res.on('end', () => resolve({ status: res.statusCode || 0, json: JSON.parse(raw) }))
      }
    )
    req.on('error', reject)
    req.write(body)
    req.end()
  })
  assert.equal(postRes.status, 200)
  assert.equal(postRes.json.layout?.squads.length, 1)
  assert.equal(postRes.json.layout?.squads[0].name, 'Wall Squad')
  assert.deepEqual(postRes.json.layout?.squads[0].botKeys, ['Orion Copilot', 'Alpha Leader'])
  await sseDone
  assert.ok(sseChunks.join('').includes('Wall Squad'), 'Expected POST /api/layout to broadcast SSE snapshot')

  // Snooze needsYou item -> removes from needsYou & updates bot count
  const snoozeOut = await worker.request('hq.snoozeNeedsYou', { id: 'ny_1', durationMs: 15 * 60 * 1000 })
  assert.equal(snoozeOut.snoozed, true)
  assert.equal(snoozeOut.snapshot?.needsYou?.length, 0)
  assert.equal(snoozeOut.snapshot?.bots.find((b) => b.name === 'Alpha Leader')?.needsYouCount, 0)

  // Reset layout -> removes custom squads while preserving sfxEnabled
  const resetSnap = await worker.request('hq.resetLayout')
  assert.equal(resetSnap.layout?.squads.length, 0)
  assert.equal(resetSnap.layout?.sfxEnabled, true)
  assert.equal(resetSnap.layout?.items.length, 3)

  await worker.deactivate()
})

test('diffSnapshotOpsFeed avoids startup boot flood and tracks genuine job, bot, needs_you, and host transitions', () => {
  const mkSnap = (over: Partial<import('./protocol').HqSnapshot>): import('./protocol').HqSnapshot => ({
    generatedAt: 1000,
    controlHostId: 'local',
    controlHostLabel: 'LOCAL',
    hosts: [
      { id: 'local', label: 'LOCAL', role: 'CTRL', endpoint: 'local', online: true, isControlPlane: true, activeWorkers: 0, totalWorkspaces: 0, specs: '8C', metrics: { cpuPct: 20, ramPct: 40, ramUsedGb: 6, ramTotalGb: 16, diskPct: 50, diskFreeGb: 100, load1: 0.5, gpu: null } }
    ],
    bots: [
      { id: 'b1', name: 'Alpha', shortName: 'Alpha', squad: 'alpha', role: 'delivery', botHost: 'local', primaryHost: 'local', secondaryHost: null, agent: 'codex', state: 'idle', chatsCount: 1, workspaceId: null, activeDispatchCount: 0, activeSessionTitle: null, activeToolName: null, lastActivityAt: null }
    ],
    workers: [
      { id: 'w1', title: 'feat-auth', host: 'local', bot: 'Alpha', parentBotWorkspaceId: null, squad: 'alpha', agent: 'codex', state: 'working', branch: 'feat/auth', workspaceId: 'ws1', workspacePath: '/w1', sessionId: null, terminalId: null, sessionTitle: null, activeToolName: null, lastActivityAt: 900 }
    ],
    needsYou: [],
    events: [],
    summary: { totalBots: 1, workingBots: 0, onlineHosts: 1, activeWorkers: 1, recentWorkers: 1, needsYouCount: 0 },
    ...over
  })

  const s1 = mkSnap({})
  // Startup: prevSnap === null -> zero boot flood
  assert.deepEqual(main.diffSnapshotOpsFeed(null, s1, [], 1000), [])

  const s2 = mkSnap({
    generatedAt: 2000,
    hosts: [
      { id: 'local', label: 'LOCAL', role: 'CTRL', endpoint: 'local', online: false, isControlPlane: true, activeWorkers: 0, totalWorkspaces: 0, specs: '8C', metrics: { cpuPct: 95, ramPct: 40, ramUsedGb: 6, ramTotalGb: 16, diskPct: 50, diskFreeGb: 100, load1: 4.5, gpu: null } }
    ],
    bots: [
      { id: 'b1', name: 'Alpha', shortName: 'Alpha', squad: 'alpha', role: 'delivery', botHost: 'local', primaryHost: 'local', secondaryHost: null, agent: 'codex', state: 'working', chatsCount: 1, workspaceId: null, activeDispatchCount: 1, activeSessionTitle: null, activeToolName: null, lastActivityAt: 2000 }
    ],
    workers: [
      { id: 'w1', title: 'feat-auth', host: 'local', bot: 'Alpha', parentBotWorkspaceId: null, squad: 'alpha', agent: 'codex', state: 'failed', branch: 'feat/auth', workspaceId: 'ws1', workspacePath: '/w1', sessionId: null, terminalId: null, sessionTitle: null, activeToolName: null, lastActivityAt: 2000, stalled: false }
    ],
    needsYou: [
      { id: 'ny1', kind: 'item', number: 1, bot: 'Alpha', host: 'local', title: 'Confirm rollback', question: null, replyCount: 0, chatId: null, chatTitle: null, workspaceId: null, workspacePath: null, terminalId: null, updatedAt: 2000 }
    ]
  })

  const feed = main.diffSnapshotOpsFeed(s1, s2, [], 2000)
  assert.ok(feed.some((e) => e.severity === 'crit' && e.message.includes('JOB FAILED')))
  assert.ok(feed.some((e) => e.severity === 'info' && e.message.includes('BOT ACTIVE')))
  assert.ok(feed.some((e) => e.severity === 'warn' && e.message.includes('NEED ME')))
  assert.ok(feed.some((e) => e.severity === 'crit' && e.message.includes('HOST OFFLINE')))
  assert.ok(feed.some((e) => e.severity === 'crit' && e.message.includes('HOST SATURATION')))

  // Stall detection unit test
  assert.equal(main.isWorkerStalled('working', 1000, 1000 + main.STALL_THRESHOLD_MS + 1), true)
  assert.equal(main.isWorkerStalled('working', 1000, 1000 + 60_000), false)
  assert.equal(main.isWorkerStalled('succeeded', 1000, 1000 + main.STALL_THRESHOLD_MS + 1), false)
})

test('verifies v0.6.0 panel.html script syntax, SpringBoard flat squads, conditional progress, and zero native dialogs or legacy task view', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const panelPath = fileURLToPath(new URL('./panel.html', import.meta.url).href)
  const panelHtml = await fs.readFile(panelPath, 'utf8')

  const scripts = panelHtml.match(/<script>([\s\S]*?)<\/script>/g) || []
  assert.equal(scripts.length, 1)
  const scriptSrc = (scripts[0] || '').replace(/^<script>/, '').replace(/<\/script>$/, '')
  let parseErr: unknown = null
  try {
    new Function(scriptSrc)
  } catch (err) {
    parseErr = err
  }
  assert.equal(parseErr, null, 'panel.html inline script must parse cleanly')

  const bannedViewToken = ['view', 'tasks'].join('.')
  assert.equal(/\bwindow\.(?:prompt|confirm|alert)\s*\(/.test(panelHtml), false, 'Must never use native window.prompt/confirm/alert')
  assert.equal(panelHtml.includes(bannedViewToken), false, 'panel.html must never reference banned legacy task view')
  assert.match(panelHtml, /DROP TO CREATE SQUAD/)
  assert.match(panelHtml, /relY < 0\.25 \? 'before' : relY > 0\.75 \? 'after' : 'merge'/)
  assert.match(panelHtml, /if \(targetSqId\)[\s\S]*?relY < 0\.5 \? 'before' : 'after'/)
  assert.match(panelHtml, /typeof pct !== 'number'/)
  assert.match(panelHtml, /LIVE JOBS/)
  assert.match(panelHtml, /OPS FEED/)
  assert.match(panelHtml, /ALERT DESK/)
  assert.match(panelHtml, /DEFCON ALERT/)
  assert.match(panelHtml, /SFX OFF/)
  assert.match(panelHtml, /pendingSnapshot/)
  assert.match(panelHtml, /isInteractionLocked/)
  assert.match(panelHtml, /flushPendingSnapshot/)
  assert.match(panelHtml, /refreshElapsedLabels/)
  assert.match(panelHtml, /data-elapsed-ts/)
  assert.match(panelHtml, /@media \(max-width: 760px\)/)
  assert.match(panelHtml, /scanBtn\.addEventListener\('click'[\s\S]*?applyIncomingSnapshot\(next\)/)
})

test('P1-1: mid-flight refreshAndBroadcast and delayed statusBar publish never overwrite concurrent hq.saveLayout', async () => {
  let statusGate: Promise<void> | null = null
  let releaseStatusGate: (() => void) | null = null
  let statusWaiters = 0
  const armStatusGate = () => {
    statusGate = new Promise<void>((resolve) => {
      releaseStatusGate = resolve
    })
  }

  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  let releaseSweep: (() => void) | null = null
  let sweepGate: Promise<void> | null = null
  const armSweepGate = () => {
    sweepGate = new Promise<void>((resolve) => {
      releaseSweep = resolve
    })
  }

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      if (sweepGate) {
        const g = sweepGate
        sweepGate = null
        await g
      }
      return { environments: [] }
    }
    if (args[0] === 'bot' && args[1] === 'list') {
      return {
        bots: [
          { id: 'b1', name: 'Alpha Bot', agent: 'codex', chats: { count: 1 } },
          { id: 'b2', name: 'Beta Bot', agent: 'antigravity', chats: { count: 1 } }
        ]
      }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) => {
      const wrappedOrca: Parameters<typeof main.default>[0] = {
        ...orca,
        host: {
          ...orca.host,
          call: (async (method: string, params?: unknown) => {
            if (method === 'statusBar.update' && statusGate) {
              const g = statusGate
              statusGate = null
              statusWaiters += 1
              await g
            }
            return orca.host.call(method as never, params as never)
          }) as typeof orca.host.call
        }
      }
      return main.default(
        wrappedOrca,
        mockCli,
        async () => null,
        undefined,
        undefined,
        async () => null,
        noopHubRelay
      )
    },
    deactivate: main.deactivate
  }

  const worker = await mountWorker(mod, { host })
  try {
    const baseSnap = await worker.request('hq.getSnapshot')
    assert.equal(baseSnap.layout?.squads.length, 0)

    // Phase A: Start a slow in-flight collect sweep before saving a new Squad
    armSweepGate()
    const inflightRefresh = worker.request('hq.refresh')
    await new Promise((r) => setTimeout(r, 20))

    const savedSnap = await worker.request('hq.saveLayout', {
      version: 1,
      items: [{ kind: 'squad', squadId: 'sq_concurrent' }],
      squads: [
        { id: 'sq_concurrent', name: 'Strike Team', color: 'emerald', collapsed: false, botKeys: ['Alpha Bot', 'Beta Bot'] }
      ],
      sfxEnabled: false
    })
    assert.equal(savedSnap.layout?.squads.length, 1)
    assert.equal(savedSnap.layout?.squads[0]?.name, 'Strike Team')

    ;(releaseSweep as (() => void) | null)?.()
    const finishedRefresh = await inflightRefresh
    assert.equal(finishedRefresh.layout?.squads.length, 1)
    assert.equal(finishedRefresh.layout?.squads[0]?.name, 'Strike Team')

    // Phase B: Post-await publication race — saveLayout completes DURING await statusBar.update
    armStatusGate()
    const delayedPublishRefresh = worker.request('hq.refresh')
    for (let i = 0; i < 40 && statusWaiters === 0; i++) {
      await new Promise((r) => setTimeout(r, 10))
    }
    assert.equal(statusWaiters, 1, 'Expected refreshAndBroadcast to be awaiting statusBar.update')

    const savedDuringPublish = await worker.request('hq.saveLayout', {
      version: 1,
      items: [{ kind: 'squad', squadId: 'sq_post_await' }],
      squads: [
        { id: 'sq_post_await', name: 'Post-Await Squad', color: 'amber', collapsed: false, botKeys: ['Alpha Bot', 'Beta Bot'] }
      ],
      sfxEnabled: false
    })
    assert.equal(savedDuringPublish.layout?.squads[0]?.name, 'Post-Await Squad')

    ;(releaseStatusGate as (() => void) | null)?.()
    const postAwaitFinished = await delayedPublishRefresh
    assert.equal(postAwaitFinished.layout?.squads[0]?.name, 'Post-Await Squad')

    const afterSnap = await worker.request('hq.getSnapshot')
    assert.equal(afterSnap.layout?.squads.length, 1)
    assert.equal(afterSnap.layout?.squads[0]?.name, 'Post-Await Squad')
    assert.deepEqual(afterSnap.layout?.squads[0]?.botKeys, ['Alpha Bot', 'Beta Bot'])

    // Verify real Orca TestWorker.posts broadcast sequence (never original -> saved -> original)
    const hqBroadcasts = worker.posts.filter((p) => p.event === 'hq.snapshot')
    const seqNames = hqBroadcasts.map((p) => {
      const payload = p.payload as { layout?: { squads?: Array<{ name?: string }> } } | undefined
      return payload?.layout?.squads?.[0]?.name ?? null
    })
    assert.deepEqual(seqNames, [null, 'Strike Team', 'Strike Team', 'Post-Await Squad', 'Post-Await Squad'])
  } finally {
    await worker.deactivate()
  }
})

test('P1-3: extractProgressPercentage rejects qualified metric/quality prose while preserving explicit progress and hardware-prefixed tasks', () => {
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'CPU: around 95%' }).progressPct, null)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'CPU is about 95%' }).progressPct, null)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'CPU is ~95%' }).progressPct, null)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'CPU load peaked at around 88%' }).progressPct, null)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'pass rate is around 98%' }).progressPct, null)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'Disk usage reached 92%' }).progressPct, null)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'CPU load ~88%, memory at 74%' }).progressPct, null)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'coverage: 99%' }).progressPct, null)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'GPU migration is about 70% done' }).progressPct, 70)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'Disk cleanup progress: 65%' }).progressPct, 65)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'RAM optimization 80% complete' }).progressPct, 80)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'Overall progress is about 85%' }).progressPct, 85)
  assert.equal(main.extractProgressPercentage({ lastAssistantMessage: 'CPU is high, overall progress: 60%' }).progressPct, 60)
  assert.equal(main.extractProgressPercentage({ comment: 'Step 3 of 4 complete (75%)' }).progressPct, 75)
})

test('P1-4: diffSnapshotOpsFeed captures transitions for workers beyond the 5-per-host display trim', async () => {
  const prevWorktrees = Array.from({ length: 7 }, (_, idx) => ({
    id: `w${idx + 1}`,
    worktreeId: `w${idx + 1}`,
    status: idx < 5 ? 'working' : 'idle',
    branch: `feat/task-${idx + 1}`,
    path: `/work/repo/task-${idx + 1}`,
    agents: [
      {
        terminalId: `t${idx + 1}`,
        title: `Task ${idx + 1}`,
        agent: 'codex',
        state: idx < 5 ? 'working' : 'idle',
        stateStartedAt: 10_000 - idx * 100
      }
    ]
  }))

  const results: Record<string, unknown> = {
    'settings.get': { settings: {} },
    'workspace.list': { workspaces: [], truncated: false }
  }
  const orcaApi = ({
    host: { call: async (method: string) => results[method] ?? null },
    panels: { handle() {}, post() {} },
    commands: { register() {} },
    events: { on() {} },
    log() {}
  }) as unknown as Parameters<typeof main.collectHqSnapshot>[0]

  const prevFull: WorkerNodeInfo[] = []
  const prevSnap = await main.collectHqSnapshot(
    orcaApi,
    async (args) => {
      if (args[0] === 'bot') return { bots: [{ id: 'b1', name: 'Alpha', agent: 'codex', chats: { count: 1 } }] }
      if (args[0] === 'worktree') return { worktrees: prevWorktrees }
      return { environments: [], items: [] }
    },
    async () => null,
    [],
    async () => null,
    undefined,
    noopHubRelay,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { nowMs: 20_000, allWorkersOut: prevFull }
  )
  assert.equal(prevSnap.workers.length, 5, 'Snapshot UI workers stay trimmed at 5 per host')
  assert.equal(prevFull.length, 7, 'Full untrimmed workers retain all 7 workers')

  const nextWorktrees = prevWorktrees.map((wt, idx) => {
    if (idx === 5) {
      return { ...wt, status: 'failed', agents: [{ ...wt.agents[0], state: 'exited', stateStartedAt: 25_000 }] }
    }
    if (idx === 6) {
      return { ...wt, status: 'permission', agents: [{ ...wt.agents[0], state: 'blocked', stateStartedAt: 25_000 }] }
    }
    return wt
  })

  const nextFull: WorkerNodeInfo[] = []
  const nextSnap = await main.collectHqSnapshot(
    orcaApi,
    async (args) => {
      if (args[0] === 'bot') return { bots: [{ id: 'b1', name: 'Alpha', agent: 'codex', chats: { count: 1 } }] }
      if (args[0] === 'worktree') return { worktrees: nextWorktrees }
      return { environments: [], items: [] }
    },
    async () => null,
    [],
    async () => null,
    undefined,
    noopHubRelay,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { nowMs: 25_000, allWorkersOut: nextFull }
  )
  assert.equal(nextSnap.workers.length, 5)
  assert.equal(nextFull.length, 7)

  const trimmedOnlyFeed = main.diffSnapshotOpsFeed(prevSnap, nextSnap, [], 25_000)
  assert.equal(trimmedOnlyFeed.length, 0, 'Trimmed snapshot alone misses transitions beyond cap 5')

  const feed = main.diffSnapshotOpsFeed(prevSnap, nextSnap, [], 25_000, {
    prevWorkers: prevFull,
    nextWorkers: nextFull
  })
  const w6Title = nextFull.find((w) => w.branch === 'feat/task-6')?.title || ''
  const w7Title = nextFull.find((w) => w.branch === 'feat/task-7')?.title || ''
  assert.ok(w6Title.length > 0 && w7Title.length > 0)
  assert.ok(feed.some((e) => e.severity === 'crit' && e.message.includes(w6Title) && e.message.includes('JOB FAILED')))
  assert.ok(feed.some((e) => e.severity === 'warn' && e.message.includes(w7Title) && e.message.includes('PERMISSION NEEDED')))
})

test('P2-5: 2-member squad reorders cleanly in both directions without dissolving (worker + panel)', async () => {
  const bots = ['Alpha', 'Beta']
  const baseLayout: HqLayoutConfig = {
    version: 1,
    items: [{ kind: 'squad', squadId: 'sq_two' }],
    squads: [{ id: 'sq_two', name: 'Duo Squad', color: 'cyan', collapsed: false, botKeys: ['Alpha', 'Beta'] }],
    sfxEnabled: false
  }

  // Worker reorder: [Alpha, Beta] -> [Beta, Alpha] via Beta before Alpha, then Alpha after Beta
  const afterFlip1 = main.reorderBotInSquad(baseLayout, 'sq_two', 'Beta', 'Alpha', 'before', bots)
  assert.equal(afterFlip1.squads.length, 1)
  assert.deepEqual(afterFlip1.squads[0]?.botKeys, ['Beta', 'Alpha'])

  const afterFlip2 = main.reorderBotInSquad(afterFlip1, 'sq_two', 'Beta', 'Alpha', 'after', bots)
  assert.equal(afterFlip2.squads.length, 1)
  assert.deepEqual(afterFlip2.squads[0]?.botKeys, ['Alpha', 'Beta'])

  const afterFlip3 = main.reorderBotInSquad(afterFlip2, 'sq_two', 'Alpha', 'Beta', 'after', bots)
  assert.deepEqual(afterFlip3.squads[0]?.botKeys, ['Beta', 'Alpha'])

  // Client panel.html reorderBotInSquad symmetry check
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const match = panelHtml.match(/const SQUAD_COLOR_MAP[\s\S]*?(?=\n  function saveClientLayout\()/)
  if (!match || !match[0]) throw new Error('Expected panel client layout helpers')
  const buildClientHelpers = new Function(
    'botList',
    `let snap = { bots: botList };\n` +
    `function isStackedLayout() { return false; }\n` +
    `function isSquadModalOpen() { return false; }\n` +
    `let dragState = null; let inlineEditingSquadId = null;\n` +
    match[0].replace(/\n  function isStackedLayout[\s\S]*?(?=\n  function clientReorderInSquad)/, '\n') +
    `\nreturn { normalizeClientLayout, clientReorderInSquad };`
  )
  const client = buildClientHelpers(bots.map((name) => ({ name }))) as {
    clientReorderInSquad: (l: HqLayoutConfig, sqId: string, s: string, t: string, pos: 'before' | 'after') => HqLayoutConfig
  }
  const c1 = client.clientReorderInSquad(baseLayout, 'sq_two', 'Beta', 'Alpha', 'before')
  assert.equal(c1.squads.length, 1)
  assert.deepEqual(c1.squads[0]?.botKeys, ['Beta', 'Alpha'])
  const c2 = client.clientReorderInSquad(c1, 'sq_two', 'Beta', 'Alpha', 'after')
  assert.equal(c2.squads.length, 1)
  assert.deepEqual(c2.squads[0]?.botKeys, ['Alpha', 'Beta'])
})

test('v0.6.1: normalizeLayoutConfig accepts all 12 tactical squad colors and valid #RRGGBB hex while rejecting CSS injection', () => {
  const expectedColors = [
    'cyan', 'sky', 'cobalt', 'indigo',
    'violet', 'magenta', 'rose', 'crimson',
    'orange', 'amber', 'lime', 'emerald'
  ]
  assert.deepEqual([...main.SQUAD_COLORS], expectedColors)

  const bots = ['Bot A', 'Bot B']
  for (const col of expectedColors) {
    const out = main.normalizeLayoutConfig(
      {
        version: 1,
        squads: [{ id: 'sq_1', name: 'Test', color: `  ${col.toUpperCase()} `, botKeys: ['Bot A', 'Bot B'] }],
        items: [{ kind: 'squad', squadId: 'sq_1' }]
      },
      bots
    )
    assert.equal(out.squads[0]?.color, col, `Expected ${col} to be accepted`)
  }

  // Valid 6-digit hex normalized to lowercase
  const hexOut = main.normalizeLayoutConfig(
    {
      version: 1,
      squads: [{ id: 'sq_hex', name: 'Hex Squad', color: '  #FF5500 ', botKeys: ['Bot A', 'Bot B'] }],
      items: [{ kind: 'squad', squadId: 'sq_hex' }]
    },
    bots
  )
  assert.equal(hexOut.squads[0]?.color, '#ff5500')

  // Reject arbitrary CSS injection strings, 3-digit hex, and invalid names -> fallback to 'cyan'
  const badColors = [
    '#fff',
    '#12345g',
    'red; background:url(javascript:alert(1))',
    '#ff5500; --sq-bg: red',
    'rgb(255, 0, 0)',
    'expression(alert(1))',
    'unknown-color',
    ''
  ]
  for (const bad of badColors) {
    const out = main.normalizeLayoutConfig(
      {
        version: 1,
        squads: [{ id: 'sq_bad', name: 'Bad', color: bad, botKeys: ['Bot A', 'Bot B'] }],
        items: [{ kind: 'squad', squadId: 'sq_bad' }]
      },
      bots
    )
    assert.equal(out.squads[0]?.color, 'cyan', `Expected "${bad}" to fallback to cyan`)
  }
})

test('v0.6.1: panel.html enforces crisp SVG squad/card controls, 12-color popover, distinct squad banner, and zero selectedHostFilter', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')

  const scripts = panelHtml.match(/<script>([\s\S]*?)<\/script>/g) || []
  assert.equal(scripts.length, 1)
  const scriptSrc = (scripts[0] || '').replace(/^<script>/, '').replace(/<\/script>$/, '')
  let parseErr: unknown = null
  try {
    new Function(scriptSrc)
  } catch (err) {
    parseErr = err
  }
  assert.equal(parseErr, null, 'panel.html inline script must parse cleanly')

  // Host-card click-to-filter must be completely removed
  assert.equal(panelHtml.includes('selectedHostFilter'), false, 'selectedHostFilter must be removed')
  assert.equal(panelHtml.includes('HOST: '), false, 'HOST scope chip must be removed')

  // Crisp inline SVGs & >= 22px hit targets
  assert.match(panelHtml, /\.sq-btn\s*\{[\s\S]*?width:\s*24px;\s*height:\s*24px;/)
  assert.match(panelHtml, /\.sq-color-btn\s*\{[\s\S]*?width:\s*24px;\s*height:\s*24px;/)
  assert.match(panelHtml, /\.ws-inspect,\s*\.bot-inspect\s*\{[\s\S]*?width:\s*22px;\s*height:\s*22px;/)
  assert.match(panelHtml, /\.bot-grip\s*\{[\s\S]*?width:\s*22px;\s*height:\s*22px;/)
  assert.match(panelHtml, /stroke-width="1\.75"/)

  // Distinct Squad header banner vs recessed child body
  assert.match(panelHtml, /\.squad-box-hdr\s*\{[\s\S]*?linear-gradient\(90deg,\s*var\(--sq-bg-strong/)
  assert.match(panelHtml, /\.squad-box-hdr\s*\{[\s\S]*?border-bottom:\s*1\.5px solid var\(--sq-border/)
  assert.match(panelHtml, /\.squad-box-body\s*\{[\s\S]*?background:\s*rgba\(4,\s*8,\s*16,\s*0\.65\)/)
  assert.match(panelHtml, /class="sq-hdr-pill"/)

  // Color Picker Popover & interaction lock
  assert.match(panelHtml, /id="sqColorPopover"/)
  assert.match(panelHtml, /openSquadColorPopover/)
  assert.match(panelHtml, /isInteractionLocked\(\)\s*\{\s*return Boolean\(isRecording \|\| dragState \|\| inlineEditingSquadId \|\| isSquadModalOpen\(\) \|\| isColorPickerOpen\(\)\);/)

  // Client color helper sanity + injection rejection
  const match = panelHtml.match(/const SQUAD_COLOR_MAP[\s\S]*?(?=\n  function saveClientLayout\()/)
  if (!match || !match[0]) throw new Error('Expected panel client color & layout helpers')
  const buildClientHelpers = new Function(
    'botList',
    `let snap = { bots: botList };\n` +
    `function isStackedLayout() { return false; }\n` +
    `function isSquadModalOpen() { return false; }\n` +
    `function isColorPickerOpen() { return false; }\n` +
    `let dragState = null; let inlineEditingSquadId = null;\n` +
    match[0].replace(/\n  function isStackedLayout[\s\S]*?(?=\n  function clientReorderInSquad)/, '\n') +
    `\nreturn { SQUAD_COLOR_KEYS, normalizeClientSquadColor, squadAccentHex, squadColorCssVars, normalizeClientLayout };`
  )
  const client = buildClientHelpers([{ name: 'Bot A' }, { name: 'Bot B' }]) as {
    SQUAD_COLOR_KEYS: string[]
    normalizeClientSquadColor: (raw: unknown) => string
    squadAccentHex: (c: string) => string
    squadColorCssVars: (c: string) => string
    normalizeClientLayout: (raw: unknown, bots: Array<{ name: string }>) => HqLayoutConfig
  }
  assert.equal(client.SQUAD_COLOR_KEYS.length, 12)
  assert.equal(client.normalizeClientSquadColor('#FF5500'), '#ff5500')
  assert.equal(client.normalizeClientSquadColor('orange; background:red'), 'cyan')
  assert.equal(client.squadColorCssVars('orange'), '--sq-accent:#fb923c;--sq-bg:rgba(251,146,60,0.10);--sq-bg-strong:rgba(251,146,60,0.24);--sq-border:rgba(251,146,60,0.45);--sq-guide:rgba(251,146,60,0.30)')
  assert.equal(client.squadColorCssVars('javascript:alert(1)'), '--sq-accent:#22d3ee;--sq-bg:rgba(34,211,238,0.10);--sq-bg-strong:rgba(34,211,238,0.24);--sq-border:rgba(34,211,238,0.45);--sq-guide:rgba(34,211,238,0.30)')
  assert.equal(client.normalizeClientSquadColor('slate'), 'slate')
  assert.equal(client.squadAccentHex('slate'), '#94a3b8')

  // R1 P1-1, P1-2, and Host/Squad visual hierarchy contracts
  assert.match(panelHtml, /closest\('#sqColorPopover, \[data-sq-action="color"\], #scanBtn/)
  assert.match(panelHtml, /function latestSnapshotForMutation\(\)/)
  assert.match(panelHtml, /kind:\s*'patchSquad'/)
  assert.match(panelHtml, /initialName\s*=\s*sq\.name[\s\S]*?nextName !== initialName/)
  assert.match(panelHtml, /\.compute-bay\s*\{[\s\S]*?gap:\s*14px;[\s\S]*?background:\s*#040811;/)
  assert.match(panelHtml, /\.host-header\s*\{[\s\S]*?linear-gradient\(90deg,\s*var\(--host-bg-strong/)
  assert.match(panelHtml, /class="host-role-chip"/)
  assert.match(panelHtml, /\.host-workers\s*\{[\s\S]*?background:\s*rgba\(4,\s*8,\s*16,\s*0\.72\)/)
})

test('v0.6.1 R1: preserves legacy slate squad color and patchSquad avoids concurrent rename/color overwrite over hq.saveLayout and POST /api/layout', async () => {
  const bots = ['Alpha Bot', 'Beta Bot']
  const legacyOut = main.normalizeLayoutConfig(
    {
      version: 1,
      squads: [{ id: 'sq_legacy', name: 'Legacy Slate', color: 'slate', botKeys: bots }],
      items: [{ kind: 'squad', squadId: 'sq_legacy' }]
    },
    bots
  )
  assert.equal(legacyOut.squads[0]?.color, 'slate')
  assert.equal(main.normalizeSquadColor('  SLATE '), 'slate')

  const host = mockHost({
    storage: {
      [main.HQ_LAYOUT_STORAGE_KEY]: {
        version: 1,
        sfxEnabled: false,
        squads: [{ id: 'sq_race', name: 'Old Name', color: 'cyan', collapsed: false, botKeys: bots }],
        items: [{ kind: 'squad', squadId: 'sq_race' }]
      }
    },
    results: {
      'settings.get': { settings: {} },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const mockCli: CliRunner = async (args) => {
    const key = args.slice(0, 3).join(' ')
    if (key === 'environment list --json') return { environments: [] }
    if (key === 'bot list --json') {
      return {
        bots: [
          { id: 'b1', name: 'Alpha Bot', agent: 'codex', chats: { count: 1 } },
          { id: 'b2', name: 'Beta Bot', agent: 'antigravity', chats: { count: 1 } }
        ]
      }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, undefined, async () => null, noopHubRelay, undefined, { eagerWallServer: true }),
    deactivate: main.deactivate
  }

  const worker = await mountWorker(mod, { host })
  try {
    await worker.request('hq.getSnapshot')
    let wall = main.getWallServerState()
    for (let i = 0; i < 40 && !wall; i++) {
      await new Promise((r) => setTimeout(r, 15))
      wall = main.getWallServerState()
    }
    assert.ok(wall)

    // 1. Sidebar renames squad via patchSquad
    const afterRename = await worker.request('hq.saveLayout', {
      kind: 'patchSquad',
      squadId: 'sq_race',
      name: 'Renamed Squad'
    })
    assert.equal(afterRename.layout?.squads[0]?.name, 'Renamed Squad')
    assert.equal(afterRename.layout?.squads[0]?.color, 'cyan')

    // 2. Wallboard sends color patch via POST /api/layout without knowing about rename yet
    const http = await import('node:http')
    const baseUrl = `http://127.0.0.1:${wall!.port}`
    const postRes = await new Promise<{ status: number; json: { layout?: HqLayoutConfig } }>((resolve, reject) => {
      const body = JSON.stringify({ kind: 'patchSquad', squadId: 'sq_race', color: 'orange' })
      const req = http.request(
        `${baseUrl}/api/layout?token=${encodeURIComponent(wall!.token)}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        (res) => {
          let raw = ''
          res.on('data', (c) => { raw += String(c) })
          res.on('end', () => resolve({ status: res.statusCode || 0, json: JSON.parse(raw) }))
        }
      )
      req.on('error', reject)
      req.write(body)
      req.end()
    })

    assert.equal(postRes.status, 200)
    assert.equal(postRes.json.layout?.squads[0]?.name, 'Renamed Squad', 'patchSquad color must preserve concurrent sidebar rename')
    assert.equal(postRes.json.layout?.squads[0]?.color, 'orange', 'patchSquad color must update squad color')

    const finalSnap = await worker.request('hq.getSnapshot')
    assert.equal(finalSnap.layout?.squads[0]?.name, 'Renamed Squad')
    assert.equal(finalSnap.layout?.squads[0]?.color, 'orange')
  } finally {
    await worker.deactivate()
  }
})

test('v0.6.3: panel.html rebalances Bot/Mesh/Host lanes, Matrix rain + radar, hotkeys, 2-line summaries, unbroken pills, and zero 4-worker UI clip', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')

  const scripts = panelHtml.match(/<script>([\s\S]*?)<\/script>/g) || []
  assert.equal(scripts.length, 1)
  const scriptSrc = (scripts[0] || '').replace(/^<script>/, '').replace(/<\/script>$/, '')
  let parseErr: unknown = null
  try {
    new Function(scriptSrc)
  } catch (err) {
    parseErr = err
  }
  assert.equal(parseErr, null, 'panel.html inline script must parse cleanly')

  // Wide & medium deck-grid breakpoints apply to both normal mode and wall-mode with v0.6.3 R1 proportions
  assert.match(panelHtml, /@media\s*\(min-width:\s*960px\)\s*and\s*\(max-width:\s*1439px\)\s*\{\s*\.deck-grid,\s*body\.wall-mode\s+\.deck-grid\s*\{\s*grid-template-columns:\s*clamp\(256px,\s*29vw,\s*370px\)\s+minmax\(150px,\s*0\.56fr\)\s+minmax\(436px,\s*1\.04fr\);/)
  assert.match(panelHtml, /@media\s*\(min-width:\s*1440px\)\s*\{\s*\.deck-grid,\s*body\.wall-mode\s+\.deck-grid\s*\{\s*grid-template-columns:\s*clamp\(350px,\s*24vw,\s*470px\)\s+minmax\(360px,\s*1fr\)\s+clamp\(580px,\s*41\.5vw,\s*840px\);/)
  assert.match(panelHtml, /body\.wall-mode\s+\.deck-grid\s*\{\s*flex:\s*1;\s*grid-template-columns:\s*clamp\(190px,\s*24vw,\s*270px\)\s+minmax\(115px,\s*0\.50fr\)\s+minmax\(360px,\s*1\.10fr\);/)
  assert.match(panelHtml, /@media\s*\(max-width:\s*959px\)\s*\{\s*body\.wall-mode\s+\.gauges-row\.has-gpu\s*\{\s*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/)
  assert.match(panelHtml, /@media\s*\(max-width:\s*760px\)[\s\S]*?body:not\(\.wall-mode\)\s+\.deck-grid\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/)
  assert.match(panelHtml, /\.tac-right\s*\{[^}]*flex-wrap:\s*nowrap;/)
  assert.match(panelHtml, /if\s*\(isTyping\s*\|\|\s*ev\.metaKey\s*\|\|\s*ev\.ctrlKey\s*\|\|\s*ev\.altKey\)\s*return;/)
  assert.match(panelHtml, /if\s*\(isColorPickerOpen\(\)\s*\|\|\s*isSquadModalOpen\(\)\s*\|\|\s*isInspectorOpen\(\)\)\s*return;/)

  // v0.6.3 Matrix Digital Rain + Holographic Radar + Hotkey + Toggle contracts
  assert.match(panelHtml, /id="matrixToggleBtn"/)
  assert.match(panelHtml, /hqRadarMatrixRain/)
  assert.match(panelHtml, /MATRIX_GLYPHS/)
  assert.match(panelHtml, /matrixStreams/)
  assert.match(panelHtml, /cinMatrixCols/)
  assert.match(panelHtml, /prefers-reduced-motion:\s*reduce/)
  assert.match(panelHtml, /k === '1'[\s\S]*?switchCmdTab\('jobs'\)/)
  assert.match(panelHtml, /k === '2'[\s\S]*?switchCmdTab\('feed'\)/)
  assert.match(panelHtml, /k === '3'[\s\S]*?switchCmdTab\('alerts'\)/)
  assert.match(panelHtml, /k === 'n'/)
  assert.match(panelHtml, /k === 'm'[\s\S]*?matrixToggleBtn\.click\(\)/)

  // 2-line wrapped summaries on Bot and Worker cards
  assert.match(panelHtml, /\.bot-task\s*\{[\s\S]*?-webkit-line-clamp:\s*2;[\s\S]*?line-height:\s*1\.35;/)
  assert.match(panelHtml, /\.ws-task\s*\{[\s\S]*?-webkit-line-clamp:\s*2;[\s\S]*?line-height:\s*1\.35;/)

  // Unbreakable pills/badges
  assert.match(panelHtml, /\.pill\s*\{[\s\S]*?white-space:\s*nowrap;\s*flex-shrink:\s*0;/)
  assert.match(panelHtml, /\.sat-pill\s*\{[\s\S]*?white-space:\s*nowrap;\s*flex-shrink:\s*0;/)
  assert.match(panelHtml, /\.agent-badge\s*\{[\s\S]*?white-space:\s*nowrap;/)
  assert.match(panelHtml, /\.route-tag\s*\{[\s\S]*?flex-shrink:\s*0;\s*white-space:\s*nowrap;/)

  // UI renders all returned host workers (never artificially sliced at 4) and ResizeObserver watches columns
  assert.equal(
    /filter\(\(w\)\s*=>\s*w\.host\s*===\s*h\.id\s*&&\s*workerMatches\(w\)\)\.slice\(0,\s*4\)/.test(panelHtml),
    false,
    'panel.html must not slice host workers to 4'
  )
  assert.match(panelHtml, /ro\.observe\(brainBay\)/)
  assert.match(panelHtml, /ro\.observe\(computeBay\)/)

  // P1-1 & P1-2: non-crushing Ops Feed / Alert Desk rows and wrapping unbroken tokens
  assert.match(panelHtml, /\.feed-item\s*\{[\s\S]*?flex-shrink:\s*0;/)
  assert.match(panelHtml, /\.alert-card\s*\{[\s\S]*?flex-shrink:\s*0;/)
  assert.match(panelHtml, /\.alert-actions\s*\{[\s\S]*?flex-shrink:\s*0;/)
  assert.match(panelHtml, /\.alert-title\s*\{[\s\S]*?overflow-wrap:\s*anywhere;\s*word-break:\s*break-word;/)
})

async function openHeadlessCdpSession(browserBin: string, userDataDir: string) {
  const { spawn } = await import('node:child_process')

  const terminateProc = (proc: ReturnType<typeof spawn>) =>
    new Promise<void>((resolve) => {
      if (proc.exitCode != null || proc.signalCode != null) {
        resolve()
        return
      }
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        clearTimeout(sigkillTimer)
        clearTimeout(hardTimer)
        resolve()
      }
      proc.on('exit', done)
      try { proc.kill('SIGTERM') } catch { done() }
      const sigkillTimer = setTimeout(() => {
        try { proc.kill('SIGKILL') } catch { done() }
      }, 600)
      const hardTimer = setTimeout(done, 1500)
    })

  let lastErr: Error | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    const chromeProc = spawn(
      browserBin,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-crash-reporter',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        'about:blank'
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    )
    let exitedEarlyNull = false
    try {
      const wsUrl = await new Promise<string>((resolve, reject) => {
        let buf = ''
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for DevTools WebSocket URL. Output: ${buf}`)), 10_000)
        const onData = (chunk: Uint8Array | string) => {
          buf += String(chunk)
          const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/)
          if (m?.[1]) {
            clearTimeout(timer)
            resolve(m[1])
          }
        }
        chromeProc.stderr.on('data', onData)
        chromeProc.stdout.on('data', onData)
        chromeProc.on('exit', (code: number | null) => {
          clearTimeout(timer)
          if (code === null) exitedEarlyNull = true
          reject(new Error(`Chrome exited early (${code}): ${buf}`))
        })
      })

      const httpBase = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '')
      let pageWsUrl: string | null = null
      for (let i = 0; i < 40; i++) {
        const targetsRes = await fetch(`${httpBase}/json/list`)
        const targets = (await targetsRes.json()) as Array<{ webSocketDebuggerUrl?: string; type?: string }>
        const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
        if (pageTarget?.webSocketDebuggerUrl) {
          pageWsUrl = pageTarget.webSocketDebuggerUrl
          break
        }
        await new Promise((r) => setTimeout(r, 50))
      }
      if (!pageWsUrl) throw new Error('No CDP page target appeared')

      const ws = new WebSocket(pageWsUrl)
      await new Promise<void>((resolve, reject) => {
        ws.addEventListener('open', () => resolve(), { once: true })
        ws.addEventListener('error', (err) => reject(err), { once: true })
      })

      let seq = 0
      const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data)) as { id?: number; result?: unknown; error?: { message?: string } }
        if (typeof msg.id === 'number' && pending.has(msg.id)) {
          const p = pending.get(msg.id)!
          pending.delete(msg.id)
          if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'))
          else p.resolve(msg.result)
        }
      })
      const cdp = (method: string, params: Record<string, unknown> = {}) =>
        new Promise<Record<string, unknown>>((resolve, reject) => {
          const id = ++seq
          pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
          ws.send(JSON.stringify({ id, method, params }))
        })

      const close = async () => {
        await cdp('Browser.close').catch(() => {})
        try { ws.close() } catch {}
        await terminateProc(chromeProc)
      }
      return { cdp, close }
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err))
      await terminateProc(chromeProc)
      if (attempt === 0 && exitedEarlyNull) {
        await new Promise((r) => setTimeout(r, 150))
        continue
      }
      throw lastErr
    }
  }
  throw lastErr || new Error('Failed to launch headless CDP session')
}

test('v0.6.3: headless Chromium CDP verifies lane proportions, 2560px cap, Matrix toggle, hotkeys, 2-line bot summary, unbroken STALLED pill, and zero right-edge clipping', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')

  const findBrowserBinary = async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser'
    )
    for (const c of candidates) {
      try {
        await fs.access(c)
        return c
      } catch {}
    }
    return null
  }

  const browserBin = await findBrowserBinary()
  if (!browserBin) {
    throw new Error('Headless Chromium/Chrome binary is required for v0.6.2 CDP layout verification')
  }

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const now = Date.now()
  const mockSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'DEV-HOST-M1',
    summary: {
      totalBots: 3,
      workingBots: 2,
      onlineHosts: 2,
      activeWorkers: 3,
      needsYouCount: 1
    },
    hosts: [
      {
        id: 'local',
        label: 'DEV-HOST-M1',
        role: 'LOCAL CONTROL PLANE',
        specs: '10C · 32GB · macOS',
        endpoint: 'ws://100.64.0.23:6768',
        online: true,
        offlineSince: null,
        isControlPlane: true,
        activeWorkers: 2,
        totalWorkspaces: 5,
        metrics: {
          cpuPct: 42,
          ramPct: 68,
          ramUsedGb: 21.8,
          ramTotalGb: 32,
          diskPct: 89,
          diskFreeGb: 55.2,
          load1: 2.4,
          cores: 10,
          osName: 'macOS',
          gpu: null
        }
      },
      {
        id: 'gpu-box',
        label: 'GPU-NODE-01',
        role: 'GPU COMPUTE NODE',
        specs: '16C · 64GB · RTX 4090',
        endpoint: 'ws://100.64.0.42:6768',
        online: true,
        offlineSince: null,
        isControlPlane: false,
        activeWorkers: 1,
        totalWorkspaces: 1,
        metrics: {
          cpuPct: 61,
          ramPct: 54,
          ramUsedGb: 34.5,
          ramTotalGb: 64,
          diskPct: 48,
          diskFreeGb: 412,
          load1: 4.1,
          cores: 16,
          osName: 'Linux',
          gpu: { name: 'RTX 4090', utilPct: 78, vramUsedMiB: 16400, vramTotalMiB: 24564, tempC: 66, powerW: 260 }
        }
      }
    ],
    bots: [
      {
        id: 'b1',
        name: 'Orion Copilot',
        shortName: 'Orion',
        role: 'copilot',
        squad: 'command',
        agent: 'antigravity',
        model: '4-NEON',
        state: 'working',
        activeToolName: 'Bash',
        activeSessionTitle: 'Implement wider Bot & Host lanes with responsive two-line task summaries and unbroken status pills across all viewport sizes',
        activeDispatchCount: 2,
        unreadCount: 0,
        needsYouCount: 0,
        needsYouSummary: null,
        progressPct: 85,
        botHost: 'local',
        primaryHost: 'local',
        secondaryHost: 'gpu-box',
        targetHosts: ['local', 'gpu-box'],
        activeHosts: ['local'],
        recentHosts: ['gpu-box'],
        workspaceId: 'ws-b1',
        workspacePath: '/work/cyber-hq-radar'
      },
      {
        id: 'b2',
        name: 'Alpha Delivery',
        shortName: 'AlphaDev',
        role: 'delivery',
        squad: 'alpha',
        agent: 'codex',
        model: '5.3',
        state: 'working',
        activeToolName: 'Edit',
        activeSessionTitle: 'Verify zero horizontal clipping on host headers, worker slots, and squad banners',
        activeDispatchCount: 1,
        unreadCount: 0,
        needsYouCount: 1,
        needsYouSummary: '#42 Approve camera keyframe export preset',
        progressPct: 60,
        botHost: 'local',
        primaryHost: 'gpu-box',
        secondaryHost: null,
        targetHosts: ['gpu-box'],
        activeHosts: ['gpu-box'],
        recentHosts: [],
        workspaceId: 'ws-b2',
        workspacePath: '/work/alpha'
      },
      {
        id: 'b3',
        name: 'Alpha QA',
        shortName: 'AlphaQA',
        role: 'qa',
        squad: 'alpha',
        agent: 'claude',
        model: null,
        state: 'idle',
        activeToolName: null,
        activeSessionTitle: 'Ready for headless Chromium geometry verification across viewports',
        activeDispatchCount: 0,
        unreadCount: 0,
        needsYouCount: 0,
        needsYouSummary: null,
        progressPct: null,
        botHost: 'local',
        primaryHost: 'local',
        secondaryHost: null,
        targetHosts: ['local'],
        activeHosts: [],
        recentHosts: ['local'],
        workspaceId: 'ws-b3',
        workspacePath: '/work/alpha-qa'
      }
    ],
    workers: [
      {
        id: 'w1',
        title: 'feat-3d-code-shots-world-camera',
        host: 'local',
        bot: 'Orion Copilot',
        squad: 'command',
        state: 'working',
        stalled: true,
        progressPct: 85,
        progressSource: 'comment',
        agent: 'antigravity',
        model: '4-NEON',
        branch: 'feat-3d-code-shots-world-camera',
        sessionTitle: 'Render world-space camera keyframes and verify multi-line worker task summary layout without clipping',
        activeToolName: 'Bash',
        dispatchId: 'disp-1',
        workspaceId: 'ws-1',
        workspacePath: '/work/feat-3d-code-shots-world-camera',
        lastActivityAt: now - 50 * 60_000
      },
      {
        id: 'w2',
        title: 'feat-v062-wider-bot-host-lanes',
        host: 'local',
        bot: 'Orion Copilot',
        squad: 'command',
        state: 'working',
        stalled: false,
        progressPct: 72,
        agent: 'codex',
        branch: 'feat-v062-wider-bot-host-lanes',
        sessionTitle: 'Expand Bot Brains and Hosts columns while keeping center mesh proportional',
        dispatchId: 'disp-2',
        workspaceId: 'ws-2',
        workspacePath: '/work/feat-v062-wider-bot-host-lanes',
        lastActivityAt: now - 60_000
      },
      {
        id: 'w3',
        title: 'fix-pill-wrap-guard',
        host: 'local',
        bot: 'Alpha QA',
        squad: 'alpha',
        state: 'permission',
        stalled: false,
        progressPct: null,
        agent: 'opencode',
        branch: 'fix-pill-wrap-guard',
        sessionTitle: 'Approve synthetic permission test prompt',
        dispatchId: 'disp-3',
        workspaceId: 'ws-3',
        workspacePath: '/work/fix-pill-wrap-guard',
        lastActivityAt: now - 120_000
      },
      {
        id: 'w4',
        title: 'chore-smoke-check-4',
        host: 'local',
        bot: 'Alpha QA',
        squad: 'alpha',
        state: 'succeeded',
        stalled: false,
        progressPct: 100,
        agent: 'claude',
        branch: 'chore-smoke-check-4',
        sessionTitle: 'Smoke check completed cleanly',
        dispatchId: 'disp-4',
        workspaceId: 'ws-4',
        workspacePath: '/work/chore-smoke-check-4',
        lastActivityAt: now - 300_000
      },
      {
        id: 'w5',
        title: 'chore-fifth-worker-visible',
        host: 'local',
        bot: 'Alpha QA',
        squad: 'alpha',
        state: 'idle',
        stalled: false,
        progressPct: null,
        agent: 'cursor',
        branch: 'chore-fifth-worker-visible',
        sessionTitle: 'Fifth worker on host must remain visible without 4-item clip',
        dispatchId: 'disp-5',
        workspaceId: 'ws-5',
        workspacePath: '/work/chore-fifth-worker-visible',
        lastActivityAt: now - 600_000
      },
      {
        id: 'w6',
        title: 'feat/restoreArchivedPageInteractionsDuringNestedWorkspaceTransitions',
        host: 'gpu-box',
        bot: 'Alpha Delivery',
        squad: 'alpha',
        state: 'working',
        stalled: true,
        progressPct: 60,
        agent: 'codex',
        branch: 'feat/restoreArchivedPageInteractionsDuringNestedWorkspaceTransitions',
        sessionTitle: 'Restore archived page interactions during nested workspace transitions',
        dispatchId: 'disp-6',
        workspaceId: 'ws-6',
        workspacePath: '/work/gpu-shader-bake',
        lastActivityAt: now - 65 * 60_000
      }
    ],
    needsYou: Array.from({ length: 20 }, (_, idx) => ({
      id: `ny-${idx + 1}`,
      kind: 'item',
      number: 40 + idx,
      bot: idx % 2 === 0 ? 'Alpha Delivery' : 'Orion Copilot',
      host: 'local',
      title: `Approve synthetic preset #${40 + idx}`,
      question: `Approve synthetic camera keyframe preset #${40 + idx} for feat/restoreArchivedPageInteractionsDuringNestedWorkspaceTransitions?`,
      replyCount: 2,
      updatedAt: now - (idx + 1) * 60_000
    })),
    events: [{ ts: now, kind: 'system', message: 'HEADLESS CDP GEOMETRY VERIFICATION ACTIVE' }],
    opsFeed: Array.from({ length: 60 }, (_, idx) => ({
      id: `f-${idx + 1}`,
      ts: now - idx * 15_000,
      severity: idx % 4 === 0 ? 'warn' : idx % 3 === 0 ? 'ok' : 'info',
      category: 'worker',
      message: idx === 0
        ? 'GPU-NODE-01: feat/restoreArchivedPageInteractionsDuringNestedWorkspaceTransitions STALLED 65m'
        : `DEV-HOST-M1: worker transition #${idx + 1} completed cleanly`,
      host: idx === 0 ? 'gpu-box' : 'local',
      bot: 'Orion Copilot',
      workerId: idx === 0 ? 'w6' : 'w1'
    })),
    layout: {
      version: 1,
      sfxEnabled: false,
      squads: [
        { id: 'sq_alpha', name: 'Alpha Squad', color: 'cyan', collapsed: false, botKeys: ['Alpha Delivery', 'Alpha QA'] }
      ],
      items: [
        { kind: 'bot', botKey: 'Orion Copilot' },
        { kind: 'squad', squadId: 'sq_alpha' }
      ]
    }
  }

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    if (reqUrl.pathname === '/api/snapshot' || reqUrl.pathname === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(mockSnap))
      return
    }
    if (reqUrl.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      res.write(`event: snapshot\ndata: ${JSON.stringify(mockSnap)}\n\n`)
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`

  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-cdp-'))
  const session = await openHeadlessCdpSession(browserBin, userDataDir).catch(async (err) => {
    server.close()
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = session

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
      await cdp('Page.addScriptToEvaluateOnNewDocument', {
        source: `
          window.__pageErrors = [];
          window.__consoleErrors = [];
          window.addEventListener('error', (e) => window.__pageErrors.push(String(e.message || e.error || 'error')));
          window.addEventListener('unhandledrejection', (e) => window.__pageErrors.push(String(e.reason || 'unhandledrejection')));
          const origConsoleError = console.error.bind(console);
          console.error = (...args) => {
            window.__consoleErrors.push(args.map((x) => String(x)).join(' '));
            origConsoleError(...args);
          };
          if (!new URLSearchParams(location.search).has('wall')) {
            window.orca = {
              plugin: {
                on() {},
                async request(name) {
                  if (name === 'hq.getSnapshot') {
                    const r = await fetch('/mock-snap');
                    return r.json();
                  }
                  return { ok: true };
                }
              }
            };
          }
        `
      })

      const inspectViewport = async (width: number, height: number, wall = false, densityMode?: 'compact' | 'full') => {
        if (densityMode) {
          await cdp('Runtime.evaluate', {
            expression: `window.localStorage?.setItem('hqRadarDensityMode', ${JSON.stringify(densityMode)})`,
            returnByValue: true
          }).catch(() => {})
        }
        await cdp('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false
        })
        await cdp('Page.navigate', {
          url: wall ? `${baseUrl}/?wall=1&token=test-tok` : `${baseUrl}/`
        })
        // Wait until host pods & live worker slots render
        for (let i = 0; i < 120; i++) {
          const check = await cdp('Runtime.evaluate', {
            expression: `(() => ({ hosts: document.querySelectorAll('.host-pod').length, workers: document.querySelectorAll('.worker-slot').length }))()`,
            returnByValue: true
          })
          const val = (check.result as { value?: { hosts?: number; workers?: number } })?.value
          if ((val?.hosts || 0) >= 2 && (val?.workers || 0) >= 4) break
          await new Promise((r) => setTimeout(r, 50))
        }
        await new Promise((r) => setTimeout(r, 120))

        const collectMetrics = async () => {
          const evalRes = await cdp('Runtime.evaluate', {
            returnByValue: true,
            expression: `(() => {
              const rect = (el) => {
                if (!el) return null;
                const r = el.getBoundingClientRect();
                return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
              };
              const overlaps = (a, b) => {
                if (!a || !b) return false;
                return a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
              };
              const deckStage = document.getElementById('deckStage');
              const deckGrid = document.getElementById('deckGrid');
              const brainBay = document.getElementById('brainBay');
              const meshLane = document.querySelector('.mesh-lane');
              const commandBay = document.getElementById('commandBay');
              const botTask = document.querySelector('.bot-node[data-bot-name="Orion Copilot"] .bot-task');
              const botTaskStyle = botTask ? getComputedStyle(botTask) : null;
              const localHostCard = document.querySelector('.host-pod[data-host-pod="local"]');
              const localHostWorkers = localHostCard ? localHostCard.querySelectorAll('.worker-slot').length : 0;
              const localDoneToggle = localHostCard ? localHostCard.querySelector('.hw-done-toggle') : null;

              const stallPills = [...document.querySelectorAll('.pill.stall')].map((el) => ({
                text: el.textContent,
                rects: el.getClientRects().length,
                height: el.getBoundingClientRect().height
              }));
              const allPills = [...document.querySelectorAll('.pill, .sat-pill, .agent-badge, .route-tag, .prog-badge, .host-role-chip, .sq-hdr-pill')].map((el) => ({
                cls: el.className,
                text: el.textContent,
                height: el.getBoundingClientRect().height
              }));

              const overflowErrors = [];
              for (const sel of ['.host-header', '.host-pod', '.worker-slot', '.bot-node', '.host-hdr', '.host-meta', '.gauge']) {
                for (const el of document.querySelectorAll(sel)) {
                  if (el.scrollWidth > el.clientWidth + 1) {
                    overflowErrors.push(sel + ' scrollWidth(' + el.scrollWidth + ') > clientWidth(' + el.clientWidth + ')');
                  }
                  const hostPod = el.closest('.host-pod');
                  if (hostPod && el.getBoundingClientRect().right > hostPod.getBoundingClientRect().right + 1) {
                    overflowErrors.push(sel + ' right(' + el.getBoundingClientRect().right + ') > hostPod.right(' + hostPod.getBoundingClientRect().right + ')');
                  }
                }
              }

              const searchRect = rect(document.getElementById('hqSearchInput'));
              const densityBtnRect = rect(document.getElementById('densityToggleBtn'));
              const matrixBtnRect = rect(document.getElementById('matrixToggleBtn'));
              const sfxBtnRect = rect(document.getElementById('sfxToggleBtn'));

              const slotOverlaps = [];
              for (const slot of document.querySelectorAll('.worker-slot')) {
                const parts = [
                  { name: 'ws-title', r: rect(slot.querySelector('.ws-title')) },
                  { name: 'pill-state', r: rect(slot.querySelector('.ws-badges .pill:not(.stall)')) },
                  { name: 'pill-stall', r: rect(slot.querySelector('.ws-badges .pill.stall')) },
                  { name: 'ws-via', r: rect(slot.querySelector('.ws-via')) },
                  { name: 'agent-badge', r: rect(slot.querySelector('.agent-badge')) },
                  { name: 'ws-inspect', r: rect(slot.querySelector('.ws-inspect')) },
                  { name: 'ws-jump', r: rect(slot.querySelector('.ws-jump')) }
                ].filter((p) => p.r && p.r.width > 0 && p.r.height > 0);
                for (let i = 0; i < parts.length; i++) {
                  for (let j = i + 1; j < parts.length; j++) {
                    if (overlaps(parts[i].r, parts[j].r)) {
                      slotOverlaps.push(parts[i].name + ' overlaps ' + parts[j].name);
                    }
                  }
                }
              }

              return {
                innerWidth: window.innerWidth,
                docScrollWidth: document.documentElement.scrollWidth,
                gridWidth: deckGrid ? deckGrid.clientWidth : 0,
                gridScrollWidth: deckGrid ? deckGrid.scrollWidth : 0,
                deckStageRect: rect(deckStage),
                gridRect: rect(deckGrid),
                brainRect: rect(brainBay),
                meshRect: rect(meshLane),
                commandRect: rect(commandBay),
                isDensityCompact: document.body.classList.contains('density-compact'),
                localDoneToggleText: localDoneToggle ? localDoneToggle.textContent : null,
                tacBarSingleRow: Boolean(
                  searchRect && densityBtnRect && matrixBtnRect && sfxBtnRect &&
                  Math.abs(searchRect.top - densityBtnRect.top) <= 8 &&
                  Math.abs(searchRect.top - matrixBtnRect.top) <= 8 &&
                  Math.abs(matrixBtnRect.top - sfxBtnRect.top) <= 8
                ),
                localHostWorkers,
                botTaskClamp: botTaskStyle ? botTaskStyle.webkitLineClamp : null,
                botTaskHeight: botTask ? botTask.getBoundingClientRect().height : 0,
                botTaskLineHeight: botTaskStyle ? parseFloat(botTaskStyle.lineHeight) : 0,
                stallPills,
                tallPills: allPills.filter((p) => p.height > 24),
                overflowErrors,
                slotOverlaps
              };
            })()`
          })
          const evalTabsRes = await cdp('Runtime.evaluate', {
            returnByValue: true,
            expression: `(() => {
              const feedTab = document.querySelector('[data-cmd-tab="feed"]');
              const alertTab = document.querySelector('[data-cmd-tab="alerts"]');
              const jobsTab = document.querySelector('[data-cmd-tab="jobs"]');

              feedTab.click();
              const feedList = document.getElementById('opsFeedView');
              const feedItems = [...feedList.querySelectorAll('.feed-item')];
              const minFeedHeight = feedItems.reduce((m, el) => Math.min(m, el.getBoundingClientRect().height), Infinity);
              const feedOverflowErrors = [];
              if (feedList.scrollWidth > feedList.clientWidth + 1) {
                feedOverflowErrors.push('opsFeedView scrollWidth(' + feedList.scrollWidth + ') > clientWidth(' + feedList.clientWidth + ')');
              }
              for (const el of feedList.querySelectorAll('.feed-item, .feed-msg')) {
                if (el.scrollWidth > el.clientWidth + 1) {
                  feedOverflowErrors.push(el.className + ' scrollWidth(' + el.scrollWidth + ') > clientWidth(' + el.clientWidth + ')');
                }
              }
              const feedScrollable = feedList.scrollHeight > feedList.clientHeight;

              alertTab.click();
              const alertList = document.getElementById('alertDeskView');
              const alertCards = [...alertList.querySelectorAll('.alert-card')];
              const alertOverflowErrors = [];
              if (alertList.scrollWidth > alertList.clientWidth + 1) {
                alertOverflowErrors.push('alertDeskView scrollWidth(' + alertList.scrollWidth + ') > clientWidth(' + alertList.clientWidth + ')');
              }
              for (const el of alertList.querySelectorAll('.alert-card, .alert-title, .alert-top, .alert-sub')) {
                if (el.scrollWidth > el.clientWidth + 1) {
                  alertOverflowErrors.push(el.className + ' scrollWidth(' + el.scrollWidth + ') > clientWidth(' + el.clientWidth + ')');
                }
                const card = el.closest('.alert-card');
                if (card && el.getBoundingClientRect().right > card.getBoundingClientRect().right + 1) {
                  alertOverflowErrors.push(el.className + ' right > card.right');
                }
              }
              const alertButtons = [...alertList.querySelectorAll('.alert-btn')];
              const crushedButtons = [];
              for (const btn of alertButtons) {
                const r = btn.getBoundingClientRect();
                const cardR = btn.closest('.alert-card').getBoundingClientRect();
                if (r.height < 20 || r.width < 20) crushedButtons.push(btn.textContent + ' size=' + r.width + 'x' + r.height);
                if (r.bottom > cardR.bottom + 1 || r.right > cardR.right + 1) crushedButtons.push(btn.textContent + ' clipped in card');
              }
              const alertScrollable = alertList.scrollHeight > alertList.clientHeight;

              jobsTab.click();
              return {
                feedCount: feedItems.length,
                minFeedHeight,
                feedScrollable,
                feedOverflowErrors,
                alertCount: alertCards.length,
                alertButtonCount: alertButtons.length,
                crushedButtons,
                alertScrollable,
                alertOverflowErrors
              };
            })()`
          })
          const tabs = (evalTabsRes.result as { value: Record<string, unknown> }).value as {
            feedCount: number
            minFeedHeight: number
            feedScrollable: boolean
            feedOverflowErrors: string[]
            alertCount: number
            alertButtonCount: number
            crushedButtons: string[]
            alertScrollable: boolean
            alertOverflowErrors: string[]
          }
          const jobs = (evalRes.result as { value: Record<string, unknown> }).value as {
            innerWidth: number
            docScrollWidth: number
            gridWidth: number
            gridScrollWidth: number
            deckStageRect: { left: number; right: number; width: number }
            gridRect: { left: number; right: number; width: number }
            brainRect: { left: number; right: number; width: number }
            meshRect: { left: number; right: number; width: number }
            commandRect: { left: number; right: number; width: number }
            isDensityCompact: boolean
            localDoneToggleText: string | null
            tacBarSingleRow: boolean
            localHostWorkers: number
            botTaskClamp: string | null
            botTaskHeight: number
            botTaskLineHeight: number
            stallPills: Array<{ text: string; rects: number; height: number }>
            tallPills: Array<{ cls: string; text: string; height: number }>
            overflowErrors: string[]
            slotOverlaps: string[]
          }
          return { ...jobs, tabs }
        }

        const initialMetrics = await collectMetrics()
        return { ...initialMetrics, collectMetrics }
      }

      const assertTabsHealthy = (m: Pick<Awaited<ReturnType<typeof inspectViewport>>, 'tabs' | 'isDensityCompact' | 'innerWidth'>, label: string) => {
        const expectsInnerScroll = m.isDensityCompact || m.innerWidth < 960
        assert.equal(m.tabs.feedCount, 60, `${label}: expected 60 Ops Feed rows`)
        assert.ok(m.tabs.minFeedHeight >= 20, `${label}: Ops Feed row height=${m.tabs.minFeedHeight} must be >= 20px (not crushed)`)
        assert.equal(m.tabs.feedScrollable, expectsInnerScroll, `${label}: Ops Feed container scroll must be ${expectsInnerScroll}`)
        assert.deepEqual(m.tabs.feedOverflowErrors, [], `${label}: Ops Feed zero horizontal overflow`)

        assert.ok(m.tabs.alertCount >= 22, `${label}: expected >= 22 Alert Desk cards (got ${m.tabs.alertCount})`)
        assert.ok(m.tabs.alertButtonCount >= 62, `${label}: expected all Jump/Inspect/Snooze buttons rendered`)
        assert.deepEqual(m.tabs.crushedButtons, [], `${label}: Alert Desk buttons must not be crushed or clipped`)
        assert.equal(m.tabs.alertScrollable, expectsInnerScroll, `${label}: Alert Desk container scroll must be ${expectsInnerScroll}`)
        assert.deepEqual(m.tabs.alertOverflowErrors, [], `${label}: Alert Desk zero horizontal overflow / wrapping`)
      }

      // 1. 1920px Desktop (normal mode + wall-mode): test BOTH FIT SCREEN default and SCROLL 1:1 toggle
      for (const isWall of [false, true]) {
        const m1920Compact = await inspectViewport(1920, 1080, isWall, 'compact')
        assert.equal(m1920Compact.isDensityCompact, true, `1920px (wall=${isWall}) must default to FIT SCREEN (density-compact)`)
        assert.equal(m1920Compact.localHostWorkers, 3, `1920px (wall=${isWall}) FIT SCREEN must show 3 live workers on local host`)
        assert.match(m1920Compact.localDoneToggleText || '', /2 COMPLETED \/ IDLE/)
        assert.ok(m1920Compact.brainRect.width >= 380 && m1920Compact.brainRect.width <= 480, `1920px (wall=${isWall}) brainBay width=${m1920Compact.brainRect.width} must be in [380, 480]`)
        assert.ok(m1920Compact.commandRect.width >= 760 && m1920Compact.commandRect.width <= 840, `1920px (wall=${isWall}) commandBay width=${m1920Compact.commandRect.width} must be in [760, 840]`)
        assert.ok(m1920Compact.meshRect.width >= 580, `1920px (wall=${isWall}) meshLane width=${m1920Compact.meshRect.width} must be >= 580px`)
        assert.ok(m1920Compact.commandRect.width > m1920Compact.meshRect.width, `1920px (wall=${isWall}) Hosts must be wider than mesh`)
        assert.ok(m1920Compact.commandRect.right <= m1920Compact.deckStageRect.right + 1, `1920px (wall=${isWall}) commandBay right must stay inside deckStage`)
        assert.equal(m1920Compact.tacBarSingleRow, true, `1920px (wall=${isWall}) .tac-right controls must stay on one single row`)
        assert.ok(m1920Compact.docScrollWidth <= m1920Compact.innerWidth + 1, `1920px (wall=${isWall}) zero doc horizontal overflow`)
        assert.ok(m1920Compact.gridScrollWidth <= m1920Compact.gridWidth + 1, `1920px (wall=${isWall}) zero grid horizontal overflow`)
        assert.deepEqual(m1920Compact.overflowErrors, [], `1920px (wall=${isWall}) compact overflowErrors`)
        assert.deepEqual(m1920Compact.slotOverlaps, [], `1920px (wall=${isWall}) compact slotOverlaps`)
        assert.deepEqual(m1920Compact.tallPills, [], `1920px (wall=${isWall}) compact tallPills`)
        if (!isWall) assertTabsHealthy(m1920Compact, '1920px compact')

        // Interactive .hw-done-toggle expand -> 5 workers, fold -> 3 workers (without toggling Host Spotlight)
        const toggleCheck = await cdp('Runtime.evaluate', {
          returnByValue: true,
          expression: `(() => {
            const btn1 = document.querySelector('.host-pod[data-host-pod="local"] .hw-done-toggle');
            btn1?.click();
            const expandedCnt = document.querySelectorAll('.host-pod[data-host-pod="local"] .worker-slot').length;
            const spotAfterExpand = Boolean(document.querySelector('.host-pod[data-host-pod="local"]')?.classList.contains('hi'));
            const btn2 = document.querySelector('.host-pod[data-host-pod="local"] .hw-done-toggle');
            btn2?.click();
            const foldedCnt = document.querySelectorAll('.host-pod[data-host-pod="local"] .worker-slot').length;
            return { expandedCnt, spotAfterExpand, foldedCnt };
          })()`
        })
        const tv = (toggleCheck.result as { value: { expandedCnt: number; spotAfterExpand: boolean; foldedCnt: number } }).value
        assert.equal(tv.expandedCnt, 5, 'Clicking .hw-done-toggle must reveal all 5 local workers')
        assert.equal(tv.spotAfterExpand, false, 'Clicking .hw-done-toggle must not toggle Host Spotlight')
        assert.equal(tv.foldedCnt, 3, 'Clicking .hw-done-toggle again must fold back to 3 live workers')

        // Press 'd' to toggle into SCROLL 1:1 -> all 5 local workers render immediately
        await cdp('Runtime.evaluate', {
          returnByValue: true,
          expression: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }))`
        })
        const m1920 = await m1920Compact.collectMetrics()
        assert.equal(m1920.isDensityCompact, false, `1920px (wall=${isWall}) key 'd' must switch to SCROLL 1:1`)
        assert.equal(m1920.localHostWorkers, 5, 'All 5 local host workers must render immediately in SCROLL 1:1')
        assert.equal(m1920.tacBarSingleRow, true, `1920px SCROLL 1:1 (wall=${isWall}) .tac-right controls must stay on one single row`)
        assert.deepEqual(m1920.overflowErrors, [], `1920px SCROLL 1:1 (wall=${isWall}) overflowErrors`)
        assert.deepEqual(m1920.slotOverlaps, [], `1920px SCROLL 1:1 (wall=${isWall}) slotOverlaps`)
        assert.deepEqual(m1920.tallPills, [], `1920px SCROLL 1:1 (wall=${isWall}) tallPills`)
        if (!isWall) assertTabsHealthy(m1920, '1920px full')
      }

      // 1b. 2560x1080 Ultrawide Wallboard (Right Host lane capped at <= 845px)
      const m2560 = await inspectViewport(2560, 1080, true, 'full')
      assert.ok(m2560.brainRect.width >= 380 && m2560.brainRect.width <= 480, `2560px (wall=true) brainBay width=${m2560.brainRect.width} must be in [380, 480]`)
      assert.ok(m2560.commandRect.width >= 760 && m2560.commandRect.width <= 845, `2560px (wall=true) commandBay width=${m2560.commandRect.width} must be capped <= 845px`)
      assert.ok(m2560.meshRect.width >= 1150, `2560px (wall=true) meshLane width=${m2560.meshRect.width} must be >= 1150px`)
      assert.ok(m2560.commandRect.right <= m2560.deckStageRect.right + 1, '2560px (wall=true) commandBay right must stay inside deckStage')
      assert.ok(m2560.docScrollWidth <= m2560.innerWidth + 1, '2560px (wall=true) zero doc horizontal overflow')
      assert.ok(m2560.gridScrollWidth <= m2560.gridWidth + 1, '2560px (wall=true) zero grid horizontal overflow')
      assert.deepEqual(m2560.overflowErrors, [], '2560px (wall=true) overflowErrors')
      assert.deepEqual(m2560.slotOverlaps, [], '2560px (wall=true) slotOverlaps')
      assert.deepEqual(m2560.tallPills, [], '2560px (wall=true) tallPills')

      // 1c. Breakpoint Entry Boundaries (1440x900, 960x800, 800x800 wall=true)
      for (const isWall of [false, true]) {
        const m1440 = await inspectViewport(1440, 900, isWall)
        assert.ok(m1440.commandRect.right <= m1440.deckStageRect.right + 1, `1440px (wall=${isWall}) commandBay right(${m1440.commandRect.right}) <= deckStage.right(${m1440.deckStageRect.right})`)
        assert.ok(m1440.gridScrollWidth <= m1440.gridWidth + 1, `1440px (wall=${isWall}) zero grid horizontal overflow`)
        assert.ok(m1440.docScrollWidth <= m1440.innerWidth + 1, `1440px (wall=${isWall}) zero doc horizontal overflow`)
        assert.deepEqual(m1440.overflowErrors, [], `1440px (wall=${isWall}) overflowErrors`)

        const m960 = await inspectViewport(960, 800, isWall)
        assert.ok(m960.commandRect.right <= m960.deckStageRect.right + 1, `960px (wall=${isWall}) commandBay right(${m960.commandRect.right}) <= deckStage.right(${m960.deckStageRect.right})`)
        assert.ok(m960.gridScrollWidth <= m960.gridWidth + 1, `960px (wall=${isWall}) zero grid horizontal overflow`)
        assert.ok(m960.docScrollWidth <= m960.innerWidth + 1, `960px (wall=${isWall}) zero doc horizontal overflow`)
        assert.deepEqual(m960.overflowErrors, [], `960px (wall=${isWall}) overflowErrors`)
      }

      const m800 = await inspectViewport(800, 800, true)
      assert.ok(m800.commandRect.right <= m800.deckStageRect.right + 1, `800px (wall=true) commandBay right(${m800.commandRect.right}) <= deckStage.right(${m800.deckStageRect.right})`)
      assert.ok(m800.gridScrollWidth <= m800.gridWidth + 1, '800px (wall=true) zero grid horizontal overflow')
      assert.ok(m800.docScrollWidth <= m800.innerWidth + 1, '800px (wall=true) zero doc horizontal overflow')
      assert.deepEqual(m800.overflowErrors, [], '800px (wall=true) zero gpu-box host-pod/gauge overflow or clipping')

      // 2. 1175px & 1180px Wide Orca Panel
      for (const w of [1175, 1180]) {
        const mMed = await inspectViewport(w, 900, false)
        const combinedRatio = (mMed.brainRect.width + mMed.commandRect.width) / mMed.gridRect.width
        assert.ok(combinedRatio >= 0.72, `${w}px Bots+Hosts combined ratio=${combinedRatio.toFixed(3)} must be >= 0.72`)
        assert.ok(mMed.meshRect.width >= 240, `${w}px Center Mesh width=${mMed.meshRect.width} must be >= 240px`)
        assert.ok(mMed.commandRect.width <= 560, `${w}px Right Bay width=${mMed.commandRect.width} must be <= 560px`)
        assert.ok(mMed.commandRect.right <= mMed.deckStageRect.right + 1, `${w}px commandBay right must stay inside deckStage`)
        assert.ok(mMed.meshRect.left >= mMed.brainRect.right - 1, `${w}px mesh must not overlap brainBay`)
        assert.ok(mMed.commandRect.left >= mMed.meshRect.right - 1, `${w}px commandBay must not overlap mesh`)
        assert.equal(mMed.botTaskClamp, '2', `${w}px .bot-task must have -webkit-line-clamp: 2`)
        assert.ok(mMed.botTaskHeight > mMed.botTaskLineHeight * 1.4, `${w}px long bot summary must wrap to 2 lines (h=${mMed.botTaskHeight}, lh=${mMed.botTaskLineHeight})`)
        assert.equal(mMed.stallPills.length, 2)
        for (const sp of mMed.stallPills) {
          assert.equal(sp.rects, 1, `${w}px STALLED pill (${sp.text}) must render on 1 single line`)
          assert.ok(sp.height <= 24, `${w}px STALLED pill (${sp.text}) height <= 24`)
        }
        assert.deepEqual(mMed.tallPills, [], `${w}px no badge/pill may wrap`)
        assert.deepEqual(mMed.overflowErrors, [], `${w}px zero right-edge clipping`)
        assert.deepEqual(mMed.slotOverlaps, [], `${w}px zero worker slot element overlap`)
        assertTabsHealthy(mMed, `${w}px`)
      }

      // 3. 320px Narrow Orca Sidebar
      const m320 = await inspectViewport(320, 720, false)
      assert.ok(m320.gridScrollWidth <= m320.gridWidth + 1, `320px gridScrollWidth(${m320.gridScrollWidth}) <= gridWidth(${m320.gridWidth})`)
      assert.ok(m320.docScrollWidth <= m320.innerWidth + 1, `320px docScrollWidth(${m320.docScrollWidth}) <= innerWidth(${m320.innerWidth})`)
      assert.equal(m320.stallPills.length, 2)
      for (const sp of m320.stallPills) {
        assert.equal(sp.rects, 1, `320px STALLED pill (${sp.text}) must render on 1 single line`)
        assert.ok(sp.height <= 24, `320px STALLED pill (${sp.text}) height <= 24`)
      }
      assert.deepEqual(m320.tallPills, [], '320px no badge/pill may wrap')
      assert.deepEqual(m320.overflowErrors, [], '320px zero right-edge clipping')
      assert.deepEqual(m320.slotOverlaps, [], '320px zero worker slot element overlap')
      assertTabsHealthy(m320, '320px')

      // 4. Interactive #matrixToggleBtn (click + 'm' key), hotkeys '1'/'2'/'3', Ctrl+/ guard, and modal guard at 1920x1080
      await inspectViewport(1920, 1080, false, 'compact')
      const uiEval = await cdp('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const btn = document.getElementById('matrixToggleBtn');
          const searchEl = document.getElementById('hqSearchInput');
          if (!btn || !searchEl) return { ok: false, reason: 'missing matrixToggleBtn or hqSearchInput' };
          const initialOff = document.body.classList.contains('matrix-off');
          const initialText = btn.textContent;
          btn.click();
          const afterClickOff = document.body.classList.contains('matrix-off');
          const afterClickText = btn.textContent;
          const afterClickLS = window.localStorage.getItem('hqRadarMatrixRain');
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }));
          const afterKeyOff = document.body.classList.contains('matrix-off');
          const afterKeyText = btn.textContent;
          const afterKeyLS = window.localStorage.getItem('hqRadarMatrixRain');

          document.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }));
          const tab2Active = document.querySelector('[data-cmd-tab="feed"]')?.classList.contains('active') && document.getElementById('cmdViewFeed')?.classList.contains('active');
          document.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }));
          const tab3Active = document.querySelector('[data-cmd-tab="alerts"]')?.classList.contains('active') && document.getElementById('cmdViewAlerts')?.classList.contains('active');
          document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }));
          const tab1Active = document.querySelector('[data-cmd-tab="jobs"]')?.classList.contains('active') && document.getElementById('cmdViewJobs')?.classList.contains('active');

          // Ctrl+/ must NOT hijack focus to #hqSearchInput
          if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
          document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', ctrlKey: true, bubbles: true }));
          const ctrlSlashFocusedSearch = document.activeElement === searchEl;

          // Modal open guard: 1/2/3/m/n// must NOT fire while #sqModalOverlay.open
          document.getElementById('railNewSquadBtn')?.click();
          const modalOpened = Boolean(document.getElementById('sqModalOverlay')?.classList.contains('open'));
          if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
          document.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }));
          document.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }));
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }));
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
          document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
          const modalBlockedTabSwitch = Boolean(document.querySelector('[data-cmd-tab="jobs"]')?.classList.contains('active'));
          const modalBlockedMatrixToggle = !document.body.classList.contains('matrix-off');
          const modalBlockedSearchFocus = document.activeElement !== searchEl;
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          const modalClosedOnEsc = !document.getElementById('sqModalOverlay')?.classList.contains('open');

          return {
            ok: true,
            initialOff,
            initialText,
            afterClickOff,
            afterClickText,
            afterClickLS,
            afterKeyOff,
            afterKeyText,
            afterKeyLS,
            tab2Active,
            tab3Active,
            tab1Active,
            ctrlSlashFocusedSearch,
            modalOpened,
            modalBlockedTabSwitch,
            modalBlockedMatrixToggle,
            modalBlockedSearchFocus,
            modalClosedOnEsc,
            pageErrors: window.__pageErrors || [],
            consoleErrors: window.__consoleErrors || []
          };
        })()`
      })
      const ui = (uiEval.result as { value: Record<string, unknown> }).value
      assert.deepEqual(ui.pageErrors, [], `zero pageerror during interactive CDP checks: ${JSON.stringify(ui)}`)
      assert.deepEqual(ui.consoleErrors, [], `zero console.error during interactive CDP checks: ${JSON.stringify(ui)}`)
      assert.equal(ui.ok, true)
      assert.equal(ui.initialOff, false)
      assert.equal(ui.initialText, 'MATRIX ON')
      assert.equal(ui.afterClickOff, true, `afterClickOff failed: ${JSON.stringify(ui)}`)
      assert.equal(ui.afterClickText, 'MATRIX OFF')
      assert.equal(ui.afterClickLS, '0')
      assert.equal(ui.afterKeyOff, false)
      assert.equal(ui.afterKeyText, 'MATRIX ON')
      assert.equal(ui.afterKeyLS, '1')
      assert.equal(ui.tab2Active, true)
      assert.equal(ui.tab3Active, true)
      assert.equal(ui.tab1Active, true)
      assert.equal(ui.ctrlSlashFocusedSearch, false, 'Ctrl+/ must not focus search input')
      assert.equal(ui.modalOpened, true, 'Squad modal must open for guard check')
      assert.equal(ui.modalBlockedTabSwitch, true, 'Modal guard must block 2/3 tab hotkeys')
      assert.equal(ui.modalBlockedMatrixToggle, true, 'Modal guard must block m hotkey')
      assert.equal(ui.modalBlockedSearchFocus, true, 'Modal guard must block / search focus')
      assert.equal(ui.modalClosedOnEsc, true, 'Escape must close squad modal')
  } finally {
    await session.close()
    server.close()
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.6.2 NEED ME jump regression: rejects selector_not_found false-positive & cross-host Home collision, focuses local chat via CLI, and enriches Needs You inspector', async () => {
  const fs = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const relaySource = await fs.readFile(fileURLToPath(new URL('../scripts/hub-relay.mjs', import.meta.url).href), 'utf8')
  assert.match(relaySource, /function extractNeedsYouDetailFromItemShow/)
  assert.match(relaySource, /'bot', 'item', 'show', String\(itemNumber\), '--json'/)

  const openedIds: string[] = []
  const ranCommands: Array<{ action?: string }> = []
  const cliCalls: string[] = []

  const host = mockHost({
    results: {
      'settings.get': { settings: {} },
      // Only local workspaces are listed, including a local "Home" folder trap
      'workspace.list': {
        workspaces: [
          {
            id: 'folder:local-home',
            kind: 'folder',
            name: 'Home',
            path: '/Users/dev/.orca/bots/local-home',
            branch: null,
            hostId: 'local'
          },
          {
            id: 'folder:local-copilot',
            kind: 'folder',
            name: 'Local Copilot',
            path: '/Users/dev/.orca/bots/local-copilot',
            branch: null,
            hostId: 'local'
          }
        ],
        truncated: false
      },
      // Orca desktop runtime optimistically returns { opened: true } even when folder: is missing locally
      'workspace.open': (params: unknown) => {
        const id = (params as { workspaceId?: string })?.workspaceId
        if (id) openedIds.push(id)
        return { opened: true }
      },
      // agents.list rejects with selector_not_found for missing folder: workspaces
      'agents.list': (params: unknown) => {
        const id = (params as { workspaceId?: string })?.workspaceId || ''
        if (id === 'folder:local-copilot') return { agents: [] }
        throw new Error('selector_not_found')
      },
      'commands.run': (params: unknown) => {
        ranCommands.push((params || {}) as { action?: string })
        return { ran: true }
      }
    }
  })

  const now = Date.now()
  const mockCli: CliRunner = async (args) => {
    cliCalls.push(args.join(' '))
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.64.0.10:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list' && !args.includes('--environment')) {
      return { bots: [] }
    }
    if (args[0] === 'bot' && args[1] === 'list' && args.includes('hub-mac')) {
      return {
        bots: [{ id: 'b-remote', name: 'Hub Copilot', agent: 'codex', chats: { count: 3 } }]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && args.includes('hub-mac')) {
      return {
        worktrees: [
          {
            worktreeId: 'folder:remote-copilot',
            hostId: 'local',
            repo: 'Bots',
            path: '/Users/hub/.orca/bots/hub-copilot',
            bot: 'Hub Copilot',
            botHome: true,
            displayName: 'Home',
            status: 'idle',
            lastActivityAt: now - 1000
          }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'list' && args.includes('hub-mac')) {
      return {
        items: [
          {
            uid: 'ny-817',
            number: 817,
            bot: 'Hub Copilot',
            status: 'needs_you',
            title: 'Approve Cyber HQ Radar v0.6.2 release plan',
            question: 'Ship v0.6.2 click-jump fix?',
            replyCount: 2,
            chatId: '3dc27e02-remote-chat',
            chatTitle: 'Home',
            updatedAt: now - 500
          }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'show' && args[3] === '817') {
      return {
        item: {
          uid: 'ny-817',
          number: 817,
          owner: { botId: 'b-remote', name: 'Hub Copilot' },
          title: 'Approve Cyber HQ Radar v0.6.2 release plan',
          doneMeans: 'Click-jump opens Inspector when remote folder is absent locally',
          chat: { id: '3dc27e02-remote-chat', title: 'Cyber HQ Radar Workspace' },
          question: {
            eventId: 'ev-817',
            text: 'Choose deployment strategy for Cyber HQ Radar v0.6.2:',
            decisions: [
              {
                question: 'Proceed with v0.6.2 Inspector fallback rollout?',
                replies: [
                  { label: 'Approve rollout', recommended: true },
                  { label: 'Hold for review', recommended: false }
                ]
              }
            ]
          },
          updatedAt: now - 500
        },
        events: [
          {
            id: 'ev-817',
            type: 'ask',
            data: {
              ask: {
                questions: [
                  {
                    question: 'Proceed with v0.6.2 Inspector fallback rollout?',
                    options: [
                      { label: 'Approve rollout', description: 'Deploy plugin update to fleet', recommended: true },
                      { label: 'Hold for review', description: 'Wait for additional soak testing', recommended: false }
                    ]
                  }
                ]
              }
            }
          }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'chats' && args[2] === 'open' && args[3] === 'chat-local-focus') {
      return {
        chatId: 'chat-local-focus',
        bot: 'Local Copilot',
        title: 'Local Focus Thread',
        focused: true
      }
    }
    if (args[0] === 'bot' && args[1] === 'chats' && args.includes('Hub Copilot')) {
      return {
        chats: [
          {
            id: '3dc27e02-remote-chat',
            title: 'Cyber HQ Radar Workspace',
            lastActivityAt: now - 500,
            lastAsked: 'Review v0.6.2 jump fix',
            lastSaid: 'Waiting on your decision for #817'
          }
        ]
      }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, async () => null, undefined, async () => true, async () => null, noopHubRelay),
    deactivate: main.deactivate
  }
  const worker = await mountWorker(mod, { host })

  try {
    const snap = await worker.request('hq.getSnapshot')
    const remoteNy = snap.needsYou?.find((x: { number?: number | null }) => x.number === 817)
    assert.ok(remoteNy, 'Remote #817 item must exist in snapshot')
    // Host-scoped lookup must NOT pick local "Home" folder for remote "Home" chatTitle
    assert.notEqual(remoteNy?.chatWorkspaceId, 'folder:local-home')

    // 1. hq.openNeedsYou with remote item #817 + chatTitle "Home" + missing remote folder -> MUST return opened:false, mode:'inspector'
    const nyOut = await worker.request('hq.openNeedsYou', {
      host: 'hub-mac',
      botName: 'Hub Copilot',
      workspaceId: 'folder:missing-remote-bot',
      chatId: '3dc27e02-remote-chat',
      chatTitle: 'Home',
      itemNumber: 817,
      kind: 'item'
    })
    assert.equal(nyOut.opened, false)
    assert.equal(nyOut.mode, 'inspector')
    assert.equal(nyOut.reason, 'remote_bot_item')
    assert.equal(openedIds.includes('folder:local-home'), false, 'Must NEVER match local Home folder')
    assert.equal(ranCommands.length, 0, 'Must NEVER invoke workspace.openBoard for Bot item')

    // 2. Wallboard POST /api/open-needs-you must also return opened:false
    const wall = await worker.request('hq.openFullscreenWall')
    const parsedUrl = new URL(wall.url!)
    const token = parsedUrl.searchParams.get('token') || ''
    const http = await import('node:http')
    const wallResp = await new Promise<{ status: number; json: { opened: boolean; mode: string } }>((resolve, reject) => {
      const payload = JSON.stringify({
        host: 'hub-mac',
        botName: 'Hub Copilot',
        workspaceId: 'folder:missing-remote-bot',
        chatId: '3dc27e02-remote-chat',
        chatTitle: 'Home',
        itemNumber: 817,
        kind: 'item'
      })
      const req = http.request(
        `${parsedUrl.protocol}//${parsedUrl.host}/api/open-needs-you?token=${encodeURIComponent(token)}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(payload, 'utf8')) } },
        (res) => {
          let raw = ''
          res.on('data', (c) => { raw += String(c) })
          res.on('end', () => resolve({ status: res.statusCode || 0, json: JSON.parse(raw) }))
        }
      )
      req.on('error', reject)
      req.write(payload)
      req.end()
    })
    assert.equal(wallResp.status, 200)
    assert.equal(wallResp.json.opened, false)
    assert.equal(wallResp.json.mode, 'inspector')

    // 3. hq.openSession with unverified remote folder OR local missing folder where agents.list throws selector_not_found -> opened:false
    const openRemoteFolder = await worker.request('hq.openSession', {
      host: 'hub-mac',
      botName: 'Home',
      workspaceId: 'folder:missing-remote-bot'
    })
    assert.equal(openRemoteFolder.opened, false)
    assert.equal(openedIds.includes('folder:local-home'), false)

    const openLocalMissingFolder = await worker.request('hq.openSession', {
      host: 'local',
      workspaceId: 'folder:nonexistent-local'
    })
    assert.equal(openLocalMissingFolder.opened, false)

    // 4. Local hq.openNeedsYou with chatId invokes `bot chats open <chatId> --bot <name> --focus --json` -> opened:true, mode:'focused'
    const localChatFocus = await worker.request('hq.openNeedsYou', {
      host: 'local',
      botName: 'Local Copilot',
      chatId: 'chat-local-focus',
      chatTitle: 'Local Focus Thread',
      kind: 'item'
    })
    assert.equal(localChatFocus.opened, true)
    assert.equal(localChatFocus.mode, 'focused')
    assert.ok(cliCalls.some((c) => c === 'bot chats open chat-local-focus --bot Local Copilot --focus --json'))

    // 5. hq.inspectSession populates needsYouItems (#817 title/question/options/doneMeans/chatTitle) + --environment cliHint
    const insp = await worker.request('hq.inspectSession', {
      kind: 'bot',
      host: 'hub-mac',
      botName: 'Hub Copilot',
      chatId: '3dc27e02-remote-chat',
      chatTitle: 'Cyber HQ Radar Workspace',
      itemNumber: 817
    })
    assert.equal(insp.ok, true)
    assert.equal(insp.cliHint, 'orca bot item show 817 --environment hub-mac')
    assert.equal(insp.needsYouItems?.length, 1)
    const det = insp.needsYouItems![0]
    assert.equal(det.number, 817)
    assert.equal(det.title, 'Approve Cyber HQ Radar v0.6.2 release plan')
    assert.equal(det.question, 'Proceed with v0.6.2 Inspector fallback rollout?')
    assert.equal(det.doneMeans, 'Click-jump opens Inspector when remote folder is absent locally')
    assert.equal(det.chatTitle, 'Cyber HQ Radar Workspace')
    assert.equal(det.options?.length, 2)
    assert.equal(det.options?.[0].label, 'Approve rollout')
    assert.equal(det.options?.[0].recommended, true)
    assert.equal(det.options?.[0].detail, 'Deploy plugin update to fleet')

    // 6. Hub Relay inspectSession forwards itemNumber and merges needsYouDetail cleanly
    let relayedItemNum: number | null | undefined = null
    const relayHost = mockHost({
      results: {
        'settings.get': { settings: { hubRelays: 'hub-mac=http://100.64.0.10:19768#tok' } },
        'workspace.list': { workspaces: [], truncated: false }
      }
    })
    const relayMockCli: CliRunner = async (args) => {
      if (args[0] === 'environment' && args[1] === 'list') {
        return { environments: [{ id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.64.0.10:6768' }] }] }
      }
      return { bots: [], workers: [], worktrees: [], items: [] }
    }
    const relayClient: HubRelayClient = {
      async fetchSnapshot() {
        return {
          ok: true,
          host: {
            hostname: 'hub-mac',
            metrics: null,
            bots: [{ id: 'b-remote', name: 'Hub Copilot', agent: 'codex' }],
            worktrees: [],
            dispatches: [],
            needsYou: [
              {
                id: 'ny-817',
                number: 817,
                bot: 'Hub Copilot',
                status: 'needs_you',
                title: 'Approve Cyber HQ Radar v0.6.2 release plan',
                question: 'Proceed?',
                chatId: '3dc27e02-remote-chat',
                chatTitle: 'Cyber HQ Radar Workspace',
                updatedAt: now - 500
              }
            ]
          },
          children: []
        }
      },
      async activateWorktree() { return false },
      async inspectSession(_target, payload) {
        relayedItemNum = payload.itemNumber
        return {
          ok: true,
          botChats: [],
          needsYouDetail: {
            id: 'ny-817',
            kind: 'item',
            number: 817,
            bot: 'Hub Copilot',
            host: 'hub-mac',
            title: 'Approve Cyber HQ Radar v0.6.2 release plan',
            question: 'Relayed full prompt for #817',
            doneMeans: 'Relayed doneMeans verified',
            chatId: '3dc27e02-remote-chat',
            chatTitle: 'Cyber HQ Radar Workspace',
            replyCount: 2,
            options: [{ label: 'Ship now', recommended: true }],
            updatedAt: now - 500
          }
        }
      }
    }
    const relayWorker = await mountWorker({
      default: (orca: Parameters<typeof main.default>[0]) =>
        main.default(orca, relayMockCli, async () => null, undefined, async () => true, undefined, relayClient),
      deactivate: main.deactivate
    }, { host: relayHost })
    try {
      await relayWorker.request('hq.getSnapshot')
      const relayInsp = await relayWorker.request('hq.inspectSession', {
        kind: 'bot',
        host: 'hub-mac',
        botName: 'Hub Copilot',
        itemNumber: 817
      })
      assert.equal(relayedItemNum, 817)
      assert.equal(relayInsp.needsYouItems?.length, 1)
      assert.equal(relayInsp.needsYouItems?.[0].question, 'Relayed full prompt for #817')
      assert.equal(relayInsp.needsYouItems?.[0].doneMeans, 'Relayed doneMeans verified')
      assert.equal(relayInsp.needsYouItems?.[0].options?.[0].label, 'Ship now')
    } finally {
      await relayWorker.deactivate()
    }
  } finally {
    await worker.deactivate()
  }
})

test('v0.6.2 headless Chromium CDP: clicking .bot-node.needs-you, .ny-pill, and Alert Desk JUMP opens NEED YOU Inspector cleanly at 320px and 1920px', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')

  const findBrowserBinary = async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser'
    )
    for (const c of candidates) {
      try {
        await fs.access(c)
        return c
      } catch {}
    }
    return null
  }

  const browserBin = await findBrowserBinary()
  if (!browserBin) {
    throw new Error('Headless Chromium/Chrome binary is required for v0.6.2 CDP Inspector verification')
  }

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const now = Date.now()
  const mockSnap = {
    generatedAt: now,
    controlHostId: 'hub-mac',
    controlHostLabel: 'HUB-MAC',
    summary: {
      totalBots: 1,
      workingBots: 0,
      onlineHosts: 1,
      activeWorkers: 0,
      recentWorkers: 0,
      needsYouCount: 1
    },
    hosts: [
      {
        id: 'hub-mac',
        label: 'HUB-MAC',
        role: 'BOT CONTROL HUB',
        specs: '10C · 32GB · macOS',
        endpoint: 'ws://100.64.0.10:6768',
        online: true,
        offlineSince: null,
        isControlPlane: true,
        activeWorkers: 0,
        totalWorkspaces: 1,
        metrics: { cpuPct: 24, ramPct: 48, ramUsedGb: 15.3, ramTotalGb: 32, diskPct: 40, diskFreeGb: 200, load1: 1.1, cores: 10, osName: 'macOS', gpu: null }
      }
    ],
    bots: [
      {
        id: 'b-hub',
        name: 'Hub Copilot',
        shortName: 'HubCopilot',
        role: 'copilot',
        squad: 'command',
        botHost: 'hub-mac',
        primaryHost: 'hub-mac',
        secondaryHost: null,
        targetHosts: ['hub-mac'],
        agent: 'codex',
        state: 'unread',
        chatsCount: 3,
        workspaceId: 'folder:hub-copilot',
        workspacePath: '/Users/hub/.orca/bots/hub-copilot',
        activeDispatchCount: 0,
        activeSessionTitle: null,
        activeToolName: null,
        lastActivityAt: now - 30_000,
        needsYouCount: 1,
        needsYouSummary: 'Proceed with v0.6.2 Inspector rollout?'
      }
    ],
    workers: [],
    needsYou: [
      {
        id: 'ny-817',
        kind: 'item',
        number: 817,
        bot: 'Hub Copilot',
        host: 'hub-mac',
        title: 'Approve Cyber HQ Radar v0.6.2 rollout',
        question: 'Proceed with v0.6.2 Inspector rollout?',
        replyCount: 2,
        chatId: '3dc27e02-remote-chat',
        chatTitle: 'Cyber HQ Radar Workspace',
        chatWorkspaceId: null,
        workspaceId: 'folder:hub-copilot',
        workspacePath: '/Users/hub/.orca/bots/hub-copilot',
        terminalId: null,
        updatedAt: now - 30_000
      }
    ],
    events: [],
    opsFeed: [],
    layout: { version: 1, items: [{ kind: 'bot', botKey: 'Hub Copilot' }], squads: [], sfxEnabled: false }
  }

  const mockInspectRes = {
    ok: true,
    kind: 'bot',
    host: 'hub-mac',
    title: 'Cyber HQ Radar Workspace',
    state: 'unread',
    agent: 'codex',
    botName: 'Hub Copilot',
    branch: null,
    workspaceId: 'folder:hub-copilot',
    workspacePath: '/Users/hub/.orca/bots/hub-copilot',
    dispatchId: null,
    reason: 'bot_chat_unavailable',
    reasonText: 'Remote Bot "Hub Copilot" (@hub-mac) is waiting on 1 item(s). Cross-host Bot chats open in Orca\'s left BOTS sidebar -> "Cyber HQ Radar Workspace" — inspect full details or copy the CLI command below.',
    pairedLocally: true,
    worktreeExists: null,
    workerShow: null,
    terminalTail: [],
    terminalStatus: null,
    botChats: [
      {
        id: '3dc27e02-remote-chat',
        title: 'Cyber HQ Radar Workspace',
        lastActivityAt: now - 30_000,
        lastAsked: 'Review #817',
        lastSaid: 'Waiting on approval'
      }
    ],
    needsYouItems: [
      {
        id: 'ny-817',
        kind: 'item',
        number: 817,
        bot: 'Hub Copilot',
        host: 'hub-mac',
        title: 'Approve Cyber HQ Radar v0.6.2 rollout',
        question: 'Proceed with v0.6.2 Inspector rollout?',
        doneMeans: 'Inspector shows options and copyable CLI command',
        chatId: '3dc27e02-remote-chat',
        chatTitle: 'Cyber HQ Radar Workspace',
        replyCount: 2,
        options: [
          { label: 'Approve rollout', detail: 'Ship plugin update', recommended: true },
          { label: 'Hold', detail: 'Wait for extra checks', recommended: false }
        ],
        updatedAt: now - 30_000
      }
    ],
    cliHint: 'orca bot item show 817 --environment hub-mac'
  }

  const server = http.createServer((req, res) => {
    const reqUrl = req.url || '/'
    const pathname = reqUrl.split('?')[0]
    if (pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(panelHtml)
      return
    }
    if (pathname === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(mockSnap))
      return
    }
    if (pathname === '/mock-inspect') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(mockInspectRes))
      return
    }
    res.writeHead(404)
    res.end('not found')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`

  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-ny-cdp-'))
  const session = await openHeadlessCdpSession(browserBin, userDataDir).catch(async (err) => {
    server.close()
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = session

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
      await cdp('Page.addScriptToEvaluateOnNewDocument', {
        source: `
          window.__openedNyCalls = [];
          window.__inspectCalls = [];
          window.orca = {
            plugin: {
              on() {},
              async request(name, payload) {
                if (name === 'hq.getSnapshot') {
                  const r = await fetch('/mock-snap');
                  return r.json();
                }
                if (name === 'hq.openNeedsYou') {
                  window.__openedNyCalls.push(payload);
                  return { opened: false, mode: 'inspector', reason: 'remote_bot_item', detail: 'Remote Bot @hub-mac — opening Needs You inspector' };
                }
                if (name === 'hq.inspectSession') {
                  window.__inspectCalls.push(payload);
                  const r = await fetch('/mock-inspect');
                  return r.json();
                }
                return { ok: true };
              }
            }
          };
        `
      })

      const verifyClickFlow = async (width: number, height: number, triggerSelector: string, preSwitchTab = false) => {
        await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
        await cdp('Page.navigate', { url: `${baseUrl}/` })
        for (let i = 0; i < 40; i++) {
          const chk = await cdp('Runtime.evaluate', {
            expression: `document.querySelectorAll('.bot-node.needs-you').length`,
            returnByValue: true
          })
          if (Number((chk.result as { value?: number })?.value || 0) >= 1) break
          await new Promise((r) => setTimeout(r, 50))
        }
        if (preSwitchTab) {
          await cdp('Runtime.evaluate', {
            expression: `document.querySelector('[data-cmd-tab="alerts"]')?.click()`,
            returnByValue: true
          })
        }
        await cdp('Runtime.evaluate', {
          expression: `document.querySelector(${JSON.stringify(triggerSelector)})?.click()`,
          returnByValue: true
        })
        for (let i = 0; i < 40; i++) {
          const chk = await cdp('Runtime.evaluate', {
            expression: `document.querySelectorAll('#siOverlay.open .si-ny-card').length`,
            returnByValue: true
          })
          if (Number((chk.result as { value?: number })?.value || 0) >= 1) break
          await new Promise((r) => setTimeout(r, 50))
        }
        const evalRes = await cdp('Runtime.evaluate', {
          returnByValue: true,
          expression: `(() => {
            const ov = document.getElementById('siOverlay');
            const body = document.getElementById('siBody');
            const pill = document.getElementById('siStatusPill');
            return {
              isOpen: Boolean(ov && ov.classList.contains('open')),
              pillText: pill ? pill.textContent : '',
              bodyText: body ? body.textContent : '',
              hasCopyBtn: Boolean(document.querySelector('#siFooter [data-si-action="copy"]')),
              docOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
              bodyOverflow: body ? (body.scrollWidth <= body.clientWidth + 1) : false,
              lastOpenPayload: window.__openedNyCalls[window.__openedNyCalls.length - 1] || null,
              lastInspectPayload: window.__inspectCalls[window.__inspectCalls.length - 1] || null
            };
          })()`
        })
        const v = (evalRes.result as { value: {
          isOpen: boolean
          pillText: string
          bodyText: string
          hasCopyBtn: boolean
          docOverflow: boolean
          bodyOverflow: boolean
          lastOpenPayload: { chatId?: string | null; itemNumber?: number | null } | null
          lastInspectPayload: { chatId?: string | null; itemNumber?: number | null } | null
        } }).value
        assert.equal(v.isOpen, true, `${width}px ${triggerSelector}: #siOverlay must open`)
        assert.equal(v.pillText, 'NEED YOU', `${width}px ${triggerSelector}: #siStatusPill must show NEED YOU`)
        assert.match(v.bodyText, /Approve Cyber HQ Radar v0\.6\.2 rollout/)
        assert.match(v.bodyText, /Approve rollout/)
        assert.match(v.bodyText, /Cyber HQ Radar Workspace/)
        assert.equal(v.hasCopyBtn, true, `${width}px ${triggerSelector}: COPY CLI CMD button must render`)
        assert.equal(v.docOverflow, true, `${width}px ${triggerSelector}: document scrollWidth <= innerWidth`)
        assert.equal(v.bodyOverflow, true, `${width}px ${triggerSelector}: #siBody scrollWidth <= clientWidth`)
        assert.equal(v.lastOpenPayload?.chatId, '3dc27e02-remote-chat')
        assert.equal(v.lastOpenPayload?.itemNumber, 817)
        assert.equal(v.lastInspectPayload?.chatId, '3dc27e02-remote-chat')
        assert.equal(v.lastInspectPayload?.itemNumber, 817)
      }

      await verifyClickFlow(1920, 1080, '.bot-node.needs-you', false)
      await verifyClickFlow(1920, 1080, '.ny-pill', false)
      await verifyClickFlow(1920, 1080, '.alert-card [data-ad-action="jump"]', true)
      await verifyClickFlow(320, 720, '.bot-node.needs-you', false)
  } finally {
    await session.close()
    server.close()
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.6.2 R1 P1/P2 regression: runtime:env:folder selector_not_found guard, CLI option-injection validation, remote Home isolation, and hub-relay 400 invalid_params', async () => {
  // 1. P1-1: runtime:env-hub:folder:... listed in workspace.list where workspace.open returns {opened:true}
  //    but agents.list rejects with selector_not_found -> MUST return opened:false in BOTH hq.openNeedsYou and hq.openSession
  const p1Host = mockHost({
    results: {
      'settings.get': { settings: {} },
      'workspace.list': {
        workspaces: [
          {
            id: 'runtime:env-hub:folder:group-alpha-1',
            kind: 'folder',
            name: 'Alpha Team',
            path: '/Users/hub/.orca/chats/group-alpha-team',
            branch: null,
            hostId: 'runtime:env-hub'
          }
        ],
        truncated: false
      },
      'workspace.open': { opened: true },
      'agents.list': () => {
        throw new Error('selector_not_found')
      }
    }
  })

  const cliInvocations: string[] = []
  const now = Date.now()
  const p1Cli: CliRunner = async (args) => {
    cliInvocations.push(args.join(' '))
    if (args[0] === 'environment' && args[1] === 'list') {
      return { environments: [{ id: 'env-hub', name: 'hub-mac', endpoints: [{ endpoint: 'ws://100.64.0.10:6768' }] }] }
    }
    if (args[0] === 'bot' && args[1] === 'list' && args.includes('hub-mac')) {
      return { bots: [{ id: 'b-hub', name: 'Alpha Delivery', agent: 'codex', chats: { count: 2 } }] }
    }
    if (args[0] === 'bot' && args[1] === 'chats') {
      return {
        chats: [
          { id: 'c1', title: 'Alpha Team', lastActivityAt: now - 1000, lastAsked: 'Ship?', lastSaid: 'Waiting' }
        ]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && args.includes('hub-mac')) {
      return {
        worktrees: [
          {
            worktreeId: 'folder:group-alpha-1',
            hostId: 'local',
            repo: 'Bots',
            path: '/Users/hub/.orca/chats/group-alpha-team',
            bot: 'Alpha Delivery',
            botHome: false,
            displayName: 'Home',
            status: 'active',
            lastActivityAt: now - 1000
          }
        ]
      }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  let relayedPayloads: Array<Record<string, unknown>> = []
  const p1Worker = await mountWorker({
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, p1Cli, async () => null, undefined, async () => true, undefined, noopHubRelay),
    deactivate: main.deactivate
  }, { host: p1Host })

  try {
    await p1Worker.request('hq.getSnapshot')

    const nyFail = await p1Worker.request('hq.openNeedsYou', {
      host: 'hub-mac',
      botName: 'Alpha Delivery',
      workspaceId: 'runtime:env-hub:folder:group-alpha-1',
      chatTitle: 'Alpha Team',
      itemNumber: 701,
      kind: 'item'
    })
    assert.equal(nyFail.opened, false)
    assert.equal(nyFail.mode, 'inspector')
    assert.equal(nyFail.reason, 'remote_bot_item')

    const sessFail = await p1Worker.request('hq.openSession', {
      host: 'hub-mac',
      botName: 'Alpha Delivery',
      workspaceId: 'runtime:env-hub:folder:group-alpha-1',
      title: 'Alpha Team'
    })
    assert.equal(sessFail.opened, false)
    assert.equal(sessFail.reason, 'bot_chat_unavailable')

    // 2. P1-2: CLI option-injection guards in hq.openNeedsYou (chatId / botName)
    cliInvocations.length = 0
    await p1Worker.request('hq.openNeedsYou', {
      host: 'local',
      botName: 'Valid Bot',
      chatId: '--evil-chat',
      kind: 'item'
    })
    await p1Worker.request('hq.openNeedsYou', {
      host: 'local',
      botName: '--evil-bot',
      chatId: 'valid-chat-1',
      kind: 'item'
    })
    await p1Worker.request('hq.openNeedsYou', {
      host: 'local',
      botName: 'Valid Bot',
      chatId: 'chat with whitespace',
      kind: 'item'
    })
    assert.equal(cliInvocations.some((c) => c.startsWith('bot chats open')), false, 'Invalid chatId/botName must never invoke bot chats open')

    // 3. P1-2: Invalid itemNumber (-42, 0, 1.5) & -evil-bot in hq.inspectSession
    cliInvocations.length = 0
    for (const badItem of [-42, 0, 1.5]) {
      const inspBadItem = await p1Worker.request('hq.inspectSession', {
        kind: 'bot',
        host: 'hub-mac',
        botName: 'Alpha Delivery',
        itemNumber: badItem
      })
      assert.equal(inspBadItem.ok, true)
      assert.equal(inspBadItem.botChats.length, 1, `botChats must still load for invalid itemNumber=${badItem}`)
      assert.equal(cliInvocations.some((c) => c.includes('bot item show')), false, `itemNumber=${badItem} must never invoke bot item show`)
    }

    cliInvocations.length = 0
    const inspEvilBot = await p1Worker.request('hq.inspectSession', {
      kind: 'bot',
      host: 'hub-mac',
      botName: '-evil-bot'
    })
    assert.equal(inspEvilBot.ok, true)
    assert.equal(cliInvocations.some((c) => c.startsWith('bot ')), false, '-evil-bot must never reach bot CLI')
  } finally {
    await p1Worker.deactivate()
  }

  // Verify invalid itemNumber is never forwarded to hubRelayClient.inspectSession either
  relayedPayloads = []
  const relayWorker = await mountWorker({
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(
        orca,
        p1Cli,
        async () => null,
        undefined,
        async () => true,
        undefined,
        {
          async fetchSnapshot() {
            return {
              ok: true,
              host: {
                hostname: 'hub-mac',
                metrics: null,
                bots: [{ id: 'b-hub', name: 'Alpha Delivery', agent: 'codex' }],
                worktrees: [],
                dispatches: [],
                needsYou: [
                  { id: 'ny-99', number: 99, bot: 'Alpha Delivery', status: 'needs_you', title: 'Test', question: 'Q?', updatedAt: now }
                ]
              },
              children: []
            }
          },
          async activateWorktree() { return false },
          async inspectSession(_t, payload) {
            relayedPayloads.push(payload as Record<string, unknown>)
            return { ok: true, botChats: [{ id: 'c1', title: 'Home', lastActivityAt: now, lastAsked: null, lastSaid: null }] }
          }
        }
      ),
    deactivate: main.deactivate
  }, {
    host: mockHost({
      results: {
        'settings.get': { settings: { hubRelays: 'hub-mac=http://100.64.0.10:19768#tok' } },
        'workspace.list': { workspaces: [], truncated: false }
      }
    })
  })
  try {
    await relayWorker.request('hq.getSnapshot')
    const out = await relayWorker.request('hq.inspectSession', {
      kind: 'bot',
      host: 'hub-mac',
      botName: 'Alpha Delivery',
      itemNumber: -42
    })
    assert.equal(out.ok, true)
    assert.equal(out.botChats.length, 1)
    assert.equal(relayedPayloads.length, 1)
    assert.equal('itemNumber' in relayedPayloads[0], false, 'Invalid itemNumber must not be forwarded to hubRelayClient.inspectSession')
  } finally {
    await relayWorker.deactivate()
  }

  // 4. P2-1: hub-relay.mjs /v1/inspect-session rejects itemNumber: true, itemNumber: [1], itemNumber: "  ", host: "-evil-host" with 400 invalid_params
  const http = await import('node:http')
  const { spawn } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const probeSrv = http.createServer(() => {})
  await new Promise<void>((resolve) => probeSrv.listen(0, '127.0.0.1', () => resolve()))
  const relayPort = (probeSrv.address() as { port: number }).port
  await new Promise<void>((resolve) => probeSrv.close(() => resolve()))

  const relayPath = fileURLToPath(new URL('../scripts/hub-relay.mjs', import.meta.url).href)
  const relayProc = spawn(
    process.execPath || 'node',
    [relayPath, '--host', '127.0.0.1', '--port', String(relayPort), '--token', 'r1-test-tok', '--require-token'],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  )
  try {
    await new Promise<void>((resolve, reject) => {
      let buf = ''
      const timer = setTimeout(() => reject(new Error(`hub-relay did not start: ${buf}`)), 8000)
      const onData = (c: Uint8Array | string) => {
        buf += String(c)
        if (buf.includes(`listening on http://127.0.0.1:${relayPort}`)) {
          clearTimeout(timer)
          resolve()
        }
      }
      relayProc.stdout.on('data', onData)
      relayProc.stderr.on('data', onData)
      relayProc.on('exit', (code: number | null) => {
        clearTimeout(timer)
        reject(new Error(`hub-relay exited early (${code}): ${buf}`))
      })
    })

    const postRelay = (body: unknown) =>
      new Promise<{ status: number; json: { ok?: boolean; error?: string } }>((resolve, reject) => {
        const payload = JSON.stringify(body)
        const req = http.request(
          `http://127.0.0.1:${relayPort}/v1/inspect-session`,
          {
            method: 'POST',
            headers: {
              Authorization: 'Bearer r1-test-tok',
              'Content-Type': 'application/json',
              'Content-Length': String(Buffer.byteLength(payload, 'utf8'))
            }
          },
          (res) => {
            let raw = ''
            res.on('data', (c) => { raw += String(c) })
            res.on('end', () => resolve({ status: res.statusCode || 0, json: JSON.parse(raw) }))
          }
        )
        req.on('error', reject)
        req.write(payload)
        req.end()
      })

    for (const badBody of [
      { itemNumber: true },
      { itemNumber: [1] },
      { itemNumber: '   ' },
      { host: '-evil-host' },
      { dispatchId: '-evil-dispatch' }
    ]) {
      const resp = await postRelay(badBody)
      assert.equal(resp.status, 400, `Expected 400 for ${JSON.stringify(badBody)}`)
      assert.equal(resp.json.error, 'invalid_params')
    }
  } finally {
    relayProc.kill('SIGKILL')
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 1000)
      relayProc.on('exit', () => { clearTimeout(t); resolve() })
    })
  }

  // 5. P2-2: registerFolderKey only registers bare keys in folderWorkspaceByTitle for ownerHost === 'local'
  const folderMapOut = new Map<string, string>()
  const p2OrcaApi = ({
    host: {
      call: async (method: string) => {
        if (method === 'settings.get') return { settings: {} }
        if (method === 'workspace.list') return { workspaces: [], truncated: false }
        return null
      }
    },
    panels: { handle() {}, post() {} },
    commands: { register() {} },
    events: { on() {} },
    log() {}
  }) as unknown as Parameters<typeof main.collectHqSnapshot>[0]
  await main.collectHqSnapshot(
    p2OrcaApi,
    p1Cli,
    async () => null,
    [],
    async () => null,
    undefined,
    noopHubRelay,
    undefined,
    undefined,
    undefined,
    undefined,
    folderMapOut
  )
  assert.equal(folderMapOut.get('hub-mac::home'), 'folder:group-alpha-1')
  assert.equal(folderMapOut.has('home'), false, 'Remote displayName "Home" must never populate bare host-unscoped folderWorkspaceByTitle')
})

test('v0.6.5: Large-Fleet (22 Bots · 6 Squads · 5 Hosts · 20 Workers) strict 1-col zero-occlusion, per-bay CSS zoom FIT SCREEN (0 scroll), and unified SCROLL 1:1 with sticky radar', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')

  const findBrowserBinary = async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser'
    )
    for (const c of candidates) {
      try {
        await fs.access(c)
        return c
      } catch {}
    }
    return null
  }

  const browserBin = await findBrowserBinary()
  if (!browserBin) {
    throw new Error('Headless Chromium/Chrome binary is required for v0.6.4 large-fleet CDP verification')
  }

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const now = Date.now()
  const squadDefs = [
    { id: 'sq_1', name: 'Command Ops', color: 'cyan', count: 4 },
    { id: 'sq_2', name: 'Core Engine', color: 'magenta', count: 4 },
    { id: 'sq_3', name: 'Frontend UI', color: 'emerald', count: 4 },
    { id: 'sq_4', name: 'GPU Pipeline', color: 'amber', count: 4 },
    { id: 'sq_5', name: 'QA Matrix', color: 'violet', count: 3 },
    { id: 'sq_6', name: 'Infra Mesh', color: 'sky', count: 3 }
  ]
  const agents = ['antigravity', 'codex', 'claude', 'opencode', 'cursor']
  const hostIds = ['local', 'node-alpha', 'node-beta', 'node-gamma', 'gpu-box']
  const bots: Array<Record<string, unknown>> = []
  const squads: Array<Record<string, unknown>> = []
  const items: Array<Record<string, unknown>> = []
  let botSeq = 0
  for (const sq of squadDefs) {
    const botKeys: string[] = []
    for (let i = 0; i < sq.count; i++) {
      botSeq += 1
      const name = `Fleet Bot ${String(botSeq).padStart(2, '0')}`
      botKeys.push(name)
      const isWorking = botSeq <= 6
      const isNeed = botSeq === 7
      const isUnread = botSeq === 8
      const targetH = isWorking ? (botSeq % 2 === 0 ? 'gpu-box' : 'local') : hostIds[botSeq % hostIds.length]
      bots.push({
        id: `bot_${botSeq}`,
        name,
        shortName: `Bot-${botSeq}`,
        role: 'worker',
        squad: sq.id,
        agent: agents[botSeq % agents.length],
        state: isWorking ? 'working' : isNeed ? 'unread' : isUnread ? 'unread' : 'idle',
        activeToolName: isWorking ? 'Bash' : null,
        activeSessionTitle: `Synthetic large-fleet task summary #${botSeq} verifying 2-line active display vs compact idle hiding`,
        activeDispatchCount: isWorking ? 2 : 0,
        unreadCount: isUnread ? 1 : 0,
        needsYouCount: isNeed ? 1 : 0,
        needsYouSummary: isNeed ? '#91 Approve synthetic large-fleet batch' : null,
        progressPct: isWorking ? (40 + botSeq * 7) % 95 : null,
        botHost: 'local',
        primaryHost: targetH,
        secondaryHost: null,
        targetHosts: ['local', targetH],
        activeHosts: isWorking ? [targetH] : [],
        recentHosts: !isWorking ? [targetH] : [],
        workspaceId: `ws-bot-${botSeq}`,
        workspacePath: `/work/bot-${botSeq}`
      })
    }
    squads.push({ id: sq.id, name: sq.name, color: sq.color, collapsed: false, botKeys })
    items.push({ kind: 'squad', squadId: sq.id })
  }

  const workers: Array<Record<string, unknown>> = []
  const pushWorker = (host: string, state: 'working' | 'succeeded' | 'idle', idx: number) => {
    const bot = bots[idx % bots.length]
    workers.push({
      id: `wk_${workers.length + 1}`,
      title: `feat/large-fleet-${host}-${workers.length + 1}`,
      host,
      bot: bot.name,
      squad: bot.squad,
      state,
      stalled: false,
      progressPct: state === 'working' ? 64 : state === 'succeeded' ? 100 : null,
      agent: agents[workers.length % agents.length],
      branch: `feat/large-fleet-${workers.length + 1}`,
      sessionTitle: `Worker ${workers.length + 1} (${state}) running on ${host}`,
      dispatchId: `disp_${workers.length + 1}`,
      workspaceId: `ws_wk_${workers.length + 1}`,
      workspacePath: `/work/wk_${workers.length + 1}`,
      lastActivityAt: now - workers.length * 45_000
    })
  }
  // 20 workers exact: 11 working + 5 succeeded + 4 idle across 5 hosts (node-beta has 0W)
  for (let i = 0; i < 3; i++) pushWorker('local', 'working', i)
  pushWorker('local', 'succeeded', 3)
  pushWorker('node-alpha', 'working', 4)
  pushWorker('node-gamma', 'succeeded', 5)
  pushWorker('node-gamma', 'succeeded', 6)
  pushWorker('node-gamma', 'idle', 7)
  for (let i = 0; i < 7; i++) pushWorker('gpu-box', 'working', 8 + i)
  for (let i = 0; i < 2; i++) pushWorker('gpu-box', 'succeeded', 15 + i)
  for (let i = 0; i < 3; i++) pushWorker('gpu-box', 'idle', 17 + i)

  const mockSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'HUB-CTRL-01',
    summary: { totalBots: 22, workingBots: 6, onlineHosts: 5, activeWorkers: 11, needsYouCount: 1 },
    hosts: [
      {
        id: 'local', label: 'HUB-CTRL-01', role: 'LOCAL CONTROL PLANE', specs: '12C · 32GB · macOS',
        endpoint: 'ws://100.64.0.1:6768', online: true, offlineSince: null, isControlPlane: true,
        activeWorkers: 3, totalWorkspaces: 4,
        metrics: { cpuPct: 48, ramPct: 61, ramUsedGb: 19.5, ramTotalGb: 32, diskPct: 52, diskFreeGb: 210, load1: 2.8, cores: 12, osName: 'macOS', gpu: null }
      },
      {
        id: 'node-alpha', label: 'NODE-ALPHA', role: 'BUILD COMPUTE NODE', specs: '16C · 32GB · Linux',
        endpoint: 'ws://100.64.0.2:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 1, totalWorkspaces: 1,
        metrics: { cpuPct: 33, ramPct: 44, ramUsedGb: 14.0, ramTotalGb: 32, diskPct: 41, diskFreeGb: 320, load1: 1.5, cores: 16, osName: 'Linux', gpu: null }
      },
      {
        id: 'node-beta', label: 'NODE-BETA', role: 'STANDBY COMPUTE NODE', specs: '8C · 16GB · Linux',
        endpoint: 'ws://100.64.0.3:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 0, totalWorkspaces: 0,
        metrics: { cpuPct: 8, ramPct: 29, ramUsedGb: 4.6, ramTotalGb: 16, diskPct: 36, diskFreeGb: 180, load1: 0.4, cores: 8, osName: 'Linux', gpu: null }
      },
      {
        id: 'node-gamma', label: 'NODE-GAMMA', role: 'QA COMPUTE NODE', specs: '8C · 16GB · Linux',
        endpoint: 'ws://100.64.0.4:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 0, totalWorkspaces: 3,
        metrics: { cpuPct: 12, ramPct: 35, ramUsedGb: 5.6, ramTotalGb: 16, diskPct: 45, diskFreeGb: 140, load1: 0.6, cores: 8, osName: 'Linux', gpu: null }
      },
      {
        id: 'gpu-box', label: 'GPU-NODE-01', role: 'GPU COMPUTE NODE', specs: '24C · 64GB · RTX 4090',
        endpoint: 'ws://100.64.0.5:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 7, totalWorkspaces: 12,
        metrics: {
          cpuPct: 72, ramPct: 68, ramUsedGb: 43.5, ramTotalGb: 64, diskPct: 58, diskFreeGb: 480, load1: 6.2, cores: 24, osName: 'Linux',
          gpu: { name: 'RTX 4090', utilPct: 81, vramUsedMiB: 18200, vramTotalMiB: 24564, tempC: 69, powerW: 295 }
        }
      }
    ],
    bots,
    workers,
    needsYou: [
      {
        id: 'ny-91', kind: 'item', number: 91, bot: 'Fleet Bot 07', host: 'local',
        title: 'Approve synthetic large-fleet batch', question: 'Proceed with 22-bot sweep?',
        replyCount: 2, updatedAt: now - 90_000
      }
    ],
    events: [
      { ts: now, kind: 'system', message: 'LARGE-FLEET COCKPIT FIT VERIFICATION ACTIVE' },
      { ts: now - 15_000, kind: 'worker', message: 'GPU-NODE-01: 7 live workers active in 2-col grid' },
      { ts: now - 30_000, kind: 'bot', message: '6 Squads · 22 Bots · 5 Compute Nodes synced' }
    ],
    opsFeed: [],
    layout: { version: 1, sfxEnabled: false, squads, items }
  }

  let currentMockSnap: Record<string, unknown> = mockSnap

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    if (reqUrl.pathname === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(currentMockSnap))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`

  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-v064-cdp-'))
  const session = await openHeadlessCdpSession(browserBin, userDataDir).catch(async (err) => {
    server.close()
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = session

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__pageErrors = [];
        window.__consoleErrors = [];
        window.addEventListener('error', (e) => window.__pageErrors.push(String(e.message || e.error || 'error')));
        window.addEventListener('unhandledrejection', (e) => window.__pageErrors.push(String(e.reason || 'unhandledrejection')));
        const origConsoleError = console.error.bind(console);
        console.error = (...args) => {
          window.__consoleErrors.push(args.map((x) => String(x)).join(' '));
          origConsoleError(...args);
        };
        window.orca = {
          plugin: {
            on() {},
            async request(name) {
              if (name === 'hq.getSnapshot' || name === 'hq.refresh') {
                const r = await fetch('/mock-snap');
                return r.json();
              }
              return { ok: true };
            }
          }
        };
      `
    })

    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `${baseUrl}/` })
    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', {
        expression: `(() => ({ hosts: document.querySelectorAll('.host-pod').length, bots: document.querySelectorAll('.bot-node').length }))()`,
        returnByValue: true
      })
      const v = (chk.result as { value?: { hosts?: number; bots?: number } })?.value
      if ((v?.hosts || 0) >= 5 && (v?.bots || 0) >= 22) break
      await new Promise((r) => setTimeout(r, 50))
    }
    await new Promise((r) => setTimeout(r, 150))

    const inspectLargeFleetExpr = `(() => {
      const ticker = document.querySelector('.box.ticker');
      const tickerRect = ticker ? ticker.getBoundingClientRect() : null;
      const stageRect = document.getElementById('deckStage')?.getBoundingClientRect() || null;
      const radarMetrics = typeof window.__hqLayoutMetrics === 'function' ? window.__hqLayoutMetrics() : null;
      const radarViewportY = (stageRect && radarMetrics) ? (stageRect.top + radarMetrics.cy) : null;
      const brainBay = document.getElementById('brainBay');
      const computeBay = document.getElementById('computeBay');
      const brainScale = document.getElementById('brainScale');
      const computeScale = document.getElementById('computeScale');
      const bbCS = brainBay ? getComputedStyle(brainBay) : null;
      const cbCS = computeBay ? getComputedStyle(computeBay) : null;
      const computeInnerW = computeBay && cbCS
        ? (computeBay.clientWidth - (parseFloat(cbCS.paddingLeft) || 0) - (parseFloat(cbCS.paddingRight) || 0))
        : 0;

      const podLocal = document.querySelector('.host-pod[data-host-pod="local"]');
      const podBeta = document.querySelector('.host-pod[data-host-pod="node-beta"]');
      const podGpu = document.querySelector('.host-pod[data-host-pod="gpu-box"]');

      const pods = [...document.querySelectorAll('.host-pod')].map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.getAttribute('data-host-pod'), left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
      });
      const slots = [...document.querySelectorAll('.worker-slot')].map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.getAttribute('data-worker-id'), hostId: el.closest('.host-pod')?.getAttribute('data-host-pod'), left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
      });
      const minPodLeft = pods.length ? Math.min(...pods.map((p) => p.left)) : 0;
      const podAlignmentErrors = pods
        .filter((p) => Math.abs(p.left - minPodLeft) > 2 || p.width < computeInnerW - 4)
        .map((p) => p.id + ': left=' + p.left + ' vs min=' + minPodLeft + ', w=' + p.width + ' vs inner=' + computeInnerW);
      const slotAlignmentErrors = [];
      for (const p of pods) {
        const hs = slots.filter((s) => s.hostId === p.id);
        if (!hs.length) continue;
        const minS = Math.min(...hs.map((s) => s.left));
        for (const s of hs) {
          if (Math.abs(s.left - minS) > 2) slotAlignmentErrors.push(s.id + ' left=' + s.left + ' vs min=' + minS);
        }
      }
      const conduitOcclusions = [];
      const portAlignErrors = [];
      let maxSrcPortDelta = 0;
      let maxDstPortDelta = 0;
      const botPortEls = new Map();
      for (const el of document.querySelectorAll('.bot-node')) {
        const p = el.querySelector('.port-out');
        if (p) botPortEls.set(el.getAttribute('data-bot-name'), p);
      }
      const workerPortEls = new Map();
      for (const el of document.querySelectorAll('.worker-slot')) {
        const p = el.querySelector('.w-port-in');
        if (p) workerPortEls.set(el.getAttribute('data-worker-id'), p);
      }
      const hostPortEls = new Map();
      for (const el of document.querySelectorAll('.host-pod')) {
        const p = el.querySelector('.host-port-in');
        if (p) hostPortEls.set(el.getAttribute('data-host-pod'), p);
      }
      for (const c of (radarMetrics?.conduits || [])) {
        if (c.edgeClamped || !stageRect) continue;
        const srcPort = botPortEls.get(c.botName);
        if (srcPort) {
          const sr = srcPort.getBoundingClientRect();
          const sx = (sr.left - stageRect.left) + sr.width / 2;
          const sy = (sr.top - stageRect.top) + sr.height / 2;
          const dSrc = Math.hypot(c.src.x - sx, c.src.y - sy);
          if (dSrc > maxSrcPortDelta) maxSrcPortDelta = dSrc;
          if (dSrc > 1.5) portAlignErrors.push(c.uid + ' src delta=' + dSrc.toFixed(2));
        }
        const dstPort = c.isWorker ? workerPortEls.get(c.workerId) : hostPortEls.get(c.hostId);
        if (dstPort) {
          const dr = dstPort.getBoundingClientRect();
          const dx = (dr.left - stageRect.left) + dr.width / 2;
          const dy = (dr.top - stageRect.top) + dr.height / 2;
          const dDst = Math.hypot(c.dst.x - dx, c.dst.y - dy);
          if (dDst > maxDstPortDelta) maxDstPortDelta = dDst;
          if (dDst > 1.5) portAlignErrors.push(c.uid + ' dst delta=' + dDst.toFixed(2));
        }
        const dstX = stageRect.left + c.dst.x;
        const dstY = stageRect.top + c.dst.y;
        for (const p of pods) {
          if (p.id === c.hostId) continue;
          if (dstY >= p.top - 1 && dstY <= p.bottom + 1 && dstX >= p.left - 2) {
            conduitOcclusions.push(c.uid + ' blocked by pod ' + p.id);
          }
        }
        if (c.isWorker) {
          for (const s of slots) {
            if (s.id === c.workerId) continue;
            if (dstY >= s.top - 1 && dstY <= s.bottom + 1 && dstX >= s.left - 2) {
              conduitOcclusions.push(c.uid + ' blocked by slot ' + s.id);
            }
          }
        }
      }

      const idleBotTaskDisplay = getComputedStyle(document.querySelector('.bot-node:not(.working):not(.needs-you):not(.unread) .bot-task')).display;
      const workBotTaskDisplay = getComputedStyle(document.querySelector('.bot-node.working .bot-task')).display;

      const overflowErrors = [];
      for (const sel of ['.host-header', '.host-pod', '.worker-slot', '.bot-node', '.host-hdr', '.host-meta', '.gauge']) {
        for (const el of document.querySelectorAll(sel)) {
          if (el.scrollWidth > el.clientWidth + 1) {
            overflowErrors.push(sel + ' scrollWidth(' + el.scrollWidth + ') > clientWidth(' + el.clientWidth + ')');
          }
        }
      }
      for (const pod of document.querySelectorAll('.host-pod')) {
        if (pod.scrollHeight > pod.clientHeight + 2) {
          overflowErrors.push('.host-pod[' + pod.getAttribute('data-host-pod') + '] vertically squashed: sh(' + pod.scrollHeight + ') > ch(' + pod.clientHeight + ')');
        }
      }
      const laneR = document.querySelector('.mesh-lane')?.getBoundingClientRect() || null;

      return {
        densityCompact: document.body.classList.contains('density-compact'),
        btnText: document.getElementById('densityToggleBtn')?.textContent || '',
        docScrollHeight: document.documentElement.scrollHeight,
        docScrollWidth: document.documentElement.scrollWidth,
        brainSH: brainBay ? brainBay.scrollHeight : -1,
        brainCH: brainBay ? brainBay.clientHeight : -1,
        brainOverflowY: bbCS ? bbCS.overflowY : '',
        brainZoom: brainScale ? brainScale.style.zoom : '',
        computeSH: computeBay ? computeBay.scrollHeight : -1,
        computeCH: computeBay ? computeBay.clientHeight : -1,
        computeOverflowY: cbCS ? cbCS.overflowY : '',
        computeZoom: computeScale ? computeScale.style.zoom : '',
        brainScale: radarMetrics ? radarMetrics.brainScale : null,
        computeScale: radarMetrics ? radarMetrics.computeScale : null,
        brainScrollable: radarMetrics ? radarMetrics.brainScrollable : null,
        computeScrollable: radarMetrics ? radarMetrics.computeScrollable : null,
        conduitCount: radarMetrics ? radarMetrics.conduitCount : 0,
        clampedCount: radarMetrics ? radarMetrics.clampedCount : 0,
        tickerBottom: tickerRect ? tickerRect.bottom : 9999,
        tickerTop: tickerRect ? tickerRect.top : -1,
        radarViewportY,
        laneRect: laneR ? { top: laneR.top, bottom: laneR.bottom, height: laneR.height } : null,
        halfPodsCount: document.querySelectorAll('.host-pod.host-half').length,
        widePodsCount: document.querySelectorAll('.host-pod.host-wide').length,
        twoColCount: document.querySelectorAll('.host-workers.two-col').length,
        podAlignmentErrors,
        slotAlignmentErrors,
        conduitOcclusions,
        portAlignErrors,
        maxSrcPortDelta,
        maxDstPortDelta,
        localWorkersCount: podLocal?.querySelectorAll('.worker-slot').length,
        localDoneText: podLocal?.querySelector('.hw-done-toggle')?.textContent,
        betaStandbyCompact: podBeta?.classList.contains('host-standby-compact'),
        betaHasSpark: Boolean(podBeta?.querySelector('.spark-wrap')),
        betaStandbyFoot: podBeta?.querySelector('.hw-standby-foot')?.textContent,
        gpuWorkersCount: podGpu?.querySelectorAll('.worker-slot').length,
        gpuDoneText: podGpu?.querySelector('.hw-done-toggle')?.textContent,
        totalWorkersRendered: slots.length,
        idleBotTaskDisplay,
        workBotTaskDisplay,
        overflowErrors,
        pageErrors: window.__pageErrors || [],
        consoleErrors: window.__consoleErrors || []
      };
    })()`

    type LargeFleetSnap = {
      densityCompact: boolean
      btnText: string
      docScrollHeight: number
      docScrollWidth: number
      brainSH: number
      brainCH: number
      brainOverflowY: string
      brainZoom: string
      computeSH: number
      computeCH: number
      computeOverflowY: string
      computeZoom: string
      brainScale: number | null
      computeScale: number | null
      brainScrollable: boolean | null
      computeScrollable: boolean | null
      conduitCount: number
      clampedCount: number
      tickerBottom: number
      tickerTop: number
      radarViewportY: number | null
      laneRect: { top: number; bottom: number; height: number } | null
      halfPodsCount: number
      widePodsCount: number
      twoColCount: number
      podAlignmentErrors: string[]
      slotAlignmentErrors: string[]
      conduitOcclusions: string[]
      portAlignErrors: string[]
      maxSrcPortDelta: number
      maxDstPortDelta: number
      localWorkersCount: number
      localDoneText: string
      betaStandbyCompact: boolean
      betaHasSpark: boolean
      betaStandbyFoot: string
      gpuWorkersCount: number
      gpuDoneText: string
      totalWorkersRendered: number
      idleBotTaskDisplay: string
      workBotTaskDisplay: string
      overflowErrors: string[]
      pageErrors: string[]
      consoleErrors: string[]
    }

    const fitEval = await cdp('Runtime.evaluate', { returnByValue: true, expression: inspectLargeFleetExpr })
    const fit = (fitEval.result as { value: LargeFleetSnap }).value

    assert.equal(fit.densityCompact, true)
    assert.equal(fit.btnText, 'FIT SCREEN')
    assert.ok(fit.docScrollHeight <= 1081, `1920x1080 scrollHeight=${fit.docScrollHeight} must be <= 1081 (zero whole-page vertical scroll)`)
    assert.ok(fit.docScrollWidth <= 1921, `1920x1080 scrollWidth=${fit.docScrollWidth} must be <= 1921 (zero horizontal scroll)`)
    assert.ok(fit.brainSH <= fit.brainCH + 1, `FIT SCREEN left bay must fit with 0 scrollbar (sh=${fit.brainSH}, ch=${fit.brainCH})`)
    assert.ok(fit.computeSH <= fit.computeCH + 1, `FIT SCREEN right bay must fit with 0 scrollbar (sh=${fit.computeSH}, ch=${fit.computeCH})`)
    assert.equal(fit.brainScrollable, false)
    assert.equal(fit.computeScrollable, false)
    assert.ok(fit.brainScale !== null && fit.brainScale >= 0.42 && fit.brainScale <= 1, `brainScale=${fit.brainScale} must lie in [0.42, 1]`)
    assert.ok(fit.computeScale !== null && fit.computeScale >= 0.42 && fit.computeScale <= 1, `computeScale=${fit.computeScale} must lie in [0.42, 1]`)
    assert.ok(fit.tickerTop > 0 && fit.tickerBottom <= 1080, `Bottom .ticker (${fit.tickerTop}..${fit.tickerBottom}) must sit completely above y=1080`)
    assert.ok(fit.radarViewportY !== null && fit.radarViewportY >= 120 && fit.radarViewportY <= 880, `Radar cy=${fit.radarViewportY} must lie inside [120, 880]`)
    assert.equal(fit.halfPodsCount, 0, 'Strict 1-col invariant: zero .host-half pods allowed')
    assert.equal(fit.widePodsCount, 0, 'Strict 1-col invariant: zero .host-wide pods needed')
    assert.equal(fit.twoColCount, 0, 'Strict 1-col invariant: zero .host-workers.two-col grids allowed')
    assert.deepEqual(fit.podAlignmentErrors, [], 'All host pods must align on a single left column filling computeBay width')
    assert.deepEqual(fit.slotAlignmentErrors, [], 'All worker slots must align on a single left column')
    assert.deepEqual(fit.conduitOcclusions, [], 'Zero conduits may be occluded by neighbor pods or sibling worker slots')
    assert.ok(fit.brainScale !== null && fit.brainScale < 0.9, `Expected zoomed brainScale < 0.9 at 1920x1080 (got ${fit.brainScale})`)
    assert.ok(fit.computeScale !== null && fit.computeScale < 0.9, `Expected zoomed computeScale < 0.9 at 1920x1080 (got ${fit.computeScale})`)
    assert.deepEqual(fit.portAlignErrors, [], `Conduit endpoints must align within 1.5px of DOM ports under non-1.0 zoom (maxSrc=${fit.maxSrcPortDelta}, maxDst=${fit.maxDstPortDelta})`)
    assert.ok(fit.maxSrcPortDelta <= 1.5 && fit.maxDstPortDelta <= 1.5)
    assert.ok(fit.conduitCount > 0)
    assert.equal(fit.localWorkersCount, 3)
    assert.match(fit.localDoneText, /1 COMPLETED \/ IDLE/)
    assert.equal(fit.betaStandbyCompact, true)
    assert.equal(fit.betaHasSpark, false)
    assert.equal(fit.betaStandbyFoot, 'STANDBY · 0W · CLICK → SESSION')
    assert.equal(fit.gpuWorkersCount, 7)
    assert.match(fit.gpuDoneText, /5 COMPLETED \/ IDLE/)
    assert.equal(fit.idleBotTaskDisplay, 'none', 'Idle bot .bot-task must hide in density-compact')
    assert.notEqual(fit.workBotTaskDisplay, 'none', 'Working bot .bot-task must stay visible in density-compact')
    assert.deepEqual(fit.overflowErrors, [])

    // Horizontal-only resize sequence 1920x1080 -> 960x1080 -> 1920x1080 in FIT SCREEN:
    // fitCache must invalidate on bay offsetWidth change (shrinks at 960x1080, scales back UP at 1920x1080)
    await cdp('Emulation.setDeviceMetricsOverride', { width: 960, height: 1080, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 120))
    const fit960 = ((await cdp('Runtime.evaluate', { returnByValue: true, expression: inspectLargeFleetExpr })).result as { value: LargeFleetSnap }).value
    assert.equal(fit960.brainScrollable, false, `960x1080 brainBay must fit without scrollbar (sh=${fit960.brainSH}, ch=${fit960.brainCH})`)
    assert.equal(fit960.computeScrollable, false, `960x1080 computeBay must fit without scrollbar (sh=${fit960.computeSH}, ch=${fit960.computeCH})`)
    assert.ok(fit960.docScrollHeight <= 1081, `960x1080 scrollHeight=${fit960.docScrollHeight} must be <= 1081`)
    assert.ok(fit960.docScrollWidth <= 961, `960x1080 scrollWidth=${fit960.docScrollWidth} must be <= 961`)
    assert.ok(fit960.brainScale !== null && fit960.brainScale < (fit.brainScale as number), `960x1080 brainScale (${fit960.brainScale}) must shrink below 1920x1080 (${fit.brainScale})`)
    assert.ok(fit960.computeScale !== null && fit960.computeScale < (fit.computeScale as number), `960x1080 computeScale (${fit960.computeScale}) must shrink below 1920x1080 (${fit.computeScale})`)
    assert.deepEqual(fit960.portAlignErrors, [], 'Conduit endpoints must align within 1.5px at 960x1080')

    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 120))
    const fit1920Back = ((await cdp('Runtime.evaluate', { returnByValue: true, expression: inspectLargeFleetExpr })).result as { value: LargeFleetSnap }).value
    assert.equal(fit1920Back.brainScrollable, false)
    assert.equal(fit1920Back.computeScrollable, false)
    assert.ok(fit1920Back.brainScale !== null && fit1920Back.brainScale > fit960.brainScale, `Widening 960x1080 -> 1920x1080 must scale brainScale back UP (${fit960.brainScale} -> ${fit1920Back.brainScale})`)
    assert.ok(fit1920Back.computeScale !== null && fit1920Back.computeScale > fit960.computeScale, `Widening 960x1080 -> 1920x1080 must scale computeScale back UP (${fit960.computeScale} -> ${fit1920Back.computeScale})`)
    assert.ok(Math.abs(fit1920Back.brainScale - (fit.brainScale as number)) <= 0.01)
    assert.ok(Math.abs(fit1920Back.computeScale - (fit.computeScale as number)) <= 0.01)

    // 1440x900 FIT SCREEN: locked 100vh cockpit, strict 1-col zero-occlusion, brain fits cleanly, compute clamps gracefully at 0.42 floor with inner scroll
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 120))
    const fit1440 = ((await cdp('Runtime.evaluate', { returnByValue: true, expression: inspectLargeFleetExpr })).result as { value: LargeFleetSnap }).value
    assert.equal(fit1440.brainScrollable, false, `1440x900 brainBay must fit without scrollbar (sh=${fit1440.brainSH}, ch=${fit1440.brainCH})`)
    assert.ok(fit1440.computeScale !== null && fit1440.computeScale >= 0.42 && fit1440.computeScale <= 1)
    assert.equal(fit1440.computeScrollable, fit1440.computeScale === 0.42 && fit1440.computeSH > fit1440.computeCH + 1)
    assert.ok(fit1440.docScrollHeight <= 901)
    assert.ok(fit1440.docScrollWidth <= 1441)
    assert.equal(fit1440.halfPodsCount, 0)
    assert.equal(fit1440.twoColCount, 0)
    assert.deepEqual(fit1440.podAlignmentErrors, [])
    assert.deepEqual(fit1440.slotAlignmentErrors, [])
    assert.deepEqual(fit1440.conduitOcclusions, [])
    assert.deepEqual(fit1440.portAlignErrors, [])

    // 2560x1440 FIT SCREEN: strict 1-column zero-occlusion & zero scrollbars
    await cdp('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 120))
    const fit2560 = ((await cdp('Runtime.evaluate', { returnByValue: true, expression: inspectLargeFleetExpr })).result as { value: LargeFleetSnap }).value
    assert.equal(fit2560.halfPodsCount, 0)
    assert.equal(fit2560.twoColCount, 0)
    assert.deepEqual(fit2560.podAlignmentErrors, [])
    assert.deepEqual(fit2560.slotAlignmentErrors, [])
    assert.deepEqual(fit2560.conduitOcclusions, [])
    assert.equal(fit2560.brainScrollable, false)
    assert.equal(fit2560.computeScrollable, false)
    assert.ok(fit2560.docScrollHeight <= 1441)

    // Restore 1920x1080 and click .hw-done-toggle on gpu-box -> expands 7 -> 12 without triggering Host Spotlight, recomputes zoom & conduits cleanly
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 100))
    await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        document.querySelector('.host-pod[data-host-pod="gpu-box"] .hw-done-toggle')?.click();
      })()`
    })
    await new Promise((r) => setTimeout(r, 80))
    const gpuToggleEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const podGpu = document.querySelector('.host-pod[data-host-pod="gpu-box"]');
        const m = typeof window.__hqLayoutMetrics === 'function' ? window.__hqLayoutMetrics() : null;
        return {
          gpuExpandedCount: podGpu?.querySelectorAll('.worker-slot').length || 0,
          gpuSpotHi: Boolean(podGpu?.classList.contains('hi')),
          computeScale: m ? m.computeScale : null,
          conduitCount: m ? m.conduitCount : 0
        };
      })()`
    })
    const gtg = (gpuToggleEval.result as { value: { gpuExpandedCount: number; gpuSpotHi: boolean; computeScale: number | null; conduitCount: number } }).value
    assert.equal(gtg.gpuExpandedCount, 12, 'gpu-box done toggle must expand 7 -> 12 workers')
    assert.equal(gtg.gpuSpotHi, false, 'gpu-box done toggle must not trigger Host Spotlight')
    assert.ok(gtg.computeScale !== null && gtg.computeScale <= (fit.computeScale || 1), 'Expanding gpu-box workers recalculates computeScale cleanly')
    assert.ok(gtg.conduitCount > 0, 'Conduits remain active after .hw-done-toggle re-fit')

    // Extreme tiny height (1920x520 where scale hits 0.42 floor): fallback inner scroll + edgeClamped conduits work cleanly with 0 pageErrors
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 520, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 100))
    const afterToggleEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        for (const hid of ['local', 'node-gamma']) {
          document.querySelector('.host-pod[data-host-pod="' + hid + '"] .hw-done-toggle')?.click();
        }
        const computeBay = document.getElementById('computeBay');
        const brainBay = document.getElementById('brainBay');
        const mBefore = typeof window.__hqLayoutMetrics === 'function' ? window.__hqLayoutMetrics() : null;
        const computeScrollable = Boolean(computeBay && computeBay.scrollHeight > computeBay.clientHeight);
        const brainScrollable = Boolean(brainBay && brainBay.scrollHeight > brainBay.clientHeight);
        if (computeBay) computeBay.scrollTop = 260;
        if (brainBay) brainBay.scrollTop = 220;
        return {
          computeScale: mBefore ? mBefore.computeScale : null,
          brainScale: mBefore ? mBefore.brainScale : null,
          computeScrollable,
          computeSH: computeBay ? computeBay.scrollHeight : -1,
          computeCH: computeBay ? computeBay.clientHeight : -1,
          brainScrollable,
          brainSH: brainBay ? brainBay.scrollHeight : -1,
          brainCH: brainBay ? brainBay.clientHeight : -1,
          docScrollHeight520: document.documentElement.scrollHeight
        };
      })()`
    })
    await new Promise((r) => setTimeout(r, 80))
    const scrollMetricsEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `typeof window.__hqLayoutMetrics === 'function' ? window.__hqLayoutMetrics() : null`
    })

    // Restore 1920x1080 and verify 'd' key guards + SCROLL 1:1 (unified scroll + sticky radar) <-> FIT SCREEN + localStorage persistence
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 100))
    const afterGuardsEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const searchEl = document.getElementById('hqSearchInput');
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true }));
        const afterCtrlD = document.body.classList.contains('density-compact');

        searchEl.focus();
        searchEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
        const afterTypingD = document.body.classList.contains('density-compact');
        searchEl.blur();

        document.getElementById('railNewSquadBtn')?.click();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
        const afterModalD = document.body.classList.contains('density-compact');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

        // Toggle to SCROLL 1:1 via genuine 'd'
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
        return { afterCtrlD, afterTypingD, afterModalD };
      })()`
    })
    await new Promise((r) => setTimeout(r, 100))
    const scroll11Top = ((await cdp('Runtime.evaluate', { returnByValue: true, expression: inspectLargeFleetExpr })).result as { value: LargeFleetSnap }).value
    const scroll11LS = ((await cdp('Runtime.evaluate', { returnByValue: true, expression: `window.localStorage.getItem('hqRadarDensityMode')` })).result as { value: string }).value

    // Scroll window to y=240 and y=400 in SCROLL 1:1 -> sticky radar remains pinned at top:8..bottom:1072 and centered
    await cdp('Runtime.evaluate', { expression: `window.scrollTo(0, 240)` })
    await new Promise((r) => setTimeout(r, 120))
    const scroll11At240 = ((await cdp('Runtime.evaluate', { returnByValue: true, expression: inspectLargeFleetExpr })).result as { value: LargeFleetSnap }).value
    assert.ok(scroll11At240.laneRect !== null && Math.abs(scroll11At240.laneRect.top - 8) <= 1 && Math.abs(scroll11At240.laneRect.bottom - 1072) <= 1, `At scrollY=240 sticky .mesh-lane must stay pinned at 8..1072 (got ${JSON.stringify(scroll11At240.laneRect)})`)

    await cdp('Runtime.evaluate', { expression: `window.scrollTo(0, 400)` })
    await new Promise((r) => setTimeout(r, 120))
    const scroll11Scrolled = ((await cdp('Runtime.evaluate', { returnByValue: true, expression: inspectLargeFleetExpr })).result as { value: LargeFleetSnap }).value

    // SCROLL 1:1 with 35 opsFeed & 35 alert entries on [2] OPS FEED and [3] ALERT DESK: zero nested 68vh/80vh scrollbars
    await cdp('Runtime.evaluate', { expression: `window.scrollTo(0, 0)` })
    const denseFeedSnap = {
      ...mockSnap,
      summary: { ...mockSnap.summary, needsYouCount: 35 },
      needsYou: Array.from({ length: 35 }, (_, idx) => ({
        id: `ny-dense-${idx + 1}`,
        kind: 'item',
        number: 100 + idx,
        bot: bots[idx % bots.length].name,
        host: hostIds[idx % hostIds.length],
        title: `Approve synthetic alert batch item #${idx + 1}`,
        question: `Confirm deployment gate #${idx + 1} across cluster?`,
        replyCount: idx % 3,
        updatedAt: now - (idx + 1) * 10_000
      })),
      opsFeed: Array.from({ length: 35 }, (_, idx) => ({
        ts: now - idx * 5_000,
        severity: idx % 4 === 0 ? 'warn' : idx % 3 === 0 ? 'ok' : 'info',
        category: 'worker',
        message: `OPS transition #${idx + 1}: worker feat/large-fleet-${idx + 1} state synced cleanly across tailnet`,
        host: hostIds[idx % hostIds.length],
        bot: bots[idx % bots.length].name,
        workerId: workers[idx % workers.length].id
      }))
    }
    currentMockSnap = denseFeedSnap
    await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `document.getElementById('scanBtn')?.click()`
    })
    for (let i = 0; i < 60; i++) {
      const chk = await cdp('Runtime.evaluate', {
        returnByValue: true,
        expression: `document.querySelectorAll('#opsFeedView .feed-item').length`
      })
      if (Number((chk.result as { value?: number })?.value || 0) >= 35) break
      await new Promise((r) => setTimeout(r, 40))
    }
    const feedAlertCheck = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        document.querySelector('[data-cmd-tab="feed"]')?.click();
        const feedEl = document.getElementById('opsFeedView');
        const feedCS = feedEl ? getComputedStyle(feedEl) : null;
        const feedStats = {
          count: feedEl ? feedEl.querySelectorAll('.feed-item').length : 0,
          maxHeight: feedCS ? feedCS.maxHeight : '',
          overflowY: feedCS ? feedCS.overflowY : '',
          sh: feedEl ? feedEl.scrollHeight : -1,
          ch: feedEl ? feedEl.clientHeight : -1,
          docSH: document.documentElement.scrollHeight
        };
        document.body.classList.add('wall-mode');
        const wallFeedCS = feedEl ? getComputedStyle(feedEl) : null;
        const wallFeedMaxH = wallFeedCS ? wallFeedCS.maxHeight : '';
        const wallFeedOvY = wallFeedCS ? wallFeedCS.overflowY : '';
        document.body.classList.remove('wall-mode');

        document.querySelector('[data-cmd-tab="alerts"]')?.click();
        const alertEl = document.getElementById('alertDeskView');
        const alertCS = alertEl ? getComputedStyle(alertEl) : null;
        const alertStats = {
          count: alertEl ? alertEl.querySelectorAll('.alert-card').length : 0,
          maxHeight: alertCS ? alertCS.maxHeight : '',
          overflowY: alertCS ? alertCS.overflowY : '',
          sh: alertEl ? alertEl.scrollHeight : -1,
          ch: alertEl ? alertEl.clientHeight : -1,
          docSH: document.documentElement.scrollHeight
        };
        document.body.classList.add('wall-mode');
        const wallAlertCS = alertEl ? getComputedStyle(alertEl) : null;
        const wallAlertMaxH = wallAlertCS ? wallAlertCS.maxHeight : '';
        const wallAlertOvY = wallAlertCS ? wallAlertCS.overflowY : '';
        document.body.classList.remove('wall-mode');

        document.querySelector('[data-cmd-tab="jobs"]')?.click();
        return { feedStats, alertStats, wallFeedMaxH, wallFeedOvY, wallAlertMaxH, wallAlertOvY };
      })()`
    })
    const fac = (feedAlertCheck.result as {
      value: {
        feedStats: { count: number; maxHeight: string; overflowY: string; sh: number; ch: number; docSH: number }
        alertStats: { count: number; maxHeight: string; overflowY: string; sh: number; ch: number; docSH: number }
        wallFeedMaxH: string
        wallFeedOvY: string
        wallAlertMaxH: string
        wallAlertOvY: string
      }
    }).value
    assert.ok(fac.feedStats.count >= 35, `Expected >= 35 OPS FEED items (got ${fac.feedStats.count})`)
    assert.equal(fac.feedStats.maxHeight, 'none', 'SCROLL 1:1 OPS FEED must have maxHeight === none')
    assert.equal(fac.feedStats.overflowY, 'visible', 'SCROLL 1:1 OPS FEED must have overflowY === visible')
    assert.equal(fac.wallFeedMaxH, 'none', 'wall-mode SCROLL 1:1 OPS FEED must have maxHeight === none')
    assert.equal(fac.wallFeedOvY, 'visible', 'wall-mode SCROLL 1:1 OPS FEED must have overflowY === visible')
    assert.ok(fac.feedStats.sh <= fac.feedStats.ch + 1, `SCROLL 1:1 OPS FEED must not have inner scrollbar (sh=${fac.feedStats.sh}, ch=${fac.feedStats.ch})`)
    assert.ok(fac.feedStats.docSH > 1080, `SCROLL 1:1 with 35 OPS FEED entries should scroll unified page (docSH=${fac.feedStats.docSH})`)

    assert.ok(fac.alertStats.count >= 35, `Expected >= 35 ALERT DESK cards (got ${fac.alertStats.count})`)
    assert.equal(fac.alertStats.maxHeight, 'none', 'SCROLL 1:1 ALERT DESK must have maxHeight === none')
    assert.equal(fac.alertStats.overflowY, 'visible', 'SCROLL 1:1 ALERT DESK must have overflowY === visible')
    assert.equal(fac.wallAlertMaxH, 'none', 'wall-mode SCROLL 1:1 ALERT DESK must have maxHeight === none')
    assert.equal(fac.wallAlertOvY, 'visible', 'wall-mode SCROLL 1:1 ALERT DESK must have overflowY === visible')
    assert.ok(fac.alertStats.sh <= fac.alertStats.ch + 1, `SCROLL 1:1 ALERT DESK must not have inner scrollbar (sh=${fac.alertStats.sh}, ch=${fac.alertStats.ch})`)
    assert.ok(fac.alertStats.docSH > 1080, `SCROLL 1:1 with 35 ALERT DESK cards should scroll unified page (docSH=${fac.alertStats.docSH})`)

    // Small-fleet SCROLL 1:1 check (2 bots, 1 host at 1920x1080): must NOT inflate scrollHeight > 1080
    const smallFleetSnap = {
      generatedAt: now,
      controlHostId: 'local',
      controlHostLabel: 'HUB-SMALL-01',
      summary: { totalBots: 2, workingBots: 1, onlineHosts: 1, activeWorkers: 1, needsYouCount: 0 },
      hosts: [
        {
          id: 'local', label: 'HUB-SMALL-01', role: 'LOCAL CONTROL PLANE', specs: '12C · 32GB · macOS',
          endpoint: 'ws://100.64.0.1:6768', online: true, offlineSince: null, isControlPlane: true,
          activeWorkers: 1, totalWorkspaces: 1,
          metrics: { cpuPct: 24, ramPct: 48, ramUsedGb: 15.4, ramTotalGb: 32, diskPct: 41, diskFreeGb: 260, load1: 1.1, cores: 12, osName: 'macOS', gpu: null }
        }
      ],
      bots: [
        {
          id: 'sb_1', name: 'Small Bot 01', shortName: 'Small-1', role: 'worker', squad: null,
          agent: 'codex', state: 'working', activeToolName: 'Bash',
          activeSessionTitle: 'Small fleet active task', activeDispatchCount: 1, unreadCount: 0, needsYouCount: 0,
          progressPct: 55, botHost: 'local', primaryHost: 'local', secondaryHost: null,
          targetHosts: ['local'], activeHosts: ['local'], recentHosts: [],
          workspaceId: 'ws-sb-1', workspacePath: '/work/sb-1'
        },
        {
          id: 'sb_2', name: 'Small Bot 02', shortName: 'Small-2', role: 'worker', squad: null,
          agent: 'claude', state: 'idle', activeToolName: null,
          activeSessionTitle: null, activeDispatchCount: 0, unreadCount: 0, needsYouCount: 0,
          progressPct: null, botHost: 'local', primaryHost: 'local', secondaryHost: null,
          targetHosts: ['local'], activeHosts: [], recentHosts: ['local'],
          workspaceId: 'ws-sb-2', workspacePath: '/work/sb-2'
        }
      ],
      workers: [
        {
          id: 'sw_1', title: 'feat/small-fleet-check', host: 'local', bot: 'Small Bot 01', squad: null,
          state: 'working', stalled: false, progressPct: 55, agent: 'codex', branch: 'feat/small-fleet-check',
          sessionTitle: 'Small fleet worker running on local', dispatchId: 'disp_s1',
          workspaceId: 'ws_sw_1', workspacePath: '/work/sw_1', lastActivityAt: now - 15_000
        }
      ],
      needsYou: [],
      events: [{ ts: now, kind: 'system', message: 'SMALL-FLEET SCROLL 1:1 CHECK' }],
      opsFeed: [],
      layout: { version: 1, sfxEnabled: false, squads: [], items: [{ kind: 'bot', botKey: 'Small Bot 01' }, { kind: 'bot', botKey: 'Small Bot 02' }] }
    }
    currentMockSnap = smallFleetSnap
    await cdp('Runtime.evaluate', { returnByValue: true, expression: `document.getElementById('scanBtn')?.click()` })
    for (let i = 0; i < 60; i++) {
      const chk = await cdp('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => ({ hosts: document.querySelectorAll('.host-pod').length, bots: document.querySelectorAll('.bot-node').length }))()`
      })
      const v = (chk.result as { value?: { hosts?: number; bots?: number } })?.value
      if (v?.hosts === 1 && v?.bots === 2) break
      await new Promise((r) => setTimeout(r, 40))
    }
    await new Promise((r) => setTimeout(r, 80))
    const smallFleetScrollEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const lr = document.querySelector('.mesh-lane')?.getBoundingClientRect() || null;
        const m = typeof window.__hqLayoutMetrics === 'function' ? window.__hqLayoutMetrics() : null;
        const docSH = document.documentElement.scrollHeight;
        document.body.classList.add('wall-mode');
        const wallDocSH = document.documentElement.scrollHeight;
        document.body.classList.remove('wall-mode');
        return {
          densityCompact: document.body.classList.contains('density-compact'),
          docSH,
          wallDocSH,
          laneHeight: lr ? lr.height : -1,
          conduitCount: m ? m.conduitCount : 0
        };
      })()`
    })
    const sfs = (smallFleetScrollEval.result as { value: { densityCompact: boolean; docSH: number; wallDocSH: number; laneHeight: number; conduitCount: number } }).value
    assert.equal(sfs.densityCompact, false)
    assert.ok(sfs.docSH <= 1080, `Small 2-bot/1-host fleet in SCROLL 1:1 must not inflate scrollHeight > 1080 (got ${sfs.docSH})`)
    assert.ok(sfs.wallDocSH <= 1080, `Small 2-bot/1-host fleet in wall-mode SCROLL 1:1 must not inflate scrollHeight > 1080 (got ${sfs.wallDocSH})`)
    assert.ok(sfs.laneHeight >= 280 && sfs.conduitCount > 0, `Small fleet must preserve valid radar lane (${sfs.laneHeight}px) and conduits (${sfs.conduitCount})`)

    // Restore large-fleet snapshot before 2560x1440 and FIT SCREEN assertions
    currentMockSnap = mockSnap
    await cdp('Runtime.evaluate', { returnByValue: true, expression: `document.getElementById('scanBtn')?.click()` })
    for (let i = 0; i < 60; i++) {
      const chk = await cdp('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => ({ hosts: document.querySelectorAll('.host-pod').length, bots: document.querySelectorAll('.bot-node').length }))()`
      })
      const v = (chk.result as { value?: { hosts?: number; bots?: number } })?.value
      if ((v?.hosts || 0) >= 5 && (v?.bots || 0) >= 22) break
      await new Promise((r) => setTimeout(r, 40))
    }
    await new Promise((r) => setTimeout(r, 80))

    // Check SCROLL 1:1 at 2560x1440 as well (still strict 1-column zero-occlusion)
    await cdp('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 100))
    const scroll2560 = ((await cdp('Runtime.evaluate', { returnByValue: true, expression: inspectLargeFleetExpr })).result as { value: LargeFleetSnap }).value

    // Restore 1920x1080 and toggle back to FIT SCREEN via 'd'
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 80))
    const afterBackEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        window.scrollTo(0, 0);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
        return {
          backCompact: document.body.classList.contains('density-compact'),
          backLS: window.localStorage.getItem('hqRadarDensityMode'),
          backBtnText: document.getElementById('densityToggleBtn')?.textContent,
          pageErrors: window.__pageErrors || [],
          consoleErrors: window.__consoleErrors || []
        };
      })()`
    })

    const tg = (afterToggleEval.result as { value: Record<string, unknown> }).value
    const sm = (scrollMetricsEval.result as { value: { clampedCount?: number } | null }).value
    assert.equal(tg.computeScale, 0.42, `1920x520 tiny viewport must clamp computeScale to 0.42 floor (got ${tg.computeScale})`)
    assert.equal(tg.brainScale, 0.42, `1920x520 tiny viewport must clamp brainScale to 0.42 floor (got ${tg.brainScale})`)
    assert.equal(tg.computeScrollable, true, `1920x520 computeBay must fall back to inner scroll (sh=${tg.computeSH}, ch=${tg.computeCH})`)
    assert.equal(tg.brainScrollable, true, `1920x520 brainBay must fall back to inner scroll (sh=${tg.brainSH}, ch=${tg.brainCH})`)
    assert.ok(Number(tg.docScrollHeight520) <= 521, `1920x520 locked cockpit scrollHeight=${tg.docScrollHeight520} must stay <= 521`)
    assert.ok(Number(sm?.clampedCount || 0) >= 1, `Scrolled tiny bays must produce edge-clamped priority conduits (got ${sm?.clampedCount})`)

    const ag = (afterGuardsEval.result as { value: { afterCtrlD: boolean; afterTypingD: boolean; afterModalD: boolean } }).value
    assert.equal(ag.afterCtrlD, true, 'Ctrl+d must NOT toggle density')
    assert.equal(ag.afterTypingD, true, 'Typing d in input must NOT toggle density')
    assert.equal(ag.afterModalD, true, 'Pressing d with modal open must NOT toggle density')

    assert.equal(scroll11Top.densityCompact, false)
    assert.equal(scroll11LS, 'full')
    assert.equal(scroll11Top.btnText, 'SCROLL 1:1')
    assert.equal(scroll11Top.brainZoom, '', 'SCROLL 1:1 must clear #brainScale zoom')
    assert.equal(scroll11Top.computeZoom, '', 'SCROLL 1:1 must clear #computeScale zoom')
    assert.notEqual(scroll11Top.brainOverflowY, 'auto', 'SCROLL 1:1 brainBay must not have inner overflow-y: auto')
    assert.notEqual(scroll11Top.computeOverflowY, 'auto', 'SCROLL 1:1 computeBay must not have inner overflow-y: auto')
    assert.equal(scroll11Top.brainSH, scroll11Top.brainCH, 'SCROLL 1:1 brainBay clientHeight must equal scrollHeight')
    assert.equal(scroll11Top.computeSH, scroll11Top.computeCH, 'SCROLL 1:1 computeBay clientHeight must equal scrollHeight')
    assert.equal(scroll11Top.totalWorkersRendered, 20, 'SCROLL 1:1 must render all 20 workers immediately')
    assert.ok(scroll11Top.docScrollHeight > 1081, 'SCROLL 1:1 expands beyond 1080px with single unified page scroll')
    assert.equal(scroll11Top.halfPodsCount, 0)
    assert.equal(scroll11Top.twoColCount, 0)
    assert.deepEqual(scroll11Top.podAlignmentErrors, [])
    assert.deepEqual(scroll11Top.slotAlignmentErrors, [])
    assert.deepEqual(scroll11Top.conduitOcclusions, [])

    assert.ok(scroll11Scrolled.laneRect !== null && scroll11Scrolled.laneRect.top >= 0 && scroll11Scrolled.laneRect.bottom <= 1080, `Scrolled sticky .mesh-lane must stay inside viewport (got ${JSON.stringify(scroll11Scrolled.laneRect)})`)
    assert.ok(scroll11Scrolled.radarViewportY !== null && scroll11Scrolled.radarViewportY >= 120 && scroll11Scrolled.radarViewportY <= 960, `Scrolled sticky radarViewportY=${scroll11Scrolled.radarViewportY} must stay centered in [120, 960]`)
    assert.ok(scroll11Scrolled.conduitCount > 0, 'Scrolled SCROLL 1:1 must retain active conduits')

    assert.equal(scroll2560.halfPodsCount, 0)
    assert.equal(scroll2560.twoColCount, 0)
    assert.deepEqual(scroll2560.podAlignmentErrors, [])
    assert.deepEqual(scroll2560.slotAlignmentErrors, [])
    assert.deepEqual(scroll2560.conduitOcclusions, [])

    const sc = (afterBackEval.result as { value: { backCompact: boolean; backLS: string; backBtnText: string; pageErrors: string[]; consoleErrors: string[] } }).value
    assert.equal(sc.backCompact, true)
    assert.equal(sc.backLS, 'compact')
    assert.equal(sc.backBtnText, 'FIT SCREEN')
    assert.deepEqual(sc.pageErrors, [], `Zero pageErrors expected: ${JSON.stringify(sc.pageErrors)}`)
    assert.deepEqual(sc.consoleErrors, [], `Zero consoleErrors expected: ${JSON.stringify(sc.consoleErrors)}`)

    // Part A R1 regressions in large-fleet cockpit:
    // 1) Search filter on busy host (HUB-CTRL-01 with 3W) must NOT mislabel it host-standby-compact / STANDBY · 0W
    const busySearchEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const inp = document.getElementById('hqSearchInput');
        inp.value = 'HUB-CTRL-01';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        const localPod = document.querySelector('.host-pod[data-host-pod="local"]');
        const isStandbyCls = Boolean(localPod?.classList.contains('host-standby-compact'));
        const text = localPod ? localPod.textContent : '';
        document.getElementById('hqSearchClear')?.click();
        return { isStandbyCls, hasStandbyZeroW: text.includes('STANDBY · 0W') };
      })()`
    })
    const bse = (busySearchEval.result as { value: { isStandbyCls: boolean; hasStandbyZeroW: boolean } }).value
    assert.equal(bse.isStandbyCls, false, 'Searching busy host HUB-CTRL-01 must NOT apply host-standby-compact')
    assert.equal(bse.hasStandbyZeroW, false, 'Searching busy host HUB-CTRL-01 must NOT render STANDBY · 0W')

    // 2) Resize 800px -> 1920px cleanly recovers 1-row .gauges-row.has-gpu
    await cdp('Emulation.setDeviceMetricsOverride', { width: 800, height: 800, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 80))
    const narrowGpuEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => ({
        hasTwoRowGpu: Boolean(document.querySelector('.host-pod[data-host-pod="gpu-box"] .gauges-gpu-row')),
        hasOneRowGpu: Boolean(document.querySelector('.host-pod[data-host-pod="gpu-box"] .gauges-row.has-gpu'))
      }))()`
    })
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 80))
    const wideGpuEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => ({
        hasTwoRowGpu: Boolean(document.querySelector('.host-pod[data-host-pod="gpu-box"] .gauges-gpu-row')),
        hasOneRowGpu: Boolean(document.querySelector('.host-pod[data-host-pod="gpu-box"] .gauges-row.has-gpu'))
      }))()`
    })
    const ng = (narrowGpuEval.result as { value: { hasTwoRowGpu: boolean; hasOneRowGpu: boolean } }).value
    const wg = (wideGpuEval.result as { value: { hasTwoRowGpu: boolean; hasOneRowGpu: boolean } }).value
    assert.equal(ng.hasTwoRowGpu, true, '800px non-wall mode must render .gauges-gpu-row')
    assert.equal(ng.hasOneRowGpu, false)
    assert.equal(wg.hasOneRowGpu, true, 'Resizing 800px -> 1920px must recover 1-row .gauges-row.has-gpu')
    assert.equal(wg.hasTwoRowGpu, false)

    // 3) Switching to OPS FEED hides #computeBay -> zero 0x0 negative conduits
    const hiddenTabEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        document.querySelector('[data-cmd-tab="feed"]')?.click();
        const feedConduits = window.__hqLayoutMetrics ? window.__hqLayoutMetrics().conduitCount : -1;
        document.querySelector('[data-cmd-tab="jobs"]')?.click();
        const jobsConduits = window.__hqLayoutMetrics ? window.__hqLayoutMetrics().conduitCount : -1;
        return { feedConduits, jobsConduits };
      })()`
    })
    const ht = (hiddenTabEval.result as { value: { feedConduits: number; jobsConduits: number } }).value
    assert.equal(ht.feedConduits, 0, 'Hidden #cmdViewJobs under OPS FEED must skip 0x0 host/worker rects (0 conduits)')
    assert.ok(ht.jobsConduits > 0, 'Switching back to LIVE JOBS must restore conduits')

    // 4) prefers-reduced-motion: reduce scroll redraws conduits immediately without rAF loop
    await cdp('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    })
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 520, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 100))
    const rmBeforeEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const cb = document.getElementById('computeBay');
        if (cb) cb.scrollTop = 0;
        const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        return {
          scrollTop: cb ? cb.scrollTop : -1,
          clampedCount: m ? m.clampedCount : -1,
          firstDstY: m?.conduits?.[0]?.dst?.y ?? null
        };
      })()`
    })
    await new Promise((r) => setTimeout(r, 80))
    await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const cb = document.getElementById('computeBay');
        if (cb) cb.scrollTop = 260;
      })()`
    })
    await new Promise((r) => setTimeout(r, 80))
    const rmAfterEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const cb = document.getElementById('computeBay');
        const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        return {
          scrollTop: cb ? cb.scrollTop : -1,
          clampedCount: m ? m.clampedCount : -1,
          conduitCount: m ? m.conduitCount : -1,
          firstDstY: m?.conduits?.[0]?.dst?.y ?? null
        };
      })()`
    })
    const rmBefore = (rmBeforeEval.result as { value: { scrollTop: number; clampedCount: number; firstDstY: number | null } }).value
    const rmAfter = (rmAfterEval.result as { value: { scrollTop: number; clampedCount: number; conduitCount: number; firstDstY: number | null } }).value
    assert.ok(rmAfter.scrollTop >= 200, `Reduced-motion computeBay must scroll (got scrollTop=${rmAfter.scrollTop})`)
    assert.ok(rmAfter.clampedCount >= 1, `Reduced-motion scroll must update clamped conduits immediately (before=${rmBefore.clampedCount}, after=${rmAfter.clampedCount})`)
    assert.ok(
      rmAfter.clampedCount !== rmBefore.clampedCount || rmAfter.firstDstY !== rmBefore.firstDstY,
      `Reduced-motion scroll must recompute conduit geometry (before=${JSON.stringify(rmBefore)}, after=${JSON.stringify(rmAfter)})`
    )
  } finally {
    await session.close()
    server.close()
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.6.4 R1: native orca://bot/<uuid>?botItem=<n> deep-link jump, relay botId preservation, fail-closed guards, and standbyCls/botId UI checks', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')

  const relaySource = await fs.readFile(fileURLToPath(new URL('../scripts/hub-relay.mjs', import.meta.url).href), 'utf8')
  assert.match(relaySource, /function mapRawNeedsYou\(botName, items, botId = null\)/)
  assert.match(relaySource, /needsYou = mapRawNeedsYou\(b\.name, nyRes\.items, b\.id \|\| null\)/)

  // Fail-closed defaultDeepLinkOpener regex validation
  assert.equal(await main.defaultDeepLinkOpener('https://example.com'), false)
  assert.equal(await main.defaultDeepLinkOpener('orca://bot/not-a-uuid'), false)
  assert.equal(await main.defaultDeepLinkOpener('orca://bot/c64df0e4-ae64-40ae-ad15-d7dec1aac145?botItem=-1'), false)
  assert.equal(await main.defaultDeepLinkOpener('orca://bot/c64df0e4-ae64-40ae-ad15-d7dec1aac145?botItem=0'), false)

  const deepLinksOpened: string[] = []
  const botUuid = 'c64df0e4-ae64-40ae-ad15-d7dec1aac145'
  const now = Date.now()

  const host = mockHost({
    results: {
      'settings.get': { settings: { hubRelays: 'hub-ctrl=http://100.64.0.10:19768#tok' } },
      'workspace.list': { workspaces: [], truncated: false }
    }
  })

  const mockCli: CliRunner = async (args) => {
    if (args[0] === 'environment' && args[1] === 'list') {
      return {
        environments: [
          { id: 'env-hub', name: 'hub-ctrl', endpoints: [{ endpoint: 'ws://100.64.0.10:6768' }] }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'list' && !args.includes('--environment')) {
      return { bots: [] }
    }
    if (args[0] === 'bot' && args[1] === 'list' && args.includes('hub-ctrl')) {
      return {
        bots: [
          { id: botUuid, name: 'Remote Paired Bot', agent: 'codex', chats: { count: 2 } },
          { id: 'b-non-uuid', name: 'Legacy NonUuid Bot', agent: 'codex', chats: { count: 1 } }
        ]
      }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && args.includes('hub-ctrl')) {
      return {
        worktrees: [
          {
            worktreeId: 'folder:remote-paired-bot',
            hostId: 'local',
            repo: 'Bots',
            path: '/Users/hub/.orca/bots/remote-paired-bot',
            bot: 'Remote Paired Bot',
            botHome: true,
            displayName: 'Remote Team',
            status: 'idle',
            lastActivityAt: now - 1000
          }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'list' && args.includes('Remote Paired Bot')) {
      return {
        items: [
          {
            uid: 'ny-807',
            number: 807,
            bot: 'Remote Paired Bot',
            owner: { botId: botUuid, name: 'Remote Paired Bot' },
            status: 'needs_you',
            title: 'Approve paired remote rollout',
            question: 'Jump directly via native deep link?',
            replyCount: 2,
            chatId: 'chat-remote-team',
            chatTitle: 'Remote Team',
            updatedAt: now - 500
          }
        ]
      }
    }
    return { bots: [], workers: [], worktrees: [], items: [] }
  }

  const relayClient: HubRelayClient = {
    async fetchSnapshot(target) {
      if (target.baseUrl.includes('100.64.0.10')) {
        return {
          ok: true,
          host: {
            hostname: 'hub-ctrl',
            metrics: null,
            bots: [
              { id: botUuid, name: 'Remote Paired Bot', agent: 'codex' },
              { id: 'b-non-uuid', name: 'Legacy NonUuid Bot', agent: 'codex' }
            ],
            worktrees: [],
            dispatches: [],
            needsYou: [
              {
                id: 'ny-807',
                number: 807,
                bot: 'Remote Paired Bot',
                botId: botUuid,
                status: 'needs_you',
                title: 'Approve paired remote rollout',
                question: 'Jump directly via native deep link?',
                replyCount: 2,
                chatId: 'chat-remote-team',
                chatTitle: 'Remote Team',
                updatedAt: now - 500
              }
            ]
          },
          children: [
            {
              env: { id: 'env-leaf', name: 'relay-leaf', endpoints: [{ endpoint: 'ws://100.64.0.99:6768' }] },
              envName: 'relay-leaf',
              ok: true,
              bots: [{ id: 'd99df0e4-ae64-40ae-ad15-d7dec1aac999', name: 'Relay Leaf Bot', agent: 'codex' }],
              workers: [],
              remotePs: [],
              dispatches: [],
              needsYou: [
                {
                  id: 'ny-999',
                  number: 999,
                  bot: 'Relay Leaf Bot',
                  botId: 'd99df0e4-ae64-40ae-ad15-d7dec1aac999',
                  status: 'needs_you',
                  title: 'Relayed leaf item',
                  question: 'Must stay on inspector',
                  updatedAt: now - 300
                }
              ],
              metrics: null
            }
          ]
        }
      }
      return null
    },
    async activateWorktree() { return false }
  }

  const worker = await mountWorker(
    {
      default: (orca: Parameters<typeof main.default>[0]) =>
        main.default(
          orca,
          mockCli,
          async () => null,
          undefined,
          async () => true,
          undefined,
          relayClient,
          undefined,
          {
            deepLinkOpener: async (url) => {
              deepLinksOpened.push(url)
              return true
            }
          }
        ),
      deactivate: main.deactivate
    },
    { host }
  )

  try {
    const snap = await worker.request('hq.getSnapshot')
    const ny807 = snap.needsYou?.find((x) => x.number === 807)
    assert.equal(ny807?.botId, botUuid, 'collectHqSnapshot must populate botId on NeedsYouItem')
    const ny999 = snap.needsYou?.find((x) => x.number === 999)
    assert.equal(ny999?.botId, 'd99df0e4-ae64-40ae-ad15-d7dec1aac999', 'collectHqSnapshot must preserve relayed child botId on NeedsYouItem')

    // 1) Paired remote Bot (hub-ctrl in directPairedHosts, UUID, itemNumber: 807) -> deepLinkOpener
    deepLinksOpened.length = 0
    const res1 = await worker.request('hq.openNeedsYou', {
      host: 'hub-ctrl',
      botName: 'Remote Paired Bot',
      botId: botUuid,
      workspaceId: 'folder:remote-paired-bot',
      chatTitle: 'Remote Team',
      itemNumber: 807,
      kind: 'item'
    })
    assert.equal(res1.opened, true)
    assert.equal(res1.mode, 'focused')
    assert.deepEqual(deepLinksOpened, [`orca://bot/${botUuid}?botItem=807`])

    // 2) Relayed-only unpaired host (!directPairedHosts), non-UUID botId, and invalid itemNumber (-1, 1.5) NEVER trigger deepLinkOpener
    deepLinksOpened.length = 0
    const resRelayed = await worker.request('hq.openNeedsYou', {
      host: 'relay-leaf',
      botName: 'Relay Leaf Bot',
      botId: 'd99df0e4-ae64-40ae-ad15-d7dec1aac999',
      itemNumber: 999,
      kind: 'item'
    })
    assert.equal(resRelayed.opened, false)
    assert.equal(resRelayed.mode, 'inspector')

    const resNonUuid = await worker.request('hq.openNeedsYou', {
      host: 'hub-ctrl',
      botName: 'Legacy NonUuid Bot',
      botId: 'b-non-uuid',
      itemNumber: 55,
      kind: 'item'
    })
    assert.equal(resNonUuid.opened, false)
    assert.equal(resNonUuid.mode, 'inspector')

    for (const badNum of [-1, 1.5]) {
      const resBadNum = await worker.request('hq.openNeedsYou', {
        host: 'hub-ctrl',
        botName: 'Remote Paired Bot',
        botId: botUuid,
        itemNumber: badNum,
        kind: 'item'
      })
      assert.equal(resBadNum.opened, false, `itemNumber=${badNum} must fall back to inspector`)
      assert.equal(resBadNum.mode, 'inspector')
    }
    assert.deepEqual(deepLinksOpened, [], 'Unpaired/non-UUID/invalid itemNumber must NEVER invoke deepLinkOpener')

    // 3) Paired remote Bot hq.openSession invokes orca://bot/<uuid>
    const sessRes = await worker.request('hq.openSession', {
      host: 'hub-ctrl',
      botName: 'Remote Paired Bot',
      botId: botUuid,
      workspaceId: 'folder:remote-paired-bot'
    })
    assert.equal(sessRes.opened, true)
    assert.equal(sessRes.mode, 'focused')
    assert.deepEqual(deepLinksOpened, [`orca://bot/${botUuid}`])
  } finally {
    await worker.deactivate()
  }

  // 4) CDP check for P1 standbyCls spacing (sat-warn + host-standby-compact) & panel botId propagation
  const browserBin = await (async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser')
    for (const c of candidates) { try { await fs.access(c); return c } catch {} }
    return null
  })()
  if (!browserBin) throw new Error('Headless Chromium/Chrome binary is required for v0.6.4 R1 CDP check')

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const r1Snap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'HUB-CTRL',
    summary: { totalBots: 2, workingBots: 0, onlineHosts: 2, activeWorkers: 0, recentWorkers: 0, needsYouCount: 1 },
    hosts: [
      {
        id: 'local', label: 'HUB-CTRL', role: 'LOCAL CONTROL PLANE', specs: '10C · 32GB · macOS',
        endpoint: 'ws://100.64.0.1:6768', online: true, offlineSince: null, isControlPlane: true,
        activeWorkers: 0, totalWorkspaces: 0,
        metrics: { cpuPct: 12, ramPct: 35, ramUsedGb: 11.2, ramTotalGb: 32, diskPct: 88, diskFreeGb: 40, load1: 0.7, cores: 10, osName: 'macOS', gpu: null }
      },
      {
        id: 'hub-ctrl', label: 'REMOTE-HUB', role: 'PAIRED BOT HUB', specs: '16C · 64GB · macOS',
        endpoint: 'ws://100.64.0.10:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 0, totalWorkspaces: 1,
        metrics: { cpuPct: 14, ramPct: 40, ramUsedGb: 25.6, ramTotalGb: 64, diskPct: 45, diskFreeGb: 250, load1: 0.9, cores: 16, osName: 'macOS', gpu: null }
      }
    ],
    bots: [
      {
        id: botUuid, name: 'Remote Paired Bot', shortName: 'RemoteBot', role: 'leader', squad: 'command',
        botHost: 'hub-ctrl', primaryHost: 'hub-ctrl', secondaryHost: null, targetHosts: ['hub-ctrl'],
        agent: 'codex', state: 'unread', chatsCount: 2, workspaceId: 'folder:remote-paired-bot',
        workspacePath: '/Users/hub/.orca/bots/remote-paired-bot', activeDispatchCount: 0,
        activeSessionTitle: null, activeToolName: null, lastActivityAt: now - 500,
        needsYouCount: 1, needsYouSummary: 'Approve paired remote rollout'
      },
      {
        id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', name: 'Idle Paired Bot', shortName: 'IdleBot', role: 'worker', squad: 'command',
        botHost: 'hub-ctrl', primaryHost: 'hub-ctrl', secondaryHost: null, targetHosts: ['hub-ctrl'],
        agent: 'claude', state: 'idle', chatsCount: 1, workspaceId: 'folder:idle-paired-bot',
        workspacePath: '/Users/hub/.orca/bots/idle-paired-bot', activeDispatchCount: 0,
        activeSessionTitle: null, activeToolName: null, lastActivityAt: now - 5000,
        needsYouCount: 0, needsYouSummary: null
      }
    ],
    workers: [],
    needsYou: [
      {
        id: 'ny-807', kind: 'item', number: 807, bot: 'Remote Paired Bot', botId: botUuid, host: 'hub-ctrl',
        title: 'Approve paired remote rollout', question: 'Jump directly?', replyCount: 2,
        chatId: 'chat-remote-team', chatTitle: 'Remote Team', chatWorkspaceId: null,
        workspaceId: 'folder:remote-paired-bot', workspacePath: '/Users/hub/.orca/bots/remote-paired-bot',
        terminalId: null, updatedAt: now - 500
      }
    ],
    events: [],
    opsFeed: [],
    layout: { version: 1, sfxEnabled: false, squads: [], items: [{ kind: 'bot', botKey: 'Remote Paired Bot' }, { kind: 'bot', botKey: 'Idle Paired Bot' }] }
  }

  const srv = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0]
    if (p === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(r1Snap))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  const srvPort = (srv.address() as { port: number }).port
  const uDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-r1-cdp-'))
  const sess = await openHeadlessCdpSession(browserBin, uDir).catch(async (err) => {
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = sess
  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__nyPayloads = [];
        window.__sessPayloads = [];
        window.orca = {
          plugin: {
            on() {},
            async request(name, payload) {
              if (name === 'hq.getSnapshot') {
                const r = await fetch('/mock-snap');
                const j = await r.json();
                window.__lastMockSnap = j;
                return j;
              }
              if (name === 'hq.openNeedsYou') {
                window.__nyPayloads.push(payload);
                return { opened: true, mode: 'focused', detail: 'Focused' };
              }
              if (name === 'hq.openSession') {
                window.__sessPayloads.push(payload);
                return { opened: true, mode: 'focused', detail: 'Focused' };
              }
              return { ok: true };
            }
          }
        };
      `
    })
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `http://127.0.0.1:${srvPort}/` })
    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', { expression: `document.querySelectorAll('.host-pod').length`, returnByValue: true })
      if (Number((chk.result as { value?: number })?.value || 0) >= 2) break
      await new Promise((r) => setTimeout(r, 50))
    }
    await new Promise((r) => setTimeout(r, 80))
    const r1Eval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const localPod = document.querySelector('.host-pod[data-host-pod="local"]');
        const hasStandbyCompact = Boolean(localPod?.classList.contains('host-standby-compact'));
        const hasSatWarn = Boolean(localPod?.classList.contains('sat-warn'));
        const nyPillBotId = document.querySelector('.ny-pill')?.getAttribute('data-bot-id');
        const alertCardBotId = document.querySelector('.alert-card')?.getAttribute('data-bot-id');

        document.querySelector('.ny-pill')?.click();
        document.querySelector('.bot-node.needs-you')?.click();
        document.querySelector('[data-cmd-tab="alerts"]')?.click();
        document.querySelector('.alert-card [data-ad-action="jump"]')?.click();
        document.querySelector('.bot-node:not(.needs-you)')?.click();

        return {
          hasStandbyCompact,
          hasSatWarn,
          localClass: localPod ? localPod.className : null,
          bodyClass: document.body.className,
          hostCount: document.querySelectorAll('.host-pod').length,
          nyPillBotId,
          alertCardBotId,
          nyPayloads: window.__nyPayloads,
          sessPayloads: window.__sessPayloads
        };
      })()`
    })
    const rv = (r1Eval.result as { value: {
      hasStandbyCompact: boolean
      hasSatWarn: boolean
      localClass: string | null
      bodyClass: string
      hostCount: number
      nyPillBotId: string
      alertCardBotId: string
      nyPayloads: Array<{ botId?: string | null; itemNumber?: number | null }>
      sessPayloads: Array<{ botId?: string | null; botName?: string | null }>
    } }).value
    assert.equal(rv.hasStandbyCompact, true, `Saturated 0W host must preserve host-standby-compact class (localClass=${rv.localClass}, bodyClass=${rv.bodyClass}, hosts=${rv.hostCount})`)
    assert.equal(rv.hasSatWarn, true, 'Saturated 0W host must preserve sat-warn as separate class token')
    assert.equal(rv.nyPillBotId, botUuid)
    assert.equal(rv.alertCardBotId, botUuid)
    assert.equal(rv.nyPayloads.length, 3, '.ny-pill, .bot-node.needs-you, and Alert Desk JUMP must all fire hq.openNeedsYou')
    for (const p of rv.nyPayloads) {
      assert.equal(p.botId, botUuid)
      assert.equal(p.itemNumber, 807)
    }
    assert.equal(rv.sessPayloads.length, 1)
    assert.equal(rv.sessPayloads[0].botId, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')
  } finally {
    await sess.close()
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.6.6: headless Chromium CDP verifies 1080p video export matches v0.6.5+ layout, pauses/resumes live meshCanvas, uses zero shadowBlur, and exports valid Blob', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const browserBin = await (async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser')
    for (const c of candidates) { try { await fs.access(c); return c } catch {} }
    return null
  })()
  if (!browserBin) {
    throw new Error('Headless Chromium/Chrome binary is required for v0.6.6 video export CDP verification')
  }

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const now = Date.now()
  const videoSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'HUB-CTRL',
    summary: { totalBots: 6, workingBots: 2, onlineHosts: 3, activeWorkers: 2, recentWorkers: 2, needsYouCount: 1 },
    hosts: [
      {
        id: 'local', label: 'HUB-CTRL', role: 'LOCAL CONTROL PLANE', specs: '10C · 32GB · macOS',
        endpoint: 'ws://100.64.0.1:6768', online: true, offlineSince: null, isControlPlane: true,
        activeWorkers: 1, totalWorkspaces: 2,
        metrics: { cpuPct: 24, ramPct: 48, ramUsedGb: 15.4, ramTotalGb: 32, diskPct: 52, diskFreeGb: 240, load1: 1.4, cores: 10, osName: 'macOS', gpu: null }
      },
      {
        id: 'gpu-1', label: 'GPU-BOX', role: 'GPU COMPUTE NODE', specs: '32C · 128GB · Ubuntu',
        endpoint: 'ws://100.64.0.10:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 1, totalWorkspaces: 2,
        metrics: {
          cpuPct: 44, ramPct: 62, ramUsedGb: 79.4, ramTotalGb: 128, diskPct: 41, diskFreeGb: 900, load1: 4.2, cores: 32, osName: 'Linux',
          gpu: { name: 'RTX 4090', utilPct: 78, tempC: 67, powerW: 315, vramUsedMiB: 16384, vramTotalMiB: 24576 }
        }
      },
      {
        id: 'standby-1', label: 'QA-STANDBY', role: 'QA NODE', specs: '8C · 16GB · Linux',
        endpoint: 'ws://100.64.0.20:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 0, totalWorkspaces: 0,
        metrics: { cpuPct: 5, ramPct: 28, ramUsedGb: 4.5, ramTotalGb: 16, diskPct: 33, diskFreeGb: 180, load1: 0.2, cores: 8, osName: 'Linux', gpu: null }
      }
    ],
    bots: [
      {
        id: 'b1', name: 'Orion Copilot', shortName: 'Orion', role: 'copilot', squad: 'command',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'antigravity/gemini-4-neon', state: 'working', chatsCount: 3, workspaceId: 'ws-b1',
        workspacePath: '/bots/orion', activeDispatchCount: 1, activeSessionTitle: 'Coordinate v0.6.6 video export',
        activeToolName: 'edit_file', lastActivityAt: now - 1000, needsYouCount: 0, needsYouSummary: null, progressPct: 72
      },
      {
        id: 'b2', name: 'Alpha Delivery', shortName: 'AlphaDel', role: 'delivery', squad: 'alpha',
        botHost: 'local', primaryHost: 'gpu-1', secondaryHost: null, targetHosts: ['local', 'gpu-1'],
        agent: 'codex', state: 'working', chatsCount: 5, workspaceId: 'ws-b2',
        workspacePath: '/bots/alpha', activeDispatchCount: 1, activeSessionTitle: 'Train vision encoder',
        activeToolName: 'run_command', lastActivityAt: now - 2000, needsYouCount: 0, needsYouSummary: null, progressPct: 54
      },
      {
        id: 'b3', name: 'Alpha QA', shortName: 'AlphaQA', role: 'qa', squad: 'alpha',
        botHost: 'local', primaryHost: 'gpu-1', secondaryHost: null, targetHosts: ['local', 'gpu-1'],
        agent: 'claude', state: 'unread', chatsCount: 2, workspaceId: 'ws-b3',
        workspacePath: '/bots/qa', activeDispatchCount: 0, activeSessionTitle: null,
        activeToolName: null, lastActivityAt: now - 3000, needsYouCount: 1, needsYouSummary: 'Approve benchmark run'
      },
      {
        id: 'b4', name: 'Beta Researcher', shortName: 'BetaRes', role: 'product', squad: 'beta',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'opencode', state: 'working', chatsCount: 2, workspaceId: 'ws-b4',
        workspacePath: '/bots/beta1', activeDispatchCount: 0, activeSessionTitle: 'Analyze telemetry stream',
        activeToolName: null, lastActivityAt: now - 4000, needsYouCount: 0, needsYouSummary: null, progressPct: 40
      },
      {
        id: 'b5', name: 'Beta Writer', shortName: 'BetaWrt', role: 'delivery', squad: 'beta',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'cursor', state: 'idle', chatsCount: 1, workspaceId: 'ws-b5',
        workspacePath: '/bots/beta2', activeDispatchCount: 0, activeSessionTitle: null,
        activeToolName: null, lastActivityAt: now - 8000, needsYouCount: 0, needsYouSummary: null, progressPct: 80
      },
      {
        id: 'b6', name: 'Solo Scout', shortName: 'SoloScout', role: 'other', squad: 'fleet',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'codex', state: 'idle', chatsCount: 1, workspaceId: 'ws-b6',
        workspacePath: '/bots/solo', activeDispatchCount: 0, activeSessionTitle: 'Idle standby check',
        activeToolName: null, lastActivityAt: now - 9000, needsYouCount: 0, needsYouSummary: null
      }
    ],
    workers: [
      {
        id: 'w1', title: 'feat-v066-video-export', branch: 'feat/v066', bot: 'Orion Copilot', host: 'local',
        agent: 'antigravity/gemini-4-neon', state: 'working', sessionTitle: 'Refactor cinema renderer',
        activeToolName: 'edit_file', workspaceId: 'ws-w1', workspacePath: '/ws/w1', lastActivityAt: now - 500,
        stalled: false, progressPct: 68
      },
      {
        id: 'w2', title: 'train-gpu-batch', branch: 'feat/gpu', bot: 'Alpha Delivery', host: 'gpu-1',
        agent: 'codex', state: 'working', sessionTitle: 'Running CUDA pipeline',
        activeToolName: 'run_command', workspaceId: 'ws-w2', workspacePath: '/ws/w2', lastActivityAt: now - 700,
        stalled: false, progressPct: 85
      },
      {
        id: 'w3', title: 'smoke-check-done', branch: 'main', bot: 'Alpha QA', host: 'gpu-1',
        agent: 'claude', state: 'succeeded', sessionTitle: 'Completed regression suite',
        activeToolName: null, workspaceId: 'ws-w3', workspacePath: '/ws/w3', lastActivityAt: now - 120000,
        stalled: false, progressPct: 100
      },
      {
        id: 'w4', title: 'lint-idle-done', branch: 'main', bot: 'Orion Copilot', host: 'local',
        agent: 'codex', state: 'idle', sessionTitle: 'Ready for next task',
        activeToolName: null, workspaceId: 'ws-w4', workspacePath: '/ws/w4', lastActivityAt: now - 150000,
        stalled: false
      }
    ],
    needsYou: [
      {
        id: 'ny-1', kind: 'item', number: 101, bot: 'Alpha QA', botId: 'b3', host: 'gpu-1',
        title: 'Approve benchmark run', question: 'Launch GPU stress test?', replyCount: 2,
        chatId: 'c1', chatTitle: 'QA Thread', workspaceId: 'ws-b3', workspacePath: '/bots/qa', updatedAt: now - 3000
      }
    ],
    events: [{ ts: now - 500, message: 'Orion Copilot dispatched feat-v066-video-export on HUB-CTRL' }],
    opsFeed: [{ id: 'op1', ts: now - 500, severity: 'ok', message: 'GPU-BOX online · RTX 4090 ready', host: 'gpu-1' }],
    layout: {
      version: 1,
      sfxEnabled: false,
      squads: [
        { id: 'sq-alpha', name: 'ALPHA SQUAD', color: 'magenta', collapsed: false, botKeys: ['Alpha Delivery', 'Alpha QA'] },
        { id: 'sq-beta', name: 'BETA SQUAD', color: 'emerald', collapsed: true, botKeys: ['Beta Researcher', 'Beta Writer'] }
      ],
      items: [
        { kind: 'bot', botKey: 'Orion Copilot' },
        { kind: 'squad', squadId: 'sq-alpha' },
        { kind: 'squad', squadId: 'sq-beta' },
        { kind: 'bot', botKey: 'Solo Scout' }
      ]
    }
  }

  const srv = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0]
    if (p === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(videoSnap))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  const srvPort = (srv.address() as { port: number }).port
  const uDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-v066-cdp-'))
  const sess = await openHeadlessCdpSession(browserBin, uDir).catch(async (err) => {
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = sess

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__cinFillTexts = [];
        window.__cinShadowBlurs = [];
        window.__cinClipRects = [];
        window.__cinRippleArcs = [];
        window.__meshClearsBefore = 0;
        window.__meshClearsDuring = 0;
        window.__meshClearsAfter = 0;
        window.__cinExportStarted = false;
        window.__cinExportFinished = false;
        window.__savedVideoChunks = [];
        window.__savedVideoMime = '';
        window.__savedVideoTotalBase64Len = 0;
        window.__savedVideoComplete = false;

        const cinPendingRect = new WeakMap();
        const cinActiveClips = new WeakMap();
        const origRect = CanvasRenderingContext2D.prototype.rect;
        CanvasRenderingContext2D.prototype.rect = function(x, y, w, h) {
          if (this.canvas && this.canvas.width === 1920 && this.canvas.height === 1080) {
            cinPendingRect.set(this, { x: Number(x), y: Number(y), w: Number(w), h: Number(h) });
          }
          return origRect.call(this, x, y, w, h);
        };
        const origSave = CanvasRenderingContext2D.prototype.save;
        CanvasRenderingContext2D.prototype.save = function() {
          if (this.canvas && this.canvas.width === 1920 && this.canvas.height === 1080) {
            const stack = cinActiveClips.get(this) || [];
            const top = stack.length ? stack[stack.length - 1] : null;
            stack.push(top);
            cinActiveClips.set(this, stack);
          }
          return origSave.call(this);
        };
        const origRestore = CanvasRenderingContext2D.prototype.restore;
        CanvasRenderingContext2D.prototype.restore = function() {
          if (this.canvas && this.canvas.width === 1920 && this.canvas.height === 1080) {
            const stack = cinActiveClips.get(this);
            if (stack && stack.length) stack.pop();
          }
          return origRestore.call(this);
        };
        const origClip = CanvasRenderingContext2D.prototype.clip;
        CanvasRenderingContext2D.prototype.clip = function(...args) {
          if (this.canvas && this.canvas.width === 1920 && this.canvas.height === 1080) {
            const pr = cinPendingRect.get(this);
            if (pr) {
              window.__cinClipRects.push(pr);
              const stack = cinActiveClips.get(this) || [];
              if (stack.length) stack[stack.length - 1] = pr;
              else stack.push(pr);
              cinActiveClips.set(this, stack);
              cinPendingRect.delete(this);
            }
          }
          return origClip.apply(this, args);
        };
        const origArc = CanvasRenderingContext2D.prototype.arc;
        CanvasRenderingContext2D.prototype.arc = function(x, y, r, ...rest) {
          if (this.canvas && this.canvas.width === 1920 && this.canvas.height === 1080) {
            const stack = cinActiveClips.get(this);
            const activeClip = stack && stack.length ? stack[stack.length - 1] : null;
            if (activeClip && Number(x) >= 1130 && Number(r) >= 3.5 && Number(r) <= 22) {
              window.__cinRippleArcs.push({ x: Number(x), y: Number(y), r: Number(r), clipX: activeClip.x, clipRight: activeClip.x + activeClip.w });
            }
          }
          return origArc.call(this, x, y, r, ...rest);
        };

        const origFillText = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function(txt, ...rest) {
          if (this.canvas && this.canvas.width === 1920 && this.canvas.height === 1080) {
            window.__cinFillTexts.push(String(txt));
          }
          return origFillText.call(this, txt, ...rest);
        };

        const origClearRect = CanvasRenderingContext2D.prototype.clearRect;
        CanvasRenderingContext2D.prototype.clearRect = function(...args) {
          if (this.canvas && this.canvas.id === 'meshCanvas') {
            const btn = document.getElementById('recBtn');
            const isRec = Boolean(btn && btn.classList.contains('recording'));
            if (!window.__cinExportStarted) window.__meshClearsBefore++;
            else if (isRec) window.__meshClearsDuring++;
            else if (window.__cinExportFinished) window.__meshClearsAfter++;
          }
          return origClearRect.apply(this, args);
        };

        const sbDesc = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'shadowBlur');
        if (sbDesc && sbDesc.set) {
          Object.defineProperty(CanvasRenderingContext2D.prototype, 'shadowBlur', {
            configurable: true,
            get: sbDesc.get,
            set(val) {
              if (this.canvas && this.canvas.width === 1920 && this.canvas.height === 1080) {
                window.__cinShadowBlurs.push(Number(val));
              }
              return sbDesc.set.call(this, val);
            }
          });
        }

        window.orca = {
          plugin: {
            on() {},
            async request(name, payload) {
              if (name === 'hq.getSnapshot') {
                const r = await fetch('/mock-snap');
                const j = await r.json();
                window.__lastMockSnap = j;
                return j;
              }
              if (name === 'hq.getSaveEndpoint') return null;
              if (name === 'hq.saveVideo') {
                const chunk = payload || {};
                window.__savedVideoChunks.push({
                  chunkIndex: chunk.chunkIndex ?? null,
                  totalChunks: chunk.totalChunks ?? null,
                  mimeType: chunk.mimeType || '',
                  base64Len: (chunk.base64 || '').length
                });
                window.__savedVideoTotalBase64Len += (chunk.base64 || '').length;
                if (chunk.mimeType) window.__savedVideoMime = chunk.mimeType;
                const isFinal = chunk.totalChunks == null || chunk.chunkIndex === chunk.totalChunks - 1;
                if (isFinal) window.__savedVideoComplete = true;
                return isFinal
                  ? { saved: true, path: '/tmp/v066-test.webm', bytes: Math.floor((window.__savedVideoTotalBase64Len * 3) / 4) }
                  : { chunkAccepted: true };
              }
              return { ok: true };
            }
          }
        };
      `
    })
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `http://127.0.0.1:${srvPort}/` })

    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', { expression: `document.querySelectorAll('.host-pod').length`, returnByValue: true })
      if (Number((chk.result as { value?: number })?.value || 0) >= 3) break
      await new Promise((r) => setTimeout(r, 50))
    }
    await new Promise((r) => setTimeout(r, 250))

    await cdp('Runtime.evaluate', {
      expression: `(() => {
        window.__cinExportStarted = true;
        document.getElementById('recBtn').click();
      })()`
    })

    let exportDone = false
    for (let i = 0; i < 250; i++) {
      await new Promise((r) => setTimeout(r, 100))
      const chk = await cdp('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const btn = document.getElementById('recBtn');
          return Boolean(btn && !btn.disabled && !btn.classList.contains('recording') && btn.textContent === '● REC 1080P' && window.__savedVideoComplete);
        })()`
      })
      if ((chk.result as { value?: boolean })?.value) {
        exportDone = true
        break
      }
    }
    assert.equal(exportDone, true, '1080p cinema export must finish and restore #recBtn cleanly')

    await cdp('Runtime.evaluate', { expression: `window.__cinExportFinished = true;` })
    await new Promise((r) => setTimeout(r, 250))

    const evalRes = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const btn = document.getElementById('recBtn');
        return {
          btnDisabled: Boolean(btn?.disabled),
          btnText: btn?.textContent || '',
          btnRecordingClass: Boolean(btn?.classList.contains('recording')),
          savedMime: window.__savedVideoMime || '',
          savedBase64Len: window.__savedVideoTotalBase64Len || 0,
          savedChunkCount: window.__savedVideoChunks.length,
          beforeClears: window.__meshClearsBefore,
          duringClears: window.__meshClearsDuring,
          afterClears: window.__meshClearsAfter,
          maxShadowBlur: window.__cinShadowBlurs.length ? Math.max(...window.__cinShadowBlurs) : 0,
          clipRects: window.__cinClipRects,
          rippleArcs: window.__cinRippleArcs,
          uniqueTexts: [...new Set(window.__cinFillTexts)]
        };
      })()`
    })

    const res = (evalRes.result as {
      value: {
        btnDisabled: boolean
        btnText: string
        btnRecordingClass: boolean
        savedMime: string
        savedBase64Len: number
        savedChunkCount: number
        beforeClears: number
        duringClears: number
        afterClears: number
        maxShadowBlur: number
        clipRects: Array<{ x: number; y: number; w: number; h: number }>
        rippleArcs: Array<{ x: number; y: number; r: number; clipX: number; clipRight: number }>
        uniqueTexts: string[]
      }
    }).value

    assert.equal(res.btnDisabled, false)
    assert.equal(res.btnText, '● REC 1080P')
    assert.equal(res.btnRecordingClass, false)
    assert.ok(res.savedMime.startsWith('video/'), `Expected video MIME, got ${res.savedMime}`)
    assert.ok(res.savedChunkCount >= 1, 'Expected at least 1 saved video chunk')
    assert.ok(res.savedBase64Len >= 1024, `Expected non-empty exported video payload, got ${res.savedBase64Len}`)

    assert.ok(res.beforeClears > 0, 'Live #meshCanvas must animate before recording')
    assert.equal(res.duringClears, 0, 'Live #meshCanvas drawFrame() must pause while recording')
    assert.ok(res.afterClears > 0, 'Live #meshCanvas animation must resume after recording')
    assert.equal(res.maxShadowBlur, 0, '1080p cinema renderer must never set shadowBlur > 0')

    // Gate 6: conduit & ripple clip span must cover Bot/Squad portOut on the left and Host/Worker portIn on the right
    const hasWideConduitClip = res.clipRects.some((rc) => rc.x <= 460 && (rc.x + rc.w) >= 1160 && rc.h >= 700)
    assert.equal(hasWideConduitClip, true, 'Conduit & ripple clip rect must span from leftBay portOut through rightBay portIn')
    assert.ok(res.rippleArcs.some((rp) => rp.x >= 1140 && rp.clipX <= 460 && rp.clipRight >= rp.x + rp.r), 'Arrival ripples must draw unclipped over worker/host portIn')

    const hasText = (substr: string) => res.uniqueTexts.some((t) => t.includes(substr))
    assert.equal(hasText('ALPHA SQUAD'), true, 'Must draw expanded Squad name')
    assert.equal(hasText('BETA SQUAD'), true, 'Must draw collapsed Squad name')
    assert.equal(hasText('2 BOTS'), true, 'Must draw expanded Squad bot count')
    assert.equal(res.uniqueTexts.includes('60%'), true, 'Must draw collapsed Squad avg progressPct')
    assert.equal(res.uniqueTexts.includes('72%'), true, 'Must draw Bot explicit progressPct')
    assert.equal(res.uniqueTexts.includes('85%'), true, 'Must draw Worker explicit progressPct')
    assert.equal(hasText('COMPLETED / IDLE'), true, 'Must draw folded COMPLETED / IDLE worker summary')
    assert.equal(hasText('STANDBY · 0W'), true, 'Must draw 0W compact standby footer')
    assert.equal(res.uniqueTexts.includes('RTX 4090') && res.uniqueTexts.includes('VRAM'), true, 'Must draw GPU 5-gauge row')
    assert.equal(res.uniqueTexts.includes('DEFCON ALERT'), true, 'Must draw Readiness HUD pill')
    assert.equal(res.uniqueTexts.includes('FIT SCREEN') && res.uniqueTexts.includes('ALL') && res.uniqueTexts.includes('STALLED'), true, 'Must draw Tactical Bar controls')
  } finally {
    await sess.close()
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.6.7: headless Chromium CDP verifies multi-modal UI zoom (buttons, Ctrl/Cmd+Wheel, trackpad pinch, bare/Ctrl/Meta keys, input guards) and #meshCanvas alignment at 0.8x & 1.3x', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const browserBin = await (async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser')
    for (const c of candidates) { try { await fs.access(c); return c } catch {} }
    return null
  })()
  if (!browserBin) {
    throw new Error('Headless Chromium/Chrome binary is required for v0.6.7 UI zoom CDP verification')
  }

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const now = Date.now()
  const zoomSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'HUB-CTRL',
    summary: { totalBots: 3, workingBots: 2, onlineHosts: 4, activeWorkers: 4, recentWorkers: 0, needsYouCount: 0 },
    hosts: [
      {
        id: 'local', label: 'HUB-CTRL', role: 'CONTROL PLANE', specs: '10C · 32GB · Linux',
        endpoint: 'ws://100.64.0.1:6768', online: true, offlineSince: null, isControlPlane: true,
        activeWorkers: 1, totalWorkspaces: 1,
        metrics: { cpuPct: 24, ramPct: 48, ramUsedGb: 15.4, ramTotalGb: 32, diskPct: 52, diskFreeGb: 240, load1: 1.4, cores: 10, osName: 'Linux', gpu: null }
      },
      {
        id: 'gpu-1', label: 'GPU-BOX', role: 'GPU COMPUTE NODE', specs: '32C · 128GB · Linux',
        endpoint: 'ws://100.64.0.10:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 1, totalWorkspaces: 1,
        metrics: {
          cpuPct: 44, ramPct: 62, ramUsedGb: 79.4, ramTotalGb: 128, diskPct: 41, diskFreeGb: 900, load1: 4.2, cores: 32, osName: 'Linux',
          gpu: { name: 'RTX 4090', utilPct: 78, tempC: 67, powerW: 315, vramUsedMiB: 16384, vramTotalMiB: 24576 }
        }
      },
      {
        id: 'node-beta', label: 'NODE-BETA', role: 'BUILD WORKER', specs: '16C · 64GB · Linux',
        endpoint: 'ws://100.64.0.11:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 1, totalWorkspaces: 1,
        metrics: { cpuPct: 36, ramPct: 51, ramUsedGb: 32.6, ramTotalGb: 64, diskPct: 44, diskFreeGb: 512, load1: 2.1, cores: 16, osName: 'Linux', gpu: null }
      },
      {
        id: 'node-gamma', label: 'NODE-GAMMA', role: 'QA RUNNER', specs: '16C · 64GB · Linux',
        endpoint: 'ws://100.64.0.12:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 1, totalWorkspaces: 1,
        metrics: { cpuPct: 29, ramPct: 45, ramUsedGb: 28.8, ramTotalGb: 64, diskPct: 38, diskFreeGb: 480, load1: 1.5, cores: 16, osName: 'Linux', gpu: null }
      }
    ],
    bots: [
      {
        id: 'b1', name: 'Orion Copilot', shortName: 'Orion', role: 'copilot', squad: 'command',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'antigravity', state: 'working', chatsCount: 3, workspaceId: 'ws-b1',
        workspacePath: '/bots/orion', activeDispatchCount: 1, activeSessionTitle: 'Coordinate v0.6.7 zoom',
        activeToolName: 'edit_file', lastActivityAt: now - 1000, needsYouCount: 0, needsYouSummary: null, progressPct: 64
      },
      {
        id: 'b2', name: 'Alpha Delivery', shortName: 'AlphaDel', role: 'delivery', squad: 'alpha',
        botHost: 'local', primaryHost: 'gpu-1', secondaryHost: null, targetHosts: ['local', 'gpu-1'],
        agent: 'codex', state: 'working', chatsCount: 5, workspaceId: 'ws-b2',
        workspacePath: '/bots/alpha', activeDispatchCount: 1, activeSessionTitle: 'Train vision encoder',
        activeToolName: 'run_command', lastActivityAt: now - 2000, needsYouCount: 0, needsYouSummary: null, progressPct: 52
      },
      {
        id: 'b3', name: 'Beta Scout', shortName: 'BetaScout', role: 'qa', squad: 'alpha',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'claude', state: 'idle', chatsCount: 1, workspaceId: 'ws-b3',
        workspacePath: '/bots/beta', activeDispatchCount: 0, activeSessionTitle: null,
        activeToolName: null, lastActivityAt: now - 8000, needsYouCount: 0, needsYouSummary: null
      }
    ],
    workers: [
      {
        id: 'w1', title: 'feat-v067-ui-zoom', branch: 'feat/v067', bot: 'Orion Copilot', host: 'local',
        agent: 'antigravity', state: 'working', sessionTitle: 'Implement multi-modal zoom',
        activeToolName: 'edit_file', workspaceId: 'ws-w1', workspacePath: '/ws/w1', lastActivityAt: now - 500,
        stalled: false, progressPct: 70
      },
      {
        id: 'w2', title: 'gpu-train-batch', branch: 'feat/gpu', bot: 'Alpha Delivery', host: 'gpu-1',
        agent: 'codex', state: 'working', sessionTitle: 'Running CUDA pipeline',
        activeToolName: 'run_command', workspaceId: 'ws-w2', workspacePath: '/ws/w2', lastActivityAt: now - 700,
        stalled: false, progressPct: 82
      },
      {
        id: 'w3', title: 'build-pipeline', branch: 'feat/build', bot: 'Alpha Delivery', host: 'node-beta',
        agent: 'codex', state: 'working', sessionTitle: 'Compile plugin assets',
        activeToolName: 'run_command', workspaceId: 'ws-w3', workspacePath: '/ws/w3', lastActivityAt: now - 900,
        stalled: false, progressPct: 55
      },
      {
        id: 'w4', title: 'qa-e2e-suite', branch: 'feat/qa', bot: 'Beta Scout', host: 'node-gamma',
        agent: 'claude', state: 'working', sessionTitle: 'Verify CDP regression suite',
        activeToolName: 'run_command', workspaceId: 'ws-w4', workspacePath: '/ws/w4', lastActivityAt: now - 1100,
        stalled: false, progressPct: 40
      }
    ],
    needsYou: [],
    events: [{ ts: now - 500, message: 'Orion Copilot dispatched feat-v067-ui-zoom on HUB-CTRL' }],
    opsFeed: [{ id: 'op1', ts: now - 500, severity: 'ok', message: 'GPU-BOX online · RTX 4090 ready', host: 'gpu-1' }],
    layout: {
      version: 1,
      sfxEnabled: false,
      squads: [
        { id: 'sq-alpha', name: 'ALPHA SQUAD', color: 'cyan', collapsed: false, botKeys: ['Alpha Delivery', 'Beta Scout'] }
      ],
      items: [
        { kind: 'bot', botKey: 'Orion Copilot' },
        { kind: 'squad', squadId: 'sq-alpha' }
      ]
    }
  }

  const srv = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0]
    if (p === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(zoomSnap))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  const srvPort = (srv.address() as { port: number }).port
  const uDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-v067-cdp-'))
  const sess = await openHeadlessCdpSession(browserBin, uDir).catch(async (err) => {
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = sess

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__pageErrors = [];
        window.__consoleErrors = [];
        window.addEventListener('error', (e) => window.__pageErrors.push(String(e.message || e.error || e)));
        const origErr = console.error;
        console.error = (...args) => { window.__consoleErrors.push(args.map(String).join(' ')); origErr.apply(console, args); };
        window.__hqListeners = {};
        window.orca = {
          plugin: {
            on(ev, fn) { window.__hqListeners[ev] = fn; },
            async request(name) {
              if (name === 'hq.getSnapshot') {
                const r = await fetch('/mock-snap');
                const j = await r.json();
                window.__lastMockSnap = j;
                return j;
              }
              return { ok: true };
            }
          }
        };
      `
    })
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `http://127.0.0.1:${srvPort}/` })

    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', { expression: `document.querySelectorAll('.host-pod').length`, returnByValue: true })
      if (Number((chk.result as { value?: number })?.value || 0) >= 2) break
      await new Promise((r) => setTimeout(r, 50))
    }
    await new Promise((r) => setTimeout(r, 150))

    // 1. Mouse buttons (#zoomInBtn, #zoomOutBtn, #zoomResetBtn) + .tac-right alignment
    const btnEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const readState = () => ({
          cssVar: getComputedStyle(document.documentElement).getPropertyValue('--hq-user-zoom').trim(),
          resetLabel: document.getElementById('zoomResetBtn')?.textContent?.trim(),
          resetOn: Boolean(document.getElementById('zoomResetBtn')?.classList.contains('on')),
          ls: window.localStorage.getItem('hqRadarUserZoom'),
          zoomedInCls: document.body.classList.contains('user-zoomed-in')
        });
        const baseCardH = document.querySelector('.bot-node')?.getBoundingClientRect().height || 0;
        const tacBtns = Array.from(document.querySelectorAll('.tac-right > *')).map((el) => el.getBoundingClientRect());
        const tacTops = tacBtns.map((r) => Math.round(r.top));
        const tacSingleRow = Math.max(...tacTops) - Math.min(...tacTops) <= 4;

        document.getElementById('zoomInBtn').click();
        const afterIn = readState();
        document.getElementById('zoomInBtn').click();
        const afterIn2 = readState();
        const cardH120 = document.querySelector('.bot-node')?.getBoundingClientRect().height || 0;
        document.getElementById('zoomOutBtn').click();
        const afterOut = readState();
        document.getElementById('zoomResetBtn').click();
        const afterReset = readState();
        return { baseCardH, cardH120, tacSingleRow, afterIn, afterIn2, afterOut, afterReset };
      })()`
    })
    const be = (btnEval.result as { value: any }).value
    assert.equal(be.tacSingleRow, true, '.tac-right controls must stay aligned on a single desktop row')
    assert.equal(be.afterIn.cssVar, '1.1')
    assert.equal(be.afterIn.resetLabel, '110%')
    assert.equal(be.afterIn.resetOn, true)
    assert.equal(be.afterIn.zoomedInCls, true)
    assert.equal(Number(be.afterIn.ls), 1.1)
    assert.equal(be.afterIn2.resetLabel, '120%')
    assert.ok(be.cardH120 > be.baseCardH * 1.15, `Zooming in to 120% must genuinely enlarge card height (${be.baseCardH} -> ${be.cardH120})`)
    assert.equal(be.afterOut.resetLabel, '110%')
    assert.equal(be.afterReset.cssVar, '1')
    assert.equal(be.afterReset.resetLabel, '100%')
    assert.equal(be.afterReset.resetOn, false)
    assert.equal(be.afterReset.zoomedInCls, false)
    assert.equal(Number(be.afterReset.ls), 1)

    // 2. WheelEvent (Ctrl+Wheel zoom in/out, trackpad pinch, unmodified wheel ignored)
    const wheelEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
        const afterUnmodified = document.getElementById('zoomResetBtn')?.textContent?.trim();

        window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -120, bubbles: true, cancelable: true }));
        const afterCtrlWheelIn = document.getElementById('zoomResetBtn')?.textContent?.trim();

        window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -10, bubbles: true, cancelable: true }));
        const afterPinchIn = document.getElementById('zoomResetBtn')?.textContent?.trim();

        window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: 120, bubbles: true, cancelable: true }));
        const afterCtrlWheelOut = document.getElementById('zoomResetBtn')?.textContent?.trim();

        window.applyUserZoom(1, false);
        return { afterUnmodified, afterCtrlWheelIn, afterPinchIn, afterCtrlWheelOut };
      })()`
    })
    const we = (wheelEval.result as { value: any }).value
    assert.equal(we.afterUnmodified, '100%', 'Unmodified wheel must NOT change userZoom')
    assert.equal(we.afterCtrlWheelIn, '110%', 'Ctrl+Wheel deltaY=-120 must zoom in to 110%')
    assert.equal(we.afterPinchIn, '114%', 'Smooth trackpad pinch (ctrlKey, deltaY=-10) must zoom in smoothly')
    assert.equal(we.afterCtrlWheelOut, '104%', 'Ctrl+Wheel deltaY=120 must zoom out by 10%')

    // 3. Keyboard bare (=, +, -, 0) + Ctrl/Meta (+, -, 0) + #hqSearchInput guard
    const keyEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '=', bubbles: true, cancelable: true }));
        const bareEq = document.getElementById('zoomResetBtn')?.textContent?.trim();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '+', shiftKey: true, bubbles: true, cancelable: true }));
        const barePlus = document.getElementById('zoomResetBtn')?.textContent?.trim();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true, cancelable: true }));
        const bareMinus = document.getElementById('zoomResetBtn')?.textContent?.trim();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true, cancelable: true }));
        const bareZero = document.getElementById('zoomResetBtn')?.textContent?.trim();

        document.dispatchEvent(new KeyboardEvent('keydown', { key: '=', ctrlKey: true, bubbles: true, cancelable: true }));
        const ctrlEq = document.getElementById('zoomResetBtn')?.textContent?.trim();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '-', metaKey: true, bubbles: true, cancelable: true }));
        const metaMinus = document.getElementById('zoomResetBtn')?.textContent?.trim();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '=', metaKey: true, bubbles: true, cancelable: true }));
        const metaEq = document.getElementById('zoomResetBtn')?.textContent?.trim();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '0', ctrlKey: true, bubbles: true, cancelable: true }));
        const ctrlZero = document.getElementById('zoomResetBtn')?.textContent?.trim();

        const searchEl = document.getElementById('hqSearchInput');
        searchEl.focus();
        searchEl.dispatchEvent(new KeyboardEvent('keydown', { key: '=', bubbles: true, cancelable: true }));
        searchEl.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true, cancelable: true }));
        searchEl.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true, cancelable: true }));
        searchEl.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true, cancelable: true }));
        const afterInputKeys = document.getElementById('zoomResetBtn')?.textContent?.trim();
        searchEl.blur();

        return { bareEq, barePlus, bareMinus, bareZero, ctrlEq, metaMinus, metaEq, ctrlZero, afterInputKeys };
      })()`
    })
    const ke = (keyEval.result as { value: any }).value
    assert.equal(ke.bareEq, '110%')
    assert.equal(ke.barePlus, '120%')
    assert.equal(ke.bareMinus, '110%')
    assert.equal(ke.bareZero, '100%')
    assert.equal(ke.ctrlEq, '110%')
    assert.equal(ke.metaMinus, '100%')
    assert.equal(ke.metaEq, '110%')
    assert.equal(ke.ctrlZero, '100%')
    assert.equal(ke.afterInputKeys, '100%', 'Typing +, =, -, 0 inside #hqSearchInput must NOT trigger bare zoom')

    // 4. Verify reload persistence (Page.reload restores localStorage['hqRadarUserZoom'])
    await cdp('Runtime.evaluate', { returnByValue: true, expression: `window.applyUserZoom(1.2, false)` })
    await cdp('Page.reload', { ignoreCache: false })
    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', { expression: `document.querySelectorAll('.host-pod').length`, returnByValue: true })
      if (Number((chk.result as { value?: number })?.value || 0) >= 4) break
      await new Promise((r) => setTimeout(r, 50))
    }
    await new Promise((r) => setTimeout(r, 120))
    const reloadEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => ({
        cssVar: getComputedStyle(document.documentElement).getPropertyValue('--hq-user-zoom').trim(),
        resetLabel: document.getElementById('zoomResetBtn')?.textContent?.trim(),
        resetOn: Boolean(document.getElementById('zoomResetBtn')?.classList.contains('on')),
        zoomedInCls: document.body.classList.contains('user-zoomed-in'),
        ls: window.localStorage.getItem('hqRadarUserZoom')
      }))()`
    })
    const re = (reloadEval.result as { value: any }).value
    assert.equal(re.cssVar, '1.2', 'Page.reload must restore --hq-user-zoom from localStorage')
    assert.equal(re.resetLabel, '120%', 'Page.reload must restore #zoomResetBtn label')
    assert.equal(re.resetOn, true, 'Page.reload must restore #zoomResetBtn highlight')
    assert.equal(re.zoomedInCls, true, 'Page.reload must restore user-zoomed-in body class')
    assert.equal(Number(re.ls), 1.2)
    await cdp('Runtime.evaluate', { returnByValue: true, expression: `window.applyUserZoom(1, false)` })

    // 5. Verify #meshCanvas alignment & layout metrics at userZoom = 0.8 and 1.3 in FIT SCREEN & SCROLL 1:1
    const baseFitEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        if (!document.body.classList.contains('density-compact')) document.getElementById('densityToggleBtn').click();
        window.applyUserZoom(1, false);
        const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        return { brainScale: m?.brainScale ?? 1, computeScale: m?.computeScale ?? 1 };
      })()`
    })
    const baseFit = (baseFitEval.result as { value: { brainScale: number; computeScale: number } }).value
    const inspectZoomAlignmentExpr = (zoomVal: number, compact: boolean) => `(() => {
      const isCompact = document.body.classList.contains('density-compact');
      if (isCompact !== ${compact}) {
        document.getElementById('densityToggleBtn').click();
      }
      window.applyUserZoom(${zoomVal}, false);
      const z = ${zoomVal};
      const stage = document.getElementById('deckStage');
      const canvas = document.getElementById('meshCanvas');
      const hud = document.querySelector('.hud');
      const cr = canvas.getBoundingClientRect();
      const hr = hud.getBoundingClientRect();
      const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
      const botPort = document.querySelector('.bot-node[data-bot-name="Orion Copilot"] .port-out');
      const hostPort = document.querySelector('.host-pod[data-host-pod="local"] .host-port-in');
      const workerPort = document.querySelector('.worker-slot[data-worker-id="w1"] .w-port-in');
      const bpr = botPort ? botPort.getBoundingClientRect() : null;
      const hpr = hostPort ? hostPort.getBoundingClientRect() : null;
      const wpr = workerPort ? workerPort.getBoundingClientRect() : null;
      const expectedBotPort = bpr ? { x: (bpr.left - cr.left + bpr.width / 2) / z, y: (bpr.top - cr.top + bpr.height / 2) / z } : null;
      const expectedHostPort = hpr ? { x: (hpr.left - cr.left + hpr.width / 2) / z, y: (hpr.top - cr.top + hpr.height / 2) / z } : null;
      const expectedWorkerPort = wpr ? { x: (wpr.left - cr.left + wpr.width / 2) / z, y: (wpr.top - cr.top + wpr.height / 2) / z } : null;
      const botConduit = m?.conduits?.find((c) => c.uid === 'bot::Orion Copilot::local') || null;
      const wkConduit = m?.conduits?.find((c) => c.uid === 'wk::w1') || null;
      return {
        z,
        compact: document.body.classList.contains('density-compact'),
        userZoomedIn: document.body.classList.contains('user-zoomed-in'),
        hudRectHeight: hr.height,
        localW: stage.clientWidth,
        localH: stage.clientHeight,
        canvasW: canvas.width,
        canvasH: canvas.height,
        brainScale: m?.brainScale ?? null,
        computeScale: m?.computeScale ?? null,
        conduitCount: m?.conduitCount ?? 0,
        expectedBotPort,
        expectedHostPort,
        expectedWorkerPort,
        botConduitSrc: botConduit?.src ?? null,
        botConduitDst: botConduit?.dst ?? null,
        wkConduitSrc: wkConduit?.src ?? null,
        wkConduitDst: wkConduit?.dst ?? null,
        docSH: document.documentElement.scrollHeight,
        cardH: document.querySelector('.bot-node')?.getBoundingClientRect().height || 0,
        pageErrors: window.__pageErrors || [],
        consoleErrors: window.__consoleErrors || []
      };
    })()`

    for (const [z, compact] of [[0.8, true], [1.3, true], [0.8, false], [1.3, false]] as Array<[number, boolean]>) {
      await cdp('Runtime.evaluate', { returnByValue: true, expression: inspectZoomAlignmentExpr(z, compact) })
      await new Promise((r) => setTimeout(r, 60))
      const resEval = await cdp('Runtime.evaluate', { returnByValue: true, expression: inspectZoomAlignmentExpr(z, compact) })
      const m = (resEval.result as { value: any }).value
      assert.equal(m.compact, compact)
      assert.equal(m.userZoomedIn, z > 1.001)
      assert.ok(m.conduitCount > 0, `zoom=${z} compact=${compact} must have conduits > 0`)
      assert.ok(m.canvasW >= Math.floor(m.localW * z), `canvasW=${m.canvasW} must stay crisp (>= ${m.localW * z}) at zoom=${z}`)
      assert.ok(m.canvasH >= Math.floor(m.localH * z), `canvasH=${m.canvasH} must stay crisp (>= ${m.localH * z}) at zoom=${z}`)
      assert.ok(m.botConduitSrc && m.expectedBotPort, 'Bot conduit and expected port must exist')
      assert.ok(m.botConduitDst && m.expectedHostPort, 'Host conduit and expected port must exist')
      assert.ok(m.wkConduitDst && m.expectedWorkerPort, 'Worker conduit and expected port must exist')
      assert.ok(m.botConduitSrc.x > 10 && m.botConduitDst.x > m.botConduitSrc.x, 'Zero (0,0) collapse allowed')
      assert.ok(Math.abs(m.botConduitSrc.x - m.expectedBotPort.x) <= 2.0, `bot src.x drift at zoom=${z} compact=${compact}: ${m.botConduitSrc.x} vs ${m.expectedBotPort.x}`)
      assert.ok(Math.abs(m.botConduitSrc.y - m.expectedBotPort.y) <= 2.0, `bot src.y drift at zoom=${z} compact=${compact}: ${m.botConduitSrc.y} vs ${m.expectedBotPort.y}`)
      assert.ok(Math.abs(m.botConduitDst.x - m.expectedHostPort.x) <= 2.0, `host dst.x drift at zoom=${z} compact=${compact}: ${m.botConduitDst.x} vs ${m.expectedHostPort.x}`)
      assert.ok(Math.abs(m.botConduitDst.y - m.expectedHostPort.y) <= 2.0, `host dst.y drift at zoom=${z} compact=${compact}: ${m.botConduitDst.y} vs ${m.expectedHostPort.y}`)
      assert.ok(Math.abs(m.wkConduitDst.x - m.expectedWorkerPort.x) <= 2.0, `worker dst.x drift at zoom=${z} compact=${compact}: ${m.wkConduitDst.x} vs ${m.expectedWorkerPort.x}`)
      assert.ok(Math.abs(m.wkConduitDst.y - m.expectedWorkerPort.y) <= 2.0, `worker dst.y drift at zoom=${z} compact=${compact}: ${m.wkConduitDst.y} vs ${m.expectedWorkerPort.y}`)
      if (compact && z === 0.8) {
        assert.ok(m.hudRectHeight >= 1068, `FIT SCREEN at 0.8x must fill 100% viewport height (got ${m.hudRectHeight})`)
      }
      if (z === 1.3) {
        if (compact) {
          assert.ok(m.brainScale >= baseFit.brainScale - 0.01, `FIT SCREEN at 1.3x must NOT shrink brainScale (${m.brainScale} < ${baseFit.brainScale})`);
          assert.ok(m.computeScale >= baseFit.computeScale - 0.01, `FIT SCREEN at 1.3x must NOT shrink computeScale (${m.computeScale} < ${baseFit.computeScale})`);
        } else {
          assert.equal(m.brainScale, 1, 'SCROLL 1:1 at 1.3x must keep brainScale = 1');
          assert.equal(m.computeScale, 1, 'SCROLL 1:1 at 1.3x must keep computeScale = 1');
        }
        assert.ok(m.docSH > 1080, `1.3x zoom must unlock vertical scroll (scrollHeight=${m.docSH})`);
      }
      assert.deepEqual(m.pageErrors, [], `Zero pageErrors expected at zoom=${z} compact=${compact}`)
      assert.deepEqual(m.consoleErrors, [], `Zero consoleErrors expected at zoom=${z} compact=${compact}`)
    }

    // 6. Verify horizontal viewport scrolling (window.scrollX > 0) at 1.5x and sticky .mesh-lane at 1.3x SCROLL 1:1 after scrollTo(..., 600)
    await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        if (document.body.classList.contains('density-compact')) {
          document.getElementById('densityToggleBtn').click();
        }
        window.applyUserZoom(1.5, false);
        window.scrollTo(400, 0);
      })()`
    })
    await new Promise((r) => setTimeout(r, 80))
    const horizEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => ({
        scrollX: window.scrollX,
        docSW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        bodyOverflow: getComputedStyle(document.body).overflow,
        htmlOverflow: getComputedStyle(document.documentElement).overflow
      }))()`
    })
    const he = (horizEval.result as { value: any }).value
    assert.equal(he.bodyOverflow, 'visible', 'body.user-zoomed-in must use overflow: visible so html is sole scroll container')
    assert.equal(he.htmlOverflow, 'auto', 'html.user-zoomed-in must use overflow: auto')
    assert.ok(he.docSW > he.innerW, `1.5x zoom must expand scrollWidth (${he.docSW} > ${he.innerW})`)
    assert.ok(he.scrollX > 0, `1.5x zoom must allow horizontal window.scrollX > 0 (got ${he.scrollX})`)

    await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        window.applyUserZoom(1.3, false);
        window.scrollTo(0, 600);
      })()`
    })
    await new Promise((r) => setTimeout(r, 100))
    const stickyEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const lr = document.querySelector('.mesh-lane')?.getBoundingClientRect() || null;
        const cr = document.getElementById('meshCanvas')?.getBoundingClientRect() || null;
        const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        const radarViewportY = (cr && m) ? (cr.top + m.cy * 1.3) : null;
        return {
          scrollY: window.scrollY,
          docSH: document.documentElement.scrollHeight,
          laneTop: lr ? lr.top : null,
          laneBottom: lr ? lr.bottom : null,
          radarViewportY,
          conduitCount: m ? m.conduitCount : 0
        };
      })()`
    })
    const se = (stickyEval.result as { value: any }).value
    assert.ok(se.scrollY >= 400, `1.3x SCROLL 1:1 must scroll down cleanly (scrollY=${se.scrollY}, docSH=${se.docSH})`)
    assert.ok(se.laneTop !== null && se.laneTop >= 0 && se.laneTop <= 40, `Sticky .mesh-lane must stay pinned near top after scrolling (laneTop=${se.laneTop})`)
    assert.ok(se.radarViewportY !== null && se.radarViewportY >= 120 && se.radarViewportY <= 960, `Sticky radar must stay centered in viewport (radarViewportY=${se.radarViewportY})`)
    assert.ok(se.conduitCount > 0, 'Scrolled sticky 1.3x SCROLL 1:1 must retain active conduits')
    await cdp('Runtime.evaluate', { returnByValue: true, expression: `window.scrollTo(0, 0); if (!document.body.classList.contains('density-compact')) document.getElementById('densityToggleBtn').click();` })

    // 7. Verify .tac-right alignment at 960px (single row) and 760px (clean wrap, no overflow)
    await cdp('Runtime.evaluate', { returnByValue: true, expression: `window.applyUserZoom(1, false)` })
    await cdp('Emulation.setDeviceMetricsOverride', { width: 960, height: 800, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 80))
    const tac960 = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const rects = Array.from(document.querySelectorAll('.tac-right > *')).map((el) => el.getBoundingClientRect());
        const tops = rects.map((r) => Math.round(r.top));
        return {
          singleRow: Math.max(...tops) - Math.min(...tops) <= 4,
          rightEdge: Math.max(...rects.map((r) => r.right)),
          innerW: window.innerWidth
        };
      })()`
    })).result as { value: { singleRow: boolean; rightEdge: number; innerW: number } }).value
    assert.equal(tac960.singleRow, true, '960px desktop .tac-right with .zoom-ctrl must stay on a single row')
    assert.ok(tac960.rightEdge <= tac960.innerW + 1, `960px .tac-right must not clip right edge (${tac960.rightEdge} > ${tac960.innerW})`)

    await cdp('Emulation.setDeviceMetricsOverride', { width: 760, height: 800, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 80))
    const tac760 = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const rects = Array.from(document.querySelectorAll('.tac-right > *')).map((el) => el.getBoundingClientRect());
        return {
          rightEdge: Math.max(...rects.map((r) => r.right)),
          innerW: window.innerWidth,
          scrollW: document.documentElement.scrollWidth
        };
      })()`
    })).result as { value: { rightEdge: number; innerW: number; scrollW: number } }).value
    assert.ok(tac760.rightEdge <= tac760.innerW + 1, `760px narrow .tac-right must wrap cleanly inside viewport (${tac760.rightEdge} > ${tac760.innerW})`)
    assert.ok(tac760.scrollW <= tac760.innerW + 1, `760px must have zero horizontal overflow (${tac760.scrollW} > ${tac760.innerW})`)
  } finally {
    await sess.close()
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.6.8: Gundam x EVA MAGI Command OS HUD, [H] toggle + guards, triad telemetry, Pattern Amber alerts, [F] AUTO adaptive screen resolution & 0-occlusion FIT SCREEN', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const browserBin = await (async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser')
    for (const c of candidates) { try { await fs.access(c); return c } catch {} }
    return null
  })()
  if (!browserBin) {
    throw new Error('Headless Chromium/Chrome binary is required for v0.6.8 MAGI OS CDP verification')
  }

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  assert.ok(/exportCinemaVideo[\s\S]*drawMagiTriadHud/.test(panelHtml), 'exportCinemaVideo must call drawMagiTriadHud')
  assert.ok(/exportCinemaVideo[\s\S]*drawMechaRadarOverlay/.test(panelHtml), 'exportCinemaVideo must call drawMechaRadarOverlay')
  assert.ok(/exportCinemaVideo[\s\S]*drawTargetLockReticles/.test(panelHtml), 'exportCinemaVideo must call drawTargetLockReticles')
  assert.ok(/exportCinemaVideo[\s\S]*drawEvaSynchroOscilloscope/.test(panelHtml), 'exportCinemaVideo must call drawEvaSynchroOscilloscope')

  const now = Date.now()
  const magiSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'HUB-CTRL',
    summary: { totalBots: 3, workingBots: 2, onlineHosts: 4, activeWorkers: 4, recentWorkers: 0, needsYouCount: 1 },
    hosts: [
      {
        id: 'local', label: 'HUB-CTRL', role: 'CONTROL PLANE', specs: '10C · 32GB · Linux',
        endpoint: 'ws://100.64.0.1:6768', online: true, offlineSince: null, isControlPlane: true,
        activeWorkers: 1, totalWorkspaces: 1,
        metrics: { cpuPct: 24, ramPct: 48, ramUsedGb: 15.4, ramTotalGb: 32, diskPct: 52, diskFreeGb: 240, load1: 1.4, cores: 10, osName: 'Linux', gpu: null }
      },
      {
        id: 'gpu-1', label: 'GPU-BOX', role: 'GPU COMPUTE NODE', specs: '32C · 128GB · Linux',
        endpoint: 'ws://100.64.0.10:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 1, totalWorkspaces: 1,
        metrics: {
          cpuPct: 44, ramPct: 62, ramUsedGb: 79.4, ramTotalGb: 128, diskPct: 41, diskFreeGb: 900, load1: 4.2, cores: 32, osName: 'Linux',
          gpu: { name: 'RTX 4090', utilPct: 78, tempC: 67, powerW: 315, vramUsedMiB: 16384, vramTotalMiB: 24576 }
        }
      },
      {
        id: 'node-beta', label: 'NODE-BETA', role: 'BUILD WORKER', specs: '16C · 64GB · Linux',
        endpoint: 'ws://100.64.0.11:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 1, totalWorkspaces: 1,
        metrics: { cpuPct: 36, ramPct: 51, ramUsedGb: 32.6, ramTotalGb: 64, diskPct: 44, diskFreeGb: 512, load1: 2.1, cores: 16, osName: 'Linux', gpu: null }
      },
      {
        id: 'node-gamma', label: 'NODE-GAMMA', role: 'QA RUNNER', specs: '16C · 64GB · Linux',
        endpoint: 'ws://100.64.0.12:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 1, totalWorkspaces: 1,
        metrics: { cpuPct: 29, ramPct: 45, ramUsedGb: 28.8, ramTotalGb: 64, diskPct: 38, diskFreeGb: 480, load1: 1.5, cores: 16, osName: 'Linux', gpu: null }
      }
    ],
    bots: [
      {
        id: 'b1', name: 'Orion Copilot', shortName: 'Orion', role: 'copilot', squad: 'command',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'antigravity', state: 'working', chatsCount: 3, workspaceId: 'ws-b1',
        workspacePath: '/bots/orion', activeDispatchCount: 1, activeSessionTitle: 'Approve v0.6.8 MAGI OS release',
        activeToolName: 'edit_file', lastActivityAt: now - 1000, needsYouCount: 1, needsYouSummary: 'Approve v0.6.8 MAGI OS deploy?', progressPct: 68
      },
      {
        id: 'b2', name: 'Alpha Delivery', shortName: 'AlphaDel', role: 'delivery', squad: 'alpha',
        botHost: 'local', primaryHost: 'gpu-1', secondaryHost: null, targetHosts: ['local', 'gpu-1'],
        agent: 'codex', state: 'working', chatsCount: 5, workspaceId: 'ws-b2',
        workspacePath: '/bots/alpha', activeDispatchCount: 1, activeSessionTitle: 'Train vision encoder',
        activeToolName: 'run_command', lastActivityAt: now - 2000, needsYouCount: 0, needsYouSummary: null, progressPct: 54
      },
      {
        id: 'b3', name: 'Beta Scout', shortName: 'BetaScout', role: 'qa', squad: 'alpha',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'claude', state: 'idle', chatsCount: 1, workspaceId: 'ws-b3',
        workspacePath: '/bots/beta', activeDispatchCount: 0, activeSessionTitle: null,
        activeToolName: null, lastActivityAt: now - 8000, needsYouCount: 0, needsYouSummary: null
      }
    ],
    workers: [
      {
        id: 'w1', title: 'feat-v068-magi-os', branch: 'feat/v068', bot: 'Orion Copilot', host: 'local',
        agent: 'antigravity', state: 'working', sessionTitle: 'Render MAGI consensus triad',
        activeToolName: 'edit_file', workspaceId: 'ws-w1', workspacePath: '/ws/w1', lastActivityAt: now - 500,
        stalled: false, progressPct: 75
      },
      {
        id: 'w2', title: 'gpu-train-batch', branch: 'feat/gpu', bot: 'Alpha Delivery', host: 'gpu-1',
        agent: 'codex', state: 'working', sessionTitle: 'Running CUDA pipeline',
        activeToolName: 'run_command', workspaceId: 'ws-w2', workspacePath: '/ws/w2', lastActivityAt: now - 700,
        stalled: false, progressPct: 82
      },
      {
        id: 'w3', title: 'build-pipeline', branch: 'feat/build', bot: 'Alpha Delivery', host: 'node-beta',
        agent: 'codex', state: 'working', sessionTitle: 'Compile plugin assets',
        activeToolName: 'run_command', workspaceId: 'ws-w3', workspacePath: '/ws/w3', lastActivityAt: now - 900,
        stalled: false, progressPct: 55
      },
      {
        id: 'w4', title: 'qa-e2e-suite', branch: 'feat/qa', bot: 'Beta Scout', host: 'node-gamma',
        agent: 'claude', state: 'working', sessionTitle: 'Verify CDP regression suite',
        activeToolName: 'run_command', workspaceId: 'ws-w4', workspacePath: '/ws/w4', lastActivityAt: now - 1100,
        stalled: false, progressPct: 40
      }
    ],
    needsYou: [
      {
        uid: 'ny-1', number: 68, kind: 'item', bot: 'Orion Copilot', botId: 'b1', host: 'local',
        workspaceId: 'ws-b1', workspacePath: '/bots/orion', title: 'v0.6.8 MAGI Gate',
        question: 'Approve v0.6.8 MAGI OS deploy?', updatedAt: now - 1000
      }
    ],
    events: [{ ts: now - 500, message: 'Orion Copilot activated MAGI-03 Command OS on HUB-CTRL' }],
    opsFeed: [{ id: 'op1', ts: now - 500, severity: 'warn', message: 'PATTERN AMBER · 1 NEED ME awaiting Orion Copilot', host: 'local' }],
    layout: {
      version: 1,
      sfxEnabled: false,
      squads: [
        { id: 'sq-alpha', name: 'ALPHA SQUAD', color: 'cyan', collapsed: false, botKeys: ['Alpha Delivery', 'Beta Scout'] }
      ],
      items: [
        { kind: 'bot', botKey: 'Orion Copilot' },
        { kind: 'squad', squadId: 'sq-alpha' }
      ]
    }
  }

  const srv = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0]
    if (p === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(magiSnap))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  const srvPort = (srv.address() as { port: number }).port
  const uDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-v068-cdp-'))
  const sess = await openHeadlessCdpSession(browserBin, uDir).catch(async (err) => {
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = sess

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__pageErrors = [];
        window.__consoleErrors = [];
        window.addEventListener('error', (e) => window.__pageErrors.push(String(e.message || e.error || e)));
        const origErr = console.error;
        console.error = (...args) => { window.__consoleErrors.push(args.map(String).join(' ')); origErr.apply(console, args); };
        window.__hqListeners = {};
        window.orca = {
          plugin: {
            on(ev, fn) { window.__hqListeners[ev] = fn; },
            async request(name) {
              if (name === 'hq.getSnapshot') {
                const r = await fetch('/mock-snap');
                const j = await r.json();
                window.__lastMockSnap = j;
                return j;
              }
              return { ok: true };
            }
          }
        };
      `
    })
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `http://127.0.0.1:${srvPort}/` })

    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', { expression: `document.querySelectorAll('.host-pod').length`, returnByValue: true })
      if (Number((chk.result as { value?: number })?.value || 0) >= 4) break
      await new Promise((r) => setTimeout(r, 50))
    }
    await new Promise((r) => setTimeout(r, 180))

    // 1. Default MAGI ON state, Pattern Amber classes, NERV chevron CSS, magiTriad telemetry, and 1920x1080 FIT SCREEN zero-occlusion
    const magiInitEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        const btn = document.getElementById('hudOsToggleBtn');
        const autoBtn = document.getElementById('zoomAutoBtn');
        const nyBar = document.getElementById('needsYouBar');
        const topbar = document.querySelector('.topbar');
        const nyBeforeBg = nyBar ? getComputedStyle(nyBar, '::before').backgroundImage : '';
        const topAfterBg = topbar ? getComputedStyle(topbar, '::after').backgroundImage : '';
        const hosts = Array.from(document.querySelectorAll('.host-pod')).map((el) => el.getBoundingClientRect());
        const workers = Array.from(document.querySelectorAll('.worker-slot')).map((el) => el.getBoundingClientRect());
        const host1Col = hosts.every((r, idx) => idx === 0 || r.top >= hosts[idx - 1].bottom - 1);
        const workers1Col = workers.every((r, idx) => idx === 0 || r.top >= workers[idx - 1].bottom - 1);
        const canvas = document.getElementById('meshCanvas');
        const cr = canvas.getBoundingClientRect();
        const botPort = document.querySelector('.bot-node[data-bot-name="Orion Copilot"] .port-out');
        const hostPort = document.querySelector('.host-pod[data-host-pod="local"] .host-port-in');
        const workerPort = document.querySelector('.worker-slot[data-worker-id="w1"] .w-port-in');
        const bpr = botPort ? botPort.getBoundingClientRect() : null;
        const hpr = hostPort ? hostPort.getBoundingClientRect() : null;
        const wpr = workerPort ? workerPort.getBoundingClientRect() : null;
        const botC = m?.conduits?.find((c) => c.uid === 'bot::Orion Copilot::local') || null;
        const wkC = m?.conduits?.find((c) => c.uid === 'wk::w1') || null;
        const portDriftX = (bpr && botC) ? Math.abs(botC.src.x - (bpr.left - cr.left + bpr.width / 2)) : 999;
        const portDriftY = (bpr && botC) ? Math.abs(botC.src.y - (bpr.top - cr.top + bpr.height / 2)) : 999;
        const hostDriftX = (hpr && botC) ? Math.abs(botC.dst.x - (hpr.left - cr.left + hpr.width / 2)) : 999;
        const hostDriftY = (hpr && botC) ? Math.abs(botC.dst.y - (hpr.top - cr.top + hpr.height / 2)) : 999;
        const wkDriftY = (wpr && wkC) ? Math.abs(wkC.dst.y - (wpr.top - cr.top + wpr.height / 2)) : 999;
        const maxDstYDrift = Math.max(hostDriftY, wkDriftY);
        return {
          btnText: btn?.textContent?.trim(),
          hudOsOn: document.body.classList.contains('hud-os-on'),
          patternAmber: document.body.classList.contains('hq-pattern-amber'),
          nyBeforeBg,
          topAfterBg,
          fitResActive: m?.fitResActive,
          userZoom: m?.userZoom,
          hudOsEnabled: m?.hudOsEnabled,
          magiTriad: m?.magiTriad,
          brainScrollable: m?.brainScrollable,
          computeScrollable: m?.computeScrollable,
          docSH: document.documentElement.scrollHeight,
          innerH: window.innerHeight,
          host1Col,
          workers1Col,
          conduitCount: m?.conduitCount ?? 0,
          clampedCount: m?.clampedCount ?? 0,
          portDriftX,
          portDriftY,
          hostDriftX,
          maxDstYDrift,
          autoBtnPresent: Boolean(autoBtn)
        };
      })()`
    })
    const mi = (magiInitEval.result as { value: any }).value
    assert.equal(mi.btnText, 'MAGI ON')
    assert.equal(mi.hudOsOn, true)
    assert.equal(mi.hudOsEnabled, true)
    assert.equal(mi.fitResActive, false)
    assert.equal(mi.userZoom, 1)
    assert.equal(mi.autoBtnPresent, true)
    assert.equal(mi.patternAmber, true)
    assert.ok(mi.nyBeforeBg.includes('repeating-linear-gradient'), `Expected NERV hazard chevron on .needs-you-bar::before, got ${mi.nyBeforeBg}`)
    assert.ok(mi.topAfterBg.includes('repeating-linear-gradient'), `Expected NERV hazard chevron on .topbar::after, got ${mi.topAfterBg}`)
    assert.equal(mi.magiTriad?.melchior, 'OK')
    assert.equal(mi.magiTriad?.balthasar, 'EXEC')
    assert.equal(mi.magiTriad?.casper, 'HOLD')
    assert.equal(mi.magiTriad?.alertLevel, 'PATTERN_AMBER')
    assert.ok(mi.magiTriad?.syncRatio > 38 && mi.magiTriad?.syncRatio <= 99.8, `Expected valid syncRatio, got ${mi.magiTriad?.syncRatio}`)
    assert.equal(mi.brainScrollable, false)
    assert.equal(mi.computeScrollable, false)
    assert.ok(mi.docSH <= mi.innerH + 1)
    assert.equal(mi.host1Col, true)
    assert.equal(mi.workers1Col, true)
    assert.ok(mi.conduitCount > 0)
    assert.equal(mi.clampedCount, 0)
    assert.ok(mi.portDriftX <= 1.5, `Bot port drift ${mi.portDriftX} > 1.5px`)
    assert.ok(mi.portDriftY <= 2.0, `Bot port Y drift ${mi.portDriftY} > 2.0px`)
    assert.ok(mi.hostDriftX <= 1.5, `Host port drift ${mi.hostDriftX} > 1.5px`)
    assert.ok(mi.maxDstYDrift <= 2.0, `Max dst Y drift ${mi.maxDstYDrift} > 2.0px`)

    // 2. Toggle [H] hotkey -> MAGI OFF -> verify real #meshCanvas pixel diff > 0 -> toggle [H] back to MAGI ON
    const toggleEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const canvas = document.getElementById('meshCanvas');
        const c2d = canvas.getContext('2d');
        const m = window.__hqLayoutMetrics();
        const rx = Math.max(0, Math.floor((m.cx - 80) * (canvas.width / document.getElementById('deckStage').clientWidth)));
        const ry = Math.max(0, Math.floor((m.cy - 180) * (canvas.height / document.getElementById('deckStage').clientHeight)));
        const rw = Math.min(180, canvas.width - rx);
        const rh = Math.min(360, canvas.height - ry);
        const pxOn = c2d.getImageData(rx, ry, rw, rh).data;

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true }));
        const offState = {
          btnText: document.getElementById('hudOsToggleBtn')?.textContent?.trim(),
          hudOsOff: document.body.classList.contains('hud-os-off'),
          hudOsEnabled: window.__hqLayoutMetrics()?.hudOsEnabled,
          ls: window.localStorage.getItem('hqRadarHudOs')
        };
        const pxOff = c2d.getImageData(rx, ry, rw, rh).data;
        let diffPixels = 0;
        for (let i = 0; i < pxOn.length; i += 4) {
          if (Math.abs(pxOn[i] - pxOff[i]) + Math.abs(pxOn[i+1] - pxOff[i+1]) + Math.abs(pxOn[i+2] - pxOff[i+2]) > 8) {
            diffPixels++;
          }
        }

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true }));
        const onAgain = {
          btnText: document.getElementById('hudOsToggleBtn')?.textContent?.trim(),
          hudOsOn: document.body.classList.contains('hud-os-on'),
          hudOsEnabled: window.__hqLayoutMetrics()?.hudOsEnabled,
          ls: window.localStorage.getItem('hqRadarHudOs')
        };
        return { offState, diffPixels, onAgain };
      })()`
    })
    const te = (toggleEval.result as { value: any }).value
    assert.equal(te.offState.btnText, 'MAGI OFF')
    assert.equal(te.offState.hudOsOff, true)
    assert.equal(te.offState.hudOsEnabled, false)
    assert.equal(te.offState.ls, '0')
    assert.ok(te.diffPixels > 0, `Toggling MAGI ON -> MAGI OFF must visibly change #meshCanvas pixels (diff=${te.diffPixels})`)
    assert.equal(te.onAgain.btnText, 'MAGI ON')
    assert.equal(te.onAgain.hudOsOn, true)
    assert.equal(te.onAgain.hudOsEnabled, true)
    assert.equal(te.onAgain.ls, '1')

    // 3. Hotkey guards for [H] and [F]: Ctrl+H, Ctrl+F, #hqSearchInput, and open Squad modal must NOT trigger toggles
    const guardEval = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', ctrlKey: true, bubbles: true, cancelable: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
        const afterCtrl = { hud: window.__hqLayoutMetrics().hudOsEnabled, fit: window.__hqLayoutMetrics().fitResActive };

        const searchEl = document.getElementById('hqSearchInput');
        searchEl.focus();
        searchEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true }));
        searchEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
        searchEl.blur();
        const afterInput = { hud: window.__hqLayoutMetrics().hudOsEnabled, fit: window.__hqLayoutMetrics().fitResActive };

        document.getElementById('railNewSquadBtn')?.click();
        const modalOpen = document.getElementById('sqModalOverlay')?.classList.contains('open');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
        const afterModal = { hud: window.__hqLayoutMetrics().hudOsEnabled, fit: window.__hqLayoutMetrics().fitResActive };
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        return { afterCtrl, afterInput, modalOpen, afterModal };
      })()`
    })
    const ge = (guardEval.result as { value: any }).value
    assert.equal(ge.afterCtrl.hud, true)
    assert.equal(ge.afterCtrl.fit, false)
    assert.equal(ge.afterInput.hud, true)
    assert.equal(ge.afterInput.fit, false)
    assert.equal(ge.modalOpen, true)
    assert.equal(ge.afterModal.hud, true)
    assert.equal(ge.afterModal.fit, false)

    // 4. Multi-resolution One-Click AUTO / [F] verification: 3840x2160 (4K), 2560x1440 (2K), 1440x900, 1280x720
    await cdp('Emulation.setDeviceMetricsOverride', { width: 3840, height: 2160, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 80))
    const auto4k = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
        const m = window.__hqLayoutMetrics();
        const canvas = document.getElementById('meshCanvas');
        const cr = canvas.getBoundingClientRect();
        const botPort = document.querySelector('.bot-node[data-bot-name="Orion Copilot"] .port-out');
        const hostPort = document.querySelector('.host-pod[data-host-pod="local"] .host-port-in');
        const workerPort = document.querySelector('.worker-slot[data-worker-id="w1"] .w-port-in');
        const bpr = botPort ? botPort.getBoundingClientRect() : null;
        const hpr = hostPort ? hostPort.getBoundingClientRect() : null;
        const wpr = workerPort ? workerPort.getBoundingClientRect() : null;
        const botC = m?.conduits?.find((c) => c.uid === 'bot::Orion Copilot::local') || null;
        const wkC = m?.conduits?.find((c) => c.uid === 'wk::w1') || null;
        const driftX = (bpr && botC) ? Math.abs(botC.src.x - (bpr.left - cr.left + bpr.width / 2) / m.userZoom) : 999;
        const driftY = (bpr && botC) ? Math.abs(botC.src.y - (bpr.top - cr.top + bpr.height / 2) / m.userZoom) : 999;
        const hostDriftY = (hpr && botC) ? Math.abs(botC.dst.y - (hpr.top - cr.top + hpr.height / 2) / m.userZoom) : 999;
        const wkDriftY = (wpr && wkC) ? Math.abs(wkC.dst.y - (wpr.top - cr.top + wpr.height / 2) / m.userZoom) : 999;
        const maxDstYDrift = Math.max(hostDriftY, wkDriftY);
        return {
          fitResActive: m.fitResActive,
          userZoom: m.userZoom,
          fitResCls: document.body.classList.contains('fit-screen-res'),
          docSH: document.documentElement.scrollHeight,
          docSW: document.documentElement.scrollWidth,
          innerH: window.innerHeight,
          innerW: window.innerWidth,
          brainScrollable: m.brainScrollable,
          computeScrollable: m.computeScrollable,
          driftX,
          driftY,
          maxDstYDrift
        };
      })()`
    })).result as { value: any }).value
    assert.equal(auto4k.fitResActive, true)
    assert.equal(auto4k.fitResCls, true)
    assert.ok(auto4k.userZoom > 1.25, `4K AUTO must scale userZoom > 1.25 (got ${auto4k.userZoom})`)
    assert.ok(auto4k.docSH <= auto4k.innerH + 1, `4K AUTO must lock 0 vertical scroll (${auto4k.docSH} > ${auto4k.innerH})`)
    assert.ok(auto4k.docSW <= auto4k.innerW + 1, `4K AUTO must have 0 horizontal overflow (${auto4k.docSW} > ${auto4k.innerW})`)
    assert.equal(auto4k.brainScrollable, false)
    assert.equal(auto4k.computeScrollable, false)
    assert.ok(auto4k.driftX <= 1.5, `4K AUTO #meshCanvas port drift ${auto4k.driftX} > 1.5px`)
    assert.ok(auto4k.driftY <= 2.0, `4K AUTO #meshCanvas port Y drift ${auto4k.driftY} > 2.0px`)
    assert.ok(auto4k.maxDstYDrift <= 2.0, `4K AUTO #meshCanvas maxDstYDrift ${auto4k.maxDstYDrift} > 2.0px`)

    for (const [rw, rh, cmp] of [[2560, 1440, 'gt125'], [2560, 1080, 'eq100'], [1440, 900, 'lt1'], [1280, 720, 'lt1']] as Array<[number, number, string]>) {
      await cdp('Emulation.setDeviceMetricsOverride', { width: rw, height: rh, deviceScaleFactor: 1, mobile: false })
      await new Promise((r) => setTimeout(r, 100))
      const resM = ((await cdp('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const m = window.__hqLayoutMetrics();
          const tacRects = Array.from(document.querySelectorAll('.tac-right > *')).map((el) => el.getBoundingClientRect());
          const tacTops = tacRects.map((r) => Math.round(r.top));
          return {
            fitResActive: m.fitResActive,
            userZoom: m.userZoom,
            resetLabel: document.getElementById('zoomResetBtn')?.textContent?.trim(),
            docSH: document.documentElement.scrollHeight,
            docSW: document.documentElement.scrollWidth,
            innerH: window.innerHeight,
            innerW: window.innerWidth,
            brainScrollable: m.brainScrollable,
            computeScrollable: m.computeScrollable,
            tacSingleRow: Math.max(...tacTops) - Math.min(...tacTops) <= 4,
            tacRightEdge: Math.max(...tacRects.map((r) => r.right))
          };
        })()`
      })).result as { value: any }).value
      assert.equal(resM.fitResActive, true)
      if (cmp === 'gt125') {
        assert.ok(resM.userZoom > 1.25, `${rw}x${rh} AUTO resize must scale userZoom > 1.25 (got ${resM.userZoom})`)
      } else if (cmp === 'eq100') {
        assert.equal(resM.userZoom, 1, `${rw}x${rh} ultrawide AUTO must select 100% (got ${resM.userZoom})`)
        assert.equal(resM.resetLabel, '100%')
      } else {
        assert.ok(resM.userZoom < 1.0 && resM.userZoom >= 0.65, `${rw}x${rh} AUTO resize must adapt userZoom < 1.0 (got ${resM.userZoom})`)
      }
      assert.ok(resM.docSH <= resM.innerH + 1, `${rw}x${rh} AUTO must keep scrollHeight <= innerHeight (${resM.docSH} > ${resM.innerH})`)
      assert.ok(resM.docSW <= resM.innerW + 1, `${rw}x${rh} AUTO must keep 0 horizontal overflow (${resM.docSW} > ${resM.innerW})`)
      assert.equal(resM.brainScrollable, false, `${rw}x${rh} brainBay must have 0 scrollbars`)
      assert.equal(resM.computeScrollable, false, `${rw}x${rh} computeBay must have 0 scrollbars`)
      assert.equal(resM.tacSingleRow, true, `${rw}x${rh} .tac-right must stay single-row`)
      assert.ok(resM.tacRightEdge <= resM.innerW + 1, `${rw}x${rh} .tac-right must not clip (${resM.tacRightEdge} > ${resM.innerW})`)
    }

    // Clicking #zoomResetBtn clears fitResActive back to 100%
    const resetRes = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        document.getElementById('zoomResetBtn').click();
        const m = window.__hqLayoutMetrics();
        return { fitResActive: m.fitResActive, userZoom: m.userZoom, fitResCls: document.body.classList.contains('fit-screen-res') };
      })()`
    })).result as { value: any }).value
    assert.equal(resetRes.fitResActive, false)
    assert.equal(resetRes.userZoom, 1)
    assert.equal(resetRes.fitResCls, false)

    // 4b. Exiting AUTO (FIT SCREEN) -> SCROLL 1:1 via [D] clears fitResActive & .fit-screen-res and stays in SCROLL 1:1 after resize
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 80))
    const exitAutoScrollEval = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
        const beforeExit = {
          fitResActive: window.__hqLayoutMetrics().fitResActive,
          densityCompact: document.body.classList.contains('density-compact'),
          fitResCls: document.body.classList.contains('fit-screen-res')
        };
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true, cancelable: true }));
        const afterExit = {
          fitResActive: window.__hqLayoutMetrics().fitResActive,
          densityCompact: document.body.classList.contains('density-compact'),
          bodyFitResCls: document.body.classList.contains('fit-screen-res'),
          htmlFitResCls: document.documentElement.classList.contains('fit-screen-res'),
          lsFitRes: window.localStorage.getItem('hqRadarFitRes')
        };
        return { beforeExit, afterExit };
      })()`
    })).result as { value: any }).value
    assert.equal(exitAutoScrollEval.beforeExit.fitResActive, true)
    assert.equal(exitAutoScrollEval.beforeExit.densityCompact, true)
    assert.equal(exitAutoScrollEval.beforeExit.fitResCls, true)
    assert.equal(exitAutoScrollEval.afterExit.fitResActive, false)
    assert.equal(exitAutoScrollEval.afterExit.densityCompact, false)
    assert.equal(exitAutoScrollEval.afterExit.bodyFitResCls, false)
    assert.equal(exitAutoScrollEval.afterExit.htmlFitResCls, false)
    assert.equal(exitAutoScrollEval.afterExit.lsFitRes, '0')

    await cdp('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 100))
    const afterResizeScroll = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const m = window.__hqLayoutMetrics();
        const out = {
          fitResActive: m.fitResActive,
          userZoom: m.userZoom,
          densityCompact: document.body.classList.contains('density-compact'),
          fitResCls: document.body.classList.contains('fit-screen-res')
        };
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true, cancelable: true }));
        return out;
      })()`
    })).result as { value: any }).value
    assert.equal(afterResizeScroll.fitResActive, false, 'window.resize after exiting AUTO->SCROLL 1:1 must NOT reactivate fitResActive')
    assert.equal(afterResizeScroll.densityCompact, false, 'window.resize must stay in SCROLL 1:1')
    assert.equal(afterResizeScroll.fitResCls, false, 'window.resize must NOT restore .fit-screen-res')
    assert.equal(afterResizeScroll.userZoom, 1, 'window.resize in SCROLL 1:1 must NOT auto-rescale userZoom')

    // 5. Verify .topbar stays single-row (<= 44px) at 960x1080 and .tac-right stays single-row at 1920x1080, 1440x900, 1280x720, 960x800, wrapping cleanly at 760x800
    await cdp('Emulation.setDeviceMetricsOverride', { width: 960, height: 1080, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 100))
    const check960x1080 = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const m = window.__hqLayoutMetrics();
        const tb = document.querySelector('.topbar')?.getBoundingClientRect();
        const osBadge = document.getElementById('deckOsBadge');
        return {
          topbarH: tb ? tb.height : 999,
          badgeDisplay: osBadge ? getComputedStyle(osBadge).display : '',
          brainScrollable: m.brainScrollable,
          computeScrollable: m.computeScrollable,
          docSH: document.documentElement.scrollHeight,
          docSW: document.documentElement.scrollWidth
        };
      })()`
    })).result as { value: any }).value
    assert.ok(check960x1080.topbarH <= 44, `960x1080 .topbar height=${check960x1080.topbarH} must stay single-row (<= 44px)`)
    assert.equal(check960x1080.badgeDisplay, 'none', '960x1080 .deck-os-badge must stay hidden below 1120px')
    assert.equal(check960x1080.brainScrollable, false)
    assert.equal(check960x1080.computeScrollable, false)
    assert.ok(check960x1080.docSH <= 1081)
    assert.ok(check960x1080.docSW <= 961)

    for (const [vw, vh] of [[1920, 1080], [1440, 900], [1280, 720], [960, 800]] as Array<[number, number]>) {
      await cdp('Emulation.setDeviceMetricsOverride', { width: vw, height: vh, deviceScaleFactor: 1, mobile: false })
      await new Promise((r) => setTimeout(r, 80))
      const rowCheck = ((await cdp('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const rects = Array.from(document.querySelectorAll('.tac-right > *')).map((el) => el.getBoundingClientRect());
          const tops = rects.map((r) => Math.round(r.top));
          return {
            singleRow: Math.max(...tops) - Math.min(...tops) <= 4,
            rightEdge: Math.max(...rects.map((r) => r.right)),
            innerW: window.innerWidth
          };
        })()`
      })).result as { value: { singleRow: boolean; rightEdge: number; innerW: number } }).value
      assert.equal(rowCheck.singleRow, true, `${vw}x${vh} .tac-right with MAGI ON + AUTO must stay single-row`)
      assert.ok(rowCheck.rightEdge <= rowCheck.innerW + 1, `${vw}x${vh} .tac-right must not clip right edge (${rowCheck.rightEdge} > ${rowCheck.innerW})`)
    }

    // 6. Verify GPU >= 85% and RAM >= 85% saturation trigger melchior === 'WARN' & hq-alert-caution consistently
    const satEval = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const pushSnap = window.__hqListeners?.['hq.snapshot'];
        if (typeof pushSnap !== 'function') return { missingListener: true };
        const base = ${JSON.stringify(magiSnap)};

        const gpuSat = JSON.parse(JSON.stringify(base));
        gpuSat.summary.needsYouCount = 0;
        gpuSat.needsYou = [];
        gpuSat.bots.forEach((b) => { b.needsYouCount = 0; b.needsYouSummary = null; });
        gpuSat.hosts[1].metrics.cpuPct = 30;
        gpuSat.hosts[1].metrics.ramPct = 40;
        gpuSat.hosts[1].metrics.diskPct = 40;
        gpuSat.hosts[1].metrics.gpu.utilPct = 88;
        pushSnap(gpuSat);
        const gpuRes = {
          triad: window.__hqLayoutMetrics()?.magiTriad,
          caution: document.body.classList.contains('hq-alert-caution'),
          topAfterBg: getComputedStyle(document.querySelector('.topbar'), '::after').backgroundImage
        };

        const ramSat = JSON.parse(JSON.stringify(base));
        ramSat.summary.needsYouCount = 0;
        ramSat.needsYou = [];
        ramSat.bots.forEach((b) => { b.needsYouCount = 0; b.needsYouSummary = null; });
        ramSat.hosts[1].metrics.gpu.utilPct = 40;
        ramSat.hosts[2].metrics.cpuPct = 25;
        ramSat.hosts[2].metrics.diskPct = 40;
        ramSat.hosts[2].metrics.ramPct = 86;
        pushSnap(ramSat);
        const ramRes = {
          triad: window.__hqLayoutMetrics()?.magiTriad,
          caution: document.body.classList.contains('hq-alert-caution')
        };

        return { gpuRes, ramRes };
      })()`
    })).result as { value: any }).value
    assert.equal(satEval.missingListener, undefined)
    assert.equal(satEval.gpuRes.triad?.melchior, 'WARN', 'GPU >= 85% must trigger melchior === WARN')
    assert.equal(satEval.gpuRes.triad?.alertLevel, 'CAUTION')
    assert.equal(satEval.gpuRes.caution, true)
    assert.ok(satEval.gpuRes.topAfterBg.includes('repeating-linear-gradient'), 'GPU saturation must activate hazard .topbar::after')
    assert.equal(satEval.ramRes.triad?.melchior, 'WARN', 'RAM >= 85% must trigger melchior === WARN')
    assert.equal(satEval.ramRes.triad?.alertLevel, 'CAUTION')
    assert.equal(satEval.ramRes.caution, true)

    await cdp('Emulation.setDeviceMetricsOverride', { width: 760, height: 800, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 80))
    const wrap760 = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const rects = Array.from(document.querySelectorAll('.tac-right > *')).map((el) => el.getBoundingClientRect());
        return {
          rightEdge: Math.max(...rects.map((r) => r.right)),
          innerW: window.innerWidth,
          scrollW: document.documentElement.scrollWidth,
          pageErrors: window.__pageErrors || [],
          consoleErrors: window.__consoleErrors || []
        };
      })()`
    })).result as { value: any }).value
    assert.ok(wrap760.rightEdge <= wrap760.innerW + 1, `760px .tac-right must wrap cleanly inside viewport (${wrap760.rightEdge} > ${wrap760.innerW})`)
    assert.ok(wrap760.scrollW <= wrap760.innerW + 1, `760px must have zero horizontal overflow (${wrap760.scrollW} > ${wrap760.innerW})`)
    assert.deepEqual(wrap760.pageErrors, [], 'Zero pageErrors expected in v0.6.8 CDP suite')
    assert.deepEqual(wrap760.consoleErrors, [], 'Zero consoleErrors expected in v0.6.8 CDP suite')
  } finally {
    await sess.close()
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.6.9: headless Chromium CDP verifies WebCodecs faststart CFR MP4 (240 frames @ 30fps, 8.000s), <video> seek+play, and isRecording snapshot lock + deferred flush', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const browserBin = await (async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser')
    for (const c of candidates) { try { await fs.access(c); return c } catch {} }
    return null
  })()
  if (!browserBin) {
    throw new Error('Headless Chromium/Chrome binary is required for v0.6.9 CFR MP4 CDP verification')
  }

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const now = Date.now()
  const baseSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'HUB-CTRL',
    summary: { totalBots: 4, workingBots: 2, onlineHosts: 2, activeWorkers: 2, recentWorkers: 2, needsYouCount: 0 },
    hosts: [
      {
        id: 'local', label: 'HUB-CTRL', role: 'LOCAL CONTROL PLANE', specs: '10C · 32GB · Linux',
        endpoint: 'ws://100.64.0.1:6768', online: true, offlineSince: null, isControlPlane: true,
        activeWorkers: 1, totalWorkspaces: 1,
        metrics: { cpuPct: 26, ramPct: 45, ramUsedGb: 14.4, ramTotalGb: 32, diskPct: 48, diskFreeGb: 260, load1: 1.2, cores: 10, osName: 'Linux', gpu: null }
      },
      {
        id: 'gpu-1', label: 'GPU-BOX', role: 'GPU COMPUTE NODE', specs: '32C · 128GB · Ubuntu',
        endpoint: 'ws://100.64.0.10:6768', online: true, offlineSince: null, isControlPlane: false,
        activeWorkers: 1, totalWorkspaces: 1,
        metrics: {
          cpuPct: 48, ramPct: 60, ramUsedGb: 76.8, ramTotalGb: 128, diskPct: 39, diskFreeGb: 920, load1: 3.8, cores: 32, osName: 'Linux',
          gpu: { name: 'RTX 4090', utilPct: 74, tempC: 65, powerW: 300, vramUsedMiB: 15360, vramTotalMiB: 24576 }
        }
      }
    ],
    bots: [
      {
        id: 'b1', name: 'Orion Copilot', shortName: 'Orion', role: 'copilot', squad: 'command',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'antigravity/gemini-4-neon', state: 'working', chatsCount: 3, workspaceId: 'ws-b1',
        workspacePath: '/bots/orion', activeDispatchCount: 1, activeSessionTitle: 'Export CFR 1080p MP4',
        activeToolName: 'edit_file', lastActivityAt: now - 1000, needsYouCount: 0, needsYouSummary: null, progressPct: 78
      },
      {
        id: 'b2', name: 'Alpha Delivery', shortName: 'AlphaDel', role: 'delivery', squad: 'alpha',
        botHost: 'local', primaryHost: 'gpu-1', secondaryHost: null, targetHosts: ['local', 'gpu-1'],
        agent: 'codex', state: 'working', chatsCount: 4, workspaceId: 'ws-b2',
        workspacePath: '/bots/alpha', activeDispatchCount: 1, activeSessionTitle: 'Mux faststart ISO-BMFF',
        activeToolName: 'run_command', lastActivityAt: now - 2000, needsYouCount: 0, needsYouSummary: null, progressPct: 64
      },
      {
        id: 'b3', name: 'Beta Researcher', shortName: 'BetaRes', role: 'product', squad: 'alpha',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'claude', state: 'idle', chatsCount: 1, workspaceId: 'ws-b3',
        workspacePath: '/bots/beta', activeDispatchCount: 0, activeSessionTitle: null,
        activeToolName: null, lastActivityAt: now - 5000, needsYouCount: 0, needsYouSummary: null, progressPct: 100
      },
      {
        id: 'b4', name: 'Solo Scout', shortName: 'SoloScout', role: 'other', squad: 'fleet',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'opencode', state: 'idle', chatsCount: 1, workspaceId: 'ws-b4',
        workspacePath: '/bots/solo', activeDispatchCount: 0, activeSessionTitle: null,
        activeToolName: null, lastActivityAt: now - 9000, needsYouCount: 0, needsYouSummary: null
      }
    ],
    workers: [
      {
        id: 'w1', title: 'feat-v069-cfr-video-export', branch: 'feat/v069', bot: 'Orion Copilot', host: 'local',
        agent: 'antigravity/gemini-4-neon', state: 'working', sessionTitle: 'Deterministic WebCodecs CFR',
        activeToolName: 'edit_file', workspaceId: 'ws-w1', workspacePath: '/ws/w1', lastActivityAt: now - 400,
        stalled: false, progressPct: 82
      },
      {
        id: 'w2', title: 'gpu-verify-batch', branch: 'feat/gpu', bot: 'Alpha Delivery', host: 'gpu-1',
        agent: 'codex', state: 'working', sessionTitle: 'Running ISO-BMFF check',
        activeToolName: 'run_command', workspaceId: 'ws-w2', workspacePath: '/ws/w2', lastActivityAt: now - 600,
        stalled: false, progressPct: 90
      }
    ],
    needsYou: [],
    events: [{ ts: now - 400, message: 'Orion Copilot started v0.6.9 CFR MP4 export' }],
    opsFeed: [{ id: 'op1', ts: now - 400, severity: 'ok', message: 'GPU-BOX ready', host: 'gpu-1' }],
    layout: {
      version: 1,
      sfxEnabled: false,
      squads: [{ id: 'sq-alpha', name: 'ALPHA SQUAD', color: 'magenta', collapsed: false, botKeys: ['Alpha Delivery', 'Beta Researcher'] }],
      items: [
        { kind: 'bot', botKey: 'Orion Copilot' },
        { kind: 'squad', squadId: 'sq-alpha' },
        { kind: 'bot', botKey: 'Solo Scout' }
      ]
    }
  }

  const midRecSnap = JSON.parse(JSON.stringify(baseSnap))
  midRecSnap.generatedAt = now + 1000
  midRecSnap.hosts[0].label = 'HUB-UPDATED'
  midRecSnap.summary.totalBots = 5
  midRecSnap.bots.push({
    id: 'b5', name: 'MidRec GuardBot', shortName: 'GuardBot', role: 'qa', squad: 'fleet',
    botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
    agent: 'codex', state: 'idle', chatsCount: 1, workspaceId: 'ws-b5',
    workspacePath: '/bots/guard', activeDispatchCount: 0, activeSessionTitle: 'Deferred flush sentinel',
    activeToolName: null, lastActivityAt: now - 100, needsYouCount: 0, needsYouSummary: null
  })
  midRecSnap.layout.items.push({ kind: 'bot', botKey: 'MidRec GuardBot' })

  const srv = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0]
    if (p === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(baseSnap))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  const srvPort = (srv.address() as { port: number }).port
  const uDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-v069-cdp-'))
  const sess = await openHeadlessCdpSession(browserBin, uDir).catch(async (err) => {
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = sess

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__pageErrors = [];
        window.__consoleErrors = [];
        window.addEventListener('error', (e) => window.__pageErrors.push(String(e.message || e.error || e)));
        window.addEventListener('unhandledrejection', (e) => window.__pageErrors.push(String(e.reason || e)));
        const origErr = console.error;
        console.error = (...args) => { window.__consoleErrors.push(args.map(String).join(' ')); return origErr.apply(console, args); };

        window.__hqOnHandlers = {};
        window.__savedVideoChunks = [];
        window.__savedVideoMime = '';
        window.__savedVideoComplete = false;
        window.__midRecSnap = ${JSON.stringify(midRecSnap)};
        window.__midRecInjected = false;
        window.__midRecDomMutated = false;
        window.__midRecMutationCount = 0;
        window.__midRecGuardVisibleDuringRec = false;
        window.__midRecDrawCount = 0;
        window.__liveMeshLowAlphaRipples = 0;
        window.__liveMeshLastBoxFillAlpha = null;
        window.__liveMeshLastBoxBorderAlpha = null;
        window.__liveMeshSynchDraws = [];

        const origMeshFill = CanvasRenderingContext2D.prototype.fill;
        CanvasRenderingContext2D.prototype.fill = function(...args) {
          if (this.canvas && this.canvas.id === 'meshCanvas') {
            window.__liveMeshLastBoxFillAlpha = this.globalAlpha;
          }
          return origMeshFill.apply(this, args);
        };
        const origMeshStroke = CanvasRenderingContext2D.prototype.stroke;
        CanvasRenderingContext2D.prototype.stroke = function(...args) {
          if (this.canvas && this.canvas.id === 'meshCanvas') {
            if (Math.abs(this.lineWidth - 1.4) < 0.05 && this.globalAlpha > 0 && this.globalAlpha <= 0.45) {
              window.__liveMeshLowAlphaRipples++;
            }
            if (this.lineWidth === 1) {
              window.__liveMeshLastBoxBorderAlpha = this.globalAlpha;
            }
          }
          return origMeshStroke.apply(this, args);
        };
        const origMeshFillText = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function(txt, ...rest) {
          if (this.canvas && this.canvas.id === 'meshCanvas' && String(txt).startsWith('SYNCH //')) {
            window.__liveMeshSynchDraws.push({
              textAlpha: this.globalAlpha,
              boxFillAlpha: window.__liveMeshLastBoxFillAlpha,
              boxBorderAlpha: window.__liveMeshLastBoxBorderAlpha,
              ripplesSeen: window.__liveMeshLowAlphaRipples
            });
          }
          return origMeshFillText.call(this, txt, ...rest);
        };

        const origDrawImage = CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage = function(...args) {
          if (this.canvas && this.canvas.width === 1920 && this.canvas.height === 1080) {
            window.__midRecDrawCount++;
            if (window.__midRecDrawCount === 12 && !window.__midRecInjected) {
              window.__midRecInjected = true;
              const bb = document.getElementById('brainBay');
              const cb = document.getElementById('computeBay');
              const obs = new MutationObserver((muts) => {
                const btn = document.getElementById('recBtn');
                if (btn && btn.classList.contains('recording')) {
                  window.__midRecDomMutated = true;
                  window.__midRecMutationCount += muts.length;
                }
              });
              if (bb) obs.observe(bb, { childList: true, subtree: true, characterData: true });
              if (cb) obs.observe(cb, { childList: true, subtree: true, characterData: true });
              const recBtnObs = new MutationObserver(() => {
                const btn = document.getElementById('recBtn');
                if (btn && !btn.classList.contains('recording')) {
                  obs.disconnect();
                  recBtnObs.disconnect();
                }
              });
              const rBtn = document.getElementById('recBtn');
              if (rBtn) recBtnObs.observe(rBtn, { attributes: true, attributeFilter: ['class'] });

              if (typeof window.__hqOnHandlers['hq.snapshot'] === 'function') {
                window.__hqOnHandlers['hq.snapshot'](window.__midRecSnap);
              }
              window.__midRecGuardVisibleDuringRec = Boolean(bb && (bb.querySelector('[data-bot-name="MidRec GuardBot"]') || (bb.textContent && bb.textContent.includes('GuardBot'))));
            }
          }
          return origDrawImage.apply(this, args);
        };

        window.orca = {
          plugin: {
            on(ev, fn) { window.__hqOnHandlers[ev] = fn; },
            async request(name, payload) {
              if (name === 'hq.getSnapshot') {
                const r = await fetch('/mock-snap');
                const j = await r.json();
                window.__lastMockSnap = j;
                return j;
              }
              if (name === 'hq.getSaveEndpoint') return null;
              if (name === 'hq.saveVideo') {
                const chunk = payload || {};
                window.__savedVideoChunks.push(chunk.base64 || '');
                if (chunk.mimeType) window.__savedVideoMime = chunk.mimeType;
                const isFinal = chunk.totalChunks == null || chunk.chunkIndex === chunk.totalChunks - 1;
                if (isFinal) window.__savedVideoComplete = true;
                return isFinal
                  ? { saved: true, path: '/tmp/v069-cfr-test.mp4', bytes: window.__savedVideoChunks.reduce((a, b) => a + b.length, 0) }
                  : { chunkAccepted: true };
              }
              return { ok: true };
            }
          }
        };
      `
    })
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `http://127.0.0.1:${srvPort}/` })

    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', { expression: `document.querySelectorAll('.host-pod').length`, returnByValue: true })
      if (Number((chk.result as { value?: number })?.value || 0) >= 2) break
      await new Promise((r) => setTimeout(r, 50))
    }

    // Wait for live drawFrame() shockwave ripples to fire & decay below 0.45 alpha while drawEvaSynchroOscilloscope renders
    for (let i = 0; i < 100; i++) {
      const rChk = await cdp('Runtime.evaluate', {
        returnByValue: true,
        expression: `Boolean(window.__liveMeshLowAlphaRipples >= 2 && window.__liveMeshSynchDraws.some((d) => d.ripplesSeen > 0))`
      })
      if ((rChk.result as { value?: boolean })?.value) break
      await new Promise((r) => setTimeout(r, 50))
    }

    const liveOscRes = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => ({
        lowAlphaRipples: window.__liveMeshLowAlphaRipples,
        synchDraws: window.__liveMeshSynchDraws,
        synchDrawsAfterRipples: window.__liveMeshSynchDraws.filter((d) => d.ripplesSeen > 0)
      }))()`
    })).result as { value: { lowAlphaRipples: number; synchDraws: Array<{ textAlpha: number; boxFillAlpha: number | null; boxBorderAlpha: number | null; ripplesSeen: number }>; synchDrawsAfterRipples: Array<{ textAlpha: number; boxFillAlpha: number | null; boxBorderAlpha: number | null; ripplesSeen: number }> } }).value

    assert.ok(liveOscRes.lowAlphaRipples >= 2, `Expected >= 2 live low-alpha shockwave ripples, got ${liveOscRes.lowAlphaRipples}`)
    assert.ok(liveOscRes.synchDrawsAfterRipples.length >= 1, 'Expected drawEvaSynchroOscilloscope draws after active shockwave ripples')
    for (const d of liveOscRes.synchDraws) {
      assert.equal(d.boxFillAlpha, 1, `Oscilloscope container fill leaked ripple globalAlpha=${d.boxFillAlpha}`)
      assert.equal(d.boxBorderAlpha, 1, `Oscilloscope container border leaked ripple globalAlpha=${d.boxBorderAlpha}`)
      assert.equal(d.textAlpha, 1, `SYNCH // header text leaked ripple globalAlpha=${d.textAlpha}`)
    }

    // Verify WebCodecs H.264 support in this Chromium instance
    const wcProbe = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        if (typeof VideoEncoder !== 'function' || typeof VideoEncoder.isConfigSupported !== 'function') return { available: false };
        for (const codec of ['avc1.640028', 'avc1.4D4028', 'avc1.42E028']) {
          const s = await VideoEncoder.isConfigSupported({ codec, width: 1920, height: 1080, bitrate: 6000000, framerate: 30, avc: { format: 'avc' }, latencyMode: 'realtime' });
          if (s && s.supported) return { available: true, codec };
        }
        return { available: false };
      })()`
    })).result as { value: { available: boolean; codec?: string } }).value
    assert.equal(wcProbe.available, true, 'Headless Chromium 146 must support WebCodecs H.264 VideoEncoder')

    await cdp('Runtime.evaluate', { expression: `document.getElementById('recBtn').click();` })

    let exportDone = false
    for (let i = 0; i < 250; i++) {
      await new Promise((r) => setTimeout(r, 100))
      const chk = await cdp('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const btn = document.getElementById('recBtn');
          return Boolean(btn && !btn.disabled && !btn.classList.contains('recording') && btn.textContent === '● REC 1080P' && window.__savedVideoComplete);
        })()`
      })
      if ((chk.result as { value?: boolean })?.value) {
        exportDone = true
        break
      }
    }
    assert.equal(exportDone, true, 'v0.6.9 WebCodecs CFR MP4 export must complete and restore #recBtn cleanly')
    await new Promise((r) => setTimeout(r, 100))

    const exportMeta = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => ({
        mime: window.__savedVideoMime || '',
        chunkCount: window.__savedVideoChunks.length,
        midRecInjected: window.__midRecInjected,
        midRecDomMutated: window.__midRecDomMutated,
        midRecMutationCount: window.__midRecMutationCount,
        midRecGuardVisibleDuringRec: window.__midRecGuardVisibleDuringRec,
        afterFlushHasGuardBot: Boolean(document.getElementById('brainBay')?.querySelector('[data-bot-name="MidRec GuardBot"]') && document.getElementById('brainBay')?.textContent?.includes('GuardBot')),
        afterFlushHasUpdatedHost: Boolean(document.getElementById('computeBay')?.textContent?.includes('HUB-UPDATED')),
        recBtnText: document.getElementById('recBtn')?.textContent || '',
        pageErrors: window.__pageErrors || [],
        consoleErrors: window.__consoleErrors || []
      }))()`
    })).result as { value: any }).value

    assert.equal(exportMeta.mime, 'video/mp4', `Expected WebCodecs faststart MP4 MIME, got ${exportMeta.mime}`)
    assert.equal(exportMeta.midRecInjected, true, 'Mid-recording snapshot must be injected while 1920x1080 export is running')
    assert.equal(exportMeta.midRecDomMutated, false, `DOM must NOT reflow during isRecording (mutations=${exportMeta.midRecMutationCount})`)
    assert.equal(exportMeta.midRecGuardVisibleDuringRec, false, 'Deferred MidRec GuardBot must NOT appear during recording')
    assert.equal(exportMeta.afterFlushHasGuardBot, true, 'Pending snapshot must flush into #brainBay after export finishes')
    assert.equal(exportMeta.afterFlushHasUpdatedHost, true, 'Pending snapshot must flush updated host into #computeBay after export finishes')
    assert.equal(exportMeta.recBtnText, '● REC 1080P')
    assert.deepEqual(exportMeta.pageErrors, [], 'Zero pageErrors expected during v0.6.9 CFR export')
    assert.deepEqual(exportMeta.consoleErrors, [], 'Zero consoleErrors expected during v0.6.9 CFR export')

    // Reassemble real exported MP4 binary and inspect ISO-BMFF boxes
    const chunksMeta = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `window.__savedVideoChunks.join('')`
    })).result as { value: string }).value
    const mp4Buf = Buffer.from(chunksMeta, 'base64')
    assert.ok(mp4Buf.byteLength > 8192, `Expected non-trivial MP4 payload, got ${mp4Buf.byteLength} bytes`)

    type IsoBox = { type: string; start: number; size: number; payloadStart: number; payloadEnd: number }
    const readBoxes = (buf: Buffer, start: number, end: number): IsoBox[] => {
      const boxes: IsoBox[] = []
      let pos = start
      while (pos + 8 <= end) {
        let size = buf.readUInt32BE(pos)
        const type = buf.toString('ascii', pos + 4, pos + 8)
        let hdr = 8
        if (size === 1) {
          size = Number(buf.readBigUInt64BE(pos + 8))
          hdr = 16
        } else if (size === 0) {
          size = end - pos
        }
        assert.ok(size >= hdr && pos + size <= end, `Invalid ISO-BMFF box ${type} at ${pos} size=${size}`)
        boxes.push({ type, start: pos, size, payloadStart: pos + hdr, payloadEnd: pos + size })
        pos += size
      }
      assert.equal(pos, end, 'ISO-BMFF boxes must tile container cleanly without trailing garbage')
      return boxes
    }
    const findBox = (boxes: IsoBox[], type: string): IsoBox => {
      const found = boxes.find((b) => b.type === type)
      assert.ok(found, `Missing required ISO-BMFF box: ${type}`)
      return found
    }

    const topBoxes = readBoxes(mp4Buf, 0, mp4Buf.byteLength)
    assert.deepEqual(topBoxes.map((b) => b.type), ['ftyp', 'moov', 'mdat'], 'Faststart MP4 must have exact top-level box order ftyp -> moov -> mdat')

    const ftypBox = topBoxes[0]
    const moovBox = topBoxes[1]
    const mdatBox = topBoxes[2]
    assert.equal(mp4Buf.toString('ascii', ftypBox.payloadStart, ftypBox.payloadStart + 4), 'isom')

    const moovChildren = readBoxes(mp4Buf, moovBox.payloadStart, moovBox.payloadEnd)
    const mvhdBox = findBox(moovChildren, 'mvhd')
    const mvhdTimescale = mp4Buf.readUInt32BE(mvhdBox.payloadStart + 12)
    const mvhdDuration = mp4Buf.readUInt32BE(mvhdBox.payloadStart + 16)
    assert.equal(mvhdTimescale, 90000, 'mvhd.timescale must be 90000')
    assert.equal(mvhdDuration, 720000, 'mvhd.duration must be 720000 (8.000s)')

    const trakBox = findBox(moovChildren, 'trak')
    const trakChildren = readBoxes(mp4Buf, trakBox.payloadStart, trakBox.payloadEnd)
    const tkhdBox = findBox(trakChildren, 'tkhd')
    assert.equal(mp4Buf.readUInt32BE(tkhdBox.payloadStart) & 0x00ffffff, 3, 'tkhd flags must be 3 (enabled + in_movie)')
    assert.equal(mp4Buf.readUInt32BE(tkhdBox.payloadEnd - 8) >>> 16, 1920, 'tkhd width must be 1920')
    assert.equal(mp4Buf.readUInt32BE(tkhdBox.payloadEnd - 4) >>> 16, 1080, 'tkhd height must be 1080')

    const mdiaBox = findBox(trakChildren, 'mdia')
    const mdiaChildren = readBoxes(mp4Buf, mdiaBox.payloadStart, mdiaBox.payloadEnd)
    const mdhdBox = findBox(mdiaChildren, 'mdhd')
    const mdhdTimescale = mp4Buf.readUInt32BE(mdhdBox.payloadStart + 12)
    const mdhdDuration = mp4Buf.readUInt32BE(mdhdBox.payloadStart + 16)
    assert.equal(mdhdTimescale, 90000, 'mdhd.timescale must be 90000')
    assert.equal(mdhdDuration, 720000, 'mdhd.duration must be 720000 (8.000s)')

    const minfBox = findBox(mdiaChildren, 'minf')
    const minfChildren = readBoxes(mp4Buf, minfBox.payloadStart, minfBox.payloadEnd)
    const stblBox = findBox(minfChildren, 'stbl')
    const stblChildren = readBoxes(mp4Buf, stblBox.payloadStart, stblBox.payloadEnd)

    // Verify stsd -> avc1 -> avcC + colr
    const stsdBox = findBox(stblChildren, 'stsd')
    assert.equal(mp4Buf.readUInt32BE(stsdBox.payloadStart + 4), 1, 'stsd entry count must be 1')
    const stsdEntries = readBoxes(mp4Buf, stsdBox.payloadStart + 8, stsdBox.payloadEnd)
    const avc1Box = findBox(stsdEntries, 'avc1')
    assert.equal(mp4Buf.readUInt16BE(avc1Box.payloadStart + 24), 1920, 'avc1 width must be 1920')
    assert.equal(mp4Buf.readUInt16BE(avc1Box.payloadStart + 26), 1080, 'avc1 height must be 1080')
    const avc1Sub = readBoxes(mp4Buf, avc1Box.payloadStart + 78, avc1Box.payloadEnd)
    const avcCBox = findBox(avc1Sub, 'avcC')
    const colrBox = findBox(avc1Sub, 'colr')
    assert.equal(mp4Buf.readUInt8(avcCBox.payloadStart), 1, 'avcC configurationVersion must be 1')
    assert.ok(avcCBox.payloadEnd - avcCBox.payloadStart >= 7, 'avcC record must be valid')
    assert.equal(mp4Buf.toString('ascii', colrBox.payloadStart, colrBox.payloadStart + 4), 'nclx', 'colr must be nclx BT.709')
    assert.equal(mp4Buf.readUInt16BE(colrBox.payloadStart + 4), 1)
    assert.equal(mp4Buf.readUInt16BE(colrBox.payloadStart + 6), 1)
    assert.equal(mp4Buf.readUInt16BE(colrBox.payloadStart + 8), 1)

    // Verify stts strict CFR: 240 samples, delta === 3000, maxGapMs <= 34, 8.000s total
    const sttsBox = findBox(stblChildren, 'stts')
    const sttsEntries = mp4Buf.readUInt32BE(sttsBox.payloadStart + 4)
    assert.equal(sttsEntries, 1, 'stts must have 1 constant entry for strict CFR')
    let totalSamples = 0
    const deltas: number[] = []
    for (let i = 0; i < sttsEntries; i++) {
      const cnt = mp4Buf.readUInt32BE(sttsBox.payloadStart + 8 + i * 8)
      const delta = mp4Buf.readUInt32BE(sttsBox.payloadStart + 12 + i * 8)
      totalSamples += cnt
      deltas.push(delta)
      assert.equal(delta, 3000, `Expected stts sample_delta === 3000, got ${delta}`)
    }
    const maxGapMs = (Math.max(...deltas) * 1000) / mdhdTimescale
    assert.equal(totalSamples, 240, 'Must export all 240 CFR frames (0 dropped)')
    assert.ok(maxGapMs <= 34, `Max frame gap must be <= 34ms (got ${maxGapMs.toFixed(2)}ms)`)

    // Verify stss, stsz, stco
    const stssBox = findBox(stblChildren, 'stss')
    const keyCount = mp4Buf.readUInt32BE(stssBox.payloadStart + 4)
    assert.ok(keyCount >= 4, `Expected >= 4 sync keyframes in stss, got ${keyCount}`)
    const keyIndices: number[] = []
    for (let i = 0; i < keyCount; i++) keyIndices.push(mp4Buf.readUInt32BE(stssBox.payloadStart + 8 + i * 4))

    const stszBox = findBox(stblChildren, 'stsz')
    assert.equal(mp4Buf.readUInt32BE(stszBox.payloadStart + 4), 0, 'stsz uniform sample_size must be 0')
    assert.equal(mp4Buf.readUInt32BE(stszBox.payloadStart + 8), 240, 'stsz sample_count must be 240')
    const sampleSizes: number[] = []
    for (let i = 0; i < 240; i++) sampleSizes.push(mp4Buf.readUInt32BE(stszBox.payloadStart + 12 + i * 4))

    const stcoBox = findBox(stblChildren, 'stco')
    assert.equal(mp4Buf.readUInt32BE(stcoBox.payloadStart + 4), 1)
    const stcoOffset0 = mp4Buf.readUInt32BE(stcoBox.payloadStart + 8)
    assert.equal(stcoOffset0, mdatBox.start + 8, `stco[0] (${stcoOffset0}) must equal mdatStart + 8 (${mdatBox.start + 8})`)
    assert.ok(keyIndices.length >= 4 && keyIndices[0] === 1, 'stss must start at sample 1 and include periodic keyframes')
    assert.equal(sampleSizes.reduce((a, b) => a + b, 0), mdatBox.size - 8, 'stsz sizes must sum exactly to mdat payload size')

    const sampleInfo = (idx: number) => {
      let off = stcoOffset0
      for (let i = 0; i < idx; i++) off += sampleSizes[i]
      const sz = sampleSizes[idx]
      const nalus: string[] = []
      let p = 0
      while (p + 4 <= sz) {
        const nlen = mp4Buf.readUInt32BE(off + p)
        const ntype = p + 4 < sz ? (mp4Buf.readUInt8(off + p + 4) & 0x1f) : -1
        nalus.push(`t${ntype}:${nlen}`)
        if (nlen <= 0 || p + 4 + nlen > sz) { nalus.push('BAD_LEN'); break }
        p += 4 + nlen
      }
      return { idx, sz, pMatch: p === sz, nalus }
    }
    // Also verify every sample in mdat has valid AVCC NALU framing (no 00 00 01 length-prefix collision)
    for (let i = 0; i < 240; i++) {
      const info = sampleInfo(i)
      assert.equal(info.pMatch, true, `Sample ${i} AVCC NALU lengths must tile sample exactly`)
      assert.ok(info.nalus.every((n) => n.startsWith('t1:') || n.startsWith('t5:')), `Sample ${i} unexpected NALU types: ${info.nalus.join(',')}`)
    }

    // Feed real exported MP4 Blob into HTML <video> inside Chromium and verify decode, seek, and play()
    const videoEval = await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const b64 = window.__savedVideoChunks.join('');
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: 'video/mp4' });
        const url = URL.createObjectURL(blob);
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        v.style.cssText = 'position:fixed;left:-9999px;top:0;width:320px;height:180px;';
        document.body.appendChild(v);
        try {
          await new Promise((resolve, reject) => {
            v.onloadeddata = () => resolve();
            v.onerror = () => reject(new Error('video load error code ' + (v.error?.code || 'unknown') + ' ' + (v.error?.message || '')));
            v.src = url;
          });
          const meta = {
            videoWidth: v.videoWidth,
            videoHeight: v.videoHeight,
            duration: v.duration,
            hasError: Boolean(v.error)
          };
          await new Promise((resolve, reject) => {
            v.onseeked = () => resolve();
            v.onerror = () => reject(new Error('video seek error ' + (v.error?.code || '') + ': ' + (v.error?.message || '')));
            v.currentTime = 4.0;
          });
          const tAfterSeek = v.currentTime;
          await v.play();
          await new Promise((r) => setTimeout(r, 350));
          const tAfterPlay = v.currentTime;
          v.pause();
          return { ...meta, tAfterSeek, tAfterPlay, paused: false, errAfterPlay: Boolean(v.error), exception: null };
        } catch (err) {
          return {
            exception: String(err && err.message ? err.message : err),
            canPlayH264: v.canPlayType('video/mp4; codecs="avc1.640028"'),
            readyState: v.readyState,
            networkState: v.networkState
          };
        } finally {
          v.remove();
          URL.revokeObjectURL(url);
        }
      })()`
    })
    const videoRes = ((videoEval.result as { value?: any })?.value) || { exception: JSON.stringify(videoEval) }

    assert.equal(videoRes.exception, null, `Unexpected <video> playback error: ${videoRes.exception} (canPlayH264=${videoRes.canPlayH264})`)
    assert.equal(videoRes.hasError, false, '<video> must decode exported MP4 without error')
    assert.equal(videoRes.errAfterPlay, false, '<video> must play without error')
    assert.equal(videoRes.videoWidth, 1920, 'Exported MP4 videoWidth must be 1920')
    assert.equal(videoRes.videoHeight, 1080, 'Exported MP4 videoHeight must be 1080')
    assert.ok(Math.abs(videoRes.duration - 8.0) < 0.05, `Exported MP4 duration must be ~8.0s (got ${videoRes.duration})`)
    assert.ok(Math.abs(videoRes.tAfterSeek - 4.0) < 0.2, `Seek to 4.0s failed (got ${videoRes.tAfterSeek})`)
    assert.ok(videoRes.tAfterPlay > videoRes.tAfterSeek + 0.05, `play() must advance currentTime cleanly (${videoRes.tAfterSeek} -> ${videoRes.tAfterPlay})`)
  } finally {
    await sess.close()
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.7.0 unit: OSC 7501 parser, CLI anti-injection validation, pwd/resume parsing & rsi-eval parser', async () => {
  // 1. OSC 7501 state & kind normalization
  assert.equal(main.normalizeRexOscState('idle'), 'idle')
  assert.equal(main.normalizeRexOscState('WORKING'), 'working')
  assert.equal(main.normalizeRexOscState('done'), 'done')
  assert.equal(main.normalizeRexOscState('blocked'), 'blocked')
  assert.equal(main.normalizeRexOscState('error'), 'error')
  assert.equal(main.normalizeRexOscState('unknown_state'), 'idle')
  assert.equal(main.normalizeRexOscKind('permission'), 'permission')
  assert.equal(main.normalizeRexOscKind('QUESTION'), 'question')
  assert.equal(main.normalizeRexOscKind('auth'), 'auth')
  assert.equal(main.normalizeRexOscKind('other'), null)

  // 2. JSON OSC 7501 program_status records
  const parsedJson = main.parseRexProgramStatusRecords(
    {
      records: [
        {
          id: 'build/test',
          state: 'blocked',
          kind: 'permission',
          progress: 64,
          app: 'codex',
          effective_app: 'codex',
          title: 'Deploy Check',
          msg: 'Approve database migration?',
          updated_at: '2026-12-11T04:00:00Z'
        },
        {
          state: 'working',
          progress: 42,
          app: 'cargo',
          msg: 'Compiling release binary'
        },
        { state: 'done', msg: 'Tests passed' },
        { state: 'error', kind: 'auth', msg: 'Token expired' },
        { state: 'idle' },
        // Malformed items must be skipped safely
        null,
        'not-an-object',
        { state: '' },
        { msg: 'missing-state' }
      ]
    },
    { blockId: 'block:b1', sessionId: 'session:s1', sessionLabel: 'dev', blockLabel: 'term-1', cwd: '/Users/dev/app' }
  )
  assert.equal(parsedJson.length, 5)
  assert.equal(parsedJson[0].state, 'blocked')
  assert.equal(parsedJson[0].kind, 'permission')
  assert.equal(parsedJson[0].progress, 64)
  assert.equal(parsedJson[0].app, 'codex')
  assert.equal(parsedJson[1].state, 'working')
  assert.equal(parsedJson[2].state, 'done')
  assert.equal(parsedJson[3].state, 'error')
  assert.equal(parsedJson[3].kind, 'auth')
  assert.equal(parsedJson[4].state, 'idle')

  // 3. Colon-pair OSC 7501 payloads (key=val and key:val formats)
  const colonEq = main.parseRexProgramStatusRecords(
    'state=blocked:kind=question:progress=75:app=claude:title=Clarify:msg=Pick region',
    { blockId: 'block:b2', sessionId: 'session:s2' }
  )
  assert.equal(colonEq.length, 1)
  assert.equal(colonEq[0].state, 'blocked')
  assert.equal(colonEq[0].kind, 'question')
  assert.equal(colonEq[0].progress, 75)
  assert.equal(colonEq[0].app, 'claude')
  assert.equal(colonEq[0].msg, 'Pick region')

  const colonPair = main.parseRexProgramStatusRecords('state:working:progress:88:app:vite', { blockId: 'block:b3', sessionId: 'session:s3' })
  assert.equal(colonPair.length, 1)
  assert.equal(colonPair[0].state, 'working')
  assert.equal(colonPair[0].progress, 88)

  // 4. Malformed / invalid inputs rejected cleanly
  assert.deepEqual(main.parseRexProgramStatusRecords(null), [])
  assert.deepEqual(main.parseRexProgramStatusRecords(undefined), [])
  assert.deepEqual(main.parseRexProgramStatusRecords(12345), [])
  assert.deepEqual(main.parseRexProgramStatusRecords(''), [])
  assert.deepEqual(main.parseRexProgramStatusRecords('garbage:no_valid_state'), [])
  assert.deepEqual(main.parseRexProgramStatusRecords('state=working\x07evil'), [])
  assert.deepEqual(main.parseRexProgramStatusRecords('{bad json'), [])

  // 5. CLI anti-injection validation
  assert.equal(main.isValidRexId('block:01234567-89ab-cdef-0123-456789abcdef'), true)
  assert.equal(main.isValidRexId('session:dev_main.1'), true)
  assert.equal(main.isValidRexId('gpu-box'), true)
  assert.equal(main.isValidRexId('-S'), false)
  assert.equal(main.isValidRexId('--autostart=true'), false)
  assert.equal(main.isValidRexId('blk;rm -rf /'), false)
  assert.equal(main.isValidRexId('blk$(whoami)'), false)
  assert.equal(main.isValidRexId('blk`id`'), false)
  assert.equal(main.isValidRexId('blk|cat'), false)
  assert.equal(main.isValidRexId('blk\nnewline'), false)
  assert.equal(main.isValidRexId(''), false)

  // 6. PWD & program_resume_records parsing (no secret leakage)
  assert.equal(main.normalizeRexPwdPath('file:///Users/dev/work%20dir/app/'), '/Users/dev/work dir/app')
  assert.equal(main.normalizeRexPwdPath('/home/dev/repo/'), '/home/dev/repo')
  const resumeParsed = main.parseRexResumeRecords({
    records: [
      {
        program: 'claude',
        chosen: true,
        trusted: true,
        rule: 'claude',
        cwd: '/Users/dev/repo/',
        command: ['claude', '--secret-token=xyz'],
        env: ['API_KEY=secret'],
        owner: { pid: 100, name: 'claude' },
        reported_at: '2026-12-11T04:00:00Z'
      },
      {
        program: 'node',
        trusted: false,
        untrusted_reason: 'no_rule',
        command: ['node', 'server.js'],
        owner: { pid: 101, name: 'node' },
        reported_at: '2026-12-11T04:00:00Z'
      }
    ]
  })
  assert.equal(resumeParsed.trustedCount, 1)
  assert.equal(resumeParsed.totalCount, 2)
  assert.equal(resumeParsed.trusted, true)
  assert.equal(resumeParsed.rule, 'claude')
  assert.equal(resumeParsed.cwd, '/Users/dev/repo')

  // 7. Exact worker/block matching (no fuzzy guessing)
  const sampleBlocks = [
    { blockId: 'block:1', sessionId: 'session:1', label: 'ctx_99', cwd: '/Users/dev/ws/alpha', oscState: 'working' as const },
    { blockId: 'block:2', sessionId: 'session:1', label: 'shell', cwd: '/Users/dev/ws/beta', oscState: 'blocked' as const }
  ]
  assert.equal(main.matchWorkerToRexBlock({ id: 'w1', dispatchId: 'ctx_99', workspacePath: '/other' }, sampleBlocks)?.blockId, 'block:1')
  assert.equal(main.matchWorkerToRexBlock({ id: 'w2', workspacePath: '/Users/dev/ws/beta/' }, sampleBlocks)?.blockId, 'block:2')
  assert.equal(main.matchWorkerToRexBlock({ id: 'w3', workspacePath: '/Users/dev/ws/beta-extra' }, sampleBlocks), null)

  // 8. rsi-eval audit JSON parser + missing binary graceful null
  const parsedRsi = main.parseRsiEvalAuditJson({
    generated_at: '2026-12-11T04:00:00Z',
    fleet: {
      bot_count: 6,
      avg_controllability: 88.5,
      avg_efficiency: 84.2,
      avg_token_economy: 81.7,
      avg_composite: 86.4,
      hard_gate_violations_total: 0
    },
    telemetry: {
      orchestration_db: {
        bot_requests_total: 20,
        bot_requests_depth_le_2: 19
      }
    }
  })
  assert.equal(parsedRsi?.available, true)
  assert.equal(parsedRsi?.botCount, 6)
  assert.equal(parsedRsi?.controllability, 88.5)
  assert.equal(parsedRsi?.depthLe2Pct, 95)
  assert.equal(main.parseRsiEvalAuditJson(null), null)
  assert.equal(main.parseRsiEvalAuditJson({}), null)

  // Missing rsi-eval binary check (HOME pointed to empty tmpdir)
  const prevHome = process.env.HOME
  const fs = await import('node:fs/promises')
  const os = await import('node:os')
  const path = await import('node:path')
  const emptyHome = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-no-rsi-'))
  try {
    main.resetRsiEvalCacheForTests()
    process.env.HOME = emptyHome
    const missingRsi = await main.defaultRsiEvalRunner()
    assert.equal(missingRsi, null)
  } finally {
    process.env.HOME = prevHome
    main.resetRsiEvalCacheForTests()
    await fs.rm(emptyHome, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.7.0 integration: rexIntegration auto/on/off, silent zero-rex fallback, 5-host aggregation, rex capture --trim, token savings & hq.openRexSession', async () => {
  const mockCli: CliRunner = async (args) => {
    const key = args.slice(0, 3).join(' ')
    if (key === 'bot list --json') {
      return {
        bots: [
          { id: 'b1', name: 'Orion Copilot', agent: 'antigravity', chats: { count: 2 } },
          { id: 'b2', name: 'Alpha Delivery', agent: 'codex', chats: { count: 4 } }
        ]
      }
    }
    if (key === 'environment list --json') {
      return {
        environments: [
          { id: 'e1', name: 'gpu-box', endpoints: [{ endpoint: 'ws://100.64.0.10:6768' }] },
          { id: 'e2', name: 'build-1', endpoints: [{ endpoint: 'ws://100.64.0.11:6768' }] },
          { id: 'e3', name: 'build-2', endpoints: [{ endpoint: 'ws://100.64.0.12:6768' }] },
          { id: 'e4', name: 'qa-box', endpoints: [{ endpoint: 'ws://100.64.0.13:6768' }] }
        ]
      }
    }
    if (key === 'worktree ps --since') {
      return {
        worktrees: [
          { worktreeId: 'ws-local-1', repo: 'app', path: '/Users/dev/ws/local-app', branch: 'feat/rex', status: 'active', agents: [{ state: 'working', agent: 'codex' }], lastActivityAt: Date.now() }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list' && args.length === 3) {
      return {
        workers: [
          { dispatchId: 'ctx_local_1', state: 'working', liveness: 'live', agent: 'codex', terminal: 'term_local_1', workspace: 'ws-local-1' }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list' && args[3] === 'gpu-box') {
      return {
        workers: [
          { dispatchId: 'ctx_gpu_1', state: 'working', liveness: 'live', agent: 'codex', terminal: 'term_gpu_1', workspace: 'repo::/home/dev/gpu-app' }
        ]
      }
    }
    if (args[0] === 'terminal' && args[1] === 'read') {
      return { terminal: { status: 'active', tail: ['orca native line 1', 'orca native line 2'] } }
    }
    return null
  }
  const mockMetrics: MetricsRunner = async () => ({
    cpuPct: 22, ramPct: 40, ramUsedGb: 12, ramTotalGb: 32, diskPct: 45, diskFreeGb: 200, load1: 1.1, cores: 8, osName: 'Linux', gpu: null
  })

  // Case A: 'auto' with ZERO running Rex servers -> completely silent fallback, zero opsFeed/needsYou errors
  const hostNoRex = mockHost({ results: { 'settings.get': { settings: { rexIntegration: 'auto' } }, 'workspace.list': { workspaces: [] } } })
  let noRexProbedCount = 0
  const modNoRex = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, async () => true, async () => null, noopHubRelay, undefined, {
        rexProbeRunner: {
          async discoverHosts() { return [] },
          async probeHost() { noRexProbedCount += 1; return null }
        },
        rsiEvalRunner: async () => null
      }),
    deactivate: main.deactivate
  }
  const wNoRex = await mountWorker(modNoRex, { host: hostNoRex })
  try {
    const snapNoRex = await wNoRex.request('hq.getSnapshot')
    assert.ok(noRexProbedCount >= 1)
    assert.equal(snapNoRex.rex?.rexAvailable, false)
    assert.equal(snapNoRex.rex?.mode, 'auto')
    assert.equal(snapNoRex.rex?.enabledHosts, 0)
    assert.equal(snapNoRex.needsYou?.length ?? 0, 0)
    assert.equal(snapNoRex.opsFeed?.length ?? 0, 0)
    const inspOrcaFallback = await wNoRex.request('hq.inspectSession', {
      kind: 'worker',
      host: 'local',
      dispatchId: 'ctx_local_1',
      terminalId: 'term_local_1',
      workspacePath: '/Users/dev/ws/local-app'
    })
    assert.equal(inspOrcaFallback.captureSource, 'orca')
    assert.deepEqual(inspOrcaFallback.terminalTail, ['orca native line 1', 'orca native line 2'])
    assert.equal(inspOrcaFallback.openInRexSupported, false)
  } finally {
    await wNoRex.deactivate()
  }

  // Case B: 'off' mode -> skips ALL Rex probing and returns rexAvailable: false
  const hostOff = mockHost({ results: { 'settings.get': { settings: { rexIntegration: 'off' } }, 'workspace.list': { workspaces: [] } } })
  let offProbeCalled = false
  const modOff = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, async () => true, async () => null, noopHubRelay, undefined, {
        rexProbeRunner: {
          async discoverHosts() { offProbeCalled = true; return [] },
          async probeHost() { offProbeCalled = true; return null }
        },
        rsiEvalRunner: async () => { offProbeCalled = true; return null }
      }),
    deactivate: main.deactivate
  }
  const wOff = await mountWorker(modOff, { host: hostOff })
  try {
    const snapOff = await wOff.request('hq.getSnapshot')
    assert.equal(offProbeCalled, false, 'rexIntegration=off must skip all Rex and rsi-eval probes')
    assert.equal(snapOff.rex?.mode, 'off')
    assert.equal(snapOff.rex?.rexAvailable, false)
  } finally {
    await wOff.deactivate()
  }

  // Case C: Active 5-host Rex mesh, OSC 7501 blocked/working/error, trimmed capture + savings, and hq.openRexSession
  let rexModeSetting: 'on' | 'off' = 'on'
  let captureFailMode = false
  let gpuErrorCount = 0
  const hostActive = mockHost({
    results: {
      'settings.get': () => ({ settings: { rexIntegration: rexModeSetting, sshTargets: 'gpu-box=dev@100.64.0.10,build-1=dev@100.64.0.11,build-2=dev@100.64.0.12,qa-box=dev@100.64.0.13' } }),
      'workspace.list': { workspaces: [] }
    }
  })

  const openCalls: Array<{ hostId: string; sessionId?: string | null; blockId?: string | null }> = []
  const modActive = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, async () => true, async () => null, noopHubRelay, undefined, {
        rexProbeRunner: {
          async discoverHosts() {
            return [
              { label: 'gpu-box', endpointHost: '100.64.0.10' },
              { label: 'build-1', endpointHost: '100.64.0.11' },
              { label: 'build-2', endpointHost: '100.64.0.12' },
              { label: 'qa-box', endpointHost: '100.64.0.13' }
            ]
          },
          async probeHost({ hostId }) {
            if (hostId === 'local') {
              return {
                available: true,
                version: '1.0.1',
                sessionCount: 2,
                blockCount: 2,
                latencyMs: 6,
                restoreTrustedCount: 2,
                restoreTotalCount: 2,
                restorePct: 100,
                oscCounts: { working: 1, blocked: 1, done: 0, error: 0 },
                hasGuiClient: true,
                blocks: [
                  {
                    blockId: 'block:local-1',
                    sessionId: 'session:local-1',
                    sessionLabel: 'feat-rex',
                    label: 'ctx_local_1',
                    cwd: '/Users/dev/ws/local-app',
                    oscState: 'working',
                    oscProgress: 74,
                    oscApp: 'codex',
                    oscTitle: 'Rex Telemetry Build',
                    oscMsg: 'Compiling protocol bindings'
                  },
                  {
                    blockId: 'block:local-2',
                    sessionId: 'session:local-2',
                    sessionLabel: 'deploy-gate',
                    label: 'gate-pane',
                    cwd: '/Users/dev/ws/gate',
                    oscState: 'blocked',
                    oscKind: 'question',
                    oscApp: 'claude',
                    oscTitle: 'Confirm Region',
                    oscMsg: 'Deploy canary to us-west?'
                  }
                ],
                records: [
                  {
                    blockId: 'block:local-1',
                    blockLabel: 'ctx_local_1',
                    sessionId: 'session:local-1',
                    sessionLabel: 'feat-rex',
                    state: 'working',
                    progress: 74,
                    app: 'codex',
                    title: 'Rex Telemetry Build',
                    msg: 'Compiling protocol bindings',
                    cwd: '/Users/dev/ws/local-app'
                  },
                  {
                    blockId: 'block:local-2',
                    blockLabel: 'gate-pane',
                    sessionId: 'session:local-2',
                    sessionLabel: 'deploy-gate',
                    state: 'blocked',
                    kind: 'question',
                    app: 'claude',
                    title: 'Confirm Region',
                    msg: 'Deploy canary to us-west?',
                    cwd: '/Users/dev/ws/gate'
                  }
                ]
              }
            }
            const latMap: Record<string, number> = { 'gpu-box': 24, 'build-1': 18, 'build-2': 32, 'qa-box': 26 }
            const errCnt = hostId === 'gpu-box' ? gpuErrorCount : 0
            return {
              available: true,
              version: '1.0.1',
              sessionCount: 1,
              blockCount: 1,
              latencyMs: latMap[hostId] ?? 20,
              restoreTrustedCount: 1,
              restoreTotalCount: 2,
              restorePct: 50,
              oscCounts: { working: hostId === 'gpu-box' && errCnt === 0 ? 1 : 0, blocked: 0, done: hostId === 'qa-box' ? 1 : 0, error: errCnt },
              hasGuiClient: false,
              blocks: [
                {
                  blockId: `block:${hostId}-1`,
                  sessionId: `session:${hostId}-1`,
                  sessionLabel: hostId,
                  label: hostId === 'gpu-box' ? 'ctx_gpu_1' : 'shell',
                  cwd: hostId === 'gpu-box' ? '/home/dev/gpu-app' : `/home/dev/${hostId}`,
                  oscState: errCnt > 0 ? 'error' : (hostId === 'gpu-box' ? 'working' : 'idle'),
                  oscProgress: hostId === 'gpu-box' ? 58 : null,
                  oscTitle: hostId === 'gpu-box' ? 'CUDA Kernel' : 'Shell'
                }
              ],
              records: errCnt > 0
                ? [{ blockId: `block:${hostId}-1`, sessionId: `session:${hostId}-1`, state: 'error', title: 'CUDA OOM', msg: 'Out of memory' }]
                : []
            }
          },
          async captureBlock({ blockId }) {
            if (captureFailMode) return null
            return {
              lines: ['rex trimmed line 1', `rex trimmed output for ${blockId}`],
              rawBytes: 180,
              oscStatus: {
                blockId,
                sessionId: 'session:local-1',
                state: 'working',
                progress: 74,
                app: 'codex',
                title: 'Rex Telemetry Build',
                msg: 'Compiling protocol bindings'
              }
            }
          },
          async openSession(params) {
            openCalls.push({ hostId: params.hostId, sessionId: params.sessionId, blockId: params.blockId })
            return { opened: true, mode: 'client_action', detail: `Selected Rex session ${params.sessionId}` }
          }
        },
        rsiEvalRunner: async () => ({
          available: true,
          generatedAt: '2026-12-11T04:00:00Z',
          botCount: 6,
          controllability: 91.5,
          efficiency: 85.0,
          tokenEconomy: 83.2,
          composite: 88.4,
          hardGateViolations: 0,
          depthLe2Pct: 96.0
        })
      }),
    deactivate: main.deactivate
  }

  const wActive = await mountWorker(modActive, { host: hostActive })
  try {
    const snap1 = await wActive.request('hq.getSnapshot')
  assert.equal(snap1.rex?.rexAvailable, true)
  assert.equal(snap1.rex?.enabledHosts, 5)
  assert.equal(snap1.rex?.totalHosts, 5)
  assert.equal(snap1.rex?.totalSessions, 6)
  assert.equal(snap1.rex?.totalBlocks, 6)
  assert.equal(snap1.rex?.avgLatencyMs, 21)
  assert.equal(snap1.rex?.maxLatencyMs, 32)
  assert.equal(snap1.rex?.restoreTrustedCount, 6)
  assert.equal(snap1.rex?.restoreTotalCount, 10)
  assert.equal(snap1.rex?.restorePct, 60)
  assert.equal(snap1.rex?.waitAvoidedTurns, 1)
  assert.equal(snap1.rex?.rsiEval?.controllability, 91.5)

  // Verify worker-to-block correlation & OSC 7501 progress + needsYou mapping
  const localW = snap1.workers.find((w) => w.dispatchId === 'ctx_local_1' || w.id === 'ctx_local_1')
  assert.equal(localW?.rexBlockId, 'block:local-1')
  assert.equal(localW?.rexSessionId, 'session:local-1')
  assert.equal(localW?.rexOscState, 'working')
  assert.equal(localW?.progressPct, 74)
  assert.equal(localW?.progressSource, 'rex_osc7501')

  const rexNy = snap1.needsYou?.find((ny) => ny.id === 'rex-osc:local:block:local-2')
  assert.ok(rexNy, 'OSC 7501 blocked question must surface in needsYou')
  assert.equal(rexNy?.kind, 'item')
  assert.equal(rexNy?.rexSessionId, 'session:local-2')
  assert.equal(rexNy?.rexBlockId, 'block:local-2')
  assert.equal(rexNy?.rexOscKind, 'question')

  // Inspect prioritizes rex capture --trim
  const inspRex = await wActive.request('hq.inspectSession', {
    kind: 'worker',
    host: 'local',
    dispatchId: 'ctx_local_1',
    terminalId: 'term_local_1',
    workspacePath: '/Users/dev/ws/local-app'
  })
  assert.equal(inspRex.captureSource, 'rex')
  assert.equal(inspRex.rexBlockId, 'block:local-1')
  assert.equal(inspRex.rexSessionId, 'session:local-1')
  assert.equal(inspRex.openInRexSupported, true)
  assert.equal(inspRex.rexOscStatus?.app, 'codex')
  assert.deepEqual(inspRex.terminalTail, ['rex trimmed line 1', 'rex trimmed output for block:local-1'])
  assert.equal(inspRex.cliHint, 'rex capture -b block:local-1 --trim')

  // Seamless fallback to native Orca when rex capture fails
  captureFailMode = true
  const inspFallback = await wActive.request('hq.inspectSession', {
    kind: 'worker',
    host: 'local',
    dispatchId: 'ctx_local_1',
    terminalId: 'term_local_1',
    workspacePath: '/Users/dev/ws/local-app'
  })
  assert.equal(inspFallback.captureSource, 'orca')
  assert.deepEqual(inspFallback.terminalTail, ['orca native line 1', 'orca native line 2'])
  captureFailMode = false

  // Verify token savings accumulated + OSC error triggers opsFeed crit delta
  gpuErrorCount = 1
  const snap2 = await wActive.request('hq.refresh')
  assert.equal(snap2.rex?.capturesCount, 1)
  assert.ok((snap2.rex?.tokenSavingsPct ?? 0) >= 60, `Expected honest tokenSavingsPct >= 60, got ${snap2.rex?.tokenSavingsPct}`)
  assert.ok(snap2.opsFeed?.some((e) => e.severity === 'crit' && e.message.includes('REX OSC ERROR')), 'OSC error transition must emit crit opsFeed entry')

  // hq.openRexSession + validation + wallboard /api/open-rex-session
  const openOk = await wActive.request('hq.openRexSession', { host: 'local', sessionId: 'session:local-1', blockId: 'block:local-1' })
  assert.equal(openOk.opened, true)
  assert.equal(openOk.mode, 'client_action')
  assert.equal(openCalls.length, 1)

  const openBad = await wActive.request('hq.openRexSession', { host: 'local', sessionId: 'bad;rm -rf' })
  assert.equal(openBad.opened, false)
  assert.equal(openBad.mode, 'none')

  const wall = await wActive.request('hq.openFullscreenWall')
  assert.ok(wall.url)
  const wallToken = new URL(wall.url!).searchParams.get('token') || ''
  const wallPort = new URL(wall.url!).port
  const httpRes = await fetch(`http://127.0.0.1:${wallPort}/api/open-rex-session?token=${encodeURIComponent(wallToken)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ host: 'local', sessionId: 'session:local-2', blockId: 'block:local-2' })
  })
  const httpJson = (await httpRes.json()) as { opened?: boolean; mode?: string }
  assert.equal(httpJson.opened, true)
  assert.equal(httpJson.mode, 'client_action')

    // Toggle to 'off' mid-flight verifies clean fallback
    rexModeSetting = 'off'
    const snapOff2 = await wActive.request('hq.refresh')
    assert.equal(snapOff2.rex?.rexAvailable, false)
    assert.equal(snapOff2.rex?.mode, 'off')
  } finally {
    await wActive.deactivate()
  }
})

test('v0.7.0 Chrome 146 CDP dual-state E2E: State 1 (5-host Rex active, OSC 7501, RSI drawer, trimmed inspector) & State 2 (no Rex silent degradation)', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')

  const browserBin = await (async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser')
    for (const c of candidates) { try { await fs.access(c); return c } catch {} }
    return null
  })()
  if (!browserBin) {
    throw new Error('Headless Chromium/Chrome binary is required for v0.7.0 dual-state CDP verification')
  }

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const now = Date.now()
  const makeBaseHosts = (withRex: boolean) =>
    [
      { id: 'local', label: 'DEV-HOST', role: 'CONTROL PLANE', specs: '10C · 32GB · Linux', ep: 'local', sess: 3, blk: 4, lat: 5, rest: 100, osc: { working: 1, blocked: 1, done: 1, error: 0 } },
      { id: 'gpu-box', label: 'GPU-BOX', role: 'GPU COMPUTE NODE', specs: '32C · 128GB · Linux', ep: 'ws://100.64.0.10:6768', sess: 2, blk: 3, lat: 24, rest: 80, osc: { working: 1, blocked: 0, done: 1, error: 1 } },
      { id: 'build-1', label: 'BUILD-1', role: 'PAIRED COMPUTE NODE', specs: '16C · 64GB · Linux', ep: 'ws://100.64.0.11:6768', sess: 1, blk: 2, lat: 19, rest: 100, osc: { working: 1, blocked: 0, done: 1, error: 0 } },
      { id: 'build-2', label: 'BUILD-2', role: 'PAIRED COMPUTE NODE', specs: '16C · 64GB · Linux', ep: 'ws://100.64.0.12:6768', sess: 1, blk: 1, lat: 31, rest: 50, osc: { working: 0, blocked: 0, done: 1, error: 0 } },
      { id: 'qa-box', label: 'QA-BOX', role: 'PAIRED COMPUTE NODE', specs: '16C · 64GB · Linux', ep: 'ws://100.64.0.13:6768', sess: 1, blk: 1, lat: 27, rest: 100, osc: { working: 0, blocked: 0, done: 1, error: 0 } }
    ].map((x) => ({
      id: x.id,
      label: x.label,
      role: x.role,
      specs: x.specs,
      endpoint: x.ep,
      online: true,
      offlineSince: null,
      isControlPlane: x.id === 'local',
      activeWorkers: x.id === 'local' || x.id === 'gpu-box' || x.id === 'build-1' ? 1 : 0,
      totalWorkspaces: 1,
      metrics: {
        cpuPct: 30,
        ramPct: 45,
        ramUsedGb: 14.4,
        ramTotalGb: 32,
        diskPct: 48,
        diskFreeGb: 250,
        load1: 1.2,
        cores: 16,
        osName: 'Linux',
        gpu: x.id === 'gpu-box' ? { name: 'RTX 4090', utilPct: 68, tempC: 62, powerW: 280, vramUsedMiB: 12288, vramTotalMiB: 24576 } : null
      },
      rex: withRex
        ? {
            available: true,
            version: '1.0.1',
            sessionCount: x.sess,
            blockCount: x.blk,
            latencyMs: x.lat,
            restoreTrustedCount: x.rest === 100 ? 2 : 1,
            restoreTotalCount: 2,
            restorePct: x.rest,
            oscCounts: x.osc,
            hasGuiClient: x.id === 'local',
            blocks: [
              {
                blockId: `block:${x.id}-1`,
                sessionId: `session:${x.id}-1`,
                sessionLabel: x.id,
                label: 'worker-main',
                cwd: `/Users/dev/ws/${x.id}`,
                oscState: x.osc.blocked > 0 ? 'blocked' : x.osc.working > 0 ? 'working' : 'done',
                oscKind: x.osc.blocked > 0 ? 'permission' : null,
                oscProgress: x.osc.working > 0 ? 78 : null,
                oscApp: 'codex',
                oscTitle: `${x.label} Task`,
                oscMsg: x.osc.blocked > 0 ? 'Approve migration?' : 'Running checks'
              }
            ],
            records: x.osc.error > 0
              ? [{ blockId: `block:${x.id}-err`, sessionId: `session:${x.id}-err`, state: 'error', app: 'cargo', title: 'Build Failed', msg: 'Linker exited with code 1' }]
              : []
          }
        : null
    }))

  const activeRexSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'DEV-HOST',
    summary: { totalBots: 2, workingBots: 2, onlineHosts: 5, activeWorkers: 3, recentWorkers: 3, needsYouCount: 1 },
    hosts: makeBaseHosts(true),
    bots: [
      {
        id: 'b1', name: 'Orion Copilot', shortName: 'Orion', role: 'copilot', squad: 'command',
        botHost: 'local', primaryHost: 'local', secondaryHost: 'gpu-box', targetHosts: ['local', 'gpu-box'],
        agent: 'antigravity', state: 'working', chatsCount: 3, workspaceId: 'ws-b1',
        workspacePath: '/bots/orion', activeDispatchCount: 1, activeSessionTitle: 'Coordinate fleet',
        activeToolName: 'run_command', lastActivityAt: now - 1000, needsYouCount: 1, needsYouSummary: 'Approve migration?', progressPct: 78
      },
      {
        id: 'b2', name: 'Alpha Delivery', shortName: 'AlphaDel', role: 'delivery', squad: 'alpha',
        botHost: 'local', primaryHost: 'gpu-box', secondaryHost: 'build-1', targetHosts: ['local', 'gpu-box', 'build-1'],
        agent: 'codex', state: 'working', chatsCount: 2, workspaceId: 'ws-b2',
        workspacePath: '/bots/alpha', activeDispatchCount: 2, activeSessionTitle: 'Train GPU pipeline',
        activeToolName: 'edit_file', lastActivityAt: now - 2000, needsYouCount: 0, needsYouSummary: null, progressPct: 65
      }
    ],
    workers: [
      {
        id: 'w-local', title: 'feat-terminal-telemetry', branch: 'feat/v070', bot: 'Orion Copilot', host: 'local',
        agent: 'codex', state: 'working', sessionTitle: 'Wire OSC 7501 telemetry', activeToolName: 'edit_file',
        workspaceId: 'ws-w1', workspacePath: '/Users/dev/ws/local', lastActivityAt: now - 400, stalled: false,
        progressPct: 78, progressSource: 'rex_osc7501', rexBlockId: 'block:local-1', rexSessionId: 'session:local-1', rexOscState: 'working'
      },
      {
        id: 'w-gpu', title: 'cuda-eval-job', branch: 'feat/eval', bot: 'Alpha Delivery', host: 'gpu-box',
        agent: 'codex', state: 'working', sessionTitle: 'Run CUDA eval', activeToolName: 'run_command',
        workspaceId: 'ws-w2', workspacePath: '/Users/dev/ws/gpu-box', lastActivityAt: now - 600, stalled: false,
        progressPct: 65, progressSource: 'rex_osc7501', rexBlockId: 'block:gpu-box-1', rexSessionId: 'session:gpu-box-1', rexOscState: 'working'
      },
      {
        id: 'w-b1', title: 'ci-build-1', branch: 'feat/ci', bot: 'Alpha Delivery', host: 'build-1',
        agent: 'claude', state: 'working', sessionTitle: 'Package release', activeToolName: 'run_command',
        workspaceId: 'ws-w3', workspacePath: '/Users/dev/ws/build-1', lastActivityAt: now - 800, stalled: false,
        progressPct: 50, progressSource: 'rex_osc7501', rexBlockId: 'block:build-1-1', rexSessionId: 'session:build-1-1', rexOscState: 'working'
      }
    ],
    needsYou: [
      {
        id: 'rex-osc:local:block:local-1',
        kind: 'permission',
        number: null,
        bot: 'Orion Copilot',
        botId: 'b1',
        host: 'local',
        title: 'DEV-HOST Gate',
        question: 'Approve migration?',
        replyCount: 0,
        chatId: null,
        chatTitle: 'dev-main',
        workspaceId: 'ws-w1',
        workspacePath: '/Users/dev/ws/local',
        terminalId: null,
        updatedAt: now - 900,
        rexSessionId: 'session:local-1',
        rexBlockId: 'block:local-1',
        rexOscKind: 'permission'
      }
    ],
    events: [{ ts: now - 500, kind: 'system', message: 'CYBER HQ RADAR ONLINE · REX MESH LINKED' }],
    opsFeed: [{ id: 'op1', ts: now - 500, severity: 'warn', category: 'needs_you', message: 'NEED ME · Orion Copilot: DEV-HOST Gate', host: 'local' }],
    layout: { version: 1, sfxEnabled: false, squads: [], items: [{ kind: 'bot', botKey: 'Orion Copilot' }, { kind: 'bot', botKey: 'Alpha Delivery' }] },
    rex: {
      mode: 'auto',
      rexAvailable: true,
      enabledHosts: 5,
      totalHosts: 5,
      totalSessions: 8,
      totalBlocks: 11,
      avgLatencyMs: 21,
      maxLatencyMs: 31,
      restoreTrustedCount: 9,
      restoreTotalCount: 10,
      restorePct: 90,
      oscCounts: { working: 3, blocked: 1, done: 5, error: 1 },
      tokenSavingsPct: 84,
      capturedTrimBytes: 1420,
      estimatedRawBytes: 8800,
      waitAvoidedTurns: 12,
      capturesCount: 3,
      failOnlyCapturesCount: 1,
      hosts: [
        { hostId: 'local', label: 'DEV-HOST', available: true, version: '1.0.1', sessionCount: 3, blockCount: 4, latencyMs: 5, restorePct: 100, oscBlocked: 1, oscWorking: 1, oscError: 0 },
        { hostId: 'gpu-box', label: 'GPU-BOX', available: true, version: '1.0.1', sessionCount: 2, blockCount: 3, latencyMs: 24, restorePct: 80, oscBlocked: 0, oscWorking: 1, oscError: 1 },
        { hostId: 'build-1', label: 'BUILD-1', available: true, version: '1.0.1', sessionCount: 1, blockCount: 2, latencyMs: 19, restorePct: 100, oscBlocked: 0, oscWorking: 1, oscError: 0 },
        { hostId: 'build-2', label: 'BUILD-2', available: true, version: '1.0.1', sessionCount: 1, blockCount: 1, latencyMs: 31, restorePct: 50, oscBlocked: 0, oscWorking: 0, oscError: 0 },
        { hostId: 'qa-box', label: 'QA-BOX', available: true, version: '1.0.1', sessionCount: 1, blockCount: 1, latencyMs: 27, restorePct: 100, oscBlocked: 0, oscWorking: 0, oscError: 0 }
      ],
      rsiEval: {
        available: true,
        generatedAt: '2026-12-11T04:00:00Z',
        botCount: 6,
        controllability: 92.4,
        efficiency: 86.1,
        tokenEconomy: 84.0,
        composite: 89.2,
        hardGateViolations: 0,
        depthLe2Pct: 97.5
      }
    }
  }

  const inactiveRexSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'DEV-HOST',
    summary: { totalBots: 2, workingBots: 0, onlineHosts: 5, activeWorkers: 0, recentWorkers: 0, needsYouCount: 0 },
    hosts: makeBaseHosts(false).map((h) => ({ ...h, activeWorkers: 0 })),
    bots: [
      {
        id: 'b1', name: 'Orion Copilot', shortName: 'Orion', role: 'copilot', squad: 'command',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'antigravity', state: 'idle', chatsCount: 3, workspaceId: 'ws-b1',
        workspacePath: '/bots/orion', activeDispatchCount: 0, activeSessionTitle: null,
        activeToolName: null, lastActivityAt: now - 5000, needsYouCount: 0, needsYouSummary: null
      },
      {
        id: 'b2', name: 'Alpha Delivery', shortName: 'AlphaDel', role: 'delivery', squad: 'alpha',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'codex', state: 'idle', chatsCount: 2, workspaceId: 'ws-b2',
        workspacePath: '/bots/alpha', activeDispatchCount: 0, activeSessionTitle: null,
        activeToolName: null, lastActivityAt: now - 5000, needsYouCount: 0, needsYouSummary: null
      }
    ],
    workers: [],
    needsYou: [],
    events: [{ ts: now - 500, kind: 'system', message: 'CYBER HQ RADAR ONLINE · LINKED TO ORCA MESH' }],
    opsFeed: [],
    layout: { version: 1, sfxEnabled: false, squads: [], items: [{ kind: 'bot', botKey: 'Orion Copilot' }, { kind: 'bot', botKey: 'Alpha Delivery' }] },
    rex: {
      mode: 'off',
      rexAvailable: false,
      enabledHosts: 0,
      totalHosts: 5,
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

  let currentSnapMode: 'active' | 'off' = 'active'
  const srv = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0]
    if (p === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(currentSnapMode === 'active' ? activeRexSnap : inactiveRexSnap))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  const srvPort = (srv.address() as { port: number }).port
  const uDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-v070-cdp-'))
  const sess = await openHeadlessCdpSession(browserBin, uDir).catch(async (err) => {
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = sess

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__pageErrors = [];
        window.__consoleErrors = [];
        window.__openRexCalls = [];
        window.addEventListener('error', (e) => window.__pageErrors.push(String(e.message || e.error || e)));
        const origErr = console.error;
        console.error = (...args) => { window.__consoleErrors.push(args.map(String).join(' ')); origErr.apply(console, args); };
        window.__hqListeners = {};
        window.orca = {
          plugin: {
            on(ev, fn) { window.__hqListeners[ev] = fn; },
            async request(name, payload) {
              if (name === 'hq.getSnapshot') {
                const r = await fetch('/mock-snap');
                const j = await r.json();
                window.__lastMockSnap = j;
                return j;
              }
              if (name === 'hq.inspectSession') {
                return {
                  ok: true,
                  kind: 'worker',
                  host: payload?.host || 'local',
                  title: payload?.title || 'feat-terminal-telemetry',
                  state: 'working',
                  agent: 'codex',
                  botName: 'Orion Copilot',
                  branch: 'feat/v070',
                  workspaceId: 'ws-w1',
                  workspacePath: '/Users/dev/ws/local',
                  dispatchId: 'ctx_local_1',
                  reason: 'live_remote',
                  reasonText: 'Live session telemetry.',
                  pairedLocally: true,
                  worktreeExists: true,
                  workerShow: null,
                  terminalTail: ['[rex --trim] build step 1', '[rex --trim] 100% ready'],
                  terminalStatus: 'working',
                  botChats: [],
                  needsYouItems: [],
                  cliHint: 'rex capture -b block:local-1 --trim',
                  rexBlockId: payload?.rexBlockId || 'block:local-1',
                  rexSessionId: payload?.rexSessionId || 'session:local-1',
                  rexHost: payload?.host || 'local',
                  captureSource: 'rex',
                  openInRexSupported: true,
                  rexOscStatus: {
                    blockId: 'block:local-1',
                    sessionId: 'session:local-1',
                    state: 'working',
                    progress: 78,
                    app: 'codex',
                    title: 'Terminal Telemetry Build',
                    msg: 'Compiling protocol bindings'
                  }
                };
              }
              if (name === 'hq.openRexSession') {
                window.__openRexCalls.push(payload);
                return { opened: true, mode: 'client_action', detail: 'Selected Rex session' };
              }
              return { ok: true };
            }
          }
        };
      `
    })

    // STATE 1: Rex Active (5 hosts, OSC 7501 blocked + working + error, RSI metrics)
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `http://127.0.0.1:${srvPort}/` })
    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', { expression: `document.querySelectorAll('.host-pod').length`, returnByValue: true })
      if (Number((chk.result as { value?: number })?.value || 0) >= 5) break
      await new Promise((r) => setTimeout(r, 50))
    }
    await new Promise((r) => setTimeout(r, 150))

    const state1 = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        document.querySelector('[data-view-mode="command-os"]')?.click();
        await new Promise((r) => setTimeout(r, 80));
        const effBtn = document.getElementById('rexEffBtn');
        const effRect = effBtn.getBoundingClientRect();
        const tacRects = Array.from(document.querySelectorAll('.tac-right > *')).map((el) => el.getBoundingClientRect());
        const tacTops = tacRects.map((r) => Math.round(r.top));
        const tacSingleRow = Math.max(...tacTops) - Math.min(...tacTops) <= 4;
        const hostPills = document.querySelectorAll('.rex-host-pill').length;
        const workerPills = document.querySelectorAll('.rex-worker-pill').length;
        const needMeVal = document.getElementById('kpiNeedsYou')?.textContent?.trim();
        const docSH1920 = document.documentElement.scrollHeight;
        const innerH1920 = window.innerHeight;

        // Open Alert Desk and inspect Rex OSC 7501 cards
        document.querySelector('[data-cmd-tab="alerts"]').click();
        await new Promise((r) => setTimeout(r, 60));
        const alertHtml = document.getElementById('alertDeskView')?.innerHTML || '';
        const hasOscBadge = alertHtml.includes('[OSC 7501]');
        const hasOpenRexAlertBtn = Boolean(document.querySelector('#alertDeskView [data-ad-action="open-rex"]'));
        document.querySelector('[data-cmd-tab="jobs"]').click();

        // Open Rex & RSI Effectiveness Drawer
        effBtn.click();
        await new Promise((r) => setTimeout(r, 80));
        const drawerOpen = document.getElementById('rexDrawerOverlay')?.classList.contains('open');
        const drawerTxt = document.getElementById('rexDrawerBody')?.innerText || '';
        const meshRows = document.querySelectorAll('.rex-mesh-table tbody tr').length;
        document.getElementById('rexDrawerCloseBtn').click();
        const drawerClosed = !document.getElementById('rexDrawerOverlay')?.classList.contains('open');

        // Open Session Inspector on Rex-matched worker
        document.querySelector('.worker-slot .ws-inspect')?.click();
        await new Promise((r) => setTimeout(r, 140));
        const siHtml = document.getElementById('siBody')?.innerHTML || '';
        const openRexBtn = document.querySelector('#siFooter [data-si-action="open-rex"]');
        if (openRexBtn) openRexBtn.click();
        await new Promise((r) => setTimeout(r, 60));
        document.getElementById('siCloseBtn')?.click();

        return {
          effDisplay: getComputedStyle(effBtn).display,
          effText: effBtn.textContent?.trim(),
          effWidth: effRect.width,
          tacSingleRow,
          hostPills,
          workerPills,
          needMeVal,
          docSH1920,
          innerH1920,
          hasOscBadge,
          hasOpenRexAlertBtn,
          drawerOpen,
          drawerHasRedline: drawerTxt.includes('>= 80 REDLINE PASS'),
          drawerHasTokenSavings: drawerTxt.includes('-84%'),
          drawerHasRestore: drawerTxt.includes('90%'),
          drawerHasRtt: drawerTxt.includes('21 ms'),
          meshRows,
          drawerClosed,
          hasCapBadge: siHtml.includes('CAPTURE SOURCE: REX --TRIM'),
          hasOscBanner: siHtml.includes('REX OSC 7501'),
          hasOpenInRexBtn: Boolean(openRexBtn),
          openRexCalls: window.__openRexCalls.length,
          pageErrors: window.__pageErrors,
          consoleErrors: window.__consoleErrors
        };
      })()`
    })).result as { value: any }).value

    assert.notEqual(state1.effDisplay, 'none', '#rexEffBtn must be visible when Rex is active')
    assert.ok(state1.effWidth > 20, '#rexEffBtn must have non-zero width')
    assert.ok(state1.effText?.includes('REX -84% TOK'), `Expected token savings pill, got ${state1.effText}`)
    assert.equal(state1.tacSingleRow, true, '.tac-right must remain single-row at 1920x1080 with #rexEffBtn')
    assert.equal(state1.hostPills, 5, 'All 5 Rex hosts must render .rex-host-pill')
    assert.ok(state1.workerPills >= 3, 'Matched workers must render [REX] tag')
    assert.equal(state1.needMeVal, '1', 'OSC 7501 blocked must populate NEED ME KPI')
    assert.ok(state1.docSH1920 <= state1.innerH1920 + 1, `1920x1080 FIT SCREEN overflow: ${state1.docSH1920} > ${state1.innerH1920}`)
    assert.equal(state1.hasOscBadge, true, 'Alert Desk must show [OSC 7501] badge')
    assert.equal(state1.hasOpenRexAlertBtn, true, 'Alert Desk must show REX.APP jump button')
    assert.equal(state1.drawerOpen, true)
    assert.equal(state1.drawerHasRedline, true, 'Drawer must show >= 80 REDLINE PASS badge')
    assert.equal(state1.drawerHasTokenSavings, true)
    assert.equal(state1.drawerHasRestore, true)
    assert.equal(state1.drawerHasRtt, true)
    assert.equal(state1.meshRows, 5, 'Drawer must render 5-host Rex mesh table')
    assert.equal(state1.drawerClosed, true)
    assert.equal(state1.hasCapBadge, true, 'Inspector must render CAPTURE SOURCE: REX --TRIM')
    assert.equal(state1.hasOscBanner, true, 'Inspector must render REX OSC 7501 status banner')
    assert.equal(state1.hasOpenInRexBtn, true, 'Inspector footer must render OPEN IN REX.APP button')
    assert.equal(state1.openRexCalls, 1)
    assert.deepEqual(state1.pageErrors, [])
    assert.deepEqual(state1.consoleErrors, [])

    // Also verify 1280x800 FIT SCREEN + single-row .tac-right
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 120))
    const eval1280 = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        document.getElementById('zoomAutoBtn')?.click();
        const tacRects = Array.from(document.querySelectorAll('.tac-right > *')).map((el) => el.getBoundingClientRect());
        const tacTops = tacRects.map((r) => Math.round(r.top));
        return {
          docSH: document.documentElement.scrollHeight,
          innerH: window.innerHeight,
          tacSingleRow: Math.max(...tacTops) - Math.min(...tacTops) <= 4
        };
      })()`
    })).result as { value: any }).value
    assert.ok(eval1280.docSH <= eval1280.innerH + 1, `1280x800 FIT SCREEN overflow: ${eval1280.docSH} > ${eval1280.innerH}`)
    assert.equal(eval1280.tacSingleRow, true, '.tac-right must remain single-row at 1280x800 with #rexEffBtn')

    // STATE 2: No Rex / rexIntegration: 'off' Graceful Degradation
    currentSnapMode = 'off'
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    const state2 = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const res = await fetch('/mock-snap');
        const nextSnap = await res.json();
        window.__hqListeners['hq.snapshot'](nextSnap);
        await new Promise((r) => setTimeout(r, 120));
        const effBtn = document.getElementById('rexEffBtn');
        const containers = ['tacticalBar', 'brainBay', 'computeBay', 'alertDeskView', 'opsFeedView'];
        const leakedRexText = containers.filter((id) => {
          const txt = document.getElementById(id)?.innerText || '';
          return /\\brex\\b/i.test(txt);
        });
        const tacRects = Array.from(document.querySelectorAll('.tac-right > *')).map((el) => el.getBoundingClientRect());
        const tacTops = tacRects.map((r) => Math.round(r.top));
        return {
          effDisplay: getComputedStyle(effBtn).display,
          effOffsetW: effBtn.offsetWidth,
          hostPills: document.querySelectorAll('.rex-host-pill').length,
          workerPills: document.querySelectorAll('.rex-worker-pill').length,
          readiness: document.getElementById('readinessPill')?.textContent?.trim(),
          hasDefcon: document.body.classList.contains('has-defcon'),
          leakedRexText,
          tacSingleRow: Math.max(...tacTops) - Math.min(...tacTops) <= 4,
          pageErrors: window.__pageErrors,
          consoleErrors: window.__consoleErrors
        };
      })()`
    })).result as { value: any }).value

    assert.equal(state2.effDisplay, 'none', '#rexEffBtn must be display:none when Rex is off/unavailable')
    assert.equal(state2.effOffsetW, 0, '#rexEffBtn offsetWidth must be 0 when inactive')
    assert.equal(state2.hostPills, 0, '0 .rex-host-pill when Rex is inactive')
    assert.equal(state2.workerPills, 0, '0 .rex-worker-pill when Rex is inactive')
    assert.equal(state2.readiness, 'NOMINAL', 'Readiness must stay NOMINAL with 0 DEFCON false alarms')
    assert.equal(state2.hasDefcon, false)
    assert.deepEqual(state2.leakedRexText, [], `Zero Rex text allowed when inactive, found in: ${state2.leakedRexText.join(',')}`)
    assert.equal(state2.tacSingleRow, true, '.tac-right must remain single-row when Rex is inactive')
    assert.deepEqual(state2.pageErrors, [])
    assert.deepEqual(state2.consoleErrors, [])
  } finally {
    await sess.close()
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.7.0 R1: SSH injection & host validation, GUI app client filter, block-only openSession, single captureBlock attempt & Alert Desk parity', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')

  // 1. SSH target anti-injection + `--` separator + `runRexCliText` rejection
  assert.equal(main.isValidSshTarget('dev@100.64.0.10'), true)
  assert.equal(main.isValidSshTarget('gpu-box'), true)
  assert.equal(main.isValidSshTarget('-Jevil.host'), false)
  assert.equal(main.isValidSshTarget('-F.sshconfig'), false)
  assert.equal(main.isValidSshTarget('-D1080'), false)
  assert.equal(main.isValidSshTarget('host;id'), false)
  assert.equal(main.isValidSshTarget(''), false)

  assert.equal(main.buildRexSshExecArgs('-Jevil.host', ['whoami', '--json']), null)
  const validSsh = main.buildRexSshExecArgs('dev@100.64.0.10', ['whoami', '--json'])
  assert.ok(validSsh)
  const ddIdx = validSsh!.args.indexOf('--')
  assert.ok(ddIdx >= 0, 'SSH args must include -- before target')
  assert.equal(validSsh!.args[ddIdx + 1], 'dev@100.64.0.10')

  const rejectedSshOut = await main.runRexCliText(['whoami', '--json'], {
    isLocal: false,
    sshTarget: '-Jevil.host'
  })
  assert.equal(rejectedSshOut, null)

  // 2. isRexGuiClient: only kind === 'app' && connection_state !== 'lost'
  assert.equal(main.isRexGuiClient({ info: { kind: 'agent' }, connection_state: 'connected' }), false)
  assert.equal(main.isRexGuiClient({ info: { kind: 'cli' }, connection_state: 'connected' }), false)
  assert.equal(main.isRexGuiClient({ info: { kind: 'other' }, connection_state: 'connected' }), false)
  assert.equal(main.isRexGuiClient({ info: { kind: 'app' }, connection_state: 'lost' }), false)
  assert.equal(main.isRexGuiClient({ info: { kind: 'app' } }), true)
  assert.equal(main.isRexGuiClient({ info: { kind: 'app' }, connection_state: 'connected' }), true)

  // 3. Synthetic REX_BIN verifies probeHost GUI client filter + block-only openSession focus
  const tmpBinDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-rex-r1-'))
  const fakeRexImpl = path.join(tmpBinDir, 'rex-impl.cjs')
  const fakeRexPath = path.join(tmpBinDir, 'rex')
  const rexCallsLog = path.join(tmpBinDir, 'calls.log')
  const prevRexBin = process.env.REX_BIN
  const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
  try {
    await fs.writeFile(
      fakeRexImpl,
      `const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(rexCallsLog)}, JSON.stringify(args) + '\\n');
const joined = args.join(' ');
if (joined.includes('whoami --json')) {
  console.log(JSON.stringify({ rex_version: '1.0.1', session_count: 0 }));
} else if (joined.includes('ls --json') && !joined.includes('client')) {
  console.log(JSON.stringify({ sessions: [] }));
} else if (joined.includes('client ls --json')) {
  const mode = process.env.FAKE_CLIENT_MODE || 'agent-only';
  if (mode === 'agent-only') {
    console.log(JSON.stringify({ clients: [{ client_id: 'client:ag1', info: { kind: 'agent' }, connection_state: 'connected' }, { client_id: 'client:cli1', info: { kind: 'cli' }, connection_state: 'connected' }] }));
  } else {
    console.log(JSON.stringify({ clients: [{ client_id: 'client:ag1', info: { kind: 'agent' }, connection_state: 'connected' }, { client_id: 'client:app1', info: { kind: 'app' } }] }));
  }
} else if (joined.includes('focus block:b9')) {
  console.log('ok');
} else {
  console.log('{}');
}
`,
      'utf8'
    )
    await fs.writeFile(
      fakeRexPath,
      `#!/bin/sh\nexec ${shellQuote(process.execPath)} ${shellQuote(fakeRexImpl)} "$@"\n`,
      { mode: 0o755 }
    )
    process.env.REX_BIN = fakeRexPath

    process.env.FAKE_CLIENT_MODE = 'agent-only'
    const probeAgentOnly = await main.defaultRexProbeRunner.probeHost({ hostId: 'local', isLocal: true })
    assert.equal(probeAgentOnly?.hasGuiClient, false, 'kind=agent must not be counted as GUI client')

    process.env.FAKE_CLIENT_MODE = 'with-app'
    const probeWithApp = await main.defaultRexProbeRunner.probeHost({ hostId: 'local', isLocal: true })
    assert.equal(probeWithApp?.hasGuiClient, true, 'kind=app with omitted connection_state must count as GUI client')

    await fs.writeFile(rexCallsLog, '', 'utf8')
    const blockOnlyOpen = await main.defaultRexProbeRunner.openSession!({
      hostId: 'local',
      isLocal: true,
      blockId: 'block:b9'
    })
    assert.equal(blockOnlyOpen.opened, true)
    assert.equal(blockOnlyOpen.mode, 'client_action')
    const loggedCalls = (await fs.readFile(rexCallsLog, 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as string[])
    const focusCall = loggedCalls.find((c) => c.includes('focus') && c.includes('block:b9'))
    assert.ok(focusCall, 'Block-only openSession must invoke rex focus <blockId>')
    assert.ok(focusCall!.includes('-C') && focusCall!.includes('client:app1'), 'Must target kind=app client, never kind=agent')
  } finally {
    if (prevRexBin === undefined) delete process.env.REX_BIN
    else process.env.REX_BIN = prevRexBin
    delete process.env.FAKE_CLIENT_MODE
    await fs.rm(tmpBinDir, { recursive: true, force: true }).catch(() => {})
  }

  // 4. Worker + Wallboard HTTP: -Jevil.host rejected with 400 (zero captureBlock/openSession calls) AND single captureBlock attempt
  let captureCalls = 0
  let openCalls = 0
  const host = mockHost({
    results: {
      'settings.get': { settings: { rexIntegration: 'on' } },
      'workspace.list': { workspaces: [] }
    }
  })
  const mockCli: CliRunner = async (args) => {
    const k = args.slice(0, 3).join(' ')
    if (k === 'bot list --json') return { bots: [{ id: 'b1', name: 'Orion Copilot', agent: 'codex' }] }
    if (k === 'environment list --json') return { environments: [] }
    if (k === 'worktree ps --since') {
      return {
        worktrees: [{ worktreeId: 'ws-1', repo: 'app', path: '/Users/dev/ws/r1', branch: 'main', status: 'active', agents: [{ state: 'working', agent: 'codex' }], lastActivityAt: Date.now() }]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list') {
      return { workers: [{ dispatchId: 'ctx_r1', state: 'working', liveness: 'live', agent: 'codex', terminal: 'term_r1', workspace: 'ws-1' }] }
    }
    if (args[0] === 'terminal' && args[1] === 'read') {
      return { terminal: { status: 'active', tail: [] } }
    }
    return null
  }
  const mockMetrics: MetricsRunner = async () => ({
    cpuPct: 10, ramPct: 30, ramUsedGb: 8, ramTotalGb: 32, diskPct: 40, diskFreeGb: 100, load1: 0.5, cores: 8, osName: 'Linux', gpu: null
  })
  const mod = {
    default: (orca: Parameters<typeof main.default>[0]) =>
      main.default(orca, mockCli, mockMetrics, undefined, async () => true, async () => null, noopHubRelay, undefined, {
        rexProbeRunner: {
          async discoverHosts() { return [] },
          async probeHost({ hostId }) {
            if (hostId !== 'local') return null
            return {
              available: true,
              version: '1.0.1',
              sessionCount: 1,
              blockCount: 1,
              latencyMs: 5,
              restoreTrustedCount: 1,
              restoreTotalCount: 1,
              restorePct: 100,
              oscCounts: { working: 1, blocked: 0, done: 0, error: 0 },
              hasGuiClient: true,
              blocks: [{ blockId: 'block:r1', sessionId: 'session:r1', label: 'ctx_r1', cwd: '/Users/dev/ws/r1', oscState: 'working' }],
              records: []
            }
          },
          async captureBlock() {
            captureCalls += 1
            return null
          },
          async openSession() {
            openCalls += 1
            return { opened: true, mode: 'client_action', detail: 'ok' }
          }
        },
        rsiEvalRunner: async () => null
      }),
    deactivate: main.deactivate
  }

  const worker = await mountWorker(mod, { host })
  try {
    await worker.request('hq.getSnapshot')

    // Single captureBlock attempt when both captureBlock and terminal read return empty
    captureCalls = 0
    const emptyInsp = await worker.request('hq.inspectSession', {
      kind: 'worker',
      host: 'local',
      dispatchId: 'ctx_r1',
      terminalId: 'term_r1',
      workspacePath: '/Users/dev/ws/r1',
      rexBlockId: 'block:r1'
    })
    assert.equal(captureCalls, 1, 'captureBlock must be attempted at most once per inspect request')
    assert.equal(emptyInsp.terminalTail.length, 0)

    // Invalid leading-dash host rejected cleanly over IPC & HTTP 400
    captureCalls = 0
    openCalls = 0
    const badIpcOpen = await worker.request('hq.openRexSession', { host: '-Jevil.host', sessionId: 'session:s1', blockId: 'block:b1' })
    assert.equal(badIpcOpen.opened, false)
    assert.equal(badIpcOpen.mode, 'none')
    assert.equal(openCalls, 0)

    const badIpcInsp = await worker.request('hq.inspectSession', { kind: 'worker', host: '-Jevil.host', rexBlockId: 'block:b1' })
    assert.equal(badIpcInsp.ok, false)
    assert.equal(captureCalls, 0)

    const wall = await worker.request('hq.openFullscreenWall')
    const wallToken = new URL(wall.url!).searchParams.get('token') || ''
    const wallPort = new URL(wall.url!).port

    const httpOpenRes = await fetch(`http://127.0.0.1:${wallPort}/api/open-rex-session?token=${encodeURIComponent(wallToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: '-Jevil.host', sessionId: 'session:s1', blockId: 'block:b1' })
    })
    assert.equal(httpOpenRes.status, 400)
    assert.equal(openCalls, 0)

    const httpInspRes = await fetch(`http://127.0.0.1:${wallPort}/api/inspect-session?token=${encodeURIComponent(wallToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'worker', host: '-Jevil.host', rexBlockId: 'block:b1' })
    })
    assert.equal(httpInspRes.status, 400)
    assert.equal(captureCalls, 0)
  } finally {
    await worker.deactivate()
  }

  // 5. Chrome 146 CDP Nit verification: tabAlertsCnt parity (duplicate records + block-only error) & inspect-worker Rex forwarding
  const browserBin = await (async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser')
    for (const c of candidates) { try { await fs.access(c); return c } catch {} }
    return null
  })()
  if (!browserBin) {
    throw new Error('Headless Chromium/Chrome binary is required for v0.7.0 R1 CDP verification')
  }

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const now = Date.now()
  const r1Snap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'DEV-HOST',
    summary: { totalBots: 1, workingBots: 0, onlineHosts: 1, activeWorkers: 0, recentWorkers: 1, needsYouCount: 0 },
    hosts: [
      {
        id: 'local', label: 'DEV-HOST', role: 'CONTROL PLANE', specs: '10C · 32GB · Linux',
        endpoint: 'local', online: true, offlineSince: null, isControlPlane: true, activeWorkers: 0, totalWorkspaces: 1,
        metrics: { cpuPct: 20, ramPct: 40, ramUsedGb: 12, ramTotalGb: 32, diskPct: 45, diskFreeGb: 200, load1: 0.9, cores: 10, osName: 'Linux', gpu: null },
        rex: {
          available: true,
          version: '1.0.1',
          sessionCount: 2,
          blockCount: 2,
          latencyMs: 4,
          restoreTrustedCount: 2,
          restoreTotalCount: 2,
          restorePct: 100,
          oscCounts: { working: 0, blocked: 0, done: 0, error: 2 },
          hasGuiClient: true,
          blocks: [
            { blockId: 'block:err-rec', sessionId: 'session:err-1', sessionLabel: 's1', label: 'b1', cwd: '/Users/dev/ws/e1', oscState: 'error', oscTitle: 'Rec Error', oscMsg: 'Failed step' },
            { blockId: 'block:err-blk', sessionId: 'session:err-2', sessionLabel: 's2', label: 'b2', cwd: '/Users/dev/ws/e2', oscState: 'error', oscTitle: 'Block-Only Error', oscMsg: 'Crash in block' }
          ],
          records: [
            { blockId: 'block:err-rec', sessionId: 'session:err-1', sessionLabel: 's1', state: 'error', title: 'Rec Error', msg: 'Failed step 1' },
            { blockId: 'block:err-rec', sessionId: 'session:err-1', sessionLabel: 's1', state: 'error', title: 'Rec Error', msg: 'Failed step 2 (same block)' }
          ]
        }
      }
    ],
    bots: [
      {
        id: 'b1', name: 'Orion Copilot', shortName: 'Orion', role: 'copilot', squad: 'command',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'codex', state: 'idle', chatsCount: 1, workspaceId: 'ws-b1', workspacePath: '/bots/orion',
        activeDispatchCount: 0, activeSessionTitle: null, activeToolName: null, lastActivityAt: now - 5000, needsYouCount: 0, needsYouSummary: null
      }
    ],
    workers: [
      {
        id: 'w-failed-rex', title: 'failed-rex-worker', branch: 'feat/err', bot: 'Orion Copilot', host: 'local',
        agent: 'codex', state: 'failed', sessionTitle: 'Failed build job', activeToolName: null,
        workspaceId: 'ws-e1', workspacePath: '/Users/dev/ws/e1', lastActivityAt: now - 1000, stalled: false,
        rexBlockId: 'block:err-rec', rexSessionId: 'session:err-1', rexOscState: 'error'
      }
    ],
    needsYou: [],
    events: [{ ts: now - 500, kind: 'system', message: 'CYBER HQ RADAR ONLINE' }],
    opsFeed: [],
    layout: { version: 1, sfxEnabled: false, squads: [], items: [{ kind: 'bot', botKey: 'Orion Copilot' }] },
    rex: {
      mode: 'on',
      rexAvailable: true,
      enabledHosts: 1,
      totalHosts: 1,
      totalSessions: 2,
      totalBlocks: 2,
      avgLatencyMs: 4,
      maxLatencyMs: 4,
      restoreTrustedCount: 2,
      restoreTotalCount: 2,
      restorePct: 100,
      oscCounts: { working: 0, blocked: 0, done: 0, error: 2 },
      tokenSavingsPct: 75,
      capturedTrimBytes: 400,
      estimatedRawBytes: 1600,
      waitAvoidedTurns: 4,
      capturesCount: 1,
      failOnlyCapturesCount: 1,
      hosts: [{ hostId: 'local', label: 'DEV-HOST', available: true, version: '1.0.1', sessionCount: 2, blockCount: 2, latencyMs: 4, restorePct: 100, oscBlocked: 0, oscWorking: 0, oscError: 2 }],
      rsiEval: null
    }
  }

  const srv = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0]
    if (p === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(r1Snap))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  const srvPort = (srv.address() as { port: number }).port
  const uDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-v070-r1-cdp-'))
  const sess = await openHeadlessCdpSession(browserBin, uDir).catch(async (err) => {
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = sess

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__inspectPayloads = [];
        window.orca = {
          plugin: {
            on() {},
            async request(name, payload) {
              if (name === 'hq.getSnapshot') {
                const r = await fetch('/mock-snap');
                const j = await r.json();
                window.__lastMockSnap = j;
                return j;
              }
              if (name === 'hq.inspectSession') {
                window.__inspectPayloads.push(payload);
                return { ok: true, kind: 'worker', host: 'local', title: 'failed-rex-worker', state: 'failed', reason: 'archived_worktree', reasonText: 'Failed', terminalTail: [], botChats: [] };
              }
              return { ok: true };
            }
          }
        };
      `
    })
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `http://127.0.0.1:${srvPort}/` })
    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', { expression: `document.querySelectorAll('.host-pod').length`, returnByValue: true })
      if (Number((chk.result as { value?: number })?.value || 0) >= 1) break
      await new Promise((r) => setTimeout(r, 50))
    }
    await new Promise((r) => setTimeout(r, 150))

    const r1Cdp = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        document.querySelector('[data-view-mode="command-os"]')?.click();
        await new Promise((r) => setTimeout(r, 80));
        document.querySelector('[data-cmd-tab="alerts"]').click();
        await new Promise((r) => setTimeout(r, 60));
        const tabCnt = Number(document.getElementById('tabAlertsCnt')?.textContent?.trim() || -1);
        const renderedCards = document.querySelectorAll('#alertDeskView .alert-card').length;
        document.querySelector('#alertDeskView [data-ad-action="inspect-worker"]')?.click();
        await new Promise((r) => setTimeout(r, 60));
        return {
          tabCnt,
          renderedCards,
          inspectPayload: window.__inspectPayloads[0] || null
        };
      })()`
    })).result as { value: any }).value

    assert.equal(r1Cdp.tabCnt, r1Cdp.renderedCards, 'tabAlertsCnt must match rendered Alert Desk card count exactly')
    assert.equal(r1Cdp.renderedCards, 3, 'Expected 2 deduplicated Rex error cards + 1 failed worker card = 3')
    assert.equal(r1Cdp.inspectPayload?.rexBlockId, 'block:err-rec', 'inspect-worker must forward rexBlockId')
    assert.equal(r1Cdp.inspectPayload?.rexSessionId, 'session:err-1', 'inspect-worker must forward rexSessionId')
  } finally {
    await sess.close()
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.8.0 unit & backend: sanitizeRexTailLines, probeHost severity-sorted tail capture + fail tolerance, sessions, collectHqSnapshot honest savings & hub-relay.mjs', async () => {
  const fs = await import('node:fs/promises')
  const os = await import('node:os')
  const path = await import('node:path')
  const { spawn } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')

  // 1. sanitizeRexTailLines & redactRexSecrets: 7-bit + 8-bit ANSI strip before redaction, env vars, embedded URL creds, <= 160 chars
  assert.deepEqual(main.sanitizeRexTailLines(null), [])
  assert.deepEqual(main.sanitizeRexTailLines('   \n\n\x1b[0m   \r\n'), [])
  const rawSample = [
    '\x1b]0;build-title\x07\x1b[32mline 1 ignored\x1b[0m',
    'Authorization: \x1b[32mBearer\x1b[0m my-super-secret-jwt-token-123456',
    'OPENAI_API_KEY=sk-proj-abcdef1234567890abcdef1234567890 token=ghp_1234567890abcdef1234567890',
    '\x1b[31m' + 'x'.repeat(185) + '\x1b[0m   ',
    '   ',
    ''
  ].join('\r\n')
  const sanitized = main.sanitizeRexTailLines(rawSample, 3)
  assert.equal(sanitized.length, 3)
  assert.equal(sanitized[0], 'Authorization: Bearer [REDACTED]')
  assert.ok(sanitized[1].includes('OPENAI_API_KEY=[REDACTED]'))
  assert.ok(sanitized[1].includes('token=[REDACTED]'))
  assert.ok(!sanitized[1].includes('sk-proj-'))
  assert.ok(!sanitized[1].includes('ghp_'))
  assert.equal(sanitized[2].length, 160)
  assert.ok(sanitized[2].endsWith('…'))

  const r1RedactionLines = main.sanitizeRexTailLines(
    [
      'OPENAI_API_KEY=custom_non_sk_secret_987',
      'GITHUB_TOKEN=custom_non_ghp_token_987',
      'DB_PASSWORD=mySuperSecretPassword99',
      'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      'secret=topsecretvalue123',
      'https://alice:s3cr3t@github.com/org/repo',
      'ssh://deploy:s3cr3t@10.0.0.5:22/app',
      'postgres://admin:p4ss@db.local:5432/prod',
      '\x1b[32mBearer\x1b[0m ansiTok12345678',
      '\x9b31mBearer csi8BitTok123456\x9b0m'
    ].join('\n'),
    20
  )
  assert.deepEqual(r1RedactionLines, [
    'OPENAI_API_KEY=[REDACTED]',
    'GITHUB_TOKEN=[REDACTED]',
    'DB_PASSWORD=[REDACTED]',
    'AWS_SECRET_ACCESS_KEY=[REDACTED]',
    'secret=[REDACTED]',
    'https://alice:[REDACTED]@github.com/org/repo',
    'ssh://deploy:[REDACTED]@10.0.0.5:22/app',
    'postgres://admin:[REDACTED]@db.local:5432/prod',
    'Bearer [REDACTED]',
    'Bearer [REDACTED]'
  ])

  // 2. defaultRexProbeRunner.probeHost: sessions, severity-sorted capture (<= 6 blocks), graceful failure tolerance
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-v080-probe-'))
  const fakeRexImpl = path.join(tmpDir, 'rex-impl.cjs')
  const fakeRexPath = path.join(tmpDir, 'rex')
  const captureLog = path.join(tmpDir, 'captures.log')
  const prevRexBin = process.env.REX_BIN
  const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

  try {
    await fs.writeFile(
      fakeRexImpl,
      `const fs = require('node:fs');
const args = process.argv.slice(2);
const joined = args.join(' ');
if (joined.includes('whoami --json')) {
  console.log(JSON.stringify({ rex_version: '1.0.1', session_count: 2 }));
} else if (joined.includes('ls --json') && !joined.includes('client')) {
  console.log(JSON.stringify({
    sessions: [
      { session_id: 'session:active', label: 'main-work' },
      { session_id: 'session:detached', label: 'detached-standby' }
    ]
  }));
} else if (joined.includes('client ls --json')) {
  console.log(JSON.stringify({ clients: [{ client_id: 'client:app1', info: { kind: 'app' }, connection_state: 'connected' }] }));
} else if (joined.includes('session inspect session:active --json')) {
  console.log(JSON.stringify({
    windows: [{
      layers: [{
        blocks: [
          { block_id: 'block:idle-low', label: 'idle-low', creator_name: 'terminal' },
          { block_id: 'block:done-1', label: 'done-1', creator_name: 'terminal' },
          { block_id: 'block:work-1', label: 'work-1', creator_name: 'terminal' },
          { block_id: 'block:work-fail', label: 'work-fail', creator_name: 'terminal' },
          { block_id: 'block:err-1', label: 'err-1', creator_name: 'terminal' },
          { block_id: 'block:blk-1', label: 'blk-1', creator_name: 'terminal' },
          { block_id: 'block:work-2', label: 'work-2', creator_name: 'terminal' }
        ]
      }]
    }]
  }));
} else if (joined.includes('session inspect session:detached --json')) {
  console.log(JSON.stringify({ windows: [] }));
} else if (joined.includes('program_status')) {
  const bIdx = args.indexOf('-b');
  const bid = bIdx >= 0 ? args[bIdx + 1] : '';
  const stateMap = {
    'block:blk-1': 'blocked',
    'block:err-1': 'error',
    'block:work-1': 'working',
    'block:work-2': 'working',
    'block:work-fail': 'working',
    'block:done-1': 'done',
    'block:idle-low': 'idle'
  };
  console.log(JSON.stringify({ records: [{ state: stateMap[bid] || 'idle', app: 'codex', title: bid }] }));
} else if (joined.includes('program_resume_records')) {
  console.log(JSON.stringify({ records: [{ trusted: true, rule: 'codex-resume', chosen: true, cwd: '/tmp/ws' }] }));
} else if (joined.includes('pwd')) {
  console.log(JSON.stringify({ pwd: '/tmp/ws', owner: { name: 'codex' } }));
} else if (args.includes('capture')) {
  const bIdx = args.indexOf('-b');
  const bid = bIdx >= 0 ? args[bIdx + 1] : '';
  fs.appendFileSync(${JSON.stringify(captureLog)}, bid + '\\n');
  if (bid === 'block:work-fail') {
    process.exit(1);
  }
  if (bid === 'block:blk-1') {
    console.log('\\x1b[36mheader-line-1\\x1b[0m\\nOPENAI_API_KEY=custom_non_sk_secret_987\\n\\x9b31mBearer csi8BitTok123456\\x9b0m\\nhttps://alice:s3cr3t@github.com/org/repo\\n\\n');
  } else {
    console.log('\\x1b[36mheader-line-1\\x1b[0m\\nline-2-' + bid + '\\nBearer secret_tok_9876543210\\nfinal-line-' + bid + '\\n\\n');
  }
} else {
  console.log('{}');
}
`,
      'utf8'
    )
    await fs.writeFile(
      fakeRexPath,
      `#!/bin/sh\nexec ${shellQuote(process.execPath)} ${shellQuote(fakeRexImpl)} "$@"\n`,
      { mode: 0o755 }
    )
    process.env.REX_BIN = fakeRexPath

    const probed = await main.defaultRexProbeRunner.probeHost({ hostId: 'local', isLocal: true })
    if (!probed || !probed.available) throw new Error('Expected probeHost to return available telemetry')
    assert.deepEqual(probed.sessions, [
      { sessionId: 'session:active', label: 'main-work' },
      { sessionId: 'session:detached', label: 'detached-standby' }
    ])
    const capturedIds = (await fs.readFile(captureLog, 'utf8')).trim().split('\n').filter(Boolean)
    assert.equal(capturedIds.length, 6, 'probeHost must cap capture -b --trim at 6 blocks per host')
    assert.ok(!capturedIds.includes('block:idle-low'), 'Lowest-severity idle block must be skipped when > 6 blocks')
    const blk1 = probed.blocks?.find((b) => b.blockId === 'block:blk-1')
    assert.deepEqual(blk1?.tailLines, [
      'OPENAI_API_KEY=[REDACTED]',
      'Bearer [REDACTED]',
      'https://alice:[REDACTED]@github.com/org/repo'
    ])
    assert.ok((blk1?.rawBytes ?? 0) > (blk1?.tailBytes ?? 0))
    const capBlk = await main.defaultRexProbeRunner.captureBlock!({ hostId: 'local', isLocal: true, blockId: 'block:blk-1' })
    assert.deepEqual(capBlk?.lines, [
      'header-line-1',
      'OPENAI_API_KEY=[REDACTED]',
      'Bearer [REDACTED]',
      'https://alice:[REDACTED]@github.com/org/repo'
    ])
    const failedCapBlk = probed.blocks?.find((b) => b.blockId === 'block:work-fail')
    assert.equal(failedCapBlk?.tailLines, undefined, 'Failed capture must be skipped gracefully without failing probeHost')

    // 3. collectHqSnapshot accumulates honest live capture token savings without inventing failOnlyCapturesCount
    const mockCli: CliRunner = async (args) => {
      const k = args.slice(0, 3).join(' ')
      if (k === 'bot list --json') return { bots: [{ id: 'b1', name: 'Orion Copilot', agent: 'codex' }] }
      if (k === 'environment list --json') return { environments: [] }
      if (k === 'worktree ps --since') return { worktrees: [] }
      if (args[0] === 'orchestration' && args[1] === 'worker-list') return { workers: [] }
      return null
    }
    const mockMetrics: MetricsRunner = async () => ({
      cpuPct: 18, ramPct: 40, ramUsedGb: 12, ramTotalGb: 32, diskPct: 35, diskFreeGb: 200, load1: 0.7, cores: 8, osName: 'Linux', gpu: null
    })
    const makeDirectOrcaApi = (results: Record<string, unknown>) =>
      ({
        host: {
          call: async (method: string) => results[method] ?? null
        },
        panels: { handle() {}, post() {} },
        commands: { register() {} },
        events: { on() {} },
        log() {}
      }) as unknown as Parameters<typeof main.collectHqSnapshot>[0]
    const orcaApi = makeDirectOrcaApi({
      'settings.get': { settings: { rexIntegration: 'on' } },
      'workspace.list': { workspaces: [] }
    })
    const usageStats = { waitAvoidedTurns: 0, capturesCount: 0, failOnlyCapturesCount: 0, capturedTrimBytes: 0, estimatedRawBytes: 0 }
    const snap = await main.collectHqSnapshot(
      orcaApi,
      mockCli,
      mockMetrics,
      [],
      async () => null,
      undefined,
      noopHubRelay,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        rexUsageStats: usageStats,
        rexProbeRunner: {
          async discoverHosts() { return [] },
          async probeHost({ hostId }: { hostId: string }) {
            if (hostId !== 'local') return null
            return {
              available: true,
              version: '1.0.1',
              sessionCount: 2,
              blockCount: 2,
              latencyMs: 6,
              restoreTrustedCount: 2,
              restoreTotalCount: 2,
              restorePct: 100,
              oscCounts: { working: 1, blocked: 0, done: 0, error: 1 },
              hasGuiClient: true,
              sessions: [{ sessionId: 's1', label: 'main' }, { sessionId: 's2', label: 'detached' }],
              blocks: [
                {
                  blockId: 'b-work', sessionId: 's1', label: 'work', oscState: 'working',
                  tailLines: ['running step 1', 'running step 2'], rawBytes: 1200, tailBytes: 120
                },
                {
                  blockId: 'b-err', sessionId: 's1', label: 'err', oscState: 'error',
                  tailLines: ['panic: build failed'], rawBytes: 800, tailBytes: 100
                }
              ],
              records: []
            }
          }
        },
        rsiEvalRunner: async () => null
      }
    )
    assert.equal(snap.rex?.waitAvoidedTurns, 1)
    assert.equal(snap.rex?.capturesCount, 2)
    assert.equal(snap.rex?.failOnlyCapturesCount, 1, 'failOnlyCapturesCount must only count error/blocked blocks')
    assert.equal(snap.rex?.capturedTrimBytes, 220)
    assert.equal(snap.rex?.estimatedRawBytes, 2000)
    assert.ok((snap.rex?.capturedTrimBytes ?? 0) <= (snap.rex?.estimatedRawBytes ?? 0))
    assert.ok((snap.rex?.tokenSavingsPct ?? 0) >= 85)

    // 4. scripts/hub-relay.mjs collectLocalRexTelemetry captures sessions & sanitized tailLines
    const fakeOrcaPath = path.join(tmpDir, 'orca')
    await fs.writeFile(fakeOrcaPath, `#!/bin/sh\necho '{}'\n`, { mode: 0o755 })
    const relayPath = fileURLToPath(new URL('../scripts/hub-relay.mjs', import.meta.url).href)
    const relayPort = 19900 + Math.floor(Math.random() * 600)
    const relayToken = 'test-v080-relay-token'
    const child = spawn(
      process.execPath,
      [relayPath, '--host', '127.0.0.1', '--port', String(relayPort), '--token', relayToken, '--require-token', '--env-name', 'relay-test'],
      {
        env: { ...process.env, REX_BIN: fakeRexPath, ORCA_CLI_COMMAND: fakeOrcaPath },
        stdio: ['ignore', 'pipe', 'pipe']
      }
    )
    try {
      await new Promise<void>((resolve, reject) => {
        let out = ''
        const timer = setTimeout(() => reject(new Error(`hub-relay startup timeout: ${out}`)), 8000)
        const onData = (chunk: Uint8Array | string) => {
          out += String(chunk)
          if (out.includes('listening on')) {
            clearTimeout(timer)
            resolve()
          }
        }
        child.stdout.on('data', onData)
        child.stderr.on('data', onData)
        child.on('exit', (code) => {
          clearTimeout(timer)
          reject(new Error(`hub-relay exited early (${code}): ${out}`))
        })
      })
      const relayRes = await fetch(`http://127.0.0.1:${relayPort}/v1/relay-snapshot`, {
        headers: { Authorization: `Bearer ${relayToken}` }
      })
      assert.equal(relayRes.status, 200)
      const relayJson = (await relayRes.json()) as {
        host?: {
          rex?: {
            available?: boolean
            sessions?: Array<{ sessionId: string; label?: string | null }>
            blocks?: Array<{ blockId: string; tailLines?: string[]; rawBytes?: number; tailBytes?: number }>
          } | null
        }
      }
      assert.equal(relayJson.host?.rex?.available, true)
      assert.equal(relayJson.host?.rex?.sessions?.length, 2)
      assert.equal(relayJson.host?.rex?.sessions?.[1]?.label, 'detached-standby')
      const relayBlk = relayJson.host?.rex?.blocks?.find((b) => b.blockId === 'block:blk-1')
      assert.deepEqual(relayBlk?.tailLines, [
        'OPENAI_API_KEY=[REDACTED]',
        'Bearer [REDACTED]',
        'https://alice:[REDACTED]@github.com/org/repo'
      ])
      assert.ok((relayBlk?.rawBytes ?? 0) > (relayBlk?.tailBytes ?? 0))
    } finally {
      child.kill('SIGTERM')
    }
  } finally {
    if (prevRexBin === undefined) delete process.env.REX_BIN
    else process.env.REX_BIN = prevRexBin
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.8.0 Chrome 146 CDP dual-state E2E: State 1 (auto REX WAR ROOM, 5 hosts, 4 gauges, conduits, tails, [W] toggle) & State 2 (silent fallback)', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')

  const browserBin = await (async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser')
    for (const c of candidates) { try { await fs.access(c); return c } catch {} }
    return null
  })()
  if (!browserBin) {
    throw new Error('Headless Chromium/Chrome binary is required for v0.8.0 dual-state CDP verification')
  }

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const now = Date.now()
  const makeHosts = (withRex: boolean) =>
    [
      { id: 'local', label: 'DEV-HOST', role: 'CONTROL PLANE', specs: '10C · 32GB · Linux', ep: 'local', sess: 2, blk: 2, lat: 5, rest: 100, osc: { working: 1, blocked: 1, done: 0, error: 0 } },
      { id: 'gpu-box', label: 'GPU-BOX', role: 'GPU COMPUTE NODE', specs: '32C · 128GB · Linux', ep: 'ws://100.64.0.10:6768', sess: 1, blk: 1, lat: 24, rest: 80, osc: { working: 0, blocked: 0, done: 0, error: 1 } },
      { id: 'build-1', label: 'BUILD-1', role: 'PAIRED COMPUTE NODE', specs: '16C · 64GB · Linux', ep: 'ws://100.64.0.11:6768', sess: 1, blk: 1, lat: 19, rest: 100, osc: { working: 1, blocked: 0, done: 0, error: 0 } },
      { id: 'build-2', label: 'BUILD-2', role: 'PAIRED COMPUTE NODE', specs: '16C · 64GB · Linux', ep: 'ws://100.64.0.12:6768', sess: 1, blk: 1, lat: 31, rest: 50, osc: { working: 0, blocked: 0, done: 1, error: 0 } },
      { id: 'qa-box', label: 'QA-BOX', role: 'PAIRED COMPUTE NODE', specs: '16C · 64GB · Linux', ep: 'ws://100.64.0.13:6768', sess: 1, blk: 0, lat: 27, rest: 100, osc: { working: 0, blocked: 0, done: 0, error: 0 } }
    ].map((x) => ({
      id: x.id,
      label: x.label,
      role: x.role,
      specs: x.specs,
      endpoint: x.ep,
      online: true,
      offlineSince: null,
      isControlPlane: x.id === 'local',
      activeWorkers: x.osc.working,
      totalWorkspaces: 1,
      metrics: {
        cpuPct: 32,
        ramPct: 48,
        ramUsedGb: 15.4,
        ramTotalGb: 32,
        diskPct: 44,
        diskFreeGb: 240,
        load1: 1.1,
        cores: 16,
        osName: 'Linux',
        gpu: x.id === 'gpu-box' ? { name: 'RTX 4090', utilPct: 72, tempC: 64, powerW: 290, vramUsedMiB: 14000, vramTotalMiB: 24576 } : null
      },
      rex: withRex
        ? {
            available: true,
            version: '1.0.1',
            sessionCount: x.sess,
            blockCount: x.blk,
            latencyMs: x.lat,
            restoreTrustedCount: x.rest === 100 ? 2 : 1,
            restoreTotalCount: 2,
            restorePct: x.rest,
            oscCounts: x.osc,
            hasGuiClient: x.id === 'local',
            sessions: x.blk === 0
              ? [{ sessionId: `session:${x.id}-standby`, label: `${x.id}-standby` }]
              : [{ sessionId: `session:${x.id}-1`, label: x.id }],
            blocks: x.blk === 0
              ? []
              : [
                  {
                    blockId: `block:${x.id}-1`,
                    sessionId: `session:${x.id}-1`,
                    sessionLabel: x.id,
                    label: `${x.id}-main`,
                    cwd: `/Users/dev/ws/${x.id}`,
                    processName: 'codex',
                    oscState: x.osc.blocked > 0 ? 'blocked' : x.osc.error > 0 ? 'error' : x.osc.working > 0 ? 'working' : 'done',
                    oscKind: x.osc.blocked > 0 ? 'permission' : null,
                    oscProgress: x.osc.working > 0 ? 78 : null,
                    oscApp: 'codex',
                    oscTitle: `${x.label} Task`,
                    oscMsg: x.osc.blocked > 0 ? 'Approve migration?' : x.osc.error > 0 ? 'Build exited 1' : 'Checks running',
                    restoreTrusted: x.rest >= 80,
                    restoreRule: x.rest >= 80 ? 'codex-resume' : null,
                    tailLines: [`[${x.id}] step 1 ok`, `[${x.id}] step 2 active`, `[${x.id}] live tail ready`],
                    rawBytes: 1600,
                    tailBytes: 84
                  }
                ],
            records: []
          }
        : null
    }))

  const activeSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'DEV-HOST',
    summary: { totalBots: 2, workingBots: 1, onlineHosts: 5, activeWorkers: 2, recentWorkers: 2, needsYouCount: 1 },
    hosts: makeHosts(true),
    bots: [
      {
        id: 'b1', name: 'Orion Copilot', shortName: 'Orion', role: 'copilot', squad: 'command',
        botHost: 'local', primaryHost: 'local', secondaryHost: 'gpu-box', targetHosts: ['local', 'gpu-box'],
        agent: 'antigravity', state: 'working', chatsCount: 2, workspaceId: 'ws-b1',
        workspacePath: '/bots/orion', activeDispatchCount: 1, activeSessionTitle: 'Coordinate War Room',
        activeToolName: 'run_command', lastActivityAt: now - 1000, needsYouCount: 1, needsYouSummary: 'Approve migration?', progressPct: 78
      }
    ],
    workers: [
      {
        id: 'w-local', title: 'feat-war-room', branch: 'feat/v080', bot: 'Orion Copilot', host: 'local',
        agent: 'codex', state: 'working', sessionTitle: 'Wire War Room UI', activeToolName: 'edit_file',
        workspaceId: 'ws-w1', workspacePath: '/Users/dev/ws/local', lastActivityAt: now - 400, stalled: false,
        progressPct: 78, progressSource: 'rex_osc7501', rexBlockId: 'block:local-1', rexSessionId: 'session:local-1', rexOscState: 'working'
      }
    ],
    needsYou: [
      {
        id: 'rex-osc:local:block:local-1', kind: 'permission', number: null, bot: 'Orion Copilot', botId: 'b1',
        host: 'local', title: 'DEV-HOST Gate', question: 'Approve migration?', replyCount: 0,
        chatId: null, chatTitle: 'dev-main', workspaceId: 'ws-w1', workspacePath: '/Users/dev/ws/local',
        terminalId: null, updatedAt: now - 900, rexSessionId: 'session:local-1', rexBlockId: 'block:local-1', rexOscKind: 'permission'
      }
    ],
    events: [{ ts: now - 500, kind: 'system', message: 'CYBER HQ RADAR v0.8.0 ONLINE' }],
    opsFeed: [],
    layout: { version: 1, sfxEnabled: false, squads: [], items: [{ kind: 'bot', botKey: 'Orion Copilot' }] },
    rex: {
      mode: 'auto',
      rexAvailable: true,
      enabledHosts: 5,
      totalHosts: 5,
      totalSessions: 6,
      totalBlocks: 4,
      avgLatencyMs: 21,
      maxLatencyMs: 31,
      restoreTrustedCount: 7,
      restoreTotalCount: 8,
      restorePct: 88,
      oscCounts: { working: 2, blocked: 1, done: 1, error: 1 },
      tokenSavingsPct: 89,
      capturedTrimBytes: 336,
      estimatedRawBytes: 6400,
      waitAvoidedTurns: 10,
      capturesCount: 4,
      failOnlyCapturesCount: 2,
      hosts: [
        { hostId: 'local', label: 'DEV-HOST', available: true, version: '1.0.1', sessionCount: 2, blockCount: 2, latencyMs: 5, restorePct: 100, oscBlocked: 1, oscWorking: 1, oscError: 0 },
        { hostId: 'gpu-box', label: 'GPU-BOX', available: true, version: '1.0.1', sessionCount: 1, blockCount: 1, latencyMs: 24, restorePct: 80, oscBlocked: 0, oscWorking: 0, oscError: 1 },
        { hostId: 'build-1', label: 'BUILD-1', available: true, version: '1.0.1', sessionCount: 1, blockCount: 1, latencyMs: 19, restorePct: 100, oscBlocked: 0, oscWorking: 1, oscError: 0 },
        { hostId: 'build-2', label: 'BUILD-2', available: true, version: '1.0.1', sessionCount: 1, blockCount: 1, latencyMs: 31, restorePct: 50, oscBlocked: 0, oscWorking: 0, oscError: 0 },
        { hostId: 'qa-box', label: 'QA-BOX', available: true, version: '1.0.1', sessionCount: 1, blockCount: 0, latencyMs: 27, restorePct: 100, oscBlocked: 0, oscWorking: 0, oscError: 0 }
      ],
      rsiEval: {
        available: true,
        generatedAt: '2026-12-11T04:00:00Z',
        botCount: 6,
        controllability: 92.4,
        efficiency: 86.1,
        tokenEconomy: 84.0,
        composite: 89.2,
        hardGateViolations: 0,
        depthLe2Pct: 97.5
      }
    }
  }

  const inactiveSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'DEV-HOST',
    summary: { totalBots: 1, workingBots: 0, onlineHosts: 5, activeWorkers: 0, recentWorkers: 0, needsYouCount: 0 },
    hosts: makeHosts(false).map((h) => ({ ...h, activeWorkers: 0 })),
    bots: [
      {
        id: 'b1', name: 'Orion Copilot', shortName: 'Orion', role: 'copilot', squad: 'command',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'antigravity', state: 'idle', chatsCount: 2, workspaceId: 'ws-b1',
        workspacePath: '/bots/orion', activeDispatchCount: 0, activeSessionTitle: null,
        activeToolName: null, lastActivityAt: now - 5000, needsYouCount: 0, needsYouSummary: null
      }
    ],
    workers: [],
    needsYou: [],
    events: [{ ts: now - 500, kind: 'system', message: 'CYBER HQ RADAR ONLINE · ORCA MESH' }],
    opsFeed: [],
    layout: { version: 1, sfxEnabled: false, squads: [], items: [{ kind: 'bot', botKey: 'Orion Copilot' }] },
    rex: {
      mode: 'off',
      rexAvailable: false,
      enabledHosts: 0,
      totalHosts: 5,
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

  let snapMode: 'active' | 'off' = 'active'
  const srv = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0]
    if (p === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(snapMode === 'active' ? activeSnap : inactiveSnap))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  const srvPort = (srv.address() as { port: number }).port
  const uDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-v080-cdp-'))
  const sess = await openHeadlessCdpSession(browserBin, uDir).catch(async (err) => {
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = sess

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__pageErrors = [];
        window.__consoleErrors = [];
        window.__openRexCalls = [];
        window.__inspectCalls = [];
        window.addEventListener('error', (e) => window.__pageErrors.push(String(e.message || e.error || e)));
        const origErr = console.error;
        console.error = (...args) => { window.__consoleErrors.push(args.map(String).join(' ')); origErr.apply(console, args); };
        window.__hqListeners = {};
        window.orca = {
          plugin: {
            on(ev, fn) { window.__hqListeners[ev] = fn; },
            async request(name, payload) {
              if (name === 'hq.getSnapshot') {
                const r = await fetch('/mock-snap');
                const j = await r.json();
                window.__lastMockSnap = j;
                return j;
              }
              if (name === 'hq.inspectSession') {
                window.__inspectCalls.push(payload);
                return {
                  ok: true,
                  kind: 'worker',
                  host: payload?.host || 'local',
                  title: payload?.title || 'DEV-HOST-main',
                  state: 'working',
                  agent: 'codex',
                  botName: 'Orion Copilot',
                  branch: 'feat/v080',
                  workspaceId: 'ws-w1',
                  workspacePath: '/Users/dev/ws/local',
                  dispatchId: 'ctx_local_1',
                  reason: 'live_remote',
                  reasonText: 'Live Rex block capture.',
                  pairedLocally: true,
                  worktreeExists: true,
                  workerShow: null,
                  terminalTail: ['[local] step 1 ok', '[local] step 2 active'],
                  terminalStatus: 'working',
                  botChats: [],
                  needsYouItems: [],
                  cliHint: 'rex capture -b block:local-1 --trim',
                  rexBlockId: payload?.rexBlockId || 'block:local-1',
                  rexSessionId: payload?.rexSessionId || 'session:local-1',
                  rexHost: payload?.host || 'local',
                  captureSource: 'rex',
                  openInRexSupported: true,
                  rexOscStatus: { blockId: 'block:local-1', sessionId: 'session:local-1', state: 'blocked', kind: 'permission', app: 'codex', title: 'DEV-HOST Gate', msg: 'Approve migration?' }
                };
              }
              if (name === 'hq.openRexSession') {
                window.__openRexCalls.push(payload);
                return { opened: true, mode: 'client_action', detail: 'Selected Rex session' };
              }
              return { ok: true };
            }
          }
        };
      `
    })

    // STATE 1: rexAvailable: true, unset localStorage -> lands immediately in REX WAR ROOM
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `http://127.0.0.1:${srvPort}/` })
    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', { expression: `document.querySelectorAll('.wr-host-node').length`, returnByValue: true })
      if (Number((chk.result as { value?: number })?.value || 0) >= 5) break
      await new Promise((r) => setTimeout(r, 50))
    }
    await new Promise((r) => setTimeout(r, 150))

    const state1 = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const warActiveInitial = document.body.classList.contains('war-room-active');
        const hostNodes = document.querySelectorAll('.wr-host-node').length;
        const blockCards = document.querySelectorAll('.wr-block-card').length;
        const standbyCards = document.querySelectorAll('.wr-block-card.session-standby').length;
        const gaugeCards = document.querySelectorAll('#wrEnergyStrip .wr-gauge-card').length;
        const energyText = document.getElementById('wrEnergyStrip')?.innerText || '';
        const tailLinesCount = document.querySelectorAll('.wr-block-card:not(.session-standby) .wr-tail-line').length;
        const ptyInputs = document.querySelectorAll('#rexWarRoom input, #rexWarRoom textarea, #rexWarRoom [contenteditable="true"]').length;
        const docSH1920 = document.documentElement.scrollHeight;
        const innerH1920 = window.innerHeight;

        const metrics = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        const stageRect = document.getElementById('meshCanvas').getBoundingClientRect();
        const z = metrics?.userZoom || 1;
        let maxPortErr = 0;
        for (const c of (metrics?.conduits || [])) {
          const hEl = document.querySelector('.wr-host-node[data-wr-host="' + CSS.escape(c.hostId) + '"] .wr-port-out');
          const bEl = document.querySelector('.wr-block-card[data-wr-block="' + CSS.escape(c.workerId) + '"] .wr-port-in, .wr-block-card[data-wr-session="' + CSS.escape(c.workerId) + '"] .wr-port-in');
          if (hEl) {
            const r = hEl.getBoundingClientRect();
            const px = (r.left - stageRect.left + r.width / 2) / z;
            const py = (r.top - stageRect.top + r.height / 2) / z;
            maxPortErr = Math.max(maxPortErr, Math.hypot(px - c.src.x, py - c.src.y));
          }
          if (bEl) {
            const r = bEl.getBoundingClientRect();
            const px = (r.left - stageRect.left + r.width / 2) / z;
            const py = (r.top - stageRect.top + r.height / 2) / z;
            maxPortErr = Math.max(maxPortErr, Math.hypot(px - c.dst.x, py - c.dst.y));
          }
        }

        // Verify Inspect & OPEN IN REX.APP from War Room card
        document.querySelector('.wr-block-card .wr-bc-btn[data-wr-action="open-rex"]')?.click();
        await new Promise((r) => setTimeout(r, 60));
        document.querySelector('.wr-block-card .wr-bc-btn[data-wr-action="inspect"]')?.click();
        await new Promise((r) => setTimeout(r, 120));
        const siOpen = document.getElementById('siOverlay')?.classList.contains('open');
        document.getElementById('siCloseBtn')?.click();
        await new Promise((r) => setTimeout(r, 40));

        // Verify click-to-filter/highlight host in War Room + Escape & blank-space click reset
        document.querySelector('.wr-host-node[data-wr-host="gpu-box"]')?.click();
        await new Promise((r) => setTimeout(r, 60));
        const filteredBlockCount = document.querySelectorAll('.wr-block-card').length;
        const hostSelected = document.querySelector('.wr-host-node[data-wr-host="gpu-box"]')?.classList.contains('selected');
        const scopeChipCountWhileFiltered = document.querySelectorAll('#tacScopeChips [data-clear-scope="wr-host"]').length;

        // Escape clears wrHostFilter, scope chip & restores all cards
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await new Promise((r) => setTimeout(r, 60));
        const afterEscBlockCount = document.querySelectorAll('.wr-block-card').length;
        const afterEscHostSelected = document.querySelector('.wr-host-node[data-wr-host="gpu-box"]')?.classList.contains('selected');
        const afterEscScopeChips = document.querySelectorAll('#tacScopeChips [data-clear-scope="wr-host"]').length;

        // Re-filter and verify blank-space click clears wrHostFilter cleanly
        document.querySelector('.wr-host-node[data-wr-host="gpu-box"]')?.click();
        await new Promise((r) => setTimeout(r, 60));
        document.getElementById('wrEnergyStrip')?.click();
        await new Promise((r) => setTimeout(r, 60));
        const restoredBlockCount = document.querySelectorAll('.wr-block-card').length;
        const afterBlankHostSelected = document.querySelector('.wr-host-node[data-wr-host="gpu-box"]')?.classList.contains('selected');
        const afterBlankScopeChips = document.querySelectorAll('#tacScopeChips [data-clear-scope="wr-host"]').length;

        // Verify host with sessionCount > 0, blocks: [], sessions: [] renders standby WITHOUT synthetic standby-* sessionId or REX.APP button
        const noSessSnap = JSON.parse(JSON.stringify(window.__lastMockSnap || null));
        let syntheticStandbySession = 'not-checked';
        let syntheticStandbyOpenBtnCount = -1;
        if (noSessSnap) {
          const qa = noSessSnap.hosts.find((h) => h.id === 'qa-box');
          if (qa && qa.rex) qa.rex.sessions = [];
          window.__hqListeners['hq.snapshot'](noSessSnap);
          await new Promise((r) => setTimeout(r, 60));
          const standbyEl = document.querySelector('.wr-block-card.session-standby[data-wr-host="qa-box"]');
          syntheticStandbySession = standbyEl ? (standbyEl.getAttribute('data-wr-session') || '') : 'missing';
          syntheticStandbyOpenBtnCount = standbyEl ? standbyEl.querySelectorAll('[data-wr-action="open-rex"]').length : -1;
          // Restore active snap
          const res = await fetch('/mock-snap');
          window.__hqListeners['hq.snapshot'](await res.json());
          await new Promise((r) => setTimeout(r, 60));
        }

        // Toggle [W] -> COMMAND OS (persisted in localStorage) and back to REX WAR ROOM
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
        await new Promise((r) => setTimeout(r, 60));
        // dispatch on document since listener is on document
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
        await new Promise((r) => setTimeout(r, 80));
        const afterFirstW_war = document.body.classList.contains('war-room-active');
        const afterFirstW_ls = window.localStorage.getItem('hqRadarViewMode');

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
        await new Promise((r) => setTimeout(r, 80));
        const afterSecondW_war = document.body.classList.contains('war-room-active');
        const afterSecondW_ls = window.localStorage.getItem('hqRadarViewMode');

        return {
          warActiveInitial,
          hostNodes,
          blockCards,
          standbyCards,
          gaugeCards,
          hasRedline: energyText.includes('>= 80 REDLINE PASS'),
          hasTokenSavings: energyText.includes('-89%'),
          tailLinesCount,
          ptyInputs,
          docSH1920,
          innerH1920,
          conduitCount: metrics?.conduitCount || 0,
          clampedCount: metrics?.clampedCount ?? -1,
          maxPortErr,
          siOpen,
          filteredBlockCount,
          hostSelected,
          scopeChipCountWhileFiltered,
          afterEscBlockCount,
          afterEscHostSelected,
          afterEscScopeChips,
          restoredBlockCount,
          afterBlankHostSelected,
          afterBlankScopeChips,
          syntheticStandbySession,
          syntheticStandbyOpenBtnCount,
          openRexCalls: window.__openRexCalls.length,
          inspectCalls: window.__inspectCalls.length,
          afterFirstW_war,
          afterFirstW_ls,
          afterSecondW_war,
          afterSecondW_ls,
          pageErrors: window.__pageErrors,
          consoleErrors: window.__consoleErrors
        };
      })()`
    })).result as { value: any }).value

    assert.equal(state1.warActiveInitial, true, 'Unset localStorage + rexAvailable=true must land in REX WAR ROOM')
    assert.equal(state1.hostNodes, 5, 'Must render all 5 Mesh host nodes')
    assert.equal(state1.blockCards, 5, 'Must render 4 block cards + 1 standby session card for 0-block host')
    assert.equal(state1.standbyCards, 1)
    assert.equal(state1.gaugeCards, 4, 'Must render 4 permanent EVA/RSI energy gauges')
    assert.equal(state1.hasRedline, true)
    assert.equal(state1.hasTokenSavings, true)
    assert.ok(state1.tailLinesCount >= 8, 'Block cards must render 2-3 sanitized trimmed tail lines')
    assert.equal(state1.ptyInputs, 0, 'War Room must be strictly read-only with 0 input/textarea elements')
    assert.ok(state1.docSH1920 <= state1.innerH1920 + 1, `1920x1080 FIT SCREEN overflow: ${state1.docSH1920} > ${state1.innerH1920}`)
    assert.ok(state1.conduitCount > 0, 'War Room must draw host-to-block conduits')
    assert.equal(state1.clampedCount, 0, 'Zero clamped conduits expected in FIT SCREEN')
    assert.ok(state1.maxPortErr <= 1.5, `Port alignment error must be <= 1.5px, got ${state1.maxPortErr}`)
    assert.equal(state1.siOpen, true)
    assert.equal(state1.filteredBlockCount, 1, 'Clicking gpu-box host node must filter block bay to gpu-box')
    assert.equal(state1.hostSelected, true)
    assert.equal(state1.scopeChipCountWhileFiltered, 1)
    assert.equal(state1.afterEscBlockCount, 5, 'Escape must clear wrHostFilter and restore all block cards')
    assert.equal(state1.afterEscHostSelected, false)
    assert.equal(state1.afterEscScopeChips, 0)
    assert.equal(state1.restoredBlockCount, 5, 'Blank-space click must clear wrHostFilter and restore all blocks/sessions')
    assert.equal(state1.afterBlankHostSelected, false)
    assert.equal(state1.afterBlankScopeChips, 0)
    assert.equal(state1.syntheticStandbySession, '', 'Must NOT emit synthetic standby-<hostId> data-wr-session')
    assert.equal(state1.syntheticStandbyOpenBtnCount, 0, 'Must omit REX.APP button when real sessionId is absent')
    assert.equal(state1.openRexCalls, 1)
    assert.equal(state1.inspectCalls, 1)
    assert.equal(state1.afterFirstW_war, false, '[W] must switch to COMMAND OS')
    assert.equal(state1.afterFirstW_ls, 'command-os')
    assert.equal(state1.afterSecondW_war, true, 'Second [W] must switch back to REX WAR ROOM')
    assert.equal(state1.afterSecondW_ls, 'war-room')
    assert.deepEqual(state1.pageErrors, [])
    assert.deepEqual(state1.consoleErrors, [])

    // Verify 1280x800 zero-overflow in REX WAR ROOM
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 120))
    const eval1280 = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        document.getElementById('zoomAutoBtn')?.click();
        await new Promise((r) => setTimeout(r, 100));
        return {
          warActive: document.body.classList.contains('war-room-active'),
          docSH: document.documentElement.scrollHeight,
          innerH: window.innerHeight
        };
      })()`
    })).result as { value: any }).value
    assert.equal(eval1280.warActive, true)
    assert.ok(eval1280.docSH <= eval1280.innerH + 1, `1280x800 War Room overflow: ${eval1280.docSH} > ${eval1280.innerH}`)

    // Verify dense 13-card bay fit (wrBlockBay.scrollHeight <= wrBlockBay.clientHeight) at 1920x1080 & 960x540
    const denseSnap = structuredClone(activeSnap)
    const extraBlocks = Array.from({ length: 8 }, (_, i) => ({
      blockId: `block:dense-${i + 1}`,
      sessionId: `session:local-1`,
      sessionLabel: 'local',
      label: `dense-task-${i + 1}`,
      cwd: `/Users/dev/ws/dense-${i + 1}`,
      processName: 'codex',
      oscState: i % 3 === 0 ? 'working' : i % 3 === 1 ? 'done' : 'idle',
      oscKind: null,
      oscProgress: i % 3 === 0 ? 55 : null,
      oscApp: 'codex',
      oscTitle: `Dense Task ${i + 1}`,
      oscMsg: 'Checking bay fit scale',
      restoreTrusted: true,
      restoreRule: 'codex-resume',
      tailLines: [`[dense-${i + 1}] line 1`, `[dense-${i + 1}] line 2`],
      rawBytes: 900,
      tailBytes: 42
    }))
    denseSnap.hosts[0].rex!.blocks.push(...extraBlocks)
    const evalDenseBayFit = async (vpW: number, vpH: number) => {
      await cdp('Emulation.setDeviceMetricsOverride', { width: vpW, height: vpH, deviceScaleFactor: 1, mobile: false })
      await new Promise((r) => setTimeout(r, 80))
      return ((await cdp('Runtime.evaluate', {
        awaitPromise: true,
        returnByValue: true,
        expression: `(async () => {
          window.__hqListeners['hq.snapshot'](${JSON.stringify(denseSnap)});
          await new Promise((r) => setTimeout(r, 120));
          const bay = document.getElementById('wrBlockBay');
          return {
            cards: document.querySelectorAll('#wrBlockBay .wr-block-card').length,
            scrollH: bay ? bay.scrollHeight : -1,
            clientH: bay ? bay.clientHeight : -1
          };
        })()`
      })).result as { value: any }).value
    }
    const dense1920 = await evalDenseBayFit(1920, 1080)
    assert.equal(dense1920.cards, 13, 'Dense bay test must render 13 cards')
    assert.ok(dense1920.scrollH <= dense1920.clientH, `1920x1080 dense wrBlockBay overflow: ${dense1920.scrollH} > ${dense1920.clientH}`)
    const dense960 = await evalDenseBayFit(960, 540)
    assert.equal(dense960.cards, 13)
    assert.ok(dense960.scrollH <= dense960.clientH, `960x540 dense wrBlockBay overflow: ${dense960.scrollH} > ${dense960.clientH}`)

    // Restore standard active snap before State 2
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })

    // STATE 2: rexAvailable: false / mode: 'off' -> hard silent fallback
    snapMode = 'off'
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    const state2 = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const res = await fetch('/mock-snap');
        const nextSnap = await res.json();
        window.__hqListeners['hq.snapshot'](nextSnap);
        await new Promise((r) => setTimeout(r, 120));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
        await new Promise((r) => setTimeout(r, 60));
        const vmSwitch = document.getElementById('viewModeSwitch');
        const effBtn = document.getElementById('rexEffBtn');
        const containers = ['tacticalBar', 'brainBay', 'computeBay', 'alertDeskView', 'opsFeedView'];
        const leakedRexText = containers.filter((id) => /\\brex\\b/i.test(document.getElementById(id)?.innerText || ''));
        const topbarRex = /\\brex\\b/i.test(document.querySelector('.topbar')?.innerText || '');
        return {
          warActive: document.body.classList.contains('war-room-active'),
          vmDisplay: getComputedStyle(vmSwitch).display,
          vmOffsetW: vmSwitch.offsetWidth,
          effDisplay: getComputedStyle(effBtn).display,
          effOffsetW: effBtn.offsetWidth,
          leakedRexText,
          topbarRex,
          pageErrors: window.__pageErrors,
          consoleErrors: window.__consoleErrors
        };
      })()`
    })).result as { value: any }).value

    assert.equal(state2.warActive, false, 'war-room-active must be false and [W] a no-op when Rex is off/unavailable')
    assert.equal(state2.vmDisplay, 'none')
    assert.equal(state2.vmOffsetW, 0)
    assert.equal(state2.effDisplay, 'none')
    assert.equal(state2.effOffsetW, 0)
    assert.deepEqual(state2.leakedRexText, [])
    assert.equal(state2.topbarRex, false)
    assert.deepEqual(state2.pageErrors, [])
    assert.deepEqual(state2.consoleErrors, [])
  } finally {
    await sess.close()
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.9.0 unit & backend: collectHqSnapshot correlates worker, bot, branch & needsYou attribution onto HostRexTelemetry.blocks without fabricating standalone shells', async () => {
  const now = Date.now()
  const mockCli: CliRunner = async (args) => {
    const key = args.slice(0, 3).join(' ')
    if (key === 'bot list --json') {
      return {
        bots: [
          { id: 'bot-orion-uuid', name: 'Orion Copilot', agent: 'antigravity', chats: { count: 2 } },
          { id: 'bot-alpha-uuid', name: 'Alpha Delivery', agent: 'codex', chats: { count: 5 } }
        ]
      }
    }
    if (key === 'environment list --json') {
      return { environments: [] }
    }
    if (key === 'worktree ps --since') {
      return {
        worktrees: [
          {
            worktreeId: 'ws-orion-home',
            bot: 'Orion Copilot',
            botHome: true,
            path: '/Users/dev/.orca/bots/orion-copilot',
            status: 'idle',
            lastActivityAt: now - 5_000
          },
          {
            worktreeId: 'ws-alpha-home',
            bot: 'Alpha Delivery',
            botHome: true,
            path: '/Users/dev/.orca/bots/alpha-delivery',
            status: 'working',
            lastActivityAt: now - 1_000
          },
          {
            worktreeId: 'ws-wk-orion',
            repo: 'cyber-hq-radar',
            displayName: 'Commander Core Patch',
            branch: 'refs/heads/feat/v090-core',
            bot: 'Orion Copilot',
            path: '/Users/dev/ws/commander-core',
            status: 'working',
            lastActivityAt: now - 1_000
          },
          {
            worktreeId: 'ws-wk-alpha',
            repo: 'cyber-hq-radar',
            displayName: 'Alpha Build Verification',
            branch: 'refs/heads/feat/alpha-verify',
            bot: 'Alpha Delivery',
            path: '/Users/dev/ws/alpha-verify',
            status: 'working',
            lastActivityAt: now - 800
          }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list') {
      return {
        workers: [
          {
            dispatchId: 'ctx_orion_1',
            workspace: 'ws-wk-orion',
            state: 'working',
            liveness: 'alive',
            agent: 'codex',
            terminal: 'term-orion-1'
          },
          {
            dispatchId: 'ctx_alpha_2',
            workspace: 'ws-wk-alpha',
            state: 'working',
            liveness: 'alive',
            agent: 'codex',
            terminal: 'term-alpha-2'
          }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'list') {
      return {
        items: [
          {
            uid: 'ny-orion-42',
            number: 42,
            owner: { botId: 'bot-orion-uuid', name: 'Orion Copilot' },
            title: 'Approve Commander Core rollout',
            status: 'needs_you',
            snoozedUntil: null,
            chat: { id: 'chat-orion', kind: 'chat', title: 'orion-cmd' },
            updatedAt: now - 1_500
          }
        ]
      }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  const mockMetrics: MetricsRunner = async () => ({
    cpuPct: 22, ramPct: 45, ramUsedGb: 14, ramTotalGb: 32, diskPct: 30, diskFreeGb: 220, load1: 0.9, cores: 8, osName: 'Linux', gpu: null
  })
  const orcaApi = {
    host: {
      call: async (method: string) => {
        if (method === 'settings.get') return { settings: { rexIntegration: 'on' } }
        if (method === 'workspace.list') {
          return {
            workspaces: [
              { id: 'ws-wk-orion', kind: 'worktree', name: 'feat/v090-core', branch: 'feat/v090-core', path: '/Users/dev/ws/commander-core', hostId: 'local', status: { state: 'active', terminalCount: 1, lastActivityAt: now - 1_000 } },
              { id: 'ws-wk-alpha', kind: 'worktree', name: 'feat/alpha-verify', branch: 'feat/alpha-verify', path: '/Users/dev/ws/alpha-verify', hostId: 'local', status: { state: 'active', terminalCount: 1, lastActivityAt: now - 800 } }
            ]
          }
        }
        return null
      }
    },
    panels: { handle() {}, post() {} },
    commands: { register() {} },
    events: { on() {} },
    log() {}
  } as unknown as Parameters<typeof main.collectHqSnapshot>[0]

  const snap = await main.collectHqSnapshot(
    orcaApi,
    mockCli,
    mockMetrics,
    [],
    async () => null,
    undefined,
    noopHubRelay,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      rexProbeRunner: {
        async discoverHosts() { return [] },
        async probeHost({ hostId }: { hostId: string }) {
          if (hostId !== 'local') return null
          return {
            available: true,
            version: '1.0.2',
            sessionCount: 2,
            blockCount: 4,
            latencyMs: 7,
            restoreTrustedCount: 4,
            restoreTotalCount: 4,
            restorePct: 100,
            oscCounts: { working: 2, blocked: 2, done: 0, error: 0 },
            hasGuiClient: true,
            sessions: [{ sessionId: 'sess-1', label: 'cmd' }, { sessionId: 'sess-2', label: 'shell' }],
            blocks: [
              {
                blockId: 'blk-orion-cwd',
                sessionId: 'sess-1',
                sessionLabel: 'cmd',
                label: 'orion-pane',
                cwd: '/Users/dev/ws/commander-core',
                oscState: 'blocked',
                oscKind: 'permission',
                oscApp: 'codex',
                oscTitle: 'Orion Gate',
                oscMsg: 'Confirm patch?',
                restoreTrusted: true,
                tailLines: ['waiting for approval']
              },
              {
                blockId: 'blk-alpha-disp',
                sessionId: 'sess-1',
                sessionLabel: 'cmd',
                label: 'ctx_alpha_2',
                cwd: '/Users/dev/other/dir',
                oscState: 'working',
                oscApp: 'codex',
                oscTitle: 'Alpha Verify',
                restoreTrusted: true,
                tailLines: ['running test suite']
              },
              {
                blockId: 'blk-shell-blocked',
                sessionId: 'sess-2',
                sessionLabel: 'shell',
                label: 'zsh-prompt',
                cwd: '/Users/dev/scratch',
                oscState: 'blocked',
                oscKind: 'question',
                oscApp: 'vim',
                oscTitle: 'Unsaved buffer',
                oscMsg: 'Save changes?',
                restoreTrusted: true,
                tailLines: ['E37: No write since last change']
              },
              {
                blockId: 'blk-shell-idle',
                sessionId: 'sess-2',
                sessionLabel: 'shell',
                label: 'bash-idle',
                cwd: '/tmp',
                oscState: 'working',
                oscApp: 'make',
                restoreTrusted: true,
                tailLines: ['compiling objects...']
              }
            ],
            records: []
          }
        }
      },
      rsiEvalRunner: async () => null
    }
  )

  const localBlocks = snap.hosts.find((h) => h.id === 'local')?.rex?.blocks || []
  const orionBlk = localBlocks.find((b) => b.blockId === 'blk-orion-cwd')
  const alphaBlk = localBlocks.find((b) => b.blockId === 'blk-alpha-disp')
  const shellBlockedBlk = localBlocks.find((b) => b.blockId === 'blk-shell-blocked')
  const shellIdleBlk = localBlocks.find((b) => b.blockId === 'blk-shell-idle')

  assert.equal(orionBlk?.matchedWorkerId, 'ws-wk-orion')
  assert.match(orionBlk?.matchedWorkerTitle || '', /Commander Core Patch/)
  assert.equal(orionBlk?.matchedBranch, 'feat/v090-core')
  assert.equal(orionBlk?.matchedBotName, 'Orion Copilot')
  assert.equal(orionBlk?.matchedBotId, 'bot-orion-uuid')
  assert.equal(orionBlk?.matchedBotSquad, 'command')
  assert.equal(orionBlk?.matchedWorkspaceId, 'ws-wk-orion')
  assert.equal(orionBlk?.matchedNeedsYouId, 'rex-osc:local:blk-orion-cwd')
  assert.equal(orionBlk?.matchedItemNumber, 42)

  assert.equal(alphaBlk?.matchedWorkerId, 'ws-wk-alpha')
  assert.equal(alphaBlk?.matchedBranch, 'feat/alpha-verify')
  assert.equal(alphaBlk?.matchedBotName, 'Alpha Delivery')
  assert.equal(alphaBlk?.matchedBotId, 'bot-alpha-uuid')
  assert.equal(alphaBlk?.matchedNeedsYouId, null)
  assert.equal(alphaBlk?.matchedItemNumber, null)

  assert.equal(shellBlockedBlk?.matchedNeedsYouId, 'rex-osc:local:blk-shell-blocked', 'Standalone blocked block keeps real rex-osc needsYou ID')
  assert.equal(shellBlockedBlk?.matchedItemNumber, null, 'Standalone blocked block must not fabricate an item number')
  assert.equal(shellBlockedBlk?.matchedBotName, null, 'Standalone shell block must never fabricate a Bot name from oscApp')
  assert.equal(shellBlockedBlk?.matchedWorkerId, null)
  assert.equal(shellBlockedBlk?.matchedBranch, null)

  assert.equal(shellIdleBlk?.matchedWorkerId, null)
  assert.equal(shellIdleBlk?.matchedBotName, null)
  assert.equal(shellIdleBlk?.matchedBranch, null)
  assert.equal(shellIdleBlk?.matchedNeedsYouId, null)
  assert.equal(shellIdleBlk?.matchedItemNumber, null)
})

test('v0.9.0 R1 unit regressions: P1-1 HostRexTelemetry cache isolation, P1-2 sibling CWD block guard & bound-worker matchWorkerToRexBlock, P1-3 cross-host/cross-worker needsYou scoping', async () => {
  const now = Date.now()
  let pollSeq = 1

  // P1-2 direct invariant: a worker already bound to a rexBlockId must never match a sibling block by cwd
  assert.equal(
    main.matchWorkerToRexBlock(
      { id: 'wk-bound', workspacePath: '/Users/dev/ws/shared-repo', rexBlockId: 'blk-bound-1' },
      [{ blockId: 'blk-sibling-shell', sessionId: 'sess-1', label: 'zsh', cwd: '/Users/dev/ws/shared-repo' }]
    ),
    null,
    'Bound worker must not fall back to matching a sibling block sharing cwd'
  )

  const cachedLocalRex = {
    available: true,
    version: '1.0.2',
    sessionCount: 2,
    blockCount: 4,
    latencyMs: 6,
    restoreTrustedCount: 4,
    restoreTotalCount: 4,
    restorePct: 100,
    oscCounts: { working: 3, blocked: 1, done: 0, error: 0 },
    hasGuiClient: true,
    sessions: [{ sessionId: 'sess-loc-1', label: 'cmd' }, { sessionId: 'sess-loc-2', label: 'shell' }],
    blocks: [
      {
        blockId: 'blk-bound',
        sessionId: 'sess-loc-1',
        sessionLabel: 'cmd',
        label: 'ctx_orion_1',
        cwd: '/Users/dev/ws/shared-repo',
        oscState: 'working' as const,
        oscApp: 'codex',
        oscTitle: 'Orion Worker 1',
        restoreTrusted: true,
        tailLines: ['step 1']
      },
      {
        blockId: 'blk-sibling-cwd',
        sessionId: 'sess-loc-2',
        sessionLabel: 'shell',
        label: 'zsh-sibling',
        cwd: '/Users/dev/ws/shared-repo',
        oscState: 'working' as const,
        oscApp: 'zsh',
        oscTitle: 'Interactive shell',
        restoreTrusted: true,
        tailLines: ['git status']
      },
      {
        blockId: 'blk-healthy-same-bot',
        sessionId: 'sess-loc-1',
        sessionLabel: 'cmd',
        label: 'ctx_orion_2',
        cwd: '/Users/dev/ws/orion-healthy',
        oscState: 'working' as const,
        oscApp: 'codex',
        oscTitle: 'Orion Healthy Worker',
        restoreTrusted: true,
        tailLines: ['tests running']
      },
      {
        blockId: 'shared-block-id',
        sessionId: 'sess-loc-2',
        sessionLabel: 'shell',
        label: 'local-standalone',
        cwd: '/tmp/local-standalone',
        oscState: 'working' as const,
        oscApp: 'make',
        restoreTrusted: true,
        tailLines: ['building...']
      }
    ],
    records: []
  }

  const cachedRemoteRex = {
    available: true,
    version: '1.0.2',
    sessionCount: 1,
    blockCount: 2,
    latencyMs: 14,
    restoreTrustedCount: 2,
    restoreTotalCount: 2,
    restorePct: 100,
    oscCounts: { working: 1, blocked: 1, done: 0, error: 0 },
    hasGuiClient: true,
    sessions: [{ sessionId: 'sess-rem-1', label: 'rem' }],
    blocks: [
      {
        blockId: 'shared-block-id',
        sessionId: 'sess-rem-1',
        sessionLabel: 'rem',
        label: 'rem-blocked',
        cwd: '/Users/dev/ws/remote-blocked',
        oscState: 'blocked' as const,
        oscKind: 'permission' as const,
        oscApp: 'codex',
        oscTitle: 'Remote Gate',
        oscMsg: 'Approve remote action?',
        restoreTrusted: true,
        tailLines: ['waiting']
      },
      {
        blockId: 'blk-remote-orion',
        sessionId: 'sess-rem-1',
        sessionLabel: 'rem',
        label: 'ctx_orion_rem',
        cwd: '/Users/dev/ws/remote-orion',
        oscState: 'working' as const,
        oscApp: 'codex',
        oscTitle: 'Remote Orion Worker',
        restoreTrusted: true,
        tailLines: ['working remotely']
      }
    ],
    records: []
  }

  const mockCli: CliRunner = async (args) => {
    const key = args.slice(0, 3).join(' ')
    if (key === 'bot list --json') {
      return {
        bots: [
          { id: 'bot-orion-uuid', name: 'Orion Copilot', agent: 'codex', chats: { count: 2 } },
          { id: 'bot-beta-uuid', name: 'Beta Ops', agent: 'codex', chats: { count: 1 } }
        ]
      }
    }
    if (key === 'environment list --json') {
      return { environments: [{ name: 'gpu-box', endpoints: [{ endpoint: 'ws://100.64.0.22:6768' }], state: 'connected' }] }
    }
    if (args[0] === 'worktree' && args[1] === 'ps' && args.includes('--environment')) {
      return {
        worktrees: [
          {
            worktreeId: 'ws-rem-orion',
            repo: 'cyber-hq-radar',
            displayName: 'Remote Orion Worker',
            branch: 'refs/heads/feat/rem-orion',
            bot: 'Orion Copilot',
            path: '/Users/dev/ws/remote-orion',
            status: 'working',
            lastActivityAt: now - 700
          }
        ]
      }
    }
    if (key === 'worktree ps --since') {
      return {
        worktrees: [
          {
            worktreeId: 'ws-orion-home',
            bot: 'Orion Copilot',
            botHome: true,
            path: '/Users/dev/.orca/bots/orion-copilot',
            status: 'idle',
            lastActivityAt: now - 5_000
          },
          {
            worktreeId: 'ws-beta-home',
            bot: 'Beta Ops',
            botHome: true,
            path: '/Users/dev/.orca/bots/beta-ops',
            status: 'idle',
            lastActivityAt: now - 5_000
          },
          {
            worktreeId: 'ws-wk-bound',
            repo: 'cyber-hq-radar',
            displayName: 'Orion Bound Worker',
            branch: 'refs/heads/feat/bound-worker',
            bot: pollSeq === 1 ? 'Orion Copilot' : 'Beta Ops',
            path: '/Users/dev/ws/shared-repo',
            status: 'working',
            lastActivityAt: now - 1_000
          },
          {
            worktreeId: 'ws-wk-healthy',
            repo: 'cyber-hq-radar',
            displayName: 'Orion Healthy Worker',
            branch: 'refs/heads/feat/healthy-worker',
            bot: 'Orion Copilot',
            path: '/Users/dev/ws/orion-healthy',
            status: 'working',
            lastActivityAt: now - 900
          },
          {
            worktreeId: 'ws-wk-perm',
            repo: 'cyber-hq-radar',
            displayName: 'Orion Unattached Perm Worker',
            branch: 'refs/heads/feat/perm-worker',
            bot: 'Orion Copilot',
            path: '/Users/dev/ws/no-rex-block-here',
            status: 'permission',
            lastActivityAt: now - 500
          }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list' && args.includes('--environment')) {
      return {
        workers: [
          { dispatchId: 'ctx_orion_rem', workspace: 'ws-rem-orion', state: 'working', liveness: 'alive', agent: 'codex', terminal: 'term-rem-1' }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list') {
      return {
        workers: [
          { dispatchId: 'ctx_orion_1', workspace: 'ws-wk-bound', state: 'working', liveness: 'alive', agent: 'codex', terminal: 'term-1' },
          { dispatchId: 'ctx_orion_2', workspace: 'ws-wk-healthy', state: 'working', liveness: 'alive', agent: 'codex', terminal: 'term-2' },
          { dispatchId: 'ctx_orion_perm', workspace: 'ws-wk-perm', state: 'permission', liveness: 'alive', agent: 'codex', terminal: 'term-3' }
        ]
      }
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'list') {
      return {
        items: [
          {
            uid: 'ny-orion-88',
            number: 88,
            owner: { botId: 'bot-orion-uuid', name: 'Orion Copilot' },
            title: 'Unrelated local item',
            status: 'needs_you',
            snoozedUntil: null,
            chat: { id: 'chat-orion', kind: 'chat', title: 'orion-cmd' },
            updatedAt: now - 1_200
          }
        ]
      }
    }
    return { workers: [], worktrees: [], items: [] }
  }

  const mockMetrics: MetricsRunner = async () => ({
    cpuPct: 20, ramPct: 40, ramUsedGb: 12, ramTotalGb: 32, diskPct: 30, diskFreeGb: 200, load1: 0.7, cores: 8, osName: 'Linux', gpu: null
  })
  const orcaApi = {
    host: {
      call: async (method: string) => {
        if (method === 'settings.get') return { settings: { rexIntegration: 'on' } }
        if (method === 'workspace.list') {
          return {
            workspaces: [
              { id: 'ws-wk-bound', kind: 'worktree', name: 'feat/bound-worker', branch: 'feat/bound-worker', path: '/Users/dev/ws/shared-repo', hostId: 'local', status: { state: 'active', terminalCount: 1, lastActivityAt: now - 1_000 } },
              { id: 'ws-wk-healthy', kind: 'worktree', name: 'feat/healthy-worker', branch: 'feat/healthy-worker', path: '/Users/dev/ws/orion-healthy', hostId: 'local', status: { state: 'active', terminalCount: 1, lastActivityAt: now - 900 } },
              { id: 'ws-wk-perm', kind: 'worktree', name: 'feat/perm-worker', branch: 'feat/perm-worker', path: '/Users/dev/ws/no-rex-block-here', hostId: 'local', status: { state: 'permission', terminalCount: 1, lastActivityAt: now - 500 } }
            ]
          }
        }
        return null
      }
    },
    panels: { handle() {}, post() {} },
    commands: { register() {} },
    events: { on() {} },
    log() {}
  } as unknown as Parameters<typeof main.collectHqSnapshot>[0]

  const rexOpts = {
    rexProbeRunner: {
      async discoverHosts() { return [] },
      async probeHost({ hostId }: { hostId: string }) {
        if (hostId === 'local') return cachedLocalRex
        if (hostId === 'gpu-box') return cachedRemoteRex
        return null
      }
    },
    rsiEvalRunner: async () => null
  }

  // Poll 1
  const snap1 = await main.collectHqSnapshot(
    orcaApi, mockCli, mockMetrics, [], async () => null, undefined, noopHubRelay,
    undefined, undefined, undefined, undefined, undefined, rexOpts
  )
  // Poll 2 mutates bot ownership of ws-wk-bound while reusing identical cachedLocalRex/cachedRemoteRex references
  pollSeq = 2
  const snap2 = await main.collectHqSnapshot(
    orcaApi, mockCli, mockMetrics, [], async () => null, undefined, noopHubRelay,
    undefined, undefined, undefined, undefined, undefined, rexOpts
  )

  // P1-1: Caller's cached HostRexTelemetry objects must NEVER be mutated; snap1 must stay isolated from snap2
  assert.equal((cachedLocalRex.blocks[0] as { matchedBotName?: string }).matchedBotName, undefined, 'Caller cachedLocalRex block must remain unmutated')
  assert.equal((cachedLocalRex.blocks[0] as { matchedWorkerId?: string }).matchedWorkerId, undefined, 'Caller cachedLocalRex block must remain unmutated')
  const snap1Bound = snap1.hosts.find((h) => h.id === 'local')?.rex?.blocks?.find((b) => b.blockId === 'blk-bound')
  const snap2Bound = snap2.hosts.find((h) => h.id === 'local')?.rex?.blocks?.find((b) => b.blockId === 'blk-bound')
  assert.equal(snap1Bound?.matchedBotName, 'Orion Copilot', 'Poll 1 snapshot must preserve original attribution after Poll 2')
  assert.equal(snap2Bound?.matchedBotName, 'Beta Ops', 'Poll 2 snapshot must reflect updated attribution independently')

  // P1-2: Sibling block sharing cwd with blk-bound must keep null worker/bot/branch attribution
  const snap1Blocks = snap1.hosts.find((h) => h.id === 'local')?.rex?.blocks || []
  const siblingBlk = snap1Blocks.find((b) => b.blockId === 'blk-sibling-cwd')
  assert.equal(siblingBlk?.matchedWorkerId, null, 'Sibling block sharing cwd must not steal bound worker ID')
  assert.equal(siblingBlk?.matchedBotName, null, 'Sibling block sharing cwd must not steal bound bot name')
  assert.equal(siblingBlk?.matchedBranch, null, 'Sibling block sharing cwd must not steal bound branch')

  // P1-3: Cross-host identical blockId, cross-worker perm:*, and unrelated item #88 must NOT leak
  const sharedLocalBlk = snap1Blocks.find((b) => b.blockId === 'shared-block-id')
  assert.equal(sharedLocalBlk?.matchedNeedsYouId, null, 'Cross-host rex-osc:gpu-box:shared-block-id must not leak onto local shared-block-id')
  assert.equal(sharedLocalBlk?.matchedItemNumber, null)

  const healthySameBotBlk = snap1Blocks.find((b) => b.blockId === 'blk-healthy-same-bot')
  assert.equal(healthySameBotBlk?.matchedWorkerId, 'ws-wk-healthy')
  assert.equal(healthySameBotBlk?.matchedNeedsYouId, null, 'perm:local:ws-wk-perm and unrelated item #88 must not leak onto healthy working block')
  assert.equal(healthySameBotBlk?.matchedItemNumber, null)

  const remoteOrionBlk = snap1.hosts.find((h) => h.id === 'gpu-box')?.rex?.blocks?.find((b) => b.blockId === 'blk-remote-orion')
  assert.equal(remoteOrionBlk?.matchedWorkerId, 'ctx_orion_rem')
  assert.equal(remoteOrionBlk?.matchedNeedsYouId, null, 'Local perm:* and local item #88 must not leak across hosts onto gpu-box working block')
  assert.equal(remoteOrionBlk?.matchedItemNumber, null)
})

test('v0.9.0 Chrome 146 CDP E2E: Commander Octahedron core, Phase-Lock calibrating->locked sync + canvas diff, Priority Decision Lock, [ORCA ↗] dispatch, attribution pills, REC 1080P & silent fallback', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')

  const browserBin = await (async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser')
    for (const c of candidates) { try { await fs.access(c); return c } catch {} }
    return null
  })()
  if (!browserBin) {
    throw new Error('Headless Chromium/Chrome binary is required for v0.9.0 Commander War Room CDP verification')
  }

  const panelHtml = await fs.readFile(fileURLToPath(new URL('./panel.html', import.meta.url).href), 'utf8')
  const now = Date.now()
  const activeSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'DEV-HOST',
    summary: { totalBots: 2, workingBots: 1, onlineHosts: 3, activeWorkers: 2, recentWorkers: 2, needsYouCount: 1 },
    hosts: [
      {
        id: 'local', label: 'DEV-HOST', role: 'CONTROL PLANE', endpoint: 'local', online: true, isControlPlane: true,
        activeWorkers: 1, totalWorkspaces: 2, specs: '10C · 32GB · Linux',
        metrics: { cpuPct: 28, ramPct: 48, ramUsedGb: 15, ramTotalGb: 32, diskPct: 35, diskFreeGb: 200, load1: 1.1, cores: 10, osName: 'Linux', gpu: null },
        rex: {
          available: true, version: '1.0.2', sessionCount: 2, blockCount: 2, latencyMs: 6,
          restoreTrustedCount: 2, restoreTotalCount: 2, restorePct: 100,
          oscCounts: { working: 1, blocked: 1, done: 0, error: 0 }, hasGuiClient: true,
          sessions: [{ sessionId: 'sess-loc-1', label: 'cmd' }, { sessionId: 'sess-loc-2', label: 'shell' }],
          blocks: [
            {
              blockId: 'blk-orion', sessionId: 'sess-loc-1', sessionLabel: 'cmd', label: 'orion-core',
              cwd: '/Users/dev/ws/orion-core', oscState: 'blocked', oscKind: 'permission', oscApp: 'codex',
              oscTitle: 'Commander Gate', oscMsg: 'Approve rollout?', restoreTrusted: true, restoreRule: 'codex-resume',
              tailLines: ['[orion] waiting for commander approval'], rawBytes: 900, tailBytes: 42,
              matchedWorkerId: 'wk-orion', matchedWorkerTitle: 'Commander Core', matchedBranch: 'feat/v090-core',
              matchedBotName: 'Orion Copilot', matchedBotId: 'bot-orion-uuid', matchedBotSquad: 'command',
              matchedWorkspaceId: 'ws-orion', matchedNeedsYouId: 'rex-osc:local:blk-orion', matchedItemNumber: 42
            },
            {
              blockId: 'blk-shell-standalone', sessionId: 'sess-loc-2', sessionLabel: 'shell', label: 'zsh-tail',
              cwd: '/tmp/scratch', oscState: 'working', oscApp: 'make',
              oscTitle: 'Building artifact', restoreTrusted: true, restoreRule: 'shell-cwd',
              tailLines: ['[make] linking target ok'], rawBytes: 400, tailBytes: 26,
              matchedWorkerId: null, matchedWorkerTitle: null, matchedBranch: null,
              matchedBotName: null, matchedBotId: null, matchedBotSquad: null,
              matchedWorkspaceId: null, matchedNeedsYouId: null, matchedItemNumber: null
            }
          ]
        }
      },
      {
        id: 'gpu-box', label: 'GPU-BOX', role: 'GPU COMPUTE NODE', endpoint: 'ws://100.64.0.10:6768', online: true, isControlPlane: false,
        activeWorkers: 1, totalWorkspaces: 1, specs: '32C · 128GB · Linux',
        metrics: { cpuPct: 44, ramPct: 52, ramUsedGb: 66, ramTotalGb: 128, diskPct: 40, diskFreeGb: 500, load1: 2.2, cores: 32, osName: 'Linux', gpu: null },
        rex: {
          available: true, version: '1.0.2', sessionCount: 1, blockCount: 1, latencyMs: 18,
          restoreTrustedCount: 1, restoreTotalCount: 1, restorePct: 100,
          oscCounts: { working: 1, blocked: 0, done: 0, error: 0 }, hasGuiClient: true,
          sessions: [{ sessionId: 'sess-gpu-1', label: 'eval' }],
          blocks: [
            {
              blockId: 'blk-gpu-eval', sessionId: 'sess-gpu-1', sessionLabel: 'eval', label: 'alpha-eval',
              cwd: '/Users/dev/ws/alpha-eval', oscState: 'working', oscApp: 'codex',
              oscTitle: 'Running CUDA suite', oscProgress: 68, restoreTrusted: true, restoreRule: 'codex-resume',
              tailLines: ['[gpu] step 68% complete'], rawBytes: 1200, tailBytes: 30,
              matchedWorkerId: 'wk-alpha', matchedWorkerTitle: 'CUDA Suite', matchedBranch: 'feat/cuda-eval',
              matchedBotName: 'Alpha Delivery', matchedBotId: 'bot-alpha-uuid', matchedBotSquad: 'alpha',
              matchedWorkspaceId: 'ws-alpha', matchedNeedsYouId: null, matchedItemNumber: null
            }
          ]
        }
      },
      {
        id: 'qa-box', label: 'QA-BOX', role: 'PAIRED COMPUTE NODE', endpoint: 'ws://100.64.0.13:6768', online: true, isControlPlane: false,
        activeWorkers: 0, totalWorkspaces: 1, specs: '16C · 64GB · Linux',
        metrics: { cpuPct: 12, ramPct: 26, ramUsedGb: 16, ramTotalGb: 64, diskPct: 24, diskFreeGb: 300, load1: 0.3, cores: 16, osName: 'Linux', gpu: null },
        rex: {
          available: true, version: '1.0.2', sessionCount: 1, blockCount: 1, latencyMs: 25,
          restoreTrustedCount: 0, restoreTotalCount: 1, restorePct: 0,
          oscCounts: { working: 0, blocked: 0, done: 0, error: 1 }, hasGuiClient: true,
          sessions: [{ sessionId: 'sess-qa-1', label: 'qa' }],
          blocks: [
            {
              blockId: 'blk-qa-err', sessionId: 'sess-qa-1', sessionLabel: 'qa', label: 'qa-smoke',
              cwd: '/Users/dev/ws/qa-smoke', oscState: 'error', oscApp: 'vitest',
              oscTitle: 'Smoke failed', oscMsg: 'Exit code 1', restoreTrusted: false, restoreRule: 'shell-only',
              tailLines: ['FAIL 1 assertion failed'], rawBytes: 500, tailBytes: 24
            }
          ]
        }
      }
    ],
    bots: [
      {
        id: 'bot-orion-uuid', name: 'Orion Copilot', shortName: 'Orion', role: 'copilot', squad: 'command',
        botHost: 'local', primaryHost: 'local', secondaryHost: null, targetHosts: ['local'],
        agent: 'antigravity', state: 'working', chatsCount: 2, workspaceId: 'ws-b1',
        workspacePath: '/bots/orion', activeDispatchCount: 1, activeSessionTitle: 'Commander Core',
        activeToolName: 'Bash', lastActivityAt: now - 1000, needsYouCount: 1, needsYouSummary: '#42 Approve rollout?'
      },
      {
        id: 'bot-alpha-uuid', name: 'Alpha Delivery', shortName: 'Alpha', role: 'delivery', squad: 'alpha',
        botHost: 'local', primaryHost: 'gpu-box', secondaryHost: 'local', targetHosts: ['local', 'gpu-box'],
        agent: 'codex', state: 'working', chatsCount: 4, workspaceId: 'ws-b2',
        workspacePath: '/bots/alpha', activeDispatchCount: 1, activeSessionTitle: 'CUDA Suite',
        activeToolName: 'Bash', lastActivityAt: now - 800, needsYouCount: 0, needsYouSummary: null
      }
    ],
    workers: [
      {
        id: 'wk-orion', title: 'Commander Core', host: 'local', bot: 'Orion Copilot', parentBotWorkspaceId: 'ws-b1',
        squad: 'command', agent: 'codex', state: 'permission', branch: 'feat/v090-core',
        workspaceId: 'ws-orion', workspacePath: '/Users/dev/ws/orion-core', sessionId: 's-orion',
        terminalId: 't-orion', dispatchId: 'ctx-orion', sessionTitle: 'Approve rollout?',
        activeToolName: 'Bash', lastActivityAt: now - 1000, rexBlockId: 'blk-orion', rexSessionId: 'sess-loc-1', rexOscState: 'blocked'
      },
      {
        id: 'wk-alpha', title: 'CUDA Suite', host: 'gpu-box', bot: 'Alpha Delivery', parentBotWorkspaceId: 'ws-b2',
        squad: 'alpha', agent: 'codex', state: 'working', branch: 'feat/cuda-eval',
        workspaceId: 'ws-alpha', workspacePath: '/Users/dev/ws/alpha-eval', sessionId: 's-alpha',
        terminalId: 't-alpha', dispatchId: 'ctx-alpha', sessionTitle: 'Running CUDA suite',
        activeToolName: 'Bash', lastActivityAt: now - 800, progressPct: 68, progressSource: 'rex_osc7501',
        rexBlockId: 'blk-gpu-eval', rexSessionId: 'sess-gpu-1', rexOscState: 'working'
      }
    ],
    needsYou: [
      {
        id: 'rex-osc:local:blk-orion', kind: 'permission', number: 42, bot: 'Orion Copilot', botId: 'bot-orion-uuid',
        host: 'local', title: 'Commander Gate', question: 'Approve rollout?', replyCount: 0,
        chatId: null, chatTitle: 'cmd', workspaceId: 'ws-orion', workspacePath: '/Users/dev/ws/orion-core',
        terminalId: 't-orion', updatedAt: now - 1000, rexSessionId: 'sess-loc-1', rexBlockId: 'blk-orion', rexOscKind: 'permission'
      }
    ],
    events: [{ ts: now - 500, kind: 'system', message: 'CYBER HQ RADAR v0.9.0 ONLINE' }],
    opsFeed: [],
    layout: { version: 1, sfxEnabled: false, squads: [], items: [{ kind: 'bot', botKey: 'Orion Copilot' }, { kind: 'bot', botKey: 'Alpha Delivery' }] },
    rex: {
      mode: 'auto', rexAvailable: true, enabledHosts: 3, totalHosts: 3, totalSessions: 4, totalBlocks: 4,
      avgLatencyMs: 16, maxLatencyMs: 25, restoreTrustedCount: 3, restoreTotalCount: 4, restorePct: 75,
      oscCounts: { working: 2, blocked: 1, done: 0, error: 1 }, tokenSavingsPct: 88,
      capturedTrimBytes: 122, estimatedRawBytes: 3000, waitAvoidedTurns: 8, capturesCount: 4, failOnlyCapturesCount: 2,
      hosts: [
        { hostId: 'local', label: 'DEV-HOST', available: true, version: '1.0.2', sessionCount: 2, blockCount: 2, latencyMs: 6, restorePct: 100, oscBlocked: 1, oscWorking: 1, oscError: 0 },
        { hostId: 'gpu-box', label: 'GPU-BOX', available: true, version: '1.0.2', sessionCount: 1, blockCount: 1, latencyMs: 18, restorePct: 100, oscBlocked: 0, oscWorking: 1, oscError: 0 },
        { hostId: 'qa-box', label: 'QA-BOX', available: true, version: '1.0.2', sessionCount: 1, blockCount: 1, latencyMs: 25, restorePct: 0, oscBlocked: 0, oscWorking: 0, oscError: 1 }
      ],
      rsiEval: { available: true, generatedAt: '2026-12-11T04:00:00Z', botCount: 2, controllability: 91.5, efficiency: 86.0, tokenEconomy: 85.0, composite: 88.4, hardGateViolations: 0, depthLe2Pct: 98.0 }
    }
  }

  const inactiveSnap = {
    ...activeSnap,
    summary: { totalBots: 2, workingBots: 0, onlineHosts: 3, activeWorkers: 0, recentWorkers: 0, needsYouCount: 0 },
    hosts: activeSnap.hosts.map((h) => ({ ...h, activeWorkers: 0, rex: null })),
    workers: [],
    needsYou: [],
    rex: {
      mode: 'off', rexAvailable: false, enabledHosts: 0, totalHosts: 3, totalSessions: 0, totalBlocks: 0,
      avgLatencyMs: null, maxLatencyMs: null, restoreTrustedCount: 0, restoreTotalCount: 0, restorePct: null,
      oscCounts: { working: 0, blocked: 0, done: 0, error: 0 }, tokenSavingsPct: null,
      capturedTrimBytes: 0, estimatedRawBytes: 0, waitAvoidedTurns: 0, capturesCount: 0, failOnlyCapturesCount: 0,
      hosts: [], rsiEval: null
    }
  }

  let snapMode: 'active' | 'off' = 'active'
  const srv = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0]
    if (p === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(snapMode === 'active' ? activeSnap : inactiveSnap))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  const srvPort = (srv.address() as { port: number }).port
  const uDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-v090-cdp-'))
  const sess = await openHeadlessCdpSession(browserBin, uDir).catch(async (err) => {
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = sess

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__pageErrors = [];
        window.__consoleErrors = [];
        window.__openNeedsYouCalls = [];
        window.__openSessionCalls = [];
        window.__inspectSessionCalls = [];
        window.__savedVideos = [];
        window.__forceRefreshFail = false;
        window.__forceOpenNeedsYouFail = false;
        window.addEventListener('error', (e) => window.__pageErrors.push(String(e.message || e.error || e)));
        const origErr = console.error;
        console.error = (...args) => { window.__consoleErrors.push(args.map(String).join(' ')); origErr.apply(console, args); };
        window.__hqListeners = {};
        window.orca = {
          plugin: {
            on(ev, fn) { window.__hqListeners[ev] = fn; },
            async request(name, payload) {
              if (name === 'hq.getSnapshot') {
                const r = await fetch('/mock-snap');
                return await r.json();
              }
              if (name === 'hq.refresh') {
                await new Promise((r) => setTimeout(r, 180));
                if (window.__forceRefreshFail) throw new Error('Simulated refresh failure');
                const r = await fetch('/mock-snap');
                return await r.json();
              }
              if (name === 'hq.openNeedsYou') {
                window.__openNeedsYouCalls.push(payload);
                if (window.__forceOpenNeedsYouFail) {
                  return { opened: false, mode: 'inspector', detail: 'Opening Needs You inspector' };
                }
                return { opened: true, mode: 'focused', detail: 'Focused Orion Copilot' };
              }
              if (name === 'hq.inspectSession') {
                window.__inspectSessionCalls.push(payload);
                return {
                  ok: true,
                  kind: payload?.kind || 'worker',
                  host: payload?.host || 'local',
                  title: payload?.title || 'Inspector',
                  rexBlockId: payload?.rexBlockId || null,
                  rexSessionId: payload?.rexSessionId || null,
                  terminalTail: ['[rex] trimmed tail'],
                  botChats: [],
                  cliHint: null
                };
              }
              if (name === 'hq.openSession') {
                window.__openSessionCalls.push(payload);
                return { opened: true, mode: 'focused', detail: 'Opened CUDA Suite in Orca' };
              }
              if (name === 'hq.getSaveEndpoint') {
                return { url: null, token: null };
              }
              if (name === 'hq.saveVideo') {
                const isFinal = !payload?.totalChunks || payload.chunkIndex === payload.totalChunks - 1;
                if (isFinal) window.__savedVideos.push({ len: payload?.base64?.length || 0, mime: payload?.mimeType || '', totalChunks: payload?.totalChunks || 1 });
                return isFinal
                  ? { saved: true, path: '/tmp/test.mp4', bytes: 1024, format: 'mp4' }
                  : { saved: false, chunkAccepted: true, path: null, bytes: 0, format: 'mp4' };
              }
              return { ok: true };
            }
          }
        };
      `
    })

    // 1. Entry into REX WAR ROOM -> immediate calibrating -> locked progression + real canvas diff
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `http://127.0.0.1:${srvPort}/` })
    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', { expression: `document.querySelectorAll('.wr-block-card').length`, returnByValue: true })
      if (Number((chk.result as { value?: number })?.value || 0) >= 4) break
      await new Promise((r) => setTimeout(r, 25))
    }

    const entryCalib = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(() => {
        const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        const c = document.getElementById('meshCanvas');
        return {
          isWarRoom: m?.isWarRoom,
          wrCoreKind: m?.wrCoreKind,
          wrSyncState: m?.wrSyncState,
          pillText: document.getElementById('wrMeshStatusPill')?.textContent || '',
          canvasUrl1: c ? c.toDataURL() : ''
        };
      })()`
    })).result as { value: any }).value

    assert.equal(entryCalib.isWarRoom, true)
    assert.equal(entryCalib.wrCoreKind, 'commander-octahedron')
    assert.equal(entryCalib.wrSyncState, 'calibrating', 'Initial War Room entry must enter Phase-Lock calibrating state')
    assert.match(entryCalib.pillText, /PHASE SYNC/i)

    // Wait for 1100ms calibration to complete -> locked
    await new Promise((r) => setTimeout(r, 1250))

    const steadyLocked = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        const c = document.getElementById('meshCanvas');
        const canvasUrl2 = c ? c.toDataURL() : '';

        // Trigger [R] scan -> calibrating during flight + 800ms settle -> locked
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
        await new Promise((r) => setTimeout(r, 80));
        const scanCalib = window.__hqLayoutMetrics ? window.__hqLayoutMetrics().wrSyncState : null;
        const scanPill = document.getElementById('wrMeshStatusPill')?.textContent || '';
        const canvasUrlScan = c ? c.toDataURL() : '';
        await new Promise((r) => setTimeout(r, 1150));
        const scanLocked = window.__hqLayoutMetrics ? window.__hqLayoutMetrics().wrSyncState : null;

        // Verify Priority Decision Spotlight, Attribution pills & [ORCA ↗] dispatch
        const priorityHdr = document.querySelector('#wrBlockBay .wr-section-hdr.priority')?.textContent || '';
        const matrixHdr = document.querySelector('#wrBlockBay .wr-section-hdr.matrix')?.textContent || '';
        const orionCard = document.querySelector('.wr-block-card[data-wr-block="blk-orion"]');
        const alphaCard = document.querySelector('.wr-block-card[data-wr-block="blk-gpu-eval"]');
        const shellCard = document.querySelector('.wr-block-card[data-wr-block="blk-shell-standalone"]');

        orionCard?.querySelector('[data-wr-action="open-orca"]')?.click();
        await new Promise((r) => setTimeout(r, 60));
        alphaCard?.querySelector('[data-wr-action="open-orca"]')?.click();
        await new Promise((r) => setTimeout(r, 60));

        // Verify [W] toggle to COMMAND OS -> wrCoreKind === 'mesh-radar' and back to War Room
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
        await new Promise((r) => setTimeout(r, 80));
        const cmdMetrics = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
        await new Promise((r) => setTimeout(r, 80));
        const reenterSync = window.__hqLayoutMetrics ? window.__hqLayoutMetrics().wrSyncState : null;

        // Wait for lock before checking zero-scrollbar & port alignment
        await new Promise((r) => setTimeout(r, 1200));
        const m1920 = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        const stageRect = document.getElementById('meshCanvas').getBoundingClientRect();
        const z = m1920?.userZoom || 1;
        let maxPortErr = 0;
        for (const cd of (m1920?.conduits || [])) {
          const hEl = document.querySelector('.wr-host-node[data-wr-host="' + CSS.escape(cd.hostId) + '"] .wr-port-out');
          const bEl = document.querySelector('.wr-block-card[data-wr-block="' + CSS.escape(cd.workerId) + '"] .wr-port-in');
          if (hEl) {
            const r = hEl.getBoundingClientRect();
            maxPortErr = Math.max(maxPortErr, Math.hypot((r.left - stageRect.left + r.width / 2) / z - cd.src.x, (r.top - stageRect.top + r.height / 2) / z - cd.src.y));
          }
          if (bEl) {
            const r = bEl.getBoundingClientRect();
            maxPortErr = Math.max(maxPortErr, Math.hypot((r.left - stageRect.left + r.width / 2) / z - cd.dst.x, (r.top - stageRect.top + r.height / 2) / z - cd.dst.y));
          }
        }

        return {
          wrSyncState: m?.wrSyncState,
          canvasUrl2,
          scanCalib,
          scanPill,
          canvasUrlScan,
          scanLocked,
          priorityHdr,
          matrixHdr,
          orionAttrs: orionCard?.querySelector('.wr-bc-attr-row')?.innerText || '',
          alphaAttrs: alphaCard?.querySelector('.wr-bc-attr-row')?.innerText || '',
          shellAttrCount: shellCard?.querySelectorAll('.wr-bc-attr-row').length || 0,
          shellOrcaBtnCount: shellCard?.querySelectorAll('[data-wr-action="open-orca"]').length || 0,
          openNeedsYouCalls: window.__openNeedsYouCalls,
          openSessionCalls: window.__openSessionCalls,
          cmdCoreKind: cmdMetrics?.wrCoreKind,
          cmdIsWarRoom: cmdMetrics?.isWarRoom,
          reenterSync,
          docSH1920: document.documentElement.scrollHeight,
          innerH1920: window.innerHeight,
          brainScroll1920: m1920?.brainScrollable,
          computeScroll1920: m1920?.computeScrollable,
          conduitCount1920: m1920?.conduitCount,
          clamped1920: m1920?.clampedCount,
          maxPortErr1920: maxPortErr
        };
      })()`
    })).result as { value: any }).value

    assert.equal(steadyLocked.wrSyncState, 'locked')
    assert.notEqual(steadyLocked.canvasUrl2, entryCalib.canvasUrl1, 'Canvas must visually update from calibrating to steady-state locked')
    assert.equal(steadyLocked.scanCalib, 'calibrating', '[R] scan must activate calibrating state')
    assert.match(steadyLocked.scanPill, /PHASE SYNC/i)
    assert.notEqual(steadyLocked.canvasUrlScan, steadyLocked.canvasUrl2, 'Canvas must redraw scan sweep wave during [R] calibration')
    assert.equal(steadyLocked.scanLocked, 'locked', 'wrSyncState must settle back to locked after scan completes')

    assert.match(steadyLocked.priorityHdr, /COMMANDER DECISION LOCK · 2/)
    assert.match(steadyLocked.matrixHdr, /FLEET EXECUTION MATRIX · 2/)
    assert.match(steadyLocked.orionAttrs, /Orion Copilot/)
    assert.match(steadyLocked.orionAttrs, /feat\/v090-core/)
    assert.match(steadyLocked.orionAttrs, /#42/)
    assert.match(steadyLocked.alphaAttrs, /Alpha Delivery/)
    assert.match(steadyLocked.alphaAttrs, /feat\/cuda-eval/)
    assert.equal(steadyLocked.shellAttrCount, 0, 'Standalone shell block must render zero attribution pills')
    assert.equal(steadyLocked.shellOrcaBtnCount, 0, 'Standalone shell block must not render [ORCA ↗]')

    assert.equal(steadyLocked.openNeedsYouCalls.length, 1)
    assert.equal(steadyLocked.openNeedsYouCalls[0].botName, 'Orion Copilot')
    assert.equal(steadyLocked.openNeedsYouCalls[0].itemNumber, 42)
    assert.equal(steadyLocked.openSessionCalls.length, 1)
    assert.equal(steadyLocked.openSessionCalls[0].workspaceId, 'ws-alpha')
    assert.equal(steadyLocked.openSessionCalls[0].botName, 'Alpha Delivery')

    assert.equal(steadyLocked.cmdCoreKind, 'mesh-radar')
    assert.equal(steadyLocked.cmdIsWarRoom, false)
    assert.equal(steadyLocked.reenterSync, 'calibrating')

    assert.ok(steadyLocked.docSH1920 <= steadyLocked.innerH1920 + 1, `1920x1080 overflow: ${steadyLocked.docSH1920} > ${steadyLocked.innerH1920}`)
    assert.equal(steadyLocked.brainScroll1920, false)
    assert.equal(steadyLocked.computeScroll1920, false)
    assert.ok(steadyLocked.conduitCount1920 >= 4)
    assert.equal(steadyLocked.clamped1920, 0)
    assert.ok(steadyLocked.maxPortErr1920 <= 1.5, `1920x1080 max port error ${steadyLocked.maxPortErr1920} > 1.5px`)

    // 2. 1280x800 Zero-Scrollbar & Port Alignment Check
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 140))
    const check1280 = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(() => {
        const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        return {
          docSH: document.documentElement.scrollHeight,
          innerH: window.innerHeight,
          brainScroll: m?.brainScrollable,
          computeScroll: m?.computeScrollable,
          clamped: m?.clampedCount,
          conduitCount: m?.conduitCount
        };
      })()`
    })).result as { value: any }).value

    assert.ok(check1280.docSH <= check1280.innerH + 1, `1280x800 overflow: ${check1280.docSH} > ${check1280.innerH}`)
    assert.equal(check1280.brainScroll, false)
    assert.equal(check1280.computeScroll, false)
    assert.equal(check1280.clamped, 0)
    assert.ok(check1280.conduitCount >= 4)

    // 3. REC 1080P Export Parity in REX WAR ROOM (P1-4: War Room Octahedron + Blueprint without circular MATRIX SYNC / sweep radar)
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 120))
    const recRes = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const meshCanvas = document.getElementById('meshCanvas');
        const origFillText = CanvasRenderingContext2D.prototype.fillText;
        const cinemaTextCalls = [];
        CanvasRenderingContext2D.prototype.fillText = function(txt, ...rest) {
          if (this.canvas !== meshCanvas) cinemaTextCalls.push({ text: String(txt), font: this.font || '' });
          return origFillText.call(this, txt, ...rest);
        };
        try {
          document.getElementById('recBtn')?.click();
          for (let i = 0; i < 120; i++) {
            if (window.__savedVideos.length > 0 && !document.getElementById('recBtn')?.classList.contains('recording')) break;
            await new Promise((r) => setTimeout(r, 150));
          }
        } finally {
          CanvasRenderingContext2D.prototype.fillText = origFillText;
        }
        return {
          savedCount: window.__savedVideos.length,
          savedLen: window.__savedVideos[0]?.len || 0,
          stillRecording: document.getElementById('recBtn')?.classList.contains('recording') || false,
          hasRexMeshLabel: cinemaTextCalls.some((e) => e.text === 'REX MESH'),
          hasTailscaleMeshLabel: cinemaTextCalls.some((e) => e.text === 'TAILSCALE MESH'),
          hasMatrixSyncText: cinemaTextCalls.some((e) => /^(MATRIX SYNC|NEURAL CORRIDOR) \\/\\//.test(e.text)),
          hasCompassLetters: cinemaTextCalls.some((e) => (e.text === 'N' || e.text === 'S' || e.text === 'W' || e.text === 'E') && e.font.includes('10.5px')),
          hasCommanderCoreText: cinemaTextCalls.some((e) => /^(DECISION LOCK|COMMAND LOCKED|COMMAND CORE) \\/\\//.test(e.text))
        };
      })()`
    })).result as { value: any }).value

    assert.equal(recRes.savedCount, 1, 'REC 1080P in REX WAR ROOM must export video cleanly')
    assert.ok(recRes.savedLen > 100)
    assert.equal(recRes.stillRecording, false)
    assert.equal(recRes.hasRexMeshLabel, true, 'War Room REC 1080P must render REX MESH transponder')
    assert.equal(recRes.hasTailscaleMeshLabel, false, 'War Room REC 1080P must not draw Command OS TAILSCALE MESH pill')
    assert.equal(recRes.hasMatrixSyncText, false, 'War Room REC 1080P must not draw circular radar MATRIX SYNC readout')
    assert.equal(recRes.hasCompassLetters, false, 'War Room REC 1080P must not draw N/E/S/W radar compass labels')
    assert.equal(recRes.hasCommanderCoreText, true, 'War Room REC 1080P must draw Commander Octahedron Core telemetry readout')

    // 3.5 P2-3: [ORCA ↗] jumpToNeedsYou fallback passes rexBlockId, rexSessionId & dispatchId to openSessionInspector
    const nyFallbackRes = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        window.__forceOpenNeedsYouFail = true;
        window.__inspectSessionCalls.length = 0;
        document.querySelector('.wr-block-card[data-wr-block="blk-orion"] [data-wr-action="open-orca"]')?.click();
        await new Promise((r) => setTimeout(r, 80));
        window.__forceOpenNeedsYouFail = false;
        document.getElementById('siCloseBtn')?.click();
        return window.__inspectSessionCalls;
      })()`
    })).result as { value: any }).value

    assert.equal(nyFallbackRes.length, 1, 'Failed hq.openNeedsYou must fall back to hq.inspectSession')
    assert.equal(nyFallbackRes[0].rexBlockId, 'blk-orion')
    assert.equal(nyFallbackRes[0].rexSessionId, 'sess-loc-1')
    assert.equal(nyFallbackRes[0].dispatchId, 'ctx-orion')

    // 3.6 P2-1: prefers-reduced-motion: reduce failed hq.refresh must redraw locked canvas pixels
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await new Promise((r) => setTimeout(r, 80))
    const redMotionRes = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const c = document.getElementById('meshCanvas');
        const beforeUrl = c ? c.toDataURL() : '';
        const origFillText = CanvasRenderingContext2D.prototype.fillText;
        const postFailTexts = [];
        let capturePostFail = false;
        CanvasRenderingContext2D.prototype.fillText = function(txt, ...rest) {
          if (capturePostFail && this.canvas === c) postFailTexts.push(String(txt));
          return origFillText.call(this, txt, ...rest);
        };
        try {
          window.__forceRefreshFail = true;
          document.getElementById('scanBtn')?.click();
          await new Promise((r) => setTimeout(r, 60));
          const duringState = window.__hqLayoutMetrics ? window.__hqLayoutMetrics().wrSyncState : null;
          const duringUrl = c ? c.toDataURL() : '';
          capturePostFail = true;
          await new Promise((r) => setTimeout(r, 240));
          window.__forceRefreshFail = false;
          const afterState = window.__hqLayoutMetrics ? window.__hqLayoutMetrics().wrSyncState : null;
          const afterUrl = c ? c.toDataURL() : '';
          return { beforeUrl, duringState, duringUrl, afterState, afterUrl, postFailTexts };
        } finally {
          CanvasRenderingContext2D.prototype.fillText = origFillText;
        }
      })()`
    })).result as { value: any }).value

    assert.equal(redMotionRes.duringState, 'calibrating')
    assert.notEqual(redMotionRes.duringUrl, redMotionRes.beforeUrl, 'Reduced motion scan must draw calibration sweep while in flight')
    assert.equal(redMotionRes.afterState, 'locked')
    assert.notEqual(redMotionRes.afterUrl, redMotionRes.duringUrl, 'Reduced motion failed refresh must redraw canvas out of calibration sweep')
    assert.ok(
      redMotionRes.postFailTexts.some((t: string) => /^(DECISION LOCK|COMMAND LOCKED|COMMAND CORE) \/\/ /.test(t)),
      'Reduced motion failed refresh must redraw steady-state locked Commander Core readout'
    )
    assert.equal(
      redMotionRes.postFailTexts.some((t: string) => /^PHASE \/\/ /.test(t)),
      false,
      'Reduced motion failed refresh must not redraw PHASE calibrating text'
    )
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })

    // 4. Hard Silent Fallback & P2-2 mid-calibration transition when rexAvailable: false / mode: 'off'
    snapMode = 'off'
    const fallbackRes = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        // Enter calibration via [W] -> command-os -> [W] -> war-room (1100ms calibrating), then immediately push off snapshot
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
        await new Promise((r) => setTimeout(r, 25));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
        await new Promise((r) => setTimeout(r, 25));
        const midCalibState = window.__hqLayoutMetrics ? window.__hqLayoutMetrics().wrSyncState : null;
        const r = await fetch('/mock-snap');
        const nextSnap = await r.json();
        window.__hqListeners['hq.snapshot'](nextSnap);
        await new Promise((r) => setTimeout(r, 30));
        const immediateOffSync = window.__hqLayoutMetrics ? window.__hqLayoutMetrics().wrSyncState : null;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
        await new Promise((r) => setTimeout(r, 60));
        const vmSwitch = document.getElementById('viewModeSwitch');
        const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        return {
          midCalibState,
          immediateOffSync,
          warActive: document.body.classList.contains('war-room-active'),
          vmDisplay: getComputedStyle(vmSwitch).display,
          vmOffsetW: vmSwitch.offsetWidth,
          wrCoreKind: m?.wrCoreKind,
          pageErrors: window.__pageErrors,
          consoleErrors: window.__consoleErrors
        };
      })()`
    })).result as { value: any }).value

    assert.equal(fallbackRes.midCalibState, 'calibrating')
    assert.equal(fallbackRes.immediateOffSync, 'locked', 'Mid-calibration transition to rexAvailable:false must immediately clear wrSyncState to locked')
    assert.equal(fallbackRes.warActive, false)
    assert.equal(fallbackRes.vmDisplay, 'none')
    assert.equal(fallbackRes.vmOffsetW, 0)
    assert.equal(fallbackRes.wrCoreKind, 'mesh-radar')
    assert.deepEqual(fallbackRes.pageErrors, [])
    assert.deepEqual(fallbackRes.consoleErrors, [])
  } finally {
    await sess.close()
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
  }
})

test('v0.10.0 unit: validators, POSIX SSH quoting, hq.launchRexTerminal, hq.dispatchCommanderIntent, and hq.sendRexDecision', async () => {
  // 1. Safe working dir & single-line input sanitization
  assert.equal(main.isSafeWorkingDir('/Users/dev/repo'), true)
  assert.equal(main.isSafeWorkingDir('~/src/cyber-hq-radar'), true)
  assert.equal(main.isSafeWorkingDir('~/repo'), true)
  assert.equal(main.isSafeWorkingDir('~'), true)
  assert.equal(main.isSafeWorkingDir('/srv/ws/app'), true)
  assert.equal(main.isSafeWorkingDir('C:\\Work\\repo'), true)
  assert.equal(main.isSafeWorkingDir('/tmp/my workspace/sub-1'), true)
  assert.equal(main.isSafeWorkingDir(''), false)
  assert.equal(main.isSafeWorkingDir('   '), false)
  assert.equal(main.isSafeWorkingDir('-oProxyCommand=id'), false)
  assert.equal(main.isSafeWorkingDir('/tmp/a;rm -rf /'), false)
  assert.equal(main.isSafeWorkingDir('/tmp/$(id)'), false)
  assert.equal(main.isSafeWorkingDir('/tmp/`id`'), false)
  assert.equal(main.isSafeWorkingDir('/tmp/a\nwhoami'), false)
  assert.equal(main.isSafeWorkingDir('/tmp/a\x00b'), false)
  assert.equal(main.isSafeWorkingDir("/tmp/'evil'"), false)
  assert.equal(main.isSafeWorkingDir('/tmp/' + 'a'.repeat(520)), false)
  assert.equal(main.isSafeWorkingDir('../../etc/passwd'), false)
  assert.equal(main.isSafeWorkingDir('/Users/dev/../../etc'), false)
  assert.equal(main.isSafeWorkingDir('~/../../../etc'), false)
  assert.equal(main.isSafeWorkingDir('..'), false)
  assert.equal(main.isSafeWorkingDir('~otheruser'), false)
  assert.equal(main.isSafeWorkingDir('~\\..\\evil'), false)

  assert.equal(main.sanitizeSingleLineInput('\x1b[31myes\x1b[0m\r\nnow\x00\x7f\x9b', 240), 'yes now')
  assert.equal(main.sanitizeSingleLineInput('   \n\t\x00  ', 240), '')
  assert.equal(main.sanitizeSingleLineInput('abcdef', 4), 'abcd')

  // 2. buildSafeSshRexCommand uses POSIX single quotes + `--` target separator
  assert.equal(main.buildSafeSshRexCommand('-Jevil', ['whoami']), null)
  assert.equal(main.buildSafeSshRexCommand('dev@100.64.0.1', ['send', '-b', 'b1', '--', 'bad\nline']), null)
  const sshCmd = main.buildSafeSshRexCommand('dev@100.64.0.1', ['new', 'cmd', '-c', '/tmp/my repo', '--', "it's ok"])
  assert.ok(sshCmd)
  const dd = sshCmd!.args.indexOf('--')
  assert.ok(dd >= 0)
  assert.equal(sshCmd!.args[dd + 1], 'dev@100.64.0.1')
  assert.ok(sshCmd!.args[dd + 2].includes("'/tmp/my repo'"))
  assert.ok(sshCmd!.args[dd + 2].includes("'it'\"'\"'s ok'"))

  // 3. Built-in defaultRexProbeRunner guards reject bad IDs and cwds cleanly
  const badDefLaunch = await main.defaultRexProbeRunner.launchTerminal!({
    hostId: 'bad;host',
    isLocal: false,
    cwd: '/tmp/ok'
  })
  assert.equal(badDefLaunch.launched, false)
  const badDefCwd = await main.defaultRexProbeRunner.launchTerminal!({
    hostId: 'local',
    isLocal: true,
    cwd: '/tmp/a;id'
  })
  assert.equal(badDefCwd.launched, false)
  const badDefSend = await main.defaultRexProbeRunner.sendBlockInput!({
    hostId: 'local',
    isLocal: true,
    blockId: 'bad;block',
    text: 'y'
  })
  assert.equal(badDefSend.sent, false)
  for (const badTxt of ['yes\nrm -rf /', 'yes\rno', 'yes\x00evil', '\x1b[31mhi', '   ', 'a'.repeat(241)]) {
    const strictReject = await main.defaultRexProbeRunner.sendBlockInput!({
      hostId: 'local',
      isLocal: true,
      blockId: 'blk-ok',
      text: badTxt
    })
    assert.equal(strictReject.sent, false, `defaultRexProbeRunner.sendBlockInput must strictly reject ${JSON.stringify(badTxt)}`)
  }

  // P1-2 pre-snapshot fail-closed check: hq.sendRexDecision before initial snapshot populates must fail closed
  const preSnapSendCalls: any[] = []
  const preSnapHost = mockHost({
    results: {
      'settings.get': { settings: { rexIntegration: 'on' } },
      'workspace.list': { workspaces: [], truncated: false },
      'agents.list': { agents: [] }
    }
  })
  const preSnapMod = {
    default: (orca: any) =>
      main.default(orca, async () => ({}), async () => null, async () => ({ saved: false, path: null, bytes: 0, format: 'mp4' }), async () => true, async () => null, noopHubRelay, undefined, {
        eagerWallServer: false,
        rexProbeRunner: {
          async discoverHosts() { return [] },
          async probeHost() {
            return {
              available: false,
              sessionCount: 0,
              blockCount: 0,
              restoreTrustedCount: 0,
              restoreTotalCount: 0,
              restorePct: null,
              oscCounts: { working: 0, blocked: 0, done: 0, error: 0 },
              sessions: [],
              blocks: []
            }
          },
          async sendBlockInput(params) {
            preSnapSendCalls.push(params)
            return { sent: true, detail: 'should not run' }
          }
        }
      }),
    deactivate: main.deactivate
  }
  const wPreSnap = await mountWorker(preSnapMod, { host: preSnapHost })
  try {
    const preSnapRes = await wPreSnap.request('hq.sendRexDecision', {
      host: 'local',
      blockId: 'blk-blocked',
      decision: 'approve'
    })
    assert.equal(preSnapRes.sent, false, 'hq.sendRexDecision must fail closed before snapshot populates target block')
    assert.equal(preSnapSendCalls.length, 0)
  } finally {
    await wPreSnap.deactivate()
  }

  // 4. Worker IPC handlers with mocked runners & CLI argv verification
  const launchCalls: any[] = []
  const probeCalls: any[] = []
  const sendCalls: any[] = []
  const cliCalls: string[][] = []

  const host = mockHost({
    results: {
      'settings.get': { settings: { rexIntegration: 'on' } },
      'workspace.list': { workspaces: [], truncated: false },
      'agents.list': { agents: [] }
    }
  })

  const mockCli: CliRunner = async (args) => {
    cliCalls.push([...args])
    const key = args.slice(0, 3).join(' ')
    if (key === 'bot list --json' || key.startsWith('bot list')) {
      return {
        bots: [
          { id: 'bot-orion', name: 'Orion Copilot', role: 'copilot', agent: 'antigravity', workspaceId: 'ws-bot-orion' },
          { id: 'bot-qa', name: 'QA Guard', role: 'qa', agent: 'codex', workspaceId: 'ws-bot-qa' }
        ]
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'send') {
      return { ok: true, messageId: 'msg_cli_101' }
    }
    if (key === 'environment list --json') {
      return { environments: [{ name: 'gpu-box', status: 'connected', endpoints: [{ endpoint: 'ws://100.64.0.22:4777' }] }] }
    }
    return {}
  }

  const mod = {
    default: (orca: any) =>
      main.default(orca, mockCli, async () => ({ cpuPct: 12, ramPct: 40, ramUsedGb: 8, ramTotalGb: 20, diskPct: 30, diskFreeGb: 100, load1: 0.4 }), async () => ({ saved: false, path: null, bytes: 0, format: 'mp4' }), async () => true, async () => null, noopHubRelay, undefined, {
        eagerWallServer: false,
        rexProbeRunner: {
          async discoverHosts() { return [{ label: 'gpu-box', endpointHost: '100.64.0.22' }] },
          async probeHost({ hostId }) {
            if (hostId === 'local') {
              return {
                available: true,
                version: '1.0.1',
                sessionCount: 1,
                blockCount: 2,
                latencyMs: 6,
                restoreTrustedCount: 2,
                restoreTotalCount: 2,
                restorePct: 100,
                oscCounts: { working: 1, blocked: 1, done: 0, error: 0 },
                hasGuiClient: true,
                sessions: [{ sessionId: 'sess-loc', label: 'main' }],
                blocks: [
                  { blockId: 'blk-blocked', sessionId: 'sess-loc', label: 'gate', cwd: '/Users/dev/app', oscState: 'blocked', oscKind: 'permission' },
                  { blockId: 'blk-working', sessionId: 'sess-loc', label: 'build', cwd: '/Users/dev/app', oscState: 'working' }
                ]
              }
            }
            return {
              available: true,
              version: '1.0.1',
              sessionCount: 1,
              blockCount: 1,
              latencyMs: 18,
              restoreTrustedCount: 1,
              restoreTotalCount: 1,
              restorePct: 100,
              oscCounts: { working: 1, blocked: 0, done: 0, error: 0 },
              hasGuiClient: false,
              sessions: [{ sessionId: 'sess-gpu', label: 'train' }],
              blocks: [{ blockId: 'blk-gpu-1', sessionId: 'sess-gpu', label: 'cuda', cwd: '/srv/gpu/repo', oscState: 'working' }]
            }
          },
          async launchTerminal(params) {
            launchCalls.push(params)
            return { launched: true, mode: 'gui_attached', host: params.hostId, sessionId: 'sess-new-1', blockId: 'blk-new-1', detail: 'Launched' }
          },
          async sendBlockInput(params) {
            sendCalls.push(params)
            return { sent: true, detail: `Sent to ${params.blockId}` }
          },
          async runHostProbe(params) {
            probeCalls.push(params)
            return { launched: true, sessionId: 'sess-probe-1', blockId: 'blk-probe-1', detail: `Probe ${params.preset}` }
          }
        }
      }),
    deactivate: main.deactivate
  }

  const w = await mountWorker(mod, { host })
  try {
    await w.request('hq.getSnapshot')

    // 4a. hq.launchRexTerminal validation & dispatch + P1-1 rogue host rejection
    const rogueHostTerm = await w.request('hq.launchRexTerminal', { host: 'evil.attacker.com', cwd: '/tmp' })
    assert.equal(rogueHostTerm.launched, false)
    assert.match(rogueHostTerm.detail, /^Invalid host target/)
    assert.equal(launchCalls.length, 0)

    const badHostTerm = await w.request('hq.launchRexTerminal', { host: 'gpu;id', cwd: '/tmp' })
    assert.equal(badHostTerm.launched, false)
    assert.match(badHostTerm.detail, /^Invalid /)

    const badCwdTerm = await w.request('hq.launchRexTerminal', { host: 'local', cwd: '/tmp/foo;whoami' })
    assert.equal(badCwdTerm.launched, false)
    assert.match(badCwdTerm.detail, /^Invalid /)

    const badTraversalTerm = await w.request('hq.launchRexTerminal', { host: 'local', cwd: '/Users/dev/../../etc' })
    assert.equal(badTraversalTerm.launched, false)
    assert.match(badTraversalTerm.detail, /^Invalid /)

    const okTerm = await w.request('hq.launchRexTerminal', { host: 'gpu-box', cwd: '/srv/gpu/repo', sessionLabel: 'ops check!', attachGui: true })
    assert.equal(okTerm.launched, true)
    assert.equal(okTerm.mode, 'gui_attached')
    assert.equal(launchCalls.length, 1)
    assert.equal(launchCalls[0].hostId, 'gpu-box')
    assert.equal(launchCalls[0].cwd, '/srv/gpu/repo')
    assert.equal(launchCalls[0].sessionLabel, 'ops-check')

    // 4b. hq.dispatchCommanderIntent: auto -> copilot, bot -> explicit, host -> allowlisted only
    const badEmpty = await w.request('hq.dispatchCommanderIntent', { targetType: 'auto', intent: '   \n\x00  ' })
    assert.equal(badEmpty.dispatched, false)
    assert.match(badEmpty.detail, /^Invalid /)

    const badLen = await w.request('hq.dispatchCommanderIntent', { targetType: 'auto', intent: 'x'.repeat(1205) })
    assert.equal(badLen.dispatched, false)
    assert.match(badLen.detail, /^Invalid /)

    const okAuto = await w.request('hq.dispatchCommanderIntent', {
      targetType: 'auto',
      host: 'gpu-box',
      intent: 'Audit blocked jobs and report status'
    })
    assert.equal(okAuto.dispatched, true)
    assert.equal(okAuto.route, 'orca_bot')
    assert.equal(okAuto.target, 'bot:Orion Copilot')
    assert.equal(okAuto.messageId, 'msg_cli_101')
    const orchArgv = cliCalls.find((a) => a[0] === 'orchestration' && a[1] === 'send')
    assert.ok(orchArgv, 'Must invoke orca orchestration send via argv array')
    assert.ok(orchArgv!.includes('--to') && orchArgv!.includes('bot:Orion Copilot'))
    assert.ok(orchArgv!.includes('--type') && orchArgv!.includes('handoff'))
    assert.ok(orchArgv!.includes('--json'))

    const badBot = await w.request('hq.dispatchCommanderIntent', { targetType: 'bot', botName: 'Ghost;Bot', intent: 'hi' })
    assert.equal(badBot.dispatched, false)
    assert.match(badBot.detail, /^Invalid /)

    const okBot = await w.request('hq.dispatchCommanderIntent', { targetType: 'bot', botName: 'QA Guard', intent: 'Verify smoke tests' })
    assert.equal(okBot.dispatched, true)
    assert.equal(okBot.target, 'bot:QA Guard')

    const badHostCmd = await w.request('hq.dispatchCommanderIntent', { targetType: 'host', host: 'local', intent: 'rm -rf /', probePreset: null })
    assert.equal(badHostCmd.dispatched, false)
    assert.match(badHostCmd.detail, /^Invalid /)

    const badHostPreset = await w.request('hq.dispatchCommanderIntent', {
      targetType: 'host',
      host: 'local',
      intent: 'custom',
      probePreset: 'shell-exec' as any
    })
    assert.equal(badHostPreset.dispatched, false)
    assert.match(badHostPreset.detail, /^Invalid /)

    const rogueHostProbe = await w.request('hq.dispatchCommanderIntent', {
      targetType: 'host',
      host: 'evil.attacker.com',
      intent: 'health-probe',
      probePreset: 'health-probe'
    })
    assert.equal(rogueHostProbe.dispatched, false)
    assert.match(rogueHostProbe.detail, /^Invalid host target/)
    assert.equal(probeCalls.length, 0)

    for (const preset of ['health-probe', 'gpu-vram', 'disk-df', 'git-status'] as const) {
      const okProbe = await w.request('hq.dispatchCommanderIntent', {
        targetType: 'host',
        host: 'gpu-box',
        intent: preset,
        probePreset: preset
      })
      assert.equal(okProbe.dispatched, true)
      assert.equal(okProbe.route, 'rex_probe')
      assert.equal(okProbe.blockId, 'blk-probe-1')
    }
    assert.equal(probeCalls.length, 4)

    // 4c. hq.sendRexDecision: blocked-only enforcement + P1-1 rogue host + P1-2 strict custom text validation
    const rogueHostDec = await w.request('hq.sendRexDecision', {
      host: 'evil.attacker.com',
      blockId: 'blk-blocked',
      decision: 'approve'
    })
    assert.equal(rogueHostDec.sent, false)
    assert.match(rogueHostDec.detail, /^Invalid host target/)

    const nonBlockedRes = await w.request('hq.sendRexDecision', { host: 'local', blockId: 'blk-working', decision: 'approve' })
    assert.equal(nonBlockedRes.sent, false)
    assert.match(nonBlockedRes.detail, /not in blocked state/i)

    const unknownBlockRes = await w.request('hq.sendRexDecision', { host: 'local', blockId: 'blk-does-not-exist', decision: 'approve' })
    assert.equal(unknownBlockRes.sent, false)
    assert.match(unknownBlockRes.detail, /not found/i)

    for (const badCustom of [
      '\x1b[31m\x00\n',
      'yes\nrm -rf /',
      'yes\rno',
      'yes\x00evil',
      '\x1b[31mhi',
      '   ',
      'a'.repeat(241)
    ]) {
      const badCustomRes = await w.request('hq.sendRexDecision', {
        host: 'local',
        blockId: 'blk-blocked',
        decision: 'custom',
        text: badCustom
      })
      assert.equal(badCustomRes.sent, false, `Must strictly reject unsafe custom reply ${JSON.stringify(badCustom)}`)
      assert.match(badCustomRes.detail, /^Invalid /)
    }
    assert.equal(sendCalls.length, 0, 'Rejected decisions must produce 0 CLI sends')

    const okApprove = await w.request('hq.sendRexDecision', { host: 'local', blockId: 'blk-blocked', decision: 'approve' })
    assert.equal(okApprove.sent, true)
    const okDeny = await w.request('hq.sendRexDecision', { host: 'local', blockId: 'blk-blocked', decision: 'deny' })
    assert.equal(okDeny.sent, true)
    const okCustom = await w.request('hq.sendRexDecision', {
      host: 'local',
      blockId: 'blk-blocked',
      decision: 'custom',
      text: 'proceed step 2'
    })
    assert.equal(okCustom.sent, true)
    assert.equal(sendCalls.length, 3)
    assert.equal(sendCalls[0].text, 'y')
    assert.equal(sendCalls[1].text, 'n')
    assert.equal(sendCalls[2].text, 'proceed step 2')
  } finally {
    await w.deactivate()
  }
})

test('v0.10.0 security: HTTP wallboard enforces X-HQ-Token timingSafeEqual, Origin/Sec-Fetch-Site CSRF guards, and 204 /favicon.ico', async () => {
  const host = mockHost({
    results: {
      'settings.get': { settings: { rexIntegration: 'on' } },
      'workspace.list': { workspaces: [], truncated: false },
      'agents.list': { agents: [] }
    }
  })
  const mockCli: CliRunner = async (args) => {
    const key = args.slice(0, 3).join(' ')
    if (key.startsWith('bot list')) {
      return { bots: [{ id: 'b1', name: 'Orion Copilot', role: 'copilot', agent: 'antigravity', workspaceId: 'ws-b1' }] }
    }
    return {}
  }

  const mod = {
    default: (orca: any) =>
      main.default(orca, mockCli, async () => null, async () => ({ saved: false, path: null, bytes: 0, format: 'mp4' }), async () => true, async () => null, noopHubRelay, undefined, {
        eagerWallServer: true,
        commanderDispatchRunner: async ({ botName }) => ({ dispatched: true, messageId: 'msg_http_1', detail: `Dispatched to ${botName}` }),
        rexProbeRunner: {
          async discoverHosts() { return [] },
          async probeHost() {
            return {
              available: true,
              version: '1.0.1',
              sessionCount: 1,
              blockCount: 1,
              latencyMs: 5,
              restoreTrustedCount: 1,
              restoreTotalCount: 1,
              restorePct: 100,
              oscCounts: { working: 0, blocked: 1, done: 0, error: 0 },
              hasGuiClient: true,
              sessions: [{ sessionId: 'sess-1', label: 'gate' }],
              blocks: [{ blockId: 'blk-1', sessionId: 'sess-1', label: 'gate', cwd: '/tmp', oscState: 'blocked' }]
            }
          },
          async launchTerminal({ hostId }) {
            return { launched: true, mode: 'session_created', host: hostId, sessionId: 'sess-new', blockId: 'blk-new', detail: 'Launched' }
          },
          async sendBlockInput({ blockId }) {
            return { sent: true, detail: `Sent to ${blockId}` }
          },
          async runHostProbe({ preset }) {
            return { launched: true, sessionId: 'sess-p', blockId: 'blk-p', detail: `Probe ${preset}` }
          }
        }
      }),
    deactivate: main.deactivate
  }

  const w = await mountWorker(mod, { host })
  try {
    await w.request('hq.getSnapshot')
    const wall = await w.request('hq.openFullscreenWall')
    assert.ok(wall.url)
    const wallUrl = new URL(wall.url!)
    const wallPort = wallUrl.port
    const wallToken = wallUrl.searchParams.get('token') || ''
    const base = `http://127.0.0.1:${wallPort}`

    // 1. /favicon.ico returns 204 cleanly BEFORE auth
    const favRes = await fetch(`${base}/favicon.ico`)
    assert.equal(favRes.status, 204)

    // 2. Test CSRF / Token header checks across all 3 mutating Commander routes
    const endpoints = [
      { path: '/api/launch-rex-terminal', body: { host: 'local', cwd: '/tmp' } },
      { path: '/api/commander-intent', body: { targetType: 'auto', intent: 'Status check' } },
      { path: '/api/rex-decision', body: { host: 'local', blockId: 'blk-1', decision: 'approve' } }
    ]

    for (const ep of endpoints) {
      // Query token alone without X-HQ-Token header -> 403
      const qOnly = await fetch(`${base}${ep.path}?token=${encodeURIComponent(wallToken)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ep.body)
      })
      assert.equal(qOnly.status, 403, `${ep.path} must reject query-token-only requests with 403`)

      // Wrong X-HQ-Token header -> 403
      const badTok = await fetch(`${base}${ep.path}?token=${encodeURIComponent(wallToken)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-HQ-Token': 'wrong-token-0000' },
        body: JSON.stringify(ep.body)
      })
      assert.equal(badTok.status, 403, `${ep.path} must reject mismatched X-HQ-Token with 403`)

      // Cross-site Sec-Fetch-Site -> 403
      const crossSite = await fetch(`${base}${ep.path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-HQ-Token': wallToken,
          'Sec-Fetch-Site': 'cross-site'
        },
        body: JSON.stringify(ep.body)
      })
      assert.equal(crossSite.status, 403, `${ep.path} must reject Sec-Fetch-Site: cross-site with 403`)

      // Foreign Origin -> 403
      const badOrigin = await fetch(`${base}${ep.path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-HQ-Token': wallToken,
          Origin: 'https://evil.example'
        },
        body: JSON.stringify(ep.body)
      })
      assert.equal(badOrigin.status, 403, `${ep.path} must reject cross-origin Origin header with 403`)

      // Valid loopback Origin + Sec-Fetch-Site: same-origin + X-HQ-Token -> 200
      const okRes = await fetch(`${base}${ep.path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-HQ-Token': wallToken,
          'Sec-Fetch-Site': 'same-origin',
          Origin: `http://127.0.0.1:${wallPort}`
        },
        body: JSON.stringify(ep.body)
      })
      assert.equal(okRes.status, 200, `${ep.path} must accept trusted same-origin X-HQ-Token mutation`)
    }

    // 3. Invalid payload returns 400 + P1-1 rogue host / P1-2 strict custom text return 400
    const badHostIntent = await fetch(`${base}/api/commander-intent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-HQ-Token': wallToken,
        'Sec-Fetch-Site': 'same-origin',
        Origin: `http://127.0.0.1:${wallPort}`
      },
      body: JSON.stringify({ targetType: 'host', host: 'local', intent: 'whoami', probePreset: null })
    })
    assert.equal(badHostIntent.status, 400)

    const rogueLaunchHttp = await fetch(`${base}/api/launch-rex-terminal`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-HQ-Token': wallToken,
        'Sec-Fetch-Site': 'same-origin',
        Origin: `http://127.0.0.1:${wallPort}`
      },
      body: JSON.stringify({ host: 'evil.attacker.com', cwd: '/tmp' })
    })
    assert.equal(rogueLaunchHttp.status, 400)

    const badCustomDecHttp = await fetch(`${base}/api/rex-decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-HQ-Token': wallToken,
        'Sec-Fetch-Site': 'same-origin',
        Origin: `http://127.0.0.1:${wallPort}`
      },
      body: JSON.stringify({ host: 'local', blockId: 'blk-1', decision: 'custom', text: 'yes\nrm -rf /' })
    })
    assert.equal(badCustomDecHttp.status, 400)

    // 4. P1-4 Malformed percent-encoding in query string returns 400 cleanly without crashing the server
    const malformedQueryRes = await fetch(`http://127.0.0.1:${wallPort}/?token=%E0%A4%A`)
    assert.equal(malformedQueryRes.status, 400)
    const afterMalformedSnap = await fetch(`${base}/api/snapshot?token=${encodeURIComponent(wallToken)}`)
    assert.equal(afterMalformedSnap.status, 200)
  } finally {
    await w.deactivate()
  }
})

test('v0.10.0 Chrome 146 CDP E2E: [+ TERM], [K] Intent Bar + guards, 2-step armed WAIT ON YOU micro-decisions, 1920x1080 & 1280x800 zero-scrollbars, and silent fallback', async () => {
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  const os = await import('node:os')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')

  const browserBin = await (async (): Promise<string | null> => {
    const candidates: string[] = []
    if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
    const pupRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
    try {
      const vers = await fs.readdir(pupRoot)
      for (const v of vers.sort().reverse()) {
        candidates.push(path.join(pupRoot, v, 'chrome-linux64', 'chrome'))
        candidates.push(path.join(pupRoot, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      }
    } catch {}
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser')
    for (const c of candidates) { try { await fs.access(c); return c } catch {} }
    return null
  })()
  if (!browserBin) {
    assert.ok(true, 'Chrome/Chromium not installed in this environment; skipping headless CDP test')
    return
  }

  const hereDir = path.dirname(fileURLToPath(import.meta.url))
  const panelHtml = await fs.readFile(path.join(hereDir, 'panel.html'), 'utf8')
  const now = Date.now()

  const activeSnap = {
    generatedAt: now,
    controlHostId: 'local',
    controlHostLabel: 'Mac Studio',
    hosts: [
      {
        id: 'local',
        label: 'Mac Studio',
        role: 'Control Plane',
        endpoint: 'local',
        online: true,
        isControlPlane: true,
        activeWorkers: 1,
        totalWorkspaces: 2,
        specs: '16C · 64GB',
        metrics: { cpuPct: 24, ramPct: 45, ramUsedGb: 29, ramTotalGb: 64, diskPct: 36, diskFreeGb: 512, load1: 1.2 },
        rex: {
          available: true,
          version: '1.0.1',
          sessionCount: 1,
          blockCount: 2,
          latencyMs: 6,
          restoreTrustedCount: 2,
          restoreTotalCount: 2,
          restorePct: 100,
          oscCounts: { working: 1, blocked: 1, done: 0, error: 0 },
          hasGuiClient: true,
          sessions: [{ sessionId: 'sess-loc', label: 'control' }],
          blocks: [
            {
              blockId: 'blk-orion',
              sessionId: 'sess-loc',
              sessionLabel: 'control',
              label: 'orion-gate',
              cwd: null,
              processName: 'codex',
              oscState: 'blocked',
              oscKind: 'permission',
              oscTitle: 'Approve deployment dry-run?',
              oscApp: 'codex',
              restoreTrusted: true,
              tailLines: ['Waiting for commander confirmation [y/n]'],
              matchedWorkerId: 'w-orion',
              matchedWorkerTitle: 'feat-v0100',
              matchedBranch: 'feat/v0100',
              matchedBotName: 'Orion Copilot',
              matchedBotId: 'bot-orion',
              matchedBotSquad: 'core',
              matchedWorkspaceId: 'ws-orion',
              matchedNeedsYouId: 'ny-orion-1',
              matchedItemNumber: 88
            },
            {
              blockId: 'blk-work-1',
              sessionId: 'sess-loc',
              sessionLabel: 'control',
              label: 'unit-runner',
              cwd: '/Users/dev/ws/cyber-hq-radar',
              processName: 'node',
              oscState: 'working',
              oscProgress: 65,
              oscTitle: 'Running tests',
              restoreTrusted: true,
              tailLines: ['[pass] 62/62 tests']
            }
          ]
        }
      },
      {
        id: 'gpu-box',
        label: 'Linux GPU',
        role: 'Compute GPU',
        endpoint: 'ws://100.64.0.20:4777',
        online: true,
        isControlPlane: false,
        activeWorkers: 1,
        totalWorkspaces: 1,
        specs: 'RTX 4090 · 24GB',
        metrics: {
          cpuPct: 38,
          ramPct: 50,
          ramUsedGb: 32,
          ramTotalGb: 64,
          diskPct: 40,
          diskFreeGb: 800,
          load1: 2.1,
          gpu: { name: 'RTX 4090', utilPct: 72, vramUsedMiB: 14000, vramTotalMiB: 24576, tempC: 61, powerW: 240 }
        },
        rex: {
          available: true,
          version: '1.0.1',
          sessionCount: 1,
          blockCount: 1,
          latencyMs: 19,
          restoreTrustedCount: 1,
          restoreTotalCount: 1,
          restorePct: 100,
          oscCounts: { working: 1, blocked: 0, done: 0, error: 0 },
          hasGuiClient: false,
          sessions: [{ sessionId: 'sess-gpu', label: 'eval' }],
          blocks: [
            {
              blockId: 'blk-gpu-1',
              sessionId: 'sess-gpu',
              sessionLabel: 'eval',
              label: 'cuda-eval',
              cwd: '/srv/gpu/eval',
              processName: 'python3',
              oscState: 'working',
              oscProgress: 52,
              oscTitle: 'Evaluating batch',
              restoreTrusted: true,
              tailLines: ['epoch 4/8 · loss=0.12']
            }
          ]
        }
      },
      {
        id: 'offline-node',
        label: 'Standby Box',
        role: 'Standby',
        endpoint: 'ws://100.64.0.99:4777',
        online: false,
        isControlPlane: false,
        activeWorkers: 0,
        totalWorkspaces: 0,
        specs: '8C · 16GB',
        metrics: null,
        rex: {
          available: false,
          sessionCount: 0,
          blockCount: 0,
          restoreTrustedCount: 0,
          restoreTotalCount: 0,
          restorePct: null,
          oscCounts: { working: 0, blocked: 0, done: 0, error: 0 }
        }
      }
    ],
    bots: [
      {
        id: 'bot-orion',
        name: 'Orion Copilot',
        shortName: 'ORION',
        squad: 'core',
        role: 'copilot',
        botHost: 'local',
        primaryHost: 'local',
        secondaryHost: null,
        agent: 'antigravity',
        state: 'working',
        chatsCount: 1,
        workspaceId: 'ws-bot-orion',
        activeDispatchCount: 1,
        activeSessionTitle: 'Commander Loop',
        activeToolName: 'exec',
        lastActivityAt: now - 1000,
        needsYouCount: 1
      },
      {
        id: 'bot-alpha',
        name: 'Alpha Delivery',
        shortName: 'ALPHA',
        squad: 'delivery',
        role: 'delivery',
        botHost: 'local',
        primaryHost: 'gpu-box',
        secondaryHost: null,
        agent: 'codex',
        state: 'idle',
        chatsCount: 1,
        workspaceId: 'ws-bot-alpha',
        activeDispatchCount: 0,
        activeSessionTitle: null,
        activeToolName: null,
        lastActivityAt: now - 5000
      }
    ],
    workers: [
      {
        id: 'w-orion',
        title: 'feat-v0100',
        host: 'local',
        bot: 'Orion Copilot',
        parentBotWorkspaceId: 'ws-bot-orion',
        squad: 'core',
        agent: 'codex',
        state: 'permission',
        branch: 'feat/v0100',
        workspaceId: 'ws-orion',
        workspacePath: '/Users/dev/ws/cyber-hq-radar',
        sessionId: 'sess-loc',
        terminalId: 'term-orion',
        dispatchId: 'ctx-orion',
        sessionTitle: 'Approve deployment dry-run?',
        activeToolName: 'shell',
        lastActivityAt: now - 1000,
        rexBlockId: 'blk-orion',
        rexSessionId: 'sess-loc',
        rexOscState: 'blocked'
      }
    ],
    needsYou: [
      {
        id: 'ny-orion-1',
        kind: 'item',
        number: 88,
        bot: 'Orion Copilot',
        botId: 'bot-orion',
        host: 'local',
        title: 'Approve deployment dry-run?',
        question: 'Proceed?',
        replyCount: 0,
        chatId: null,
        chatTitle: null,
        workspaceId: 'ws-orion',
        workspacePath: '/Users/dev/ws/cyber-hq-radar',
        terminalId: 'term-orion',
        updatedAt: now - 1000,
        rexSessionId: 'sess-loc',
        rexBlockId: 'blk-orion',
        rexOscKind: 'permission'
      }
    ],
    events: [{ ts: now, kind: 'system', message: 'WAR ROOM ACTIVE' }],
    opsFeed: [],
    rex: {
      mode: 'auto',
      rexAvailable: true,
      enabledHosts: 2,
      totalHosts: 3,
      totalSessions: 2,
      totalBlocks: 3,
      avgLatencyMs: 12,
      maxLatencyMs: 19,
      restoreTrustedCount: 3,
      restoreTotalCount: 3,
      restorePct: 100,
      oscCounts: { working: 2, blocked: 1, done: 0, error: 0 },
      tokenSavingsPct: 78,
      capturedTrimBytes: 900,
      estimatedRawBytes: 4100,
      waitAvoidedTurns: 4,
      capturesCount: 3,
      failOnlyCapturesCount: 1,
      hosts: [
        { hostId: 'local', label: 'Mac Studio', available: true, version: '1.0.1', sessionCount: 1, blockCount: 2, latencyMs: 6, restorePct: 100, oscBlocked: 1, oscWorking: 1, oscError: 0 },
        { hostId: 'gpu-box', label: 'Linux GPU', available: true, version: '1.0.1', sessionCount: 1, blockCount: 1, latencyMs: 19, restorePct: 100, oscBlocked: 0, oscWorking: 1, oscError: 0 },
        { hostId: 'offline-node', label: 'Standby Box', available: false, version: null, sessionCount: 0, blockCount: 0, latencyMs: null, restorePct: null, oscBlocked: 0, oscWorking: 0, oscError: 0 }
      ],
      rsiEval: { available: true, controllability: 92, efficiency: 88, tokenEconomy: 85, depthLe2Pct: 96, hardGateViolations: 0 }
    },
    summary: { totalBots: 2, workingBots: 1, onlineHosts: 2, activeWorkers: 1, recentWorkers: 1, needsYouCount: 1 }
  }

  const offSnap = {
    ...activeSnap,
    rex: {
      mode: 'off',
      rexAvailable: false,
      enabledHosts: 0,
      totalHosts: 3,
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

  let snapMode: 'active' | 'off' = 'active'
  const srv = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0]
    if (p === '/favicon.ico') {
      res.writeHead(204)
      res.end('')
      return
    }
    if (p === '/mock-snap') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(snapMode === 'active' ? activeSnap : offSnap))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  const srvPort = (srv.address() as { port: number }).port
  const uDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyber-hq-v0100-cdp-'))
  const sess = await openHeadlessCdpSession(browserBin, uDir).catch(async (err) => {
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
    throw err
  })
  const { cdp } = sess

  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.localStorage.removeItem('hqRadarViewMode');
        window.__pageErrors = [];
        window.__consoleErrors = [];
        window.__launchTermCalls = [];
        window.__dispatchIntentCalls = [];
        window.__sendDecisionCalls = [];
        window.__inspectCalls = [];
        window.addEventListener('error', (e) => window.__pageErrors.push(String(e.message || e.error || e)));
        const origErr = console.error;
        console.error = (...args) => { window.__consoleErrors.push(args.map(String).join(' ')); origErr.apply(console, args); };
        window.__hqListeners = {};
        window.orca = {
          plugin: {
            on(ev, fn) { window.__hqListeners[ev] = fn; },
            async request(name, payload) {
              if (name === 'hq.getSnapshot' || name === 'hq.refresh') {
                const r = await fetch('/mock-snap');
                return await r.json();
              }
              if (name === 'hq.launchRexTerminal') {
                window.__launchTermCalls.push(payload);
                return { launched: true, mode: 'gui_attached', host: payload?.host || 'local', sessionId: 'sess-new', blockId: 'blk-new', detail: 'Launched on ' + (payload?.host || 'local') };
              }
              if (name === 'hq.dispatchCommanderIntent') {
                window.__dispatchIntentCalls.push(payload);
                return { dispatched: true, route: payload?.targetType === 'host' ? 'rex_probe' : 'orca_bot', target: payload?.targetType === 'host' ? (payload?.host || 'local') : 'bot:Orion Copilot', messageId: 'msg-1', detail: 'Dispatched' };
              }
              if (name === 'hq.sendRexDecision') {
                window.__sendDecisionCalls.push(payload);
                return { sent: true, host: payload?.host || 'local', blockId: payload?.blockId || '', detail: 'Sent ' + payload?.decision };
              }
              if (name === 'hq.inspectSession') {
                window.__inspectCalls.push(payload);
                return { ok: true, kind: 'worker', host: 'local', title: 'Inspector', terminalTail: [], botChats: [], cliHint: null };
              }
              return { ok: true };
            }
          }
        };
      `
    })

    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `http://127.0.0.1:${srvPort}/` })
    for (let i = 0; i < 120; i++) {
      const chk = await cdp('Runtime.evaluate', { expression: `document.querySelectorAll('.wr-block-card').length`, returnByValue: true })
      if (Number((chk.result as { value?: number })?.value || 0) >= 3) break
      await new Promise((r) => setTimeout(r, 25))
    }
    await new Promise((r) => setTimeout(r, 250))

    // 1. [+ TERM] buttons on online hosts & block cards + 2-step armed WAIT ON YOU + [K] Intent Bar
    const res1920 = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const cmdBtn = document.getElementById('cmdIntentBtn');
        const cmdBtnVisible = Boolean(cmdBtn && cmdBtn.offsetWidth > 0);
        const hostTermOnline = document.querySelectorAll('.wr-host-node.live [data-wr-action="launch-term"]').length;
        const hostTermOffline = document.querySelectorAll('.wr-host-node.off [data-wr-action="launch-term"]').length;
        const blockTermCount = document.querySelectorAll('.wr-block-card [data-wr-action="launch-term"]').length;

        // Click + TERM on gpu-box host node -> must launch without toggling host filter
        document.querySelector('.wr-host-node[data-wr-host="gpu-box"] [data-wr-action="launch-term"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const hostFilterAfterLaunch = document.querySelector('.wr-host-node[data-wr-host="gpu-box"]')?.classList.contains('selected') || false;

        // P2-2: block card with null blk.cwd falls back to worker.workspacePath on data-wr-cwd & [+ TERM]
        const orionCardCwd = document.querySelector('.wr-block-card[data-wr-block="blk-orion"]')?.getAttribute('data-wr-cwd') || '';
        document.querySelector('.wr-block-card[data-wr-block="blk-orion"] [data-wr-action="launch-term"]')?.click();
        await new Promise((r) => setTimeout(r, 40));

        // Click + TERM on blk-gpu-1 block card -> must launch with cwd without opening Session Inspector
        document.querySelector('.wr-block-card[data-wr-block="blk-gpu-1"] [data-wr-action="launch-term"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const inspectorOpenedOnTerm = document.getElementById('siOverlay')?.classList.contains('open') || false;

        // Verify WAIT ON YOU decision strip ONLY on blocked card (blk-orion), NOT on blk-work-1
        const blockedDecCount = document.querySelectorAll('.wr-block-card[data-wr-block="blk-orion"] .wr-decision-strip').length;
        const workingDecCount = document.querySelectorAll('.wr-block-card[data-wr-block="blk-work-1"] .wr-decision-strip').length;

        // 2-step safety arm on APPROVE y
        const approveBtn = document.querySelector('.wr-block-card[data-wr-block="blk-orion"] [data-wr-decision="approve"]');
        approveBtn?.click();
        await new Promise((r) => setTimeout(r, 30));
        const sentAfterClick1 = window.__sendDecisionCalls.length;
        const armedText = approveBtn?.textContent || '';
        const isArmedClass = approveBtn?.classList.contains('armed') || false;
        approveBtn?.click();
        await new Promise((r) => setTimeout(r, 50));
        const sentAfterClick2 = window.__sendDecisionCalls.length;

        // 2-step armed custom REPLY...
        document.querySelector('.wr-block-card[data-wr-block="blk-orion"] [data-wr-decision-toggle="reply"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const replyInp = document.querySelector('.wr-block-card[data-wr-block="blk-orion"] .wr-dec-input');
        if (replyInp) {
          replyInp.value = 'continue with tests';
          replyInp.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const customSendBtn = document.querySelector('.wr-block-card[data-wr-block="blk-orion"] [data-wr-decision="custom"]');
        customSendBtn?.click();
        await new Promise((r) => setTimeout(r, 25));
        const sentCustomAfter1 = window.__sendDecisionCalls.length;
        customSendBtn?.click();
        await new Promise((r) => setTimeout(r, 50));
        const sentCustomAfter2 = window.__sendDecisionCalls.length;

        // Input guard: pressing 'k' inside #hqSearchInput must NOT open #cmdIntentOverlay
        const searchInp = document.getElementById('hqSearchInput');
        searchInp?.focus();
        searchInp?.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
        await new Promise((r) => setTimeout(r, 25));
        const openedWhileTyping = document.getElementById('cmdIntentOverlay')?.classList.contains('open') || false;
        searchInp?.blur();

        // Global [K] opens #cmdIntentOverlay -> dispatch @AUTO intent
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
        await new Promise((r) => setTimeout(r, 40));
        const openOnK = document.getElementById('cmdIntentOverlay')?.classList.contains('open') || false;
        const intentTa = document.getElementById('cmdIntentInput');
        if (intentTa) intentTa.value = 'Summarize blocked tasks and deploy status';
        document.getElementById('cmdIntentSendBtn')?.click();
        await new Promise((r) => setTimeout(r, 50));
        const closedAfterDispatch = !(document.getElementById('cmdIntentOverlay')?.classList.contains('open'));

        // P2-1: Pressing bare 'k' while unfocused toggles #cmdIntentOverlay CLOSED, while W/R remain blocked
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
        await new Promise((r) => setTimeout(r, 40));
        const openForToggle = document.getElementById('cmdIntentOverlay')?.classList.contains('open') || false;
        if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
        await new Promise((r) => setTimeout(r, 25));
        const warRoomStillOnDuringOverlay = document.body.classList.contains('war-room-active');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
        await new Promise((r) => setTimeout(r, 30));
        const closedOnSecondK = !(document.getElementById('cmdIntentOverlay')?.classList.contains('open'));

        // Reopen [K] -> switch to @HOST tab -> confirm zero raw shell box & dispatch allowlisted GPU VRAM probe -> Escape closes
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
        await new Promise((r) => setTimeout(r, 30));
        document.querySelector('[data-cmd-target-type="host"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const hostPaneInputs = document.querySelectorAll('#cmdHostPane input, #cmdHostPane textarea').length;
        const hostPaneProbeBtns = document.querySelectorAll('#cmdHostPane [data-cmd-probe]').length;
        document.querySelector('#cmdHostPane [data-cmd-probe="gpu-vram"]')?.click();
        await new Promise((r) => setTimeout(r, 50));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await new Promise((r) => setTimeout(r, 30));
        const closedOnEsc = !(document.getElementById('cmdIntentOverlay')?.classList.contains('open'));

        const m1920 = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        const stageRect = document.getElementById('meshCanvas').getBoundingClientRect();
        const z = m1920?.userZoom || 1;
        let maxPortErr1920 = 0;
        for (const cd of (m1920?.conduits || [])) {
          const hEl = document.querySelector('.wr-host-node[data-wr-host="' + CSS.escape(cd.hostId) + '"] .wr-port-out');
          const bEl = document.querySelector('.wr-block-card[data-wr-block="' + CSS.escape(cd.workerId) + '"] .wr-port-in');
          if (hEl) {
            const r = hEl.getBoundingClientRect();
            maxPortErr1920 = Math.max(maxPortErr1920, Math.hypot((r.left - stageRect.left + r.width / 2) / z - cd.src.x, (r.top - stageRect.top + r.height / 2) / z - cd.src.y));
          }
          if (bEl) {
            const r = bEl.getBoundingClientRect();
            maxPortErr1920 = Math.max(maxPortErr1920, Math.hypot((r.left - stageRect.left + r.width / 2) / z - cd.dst.x, (r.top - stageRect.top + r.height / 2) / z - cd.dst.y));
          }
        }

        return {
          cmdBtnVisible,
          hostTermOnline,
          hostTermOffline,
          blockTermCount,
          orionCardCwd,
          hostFilterAfterLaunch,
          inspectorOpenedOnTerm,
          blockedDecCount,
          workingDecCount,
          sentAfterClick1,
          armedText,
          isArmedClass,
          sentAfterClick2,
          sentCustomAfter1,
          sentCustomAfter2,
          openedWhileTyping,
          openOnK,
          closedAfterDispatch,
          openForToggle,
          warRoomStillOnDuringOverlay,
          closedOnSecondK,
          hostPaneInputs,
          hostPaneProbeBtns,
          closedOnEsc,
          launchCalls: window.__launchTermCalls,
          dispatchCalls: window.__dispatchIntentCalls,
          decisionCalls: window.__sendDecisionCalls,
          inspectCallsCount: window.__inspectCalls.length,
          docSH1920: document.documentElement.scrollHeight,
          innerH1920: window.innerHeight,
          brainScroll1920: m1920?.brainScrollable,
          computeScroll1920: m1920?.computeScrollable,
          conduitCount1920: m1920?.conduitCount,
          clamped1920: m1920?.clampedCount,
          maxPortErr1920
        };
      })()`
    })).result as { value: any }).value

    assert.equal(res1920.cmdBtnVisible, true)
    assert.equal(res1920.hostTermOnline, 2)
    assert.equal(res1920.hostTermOffline, 0)
    assert.equal(res1920.blockTermCount, 3)
    assert.equal(res1920.hostFilterAfterLaunch, false)
    assert.equal(res1920.inspectorOpenedOnTerm, false)
    assert.equal(res1920.inspectCallsCount, 0)
    assert.equal(res1920.orionCardCwd, '/Users/dev/ws/cyber-hq-radar')
    assert.equal(res1920.launchCalls.length, 3)
    assert.equal(res1920.launchCalls[0].host, 'gpu-box')
    assert.equal(res1920.launchCalls[1].cwd, '/Users/dev/ws/cyber-hq-radar')
    assert.equal(res1920.launchCalls[2].cwd, '/srv/gpu/eval')

    assert.equal(res1920.blockedDecCount, 1)
    assert.equal(res1920.workingDecCount, 0)
    assert.equal(res1920.sentAfterClick1, 0, 'First click must only arm, not send')
    assert.equal(res1920.armedText, 'CONFIRM SEND?')
    assert.equal(res1920.isArmedClass, true)
    assert.equal(res1920.sentAfterClick2, 1)
    assert.equal(res1920.sentCustomAfter1, 1)
    assert.equal(res1920.sentCustomAfter2, 2)
    assert.equal(res1920.decisionCalls[0].decision, 'approve')
    assert.equal(res1920.decisionCalls[0].blockId, 'blk-orion')
    assert.equal(res1920.decisionCalls[1].decision, 'custom')
    assert.equal(res1920.decisionCalls[1].text, 'continue with tests')

    assert.equal(res1920.openedWhileTyping, false, '[K] must not trigger while typing inside input')
    assert.equal(res1920.openOnK, true)
    assert.equal(res1920.closedAfterDispatch, true)
    assert.equal(res1920.openForToggle, true)
    assert.equal(res1920.warRoomStillOnDuringOverlay, true, '[W] must remain blocked while #cmdIntentOverlay is open')
    assert.equal(res1920.closedOnSecondK, true, 'Second [K] while unfocused must close #cmdIntentOverlay')
    assert.equal(res1920.hostPaneInputs, 1, 'Host pane must only have optional CWD input, zero arbitrary shell box')
    assert.equal(res1920.hostPaneProbeBtns, 4)
    assert.equal(res1920.closedOnEsc, true)
    assert.equal(res1920.dispatchCalls.length, 2)
    assert.equal(res1920.dispatchCalls[0].targetType, 'auto')
    assert.equal(res1920.dispatchCalls[1].targetType, 'host')
    assert.equal(res1920.dispatchCalls[1].probePreset, 'gpu-vram')

    assert.ok(res1920.docSH1920 <= res1920.innerH1920 + 1, `1920x1080 must fit 100vh (${res1920.docSH1920} <= ${res1920.innerH1920})`)
    assert.equal(res1920.brainScroll1920, false)
    assert.equal(res1920.computeScroll1920, false)
    assert.ok(res1920.conduitCount1920 > 0)
    assert.equal(res1920.clamped1920, 0)
    assert.ok(res1920.maxPortErr1920 <= 1.5, `1920x1080 port err ${res1920.maxPortErr1920} <= 1.5`)

    // 2. 1280x800 zero-scrollbar + conduit alignment check
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 150))
    const res1280 = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        return {
          docSH: document.documentElement.scrollHeight,
          innerH: window.innerHeight,
          brainScroll: m?.brainScrollable,
          computeScroll: m?.computeScrollable,
          conduitCount: m?.conduitCount,
          clampedCount: m?.clampedCount
        };
      })()`
    })).result as { value: any }).value
    assert.ok(res1280.docSH <= res1280.innerH + 1, `1280x800 must fit 100vh (${res1280.docSH} <= ${res1280.innerH})`)
    assert.equal(res1280.brainScroll, false)
    assert.equal(res1280.computeScroll, false)
    assert.ok(res1280.conduitCount > 0)
    assert.equal(res1280.clampedCount, 0)

    // 2b. 2560x1440 zero-scrollbar + conduit alignment check
    await cdp('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false })
    await new Promise((r) => setTimeout(r, 150))
    const res2560 = ((await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const m = window.__hqLayoutMetrics ? window.__hqLayoutMetrics() : null;
        return {
          docSH: document.documentElement.scrollHeight,
          innerH: window.innerHeight,
          brainScroll: m?.brainScrollable,
          computeScroll: m?.computeScrollable,
          conduitCount: m?.conduitCount,
          clampedCount: m?.clampedCount
        };
      })()`
    })).result as { value: any }).value
    assert.ok(res2560.docSH <= res2560.innerH + 1, `2560x1440 must fit 100vh (${res2560.docSH} <= ${res2560.innerH})`)
    assert.equal(res2560.brainScroll, false)
    assert.equal(res2560.computeScroll, false)
    assert.ok(res2560.conduitCount > 0)
    assert.equal(res2560.clampedCount, 0)

    // 3. 100% invisible No-Rex / 'off' silent fallback (even if #cmdIntentOverlay is currently open!)
    snapMode = 'off'
    const offRes = ((await cdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        // Open #cmdIntentOverlay BEFORE offSnap arrives to verify immediate lockdown close
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
        await new Promise((r) => setTimeout(r, 30));
        const openBeforeOff = document.getElementById('cmdIntentOverlay')?.classList.contains('open') || false;

        const r = await fetch('/mock-snap');
        const nextSnap = await r.json();
        window.__hqListeners['hq.snapshot'](nextSnap);
        await new Promise((r) => setTimeout(r, 60));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
        await new Promise((r) => setTimeout(r, 40));
        const cmdBtn = document.getElementById('cmdIntentBtn');
        const quickTermBtn = document.getElementById('wrQuickTermBtn');
        const cmdOverlay = document.getElementById('cmdIntentOverlay');
        return {
          openBeforeOff,
          warActive: document.body.classList.contains('war-room-active'),
          cmdBtnOffsetW: cmdBtn ? cmdBtn.offsetWidth : -1,
          cmdBtnDisplay: cmdBtn ? cmdBtn.style.display : '',
          quickTermDisplay: quickTermBtn ? quickTermBtn.style.display : '',
          overlayOpen: cmdOverlay ? cmdOverlay.classList.contains('open') : false,
          overlayDisplay: cmdOverlay ? getComputedStyle(cmdOverlay).display : '',
          pageErrors: window.__pageErrors,
          consoleErrors: window.__consoleErrors
        };
      })()`
    })).result as { value: any }).value

    assert.equal(offRes.openBeforeOff, true)
    assert.equal(offRes.warActive, false)
    assert.equal(offRes.cmdBtnOffsetW, 0)
    assert.equal(offRes.cmdBtnDisplay, 'none')
    assert.equal(offRes.quickTermDisplay, 'none')
    assert.equal(offRes.overlayOpen, false)
    assert.equal(offRes.overlayDisplay, 'none')
    assert.deepEqual(offRes.pageErrors, [])
    assert.deepEqual(offRes.consoleErrors, [])
  } finally {
    await sess.close()
    srv.close()
    await fs.rm(uDir, { recursive: true, force: true }).catch(() => {})
  }
})
