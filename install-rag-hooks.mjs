// Adds the AI-wiki retrieval hook (wiki-rag.mjs) to every agent whose hooks can inject context,
// without touching anything else in their settings. Safe to run again: an entry already there
// is left alone. Run by setup-this-pc.ps1 and by the 10-minute maintenance task, so a tool that
// rewrites its hook file (Orca manages the Codex/Gemini ones) gets the entry back.
//
//   Claude Code  ~/.claude/settings.json   UserPromptSubmit
//   Codex CLI    ~/.codex/hooks.json       UserPromptSubmit
//   Gemini CLI   ~/.gemini/settings.json   BeforeAgent (timeouts in ms)
//   Antigravity  ~/.gemini/config/hooks.json (app, CLI and IDE)   PreInvocation
//                (own format: named hooks; Orca keeps its "orca-status" hook in the same file)
// Each agent also gets the answer-format hook (format-hook.mjs) as a second, separate entry on the
// per-message event (UserPromptSubmit / BeforeAgent / PreInvocation), and the work-document hook
// (task-docs.mjs) as a third one; Claude Code also runs that one after a compaction (SessionStart,
// matcher "compact"). Each entry has its own size budget: a document can fill one by itself.
// Cursor and Copilot hooks cannot add context to a prompt; those agents use the ai-wiki skill.
//
//   node install-rag-hooks.mjs           everything (setup-this-pc.ps1, the 10-minute task)
//   node install-rag-hooks.mjs --rules   only the standing rules that follow the settings rules.*
//                                        (format hook entries, Korean / clarify / format blocks, app
//                                        instructions); the 10-minute task runs everything anyway

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOME = os.homedir();
const RAG = path.join(HOME, '.agents', 'wiki-rag.mjs').replace(/\\/g, '/');
const cmd = (agent) => `node --no-warnings "${RAG}" hook --agent ${agent}`;
const MARK = 'wiki-rag.mjs';
// The answer-format hook (format-hook.mjs) is a separate entry, so it has its own size budget.
const FORMAT_HOOK_FILE = path.join(HOME, '.agents', 'format-hook.mjs').replace(/\\/g, '/');
const fcmd = (agent) => `node --no-warnings "${FORMAT_HOOK_FILE}" --agent ${agent}`;
const FORMAT_MARK = 'format-hook.mjs';
// Off (FORMAT_ENABLED false in lib/agent-format.mjs): the format hook entries are taken out instead.
import { FORMAT_ENABLED } from './lib/agent-format.mjs';

function unmerge(file, events, mark) {
  if (!fs.existsSync(file)) return `${file}: not there, skipped`;
  let json;
  try { json = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return `${file}: not valid JSON, left alone`; }
  let removed = 0;
  for (const ev of events) {
    const list = json.hooks?.[ev];
    if (!Array.isArray(list)) continue;
    const keep = list.filter((g) => !JSON.stringify(g).includes(mark));
    removed += list.length - keep.length;
    if (keep.length) json.hooks[ev] = keep; else delete json.hooks[ev];
  }
  if (!removed) return `${file}: ${mark} hook not there`;
  save(file, json);
  return `${file}: removed ${removed} ${mark} hook(s)`;
}
// The work-document hook (task-docs.mjs); with the setting task.enabled off the hook itself stays silent.
const TASK_MARK = 'task-docs.mjs';
const TASK_HOOK_FILE = path.join(HOME, '.agents', TASK_MARK).replace(/\\/g, '/');
const tcmd = (agent) => `node --no-warnings "${TASK_HOOK_FILE}" hook --agent ${agent}`;
// Codex cuts a hook's text in the middle at 2,500 tokens (bytes / 4) unless its entry says otherwise. The wiki
// hook's text reaches about 3,200 (5,300 with the longest intent rule), a full work document about 7,000.
// Codex asks the person to approve an entry again when it changes, so both hooks use one roomy value.
const CODEX_LIMIT = { additionalContextLimit: 8000 };
const taskHook = (file, event, agent, timeout) => merge(file, [event], { type: 'command', command: tcmd(agent), timeout, ...(agent === 'codex' ? CODEX_LIMIT : {}) }, TASK_MARK);
const compactHook = (file) => merge(file, ['SessionStart'], { type: 'command', command: tcmd('claude'), timeout: 10 }, TASK_MARK, 'compact');
// Until 2026-12-22 the wiki hook also ran at session start (the folder's project page): take that out.
const noSessionStart = (file) => unmerge(file, ['SessionStart'], MARK);
const formatHook = (file, events, entry) => (FORMAT_ENABLED ? merge(file, events, entry, FORMAT_MARK) : unmerge(file, events, FORMAT_MARK));

