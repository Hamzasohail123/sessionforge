// Agent Bridge functional tests (design §21.3 F1–F13; launch design §3.5 F14: assert, test report, CSV
// export through the Save-dialog stub): the official MCP SDK client over HTTP and
// over the stdio bridge, against a local test app. Temp profile, free ports, no internet.
import { test, expect } from '@playwright/test'
import { connect } from 'node:net'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { launchApp, relaunch, teardown, waitFor, wm, type AppCtx } from './fixtures/app'
import { capture } from './fixtures/capture'
import { MOD_KEY } from './fixtures/ui'
import { startAgentTestServer, type AgentTestServer } from './fixtures/agent-test-server'
import {
  TOOL_NAMES,
  bridgeToken,
  call,
  closeSettings,
  enableBridgeViaUi,
  httpClient,
  makeSession,
  openSettings,
  parseCsv,
  setGrant,
  stdioClient,
  unwrapUntrusted,
  type CallResult
} from './fixtures/mcp'
import type { Session } from '../src/main/types'

test.describe.configure({ mode: 'serial' })

let ctx: AppCtx
let server: AgentTestServer
let client: Client
let alice: Session
let bob: Session
let aliceTab: string
let saveDir: string

/** The version e2e runs: the app is launched from the repo, so app.getVersion() is package.json's */
const PKG_VERSION: string = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')).version

const SECRETS = ['page-secret', 'alice-secret-cookie', 'bob-secret-cookie']

const refOf = (snap: string, label: string): string => {
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = new RegExp(`"${esc}[^"]*" \\[ref=(e\\d+)\\]`).exec(snap)
  if (!m) throw new Error(`No ref for "${label}" in:\n${snap}`)
  return m[1]
}

const tabsOf = (sessionId: string) =>
  wm(ctx.app, (sf, id) => sf.windowManager.listTabs().filter((t) => t.sessionId === id).map((t) => t.id), sessionId)

const pngWidth = (b64: string) => {
  const b = Buffer.from(b64, 'base64')
  expect(b.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  return b.readUInt32BE(16)
}

const portRefused = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = connect(port, '127.0.0.1')
    s.once('connect', () => {
      s.destroy()
      resolve(false)
    })
    s.once('error', () => resolve(true))
  })

async function snapshot(session = 'Alice'): Promise<string> {
  const r = await call(client, 'snapshot', { session })
  expect(r.isError, r.text).toBe(false)
  return r.text
}

test.beforeAll(async () => {
  server = await startAgentTestServer()
  // The Save dialog is the e2e stub (F14 CSV export)
  saveDir = await mkdtemp(join(tmpdir(), 'sessionforge-save-'))
  ctx = await launchApp({ env: { SESSIONFORGE_TEST_SAVE_DIR: saveDir } })
  alice = (await makeSession(ctx, server.base, 'Alice', 'alice', 'admin', 'local', '#ef4444')).session
  bob = (await makeSession(ctx, server.base, 'Bob', 'bob', 'customer', 'local', '#3b82f6')).session
  await ctx.page.reload()
  await ctx.page.waitForSelector(`[data-testid="session-${bob.id}"]`)
})

test.afterAll(async () => {
  await client?.close().catch(() => undefined)
  await teardown(ctx)
  await server?.close()
  if (saveDir) await rm(saveDir, { recursive: true, force: true })
})

test('F1: disabled by default', async () => {
  expect(await ctx.page.evaluate(() => window.api.agent.getStatus().then((s) => s.enabled))).toBe(false)
  expect(await portRefused(ctx.mcpPort)).toBe(true)
  await openSettings(ctx)
  await expect(ctx.page.locator('[data-testid="agent-enable"]')).toHaveAttribute('aria-checked', 'false')
  await expect(ctx.page.locator('[data-testid="agent-status"]')).toHaveText('Off')
  await closeSettings(ctx)
  expect(await wm(ctx.app, (sf, id) => sf.agentBridge.hubSubscriberCountForTest(id), alice.id)).toBe(0)
})

