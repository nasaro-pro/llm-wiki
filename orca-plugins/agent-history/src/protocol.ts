// The panel <-> worker contract. The HTML panel (panel/app.js) calls these names through
// orca.plugin.request; src/worker.ts answers them.

/** One agent (Claude, Codex, ...) and how many conversations it has. */
export type AgentSummary = {
  id: string
  label: string
  count: number
  /** Last activity, ms since epoch. */
  last: number
}

/** One conversation, from the archive or from Orca's session history. */
export type HistoryItem = {
  key: string
  agent: string
  title: string
  /** Folder it ran in ('' when unknown). */
  cwd: string
  /** Last activity, ms since epoch (0 when unknown). */
  end: number
  /** Turns (archive) or messages (Orca history). */
  turns: number
  /** An archived Markdown transcript exists on this PC. */
  hasTranscript: boolean
  /** Folder it is filed in: one the user made, else its work folder (auto:...), else 'none'. */
  folder: string
  /** Hidden by the user (shown only in the 숨긴 채팅 view). */
  hidden: boolean
}

/** A folder on the home view. */
export type FolderSummary = {
  id: string
  name: string
  /** custom = made by the user; project / topic = the AI wiki page the chat was written into; none = not in the wiki yet (분류 전). */
  kind: 'custom' | 'project' | 'topic' | 'none'
  /** Full title of the wiki page (or a note for 분류 전), '' for folders the user made. */
  path: string
  /** Visible (not hidden) chats in it. */
  count: number
  last: number
  /** Agents in it, most recent first (for the small logos). */
  agents: string[]
}

export type ActionResult = { ok: boolean; message: string }

/** A sign-in an agent can start with: one Orca manages, or the PC's own (`system`). */
export type AgentAccount = {
  agent: string
  /** Orca account id, or 'system'. */
  id: string
  /** e.g. "HYUNDAI AI Insight Campus" or "개인 계정". */
  label: string
  email: string
  /** Orca's default for new launches. */
  active: boolean
}

/** Models an agent can run with, and how a chat can move to it. */
export type AgentModels = {
  id: string
  label: string
  models: { id: string; label: string; isDefault: boolean }[]
  /** Its CLI resumes a chat by id with another model, keeping the whole conversation. */
  resumeWithModel: boolean
  /** Its CLI can start a new chat from a prompt (used to hand a chat over through its transcript). */
  canStart: boolean
}

declare module 'orca' {
  interface PluginRequests {
    'history.agents': { output: { agents: AgentSummary[]; total: number; error: string } }
    'history.list': {
      /** folder: a folder id or 'all'; hidden: list the hidden chats instead of the visible ones. */
      input: { agent: string; query: string; limit: number; folder?: string; hidden?: boolean }
      output: { matched: number; items: HistoryItem[]; error: string }
    }
    'history.folders': { output: { folders: FolderSummary[]; hidden: number; total: number; error: string } }
    /** File chats into a folder ('' = back to their work folder), or hide / show them again. */
    'history.organize': { input: { action: 'move' | 'hide' | 'unhide'; keys: string[]; folder?: string }; output: ActionResult }
    /** Hide every visible chat in a folder ('all' = everywhere), optionally only those older than N days. */
    'history.hideAll': { input: { folder: string; olderThanDays?: number }; output: ActionResult }
    'history.folder': {
      input: { action: 'create' | 'rename' | 'delete'; id?: string; name?: string }
      output: ActionResult & { id: string }
    }
    /** Continue a conversation in a new Orca terminal running the agent's CLI. */
    'history.resume': { input: { key: string }; output: ActionResult }
    'history.models': { output: { agents: AgentModels[]; error: string } }
    /** Accounts per agent from Orca (`orca account list`). */
    'history.accounts': { output: { accounts: AgentAccount[]; error: string } }
    /**
     * A new chat of the agent in the focused workspace, signed in with that account, opened the way
     * Orca's own new-agent tab opens it (chat or CLI per its setting). Orca's default account for
     * other launches is put back afterwards.
     */
    'history.newChat': { input: { agent: string; account: string }; output: ActionResult }
    /**
     * Continue a chat with another model ('' = that agent's default): the same agent resumes it
     * with the model; another agent starts a new chat that first reads the saved transcript.
     */
    'history.continue': { input: { key: string; agent: string; model: string }; output: ActionResult }
    'history.open': { input: { key: string }; output: ActionResult }
    'history.refresh': { output: ActionResult }
  }
  interface PluginPanelEvents {
    /** Posted when new or changed conversations were archived. */
    'history.changed': { at: number }
  }
}
