// Playwright login export, pure parts (design §2.5, impl-plan findings 4 and 10).
import { test, expect } from '@playwright/test'
import { join } from 'node:path'
import type { Cookie } from 'electron'
import {
  EXPORT_LIMITS,
  LocalStorageResult,
  buildStorageState,
  exportConfirmText,
  sessionSlug,
  storageExportResult,
  toPlaywrightCookie
} from '../../src/main/storage-state'
import { MAX_CONFIRM_COPIES, confirmLoop, resolveSaveStub, safeFileName, startDirFor } from '../../src/main/save-dialog-core'
import { StorageStateSchema } from '../../src/main/import-payload'

const cookie = (o: Partial<Cookie> = {}): Cookie => ({
  name: 'sid',
  value: 'v',
  domain: 'app.test',
  hostOnly: true,
  path: '/',
  secure: false,
  httpOnly: false,
  session: false,
  expirationDate: 2_000_000_000,
  sameSite: 'lax',
  ...o
})
const origin = (i: number, value = 'x') => ({ origin: `https://o${i}.test`, localStorage: [{ name: 'k', value }] })

test.describe('toPlaywrightCookie', () => {
  test('maps every sameSite value Playwright accepts, unknown → Lax', () => {
    const cases: Array<[string, string]> = [
      ['no_restriction', 'None'],
      ['lax', 'Lax'],
      ['strict', 'Strict'],
      ['unspecified', 'Lax'],
      ['weird', 'Lax']
    ]
    for (const [electron, pw] of cases) {
      expect(toPlaywrightCookie(cookie({ sameSite: electron as Cookie['sameSite'] })).sameSite, electron).toBe(pw)
    }
  })
  test('host-only keeps a dot-less domain; a domain cookie gets a leading dot once', () => {
    expect(toPlaywrightCookie(cookie({ hostOnly: true, domain: 'app.test' })).domain).toBe('app.test')
    expect(toPlaywrightCookie(cookie({ hostOnly: false, domain: 'app.test' })).domain).toBe('.app.test')
    expect(toPlaywrightCookie(cookie({ hostOnly: false, domain: '.app.test' })).domain).toBe('.app.test')
  })
  test('session cookies expire at -1, persistent ones keep their expiry; path defaults to /', () => {
    expect(toPlaywrightCookie(cookie({ session: true })).expires).toBe(-1)
    expect(toPlaywrightCookie(cookie({ expirationDate: undefined })).expires).toBe(-1)
    expect(toPlaywrightCookie(cookie({ expirationDate: 1_900_000_000.5 })).expires).toBe(1_900_000_000.5)
    expect(toPlaywrightCookie(cookie({ path: '' })).path).toBe('/')
    expect(toPlaywrightCookie(cookie({ httpOnly: true, secure: true }))).toMatchObject({ httpOnly: true, secure: true })
  })
})

test('sessionSlug', () => {
  expect(sessionSlug('Admin')).toBe('admin')
  expect(sessionSlug('QA / Staging #2')).toBe('qa-staging-2')
  expect(sessionSlug('日本')).toBe('session')
  expect(sessionSlug('---')).toBe('session')
  const long = sessionSlug('A very long session name that keeps going past sixty chars!!')
  expect(long.length).toBeLessThanOrEqual(40)
  expect(long).toBe('a-very-long-session-name-that-keeps-goin')
  expect(sessionSlug('abcdefghij abcdefghij abcdefghij abcdefgh ij')).not.toMatch(/-$/)
})

test.describe('buildStorageState', () => {
  test('drops and counts a nameless cookie; the output passes StorageStateSchema', () => {
    const r = buildStorageState({ cookies: [cookie(), cookie({ name: '' })], origins: [origin(1)], failedOrigins: 0 })
    expect(r.cookies).toBe(1)
    expect(r.skippedCookies).toBe(1)
    expect(StorageStateSchema.safeParse(r.state).success).toBe(true)
  })
  test('keeps the first 3000 of 3001 cookies', () => {
    const many = Array.from({ length: 3001 }, (_, i) => cookie({ name: `c${i}` }))
    const r = buildStorageState({ cookies: many, origins: [], failedOrigins: 0 })
    expect(r.cookies).toBe(EXPORT_LIMITS.cookies)
    expect(r.skippedCookies).toBe(1)
    expect(r.state.cookies[2999].name).toBe('c2999')
    expect(StorageStateSchema.safeParse(r.state).success).toBe(true)
  })
  test('keeps the first 50 of 51 origins in tab order and counts the rest', () => {
    const r = buildStorageState({ cookies: [], origins: Array.from({ length: 51 }, (_, i) => origin(i)), failedOrigins: 2 })
    expect(r.origins).toBe(50)
    expect(r.state.origins[0].origin).toBe('https://o0.test')
    expect(r.state.origins[49].origin).toBe('https://o49.test')
    expect(r.skippedOrigins).toEqual({ limit: 1, failed: 2 })
    expect(StorageStateSchema.safeParse(r.state).success).toBe(true)
  })
  test('the file uses Playwright sameSite spelling and the schema reads it back', () => {
    const r = buildStorageState({ cookies: [cookie({ sameSite: 'no_restriction', secure: true })], origins: [], failedOrigins: 0 })
    expect(r.state.cookies[0].sameSite).toBe('None')
    const back = StorageStateSchema.parse(JSON.parse(JSON.stringify(r.state)))
    expect(back.cookies[0].sameSite).toBe('no_restriction')
  })
})

