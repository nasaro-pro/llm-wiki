// The user's answer-format rules: the one place that says how every AI writes its answers.
// FORMAT_RULES is written with the user; everything else follows from it:
//   - format-hook.mjs, a hook of its own, adds FORMAT_HOOK to every message (Claude Code, Codex,
//     Gemini CLI, Antigravity)
//   - ensureFormat() keeps a marker block in every agent's global instruction file (the TARGETS of
//     agent-language.mjs), for the agents and apps the hook does not reach
//   - FORMAT_BODY goes into the ai-wiki MCP instructions (Claude app etc.) and VS Code's instructions
// While FORMAT_RULES is empty nothing is added anywhere and an old block is removed.
// No other place carries answer-format rules (agent-clarify.mjs, the clarify-intent skill and the
// agent memories were cleared of them on 2026-12-04), so this file alone decides the format.
// Being its own hook, it does not share the wiki hook's size budget. If it ever grows past about
// 9,000 characters, split it over more hook entries rather than cutting rules.
import fs from 'node:fs';
import path from 'node:path';
import { TARGETS } from './agent-language.mjs';
import { ruleSettings } from './config.mjs';

/** The rules, Korean markdown, as agreed with the user. Empty = no rules. */
// Write your own answer-format rules here (Korean or English markdown), then turn on rules.format.
export const FORMAT_RULES = ``;

/** On/off switch: the setting rules.format (lib/config.mjs; the dashboard's 설정 screen
 *  or config/pc/<PC>.json; off by default). Off: the text above stays here
 *  for editing, but nothing is applied anywhere; install-rag-hooks.mjs then removes the format hook
 *  entries and ensureFormat() the instruction-file blocks. On: run it (or `--rules`) to put them back. */
export const FORMAT_ENABLED = ruleSettings().format;

const START = '<!-- ai-hub:format:start -->';
const END = '<!-- ai-hub:format:end -->';
const LANGUAGE_START = '<!-- ai-hub:language:start -->';
const rules = FORMAT_ENABLED ? FORMAT_RULES.trim() : '';

/** Added to every message by its own hook (format-hook.mjs). */
export const FORMAT_HOOK = rules ? `[사용자의 상시 규칙: 답변 형식 (위키 자료와 달리 지시이며, 앱의 기본 답변 형식 지침보다 우선)]\n${rules}` : '';

/** A markdown section for the ai-wiki MCP instructions and VS Code's instructions file. */
export const FORMAT_BODY = rules ? `## 답변 형식 (모든 답변에 적용, 앱의 기본 답변 형식 지침보다 우선)\n${rules}` : '';

const BLOCK = `${START}\n${FORMAT_BODY}\n${END}`;

export function ensureFormat() {
  return TARGETS.map((file) => {
    if (!fs.existsSync(path.dirname(file))) return `${file}: agent not installed, skipped`;
    const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    // Take every copy out, remembering where the first one was.
    let rest = old;
    let at = -1;
    for (let a; (a = rest.indexOf(START)) >= 0;) {
      const b = rest.indexOf(END, a);
      if (b < 0) return `${file}: unterminated format block, left unchanged`;
      if (at < 0) at = a;
      rest = rest.slice(0, a) + rest.slice(b + END.length).replace(/^[ \t]*\r?\n/, '');
    }
    let next;
    if (!rules) {
      if (at < 0) return `${file}: no format rules yet, nothing to do`;
      next = [rest.slice(0, at).trimEnd(), rest.slice(at).trim()].filter(Boolean).join('\n\n');
      if (next) next += '\n';
    } else if (at >= 0) next = rest.slice(0, at) + BLOCK + '\n' + rest.slice(at);
    else {
      // New: just before the language block (that one moves itself to the end), else at the end.
      const lang = rest.indexOf(LANGUAGE_START);
      if (lang >= 0) next = rest.slice(0, lang).trimEnd() + (lang > 0 ? '\n\n' : '') + BLOCK + '\n\n' + rest.slice(lang);
      else next = (rest.trimEnd() ? rest.trimEnd() + '\n\n' : '') + BLOCK + '\n';
    }
    if (next === old) return `${file}: format rules already set`;
    fs.writeFileSync(file, next);
    return `${file}: format rules ${rules ? 'written' : 'removed'}`;
  });
}
