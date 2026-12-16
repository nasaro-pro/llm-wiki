// Just the Node APIs the worker uses, so `tsc -p .` checks it without installing @types/node
// (Orca runs the worker on real Node).
declare const process: { env: Record<string, string | undefined> }

declare module 'node:fs' {
  const fs: {
    readFileSync(path: string, encoding: 'utf8'): string
    existsSync(path: string): boolean
  }
  export default fs
}

declare module 'node:os' {
  const os: { homedir(): string; hostname(): string }
  export default os
}

declare module 'node:path' {
  const path: { join(...parts: string[]): string }
  export default path
}

declare module 'node:child_process' {
  export function spawn(
    command: string,
    args: readonly string[],
    options?: { detached?: boolean; stdio?: 'ignore'; windowsHide?: boolean }
  ): { unref(): void; on(event: 'error', listener: (err: Error) => void): unknown }
}
