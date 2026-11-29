# 75-second demo: the agent tests every role, fixes the bug, and hands you a Playwright test
Story (research §5): Customers can open the admin billing page. The agent checks the bug as Admin,
Customer and Guest through SessionForge, fixes the route guard, proves the fix with `assert` screenshots,
is refused in production, and exports the run as a Playwright spec that passes with `npx playwright test`.
## Setup (off camera, ~15 minutes)
### 1. The sample app
Use [`examples/rbac-demo`](../../examples/rbac-demo/README.md) (Node 18+, no dependencies). Copy the folder
**outside** the SessionForge repo so the agent edits a small project of its own, and start it with a watch
so it restarts when the agent edits the file:
```sh
cp -r examples/rbac-demo ~/rbac-demo && cd ~/rbac-demo
node --watch server.mjs   # RBAC demo (bugged) on http://127.0.0.1:4100
```
The seeded bug is `canSeeBilling()`: a Customer gets `200` on `/api/admin/billing` and sees the billing
page. The fix is to return `false` for customers (with it, Customer gets `403` and "Forbidden").

For the Playwright beat, make the same folder a Playwright project once:
```sh
npm init -y && npm i -D @playwright/test && npx playwright install chromium
```
Add `playwright/.auth/` to `.gitignore` (the files are live logins; never commit them).

Optional "another environment" beat: start a second, already fixed instance on another port:
```sh
PORT=4200 FIXED=1 node server.mjs   # second instance on http://127.0.0.1:4200
```
Same host, so the exported cookies apply to both ports.
### 2. SessionForge
1. Create three sessions, environment `local`: **Admin** (green), **Customer** (blue), **Guest** (grey).
2. Log in by opening, in each session: `http://127.0.0.1:4100/login?as=admin`, `…?as=customer`,
   `…?as=guest`.
3. Create a fourth session **Prod** with environment `production` (red banner) on any page of the app.
4. Layout **2×2 grid**: Admin, Customer, Guest and Prod, all on `http://127.0.0.1:4100/admin/billing`.
5. Settings → Agent Bridge: turn it on and set Admin, Customer and Guest to **Control**. Leave Prod at
   **Read** (production sessions get Control only after you type their name). Apply the **Auto-run
   read-only tools** preset for your editor so `assert` and `export_playwright_test` don't ask.
### 3. The editor
1. Open `~/rbac-demo` in Cursor (or Claude Code) with the SessionForge MCP config from the README.
2. Add the AGENTS.md / CLAUDE.md block from [docs/agents/sessionforge.md](../agents/sessionforge.md),
   so the agent verifies as every role and knows how to hand off a test.
3. Check the tool list (Cursor Settings → MCP: `sessionforge` lists 20 tools). Run one throwaway prompt
   so first-use approval prompts are out of the way.
### 4. Recording
- 1920×1080. SessionForge on the left half, the editor on the right half.
- Large font in the chat (zoom 125–150%). Hide bookmarks, notifications and personal tabs.
- Recorder: OBS, the macOS screenshot toolbar, or `peek`/SimpleScreenRecorder on Linux. 30 fps.
- Do one full dry run. Before the real take: restore `server.mjs`, delete `tests/` and `playwright/.auth/`,
  and click Clear in Settings → Agent Bridge → Activity (this empties the Test report and recorded steps).
## Shot list
| Time | Shot | On screen | Caption (burn in, short) |
|---|---|---|---|
| 0:00–0:07 | A logged-out browser | Cursor's built-in browser (or a Playwright MCP window) on a login page | "Coding agents can open a browser. They just can't log in." |
| 0:07–0:15 | SessionForge, 2×2 | Admin, Customer, Guest and Prod panes, each logged in, pane headers with names and colours. Optional: a Chrome tab → **Send to SessionForge** opens a logged-in session | "Every role of your app, logged in at once. Import a real Chrome login in one click." |
| 0:15–0:30 | Editor chat, then SessionForge | Prompt: *"Customers shouldn't see billing. Check every role in SessionForge and fix it."* `list_sessions`, then `send_request_as` for `GET /api/admin/billing` → **200 / 200 / 401**. The panes show the billing page for Admin and Customer | "Same request as three users: Customer gets a 200. That's the bug." |
| 0:30–0:42 | Editor diff, then SessionForge | `canSeeBilling` fix; `reload` in each pane; `send_request_as` again → **200 / 403 / 401**; one `assert` per role (Customer: `text_visible: "Forbidden"`) returns PASS with a screenshot; the Test report card shows 3 passed | "It fixes the guard and proves it as each role, with screenshots." |
| 0:42–0:55 | Editor chat, Prod pane | The agent tries `click` in **Prod** → `permission_denied`, "Session 'Prod' is read-only for agents." Optional: `export_storage_state` for Prod → "Production sessions can't be exported, even with control." | "Production is read-only for agents. Off by default, localhost only, secrets redacted." |
| 0:55–1:15 | Editor, SessionForge, terminal | Prompt: *"Turn that into a regression test."* `export_playwright_test` → the agent saves `tests/<name>.spec.ts` (with `storageState` per role and `expect(…'Forbidden'…)`). Settings → Sessions → **Export for Playwright…** for each role into `playwright/.auth/` (confirm box, then Save dialog). Terminal: `npx playwright test` → **passed**. Optional: `BASE_URL=http://127.0.0.1:4200 npx playwright test` → **passed** against the second instance (caption: "Same test, another environment: set BASE_URL.") | "Keep it: the run becomes a Playwright spec with each role's real login. No login script." |
| 1:15–1:25 | End card | Logo, one line, repo URL | "SessionForge. Your agent, logged in as every user. Free and open source · github.com/Hamzasohail123/sessionforge" |

Cut the waiting between tool calls; keep each tool result visible for at least 1.5 s. If the agent takes a
different but correct path, keep it: honesty beats a scripted look. Show the real `npx playwright test`
output; if a generated locator needs an edit, show the edit rather than hiding it.

The spec header names the login files it expects (for example `playwright/.auth/customer.json`). Save each
export under that name. The agent can ask for the exports with `export_storage_state`; you still confirm
and pick the file each time.
## Exports
- `demo.mp4`, 1080p, for X and YouTube (no music needed; captions carry it).
- `docs/release/demo.gif`, 1200 px wide, 10–12 fps, under ~8 MB, for the README (ffmpeg command in
  LAUNCH_CHECKLIST.md step 9).
- One still frame (the 0:42 shot with three PASS screenshots) as the social preview image: repo
  Settings → General → Social preview.
