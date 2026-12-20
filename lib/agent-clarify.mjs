// Puts one "understand the intent, ask first" block into every agent's global instruction file (the
// same files as agent-language.mjs: Claude Code incl. Orca's profile, Codex, Gemini/Antigravity,
// OpenCode, Copilot CLI), and exports a one-line form for the apps (VS Code Copilot instructions,
// ai-wiki MCP instructions) and a per-message form for the wiki hook (wiki-rag.mjs). Only the text
// between the markers is ever touched. The full procedure is the shared skill
// skills/clarify-intent/SKILL.md.
//
// How strict it is follows the setting rules.clarifyLevel (lib/config.mjs; the dashboard's 설정 screen,
// per PC), as the user defined it on 2026-12-15:
//   1  the AI's own behaviour: no block, no line for the apps; the hook only says the rule is off (so
//      conversations opened under an older block, and the skill, stop applying it)
//   2  ask only at big forks (unclear goal, kind of result) and before hard-to-undo actions
//   3  the rule as written on 2026-11-26/27: anything not settled is asked first; since 2026-12-20
//      each option also carries a short gain / cost
//   4  3 + implementation details too; then report and approve: a project-grade work plan (how and
//      why for every part, changes per file or module with before/after excerpts)
//   5  4 + every implementation step asked first, down to code (which method in which file, what it
//      takes, does and returns, who calls it and what it calls), each option with its grounds and
//      reasons, even steps the code already settles; the plan's changes per method; non-code work at
//      the matching unit (section or sentence, settings key, file); every judgement call mid-task asked
// The user's decisions of 2026-12-20: gains and costs for every option and every method a plan weighs
// (short at 3, 1-3 lines each at 4, all of them at 5); the plan is laid out for reading ("한눈에" box
// on top, conclusion first, short lists, methods as ✔/✘ cards with + gains and − costs), written in
// the reply body (never inside a question window), then approved through a question window; changes
// asked for mean the whole plan again with the changes marked, and the approval asked again.
// Options per question: at least 3 at level 4, always 4 at level 5 (the question window's maximum),
// free at 3 and below; the plan's approval question always has the same 3 (approve, changes, stop).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TARGETS } from './agent-language.mjs';
import { ruleSettings } from './config.mjs';

const START = '<!-- ai-hub:clarify:start -->';
const END = '<!-- ai-hub:clarify:end -->';
const LANGUAGE_START = '<!-- ai-hub:language:start -->';

/** The meaning of each level (also in the README). */
export const LEVELS = [
  { level: 1, name: 'AI 원래대로', desc: '의도 확인 규칙을 넣지 않습니다. 각 AI·앱의 기본 동작대로 합니다.' },
  { level: 2, name: '큰 갈림길만', desc: '목적이 불분명하거나 결과물 종류가 갈릴 때, 삭제·푸시처럼 되돌리기 어려운 행동 전에만 묻습니다. 나머지는 기본값으로 진행하고 무엇을 골랐는지 밝힙니다.' },
  { level: 3, name: '확정 안 된 것은 묻기', desc: '지금까지의 규칙입니다. 목적·대상·범위·결과물·방법·완료 기준 중 확정 안 된 것이 있으면 먼저 묻습니다. 관례적 기본값도 추측으로 봅니다. 선택지마다 얻는 것·잃는 것을 간략히 붙입니다.' },
  { level: 4, name: '세부까지 묻고 계획서 승인', desc: '3에 더해 이름·위치·라이브러리·문구·디자인처럼 AI가 보통 알아서 정하는 세부도 묻습니다(선택지 3개 이상, 선택지마다 근거·얻는 것·잃는 것). 실행 전에는 읽기 쉬운 실무 수준 작업 계획서(파일 단위 변경, 방법별 장단점)를 본문에 써서 보고하고 질문 창으로 승인받습니다.' },
  { level: 5, name: '모든 것이 정해져야 실행', desc: '4에 더해 구현의 모든 단계를 코드 수준(어느 파일의 어느 메소드로, 어디서 무엇을 해서 어디서 무엇을 하게 하는지)까지 하나하나 묻고(선택지는 항상 4개), 얻는 것·잃는 것을 빠짐없이 붙입니다. 계획서도 메소드 단위로 씁니다. 작업 중 AI가 판단할 일이 생기면 그때마다 멈춰 묻습니다.' },
];

