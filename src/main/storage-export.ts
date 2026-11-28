// The Playwright login export flow shared by the UI (IPC) and the export_storage_state tool
// (design §2.1, §2.4). Writes only through ExportService.writeFile; this module has no fs import.
import type { WebContents } from 'electron'
import type { SessionManager } from './session-manager'
import type { WindowManager } from './window-manager'
import type { ExportService } from './save-dialog'
import type { PlaywrightStorageState } from './types'
import { EXPORT_WORLD_ID } from './agent/config'
import { localStorageScript } from './agent/page-scripts'
import { LocalStorageResult, exportConfirmText, sessionSlug, type SkippedOrigins } from './storage-state'

export type ExportRequester =
  | { kind: 'ui' }
  | {
      kind: 'agent'
      /** The agent's self-reported MCP name and version (RunCtx.client) */
      client: string
      /** Closes the confirm box (call aborted or timed out) */
      signal: AbortSignal
      /** True once the agent call has ended; checked right after the write */
      isLate: () => boolean
      onLateSave?: (o: { path: string; cookies: number; origins: number }) => void
    }

export type StorageExportOutcome =
  | {
      saved: true
      path: string
      cookies: number
      origins: number
      skippedCookies: number
      skippedOrigins: SkippedOrigins
    }
  | { saved: false; reason: 'cancelled' | 'busy' | 'production' | 'unknown_session' }

export interface StorageExportDeps {
  sessions: SessionManager
  wm: WindowManager
  exports: ExportService
}

/** The chosen file could not be written; code is the errno code (EACCES, ENOSPC, …). */
export class ExportWriteError extends Error {
  constructor(public readonly code: string) {
    super(`The file could not be written (${code}).`)
    this.name = 'ExportWriteError'
  }
}

const TAB_READ_TIMEOUT_MS = 3000

/** One tab's top-frame localStorage, or null when the read failed (no origin or values logged). */
async function readTab(wc: WebContents): Promise<LocalStorageResult | null> {
  let timer: NodeJS.Timeout | undefined
  try {
    const raw = await Promise.race([
      wc.executeJavaScriptInIsolatedWorld(EXPORT_WORLD_ID, [{ code: localStorageScript() }], false),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), TAB_READ_TIMEOUT_MS)
      })
    ])
    const parsed = LocalStorageResult.safeParse(raw)
    return parsed.success ? parsed.data : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** localStorage of the session's live tabs, in tab order, first tab per origin. */
async function collectLocalStorage(
  wm: WindowManager,
  sessionId: string
): Promise<{ origins: PlaywrightStorageState['origins']; failedOrigins: number }> {
  const tabs = wm
    .listTabs()
    .filter((t) => t.sessionId === sessionId)
    .sort((a, b) => a.order - b.order)
  const reads = await Promise.all(
    tabs.map((t) => {
      const wc = wm.getLiveWebContents(t.id)
      return wc ? readTab(wc) : Promise.resolve(undefined)
    })
  )
  const origins: PlaywrightStorageState['origins'] = []
  const ok = new Set<string>()
  const failedOrigins = new Set<string>()
  let failedUnknown = 0
  for (const r of reads) {
    if (r === undefined) continue // no live view: not read, covered by the result note
    if (r === null) {
      console.warn('[export] localStorage read failed for one tab')
      failedUnknown++
      continue
    }
    if ('skipped' in r) {
      if (r.skipped === 'opaque') continue // about:blank, error pages: no web origin to export
      console.warn('[export] localStorage read failed for one tab')
      failedOrigins.add(r.origin)
      continue
    }
    if (ok.has(r.origin)) continue
    ok.add(r.origin)
    origins.push({ origin: r.origin, localStorage: r.entries.map(([name, value]) => ({ name, value })) })
  }
  for (const o of ok) failedOrigins.delete(o)
  return { origins, failedOrigins: failedOrigins.size + failedUnknown }
}

export async function runStorageExport(
  deps: StorageExportDeps,
  sessionId: string,
  requester: ExportRequester
): Promise<StorageExportOutcome> {
  const session = deps.sessions.getSession(sessionId)
  if (!session) return { saved: false, reason: 'unknown_session' }
  if (session.env === 'production') return { saved: false, reason: 'production' }

  const agent = requester.kind === 'agent' ? requester : null
  const picked = await deps.exports.pickPath({
    kind: 'auth',
    title: 'Export for Playwright',
    defaultName: `${sessionSlug(session.name)}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }],
    confirm: exportConfirmText(session.name, agent?.client),
    signal: agent?.signal
  })
  if (!picked.saved) return picked

  // Read after the click, so the file holds the logins as of now. The session may have closed meanwhile.
  if (!deps.sessions.getSession(sessionId)) return { saved: false, reason: 'unknown_session' }
  const collected = await collectLocalStorage(deps.wm, sessionId)
  const built = await deps.sessions.exportToPlaywright(sessionId, collected)
  try {
    await deps.exports.writeFile(picked.path, JSON.stringify(built.state, null, 2))
  } catch (e) {
    throw new ExportWriteError((e as NodeJS.ErrnoException).code ?? 'unknown')
  }
  if (agent?.isLate()) agent.onLateSave?.({ path: picked.path, cookies: built.cookies, origins: built.origins })

  const skipped = built.skippedOrigins.limit + built.skippedOrigins.failed
  deps.wm.notifyExported({
    sessionName: session.name,
    path: picked.path,
    cookies: built.cookies,
    origins: built.origins,
    skippedOrigins: skipped
  })
  return {
    saved: true,
    path: picked.path,
    cookies: built.cookies,
    origins: built.origins,
    skippedCookies: built.skippedCookies,
    skippedOrigins: built.skippedOrigins
  }
}
