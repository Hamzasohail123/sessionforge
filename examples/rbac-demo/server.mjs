// SessionForge RBAC demo app. Dependency-free (node:http only).
// Seeded bug: Customers get 200 on /api/admin/billing unless FIXED=1.
// Run: node examples/rbac-demo/server.mjs   (FIXED=1 PORT=4100 optional)
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const ROLES = ['admin', 'customer', 'guest']

function roleOf(req) {
  const cookie = req.headers.cookie ?? ''
  const match = /(?:^|;\s*)demo_role=([^;]*)/.exec(cookie)
  const role = match ? decodeURIComponent(match[1]) : 'guest'
  return ROLES.includes(role) ? role : 'guest'
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

function page(title, role, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)} · RBAC demo</title></head>
<body>
<nav><a href="/">Home</a> · <a href="/admin/billing">Billing</a> · <a href="/logout">Log out</a>
 · signed in as <strong data-testid="current-role">${escapeHtml(role)}</strong></nav>
<main>${body}</main>
</body></html>`
}

function send(res, status, type, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers })
  res.end(body)
}

function redirect(res, location, cookie) {
  const headers = { Location: location }
  if (cookie) headers['Set-Cookie'] = cookie
  res.writeHead(302, headers)
  res.end()
}

/** Customers may access admin billing only while the seeded bug is present. */
function canSeeBilling(role, fixed) {
  if (role === 'admin') return true
  if (role === 'customer') return !fixed
  return false
}

export function createDemoServer({ fixed = process.env.FIXED === '1' } = {}) {
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const role = roleOf(req)

    switch (url.pathname) {
      case '/': {
        const body = `<h1>RBAC demo</h1>
<p>Mode: <span data-testid="mode">${fixed ? 'fixed' : 'bugged'}</span></p>
<ul>
  <li><a href="/login?as=admin">Log in as Admin</a></li>
  <li><a href="/login?as=customer">Log in as Customer</a></li>
  <li><a href="/login?as=guest">Log in as Guest</a></li>
  <li><a href="/admin/billing">Admin billing page</a></li>
  <li><a href="/api/admin/billing">Admin billing API</a></li>
</ul>`
        return send(res, 200, 'text/html; charset=utf-8', page('Home', role, body))
      }
      case '/login': {
        const as = url.searchParams.get('as') ?? 'guest'
        const next = ROLES.includes(as) ? as : 'guest'
        return redirect(res, '/', `demo_role=${next}; Path=/; HttpOnly; SameSite=Lax`)
      }
      case '/logout':
        return redirect(res, '/', 'demo_role=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0')
      case '/admin/billing': {
        if (role === 'guest') {
          const body = '<h1>Sign in required</h1><p><a href="/">Log in</a> to continue.</p>'
          return send(res, 401, 'text/html; charset=utf-8', page('Sign in', role, body))
        }
        if (!canSeeBilling(role, fixed)) {
          const body = '<h1 data-testid="forbidden">Forbidden</h1><p>Only admins can view billing.</p>'
          return send(res, 403, 'text/html; charset=utf-8', page('Forbidden', role, body))
        }
        const body = `<h1>Billing</h1>
<table data-testid="invoices">
  <tr><th>Invoice</th><th>Customer</th><th>Amount</th></tr>
  <tr data-testid="invoice-row"><td>INV-1001</td><td>Acme Ltd</td><td>$1,200.00</td></tr>
  <tr data-testid="invoice-row"><td>INV-1002</td><td>Globex</td><td>$480.00</td></tr>
</table>
<form data-testid="refund-form" onsubmit="event.preventDefault(); document.getElementById('refund-status').textContent = 'Refund queued';">
  <label for="invoice">Invoice ID</label>
  <input id="invoice" name="invoice" data-testid="refund-invoice" value="INV-1001">
  <label for="amount">Amount</label>
  <input id="amount" name="amount" type="number" data-testid="refund-amount" value="100">
  <button type="submit" data-testid="refund-button">Refund</button>
</form>
<p id="refund-status" data-testid="refund-status" role="status"></p>`
        return send(res, 200, 'text/html; charset=utf-8', page('Billing', role, body))
      }
      case '/api/admin/billing': {
        if (role === 'guest') {
          return send(res, 401, 'application/json', JSON.stringify({ error: 'unauthenticated' }))
        }
        if (!canSeeBilling(role, fixed)) {
          return send(res, 403, 'application/json', JSON.stringify({ error: 'forbidden' }))
        }
        return send(
          res,
          200,
          'application/json',
          JSON.stringify({
            invoices: [
              { id: 'INV-1001', customer: 'Acme Ltd', amount: 1200 },
              { id: 'INV-1002', customer: 'Globex', amount: 480 }
            ]
          })
        )
      }
      default:
        return send(res, 404, 'text/plain; charset=utf-8', 'Not found')
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4100)
  const server = createDemoServer()
  server.listen(port, '127.0.0.1', () => {
    const mode = process.env.FIXED === '1' ? 'fixed' : 'bugged'
    console.log(`RBAC demo (${mode}) on http://127.0.0.1:${port}`)
  })
}
