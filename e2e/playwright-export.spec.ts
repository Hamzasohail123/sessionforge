// Export for Playwright (design §2.5 E2E cases 1-5). The Save dialog is the e2e stub
// (SESSIONFORGE_TEST_SAVE_DIR), so no native dialog opens.
import { test, expect } from '@playwright/test'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clickMenuItem, launchApp, openSessionMenu, relaunch, tabEval, teardown, waitFor, wm, type AppCtx } from './fixtures/app'
import { startAgentTestServer, type AgentTestServer } from './fixtures/agent-test-server'
import { closeSettings, makeSession } from './fixtures/mcp'
import type { PlaywrightStorageState, Session } from '../src/main/types'

test.describe.configure({ mode: 'serial' })

let ctx: AppCtx
let server: AgentTestServer
let saveDir: string
let alice: Session
let bob: Session

const readState = async (file: string): Promise<PlaywrightStorageState> => JSON.parse(await readFile(file, 'utf8'))
const exists = (file: string) => stat(file).then(() => true, () => false)
const prefOf = (s: PlaywrightStorageState) =>
  s.origins.find((o) => o.origin === server.base)?.localStorage.find((e) => e.name === 'sf-pref')?.value

async function openSessionsSettings(): Promise<void> {
  await ctx.page.click('[data-testid="open-settings"]')
  await ctx.page.waitForSelector('[data-testid="settings-dialog"]')
  await ctx.page.click('[data-testid="settings-nav-sessions"]')
}

test.beforeAll(async () => {
  server = await startAgentTestServer()
  saveDir = await mkdtemp(join(tmpdir(), 'sessionforge-save-'))
  ctx = await launchApp({ env: { SESSIONFORGE_TEST_SAVE_DIR: saveDir } })
  ;({ session: alice } = await makeSession(ctx, server.base, 'Alice', 'alice', 'admin'))
  ;({ session: bob } = await makeSession(ctx, server.base, 'Bob', 'bob', 'customer'))
  await ctx.page.reload()
  await ctx.page.waitForSelector(`[data-testid="session-${bob.id}"]`)
})

test.afterAll(async () => {
  await teardown(ctx)
  await server?.close()
  if (saveDir) await rm(saveDir, { recursive: true, force: true })
})

test('(1) Settings → Sessions → Export writes alice.json (0600) with her cookies and localStorage only', async () => {
  await openSessionsSettings()
  await ctx.page.click(`[data-testid="session-export-${alice.id}"]`)
  const file = join(saveDir, 'alice.json')
  await waitFor(() => exists(file), 10_000, 'alice.json')
  await expect(ctx.page.getByText(/^Saved \d+ cookies and 1 origins to /)).toBeVisible()
  await closeSettings(ctx)

  if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600)
  const state = await readState(file)
  expect(state.cookies.find((c) => c.name === 'sid')?.value).toBe('alice-secret-cookie')
  for (const c of state.cookies) expect(['Strict', 'Lax', 'None'], c.name).toContain(c.sameSite)
  expect(prefOf(state)).toBe('alice-ls-secret')
  expect(JSON.stringify(state)).not.toContain('bob-')
  // No temp file left next to it
  expect((await readdir(saveDir)).filter((f) => f.endsWith('.tmp'))).toEqual([])
  const dialog = await wm(ctx.app, (sf) => sf.exportService.lastDialogForTest())
  expect(dialog).toMatchObject({ kind: 'auth', defaultName: 'alice.json' })
  expect(dialog?.confirm?.message).toBe('Export the login of "Alice" for Playwright?')
})

test('(2) right-click in the session bar → Export for Playwright… writes bob.json', async () => {
  const items = await openSessionMenu(ctx.app, ctx.page, bob.id)
  expect(items).toEqual([{ label: 'Export for Playwright…', enabled: true }])
  await clickMenuItem(ctx.app, 'Export for Playwright')
  const file = join(saveDir, 'bob.json')
  await waitFor(() => exists(file), 10_000, 'bob.json')
  const state = await readState(file)
  expect(state.cookies.find((c) => c.name === 'sid')?.value).toBe('bob-secret-cookie')
  expect(prefOf(state)).toBe('bob-ls-secret')
  expect(JSON.stringify(state)).not.toContain('alice-')
})

test('(3) the exported file imports back as a session logged in as alice', async () => {
  const file = join(saveDir, 'alice.json')
  await wm(
    ctx.app,
    (_sf, f, { dialog }) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as typeof dialog.showOpenDialog
    },
    file
  )
  const r = await ctx.page.evaluate(() => window.api.playwright.import())
  expect(r.success).toBe(true)
  const sessionId = r.session.id as string
  expect(sessionId).not.toBe(alice.id)
  const tabId = await wm(
    ctx.app,
    async (sf, a) => (await sf.windowManager.createTab(a.id, a.url, { assign: 'none' })).id,
    { id: sessionId, url: `${server.base}/api/whoami` }
  )
  const body = await waitFor(
    async () => {
      const loaded = await wm(ctx.app, (sf, id) => {
        const s = sf.windowManager.getTabState(id)
        return !!s && !s.isLoading
      }, tabId)
      return loaded ? tabEval<string>(ctx.app, tabId, 'document.body.innerText') : null
    },
    15_000,
    'whoami'
  )
  expect(JSON.parse(body)).toEqual({ user: 'alice' })
})

test('(4) production sessions cannot be exported: menu, button and IPC', async () => {
  const prod = await makeSession(ctx, server.base, 'Prod', 'carol', 'admin', 'production')
  await ctx.page.reload()
  await ctx.page.waitForSelector(`[data-testid="session-${prod.session.id}"]`)
  const before = await wm(ctx.app, (sf) => sf.exportService.lastDialogForTest())

  const items = await openSessionMenu(ctx.app, ctx.page, prod.session.id)
  expect(items).toEqual([{ label: 'Export for Playwright… (not for production sessions)', enabled: false }])

  await openSessionsSettings()
  const btn = ctx.page.locator(`[data-testid="session-export-${prod.session.id}"]`)
  await expect(btn).toBeDisabled()
  await expect(btn).toHaveAttribute('title', "Production sessions can't be exported")
  await closeSettings(ctx)

  const r = await ctx.page.evaluate((id) => window.api.playwright.export(id), prod.session.id)
  expect(r).toEqual({ saved: false, reason: 'production' })
  expect(await exists(join(saveDir, 'prod.json'))).toBe(false)
  expect(await wm(ctx.app, (sf) => sf.exportService.lastDialogForTest())).toEqual(before)
})

test('(5) a cancelled Save dialog writes nothing', async () => {
  const cancelDir = await mkdtemp(join(tmpdir(), 'sessionforge-save-cancel-'))
  try {
    ctx = await relaunch(ctx, { env: { SESSIONFORGE_TEST_SAVE_DIR: cancelDir, SESSIONFORGE_TEST_SAVE_CANCEL: '1' } })
    const r = await ctx.page.evaluate((id) => window.api.playwright.export(id), alice.id)
    expect(r).toEqual({ saved: false, reason: 'cancelled' })
    expect(await readdir(cancelDir)).toEqual([])
  } finally {
    await rm(cancelDir, { recursive: true, force: true })
  }
})
