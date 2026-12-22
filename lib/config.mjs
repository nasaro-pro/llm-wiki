// Settings shared by the AI wiki scripts (wiki-ingest.mjs, wiki-rag.mjs) and the dashboard.
//
//   defaults below  <-  config/common.json (every PC)  <-  config/pc/<PC>.json (this PC only)  <-  environment
//
// Files hold nested JSON ({ "ingest": { "batch": 8 } }); a missing file, a broken file or a bad
// value falls back to the next layer down, so a mistake there never stops the wiki from running.
// The dashboard edits these files (and commits them); they sync to every PC with the hub.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HUB = process.env.AI_HUB_DIR || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const HOST = (process.env.AI_WIKI_HOST || os.hostname()).replace(/[\\/:*?"<>|]/g, '_');
export const CONFIG_DIR = path.join(HUB, 'config');
export const COMMON_FILE = path.join(CONFIG_DIR, 'common.json');
export const pcFile = (host = HOST) => path.join(CONFIG_DIR, 'pc', `${host}.json`);

export const SETTINGS = [
  // The standing rules every AI gets (lib/agent-clarify.mjs, agent-language.mjs, agent-format.mjs).
  // The per-message hooks read these each time; the instruction files are rewritten by
  // `install-rag-hooks.mjs --rules` (the 10-minute task runs it; the dashboard's 설정 screen edits them).
  // Off by default in this kit: turn them on per PC in the dashboard or config/pc/<PC>.json.
  { key: 'rules.clarifyLevel', type: 'number', default: 1, min: 1, max: 5, group: '규칙',
    label: '의도 확인 단계', help: '1은 AI 원래대로(규칙 없음), 2는 큰 갈림길만 묻기, 3은 확정 안 된 것은 먼저 묻기, 4는 세부까지 묻고 요약 확인, 5는 모든 것이 정해져야 실행합니다.' },
  { key: 'rules.korean', type: 'boolean', default: false, group: '규칙',
    label: '한국어로 답하기', help: '모든 AI의 지침 파일·VS Code 지침·ai-wiki 안내문에 "한국어로 답한다" 규칙을 넣습니다.' },
  { key: 'rules.format', type: 'boolean', default: false, group: '규칙',
    label: '답변 형식 규칙', help: 'lib/agent-format.mjs의 FORMAT_RULES(처음엔 비어 있음)에 적은 답변 형식을 매 메시지 훅과 지침 파일에 넣습니다.' },
  { key: 'ingest.enabled', type: 'boolean', default: true, group: '위키 정리',
    label: '위키 정리 켜기', help: '끄면 10분 관리 작업이 위키 정리를 건너뜁니다. 대시보드의 [지금 정리]와 [다시 정리]는 그래도 실행됩니다.' },
  { key: 'ingest.intervalMinutes', type: 'number', default: 120, min: 10, max: 1440, unit: '분', group: '위키 정리',
    label: '정리 간격', help: '위키 정리를 이 간격보다 자주 돌리지 않습니다.' },
  { key: 'ingest.retryMinutes', type: 'number', default: 30, min: 5, max: 1440, unit: '분', group: '위키 정리',
    label: '실패 후 다시 시도', help: '정리가 실패하면 정리 간격 대신 이 시간 뒤에 다시 시도합니다.' },
  { key: 'ingest.quietMinutes', type: 'number', default: 30, min: 0, max: 1440, unit: '분', group: '위키 정리',
    label: '조용한 시간', help: '이 시간 안에 메시지가 오간 대화는 아직 진행 중으로 보고 건너뜁니다.' },
  { key: 'ingest.batch', type: 'number', default: 8, min: 1, max: 30, unit: '개', group: '위키 정리', env: 'AI_WIKI_BATCH',
    label: '한 번에 정리할 대화 수', help: '많을수록 밀린 대화가 빨리 줄지만 한 번에 쓰는 사용량이 늘어납니다.' },
  { key: 'ingest.timeoutMinutes', type: 'number', default: 25, min: 5, max: 120, unit: '분', group: '위키 정리',
    label: '한 번 정리의 시간 제한', help: '이 시간을 넘기면 정리를 멈춥니다.' },
  { key: 'ingest.model', type: 'enum', default: 'sonnet', options: ['sonnet', 'haiku', 'opus'], group: '위키 정리', env: 'AI_WIKI_MODEL',
    label: '정리 모델', help: 'haiku는 사용량이 적지만 정리 품질이 떨어지고, opus는 사용량이 많습니다.' },
  { key: 'rag.maxContext', type: 'number', default: 5000, min: 500, max: 20000, unit: '자', group: '검색·주입',
    label: '주입 글자 한도', help: '질문마다 붙이는 위키 조각과 MCP wiki_search 결과의 최대 글자 수입니다.' },
  { key: 'rag.chunk', type: 'number', default: 1200, min: 300, max: 4000, unit: '자', group: '검색·주입',
    label: '검색 구절 길이', help: '위키를 자르는 단위입니다. 바꾸면 검색 색인과 유사도 벡터를 다시 만듭니다.' },
  { key: 'rag.zAlone', type: 'number', default: 3.0, min: 1, max: 6, step: 0.05, group: '검색·주입',
    label: '유사도만으로 주입하는 기준 (z)', help: '1등 구절의 유사도가 나머지보다 이만큼 튀면 키워드가 안 맞아도 붙입니다. 낮추면 더 자주, 높이면 더 드물게 붙습니다.' },
  { key: 'rag.zKeyword', type: 'number', default: 2.3, min: 0, max: 6, step: 0.05, group: '검색·주입',
    label: '키워드 일치 때 유사도 기준 (z)', help: '키워드가 맞은 구절도 유사도 z가 이 값 이상이어야 붙입니다.' },
  { key: 'rag.keywordCoverage', type: 'number', default: 0.4, min: 0, max: 1, step: 0.05, group: '검색·주입',
    label: '키워드 일치: 질문 단어 포함 비율', help: '질문 단어 중 이 비율 이상이 구절에 있어야 키워드 일치로 봅니다.' },
  { key: 'rag.keywordScore', type: 'number', default: 12, min: 0, max: 50, step: 0.5, group: '검색·주입',
    label: '키워드 일치: 최소 점수', help: 'BM25 점수가 이 값 이상이어야 키워드 일치로 봅니다.' },
  { key: 'task.enabled', type: 'boolean', default: true, group: '작업 문서',
    label: '작업 문서 붙이기', help: '하는 작업의 문서(wiki/tasks)를 찾아 대화에 통째로 붙이고, AI가 읽고 고치게 합니다. 끄면 문서는 남지만 붙지 않습니다.' },
  { key: 'task.maxChars', type: 'number', default: 9000, min: 2000, max: 9000, unit: '자', group: '작업 문서',
    label: '문서 크기 상한', help: '문서 하나의 최대 글자 수입니다. 넘으면 AI가 겹치거나 끝난 내용을 줄여 다시 씁니다. 훅 하나가 붙일 수 있는 양 때문에 9,000자가 최대입니다.' },
  { key: 'dashboard.port', type: 'number', default: 47392, min: 1024, max: 65535, group: '대시보드', env: 'AI_WIKI_DASHBOARD_PORT',
    label: '대시보드 포트', help: '바꾸면 대시보드가 다시 시작되고 주소가 바뀝니다.' },
];
export const DEFAULTS = Object.fromEntries(SETTINGS.map((s) => [s.key, s.default]));
const BY_KEY = new Map(SETTINGS.map((s) => [s.key, s]));

