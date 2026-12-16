// LLM wiki dashboard: a local web server for the AI wiki system in ~/.agents.
// Status, structure, wiki pages, search, statistics, injections, editing, settings. See DESIGN.md.
//
//   node --no-warnings server.mjs           start (one copy per PC; a second one exits)
//   http://127.0.0.1:47392                  (port: dashboard.port setting)
//
// Listens on 127.0.0.1 only. Requests must name this host (DNS rebinding), and every change needs
// a JSON body plus the X-Wiki-Dashboard header, so other web pages cannot post to it.
// Started hidden at logon by the "AI-Agents-Dashboard" scheduled task (run-dashboard.vbs);
// ensure.mjs (run by the 10-minute maintenance) registers that task and restarts the server if needed.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, coerce } from '../lib/config.mjs';
import { HUB, HOST, WIKI, STATE, LOGS, SKILLS, RAW, readText, pidAlive, log, HttpError, toPosix } from './lib/util.mjs';
import { getStatus } from './lib/status.mjs';
import { listAll, filterItems, stats } from './lib/conversations.mjs';
import { listPages, readPage, graph } from './lib/wiki.mjs';
import { fileTree, readFile, saveFile, deleteFile, history, showVersion, revertFile, getConfig, putConfig } from './lib/edit.mjs';
import { search, injections } from './lib/rag.mjs';
import { ingestNow, syncNow, reingest, actionState } from './lib/actions.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, 'public');
const PID_FILE = path.join(STATE, 'dashboard.pid');
const VERSION = '1.0.0';
let port = loadConfig().values['dashboard.port'];

// ---------- single instance ----------
// The pid file holds { pid, port } of the running server. A server that is still alive on the port it
// recorded is left alone, even when the settings now name another port: it moves there itself
// (followPortSetting below), so two copies never run side by side.
fs.mkdirSync(STATE, { recursive: true });
const readPid = () => {
  const t = readText(PID_FILE, '');
  try { const j = JSON.parse(t); if (j && typeof j === 'object') return { pid: Number(j.pid) || 0, port: Number(j.port) || 0 }; } catch { /* plain number (older file) */ }
  return { pid: Number(t) || 0, port: 0 };
};
const writePid = (p) => fs.writeFileSync(PID_FILE, JSON.stringify({ pid: process.pid, port: p }));
{
  const old = readPid();
  if (old.pid && old.pid !== process.pid && pidAlive(old.pid)) {
    for (const p of [...new Set([old.port, port].filter(Boolean))]) {
      try {
        const r = await fetch(`http://127.0.0.1:${p}/api/ping`, { signal: AbortSignal.timeout(2000) });
        const j = r.ok ? await r.json() : null;
        if (j?.pid === old.pid) { console.log(`already running (pid ${old.pid}) at http://127.0.0.1:${p}`); process.exit(0); }
      } catch { /* not there */ }
    }
  }
}
writePid(port);
const releasePid = () => { try { if (readPid().pid === process.pid) fs.rmSync(PID_FILE); } catch { /* gone */ } };
process.on('exit', releasePid);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => process.exit(0));
process.on('uncaughtException', (e) => log(`uncaught: ${e.stack || e.message}`));
process.on('unhandledRejection', (e) => log(`unhandled: ${e?.stack || e}`));

// ---------- helpers ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Cache-Control': 'no-store'
};
function send(res, status, body, type = 'application/json; charset=utf-8') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type, ...SECURITY_HEADERS });
  res.end(data);
}
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 4 * 1024 * 1024) throw new HttpError(413, '요청이 너무 큽니다'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'JSON 형식이 아닙니다'); }
}
function allowedHost(req) {
  const h = String(req.headers.host || '').toLowerCase();
  return h === `127.0.0.1:${port}` || h === `localhost:${port}`;
}
function checkWrite(req) {
  if (!/^application\/json/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'JSON 요청만 받습니다');
  if (req.headers['x-wiki-dashboard'] !== '1') throw new HttpError(403, '대시보드 화면에서만 바꿀 수 있습니다');
  const origin = req.headers.origin;
  if (origin && origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) throw new HttpError(403, '다른 사이트의 요청은 받지 않습니다');
}

// conversations are re-read only when files change (the list caches by file size/time)
let convCache = null, convAt = 0;
function conversations() {
  if (!convCache || Date.now() - convAt > 4000) { convCache = listAll(); convAt = Date.now(); }
  return convCache;
}

