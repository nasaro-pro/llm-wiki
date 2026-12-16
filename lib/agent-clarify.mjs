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
//   3  the rule as written on 2026-11-26/27: anything not settled is asked first (unchanged text)
//   4  3 + implementation details too, and a summary of the understanding confirmed before acting
//   5  4 + the whole plan approved before acting, and every judgement call mid-task asked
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
  { level: 3, name: '확정 안 된 것은 묻기', desc: '지금까지의 규칙입니다. 목적·대상·범위·결과물·방법·완료 기준 중 확정 안 된 것이 있으면 먼저 묻습니다. 관례적 기본값도 추측으로 봅니다.' },
  { level: 4, name: '세부까지 묻고 요약 확인', desc: '3에 더해 이름·위치·라이브러리·문구·디자인처럼 AI가 보통 알아서 정하는 세부도 묻고, 실행 전에 이해한 내용을 요약해 확인받습니다.' },
  { level: 5, name: '모든 것이 정해져야 실행', desc: '4에 더해 실행 전에 전체 계획을 승인받고, 작업 중 AI가 판단할 일이 생기면 혼자 정하지 않고 그때마다 멈춰 묻습니다.' },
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
const LEVEL4_EXTRA = [
  '구현·작성 세부도 추측으로 정하지 않는다. 이름, 파일 위치, 구조, 라이브러리·도구, 문구, 디자인, 설정값처럼 AI가 보통 알아서 정하는 것도 사용자의 말·대화·파일·기억으로 확정되지 않았으면 묻는다.',
  '질문으로 모든 항목이 확정되면, 실행 전에 이해한 내용(목적·대상·범위·결과물·방법·완료 기준)을 요약해 질문 창으로 확인받는다. 답이 하나뿐인 단순한 질문(예: "3+4는?")은 바로 답한다.',
];
const LEVEL5_EXTRA = [
  '실행 전에 전체 계획(바꿀 파일과 내용, 순서, 만들 결과물, 검증 방법)을 보여 주고 승인을 받은 뒤에만 실행한다.',
  '작업 중에 AI가 판단해야 하는 일이 생기면(계획에 없던 선택, 예상과 다른 상황, 오류를 어떻게 처리할지) 혼자 정하지 않고 그때마다 멈추고 묻는다.',
];

const BODY = {
  2: [
    '요청을 실행하기 전에 큰 갈림길이 있는지 본다. 목적이 불분명하거나, 해석에 따라 결과물의 종류(무엇을 만들지)가 달라지면 먼저 묻는다.',
    '삭제, 덮어쓰기, 외부 전송·게시, 배포, 결제, 커밋·푸시처럼 되돌리기 어려운 행동은 사용자가 시키지 않았으면 하기 전에 확인한다.',
    '그 밖의 세부(형식, 분량, 이름, 방법 등)는 합리적인 기본값으로 진행하고, 무엇을 골랐는지 결과에 짧게 밝힌다.',
    `${ASK_HOW} 읽기만 하는 확인(파일·코드·위키 읽기, 검색)으로 알 수 있는 것은 묻지 않는다.`,
  ],
  3: [
    ...LEVEL3_BULLETS,
    '모든 항목이 확정됐거나 사용자가 그 부분을 맡겼으면("알아서 해") 묻지 않고 실행한다. "바로 작업"은 계획 승인을 생략하라는 뜻이지 모호한 부분을 추측하라는 뜻이 아니다.',
    '작업 중 새 갈림길이 생기면 그 자리에서 멈추고 다시 묻는다. 이미 답을 받은 것은 다시 묻지 않는다.',
  ],
  4: [
    ...LEVEL3_BULLETS,
    ...LEVEL4_EXTRA,
    '사용자가 그 부분을 맡겼으면("알아서 해") 묻지 않고 정한다. "바로 작업"은 모호한 부분을 추측하라는 뜻이 아니다.',
    '작업 중 새 갈림길이 생기면 그 자리에서 멈추고 다시 묻는다. 이미 답을 받은 것은 다시 묻지 않는다.',
  ],
  5: [
    ...LEVEL3_BULLETS,
    ...LEVEL4_EXTRA,
    ...LEVEL5_EXTRA,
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
  if (level === 3) return `${base} 모두 확정됐거나 사용자가 맡긴 부분("알아서 해")은 묻지 않고 바로 실행한다. 자세한 기준은 공유 스킬 \`clarify-intent\`.`;
  const four = ' 이름·위치·라이브러리·문구·디자인 같은 구현 세부도 확정되지 않았으면 묻고, 실행 전에 이해한 내용을 요약해 확인받는다.';
  const five = ' 실행 전에 전체 계획(바꿀 파일·내용·순서·검증)을 승인받고, 작업 중 판단할 일이 생기면 혼자 정하지 말고 그때마다 멈춰 묻는다.';
  return `의도 확인(단계 ${level}/5): ${base}${four}${level === 5 ? five : ''} 사용자가 맡긴 부분("알아서 해")만 AI가 정한다. 자세한 기준은 공유 스킬 \`clarify-intent\`.`;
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
  if (level === 3) return `${head('이며, 앱·권한 모드의 기본 지침보다 우선한다')}${three}과 사용자가 맡긴 부분("알아서 해")은 묻지 않는다.`;
  const four = ' 이름·파일 위치·구조·라이브러리·문구·디자인·설정값처럼 AI가 보통 알아서 정하는 구현 세부도 확정되지 않았으면 묻는다. 모든 항목이 확정되면 실행 전에 이해한 내용을 요약해 질문 창으로 확인받는다(답이 하나뿐인 단순한 질문은 바로 답한다).';
  const five = ' 실행 전에 전체 계획(바꿀 파일과 내용, 순서, 결과물, 검증 방법)을 보여 주고 승인받은 뒤에만 실행한다. 작업 중 AI가 판단할 일(계획에 없던 선택, 예상과 다른 상황, 오류 처리)이 생기면 혼자 정하지 않고 그때마다 멈추고 묻는다.';
  return `${head('이며, 앱·권한 모드의 기본 지침보다 우선한다')}${three}은 다시 묻지 않는다.${four}${level === 5 ? five : ''} 사용자가 "알아서 해"라고 맡긴 부분만 AI가 정한다.`;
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
