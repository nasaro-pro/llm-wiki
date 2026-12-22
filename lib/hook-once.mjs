// Codex can run one hook twice for the same message: started in the home folder with a config folder of its
// own (Orca's Codex accounts), it reads both that folder's hooks.json and ~/.codex/hooks.json, the latter as
// the folder's project settings, and both hold our hooks. The two runs start within moments of each other;
// the first to create the message's claim file answers, the other adds nothing.
// Only Codex sends a turn_id, so every other agent always gets true.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const DIR = path.join(process.env.AI_HUB_DIR || path.join(os.homedir(), '.agents'), 'state', 'hook-once');
const KEEP_MS = 60 * 60 * 1000;

/** True for the first run of hook `name` for this message, false for a second one. On any trouble: true. */
export function firstRun(name, e) {
  if (!e?.turn_id) return true;
  const key = createHash('sha1').update(JSON.stringify([e.session_id, e.agent_id, e.turn_id, e.hook_event_name, e.prompt])).digest('hex');
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.closeSync(fs.openSync(path.join(DIR, `${name}-${key}`), 'wx'));
  } catch (err) { return err.code !== 'EEXIST'; }
  try {
    for (const n of fs.readdirSync(DIR)) {
      const f = path.join(DIR, n);
      try { if (Date.now() - fs.statSync(f).mtimeMs > KEEP_MS) fs.rmSync(f); } catch { /* gone */ }
    }
  } catch { /* next time */ }
  return true;
}