// ---------- routes ----------
const days = (q) => Math.min(3650, Math.max(0, Math.floor(Number(q.get('days')) || 0)));   // 0 = everything
const routes = {
  'GET /api/ping': () => ({ ok: true, pid: process.pid, version: VERSION, host: HOST, port }),
  'GET /api/status': async () => {
    const c = conversations();
    const s = await getStatus({ conversationsTotal: c.items.length, pcs: c.pcs });
    return { ...s, actions: actionState() };
  },
  // small and fast, for the Orca status bar button
  'GET /api/summary': async () => {
    const s = await getStatus({ light: true });
    const problems = [];
    if (!s.live.running) problems.push('실시간 기록기 멈춤');
    if (s.ingest.authProblem) problems.push('위키 정리 로그인 만료');
    else if (s.ingest.failStreak) problems.push(`위키 정리 ${s.ingest.failStreak}번 연속 실패`);
    if (!s.rag.running && !s.rag.busy) problems.push('유사도 검색 꺼짐');
    if (s.sync.lastError) problems.push('GitHub 동기화 실패');
    return { ok: true, port, severe: !s.live.running || s.ingest.authProblem, problems, ingestRunning: s.ingest.running, pending: s.ingest.pending.ready };
  },
  'GET /api/pages': () => ({ pages: listPages() }),
  'GET /api/page': (q) => readPage(q.get('path')),
  'GET /api/graph': () => graph(),
  'GET /api/search': (q) => search(q.get('q'), q.get('limit')),
  'GET /api/conversations': (q) => {
    const c = conversations();
    const items = filterItems(c.items, { pc: q.get('pc'), days: days(q), groups: q.get('groups'), q: q.get('q') });
    const limit = Math.max(1, Math.min(2000, Number(q.get('limit')) || 300));
    return { pcs: c.pcs, host: HOST, total: items.length, items: items.slice(0, limit) };
  },
  'GET /api/stats': (q) => stats(conversations(), { pc: q.get('pc'), days: days(q), groups: q.get('groups') }),
  'GET /api/injections': (q) => injections({ agent: q.get('agent') || '', limit: q.get('limit'), skipped: q.get('skipped') === '1' }),
  'GET /api/files': () => fileTree(),
  'GET /api/file': (q) => readFile(q.get('path')),
  'PUT /api/file': (q, b) => saveFile({ path: b.path, content: b.content, baseHash: b.baseHash, redactSecrets: !!b.redact }),
  'POST /api/file': (q, b) => saveFile({ path: b.path, content: b.content, redactSecrets: !!b.redact, create: true }),
  'DELETE /api/file': (q, b) => deleteFile({ path: b.path || q.get('path'), baseHash: b.baseHash }),
  'GET /api/history': (q) => history(q.get('path')).then((items) => ({ items })),
  'GET /api/history/show': (q) => showVersion(q.get('path'), q.get('rev')),
  'POST /api/revert': (q, b) => revertFile({ path: b.path, rev: b.rev, redactSecrets: !!b.redact }),
  'GET /api/config': () => getConfig(),
  'PUT /api/config': async (q, b) => {
    // a new port is checked before it is saved: a port that cannot be opened would leave the
    // dashboard unable to start on every PC that takes the setting
    const wanted = b.values?.['dashboard.port'];
    if (wanted !== undefined && wanted !== null && wanted !== '') {
      let p;
      try { p = coerce('dashboard.port', wanted); } catch (e) { throw new HttpError(400, e.message); }
      if (p !== port && !(await canListen(p))) throw new HttpError(400, `포트 ${p}은(는) 다른 프로그램이 쓰고 있어 쓸 수 없습니다`);
    }
    const r = await putConfig({ scope: b.scope, values: b.values });
    const next = r.values['dashboard.port'];
    if (next !== port) setTimeout(() => relisten(next), 300);
    return { ...r, newPort: next !== port ? next : null };
  },
  'GET /api/actions': () => actionState(),
  'POST /api/actions/ingest': () => ingestNow(),
  'POST /api/actions/sync': () => syncNow(),
  'POST /api/actions/reingest': (q, b) => reingest(b.key),
};

