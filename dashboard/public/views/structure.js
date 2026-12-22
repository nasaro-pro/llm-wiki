// 구조도: the system flow with live status on each box, and the link graph of wiki pages.

import { api, esc, fmt, ago, pageHash, debounce, KIND_LABEL } from '../core.js';
import { createGraph } from '../graph.js';

// ---------- system diagram ----------
function boxStatus(s) {
  const st = {};
  st.agents = 'good';
  st.live = s.live.running ? 'good' : 'bad';
  st.raw = s.live.running ? 'good' : 'warn';
  st.ingest = s.ingest.running ? 'info' : !s.ingest.enabled ? 'off' : s.ingest.authProblem ? 'bad' : s.ingest.failStreak ? 'warn' : 'good';
  st.wiki = 'good';
  st.index = 'good';
  st.rag = s.rag.running ? 'good' : 'warn';
  st.hooks = 'good';
  st.mcp = 'good';
  st.maint = (s.tasks || []).find((t) => t.name === 'AI-Agents-Maintenance')?.lastResult === 0 ? 'good' : 'warn';
  st.sync = s.sync.lastError ? 'warn' : 'good';
  st.dash = 'good';
  return st;
}
const COLOR = { good: 'var(--good)', warn: 'var(--warn)', bad: 'var(--bad)', info: 'var(--accent)', off: 'var(--text-3)' };
const WORD = { good: '정상', warn: '주의', bad: '멈춤', info: '실행 중', off: '꺼짐' };

