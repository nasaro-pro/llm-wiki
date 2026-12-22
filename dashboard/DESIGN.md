# LLM 위키 대시보드 설계

작성 2026-12-11 · 구현 완료 2026-12-11 · 대상: `~/.agents`(내 비공개 데이터 저장소)의 AI 위키 시스템 전체

## 1. 목적과 결정 사항

LLM 위키가 잘 돌고 있는지 한눈에 보고, 위키 내용을 찾아 읽고 고치는 화면이다. 지금까지는 로그 파일과 상태 JSON을 직접 열어야 알 수 있었다.

| 항목 | 결정 |
|---|---|
| 보여 줄 것 | 시스템 상태 감시, 위키 내용 탐색, 위키 검색(조회), 사용 통계, 자동 주입 기록, 전체 구조도(시스템 구조도 + 위키 연결 구조도) |
| 형태 | 로컬 웹 서버 (Node 내장 모듈 + 빌드 없는 바닐라 JS) |
| 접속 | 이 PC에서만 (`127.0.0.1`), 로그인 없음 |
| PC 범위 | 위키를 쓰는 모든 PC에 자동 설치. 기록·위키는 모든 PC 것, 실행 상태는 그 PC 것 |
| 조작 | 편집까지: 위키 페이지(+`index.md`), 운영 규칙 `AGENTS.md`, 설정값, 공유 스킬. 버튼: 지금 정리, 지금 동기화, 대화 다시 정리 |
| 편집 이력 | 저장할 때마다 git 커밋 → 화면에서 이전 버전 보기·되돌리기 |
| 편집기 | 마크다운 원문 + 옆 미리보기 |
| 설정 | `config/common.json`(모든 PC 공통) + `config/pc/<PC>.json`(PC별 덮어쓰기)로 분리 |
| 위키 조회 | 검색만 (훅·`wiki_search`와 같은 키워드 + e5 유사도), AI 답변 없음 |
| 통계의 Orca 봇 | `.orca\bots` 폴더 대화는 'Orca 봇'으로 따로 분류 |
| 색 | 블루 계열 사이버펑크 느낌을 조금. 어두운 화면 기본 + 밝은 모드 |
| 자동 실행 | 작업 스케줄러 `AI-Agents-Dashboard` (로그온 때, 창 없이) |
| Orca | 새 플러그인 `wiki-dashboard`: 하단 상태 표시줄 버튼 → 기본 브라우저로 열기 |
| 위치 | `~/.agents/dashboard/` (비공개 저장소에 함께 동기화) |

## 2. 전체 구조

```
 에이전트들 (Claude Code · Codex · Cursor · Antigravity · Copilot · OpenCode · Gemini · Grok)
     │ 대화 저장소 변경
     ▼
 실시간 기록기 live-archiver.mjs ──(5초)──▶ conversation-archive.mjs ──▶ wiki/raw/<PC>/   (원본, 읽기 전용)
     │                                                                     │
     │ e5 유사도 서비스 127.0.0.1:47391                                    ▼
     │                                         위키 정리 wiki-ingest.mjs (Sonnet, 2시간·8개)
     │                                                                     │
     ▼                                                                     ▼
 검색 wiki-rag.mjs (BM25 + e5) ◀──────────── wiki/wiki/{tasks,topics,daily} · index.md · log.md
     │
     ├─▶ 훅 주입 (Claude Code · Codex · Gemini · Antigravity)
     └─▶ MCP ai-wiki (wiki_search · wiki_read …)

 10분 관리 작업 run-maintenance.vbs: 받기 → 스킬 동기화 → 훅 복구 → 수집 → 정리 → GitHub 홈 → 올리기 → 기록기·대시보드 보장
 GitHub 비공개 데이터 저장소 ⇄ 다른 PC

 ▶ 새로 추가: 대시보드 서버 dashboard/server.mjs (127.0.0.1:47392)
      위 모든 파일을 읽기 전용으로 모아 보여 주고, 편집은 허용된 파일만 git 커밋과 함께 쓴다.
      Orca 상태 표시줄 버튼(wiki-dashboard 플러그인) → 기본 브라우저로 이 주소를 연다.
```

