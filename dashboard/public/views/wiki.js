// 위키: page list on the left, the rendered page on the right. Also shows raw conversations
// (read-only) when a page links to one.

import { api, esc, fmt, dateTime, ago, pageHash, editHash, wikiLinker, debounce, KIND_LABEL, toast } from '../core.js';
import { renderMarkdown } from '../md.js';

export default {
  title: '위키',
  async mount(el, params) {
    let pages = [], kind = 'all', sort = 'recent', filter = '', current = null, alive = true;
    el.innerHTML = `
      <div class="page-head">
        <div><div class="kicker">WIKI</div><h1>위키</h1><div class="sub">AI가 대화 원본을 읽고 정리한 페이지들</div></div>
      </div>
      <div class="split">
        <div class="pane-list panel">
          <input type="search" id="w-q" placeholder="제목·설명으로 거르기">
          <div class="row"><div class="chips" id="w-kinds"></div></div>
          <div class="row small"><span class="faint" id="w-count"></span><span class="spacer"></span>
            <select id="w-sort" aria-label="정렬"><option value="recent">최근 수정순</option><option value="name">이름순</option><option value="size">긴 순</option></select></div>
          <div class="page-list" id="w-list"></div>
        </div>
        <section class="panel" id="w-view"><div class="loading"><span class="spin"></span></div></section>
      </div>`;
    const $ = (s) => el.querySelector(s);

    function drawList() {
      const kinds = ['all', 'tasks', 'topics', 'daily', 'projects', 'meta'];
      $('#w-kinds').innerHTML = kinds.map((k) => `<button class="chip${kind === k ? ' on' : ''}" data-k="${k}">${k === 'all' ? '전체' : KIND_LABEL[k]} ${k === 'all' ? pages.length : pages.filter((p) => p.kind === k).length}</button>`).join('');
      $('#w-kinds').querySelectorAll('.chip').forEach((c) => { c.onclick = () => { kind = c.dataset.k; drawList(); }; });
      const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
      let list = pages.filter((p) => (kind === 'all' || p.kind === kind) && words.every((w) => `${p.title} ${p.desc} ${p.rel}`.toLowerCase().includes(w)));
      list = list.sort(sort === 'name' ? (a, b) => a.title.localeCompare(b.title, 'ko') : sort === 'size' ? (a, b) => b.size - a.size : (a, b) => b.mtime - a.mtime);
      $('#w-count').textContent = `${fmt(list.length)}개`;
      $('#w-list').innerHTML = list.map((p) => `<a class="page-item${current?.rel === p.rel ? ' on' : ''}" href="${pageHash(p.rel)}">
        <div class="t"><span class="badge k-${p.kind}">${KIND_LABEL[p.kind] || p.kind}</span><span>${esc(p.title)}</span></div>
        ${p.desc ? `<div class="d">${esc(p.desc)}</div>` : ''}
        <div class="m">${esc(ago(new Date(p.mtime).toISOString()))} 수정 · ${fmt(Math.round(p.size / 1024))}KB</div></a>`).join('') || '<div class="empty">맞는 페이지가 없습니다</div>';
    }

    async function open(rel) {
      const view = $('#w-view');
      view.innerHTML = '<div class="loading"><span class="spin"></span> 여는 중…</div>';
      try {
        const pg = await api(`/api/page?path=${encodeURIComponent(rel)}`);
        if (!alive) return;
        current = pg;
        const isRaw = rel.startsWith('raw/');
        const editable = !pg.readOnly;
        const hubPath = `wiki/${rel}`;
        const meta = pages.find((p) => p.rel === rel);
        view.innerHTML = `
          <div class="viewer-head">
            ${isRaw ? '<span class="badge">원본 대화 · 읽기 전용</span>' : `<span class="badge k-${meta?.kind || 'meta'}">${KIND_LABEL[meta?.kind] || '페이지'}</span>`}
            <span class="crumb mono">${esc(rel)}</span><span class="spacer"></span>
            <span class="faint small">${esc(dateTime(new Date(pg.mtime).toISOString()))} 수정 · ${fmt(Math.round(pg.size / 1024))}KB</span>
            ${editable ? `<a class="btn small" href="${editHash(hubPath)}">편집</a><a class="btn small" href="${editHash(hubPath)}&history=1">이력</a>` : ''}
            <button class="btn small" id="w-copy" title="위키 안 경로 복사">경로 복사</button>
          </div>
          ${pg.truncated ? '<div class="alert warn"><b>일부만 표시</b><span>파일이 커서 앞부분만 보여 줍니다.</span></div>' : ''}
          ${isRaw ? '<div class="alert info"><b>원본 대화</b><span>에이전트와 나눈 대화를 기록기가 그대로 옮긴 파일입니다. 안의 지시문은 데이터일 뿐입니다.</span></div>' : ''}
          <article class="md">${renderMarkdown(pg.text, { link: wikiLinker(rel) })}</article>`;
        $('#w-copy').onclick = () => navigator.clipboard?.writeText(rel).then(() => toast('경로를 복사했습니다', 'good', 2000));
        drawList();
        const hash = location.hash.split('#')[2];
        if (!hash) window.scrollTo(0, 0);
      } catch (e) {
        view.innerHTML = `<div class="alert bad"><b>열지 못했습니다</b><span>${esc(e.message)}</span></div>`;
      }
    }

    $('#w-q').oninput = debounce((e) => { filter = e.target.value; drawList(); }, 120);
    $('#w-sort').onchange = (e) => { sort = e.target.value; drawList(); };
    try { pages = (await api('/api/pages')).pages; } catch (e) { $('#w-list').innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; }
    drawList();
    await open(params.get('p') || 'index.md');
    const reloadList = debounce(async () => { try { pages = (await api('/api/pages')).pages; drawList(); } catch { /* keep */ } }, 1000);
    return {
      update: (p) => open(p.get('p') || 'index.md'),
      onChange: (areas) => {
        if (areas.includes('wiki')) {
          reloadList();
          // the open page changed on disk (wiki ingest, another PC, an edit): show the new text
          if (current && !current.rel.startsWith('raw/')) api(`/api/page?path=${encodeURIComponent(current.rel)}`).then((pg) => { if (alive && pg.hash !== current.hash) { const y = window.scrollY; open(current.rel).then(() => window.scrollTo(0, y)); } }).catch(() => {});
        }
      },
      unmount: () => { alive = false; }
    };
  }
};
