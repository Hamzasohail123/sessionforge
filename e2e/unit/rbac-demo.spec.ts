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

/** Runs `fn` against a demo server on a free port. */
async function withServer<T>(fixed: boolean, fn: (base: string) => Promise<T>): Promise<T> {
  const { createDemoServer } = await loadDemo()
  const server = createDemoServer({ fixed })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    return await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

const get = (base: string, path: string, role?: string) =>
  fetch(`${base}${path}`, { headers: role ? { cookie: `demo_role=${role}` } : {}, redirect: 'manual' })

test('bugged: billing page lists invoices for admin and customer, without "Forbidden"', async () => {
  await withServer(false, async (base) => {
    for (const role of ['admin', 'customer']) {
      const res = await get(base, '/admin/billing', role)
      expect(res.status, role).toBe(200)
      const html = await res.text()
      for (const s of ['INV-1001', 'data-testid="invoices"', 'data-testid="invoice-row"', 'data-testid="refund-form"', 'data-testid="refund-button"', 'signed in as']) {
        expect(html, `${role}: ${s}`).toContain(s)
      }
      // The exported spec asserts the Customer sees "Forbidden"; it must fail on the bugged page
      expect(html, role).not.toContain('Forbidden')
      expect(html).toContain('<title>Billing · ')
    }
    expect((await get(base, '/admin/billing', 'guest')).status).toBe(401)
    expect((await get(base, '/admin/billing')).status).toBe(401)
  })
})

test('fixed: customer gets the 403 page', async () => {
  await withServer(true, async (base) => {
    const res = await get(base, '/admin/billing', 'customer')
    expect(res.status).toBe(403)
    const html = await res.text()
    expect(html).toContain('data-testid="forbidden"')
    expect(html).toContain('Forbidden')
    expect(html).toContain('<title>Forbidden · ')
    expect(html).not.toContain('INV-1001')
    expect((await get(base, '/admin/billing', 'admin')).status).toBe(200)
  })
})

test('login, home pages and 404', async () => {
  await withServer(false, async (base) => {
    const login = await get(base, '/login?as=customer')
    expect(login.status).toBe(302)
    expect(login.headers.get('location')).toBe('/')
    const cookie = login.headers.get('set-cookie') ?? ''
    expect(cookie).toContain('demo_role=customer')
    expect(cookie).toContain('HttpOnly')
    const customer = await (await get(base, '/', 'customer')).text()
    expect(customer).toContain('My orders')
    expect(customer).not.toContain('INV-')
    expect(await (await get(base, '/', 'admin')).text()).toContain('Dashboard')
    expect(await (await get(base, '/')).text()).toContain('data-testid="mode"')
    const api = (await (await get(base, '/api/admin/billing', 'admin')).json()) as { invoices: Array<{ id: string; customer: string; amount: number }> }
    expect(api.invoices.slice(0, 2)).toMatchObject([
      { id: 'INV-1001', customer: 'Acme Ltd', amount: 1200 },
      { id: 'INV-1002', customer: 'Globex', amount: 480 }
    ])
    expect((await get(base, '/nope')).status).toBe(404)
  })
})

test('bugged: customer can read admin billing', async () => {
  expect(await statuses(false)).toEqual([200, 200, 401])
})

test('fixed: customer is forbidden', async () => {
  expect(await statuses(true)).toEqual([200, 403, 401])
})