test('F2: enable via the UI, connect, list tools and sessions', async () => {
  await enableBridgeViaUi(ctx)
  client = await httpClient(ctx)
  const { tools } = await client.listTools()
  expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort())
  for (const t of tools) expect(t.description!.length, t.name).toBeLessThan(300)
  // Codex's default `auto` mode must keep prompting for every tool that is not read-only
  for (const t of tools) {
    const a = t.annotations
    expect(a?.readOnlyHint === true || a?.openWorldHint !== false || a?.destructiveHint !== false, t.name).toBe(true)
  }
  // The read-only approval preset uses exactly the tools annotated readOnlyHint
  const readOnly = tools.filter((t) => t.annotations?.readOnlyHint === true).map((t) => t.name)
  expect(readOnly.sort()).toEqual(
    [
      'assert',
      'console_logs',
      'export_playwright_test',
      'get_layout',
      'list_sessions',
      'network_log',
      'screenshot',
      'snapshot',
      'wait_for'
    ].sort()
  )
  // Clients can tell a cached tool list from an older app: serverInfo and list_sessions carry the version
  expect(client.getServerVersion()?.version).toBe(PKG_VERSION)
  const r = await call(client, 'list_sessions')
  expect(r.text).toContain('<untrusted_page_content>')
  expect(r.json.sessionforge_version).toBe(PKG_VERSION)
  expect(r.json.tool_count).toBe(TOOL_NAMES.length)
  const names = r.json.sessions.map((s: { name: string; agent_access: string }) => [s.name, s.agent_access])
  expect(names).toEqual([
    ['Alice', 'read'],
    ['Bob', 'read']
  ])
  expect(await wm(ctx.app, (sf, id) => sf.agentBridge.hubSubscriberCountForTest(id), alice.id)).toBe(1)
})

test('F2b: a name two sessions share is an error that lists both ids', async () => {
  // Writes the name in memory on purpose, bypassing the uniqueness check, as a duplicate from an
  // older database or a race would look to the bridge
  await wm(ctx.app, (sf, id) => void (sf.sessionManager.getSession(id)!.name = 'Alice'), bob.id)
  try {
    const r = await call(client, 'snapshot', { session: 'alice' })
    expect(r.isError, r.text).toBe(true)
    expect(r.text).toContain('ambiguous_session')
    expect(r.text).toContain(alice.id)
    expect(r.text).toContain(bob.id)
  } finally {
    await wm(ctx.app, (sf, id) => void (sf.sessionManager.getSession(id)!.name = 'Bob'), bob.id)
  }
})

test('F3: open, snapshot, click a React, a shadow-DOM and an iframe button', async () => {
  await setGrant(ctx, alice.id, 'control')
  const before = server.hits.filter((h) => h.path === '/api/clicked').length
  const o = await call(client, 'open', { session: 'Alice', url: `${server.base}/app` })
  expect(o.isError, o.text).toBe(false)
  expect(o.json).toMatchObject({ pane: 1, load: 'loaded', visible: true })
  aliceTab = o.json.tab_id

  const s1 = await snapshot()
  for (const label of ['React clicks: 0', 'Shadow button', 'Frame button']) {
    const c = await call(client, 'click', { session: 'Alice', ref: refOf(s1, label) })
    expect(c.isError, c.text).toBe(false)
    expect(c.json.clicked).toBe(true)
  }
  const s2 = await snapshot()
  expect(s2).toContain('React clicks: 1')
  expect(s2).toContain('shadow:1')
  expect(s2).toContain('frame:1')
  // Refs stay stable for the same element
  expect(refOf(s2, 'Shadow button')).toBe(refOf(s1, 'Shadow button'))
  await waitFor(
    () => server.hits.filter((h) => h.path === '/api/clicked' && h.user === 'alice').length > before,
    5000,
    'click reached the test server'
  )
})

test('F3: attach race, tab reuse and new_tab', async () => {
  await setGrant(ctx, bob.id, 'control')
  const l = await call(client, 'set_layout', { mode: 'single', panes: [{ pane: 1, session: 'Bob' }] })
  expect(l.isError, l.text).toBe(false)
  const o = await call(client, 'open', { session: 'Alice', url: `${server.base}/app`, wait_until: 'none' })
  expect(o.isError, o.text).toBe(false)
  expect(o.json).toMatchObject({ pane: 2, visible: true, reused: true, tab_id: aliceTab })
  // No sleep: the view is attached, so input is accepted (the page may still be loading)
  const c = await call(client, 'click', { session: 'Alice', selector: 'h1' })
  expect(c.text).not.toContain('not_visible')
  expect(c.text).not.toContain('ui_busy')
  await call(client, 'wait_for', { session: 'Alice', text: 'React clicks', timeout_ms: 10_000 })

  const again = await call(client, 'open', { session: 'Alice', url: `${server.base}/app` })
  expect(again.json).toMatchObject({ reused: true, tab_id: aliceTab })
  expect(await tabsOf(alice.id)).toHaveLength(1)
  const extra = await call(client, 'open', { session: 'Alice', url: `${server.base}/login`, new_tab: true })
  expect(extra.json.reused).toBe(false)
  expect(await tabsOf(alice.id)).toHaveLength(2)

  // navigate / back / reload (F3b) run on the new tab, then it is closed again
  const nav = await call(client, 'navigate', { session: 'Alice', tab: extra.json.tab_id, url: `${server.base}/frame` })
  expect(nav.json.load).toBe('loaded')
  expect(nav.json.url).toMatch(/\/frame$/)
  const back = await call(client, 'back', { session: 'Alice', tab: extra.json.tab_id })
  expect(back.json).toMatchObject({ navigated: true })
  expect(back.json.url).toMatch(/\/login$/)
  const rel = await call(client, 'reload', { session: 'Alice', tab: extra.json.tab_id })
  expect(rel.json.load).toBe('loaded')
  await ctx.page.evaluate((id) => window.api.tab.close(id), extra.json.tab_id as string)

  const fresh = await call(client, 'open', { session: 'Alice', url: `${server.base}/login`, new_tab: true })
  const noBack = await call(client, 'back', { session: 'Alice', tab: fresh.json.tab_id })
  expect(noBack.json.navigated).toBe(false)
  await ctx.page.evaluate((id) => window.api.tab.close(id), fresh.json.tab_id as string)
  await call(client, 'open', { session: 'Alice', url: `${server.base}/app` })
  expect(await tabsOf(alice.id)).toEqual([aliceTab])
})

