// Runs src/worker.ts's activate(orca) over a mock host, against a fixture archive on disk.
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as main from './worker'

process.env.AGENT_HISTORY_NO_WATCH = '1'

function fixture(): string {
  const hub = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-history-'))
  fs.mkdirSync(path.join(hub, 'state'))
  fs.writeFileSync(
    path.join(hub, 'state', 'archive-state.json'),
    JSON.stringify({
      host: 'PC1',
      sessions: {
        'claude:a': { file: 'conversations/Claude/a.md', agent: 'Claude Code', title: '오르카 사용 방법', cwd: 'C:\\work\\app', id: 'aaa', resume: 'claude --resume aaa', end: '2026-11-18T09:30:00Z', turns: 12 },
        'codex:b': { file: 'conversations/Codex/b.md', agent: 'Codex', title: '여행 앱 기획', cwd: 'C:\\trip', id: 'bbb', resume: 'codex resume bbb', end: '2026-11-10T02:00:00Z', turns: 4 },
        'claude:skip': { sig: 'x', skip: true }
      }
    })
  )
  process.env.AGENT_HISTORY_HUB = hub
  return hub
}

const WORKSPACES = {
  workspaces: [
    { id: 'ws-work', kind: 'folder', name: 'work', path: 'C:\\work', branch: null, hostId: 'local' },
    { id: 'ws-trip', kind: 'folder', name: 'trip', path: 'C:\\trip', branch: null, hostId: 'local' }
  ],
  truncated: false
}
const ORCA_SESSIONS = {
  sessions: [
    // already in the archive: must not show twice
    { sessionId: 'aaa', agent: 'claude', title: 'dup', workspaceId: 'ws-work', hostId: 'local', branch: null, createdAt: null, updatedAt: Date.parse('2026-11-18T09:30:00Z'), messageCount: 10, totalTokens: 0, running: false },
    // only Orca knows these
    { sessionId: 'g1', agent: 'gemini', title: '제미나이 대화', workspaceId: 'ws-trip', hostId: 'local', branch: null, createdAt: null, updatedAt: Date.parse('2026-11-19T01:00:00Z'), messageCount: 6, totalTokens: 0, running: false },
    { sessionId: 'c1', agent: 'cursor', title: '커서 대화', workspaceId: null, hostId: 'local', branch: null, createdAt: null, updatedAt: Date.parse('2026-11-01T01:00:00Z'), messageCount: 2, totalTokens: 0, running: false }
  ],
  truncated: false
}

const host = (extra: Record<string, unknown> = {}) =>
  mockHost({ results: { 'workspace.list': WORKSPACES, 'agent.listSessions': ORCA_SESSIONS, 'terminal.focus': { focused: true }, ...extra } })

test('groups every agent from the archive and from Orca, without duplicates', async () => {
  fixture()
  const worker = await mountWorker(main, { host: host() })
  const r = await worker.request('history.agents')
  assert.equal(r.total, 4)
  assert.deepEqual(r.agents.map((a) => [a.id, a.label, a.count]), [['gemini', 'Gemini', 1], ['claude', 'Claude', 1], ['codex', 'Codex', 1], ['cursor', 'Cursor', 1]])
  const gemini = await worker.request('history.list', { agent: 'gemini', query: '', limit: 40 })
  assert.deepEqual(gemini.items.map((i) => [i.title, i.cwd, i.hasTranscript]), [['제미나이 대화', 'C:\\trip', false]])
  const words = await worker.request('history.list', { agent: 'all', query: '오르카 work', limit: 40 })
  assert.deepEqual(words.items.map((i) => i.key), ['claude:a'])
  await worker.deactivate()
})

test('opens through Orca first, in the workspace holding the folder', async () => {
  fixture()
  const h = host({ 'agent.resume': { terminalId: 't0', started: true } })
  const worker = await mountWorker(main, { host: h })
  const r = await worker.request('history.resume', { key: 'claude:a' })
  assert.equal(r.ok, true)
  assert.deepEqual(h.callsOf('agent.resume'), [{ workspaceId: 'ws-work', agent: 'claude', sessionId: 'aaa' }])
  assert.equal(h.callsOf('terminal.create').length, 0)
  assert.deepEqual(h.callsOf('terminal.focus'), [{ terminalId: 't0' }])
  await worker.deactivate()
})

