# 위키 대시보드 (Orca plugin)

A status bar button for the LLM wiki dashboard (`~/.agents/dashboard`, see its `DESIGN.md`).

- **Click "위키"** in Orca's status bar: the worker checks that the dashboard answers on
  `http://127.0.0.1:<port>` (port from `dashboard.port` in `~/.agents/config`, default 47392), starts
  `dashboard/server.mjs` hidden if it does not, then opens the page in the default browser
  (`cmd /c start`). The command is also in the command palette: "위키 대시보드: 브라우저로 열기".
- **The button shows health** every minute from `GET /api/summary`: `위키 · 대기 87` when all is well,
  `위키 · 정리 중` while the wiki ingest runs, `위키 · 문제 N` (warning, or danger when the live
  recorder stopped or the ingest login expired). The tooltip lists the problems.
- It asks Orca for no access (no capabilities); the worker only reads the hub's config files and talks
  to 127.0.0.1.

## Install on a PC

Needs the `~/.agents` hub and Orca ≥ 1.4.259. Approval is per PC and must be given by the person:

```powershell
orca plugin dev load "$env:USERPROFILE\.agents\orca-plugins\wiki-dashboard" --json
```

It answers `approval_required` with a fingerprint; after reviewing it, run the same command with
`--approve <fingerprint>`.

## Develop

```sh
npx tsc -p .                            # type-check (src/node-shims.d.ts stands in for @types/node)
orca plugin check .
orca plugin dev reload "<this folder>"
```
