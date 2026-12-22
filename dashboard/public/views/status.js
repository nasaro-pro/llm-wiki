// 상태: is every part of the wiki pipeline running on this PC, what waits, what failed.

import { api, esc, fmt, ago, timeTag, dateTime, shortTime, pill, toast, pageHash, debounce, app } from '../core.js';

const TASK_LABEL = { 'AI-Agents-Maintenance': '10분 관리 작업', 'AI-Agents-Live': '실시간 기록기 시작', 'AI-Agents-Dashboard': '대시보드 시작' };
const REASON = { ready: ['info', '정리 가능'], active: ['warn', '대화 진행 중'], trivial: ['off', '사소함'] };

function alerts(s) {
  const out = [];
  if (!s.live.running) out.push(['bad', '실시간 기록기 멈춤', '새 대화가 원본에 기록되지 않습니다. 10분 관리 작업이 다시 켜며, 바로 켜려면 <code>wscript "%USERPROFILE%\\.agents\\run-live.vbs"</code>를 실행하세요.']);
  if (s.ingest.authProblem) out.push(['bad', '위키 정리 로그인 만료', 'Orca 설정 → AI Provider Accounts에서 위키 정리에 쓰는 Claude 계정을 다시 로그인하세요. 그 뒤 [지금 정리]를 누르면 바로 확인할 수 있습니다.']);
  else if (s.ingest.failStreak) out.push(['warn', `위키 정리 ${s.ingest.failStreak}번 연속 실패`, esc(s.ingest.lastResult?.text || '')]);
  if (!s.ingest.enabled) out.push(['info', '위키 정리 꺼짐', '설정에서 위키 정리가 꺼져 있어 정기 정리를 건너뜁니다. [지금 정리]는 동작합니다.']);
  if (!s.rag.running && !s.rag.busy) out.push(['warn', '유사도 검색 서비스 꺼짐', '검색과 자동 주입이 키워드 검색만 씁니다. 실시간 기록기가 켜질 때 함께 켜집니다.']);
  if (s.sync.lastError) out.push(['warn', 'GitHub 동기화 실패', `${esc(shortTime(s.sync.lastError.at))} · ${esc(s.sync.lastError.text.slice(0, 260))}`]);
  for (const t of s.tasks || []) if (t.found === false) out.push(['warn', `작업 스케줄러에 ${esc(t.name)} 없음`, t.name === 'AI-Agents-Dashboard' ? '대시보드가 로그온 때 자동으로 켜지지 않습니다. 10분 관리 작업이 곧 등록합니다.' : '<code>setup-this-pc.ps1</code>을 다시 실행하면 등록됩니다.']);
  if (s.ingest.pending.ready > s.ingest.batch * 3 && s.ingest.enabled) {
    const runs = Math.ceil(s.ingest.pending.ready / s.ingest.batch);
    out.push(['info', `정리 대기 ${fmt(s.ingest.pending.ready)}개`, `지금 설정(${s.ingest.intervalMinutes}분마다 ${s.ingest.batch}개)으로 다 정리하려면 약 ${fmt(Math.round((runs * s.ingest.intervalMinutes) / 60))}시간 걸립니다. 설정에서 개수나 간격을 바꿀 수 있습니다.`]);
  }
  return out.map(([k, t, m]) => `<div class="alert ${k}"><b>${esc(t)}</b><span>${m}</span></div>`).join('');
}

function actionLine(a) {
  if (!a) return '';
  if (!a.endedAt) return `<div class="small muted mt"><span class="spin"></span> ${esc(a.label)} 실행 중 · ${timeTag(a.startedAt)} 시작</div>`;
  const quiet = a.ok && !a.output.trim();
  const msg = quiet && a.kind === 'ingest' ? '정리할 대화가 없거나 아직 진행 중인 대화뿐이었습니다' : (a.output.trim().split('\n').slice(-2).join(' ').slice(0, 300) || (a.ok ? '완료' : '실패'));
  return `<div class="small mt">${pill(a.ok ? 'good' : 'bad', a.ok ? '끝남' : '실패')} <span class="muted">${timeTag(a.endedAt)} · ${esc(msg)}</span></div>`;
}

