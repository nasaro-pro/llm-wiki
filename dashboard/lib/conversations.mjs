// Every archived conversation of every PC (wiki/raw/<PC>/conversations/**.md), from each file's
// header, cached by file size and time. Conversations recorded on this PC also get their key in
// ~/.agents/state/archive-state.json (needed to ingest one again) and whether the wiki has them.

import path from 'node:path';
import fs from 'node:fs';
import { HOST, RAW, STATE, ls, stat, readJson, toPosix } from './util.mjs';

export const GROUPS = ['Claude Code', 'Orca 봇', 'Codex', 'Cursor', 'Antigravity', 'VS Code Copilot', '기타'];
const BOT = /[\\/]\.orca[\\/]bots([\\/]|$)/i;
export const groupOf = (agent, cwd) => (BOT.test(cwd || '') ? 'Orca 봇' : GROUPS.includes(agent) ? agent : '기타');

const cache = new Map();   // absolute file -> { size, mtimeMs, meta }

function parse(file, text) {
  const head = text.slice(0, 4000);
  const pick = (label) => (head.match(new RegExp(`^- ${label}:\\s*(.+)$`, 'm')) || [])[1]?.trim() ?? '';
  const title = (head.match(/^#\s+(.+)$/m) || [])[1]?.trim() || path.basename(file, '.md');
  const period = pick('기간');
  const [start = '', end = ''] = period.split(/\s*~\s*/);
  const turns = (text.match(/^## 👤/gm) || []).length;
  const id = pick('세션 ID').replace(/`/g, '');
  return { title, agent: pick('에이전트'), cwd: pick('작업 폴더'), start: start.trim(), end: (end || start).trim(), id, turns, chars: text.length };
}

function walkMd(dir, out = []) {
  for (const d of ls(dir)) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) walkMd(p, out); else if (d.name.endsWith('.md')) out.push(p);
  }
  return out;
}

/** All conversations, newest activity first. */
export function listAll() {
  const pcs = ls(RAW).filter((d) => d.isDirectory()).map((d) => d.name);
  const seen = new Set();
  const out = [];
  // this PC's archive: file -> key, and what the wiki ingest recorded
  const archive = readJson(path.join(STATE, 'archive-state.json'), { sessions: {} }) || { sessions: {} };
  const ingest = readJson(path.join(STATE, 'wiki-ingest-state.json'), { done: {} }) || { done: {} };
  const keyByFile = new Map();
  for (const [k, e] of Object.entries(archive.sessions || {})) if (e?.file) keyByFile.set(e.file, k);
  for (const pc of pcs) {
    const base = path.join(RAW, pc);
    for (const file of walkMd(path.join(base, 'conversations'))) {
      seen.add(file);
      const st = stat(file);
      if (!st) continue;
      let c = cache.get(file);
      if (!c || c.size !== st.size || c.mtimeMs !== st.mtimeMs) {
        let text = '';
        try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
        c = { size: st.size, mtimeMs: st.mtimeMs, meta: parse(file, text) };
        cache.set(file, c);
      }
      const relInPc = toPosix(path.relative(base, file));
      const m = c.meta;
      const e = {
        pc, path: `raw/${pc}/${relInPc}`, ...m, group: groupOf(m.agent, m.cwd), day: m.start.slice(0, 10), size: st.size
      };
      if (pc === HOST) {
        const key = keyByFile.get(relInPc);
        if (key) {
          e.key = key;
          const d = ingest.done?.[key];
          const sig = archive.sessions[key]?.sig;
          e.wiki = !d ? 'pending' : (typeof d === 'object' ? d.sig : d) === sig ? 'done' : 'partial';
        }
      }
      out.push(e);
    }
  }
  for (const f of cache.keys()) if (!seen.has(f)) cache.delete(f);
  out.sort((a, b) => b.end.localeCompare(a.end));
  return { pcs, items: out };
}

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function filterItems(items, { pc, days, groups, q } = {}) {
  let from = '';
  if (days && Number(days) > 0) { const d = new Date(); d.setDate(d.getDate() - Number(days) + 1); from = dayKey(d); }
  const gs = groups ? new Set(String(groups).split(',').filter(Boolean)) : null;
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((e) => (!pc || pc === 'all' || e.pc === pc) && (!from || e.day >= from) && (!gs || gs.has(e.group))
    && (!words.length || words.every((w) => `${e.title} ${e.cwd} ${e.agent}`.toLowerCase().includes(w))));
}

export function stats(all, filter) {
  const items = filterItems(all.items, filter);
  const byGroup = Object.fromEntries(GROUPS.map((g) => [g, 0]));
  const turnsByGroup = Object.fromEntries(GROUPS.map((g) => [g, 0]));
  const daily = new Map(), hours = Array.from({ length: 24 }, () => Object.fromEntries(GROUPS.map((g) => [g, 0])));
  const folders = new Map(), activeDays = new Set();
  let turns = 0;
  for (const e of items) {
    byGroup[e.group]++;
    turnsByGroup[e.group] += e.turns;
    turns += e.turns;
    if (e.day) {
      activeDays.add(e.day);
      const d = daily.get(e.day) || Object.fromEntries(GROUPS.map((g) => [g, 0]));
      d[e.group]++;
      daily.set(e.day, d);
    }
    const h = Number(e.start.slice(11, 13));
    if (Number.isFinite(h) && e.start.length >= 13) hours[h][e.group]++;
    const f = e.cwd || '(알 수 없음)';
    const fo = folders.get(f) || { folder: f, count: 0, groups: {} };
    fo.count++; fo.groups[e.group] = (fo.groups[e.group] || 0) + 1;
    folders.set(f, fo);
  }
  // day axis: from the window start (or first activity) to today, gaps included
  const today = new Date();
  let start;
  if (filter.days && Number(filter.days) > 0) { start = new Date(); start.setDate(start.getDate() - Number(filter.days) + 1); }
  else { const first = [...daily.keys()].sort()[0]; start = first ? new Date(`${first}T00:00:00`) : new Date(); }
  const series = [];
  for (const d = new Date(start); dayKey(d) <= dayKey(today); d.setDate(d.getDate() + 1)) {
    const k = dayKey(d);
    series.push({ day: k, ...(daily.get(k) || Object.fromEntries(GROUPS.map((g) => [g, 0]))) });
  }
  // calendar: last 26 weeks (always, whatever the window), within the pc/group filter
  const calItems = filterItems(all.items, { ...filter, days: 0 });
  const cal = new Map();
  for (const e of calItems) if (e.day) cal.set(e.day, (cal.get(e.day) || 0) + 1);
  const calendar = [];
  const c0 = new Date(); c0.setDate(c0.getDate() - (7 * 26 - 1) - c0.getDay());   // start on a Sunday
  for (const d = new Date(c0); dayKey(d) <= dayKey(today); d.setDate(d.getDate() + 1)) calendar.push({ day: dayKey(d), count: cal.get(dayKey(d)) || 0 });
  return {
    groups: GROUPS, pcs: all.pcs,
    totals: { conversations: items.length, turns, activeDays: activeDays.size, folders: folders.size },
    byGroup, turnsByGroup, daily: series, hours,
    folders: [...folders.values()].sort((a, b) => b.count - a.count).slice(0, 15),
    calendar
  };
}