test('when Orca cannot take the session over, the CLI opens in that folder', async () => {
  fixture()
  const h = host({ 'terminal.create': { terminalId: 't1' } })
  h.respond('agent.resume', hostError('action_failed', 'Orca could not prepare this session to resume'))
  const worker = await mountWorker(main, { host: h })
  const r = await worker.request('history.resume', { key: 'claude:a' })
  assert.equal(r.ok, true)
  const created = h.callsOf('terminal.create') as { workspaceId: string; command: string }[]
  assert.equal(created[0]?.workspaceId, 'ws-work')
  assert.equal(created[0]?.command, 'cd "C:\\work\\app"; claude --resume aaa')
  assert.deepEqual(h.callsOf('terminal.focus'), [{ terminalId: 't1' }])
  await worker.deactivate()
})

test('Gemini (no resume-by-id in its CLI) goes through Orca agent.resume', async () => {
  fixture()
  const h = host({ 'agent.resume': { terminalId: 't2', started: true } })
  const worker = await mountWorker(main, { host: h })
  const r = await worker.request('history.resume', { key: 'orca:gemini:g1' })
  assert.equal(r.ok, true)
  assert.deepEqual(h.callsOf('agent.resume'), [{ workspaceId: 'ws-trip', agent: 'gemini', sessionId: 'g1' }])
  await worker.deactivate()
})

test('a failed terminal reports the command to run by hand', async () => {
  fixture()
  const h = host()
  h.respond('terminal.create', hostError('action_failed', 'no pty'))
  const worker = await mountWorker(main, { host: h })
  const r = await worker.request('history.resume', { key: 'codex:b' })
  assert.equal(r.ok, false)
  assert.match(r.message, /codex resume bbb/)
  await worker.deactivate()
})

test('works with no archive and no history permission', async () => {
  process.env.AGENT_HISTORY_HUB = path.join(os.tmpdir(), 'agent-history-does-not-exist')
  const h = mockHost({ results: { 'workspace.list': WORKSPACES } })
  h.respond('agent.listSessions', hostError('capability_denied', 'no history:read'))
  const worker = await mountWorker(main, { host: h })
  const r = await worker.request('history.agents')
  assert.equal(r.total, 0)
  assert.equal(r.error, '')
  await worker.deactivate()
})

test('sessions the archive skipped on purpose stay hidden even if Orca lists them', async () => {
  const hub = fixture()
  const file = path.join(hub, 'state', 'archive-state.json')
  const j = JSON.parse(fs.readFileSync(file, 'utf8'))
  j.sessions['claude:C:/x/.claude/projects/p/11111111-2222-3333-4444-555555555555.jsonl'] = { sig: 's', skip: true }
  fs.writeFileSync(file, JSON.stringify(j))
  const h = mockHost({
    results: {
      'workspace.list': WORKSPACES,
      'agent.listSessions': { sessions: [{ ...ORCA_SESSIONS.sessions[1]!, sessionId: '11111111-2222-3333-4444-555555555555', agent: 'claude', title: '지금 시각은 … wiki ingest' }], truncated: false }
    }
  })
  const worker = await mountWorker(main, { host: h })
  const r = await worker.request('history.list', { agent: 'claude', query: '', limit: 40 })
  assert.deepEqual(r.items.map((i) => i.key), ['claude:a'])
  await worker.deactivate()
})