test('F4: type, select and press', async () => {
  const s = await snapshot()
  const input = refOf(s, 'Name')
  const t = await call(client, 'type', { session: 'Alice', ref: input, text: 'hello', submit: true })
  expect(t.isError, t.text).toBe(false)
  expect(await snapshot()).toContain('typed:hello enters:1')
  const sel = await call(client, 'select', { session: 'Alice', ref: refOf(s, 'Plan'), values: ['Beta'] })
  expect(sel.json.selected).toEqual(['b'])
  expect(await snapshot()).toContain('sel:b')
  const p1 = await call(client, 'press', { session: 'Alice', key: 'a', modifiers: [MOD_KEY], ref: input })
  expect(p1.isError, p1.text).toBe(false)
  await call(client, 'press', { session: 'Alice', key: 'Backspace' })
  expect(await snapshot()).toContain('typed: enters:1')
  const count = (await tabsOf(alice.id)).length
  const bad = await call(client, 'press', { session: 'Alice', key: 'w', modifiers: [MOD_KEY] })
  expect(bad.isError).toBe(true)
  expect(bad.text).toContain('ERROR invalid_key')
  expect((await tabsOf(alice.id)).length).toBe(count)
})

test('F4b: a page that handles Cmd/Ctrl+Z itself sees one undo per press', async () => {
  const nav = await call(client, 'navigate', { session: 'Alice', url: `${server.base}/editor` })
  expect(nav.isError, nav.text).toBe(false)
  const ed = refOf(await snapshot(), 'Editor')
  // Gives the field an undo step, so a native undo would fire beforeinput historyUndo
  const t = await call(client, 'type', { session: 'Alice', ref: ed, text: 'draft' })
  expect(t.isError, t.text).toBe(false)
  const p = await call(client, 'press', { session: 'Alice', key: 'z', modifiers: [MOD_KEY], ref: ed })
  expect(p.isError, p.text).toBe(false)
  expect(await snapshot()).toContain('keys:1 history:0')
  await call(client, 'navigate', { session: 'Alice', url: `${server.base}/app` })
})

test('F5: wait_for success and timeout', async () => {
  await call(client, 'reload', { session: 'Alice' })
  const t0 = Date.now()
  const ok = await call(client, 'wait_for', { session: 'Alice', text: 'ready' })
  expect(ok.isError, ok.text).toBe(false)
  expect(ok.json.matched).toBe(true)
  expect(Date.now() - t0).toBeLessThan(3000)
  const to = await call(client, 'wait_for', { session: 'Alice', text: 'never', timeout_ms: 500 })
  expect(to.isError).toBe(true)
  expect(to.text).toContain('ERROR timeout')
})

test('F6: console_logs and network_log', async () => {
  const c = await call(client, 'console_logs', { session: 'Alice' })
  const entries = c.json.entries as Array<{ level: string; message: string }>
  expect(entries.some((e) => e.level === 'info' && e.message === 'hello from agent page')).toBe(true)
  expect(entries.some((e) => e.level === 'error' && e.message === 'agent page error')).toBe(true)
  const none = await call(client, 'console_logs', { session: 'Alice', since: c.json.next_cursor })
  expect(none.json.entries).toEqual([])

  const s = await snapshot()
  await call(client, 'click', { session: 'Alice', ref: refOf(s, 'React clicks') })
  const n = await waitFor(async () => {
    const r = await call(client, 'network_log', { session: 'Alice', include_headers: true })
    return r.json.entries.some((e: { url: string }) => e.url.endsWith('/api/clicked')) ? r : null
  })
  const all = n.json.entries as Array<{
    method: string
    url: string
    status: number
    type: string
    request_headers: Record<string, string>
  }>
  expect(all.some((e) => e.method === 'GET' && e.url === `${server.base}/app` && e.status === 200 && e.type === 'mainFrame')).toBe(true)
  const clicked = all.filter((e) => e.url.endsWith('/api/clicked')).pop()!
  expect(clicked.request_headers.authorization).toBe('Bearer [redacted]')
  expect(clicked.request_headers.cookie).toContain('sid=[redacted]')
  expect(clicked.request_headers.cookie).toContain('role=[redacted]')
  for (const secret of SECRETS) expect(n.text).not.toContain(secret)
})

