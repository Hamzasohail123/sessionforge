# RBAC demo app

A tiny local app with a seeded role bug, for reproducing the SessionForge launch demo in about 2 minutes. It uses only `node:http` with inline CSS, needs no install, and listens on `127.0.0.1` only.

It looks like a small billing SaaS, "Northwind Billing": Admin (Morgan Lee) lands on a dashboard with revenue cards and recent invoices, and Customer (Jamie Rivera, a Globex user) lands on "My account" with Globex's own orders. `/admin/billing` lists every company's invoices and a refund form.

The bug: a **Customer** gets `200` on `/api/admin/billing` and can open `/admin/billing`, so a Globex user sees Acme, Initech and everyone else's invoices. Only **Admin** should. Run with `FIXED=1` to see the corrected behaviour: the Customer gets `403` and a styled error page that says "Forbidden".

| Role     | `/api/admin/billing` (bugged) | with `FIXED=1` |
| -------- | ----------------------------- | -------------- |
| Admin    | 200                           | 200            |
| Customer | 200                           | 403            |
| Guest    | 401                           | 401            |

## The 2-minute script

1. Start the app (Node 18+):

   ```sh
   node examples/rbac-demo/server.mjs
   # RBAC demo (bugged) on http://127.0.0.1:4100
   ```

   `PORT=4200` changes the port.

2. In SessionForge, create three sessions: **Admin**, **Customer**, **Guest**.
3. Log each one in by opening the matching URL in its tab:
   - Admin: `http://127.0.0.1:4100/login?as=admin`
   - Customer: `http://127.0.0.1:4100/login?as=customer`
   - Guest: `http://127.0.0.1:4100/login?as=guest`

   The role lives in an HttpOnly `demo_role` cookie, so each session keeps its own login.
4. Enable the Agent Bridge (Settings > Agent Bridge), connect your coding agent, and grant it the three sessions.
5. Paste this prompt into the agent:

   > Customers shouldn't see billing. Check every role in SessionForge and fix it.

   The agent opens `/admin/billing` and `/api/admin/billing` in each session, reports that Customer gets `200`, and points at `canSeeBilling` in `server.mjs`.

## Hand-off to Playwright

1. Ask the agent to turn what it checked into a test. It calls the `export_playwright_test` tool and writes a spec that loads one storage state per role.
2. Export each login: Settings > Sessions > Export for Playwright… for Admin, Customer and Guest. Save the files where the spec expects them. Do not commit these files; they contain session cookies.
3. Run it:

   ```sh
   npx playwright test
   ```

   Against the bugged server the Customer check fails.

   The spec opens pages with paths relative to its base URL. If you recorded on port 4100 and later start a second copy with `PORT=4200`, run the same spec against it with `BASE_URL=http://127.0.0.1:4200 npx playwright test`. It is the same host, so the exported logins still apply.

## Show the fixed state

```sh
FIXED=1 node examples/rbac-demo/server.mjs
```

Reload the Customer tab: `/admin/billing` shows "Forbidden" and the API returns `403`. Re-run `npx playwright test` and it passes.
