// Playwright storageState export: cookie mapping, file names, the file builder, the consent texts and
// the agent result (design §1.4, §2.1, §2.2). Pure: zod and types only, so unit specs load it in plain
// Node. Cookie and storage values never reach storageExportResult or any log line here.
import { z } from 'zod'
import type { Cookie } from 'electron'
import { CookieIn, StorageStateSchema } from './import-payload'
import type { PlaywrightStorageState } from './types'
import { stripUnsafeChars } from './agent/untrusted'

export type PlaywrightCookie = PlaywrightStorageState['cookies'][number]
export type PlaywrightOrigin = PlaywrightStorageState['origins'][number]

/** StorageStateSchema limits (import-payload.ts); an export must meet them to re-import. */
export const EXPORT_LIMITS = {
  cookies: 3000,
  origins: 50,
  entriesPerOrigin: 5000,
  entryName: 1024,
  entryValue: 1_000_000,
  originLength: 2048,
  /** localStorage of one origin, as UTF-16 bytes */
  originBytes: 10 * 1024 * 1024
} as const

const SAME_SITE: Record<string, PlaywrightCookie['sameSite']> = {
  no_restriction: 'None',
  lax: 'Lax',
  strict: 'Strict',
  unspecified: 'Lax'
}

/** Electron cookie → Playwright cookie. Host-only cookies keep a dot-less domain, domain cookies get one. */
export function toPlaywrightCookie(c: Cookie): PlaywrightCookie {
  const raw = c.domain ?? ''
  const domain = c.hostOnly === false && raw && !raw.startsWith('.') ? `.${raw}` : raw
  return {
    name: c.name,
    value: c.value,
    domain,
    path: c.path || '/',
    expires: c.session || !c.expirationDate ? -1 : c.expirationDate,
    httpOnly: !!c.httpOnly,
    secure: !!c.secure,
    sameSite: SAME_SITE[c.sameSite] ?? 'Lax'
  }
}

/** File-name part for a session: lower-case, [a-z0-9] runs joined by '-', at most 40, else "session". */
export function sessionSlug(name: string): string {
  const trim = (s: string) => s.replace(/^-+|-+$/g, '')
  const slug = trim(trim(name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).slice(0, 40))
  return slug || 'session'
}

/** What localStorageScript() returns for one tab's top frame (design §1.4). */
export const LocalStorageResult = z.union([
  z.object({
    origin: z.string().max(EXPORT_LIMITS.originLength),
    entries: z
      .array(z.tuple([z.string().max(EXPORT_LIMITS.entryName), z.string().max(EXPORT_LIMITS.entryValue)]))
      .max(EXPORT_LIMITS.entriesPerOrigin),
    bytes: z.number().int().min(0).max(EXPORT_LIMITS.originBytes)
  }),
  z.object({
    origin: z.string().max(EXPORT_LIMITS.originLength),
    skipped: z.enum(['opaque', 'too_large', 'denied'])
  })
])
export type LocalStorageResult = z.output<typeof LocalStorageResult>

export interface SkippedOrigins {
  /** Dropped past the 50-origin cap */
  limit: number
  /** Tabs whose localStorage could not be read (timeout, error, too large, denied) */
  failed: number
}

export interface BuiltStorageState {
  /** The file content (Playwright's sameSite spelling) */
  state: PlaywrightStorageState
  cookies: number
  origins: number
  skippedCookies: number
  skippedOrigins: SkippedOrigins
}

const OriginEntry = StorageStateSchema.shape.origins.removeDefault().element

/**
 * The storageState file. Each cookie is checked with CookieIn and each origin with the schema's
 * origin entry; failures and items past the caps are dropped and counted, so the file always
 * re-imports. The whole-file StorageStateSchema check is the last guard and should never fail.
 */
