// SVG charts for the statistics view: thin marks, hairline grid, one y axis, hover tooltips,
// colors from CSS variables (--s1..--s7 categorical, --q0..--q6 sequential).

import { esc } from './md.js';

const NS = 'http://www.w3.org/2000/svg';
const tip = () => document.getElementById('tooltip');
export function showTip(ev, html) {
  const t = tip();
  t.innerHTML = html;
  t.hidden = false;
  const pad = 14, w = t.offsetWidth, h = t.offsetHeight;
  let x = ev.clientX + pad, y = ev.clientY + pad;
  if (x + w > innerWidth - 8) x = ev.clientX - w - pad;
  if (y + h > innerHeight - 8) y = ev.clientY - h - pad;
  t.style.left = `${Math.max(8, x)}px`;
  t.style.top = `${Math.max(8, y)}px`;
}
export const hideTip = () => { tip().hidden = true; };
const fmt = (n) => Number(n).toLocaleString('ko-KR');

function svg(w, h) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', `0 0 ${w} ${h}`);
  s.setAttribute('role', 'img');
  return s;
}
function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
/** Bar path with 4px rounded data end, square at the baseline. */
function barPath(x, y, w, h, horizontal) {
  const r = Math.min(4, horizontal ? h / 2 : w / 2, horizontal ? w : h);
  if (horizontal) return `M${x},${y} h${w - r} a${r},${r} 0 0 1 ${r},${r} v${h - 2 * r} a${r},${r} 0 0 1 ${-r},${r} h${-(w - r)} z`;
  return `M${x},${y + h} v${-(h - r)} a${r},${r} 0 0 1 ${r},${-r} h${w - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${h - r} z`;
}

/** Horizontal bars, one row each: [{label, value, color, title?}]. Values are labeled at the bar end. */
export function hbars(container, rows, { width = 560, rowH = 26, labelW = 150, onClick } = {}) {
  container.innerHTML = '';
  if (!rows.length) { container.innerHTML = '<div class="empty">데이터가 없습니다</div>'; return; }
  const max = niceMax(Math.max(...rows.map((r) => r.value)));
  const h = rows.length * rowH + 6;
  const plotW = width - labelW - 56;
  const s = svg(width, h);
  el('line', { x1: labelW, x2: labelW, y1: 0, y2: h, class: 'baseline' }, s);
  rows.forEach((r, i) => {
    const y = i * rowH + 4;
    const bw = Math.max(r.value ? 2 : 0, (r.value / max) * plotW);
    const g = el('g', { class: 'col' }, s);
    el('rect', { x: 0, y: y - 2, width, height: rowH, class: 'hl' }, g);
    const t = el('text', { x: labelW - 8, y: y + rowH / 2, 'text-anchor': 'end', 'dominant-baseline': 'middle' }, g);
    t.textContent = r.label.length > 22 ? r.label.slice(0, 21) + '…' : r.label;
    if (bw > 0) el('path', { d: barPath(labelW + 1, y + 4, bw, rowH - 12, true), fill: r.color || 'var(--s1)' }, g);
    const v = el('text', { x: labelW + bw + 6, y: y + rowH / 2, 'dominant-baseline': 'middle', class: 'val' }, g);
    v.textContent = fmt(r.value);
    const hit = el('rect', { x: 0, y: y - 2, width, height: rowH, fill: 'transparent' }, g);
    hit.addEventListener('mousemove', (ev) => showTip(ev, `<div class="tt-title">${esc(r.title || r.label)}</div><div class="tt-row"><span><i style="background:${r.color || 'var(--s1)'}"></i>${esc(r.unit || '대화')}</span><b>${fmt(r.value)}</b></div>`));
    hit.addEventListener('mouseleave', hideTip);
    if (onClick) { hit.style.cursor = 'pointer'; hit.addEventListener('click', () => onClick(r)); }
  });
  container.appendChild(s);
}

