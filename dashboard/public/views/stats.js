// 통계: conversations of every PC by agent (Orca bots apart), day, hour, folder; and the list.

import { api, esc, fmt, q, pageHash, GROUP_COLOR, pill, toast, confirmBox, debounce, throttle, app } from '../core.js';
import { hbars, stackedColumns, calendar, legend } from '../charts.js';

const WIKI_STATE = { done: ['good', '위키 반영'], partial: ['info', '추가분 대기'], pending: ['warn', '대기'] };

export default {
  title: '통계',
  async mount(el) {
    let days = 30, pc = 'all', groups = null, listQ = '', limit = 100, alive = true, data = null;
    el.innerHTML = `
      <div class="page-head"><div><div class="kicker">ANALYTICS</div><h1>사용 통계</h1><div class="sub">모든 PC의 원본 대화 기준 · Orca 봇(<code>.orca\\bots</code>)이 자동으로 돈 대화는 따로 묶었습니다</div></div></div>
      <section class="panel"><div class="row">
        <div class="seg" id="t-days">${[[7, '7일'], [30, '30일'], [90, '90일'], [0, '전체']].map(([d, l]) => `<button data-d="${d}">${l}</button>`).join('')}</div>
        <select id="t-pc" aria-label="PC"></select>
        <div class="chips" id="t-groups"></div>
      </div></section>
      <div class="grid g4 mt" id="t-tiles"></div>
      <div class="grid g2 mt">
        <section class="panel"><div class="panel-head"><h2>분류별 대화</h2></div><div class="chart" id="c-group"></div></section>
        <section class="panel"><div class="panel-head"><h2>시간대별 시작</h2><span class="faint small">대화를 시작한 시각</span></div><div class="chart" id="c-hour"></div><div class="legend" id="l-hour"></div></section>
      </div>
      <section class="panel mt"><div class="panel-head"><h2>날짜별 대화</h2><span class="faint small">대화를 시작한 날 기준</span></div><div class="chart" id="c-day"></div><div class="legend" id="l-day"></div></section>
      <div class="grid g2 mt">
        <section class="panel"><div class="panel-head"><h2>활동 달력</h2><span class="faint small">최근 26주 · 기간 거르기와 무관</span></div><div class="chart" id="c-cal" style="overflow-x:auto"></div></section>
        <section class="panel"><div class="panel-head"><h2>작업 폴더 상위 15</h2></div><div class="chart" id="c-folder"></div></section>
      </div>
      <section class="panel mt"><div class="panel-head"><h2>대화 목록</h2><input type="search" id="t-q" placeholder="제목·폴더로 거르기" style="width:260px"></div>
        <div class="table-wrap" style="max-height:640px"><table>
          <thead><tr><th>마지막 활동</th><th>분류</th><th>제목</th><th>작업 폴더</th><th class="num">턴</th><th>PC</th><th>위키</th><th></th></tr></thead>
          <tbody id="t-rows"></tbody></table></div>
        <div class="row mt"><span class="faint small" id="t-count"></span><span class="spacer"></span><button class="btn small" id="t-more">더 보기</button></div>
      </section>`;
    const $ = (s) => el.querySelector(s);
    const series = () => (data?.groups || []).filter((g) => !groups || groups.has(g)).map((g) => ({ id: g, label: g, color: GROUP_COLOR[g] }));

    function drawFilters() {
      el.querySelectorAll('#t-days button').forEach((b) => b.classList.toggle('on', Number(b.dataset.d) === days));
      const all = data.groups;
      $('#t-groups').innerHTML = all.map((g) => `<button class="chip${!groups || groups.has(g) ? ' on' : ' off-series'}" data-g="${esc(g)}"><span class="sw" style="background:${GROUP_COLOR[g]}"></span>${esc(g)}</button>`).join('');
      $('#t-groups').querySelectorAll('.chip').forEach((c) => {
        c.onclick = () => {
          const g = c.dataset.g;
          groups = groups || new Set(all);
          if (groups.has(g)) groups.delete(g); else groups.add(g);
          if (groups.size === all.length) groups = null;
          if (groups && !groups.size) groups = null;
          load();
        };
      });
      const sel = $('#t-pc');
      sel.innerHTML = `<option value="all">모든 PC (${data.pcs.length})</option>` + data.pcs.map((p) => `<option value="${esc(p)}"${p === pc ? ' selected' : ''}>${esc(p)}${p === app.host ? ' (이 PC)' : ''}</option>`).join('');
    }

    function drawCharts() {
      const d = data, s = series();
      $('#t-tiles').innerHTML = [
        ['대화', d.totals.conversations, days ? `최근 ${days}일` : '전체 기간'],
        ['턴 (내 메시지 수)', d.totals.turns, d.totals.conversations ? `대화당 평균 ${(d.totals.turns / d.totals.conversations).toFixed(1)}` : ''],
        ['활동한 날', d.totals.activeDays, ''],
        ['작업 폴더', d.totals.folders, '대화를 시작한 폴더 수'],
      ].map(([l, v, n]) => `<div class="tile"><div class="label">${l}</div><div class="value num">${fmt(v)}</div><div class="note">${esc(n)}</div></div>`).join('');
      const w = (id) => Math.max(320, $(id).clientWidth || 600);
      hbars($('#c-group'), s.map((x) => ({ label: x.label, value: d.byGroup[x.id], color: x.color, title: `${x.label} · 턴 ${fmt(d.turnsByGroup[x.id])}` })).filter((r) => r.value), { width: w('#c-group'), labelW: 130 });
      stackedColumns($('#c-hour'), d.hours.map((h, k) => ({ key: k, label: `${k}시`, ...h })), s, { width: w('#c-hour'), height: 220, tickEvery: 3, tipTitle: (r) => `${r.key}시~${r.key + 1}시` });
      legend($('#l-hour'), s);
      stackedColumns($('#c-day'), d.daily.map((r) => ({ ...r, label: r.day.slice(5).replace('-', '/') })), s, { width: w('#c-day'), height: 250, tipTitle: (r) => r.day });
      legend($('#l-day'), s);
      calendar($('#c-cal'), d.calendar);
      hbars($('#c-folder'), d.folders.map((f) => ({ label: f.folder.split(/[\\/]/).filter(Boolean).slice(-2).join('\\'), value: f.count, color: 'var(--s1)', title: f.folder })), { width: w('#c-folder'), labelW: 190 });
    }

    async function drawList() {
      try {
        const r = await api(`/api/conversations?${q({ days: days || '', pc: pc === 'all' ? '' : pc, groups: groups ? [...groups].join(',') : '', q: listQ, limit })}`);
        if (!alive) return;
        $('#t-count').textContent = `${fmt(Math.min(r.items.length, r.total))} / ${fmt(r.total)}개`;
        $('#t-more').hidden = r.items.length >= r.total;
        $('#t-rows').innerHTML = r.items.map((e) => `<tr class="click" tabindex="0" data-raw="${esc(e.path)}">
          <td class="nowrap small">${esc(e.end.slice(5))}</td>
          <td class="nowrap small"><span class="chip" style="padding:0 7px;border:0"><span class="sw" style="background:${GROUP_COLOR[e.group]}"></span>${esc(e.group)}</span></td>
          <td><span class="clip" title="${esc(e.title)}">${esc(e.title)}</span></td>
          <td class="small faint"><span class="clip" style="max-width:260px" title="${esc(e.cwd)}">${esc(e.cwd)}</span></td>
          <td class="num">${fmt(e.turns)}</td><td class="small nowrap">${esc(e.pc)}</td>
          <td class="nowrap">${e.wiki ? pill(...WIKI_STATE[e.wiki]) : '<span class="faint small">–</span>'}</td>
          <td>${e.key ? `<button class="btn small" data-key="${esc(e.key)}" data-title="${esc(e.title)}" title="이 대화를 위키에 처음부터 다시 정리">다시 정리</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">대화가 없습니다</td></tr>';
        $('#t-rows').querySelectorAll('tr[data-raw]').forEach((tr) => { tr.onclick = (ev) => { if (ev.target.closest('button')) return; location.hash = pageHash(tr.dataset.raw); }; });
        $('#t-rows').querySelectorAll('button[data-key]').forEach((b) => {
          b.onclick = async () => {
            const ok = await confirmBox('다시 정리', `<p><b>${esc(b.dataset.title)}</b></p><p class="muted small">이 대화를 위키에 처음부터 다시 반영합니다. 위키 정리 모델(Claude) 사용량이 들고, 끝날 때까지 몇 분 걸립니다. 위키 정리가 진행 중이면 시작하지 않습니다.</p>`, '다시 정리');
            if (!ok) return;
            try { await api('/api/actions/reingest', { method: 'POST', body: { key: b.dataset.key } }); toast('다시 정리를 시작했습니다. 상태 화면에서 진행을 볼 수 있습니다.', 'good'); } catch (e) { toast(e.message, 'bad', 7000); }
          };
        });
      } catch (e) { $('#t-rows').innerHTML = `<tr><td colspan="8"><div class="alert bad">${esc(e.message)}</div></td></tr>`; }
    }

    async function load() {
      try {
        data = await api(`/api/stats?${q({ days: days || '', pc: pc === 'all' ? '' : pc, groups: groups ? [...groups].join(',') : '' })}`);
        if (!alive) return;
        drawFilters();
        drawCharts();
        drawList();
      } catch (e) { $('#t-tiles').innerHTML = `<div class="alert bad"><b>불러오지 못했습니다</b><span>${esc(e.message)}</span></div>`; }
    }
    el.querySelectorAll('#t-days button').forEach((b) => { b.onclick = () => { days = Number(b.dataset.d); load(); }; });
    $('#t-pc').onchange = (e) => { pc = e.target.value; load(); };
    $('#t-q').oninput = debounce((e) => { listQ = e.target.value; limit = 100; drawList(); }, 200);
    $('#t-more').onclick = () => { limit += 200; drawList(); };
    await load();
    const redraw = debounce(() => data && drawCharts(), 200);
    window.addEventListener('resize', redraw);
    window.addEventListener('themechange', redraw);
    const reload = throttle(load, 15000);
    return {
      onChange: (areas) => { if (areas.includes('raw')) reload(); },
      unmount: () => { alive = false; window.removeEventListener('resize', redraw); window.removeEventListener('themechange', redraw); }
    };
  }
};
