// The work-document rule (task-docs.mjs) for the agents and apps its hook does not reach. A marker block in
// the global instruction files of OpenCode and Copilot, and TASK_SHORT for VS Code's instructions
// (app-links.mjs) and the ai-wiki MCP instructions (Claude app chat, Cursor). The setting task.enabled
// (lib/config.mjs) turns it off: the block is then taken out. Agents with the hook get the rule with each
// message instead, so their instruction files stay as they are.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from './config.mjs';

export const TASK_ON = loadConfig().values['task.enabled'];
export const TASK_SHORT = TASK_ON ? '작업 문서가 대화에 자동으로 붙지 않는 앱이면, 작업(만들기·고치기·정하기)을 시작할 때와 다른 작업으로 바뀔 때 `ai-wiki` MCP의 `task_doc_find`로 그 작업의 문서를 찾아 이어서 한다. 없으면 알려 주는 원본 중 관련된 것만 최대 5개 읽고 `task_doc_save`로 새로 만든다. 새로 정한 것, 바꾼 것, 끝낸 일이 있으면 답을 마치기 전에 문서를 지금 상태로 고쳐 저장한다. 단순 질문과 조회에는 하지 않는다.' : '';

const START = '<!-- ai-hub:tasks:start -->';
const END = '<!-- ai-hub:tasks:end -->';
const HOME = os.homedir();
const TARGETS = [
  path.join(HOME, '.config', 'opencode', 'AGENTS.md'),
  path.join(HOME, '.copilot', 'copilot-instructions.md'),
];

export function ensureTasks() {
  return TARGETS.map((file) => {
    if (!fs.existsSync(path.dirname(file))) return `${file}: agent not installed, skipped`;
    const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const a = old.indexOf(START), b = old.indexOf(END);
    if ((a < 0) !== (b < 0) || b < a) return `${file}: unterminated work-document block, left unchanged`;
    const block = TASK_ON ? `${START}\n## 작업 문서\n- ${TASK_SHORT}\n${END}` : '';
    // In place when it is there; a new one goes first, since the other blocks keep themselves at the end.
    const next = a >= 0 ? old.slice(0, a) + (block || '') + (block ? old.slice(b + END.length) : old.slice(b + END.length).replace(/^\s+/, ''))
      : block ? `${block}\n${old ? `\n${old}` : ''}` : old;
    if (next === old) return `${file}: work-document rule ${TASK_ON ? 'already set' : 'off, nothing to remove'}`;
    fs.writeFileSync(file, next);
    return `${file}: work-document rule ${TASK_ON ? 'written' : 'removed'}`;
  });
}
