// 설정: values shared by every PC (config/common.json) and this PC's overrides (config/pc/<PC>.json).

import { api, esc, toast, confirmBox } from '../core.js';

const SRC = { default: '기본값', common: '공통', pc: '이 PC', env: '환경 변수' };
const show = (s, v) => (v === undefined ? '–' : s.type === 'boolean' ? (v ? '켜짐' : '꺼짐') : `${v}${s.unit ? ` ${s.unit}` : ''}`);

export default {
  title: '설정',
  async mount(el) {
    let cfg = null, scope = 'common', edits = {}, alive = true;
    const $ = (s) => el.querySelector(s);

    function control(s, v) {
      const id = `c-${s.key.replace(/\./g, '-')}`;
      if (s.type === 'boolean') return `<label class="switch"><input type="checkbox" id="${id}" data-key="${s.key}" ${v ? 'checked' : ''}> <span>${v ? '켜짐' : '꺼짐'}</span></label>`;
      if (s.type === 'enum') return `<select id="${id}" data-key="${s.key}">${s.options.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      return `<span class="row"><input type="number" id="${id}" data-key="${s.key}" value="${esc(v)}" min="${s.min}" max="${s.max}" step="${s.step || 1}">${s.unit ? `<span class="faint small">${esc(s.unit)}</span>` : ''}</span>`;
    }

    function draw() {
      const layer = scope === 'common' ? cfg.common : cfg.pc;
      const groups = [...new Set(cfg.settings.map((s) => s.group))];
      const changed = Object.keys(edits).length;
      el.innerHTML = `
        <div class="page-head"><div><div class="kicker">SETTINGS</div><h1>설정</h1><div class="sub">위키 정리와 검색·주입이 쓰는 값입니다. 저장하면 git에 커밋되고 다른 PC에도 동기화됩니다.</div></div>
          <div class="actions"><div class="seg"><button data-s="common" class="${scope === 'common' ? 'on' : ''}">모든 PC 공통</button><button data-s="pc" class="${scope === 'pc' ? 'on' : ''}">이 PC만 (${esc(cfg.host)})</button></div>
          <button class="primary" id="g-save" ${changed ? '' : 'disabled'}>저장${changed ? ` (${changed})` : ''}</button></div></div>
        <div class="alert info"><b>${scope === 'common' ? '모든 PC 공통값' : '이 PC 덮어쓰기'}</b><span>${scope === 'common'
          ? `<code>${esc(cfg.files.common)}</code>에 저장합니다. PC별 값이 없는 모든 PC에 적용됩니다.`
          : `<code>${esc(cfg.files.pc)}</code>에 저장합니다. 이 PC에서만 공통값 대신 쓰입니다. 비우면(지우기) 공통값을 따릅니다.`}
          적용 순서: 환경 변수 &gt; 이 PC &gt; 공통 &gt; 기본값.</span></div>
        ${groups.map((g) => `<section class="panel mt"><h2>${esc(g)}</h2>${cfg.settings.filter((s) => s.group === g).map((s) => {
          const has = s.key in layer;
          const v = s.key in edits ? edits[s.key] : has ? layer[s.key] : scope === 'pc' ? (cfg.common[s.key] ?? s.default) : s.default;
          return `<div class="setting${s.key in edits ? ' changed' : ''}">
            <div><div class="lbl">${esc(s.label)} <span class="mono faint small">${esc(s.key)}</span></div><div class="help">${esc(s.help)}</div>
              <div class="src"><span>기본값 <b>${esc(show(s, s.default))}</b></span><span>공통 <b>${esc(show(s, cfg.common[s.key]))}</b></span><span>이 PC <b>${esc(show(s, cfg.pc[s.key]))}</b></span><span>지금 적용 <b>${esc(show(s, cfg.values[s.key]))}</b> (${SRC[cfg.source[s.key]]})</span>${s.env ? `<span>환경 변수 <code>${esc(s.env)}</code></span>` : ''}</div></div>
            <div class="ctl">${control(s, v)}
              ${has || s.key in edits ? `<button class="ghost small" data-clear="${s.key}">${scope === 'pc' ? '지우기 (공통값 따르기)' : '지우기 (기본값으로)'}</button>` : `<span class="faint small">${scope === 'pc' ? '공통값을 따름' : '기본값을 씀'}</span>`}</div>
          </div>`;
        }).join('')}</section>`).join('')}
        <p class="faint small mt">설정 파일이 깨지거나 범위를 벗어난 값이 있으면 그 항목만 무시하고 아래 단계 값을 씁니다. 위키 정리는 다음 실행 때, 검색·주입은 다음 질문부터 새 값을 씁니다.</p>`;
      el.querySelectorAll('[data-s]').forEach((b) => {
        b.onclick = async () => {
          if (Object.keys(edits).length && !(await confirmBox('저장하지 않은 변경', '<p>저장하지 않은 변경을 버리고 범위를 바꿀까요?</p>', '버리기', true))) return;
          edits = {}; scope = b.dataset.s; draw();
        };
      });
      el.querySelectorAll('[data-key]').forEach((input) => {
        const s = cfg.settings.find((x) => x.key === input.dataset.key);
        input.onchange = () => {
          let v = s.type === 'boolean' ? input.checked : s.type === 'number' ? Number(input.value) : input.value;
          if (s.type === 'number' && (String(input.value).trim() === '' || !Number.isFinite(v) || v < s.min || v > s.max)) { toast(`${s.label}: ${s.min}~${s.max} 사이로 넣어 주세요`, 'warn'); input.value = edits[s.key] ?? (layer[s.key] ?? s.default); return; }
          const base = s.key in layer ? layer[s.key] : undefined;
          if (v === base) delete edits[s.key]; else edits[s.key] = v;
          draw();
        };
      });
      el.querySelectorAll('[data-clear]').forEach((b) => { b.onclick = () => { const k = b.dataset.clear; if (k in layer) edits[k] = null; else delete edits[k]; draw(); }; });
      $('#g-save').onclick = save;
    }

    async function save() {
        try {
        const r = await api('/api/config', { method: 'PUT', body: { scope, values: edits } });
        cfg = r; edits = {};
        toast(`저장했습니다${r.commit?.hash ? ` · 커밋 ${r.commit.hash}` : ''}`, 'good');
        draw();
        if (r.newPort) {
          toast(`대시보드가 포트 ${r.newPort}로 옮겨 갑니다…`, 'warn', 6000);
          setTimeout(() => { location.href = `http://127.0.0.1:${r.newPort}/#/settings`; }, 1500);
        }
      } catch (e) { toast(e.message, 'bad', 7000); }
    }

    try { cfg = await api('/api/config'); } catch (e) { el.innerHTML = `<div class="alert bad"><b>불러오지 못했습니다</b><span>${esc(e.message)}</span></div>`; return {}; }
    draw();
    return {
      canLeave: () => !Object.keys(edits).length,
      onChange: async (areas) => { if (areas.includes('config') && !Object.keys(edits).length) { try { cfg = await api('/api/config'); if (alive) draw(); } catch { /* keep */ } } },
      unmount: () => { alive = false; }
    };
  }
};