export function buildStorageState(input: {
  cookies: Cookie[]
  /** In tab order, one per origin */
  origins: PlaywrightOrigin[]
  failedOrigins: number
}): BuiltStorageState {
  const cookies: PlaywrightCookie[] = []
  let skippedCookies = 0
  for (const c of input.cookies) {
    const mapped = toPlaywrightCookie(c)
    if (cookies.length >= EXPORT_LIMITS.cookies || !CookieIn.safeParse(mapped).success) skippedCookies++
    else cookies.push(mapped)
  }
  const origins: PlaywrightOrigin[] = []
  const skippedOrigins: SkippedOrigins = { limit: 0, failed: input.failedOrigins }
  const seen = new Set<string>()
  for (const o of input.origins) {
    if (seen.has(o.origin)) continue
    seen.add(o.origin)
    if (!OriginEntry.safeParse(o).success) skippedOrigins.failed++
    else if (origins.length >= EXPORT_LIMITS.origins) skippedOrigins.limit++
    else origins.push({ origin: o.origin, localStorage: o.localStorage.map((e) => ({ name: e.name, value: e.value })) })
  }
  const state: PlaywrightStorageState = { cookies, origins }
  const check = StorageStateSchema.safeParse(state)
  if (!check.success) {
    // Paths only: issue messages can quote values
    const paths = check.error.issues.slice(0, 3).map((i) => i.path.join('.') || '(root)')
    console.error(`[export] self-check failed at ${paths.join(', ')}`)
    throw new Error('Export produced an invalid file')
  }
  return { state, cookies: cookies.length, origins: origins.length, skippedCookies, skippedOrigins }
}

export type StorageExportResultInput =
  | {
      saved: true
      path: string
      cookies: number
      origins: number
      skippedCookies: number
      skippedOrigins: SkippedOrigins
    }
  | { saved: false; reason: 'cancelled' | 'busy' | 'timeout' }

/** The export_storage_state result text. Takes only the path and counts, never cookie or storage values. */
export function storageExportResult(o: StorageExportResultInput): string {
  if (!o.saved) return JSON.stringify({ saved: false, reason: o.reason })
  const skipped = o.skippedOrigins.limit + o.skippedOrigins.failed
  let note =
    `localStorage is read only from the session's open tabs (${o.origins} origins). ` +
    'Open a page of an origin before exporting to include it.'
  if (skipped > 0) note += ` ${skipped} origins skipped (limit: ${o.skippedOrigins.limit}, read failed: ${o.skippedOrigins.failed}).`
  return JSON.stringify({
    saved: true,
    path: o.path,
    cookies: o.cookies,
    origins: o.origins,
    skipped_cookies: o.skippedCookies,
    skipped_origins: skipped,
    skipped_origins_note: note
  })
}

export const GITIGNORE_LINE = 'playwright/.auth/\n'

const FILE_WARNING = "This file contains live logins in plain text. Keep it out of git. Playwright's usual folder is playwright/.auth/."

/**
 * Confirm-box texts. client is the agent's self-reported MCP name and version (omitted for the UI).
 * Both strings lose control and format characters (bidi overrides, zero-width) and are quoted with
 * JSON.stringify, so a client named "SessionForge" still reads as a claim.
 */
export function exportConfirmText(
  sessionName: string,
  client?: string
): { message: string; detail: string; gitignoreLine: string } {
  const session = JSON.stringify(stripUnsafeChars(sessionName))
  if (client === undefined) {
    return {
      message: `Export the login of ${session} for Playwright?`,
      detail: FILE_WARNING,
      gitignoreLine: GITIGNORE_LINE
    }
  }
  return {
    message: `An agent connected to SessionForge (it calls itself ${JSON.stringify(stripUnsafeChars(client))}) asks to export the login of ${session} for Playwright.`,
    detail: `An AI agent asked for this. It will be told where the file is saved and can read it with its own file tools. ${FILE_WARNING}`,
    gitignoreLine: GITIGNORE_LINE
  }
}