// ---------- live updates (server-sent events) ----------
const clients = new Set();
let pendingAreas = new Set(), flushTimer = null;
function notify(area) {
  pendingAreas.add(area);
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    const data = `event: change\ndata: ${JSON.stringify({ areas: [...pendingAreas], at: Date.now() })}\n\n`;
    pendingAreas = new Set();
    for (const res of clients) { try { res.write(data); } catch { clients.delete(res); } }
  }, 1200);
}
function watch(dir, area, recursive, filter = () => true) {
  try {
    if (!fs.existsSync(dir)) return;
    fs.watch(dir, { recursive }, (_e, name) => {
      const n = String(name || '');
      if (/\.tmp$|\.lock$|dashboard\.pid$/.test(n)) return;
      if (filter(n)) notify(typeof area === 'function' ? area(n) : area);
    });
  } catch (e) { log(`watch failed ${dir}: ${e.message}`); }
}
watch(STATE, (n) => (/^wiki-rag-(injections|last)/.test(n) ? 'inject' : 'state'), false, (n) => !/^wiki-rag-(vectors|index)/.test(n));
watch(LOGS, 'logs', false, (n) => n !== 'dashboard.log');
watch(path.join(WIKI, 'wiki'), 'wiki', true);
watch(WIKI, 'wiki', false, (n) => /\.md$/.test(n));
watch(RAW, 'raw', true);
watch(SKILLS, 'skills', true);
watch(path.join(HUB, 'config'), 'config', true);
// The port setting can change elsewhere (another PC through sync, a hand edit): follow it, so the
// 10-minute ensure and the Orca button find this server instead of starting a second one.
let portCheck = null;
try {
  fs.mkdirSync(path.join(HUB, 'config'), { recursive: true });
  fs.watch(path.join(HUB, 'config'), { recursive: true }, () => {
    clearTimeout(portCheck);
    portCheck = setTimeout(() => {
      let next;
      try { next = loadConfig().values['dashboard.port']; } catch { return; }
      if (next !== port) relisten(next);
    }, 1500);
  });
} catch (e) { log(`config watch failed: ${e.message}`); }
setInterval(() => { for (const res of clients) { try { res.write(': ping\n\n'); } catch { clients.delete(res); } } }, 25_000);

// ---------- server ----------
async function handle(req, res) {
  if (!allowedHost(req)) return send(res, 421, { error: '이 주소로는 열 수 없습니다. http://127.0.0.1:' + port + ' 로 여세요.' });
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const p = url.pathname;
  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Content-Type-Options': 'nosniff' });
    res.write(`event: hello\ndata: ${JSON.stringify({ pid: process.pid, version: VERSION })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (p.startsWith('/api/')) {
    const route = routes[`${req.method} ${p}`];
    if (!route) return send(res, 404, { error: '없는 API입니다' });
    try {
      let body = {};
      if (req.method !== 'GET') { checkWrite(req); body = await readBody(req); }
      const out = await route(url.searchParams, body);
      return send(res, 200, out ?? {});
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status >= 500) log(`${req.method} ${p} failed: ${e.stack || e.message}`);
      return send(res, status, { error: e.message || String(e), ...(e.extra || {}) });
    }
  }
  if (req.method !== 'GET') return send(res, 405, { error: '허용되지 않는 요청입니다' });
  // static files; anything else is the app (hash routes)
  let file = path.normalize(path.join(PUBLIC, decodeURIComponent(p)));
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, 'index.html');
  return send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream');
}

let server = null;
function canListen(p) {
  return new Promise((resolve) => {
    const t = http.createServer();
    t.once('error', () => resolve(false));
    t.listen(p, '127.0.0.1', () => t.close(() => resolve(true)));
  });
}
function listen(p) {
  return new Promise((resolve, reject) => {
    const s = http.createServer((req, res) => { handle(req, res).catch((e) => { log(`handler: ${e.stack}`); try { send(res, 500, { error: '서버 오류' }); } catch { /* closed */ } }); });
    s.keepAliveTimeout = 5000;
    s.once('error', reject);
    s.listen(p, '127.0.0.1', () => { s.off('error', reject); resolve(s); });
  });
}
let moving = null;
async function relisten(next) {
  if (moving === next || next === port) return;   // the save and the settings watch both ask
  moving = next;
  try {
    const s = await listen(next);
    for (const res of clients) { try { res.end(); } catch { /* closed */ } }
    clients.clear();
    server?.close();
    server = s;
    port = next;
    writePid(port);
    log(`now listening on http://127.0.0.1:${port}`);
  } catch (e) { log(`could not move to port ${next}: ${e.message}`); } finally { moving = null; }
}

try {
  server = await listen(port);
} catch (e) {
  log(`cannot listen on 127.0.0.1:${port}: ${e.message}`);
  console.error(`cannot listen on 127.0.0.1:${port}: ${e.message}`);
  process.exit(1);
}
log(`started pid ${process.pid} on http://127.0.0.1:${port} (hub ${toPosix(HUB)})`);
getStatus({}).catch(() => {});   // warm the slow caches (git, scheduled tasks) before the first page
console.log(`LLM wiki dashboard: http://127.0.0.1:${port}`);
