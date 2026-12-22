// Shared helpers for the views: API calls, time formats, toasts, modals, wiki link resolution.

import { esc } from './md.js';
export { esc };

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const fmt = (n) => (n == null || Number.isNaN(n) ? '–' : Number(n).toLocaleString('ko-KR'));
export const app = { host: '', status: null };

export class ApiError extends Error {
  constructor(status, data) { super(data?.error || `요청 실패 (${status})`); this.status = status; this.data = data || {}; }
}
export async function api(path, { method = 'GET', body } = {}) {
  const opt = { method, headers: {} };
  if (method !== 'GET') {
    opt.headers['Content-Type'] = 'application/json';
    opt.headers['X-Wiki-Dashboard'] = '1';
    opt.body = JSON.stringify(body || {});
  }
  let r;
  try { r = await fetch(path, opt); } catch { throw new ApiError(0, { error: '대시보드 서버에 연결할 수 없습니다' }); }
  let data = null;
  try { data = await r.json(); } catch { /* not json */ }
  if (!r.ok) throw new ApiError(r.status, data);
  return data;
}
export const q = (obj) => new URLSearchParams(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();

// ---------- time ----------
const p2 = (n) => String(n).padStart(2, '0');
export function dateTime(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '–';
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
export function shortTime(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '–';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  return `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
export function ago(iso) {
  const t = new Date(iso).getTime();
  if (!iso || Number.isNaN(t)) return '–';
  const s = Math.round((Date.now() - t) / 1000);
  const future = s < 0, a = Math.abs(s);
  const txt = a < 45 ? '방금' : a < 3600 ? `${Math.round(a / 60)}분` : a < 86400 ? `${Math.round(a / 3600)}시간` : a < 86400 * 30 ? `${Math.round(a / 86400)}일` : dateTime(iso).slice(0, 10);
  if (txt === '방금') return future ? '곧' : '방금';
  if (/^\d{4}/.test(txt)) return txt;
  return future ? `${txt} 뒤` : `${txt} 전`;
}
export const timeTag = (iso) => `<span title="${esc(dateTime(iso))}">${esc(ago(iso))}</span>`;

// ---------- toasts & modals ----------
export function toast(msg, kind = 'info', ms = 4500) {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.remove(), ms);
}

/** body: HTML string or Node. buttons: [{label, kind:'primary'|'danger'|'ghost', onClick(close) -> false keeps it open}] */
export function modal({ title, body, buttons = [{ label: '닫기', kind: 'ghost' }], wide = false, onClose } = {}) {
  const root = document.getElementById('modal-root');
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true"><div class="modal-head"><h3></h3><button class="ghost small" data-x aria-label="닫기">✕</button></div><div class="modal-body"></div><div class="modal-foot"></div></div>`;
  back.querySelector('h3').textContent = title;
  const b = back.querySelector('.modal-body');
  if (typeof body === 'string') b.innerHTML = body; else if (body) b.appendChild(body);
  const before = document.activeElement;
  const close = () => {
    back.remove(); document.removeEventListener('keydown', key); onClose?.();
    if (before && before.isConnected && typeof before.focus === 'function') before.focus();
  };
  // Esc closes only the top modal (a confirm opened over the history window, for example)
  const key = (e) => { if (e.key === 'Escape' && root.lastElementChild === back) { e.stopImmediatePropagation(); close(); } };
  document.addEventListener('keydown', key);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  back.querySelector('[data-x]').onclick = close;
  const foot = back.querySelector('.modal-foot');
  for (const btn of buttons) {
    const el = document.createElement('button');
    el.className = btn.kind || 'ghost';
    el.textContent = btn.label;
    el.onclick = async () => {
      if (!btn.onClick) return close();
      el.disabled = true;
      try { if ((await btn.onClick(close)) !== false) close(); } finally { el.disabled = false; }
    };
    foot.appendChild(el);
  }
  root.appendChild(back);
  (back.querySelector('.modal-foot button.primary') || back.querySelector('[data-x]')).focus();
  return { close, el: back, body: b };
}
export function confirmBox(title, html, okLabel = '확인', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    modal({
      title, body: html,
      buttons: [{ label: '취소', kind: 'ghost', onClick: () => { done = true; resolve(false); } }, { label: okLabel, kind: danger ? 'danger' : 'primary', onClick: () => { done = true; resolve(true); } }],
      onClose: () => { if (!done) resolve(false); }
    });
  });
}

// ---------- routing & links ----------
export function go(hash) { if (location.hash !== hash) location.hash = hash; }
export const pageHash = (rel) => `#/wiki?${q({ p: rel })}`;
export const editHash = (hubPath) => `#/edit?${q({ f: hubPath })}`;

/** Link resolver for markdown shown from the wiki page `fromRel` (wiki-relative path). */
export function wikiLinker(fromRel = 'index.md') {
  const dir = fromRel.includes('/') ? fromRel.slice(0, fromRel.lastIndexOf('/')) : '';
  return (href) => {
    if (/^(https?:|mailto:)/i.test(href)) return { href, external: true };
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return null;   // javascript:, file:, ...
    if (href.startsWith('#')) return null;
    let target = href.split('#')[0];
    try { target = decodeURIComponent(target); } catch { /* keep */ }
    const parts = (dir ? dir.split('/') : []);
    for (const s of target.split('/')) {
      if (!s || s === '.') continue;
      if (s === '..') { if (!parts.length) return null; parts.pop(); } else parts.push(s);
    }
    const rel = parts.join('/');
    if (!rel.endsWith('.md')) return null;
    return { href: pageHash(rel), cls: rel.startsWith('raw/') ? 'raw' : '', data: rel };
  };
}

export const GROUP_COLOR = { 'Claude Code': 'var(--s1)', 'Orca 봇': 'var(--s2)', Codex: 'var(--s3)', Cursor: 'var(--s4)', Antigravity: 'var(--s5)', 'VS Code Copilot': 'var(--s6)', '기타': 'var(--s7)' };
export const KIND_LABEL = { tasks: '작업 문서', projects: '옛 프로젝트', topics: '주제', daily: '일일', meta: '목차·규칙', other: '기타' };

export function pill(kind, text) {
  const ic = { good: '●', warn: '▲', bad: '■', info: '◆', off: '○' }[kind] || '●';
  return `<span class="pill ${kind}"><span class="ic" aria-hidden="true">${ic}</span>${esc(text)}</span>`;
}
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
/** Runs fn at most once per ms, at the end of the window (changes that keep coming still get shown). */
export const throttle = (fn, ms) => { let t = null; return (...a) => { if (t) return; t = setTimeout(() => { t = null; fn(...a); }, ms); }; };