test('automated Claude runs that only Orca lists are hidden (read from the transcript)', async () => {
  fixture()
  const projects = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-history-projects-'))
  fs.mkdirSync(path.join(projects, 'p'))
  const line = (entrypoint: string, turnOrigin: string) => JSON.stringify({ type: 'user', entrypoint, turnOrigin, message: { content: 'x' } })
  fs.writeFileSync(path.join(projects, 'p', 'auto-1.jsonl'), line('sdk-cli', 'sdk') + '\n')
  fs.writeFileSync(path.join(projects, 'p', 'auto-2.jsonl'), line('claude-desktop', 'sdk') + '\n')
  fs.writeFileSync(path.join(projects, 'p', 'real-1.jsonl'), line('orca', 'sdk') + '\n')
  process.env.AGENT_HISTORY_CLAUDE_PROJECTS = projects
  const base = ORCA_SESSIONS.sessions[1]!
  const h = mockHost({
    results: {
      'workspace.list': WORKSPACES,
      'agent.listSessions': {
        sessions: ['auto-1', 'auto-2', 'real-1'].map((sessionId) => ({ ...base, sessionId, agent: 'claude', title: sessionId })),
        truncated: false
      }
    }
  })
  const worker = await mountWorker(main, { host: h })
  const r = await worker.request('history.list', { agent: 'claude', query: '', limit: 40 })
  assert.deepEqual(r.items.map((i) => i.title).sort(), ['real-1', '오르카 사용 방법'])
  delete process.env.AGENT_HISTORY_CLAUDE_PROJECTS
  await worker.deactivate()
})

test('chats are grouped by the wiki page about them; user folders, moving and hiding persist', async () => {
  const hub = fixture()
  process.env.AI_WIKI_HOST = 'PC1'
  // the AI wiki: a project page and a topic page linking the archived chats they were written from
  const wiki = path.join(hub, 'wiki', 'wiki')
  fs.mkdirSync(path.join(wiki, 'projects'), { recursive: true })
  fs.mkdirSync(path.join(wiki, 'topics'), { recursive: true })
  fs.writeFileSync(path.join(wiki, 'projects', 'trip-app.md'), '# 여행 앱 (제주 일정 사이트)' + String.fromCharCode(10) + '- 기획 ([원본](<../../raw/PC1/conversations/Codex/b.md>))')
  fs.writeFileSync(path.join(wiki, 'projects', 'orca-setup.md'), '# Orca 설정' + String.fromCharCode(10) + '- [원본](../../raw/PC1/conversations/Claude/a.md)')
  // a topic links the Claude chat twice, but a project page wins over a topic
  fs.writeFileSync(path.join(wiki, 'topics', 'orca.md'), '# Orca 사용법' + String.fromCharCode(10) + '[1](../../raw/PC1/conversations/Claude/a.md) [2](../../raw/PC1/conversations/Claude/a.md)')
  const worker = await mountWorker(main, { host: host() })
  let f = await worker.request('history.folders')
  // newest first; the Orca-only Gemini and Cursor chats have no archived transcript yet: 분류 전
  assert.deepEqual(f.folders.map((x) => [x.kind, x.name, x.count]), [['none', '분류 전', 2], ['project', 'Orca 설정', 1], ['project', '여행 앱', 1]])
  assert.equal(f.folders[2]!.path, '여행 앱 (제주 일정 사이트)')
  const search = await worker.request('history.list', { agent: 'all', query: '제주', limit: 40 })
  assert.deepEqual(search.items.map((i) => i.key), ['codex:b'])

  const made = await worker.request('history.folder', { action: 'create', name: '  졸업  ' })
  assert.equal(made.ok, true)
  assert.equal((await worker.request('history.folder', { action: 'create', name: '졸업' })).ok, false)
  assert.equal((await worker.request('history.organize', { action: 'move', keys: ['codex:b'], folder: made.id })).ok, true)
  f = await worker.request('history.folders')
  assert.deepEqual(f.folders.map((x) => [x.kind, x.name, x.count]), [['custom', '졸업', 1], ['none', '분류 전', 2], ['project', 'Orca 설정', 1]])
  const inFolder = await worker.request('history.list', { agent: 'all', query: '', limit: 40, folder: made.id })
  assert.deepEqual(inFolder.items.map((i) => [i.key, i.folder]), [['codex:b', made.id]])

  // hide: gone from lists and counts, listed under hidden, and back again
  await worker.request('history.organize', { action: 'hide', keys: ['claude:a'] })
  f = await worker.request('history.folders')
  assert.equal(f.hidden, 1)
  assert.equal(f.folders.some((x) => x.name === 'Orca 설정'), false)
  const hiddenList = await worker.request('history.list', { agent: 'all', query: '', limit: 40, hidden: true })
  assert.deepEqual(hiddenList.items.map((i) => i.key), ['claude:a'])
  await worker.request('history.organize', { action: 'unhide', keys: ['claude:a'] })
  assert.equal((await worker.request('history.folders')).hidden, 0)

  // hide a whole group; rename a project; delete a user folder sends its chat back to its project
  assert.match((await worker.request('history.hideAll', { folder: 'none' })).message, /2개/)
  await worker.request('history.folder', { action: 'rename', id: 'p:orca-setup', name: 'Orca 세팅' })
  await worker.request('history.folder', { action: 'delete', id: made.id })
  f = await worker.request('history.folders')
  assert.deepEqual(f.folders.map((x) => [x.kind, x.name, x.count]), [['project', 'Orca 세팅', 1], ['project', '여행 앱', 1]])

  // saved per PC, survives a restart
  await worker.deactivate()
  assert.equal(fs.existsSync(path.join(hub, 'history', 'PC1.json')), true)
  const again = await mountWorker(main, { host: host() })
  assert.equal((await again.request('history.folders')).hidden, 2)
  await again.deactivate()
  delete process.env.AI_WIKI_HOST
})