## 3. 화면별 기능과 데이터 출처

왼쪽 메뉴로 오가는 한 페이지 앱(SPA)이다. 화면 주소는 `#/status`, `#/structure` 같은 해시로 바뀌어 새로 고쳐도 같은 화면이 열린다. 서버가 파일 변경을 감지하면(SSE) 열려 있는 화면이 저절로 갱신된다.

### 3.1 상태 (홈) `#/status`
| 보여 주는 것 | 데이터 출처 |
|---|---|
| 실시간 기록기: 동작 여부, PID, 마지막 기록 시각, 최근 오류 | `state/live-archiver.pid`(프로세스 생존 확인), `state/archive-state.json` 수정 시각, `logs/live-archiver.log` |
| 위키 정리: 마지막 실행·결과, 지금 실행 중 여부, 다음 예정 시각, 대기(정리할 것·조용해지길 기다리는 것·사소한 것), 최근 실패, 로그인 만료 경고 | `state/wiki-pending.json`, `state/archive-state.json`, `state/wiki-ingest-state.json`, `state/wiki-ingest.lock`, `logs/wiki-ingest.log` (계산 방식은 `wiki-ingest.mjs`와 같음) |
| 검색 서비스(e5): 동작 여부, 구절 수·벡터 수 | `state/wiki-rag-service.json` → `GET http://127.0.0.1:47391/health` |
| GitHub 동기화: 마지막 받기·올리기, 실패, 올리지 않은 커밋 수, 바뀐 파일 수 | `logs/cloud-sync.log`, `git rev-list`, `git status` |
| 작업 스케줄러 3개(Maintenance · Live · Dashboard): 상태, 마지막 실행·결과, 다음 실행 | `Get-ScheduledTask` + `Get-ScheduledTaskInfo` (1분 캐시) |
| 숫자 요약: 대화 수, 위키 페이지 수, 검색 구절 수, 공유 스킬 수 | 아래 각 화면과 같은 출처 |
| 최근 위키 변경 기록 | `wiki/log.md` 끝 10개 |
| 버튼: 지금 위키 정리, 지금 동기화 | §4 조작 API |

### 3.2 구조도 `#/structure`
- **시스템 구조도**: 2장의 흐름을 SVG 그림으로 그리고, 각 상자 위에 상태 점(정상·주의·멈춤)과 숫자(대기 n, 원본 n개 등)를 겹친다. 상자를 누르면 해당 화면으로 간다.
- **위키 연결 구조도**: 페이지를 점으로(프로젝트·주제·일일·index 색 구분, 크기 = 페이지 길이), 페이지 사이 마크다운 링크를 선으로 잇는 힘 기반 그래프(Canvas). 확대·이동·검색·종류 거르기. 점을 누르면 그 페이지를 연다. 옆 목록에 **고아 페이지**(들어오는 링크 없음)와 **끊어진 링크**를 보여 준다.
  - 출처: `wiki/wiki/**/*.md`, `wiki/index.md`의 상대 링크. `raw/` 링크는 '근거 대화 수'로만 센다.

### 3.3 위키 `#/wiki`
- 왼쪽: 페이지 목록(종류별, 제목 거르기, 최근 수정순/이름순). `index.md`의 한 줄 설명을 함께 보여 준다.
- 오른쪽: 마크다운을 렌더링해 보여 준다. 위키 안 링크는 화면 안에서 열리고, 원본 대화 링크는 원본 보기 창으로 열린다. [편집]·[이력] 버튼.
- 출처: `wiki/wiki/**`, `wiki/index.md`, `wiki/log.md`, `wiki/AGENTS.md`, `wiki/raw/**`(보기만).

### 3.4 검색 `#/search`
- 질문을 넣으면 `wiki-rag.mjs`의 `hybridSearch`를 그대로 불러 구절 목록을 보여 준다: 제목 › 절, 키워드 점수, 단어 포함 비율, z 점수, **훅이었다면 주입됐을지**(같은 기준), 본문 미리보기, 페이지 열기.
- 검색 방식(키워드만 / 키워드+유사도)도 표시한다.

