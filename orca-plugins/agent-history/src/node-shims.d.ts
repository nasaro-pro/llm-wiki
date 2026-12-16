// Just the Node APIs the worker and its tests use, so `tsc -p .` checks them without
// installing @types/node into the plugin (Orca runs the worker on real Node).
declare const process: { env: Record<string, string | undefined> }

declare module 'node:fs' {
  const fs: {
    statSync(path: string): { mtimeMs: number }
    readFileSync(path: string, encoding: 'utf8'): string
    writeFileSync(path: string, data: string): void
    existsSync(path: string): boolean
    renameSync(from: string, to: string): void
    mkdtempSync(prefix: string): string
    mkdirSync(path: string, options?: { recursive?: boolean }): void
    readdirSync(path: string): string[]
    watch(path: string, options: { recursive?: boolean }, listener: (event: string, filename: string | null) => void): { close(): void }
  }
  export default fs
}

declare module 'node:os' {
  const os: { homedir(): string; hostname(): string; tmpdir(): string }
  export default os
}

declare module 'node:path' {
  const path: { join(...parts: string[]): string; resolve(...parts: string[]): string; dirname(p: string): string; sep: string }
  export default path
}

declare module 'node:child_process' {
  export function spawn(
    command: string,
    args: readonly string[],
    options?: { detached?: boolean; stdio?: 'ignore'; windowsHide?: boolean }
  ): { unref(): void }
  export function execFile(
    file: string,
    args: readonly string[],
    options: { timeout?: number; windowsHide?: boolean; env?: Record<string, string | undefined> },
    callback: (error: Error | null, stdout: string, stderr: string) => void
  ): unknown
}
