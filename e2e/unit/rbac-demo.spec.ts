import { test, expect } from '@playwright/test'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Load the .mjs as native ESM at runtime; a static import would be transpiled to CommonJS.
type DemoModule = typeof import('../../examples/rbac-demo/server.mjs')
const SERVER_URL = pathToFileURL(join(__dirname, '../../examples/rbac-demo/server.mjs')).href
const loadDemo = (): Promise<DemoModule> =>
  new Function('u', 'return import(u)')(SERVER_URL) as Promise<DemoModule>

async function statuses(fixed: boolean): Promise<number[]> {
  const { createDemoServer } = await loadDemo()
  const server = createDemoServer({ fixed })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const addr = server.address() as AddressInfo
    expect(addr.address).toBe('127.0.0.1')
    const out: number[] = []
    for (const role of ['admin', 'customer', 'guest']) {
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/admin/billing`, {
        headers: { cookie: `demo_role=${role}` }
      })
      out.push(res.status)
    }
    const anon = await fetch(`http://127.0.0.1:${addr.port}/api/admin/billing`)
    expect(anon.status).toBe(401)
    return out
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

test('bugged: customer can read admin billing', async () => {
  expect(await statuses(false)).toEqual([200, 200, 401])
})

test('fixed: customer is forbidden', async () => {
  expect(await statuses(true)).toEqual([200, 403, 401])
})
