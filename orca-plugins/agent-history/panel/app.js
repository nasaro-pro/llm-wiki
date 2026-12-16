// 대화 기록 panel. Talks to src/worker.ts through orca.plugin.request.
// Everything from a conversation (titles, project names) goes in as text, never as HTML.
//
// One list of every chat, newest first, grouped by day. Two filters on top: the agent (chips) and
// the project (a picker: the AI wiki's projects and topics, folders the user made, 분류 전).
// Click a chat to open it; right-click for open with another model, moving, hiding.

const PAGE = 50
const LOGO = new URL('../assets/logos/', import.meta.url).href
/** Brand look per agent: a logo file (simple-icons, CC0) or a letter mark, and a colour. */
const BRAND = {
  claude: { img: 'claude.svg', color: '#D97757' },
  gemini: { img: 'googlegemini.svg', color: '#4285F4' },
  antigravity: { img: 'googlegemini.svg', color: '#34A853' },
  copilot: { img: 'githubcopilot.svg', color: 'var(--fg)' },
  cursor: { img: 'cursor.svg', color: 'var(--fg)' },
  codex: { mark: 'Cx', color: '#10A37F' },
  opencode: { mark: 'OC', color: 'var(--fg)' },
  opencode2: { mark: 'OC', color: 'var(--fg)' },
  grok: { mark: 'G', color: 'var(--fg)' },
  'vscode-copilot': { img: 'githubcopilot.svg', color: '#007ACC' },
  'claude-chat': { img: 'claude.svg', color: '#B4532F' },
  chatgpt: { mark: 'GPT', color: '#10A37F' }
}
const LABELS = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode', opencode2: 'OpenCode', copilot: 'Copilot', gemini: 'Gemini', antigravity: 'Antigravity', cursor: 'Cursor', grok: 'Grok', 'vscode-copilot': 'VS Code Copilot', 'claude-chat': 'Claude 채팅', chatgpt: 'ChatGPT' }
const agentLabel = (id) => LABELS[id] || id.charAt(0).toUpperCase() + id.slice(1)

const $ = (id) => document.getElementById(id)
const main = $('main')
const state = {
  view: 'list', // list | hidden
  agent: 'all',
  folder: 'all', // a FolderSummary id, or 'all'
  agents: [], // AgentSummary[]
  folders: [], // FolderSummary[]
  hidden: 0,
  total: 0,
  query: '',
  limit: PAGE,
  list: null,
  busy: ''
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') node.className = v
    else if (k === 'style') for (const [sk, sv] of Object.entries(v)) node.style.setProperty(sk, sv)
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v)
    else node.setAttribute(k, v === true ? '' : v)
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.append(c instanceof Node ? c : String(c))
  return node
}
function svg(paths, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) s.setAttribute(k, v)
  if (cls) s.setAttribute('class', cls)
  for (const d of paths) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    p.setAttribute('d', d)
    s.append(p)
  }
  return s
}
const ICON = {
  chevron: ['M9 6l6 6-6 6'],
  down: ['M6 9l6 6 6-6'],
  close: ['M18 6L6 18', 'M6 6l12 12'],
  project: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  eyeOff: ['M3 3l18 18', 'M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-2.4 3', 'M6.6 6.6C4.3 8.1 3 12 3 12s4 6 9 6a9 9 0 0 0 4.4-1.1', 'M9.9 9.9a3 3 0 0 0 4.2 4.2']
}

function logo(agentId, size = '') {
  const b = BRAND[agentId] || { mark: agentLabel(agentId).slice(0, 1).toUpperCase(), color: hue(agentId) }
  const node = el('span', { class: `logo${b.img ? ' img' : ''}${size ? ` ${size}` : ''}`, 'aria-hidden': 'true', style: { '--c': b.color } })
  if (b.img) node.style.setProperty('--img', `url("${LOGO}${b.img}")`)
  else node.textContent = b.mark
  return node
}
function hue(s) {
  let h = 0
  for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360
  return `hsl(${h} 55% 45%)`
}

