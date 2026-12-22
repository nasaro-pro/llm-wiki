// Force-directed graph of wiki pages on a canvas: drag nodes, drag the background to pan, wheel
// to zoom, hover for details, click to open. Kinds: tasks / projects / topics / daily (categorical slots
// 5 and 1-3, which stay distinguishable all-pairs), index.md as a neutral ring.

import { esc } from './md.js';
import { showTip, hideTip } from './charts.js';

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const KIND_VAR = { tasks: '--s5', projects: '--s1', topics: '--s2', daily: '--s3' };
export const KIND_LABEL = { tasks: '작업 문서', projects: '옛 프로젝트', topics: '주제', daily: '일일', meta: '목차', other: '기타' };

export function createGraph(canvas, data, { onOpen } = {}) {
  const ctx = canvas.getContext('2d');
  const nodes = data.nodes.map((n, i) => ({ ...n, i, x: 0, y: 0, vx: 0, vy: 0, r: n.rel === 'index.md' ? 9 : Math.max(3, Math.min(11, 2.5 + Math.sqrt(n.size) / 22)) }));
  const byRel = new Map(nodes.map((n) => [n.rel, n]));
  const edges = data.edges.map((e) => ({ s: byRel.get(e.source), t: byRel.get(e.target), fromIndex: e.source === 'index.md' })).filter((e) => e.s && e.t);
  const adj = new Map(nodes.map((n) => [n, new Set()]));
  for (const e of edges) { adj.get(e.s).add(e.t); adj.get(e.t).add(e.s); }
  // start: kinds on separate arcs, so the layout settles quickly
  const kinds = ['tasks', 'projects', 'topics', 'daily', 'meta', 'other'];
  nodes.forEach((n, k) => {
    const a = (kinds.indexOf(n.kind) / kinds.length) * Math.PI * 2 + (k % 17) * 0.09;
    const rr = n.rel === 'index.md' ? 0 : 220 + (k % 7) * 25;
    n.x = Math.cos(a) * rr; n.y = Math.sin(a) * rr;
  });
  let view = { x: 0, y: 0, k: 1 };
  let hover = null, dragNode = null, panning = null, moved = false;
  let filter = { kinds: new Set(['tasks', 'projects', 'topics', 'daily', 'meta', 'other']), query: '', labels: false, indexEdges: false };
  const visible = (n) => filter.kinds.has(n.kind) || n.rel === 'index.md' && filter.kinds.has('meta');
  const match = (n) => !filter.query || `${n.title} ${n.rel}`.toLowerCase().includes(filter.query);

  // ---- simulation ----
  let alpha = 1;
  function tick() {
    const vis = nodes.filter(visible);
    const rep = 2600;
    for (let a = 0; a < vis.length; a++) {
      const n = vis[a];
      for (let b = a + 1; b < vis.length; b++) {
        const m = vis[b];
        let dx = n.x - m.x, dy = n.y - m.y, d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
        if (d2 > 250000) continue;
        const f = (rep * alpha) / d2;
        const d = Math.sqrt(d2);
        n.vx += (dx / d) * f; n.vy += (dy / d) * f; m.vx -= (dx / d) * f; m.vy -= (dy / d) * f;
      }
    }
    for (const e of edges) {
      if (!visible(e.s) || !visible(e.t)) continue;
      const want = e.fromIndex ? 260 : 70;
      const strength = e.fromIndex ? 0.004 : 0.03;
      const dx = e.t.x - e.s.x, dy = e.t.y - e.s.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - want) * strength * alpha;
      e.s.vx += (dx / d) * f; e.s.vy += (dy / d) * f; e.t.vx -= (dx / d) * f; e.t.vy -= (dy / d) * f;
    }
    for (const n of vis) {
      n.vx -= n.x * 0.004 * alpha; n.vy -= n.y * 0.004 * alpha;   // gentle pull to the center
      if (n === dragNode) { n.vx = n.vy = 0; continue; }
      if (n.rel === 'index.md') { n.x *= 0.9; n.y *= 0.9; n.vx = n.vy = 0; continue; }
      n.vx *= 0.6; n.vy *= 0.6;
      n.x += Math.max(-30, Math.min(30, n.vx)); n.y += Math.max(-30, Math.min(30, n.vy));
    }
    alpha = Math.max(0.02, alpha * 0.985);
  }
  for (let k = 0; k < 220; k++) tick();

  // ---- drawing ----
  let dpr = 1, W = 0, H = 0;
  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
  }
  function fit() {
    const vis = nodes.filter(visible);
    if (!vis.length) return;
    const xs = vis.map((n) => n.x), ys = vis.map((n) => n.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const k = Math.min((W - 80) / Math.max(1, maxX - minX), (H - 110) / Math.max(1, maxY - minY), 2.2);
    view = { k, x: W / 2 - ((minX + maxX) / 2) * k, y: H / 2 + 20 - ((minY + maxY) / 2) * k };
  }
  const toScreen = (n) => [n.x * view.k + view.x, n.y * view.k + view.y];
  function draw() {
    const c = { line: css('--line-2'), text: css('--text'), text2: css('--text-2'), bg: css('--panel'), accent: css('--accent'), hl: css('--accent') };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const near = hover ? adj.get(hover) : null;
    const q = filter.query;
    // edges
    ctx.lineWidth = 1;
    for (const e of edges) {
      if (!visible(e.s) || !visible(e.t)) continue;
      if (e.fromIndex && !filter.indexEdges && !(hover && (e.s === hover || e.t === hover))) continue;
      const on = hover && (e.s === hover || e.t === hover);
      ctx.strokeStyle = on ? c.hl : c.line;
      ctx.globalAlpha = hover ? (on ? 0.95 : 0.12) : q ? 0.15 : 0.55;
      const [x1, y1] = toScreen(e.s), [x2, y2] = toScreen(e.t);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // nodes
    for (const n of nodes) {
      if (!visible(n)) continue;
      const [x, y] = toScreen(n);
      const dim = (hover && n !== hover && !near.has(n)) || (q && !match(n));
      ctx.globalAlpha = dim ? 0.18 : 1;
      const r = n.r * Math.max(0.7, Math.min(1.6, view.k));
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      if (n.rel === 'index.md') { ctx.fillStyle = c.bg; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = c.text; ctx.stroke(); }
      else {
        ctx.fillStyle = css(KIND_VAR[n.kind] || '--s7'); ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = c.bg; ctx.stroke();   // 2px-ish surface ring on overlaps
        if (n.in === 0) { ctx.setLineDash([2, 2]); ctx.strokeStyle = css('--bad'); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, r + 3, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
      }
      if (n === hover) { ctx.lineWidth = 2; ctx.strokeStyle = c.accent; ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.stroke(); }
    }
    // labels: hovered, its neighbours, search matches, big pages, or all when asked / zoomed in
    ctx.font = '12px system-ui, "Segoe UI", "Malgun Gothic", sans-serif';
    ctx.textBaseline = 'middle';
    for (const n of nodes) {
      if (!visible(n)) continue;
      const show = n === hover || (near && near.has(n)) || (q && match(n)) || filter.labels || view.k > 1.7 || n.rel === 'index.md' || (!hover && !q && n.in >= 12);
      if (!show) continue;
      if ((hover && n !== hover && !near.has(n)) || (q && !match(n))) continue;
      const [x, y] = toScreen(n);
      const label = n.title.length > 26 ? n.title.slice(0, 25) + '…' : n.title;
      ctx.globalAlpha = 1;
      ctx.lineWidth = 3; ctx.strokeStyle = c.bg; ctx.strokeText(label, x + n.r + 5, y);
      ctx.fillStyle = n === hover ? c.text : c.text2; ctx.fillText(label, x + n.r + 5, y);
    }
    ctx.globalAlpha = 1;
  }

  let raf = 0, running = 0;
  function loop() {
    if (running > 0) { tick(); running--; }
    draw();
    raf = running > 0 ? requestAnimationFrame(loop) : 0;
  }
  const kick = (n = 60) => { running = Math.max(running, n); if (!raf) raf = requestAnimationFrame(loop); };
  const redraw = () => { if (!raf) raf = requestAnimationFrame(loop); };

  // ---- interaction ----
  const at = (ev) => {
    const b = canvas.getBoundingClientRect();
    const mx = ev.clientX - b.left, my = ev.clientY - b.top;
    let best = null, bd = Infinity;
    for (const n of nodes) {
      if (!visible(n)) continue;
      const [x, y] = toScreen(n);
      const d = (x - mx) ** 2 + (y - my) ** 2;
      const r = n.r * Math.max(0.7, Math.min(1.6, view.k)) + 5;
      if (d < r * r && d < bd) { best = n; bd = d; }
    }
    return { node: best, mx, my };
  };
  canvas.addEventListener('mousedown', (ev) => {
    const { node, mx, my } = at(ev);
    moved = false;
    if (node) { dragNode = node; alpha = Math.max(alpha, 0.3); }
    else panning = { mx, my, x: view.x, y: view.y };
    canvas.classList.add('drag');
  });
  const onMove = (ev) => {
    if (!canvas.isConnected) return;
    const b = canvas.getBoundingClientRect();
    const mx = ev.clientX - b.left, my = ev.clientY - b.top;
    if (dragNode) { moved = true; dragNode.x = (mx - view.x) / view.k; dragNode.y = (my - view.y) / view.k; kick(20); return; }
    if (panning) { moved = true; view.x = panning.x + mx - panning.mx; view.y = panning.y + my - panning.my; redraw(); return; }
    if (ev.target !== canvas) return;
    const { node } = at(ev);
    if (node !== hover) { hover = node; redraw(); }
    if (node) showTip(ev, `<div class="tt-title">${esc(node.title)}</div><div class="faint small">${esc(node.rel)}</div><div class="tt-row"><span>종류</span><b>${KIND_LABEL[node.kind] || node.kind}</b></div><div class="tt-row"><span>들어오는 링크</span><b>${node.in}</b></div><div class="tt-row"><span>나가는 링크</span><b>${node.out}</b></div><div class="tt-row"><span>근거 대화 링크</span><b>${node.evidence}</b></div><div class="faint small" style="margin-top:4px">누르면 페이지를 엽니다</div>`);
    else hideTip();
  };
  const onUp = (ev) => {
    if (!canvas.isConnected) return;
    canvas.classList.remove('drag');
    if (dragNode && !moved && onOpen) onOpen(dragNode);
    dragNode = null; panning = null;
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  canvas.addEventListener('mouseleave', () => { if (!dragNode && !panning) { hover = null; hideTip(); redraw(); } });
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const b = canvas.getBoundingClientRect();
    const mx = ev.clientX - b.left, my = ev.clientY - b.top;
    const k2 = Math.max(0.15, Math.min(6, view.k * (ev.deltaY < 0 ? 1.15 : 1 / 1.15)));
    view.x = mx - ((mx - view.x) / view.k) * k2; view.y = my - ((my - view.y) / view.k) * k2; view.k = k2;
    redraw();
  }, { passive: false });
  const ro = new ResizeObserver(() => { resize(); redraw(); });
  ro.observe(canvas);

  resize(); fit(); kick(80);
  return {
    setFilter(f) { filter = { ...filter, ...f }; if ('kinds' in f) { alpha = 0.5; kick(90); } redraw(); },
    fit() { fit(); redraw(); },
    focus(rel) { const n = byRel.get(rel); if (!n) return; view.k = Math.max(view.k, 1.6); view.x = W / 2 - n.x * view.k; view.y = H / 2 - n.y * view.k; hover = n; redraw(); },
    destroy() { ro.disconnect(); cancelAnimationFrame(raf); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); hideTip(); }
  };
}