### 3.5 통계 `#/stats`
- 거르기(한 줄): 기간(7·30·90일·전체), PC, 분류(에이전트 + Orca 봇).
- 숫자 타일: 대화 수, 턴 수, 활동한 날 수, 작업 폴더 수.
- 분류별 대화 수(가로 막대, 숫자 직접 표시), 날짜별 대화 수(분류별 쌓은 막대), 활동 달력(최근 26주, 한 색 농도), 작업 폴더 상위 15개(가로 막대), 시간대별 활동(막대).
- 대화 목록 표: 날짜·분류·제목·작업 폴더·턴·PC. 누르면 원본 보기, 이 PC 대화면 [다시 정리].
- 출처: 모든 PC의 `wiki/raw/<PC>/conversations/**.md` 머리말(에이전트·작업 폴더·기간·세션 ID)과 `## 👤` 개수(턴). 파일 수정 시각으로 캐시한다.
- 분류 색은 고정 순서로 매긴다: Claude Code, Orca 봇, Codex, Cursor, Antigravity, VS Code Copilot, 기타(OpenCode·GitHub Copilot·Gemini·Grok 등). 필터로 일부를 빼도 색은 바뀌지 않는다. 팔레트는 dataviz 검증기로 어두운 표면 `#0d1526`과 밝은 표면 `#ffffff`에서 통과를 확인했다. 밝은 모드는 대비가 낮은 색이 있어 숫자 라벨과 표를 함께 둔다.

### 3.6 주입 기록 `#/injections`
- 에이전트별 마지막 훅 이벤트(훅이 실제로 불리는지 확인용): `state/wiki-rag-last-<agent>.json`.
- **새로 쌓는 기록** `state/wiki-rag-injections.jsonl`(PC별, 동기화 안 함): 질문마다 시각, 에이전트, 이벤트, 작업 폴더, 질문 앞부분(비밀값 가림), 검색 방식, 후보 구절(점수·z·통과 여부), 실제로 붙인 글자 수. 작업 문서 훅(`task-docs.mjs`)의 기록은 `kind: "task"`로 같이 남고, 통째로(`full`)·경로 한 줄(`line`)·없음(`none`)을 구분한다. (2026-12-22까지는 세션 시작 요약 주입도 남겼다.)
- 화면: 주입률(에이전트별), 최근 기록 표, 한 줄을 누르면 후보 구절과 통과·탈락 이유를 펼친다.

### 3.7 편집 `#/edit`
- 왼쪽 파일 나무: 위키 페이지(`wiki/wiki/**`, `wiki/index.md`), 운영 규칙(`wiki/AGENTS.md`), 공유 스킬(`skills/**`의 텍스트 파일).
- 가운데 원문(textarea, 탭 들여쓰기, Ctrl+S 저장), 오른쪽 미리보기(입력 즉시 갱신).
- [저장] → 서버가 비밀값 검사 → 파일 쓰기 → `git commit`. [이력] → 이 파일의 커밋 목록, 버전 보기, [이 버전으로 되돌리기](되돌리기도 새 커밋). [새 페이지](AGENTS.md의 절 양식으로 시작), [삭제].
- 위키 페이지를 저장·생성·삭제하면 `wiki/log.md`에 `edit (대시보드)` 한 줄을 덧붙인다(운영 규칙의 log 형식을 따름).

### 3.8 설정 `#/settings`
- 항목마다 설명, 기본값, 공통값, 이 PC 값, 실제 적용값을 보여 준다. [공통] / [이 PC] 범위를 골라 저장(커밋). 이 PC 값 지우기 = 공통값 따르기.
- 설정 항목(기본값은 지금 스크립트의 값 그대로):