/** Stacked columns over a category axis: rows [{key, label, [series]: n}], series [{id, label, color}]. */
export function stackedColumns(container, rows, series, { width = 1000, height = 240, tickEvery = null, tipTitle = (r) => r.label, unit = '대화' } = {}) {
  container.innerHTML = '';
  if (!rows.length) { container.innerHTML = '<div class="empty">데이터가 없습니다</div>'; return; }
  const left = 34, right = 8, top = 10, bottom = 24;
  const plotW = width - left - right, plotH = height - top - bottom;
  const totals = rows.map((r) => series.reduce((s, x) => s + (r[x.id] || 0), 0));
  const max = niceMax(Math.max(1, ...totals));
  const s = svg(width, height);
  for (let k = 0; k <= 4; k++) {
    const y = top + plotH - (k / 4) * plotH;
    el('line', { x1: left, x2: width - right, y1: y, y2: y, class: k ? 'gridline' : 'baseline' }, s);
    const t = el('text', { x: left - 6, y, 'text-anchor': 'end', 'dominant-baseline': 'middle', class: 'tick' }, s);
    t.textContent = fmt(Math.round((max * k) / 4 * 10) / 10);
  }
  const step = plotW / rows.length;
  const bw = Math.max(1, Math.min(28, step - 2));   // 2px gap between columns
  const every = tickEvery || Math.max(1, Math.ceil(rows.length / 12));
  rows.forEach((r, i) => {
    const x = left + i * step + (step - bw) / 2;
    const g = el('g', { class: 'col' }, s);
    el('rect', { x: left + i * step, y: top, width: step, height: plotH, class: 'hl' }, g);
    let y = top + plotH;
    const parts = series.filter((sr) => r[sr.id] > 0);
    parts.forEach((sr, k) => {
      const hgt = (r[sr.id] / max) * plotH;
      const gap = k < parts.length - 1 && hgt > 3 ? 2 : 0;   // 2px surface gap between stacked segments
      const isTop = k === parts.length - 1;
      if (isTop) el('path', { d: barPath(x, y - hgt, bw, Math.max(hgt, 0.5), false), fill: sr.color }, g);
      else el('rect', { x, y: y - hgt + gap, width: bw, height: Math.max(0.5, hgt - gap), fill: sr.color }, g);
      y -= hgt;
    });
    if (i % every === 0) {
      const t = el('text', { x: left + i * step + step / 2, y: height - 6, 'text-anchor': 'middle', class: 'tick' }, s);
      t.textContent = r.label;
    }
    const hit = el('rect', { x: left + i * step, y: top, width: step, height: plotH, fill: 'transparent' }, g);
    hit.addEventListener('mousemove', (ev) => {
      const rowsHtml = series.filter((x) => r[x.id]).map((x) => `<div class="tt-row"><span><i style="background:${x.color}"></i>${esc(x.label)}</span><b>${fmt(r[x.id])}</b></div>`).join('');
      showTip(ev, `<div class="tt-title">${esc(tipTitle(r))} · ${unit} ${fmt(totals[i])}</div>${rowsHtml || '<div class="faint">없음</div>'}`);
    });
    hit.addEventListener('mouseleave', hideTip);
  });
  container.appendChild(s);
}

/** Activity calendar: cells [{day:'YYYY-MM-DD', count}] starting on a Sunday; weeks as columns. */
export function calendar(container, cells, { onClick } = {}) {
  container.innerHTML = '';
  const size = 13, gap = 3, left = 24, top = 18;
  const weeks = Math.ceil(cells.length / 7);
  const width = left + weeks * (size + gap) + 4, height = top + 7 * (size + gap) + 2;
  const s = svg(width, height);
  const max = Math.max(1, ...cells.map((c) => c.count));
  const level = (n) => (n <= 0 ? 0 : Math.min(6, 1 + Math.floor(((n - 1) / max) * 6)));
  ['일', '월', '화', '수', '목', '금', '토'].forEach((d, k) => { if (k % 2) { const t = el('text', { x: 0, y: top + k * (size + gap) + size - 3, class: 'tick' }, s); t.textContent = d; } });
  let lastMonth = '';
  cells.forEach((c, i) => {
    const w = Math.floor(i / 7), d = i % 7;
    const x = left + w * (size + gap), y = top + d * (size + gap);
    const month = c.day.slice(5, 7);
    if (d === 0 && month !== lastMonth) { const t = el('text', { x, y: 11, class: 'tick' }, s); t.textContent = `${Number(month)}월`; lastMonth = month; }
    const r = el('rect', { x, y, width: size, height: size, rx: 3, fill: `var(--q${level(c.count)})` }, s);
    r.addEventListener('mousemove', (ev) => showTip(ev, `<div class="tt-title">${esc(c.day)}</div><div class="tt-row"><span>대화</span><b>${fmt(c.count)}</b></div>`));
    r.addEventListener('mouseleave', hideTip);
    if (onClick) { r.style.cursor = 'pointer'; r.addEventListener('click', () => onClick(c)); }
  });
  container.appendChild(s);
  const lg = document.createElement('div');
  lg.className = 'cal-legend';
  lg.innerHTML = `적음 ${[0, 1, 2, 3, 4, 5, 6].map((k) => `<i style="background:var(--q${k})"></i>`).join('')} 많음 (최대 ${fmt(max)})`;
  container.appendChild(lg);
}

export function legend(container, series) {
  container.innerHTML = series.map((x) => `<span><i style="background:${x.color}"></i>${esc(x.label)}</span>`).join('');
}
