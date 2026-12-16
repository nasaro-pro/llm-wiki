// Editing from the dashboard: only wiki pages (+ index.md), the wiki's AGENTS.md, shared skills'
// text files and the settings files. Every save, delete or revert is one git commit of just those
// files; GitHub gets it with the next sync (the dashboard asks for one 30 s after the last edit).
// Paths here are relative to the hub (~/.agents): "wiki/wiki/projects/x.md", "skills/ai-wiki/SKILL.md".

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, coerce, nest, readLayer, COMMON_FILE, pcFile, SETTINGS } from '../../lib/config.mjs';
import { redact, MASK } from '../../lib/redact.mjs';
import { HUB, HOST, WIKI, STATE, SKILLS, readText, readJson, stat, hash, walk, toPosix, git, run, writeAtomic, localStamp, log, HttpError } from './util.mjs';
import { listPages } from './wiki.mjs';
import { activeLock } from '../../lib/ingest-lock.mjs';

const TEXT_EXT = /\.(md|txt|py|js|mjs|cjs|ts|json|ya?ml|sh|ps1|html|css|toml)$/i;
const MAX_SIZE = 2 * 1024 * 1024;

/** What a hub path is, or null when the dashboard may not edit it. */
export function classify(rel) {
  if (rel === 'wiki/AGENTS.md') return { area: 'rules', wikiPage: false, deletable: false };
  if (rel === 'wiki/index.md') return { area: 'wiki', wikiPage: true, deletable: false };
  if (/^wiki\/wiki\/.+\.md$/.test(rel)) return { area: 'wiki', wikiPage: true, deletable: true };
  if (/^skills\/[^/]+\/.+/.test(rel) && TEXT_EXT.test(rel)) return { area: 'skills', wikiPage: false, deletable: true };
  return null;
}

export function safeHubPath(rel0) {
  const rel = toPosix(String(rel0 || '')).replace(/^\/+/, '');
  if (!rel || rel.split('/').some((s) => s === '..' || s === '.' || s === '') || /^[a-z]:/i.test(rel) || /[<>:"|?*\x00-\x1f]/.test(rel)) throw new HttpError(400, '잘못된 경로입니다');
  // Windows drops a trailing dot or space from names, but Node writes them as given: git then cannot
  // see such a folder and the file would never sync
  if (rel.split('/').some((s) => /[. ]$/.test(s) || /^ /.test(s))) throw new HttpError(400, '폴더·파일 이름은 공백으로 시작하거나 점·공백으로 끝날 수 없습니다');
  const cls = classify(rel);
  if (!cls) throw new HttpError(403, '대시보드에서 고칠 수 없는 파일입니다 (위키 페이지·AGENTS.md·공유 스킬만 가능)');
  const abs = path.resolve(HUB, rel);
  const root = fs.realpathSync(HUB);
  // the folder must really be inside the hub (no junction or link leading out)
  let dir = path.dirname(abs);
  while (!fs.existsSync(dir)) dir = path.dirname(dir);
  const real = fs.realpathSync(dir);
  if (real !== root && !real.startsWith(root + path.sep)) throw new HttpError(403, '허브 폴더 밖으로 이어지는 경로입니다');
  return { rel, abs, cls };
}

/** The wiki ingest is running (its lock is held by a live run, within that run's own time limit). */
export function ingestRunning() {
  return !!activeLock(path.join(STATE, 'wiki-ingest.lock'), loadConfig().values['ingest.timeoutMinutes'] * 60_000);
}
// While an ingest runs, nothing that writes wiki/log.md may be saved: the ingest decides whether its
// batch got through by finding its own line in log.md, and its page edits would mix with ours.
const blockedDuringIngest = (cls) => cls.area !== 'skills' && ingestRunning();
const INGEST_BUSY = '위키 정리가 진행 중이라 위키 페이지·목차·운영 규칙은 지금 바꿀 수 없습니다. 정리가 끝난 뒤(보통 1~2분) 다시 하세요.';

// ---------- tree / read ----------
export function fileTree() {
  const pages = listPages();
  const wiki = pages.filter((p) => p.kind !== 'meta' || p.rel === 'index.md').map((p) => ({ path: `wiki/${p.rel}`, title: p.title, kind: p.kind, mtime: p.mtime }));
  const skills = [];
  for (const d of fs.readdirSync(SKILLS, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const dir = path.join(SKILLS, d.name);
    const files = walk(dir, (n) => TEXT_EXT.test(n)).filter((f) => (stat(path.join(dir, f))?.size ?? 0) < MAX_SIZE).sort((a, b) => (a === 'SKILL.md' ? -1 : b === 'SKILL.md' ? 1 : a.localeCompare(b)));
    const skillMd = readText(path.join(dir, 'SKILL.md'), '');
    const desc = (skillMd.match(/^description:\s*["']?(.+?)["']?\s*$/m) || [])[1] || '';
    skills.push({ name: d.name, desc: desc.slice(0, 200), files: files.map((f) => `skills/${d.name}/${f}`) });
  }
  return { wiki, rules: ['wiki/AGENTS.md'], skills };
}

export function readFile(rel0) {
  const { rel, abs, cls } = safeHubPath(rel0);
  const st = stat(abs);
  if (!st?.isFile()) throw new HttpError(404, '파일이 없습니다');
  if (st.size > MAX_SIZE) throw new HttpError(413, '2MB가 넘는 파일은 열 수 없습니다');
  const text = fs.readFileSync(abs, 'utf8');
  return { path: rel, text, hash: hash(text), mtime: st.mtimeMs, area: cls.area, deletable: cls.deletable };
}

// ---------- git ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function gitRetry(args) {
  let r;
  for (let i = 0; i < 25; i++) {
    r = await git(args, { timeout: 60_000 });
    if (r.ok || !/index\.lock|another git process/i.test(r.err)) return r;
    await sleep(400);   // the 3-minute sync may be committing right now
  }
  return r;
}
async function tracked(rel) { return (await git(['ls-files', '--error-unmatch', '--', rel], { timeout: 20_000 })).ok; }

async function commit(paths, message) {
  const add = [];
  for (const p of paths) if (fs.existsSync(path.join(HUB, p)) || await tracked(p)) add.push(p);
  if (!add.length) return { committed: false };
  const a = await gitRetry(['add', '-A', '--', ...add]);
  if (!a.ok) throw new HttpError(500, `git add 실패: ${a.err.slice(0, 300)}`);
  const c = await gitRetry(['commit', '-q', '-m', message, '--only', '--', ...add]);
  if (!c.ok) {
    if (/nothing to commit|no changes added/i.test(c.out + c.err)) return { committed: false };
    throw new HttpError(500, `git commit 실패: ${(c.err || c.out).slice(0, 300)}`);
  }
  const h = await git(['rev-parse', '--short', 'HEAD'], { timeout: 10_000 });
  schedulePush();
  return { committed: true, hash: h.out.trim() };
}

let pushTimer = null;
function schedulePush() {
  if (process.env.DASHBOARD_NO_PUSH || path.resolve(HUB) !== path.resolve(os.homedir(), '.agents')) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    pushTimer = null;
    const r = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HUB, 'cloud-sync.ps1'), 'push'], { timeout: 180_000 });
    if (!r.ok) log(`push after edit failed: ${r.err.slice(0, 300)}`);
  }, 30_000);
}