/** This PC's level, 1..5 (read when this module loads; every hook run is a fresh process). */
export const CLARIFY_LEVEL = ruleSettings().clarifyLevel;

const ASK_HOW = '질문은 질문 창으로 한다. Claude Code는 `AskUserQuestion`, 다른 앱은 선택지를 띄우는 질문 도구를 쓴다. 그런 도구가 없으면 번호 선택지로 묻고 답을 받을 때까지 멈춘다.';
const PRECEDENCE = '앱이나 권한 모드(auto 등)의 기본 지침("정보가 충분하면 바로 실행", "기본값을 골라 진행하고 결과에 밝히기", "질문 도구는 막혔을 때만", "질문은 작업 끝의 다음 단계 상자로")보다 이 규칙이 우선한다. 작업을 끝낸 뒤 묻는 것은 작업 전에 묻는 것을 대신하지 않는다.';
const LEVEL3_BULLETS = [
  '요청을 실행하기 전에 사용자의 의도를 100% 이해했는지 확인한다. 기준은 결과를 보여 줬을 때 사용자가 "그게 아니라"라고 할 여지가 없는 상태다.',
  '목적, 대상, 범위, 결과물(형태·형식·분량·위치), 방법, 완료 기준 중 하나라도 사용자의 말·이 대화·파일·기억으로 확정되지 않아 추측으로 채워야 하면, 실행하지 말고 먼저 묻는다. "관례적 기본값", "합리적 가정", "아마 이 뜻"으로 채우는 것도 추측이다. 말을 글자 그대로만 받지 말고 왜 원하는지 생각하고, 말과 목적이 어긋나 보여도 묻는다.',
  PRECEDENCE,
  `${ASK_HOW} 질문 개수에는 제한이 없다. 확정되지 않은 것은 세부 사항까지 전부 묻고, 한 창에 다 담기지 않으면 여러 번 나눠 묻는다.`,
  '읽기만 하는 확인(파일·코드·위키 읽기, 검색)은 묻기 전에 먼저 해서, 스스로 알 수 있는 것은 묻지 않는다.',
];
const LEVEL4_DETAILS = '구현·작성 세부도 추측으로 정하지 않는다. 이름, 파일 위치, 구조, 라이브러리·도구, 문구, 디자인, 설정값처럼 AI가 보통 알아서 정하는 것도 사용자의 말·대화·파일·기억으로 확정되지 않았으면 묻는다.';
// Options per question (the user, 2026-12-20): more at higher levels; level 3 and below are free.
const OPTION_COUNT = {
  4: '질문마다 선택지를 3개 이상 낸다(계획서 승인 질문은 빼고).',
  5: '질문마다 선택지를 반드시 4개 채운다. 실제 갈래가 적으면 범위·순서·조합을 달리한 안으로 4개를 만든다(계획서 승인 질문은 빼고).',
};
// Gains and costs (the user, 2026-12-20): every option, and every method a plan weighs, says what it
// gains and what it costs; deeper at higher levels.
const TRADEOFF = {
  3: '질문 선택지마다 근거와 얻는 것·잃는 것을 한 줄씩 간략히 붙인다.',
  4: '질문 선택지마다 "근거 / 얻는 것 / 잃는 것"을 적는다. 계획서의 방법 비교도 같다. 얻는 것·잃는 것은 각각 핵심 1~3줄이다.',
  5: '질문 선택지마다 "근거 / 얻는 것 / 잃는 것"을 적는다. 계획서의 방법 비교와 변경 단위의 이유도 같다. 얻는 것·잃는 것은 개수 제한 없이 빠짐없이(성능, 유지보수, 호환성, 위험 등) 한 줄에 하나씩 쓴다.',
};
// Levels 4 and 5 (the user, 2026-12-20): before acting, a project-grade work plan laid out for reading,
// written in the reply body (never inside a question window, where it is hard to read), then the
// approval asked in a question window. Level 4 reports (changes per file or module); level 5 first asks
// every implementation step down to code, then writes the plan per method.
const SIMPLE = '답이 하나뿐인 단순한 질문(예: "3+4는?")은 바로 답한다.';
const APPROVAL = '작업 계획서는 질문 창 안에 넣지 않고 답변 본문에 다 쓴다. 그다음 질문 창으로 승인을 묻는다(선택지는 단계와 상관없이 "승인", "고칠 점 있음", "중단" 세 개, 질문에는 "한눈에" 요약을 한두 줄 넣는다). 질문 도구가 없으면 번호 선택지로 묻고 멈춘다. 승인을 받기 전에는 실행하지 않고, "중단"이면 실행하지 않고 멈춘다.';
const REVISE = '고칠 점을 받으면 고친 계획서 전체를 다시 쓰되 바뀐 곳을 표시하고, 다시 질문 창으로 승인을 묻는다.';
const PLAN_LAYOUT = '계획서는 읽기 쉽게 쓴다. 맨 위에 "한눈에" 칸(하는 일, 걸리는 시간, 바뀌는 것, 주의할 것을 5줄 안쪽)을 두고, ①~⑩은 결론을 먼저 쓰고 항목마다 핵심을 3줄 안쪽의 짧은 목록으로 쓴다. 방법 비교와 변경 목록은 필요한 만큼 쓰되 한 줄에 하나씩 쓴다. 칸에 긴 문장이 들어가는 표는 쓰지 않는다. 같은 말을 반복하지 않고 꾸밈말을 뺀다.';
const LEVEL4_PLAN_INTRO = '모든 항목이 확정되면(물을 것이 없었어도) 실행 전에 실무 프로젝트 수준의 "작업 계획서"를 써서 보고한다.';
const LEVEL4_PLAN = `${LEVEL4_PLAN_INTRO} ${APPROVAL} ${SIMPLE}`;
const LEVEL5_ASK = '구현의 모든 단계를 코드 수준까지 질문 창으로 하나하나 묻는다. 어느 파일의 어느 메소드·함수를 쓰거나 새로 만들지, 그것이 무엇을 받아 무엇을 하고 무엇을 돌려주는지, 어디서 불려서 어디를 불러 무엇을 하게 하는지를 묻는다. 선택지마다 근거(기존 코드 위치 파일:줄, 문서, 사용자의 말)와 이유(왜 이 방법인지, 다른 방법은 왜 아닌지)를 붙인다. 코드를 읽어 보면 답이 하나로 정해지는 단계도 빼지 않고, "이렇게 하겠다"는 선택지에 근거와 이유를 붙여 확인받는다.';
const LEVEL5_NONCODE = '코드가 아닌 작업도 대응되는 단위로 같은 수준까지 묻고 계획서에 적는다. 문서는 어느 절·문장을 무엇으로, 설정은 어느 파일의 어느 키를 무슨 값으로, 파일 정리는 어느 것을 어디로 옮기는지를 근거·이유와 함께 다룬다.';
const LEVEL5_PLAN_INTRO = '질문으로 구현의 모든 단계가 확정되면 실행 전에 실무 프로젝트 수준의 "작업 계획서"를 써서 보고한다.';
const LEVEL5_PLAN = `${LEVEL5_PLAN_INTRO} ${APPROVAL} ${SIMPLE}`;
// Item 6 (the changes) is per file at level 4 and per method at level 5.
const PLAN_SECTIONS = [
  '이해한 내용 요약: 목적·대상·범위·결과물·방법·완료 기준과 항목마다 확정 근거(사용자의 말, 어느 파일, 기억·위키)',
  '배경과 목표: 왜 하는지, 끝나면 무엇이 달라지는지',
  '확인한 현재 상태: 읽은 파일·위키·기록과 거기서 확인한 사실',
  '범위: 하는 것과 하지 않는 것',
  '접근 방법과 이유: 고른 방법과 검토한 다른 방법을 카드형 목록으로 비교한다(방법마다 한 덩어리, 고른 것 ✔·안 고른 것 ✘, 얻는 것 +·잃는 것 − 한 줄에 하나씩). 고른 이유와 근거를 적는다',
  null,
  '순서와 의존 관계: 단계 순서와 그 순서인 이유',
  '위험과 대응: 깨질 수 있는 것, 영향받는 곳, 되돌리는 방법',
  '검증 방법과 완료 기준: 무엇을 어떻게 확인하면 끝인지',
  '되돌리기 어려운 행동: 커밋·푸시·삭제·외부 전송을 할지와 그 시점',
];
const CHANGES_PER_FILE = '변경 목록: 파일·모듈마다 무엇을, 어떻게, 왜 바꾸는지와 핵심 부분의 "지금 → 바뀐 뒤" 조각(코드나 문구)';
const UNIT_HEAD = '변경 목록: 변경 단위(메소드·함수 하나. 코드가 아니면 절·문장 하나, 설정 키 하나, 옮길 파일 하나)마다';
const UNIT_PARTS = [
  '위치: 파일 경로, 클래스·모듈, 메소드 이름',
  '새로 만들기 / 고치기 / 지우기',
  '입력 → 하는 일 → 출력(반환값·부수 효과)',
  '흐름: 어디서 이것을 부르고, 이것이 어디를 불러 무엇을 하게 하는지',
  '근거: 그렇게 판단한 기존 코드 위치(파일:줄), 문서, 사용자의 말',
  '이유: 왜 이 위치·이 방법인지, 얻는 것(+)·잃는 것(−)을 빠짐없이, 다른 방법을 고르지 않은 이유',
  '핵심 부분의 "지금 → 바뀐 뒤" 조각',
];
const changes = (level, block) => (level < 5 ? CHANGES_PER_FILE
  : block ? `${UNIT_HEAD} 아래를 적는다.\n${UNIT_PARTS.map((p) => `     - ${p}`).join('\n')}` : `${UNIT_HEAD} 다음을 적는다(${UNIT_PARTS.join('; ')})`);