test('storageExportResult holds only the path and counts', () => {
  // Values cannot reach it by construction; this guards the shape
  const text = storageExportResult({
    saved: true,
    path: '/tmp/x/alice.json',
    cookies: 3,
    origins: 1,
    skippedCookies: 0,
    skippedOrigins: { limit: 1, failed: 1 }
  })
  const j = JSON.parse(text)
  expect(Object.keys(j).sort()).toEqual(
    ['cookies', 'origins', 'path', 'saved', 'skipped_cookies', 'skipped_origins', 'skipped_origins_note'].sort()
  )
  expect(j.skipped_origins).toBe(2)
  expect(j.skipped_origins_note).toContain("read only from the session's open tabs (1 origins)")
  expect(j.skipped_origins_note).toContain('2 origins skipped (limit: 1, read failed: 1).')
  // The seeded secret of the build input never shows up
  const built = buildStorageState({
    cookies: [cookie({ name: 'sf-secret-xyz', value: 'sf-secret-xyz' })],
    origins: [origin(1, 'sf-secret-xyz')],
    failedOrigins: 0
  })
  const out = storageExportResult({ saved: true, path: '/tmp/a.json', ...built })
  expect(out).not.toContain('sf-secret-xyz')
  expect(storageExportResult({ saved: false, reason: 'timeout' })).toBe('{"saved":false,"reason":"timeout"}')
  const clean = JSON.parse(storageExportResult({ saved: true, path: '/p', ...built }))
  expect(clean.skipped_origins_note).not.toContain('skipped (')
})

test.describe('exportConfirmText', () => {
  test('a client named SessionForge still reads as a claim', () => {
    const t = exportConfirmText('Admin', 'SessionForge')
    expect(t.message).toBe(
      'An agent connected to SessionForge (it calls itself "SessionForge") asks to export the login of "Admin" for Playwright.'
    )
  })
  test('quotes in names stay escaped', () => {
    const t = exportConfirmText('A "B"', 'evil" ) approved by (')
    expect(t.message).toContain('it calls itself "evil\\" ) approved by ("')
    expect(t.message).toContain('the login of "A \\"B\\""')
  })
  test('the agent detail discloses file access, the UI one does not', () => {
    const agent = exportConfirmText('Admin', 'claude-code 1.0.3')
    const ui = exportConfirmText('Admin')
    expect(agent.detail).toContain('can read it with its own file tools')
    expect(ui.detail).not.toContain('can read it with its own file tools')
    expect(ui.message).toBe('Export the login of "Admin" for Playwright?')
    for (const t of [agent, ui]) {
      expect(t.detail).toContain('Keep it out of git.')
      expect(t.gitignoreLine).toBe('playwright/.auth/\n')
    }
  })
  test('finding 4: bidi and format characters cannot change the prompt', () => {
    const rlo = exportConfirmText('Admin', 'evil\u202Eedoc-edualc')
    expect(rlo.message).not.toContain('\u202E')
    expect(rlo.message).toContain('"evil')
    expect(exportConfirmText('Ad\u200Bmin').message).toBe('Export the login of "Admin" for Playwright?')
    const all = exportConfirmText('S\u2066e\u2067s\u2068s\u2069\u0085\u2028', 'c\u2066\u2067\u2068\u2069\u0085\u2028\uFEFFx')
    for (const ch of ['\u2066', '\u2067', '\u2068', '\u2069', '\u0085', '\u2028', '\uFEFF']) {
      expect(all.message, `U+${ch.charCodeAt(0).toString(16)}`).not.toContain(ch)
    }
    expect(all.message).toContain('it calls itself "cx"')
    expect(all.message).toContain('the login of "Sess"')
  })
})