test('work documents file chats under their project, also through a daily line naming both', async () => {
  const hub = fixture()
  process.env.AI_WIKI_HOST = 'PC1'
  const wiki = path.join(hub, 'wiki', 'wiki')
  for (const dir of ['projects', 'tasks', 'topics', 'daily']) fs.mkdirSync(path.join(wiki, dir), { recursive: true })
  const nl = String.fromCharCode(10)
  // an old project page named like the document's project keeps its folder; it links no chat itself
  fs.writeFileSync(path.join(wiki, 'projects', 'trip-app.md'), '# 여행 앱 (제주 일정 사이트)' + nl)
  fs.writeFileSync(path.join(wiki, 'tasks', '여행-앱-일정-화면.md'), '# 여행 앱 - 일정 화면' + nl + '- [원본](<../../raw/PC1/conversations/Codex/b.md>)')
  // no project page: a folder of its own; the chat is named only in the day's line, a topic links it too
  fs.writeFileSync(path.join(wiki, 'tasks', 'orca-패널.md'), '# Orca - 패널' + nl)
  fs.writeFileSync(path.join(wiki, 'topics', 'orca.md'), '# Orca 사용법' + nl + '[1](../../raw/PC1/conversations/Claude/a.md)')
  fs.writeFileSync(path.join(wiki, 'daily', '2026-12-22.md'), '# 2026-12-22' + nl + '- 패널 ([작업 문서](../tasks/orca-%ED%8C%A8%EB%84%90.md), [원본](../../raw/PC1/conversations/Claude/a.md))')
  const worker = await mountWorker(main, { host: host() })
  const f = await worker.request('history.folders')
  assert.deepEqual(f.folders.map((x) => [x.id, x.kind, x.name, x.count]), [['none', 'none', '분류 전', 2], ['p:orca', 'project', 'Orca', 1], ['p:trip-app', 'project', '여행 앱', 1]])
  await worker.deactivate()
  delete process.env.AI_WIKI_HOST
})

