// App shell: hash router, live updates (server-sent events), theme toggle.
// Each view module exports { title, mount(el, params) -> { update?, onChange?, canLeave?, unmount? } }.

import { api, app, $, $$, toast } from './core.js';
import { hideTip } from './charts.js';
import status from './views/status.js';
import structure from './views/structure.js';
import wiki from './views/wiki.js';
import search from './views/search.js';
import stats from './views/stats.js';
import injections from './views/injections.js';
import edit from './views/edit.js';
import settings from './views/settings.js';

const VIEWS = { status, structure, wiki, search, stats, injections, edit, settings };
const main = $('#main');
let current = null;   // { name, inst }
let lastHash = location.hash;
let navSeq = 0;       // a newer navigation wins over a mount that is still loading

function parse() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, query = ''] = h.split('?');
  return { name: VIEWS[name] ? name : 'status', params: new URLSearchParams(query) };
}

async function render() {
  const { name, params } = parse();
  if (current && current.inst?.canLeave && !current.inst.canLeave(name, params)) {
    if (!confirm('저장하지 않은 변경이 있습니다. 버리고 이동할까요?')) { history.replaceState(null, '', lastHash || '#/status'); return; }
  }
  const seq = ++navSeq;
  hideTip();
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === name));
  document.title = `${VIEWS[name].title} · LLM 위키 대시보드`;
  if (current?.name === name && current.inst?.update) {
    await current.inst.update(params);
    if (seq === navSeq) lastHash = location.hash;   // the view may have put the address back (cancelled file switch)
    return;
  }
  try { current?.inst?.unmount?.(); } catch { /* ignore */ }
  current = null;
  lastHash = location.hash;
  // each view draws into its own box: a view that finishes loading after the person moved on
  // draws into a detached box and is unmounted, never over the newer view
  const host = document.createElement('div');
  host.innerHTML = '<div class="loading"><span class="spin"></span> 불러오는 중…</div>';
  main.replaceChildren(host);
  let inst = null;
  try { inst = await VIEWS[name].mount(host, params); } catch (e) { console.error(e); host.innerHTML = '<div class="alert bad"><b>화면을 그리지 못했습니다</b></div>'; }
  if (seq !== navSeq) { try { inst?.unmount?.(); } catch { /* ignore */ } return; }
  current = { name, inst: inst || {} };
  main.focus({ preventScroll: true });
}
window.addEventListener('hashchange', render);
// clickable table rows (tr.click, given tabindex="0" by the views) work from the keyboard too
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof HTMLElement && e.target.matches('tr.click[tabindex]')) { e.preventDefault(); e.target.click(); }
});
window.addEventListener('beforeunload', (e) => { if (current?.inst?.canLeave && !current.inst.canLeave(null, null)) { e.preventDefault(); e.returnValue = ''; } });

// ---------- live updates ----------
function connect() {
  const live = $('#live'), text = $('#live-text');
  const es = new EventSource('/api/events');
  es.addEventListener('hello', () => { live.className = 'live on'; text.textContent = '실시간 갱신 중'; });
  es.addEventListener('change', (e) => {
    let areas = [];
    try { areas = JSON.parse(e.data).areas; } catch { /* none */ }
    try { current?.inst?.onChange?.(areas); } catch (err) { console.error(err); }
  });
  es.onerror = () => { live.className = 'live off'; text.textContent = '연결 끊김 · 다시 시도 중'; };
}

// ---------- theme ----------
function applyThemeLabel() {
  const t = document.documentElement.dataset.theme;
  $('#theme-toggle').textContent = t === 'light' ? '어두운 화면' : '밝은 화면';
}
$('#theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('wiki-dash-theme', next); } catch { /* storage off */ }
  applyThemeLabel();
  window.dispatchEvent(new Event('themechange'));
});
applyThemeLabel();

(async () => {
  try {
    const p = await api('/api/ping');
    app.host = p.host;
    $('#host').textContent = `${p.host} · :${p.port}`;
  } catch (e) { toast(e.message, 'bad', 8000); }
  connect();
  render();
})();