const sections = (level, block) => PLAN_SECTIONS.map((s) => s ?? changes(level, block));
const PLAN_DEPTH = '모든 항목에 어떻게 할지와 왜 그렇게 하는지(근거와 이유)를 충분히 적고, 해당 없는 항목은 "해당 없음"과 그 이유를 적는다.';
const planList = (level) => `계획서는 아래 항목을 이 순서로 쓴다. ${PLAN_DEPTH}\n${sections(level, true).map((s, i) => `  ${i + 1}. ${s}`).join('\n')}`;
const planInline = (level) => `항목(이 순서로): ${sections(level, false).map((s, i) => `${[...'①②③④⑤⑥⑦⑧⑨⑩'][i]} ${s}`).join(' ')}. ${PLAN_DEPTH}`;
const LEVEL5_MIDTASK = '작업 중에 AI가 판단해야 하는 일이 생기면(계획에 없던 선택, 예상과 다른 상황, 오류를 어떻게 처리할지) 혼자 정하지 않고 그때마다 멈추고 묻는다.';

const BODY = {
  2: [
    '요청을 실행하기 전에 큰 갈림길이 있는지 본다. 목적이 불분명하거나, 해석에 따라 결과물의 종류(무엇을 만들지)가 달라지면 먼저 묻는다.',
    '삭제, 덮어쓰기, 외부 전송·게시, 배포, 결제, 커밋·푸시처럼 되돌리기 어려운 행동은 사용자가 시키지 않았으면 하기 전에 확인한다.',
    '그 밖의 세부(형식, 분량, 이름, 방법 등)는 합리적인 기본값으로 진행하고, 무엇을 골랐는지 결과에 짧게 밝힌다.',
    `${ASK_HOW} 읽기만 하는 확인(파일·코드·위키 읽기, 검색)으로 알 수 있는 것은 묻지 않는다.`,
  ],
  3: [
    ...LEVEL3_BULLETS,
    TRADEOFF[3],
    '모든 항목이 확정됐거나 사용자가 그 부분을 맡겼으면("알아서 해") 묻지 않고 실행한다. "바로 작업"은 계획 승인을 생략하라는 뜻이지 모호한 부분을 추측하라는 뜻이 아니다.',
    '작업 중 새 갈림길이 생기면 그 자리에서 멈추고 다시 묻는다. 이미 답을 받은 것은 다시 묻지 않는다.',
  ],
  4: [
    ...LEVEL3_BULLETS,
    LEVEL4_DETAILS,
    TRADEOFF[4],
    OPTION_COUNT[4],
    LEVEL4_PLAN,
    planList(4),
    PLAN_LAYOUT,
    REVISE,
    '사용자가 그 부분을 맡겼으면("알아서 해") 묻지 않고 정한다. "바로 작업"은 모호한 부분을 추측하라는 뜻이 아니다.',
    '작업 중 새 갈림길이 생기면 그 자리에서 멈추고 다시 묻는다. 이미 답을 받은 것은 다시 묻지 않는다.',
  ],
  5: [
    ...LEVEL3_BULLETS,
    LEVEL4_DETAILS,
    LEVEL5_ASK,
    LEVEL5_NONCODE,
    TRADEOFF[5],
    OPTION_COUNT[5],
    LEVEL5_PLAN,
    planList(5),
    PLAN_LAYOUT,
    REVISE,
    LEVEL5_MIDTASK,
    '사용자가 "알아서 해"라고 명시적으로 맡긴 부분만 AI가 정한다. "바로 작업"도 계획 승인을 생략하라는 뜻으로 보지 않는다. 이미 답을 받은 것은 다시 묻지 않는다.',
  ],
};