| 키 | 기본값 | 쓰는 곳 |
|---|---|---|
| `ingest.enabled` | `true` | 위키 정리 켜기/끄기 (예: 노트북만 끄기) |
| `ingest.intervalMinutes` | `120` | 정리 최소 간격 |
| `ingest.retryMinutes` | `30` | 실패 후 다시 시도까지 |
| `ingest.quietMinutes` | `30` | 이 시간 안에 활동한 대화는 건너뜀 |
| `ingest.batch` | `8` | 한 번에 정리할 대화 수 |
| `ingest.timeoutMinutes` | `25` | 한 번 정리의 시간 제한 |
| `ingest.model` | `sonnet` | 정리 모델 (`sonnet` / `haiku` / `opus`) |
| `rag.maxContext` | `5000` | 주입·`wiki_search` 글자 한도 |
| `rag.chunk` | `1200` | 검색 구절 길이(바꾸면 색인 다시 만듦) |
| `rag.zAlone` | `3.0` | 유사도만으로 주입하는 z 기준 |
| `rag.zKeyword` | `2.3` | 키워드 일치 + 이 z 이상이면 주입 |
| `rag.keywordCoverage` | `0.4` | 키워드 일치로 칠 질문 단어 포함 비율 |
| `rag.keywordScore` | `12` | 키워드 일치로 칠 최소 점수 |
| `dashboard.port` | `47392` | 대시보드 포트(바꾸면 대시보드 다시 시작) |

- 적용 순서: 환경 변수(`AI_WIKI_BATCH`, `AI_WIKI_MODEL` 등 기존 것) > 이 PC 값 > 공통값 > 기본값.

## 4. 서버 구조와 API

### 파일 구성
```
~/.agents/
  config/common.json            공통 설정 (동기화)
  config/pc/<PC>.json           PC별 덮어쓰기 (동기화, 그 PC에서만 적용)
  lib/config.mjs                설정 읽기 (wiki-ingest · wiki-rag · 대시보드가 함께 씀)
  dashboard/
    DESIGN.md                   이 문서
    server.mjs                  HTTP 서버 + API + 정적 파일 + SSE
    lib/util.mjs                공통 도구 (JSON 읽기, 실행, 캐시)
    lib/status.mjs              파이프라인 상태
    lib/conversations.mjs       모든 PC의 원본 대화 목록·통계
    lib/wiki.mjs                페이지 목록·읽기·연결 그래프
    lib/edit.mjs                허용 경로 검사, 저장·삭제, git 커밋·이력·되돌리기
    lib/actions.mjs             지금 정리·동기화·다시 정리
    public/index.html · theme.js · app.css · app.js(틀·라우터·SSE) · core.js(공통) · md.js(마크다운)
          · charts.js(차트) · graph.js(연결 그래프) · views/{status,structure,wiki,search,stats,injections,edit,settings}.js
    run-dashboard.vbs           창 없이 서버 시작 (작업 스케줄러)
    ensure.mjs                  작업 등록 확인 + 꺼져 있으면 켜기 (10분 관리 작업이 부름)
  orca-plugins/wiki-dashboard/  Orca 상태 표시줄 버튼
```

