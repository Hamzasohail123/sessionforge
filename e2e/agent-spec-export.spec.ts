// Feature B launch proof (launch design §4.6): the agent works in two sessions, export_playwright_test
// turns the run into a .spec.ts, and real Playwright runs it with the exported logins and passes.
// Also finding 3 (bounded locator walk on a huge page) and finding 9 (UI export with no steps).
import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { chromium } from 'playwright-core'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { launchApp, projectRoot, teardown, waitFor, wm, type AppCtx } from './fixtures/app'
import { startAgentTestServer, type AgentTestServer } from './fixtures/agent-test-server'
import {
  call,
  closeSettings,
  enableBridgeViaUi,
  httpClient,
  makeSession,
  openSettings,
  setGrant,
  unwrapUntrusted,
  type CallResult
} from './fixtures/mcp'
import type { Session } from '../src/main/types'

test.describe.configure({ mode: 'serial' })

let ctx: AppCtx
let server: AgentTestServer
let client: Client
let saveDir: string
let alice: { session: Session; tabId: string }
let bob: { session: Session; tabId: string }
let mcpSpec = ''

const refOf = (snap: string, label: string, nth = 0): string => {
  const re = new RegExp(`"${label}[^"]*" \\[ref=(e\\d+)\\]`, 'g')
  const all = [...snap.matchAll(re)].map((m) => m[1])
  if (!all[nth]) throw new Error(`No ref #${nth} for "${label}" in:\n${snap}`)
  return all[nth]
}

async function ok(name: string, args: Record<string, unknown>): Promise<CallResult> {
  const r = await call(client, name, args)
  expect(r.isError, `${name}: ${r.text}`).toBe(false)
  return r
}

async function pass(session: string, args: Record<string, unknown>): Promise<void> {
  const r = await ok('assert', { session, screenshot: false, ...args })
  expect(r.json?.result, r.text).toBe('pass')
}

function run(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number) {
  return new Promise<{ code: number | null; out: string }>((resolve) => {
    const p = spawn(cmd, args, { cwd, env })
    let out = ''
    p.stdout.on('data', (d: Buffer) => (out += d.toString()))
    p.stderr.on('data', (d: Buffer) => (out += d.toString()))
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs)
    p.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, out })
    })
  })
}

/** The outer test worker's settings must not leak into the inner Playwright run (design §4.6 step 7). */
function scrubbedEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const k of Object.keys(env)) {
    if (/^(SESSIONFORGE_|PW_|PLAYWRIGHT_|TEST_)/.test(k) && k !== 'PLAYWRIGHT_BROWSERS_PATH') delete env[k]
  }
  delete env.FORCE_COLOR
  delete env.BASE_URL
  return { ...env, ...extra }
}

test.beforeAll(async () => {
  server = await startAgentTestServer()
  saveDir = await mkdtemp(join(tmpdir(), 'sessionforge-save-'))
  ctx = await launchApp({ env: { SESSIONFORGE_TEST_SAVE_DIR: saveDir } })
  alice = await makeSession(ctx, server.base, 'Alice', 'alice', 'admin', 'local', '#ef4444')
  bob = await makeSession(ctx, server.base, 'Bob', 'bob', 'customer', 'local', '#3b82f6')
  await ctx.page.reload()
  await ctx.page.waitForSelector(`[data-testid="session-${bob.session.id}"]`)
  await enableBridgeViaUi(ctx)
  client = await httpClient(ctx)
  await setGrant(ctx, alice.session.id, 'control')
  await setGrant(ctx, bob.session.id, 'control')
})

test.afterAll(async () => {
  await client?.close().catch(() => undefined)
  await teardown(ctx)
  await server?.close()
  if (saveDir) await rm(saveDir, { recursive: true, force: true })
})