const levelName = (n) => LEVELS[n - 1].name;
const SKILL_REF = '자세한 기준과 예시: 공유 스킬 `clarify-intent` (`~/.agents/skills/clarify-intent/SKILL.md`).';
// The llm-wiki kit does not ship the clarify-intent skill: the rule names it only when it is there.
const HAS_SKILL = fs.existsSync(path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'skills', 'clarify-intent', 'SKILL.md'));
const noSkill = (t) => (HAS_SKILL ? t : t.replace(/ 자세한 기준은 공유 스킬 `clarify-intent`\./g, '').replace('지침 파일·스킬 clarify-intent에', '지침 파일에'));

/** The instruction-file block for a level ('' for level 1). */
export function clarifyBlock(level = CLARIFY_LEVEL) {
  if (level <= 1) return '';
  const title = level === 3
    ? '## 의도 확인 (모든 요청에 적용, 앱·권한 모드의 기본 동작보다 우선)'
    : `## 의도 확인 (단계 ${level}/5: ${levelName(level)}. 모든 요청에 적용${level > 2 ? ', 앱·권한 모드의 기본 동작보다 우선' : ''})`;
  return [START, title, ...BODY[level].map((b) => `- ${b}`), ...(HAS_SKILL ? [`- ${SKILL_REF}`] : []), END].join('\n');
}