test.describe('resolveSaveStub', () => {
  test('null without SESSIONFORGE_E2E=1, even with a dir', () => {
    expect(resolveSaveStub({ SESSIONFORGE_TEST_SAVE_DIR: '/tmp/x' })).toBeNull()
    expect(resolveSaveStub({ SESSIONFORGE_E2E: '0', SESSIONFORGE_TEST_SAVE_DIR: '/tmp/x' })).toBeNull()
  })
  test('null for a missing or relative dir', () => {
    expect(resolveSaveStub({ SESSIONFORGE_E2E: '1' })).toBeNull()
    expect(resolveSaveStub({ SESSIONFORGE_E2E: '1', SESSIONFORGE_TEST_SAVE_DIR: 'tmp/x' })).toBeNull()
  })
  test('absolute dir, cancel flag honoured', () => {
    expect(resolveSaveStub({ SESSIONFORGE_E2E: '1', SESSIONFORGE_TEST_SAVE_DIR: '/tmp/x' })).toEqual({ dir: '/tmp/x', cancel: false })
    expect(
      resolveSaveStub({ SESSIONFORGE_E2E: '1', SESSIONFORGE_TEST_SAVE_DIR: '/tmp/x', SESSIONFORGE_TEST_SAVE_CANCEL: '1' })
    ).toEqual({ dir: '/tmp/x', cancel: true })
  })
})

test.describe('confirmLoop (finding 10)', () => {
  test('a pre-aborted signal never shows the box', async () => {
    const ac = new AbortController()
    ac.abort()
    let shows = 0
    expect(await confirmLoop(async () => (shows++, 2), () => undefined, ac.signal)).toBe('cancelled')
    expect(shows).toBe(0)
  })
  test('abort after one copy: exactly one show', async () => {
    const ac = new AbortController()
    let shows = 0
    let copies = 0
    const r = await confirmLoop(
      async () => (shows++, 1),
      () => {
        copies++
        ac.abort()
      },
      ac.signal
    )
    expect(r).toBe('cancelled')
    expect(shows).toBe(1)
    expect(copies).toBe(1)
  })
  test('six copy presses: cancelled after five shows', async () => {
    let shows = 0
    let copies = 0
    const r = await confirmLoop(async () => (shows++, 1), () => copies++)
    expect(r).toBe('cancelled')
    expect(shows).toBe(MAX_CONFIRM_COPIES)
    expect(copies).toBe(5)
  })
  test('Export… exports, Cancel cancels, a copy then Export… exports', async () => {
    expect(await confirmLoop(async () => 2, () => undefined)).toBe('export')
    expect(await confirmLoop(async () => 0, () => undefined)).toBe('cancelled')
    const answers = [1, 2]
    let copies = 0
    expect(await confirmLoop(async () => answers.shift()!, () => copies++)).toBe('export')
    expect(copies).toBe(1)
  })
})

test('startDirFor uses Playwright folders only when they exist', () => {
  // Built with path.join so the test matches the platform's separator (backslashes on Windows)
  const has = (set: string[]) => (d: string) => set.includes(d)
  const auth = join('/w', 'playwright', '.auth')
  const tests = join('/w', 'tests')
  expect(startDirFor('auth', '/w', has([auth]))).toBe(auth)
  expect(startDirFor('auth', '/w', has([]))).toBe('/w')
  expect(startDirFor('spec', '/w', has([tests]))).toBe(tests)
  expect(startDirFor('report', '/w', has([tests, auth]))).toBe('/w')
})

test('safeFileName keeps the name only', () => {
  expect(safeFileName('alice.json')).toBe('alice.json')
  expect(safeFileName('../../etc/passwd')).toBe('passwd')
  expect(safeFileName('a\\b\\c.json')).toBe('c.json')
  expect(safeFileName('..')).toBe('export')
})

test('LocalStorageResult enforces the storageState limits', () => {
  expect(LocalStorageResult.safeParse({ origin: 'https://a.test', entries: [['k', 'v']], bytes: 4 }).success).toBe(true)
  expect(LocalStorageResult.safeParse({ origin: 'about:blank', skipped: 'opaque' }).success).toBe(true)
  expect(LocalStorageResult.safeParse({ origin: 'https://a.test', entries: [['x'.repeat(1025), 'v']], bytes: 1 }).success).toBe(false)
  const tooMany = Array.from({ length: 5001 }, (_, i) => [`k${i}`, ''])
  expect(LocalStorageResult.safeParse({ origin: 'https://a.test', entries: tooMany, bytes: 1 }).success).toBe(false)
  expect(LocalStorageResult.safeParse({ origin: 'https://a.test', skipped: 'other' }).success).toBe(false)
})
