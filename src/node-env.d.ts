declare module 'node:child_process' {
  export interface ExecFileOptions {
    timeout?: number
    maxBuffer?: number
    env?: Record<string, string | undefined>
  }
  export interface ChildProcessStream {
    on(event: 'data', listener: (chunk: Uint8Array | string) => void): void
  }
  export interface ChildProcess {
    stdout: ChildProcessStream
    stderr: ChildProcessStream
    exitCode?: number | null
    signalCode?: string | null
    on(event: 'exit', listener: (code: number | null) => void): void
    kill(signal?: string): boolean
  }
  export interface SpawnOptions {
    stdio?: unknown[]
    env?: Record<string, string | undefined>
  }
  export function spawn(file: string, args?: readonly string[], options?: SpawnOptions): ChildProcess
  export function execFile(
    file: string,
    args?: readonly string[] | null,
    options?: ExecFileOptions | null,
    callback?: (error: Error | null, stdout: string, stderr: string) => void
  ): unknown
}

declare module 'node:util' {
  export function promisify<TArgs extends unknown[], TResult>(
    fn: (...args: [...TArgs, (err: Error | null, result: TResult) => void]) => unknown
  ): (...args: TArgs) => Promise<TResult>
}

declare const process: {
  env: Record<string, string | undefined>
  execPath: string
}

declare module 'node:os' {
  export function totalmem(): number
  export function freemem(): number
  export function loadavg(): number[]
  export function cpus(): { model: string }[]
  export function homedir(): string
  export function tmpdir(): string
  export function hostname(): string
  export function platform(): string
  export function networkInterfaces(): Record<
    string,
    Array<{ address: string; family: string | number; internal: boolean }> | undefined
  >
}

declare module 'node:path' {
  export const delimiter: string
  export function join(...paths: string[]): string
  export function basename(p: string): string
  export function dirname(p: string): string
}

declare module 'node:url' {
  export function fileURLToPath(url: string): string
}

declare module 'node:fs/promises' {
  export const constants: { F_OK: number; R_OK: number; W_OK: number; X_OK: number }
  export function mkdir(path: string, options?: { recursive?: boolean; mode?: number }): Promise<string | undefined>
  export function writeFile(
    path: string,
    data: Uint8Array | string,
    options?: { mode?: number; encoding?: string } | 'utf8'
  ): Promise<void>
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function chmod(path: string, mode: number): Promise<void>
  export function access(path: string, mode?: number): Promise<void>
  export function readdir(path: string): Promise<string[]>
  export function mkdtemp(prefix: string): Promise<string>
  export function rm(path: string, options?: { recursive?: boolean; force?: boolean }): Promise<void>
}

declare module 'node:crypto' {
  export function randomBytes(size: number): { toString(enc: 'hex'): string }
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean
}

declare module 'node:http' {
  export interface IncomingMessage {
    method?: string
    url?: string
    statusCode?: number
    headers: Record<string, string | string[] | undefined>
    socket?: { remoteAddress?: string }
    destroy(): void
    on(event: 'data', listener: (chunk: Uint8Array | string) => void): void
    on(event: 'end', listener: () => void): void
    on(event: 'close', listener: () => void): void
    on(event: 'error', listener: (err: Error) => void): void
  }
  export interface ClientRequest {
    on(event: 'error', listener: (err: Error) => void): void
    on(event: 'timeout', listener: () => void): void
    write(chunk: string): boolean
    end(): void
    destroy(): void
  }
  export interface RequestOptions {
    method?: string
    headers?: Record<string, string>
    timeout?: number
  }
  export interface ServerResponse {
    writableEnded?: boolean
    destroyed?: boolean
    writeHead(statusCode: number, headers?: Record<string, string>): void
    write(chunk: string | Uint8Array): boolean
    end(chunk?: string | Uint8Array): void
  }
  export interface Server {
    listen(port: number, host: string, cb?: () => void): void
    once(event: 'error' | 'listening', listener: (err?: Error & { code?: string }) => void): void
    removeAllListeners(event?: string): void
    address(): { port: number; address: string } | string | null
    close(cb?: () => void): void
  }
  export function createServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Server
  export function get(url: string, cb: (res: IncomingMessage) => void): ClientRequest
  export function request(url: string, options: RequestOptions, cb: (res: IncomingMessage) => void): ClientRequest
}

declare module 'node:https' {
  import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http'
  export function request(url: string, options: RequestOptions, cb: (res: IncomingMessage) => void): ClientRequest
}

declare const __dirname: string | undefined

interface Buffer extends Uint8Array {
  toString(encoding?: string, start?: number, end?: number): string
  readUInt8(offset?: number): number
  readUInt16BE(offset?: number): number
  readUInt32BE(offset?: number): number
  readBigUInt64BE(offset?: number): bigint
}

declare const Buffer: {
  from(input: string, encoding: 'base64' | 'utf8' | 'hex'): Buffer
  alloc(size: number, fill?: number): Buffer
  byteLength(input: string, encoding?: 'utf8'): number
}