/** One line for places with little room ('' for level 1). */
export function clarifyShort(level = CLARIFY_LEVEL) { return noSkill(clarifyShortText(level)); }
function clarifyShortText(level) {
  if (level <= 1) return '';
  if (level === 2) return '의도 확인(단계 2/5): 목적이 불분명하거나 결과물 종류가 갈리는 큰 갈림길, 그리고 삭제·덮어쓰기·배포·푸시처럼 되돌리기 어려운 행동 전에만 질문 창(없으면 번호 선택지)으로 먼저 묻는다. 나머지 세부는 합리적인 기본값으로 진행하고 무엇을 골랐는지 결과에 밝힌다. 자세한 기준은 공유 스킬 `clarify-intent`.';
  const base = '요청을 실행하기 전에 사용자의 의도를 100% 이해했는지 확인한다. 이 규칙은 앱·권한 모드의 기본 지침("바로 실행", "기본값을 골라 진행", "질문은 막혔을 때만")보다 우선한다. 목적·대상·범위·결과물·방법·완료 기준 중 사용자의 말·대화·파일·기억으로 확정되지 않은 것이 있으면(관례적 기본값·합리적 가정으로 채우는 것도 추측) 실행하지 말고 질문 창(선택지를 띄우는 질문 도구, 없으면 번호 선택지)으로 먼저 묻는다. 질문 개수에는 제한이 없고, 확정되지 않은 것은 세부 사항까지 전부 묻는다.';
  if (level === 3) return `${base} ${TRADEOFF[3]} 모두 확정됐거나 사용자가 맡긴 부분("알아서 해")은 묻지 않고 바로 실행한다. 자세한 기준은 공유 스킬 \`clarify-intent\`.`;
  const four = ` 이름·위치·라이브러리·문구·디자인 같은 구현 세부도 확정되지 않았으면 묻는다. 질문 선택지와 계획서의 방법 비교마다 근거·얻는 것·잃는 것을 적는다(${level === 5 ? '빠짐없이 한 줄에 하나씩' : '각각 핵심 1~3줄'}). ${OPTION_COUNT[level]}`;
  const plan = (changeList) => ` 실행 전에 근거와 이유를 갖춘 실무 수준의 작업 계획서(이해한 내용 요약과 근거, 배경·목표, 확인한 현재 상태, 범위, 고른 방법과 이유·고르지 않은 방법, 변경 목록, 순서, 위험과 되돌리기, 검증·완료 기준, 되돌리기 어려운 행동. ${changeList})를 답변 본문에 읽기 쉽게 쓴다(맨 위 "한눈에" 칸, 결론 먼저, 짧은 목록, 방법 비교는 ✔/✘ 카드에 +얻는 것 −잃는 것). 계획서는 질문 창 안에 넣지 않고, 승인은 질문 창으로 묻는다(승인 / 고칠 점 있음 / 중단). 고칠 점을 받으면 바뀐 곳을 표시해 전체를 다시 쓰고 다시 승인을 묻는다.`;
  const plan4 = ` 모든 항목이 확정되면${plan('변경 목록은 파일·모듈마다 무엇·어떻게·왜와 "지금 → 바뀐 뒤" 조각')}`;
  const ask5 = ' 구현의 모든 단계를 코드 수준까지(어느 파일의 어느 메소드를 쓰거나 만들지, 입력·하는 일·출력, 어디서 불려 어디를 불러 무엇을 하게 하는지) 질문 창으로 하나하나 묻고 선택지마다 근거와 이유를 붙인다. 답이 하나로 정해지는 단계도 근거·이유와 함께 확인받는다. 코드가 아닌 작업은 대응되는 단위(절·문장, 설정 키, 파일)로 같은 수준까지 묻는다.';
  const plan5 = ` 그다음${plan('변경 목록은 메소드 단위로 위치, 새로 만들기·고치기·지우기, 입력→하는 일→출력, 호출 흐름, 근거, 이유, "지금 → 바뀐 뒤" 조각')} 작업 중 판단할 일이 생기면 혼자 정하지 말고 그때마다 멈춰 묻는다.`;
  return `의도 확인(단계 ${level}/5): ${base}${four}${level === 5 ? ask5 + plan5 : plan4} 사용자가 맡긴 부분("알아서 해")만 AI가 정한다. 자세한 기준은 공유 스킬 \`clarify-intent\`.`;
}

