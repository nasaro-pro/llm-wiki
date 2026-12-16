// 편집: wiki pages, AGENTS.md and shared skills. Source on the left, live preview on the right.
// Saving commits the file (git); history shows every commit that touched it and can restore one.

import { api, esc, fmt, dateTime, ago, toast, modal, confirmBox, pageHash, wikiLinker, debounce, KIND_LABEL, ApiError } from '../core.js';
import { renderMarkdown } from '../md.js';

const TEMPLATES = {
  projects: (t) => `# ${t}\n\n## 한 줄 요약\n\n\n## 목표\n\n\n## 현재 상태\n\n\n## 주요 결정과 이유\n\n\n## 작업 이력\n\n| 날짜 | 한 줄 | 원본 |\n|---|---|---|\n\n## 관련 파일·명령\n\n\n## 남은 일\n\n`,
  topics: (t) => `# ${t}\n\n## 요약\n\n\n## 핵심 내용\n\n\n## 내 환경에서의 설정·경로\n\n\n## 주의할 점\n\n\n## 출처\n\n`,
  daily: (t) => `# ${t}\n\n## 개요\n\n`,
};
const slug = (s) => s.trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/[^0-9a-z가-힣.-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');

/** Line diff (LCS); null when the files are too big to compare here. */
function diffLines(a, b) {
  const A = a.split('\n'), B = b.split('\n');
  if (A.length * B.length > 4_000_000) return null;
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push([' ', A[i]]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push(['-', A[i++]]); else out.push(['+', B[j++]]);
  }
  while (i < n) out.push(['-', A[i++]]);
  while (j < m) out.push(['+', B[j++]]);
  return out;
}
function diffHtml(oldText, newText) {
  const d = diffLines(oldText, newText);
  if (!d) return '<div class="faint small">파일이 커서 비교하지 않습니다</div>';
  const changed = d.filter((x) => x[0] !== ' ').length;
  if (!changed) return '<div class="faint small">지금 내용과 같습니다</div>';
  // show changed lines with 2 lines of context
  const keep = new Set();
  d.forEach((x, k) => { if (x[0] !== ' ') for (let t = k - 2; t <= k + 2; t++) keep.add(t); });
  let html = '', gap = false;
  d.forEach((x, k) => {
    if (!keep.has(k)) { if (!gap) { html += '<div class="diffline faint">…</div>'; gap = true; } return; }
    gap = false;
    html += `<div class="diffline${x[0] === '+' ? ' add' : x[0] === '-' ? ' del' : ''}">${x[0]} ${esc(x[1])}</div>`;
  });
  return `<div class="faint small" style="margin-bottom:6px">바뀐 줄 ${fmt(changed)}개 (− 이 버전에만, + 지금에만)</div><div style="border:1px solid var(--line);border-radius:8px;max-height:55vh;overflow:auto">${html}</div>`;
}

export default {
  title: '편집',
  async mount(el, params) {
    let tree = null, file = null, original = '', dirty = false, alive = true, filter = '', diskChanged = false, quietUntil = 0, saving = false;
    // a textarea always reports LF line ends; compare in that form (the server keeps a file's CRLF on save)
    const norm = (t) => String(t).replace(/\r\n/g, '\n');
    el.innerHTML = `
      <div class="page-head"><div><div class="kicker">EDITOR</div><h1>편집</h1><div class="sub">저장하면 git에 커밋되고 다음 동기화 때 GitHub에도 올라갑니다 · <kbd>Ctrl</kbd>+<kbd>S</kbd> 저장</div></div>
        <div class="actions"><button class="btn" id="e-new">새 파일</button></div></div>
      <div class="editor-wrap">
        <section class="panel"><input type="search" id="e-q" placeholder="파일 거르기"><div class="tree mt" id="e-tree"></div></section>
        <section class="panel" id="e-main"><div class="empty">왼쪽에서 파일을 고르세요</div></section>
        <section class="panel prev"><div class="panel-head"><h2>미리보기</h2><span class="faint small" id="e-stat"></span></div><div class="preview md" id="e-prev"></div></section>
      </div>`;
    const $ = (s) => el.querySelector(s);

    function drawTree() {
      if (!tree) return;
      const w = filter.toLowerCase();
      const ok = (s) => !w || s.toLowerCase().includes(w);
      const leaf = (path, label) => `<a class="leaf${file?.path === path ? ' on' : ''}${file?.path === path && dirty ? ' dirty' : ''}" href="#/edit?f=${encodeURIComponent(path)}" title="${esc(path)}">${esc(label)}</a>`;
      const kinds = ['meta', 'projects', 'topics', 'daily'];
      const wikiGroups = kinds.map((k) => {
        const items = tree.wiki.filter((p) => p.kind === k && ok(`${p.title} ${p.path}`)).sort((a, b) => (k === 'daily' ? b.path.localeCompare(a.path) : a.title.localeCompare(b.title, 'ko')));
        if (!items.length) return '';
        return `<details ${w || k === 'meta' || file?.path.includes(`/${k}/`) ? 'open' : ''}><summary>${k === 'meta' ? '목차' : KIND_LABEL[k]} <span class="faint">${items.length}</span></summary>${items.map((p) => leaf(p.path, p.title)).join('')}</details>`;
      }).join('');
      const skills = tree.skills.map((s) => {
        const files = s.files.filter((f) => ok(`${s.name} ${f}`));
        if (!files.length) return '';
        return `<details ${w || file?.path.startsWith(`skills/${s.name}/`) ? 'open' : ''}><summary title="${esc(s.desc)}">${esc(s.name)} <span class="faint">${files.length}</span></summary>${files.map((f) => leaf(f, f.slice(`skills/${s.name}/`.length))).join('')}</details>`;
      }).join('');
      $('#e-tree').innerHTML = `
        <details open><summary>위키 페이지</summary><div style="padding-left:10px">${wikiGroups}</div></details>
        <details open><summary>운영 규칙</summary>${ok('AGENTS.md 운영 규칙') ? leaf('wiki/AGENTS.md', 'AGENTS.md') : ''}</details>
        <details ${w || file?.path.startsWith('skills/') ? 'open' : ''}><summary>공유 스킬 <span class="faint">${tree.skills.length}</span></summary><div style="padding-left:10px">${skills}</div></details>`;
    }

    const isMd = () => file && /\.md$/i.test(file.path);
    const wikiRel = () => (file?.path.startsWith('wiki/') ? file.path.slice(5) : null);
    function preview() {
      const text = $('#e-text')?.value ?? '';
      $('#e-prev').innerHTML = isMd() ? renderMarkdown(text, { link: wikiRel() ? wikiLinker(wikiRel()) : (h) => (/^https?:/i.test(h) ? { href: h, external: true } : null) }) : `<pre><code>${esc(text)}</code></pre>`;
      $('#e-stat').textContent = `${fmt(text.length)}자 · ${fmt(text.split('\n').length)}줄`;
    }
    function setDirty(v) {
      dirty = v;
      const s = $('#e-state');
      if (s) s.innerHTML = v ? '<span class="pill warn"><span class="ic">▲</span>저장 안 됨</span>' : '<span class="pill good"><span class="ic">●</span>저장됨</span>';
      $('#e-save') && ($('#e-save').disabled = !v);
      drawTree();
    }

    function drawEditor() {
      const area = { wiki: '위키 페이지', rules: '운영 규칙', skills: '공유 스킬' }[file.area] || '';
      $('#e-main').innerHTML = `
        <div class="editbar"><span class="badge">${area}</span><span class="path mono">${esc(file.path)}</span><span id="e-state"></span></div>
        <div class="editbar">
          <button class="primary small" id="e-save" disabled>저장</button>
          <button class="btn small" id="e-hist">이력</button>
          ${wikiRel() ? `<a class="btn small" href="${pageHash(wikiRel())}">위키에서 보기</a>` : ''}
          <span class="spacer"></span>
          ${file.deletable ? '<button class="danger small" id="e-del">삭제</button>' : ''}
        </div>
        ${diskChanged ? '<div class="alert warn"><b>디스크에서 바뀜</b><span>편집하는 동안 이 파일이 다른 곳에서 바뀌었습니다. 저장하면 어떻게 할지 묻습니다.</span></div>' : ''}
        <textarea class="code-area" id="e-text" spellcheck="false" aria-label="파일 내용"></textarea>
        <div class="faint small mt" id="e-meta">마지막 수정 ${esc(dateTime(new Date(file.mtime).toISOString()))} (${esc(ago(new Date(file.mtime).toISOString()))})</div>`;
      const ta = $('#e-text');
      ta.value = original;
      ta.oninput = () => { setDirty(ta.value !== original); schedulePreview(); };
      ta.onkeydown = (e) => {
        if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
      };
      $('#e-save').onclick = () => save();
      $('#e-hist').onclick = () => openHistory();
      if ($('#e-del')) $('#e-del').onclick = () => del();
      setDirty(false);
      preview();
    }
    const schedulePreview = debounce(preview, 120);

    async function openFile(path, { force = false } = {}) {
      if (!path) return;
      if (dirty && !force && file?.path !== path && !(await confirmBox('저장하지 않은 변경', '<p>지금 파일에 저장하지 않은 변경이 있습니다. 버리고 다른 파일을 열까요?</p>', '버리고 열기', true))) {
        history.replaceState(null, '', `#/edit?f=${encodeURIComponent(file.path)}`);
        return;
      }
      try {
        file = await api(`/api/file?path=${encodeURIComponent(path)}`);
        original = norm(file.text);
        diskChanged = false;
        drawEditor();
        drawTree();
      } catch (e) {
        $('#e-main').innerHTML = `<div class="alert bad"><b>열지 못했습니다</b><span>${esc(e.message)}</span></div>`;
      }
    }

    async function save({ redact = false, overwrite = false } = {}) {
      if (saving || !file) return;   // one save at a time (a second Ctrl+S would send a stale hash)
      saving = true;
      if ($('#e-save')) $('#e-save').disabled = true;
      const path = file.path;
      const content = $('#e-text').value;
      quietUntil = Date.now() + 5000;   // our own write: the file-change notice that follows is not news
      try {
        const r = await api('/api/file', { method: 'PUT', body: { path, content, baseHash: overwrite ? undefined : file.hash, redact } });
        if (file?.path !== path) return;
        if (r.unchanged) { toast('바뀐 내용이 없습니다'); original = content; setDirty($('#e-text').value !== original); return; }
        const fresh = await api(`/api/file?path=${encodeURIComponent(path)}`);
        if (file?.path !== path) return;
        file = fresh; original = norm(fresh.text); diskChanged = false;
        const ta = $('#e-text');
        // what the server stored can differ (masked secrets); show it, unless the person kept typing meanwhile
        if (ta.value === content && original !== content) {
          const pos = ta.selectionStart;
          ta.value = original;
          ta.selectionStart = ta.selectionEnd = Math.min(pos, original.length);
          preview();
        }
        setDirty(ta.value !== original);
        const meta = $('#e-meta');
        if (meta) meta.textContent = `마지막 수정 ${dateTime(new Date(file.mtime).toISOString())} (방금)`;
        toast(`저장했습니다${r.commit?.hash ? ` · 커밋 ${r.commit.hash}` : ''}`, 'good');
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        if (e.status === 409 && e.data.current) {
          modal({
            title: '다른 곳에서 바뀐 파일', wide: true,
            body: `<p class="muted small">연 뒤에 이 파일이 바뀌었습니다(위키 정리, 다른 PC 동기화 등). 아래는 <b>지금 디스크 내용과 내 편집의 차이</b>입니다(− 디스크, + 내 편집).</p>${diffHtml(e.data.current.text, content)}`,
            buttons: [
              { label: '취소', kind: 'ghost' },
              { label: '디스크 내용 불러오기 (내 편집 버림)', kind: 'danger', onClick: () => { openFile(file.path, { force: true }); } },
              { label: '내 편집으로 덮어쓰기', kind: 'primary', onClick: () => { save({ redact, overwrite: true }); } },
            ]
          });
        } else if (e.status === 422) {
          const ok = await confirmBox('비밀값으로 보이는 문자열', `<p>${esc(e.message)}</p><p class="muted small">[가려서 저장]을 고르면 그 부분을 <code>[비밀값 가림]</code>으로 바꿔 저장합니다. 위키와 스킬은 GitHub에 올라갑니다.</p>`, '가려서 저장');
          if (ok) { saving = false; await save({ redact: true, overwrite }); }
        } else toast(e.message, 'bad', 7000);
      } finally {
        saving = false;
        if ($('#e-save')) $('#e-save').disabled = !dirty;
      }
    }

    async function del() {
      if (!(await confirmBox('파일 삭제', `<p><b class="mono">${esc(file.path)}</b>을(를) 지울까요?</p><p class="muted small">git 이력에는 남습니다. 되살리려면 같은 경로로 새 파일을 만든 뒤 [이력]에서 예전 버전으로 되돌리면 됩니다.${file.area === 'wiki' ? ' index.md의 링크는 직접 지워야 합니다.' : ''}</p>`, '삭제', true))) return;
      try {
        await api('/api/file', { method: 'DELETE', body: { path: file.path, baseHash: file.hash } });
        toast('지웠습니다', 'good');
        dirty = false; file = null;
        tree = await api('/api/files');
        drawTree();
        $('#e-main').innerHTML = '<div class="empty">왼쪽에서 파일을 고르세요</div>';
        $('#e-prev').innerHTML = '';
        history.replaceState(null, '', '#/edit');
      } catch (e) { toast(e.message, 'bad', 7000); }
    }

    async function openHistory() {
      const m = modal({ title: `이력 · ${file.path}`, wide: true, body: '<div class="loading"><span class="spin"></span></div>' });
      try {
        const { items } = await api(`/api/history?path=${encodeURIComponent(file.path)}`);
        if (!items.length) { m.body.innerHTML = '<div class="empty">커밋 이력이 없습니다 (아직 git에 올라가지 않은 파일)</div>'; return; }
        m.body.innerHTML = `<p class="faint small">이 파일을 바꾼 커밋 ${fmt(items.length)}개 (최근 60개까지). <code>sync:</code>는 자동 동기화(위키 정리 결과 포함), <code>dashboard:</code>는 대시보드에서 한 편집입니다.</p>
          <div class="grid" style="grid-template-columns:320px minmax(0,1fr)"><div class="list" style="max-height:60vh;overflow:auto">${items.map((c, k) => `<a href="#" class="small" data-rev="${c.rev}" data-k="${k}"><span class="mono">${c.short}</span> ${esc(dateTime(c.at))}<br><span class="faint">${esc(c.subject)}</span></a>`).join('')}</div><div id="h-view" class="faint small">왼쪽에서 버전을 고르면 지금 내용과 비교합니다</div></div>`;
        m.body.querySelectorAll('[data-rev]').forEach((a) => {
          a.onclick = async (ev) => {
            ev.preventDefault();
            m.body.querySelectorAll('[data-rev]').forEach((x) => { x.style.fontWeight = x === a ? '700' : ''; });
            const v = m.body.querySelector('#h-view');
            v.innerHTML = '<div class="loading"><span class="spin"></span></div>';
            try {
              const ver = await api(`/api/history/show?path=${encodeURIComponent(file.path)}&rev=${a.dataset.rev}`);
              v.innerHTML = `<div class="row"><b class="mono">${a.dataset.rev.slice(0, 8)}</b><span class="spacer"></span><button class="primary small" id="h-revert">이 버전으로 되돌리기</button></div><div class="mt">${diffHtml(ver.text, $('#e-text').value)}</div>`;
              v.querySelector('#h-revert').onclick = async () => {
                if (dirty && !(await confirmBox('저장하지 않은 변경', '<p>편집기의 저장하지 않은 변경은 사라집니다. 계속할까요?</p>', '되돌리기', true))) return;
                quietUntil = Date.now() + 5000;
                try {
                  let r;
                  try { r = await api('/api/revert', { method: 'POST', body: { path: file.path, rev: a.dataset.rev } }); } catch (e) {
                    if (!(e instanceof ApiError) || e.status !== 422) throw e;
                    if (!(await confirmBox('비밀값으로 보이는 문자열', `<p>${esc(e.message)}</p><p class="muted small">이 버전에 비밀값 모양이 있습니다. 그 부분을 <code>[비밀값 가림]</code>으로 바꿔 되돌릴까요?</p>`, '가려서 되돌리기'))) return;
                    r = await api('/api/revert', { method: 'POST', body: { path: file.path, rev: a.dataset.rev, redact: true } });
                  }
                  m.close();
                  dirty = false;
                  await openFile(file.path, { force: true });
                  toast(r.unchanged ? '지금 내용과 같아 바뀐 것이 없습니다' : `되돌렸습니다${r.commit?.hash ? ` · 커밋 ${r.commit.hash}` : ''}`, 'good');
                } catch (e) { toast(e.message, 'bad', 7000); }
              };
            } catch (e) { v.innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; }
          };
        });
      } catch (e) { m.body.innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; }
    }

    $('#e-new').onclick = async () => {
      if (dirty && !(await confirmBox('저장하지 않은 변경', '<p>지금 파일에 저장하지 않은 변경이 있습니다. 버리고 새 파일을 만들까요?</p>', '버리고 계속', true))) return;
      const skills = tree?.skills.map((s) => s.name) || [];
      const today = new Date();
      const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      const m = modal({
        title: '새 파일',
        body: `<div class="grid" style="gap:10px">
          <div class="seg"><button data-t="wiki" class="on">위키 페이지</button><button data-t="skill">스킬 파일</button></div>
          <div id="n-wiki" class="grid" style="gap:8px">
            <label class="small">종류 <select id="n-kind"><option value="projects">프로젝트</option><option value="topics">주제</option><option value="daily">일일</option></select></label>
            <label class="small">제목 <input type="text" id="n-title" style="width:100%" placeholder="예: LLM 위키 대시보드"></label>
            <label class="small">파일 이름 <input type="text" id="n-name" class="mono" style="width:100%" placeholder="자동: 제목에서 만듦"></label>
            <div class="faint small">AGENTS.md의 절 양식으로 시작합니다. 만든 뒤 index.md에 한 줄을 넣어 주세요.</div>
          </div>
          <div id="n-skill" class="grid" style="gap:8px" hidden>
            <label class="small">스킬 <select id="n-sk">${skills.map((s) => `<option>${esc(s)}</option>`).join('')}<option value="__new">(새 스킬 폴더)</option></select></label>
            <label class="small" id="n-skname-l" hidden>새 스킬 이름 <input type="text" id="n-skname" class="mono" style="width:100%" placeholder="my-skill"></label>
            <label class="small">파일 경로 <input type="text" id="n-path" class="mono" style="width:100%" value="SKILL.md"></label>
          </div>
          <div class="mono small faint" id="n-preview"></div></div>`,
        buttons: [{ label: '취소', kind: 'ghost' }, {
          label: '만들기', kind: 'primary', onClick: async () => {
            const target = compute();
            if (!target) { toast('이름을 확인하세요', 'warn'); return false; }
            const content = target.kind ? TEMPLATES[target.kind](target.title) : (target.path.endsWith('SKILL.md') ? `---\nname: ${target.skill}\ndescription: \n---\n\n# ${target.skill}\n` : '');
            try {
              await api('/api/file', { method: 'POST', body: { path: target.path, content } });
              tree = await api('/api/files');
              dirty = false;
              location.hash = `#/edit?f=${encodeURIComponent(target.path)}`;
              toast('만들었습니다', 'good');
            } catch (e) { toast(e.message, 'bad', 7000); return false; }
          }
        }]
      });
      let t = 'wiki';
      const b = m.body;
      const compute = () => {
        if (t === 'wiki') {
          const kind = b.querySelector('#n-kind').value;
          const title = b.querySelector('#n-title').value.trim() || (kind === 'daily' ? iso : '');
          const name = slug(b.querySelector('#n-name').value || (kind === 'daily' ? iso : title));
          if (!name || !title) return null;
          return { path: `wiki/wiki/${kind}/${name.replace(/\.md$/, '')}.md`, kind, title };
        }
        const sk = b.querySelector('#n-sk').value === '__new' ? slug(b.querySelector('#n-skname').value) : b.querySelector('#n-sk').value;
        const p = b.querySelector('#n-path').value.trim().replace(/\\/g, '/').replace(/^\/+/, '');
        if (!sk || !p || p.split('/').includes('..')) return null;
        return { path: `skills/${sk}/${p}`, skill: sk };
      };
      const upd = () => { const c = compute(); b.querySelector('#n-preview').textContent = c ? `→ ${c.path}` : ''; b.querySelector('#n-skname-l').hidden = b.querySelector('#n-sk').value !== '__new'; };
      b.querySelectorAll('.seg button').forEach((x) => { x.onclick = () => { t = x.dataset.t; b.querySelectorAll('.seg button').forEach((y) => y.classList.toggle('on', y === x)); b.querySelector('#n-wiki').hidden = t !== 'wiki'; b.querySelector('#n-skill').hidden = t !== 'skill'; upd(); }; });
      b.querySelectorAll('input, select').forEach((x) => { x.oninput = upd; x.onchange = upd; });
      b.querySelector('#n-kind').onchange = () => { if (b.querySelector('#n-kind').value === 'daily' && !b.querySelector('#n-title').value) b.querySelector('#n-title').value = iso; upd(); };
      upd();
    };

    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (file && dirty) save(); } };
    document.addEventListener('keydown', onKey);
    $('#e-q').oninput = debounce((e) => { filter = e.target.value; drawTree(); }, 120);

    try { tree = await api('/api/files'); } catch (e) { $('#e-tree').innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; }
    drawTree();
    if (params.get('f')) { await openFile(params.get('f')); if (params.get('history') === '1' && file) openHistory(); }

    const refreshTree = debounce(async () => { try { tree = await api('/api/files'); drawTree(); } catch { /* keep */ } }, 1500);
    return {
      update: async (p) => { if (p.get('f') && p.get('f') !== file?.path) await openFile(p.get('f')); if (p.get('history') === '1' && file) openHistory(); },
      canLeave: (name) => !dirty || name === 'edit',
      onChange: async (areas) => {
        if (areas.includes('wiki') || areas.includes('skills')) {
          refreshTree();
          if (!file) return;
          try {
            const cur = await api(`/api/file?path=${encodeURIComponent(file.path)}`);
            if (cur.hash === file.hash) return;
            if (!dirty) { file = cur; original = norm(cur.text); drawEditor(); if (Date.now() > quietUntil) toast('파일이 다른 곳에서 바뀌어 새 내용을 불러왔습니다'); } else if (!diskChanged) { diskChanged = true; const t = $('#e-text').value; drawEditor(); $('#e-text').value = t; setDirty(true); preview(); }
          } catch { /* deleted or unreadable: leave the editor as is */ }
        }
      },
      unmount: () => { alive = false; document.removeEventListener('keydown', onKey); }
    };
  }
};
