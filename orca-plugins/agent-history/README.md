# 대화 기록 (Orca plugin)

Right-sidebar panel for every coding agent's past conversations on this PC.

- **One list, newest first,** grouped by 오늘 / 어제 / 이번 주 / 이번 달 / month. Each row: agent logo, title, the project it belongs to and its turns, time. Filters on top: agent chips (전체, Claude, Codex, ...) and a project picker.
- **Projects come from the AI wiki, not from the folder a chat started in** (the Claude app starts most chats in one folder whatever they are about). The wiki's `projects/` and `topics/` pages link every conversation they were written from; a chat belongs to the page that links it (a project before a topic, the page linking it most before others). The wiki's work documents (`tasks/`, titled "프로젝트 - 작업") come first: a chat belongs to that project when the document links it, or when a daily page's line links both. Chats no page links yet (new, or too short for the wiki) are 분류 전. The picker lists 모든 프로젝트, 내 폴더 (folders you make, ⋯ or the picker's + 새 폴더), 프로젝트, 주제 and 분류 전, each with its count. Search matches titles, folders and project names.
- **새 대화 (chat+ button)**: pick the account a new Claude (or Codex / OpenCode) window starts with, among the PC's own sign-in and the accounts added to Orca (`orca account add`). It opens in the focused workspace as an app chat (falling back to a terminal when Orca can't open a chat there): the worker selects that account with `orca account select`, runs `orca agent launch --surface chat --focus`, then puts Orca's default account back, so other launches and the wiki ingest keep theirs. Orca binds the account when the chat starts (its session record keeps `CLAUDE_CONFIG_DIR`).
- **Right-click** (or Shift+F10) a chat: 열기, 다른 모델로 이어가기, 폴더로 옮기기 (into a folder you made, a new one, or back to its project), 숨기기 / 다시 보이기, 원본 기록 보기. With a project picked, ⋯ offers 이름 바꾸기 (projects too; empty restores the name), 모두 숨기기, and 폴더 지우기 for folders you made (their chats go back to their projects). ⋯ also opens 숨긴 대화 and hides everything older than 7 or 30 days.
- **다른 모델로 이어가기** (right-click a chat): the same agent reopens the same chat with another model (`claude --resume <id> --model <m>`, `codex resume <id> -m <m>`, `opencode -s <id> -m <m>`, `copilot --resume=<id> --model <m>`), or another agent (Claude, Codex, Gemini, OpenCode, Copilot, with any of its models) starts a new chat that first reads the saved transcript and carries on. Model lists come from Orca's model catalog, `gemini --list-models` and Copilot's past sessions (`~/.agents/lib/agent-models.mjs`, cached 6 h); 직접 입력… takes any model name. Gemini has no resume-by-id, so it can only take a chat over through the transcript.
- **Hidden chats** leave every list and count and wait under ⋯ → 숨긴 대화; nothing is deleted, and hiding does not touch the AI wiki. Filing and hiding are saved per PC in `~/.agents/history/<PC>.json` (synced with the hub, one file per PC so two PCs never edit the same file).
- **Click a conversation** and it opens right away. First through Orca's own resume (`agent.resume`), which opens it the way Orca's Session History does (the app view, per the agent's Chat | CLI setting). Orca refuses sessions it cannot tie to an account it manages (`agent_session_ownership_unknown`), which today is most of them; those open in the agent's CLI in a new Orca terminal in the conversation's folder (`claude --resume <id>`, `codex resume <id>`, `opencode -s <id>`, `copilot --resume <id>`). Orca's plugin API and CLI have no way to resume an existing session straight into its chat view.
- **Live:** the worker watches the Claude and Codex transcript folders and re-archives at most every 4 s while they change, then tells the panel to reload (plus a 30 s poll). A status bar item ("대화 N") keeps the worker alive and toggles the right sidebar.
- Automated runs (`claude -p`, the wiki ingest, `codex exec`) never show, even while still running: the worker checks the first message of sessions only Orca's history lists.

Sources, merged and de-duplicated by session id:

1. `~/.agents/state/archive-state.json`, kept by `~/.agents/conversation-archive.mjs` every 10 minutes: Claude Code, Codex, OpenCode, Copilot, Gemini; automated runs (`claude -p`, `codex exec`, the wiki ingest) are left out.
2. Orca's Agent Session History (`agent.listSessions`, newest 200): every agent Orca supports.

Files: `panel/index.html` + `panel/app.js` (HTML panel, styled from Orca's theme variables; conversation text is only ever inserted as text), `src/worker.ts` (Node worker), `src/protocol.ts` (request contract: history.folders, history.list, history.organize, history.hideAll, history.folder, history.resume, ...).

Logos in `assets/logos/` are from [simple-icons](https://simpleicons.org) 16.38.0 (CC0 1.0); the brands belong to their owners. Codex and OpenCode, absent there, are drawn as letter marks.

## Install on a PC

Needs the `~/.agents` hub (`setup-this-pc.ps1`) and Orca ≥ 1.4.259. Approval is per PC and must be given by the person:

```powershell
orca plugin dev load "$env:USERPROFILE\.agents\orca-plugins\agent-history" --json
```

It answers `approval_required` with the access list (`workspace:read`, `workspace:write`, `agent:launch`, `terminal:send`, `history:read`) and a fingerprint; after reviewing it, run the same command with `--approve <fingerprint>`.

## Develop

```sh
npx tsc -p .          # type-check the worker (src/node-shims.d.ts stands in for @types/node)
orca plugin test .    # src/worker.test.ts
orca plugin check .
orca plugin dev reload "<this folder>"   # after edits; new access needs a new approval
```
