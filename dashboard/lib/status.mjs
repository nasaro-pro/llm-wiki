// Pipeline status of this PC: live recorder, wiki ingest, similarity service, GitHub sync,
// scheduled tasks, plus headline numbers. Read-only.

import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../../lib/config.mjs';
import { activeLock } from '../../lib/ingest-lock.mjs';
import { HUB, HOST, WIKI, STATE, LOGS, readJson, readText, stat, tail, pidAlive, run, git, cached } from './util.mjs';

const TASKS = ['AI-Agents-Maintenance', 'AI-Agents-Live', 'AI-Agents-Dashboard'];

/** Same selection as wiki-ingest.mjs: what is still to be written into the wiki, and why it waits. */
export function pendingInfo(cfg = loadConfig().values) {
  const archive = readJson(path.join(STATE, 'archive-state.json'), { sessions: {} }) || { sessions: {} };
  const ingest = readJson(path.join(STATE, 'wiki-ingest-state.json'), null) || readJson(path.join(STATE, 'wiki-ingest-state.json.bak'), null) || { lastRun: 0, done: {} };
  const keys = readJson(path.join(STATE, 'wiki-pending.json'), []) || [];
  const doneSig = (k) => { const v = ingest.done?.[k]; return v && typeof v === 'object' ? v.sig : v; };
  const doneEnd = (k) => { const v = ingest.done?.[k]; return v && typeof v === 'object' ? v.end : null; };
  const now = Date.now();
  const quiet = cfg['ingest.quietMinutes'] * 60_000;
  const all = keys.map((k) => ({ key: k, ...archive.sessions?.[k] })).filter((e) => e.file && doneSig(e.key) !== e.sig);
  const isTrivial = (e) => e.turns <= 2 && !e.toolCalls && !e.files?.length && !e.commands && (e.chars ?? 0) < 1500;
  const items = all.map((e) => ({
    key: e.key, title: e.title, agent: e.agent, cwd: e.cwd, end: e.end, turns: e.turns, file: e.file,
    partial: !!doneEnd(e.key),
    reason: isTrivial(e) ? 'trivial' : now - Date.parse(e.end) > quiet ? 'ready' : 'active'
  })).sort((a, b) => String(a.end).localeCompare(String(b.end)));
  const count = (r) => items.filter((i) => i.reason === r).length;
  return { ingest, archive, items, ready: count('ready'), active: count('active'), trivial: count('trivial') };
}

function parseIngestLog() {
  return tail(path.join(LOGS, 'wiki-ingest.log'), 60).map((l) => {
    const m = l.match(/^(\S+)\s+(.*)$/);
    if (!m) return null;
    const text = m[2];
    const kind = /^run:/.test(text) ? 'run' : /^reingest:/.test(text) ? 'reingest' : /^done/.test(text) ? 'done'
      : /^failed/.test(text) ? 'failed' : /^masked/.test(text) ? 'masked' : /^mark-done/.test(text) ? 'mark' : 'other';
    return { at: m[1], kind, text: text.slice(0, 600) };
  }).filter(Boolean);
}

async function scheduledTasks() {
  return cached('tasks', 60_000, async () => {
    const ps = `$ErrorActionPreference='SilentlyContinue'; $o = foreach ($n in @(${TASKS.map((t) => `'${t}'`).join(',')})) { $t = Get-ScheduledTask -TaskName $n; if ($t) { $i = $t | Get-ScheduledTaskInfo; [pscustomobject]@{ name=$n; found=$true; state=[string]$t.State; lastRun=$(if ($i.LastRunTime -and $i.LastRunTime.Year -gt 2000) { $i.LastRunTime.ToString('o') } else { $null }); lastResult=$i.LastTaskResult; nextRun=$(if ($i.NextRunTime) { $i.NextRunTime.ToString('o') } else { $null }) } } else { [pscustomobject]@{ name=$n; found=$false } } }; ConvertTo-Json -Compress -InputObject @($o)`;
    const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 20_000 });
    try { return JSON.parse(r.out.trim()); } catch { return TASKS.map((name) => ({ name, found: null, error: (r.err || r.out).slice(0, 200) })); }
  });
}

async function gitInfo() {
  return cached('git', 20_000, async () => {
    const [ahead, dirty, last, remote] = await Promise.all([
      git(['rev-list', '--count', '@{u}..HEAD'], { timeout: 10_000 }),
      git(['status', '--porcelain'], { timeout: 20_000 }),
      git(['log', '-1', '--format=%H%x1f%cI%x1f%s'], { timeout: 10_000 }),
      git(['remote', 'get-url', 'origin'], { timeout: 10_000 }),
    ]);
    const [h, at, subject] = last.out.trim().split('\x1f');
    return {
      repo: fs.existsSync(path.join(HUB, '.git')),
      remote: remote.ok ? remote.out.trim().replace(/^https:\/\/[^@]*@/, 'https://') : null,
      ahead: ahead.ok ? Number(ahead.out.trim()) : null,
      dirty: dirty.ok ? dirty.out.split('\n').filter(Boolean).length : null,
      lastCommit: h ? { hash: h.slice(0, 8), at, subject } : null
    };
  });
}