function merge(file, events, entry, mark = MARK, matcher = '') {
  if (!fs.existsSync(path.dirname(file))) return `${file}: agent not installed, skipped`;
  let json = {};
  if (fs.existsSync(file)) {
    try { json = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return `${file}: not valid JSON, left alone`; }
  }
  json.hooks ??= {};
  let added = 0, updated = 0;
  for (const ev of events) {
    json.hooks[ev] ??= [];
    if (JSON.stringify(json.hooks[ev]).includes(mark)) {
      // already there: only the text limit (Codex) is brought up to date, in place
      for (const h of json.hooks[ev].flatMap((g) => g.hooks || [])) {
        if (!entry.additionalContextLimit || !String(h.command).includes(mark) || h.additionalContextLimit === entry.additionalContextLimit) continue;
        h.additionalContextLimit = entry.additionalContextLimit;
        updated++;
      }
      continue;
    }
    json.hooks[ev].push({ ...(matcher ? { matcher } : {}), hooks: [entry] });
    added++;
  }
  if (!added && !updated) return `${file}: already set`;
  save(file, json);
  return `${file}: ${[added && `added ${added} hook(s)`, updated && `text limit set on ${updated} hook(s)`].filter(Boolean).join(', ')}`;
}

function orcaClaudeProfiles() {
  const dir = path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'Orca', 'claude-profiles');
  try {
    return fs.readdirSync(dir).map((p) => path.join(dir, p, 'home', 'settings.json')).filter((f) => fs.existsSync(f));
  } catch { return []; }
}

function save(file, json) {
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak-wiki-rag');
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(json, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

// Antigravity's hooks.json: { "<hook name>": { "<Event>": [handler, ...] } }. Ours are "ai-wiki",
// "ai-tasks" and "ai-format".
function mergeAntigravity(file) {
  if (!fs.existsSync(path.dirname(file))) return `${file}: Antigravity not installed, skipped`;
  let json = {};
  if (fs.existsSync(file)) {
    try { json = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return `${file}: not valid JSON, left alone`; }
  }
  const added = [];
  if (!JSON.stringify(json).includes(MARK)) {
    const handler = { type: 'command', command: cmd('antigravity'), timeout: 10 };
    json['ai-wiki'] = { PreInvocation: [handler] };
    added.push('ai-wiki');
  }
  if (json['ai-wiki']?.SessionStart) { delete json['ai-wiki'].SessionStart; added.push('ai-wiki session start removed'); }
  if (!JSON.stringify(json).includes(TASK_MARK)) {
    json['ai-tasks'] = { PreInvocation: [{ type: 'command', command: tcmd('antigravity'), timeout: 10 }] };
    added.push('ai-tasks');
  }
  if (FORMAT_ENABLED && !JSON.stringify(json).includes(FORMAT_MARK)) {
    json['ai-format'] = { PreInvocation: [{ type: 'command', command: fcmd('antigravity'), timeout: 10 }] };
    added.push('ai-format');
  }
  if (!FORMAT_ENABLED && json['ai-format']) {
    delete json['ai-format'];
    added.push('ai-format removed');
  }
  if (!added.length) return `${file}: already set`;
  save(file, json);
  return `${file}: Antigravity hook(s) ${added.join(', ')}`;
}

// ---------- MCP server "ai-wiki" (wiki_search / wiki_read / task_doc_* / ...) for every agent ----------
import { spawnSync } from 'node:child_process';
const MCP = path.join(HOME, '.agents', 'wiki-mcp.mjs').replace(/\\/g, '/');
const MCP_ARGS = ['--no-warnings', MCP];
function stripJsonc(t) { return t.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/,(\s*[}\]])/g, '$1'); }
function mergeMcp(file, place, jsonc = false) {
  if (!fs.existsSync(path.dirname(file))) return `${file}: agent not installed, skipped`;
  let json = {};
  if (fs.existsSync(file)) {
    const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
    try { json = raw.trim() ? JSON.parse(jsonc ? stripJsonc(raw) : raw) : {}; } catch { return `${file}: could not parse, left alone`; }
    if (jsonc && /^\s*\/\/|\/\*/m.test(raw)) return `${file}: has comments, add ai-wiki by hand (see wiki-mcp.mjs)`;   // a URL's "//" is not a comment
  }
  if (!place(json)) return `${file}: ai-wiki already set`;
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak-wiki-rag');
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  return `${file}: ai-wiki MCP added`;
}
const sh = (cmd) => spawnSync(cmd, { shell: true, encoding: 'utf8', timeout: 60_000 });
const RULES_ONLY = process.argv.includes('--rules');
const mcpResults = RULES_ONLY ? [] : [
  mergeMcp(path.join(HOME, '.cursor', 'mcp.json'), (j) => { j.mcpServers ??= {}; if (j.mcpServers['ai-wiki']) return false; j.mcpServers['ai-wiki'] = { command: 'node', args: MCP_ARGS }; return true; }),
  mergeMcp(path.join(HOME, '.copilot', 'mcp-config.json'), (j) => { j.mcpServers ??= {}; if (j.mcpServers['ai-wiki']) return false; j.mcpServers['ai-wiki'] = { type: 'local', command: 'node', args: MCP_ARGS, tools: ['*'] }; return true; }),
  mergeMcp(path.join(HOME, '.config', 'opencode', 'opencode.jsonc'), (j) => { j.mcp ??= {}; if (j.mcp['ai-wiki']) return false; j.mcp['ai-wiki'] = { type: 'local', command: ['node', ...MCP_ARGS], enabled: true }; return true; }, true),
  mergeMcp(path.join(HOME, '.gemini', 'settings.json'), (j) => { j.mcpServers ??= {}; if (j.mcpServers['ai-wiki']) return false; j.mcpServers['ai-wiki'] = { command: 'node', args: MCP_ARGS, timeout: 30000 }; return true; }),
  (() => {
    if (sh('codex --version').status !== 0) return 'codex: not installed, skipped';
    if (sh('codex mcp get ai-wiki').status === 0) return 'codex: ai-wiki already set';
    const r = sh(`codex mcp add ai-wiki -- node --no-warnings "${MCP}"`);
    return r.status === 0 ? 'codex: ai-wiki MCP added' : `codex: add failed: ${(r.stderr || r.stdout).trim().slice(0, 200)}`;
  })(),
  (() => {
    if (sh('claude --version').status !== 0) return 'claude: not installed, skipped';
    if (sh('claude mcp get ai-wiki').status === 0) return 'claude: ai-wiki already set';
    const r = sh(`claude mcp add -s user ai-wiki -- node --no-warnings "${MCP}"`);
    return r.status === 0 ? 'claude: ai-wiki MCP added' : `claude: add failed: ${(r.stderr || r.stdout).trim().slice(0, 200)}`;
  })(),
];

