// Wiki search (the same hybrid search and bars the hooks use) and the hooks' injection log.

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HUB, STATE, readJson, stat, tail } from './util.mjs';

// wiki-rag.mjs re-reads its settings whenever the settings files change, so one import is enough.
let mod = null;
const rag = async () => (mod ||= await import(pathToFileURL(path.join(HUB, 'wiki-rag.mjs')).href));

export async function search(q, limit = 12) {
  const r = await rag();
  const query = String(q || '').trim().slice(0, 500);
  if (!query) return { mode: null, hits: [] };
  const n = Math.max(1, Math.min(30, Number(limit) || 12));
  // The hooks' own search first (topics and daily pages, so the marks are what the hooks would do), then the
  // pages they do not take passages from: a work document is attached whole, an old project page never.
  const [own, other] = await Promise.all([r.hybridSearch(query, { limit: n }), r.hybridSearch(query, { limit: Math.ceil(n / 2), kinds: ['tasks', 'projects'] })]);
  const { mode, asked = [], recent = false } = own;
  const hits = [...own.hits, ...other.hits].sort((a, b) => (b.forced ? 1 : 0) - (a.forced ? 1 : 0) || (b.fused ?? 0) - (a.fused ?? 0));
  return {
    mode, asked, recent,
    bars: r.bars ? r.bars() : { zAlone: r.Z_ALONE, zKeyword: r.Z_KEYWORD },
    hits: hits.map((h) => ({
      rel: h.rel, title: h.title, heading: h.heading, kind: h.kind, text: h.text,
      score: h.score, coverage: h.coverage, z: h.z, keywordOk: !!h.keywordOk, date: h.date || null, cdate: h.cdate || null, forced: !!h.forced,
      wouldInject: h.kind === 'projects' ? false : h.kind === 'tasks' ? h.keywordOk && r.passes(h, mode) : r.passes(h, mode)
    }))
  };
}

const AGENTS = ['claude', 'codex', 'gemini', 'antigravity'];

export function injections({ agent = '', limit = 300, skipped = false } = {}) {
  const file = path.join(STATE, 'wiki-rag-injections.jsonl');
  const lines = tail(file, 4000, 3 * 1024 * 1024);
  const all = [];
  for (const l of lines) { try { all.push(JSON.parse(l)); } catch { /* partial line */ } }
  const summary = {};
  for (const a of AGENTS) summary[a] = { prompts: 0, injected: 0, docs: 0, chars: 0, last: null };
  for (const r of all) {
    const s = (summary[r.agent] ||= { prompts: 0, injected: 0, docs: 0, chars: 0, last: null });
    s.last = r.at;
    if (r.kind === 'session') continue;   // until 2026-12-22 a session start added a project page
    if (r.kind === 'task') { if (r.how === 'full') s.docs++; continue; }
    if (r.skip) continue;
    s.prompts++;
    if (r.chars) { s.injected++; s.chars += r.chars; }
  }
  const lastEvents = {};
  for (const a of AGENTS) {
    const j = readJson(path.join(STATE, `wiki-rag-last-${a}.json`), null);
    if (j) lastEvents[a] = { at: j.at, event: j.event || null, prompt: j.prompt || '', keys: j.keys || [] };
  }
  const items = all.filter((r) => (!agent || r.agent === agent) && (skipped || !r.skip)).reverse().slice(0, Math.min(2000, Number(limit) || 300));
  const st = stat(file);
  return { since: all[0]?.at || null, total: all.length, logSize: st?.size ?? 0, summary, lastEvents, items };
}