test('F7: send_request_as as two sessions and no session', async () => {
  const who = await call(client, 'send_request_as', {
    sessions: ['Alice', 'Bob'],
    include_no_session: true,
    method: 'GET',
    url: `${server.base}/api/whoami`
  })
  expect(who.isError, who.text).toBe(false)
  const cols = who.json.columns as Array<{ body: string; headers: Record<string, unknown> }>
  expect(cols.map((c) => JSON.parse(c.body).user)).toEqual(['alice', 'bob', null])
  expect(who.text).toContain('body differs')
  expect(String(cols[0].headers['set-cookie'])).toContain('seen=[redacted]')
  const whoHits = server.hits.filter((h) => h.path === '/api/whoami').slice(-3).map((h) => h.user)
  expect(whoHits.sort()).toEqual(['alice', 'bob', null].sort())

  const admin = await call(client, 'send_request_as', { sessions: ['Alice', 'Bob'], url: `${server.base}/api/admin` })
  expect(admin.json.columns.map((c: { status: number }) => c.status)).toEqual([200, 403])
  expect(admin.text).toContain('status differs from Alice (403 vs 200)')

  const redir = await call(client, 'send_request_as', { sessions: ['Alice'], url: `${server.base}/redirect` })
  expect(redir.text).toContain('302 -> /login')
  const follow = await call(client, 'send_request_as', { sessions: ['Alice'], url: `${server.base}/redirect`, follow_redirects: true })
  expect(follow.json.columns[0].status).toBe(200)
  expect(follow.json.columns[0].hops).toHaveLength(1)

  await setGrant(ctx, bob.id, 'read')
  const post = await call(client, 'send_request_as', {
    sessions: ['Alice', 'Bob'],
    method: 'POST',
    url: `${server.base}/api/echo`,
    headers: { 'Content-Type': 'application/json' },
    body: '{"a":1}'
  })
  expect(post.json.columns[0].status).toBe(200)
  expect(post.json.columns[1].error).toBe('permission_denied')
  for (const s of SECRETS) expect(who.text + admin.text + post.text).not.toContain(s)
})

test('F8: set_layout to 2 panes and get_layout', async () => {
  await setGrant(ctx, bob.id, 'control')
  const r = await call(client, 'set_layout', {
    mode: 'columns',
    panes: [
      { pane: 1, session: 'Alice' },
      { pane: 2, session: 'Bob' }
    ]
  })
  expect(r.isError, r.text).toBe(false)
  expect(r.json.visible).toEqual({ '1': true, '2': true })
  // Alice's tab moved from pane 2 to pane 1; no extra tab (and no internet page) was created
  expect(await tabsOf(alice.id)).toEqual([aliceTab])
  const g = await call(client, 'get_layout')
  expect(g.json.mode).toBe('columns')
  expect(g.json.panes.map((p: { pane: number; session: string }) => [p.pane, p.session])).toEqual([
    [1, 'Alice'],
    [2, 'Bob']
  ])
  await expect(ctx.page.locator('[data-testid="pane-header-pane-1"]')).toContainText('Alice')
  await expect(ctx.page.locator('[data-testid="pane-header-pane-2"]')).toContainText('Bob')
})

test('F9: screenshot returns a PNG of a pane and of all panes', async () => {
  const views = await wm(ctx.app, (sf) => sf.windowManager.getAttachedPaneViews().map((v) => v.bounds))
  const single = await call(client, 'screenshot', { session: 'Alice', max_width: 2560 })
  expect(single.isError, single.text).toBe(false)
  expect(single.images[0].mimeType).toBe('image/png')
  const aliceView = await wm(ctx.app, (sf) => sf.windowManager.getAttachedPaneViews().find((v) => v.paneId === 'pane-1')!.bounds)
  expect(Math.abs(pngWidth(single.images[0].data) - aliceView.width)).toBeLessThanOrEqual(2)

  const all = await call(client, 'screenshot', { all_panes: true, max_width: 2560 })
  const union = Math.max(...views.map((v) => v.x + v.width)) - Math.min(...views.map((v) => v.x))
  expect(Math.abs(pngWidth(all.images[0].data) - union)).toBeLessThanOrEqual(2)
  expect(all.text).toContain('pane 1: Alice')

  const def = await call(client, 'screenshot', { all_panes: true })
  expect(pngWidth(def.images[0].data)).toBe(Math.min(union, 1280))
  const defSingle = await call(client, 'screenshot', { session: 'Alice' })
  expect(Math.abs(pngWidth(defSingle.images[0].data) - Math.min(aliceView.width, 1280))).toBeLessThanOrEqual(2)
})