function diagram(s, agents) {
  const st = boxStatus(s);
  const c = s.counts, i = s.ingest;
  const pages = c.pages.tasks + c.pages.topics + c.pages.daily + c.pages.projects;
  const B = [
    // id, x, y, w, h, title, script, metric, link
    ['agents', 30, 150, 190, 230, '에이전트', 'Claude · Codex · Cursor …', '', '#/stats'],
    ['live', 280, 150, 180, 92, '실시간 기록기', 'live-archiver.mjs', '5초 안에 수집', '#/status'],
    ['raw', 520, 150, 170, 92, '원본 raw/', 'wiki/raw/<PC>/', `대화 ${fmt(c.conversations)}개`, '#/stats'],
    ['ingest', 750, 150, 190, 92, '위키 정리', `wiki-ingest.mjs · ${i.model}`, `대기 ${fmt(i.pending.ready)} · ${i.intervalMinutes}분마다 ${i.batch}개`, '#/status'],
    ['wiki', 1000, 150, 170, 92, '위키 페이지', 'wiki/wiki/ · index.md', `${fmt(pages)}개`, '#/wiki'],
    ['index', 1000, 330, 170, 92, '검색 색인', 'wiki-rag.mjs · BM25', `구절 ${fmt(c.passages)}개`, '#/search'],
    ['rag', 750, 330, 190, 92, '유사도 서비스', 'rag/service.mjs · e5', s.rag.running ? `127.0.0.1:${s.rag.port}` : '꺼짐 → 키워드만', '#/search'],
    ['hooks', 520, 290, 170, 80, '훅 주입', 'Claude·Codex·Gemini·AG', '조각 · 작업 문서', '#/injections'],
    ['mcp', 520, 392, 170, 80, 'MCP ai-wiki', 'wiki-mcp.mjs', 'wiki_search · wiki_read', '#/search'],
    ['maint', 280, 30, 410, 64, '10분 관리 작업', 'run-maintenance.vbs', '받기 → 스킬 → 훅 → 수집 → 정리 → 홈 → 올리기 → 보장', '#/status'],
    ['sync', 750, 30, 420, 64, 'GitHub 동기화 ⇄ 다른 PC', 'cloud-sync.ps1 · 비공개 데이터 저장소', `받기 ${ago(s.sync.lastPull)} · 올리기 ${ago(s.sync.lastPush)}`, '#/status'],
    ['dash', 280, 470, 180, 64, '대시보드', 'dashboard/server.mjs', '지금 보는 화면', '#/settings'],
  ];
  const box = Object.fromEntries(B.map((b) => [b[0], { x: b[1], y: b[2], w: b[3], h: b[4] }]));
  const mid = (id, side) => { const b = box[id]; return side === 'r' ? [b.x + b.w, b.y + b.h / 2] : side === 'l' ? [b.x, b.y + b.h / 2] : side === 't' ? [b.x + b.w / 2, b.y] : [b.x + b.w / 2, b.y + b.h]; };
  const arrow = (a, b, label, dim = false, via = null) => {
    const pts = [a, ...(via || []), b];
    const d = pts.map((p, k) => `${k ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
    const lx = (a[0] + b[0]) / 2, ly = (a[1] + b[1]) / 2 - 6;
    return `<path class="flow${dim ? ' dim' : ''}" d="${d}" marker-end="url(#arr)"/>${label ? `<text class="flow-label" x="${via ? via[0][0] + 6 : lx}" y="${via ? (via[0][1] + b[1]) / 2 : ly}" text-anchor="${via ? 'start' : 'middle'}">${esc(label)}</text>` : ''}`;
  };
  const agentList = agents.slice(0, 7).map((a, k) => `<text class="m" x="${box.agents.x + 16}" y="${box.agents.y + 62 + k * 22}">${esc(a.label)}</text><text class="m" x="${box.agents.x + box.agents.w - 16}" y="${box.agents.y + 62 + k * 22}" text-anchor="end">${fmt(a.count)}</text>`).join('');
  const boxes = B.map(([id, x, y, w, h, title, script, metric, link]) => `
    <g class="box" data-link="${link}" tabindex="0" role="link" aria-label="${esc(title)}: ${WORD[st[id]]}">
      <rect class="b" x="${x}" y="${y}" width="${w}" height="${h}" rx="10"/>
      <rect x="${x}" y="${y + 10}" width="3" height="${h - 20}" rx="1.5" fill="${COLOR[st[id]]}"/>
      <circle cx="${x + w - 16}" cy="${y + 18}" r="5" fill="${COLOR[st[id]]}"><title>${WORD[st[id]]}</title></circle>
      <text class="t" x="${x + 16}" y="${y + 24}">${esc(title)}</text>
      <text class="s" x="${x + 16}" y="${y + 41}">${esc(script)}</text>
      ${metric ? `<text class="m" x="${x + 16}" y="${y + (h > 70 ? 66 : 57)}">${esc(metric)}</text>` : ''}
      ${id === 'agents' ? agentList : ''}
    </g>`).join('');
  const flows = [
    arrow(mid('agents', 'r').map((v, k) => (k ? box.live.y + 46 : v)), mid('live', 'l'), '대화 저장소'),
    arrow(mid('live', 'r'), mid('raw', 'l'), '마크다운'),
    arrow(mid('raw', 'r'), mid('ingest', 'l'), '새 대화'),
    arrow(mid('ingest', 'r'), mid('wiki', 'l'), 'Sonnet 정리'),
    arrow(mid('wiki', 'b'), mid('index', 't'), '## 단위'),
    arrow(mid('index', 'l'), mid('rag', 'r'), '구절'),
    arrow([box.rag.x, box.rag.y + 30], [box.hooks.x + box.hooks.w, box.hooks.y + 40], ''),
    arrow([box.rag.x, box.rag.y + 62], [box.mcp.x + box.mcp.w, box.mcp.y + 40], ''),
    arrow(mid('hooks', 'l'), [box.agents.x + box.agents.w, box.hooks.y + 40], '참고 자료 주입'),
    arrow(mid('mcp', 'l'), [box.agents.x + box.agents.w, box.mcp.y + 40], '도구로 검색'),
    arrow([box.maint.x + 120, box.maint.y + box.maint.h], [box.live.x + 120, box.live.y], '', true),
    arrow([box.maint.x + box.maint.w - 50, box.maint.y + box.maint.h], [box.raw.x + box.raw.w - 50, box.raw.y], '', true),
    arrow(mid('maint', 'r'), mid('sync', 'l'), '', true),
    arrow([box.sync.x + 95, box.sync.y + box.sync.h], [box.ingest.x + 95, box.ingest.y], '', true),
    arrow([box.dash.x + box.dash.w, box.dash.y + 32], [box.mcp.x + 40, box.mcp.y + box.mcp.h], '읽기·편집', true, [[box.mcp.x + 40, box.dash.y + 32]]),
  ].join('');
  return `<svg viewBox="0 0 1200 560" aria-label="LLM 위키 시스템 구조도">
    <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" fill="var(--accent)"/></marker></defs>
    <text class="group-label" x="30" y="140">SOURCES</text>
    <text class="group-label" x="280" y="140">RAW LAYER</text>
    <text class="group-label" x="750" y="140">WIKI LAYER</text>
    <text class="group-label" x="520" y="284">RETRIEVAL</text>
    <text class="group-label" x="280" y="24">AUTOMATION</text>
    ${flows}${boxes}
  </svg>`;
}

// ---------- view ----------
export default {
  title: '구조도',
  async mount(el, params) {
    let tab = params.get('tab') === 'graph' ? 'graph' : 'system';
    let g = null, alive = true, graphData = null;
    el.innerHTML = `
      <div class="page-head">
        <div><div class="kicker">ARCHITECTURE</div><h1>구조도</h1><div class="sub">상자를 누르면 해당 화면으로, 페이지 점을 누르면 그 페이지로 갑니다</div></div>
        <div class="seg" role="tablist"><button data-tab="system">시스템 구조</button><button data-tab="graph">위키 연결</button></div>
      </div>
      <div id="tab-body"></div>`;
    const body = el.querySelector('#tab-body');
    const setTab = (t) => { if (t !== 'graph') { g?.destroy(); g = null; } tab = t; el.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t)); history.replaceState(null, '', `#/structure?tab=${t}`); draw(); };
    el.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });

    async function drawSystem() {
      const [s, st] = await Promise.all([api('/api/status'), api('/api/stats?days=0')]);
      if (!alive || tab !== 'system') return;
      const agents = st.groups.map((gname) => ({ label: gname, count: st.byGroup[gname] })).filter((a) => a.count);
      body.innerHTML = `<section class="panel diagram">${diagram(s, agents)}</section>
        <div class="grid g3 mt">
          <div class="panel"><h2>원본 층</h2><p class="small muted">실시간 기록기가 에이전트 저장소 12곳을 지켜보다가 바뀌면 5초 안에 대화 하나를 마크다운 파일 하나로 <code>wiki/raw/&lt;PC&gt;/</code>에 씁니다. 비밀값 모양은 가려서 씁니다.</p></div>
          <div class="panel"><h2>위키 층</h2><p class="small muted">10분 관리 작업이 ${s.ingest.intervalMinutes}분마다 한 번, 조용해진 대화를 ${s.ingest.batch}개씩 ${esc(s.ingest.model)}에게 넘겨 <code>AGENTS.md</code> 규칙대로 주제·일일 페이지에 정리합니다. 작업 문서는 그 작업을 하는 AI가 직접 씁니다.</p></div>
          <div class="panel"><h2>검색 층</h2><p class="small muted">위키를 <code>##</code> 단위로 자른 구절을 키워드(BM25)와 유사도(e5)로 찾고, 기준을 넘는 것만 질문에 붙입니다. 기준은 설정에서 바꿀 수 있습니다.</p></div>
        </div>`;
      body.querySelectorAll('.box').forEach((b) => {
        b.onclick = () => { location.hash = b.dataset.link; };
        b.onkeydown = (e) => { if (e.key === 'Enter') location.hash = b.dataset.link; };
      });
    }

    async function drawGraph() {
      graphData = graphData || await api('/api/graph');
      if (!alive || tab !== 'graph') return;
      const d = graphData;
      const title = (rel) => d.nodes.find((n) => n.rel === rel)?.title || rel;
      const list = (rels, empty) => rels.length ? `<div class="list">${rels.slice(0, 60).map((r) => `<a class="small" href="${pageHash(r)}" data-focus="${esc(r)}">${esc(title(r))}</a>`).join('')}${rels.length > 60 ? `<div class="faint small">… ${rels.length - 60}개 더</div>` : ''}</div>` : `<div class="faint small">${empty}</div>`;
      body.innerHTML = `<div class="graph-side">
        <div class="graph-wrap"><canvas aria-label="위키 페이지 연결 그래프"></canvas>
          <div class="graph-tools">
            <input type="search" placeholder="페이지 찾기" id="g-q" style="width:200px">
            <div class="chips" id="g-kinds">${['tasks', 'projects', 'topics', 'daily'].map((k) => `<button class="chip on" data-k="${k}"><span class="sw" style="background:var(${{ tasks: '--s5', projects: '--s1', topics: '--s2', daily: '--s3' }[k]})"></span>${KIND_LABEL[k]} ${d.nodes.filter((n) => n.kind === k).length}</button>`).join('')}</div>
            <label class="switch small"><input type="checkbox" id="g-labels"> 이름 모두</label>
            <label class="switch small"><input type="checkbox" id="g-index"> 목차 링크</label>
            <button class="btn small" id="g-fit">전체 보기</button>
          </div>
        </div>
        <div class="grid" style="align-content:start">
          <div class="panel"><h2>한눈에</h2><dl class="kv mt"><dt>페이지</dt><dd>${fmt(d.nodes.length - 1)}개</dd><dt>페이지 사이 링크</dt><dd>${fmt(d.edges.length)}개 (목차 링크 ${fmt(d.edges.filter((e) => e.source === 'index.md').length)}개 포함)</dd><dt>근거 대화 링크</dt><dd>${fmt(d.nodes.reduce((s, n) => s + n.evidence, 0))}개</dd></dl><p class="faint small mt">점 크기 = 페이지 길이 · 빨간 점선 테두리 = 들어오는 링크 없음</p></div>
          <div class="panel"><h2>고아 페이지 <span class="badge">${d.orphans.length}</span></h2><p class="faint small">어느 페이지(목차 포함)에서도 링크하지 않는 페이지</p>${list(d.orphans, '없습니다')}</div>
          <div class="panel"><h2>목차에 없는 페이지 <span class="badge">${d.notInIndex.length}</span></h2><p class="faint small">index.md가 링크하지 않는 페이지</p>${list(d.notInIndex, '없습니다')}</div>
          <div class="panel"><h2>끊어진 링크 <span class="badge">${d.brokenCount}</span></h2>${d.broken.length ? `<div class="list">${d.broken.slice(0, 40).map((b) => `<div class="small"><a href="${pageHash(b.from)}">${esc(title(b.from))}</a> → <span class="mono faint">${esc(b.target)}</span></div>`).join('')}</div>` : '<div class="faint small">없습니다</div>'}</div>
        </div></div>`;
      g?.destroy();
      g = createGraph(body.querySelector('canvas'), d, { onOpen: (n) => { location.hash = pageHash(n.rel); } });
      const kinds = new Set(['tasks', 'projects', 'topics', 'daily', 'meta', 'other']);
      body.querySelectorAll('#g-kinds .chip').forEach((c) => {
        c.onclick = () => { const k = c.dataset.k; if (kinds.has(k)) kinds.delete(k); else kinds.add(k); c.classList.toggle('on', kinds.has(k)); g.setFilter({ kinds: new Set(kinds) }); };
      });
      body.querySelector('#g-q').oninput = debounce((e) => g.setFilter({ query: e.target.value.trim().toLowerCase() }), 150);
      body.querySelector('#g-labels').onchange = (e) => g.setFilter({ labels: e.target.checked });
      body.querySelector('#g-index').onchange = (e) => g.setFilter({ indexEdges: e.target.checked });
      body.querySelector('#g-fit').onclick = () => g.fit();
      body.querySelectorAll('[data-focus]').forEach((a) => { a.onmouseenter = () => g.focus(a.dataset.focus); });
    }

    function draw() {
      body.innerHTML = '<div class="loading"><span class="spin"></span> 불러오는 중…</div>';
      (tab === 'system' ? drawSystem() : drawGraph()).catch((e) => { body.innerHTML = `<div class="alert bad"><b>불러오지 못했습니다</b><span>${esc(e.message)}</span></div>`; });
    }
    setTab(tab);
    const onTheme = () => { if (tab === 'graph') g?.setFilter({}); };
    window.addEventListener('themechange', onTheme);
    const refresh = debounce(() => { if (tab === 'system') drawSystem().catch(() => {}); }, 1500);
    return {
      update: (p) => { const t = p.get('tab') === 'graph' ? 'graph' : 'system'; if (t !== tab) setTab(t); },
      onChange: (areas) => { if (areas.includes('wiki')) graphData = null; if (tab === 'system' && areas.some((a) => ['state', 'logs'].includes(a))) refresh(); },
      unmount: () => { alive = false; g?.destroy(); window.removeEventListener('themechange', onTheme); }
    };
  }
};
