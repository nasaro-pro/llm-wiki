// Wiki pages: list, read, and the link graph between them (with orphans and broken links).
// Paths here are relative to the wiki folder (~/.agents/wiki), like wiki-rag.mjs uses:
// "wiki/projects/x.md", "index.md", "AGENTS.md", "log.md", "raw/<PC>/...".

import fs from 'node:fs';
import path from 'node:path';
import { WIKI, PAGES, readText, stat, hash, walk, toPosix, HttpError } from './util.mjs';

const KINDS = ['tasks', 'topics', 'daily', 'projects'];
const META = ['index.md', 'AGENTS.md', 'log.md'];

/** A wiki-relative path, checked to stay inside the wiki folder. */
export function safeWikiPath(rel) {
  const r = toPosix(String(rel || '')).replace(/^\/+/, '');
  if (!r || r.split('/').some((s) => s === '..' || s === '') || /^[a-z]:/i.test(r)) throw new HttpError(400, '잘못된 경로입니다');
  const abs = path.resolve(WIKI, r);
  if (!abs.startsWith(path.resolve(WIKI) + path.sep)) throw new HttpError(400, '위키 폴더 밖은 열 수 없습니다');
  return { rel: r, abs };
}

function indexDescriptions() {
  const out = new Map();
  const text = readText(path.join(WIKI, 'index.md'), '');
  for (const m of text.matchAll(/^- \[([^\]]+)\]\(<?([^)>]+)>?\)\s*[—-]\s*(.+)$/gm)) out.set(toPosix(m[2].trim()), m[3].trim());
  return out;
}

const titleOf = (text, fallback) => (text.match(/^#\s+(.+)$/m) || [, fallback])[1].trim();

export function listPages() {
  const desc = indexDescriptions();
  const pages = [];
  for (const rel of walk(PAGES, (n) => n.endsWith('.md'))) {
    const abs = path.join(PAGES, rel);
    const st = stat(abs);
    const text = readText(abs, '');
    const r = `wiki/${rel}`;
    const kind = rel.split('/')[0];
    pages.push({ rel: r, kind: KINDS.includes(kind) ? kind : 'other', title: titleOf(text, path.basename(rel, '.md')), size: st?.size ?? 0, mtime: st?.mtimeMs ?? 0, desc: desc.get(r) || '' });
  }
  for (const m of META) {
    const st = stat(path.join(WIKI, m));
    if (st) pages.push({ rel: m, kind: 'meta', title: { 'index.md': '위키 목차 (index.md)', 'AGENTS.md': '운영 규칙 (AGENTS.md)', 'log.md': '변경 기록 (log.md)' }[m], size: st.size, mtime: st.mtimeMs, desc: '' });
  }
  return pages;
}

export function readPage(rel) {
  const { rel: r, abs } = safeWikiPath(rel);
  if (!r.endsWith('.md')) throw new HttpError(400, '마크다운 파일만 열 수 있습니다');
  const st = stat(abs);
  if (!st || !st.isFile()) throw new HttpError(404, '페이지가 없습니다');
  let text = fs.readFileSync(abs, 'utf8');
  let truncated = false;
  if (text.length > 1_500_000) { text = text.slice(0, 1_500_000); truncated = true; }
  return { rel: r, text, mtime: st.mtimeMs, size: st.size, hash: truncated ? null : hash(text), truncated, readOnly: r.startsWith('raw/') || r === 'log.md' };
}

/** Markdown link targets in a page: [text](target) and [text](<target with spaces>). */
function links(text) {
  const out = [];
  for (const m of text.matchAll(/\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\s*\)/g)) out.push((m[1] || m[2]).trim());
  return out;
}

export function graph() {
  const pages = listPages().filter((p) => p.kind !== 'meta' || p.rel === 'index.md');
  const byRel = new Map(pages.map((p) => [p.rel, { ...p, in: 0, out: 0, evidence: 0 }]));
  const edges = new Map();
  const broken = [];
  const rawExists = new Map();
  for (const p of pages) {
    const abs = path.join(WIKI, p.rel);
    const text = readText(abs, '');
    const dir = path.posix.dirname(p.rel);
    for (const t0 of links(text)) {
      if (/^[a-z]+:/i.test(t0) || t0.startsWith('#')) continue;   // http:, mailto:, anchors
      let t;
      try { t = decodeURIComponent(t0.split('#')[0]); } catch { t = t0.split('#')[0]; }
      if (!t) continue;
      const target = path.posix.normalize(path.posix.join(dir === '.' ? '' : dir, t));
      if (target.startsWith('..')) continue;   // outside the wiki (e.g. ../../AGENTS.md from deep pages resolves inside; others are skipped)
      if (target.startsWith('raw/')) {
        let ok = rawExists.get(target);
        if (ok === undefined) { ok = !!stat(path.join(WIKI, target)); rawExists.set(target, ok); }
        if (ok) byRel.get(p.rel).evidence++; else broken.push({ from: p.rel, target, text: t0 });
        continue;
      }
      if (!target.endsWith('.md')) continue;
      if (byRel.has(target)) {
        if (target === p.rel) continue;
        const k = `${p.rel}\n${target}`;
        if (!edges.has(k)) { edges.set(k, { source: p.rel, target }); byRel.get(p.rel).out++; byRel.get(target).in++; }
      } else if (!stat(path.join(WIKI, target))) {
        broken.push({ from: p.rel, target, text: t0 });
      }
    }
  }
  const nodes = [...byRel.values()];
  const fromIndex = new Set([...edges.values()].filter((e) => e.source === 'index.md').map((e) => e.target));
  const incomingNonIndex = new Map();
  for (const e of edges.values()) if (e.source !== 'index.md') incomingNonIndex.set(e.target, (incomingNonIndex.get(e.target) || 0) + 1);
  return {
    nodes: nodes.map(({ rel, kind, title, size, in: i, out, evidence, mtime }) => ({ rel, kind, title, size, in: i, out, evidence, mtime })),
    edges: [...edges.values()],
    orphans: nodes.filter((n) => n.rel !== 'index.md' && n.in === 0).map((n) => n.rel),
    notInIndex: nodes.filter((n) => n.rel !== 'index.md' && !fromIndex.has(n.rel)).map((n) => n.rel),
    onlyFromIndex: nodes.filter((n) => n.rel !== 'index.md' && n.kind !== 'daily' && fromIndex.has(n.rel) && !incomingNonIndex.get(n.rel)).map((n) => n.rel),
    broken: broken.slice(0, 500), brokenCount: broken.length
  };
}