### API (모두 JSON, `127.0.0.1`만)
| 메서드·주소 | 하는 일 |
|---|---|
| `GET /api/ping` | 살아 있는지, PID·포트 |
| `GET /api/status` | 3.1의 모든 상태 (git·작업 스케줄러는 캐시: 오래된 값을 먼저 주고 뒤에서 새로 고침) |
| `GET /api/summary` | Orca 버튼용 가벼운 요약: 문제 목록, 정리 중 여부, 대기 수 (git·PowerShell 안 씀) |
| `GET /api/events` | SSE. `state/`·`logs/`·`wiki/` 변경 시 `{area}` 알림 (1초 묶음) |
| `GET /api/pages` | 위키 페이지 목록 |
| `GET /api/page?path=` | 페이지 원문(+수정 시각, 내용 해시). `wiki/` 아래 `.md`만 |
| `GET /api/graph` | 연결 그래프: 점·선·고아·끊어진 링크 |
| `GET /api/search?q=&limit=` | 하이브리드 검색 + 주입 여부 |
| `GET /api/conversations?pc=&group=&days=&q=` | 대화 목록 |
| `GET /api/stats?pc=&days=` | 통계 묶음 |
| `GET /api/injections?agent=&limit=` | 주입 기록 + 에이전트별 마지막 이벤트 |
| `GET /api/files` | 편집 가능한 파일 나무 |
| `GET /api/file?path=` | 파일 원문 + 해시 |
| `PUT /api/file` `{path, content, baseHash, redact?}` | 저장 + 커밋. 해시가 다르면 409, 위키 정리 중이면 423, 비밀값이 보이면 422 |
| `POST /api/file` `{path, content}` | 새 파일 + 커밋 |
| `DELETE /api/file?path=` | 삭제 + 커밋 |
| `GET /api/history?path=` · `GET /api/history/show?path=&rev=` | 커밋 이력, 그 버전 내용 |
| `POST /api/revert` `{path, rev}` | 그 버전으로 되돌리고 커밋 |
| `GET /api/config` · `PUT /api/config` `{scope, values}` | 설정 보기·저장(+커밋) |
| `POST /api/actions/ingest` | `wiki-ingest.mjs --now`를 백그라운드로 |
| `POST /api/actions/sync` | `cloud-sync.ps1 pull` → `push` |
| `POST /api/actions/reingest` `{key}` | `wiki-ingest.mjs --reingest <key>` (이 PC 대화만) |

## 5. 기존 스크립트 수정 목록

고치기 전 `*.bak-dashboard`로 백업하고, 임시 폴더에서 시험한 뒤 바꿔 넣는다.

| 파일 | 바꾸는 것 |
|---|---|
| `lib/config.mjs` (새) | 기본값 ← 공통 ← PC별 ← 환경 변수 순으로 합친 설정. 파일이 없거나 깨져도 기본값으로 동작 |
| `wiki-ingest.mjs` | 상수 7개를 설정에서 읽음. `ingest.enabled=false`면 정기 실행 건너뜀(`--now`는 실행). `--reingest <key...>` 추가: 그 대화의 반영 기록을 지우고 바로 그 대화만 정리 |
| `wiki-rag.mjs` | `MAX_CONTEXT`·`CHUNK`·z 기준·키워드 기준을 설정에서 읽음. 구절 길이가 바뀌면 색인 다시 만듦. 훅이 질문·세션 시작마다 `state/wiki-rag-injections.jsonl`에 한 줄 기록(2MB 넘으면 뒤 절반만 남김, 질문은 비밀값 가림). 내보내는 함수 이름은 그대로(`wiki-mcp.mjs`·`rag/service.mjs`가 씀) |
| `run-maintenance.vbs` | 마지막에 `dashboard/ensure.mjs` 실행 한 줄 추가 |
| `setup-this-pc.ps1` | 7단계: `AI-Agents-Dashboard` 작업 등록 (ASCII만 유지) |

이미 설치된 다른 PC는 `setup-this-pc.ps1`을 다시 돌리지 않아도 된다. 10분 관리 작업이 `ensure.mjs`를 불러 작업이 없으면 등록하고 서버를 켠다.

## 6. 안전장치