// ---------- time ----------
const DAY = 86_400_000
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
function groupOf(t) {
  if (!t) return '날짜 모름'
  const today = startOfDay(Date.now())
  if (t >= today) return '오늘'
  if (t >= today - DAY) return '어제'
  if (t >= today - 6 * DAY) return '이번 주'
  const d = new Date(t), n = new Date()
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth()) return '이번 달'
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월`
}
function clock(t) {
  if (!t) return ''
  const d = new Date(t)
  return t >= startOfDay(Date.now()) - DAY
    ? d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })
}
const baseName = (p) => (p ? p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p : '')

// ---------- data ----------
const request = (name, input, opts) => orca.plugin.request(name, input, opts)
const folderById = (id) => state.folders.find((f) => f.id === id)
async function loadMeta() {
  const [f, a] = await Promise.all([request('history.folders'), request('history.agents')])
  state.folders = f.folders
  state.hidden = f.hidden
  state.total = f.total
  state.agents = a.agents
  if (state.folder !== 'all' && !folderById(state.folder)) state.folder = 'all'
  if (f.error || a.error) toast(f.error || a.error, true)
}
let seq = 0
async function loadList() {
  const mine = ++seq
  const r = await request('history.list', {
    agent: state.agent,
    folder: state.folder,
    hidden: state.view === 'hidden',
    query: state.query,
    limit: state.limit
  })
  if (mine !== seq) return
  state.list = r
  if (r.error) toast(r.error, true)
  render()
}
async function refreshView() {
  await loadMeta()
  await loadList()
}

let toastTimer = 0
function toast(message, bad) {
  const t = $('toast')
  t.textContent = message
  t.className = `toast show${bad ? ' bad' : ''}`
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (t.className = 'toast'), 4200)
}

/** Run a worker action, show its message, then reload what is on screen. */
async function run(name, input, opts) {
  try {
    const r = await request(name, input, opts)
    toast(r.message, !r.ok)
    await refreshView()
    return r
  } catch (err) {
    toast(err.message || String(err), true)
    return null
  }
}

async function open(item) {
  if (state.busy) return
  state.busy = `open:${item.key}`
  render()
  try {
    const r = await request('history.resume', { key: item.key })
    toast(r.message, !r.ok)
  } catch (err) {
    toast(err.message || String(err), true)
  } finally {
    state.busy = ''
    render()
  }
}

// ---------- menus and dialogs ----------
let menuEl = null
function closeMenu() {
  if (menuEl) { menuEl.remove(); menuEl = null }
}
/** items: { label, badge?, title?, danger?, current?, disabled?, onClick | submenu } | 'sep' | { heading } */
function showMenu(at, items, opts = {}) {
  closeMenu()
  const box = el('div', { class: `menu${opts.wide ? ' wide' : ''}`, role: 'menu' })
  const stack = []
  const build = (list) => {
    box.replaceChildren()
    for (const it of list) {
      if (it === 'sep') { box.append(el('div', { class: 'sep' })); continue }
      if (it.heading) { box.append(el('div', { class: 'mhead' }, it.heading)); continue }
      box.append(el('button', {
        class: `mi${it.danger ? ' danger' : ''}${it.current ? ' current' : ''}`,
        role: 'menuitem',
        title: it.title,
        disabled: it.disabled,
        onclick: (e) => {
          e.stopPropagation()
          if (it.submenu) { stack.push(list); return build([{ label: '← 뒤로', back: true }, 'sep', ...it.submenu()]) }
          if (it.back) return build(stack.pop() || items)
          closeMenu()
          it.onClick?.()
        }
      },
      it.icon || null,
      el('span', { class: 'mlabel' }, it.label),
      it.badge !== undefined && it.badge !== '' ? el('span', { class: 'badge' }, String(it.badge)) : null,
      it.submenu ? svg(ICON.chevron, 'chev') : null))
    }
    requestAnimationFrame(() => {
      const r = box.getBoundingClientRect()
      const x = Math.min(at.x, window.innerWidth - r.width - 8)
      const y = at.y + r.height > window.innerHeight - 8 ? Math.max(8, window.innerHeight - r.height - 8) : at.y
      box.style.left = `${Math.max(8, x)}px`
      box.style.top = `${y}px`
    })
    box.querySelector('.mi.current, .mi:not([disabled])')?.focus()
  }
  box.style.left = `${at.x}px`
  box.style.top = `${at.y}px`
  document.body.append(box)
  menuEl = box
  build(items)
}
const pointAt = (e) => (e && (e.clientX || e.clientY) ? { x: e.clientX, y: e.clientY } : null)
function pointUnder(node, alignLeft) {
  const r = node.getBoundingClientRect()
  return { x: alignLeft ? r.left : r.right - 220, y: r.bottom + 4 }
}
document.addEventListener('click', (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu() })
window.addEventListener('blur', closeMenu)
main.addEventListener('scroll', closeMenu)

/** A small modal: a text box (ask) or a yes/no (confirm). Resolves to the text, true, or null. */
function dialog({ title, text, value, placeholder, ok = '확인', danger, input = true }) {
  return new Promise((resolve) => {
    const field = input ? el('input', { class: 'field', value: value || '', placeholder: placeholder || '', maxlength: '40' }) : null
    const done = (v) => { back.remove(); resolve(v) }
    const back = el('div', { class: 'backdrop', onclick: (e) => { if (e.target === back) done(null) } },
      el('form', { class: 'dialog', onsubmit: (e) => { e.preventDefault(); done(input ? field.value.trim() : true) } },
        el('div', { class: 'dtitle' }, title),
        text ? el('div', { class: 'dtext' }, text) : null,
        field,
        el('div', { class: 'dactions' },
          el('button', { type: 'button', class: 'btn', onclick: () => done(null) }, '취소'),
          el('button', { type: 'submit', class: `btn primary${danger ? ' danger' : ''}` }, ok))))
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null) } })
    document.body.append(back)
    ;(field || back.querySelector('.primary')).focus()
    field?.select()
  })
}

// ---------- folders (projects, topics, folders the user made) ----------
const KIND_NAME = { custom: '내 폴더', project: '프로젝트', topic: '주제', none: '' }

async function newFolder(thenMove) {
  const name = await dialog({ title: '새 폴더', text: '대화를 직접 모아 둘 폴더예요. 대화를 우클릭해서 넣을 수 있어요.', placeholder: '예: 졸업 프로젝트', ok: '만들기' })
  if (!name) return
  const r = await run('history.folder', { action: 'create', name })
  if (r?.ok && thenMove) await run('history.organize', { action: 'move', keys: [thenMove.key], folder: r.id })
}
async function renameFolder(f) {
  const name = await dialog({ title: '이름 바꾸기', text: f.kind === 'custom' ? '' : `위키 페이지: ${f.path}\n비워 두면 원래 이름으로 돌아가요.`, value: f.name, ok: '바꾸기' })
  if (name === null || (f.kind === 'custom' && !name)) return
  await run('history.folder', { action: 'rename', id: f.id, name })
}
async function hideFolder(f) {
  const yes = await dialog({ title: `‘${f.name}’ 대화 ${f.count}개를 숨길까요?`, text: '지워지지 않아요. ⋯ → 숨긴 대화에서 언제든 다시 꺼낼 수 있어요.', ok: '모두 숨기기', input: false })
  if (yes) await run('history.hideAll', { folder: f.id })
}
async function deleteFolder(f) {
  const yes = await dialog({ title: `‘${f.name}’ 폴더를 지울까요?`, text: '대화는 지워지지 않고 원래 프로젝트로 돌아가요.', ok: '폴더 지우기', danger: true, input: false })
  if (!yes) return
  if (state.folder === f.id) state.folder = 'all'
  await run('history.folder', { action: 'delete', id: f.id })
}
function folderActions(f) {
  return [
    { label: '이름 바꾸기', onClick: () => renameFolder(f) },
    { label: `대화 ${f.count}개 모두 숨기기`, disabled: !f.count, onClick: () => hideFolder(f) },
    ...(f.kind === 'custom' ? ['sep', { label: '폴더 지우기', danger: true, onClick: () => deleteFolder(f) }] : [])
  ]
}

/** The project picker: all, then folders the user made, projects, topics, 분류 전 (each newest first). */
function projectMenu() {
  const pick = (id) => () => { state.folder = id; state.limit = PAGE; state.list = null; render(); void loadList(); main.scrollTop = 0 }
  const item = (f) => ({ label: f.name, badge: f.count, title: f.path || f.name, current: state.folder === f.id, onClick: pick(f.id) })
  const of = (kind) => state.folders.filter((f) => f.kind === kind)
  const out = [{ label: '모든 프로젝트', badge: state.total, current: state.folder === 'all', onClick: pick('all') }]
  const custom = of('custom')
  out.push('sep', { heading: '내 폴더' }, ...custom.map(item), { label: '+ 새 폴더', onClick: () => newFolder() })
  if (of('project').length) out.push('sep', { heading: '프로젝트 · 위키가 대화 내용으로 분류' }, ...of('project').map(item))
  if (of('topic').length) out.push('sep', { heading: '주제' }, ...of('topic').map(item))
  if (of('none').length) out.push('sep', ...of('none').map((f) => ({ ...item(f), title: f.path })))
  return out
}

// ---------- chat menu ----------
function chatMenu(item) {
  const custom = state.folders.filter((f) => f.kind === 'custom')
  const moved = custom.some((f) => f.id === item.folder)
  const moveTargets = () => [
    { heading: '내 폴더로 옮기기' },
    ...custom.map((f) => ({ label: f.name, current: f.id === item.folder, disabled: f.id === item.folder, onClick: () => run('history.organize', { action: 'move', keys: [item.key], folder: f.id }) })),
    { label: '+ 새 폴더 만들어 옮기기', onClick: () => newFolder(item) },
    ...(moved ? ['sep', { label: '원래 프로젝트로 되돌리기', onClick: () => run('history.organize', { action: 'move', keys: [item.key], folder: '' }) }] : [])
  ]
  return [
    { label: '열기', onClick: () => open(item) },
    { label: '다른 모델로 이어가기', submenu: () => modelMenu(item) },
    { label: '폴더로 옮기기', submenu: moveTargets },
    item.hidden
      ? { label: '다시 보이기', onClick: () => run('history.organize', { action: 'unhide', keys: [item.key] }) }
      : { label: '숨기기', onClick: () => run('history.organize', { action: 'hide', keys: [item.key] }) },
    ...(item.hasTranscript ? ['sep', { label: '원본 기록 보기', onClick: () => run('history.open', { key: item.key }) }] : [])
  ]
}

// ---------- continue with another model ----------
let models = null
async function loadModels() {
  try {
    const r = await request('history.models', undefined, { timeoutMs: 70000 })
    if (r.agents?.length) models = r.agents
  } catch { /* the menu says it is still loading */ }
}
const continueWith = (item, agent, model) => run('history.continue', { key: item.key, agent, model })
async function typedModel(item, agent) {
  const name = await dialog({ title: `${agentLabel(agent)} 모델 직접 입력`, text: 'CLI에 넘길 모델 이름 (예: opus, gpt-6-luna, gemini-2.5-pro)', placeholder: '모델 이름', ok: '이어가기' })
  if (name) await continueWith(item, agent, name)
}
function modelItems(item, a) {
  return [
    ...(a.id === item.agent ? [] : [{ label: '기본 모델로', onClick: () => continueWith(item, a.id, '') }]),
    ...a.models.slice(0, 40).map((m) => ({ label: m.label, badge: m.isDefault ? '기본' : '', title: m.id, onClick: () => continueWith(item, a.id, m.id) })),
    { label: '직접 입력…', onClick: () => typedModel(item, a.id) }
  ]
}
function modelMenu(item) {
  if (!models) {
    void loadModels()
    return [{ heading: '모델 목록을 불러오는 중이에요. 잠시 뒤 다시 열어 주세요.' }]
  }
  const own = models.find((a) => a.id === item.agent)
  const out = own?.resumeWithModel
    ? [{ heading: `${agentLabel(item.agent)} · 대화 그대로, 모델만 바꾸기` }, ...modelItems(item, own)]
    : [{ heading: `${agentLabel(item.agent)}는 모델만 바꿔 열 수 없어요. 아래 에이전트로 넘기세요.` }]
  out.push('sep', { heading: item.hasTranscript ? '다른 에이전트로 넘기기 · 지난 기록을 읽고 이어감' : '다른 에이전트로 넘기기 · 저장된 기록이 없어 불가' })
  for (const a of models.filter((x) => x.id !== item.agent && x.canStart)) {
    out.push({ label: a.label, disabled: !item.hasTranscript, badge: a.models.length ? `${a.models.length}` : '', submenu: () => [{ heading: `${a.label}로 넘기기` }, ...modelItems(item, a)] })
  }
  return out
}

// ---------- new chat with a chosen account ----------
let accounts = null
async function loadAccounts() {
  try {
    const r = await request('history.accounts', undefined, { timeoutMs: 70000 })
    if (r.error) toast(r.error, true)
    else accounts = r.accounts
  } catch (err) {
    toast(err.message || String(err), true)
  }
}
function accountMenu() {
  if (!accounts) return [{ heading: '계정 목록을 불러오는 중이에요…' }]
  if (!accounts.length) return [{ heading: 'Orca에 추가한 계정이 없어요. 터미널에서 orca account add --agent claude 로 추가할 수 있어요.' }]
  const out = []
  for (const agent of [...new Set(accounts.map((a) => a.agent))]) {
    if (out.length) out.push('sep')
    out.push({ heading: `새 ${agentLabel(agent)} 창 · 계정 고르기` })
    for (const a of accounts.filter((x) => x.agent === agent)) {
      out.push({
        label: a.label,
        badge: a.active ? '기본' : '',
        title: `${a.label}${a.email ? `\n${a.email}` : ''}\n지금 보고 있는 작업 공간에 새 창으로 열어요`,
        onClick: () => newChat(a)
      })
    }
  }
  return out
}
async function newChat(a) {
  toast(`${agentLabel(a.agent)} 창을 ${a.label}로 여는 중…`)
  await run('history.newChat', { agent: a.agent, account: a.id }, { timeoutMs: 120000 })
}

function moreMenu() {
  const f = folderById(state.folder)
  return [
    ...(f ? [{ heading: `‘${f.name}’` }, ...folderActions(f), 'sep'] : []),
    { label: '새 폴더 만들기', onClick: () => newFolder() },
    { label: state.view === 'hidden' ? '숨긴 대화 닫기' : `숨긴 대화 보기 (${state.hidden})`, disabled: state.view !== 'hidden' && !state.hidden, onClick: () => (state.view === 'hidden' ? showList() : showHidden()) },
    ...(state.view === 'hidden'
      ? [{ label: '여기 보이는 대화 모두 다시 꺼내기', disabled: !state.list?.items?.length, onClick: () => run('history.organize', { action: 'unhide', keys: state.list.items.map((i) => i.key) }) }]
      : ['sep', { label: '7일 지난 대화 모두 숨기기', onClick: () => hideOld(7) }, { label: '30일 지난 대화 모두 숨기기', onClick: () => hideOld(30) }])
  ]
}
async function hideOld(days) {
  const yes = await dialog({ title: `${days}일 지난 대화를 모두 숨길까요?`, text: '지워지지 않아요. ⋯ → 숨긴 대화에서 언제든 다시 꺼낼 수 있어요.', ok: '숨기기', input: false })
  if (yes) await run('history.hideAll', { folder: 'all', olderThanDays: days })
}

// ---------- views ----------
function showHidden() {
  Object.assign(state, { view: 'hidden', limit: PAGE, list: null })
  render()
  void loadList()
}
function showList() {
  Object.assign(state, { view: 'list', limit: PAGE, list: null })
  render()
  void loadList()
}

function renderHeader() {
  $('back').hidden = state.view !== 'hidden'
  const h = $('heading')
  h.replaceChildren(
    el('span', {}, state.view === 'hidden' ? '숨긴 대화' : '대화 기록'),
    el('span', { class: 'sub' }, String(state.view === 'hidden' ? state.hidden : state.total || ''))
  )
  $('q').placeholder = state.view === 'hidden' ? '숨긴 대화에서 검색' : '제목·폴더로 검색'
}

function renderFilters() {
  const box = $('filters')
  // agent chips: 전체 + every agent with chats, most recent first
  const chip = (id, text, count) =>
    el('button', {
      class: `chip${state.agent === id ? ' on' : ''}`,
      title: `${text}${count !== undefined ? ` · ${count}개` : ''}`,
      onclick: () => { state.agent = id; state.limit = PAGE; state.list = null; render(); void loadList() }
    }, id === 'all' ? null : logo(id, 'xs'), el('span', {}, text))
  const chips = el('div', { class: 'chips', role: 'toolbar', 'aria-label': '에이전트' },
    chip('all', '전체'),
    state.agents.map((a) => chip(a.id, a.label, a.count)))
  // project picker
  const f = folderById(state.folder)
  const picker = el('div', { class: 'picker-row' },
    el('button', {
      class: `picker${f ? ' set' : ''}`,
      'aria-haspopup': 'menu',
      title: f ? `${KIND_NAME[f.kind] ? `${KIND_NAME[f.kind]} · ` : ''}${f.path || f.name}` : '프로젝트별로 보기',
      onclick: (e) => { e.stopPropagation(); showMenu(pointUnder(e.currentTarget, true), projectMenu(), { wide: true }) }
    },
    svg(ICON.project, 'picon'),
    el('span', { class: 'pname' }, f ? f.name : '모든 프로젝트'),
    f && KIND_NAME[f.kind] ? el('span', { class: 'pkind' }, KIND_NAME[f.kind]) : null,
    svg(ICON.down, 'pdown')),
    f ? el('button', { class: 'icon-btn sm', title: '프로젝트 필터 끄기', 'aria-label': '프로젝트 필터 끄기', onclick: () => { state.folder = 'all'; state.list = null; render(); void loadList() } }, svg(ICON.close)) : null)
  box.replaceChildren(chips, picker)
  box.hidden = false
}

/** One chat: the whole row opens it. Right-click for model, folder, hide. */
function row(item) {
  const opening = state.busy === `open:${item.key}`
  const f = folderById(item.folder)
  const meta = [
    state.folder === 'all' && f && f.kind !== 'none' ? f.name : null,
    item.turns ? `${item.turns}턴` : null
  ].filter(Boolean)
  const menu = (at) => showMenu(at, chatMenu(item))
  const node = el('button', {
      class: `row${opening ? ' opening' : ''}`,
      title: `${item.title}\n${agentLabel(item.agent)}${f ? ` · ${f.name}` : ''}${item.cwd ? `\n${item.cwd}` : ''}\n\n누르면 열려요 · 우클릭: 다른 모델로·폴더로 옮기기·숨기기`,
      disabled: !!state.busy && !opening,
      onclick: () => open(item),
      oncontextmenu: (e) => { e.preventDefault(); menu(pointAt(e) || pointUnder(node)) },
      onkeydown: (e) => { if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); menu(pointUnder(node)) } }
    },
    logo(item.agent, 'sm'),
    el('span', { class: 'body' },
      el('span', { class: 'title' }, item.title),
      meta.length ? el('span', { class: 'meta' }, meta.join(' · ')) : null),
    el('span', { class: 'when' }, opening ? '여는 중…' : clock(item.end)))
  return node
}

function renderList() {
  const r = state.list
  if (!r) return [el('div', { class: 'skeleton' }), el('div', { class: 'skeleton' }), el('div', { class: 'skeleton' })]
  if (!r.items.length) {
    const why = state.query ? '다른 단어로 찾아보세요.' : state.view === 'hidden' ? '숨긴 대화가 없어요.' : state.folder !== 'all' || state.agent !== 'all' ? '필터를 바꿔 보세요.' : '에이전트와 대화하면 몇 초 안에 여기에 나타나요.'
    return [el('div', { class: 'empty' }, el('b', {}, state.query ? '맞는 대화가 없어요' : '대화가 없어요'), why)]
  }
  const out = []
  let last = ''
  for (const item of r.items) {
    const g = groupOf(item.end)
    if (g !== last) { out.push(el('div', { class: 'group' }, g)); last = g }
    out.push(row(item))
  }
  if (r.matched > r.items.length) {
    out.push(el('button', { class: 'more', onclick: () => { state.limit += PAGE; void loadList() } }, `${r.matched - r.items.length}개 더 보기`))
  }
  if (state.view === 'list') out.push(el('div', { class: 'hint' }, '대화를 우클릭하면 다른 모델로 이어가기 · 폴더로 옮기기 · 숨기기'))
  return out
}

function render() {
  renderHeader()
  renderFilters()
  main.replaceChildren(...renderList())
}

// ---------- wiring ----------
$('back').addEventListener('click', showList)
$('new-chat').addEventListener('click', async (e) => {
  e.stopPropagation()
  const at = pointUnder(e.currentTarget)
  showMenu(at, accountMenu())
  await loadAccounts() // fresh each time: the default may have changed in Orca's status bar
  if (menuEl) showMenu(at, accountMenu())
})
$('more-menu').addEventListener('click', (e) => { e.stopPropagation(); showMenu(pointUnder(e.currentTarget), moreMenu()) })
let typing = 0
$('q').addEventListener('input', (e) => {
  state.query = e.target.value.trim()
  state.limit = PAGE
  clearTimeout(typing)
  typing = setTimeout(() => void loadList(), 160)
})
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  if (menuEl) return closeMenu()
  if (state.view === 'hidden' && document.activeElement !== $('q')) showList()
})
$('refresh').addEventListener('click', async () => {
  const b = $('refresh')
  if (b.classList.contains('spin')) return
  b.classList.add('spin')
  try {
    const r = await request('history.refresh', undefined, { timeoutMs: 120000 })
    toast(r.message, !r.ok)
    await refreshView()
  } catch (err) {
    toast(err.message || String(err), true)
  } finally {
    b.classList.remove('spin')
  }
})
setInterval(() => { if (!state.busy && !menuEl) render() }, 60_000) // keep times current

// Live: the worker posts history.changed seconds after any conversation file changes;
// a 30 s poll while the panel is visible covers a worker that was not running yet.
let syncing = false
async function sync() {
  if (syncing || state.busy || menuEl || document.querySelector('.backdrop')) return
  syncing = true
  try {
    await refreshView()
  } catch {
    /* next tick tries again */
  } finally {
    syncing = false
  }
}
try { orca.plugin.on('history.changed', () => void sync()) } catch { /* older Orca: polling only */ }
setInterval(() => { if (document.visibilityState !== 'hidden') void sync() }, 30_000)

render()
refreshView().catch((err) => toast(err.message || String(err), true))
void loadModels()
setInterval(() => void loadModels(), 15 * 60_000)
