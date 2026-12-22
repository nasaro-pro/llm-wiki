// Hook: adds the user's answer-format rules (lib/agent-format.mjs) to every user message.
// A hook entry of its own, next to the wiki hook (wiki-rag.mjs), so the rules do not share that
// hook's size budget with the wiki context. Registered by install-rag-hooks.mjs:
//   Claude Code, Codex  UserPromptSubmit    Gemini CLI  BeforeAgent    Antigravity  PreInvocation
//   node format-hook.mjs --agent claude|codex|gemini|antigravity
// Writes nothing (or {} for Antigravity) when there are no rules or on any error, so the agent
// always goes on.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { firstRun } from './lib/hook-once.mjs';

const agent = process.argv[process.argv.indexOf('--agent') + 1] || 'claude';
const ag = agent === 'antigravity';
const STATE = path.join(os.homedir(), '.agents', 'state');

async function readStdin() {
  let s = '';
  for await (const c of process.stdin) s += c;
  try { return JSON.parse(s || '{}'); } catch { return {}; }
}

// Antigravity has no per-prompt event: PreInvocation runs before every model call (several per user
// message when tools run) and what it adds stays in the conversation, so answer only the first call
// after a new user message. Own state file, so the wiki hook's bookkeeping does not interfere.
function newAntigravityMessage(e, prompt) {
  if (!prompt.trim()) return false;
  const file = path.join(STATE, 'format-hook-antigravity-seen.json');
  let seen = {};
  try { seen = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  const id = String(e.conversationId || 'none');
  const h = createHash('sha1').update(prompt).digest('hex');
  if (seen[id]?.h === h) return false;
  seen[id] = { h, at: Date.now() };
  const keep = Object.entries(seen).sort((a, b) => b[1].at - a[1].at).slice(0, 300);
  try { fs.mkdirSync(STATE, { recursive: true }); fs.writeFileSync(file, JSON.stringify(Object.fromEntries(keep))); } catch { /* still answer this one */ }
  return true;
}

let out = '';
try {
  const e = await readStdin();
  const event = String(e.hook_event_name || e.hookEventName || e.event || '');
  const prompt = String(e.prompt ?? e.user_prompt ?? e.input ?? e.lastUserInput ?? '');
  const due = ag ? /preinvocation/i.test(event) && newAntigravityMessage(e, prompt) : /prompt|beforeagent/i.test(event) && firstRun('format', e);
  if (due) {
    const { FORMAT_HOOK } = await import('./lib/agent-format.mjs');
    if (FORMAT_HOOK) {
      out = ag
        ? JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: FORMAT_HOOK } }] })
        : JSON.stringify({ hookSpecificOutput: { hookEventName: agent === 'gemini' ? 'BeforeAgent' : event, additionalContext: FORMAT_HOOK } });
    }
  }
} catch (err) {
  if (process.env.WIKI_RAG_DEBUG) console.error(err);
}
if (out) process.stdout.write(out);
else if (ag) process.stdout.write('{}');   // Antigravity reads JSON every time; {} lets the call go on unchanged