- **접속 제한**: `127.0.0.1`에만 연다. `Host` 헤더가 `127.0.0.1:<포트>`·`localhost:<포트>`가 아니면 거절(DNS 리바인딩 방지). 바꾸는 요청은 `Content-Type: application/json`과 `X-Wiki-Dashboard: 1` 헤더가 있어야 하고 `Origin`이 있으면 같은 주소여야 한다(다른 사이트가 몰래 POST하는 것 방지). CORS 허용 헤더는 보내지 않는다.
- **편집 범위**: 허용 목록 밖 경로(`wiki/raw/**`, `wiki/log.md`, `state/`, 스크립트, `..` 포함 경로, 정션 밖)는 서버가 거절한다. 원본 `raw/`는 보기만.
- **동시 편집 충돌**: 열 때 받은 내용 해시를 저장 때 보내, 그사이 위키 정리 AI나 다른 PC 동기화가 파일을 바꿨으면 409로 막고 지금 내용과 비교해 다시 저장하게 한다. 위키 정리 중(`wiki-ingest.lock`)에는 위키 페이지 저장을 막는다(423).
- **비밀값**: 저장 전 `lib/redact.mjs`로 검사해 API 키·토큰 모양이 있으면 막고, [가려서 저장]을 고를 수 있다.
- **git**: 저장한 파일만 커밋(`git commit --only`), `index.lock` 충돌은 잠깐 기다렸다 다시 시도. 커밋 후 30초 묶어서 `cloud-sync.ps1 push`. 되돌리기도 새 커밋이라 기록이 사라지지 않는다.
- **화면 보안**: 위키·대화 내용은 다른 사람이 쓴 글이 섞일 수 있어 HTML로 끼워 넣지 않는다. 자체 마크다운 렌더러가 먼저 전부 이스케이프하고, 링크는 상대 경로·`http(s)`만 허용한다.
- **훅 안정성**: `wiki-rag.mjs`는 질문마다 불리므로 설정 읽기·기록 쓰기가 실패해도 조용히 기본 동작을 이어 간다.
- **조작 중복**: 지금 정리는 잠금 파일이 있으면 시작하지 않고, 같은 조작이 돌고 있으면 다시 누르지 못한다.

## 7. 구현 순서

1. `lib/config.mjs`와 `config/common.json` → `wiki-ingest.mjs`·`wiki-rag.mjs` 수정 (임시 폴더에서 수정 전후 결과 비교: `--dry-run`, `search`, `context`, 훅 입력 흉내)
2. 서버 골격: 보안 검사, 정적 파일, SSE, 상태 API
3. 읽기 API: 페이지·그래프·검색·대화·통계·주입 기록
4. 화면: 공통 틀(메뉴·테마·SSE) → 상태 → 구조도 → 위키 → 검색 → 통계 → 주입 기록
5. 편집: 파일 나무·편집기·미리보기·저장·이력·되돌리기·새로 만들기·삭제, 설정 화면
6. 조작 버튼, 자동 실행(`run-dashboard.vbs`, `ensure.mjs`, 작업 등록), `run-maintenance.vbs`·`setup-this-pc.ps1`
7. Orca 플러그인 `wiki-dashboard`
8. 검증: 모든 API 호출, 저장소 복제본에서 편집·이력·되돌리기·설정 저장 시험, 헤드리스 브라우저로 모든 화면을 찍어 확인

## 8. 쓰는 법

- 주소: `http://127.0.0.1:47392` (Orca 하단 상태 표시줄의 [위키] 버튼)
- 직접 켜기: `node --no-warnings "%USERPROFILE%\.agents\dashboard\server.mjs"`
- Orca 버튼 승인(PC마다 한 번, 사용자가 직접):
  `orca plugin dev load "$env:USERPROFILE\.agents\orca-plugins\wiki-dashboard" --json` → 나온 지문으로 `--approve <지문>`
- 로그: `~/.agents/logs/dashboard.log`

## 9. 구현 결과와 검증 (2026-12-11)

- **기존 스크립트 교체**: `wiki-ingest.mjs`·`wiki-rag.mjs`는 임시 폴더에서 고친 뒤 원본과 결과를 비교하고 바꿔 넣었다. 백업은 `*.bak-dashboard`.
  - `wiki-ingest.mjs --dry-run` 출력이 수정 전후 같음. 정리 켜기/끄기, PC별 덮어쓰기(개수 2·모델 haiku), 깨진 설정 파일(기본값으로 동작), `--reingest`(반영 기록 삭제, 일정은 그대로, 실패 시 잠금 해제)를 복사한 상태 파일로 시험함. 교체 뒤 14:41 정기 정리가 새 코드로 정상 완료됨.
  - `wiki-rag.mjs`의 `search` 3개 질문, 세션 시작 요약, 질문 주입, 훅 출력(Claude·Codex·Gemini·Antigravity 입력 흉내)이 수정 전후 글자 하나까지 같음. `wiki-mcp.mjs`도 그대로 불러짐. 새 주입 기록은 질문의 비밀값을 가린 채 쌓임.