test('finding 9: before any step the UI export is disabled and the IPC returns empty without a dialog', async () => {
  const before = await wm(ctx.app, (sf) => sf.exportService.lastDialogForTest())
  await openSettings(ctx, 'activity')
  await expect(ctx.page.locator('[data-testid="spec-empty"]')).toHaveText('No recorded steps yet.')
  await expect(ctx.page.locator('[data-testid="export-spec"]')).toBeDisabled()
  await closeSettings(ctx)
  const o = await ctx.page.evaluate((id) => window.api.agent.recorder.exportSpec({ sessionIds: [id] }), alice.session.id)
  expect(o).toEqual({ saved: false, reason: 'empty' })
  expect(await wm(ctx.app, (sf) => sf.exportService.lastDialogForTest())).toEqual(before)
  const none = await call(client, 'export_playwright_test', {})
  expect(none.isError).toBe(true)
  expect(none.text).toContain('ERROR not_found')
})

test('round trip: the exported spec type-checks and passes in real Playwright with the exported logins', async () => {
  test.setTimeout(420_000)
  // Step 3: the agent's run
  await ok('open', { session: 'Alice', url: `${server.base}/team` })
  let snap = (await ok('snapshot', { session: 'Alice' })).text
  await ok('type', { session: 'Alice', ref: refOf(snap, 'Note'), text: 'hello' })
  await ok('click', { session: 'Alice', ref: refOf(snap, 'Save') })
  await pass('Alice', { name: 'saved', text_visible: 'Saved: hello' })
  snap = (await ok('snapshot', { session: 'Alice' })).text
  // Two "Delete" buttons with no ids: the css + TODO fallback in the real round trip
  await ok('click', { session: 'Alice', ref: refOf(snap, 'Delete', 0) })
  await pass('Alice', { name: 'deleted', text_visible: 'Deleted' })
  await ok('type', { session: 'Alice', ref: refOf(snap, 'PIN'), text: '1234' })
  // Bob's already-open /app tab, without an open first: the spec must goto it
  await pass('Bob', { name: 'bob app', text_visible: 'Agent test app', tab: bob.tabId })
  await ok('open', { session: 'Bob', url: `${server.base}/team` })
  snap = (await ok('snapshot', { session: 'Bob' })).text
  await pass('Bob', { name: 'no admin panel', text_hidden: 'Admin panel' })
  await pass('Bob', { name: 'save visible', element: { ref: refOf(snap, 'Save'), state: 'visible' } })

  // Step 4: logins and the spec
  const files: Record<string, string> = {}
  for (const s of ['Alice', 'Bob']) {
    const r = await ok('export_storage_state', { session: s })
    expect(r.text).toContain(saveDir)
  }
  for (const n of await readdir(saveDir)) files[n] = join(saveDir, n)
  expect(Object.keys(files).sort()).toEqual(['alice.json', 'bob.json'])

  const r = await ok('export_playwright_test', {})
  expect(r.text).not.toContain('1234')
  expect(r.text).toContain(
    'Save the code between <untrusted_page_content> and </untrusted_page_content> (not the tags) as tests/sessionforge-agent-run.spec.ts.'
  )
  expect(r.text).toContain('Before running: export logins to playwright/.auth/alice.json, playwright/.auth/bob.json.')
  expect(r.text).toContain('Set env vars: SF_ALICE_PASSWORD.')
  expect(r.text).toContain('To run against another host, set BASE_URL; export the logins from sessions on that host.')
  const code = unwrapUntrusted(r.text)
  mcpSpec = code
  expect(code).toContain('//   SF_ALICE_PASSWORD: password typed in session Alice')
  expect(code).toContain('process.env["SF_ALICE_PASSWORD"]!')
  expect(code).toMatch(/\/\/ TODO: fragile locator[^\n]*\n\s+await alicePage\.locator\("body > button:nth-of-type\(2\)"\)(\.first\(\))?\.click\(\)/)
  expect(code).toContain(
    '  const bobPage = await bob.newPage()\n  // SessionForge: the agent started in an already-open tab\n  await bobPage.goto("/app")'
  )
  // The origin is declared once; every goto is a relative path against baseURL
  expect(code).toContain(`const RECORDED_BASE_URL = ${JSON.stringify(server.base)}`)
  expect(code).toContain('async ({ browser, baseURL }) => {')
  expect(code).toContain('browser.newContext({ baseURL, storageState: "playwright/.auth/alice.json" })')
  const gotos = code.split('\n').filter((l) => l.includes('.goto('))
  expect(gotos.length).toBeGreaterThan(1)
  for (const l of gotos) expect(l).toMatch(/\.goto\("\/|\.goto\(process\.env\["SF_URL_\d+"\]!\)/)
  expect(code.split('\n').filter((l) => !l.startsWith('//') && l.includes(server.base))).toEqual([
    `const RECORDED_BASE_URL = ${JSON.stringify(server.base)}`
  ])
  expect(code).toContain('getByTestId("note").fill("hello")')
  expect(code).toContain('getByRole("button", { name: "Save", exact: true }).click()')

  // Step 5: a project folder inside the repo, so @playwright/test resolves from node_modules
  const rt = join(projectRoot, 'test-results', `roundtrip-${randomBytes(4).toString('hex')}`)
  mkdirSync(join(rt, 'tests'), { recursive: true })
  await writeFile(join(rt, 'tests', 'sessionforge-agent-run.spec.ts'), code)
  // The spec's login file names come from the generator, not from hard-coded slugs
  const names = ['playwright/.auth/alice.json', 'playwright/.auth/bob.json']
  for (const f of names) {
    expect(code).toContain(JSON.stringify(f))
    mkdirSync(join(rt, dirname(f)), { recursive: true })
    await copyFile(files[basename(f)], join(rt, f))
  }
  // An explicit outputDir: with the default, the inner run cleaned the folder that holds this spec
  const config = (use: string) =>
    "import { defineConfig } from '@playwright/test'\n" +
    `export default defineConfig({ testDir: '.', outputDir: './pw-output', use: { browserName: 'chromium', headless: true${use} }, workers: 1 })\n`
  await writeFile(join(rt, 'playwright.config.ts'), config(''))
  await writeFile(
    join(rt, 'tsconfig.json'),
    JSON.stringify(
      {
        compilerOptions: {
          target: 'es2022',
          module: 'esnext',
          moduleResolution: 'bundler',
          strict: true,
          noEmit: true,
          types: [],
          skipLibCheck: true
        },
        include: ['**/*.ts']
      },
      null,
      2
    )
  )
  const env = scrubbedEnv({ SF_ALICE_PASSWORD: '1234' })

  // Step 6: tsc
  const tsc = await run(process.execPath, [join(projectRoot, 'node_modules/typescript/bin/tsc'), '-p', rt], rt, env, 60_000)
  expect(tsc.code, tsc.out).toBe(0)

  // Step 7: real Playwright
  test.skip(!existsSync(chromium.executablePath()), 'run npx playwright install chromium')
  const playwright = async (configFile: string, runEnv: NodeJS.ProcessEnv) => {
    const pw = await run(
      process.execPath,
      [join(projectRoot, 'node_modules/@playwright/test/cli.js'), 'test', '--config', join(rt, configFile), '--reporter=list'],
      rt,
      runEnv,
      120_000
    )
    expect(pw.out, pw.out).toMatch(/(\d+) passed/)
    expect(pw.out, pw.out).not.toContain('failed')
    expect(pw.code, pw.out).toBe(0)
  }
  // Requests from the inner Playwright run (the app's own requests are not headless Chrome)
  const specHits = (s: AgentTestServer, from: number) =>
    s.hits.slice(from).filter((h) => String(h.headers['user-agent'] ?? '').includes('HeadlessChrome'))
  const teamUsers = (hits: ReturnType<typeof specHits>) => [...new Set(hits.filter((h) => h.path === '/team').map((h) => h.user))].sort()

  let from = server.hits.length
  await playwright('playwright.config.ts', env)
  expect(teamUsers(specHits(server, from))).toEqual(['alice', 'bob'])

  // The same spec against a second server on another port (same host, so the exported cookies apply)
  const server2 = await startAgentTestServer()
  try {
    expect(server2.base).not.toBe(server.base)
    // (a) BASE_URL wins over the recorded origin
    from = server.hits.length
    let from2 = server2.hits.length
    await playwright('playwright.config.ts', { ...env, BASE_URL: server2.base })
    expect(teamUsers(specHits(server2, from2))).toEqual(['alice', 'bob'])
    expect(specHits(server, from)).toEqual([])
    // (b) no BASE_URL: use.baseURL from the config wins over the recorded origin
    await writeFile(join(rt, 'playwright.base.config.ts'), config(`, baseURL: ${JSON.stringify(server2.base)}`))
    from = server.hits.length
    from2 = server2.hits.length
    await playwright('playwright.base.config.ts', env)
    expect(teamUsers(specHits(server2, from2))).toEqual(['alice', 'bob'])
    expect(specHits(server, from)).toEqual([])
  } finally {
    await server2.close()
  }
  await rm(rt, { recursive: true, force: true })
})

test('UI export: the Playwright test card saves the same spec as the MCP tool', async () => {
  expect(mcpSpec).not.toBe('')
  await openSettings(ctx, 'activity')
  await expect(ctx.page.locator(`[data-testid="spec-session-${alice.session.id}"]`)).toBeChecked()
  await expect(ctx.page.locator(`[data-testid="spec-session-${bob.session.id}"]`)).toBeChecked()
  await ctx.page.click('[data-testid="export-spec"]')
  const name = await waitFor(async () => (await readdir(saveDir)).find((n) => n.endsWith('.spec.ts')), 10_000, 'spec saved')
  expect(name).toMatch(/^sessionforge-\d{8}-\d{4}\.spec\.ts$/)
  expect(await readFile(join(saveDir, name), 'utf8')).toBe(mcpSpec)
  const dialog = await wm(ctx.app, (sf) => sf.exportService.lastDialogForTest())
  expect(dialog).toMatchObject({ kind: 'spec', defaultName: name })
  expect(dialog?.confirm).toBeUndefined()
  await closeSettings(ctx)
})

test('finding 3: a click on a page with 20 000+ elements stays fast and still exports a locator', async () => {
  await ok('open', { session: 'Alice', url: `${server.base}/big` })
  // The first layout of 20 000 buttons takes seconds in Chromium (a snapshot can time out on it); pay it
  // here, so the timed click measures the click and its bounded locator walk
  await ok('wait_for', { session: 'Alice', selector: '#target', timeout_ms: 20_000 })
  const t0 = Date.now()
  await ok('click', { session: 'Alice', selector: '#target' })
  expect(Date.now() - t0).toBeLessThan(2000)
  const r = await ok('export_playwright_test', { sessions: ['Alice'], last_steps: 1 })
  expect(unwrapUntrusted(r.text)).toContain('locator("#target")')
})

test('parallel calls: a slow assert in one session keeps its place before a later click in another', async () => {
  await ok('open', { session: 'Alice', url: `${server.base}/team` })
  const snap = (await ok('snapshot', { session: 'Alice' })).text
  // "Later" appears 1 s after this load, so Bob's assert below waits about a second
  await ok('open', { session: 'Bob', url: `${server.base}/checks` })
  let bobDone = false
  const bobAssert = call(client, 'assert', { session: 'Bob', name: 'late text', screenshot: false, text_visible: 'Later' }).then((r) => {
    bobDone = true
    return r
  })
  await new Promise((r) => setTimeout(r, 150))
  await ok('click', { session: 'Alice', ref: refOf(snap, 'Save') })
  // The click started after the assert and finished first: the case that used to export out of order
  expect(bobDone).toBe(false)
  const b = await bobAssert
  expect(b.json?.result, b.text).toBe('pass')
  const r = await ok('export_playwright_test', { last_steps: 2 })
  const lines = unwrapUntrusted(r.text).replace(/\r\n/g, '\n').split('\n')
  const bobLine = lines.findIndex((l) => l.includes('bobPage') && l.includes('toContainText("Later"'))
  const aliceLine = lines.findIndex((l) => l.includes('alicePage') && l.includes('.click()'))
  expect(bobLine, lines.join('\n')).toBeGreaterThan(-1)
  expect(aliceLine, lines.join('\n')).toBeGreaterThan(-1)
  expect(bobLine).toBeLessThan(aliceLine)
})
