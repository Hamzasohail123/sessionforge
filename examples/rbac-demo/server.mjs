// SessionForge RBAC demo app: "Northwind Billing", a small fictional billing dashboard.
// Dependency-free (node:http only), inline CSS and SVG, listens on 127.0.0.1 only.
// Seeded bug: Customers get 200 on /admin/billing and /api/admin/billing unless FIXED=1.
// Run: node examples/rbac-demo/server.mjs   (FIXED=1 PORT=4100 optional)
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const ROLES = ['admin', 'customer', 'guest']

const PEOPLE = {
  admin: { name: 'Morgan Lee', org: 'Northwind', initials: 'ML', badge: 'Admin' },
  customer: { name: 'Jamie Rivera', org: 'Globex', initials: 'JR', badge: 'Customer' },
  guest: { name: 'Guest', org: '', initials: '?', badge: 'Guest' }
}

/** Every company's invoices. Admin billing and the admin API both read this list. */
const INVOICES = [
  { id: 'INV-1001', customer: 'Acme Ltd', amount: 1200, status: 'Paid', date: 'Nov 28' },
  { id: 'INV-1002', customer: 'Globex', amount: 480, status: 'Paid', date: 'Nov 27' },
  { id: 'INV-1003', customer: 'Initech', amount: 2350, status: 'Overdue', date: 'Nov 21' },
  { id: 'INV-1004', customer: 'Umbrella Corp', amount: 960, status: 'Paid', date: 'Nov 19' },
  { id: 'INV-1005', customer: 'Hooli', amount: 3100, status: 'Draft', date: 'Nov 18' },
  { id: 'INV-1006', customer: 'Soylent', amount: 1840, status: 'Overdue', date: 'Nov 12' }
]

/** The Customer's own orders (Globex), shown on its account page. */
const ORDERS = [
  { id: 'ORD-2041', item: 'Pro plan · November', amount: 480, status: 'Paid', date: 'Nov 27' },
  { id: 'ORD-2017', item: 'Pro plan · October', amount: 480, status: 'Paid', date: 'Oct 27' },
  { id: 'ORD-1988', item: 'Extra seats (5)', amount: 120, status: 'Paid', date: 'Oct 03' }
]