- **편집 API 시험 43개 통과** (저장소 복제본에서): 저장·커밋 범위(그 파일 + log.md만), 충돌 409, 같은 내용은 커밋 안 함, 비밀값 422 → 가려서 저장, 새 파일·중복 409·삭제·index.md 삭제 거절, 스킬 파일, 이력·버전 보기·되돌리기, 설정 공통·PC별·지우기·범위 밖 거절, 허용 안 된 경로 8가지 거절, 헤더·Origin·Content-Type 검사, 위키 정리 중 저장 423·지금 정리 409, 생긴 커밋이 모두 `dashboard:`인지.
- **화면 조작 시험 24개 통과** (헤드리스 Chrome으로 클릭): 편집기 열기, 미리보기 따라오기, 저장 안 함 표시, 저장 안 하고 나가기 막기, Ctrl+S 저장·커밋, 이력 창·비교·되돌리기, 설정 바꾸기·저장·지우기, 새 페이지 만들기·지우기, 자기 저장 직후 "다른 곳에서 바뀜" 알림이 뜨지 않는지, 페이지 오류 없음.
- **8개 화면 × 어두운·밝은 화면** 캡처 확인, 콘솔 오류 없음.
- **자동 실행**: `ensure.mjs`가 이 PC에 `AI-Agents-Dashboard` 작업을 등록했고, 작업 스케줄러로 서버를 다시 켜서 `127.0.0.1:47392`에만 열리는 것을 확인함.
- **Orca 플러그인**: `orca plugin validate`·`check`, TypeScript 타입 검사 통과. 승인은 사용자가 직접(8장 명령).
- 위키 연결 검사에서 실제로 끊어진 링크 1개가 나왔다: 한 프로젝트 페이지가 없는 페이지를 가리켰다.

### 독립 검토와 수정 (2026-12-11 오후)

별도 검토 에이전트 3개(위키 스크립트 / 서버·자동 실행·플러그인 / 화면)가 코드를 따로 읽고 지적한 32건을 하나씩 확인했고, 모두 실제로 생길 수 있는 문제라 고쳤다.

- **위키 정리가 실패를 완료로 기록할 수 있던 문제**: 정리 중 AGENTS.md를 저장하면 log.md가 바뀌어 실패한 묶음이 "완료"로 남을 수 있었다. → 정리 중에는 log.md를 건드리는 저장(위키 페이지·목차·운영 규칙)을 모두 막고(423), `wiki-ingest.mjs`는 log.md에 **그 실행 시각의 자기 줄**(`## [시각] ingest`)이 생겼는지로 완료를 판단한다.
- **잠금**: `lib/ingest-lock.mjs`(새)로 잠금 파일에 pid·시간 제한·시작 시각을 기록한다. 실행 중 설정을 바꿔도 그 실행은 자기 제한을 따르고, 죽은 실행의 잠금은 바로 풀린다.
- **설정**: `rag.chunk`를 바꾸면 오래 떠 있는 프로세스(MCP·유사도 서비스)와 훅이 색인을 번갈아 다시 만들던 문제 → `wiki-rag.mjs`가 설정 파일이 바뀔 때마다 다시 읽는다. 정수 항목은 정수만 받고(소수점 포트로 대시보드가 영영 안 켜지던 문제), `null`·`true`·배열은 무시하며, `AI_WIKI_BATCH`·`AI_WIKI_MODEL` 환경 변수는 원래처럼 넓게 받는다. 쓰는 중인 포트는 저장 전에 거절한다.
- **포트·중복 서버**: pid 파일에 포트를 함께 적고, 다른 곳에서 포트가 바뀌면 서버가 스스로 옮겨 간다. 두 번째 서버는 기존 서버를 알아보고 바로 끝난다.
- **주입 기록·색인 파일**: 동시에 자를 때 남던 임시 파일(잠금으로 한 프로세스만 자름), 색인 임시 파일 이름 충돌, 비밀값을 자른 뒤 가리던 순서(긴 개인키가 남음), 설정 모듈이 없을 때 훅이 오류를 내던 것.
- **편집**: 비밀값 검사는 이번에 바뀐 줄만 본다(스킬 문서의 예시 비밀번호 때문에 저장이 막히던 문제). 점·공백으로 끝나는 폴더 이름 거절. `days` 상한(이벤트 루프 정지 방지).
- **화면**: 마크다운의 맨 URL 안에 링크가 들어가 속성이 주입되던 문제(링크가 화면 전체를 덮을 수 있었음), 링크 글자 안의 코드가 사라지던 것, U+0001 하나에 페이지가 안 열리던 것, 느린 화면이 다음 화면을 덮어쓰던 라우터 경쟁, 저장 중 입력이 사라지거나 두 번 저장되던 것, 새 파일을 만들 때 편집 내용이 확인 없이 버려지던 것, 비밀값이 든 버전으로 되돌리지 못하던 것, `hidden` 속성이 무시되던 것, 빈 숫자 칸이 0으로 저장되던 것, 통계가 갱신되지 않던 것, 남는 툴팁, 겹친 창이 Esc 한 번에 다 닫히던 것, 키보드로 표의 행을 열 수 없던 것, CRLF 파일이 늘 "저장 안 됨"으로 보이던 것.
- **Orca 플러그인**: `node`를 못 찾을 때 워커가 죽지 않게 처리.

