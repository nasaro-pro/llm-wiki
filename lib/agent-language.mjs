// Puts one "answer in Korean" block into every agent's global instruction file, so Claude Code
// (both the PC login and Orca's managed profile, which imports ~/.claude/CLAUDE.md), Codex, Gemini,
// OpenCode and Copilot all reply in Korean. Only the text between the markers is ever touched.
// The setting rules.korean (lib/config.mjs; the dashboard's 설정 screen, per PC; off by default in this kit) turns it off: then the
// block is taken out, and app-links.mjs / wiki-mcp.mjs leave out their Korean line too.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ruleSettings } from './config.mjs';

/** Whether the Korean reply rule is on for this PC (read when this module loads). */
export const KOREAN_ON = ruleSettings().korean;

const START = '<!-- ai-hub:language:start -->';
const END = '<!-- ai-hub:language:end -->';
const BLOCK = `${START}
## 응답 언어
- 사용자에게 쓰는 모든 글(답변, 설명, 진행 상황, 질문, 요약, 계획)은 한국어로 쓴다. 사용자가 영어로 물어도 한국어로 답한다. 사용자가 다른 언어를 직접 요청할 때만 예외다.
- 코드, 명령어, 파일 경로, 에러 원문, 라이브러리·제품 이름은 원래 표기 그대로 둔다. 코드 주석과 커밋 메시지는 그 저장소에서 쓰던 언어를 따른다.
${END}`;

const HOME = os.homedir();
export const TARGETS = [
  path.join(HOME, '.claude', 'CLAUDE.md'),
  path.join(HOME, '.codex', 'AGENTS.md'),
  path.join(HOME, '.gemini', 'GEMINI.md'),
  path.join(HOME, '.config', 'opencode', 'AGENTS.md'),
  path.join(HOME, '.copilot', 'copilot-instructions.md'),
];

export function ensureKorean() {
  return TARGETS.map((file) => {
    if (!fs.existsSync(path.dirname(file))) return `${file}: agent not installed, skipped`;
    const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    // Remove every copy of the block (plain string search, no regex escaping to get wrong), add one.
    let rest = old;
    for (let a; (a = rest.indexOf(START)) >= 0;) {
      const b = rest.indexOf(END, a);
      if (b < 0) return `${file}: unterminated Korean block, left unchanged`;
      rest = rest.slice(0, a).trimEnd() + '\n' + rest.slice(b + END.length).replace(/^[ \t]*\r?\n/, '');
    }
    rest = rest.trimEnd();
    const next = KOREAN_ON ? (rest ? rest + '\n\n' : '') + BLOCK + '\n' : rest ? rest + '\n' : '';
    if (next === old) return `${file}: Korean ${KOREAN_ON ? 'already set' : 'rule off, nothing to remove'}`;
    fs.writeFileSync(file, next);
    return `${file}: Korean reply rule ${KOREAN_ON ? 'written' : 'removed'}`;
  });
}