function roleOf(req) {
  const cookie = req.headers.cookie ?? ''
  const match = /(?:^|;\s*)demo_role=([^;]*)/.exec(cookie)
  const role = match ? decodeURIComponent(match[1]) : 'guest'
  return ROLES.includes(role) ? role : 'guest'
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

const money = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const initialsOf = (name) => name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

const CSS = `
:root {
  --bg: #f8fafc; --card: #ffffff; --line: #e2e8f0; --text: #0f172a; --muted: #64748b;
  --side: #0f172a; --side-text: #cbd5e1; --side-active: #1e293b; --accent: #4f46e5;
  --admin: #7c3aed; --customer: #2563eb; --guest: #64748b;
  --paid-bg: #dcfce7; --paid: #166534; --over-bg: #fee2e2; --over: #b91c1c; --draft-bg: #f1f5f9; --draft: #475569;
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { font: 14px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif; color: var(--text); background: var(--bg); }
a { color: var(--accent); text-decoration: none; }
.app { display: flex; min-height: 100%; }
.side { width: 168px; flex: none; background: var(--side); color: var(--side-text); padding: 16px 10px; display: flex; flex-direction: column; gap: 2px; }
.brand svg { flex: none; }
.brand { display: flex; align-items: center; gap: 8px; color: #fff; font-weight: 700; font-size: 15px; padding: 2px 8px 16px; }
.side a { color: var(--side-text); padding: 7px 10px; border-radius: 8px; display: flex; align-items: center; gap: 8px; font-weight: 500; }
.side a.on { background: var(--side-active); color: #fff; }
.side a svg { flex: none; opacity: .8; }
.side .grow { flex: 1; }
.main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.top { height: 56px; display: flex; align-items: center; gap: 12px; padding: 0 20px; background: var(--card); border-bottom: 1px solid var(--line); }
.top .ws { font-weight: 600; }
.top .sp { flex: 1; }
.who { display: flex; align-items: center; gap: 10px; }
.avatar { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 12px; }
.name { font-weight: 600; line-height: 1.1; }
.signed { color: var(--muted); font-size: 11px; line-height: 1.1; }
.signed strong { font-weight: 600; }
.badge { font-size: 11px; font-weight: 700; color: #fff; padding: 3px 8px; border-radius: 999px; letter-spacing: .02em; }
.r-admin { background: var(--admin); } .r-customer { background: var(--customer); } .r-guest { background: var(--guest); }
.content { padding: 22px 20px 28px; display: flex; flex-direction: column; gap: 16px; }
h1 { font-size: 22px; margin: 0; letter-spacing: -.01em; }
.sub { color: var(--muted); margin: 2px 0 0; }
.kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.kpi { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; }
.kpi .l { color: var(--muted); font-size: 12px; font-weight: 500; }
.kpi .v { font-size: 22px; font-weight: 700; letter-spacing: -.01em; }
.kpi .d { font-size: 12px; color: #16a34a; font-weight: 600; }
.kpi .d.bad { color: var(--over); }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; }
.card-h { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid var(--line); font-weight: 600; }
.card-h span { color: var(--muted); font-weight: 500; font-size: 12px; }
table { width: 100%; border-collapse: collapse; }
th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); font-weight: 600; padding: 8px 16px; }
td { padding: 9px 16px; border-top: 1px solid var(--line); white-space: nowrap; }
td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
.co { display: flex; align-items: center; gap: 8px; font-weight: 600; }
.logo { width: 24px; height: 24px; border-radius: 6px; display: grid; place-items: center; color: #fff; font-size: 10px; font-weight: 700; flex: none; }
.mono { font-family: ui-monospace, "DejaVu Sans Mono", Menlo, monospace; font-size: 12.5px; color: #334155; }
.pill { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; }
.Paid { background: var(--paid-bg); color: var(--paid); } .Overdue { background: var(--over-bg); color: var(--over); } .Draft { background: var(--draft-bg); color: var(--draft); }
form.refund { display: flex; flex-wrap: wrap; align-items: end; gap: 10px; padding: 14px 16px; }
form.refund label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); font-weight: 500; }
input { font: inherit; padding: 7px 10px; border: 1px solid var(--line); border-radius: 8px; width: 120px; color: var(--text); }
.btn { font: inherit; font-weight: 600; border: 0; border-radius: 8px; padding: 8px 14px; background: var(--accent); color: #fff; cursor: pointer; display: inline-block; }
.btn.ghost { background: #fff; color: var(--text); border: 1px solid var(--line); }
#refund-status { margin: 0 16px 14px; color: #16a34a; font-weight: 600; min-height: 1em; }
.plan { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px; }
.plan .v { font-size: 20px; font-weight: 700; }
.center { flex: 1; display: grid; place-items: center; padding: 32px 20px; }
.box { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 28px; max-width: 420px; width: 100%; text-align: center; box-shadow: 0 10px 30px rgba(15, 23, 42, .06); }
.box .icon { width: 52px; height: 52px; border-radius: 14px; display: grid; place-items: center; margin: 0 auto 14px; }
.box p { color: var(--muted); margin: 8px 0 18px; }
.eyebrow { font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--over); margin: 0 0 4px; }
.stack { display: flex; flex-direction: column; gap: 8px; text-align: left; }
.stack .btn { text-align: center; }
.small { font-size: 12px; color: var(--muted); }
@media (max-width: 760px) {
  .side { width: 136px; padding: 14px 8px; }
  .side a { font-size: 13px; padding: 6px 8px; }
  .brand { font-size: 13px; gap: 6px; padding: 2px 4px 14px; }
  .top { padding: 0 14px; }
  .content { padding: 18px 14px 24px; }
  .kpi .v { font-size: 18px; }
  .kpi .full { display: none; }
  td, th { padding-left: 10px; padding-right: 10px; }
  .hide-sm { display: none; }
}
@media (min-width: 761px) { .kpi .short { display: none; } }
@media (max-width: 640px) {
  .side { width: 124px; }
  .kpis { gap: 8px; }
}
`

const LOGO = `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#4f46e5"/><path d="M7 17V7l10 10V7" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const ICON = {
  dashboard: '<path d="M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z"/>',
  customers: '<path d="M16 19v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/>',
  billing: '<path d="M3 6h18v12H3zM3 10h18"/>',
  orders: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
  settings: '<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2"/>',
  logout: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>'
}
const icon = (name) =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`

function sidebar(role, active) {
  const links =
    role === 'admin'
      ? [['dashboard', 'Dashboard', '/'], ['customers', 'Customers', '/'], ['billing', 'Billing', '/admin/billing'], ['settings', 'Settings', '/']]
      : [['orders', 'My orders', '/'], ['billing', 'Billing', '/admin/billing'], ['settings', 'Settings', '/']]
  const items = links
    .map(([key, label, href]) => `<a href="${href}"${key === active ? ' class="on"' : ''}>${icon(key)}${label}</a>`)
    .join('')
  return `<nav class="side">
<div class="brand">${LOGO}Northwind</div>
${items}
<div class="grow"></div>
<a href="/logout">${icon('logout')}Log out</a>
</nav>`
}

function topbar(role) {
  const p = PEOPLE[role]
  return `<header class="top">
<span class="ws">Northwind Billing</span><span class="sp"></span>
<div class="who">
  <div class="avatar r-${role}">${escapeHtml(p.initials)}</div>
  <div><div class="name">${escapeHtml(p.name)}</div><div class="signed">signed in as <strong data-testid="current-role">${escapeHtml(role)}</strong></div></div>
  <span class="badge r-${role}">${escapeHtml(p.badge)}</span>
</div>
</header>`
}

function page(title, role, body, { active = '' } = {}) {
  const shell =
    role === 'guest'
      ? `<div class="app"><div class="main">${topbar(role)}${body}</div></div>`
      : `<div class="app">${sidebar(role, active)}<div class="main">${topbar(role)}${body}</div></div>`
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Northwind Billing</title><style>${CSS}</style></head>
<body>
${shell}
</body></html>`
}

const LOGO_COLORS = ['#f97316', '#2563eb', '#059669', '#dc2626', '#7c3aed', '#0891b2']

function invoiceRows(list, { testIds = false } = {}) {
  return list
    .map(
      (inv, i) => `<tr${testIds ? ' data-testid="invoice-row"' : ''}>
  <td><div class="co"><span class="logo" style="background:${LOGO_COLORS[i % LOGO_COLORS.length]}">${escapeHtml(initialsOf(inv.customer))}</span>${escapeHtml(inv.customer)}</div></td>
  <td class="mono">${escapeHtml(inv.id)}</td>
  <td class="hide-sm">${escapeHtml(inv.date)}</td>
  <td class="num">${money(inv.amount)}</td>
  <td><span class="pill ${inv.status}">${inv.status}</span></td>
</tr>`
    )
    .join('\n')
}

const invoiceHead = '<tr><th>Customer</th><th>Invoice</th><th class="hide-sm">Date</th><th class="num">Amount</th><th>Status</th></tr>'

function kpi(label, full, short, delta, bad = false) {
  return `<div class="kpi"><div class="l">${label}</div><div class="v"><span class="full">${full}</span><span class="short">${short}</span></div><div class="d${bad ? ' bad' : ''}">${delta}</div></div>`
}

function guestHome(fixed) {
  return `<div class="center"><div class="box">
<div class="icon" style="background:#eef2ff">${LOGO}</div>
<h1>Sign in to Northwind</h1>
<p>Demo logins for the SessionForge RBAC example.</p>
<div class="stack">
  <a class="btn" href="/login?as=admin">Log in as Admin</a>
  <a class="btn ghost" href="/login?as=customer">Log in as Customer</a>
  <a class="btn ghost" href="/login?as=guest">Log in as Guest</a>
</div>
<p class="small">Mode: <span data-testid="mode">${fixed ? 'fixed' : 'bugged'}</span> · <a href="/admin/billing">Admin billing page</a> · <a href="/api/admin/billing">Admin billing API</a></p>
</div></div>`
}

function adminHome() {
  return `<div class="content">
<div><h1>Dashboard</h1><p class="sub">Good morning, Morgan. Here is November so far.</p></div>
<div class="kpis">
  ${kpi('MRR', '$84,200', '$84.2k', '+6.1% vs Oct')}
  ${kpi('Active customers', '312', '312', '+14 this month')}
  ${kpi('Open invoices', '9', '9', '2 overdue', true)}
</div>
<div class="card">
  <div class="card-h">Recent invoices <span>All customers</span></div>
  <table>${invoiceHead}${invoiceRows(INVOICES.slice(0, 4))}</table>
</div>
</div>`
}

function customerHome() {
  const rows = ORDERS.map(
    (o) => `<tr><td class="mono">${o.id}</td><td>${escapeHtml(o.item)}</td><td class="hide-sm">${o.date}</td><td class="num">${money(o.amount)}</td><td><span class="pill ${o.status}">${o.status}</span></td></tr>`
  ).join('\n')
  return `<div class="content">
<div><h1>My account</h1><p class="sub">Globex · Jamie Rivera</p></div>
<div class="card plan">
  <div><div class="small">Current plan</div><div class="v">Pro · $480 / month</div><div class="small">Renews Dec 27 · 25 seats</div></div>
  <span class="pill Paid">Active</span>
</div>
<div class="card">
  <div class="card-h">My orders <span>Globex</span></div>
  <table><tr><th>Order</th><th>Item</th><th class="hide-sm">Date</th><th class="num">Amount</th><th>Status</th></tr>${rows}</table>
</div>
</div>`
}

function billingPage() {
  return `<div class="content">
<div><h1>Billing · All customers</h1><p class="sub">Every invoice across the workspace.</p></div>
<div class="kpis">
  ${kpi('MRR', '$84,200', '$84.2k', '+6.1% vs Oct')}
  ${kpi('Outstanding', '$4,190', '$4.2k', '2 overdue', true)}
  ${kpi('Paid this month', '$2,640', '$2.6k', '3 invoices')}
</div>
<div class="card">
  <div class="card-h">Invoices <span>${INVOICES.length} invoices</span></div>
  <table data-testid="invoices">${invoiceHead}${invoiceRows(INVOICES, { testIds: true })}</table>
</div>
<div class="card">
  <div class="card-h">Issue a refund</div>
  <form class="refund" data-testid="refund-form" onsubmit="event.preventDefault(); document.getElementById('refund-status').textContent = 'Refund queued';">
    <label for="invoice">Invoice ID<input id="invoice" name="invoice" data-testid="refund-invoice" value="INV-1001"></label>
    <label for="amount">Amount<input id="amount" name="amount" type="number" data-testid="refund-amount" value="100"></label>
    <button class="btn" type="submit" data-testid="refund-button">Refund</button>
  </form>
  <p id="refund-status" data-testid="refund-status" role="status"></p>
</div>
</div>`
}

const LOCK = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#b91c1c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`

function forbiddenPage() {
  return `<div class="center"><div class="box">
<div class="icon" style="background:#fee2e2">${LOCK}</div>
<p class="eyebrow">Error 403</p>
<h1 data-testid="forbidden">Forbidden</h1>
<p>You don't have access to Billing. Only admins can view billing.</p>
<button class="btn ghost" type="button">Ask an admin</button>
</div></div>`
}

function signInRequired() {
  return `<div class="center"><div class="box">
<div class="icon" style="background:#eef2ff">${LOGO}</div>
<h1>Sign in required</h1>
<p><a href="/">Log in</a> to continue.</p>
<a class="btn" href="/">Go to sign in</a>
</div></div>`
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

const HTML = 'text/html; charset=utf-8'

export function createDemoServer({ fixed = process.env.FIXED === '1' } = {}) {
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const role = roleOf(req)

    switch (url.pathname) {
      case '/': {
        if (role === 'admin') return send(res, 200, HTML, page('Dashboard', role, adminHome(), { active: 'dashboard' }))
        if (role === 'customer') return send(res, 200, HTML, page('My orders', role, customerHome(), { active: 'orders' }))
        return send(res, 200, HTML, page('Sign in', role, guestHome(fixed)))
      }
      case '/login': {
        const as = url.searchParams.get('as') ?? 'guest'
        const next = ROLES.includes(as) ? as : 'guest'
        return redirect(res, '/', `demo_role=${next}; Path=/; HttpOnly; SameSite=Lax`)
      }
      case '/logout':
        return redirect(res, '/', 'demo_role=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0')
      case '/admin/billing': {
        if (role === 'guest') return send(res, 401, HTML, page('Sign in', role, signInRequired()))
        if (!canSeeBilling(role, fixed)) return send(res, 403, HTML, page('Forbidden', role, forbiddenPage(), { active: 'billing' }))
        return send(res, 200, HTML, page('Billing', role, billingPage(), { active: 'billing' }))
      }
      case '/api/admin/billing': {
        if (role === 'guest') {
          return send(res, 401, 'application/json', JSON.stringify({ error: 'unauthenticated' }))
        }
        if (!canSeeBilling(role, fixed)) {
          return send(res, 403, 'application/json', JSON.stringify({ error: 'forbidden' }))
        }
        return send(res, 200, 'application/json', JSON.stringify({ invoices: INVOICES }))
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