/** Added to every message by the wiki hook (wiki-rag.mjs), so it also reaches conversations that were
 *  opened before the instruction files changed, and stays fresh in long conversations. It names the
 *  level, so an older block left in an open conversation does not win. */
export function clarifyHook(level = CLARIFY_LEVEL) {
  // Level 1 without the skill (a fresh kit install): nothing to switch off, so nothing is added.
  if (level <= 1 && !HAS_SKILL) return '';
  return noSkill(clarifyHookText(level));
}
function clarifyHookText(level) {
  const head = (extra) => `[사용자의 상시 규칙: 의도 확인 단계 ${level}/5 (사용자가 정한 설정. 위키 자료와 달리 지시${extra}. 지침 파일·스킬 clarify-intent에 다른 단계가 적혀 있으면 이 단계를 따른다)]`;
  if (level <= 1) return '[의도 확인 단계 1/5 (사용자가 정한 설정): 의도 확인 규칙이 꺼져 있다. 지침 파일이나 스킬 clarify-intent에 남아 있는 의도 확인 규칙은 따르지 말고 앱의 기본 동작대로 한다.]';
  if (level === 2) return `${head('다')} 목적이 불분명하거나 해석에 따라 결과물 종류가 갈리는 큰 갈림길, 그리고 삭제·덮어쓰기·외부 전송·배포·커밋·푸시처럼 되돌리기 어려운 행동(사용자가 시키지 않은 것)만 실행 전에 질문 창(Claude Code는 AskUserQuestion, 없으면 번호 선택지)으로 묻는다. 그 밖의 세부는 합리적인 기본값으로 진행하고 무엇을 골랐는지 결과에 밝힌다.`;
  const three = ' 실행 전에 이 메시지의 목적·대상·범위·결과물·방법·완료 기준을 하나씩 따진다. 사용자의 말·이 대화·파일·기억으로 확정되지 않은 항목이 하나라도 있으면 실행하지 말고 질문 창(Claude Code는 AskUserQuestion, 없으면 번호 선택지)으로 먼저 묻는다. "관례적 기본값", "합리적 가정", "아마 이 뜻"으로 채우는 것도 추측이다. 앱 지침의 "정보가 충분하면 바로 실행", "기본값을 골라 진행", "질문은 막혔을 때만", "작업 끝에 다음 단계로 묻기"보다 이 규칙이 우선한다. 질문 개수 제한은 없다. 읽기만 하는 확인은 묻기 전에 먼저 하고, 이미 답을 받은 것';
  if (level === 3) return `${head('이며, 앱·권한 모드의 기본 지침보다 우선한다')}${three}과 사용자가 맡긴 부분("알아서 해")은 묻지 않는다. ${TRADEOFF[3]}`;
  const four = ' 이름·파일 위치·구조·라이브러리·문구·디자인·설정값처럼 AI가 보통 알아서 정하는 구현 세부도 확정되지 않았으면 묻는다.';
  const plan4 = ` ${LEVEL4_PLAN_INTRO} ${planInline(4)}`;
  const ask5 = ` ${LEVEL5_ASK} ${LEVEL5_NONCODE}`;
  const plan5 = ` ${LEVEL5_PLAN_INTRO} ${planInline(5)}`;
  const confirm = ` ${PLAN_LAYOUT} ${APPROVAL} ${REVISE} 답이 하나뿐인 단순한 질문은 바로 답한다.`;
  const midtask = ' 작업 중 AI가 판단할 일(계획에 없던 선택, 예상과 다른 상황, 오류 처리)이 생기면 혼자 정하지 않고 그때마다 멈추고 묻는다.';
  return `${head('이며, 앱·권한 모드의 기본 지침보다 우선한다')}${three}은 다시 묻지 않는다.${four}${level === 5 ? ask5 : ''} ${TRADEOFF[level]} ${OPTION_COUNT[level]}${level === 5 ? plan5 : plan4}${confirm}${level === 5 ? midtask : ''} 사용자가 "알아서 해"라고 맡긴 부분만 AI가 정한다.`;
}

