// 검색: the same hybrid search the hooks and wiki_search use, with the scores and whether each
// passage would be injected into a prompt.

import { api, esc, fmt, pageHash, wikiLinker, pill, KIND_LABEL, dateTime } from '../core.js';
import { renderMarkdown } from '../md.js';

export default {
  title: '검색',
  async mount(el, params) {
    let alive = true;
    el.innerHTML = `
      <div class="page-head"><div><div class="kicker">RETRIEVAL</div><h1>위키 검색</h1><div class="sub">에이전트 훅과 MCP <code>wiki_search</code>가 쓰는 검색 그대로입니다. 질문처럼 써 보면 실제로 무엇이 붙을지 알 수 있습니다.</div></div></div>
      <form class="panel" id="s-form"><div class="row"><input class="search-big" type="search" id="s-q" placeholder="예: 마틴게일 계산 오류 수정한 거 뭐였지" autocomplete="off" style="flex:1"><button class="primary">검색</button></div>
        <div class="faint small mt" id="s-help"></div></form>
      <div id="s-out" class="mt"></div>`;
    const $ = (s) => el.querySelector(s);

    async function run(qs) {
      const out = $('#s-out');
      if (!qs.trim()) { out.innerHTML = ''; return; }
      out.innerHTML = '<div class="loading"><span class="spin"></span> 찾는 중…</div>';
      try {
        const r = await api(`/api/search?q=${encodeURIComponent(qs)}&limit=12`);
        if (!alive) return;
        const inj = r.hits.filter((h) => h.wouldInject).length;
        const timeNote = (r.asked?.length ? ` · 날짜 질문: <b>${esc(r.asked.slice(0, 7).join(', '))}${r.asked.length > 7 ? ' …' : ''}</b> (그날 일일 페이지는 기준과 상관없이 붙음)` : '') + (r.recent ? ' · <b>최근 질문</b>: 관련 구절 중 날짜가 늦은 것을 위로' : '');
        $('#s-help').innerHTML = r.mode === 'hybrid'
          ? `방식: 키워드(BM25) + 유사도(e5) · 주입 기준: <b>키워드 일치 + z ≥ ${r.bars.zKeyword}</b> 또는 <b>z ≥ ${r.bars.zAlone}</b>`
          : '방식: 키워드만 (유사도 서비스가 꺼져 있음) · 주입 기준: 키워드 일치';
        $('#s-help').innerHTML += timeNote;
        out.innerHTML = `<div class="row mb"><span class="muted small">구절 ${fmt(r.hits.length)}개 · 이 질문이면 <b>${fmt(inj)}개</b>가 훅으로 붙습니다 (글자 한도 안에서)</span></div>` +
          (r.hits.map((h, k) => `
          <article class="panel result" data-k="${k}">
            <div class="head"><span class="badge k-${h.kind}">${KIND_LABEL[h.kind] || h.kind}</span>
              <a href="${pageHash(h.rel)}">${esc(h.title)}</a><span class="muted">› ${esc(h.heading)}</span><span class="spacer"></span>
              ${h.forced ? pill('info', '날짜 질문 · 그날 일일 페이지') + ' ' : ''}${h.wouldInject ? pill('good', '주입됨') : pill('off', '안 붙음')}</div>
            <div class="scores"><span>키워드 점수 <b class="num">${h.score ? h.score.toFixed(1) : '–'}</b></span><span>질문 단어 포함 <b class="num">${Math.round((h.coverage || 0) * 100)}%</b></span>
              <span>유사도 z <b class="num">${h.z == null ? '–' : h.z.toFixed(2)}</b></span><span>키워드 일치 <b>${h.keywordOk ? '예' : '아니오'}</b></span>${h.date ? `<span>페이지 마지막 수정 <b>${esc(dateTime(h.date).slice(0, 10))}</b></span>` : ''}${h.cdate ? `<span>구절 날짜 <b>${esc(h.cdate)}</b></span>` : ''}<span class="mono faint">${esc(h.rel)}</span></div>
            <div class="body md">${renderMarkdown(h.text, { link: wikiLinker(h.rel) })}</div>
            <button class="ghost small mt" data-more>펼치기</button>
          </article>`).join('') || '<div class="panel empty">찾은 구절이 없습니다</div>');
        out.querySelectorAll('[data-more]').forEach((b) => { b.onclick = () => { const a = b.closest('.result'); a.classList.toggle('open'); b.textContent = a.classList.contains('open') ? '접기' : '펼치기'; }; });
      } catch (e) { out.innerHTML = `<div class="alert bad"><b>검색 실패</b><span>${esc(e.message)}</span></div>`; }
    }
    $('#s-form').onsubmit = (e) => { e.preventDefault(); const v = $('#s-q').value; history.replaceState(null, '', `#/search?q=${encodeURIComponent(v)}`); run(v); };
    const q0 = params.get('q') || '';
    $('#s-q').value = q0;
    $('#s-q').focus();
    if (q0) run(q0);
    return { update: (p) => { const v = p.get('q') || ''; $('#s-q').value = v; run(v); }, unmount: () => { alive = false; } };
  }
};
