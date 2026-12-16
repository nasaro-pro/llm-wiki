// Prints the models each coding agent can use on this PC, as JSON, for the Orca history panel's
// "다른 모델로 이어가기" menu. Sources:
//   - Orca's own model catalog (%APPDATA%\orca\agent-model-catalog.db): Claude, Codex, OpenCode, Cursor
//   - `gemini --list-models` for Gemini, and the models Copilot sessions used (session-store.db)
// Cached in ~/.agents/state/agent-models.json for 6 hours (`--fresh` rebuilds).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const HOME = os.homedir();
const CACHE = path.join(HOME, '.agents', 'state', 'agent-models.json');
const MAX_AGE = 6 * 60 * 60 * 1000;

function fromOrcaCatalog(out) {
  const file = path.join(process.env.APPDATA || path.join(HOME, '.config'), 'orca', 'agent-model-catalog.db');
  if (!fs.existsSync(file)) return;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    // Several rows per agent (one per CLI version); the newest (highest seq) wins.
    for (const row of db.prepare('select value from rows order by seq').all()) {
      let v;
      try { v = JSON.parse(row.value); } catch { continue; }
      const models = (v.discovered?.models || [])
        .filter((m) => m && m.id)
        .map((m) => ({ id: String(m.id), label: String(m.label || m.id), isDefault: !!m.isDefault }));
      // The catalog lists aliases next to full ids ("opus" = "Claude Opus 5.5"): keep one per name.
      const seen = new Set();
      const unique = models.filter((m) => {
        const k = m.label.replace(/^claude\s+/i, '').trim().toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      if (v.agent && unique.length) out[v.agent] = unique;
    }
  } finally {
    db.close();
  }
}

function fromGemini(out) {
  if (!fs.existsSync(path.join(HOME, '.gemini'))) return;
  const r = spawnSync('gemini', ['--list-models'], { shell: true, encoding: 'utf8', timeout: 45_000, windowsHide: true });
  const models = [];
  for (const line of (r.stdout || '').split('\n')) {
    const m = line.match(/^([a-z0-9][\w.-]*)\s+\(([^)]*)\)\s*$/i);
    if (m) models.push({ id: m[1], label: m[2], isDefault: m[1] === 'auto' });
  }
  if (models.length) out.gemini = models;
}

function fromCopilot(out) {
  const file = path.join(HOME, '.copilot', 'session-store.db');
  if (!fs.existsSync(file)) return;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare("select model, max(created_at) at from assistant_usage_events where model is not null and model <> '' group by model order by at desc").all();
    if (rows.length) out.copilot = rows.map((r, i) => ({ id: String(r.model), label: String(r.model), isDefault: i === 0 }));
  } catch {
    /* older store without usage events */
  } finally {
    db.close();
  }
}

export function agentModels({ fresh = false } = {}) {
  if (!fresh) {
    try {
      const c = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
      if (Date.now() - c.at < MAX_AGE) return c.agents;
    } catch { /* no cache yet */ }
  }
  const agents = {};
  for (const step of [fromOrcaCatalog, fromGemini, fromCopilot]) {
    try { step(agents); } catch { /* one source failing leaves the others */ }
  }
  try {
    fs.mkdirSync(path.dirname(CACHE), { recursive: true });
    fs.writeFileSync(CACHE, JSON.stringify({ at: Date.now(), agents }, null, 1));
  } catch { /* cache is optional */ }
  return agents;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  process.stdout.write(JSON.stringify(agentModels({ fresh: process.argv.includes('--fresh') })));
}
