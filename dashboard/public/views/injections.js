// 주입 기록: what the hooks added to prompts (and why not), per agent, from the hooks' own log.

import { api, esc, fmt, shortTime, timeTag, pageHash, pill, debounce } from '../core.js';

const AGENT_LABEL = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', antigravity: 'Antigravity' };
const SKIP = { short: '짧거나 / 명령', system: '자동 실행·시스템 알림' };

function result(r) {
  if (r.kind === 'session') return r.chars ? pill('info', `프로젝트 요약 ${fmt(r.chars)}자`) : pill('off', '맞는 프로젝트 없음');
  if (r.kind === 'task') return r.how === 'full' ? pill('good', `작업 문서 통째로 ${fmt(r.chars)}자`) : r.how === 'line' ? pill('info', '작업 문서 경로 한 줄') : pill('off', '맞는 작업 문서 없음');
  if (r.skip) return pill('off', `건너뜀 · ${SKIP[r.skip] || r.skip}`);
  const when = r.asked?.length ? ` · 날짜 ${r.asked[0]}${r.asked.length > 1 ? ` 외 ${r.asked.length - 1}` : ''}` : r.recent ? ' · 최근 우선' : '';
  return r.chars ? pill('good', `${r.used}개 구절 · ${fmt(r.chars)}자${when}`) : pill('off', `안 붙임${when}`);
}
function why(c, mode) {
  if (c.forced) return '날짜 질문: 그날 일일 페이지라 기준과 상관없이 붙음';
  if (c.passed) return mode === 'hybrid' ? (c.keywordOk ? '키워드 일치 + 유사도 기준' : '유사도만으로 통과') : '키워드 일치';
  if (mode !== 'hybrid') return '키워드 기준 미달';
  if (c.keywordOk) return '키워드는 맞지만 유사도 z 부족';
  return '키워드·유사도 모두 부족';
}

export default {
  title: '주입 기록',
  async mount(el) {
    let agent = '', skipped = false, alive = true;
    el.innerHTML = `
      <div class="page-head"><div><div class="kicker">INJECTION LOG</div><h1>자동 주입 기록</h1><div class="sub">훅이 질문마다 위키 조각과 작업 문서 중 무엇을 찾아 붙였는지(또는 왜 안 붙였는지) 보여 줍니다. 이 PC 기록만 있습니다.</div></div></div>
      <div class="grid g4" id="i-sum"></div>
      <section class="panel mt"><div class="panel-head"><h2>최근 기록</h2>
        <div class="row"><div class="chips" id="i-agents"></div><label class="switch small"><input type="checkbox" id="i-skip"> 건너뛴 것도 보기</label></div></div>
        <div id="i-note" class="faint small"></div>
        <div class="table-wrap mt" style="max-height:70vh"><table>
          <thead><tr><th>시각</th><th>에이전트</th><th>질문 / 폴더</th><th>결과</th><th>방식</th></tr></thead>
          <tbody id="i-rows"></tbody></table></div>
      </section>`;
    const $ = (s) => el.querySelector(s);

    async function load() {
      try {
        const open = new Set([...el.querySelectorAll('tr[data-detail]:not([hidden])')].map((d) => d.dataset.id));
        const r = await api(`/api/injections?agent=${agent}&limit=400${skipped ? '&skipped=1' : ''}`);
        if (!alive) return;
        $('#i-sum').innerHTML = Object.entries(AGENT_LABEL).map(([a, label]) => {
          const s = r.summary[a] || {}, last = r.lastEvents[a];
          const rate = s.prompts ? Math.round((s.injected / s.prompts) * 100) : null;
          return `<div class="tile"><div class="label">${label}</div><div class="value num">${rate == null ? '–' : `${rate}%`}</div>
            <div class="note">질문 ${fmt(s.prompts || 0)}개 중 ${fmt(s.injected || 0)}개에 주입 · 작업 문서 ${fmt(s.docs || 0)}번</div>
            <div class="note">마지막 훅 호출: ${last ? `${timeTag(last.at)} <span class="mono">${esc(last.event || '')}</span>` : '기록 없음'}</div></div>`;
        }).join('');
        $('#i-agents').innerHTML = [['', '전체'], ...Object.entries(AGENT_LABEL)].map(([a, l]) => `<button class="chip${agent === a ? ' on' : ''}" data-a="${a}">${l}</button>`).join('');
        $('#i-agents').querySelectorAll('.chip').forEach((c) => { c.onclick = () => { agent = c.dataset.a; load(); }; });
        $('#i-note').innerHTML = r.total ? `기록 ${fmt(r.total)}건 · ${r.since ? `${esc(shortTime(r.since))}부터` : ''} · 파일이 2MB를 넘으면 오래된 절반을 지웁니다` : '아직 기록이 없습니다. 이 기능을 넣은 뒤(2026-12-11)부터 질문할 때마다 쌓입니다.';
        $('#i-rows').innerHTML = r.items.map((x, k) => `
          <tr class="click" tabindex="0" data-k="${k}"><td class="nowrap small">${esc(shortTime(x.at))}</td><td class="nowrap small">${esc(AGENT_LABEL[x.agent] || x.agent)}</td>
          <td>${x.kind === 'session' ? `<span class="muted">세션 시작</span> ${x.page ? `→ <a href="${pageHash(x.page)}">${esc(x.page)}</a>` : ''}` : `<span class="clip">${esc(x.prompt || '')}</span>${x.kind === 'task' && x.page ? `<span class="small">→ <a href="${pageHash(x.page)}">${esc(x.page)}</a></span>` : ''}`}<span class="faint small clip">${esc(x.cwd || '')}</span></td>
          <td class="nowrap">${result(x)}</td><td class="small faint nowrap">${x.mode === 'hybrid' ? '키워드+유사도' : x.mode === 'keyword' ? '키워드만' : '–'}</td></tr>
          <tr ${open.has(x.at + x.agent) ? "" : "hidden"} data-detail="${k}" data-id="${esc(x.at + x.agent)}"><td colspan="5">${(x.candidates || []).length ? `<table><thead><tr><th>후보 구절</th><th class="num">키워드 점수</th><th class="num">단어 포함</th><th class="num">z</th><th>판정</th></tr></thead><tbody>${x.candidates.map((c) => `<tr><td><a href="${pageHash(c.rel)}">${esc(c.title)}</a> <span class="muted">› ${esc(c.heading)}</span></td><td class="num">${c.score ? c.score.toFixed(1) : '–'}</td><td class="num">${Math.round((c.coverage || 0) * 100)}%</td><td class="num">${c.z == null ? '–' : c.z.toFixed(2)}</td><td class="small">${c.passed ? pill('good', '통과') : pill('off', '탈락')} <span class="faint">${esc(why(c, x.mode))}</span></td></tr>`).join('')}</tbody></table>` : '<span class="faint small">후보 없음</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">기록이 없습니다</td></tr>';
        $('#i-rows').querySelectorAll('tr[data-k]').forEach((tr) => {
          tr.onclick = (ev) => { if (ev.target.closest('a')) return; const d = $(`tr[data-detail="${tr.dataset.k}"]`); d.hidden = !d.hidden; };
        });
      } catch (e) { $('#i-rows').innerHTML = `<tr><td colspan="5"><div class="alert bad">${esc(e.message)}</div></td></tr>`; }
    }
    $('#i-skip').onchange = (e) => { skipped = e.target.checked; load(); };
    await load();
    const soon = debounce(load, 1500);
    return { onChange: (areas) => { if (areas.includes('inject')) soon(); }, unmount: () => { alive = false; } };
  }
};