function render(el, s) {
  const i = s.ingest, live = s.live, rag = s.rag, sync = s.sync, c = s.counts;
  const ingestPill = i.running ? pill('info', '정리 중') : !i.enabled ? pill('off', '꺼짐') : i.authProblem ? pill('bad', '로그인 만료') : i.failStreak ? pill('warn', '최근 실패') : pill('good', '정상');
  const act = s.actions || {};
  const pages = c.pages.tasks + c.pages.topics + c.pages.daily + c.pages.projects;
  el.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">SYSTEM STATUS</div><h1>상태</h1><div class="sub">${esc(s.host)}의 위키 파이프라인 · ${esc(dateTime(s.now))} 기준</div></div>
    <div class="actions">
      <button class="primary" data-act="ingest" ${i.running || (act.ingest && !act.ingest.endedAt) ? 'disabled' : ''}>지금 위키 정리</button>
      <button class="btn" data-act="sync" ${act.sync && !act.sync.endedAt ? 'disabled' : ''}>지금 동기화</button>
    </div>
  </div>
  ${alerts(s)}
  <div class="grid g5">
    <a class="tile" href="#/stats"><div class="label">기록된 대화</div><div class="value num">${fmt(c.conversations)}</div><div class="note">PC ${fmt(c.pcs?.length)}대 · 이 PC ${fmt(c.archivedHere)}개</div></a>
    <a class="tile" href="#/wiki"><div class="label">위키 페이지</div><div class="value num">${fmt(pages)}</div><div class="note">작업 문서 ${c.pages.tasks} · 주제 ${c.pages.topics} · 일일 ${c.pages.daily} · 옛 프로젝트 ${c.pages.projects}</div></a>
    <div class="tile"><div class="label">정리 대기</div><div class="value num">${fmt(i.pending.ready)}</div><div class="note">진행 중인 대화 ${fmt(i.pending.active)}개는 끝난 뒤</div></div>
    <a class="tile" href="#/search"><div class="label">검색 구절</div><div class="value num">${fmt(c.passages)}</div><div class="note">${rag.health ? `벡터 ${fmt(rag.health.vectors)}개` : rag.busy ? '유사도 서비스 응답 없음' : '유사도 서비스 꺼짐'}</div></a>
    <a class="tile" href="#/edit"><div class="label">공유 스킬</div><div class="value num">${fmt(c.skills)}</div><div class="note">~/.agents/skills</div></a>
  </div>

  <div class="grid g2 mt">
    <section class="panel">
      <div class="panel-head"><h2>실시간 기록기 <span class="mono">live-archiver.mjs</span></h2>${live.running ? pill('good', '동작 중') : pill('bad', '멈춤')}</div>
      <dl class="kv">
        <dt>프로세스</dt><dd class="mono">${live.pid ? `PID ${live.pid}` : '–'}</dd>
        <dt>마지막 수집</dt><dd>${timeTag(live.lastArchiveAt)} <span class="faint small">(${esc(live.archiveLog[0]?.text || '')})</span></dd>
      </dl>
      <div class="faint small mt">기록기 로그 (시작과 오류만 남깁니다)</div><div class="list">${live.log.slice(0, 4).map((l) => `<div class="logline"><span class="t">${esc(shortTime(l.at))}</span><span class="x small ${/failed/.test(l.text) ? '' : 'muted'}">${esc(l.text)}</span></div>`).join('') || '<div class="faint small">기록 없음</div>'}</div>
    </section>

    <section class="panel">
      <div class="panel-head"><h2>위키 정리 <span class="mono">wiki-ingest.mjs</span></h2>${ingestPill}</div>
      <dl class="kv">
        <dt>방식</dt><dd>${esc(i.model)} · ${i.intervalMinutes}분마다 최대 ${i.batch}개${i.enabled ? '' : ' · <b>꺼짐</b>'}</dd>
        <dt>마지막 실행</dt><dd>${i.lastRun ? `${timeTag(i.lastRun)} · ${i.lastResult ? (i.lastResult.kind === 'done' ? pill('good', '성공') : pill('bad', '실패')) : ''}` : '–'}</dd>
        <dt>${i.running ? '진행' : '다음 예정'}</dt><dd>${i.running ? `${timeTag(i.runningSince)} 시작` : i.nextDue ? (new Date(i.nextDue) <= new Date(Date.now() + 60000) ? '다음 10분 관리 작업 때' : `${esc(shortTime(i.nextDue))} 이후 첫 관리 작업 (${esc(ago(i.nextDue))})`) : '정리할 대화 없음'}</dd>
        <dt>최근 결과</dt><dd class="small muted">${esc(i.lastResult?.text.slice(0, 220) || '–')}</dd>
      </dl>
      ${actionLine(act.ingest)}${actionLine(act.reingest)}
    </section>

    <section class="panel">
      <div class="panel-head"><h2>검색 서비스 <span class="mono">rag/service.mjs · e5-small</span></h2>${rag.running ? pill('good', '동작 중') : rag.busy ? pill('warn', '응답 없음 (바쁨)') : pill('warn', '꺼짐 (키워드만)')}</div>
      <dl class="kv">
        <dt>주소</dt><dd class="mono">${rag.port ? `127.0.0.1:${rag.port}` : '–'}</dd>
        <dt>구절 · 벡터</dt><dd>${rag.health ? `${fmt(rag.health.passages)} · ${fmt(rag.health.vectors)}` : '–'}</dd>
        <dt>시작</dt><dd>${rag.started ? timeTag(rag.started) : '–'}</dd>
        <dt>색인 갱신</dt><dd>${rag.indexBuiltAt ? timeTag(rag.indexBuiltAt) : '–'}</dd>
      </dl>
    </section>

    <section class="panel">
      <div class="panel-head"><h2>GitHub 동기화 <span class="mono">cloud-sync.ps1</span></h2>${sync.lastError ? pill('warn', '최근 실패') : sync.repo ? pill('good', '정상') : pill('off', '저장소 없음')}</div>
      <dl class="kv">
        <dt>저장소</dt><dd class="mono small">${esc(sync.remote || '–')}</dd>
        <dt>마지막 받기 · 올리기</dt><dd>${sync.lastPull ? timeTag(sync.lastPull) : '–'} · ${sync.lastPush ? timeTag(sync.lastPush) : '–'}</dd>
        <dt>올리지 않은 커밋</dt><dd>${fmt(sync.ahead)}개 · 커밋 안 된 파일 ${fmt(sync.dirty)}개</dd>
        <dt>마지막 커밋</dt><dd class="small">${sync.lastCommit ? `<span class="mono">${esc(sync.lastCommit.hash)}</span> ${esc(sync.lastCommit.subject)} · ${timeTag(sync.lastCommit.at)}` : '–'}</dd>
      </dl>
      ${actionLine(act.sync)}
    </section>
  </div>

  <section class="panel mt">
    <div class="panel-head"><h2>작업 스케줄러</h2><span class="faint small">1분마다 확인</span></div>
    <div class="table-wrap"><table>
      <thead><tr><th>작업</th><th>하는 일</th><th>상태</th><th>마지막 실행</th><th>결과</th><th>다음 실행</th></tr></thead>
      <tbody>${(s.tasks || []).map((t) => `<tr><td class="mono small">${esc(t.name)}</td><td>${esc(TASK_LABEL[t.name] || '')}</td><td>${t.found === false ? pill('warn', '없음') : t.found == null ? pill('off', '확인 못 함') : pill(t.state === 'Running' ? 'info' : t.state === 'Disabled' ? 'off' : 'good', { Ready: '대기', Running: '실행 중', Disabled: '꺼짐' }[t.state] || t.state)}</td><td>${t.lastRun ? timeTag(t.lastRun) : '–'}</td><td class="mono small">${t.lastResult == null ? '–' : t.lastResult === 0 ? '0 (성공)' : esc(String(t.lastResult))}</td><td>${t.nextRun ? esc(shortTime(t.nextRun)) : t.found ? '로그온 때' : '–'}</td></tr>`).join('')}</tbody>
    </table></div>
  </section>

  <div class="grid g2 mt">
    <section class="panel">
      <div class="panel-head"><h2>정리 대기 목록</h2><span class="faint small">오래된 것부터 · 위 ${fmt(i.queue.length)}개</span></div>
      <div class="table-wrap" style="max-height:420px"><table>
        <thead><tr><th>대화</th><th>에이전트</th><th>마지막 활동</th><th>상태</th></tr></thead>
        <tbody>${i.queue.map((e) => `<tr class="click" tabindex="0" data-raw="${esc(`raw/${s.host}/${e.file}`)}"><td><span class="clip" title="${esc(e.title)}">${esc(e.title)}</span><span class="faint small">${esc(e.cwd || '')}</span></td><td class="nowrap small">${esc(e.agent)}</td><td class="nowrap small">${timeTag(e.end)}</td><td class="nowrap">${pill(...REASON[e.reason])}${e.partial ? ' <span class="badge">이어서</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">대기 중인 대화가 없습니다</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>최근 위키 변경</h2><a class="small" href="${pageHash('log.md')}">log.md 전체</a></div>
      <div class="list">${s.wikiLog.map((l) => `<div class="logline"><span class="t">${esc(l.at.slice(5))}</span><span class="x small">${esc(l.text.length > 240 ? l.text.slice(0, 239) + '…' : l.text)}</span></div>`).join('')}</div>
      <div class="panel-head mt"><h2 style="font-size:14px">위키 정리 로그</h2></div>
      <div class="list">${i.log.slice(0, 8).map((l) => `<div class="logline"><span class="t">${esc(shortTime(l.at))}</span><span class="x small ${l.kind === 'failed' ? '' : 'muted'}">${l.kind === 'failed' ? pill('bad', '실패') + ' ' : l.kind === 'done' ? pill('good', '완료') + ' ' : ''}${esc(l.text.slice(0, 260))}</span></div>`).join('')}</div>
    </section>
  </div>`;

  el.querySelector('[data-act="ingest"]').onclick = async (ev) => {
    ev.target.disabled = true;
    try { await api('/api/actions/ingest', { method: 'POST' }); toast('위키 정리를 시작했습니다. 대화 8개 기준 수 분 걸립니다.', 'good'); } catch (e) { toast(e.message, 'bad'); }
    load();
  };
  el.querySelector('[data-act="sync"]').onclick = async (ev) => {
    ev.target.disabled = true;
    try { await api('/api/actions/sync', { method: 'POST' }); toast('GitHub 받기·올리기를 시작했습니다.', 'good'); } catch (e) { toast(e.message, 'bad'); }
    load();
  };
  el.querySelectorAll('tr[data-raw]').forEach((tr) => { tr.onclick = () => { location.hash = pageHash(tr.dataset.raw); }; });
  let load = () => {};
  return (fn) => { load = fn; };
}

export default {
  title: '상태',
  async mount(el) {
    let alive = true, timer = null;
    const load = async () => {
      try {
        const s = await api('/api/status');
        app.status = s;
        if (!alive) return;
        const y = window.scrollY;
        render(el, s)(load);
        window.scrollTo(0, y);
        // while something runs, refresh on a timer too
        clearTimeout(timer);
        const busy = s.ingest.running || Object.values(s.actions || {}).some((a) => a && !a.endedAt);
        timer = setTimeout(load, busy ? 5000 : 60_000);
      } catch (e) {
        if (!alive) return;
        el.innerHTML = `<div class="alert bad"><b>불러오지 못했습니다</b><span>${esc(e.message)}</span></div>`;
        clearTimeout(timer);
        timer = setTimeout(load, 10_000);   // try again even if no file change comes
      }
    };
    await load();
    const soon = debounce(load, 2500);
    return {
      onChange: (areas) => { if (areas.some((a) => ['state', 'logs', 'wiki', 'config'].includes(a))) soon(); },
      unmount: () => { alive = false; clearTimeout(timer); }
    };
  }
};
