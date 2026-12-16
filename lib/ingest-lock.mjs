// The wiki ingest's lock file (state/wiki-ingest.lock), shared by wiki-ingest.mjs and the dashboard.
// The lock holds { pid, timeoutMs, startedAt } of the run that owns it, so whether a run is still going
// does not depend on today's settings: a lock is live while its process lives and its own time limit
// (+5 min) has not passed. An empty lock (older runs) falls back to the file time and the given limit.

import fs from 'node:fs';

export function readLock(file) {
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  let info = {};
  try { info = JSON.parse(fs.readFileSync(file, 'utf8') || '{}') || {}; } catch { /* empty or partial: time only */ }
  return { pid: Number(info.pid) || null, timeoutMs: Number(info.timeoutMs) || null, startedAt: Date.parse(info.startedAt) || st.mtimeMs };
}

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/** The lock (with startedAt) while a run holds it, else null. */
export function activeLock(file, fallbackTimeoutMs) {
  const l = readLock(file);
  if (!l) return null;
  if (l.pid && !alive(l.pid)) return null;   // the run died without removing it
  const limit = (l.timeoutMs || fallbackTimeoutMs) + 5 * 60 * 1000;
  return Date.now() - l.startedAt < limit ? l : null;
}

export const lockText = (timeoutMs) => JSON.stringify({ pid: process.pid, timeoutMs, startedAt: new Date().toISOString() });