재시험: 렌더러 공격 입력 11개(이전 렌더러는 5개 실패), wiki-rag 18개(수정 전과 출력 동일 포함), wiki-ingest 18개(가짜 claude로 완료·실패 판정, 잠금), 편집 API 58개, 포트 따라가기·중복 방지, 화면 조작 30개, 8개 화면 × 두 테마 콘솔 오류 없음.

### 시간을 반영하는 검색 (2026-12-11 저녁, `wiki-rag.mjs`)

- 색인의 구절마다 `date`(페이지 git 마지막 커밋 시각, 아직 커밋 안 된 수정은 파일 시각), `dates`(구절에 적힌 날짜들, 일일 페이지는 그날 포함), `cdate`(그중 가장 늦은 날, 없으면 페이지 날짜)를 붙인다. 색인 버전 2.
- **날짜 질문**: '오늘·어제·그저께·N일 전·이번 주·지난주·이번 달·지난달·12월 10일·12-10·12/10·2026-12-10'을 날짜로 바꾼다. 그날 일일 페이지(최대 7일, 하루 3구절)는 기준과 상관없이 맨 앞에 붙이고(`forced`), 그 날짜가 적힌 다른 구절은 순위를 올린다. 올해 아직 안 온 날짜는 작년으로 읽는다. '10-15개'처럼 단위가 붙은 범위는 날짜로 보지 않는다.
- **최근 질문**('최근·요즘·요새·근래·최신·현재·마지막·latest·recent'): 후보 중 `cdate`가 늦은 구절을 위로 올린다(새 구절을 끌어오지는 않음).
- **붙는 글**: `### 제목 › 절  (~/.agents/wiki/경로 · 마지막 수정 YYYY-MM-DD)`.
- 시간 말이 없는 질문은 순위가 이전과 같다(시험으로 확인). 색인을 다시 만들 때 git 조회로 0.3초쯤 더 든다.
- 대시보드 검색 화면과 주입 기록에 날짜 질문·최근 우선·페이지/구절 날짜가 보인다.

## 10. 한계

- 다른 PC의 실행 상태(기록기·정리·작업 스케줄러)는 그 PC에서만 보인다. 이 PC에서는 다른 PC의 원본·위키만 보인다.
- 주입 기록은 이 기능을 넣은 뒤부터 쌓인다. 그 전에는 에이전트별 마지막 이벤트 하나뿐이다.
- 통계의 턴 수는 원본 파일의 `## 👤` 개수라 에이전트가 기록하는 방식에 따라 조금 다를 수 있다.
- '다시 정리'는 이 PC에서 기록한 대화만 된다(반영 기록이 PC마다 따로 있음).