function appendWikiLog(what) {
  const file = path.join(WIKI, 'log.md');
  const old = readText(file, '');
  const sep = old.endsWith('\n\n') ? '' : old.endsWith('\n') ? '\n' : '\n\n';
  fs.appendFileSync(file, `${sep}## [${localStamp()}] edit (대시보드) | ${what}\n`);
}
const short = (rel) => rel.replace(/^wiki\//, '');

// ---------- save / delete / history / revert ----------
function prepare(content, current, redactSecrets) {
  if (typeof content !== 'string') throw new HttpError(400, '내용이 없습니다');
  if (Buffer.byteLength(content) > MAX_SIZE) throw new HttpError(413, '2MB가 넘는 내용은 저장할 수 없습니다');
  let text = content.replace(/\r\n/g, '\n');
  const before = current == null ? '' : current.replace(/\r\n/g, '\n');
  // Only what this edit brings in is checked: lines already in the file (say a skill's documented
  // example `--password=secret123`) were there before and stay as they are.
  const oldLines = new Set(before.split('\n'));
  let found = 0;
  const lines = text.split('\n').map((l) => {
    if (oldLines.has(l)) return l;
    const m = redact(l);
    if (m === l) return l;
    found++;
    return m;
  });
  // secrets spanning lines (private key blocks), when the edit adds a new one
  const newBlocks = (text.match(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g) || []).filter((b) => !before.includes(b));
  if (found || newBlocks.length) {
    const n = found + newBlocks.length;
    if (!redactSecrets) throw new HttpError(422, `새로 쓴 내용에 비밀값으로 보이는 문자열이 ${n}곳 있어 저장하지 않았습니다. 지우거나 [가려서 저장]을 고르세요.`, { secrets: n });
    text = lines.join('\n');
    for (const b of newBlocks) text = text.split(b).join(MASK);
  }
  // keep the file's line endings, so git sees only the real change
  if (current != null && /\r\n/.test(current)) text = text.replace(/\n/g, '\r\n');
  return text;
}

export async function saveFile({ path: rel0, content, baseHash, redactSecrets = false, create = false, reason = '' }) {
  const { rel, abs, cls } = safeHubPath(rel0);
  const exists = !!stat(abs)?.isFile();
  if (create && exists) throw new HttpError(409, '같은 이름의 파일이 이미 있습니다');
  if (!create && !exists && !reason) throw new HttpError(404, '파일이 없습니다');
  if (blockedDuringIngest(cls)) throw new HttpError(423, INGEST_BUSY);
  const current = exists ? fs.readFileSync(abs, 'utf8') : null;
  if (exists && baseHash && hash(current) !== baseHash) {
    throw new HttpError(409, '연 뒤에 다른 곳(위키 정리, 다른 PC 동기화 등)에서 이 파일이 바뀌었습니다. 지금 내용을 확인한 뒤 다시 저장하세요.', { current: { text: current, hash: hash(current) } });
  }
  const text = prepare(content, current, redactSecrets);
  if (current === text) return { path: rel, hash: hash(text), unchanged: true };
  writeAtomic(abs, text);
  const paths = [rel];
  if (cls.area !== 'skills') {
    appendWikiLog(reason || `${!exists ? '새 페이지' : cls.area === 'rules' ? '운영 규칙 수정' : '바뀐 페이지'}: ${short(rel)}`);
    paths.push('wiki/log.md');
  }
  const c = await commit(paths, `dashboard: ${reason ? 'revert' : !exists ? 'add' : 'edit'} ${rel}`);
  log(`${!exists ? 'created' : 'saved'} ${rel}${c.hash ? ' ' + c.hash : ''}`);
  return { path: rel, hash: hash(text), commit: c };
}

export async function deleteFile({ path: rel0, baseHash }) {
  const { rel, abs, cls } = safeHubPath(rel0);
  if (!cls.deletable) throw new HttpError(403, '이 파일은 지울 수 없습니다');
  if (!stat(abs)?.isFile()) throw new HttpError(404, '파일이 없습니다');
  if (blockedDuringIngest(cls)) throw new HttpError(423, INGEST_BUSY);
  const current = fs.readFileSync(abs, 'utf8');
  if (baseHash && hash(current) !== baseHash) throw new HttpError(409, '연 뒤에 이 파일이 바뀌었습니다. 다시 열고 확인하세요.');
  fs.rmSync(abs);
  const paths = [rel];
  if (cls.area !== 'skills') { appendWikiLog(`지운 페이지: ${short(rel)}`); paths.push('wiki/log.md'); }
  const c = await commit(paths, `dashboard: delete ${rel}`);
  log(`deleted ${rel}`);
  return { path: rel, commit: c };
}

export async function history(rel0) {
  const { rel } = safeHubPath(rel0);
  const r = await git(['log', '-n', '60', '--format=%H%x1f%cI%x1f%an%x1f%s', '--', rel], { timeout: 30_000 });
  if (!r.ok) throw new HttpError(500, `git log 실패: ${r.err.slice(0, 200)}`);
  return r.out.split('\n').filter(Boolean).map((l) => { const [h, at, author, subject] = l.split('\x1f'); return { rev: h, short: h.slice(0, 8), at, author, subject }; });
}

export async function showVersion(rel0, rev) {
  const { rel } = safeHubPath(rel0);
  if (!/^[0-9a-f]{7,40}$/i.test(String(rev))) throw new HttpError(400, '잘못된 버전입니다');
  const r = await git(['show', `${rev}:${rel}`], { timeout: 30_000 });
  if (!r.ok) throw new HttpError(404, '그 버전에는 이 파일이 없습니다');
  return { path: rel, rev, text: r.out };
}

export async function revertFile({ path: rel0, rev, redactSecrets = false }) {
  const v = await showVersion(rel0, rev);
  return saveFile({ path: v.path, content: v.text, redactSecrets, reason: `되돌림: ${short(v.path)} (${String(rev).slice(0, 8)} 버전)` });
}

// ---------- settings ----------
const relOf = (abs) => toPosix(path.relative(HUB, abs));
export function getConfig() {
  return { settings: SETTINGS, ...loadConfig(), files: { common: relOf(COMMON_FILE), pc: relOf(pcFile()) } };
}

export async function putConfig({ scope, values }) {
  if (scope !== 'common' && scope !== 'pc') throw new HttpError(400, '범위는 common 또는 pc여야 합니다');
  if (!values || typeof values !== 'object') throw new HttpError(400, '바꿀 값이 없습니다');
  const file = scope === 'common' ? COMMON_FILE : pcFile();
  const cur = readLayer(file);
  for (const [k, v] of Object.entries(values)) {
    if (v === null || v === '') { delete cur[k]; continue; }
    try { cur[k] = coerce(k, v); } catch (e) { throw new HttpError(400, e.message); }
  }
  writeAtomic(file, JSON.stringify(nest(cur), null, 2) + '\n');
  const c = await commit([relOf(file)], `dashboard: settings (${scope === 'common' ? 'all PCs' : HOST})`);
  log(`settings ${scope}: ${JSON.stringify(values)}`);
  return { ...getConfig(), commit: c };
}

export { readJson };