test('continue with another model: same agent resumes the chat, another agent reads the transcript', async () => {
  const hub = fixture()
  fs.mkdirSync(path.join(hub, 'wiki', 'raw', 'PC1', 'conversations', 'Claude'), { recursive: true })
  fs.writeFileSync(path.join(hub, 'wiki', 'raw', 'PC1', 'conversations', 'Claude', 'a.md'), '# 오르카 사용 방법\n')
  const h = host({ 'terminal.create': { terminalId: 't9' } })
  const worker = await mountWorker(main, { host: h })

  const same = await worker.request('history.continue', { key: 'claude:a', agent: 'claude', model: 'claude-fable-5-1[1m]' })
  assert.equal(same.ok, true)
  const other = await worker.request('history.continue', { key: 'claude:a', agent: 'gemini', model: 'gemini-2.5-pro' })
  assert.equal(other.ok, true)
  const plain = await worker.request('history.continue', { key: 'claude:a', agent: 'codex', model: '' })
  assert.equal(plain.ok, true)
  const created = h.callsOf('terminal.create') as { workspaceId: string; command: string }[]
  const cmd = (i: number) => created[i]!.command.split(String.fromCharCode(92)).join('/')   // backslashes as /
  assert.equal(cmd(0), "cd 'C:/work/app'; claude --resume aaa --model 'claude-fable-5-1[1m]'")
  assert.equal(created[0]!.workspaceId, 'ws-work')
  assert.match(cmd(1), /^cd 'C:\/work\/app'; gemini -m 'gemini-2\.5-pro' -i '지난 대화를 이어서 .*a\.md/)
  assert.match(cmd(2), /^cd 'C:\/work\/app'; codex '지난 대화를/)

  // refused: odd model names, and handing over a chat with no saved transcript
  assert.equal((await worker.request('history.continue', { key: 'claude:a', agent: 'claude', model: "x'; rm -r ~" })).ok, false)
  const noFile = await worker.request('history.continue', { key: 'codex:b', agent: 'claude', model: '' })
  assert.equal(noFile.ok, false)
  assert.equal(h.callsOf('terminal.create').length, 3)
  await worker.deactivate()
})

test('new chat with a chosen account: select it, launch in the focused workspace, put the default back', async () => {
  fixture()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-history-cli-'))
  const log = path.join(dir, 'calls.txt')
  const script = path.join(dir, 'fake-orca.mjs')
  fs.writeFileSync(script, `
import fs from 'node:fs'
const args = process.argv.slice(2).filter((a) => a !== '--json')
fs.appendFileSync(${JSON.stringify(log)}, args.join(' ') + String.fromCharCode(10))
const out = args[0] === 'account' && args[1] === 'list'
  ? { ok: true, result: { claude: { accounts: [{ id: 'team-1', email: 'team@x.io', organizationName: '팀 조직' }], activeAccountId: 'team-1', systemDefaultHome: 'C:/h/.claude', systemDefaultEmail: 'me@x.io' }, codex: { accounts: [], activeAccountId: null } } }
  : args[0] === 'agent' ? { ok: true, result: { outcome: { kind: 'chat' } } } : { ok: true, result: {} }
process.stdout.write(JSON.stringify(out))
`)
  process.env.AGENT_HISTORY_ORCA_CLI_SCRIPT = script
  const h = host({ 'workspace.readContext': { workspaceId: 'ws-trip', branch: '', displayName: 'trip', terminals: [] } })
  const worker = await mountWorker(main, { host: h })
  const acc = await worker.request('history.accounts')
  assert.equal(acc.error, '')
  assert.deepEqual(acc.accounts.map((a) => [a.agent, a.id, a.label, a.active]), [['claude', 'system', 'PC 기본 로그인', false], ['claude', 'team-1', '팀 조직', true]])
  const r = await worker.request('history.newChat', { agent: 'claude', account: 'system' })
  assert.equal(r.ok, true)
  assert.match(r.message, /채팅.*PC 기본 로그인/)
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n').slice(-3), [
    'account select --agent claude --account system',
    'agent launch --agent claude --worktree id:ws-trip --focus --surface chat',
    'account select --agent claude --account team-1'
  ])
  // already the default: no switching around the launch
  fs.writeFileSync(log, '')
  assert.equal((await worker.request('history.newChat', { agent: 'claude', account: 'team-1' })).ok, true)
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n').filter((l) => !l.startsWith('account list')), ['agent launch --agent claude --worktree id:ws-trip --focus --surface chat'])
  assert.equal((await worker.request('history.newChat', { agent: 'claude', account: 'nope' })).ok, false)
  delete process.env.AGENT_HISTORY_ORCA_CLI_SCRIPT
  await worker.deactivate()
})
