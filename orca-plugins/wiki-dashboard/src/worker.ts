// Status bar button for the LLM wiki dashboard (~/.agents/dashboard/server.mjs).
// Click: make sure the local server answers (start it if not), then open it in the default browser.
// Every minute the button shows the pipeline's health from GET /api/summary.
// Orca transpiles this file when it loads: no build step.
import type { OrcaWorkerApi } from 'orca/worker'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

const HUB = process.env.AI_HUB_DIR || path.join(os.homedir(), '.agents')
const HOST = (process.env.AI_WIKI_HOST || os.hostname()).replace(/[\\/:*?"<>|]/g, '_')

type Summary = { ok: boolean; port: number; severe: boolean; problems: string[]; ingestRunning: boolean; pending: number }

/** dashboard.port from config/pc/<PC>.json, then config/common.json, else 47392 (same order as lib/config.mjs). */
export function dashboardPort(): number {
  if (process.env.AI_WIKI_DASHBOARD_PORT) {
    const n = Number(process.env.AI_WIKI_DASHBOARD_PORT)
    if (n >= 1024 && n <= 65535) return n
  }
  for (const f of [path.join(HUB, 'config', 'pc', `${HOST}.json`), path.join(HUB, 'config', 'common.json')]) {
    try {
      const n = Number(JSON.parse(fs.readFileSync(f, 'utf8'))?.dashboard?.port)
      if (n >= 1024 && n <= 65535) return n
    } catch { /* missing or broken: next layer */ }
  }
  return 47392
}

async function summary(port: number): Promise<Summary | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/summary`, { signal: AbortSignal.timeout(15_000) })
    return r.ok ? ((await r.json()) as Summary) : null
  } catch {
    return null
  }
}
async function alive(port: number): Promise<boolean> {
  try {
    return (await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(2000) })).ok
  } catch {
    return false
  }
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function ensureServer(orca: OrcaWorkerApi): Promise<number> {
  const port = dashboardPort()
  if (await alive(port)) return port
  const server = path.join(HUB, 'dashboard', 'server.mjs')
  if (!fs.existsSync(server)) throw new Error(`대시보드가 없습니다: ${server}`)
  let spawnError = ''
  const child = spawn('node', ['--no-warnings', server], { detached: true, stdio: 'ignore', windowsHide: true })
  child.on('error', (err) => { spawnError = err.message })   // e.g. node not on Orca's PATH; must not crash the worker
  child.unref()
  orca.log('started the dashboard server')
  for (let i = 0; i < 20; i++) {
    await sleep(300)
    if (spawnError) throw new Error(`대시보드 서버를 시작하지 못했습니다: ${spawnError}`)
    if (await alive(port)) return port
  }
  throw new Error('대시보드 서버가 시작되지 않았습니다. ~/.agents/logs/dashboard.log를 확인하세요.')
}

async function showStatus(orca: OrcaWorkerApi): Promise<void> {
  const s = await summary(dashboardPort())
  try {
    if (!s) {
      await orca.host.call('statusBar.update', { id: 'dashboard', text: '위키', icon: 'gauge', tone: 'neutral', tooltip: 'LLM 위키 대시보드 (꺼져 있음) · 누르면 켜고 엽니다' })
      return
    }
    const tone = s.severe ? 'danger' : s.problems.length ? 'warning' : s.ingestRunning ? 'accent' : 'neutral'
    const head = s.ingestRunning ? '정리 중' : s.problems.length ? `문제 ${s.problems.length}` : `대기 ${s.pending}`
    const tooltip = ['LLM 위키 대시보드', ...(s.problems.length ? s.problems.map((p) => `· ${p}`) : ['· 모두 정상']), `· 정리 대기 ${s.pending}개`, '누르면 기본 브라우저로 엽니다'].join('\n')
    await orca.host.call('statusBar.update', { id: 'dashboard', text: `위키 · ${head}`, icon: 'gauge', tone, tooltip })
  } catch (err) {
    orca.log(`statusBar.update failed: ${(err as Error).message}`)
  }
}

let timer: ReturnType<typeof setInterval> | null = null

export function deactivate(): void {
  if (timer) clearInterval(timer)
  timer = null
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.commands.register('wiki-dashboard.open', async () => {
    try {
      const port = await ensureServer(orca)
      const url = `http://127.0.0.1:${port}/`
      // the default browser, as Windows' "start" opens it
      spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
      void showStatus(orca)
      return `위키 대시보드를 열었습니다: ${url}`
    } catch (err) {
      return `위키 대시보드를 열지 못했습니다: ${(err as Error).message}`
    }
  })
  void showStatus(orca)
  timer = setInterval(() => void showStatus(orca), 60_000)
}