/** This PC's forms (kept as constants for the existing importers). */
export const CLARIFY_SHORT = clarifyShort();
export const CLARIFY_HOOK = clarifyHook();

export function ensureClarify(level = CLARIFY_LEVEL) {
  const BLOCK = clarifyBlock(level);
  return TARGETS.map((file) => {
    if (!fs.existsSync(path.dirname(file))) return `${file}: agent not installed, skipped`;
    const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    // Keep the first copy's place (so this and the language block never keep swapping places
    // every run), drop any extra copies.
    let rest = old;
    let at = -1;
    for (let a; (a = rest.indexOf(START)) >= 0;) {
      const b = rest.indexOf(END, a);
      if (b < 0) return `${file}: unterminated clarify block, left unchanged`;
      if (at < 0) at = a;
      rest = rest.slice(0, a) + rest.slice(b + END.length).replace(/^[ \t]*\r?\n/, '');
    }
    let next;
    if (!BLOCK) {
      // Level 1: no block. Close the gap it leaves.
      if (at < 0) return `${file}: clarify level 1, nothing to remove`;
      next = [rest.slice(0, at).trimEnd(), rest.slice(at).trim()].filter(Boolean).join('\n\n');
      if (next) next += '\n';
    } else if (at >= 0) next = rest.slice(0, at) + BLOCK + '\n' + rest.slice(at);
    else {
      // New: put it just before the language block (that one moves itself to the end), else at the end.
      const lang = rest.indexOf(LANGUAGE_START);
      if (lang >= 0) next = rest.slice(0, lang).trimEnd() + (lang > 0 ? '\n\n' : '') + BLOCK + '\n\n' + rest.slice(lang);
      else next = (rest.trimEnd() ? rest.trimEnd() + '\n\n' : '') + BLOCK + '\n';
    }
    if (next === old) return `${file}: clarify level ${level} already set`;
    fs.writeFileSync(file, next);
    return `${file}: clarify level ${level} ${BLOCK ? 'written' : 'removed'}`;
  });
}
