// Shared helpers for the dashboard server: paths, safe reads, child processes, small caches, log.

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { HUB, HOST } from '../../lib/config.mjs';

export { HUB, HOST };
export const WIKI = path.join(HUB, 'wiki');
export const PAGES = path.join(WIKI, 'wiki');
export const RAW = path.join(WIKI, 'raw');
export const STATE = path.join(HUB, 'state');
export const LOGS = path.join(HUB, 'logs');
export const SKILLS = path.join(HUB, 'skills');
export const LOG_FILE = path.join(LOGS, 'dashboard.log');

export const readText = (f, d = null) => { try { return fs.readFileSync(f, 'utf8'); } catch { return d; } };
export const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
export const stat = (f) => { try { return fs.statSync(f); } catch { return null; } };
export const ls = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
export const hash = (text) => createHash('sha1').update(text).digest('hex').slice(0, 16);
export const toPosix = (p) => p.replace(/\\/g, '/');

/** Every file under dir whose name passes keep(name), with paths relative to dir (posix). */
export function walk(dir, keep = () => true, base = dir, out = []) {
  for (const d of ls(dir)) {
    if (d.name.startsWith('.')) continue;
    const p = path.join(dir, d.name);
    if (d.isDirectory()) walk(p, keep, base, out);
    else if (keep(d.name)) out.push(toPosix(path.relative(base, p)));
  }
  return out;
}

/** The last n non-empty lines of a text file, reading only its tail. */
export function tail(file, n = 20, bytes = 96 * 1024) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, bytes);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString('utf8').split(/\r?\n/).filter(Boolean);
    if (len < size) lines.shift();   // first line may be cut
    return lines.slice(-n);
  } catch { return []; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

export function pidAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

export function run(file, args, { timeout = 60_000, cwd = HUB, env } = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, cwd, windowsHide: true, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8', env: env ? { ...process.env, ...env } : process.env },
      (err, stdout, stderr) => resolve({ ok: !err, code: err ? (err.code ?? 1) : 0, out: String(stdout || ''), err: String(stderr || err?.message || '') }));
  });
}
export const git = (args, opts) => run('git', ['-c', 'core.quotepath=false', ...args], opts);

/** Value cache: the function runs at most once per ttl; callers during a refresh share it.
 *  Once a value exists, an expired one is still returned at once while a fresh one is fetched
 *  in the background (slow sources such as PowerShell must not hold up the page). */
const memo = new Map();
export function cached(key, ttlMs, fn) {
  const m = memo.get(key);
  const now = Date.now();
  if (m && now - m.at < ttlMs) return m.value;
  const value = Promise.resolve().then(fn);
  if (m?.settled) {
    m.at = now;   // one refresh at a time
    value.then((v) => memo.set(key, { at: Date.now(), value: Promise.resolve(v), settled: true }), () => { /* keep the old one */ });
    return m.value;
  }
  const rec = { at: now, value, settled: false };
  memo.set(key, rec);
  value.then(() => { rec.settled = true; }, () => memo.delete(key));
  return value;
}
export const forget = (key) => memo.delete(key);

export function log(line) {
  try {
    fs.mkdirSync(LOGS, { recursive: true });
    const old = fs.existsSync(LOG_FILE) ? fs.readFileSync(LOG_FILE, 'utf8').split('\n').filter(Boolean).slice(-300) : [];
    fs.writeFileSync(LOG_FILE, [...old, `${new Date().toISOString()} ${line}`].join('\n') + '\n');
  } catch { /* never fail on logging */ }
}

/** Atomic write (temp file + rename), creating folders. */
export function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

export const p2 = (n) => String(n).padStart(2, '0');
export const localStamp = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;

export class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
