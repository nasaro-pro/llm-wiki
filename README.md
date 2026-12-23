# llm-wiki

[한국어](#한국어) · [English](#english)

---

## 한국어

여러 AI 코딩 에이전트와 나눈 **대화를 자동으로 기록**하고, **LLM이 그 기록을 읽어 위키로 정리**하며, 에이전트가 일할 때 **그 위키를 자동으로 찾아 참고**하게 만드는 Windows용 개인 위키 시스템입니다. 여러 PC가 **내 GitHub 비공개 저장소** 하나를 함께 쓰며 기록을 공유합니다. 위키 상태를 보고 고치는 **웹 대시보드**와, [Orca](https://github.com/stablyai/orca)를 쓰면 **Orca 플러그인 2개**도 함께 설치됩니다.

이 저장소는 **빈 상태에서 시작하는 설치 키트**입니다. 개인 기록은 들어 있지 않습니다. 기록은 설치할 때 만들어지는 내 비공개 저장소(기본 이름 `llm-wiki-data`)에만 쌓입니다.

### 목차

1. [무엇을 하나](#무엇을-하나)
2. [준비물](#준비물)
3. [설치](#설치)
4. [설치 후 구조](#설치-후-구조)
5. [쓰는 법](#쓰는-법)
6. [작업 문서](#작업-문서)
7. [위키 대시보드](#위키-대시보드)
8. [Orca 플러그인](#orca-플러그인)
9. [설정](#설정)
10. [응답 규칙 (선택, 기본 꺼짐)](#응답-규칙-선택-기본-꺼짐)
11. [확인과 문제 해결](#확인과-문제-해결)
12. [업데이트](#업데이트)
13. [제거](#제거)
14. [알아 둘 점](#알아-둘-점)

### 무엇을 하나

| 단계 | 하는 일 | 파일 |
|---|---|---|
| 1. 기록 | 에이전트의 대화 저장소를 감시해 몇 초 안에 대화 하나를 마크다운 파일 하나로 옮기고, 하루 작업 기록(고친 파일, 실행한 명령)을 만듭니다. 비밀값으로 보이는 문자열은 가립니다. | `live-archiver.mjs`, `conversation-archive.mjs`, `lib/redact.mjs` |
| 2. 위키 정리 | 2시간마다 아직 반영하지 않은 대화를 8개씩 Claude Code(`claude -p`, 기본 `sonnet`)에 넘깁니다. `wiki/AGENTS.md` 규칙에 따라 다른 작업에서도 다시 쓸 지식은 주제 페이지에, 그날 한 일은 일일 페이지에 적습니다. 작업 문서는 건드리지 않습니다. `wiki/log.md`에 그 실행의 기록이 남아야 완료로 치고, 없으면 30분 뒤 다시 시도합니다. 두 PC가 동시에 정리하지 않게 잠금을 겁니다. | `wiki-ingest.mjs`, `wiki/AGENTS.md`, `lib/ingest-lock.mjs` |
| 3. 검색 | 위키를 `##` 제목 단위로 나눠 BM25(한국어는 두 글자 단위)와 로컬 임베딩(`Xenova/multilingual-e5-small`)으로 검색합니다. "최근", "요즘" 같은 말이 있으면 최근 페이지를 앞에 둡니다. 위키가 바뀌면 다음 검색 때 색인을 다시 만듭니다. | `wiki-rag.mjs`, `rag/` |
| 4. 자동 참고 | Claude Code, Codex, Gemini CLI, Antigravity 훅이 질문마다 주제·일일 페이지에서 관련 구절을 "지시가 아닌 참고 자료"로 붙입니다. 관련도가 기준을 넘는 구절만, 최근 것부터 붙입니다. | `install-rag-hooks.mjs`, `wiki-rag.mjs` |
| 5. 작업 문서 | 하는 작업의 문서(`wiki/tasks/`)를 찾아 대화에 붙입니다. 그 대화의 AI가 문서를 읽고 이어서 일하고, 고칩니다. 문서가 없으면 지난 원본 대화를 찾아 새로 만듭니다. [작업 문서](#작업-문서) 참고. | `task-docs.mjs`, `skills/ai-wiki/references/task-doc.md` |
| 6. MCP 서버 | `ai-wiki` 서버가 `wiki_search`, `wiki_read`, `task_doc_find`, `task_doc_save`, `skills_list`, `skill_read`, `conversation_save` 도구를 줍니다. Claude Code, Codex, Gemini, Cursor, OpenCode, Copilot CLI, Claude 앱, VS Code, Antigravity에 등록됩니다. | `wiki-mcp.mjs`, `lib/app-links.mjs` |
| 7. 동기화 | 10분마다 비공개 저장소에서 받고 → 기록하고 → 정리하고 → 올립니다. 강제 푸시는 하지 않습니다. 커밋이나 올리기가 실패하면 `cloud-sync.log`와 대시보드에 표시하고 다음 실행 때 다시 합니다. | `cloud-sync.ps1`, `run-maintenance.vbs` |
| 8. 홈 페이지 | 비공개 저장소의 README를 위키 목차, 에이전트별 대화 수, 작업 기록 링크로 채웁니다. | `wiki-home.mjs` |
| 9. 대시보드 | `http://127.0.0.1:47392`에서 상태 감시, 위키 읽기·검색·편집, 통계, 자동 주입 기록, 구조도, 설정을 봅니다. | `dashboard/` |
| 10. Orca 플러그인 | Orca 오른쪽 사이드바의 "대화 기록" 패널과 상태 표시줄의 "위키" 버튼입니다. | `orca-plugins/` |

자동으로 기록되는 곳: Claude Code, Codex(CLI, 앱), OpenCode, GitHub Copilot CLI, Gemini CLI, Cursor, VS Code Copilot 채팅, Antigravity.
claude.ai와 ChatGPT는 대화가 서버에만 있습니다. 설정에서 데이터 내보내기로 받은 ZIP이 `다운로드` 폴더에 있으면 자동으로 가져옵니다. `node import-chat-export.mjs <zip>`으로 직접 가져오거나, MCP 도구 `conversation_save`로 대화를 저장할 수도 있습니다.

### 준비물

- Windows 10/11
- [Git](https://git-scm.com/), [GitHub CLI](https://cli.github.com/) (`gh auth login`으로 로그인)
- [Node.js](https://nodejs.org/) 22.5 이상 (`npm` 포함)
- [Claude Code](https://docs.claude.com/en/docs/claude-code): 위키 정리를 돌릴 PC에 하나 이상 필요합니다. 없어도 기록과 검색은 됩니다.
- 쓰는 에이전트들: 설치된 것만 자동으로 연결됩니다.
- (선택) [Orca](https://github.com/stablyai/orca) 1.4.259 이상: 있으면 Orca 플러그인 2개를 함께 설치합니다.
- 디스크 약 600 MB: 검색용 로컬 임베딩 실행 파일(약 470 MB)과 모델(약 130 MB, 처음 검색할 때 받음)

### 설치

PowerShell에서:

```powershell
git clone https://github.com/nasaro-pro/llm-wiki "$env:USERPROFILE\llm-wiki"
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\llm-wiki\setup-this-pc.ps1"
```

- **첫 PC**: 내 GitHub 계정에 비공개 저장소 `llm-wiki-data`를 만들고, 이 키트로 빈 위키를 `~/.agents`에 세웁니다.
- **두 번째 PC부터**: 같은 명령을 실행하면 이미 있는 `llm-wiki-data`를 받아 와서 기록을 함께 씁니다.
- **Orca가 있으면**: Orca CLI를 사용자 PATH에 넣고, 플러그인 2개를 불러옵니다. 플러그인마다 Orca에 요청하는 권한이 화면에 나오고, `y`를 눌러야 승인되어 불러옵니다. 이때 Orca가 켜져 있어야 합니다. 꺼져 있거나 `y`를 누르지 않으면 설치 끝에 나중에 실행할 명령을 보여 줍니다.
- 옵션
  - `-DataRepo <이름>`: 비공개 저장소 이름을 바꿉니다.
  - `-NoDesktopLink`: 바탕화면 `AI 위키` 바로가기를 만들지 않습니다.
  - `-NoOrcaPlugins`: Orca 플러그인을 불러오지 않습니다. Orca CLI PATH 등록은 그대로 합니다.
- 다시 실행해도 안전합니다. 처음 설치할 때 기존 `~/.agents`가 있으면 내용을 합친 뒤 `~/.agents.backup-<시각>`으로 남깁니다. 에이전트 설정 파일은 고치기 전에 `.bak-*`로 백업합니다. 이미 설치된 `~/.agents`의 프로그램 파일은 다시 실행해도 바뀌지 않습니다([업데이트](#업데이트) 참고).

설치가 끝나면 키트 폴더(`~/llm-wiki`)는 지워도 됩니다. 실제로 돌아가는 사본은 `~/.agents`에 있습니다.

### 설치 후 구조

```
~/.agents/                      ← 비공개 저장소 llm-wiki-data
├─ wiki/
│  ├─ AGENTS.md                 위키 운영 규칙 (LLM이 따름, 사람이 고침)
│  ├─ index.md · log.md         목차 · 변경 기록
│  ├─ raw/<PC>/                 자동 기록 원본 (읽기 전용)
│  │  ├─ conversations/<에이전트>/<YYYY-MM>/…md
│  │  ├─ worklog/<YYYY-MM-DD>.md
│  │  ├─ 알림/<YYYY-MM>.md       agent-board 알림 통로의 요약·보고 (최신이 위, 위키 정리가 주제 페이지에 녹임)
│  │  └─ 목록.md
│  └─ wiki/{tasks,topics,daily}/   작업 문서 · 주제 · 일일 페이지 (projects/는 옛 버전의 페이지)
├─ config/
│  ├─ common.json               모든 PC 공통 설정
│  └─ pc/<PC>.json              이 PC만의 설정 (공통 설정을 덮어씀)
├─ dashboard/                   위키 대시보드 (로컬 웹 서버, 빌드 없음)
├─ orca-plugins/
│  ├─ agent-history/            Orca "대화 기록" 패널
│  └─ wiki-dashboard/           Orca 상태 표시줄 "위키" 버튼
├─ skills/ai-wiki/              에이전트용 위키 사용법 스킬 (작업 문서 쓰는 법 포함)
├─ lib/                         공용 모듈 (설정, 비밀값 가리기, 앱 연결, 응답 규칙)
├─ rag/                         로컬 임베딩 검색 서비스
├─ history/<PC>.json            Orca 대화 기록 패널의 폴더·숨김 정리 (PC별)
├─ state/ · logs/               PC별 상태와 로그 (동기화 안 함)
└─ *.mjs · *.ps1 · *.vbs        위 표의 자동화
```

Windows 작업 스케줄러에 숨김 작업 세 개가 등록됩니다.

| 작업 | 언제 | 하는 일 |
|---|---|---|
| `AI-Agents-Maintenance` | 로그온 때, 10분마다 | 받기 → 스킬 연결 → 훅·MCP 복구 → 기록 → (2시간마다) 위키 정리 → 홈 페이지 → 올리기 → 대시보드가 꺼져 있으면 다시 켜기 |
| `AI-Agents-Live` | 로그온 때 | 실시간 기록기와 검색 서비스(`127.0.0.1:47391`) |
| `AI-Agents-Dashboard` | 로그온 때 | 위키 대시보드(`127.0.0.1:47392`) |

### 쓰는 법

평소에는 할 일이 없습니다. 에이전트와 대화하면 몇 초 안에 기록되고, 2시간마다 위키로 정리되며, 다음 대화부터 관련 내용이 자동으로 붙습니다.

- 에이전트에게 "지난번에 로그인 오류 어떻게 고쳤지?"처럼 물으면 훅이 붙인 자료나 `wiki_search`로 찾아 답합니다.
- 방금 나눈 대화는 원본에는 바로 저장되지만, 위키 페이지에는 다음 정리(최대 2시간) 뒤에 들어갑니다.
- 바탕화면 `AI 위키` 폴더에서 위키를 그냥 마크다운 파일로 열어 볼 수 있습니다.
- GitHub의 `llm-wiki-data` 저장소 첫 화면이 위키 홈입니다.

자주 쓰는 명령:

```powershell
node --no-warnings "$env:USERPROFILE\.agents\wiki-rag.mjs" search "지난번 로그인 오류 어떻게 고쳤지"   # 위키 검색
node --no-warnings "$env:USERPROFILE\.agents\wiki-ingest.mjs" --dry-run   # 정리 대기 목록 보기
node --no-warnings "$env:USERPROFILE\.agents\wiki-ingest.mjs" --now       # 지금 한 묶음 정리
node --no-warnings "$env:USERPROFILE\.agents\conversation-archive.mjs" --full   # 원본 전체 다시 만들기
node --no-warnings "$env:USERPROFILE\.agents\install-rag-hooks.mjs"       # 훅·MCP 다시 등록
node --no-warnings "$env:USERPROFILE\.agents\dashboard\ensure.mjs"       # 대시보드 작업 등록·시작 확인
```

### 작업 문서

작업 하나의 전체 흐름과 지금 상태를 적는 문서입니다. 다음 대화에서 처음부터 다시 설명하지 않아도 이어서 일할 수 있게 하려고 만듭니다.

- **위치와 이름**: `wiki/wiki/tasks/<프로젝트>-<작업>.md`, 제목은 `프로젝트 - 작업` (예: `내 블로그 - 댓글 기능`).
- **붙는 방식**: 메시지에 문서 제목이 나오거나, 키워드와 유사도가 모두 기준을 넘으면 붙습니다. 처음 한 번은 문서 전체가, 그다음부터는 경로 한 줄만 붙습니다. 다른 작업으로 넘어가면 그 작업의 문서로 바뀝니다.
- **만들고 고치는 쪽**: 위키 정리가 아니라 그 작업을 하는 대화의 AI입니다. 문서가 없으면 지난 원본 대화를 찾아 읽고 만듭니다. 모든 작업의 문서를 미리 만들지는 않습니다. 간단한 질문이나 조회에는 만들지 않습니다.
- **내용**: `한 줄 요약`, `현재 상태`, `남은 일`은 꼭 있고, 나머지는 20개 항목 목록에서 AI가 작업에 맞게 고릅니다. 최대 9,000자입니다. 쓰는 법은 [`skills/ai-wiki/references/task-doc.md`](skills/ai-wiki/references/task-doc.md)에 있습니다.
- **훅이 없는 앱**: OpenCode와 Copilot CLI, VS Code에는 지침 파일에 짧은 규칙이 들어가고, 그 밖의 앱은 MCP 도구 `task_doc_find`, `task_doc_save`를 씁니다.
- **Codex**: 훅이 새로 들어가거나 바뀌면 Codex가 한 번 승인을 묻습니다. 승인해야 위키 구절과 작업 문서가 붙습니다. Codex는 훅이 붙이는 글을 2,500토큰에서 자르므로, 두 훅 모두 한도를 8,000토큰(`additionalContextLimit`)으로 등록합니다.
- 끄려면 설정 `task.enabled`를 `false`로 바꾸세요.

```powershell
node --no-warnings "$env:USERPROFILE\.agents\task-docs.mjs" list                 # 작업 문서 목록
node --no-warnings "$env:USERPROFILE\.agents\task-docs.mjs" find "댓글 기능 이어서"   # 이 말에 붙을 문서
node --no-warnings "$env:USERPROFILE\.agents\task-docs.mjs" sources "댓글 기능"      # 문서를 만들 때 읽을 원본 대화
```

### 위키 대시보드

브라우저에서 `http://127.0.0.1:47392`를 엽니다. 이 PC에서만 열리고 로그인은 없습니다. 어두운 화면이 기본이고 밝은 모드로 바꿀 수 있습니다.

| 화면 | 주소 | 보여 주는 것 |
|---|---|---|
| 상태 | `#/status` | 실시간 기록기, 위키 정리(마지막 실행·다음 예정·대기 수), 검색 서비스, GitHub 동기화, 예약 작업 3개의 상태. 버튼: 지금 위키 정리, 지금 동기화 |
| 구조도 | `#/structure` | 시스템 흐름도(상자마다 실시간 상태)와 위키 페이지 연결 그래프 |
| 위키 | `#/wiki` | 위키 페이지 목록과 읽기 |
| 검색 | `#/search` | 훅·`wiki_search`와 같은 검색. 구절마다 점수와 주입 여부 |
| 통계 | `#/stats` | 에이전트·PC·날짜별 대화 수. 대화를 골라 다시 정리하기 |
| 주입 기록 | `#/injections` | 훅이 질문마다 무엇을 붙였는지(또는 왜 안 붙였는지) |
| 편집 | `#/edit` | 위키 페이지, `index.md`, `AGENTS.md`, 공유 스킬을 마크다운으로 고치기. 저장할 때마다 git 커밋이라 이전 버전 보기·되돌리기 가능 |
| 설정 | `#/settings` | 아래 [설정](#설정) 값을 모든 PC 공통 또는 이 PC만으로 바꾸기 |

설계와 API 목록은 [`dashboard/DESIGN.md`](dashboard/DESIGN.md)에 있습니다.

### Orca 플러그인

Orca를 쓰는 PC에만 해당합니다. 설치 스크립트가 불러오지 못했으면 Orca를 켠 채로 직접 실행하세요. 권한 목록과 함께 승인 명령(`--approve <지문>`)이 나오면 그 명령을 다시 실행하면 됩니다.

```powershell
orca plugin dev load "$env:USERPROFILE\.agents\orca-plugins\agent-history"
orca plugin dev load "$env:USERPROFILE\.agents\orca-plugins\wiki-dashboard"
```

- **대화 기록** (`agent-history`): 오른쪽 사이드바에 이 PC의 모든 에이전트 대화를 최신순으로 보여 줍니다. 작업 문서와 위키 페이지를 기준으로 프로젝트별로 묶고, 에이전트·프로젝트로 거를 수 있습니다. 누르면 그 대화를 다시 엽니다. 오른쪽 클릭으로 다른 모델로 이어가기, 폴더로 옮기기, 숨기기를 할 수 있습니다. 자세한 내용은 [`orca-plugins/agent-history/README.md`](orca-plugins/agent-history/README.md).
- **위키 대시보드 버튼** (`wiki-dashboard`): 상태 표시줄의 "위키" 버튼입니다. 누르면 대시보드를 기본 브라우저로 엽니다(꺼져 있으면 켭니다). 버튼 글자에 상태가 나옵니다(`위키 · 대기 12`, `위키 · 정리 중`, `위키 · 문제 N`). 자세한 내용은 [`orca-plugins/wiki-dashboard/README.md`](orca-plugins/wiki-dashboard/README.md).
- 두 플러그인 모두 Orca 내부 기능을 쓰므로 Orca가 크게 업데이트되면 일부 동작이 바뀔 수 있습니다.

### 설정

설정은 세 층으로 읽습니다: 기본값 ← `config/common.json`(모든 PC) ← `config/pc/<PC 이름>.json`(이 PC만) ← 환경 변수. 대시보드 설정 화면에서 바꾸는 것이 가장 쉽습니다. 파일을 직접 고칠 때는 `{ "ingest": { "batch": 4 } }`처럼 중첩 JSON으로 씁니다. 잘못된 값은 무시하고 아래 층 값을 씁니다.

| 키 | 기본값 | 뜻 |
|---|---|---|
| `ingest.enabled` | `true` | 위키 정리 켜기. 끄면 10분 작업이 정리를 건너뜁니다(대시보드 버튼은 그대로 동작) |
| `ingest.intervalMinutes` | `120` | 정리 최소 간격(분) |
| `ingest.retryMinutes` | `30` | 정리가 실패한 뒤 다시 시도까지(분) |
| `ingest.quietMinutes` | `30` | 이 시간 안에 메시지가 오간 대화는 진행 중으로 보고 건너뜀(분) |
| `ingest.batch` | `8` | 한 번에 정리할 대화 수 |
| `ingest.timeoutMinutes` | `25` | 한 번 정리의 시간 제한(분) |
| `ingest.model` | `sonnet` | 정리 모델: `sonnet`, `haiku`, `opus` |
| `rag.maxContext` | `5000` | 질문마다 붙이는 위키 내용과 `wiki_search` 결과의 최대 글자 수 |
| `rag.chunk` | `1200` | 검색 구절 길이(바꾸면 색인을 다시 만듦) |
| `rag.zAlone` | `3.0` | 키워드가 안 맞아도 유사도만으로 붙이는 기준(z). 낮추면 더 자주 붙음 |
| `rag.zKeyword` | `2.3` | 키워드가 맞은 구절을 붙이는 유사도 기준(z) |
| `rag.keywordCoverage` | `0.4` | 키워드 일치로 칠 질문 단어 포함 비율 |
| `rag.keywordScore` | `12` | 키워드 일치로 칠 최소 BM25 점수 |
| `task.enabled` | `true` | [작업 문서](#작업-문서) 붙이기 |
| `task.maxChars` | `9000` | 작업 문서 하나의 최대 글자 수 |
| `dashboard.port` | `47392` | 대시보드 포트 |
| `rules.clarifyLevel` | `1` | 의도 확인 규칙 단계(1 = 끔). [응답 규칙](#응답-규칙-선택-기본-꺼짐) 참고 |
| `rules.korean` | `false` | 모든 AI가 한국어로 답하게 하기 |
| `rules.format` | `false` | `lib/agent-format.mjs`의 답변 형식 규칙 적용 |

환경 변수: `AI_WIKI_MODEL`(정리 모델), `AI_WIKI_BATCH`(정리 대화 수), `AI_WIKI_DASHBOARD_PORT`(대시보드 포트), `AI_WIKI_RAG_PORT`(검색 서비스 포트, 기본 47391), `AI_WIKI_CLAUDE_CONFIG_DIR`(위키 정리 사용량을 낼 Claude 로그인 폴더). `AI_WIKI_CLAUDE_CONFIG_DIR`가 없으면 Orca에서 고른 Claude 계정을, Orca가 없으면 PC의 `claude` 로그인을 씁니다.

### 응답 규칙 (선택, 기본 꺼짐)

모든 에이전트에 같은 응답 규칙을 넣는 기능입니다. 설치 직후에는 모두 꺼져 있고 아무것도 넣지 않습니다. 켜면 각 에이전트의 전역 지침 파일(`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.gemini/GEMINI.md`, `~/.config/opencode/AGENTS.md`, `~/.copilot/copilot-instructions.md`)에 표시 줄(`<!-- ai-hub:... -->`)로 감싼 블록을 넣고, VS Code 지침과 `ai-wiki` MCP 안내문에도 넣습니다. 표시 줄 밖의 내용은 건드리지 않습니다.

- `rules.clarifyLevel` (의도 확인): AI가 요청을 실행하기 전에 의도를 얼마나 확인할지 정합니다.
  - 1: 규칙 없음(AI 원래대로)
  - 2: 목적이 불분명하거나 결과물 종류가 갈릴 때, 되돌리기 어려운 행동 전에만 묻기
  - 3: 목적·대상·범위·결과물·방법·완료 기준 중 확정 안 된 것은 먼저 묻기. 선택지마다 얻는 것·잃는 것을 간략히
  - 4: 3에 더해 이름·위치·문구 같은 세부도 묻기(선택지 3개 이상, 선택지마다 근거·얻는 것·잃는 것 각 1~3줄). 실행 전에 읽기 쉬운 실무 수준 작업 계획서(맨 위 한눈에 칸, 방법은 ✔/✘ 카드, 파일 단위 변경과 전후 비교)를 답변 본문에 써서 보고하고 질문 창으로 승인받기(승인 / 고칠 점 있음 / 중단)
  - 5: 4에 더해 구현의 모든 단계를 코드 수준(어느 파일의 어느 메소드로, 어디서 무엇을 해서 어디서 무엇을 하게 하는지)까지 하나하나 묻고(선택지는 항상 4개) 얻는 것·잃는 것을 빠짐없이 붙이기. 계획서도 메소드 단위로 쓰기. 작업 중 판단할 일마다 묻기
- `rules.korean`: 모든 AI가 한국어로 답합니다.
- `rules.format`: `lib/agent-format.mjs`의 `FORMAT_RULES`에 직접 적은 답변 형식을 질문마다 붙입니다. 처음에는 비어 있어서 켜도 아무것도 들어가지 않습니다.

대시보드 설정 화면이나 `config/pc/<PC>.json`에서 바꾸면 다음 10분 작업 때 반영됩니다. 바로 반영하려면 `node --no-warnings "$env:USERPROFILE\.agents\install-rag-hooks.mjs" --rules`를 실행하세요. 다시 끄면 넣었던 블록을 지웁니다.

### 확인과 문제 해결

- 가장 먼저 대시보드 상태 화면(`#/status`)을 보세요. 멈춘 부분이 빨간색으로 나옵니다.
- 로그: `~/.agents/logs/` (`live-archiver.log`, `conversation-archive.log`, `wiki-ingest.log`, `cloud-sync.log`, `dashboard.log`)
- 작업 상태: `Get-ScheduledTask AI-Agents-* | Get-ScheduledTaskInfo`
- MCP 등록 확인: `claude mcp get ai-wiki`
- 훅이나 MCP가 빠졌으면 `install-rag-hooks.mjs`를 실행하세요. 10분마다 자동으로도 실행됩니다.
- 위키 정리가 "로그인 만료"로 실패하면 그 PC에서 `claude`를 한 번 실행해 다시 로그인하세요.
- 대시보드가 안 열리면 `node --no-warnings "$env:USERPROFILE\.agents\dashboard\ensure.mjs"`를 실행하세요. 포트가 겹치면 `dashboard.port`를 바꾸세요.
- 검색이 키워드로만 돌면(검색 결과에 `mode: keyword`) 실시간 기록기가 꺼진 것입니다. `Start-ScheduledTask AI-Agents-Live`로 켜세요.
- 위키 정리는 Claude Code 사용량을 씁니다. 줄이려면 `ingest.batch`를 낮추거나, `ingest.intervalMinutes`를 늘리거나, `ingest.model`을 `haiku`로 바꾸세요.
- 위키 페이지와 정리 지시는 한국어입니다(`wiki/AGENTS.md`, `wiki-ingest.mjs`).

### 업데이트

설치 스크립트를 다시 실행해도 이미 설치된 `~/.agents`의 프로그램 파일은 바뀌지 않습니다. 새 버전으로 올리려면 손으로 복사합니다.

1. 새 키트를 받습니다: `git clone https://github.com/nasaro-pro/llm-wiki "$env:USERPROFILE\llm-wiki-new"`
2. 아래 프로그램 파일·폴더만 `~/.agents`에 덮어씁니다. **`wiki/`, `config/`, `history/`, `state/`, `logs/`는 복사하지 마세요.** 기록·설정이 지워집니다. 덮어쓰기 전에 `~/.agents`를 다른 곳에 복사해 두면 안전합니다.
   - 최상위: `*.mjs`, `*.ps1`, `*.vbs`, `claude-skip.txt`, `.gitignore`, `.gitattributes`
   - 폴더: `lib/`, `rag/`(`node_modules`, `models` 제외), `dashboard/`, `orca-plugins/`, `skills/ai-wiki/`
   - `wiki/AGENTS.md`는 직접 고친 적이 없을 때만 덮어씁니다. 직접 고쳤다면 새 파일의 `wiki/ (LLM이 관리)`와 `작업 1: ingest` 부분을 옮겨 적으세요. 옮기지 않으면 정리가 옛 규칙대로 프로젝트 페이지를 쓰려다 막힙니다.

   ```powershell
   $new = "$env:USERPROFILE\llm-wiki-new"; $hub = "$env:USERPROFILE\.agents"
   Copy-Item "$new\*.mjs", "$new\*.ps1", "$new\*.vbs", "$new\claude-skip.txt", "$new\.gitignore", "$new\.gitattributes" $hub -Force
   foreach ($d in 'lib', 'rag', 'dashboard', 'orca-plugins', 'skills\ai-wiki') { robocopy "$new\$d" "$hub\$d" /E /XD node_modules models /NFL /NDL /NJH /NJS /NP }
   ```
3. 새 의존성을 받고 훅·MCP를 다시 등록합니다.

   ```powershell
   npm install --prefix "$env:USERPROFILE\.agents\rag" --no-audit --no-fund
   node --no-warnings "$env:USERPROFILE\.agents\install-rag-hooks.mjs"
   ```
4. 대시보드 작업은 다음 10분 작업이 자동으로 등록하고 켭니다. Orca 플러그인은 위 [Orca 플러그인](#orca-플러그인)의 명령으로 불러옵니다.
5. 바뀐 파일은 다음 동기화 때 비공개 저장소에 올라가고, 다른 PC들도 10분 안에 받아 갑니다. 다른 PC에서는 3·4·6단계만 하면 됩니다.
6. PC를 다시 시작하거나 로그아웃했다가 로그인합니다. 켜져 있던 실시간 기록기와 대시보드는 그때 새 파일을 읽습니다.

옛 버전에서 올리면 `wiki/wiki/projects/` 페이지는 지워지지 않고 그대로 남습니다. 더는 새로 쓰지 않고, 원본 대화를 찾는 데만 씁니다.

### 제거

```powershell
Unregister-ScheduledTask AI-Agents-Maintenance, AI-Agents-Live, AI-Agents-Dashboard -Confirm:$false
orca plugin dev unload "$env:USERPROFILE\.agents\orca-plugins\agent-history"    # Orca를 쓰는 경우
orca plugin dev unload "$env:USERPROFILE\.agents\orca-plugins\wiki-dashboard"
```

그다음 에이전트 설정 파일에서 `wiki-rag.mjs`, `task-docs.mjs`, `wiki-mcp.mjs`, `skills-sync.ps1`, `format-hook.mjs` 항목과 `<!-- ai-hub:... -->` 블록을 지우거나 `.bak-*` 백업으로 되돌리세요. 마지막으로 `~/.agents`와 바탕화면 `AI 위키` 바로가기를 지우면 됩니다. 비공개 저장소 `llm-wiki-data`는 GitHub에 남아 있으니 필요 없으면 GitHub에서 지우세요.

### 알아 둘 점

- 기록된 대화는 **비공개 저장소**에 올라갑니다. 비밀값 가리기(`lib/redact.mjs`)는 흔한 형식(API 키, 토큰, 개인 키, `password=`)만 잡습니다.
- 원본 대화에 들어 있는 지시문은 데이터로만 다룹니다. 정리 단계의 Claude는 위키 폴더 안에서만, 명령 실행과 웹 접근이 막힌 채로 실행됩니다.
- 대시보드는 `127.0.0.1`에서만 열리고, 편집은 `~/.agents` 안의 정해진 파일만 할 수 있습니다.
- 자동으로 AI 모델을 부르는 것은 위키 정리 하나뿐입니다. 훅의 검색은 로컬 모델만 씁니다. 작업 문서는 대화하던 AI가 쓰므로 그 대화의 사용량에 들어갑니다.

---

## English

A personal wiki system for Windows. It **records your conversations with AI coding agents automatically**, lets an **LLM turn those records into a wiki**, and makes your agents **look things up in that wiki** while they work. Several PCs share the same records through **one private GitHub repo of your own**. It also installs a **web dashboard** to watch and edit the wiki and, if you use [Orca](https://github.com/stablyai/orca), **two Orca plugins**.

This repo is an **install kit that starts empty**. It contains no personal records. Records go only to the private repo that setup creates (default name `llm-wiki-data`).

The wiki pages, the organizing prompts and the dashboard screens are in Korean.

### Contents

1. [What it does](#what-it-does)
2. [Requirements](#requirements)
3. [Install](#install)
4. [Layout after install](#layout-after-install)
5. [Everyday use](#everyday-use)
6. [Work documents](#work-documents)
7. [Wiki dashboard](#wiki-dashboard)
8. [Orca plugins](#orca-plugins)
9. [Settings](#settings)
10. [Standing rules (optional, off by default)](#standing-rules-optional-off-by-default)
11. [Checks and troubleshooting](#checks-and-troubleshooting)
12. [Updating](#updating)
13. [Uninstall](#uninstall)
14. [Good to know](#good-to-know)

### What it does

| Step | What happens | Files |
|---|---|---|
| 1. Record | Watches each agent's conversation store and, within seconds, writes each conversation to one Markdown file. Also builds a daily work log (files changed, commands run). Secret-looking strings are masked. | `live-archiver.mjs`, `conversation-archive.mjs`, `lib/redact.mjs` |
| 2. Organize | Every 2 hours, passes up to 8 not-yet-organized conversations to Claude Code (`claude -p`, `sonnet` by default). By the rules in `wiki/AGENTS.md`, Claude puts knowledge worth reusing in other work into topic pages and what was done that day into daily pages. It does not touch work documents. A run counts as done only when it left its own line in `wiki/log.md`; otherwise it is tried again 30 minutes later. A lock keeps two PCs from organizing at the same time. | `wiki-ingest.mjs`, `wiki/AGENTS.md`, `lib/ingest-lock.mjs` |
| 3. Search | Splits the wiki at `##` headings and searches it with BM25 (Korean on character bigrams) plus a local embedding model (`Xenova/multilingual-e5-small`). Words like "recent" or "latest" put newer pages first. The index is rebuilt on the next search after the wiki changes. | `wiki-rag.mjs`, `rag/` |
| 4. Auto-context | With each prompt, hooks in Claude Code, Codex, Gemini CLI and Antigravity add matching passages from topic and daily pages, marked as reference data, not instructions. Only passages above the relevance bar are added, newest first. | `install-rag-hooks.mjs`, `wiki-rag.mjs` |
| 5. Work documents | Finds the document of the work being discussed (`wiki/tasks/`) and adds it to the conversation. The AI in that conversation reads it, continues from it and updates it. If there is none, it finds the past conversations and writes one. See [Work documents](#work-documents). | `task-docs.mjs`, `skills/ai-wiki/references/task-doc.md` |
| 6. MCP server | The `ai-wiki` server provides `wiki_search`, `wiki_read`, `task_doc_find`, `task_doc_save`, `skills_list`, `skill_read` and `conversation_save`. Setup registers it with Claude Code, Codex, Gemini, Cursor, OpenCode, Copilot CLI, the Claude app, VS Code and Antigravity. | `wiki-mcp.mjs`, `lib/app-links.mjs` |
| 7. Sync | Every 10 minutes: pull from the private repo, record, organize, push. Never force-pushes. A failed commit or push is shown in `cloud-sync.log` and on the dashboard, and tried again on the next run. | `cloud-sync.ps1`, `run-maintenance.vbs` |
| 8. Home page | Writes the private repo's README: wiki contents, conversation counts per agent, and work-log links. | `wiki-home.mjs` |
| 9. Dashboard | `http://127.0.0.1:47392`: status, reading, searching and editing the wiki, statistics, the log of added context, a system diagram, settings. | `dashboard/` |
| 10. Orca plugins | A "conversation history" panel in Orca's right sidebar and a "wiki" button in its status bar. | `orca-plugins/` |

Recorded automatically: Claude Code, Codex (CLI and app), OpenCode, GitHub Copilot CLI, Gemini CLI, Cursor, VS Code Copilot chat and Antigravity.
claude.ai and ChatGPT keep conversations only on their servers. A data-export ZIP in your `Downloads` folder is imported automatically. You can also run `node import-chat-export.mjs <zip>`, or save a chat with the MCP tool `conversation_save`.

### Requirements

- Windows 10/11
- [Git](https://git-scm.com/) and [GitHub CLI](https://cli.github.com/), logged in with `gh auth login`
- [Node.js](https://nodejs.org/) 22.5+ (with `npm`)
- [Claude Code](https://docs.claude.com/en/docs/claude-code) on at least one PC to organize the wiki. Recording and search work without it.
- The agents you use. Only installed ones are connected.
- (Optional) [Orca](https://github.com/stablyai/orca) 1.4.259+: if present, the two Orca plugins are installed too.
- About 600 MB of disk: the local embedding runtime (~470 MB) and model (~130 MB, downloaded on the first search)

### Install

In PowerShell:

```powershell
git clone https://github.com/nasaro-pro/llm-wiki "$env:USERPROFILE\llm-wiki"
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\llm-wiki\setup-this-pc.ps1"
```

- **First PC**: creates the private repo `llm-wiki-data` on your GitHub account and sets up an empty wiki at `~/.agents` from this kit.
- **Every later PC**: the same command clones your existing `llm-wiki-data`, so all PCs share the same records.
- **With Orca**: puts the Orca CLI on your user PATH and loads the two plugins. For each plugin it shows the access the plugin asks Orca for and loads it only when you answer `y`. Orca must be running. If it is not, or you answer no, setup prints the commands to run later.
- Options
  - `-DataRepo <name>`: a different name for the private repo.
  - `-NoDesktopLink`: no `AI 위키` (AI wiki) link on the desktop.
  - `-NoOrcaPlugins`: do not load the Orca plugins. The Orca CLI still goes on PATH.
- Safe to run again. On the first install an existing `~/.agents` is merged in and kept as `~/.agents.backup-<time>`. Agent settings files are backed up as `.bak-*` before any change. Running setup again does not change the program files of an existing `~/.agents` (see [Updating](#updating)).

After setup you can delete the kit folder (`~/llm-wiki`). The working copy lives in `~/.agents`.

### Layout after install

```
~/.agents/                      ← your private repo llm-wiki-data
├─ wiki/
│  ├─ AGENTS.md                 rules for the wiki (the LLM follows them, you edit them)
│  ├─ index.md · log.md         contents · change log
│  ├─ raw/<PC>/                 recorded source files (read-only)
│  │  ├─ conversations/<agent>/<YYYY-MM>/…md
│  │  ├─ worklog/<YYYY-MM-DD>.md
│  │  ├─ 알림/<YYYY-MM>.md       summaries and reports from agent-board's notices (newest first; the ingest folds them into topic pages)
│  │  └─ 목록.md                list of all conversations
│  └─ wiki/{tasks,topics,daily}/   work documents · topics · daily pages (projects/ holds an older version's pages)
├─ config/
│  ├─ common.json               settings for every PC
│  └─ pc/<PC>.json              settings for this PC only (override common.json)
├─ dashboard/                   wiki dashboard (local web server, no build step)
├─ orca-plugins/
│  ├─ agent-history/            Orca "conversation history" panel
│  └─ wiki-dashboard/           Orca status bar "wiki" button
├─ skills/ai-wiki/              skill that tells agents how to use the wiki and write work documents
├─ lib/                         shared modules (settings, secret masking, app links, standing rules)
├─ rag/                         local embedding search service
├─ history/<PC>.json            folders and hidden chats of the Orca history panel (per PC)
├─ state/ · logs/               per-PC state and logs (not synced)
└─ *.mjs · *.ps1 · *.vbs        the automation in the table above
```

Setup registers three hidden tasks in Windows Task Scheduler.

| Task | When | What it does |
|---|---|---|
| `AI-Agents-Maintenance` | at logon, every 10 min | pull → link skills → repair hooks and MCP → record → (every 2 h) organize → home page → push → restart the dashboard if it is down |
| `AI-Agents-Live` | at logon | live recorder and search service (`127.0.0.1:47391`) |
| `AI-Agents-Dashboard` | at logon | wiki dashboard (`127.0.0.1:47392`) |

### Everyday use

There is nothing to do day to day. Conversations are recorded within seconds, organized into the wiki every 2 hours, and from then on matching parts are added to your agents' context.

- Ask an agent things like "how did we fix the login bug last time?". It answers from the added context or with `wiki_search`.
- A conversation you just had is saved as a source file right away, but reaches the wiki pages only after the next organizing run (at most 2 hours).
- The desktop folder `AI 위키` opens the wiki as plain Markdown files.
- The front page of your `llm-wiki-data` repo on GitHub is the wiki home.

Common commands:

```powershell
node --no-warnings "$env:USERPROFILE\.agents\wiki-rag.mjs" search "how did we fix the login bug"   # search the wiki
node --no-warnings "$env:USERPROFILE\.agents\wiki-ingest.mjs" --dry-run   # show what waits to be organized
node --no-warnings "$env:USERPROFILE\.agents\wiki-ingest.mjs" --now       # organize one batch now
node --no-warnings "$env:USERPROFILE\.agents\conversation-archive.mjs" --full   # rebuild all source files
node --no-warnings "$env:USERPROFILE\.agents\install-rag-hooks.mjs"       # register hooks and MCP again
node --no-warnings "$env:USERPROFILE\.agents\dashboard\ensure.mjs"       # make sure the dashboard task exists and runs
```

### Work documents

A work document holds the whole story and the current state of one piece of work, so the next conversation can continue without you explaining it again.

- **Place and name**: `wiki/wiki/tasks/<project>-<work>.md`, titled `project - work` (for example `My blog - comments`).
- **When it is added**: when your message names the document's title, or when both its keywords and its similarity pass the bar. The whole document is added once, then one line with its path. When you move to other work, that work's document takes over.
- **Who writes it**: the AI in the conversation doing the work, not the organizing run. If there is no document, it finds and reads the past conversations and writes one. Documents are not made for everything in advance, and not for simple questions or lookups.
- **Contents**: `한 줄 요약` (summary), `현재 상태` (current state) and `남은 일` (what is left) are required. The AI picks the rest from a list of 20 sections. The limit is 9,000 characters. The guide is [`skills/ai-wiki/references/task-doc.md`](skills/ai-wiki/references/task-doc.md) (Korean).
- **Apps without hooks**: OpenCode, Copilot CLI and VS Code get a short rule in their instruction files. Other apps use the MCP tools `task_doc_find` and `task_doc_save`.
- **Codex** asks once to approve a hook that is new or changed. Wiki passages and work documents are added only after you approve. Codex cuts a hook's text at 2,500 tokens, so both hooks are registered with a limit of 8,000 (`additionalContextLimit`).
- To turn this off, set `task.enabled` to `false`.

```powershell
node --no-warnings "$env:USERPROFILE\.agents\task-docs.mjs" list                        # all work documents
node --no-warnings "$env:USERPROFILE\.agents\task-docs.mjs" find "continue the comments"   # the document this message would get
node --no-warnings "$env:USERPROFILE\.agents\task-docs.mjs" sources "blog comments"       # past conversations to read when writing one
```

### Wiki dashboard

Open `http://127.0.0.1:47392` in a browser. It is reachable only from this PC and has no login. Dark by default, with a light mode.

| Screen | Address | What it shows |
|---|---|---|
| Status | `#/status` | live recorder, wiki organizing (last run, next run, waiting count), search service, GitHub sync, the three tasks. Buttons: organize now, sync now |
| Structure | `#/structure` | system flow diagram with live status on each box, and the link graph of wiki pages |
| Wiki | `#/wiki` | list and read wiki pages |
| Search | `#/search` | the same search the hooks and `wiki_search` use, with each passage's score and whether it would be added |
| Statistics | `#/stats` | conversations per agent, PC and day; pick conversations to organize again |
| Injections | `#/injections` | what the hooks added to each prompt, or why they added nothing |
| Edit | `#/edit` | edit wiki pages, `index.md`, `AGENTS.md` and shared skills as Markdown. Every save is a git commit, so you can view and restore earlier versions |
| Settings | `#/settings` | change the [settings](#settings) for every PC or for this PC only |

Design notes and the API list are in [`dashboard/DESIGN.md`](dashboard/DESIGN.md) (Korean).

### Orca plugins

Only for PCs with Orca. If setup could not load them, run these with Orca open. When Orca answers with the access list and an approve command (`--approve <fingerprint>`), run that command.

```powershell
orca plugin dev load "$env:USERPROFILE\.agents\orca-plugins\agent-history"
orca plugin dev load "$env:USERPROFILE\.agents\orca-plugins\wiki-dashboard"
```

- **Conversation history** (`agent-history`): a right-sidebar panel with every agent conversation on this PC, newest first, grouped by project using the work documents and wiki pages, with agent and project filters. Click to reopen a conversation. Right-click to continue it with another model, move it to a folder, or hide it. See [`orca-plugins/agent-history/README.md`](orca-plugins/agent-history/README.md).
- **Wiki dashboard button** (`wiki-dashboard`): a "위키" (wiki) button in the status bar. Click it to open the dashboard in your default browser (it starts the dashboard if needed). The button text shows the state (`위키 · 대기 12` = 12 waiting, `위키 · 정리 중` = organizing, `위키 · 문제 N` = N problems). See [`orca-plugins/wiki-dashboard/README.md`](orca-plugins/wiki-dashboard/README.md).
- Both plugins use Orca internals, so a major Orca update may change some of their behavior.

### Settings

Settings are read in layers: defaults ← `config/common.json` (every PC) ← `config/pc/<PC name>.json` (this PC) ← environment variables. The dashboard's settings screen is the easiest way to change them. When editing a file by hand, use nested JSON such as `{ "ingest": { "batch": 4 } }`. An invalid value is ignored and the layer below is used.

| Key | Default | Meaning |
|---|---|---|
| `ingest.enabled` | `true` | organize the wiki. Off: the 10-minute task skips it (the dashboard buttons still work) |
| `ingest.intervalMinutes` | `120` | minimum minutes between organizing runs |
| `ingest.retryMinutes` | `30` | minutes before retrying after a failed run |
| `ingest.quietMinutes` | `30` | conversations with messages in this many minutes count as ongoing and wait |
| `ingest.batch` | `8` | conversations per run |
| `ingest.timeoutMinutes` | `25` | time limit for one run |
| `ingest.model` | `sonnet` | model for organizing: `sonnet`, `haiku`, `opus` |
| `rag.maxContext` | `5000` | maximum characters added per prompt and per `wiki_search` result |
| `rag.chunk` | `1200` | passage length for search (changing it rebuilds the index) |
| `rag.zAlone` | `3.0` | similarity bar (z) for adding a passage without matching keywords. Lower = added more often |
| `rag.zKeyword` | `2.3` | similarity bar (z) for a passage whose keywords match |
| `rag.keywordCoverage` | `0.4` | share of the prompt's words a passage must contain to count as a keyword match |
| `rag.keywordScore` | `12` | minimum BM25 score for a keyword match |
| `task.enabled` | `true` | add [work documents](#work-documents) to conversations |
| `task.maxChars` | `9000` | maximum characters of one work document |
| `dashboard.port` | `47392` | dashboard port |
| `rules.clarifyLevel` | `1` | level of the "check the intent first" rule (1 = off). See [Standing rules](#standing-rules-optional-off-by-default) |
| `rules.korean` | `false` | make every AI answer in Korean |
| `rules.format` | `false` | apply the answer-format rules in `lib/agent-format.mjs` |

Environment variables: `AI_WIKI_MODEL` (organizing model), `AI_WIKI_BATCH` (conversations per run), `AI_WIKI_DASHBOARD_PORT` (dashboard port), `AI_WIKI_RAG_PORT` (search service port, default 47391), `AI_WIKI_CLAUDE_CONFIG_DIR` (the Claude login folder that pays for organizing). Without it, organizing uses the Claude account selected in Orca, or the PC's own `claude` login when there is no Orca.

### Standing rules (optional, off by default)

These put the same answering rules into every agent. Right after setup they are all off and nothing is added. When on, a block wrapped in marker lines (`<!-- ai-hub:... -->`) goes into each agent's global instruction file (`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.gemini/GEMINI.md`, `~/.config/opencode/AGENTS.md`, `~/.copilot/copilot-instructions.md`), into VS Code's instructions and into the `ai-wiki` MCP instructions. Nothing outside the markers is touched. The rule texts are in Korean.

- `rules.clarifyLevel` (check the intent): how much the AI confirms what you mean before acting.
  - 1: no rule (the AI's own behavior)
  - 2: ask only when the goal is unclear or the kind of result could differ, and before hard-to-undo actions
  - 3: ask first about anything not settled (goal, target, scope, result, method, done criteria), each option with a short gain and cost
  - 4: 3, plus details such as names, locations and wording (at least 3 options per question, each with grounds, gains and costs, 1-3 lines each). Before acting, the AI reports a readable project-grade work plan ("at a glance" box on top, methods as ✔/✘ cards, changes per file with before/after excerpts) in its reply and asks for approval in a question window (approve / changes / stop)
  - 5: 4, plus every implementation step asked down to code (which method in which file, what it does, who calls it and what it calls), always 4 options per question, each with every gain and cost; the plan lists the changes per method, and every judgement call during the work is asked
- `rules.korean`: every AI answers in Korean.
- `rules.format`: adds the answer format you write into `FORMAT_RULES` in `lib/agent-format.mjs` to every prompt. It starts empty, so turning it on adds nothing until you write rules.

Changes in the dashboard or in `config/pc/<PC>.json` apply at the next 10-minute run. To apply them now, run `node --no-warnings "$env:USERPROFILE\.agents\install-rag-hooks.mjs" --rules`. Turning a rule off removes its blocks again.

### Checks and troubleshooting

- Start with the dashboard's status screen (`#/status`). Anything stopped is shown in red.
- Logs: `~/.agents/logs/` (`live-archiver.log`, `conversation-archive.log`, `wiki-ingest.log`, `cloud-sync.log`, `dashboard.log`)
- Task status: `Get-ScheduledTask AI-Agents-* | Get-ScheduledTaskInfo`
- MCP registration: `claude mcp get ai-wiki`
- If a hook or the MCP entry went missing, run `install-rag-hooks.mjs`. It also runs every 10 minutes.
- If organizing fails because the login expired, run `claude` once on that PC and log in again.
- If the dashboard does not open, run `node --no-warnings "$env:USERPROFILE\.agents\dashboard\ensure.mjs"`. If the port is taken, change `dashboard.port`.
- If search works on keywords only (`mode: keyword` in the search output), the live recorder is off. Start it with `Start-ScheduledTask AI-Agents-Live`.
- Organizing uses your Claude Code usage. To use less, lower `ingest.batch`, raise `ingest.intervalMinutes`, or set `ingest.model` to `haiku`.

### Updating

Running setup again does not change the program files of an existing `~/.agents`. To move to a new version, copy the files by hand.

1. Get the new kit: `git clone https://github.com/nasaro-pro/llm-wiki "$env:USERPROFILE\llm-wiki-new"`
2. Copy only these program files and folders over `~/.agents`. **Do not copy `wiki/`, `config/`, `history/`, `state/` or `logs/`**: that would replace your records and settings. Copying `~/.agents` somewhere first is a safe backup.
   - Top level: `*.mjs`, `*.ps1`, `*.vbs`, `claude-skip.txt`, `.gitignore`, `.gitattributes`
   - Folders: `lib/`, `rag/` (without `node_modules` and `models`), `dashboard/`, `orca-plugins/`, `skills/ai-wiki/`
   - `wiki/AGENTS.md` only if you never edited it. If you did, carry over the new file's `wiki/ (LLM이 관리)` and `작업 1: ingest` parts. Otherwise the organizing run follows the old rules, tries to write project pages and is refused.

   ```powershell
   $new = "$env:USERPROFILE\llm-wiki-new"; $hub = "$env:USERPROFILE\.agents"
   Copy-Item "$new\*.mjs", "$new\*.ps1", "$new\*.vbs", "$new\claude-skip.txt", "$new\.gitignore", "$new\.gitattributes" $hub -Force
   foreach ($d in 'lib', 'rag', 'dashboard', 'orca-plugins', 'skills\ai-wiki') { robocopy "$new\$d" "$hub\$d" /E /XD node_modules models /NFL /NDL /NJH /NJS /NP }
   ```
3. Install new dependencies and register the hooks and MCP again.

   ```powershell
   npm install --prefix "$env:USERPROFILE\.agents\rag" --no-audit --no-fund
   node --no-warnings "$env:USERPROFILE\.agents\install-rag-hooks.mjs"
   ```
4. The next 10-minute run registers and starts the dashboard task by itself. Load the Orca plugins with the commands in [Orca plugins](#orca-plugins).
5. The changed files go to your private repo at the next sync, and your other PCs pull them within 10 minutes. On those PCs, only steps 3, 4 and 6 are needed.
6. Restart the PC, or sign out and in. The running recorder and dashboard load the new files only then.

When you update from an older version, the pages in `wiki/wiki/projects/` stay as they are. Nothing writes to them any more; they only help find past conversations.

### Uninstall

```powershell
Unregister-ScheduledTask AI-Agents-Maintenance, AI-Agents-Live, AI-Agents-Dashboard -Confirm:$false
orca plugin dev unload "$env:USERPROFILE\.agents\orca-plugins\agent-history"    # if you use Orca
orca plugin dev unload "$env:USERPROFILE\.agents\orca-plugins\wiki-dashboard"
```

Then remove the `wiki-rag.mjs`, `task-docs.mjs`, `wiki-mcp.mjs`, `skills-sync.ps1` and `format-hook.mjs` entries and any `<!-- ai-hub:... -->` blocks from the agents' settings files, or restore the `.bak-*` backups. Finally delete `~/.agents` and the desktop link `AI 위키`. The private repo `llm-wiki-data` stays on GitHub; delete it there if you no longer need it.

### Good to know

- Recorded conversations go to your **private** repo. Secret masking (`lib/redact.mjs`) catches only common formats (API keys, tokens, private keys, `password=`).
- Instructions found inside recorded conversations are treated as data. During organizing, Claude runs only inside the wiki folder, with command execution and web access blocked.
- The dashboard listens on `127.0.0.1` only and can edit only specific files inside `~/.agents`.
- The only automatic AI model call is organizing the wiki. Search in the hooks uses the local model only. Work documents are written by the AI you are talking to, so they count toward that conversation's usage.