function syncLog() {
  const lines = tail(path.join(LOGS, 'cloud-sync.log'), 80).map((l) => {
    const m = l.replace(/^﻿/, '').match(/^(\S+)\s+\[(pull|push)\]\s+(.*)$/);
    // PowerShell writes local time without a zone
    return m && { at: new Date(m[1]).toISOString(), mode: m[2], text: m[3] };
  }).filter(Boolean);
  const last = (pred) => [...lines].reverse().find(pred) || null;
  const lastPull = last((l) => l.mode === 'pull' && l.text === 'pulled');
  const lastPush = last((l) => l.mode === 'push' && l.text === 'pushed');
  const lastFail = last((l) => /failed/.test(l.text));
  return { lastPull: lastPull?.at || null, lastPush: lastPush?.at || null, lastError: lastFail && (!lastPush || lastFail.at > lastPush.at || !lastPull || lastFail.at > lastPull.at) ? lastFail : null, recent: lines.slice(-8).reverse() };
}

async function ragService() {
  const info = readJson(path.join(STATE, 'wiki-rag-service.json'), null);
  const idx = stat(path.join(STATE, 'wiki-rag-index.json'));
  let health = null;
  if (info?.port) {
    try {
      const r = await fetch(`http://127.0.0.1:${info.port}/health`, { signal: AbortSignal.timeout(4000) });
      if (r.ok) health = await r.json();
    } catch { /* not running */ }
  }
  return { running: !!health, busy: !health && pidAlive(info?.pid), pid: info?.pid ?? null, port: info?.port ?? null, started: info?.started ?? null, health, indexBuiltAt: idx ? new Date(idx.mtimeMs).toISOString() : null };
}

function wikiLogEntries(n = 12) {
  const text = readText(path.join(WIKI, 'log.md'), '');
  const out = [];
  for (const m of text.matchAll(/^##\s*\[([^\]]+)\]\s*(.+)$/gm)) out.push({ at: m[1], text: m[2].slice(0, 400) });
  return out.slice(-n).reverse();
}

function countPages() {
  const c = { tasks: 0, projects: 0, topics: 0, daily: 0 };
  for (const k of Object.keys(c)) { try { c[k] = fs.readdirSync(path.join(WIKI, 'wiki', k)).filter((f) => f.endsWith('.md')).length; } catch { /* none */ } }
  return c;
}

/** light: skip the slow parts (git, scheduled tasks), for the Orca status bar poll. */
export async function getStatus({ conversationsTotal = null, pcs = null, light = false } = {}) {
  const { values: cfg } = loadConfig();
  const now = Date.now();

  // live recorder
  const livePid = Number(readText(path.join(STATE, 'live-archiver.pid'), '0')) || null;
  const archiveStat = stat(path.join(STATE, 'archive-state.json'));
  const liveLog = tail(path.join(LOGS, 'live-archiver.log'), 12).map((l) => { const m = l.match(/^(\S+)\s+(.*)$/); return m && { at: m[1], text: m[2].slice(0, 300) }; }).filter(Boolean).reverse();
  const archLog = tail(path.join(LOGS, 'conversation-archive.log'), 6).map((l) => { const m = l.match(/^(\S+)\s+(.*)$/); return m && { at: m[1], text: m[2].slice(0, 300) }; }).filter(Boolean).reverse();

  // wiki ingest
  const p = pendingInfo(cfg);
  const lock = activeLock(path.join(STATE, 'wiki-ingest.lock'), cfg['ingest.timeoutMinutes'] * 60_000);
  const running = !!lock;
  const ilog = parseIngestLog();
  const results = ilog.filter((e) => e.kind === 'done' || e.kind === 'failed');
  let failStreak = 0;
  for (let i = results.length - 1; i >= 0 && results[i].kind === 'failed'; i--) failStreak++;
  const lastResult = results.at(-1) || null;
  const authProblem = lastResult?.kind === 'failed' && /OAuth|authenticat|401|login|expired/i.test(lastResult.text);
  const lastRun = p.ingest.lastRun || 0;
  const interval = cfg['ingest.intervalMinutes'] * 60_000;
  const nextDue = lastRun + interval;

  const [rag, sync, tasks] = await Promise.all([ragService(), light ? syncLog() : gitInfo().then((g) => ({ ...g, ...syncLog() })), light ? [] : scheduledTasks()]);
  let skills = 0;
  try { skills = fs.readdirSync(path.join(HUB, 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(HUB, 'skills', d.name, 'SKILL.md'))).length; } catch { /* none */ }

  return {
    host: HOST, now: new Date(now).toISOString(),
    live: { running: pidAlive(livePid), pid: livePid, lastArchiveAt: archiveStat ? new Date(archiveStat.mtimeMs).toISOString() : null, log: liveLog, archiveLog: archLog },
    ingest: {
      enabled: cfg['ingest.enabled'], model: cfg['ingest.model'], batch: cfg['ingest.batch'], intervalMinutes: cfg['ingest.intervalMinutes'],
      running, runningSince: running ? new Date(lock.startedAt).toISOString() : null,
      lastRun: lastRun ? new Date(lastRun).toISOString() : null,
      nextDue: p.ready && cfg['ingest.enabled'] ? new Date(Math.max(nextDue, now)).toISOString() : null,
      pending: { ready: p.ready, active: p.active, trivial: p.trivial, total: p.items.length },
      queue: p.items.filter((i) => i.reason !== 'trivial').slice(0, 40),
      lastResult, failStreak, authProblem,
      log: ilog.slice(-14).reverse()
    },
    rag, sync, tasks,
    counts: {
      conversations: conversationsTotal, pcs, pages: countPages(), skills,
      passages: rag.health?.passages ?? null,
      archivedHere: Object.values(p.archive.sessions || {}).filter((e) => e?.file).length
    },
    wikiLog: wikiLogEntries()
  };
}
