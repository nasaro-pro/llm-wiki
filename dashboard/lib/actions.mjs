// Buttons: run the wiki ingest now, sync with GitHub now, ingest one conversation again.
// Each runs as a child process; the dashboard remembers the last run of each kind (until it restarts).

import path from 'node:path';
import { spawn } from 'node:child_process';
import { HUB, STATE, readJson, log, HttpError } from './util.mjs';
import { ingestRunning } from './edit.mjs';

const state = { ingest: null, sync: null, reingest: null };

function start(kind, file, args, label) {
  const cur = state[kind];
  if (cur && !cur.endedAt) throw new HttpError(409, `${label}이(가) 이미 실행 중입니다`);
  const rec = { kind, label, startedAt: new Date().toISOString(), endedAt: null, ok: null, output: '' };
  state[kind] = rec;
  const child = spawn(file, args, { cwd: HUB, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const take = (b) => { rec.output = (rec.output + b.toString('utf8')).slice(-4000); };
  child.stdout.on('data', take);
  child.stderr.on('data', take);
  child.on('error', (e) => { rec.endedAt = new Date().toISOString(); rec.ok = false; rec.output += `\n${e.message}`; });
  child.on('close', (code) => { rec.endedAt = new Date().toISOString(); rec.ok = code === 0; rec.code = code; log(`${kind} ended with ${code}`); });
  log(`${kind} started: ${args.join(' ')}`);
  return rec;
}

const node = (script, ...args) => [process.execPath, ['--no-warnings', path.join(HUB, script), ...args]];
const ps = (script, ...args) => ['powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HUB, script), ...args]];

export function actionState() { return state; }

export function ingestNow() {
  if (ingestRunning()) throw new HttpError(409, '위키 정리가 이미 진행 중입니다');
  return start('ingest', ...node('wiki-ingest.mjs', '--now'), '위키 정리');
}

export function reingest(key) {
  const archive = readJson(path.join(STATE, 'archive-state.json'), { sessions: {} });
  if (!key || !archive?.sessions?.[key]?.file) throw new HttpError(404, '이 PC에서 기록한 대화가 아닙니다. 다시 정리는 그 대화를 기록한 PC에서만 할 수 있습니다.');
  if (ingestRunning()) throw new HttpError(409, '위키 정리가 진행 중입니다. 끝난 뒤 다시 누르세요.');
  const rec = start('reingest', ...node('wiki-ingest.mjs', '--reingest', key), '다시 정리');
  rec.title = archive.sessions[key].title;
  return rec;
}

export function syncNow() {
  if (path.resolve(HUB) !== path.resolve(process.env.USERPROFILE || '', '.agents')) throw new HttpError(400, '기본 허브 폴더가 아니라 동기화하지 않습니다');
  // pull, then push (cloud-sync.ps1 commits and uploads this PC's changes)
  const [f, a] = ps('cloud-sync.ps1', 'pull');
  const script = `& '${a.at(-2).replace(/'/g, "''")}' pull; & '${a.at(-2).replace(/'/g, "''")}' push`;
  return start('sync', f, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], '동기화');
}