test('F10: stdio bridge lists tools, reports "not running", replays after re-enable', async () => {
  const token = await bridgeToken(ctx)
  const stdio = await stdioClient(ctx, token)
  try {
    expect((await stdio.listTools()).tools).toHaveLength(20)
    const r = await call(stdio, 'list_sessions')
    expect(r.json.sessions).toHaveLength(2)

    await ctx.page.evaluate(() => window.api.agent.setEnabled(false))
    let msg = ''
    await stdioClient(ctx, token).then(
      (c) => c.close(),
      (e: Error) => (msg = e.message)
    )
    expect(msg).toContain('not running, or the Agent Bridge is turned off')

    await ctx.page.evaluate(() => window.api.agent.setEnabled(true))
    await waitFor(() => ctx.page.evaluate(() => window.api.agent.getStatus().then((s) => s.state === 'listening')))
    const after = await call(stdio, 'list_sessions')
    expect(after.isError, after.text).toBe(false)
    expect(after.json.sessions).toHaveLength(2)
  } finally {
    await stdio.close()
  }
  // The HTTP client's MCP session ended with the restart; make a new one
  await client.close().catch(() => undefined)
  client = await httpClient(ctx)
})

test('F11: agent indicator and Stop in the pane header, and the settings panel', async () => {
  await setGrant(ctx, alice.id, 'control')
  await setGrant(ctx, bob.id, 'control')
  const waiting = call(client, 'wait_for', { session: 'Alice', text: 'never', timeout_ms: 8000 })
  await expect(ctx.page.locator('[data-testid="agent-indicator-pane-1"]')).toHaveText('🤖 Agent')
  await expect(ctx.page.locator('[data-testid="agent-stop-pane-1"]')).toBeVisible()

  const slow = call(client, 'send_request_as', { sessions: ['Bob'], method: 'POST', url: `${server.base}/slow` })
  await expect(ctx.page.locator('[data-testid="agent-indicator-pane-2"]')).toBeVisible()
  await expect(ctx.page.locator('[data-testid="agent-stop-pane-2"]')).toBeVisible()
  await capture(ctx.app, 'agent-bridge-indicator')
  expect((await slow).json.columns[0].status).toBe(200)

  await openSettings(ctx, 'activity')
  await ctx.page.waitForSelector('[data-testid="agent-activity-row"]')
  await ctx.page.waitForTimeout(300) // dialog open animation and autofocus settle first
  await expect(ctx.page.locator('[data-testid="agent-activity-row"]').first()).toBeVisible()
  await capture(ctx.app, 'agent-bridge-settings')
  await ctx.page.click('[data-testid="settings-subtab-overview"]')
  await expect(ctx.page.locator('[data-testid="agent-status"]')).toContainText('Listening on')
  await capture(ctx.app, 'agent-bridge-settings-top')
  await closeSettings(ctx)
  // Closing Settings returns focus to the gear button, so no session button gets a focus ring
  expect(await ctx.page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('open-settings')
  expect((await waiting).text).toContain('ERROR timeout')
})

test('F12: activity rows have outcomes and no secrets', async () => {
  const entries = await ctx.page.evaluate(() => window.api.agent.getActivity())
  expect(entries.length).toBeGreaterThan(10)
  expect(entries.some((e) => e.outcome === 'ok')).toBe(true)
  expect(entries.some((e) => e.outcome === 'error')).toBe(true)
  await openSettings(ctx, 'activity')
  const rows = await ctx.page.locator('[data-testid="agent-activity-row"]').allTextContents()
  // Argument rows are always in the DOM (hidden until expanded), so their text is checked too
  const args = await ctx.page.locator('[data-testid="agent-activity-args"]').allTextContents()
  expect(args.length).toBe(rows.length)
  rows.push(...args)
  await closeSettings(ctx)
  expect(rows.length).toBeGreaterThan(20)
  expect(entries.some((e) => e.client === 'e2e-http 1.0.0')).toBe(true)
  const token = await bridgeToken(ctx)
  const all = JSON.stringify(entries) + rows.join('\n')
  for (const s of [...SECRETS, token]) expect(all).not.toContain(s)
})

// ---------------------------------------------------------------- F14: assert and the test report

let lastTotals = { passed: 0, failed: 0 }
/** assert on Alice (no screenshot unless asked): always a result, never an error */
async function check(args: Record<string, unknown>): Promise<CallResult> {
  const r = await call(client, 'assert', { session: 'Alice', screenshot: false, ...args })
  expect(r.isError, r.text).toBe(false)
  expect(r.json, r.text).not.toBeNull()
  lastTotals = r.json.totals
  return r
}

test('F14: assert passes, fails as a result, waits for late text, checks elements, URL and title', async () => {
  const nav = await call(client, 'navigate', { session: 'Alice', url: `${server.base}/checks` })
  expect(nav.isError, nav.text).toBe(false)
  // "Later" appears 1 s after load; the default timeout (3 s) waits for it
  const later = await check({ name: 'late text', text_visible: 'Later' })
  expect(later.json).toMatchObject({ result: 'pass', name: 'late text', expected: 'text "Later" visible' })

  // Image by default
  const welcome = await call(client, 'assert', { session: 'Alice', name: 'welcome', text_visible: 'Welcome' })
  expect(welcome.isError, welcome.text).toBe(false)
  expect(welcome.json.result).toBe('pass')
  expect(welcome.images).toHaveLength(1)
  expect(welcome.images[0].mimeType).toBe('image/png')
  expect(pngWidth(welcome.images[0].data)).toBeLessThanOrEqual(1280)
  expect(welcome.json.screenshot).toBeUndefined()
  expect(welcome.text).toContain('<untrusted_page_content>')
  lastTotals = welcome.json.totals

  // A FAIL is a result (isError false), not an error
  const nope = await check({ name: 'missing text', text_visible: 'Nope', timeout_ms: 500 })
  expect(nope.images).toHaveLength(0)
  expect(nope.json).toMatchObject({ result: 'fail', actual: 'text not found', expected: 'text "Nope" visible' })
  expect(nope.json.elapsed_ms).toBeGreaterThanOrEqual(400)
  expect((await check({ name: 'hidden text', text_hidden: 'Nope' })).json.result).toBe('pass')
  expect((await check({ name: 'shown text', text_hidden: 'Welcome', timeout_ms: 300 })).json).toMatchObject({
    result: 'fail',
    actual: 'text is on the page'
  })

  // Elements by selector and by ref
  expect((await check({ name: 'pay disabled', element: { selector: '[data-testid="pay"]', state: 'disabled' } })).json.result).toBe(
    'pass'
  )
  const enabled = await check({ name: 'pay enabled', element: { selector: '[data-testid="pay"]', state: 'enabled' }, timeout_ms: 300 })
  expect(enabled.json).toMatchObject({ result: 'fail', actual: 'visible, disabled' })
  const remember = refOf(await snapshot(), 'Remember me')
  const checked = await check({ name: 'remember me', element: { ref: remember, state: 'checked' } })
  expect(checked.json).toMatchObject({ result: 'pass', expected: `element ${remember} checked`, actual: 'visible, enabled, checked' })
  const email = await check({ name: 'email value', element: { selector: '#email', state: 'visible', value_equals: 'alice@example.com' } })
  expect(email.json).toMatchObject({ result: 'pass', actual: 'visible, enabled, value "alice@example.com"' })
  expect(email.json.expected).toBe('element selector "#email" visible with value "alice@example.com"')
  const wrong = await check({ name: 'email wrong', element: { selector: '#email', state: 'enabled', value_equals: 'bob@x' }, timeout_ms: 300 })
  expect(wrong.json.result).toBe('fail')
  // Finding 8: an element without a value FAILs instead of comparing its text
  const div = await check({ name: 'div value', element: { selector: '#plain', state: 'visible', value_equals: 'Plain div' } })
  expect(div.json).toMatchObject({ result: 'fail', actual: 'element has no value' })
  expect(div.json.elapsed_ms).toBeLessThan(1000)

  // URL and title
  expect((await check({ name: 'url', url_contains: '/checks' })).json).toMatchObject({ result: 'pass', actual: `${server.base}/checks` })
  expect((await check({ name: 'title', title_contains: 'Checks page' })).json.result).toBe('pass')
  expect((await check({ name: 'title wrong', title_contains: 'Nope', timeout_ms: 300 })).json).toMatchObject({
    result: 'fail',
    actual: 'Checks page'
  })

  // Bad arguments are errors, not results
  for (const bad of [
    { name: 'two', text_visible: 'a', url_contains: 'b' },
    { name: 'none' },
    { name: 'both', element: { ref: 'e1', selector: '#x', state: 'visible' } },
    { name: 'hidden value', element: { selector: '#email', state: 'hidden', value_equals: 'x' } }
  ]) {
    const r = await call(client, 'assert', { session: 'Alice', ...bad })
    expect(r.isError, JSON.stringify(bad)).toBe(true)
    expect(r.text).toContain('ERROR invalid_arguments')
  }
  // 14 checks above (the argument errors add no rows)
  expect(lastTotals).toEqual({ passed: 8, failed: 6 })
})

test('F14: element states follow Playwright (opacity, visibility, size, fieldset, aria-disabled, roles)', async () => {
  const nav = await call(client, 'navigate', { session: 'Alice', url: `${server.base}/states` })
  expect(nav.isError, nav.text).toBe(false)
  const pass: Array<[string, string]> = [
    ['#faded', 'visible'],
    ['#invisible', 'hidden'],
    ['#zero', 'hidden'],
    ['#missing', 'hidden'],
    ['#in-fieldset', 'disabled'],
    ['#in-legend', 'enabled'],
    ['#aria-child', 'disabled'],
    ['#role-checkbox', 'checked']
  ]
  for (const [selector, state] of pass) {
    const r = await check({ name: `${selector} ${state}`, element: { selector, state }, timeout_ms: 500 })
    expect(r.json.result, `${selector} ${state}: ${r.json.actual}`).toBe('pass')
  }
  const plain = await check({ name: 'plain checked', element: { selector: '#plain', state: 'checked' } })
  expect(plain.json).toMatchObject({ result: 'fail', actual: 'element is not a checkbox or radio' })
  const missing = await check({ name: 'missing visible', element: { selector: '#missing', state: 'visible' }, timeout_ms: 300 })
  expect(missing.json).toMatchObject({ result: 'fail', actual: 'no element matches' })
})

test('F14: locators in the exported spec follow Playwright (role names, counts, no contenteditable role)', async () => {
  // Alice is still on /states. Each click is exported alone (last_steps: 1); its line shows the chosen locator.
  const clickLine = async (target: { ref: string } | { selector: string }): Promise<string> => {
    const c = await call(client, 'click', { session: 'Alice', ...target })
    expect(c.isError, c.text).toBe(false)
    const r = await call(client, 'export_playwright_test', { sessions: ['Alice'], last_steps: 1 })
    expect(r.isError, r.text).toBe(false)
    const line = unwrapUntrusted(r.text)
      .split('\n')
      .find((l) => l.includes('.click('))
    expect(line, r.text).toBeDefined()
    return line!
  }
  const snap = await snapshot()
  // Finding 1: Playwright names the link by its content ("Home"), not by its title like the snapshot
  expect(await clickLine({ ref: refOf(snap, 'Go to dashboard') })).toContain('getByRole("link", { name: "Home", exact: true })')
  // Finding 1: a contenteditable div has no role in Playwright; an image-only button's name is the alt text
  const editable = await clickLine({ ref: refOf(snap, 'Editable area') })
  expect(editable).not.toContain('getByRole')
  expect(editable).toContain('getByText("Editable area", { exact: true })')
  expect(await clickLine({ selector: '#img-button' })).not.toContain('getByRole')
  // A label via aria-labelledby that duplicates a <label> text: label count 2, so no getByLabel
  const byLabel = await clickLine({ ref: refOf(snap, 'Email address') })
  expect(byLabel).not.toContain('getByLabel')
  expect(byLabel).not.toContain('getByRole')
  expect(byLabel).toContain('locator("#by-label")')
  // input[list] is a combobox in Playwright: no role candidate, its aria-label is unique
  const list = await clickLine({ ref: refOf(snap, 'Fruit') })
  expect(list).not.toContain('getByRole')
  expect(list).toContain('getByLabel("Fruit", { exact: true })')
  // Nested <div><span>: only the innermost element counts, so the text is unique
  expect(await clickLine({ selector: '#nested' })).toContain('getByText("Nested text", { exact: true })')
  // input[type=submit][value=Store] next to <button>Store</button>: text count 2
  const store = await clickLine({ selector: '#button-save' })
  expect(store).not.toContain('getByText')
  expect(store).toContain('locator("#button-save")')
})

test('F14: Settings shows the report totals, exports CSV with screenshots, and Activity Clear empties it', async () => {
  // One more with a screenshot, so the export has at least two image files
  const shot = await call(client, 'assert', { session: 'Alice', name: 'states title', title_contains: 'States' })
  expect(shot.images).toHaveLength(1)
  lastTotals = shot.json.totals
  const total = lastTotals.passed + lastTotals.failed

  await openSettings(ctx, 'activity')
  await expect(ctx.page.locator('[data-testid="report-totals"]')).toHaveText(`${lastTotals.passed} passed, ${lastTotals.failed} failed`)
  await expect(ctx.page.locator('[data-testid="report-row"]')).toHaveCount(total)
  await expect(ctx.page.locator('[data-testid="report-session"]')).toHaveText([`Alice: ${lastTotals.passed} passed, ${lastTotals.failed} failed`])
  await expect(ctx.page.locator('[data-testid="report-row"]').first()).toContainText('states title')

  await ctx.page.click('[data-testid="report-export"]')
  const csvName = await waitFor(async () => (await readdir(saveDir)).find((n) => n.endsWith('.csv')), 10_000, 'CSV saved')
  expect(csvName).toMatch(/^sessionforge-report-\d{8}-\d{4}\.csv$/)
  const csv = await readFile(join(saveDir, csvName), 'utf8')
  expect(csv.charCodeAt(0)).toBe(0xfeff)
  const [header, ...rows] = parseCsv(csv)
  expect(header).toEqual(['time', 'case', 'session', 'check', 'expected', 'actual', 'result', 'url', 'screenshot'])
  expect(rows).toHaveLength(total)
  // Oldest first
  expect(rows[0][1]).toBe('late text')
  expect(rows[rows.length - 1][1]).toBe('states title')
  expect(rows.filter((r) => r[6] === 'pass')).toHaveLength(lastTotals.passed)
  const shots = rows.map((r) => r[8]).filter(Boolean)
  expect(shots.length).toBeGreaterThanOrEqual(2)
  for (const rel of shots) {
    expect(rel).toMatch(new RegExp(`^${csvName.replace(/\.csv$/, '')}-screenshots/\\d{3}-alice-(pass|fail)\\.png$`))
    expect(existsSync(join(saveDir, rel)), rel).toBe(true)
  }
  const dialog = await wm(ctx.app, (sf) => sf.exportService.lastDialogForTest())
  expect(dialog).toMatchObject({ kind: 'report', defaultName: csvName })
  expect(dialog?.confirm).toBeUndefined()

  await ctx.page.click('[data-testid="activity-clear"]')
  await expect(ctx.page.locator('[data-testid="report-empty"]')).toHaveText('No checks yet. Agents add rows with the assert tool.')
  await expect(ctx.page.locator('[data-testid="report-export"]')).toBeDisabled()
  await closeSettings(ctx)
  const after = await ctx.page.evaluate(() => window.api.agent.report.list())
  expect(after).toEqual({ summary: { passed: 0, failed: 0, sessions: [] }, rows: [] })
  expect(await ctx.page.evaluate(() => window.api.agent.report.exportCsv())).toEqual({ saved: false, reason: 'empty' })
  // The next check starts the totals again
  expect((await check({ name: 'fresh', title_contains: 'States' })).json.totals).toEqual({ passed: 1, failed: 0 })
  await call(client, 'navigate', { session: 'Alice', url: `${server.base}/app` })
})

test('F13: rotation gives 401 to an existing client and the new token works', async () => {
  const token = await bridgeToken(ctx)
  expect((await call(client, 'list_sessions')).isError).toBe(false)
  await ctx.page.evaluate(() => window.api.agent.rotateToken())
  await expect(call(client, 'list_sessions')).rejects.toThrow(/401|Unauthorized|token/i)
  const fresh = await bridgeToken(ctx)
  expect(fresh).not.toBe(token)
  expect(fresh).toMatch(/^sfa_[A-Za-z0-9_-]{43}$/)
  client = await httpClient(ctx, fresh)
  expect((await call(client, 'list_sessions')).isError).toBe(false)
  await expect(httpClient(ctx, token)).rejects.toThrow()
})

test('F13: the token survives a relaunch (needs the OS keyring)', async () => {
  const available = await wm(ctx.app, (_sf, _a, { safeStorage }) => safeStorage.isEncryptionAvailable())
  // Playwright launches Electron with XDG_CURRENT_DESKTOP=Unity, and Chromium then uses the basic_text
  // store; a normal desktop launch on this machine uses gnome_libsecret (see verification.md)
  if (!available) console.log('[F13] skipped: safeStorage (OS keyring) is not available in this launch')
  test.skip(!available, 'safeStorage (OS keyring) is not available in this launch')
  const token = await bridgeToken(ctx)
  await client.close().catch(() => undefined)
  ctx = await relaunch(ctx, { env: { SESSIONFORGE_TEST_SAVE_DIR: saveDir } })
  await waitFor(() => ctx.page.evaluate(() => window.api.agent.getStatus().then((s) => s.state === 'listening')))
  client = await httpClient(ctx, token)
  expect((await call(client, 'list_sessions')).isError).toBe(false)
})
