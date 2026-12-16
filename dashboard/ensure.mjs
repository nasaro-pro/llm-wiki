// Keeps the dashboard available on every PC that uses the hub. Run by the 10-minute maintenance
// (run-maintenance.vbs), so PCs set up before the dashboard existed get it without re-running
// setup-this-pc.ps1:
//   1. registers the "AI-Agents-Dashboard" scheduled task (hidden, at logon) when it is missing
//   2. starts the server when nothing answers on its port
//
//   node --no-warnings dashboard/ensure.mjs [--quiet]

import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../lib/config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HUB = path.dirname(HERE);
const LOG = path.join(HUB, 'logs', 'dashboard.log');
const TASK = 'AI-Agents-Dashboard';
const quiet = process.argv.includes('--quiet');
const say = (m) => { if (!quiet) console.log(m); };
function log(line) {
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    const old = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).slice(-300) : [];
    fs.writeFileSync(LOG, [...old, `${new Date().toISOString()} ensure: ${line}`].join('\n') + '\n');
  } catch { /* never fail on logging */ }
  say(line);
}
const ps = (script) => new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true, timeout: 60_000 }, (err, out, errOut) => resolve({ ok: !err, out: String(out || '').trim(), err: String(errOut || err?.message || '').trim() })));

// 1. scheduled task (Windows only)
if (process.platform === 'win32') {
  const has = await ps(`if (Get-ScheduledTask -TaskName '${TASK}' -ErrorAction SilentlyContinue) { 'yes' } else { 'no' }`);
  if (has.ok && has.out === 'no') {
    const vbs = path.join(HERE, 'run-dashboard.vbs').replace(/'/g, "''");
    const r = await ps([
      `$user = "$env:USERDOMAIN\\$env:USERNAME"`,
      `$a = New-ScheduledTaskAction -Execute "$env:windir\\System32\\wscript.exe" -Argument '//B //Nologo "${vbs}"'`,
      `$t = New-ScheduledTaskTrigger -AtLogOn -User $user`,
      `$s = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)`,
      `$p = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited`,
      `Register-ScheduledTask -TaskName '${TASK}' -Description 'LLM wiki dashboard (~\\.agents\\dashboard\\server.mjs, http://127.0.0.1)' -Action $a -Trigger $t -Settings $s -Principal $p -Force | Out-Null`,
      `'registered'`,
    ].join('; '));
    log(r.ok ? `scheduled task ${TASK} registered` : `could not register ${TASK}: ${r.err.slice(0, 300)}`);
  }
}

// 2. server answering?
const port = loadConfig().values['dashboard.port'];
let up = false;
try { up = (await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(3000) })).ok; } catch { /* down */ }
if (up) {
  say(`dashboard is running: http://127.0.0.1:${port}`);
} else {
  const child = spawn(process.execPath, ['--no-warnings', path.join(HERE, 'server.mjs')], { cwd: HUB, detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  log(`server was not answering on ${port}; started pid ${child.pid}`);
}
