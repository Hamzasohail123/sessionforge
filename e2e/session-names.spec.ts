// Unique session names: create suffixes a taken name, rename refuses one, startup renames old duplicates.
import { test, expect } from '@playwright/test'
import { launchApp, relaunch, teardown, waitFor, wm, type AppCtx } from './fixtures/app'
import type { Session } from '../src/main/types'

test.describe.configure({ mode: 'serial' })

let ctx: AppCtx

const allSessions = (): Promise<Session[]> => ctx.page.evaluate(() => window.api.session.getAll())
const byName = async (name: string) => (await allSessions()).find((s) => s.name === name)
const sessionButton = (id: string) => ctx.page.locator(`[data-testid="session-${id}"]`)
const nameInput = (id: string) => ctx.page.locator(`[data-testid="rename-session-${id}"]`)

async function createSessionInDialog(name: string) {
  await ctx.page.click('[data-testid="new-session"]')
  await ctx.page.fill('#name', name)
  await ctx.page.click('button:has-text("Create Session")')
  await ctx.page.waitForSelector('#name', { state: 'detached' })
}

async function rename(id: string, name: string) {
  await sessionButton(id).dblclick()
  await expect(nameInput(id)).toBeFocused()
  await ctx.page.keyboard.press('ControlOrMeta+A')
  await ctx.page.keyboard.type(name)
  await ctx.page.keyboard.press('Enter')
  await expect(nameInput(id)).toHaveCount(0)
}

test.beforeAll(async () => {
  ctx = await launchApp()
})

test.afterAll(async () => {
  await teardown(ctx)
})

test('creating a taken name adds " 2", " 3", ignoring case', async () => {
  await createSessionInDialog('Dup')
  await createSessionInDialog('Dup')
  await createSessionInDialog('dup')
  const dup2 = await waitFor(() => byName('Dup 2'), 10_000, 'Dup 2')
  const dup3 = await waitFor(() => byName('dup 3'), 10_000, 'dup 3')
  const dup = (await byName('Dup'))!
  expect(dup).toBeTruthy()
  await expect(sessionButton(dup.id)).toContainText('Dup')
  await expect(sessionButton(dup2.id)).toContainText('Dup 2')
  await expect(sessionButton(dup3.id)).toContainText('dup 3')
})

test('renaming to a taken name is refused; a case-only rename of the same session works', async () => {
  const dup = (await byName('Dup'))!
  const dup2 = (await byName('Dup 2'))!
  await rename(dup2.id, 'DUP')
  await expect(ctx.page.getByText('already exists').first()).toBeVisible()
  expect((await ctx.page.evaluate((i) => window.api.session.get(i), dup2.id))?.name).toBe('Dup 2')
  await expect(sessionButton(dup2.id)).toContainText('Dup 2')

  await rename(dup.id, 'DUP')
  await waitFor(async () => (await ctx.page.evaluate((i) => window.api.session.get(i), dup.id))?.name === 'DUP')
  await expect(sessionButton(dup.id)).toContainText('DUP')
})

test('startup renames duplicates left by older versions; the older keeps the name, ids stay', async () => {
  const older = (await byName('DUP'))!
  const newer = (await byName('Dup 2'))!
  expect(older.createdAt).toBeLessThan(newer.createdAt)
  // Straight to the database, bypassing the uniqueness check, as an 0.2.0 database could hold
  for (const id of [older.id, newer.id]) await wm(ctx.app, (sf, i) => sf.db.updateSession(i, { name: 'Twin' }), id)
  ctx = await relaunch(ctx)
  const after = await allSessions()
  expect(after.find((s) => s.id === older.id)?.name).toBe('Twin')
  expect(after.find((s) => s.id === newer.id)?.name).toBe('Twin 2')
})