const results = [
  ...mcpResults,
  ...(RULES_ONLY ? [] : [
    merge(path.join(HOME, '.claude', 'settings.json'), ['UserPromptSubmit'], { type: 'command', command: cmd('claude'), timeout: 10 }),
    merge(path.join(HOME, '.codex', 'hooks.json'), ['UserPromptSubmit'], { type: 'command', command: cmd('codex'), timeout: 10, ...CODEX_LIMIT }),
    merge(path.join(HOME, '.gemini', 'settings.json'), ['BeforeAgent'], { type: 'command', command: cmd('gemini'), timeout: 10000 }),
    ...[path.join(HOME, '.claude', 'settings.json'), ...orcaClaudeProfiles()].flatMap((f) => [noSessionStart(f), taskHook(f, 'UserPromptSubmit', 'claude', 10), compactHook(f)]),
    noSessionStart(path.join(HOME, '.codex', 'hooks.json')),
    taskHook(path.join(HOME, '.codex', 'hooks.json'), 'UserPromptSubmit', 'codex', 10),
    noSessionStart(path.join(HOME, '.gemini', 'settings.json')),
    taskHook(path.join(HOME, '.gemini', 'settings.json'), 'BeforeAgent', 'gemini', 10000),
  ]),
  mergeAntigravity(path.join(HOME, '.gemini', 'config', 'hooks.json')),
  formatHook(path.join(HOME, '.claude', 'settings.json'), ['UserPromptSubmit'], { type: 'command', command: fcmd('claude'), timeout: 10 }),
  // Orca runs Claude Code with its own config folder per profile (a copy of the settings above that
  // does not pick up later additions), so the format hook goes there too.
  ...orcaClaudeProfiles().map((f) => formatHook(f, ['UserPromptSubmit'], { type: 'command', command: fcmd('claude'), timeout: 10 })),
  formatHook(path.join(HOME, '.codex', 'hooks.json'), ['UserPromptSubmit'], { type: 'command', command: fcmd('codex'), timeout: 10 }),
  formatHook(path.join(HOME, '.gemini', 'settings.json'), ['BeforeAgent'], { type: 'command', command: fcmd('gemini'), timeout: 10000 }),
];
for (const r of results) console.log(r);

// Every agent answers in Korean (global instruction files; marker block only).
const { ensureKorean } = await import('./lib/agent-language.mjs');
for (const r of ensureKorean()) console.log(r);

// Every agent checks it fully understands the request and asks first otherwise (skill clarify-intent).
const { ensureClarify } = await import('./lib/agent-clarify.mjs');
for (const r of ensureClarify()) console.log(r);

// Every agent writes its answers in the user's format (agent-format.mjs; no block while it is empty).
const { ensureFormat } = await import('./lib/agent-format.mjs');
for (const r of ensureFormat()) console.log(r);

// Agents the work-document hook does not reach (OpenCode, Copilot) get its rule in their instruction files.
const { ensureTasks } = await import('./lib/agent-tasks.mjs');
for (const r of ensureTasks()) console.log(r);

// AI apps that are not coding-agent CLIs (Claude app, VS Code Copilot chat, Antigravity): ai-wiki
// MCP (wiki, shared skills, saving chats), VS Code agent skills and instructions.
const { ensureApps } = await import('./lib/app-links.mjs');
for (const r of ensureApps()) console.log(r);