/** The value as this setting's type, or throws an Error with a Korean message. */
export function coerce(key, value) {
  const s = BY_KEY.get(key);
  if (!s) throw new Error(`알 수 없는 설정: ${key}`);
  if (s.type === 'boolean') {
    if (typeof value === 'boolean') return value;
    if (value === 'true' || value === 'false') return value === 'true';
    throw new Error(`${s.label}: 켜기/끄기 값이어야 합니다`);
  }
  if (s.type === 'enum') {
    if (s.options.includes(value)) return value;
    throw new Error(`${s.label}: ${s.options.join(', ')} 중 하나여야 합니다`);
  }
  // numbers: a real number or a numeric string only (Number(null), Number(true), Number([5]) do not count)
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) throw new Error(`${s.label}: 숫자여야 합니다`);
  if (!s.step && !Number.isInteger(n)) throw new Error(`${s.label}: 정수여야 합니다`);
  if (n < s.min || n > s.max) throw new Error(`${s.label}: ${s.min}~${s.max} 사이여야 합니다`);
  return n;
}

/** Environment overrides keep their old, looser meaning: AI_WIKI_BATCH any positive whole number,
 *  AI_WIKI_MODEL any model name or id; a value that does not fit is ignored. */
function fromEnv(s, raw) {
  if (s.key === 'ingest.batch') { const n = Number(raw); if (Number.isInteger(n) && n > 0) return n; throw new Error('bad'); }
  if (s.key === 'ingest.model') { if (String(raw).trim()) return String(raw).trim(); throw new Error('bad'); }
  return coerce(s.key, raw);
}

function flatten(obj, prefix = '', out = {}) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out); else out[key] = v;
  }
  return out;
}
export function nest(flat) {
  const out = {};
  for (const [key, v] of Object.entries(flat)) {
    const parts = key.split('.');
    let o = out;
    for (const p of parts.slice(0, -1)) o = (o[p] ??= {});
    o[parts.at(-1)] = v;
  }
  return out;
}
/** Valid known settings in one file, flat; unknown keys and bad values are dropped. */
export function readLayer(file) {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
  const out = {};
  for (const [k, v] of Object.entries(flatten(raw))) {
    if (!BY_KEY.has(k)) continue;
    try { out[k] = coerce(k, v); } catch { /* ignored: falls back to the layer below */ }
  }
  return out;
}

/** values: what applies on this PC; source: where each value came from. */
export function loadConfig({ host = HOST } = {}) {
  const common = readLayer(COMMON_FILE);
  const pc = readLayer(pcFile(host));
  const values = {}, source = {};
  for (const s of SETTINGS) {
    let v = s.default, from = 'default';
    if (s.key in common) { v = common[s.key]; from = 'common'; }
    if (s.key in pc) { v = pc[s.key]; from = 'pc'; }
    if (s.env && process.env[s.env] !== undefined && process.env[s.env] !== '') {
      try { v = fromEnv(s, process.env[s.env]); from = 'env'; } catch { /* keep file value */ }
    }
    values[s.key] = v;
    source[s.key] = from;
  }
  return { values, source, common, pc, host };
}

/** The standing-rule settings on this PC (never throws: a broken settings file means the defaults). */
export function ruleSettings() {
  try {
    const v = loadConfig().values;
    return { clarifyLevel: v['rules.clarifyLevel'], korean: v['rules.korean'], format: v['rules.format'] };
  } catch {
    return { clarifyLevel: DEFAULTS['rules.clarifyLevel'], korean: DEFAULTS['rules.korean'], format: DEFAULTS['rules.format'] };
  }
}
