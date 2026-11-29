# Launch post drafts (v0.2.0)
One demo, one sentence. Every post leads with the same line and the demo from
[DEMO_SCRIPT.md](./DEMO_SCRIPT.md), and each channel gets its own first hook. Attach the demo video or GIF
where marked. Keep the limitations in every post; people trust a launch that says what doesn't work yet.
Always say you built it.

Repo link: `https://github.com/Hamzasohail123/sessionforge`

Positioning line (README hero, Show HN, X opener):
> SessionForge is the logged-in browser for coding agents. Sign in as Admin, Customer and Guest once;
> Cursor, Codex or Claude Code then tests every role side by side, and you take the same logins into
> Playwright for CI. Open source, local, no account.

Don't claim: multi-browser, a CI runner, request mocking, device emulation or self-healing tests. If asked,
say "next" and link [ROADMAP.md](../../ROADMAP.md) (network rules are M2, device emulation M4).
## Known limitations (paste into posts and the release notes)
- **Playwright export limits.** localStorage is exported only from the session's open tabs. Production
  sessions can't be exported. Generated locators may need review on unusual markup, and text checks on
  content inside web components or iframes may need editing in the spec. `assert` and `wait_for`
  `url_contains` match the redacted URL in SessionForge but the real URL in the spec. Exported specs run in
  Playwright's Chromium, not in SessionForge.
- **Exported logins are plain text** and expire when their cookies do. Any program with file access,
  including your coding agent, can read them. Keep `playwright/.auth/` out of git.
- **Another environment needs its own logins.** The spec opens pages with relative paths, so
  `BASE_URL=https://staging.example.com npx playwright test` runs it in CI or on staging, but cookies only
  work on the host they came from: export the logins from sessions signed in on that host.
- **Google sign-in inside SessionForge is blocked by Google.** The pane banner's **Sign in with Chrome**
  hands the login over with the extension in two clicks. Logins kept in localStorage or IndexedDB don't
  carry over that way.
- **The macOS build is not notarized.** It's ad-hoc signed only (no Apple Developer account yet), so the
  first launch needs System Settings → Privacy & Security → Open Anyway. The Windows installer is unsigned
  (SmartScreen → More info → Run anyway). Running from source avoids both.
- **The Agent Bridge is young.** It shipped in v0.1.0. It has no arbitrary JavaScript, file uploads,
  downloads or cross-origin iframes, and it's off by default.
- **Most testing so far has been on Linux.** CI runs the end-to-end suite on Linux and macOS. On Windows
  it runs only the typecheck and unit specs, so expect rough edges there.
---
## X (Twitter) thread
Post 8–10am US Eastern, video in the first tweet, pin the thread. Quote-tweet replies with short clips.

**1/**
My agent couldn't log in. Now it tests as Admin and Customer at once.

SessionForge is the logged-in browser for coding agents: every role of your app, signed in side by side,
for Cursor, Codex and Claude Code. Then it hands you a Playwright test.

Open source. 🧵
[attach demo video]

**2/**
The problem: agent browsers start logged out. SSO, OTP and magic links stop them at the door, and nobody
wants to paste passwords into a prompt.

So the agent says "done" without ever seeing the page as a Customer.

**3/**
In SessionForge each role is its own logged-in session (own cookies and storage). Import a real Chrome
login in one click, SSO included.

The agent calls send_request_as: the same request as Admin, Customer and Guest.
200 / 200 / 401. Customer shouldn't get a 200. That's the bug.
[clip: 0:15–0:30]

**4/**
It fixes the route guard and checks again: 200 / 403 / 401.

Then it calls assert in each role's pane: PASS or FAIL with a screenshot, collected in a Test report you
can export as CSV.
[clip: 0:30–0:42]

**5/**
It tries to click in the production session: refused. Production is read-only to agents unless you type
the session name, and production logins can never be exported.
[clip: 0:42–0:55]

**6/**
Then keep it. "Turn that into a regression test":
• export_playwright_test turns the agent's run into a .spec.ts
• Export for Playwright… saves each role's login as a storageState file
• npx playwright test → passed
• set BASE_URL to run it in CI or on staging

No login script.
[clip: 0:55–1:15]

**7/**
Safety, since agents + logged-in browsers is a risky mix:
• off by default, 127.0.0.1 only, bearer token
• per-session Hidden / Read / Control
• secrets redacted, page text marked untrusted
• no eval, CDP or shell tool; files only via a Save dialog you click
• no telemetry, no account

**8/**
Honest limits: generated locators may need review on unusual markup, specs run in Playwright's Chromium,
the Mac build isn't notarized, and Linux is the best-tested OS.

Try it in 2 minutes with the sample app (examples/rbac-demo):
https://github.com/Hamzasohail123/sessionforge
---
## Show HN
**Title** (≤ 80 characters):
> Show HN: SessionForge – a logged-in, multi-role browser for coding agents

**URL**: `https://github.com/Hamzasohail123/sessionforge`

**First comment** (post right after submitting; answer every comment for the first 4 hours):
> Hi HN, I built SessionForge. It's an open-source desktop browser (Electron) that keeps one logged-in
> session per role of your app, Admin, Customer, Guest, side by side, and lets Cursor, Codex or Claude
> Code use them through a local MCP server. The problem it solves: agent browsers start logged out, so the
> agent can't check a permission change as the users it affects.
>
> Since a logged-in browser driven by an agent is a real risk, the security model first:
> - The MCP server is off by default, listens on 127.0.0.1 only, needs a 256-bit bearer token and refuses
>   any request with an Origin header, so web pages can't reach it.
> - Each session is Hidden, Read or Control for agents. Production-tagged sessions are read-only unless you
>   type the session's name, until restart. A Stop button in the pane drops it back to Read.
> - Cookies, auth headers and secret query parameters are redacted in tool output, and page text is
>   wrapped and labelled untrusted.
> - There's no eval, CDP or shell tool, and no tool reads files or takes a file path. The only files it
>   writes are ones you save in a Save dialog (Playwright logins, test reports, specs).
> - A login file you export is plain text, and your coding agent can read it with its own file tools. The
>   confirm box says so, Cancel is the default, and production sessions can never be exported.
>
> New in 0.2.0 is the Playwright hand-off. `assert` returns PASS/FAIL with a screenshot per role.
> `export_playwright_test` turns the agent's successful steps into a .spec.ts with one storageState per
> role, and Export for Playwright… saves each session's login as that storageState. The test suite runs a
> generated spec with real Playwright and expects it to pass. The spec opens pages with relative paths, so
> `BASE_URL=https://staging.example.com npx playwright test` runs it in CI or on staging, with logins
> exported from sessions on that host. Don't commit `playwright/.auth/`: those files are live logins.
>
> Honest limits: generated locators come from the page and may need review on unusual markup; text checks
> inside web components or iframes may need editing; localStorage is exported only from open tabs;
> exported logins expire like any cookie; specs run in Playwright's Chromium, not SessionForge. Google
> blocks sign-in inside embedded browsers, so there's a "Sign in with Chrome" hand-off instead. The macOS
> build isn't notarized and the Windows build is unsigned; running from source is three commands.
> Most testing has been on Linux.
>
> There's no AI inside SessionForge: your own agent does the thinking. Apache-2.0, no account, no
> telemetry. `examples/rbac-demo` reproduces the demo in two minutes. I'd like to hear what breaks.
---
## r/QualityAssurance and r/Playwright
Read each subreddit's rules on tool promotion first; if unsure, message the moderators before posting.
Lead with the problem and the Playwright docs; the tool comes second. Post to the two subs on different
days with different text.

**Title**:
> Stop writing login scripts: export real SSO/OTP logins as Playwright storageState, one per role

**Body**:
> Auth setup is the part of a Playwright suite I've seen take the longest: a global setup that types
> credentials, OTP or SSO that can't be scripted, and one storageState file per role
> ([Playwright's auth docs](https://playwright.dev/docs/auth) describe the pattern).
>
> What worked for me is logging in by hand once per role and exporting the browser state. Disclosure: I
> built the tool I use for this, SessionForge (free, Apache-2.0). Each role is its own logged-in session;
> Settings → Sessions → Export for Playwright… saves its cookies and the localStorage of its open tabs as a
> storageState JSON in `playwright/.auth/`. You can also import a real Chrome login with one click, which
> gets you past SSO and OTP.
>
> ```ts
> test.use({ storageState: 'playwright/.auth/customer.json' })
> ```
>
> If you use a coding agent, it can also run the checks as each role (`assert`, PASS/FAIL with a
> screenshot) and turn the run into a .spec.ts that loads those files. The spec uses relative paths, so
> `BASE_URL=https://staging.example.com npx playwright test` runs it in CI or on staging (export the
> logins from that host).
>
> Limits: localStorage only from open tabs, production-tagged sessions can't be exported, exported logins
> expire like any cookie, and the files are plain text (add `playwright/.auth/` to `.gitignore`). Generated specs may need
> locator review.
>
> How do you handle per-role auth in your suites today?
> https://github.com/Hamzasohail123/sessionforge
---
## Cursor forum
### Showcase post
**Title**:
> SessionForge: Cursor tests your app as Admin, Customer and Guest, then hands you a Playwright test

**Body**:
> I built an open-source desktop browser that keeps several logged-in sessions, plus a local MCP server so
> Cursor can use them by name.
>
> Setup: SessionForge → Settings → Agent Bridge → turn it on, copy the Cursor config into
> `.cursor/mcp.json`, and copy the token export line into the shell that starts Cursor. Cursor Settings →
> MCP should list 20 tools. A Cursor rule for "verify as every role before saying done" is in
> [docs/agents/sessionforge.md](https://github.com/Hamzasohail123/sessionforge/blob/main/docs/agents/sessionforge.md).
>
> Then ask: "Customers shouldn't see billing. Check every role in SessionForge and fix it." Cursor calls
> `list_sessions`, sends the same request as each role with `send_request_as` (200 / 200 / 401), fixes the
> guard, checks again (200 / 403 / 401) and runs `assert` per role with screenshots. "Turn that into a
> regression test" gets you a .spec.ts from `export_playwright_test`; export each login with Export for
> Playwright… and `npx playwright test` runs it. Set `BASE_URL` to run the same spec in CI or on staging
> (with logins exported from that host), and keep `playwright/.auth/` out of git.
>
> Safety: off by default, 127.0.0.1 only, bearer token, per-session grants, production read-only and never
> exported, secrets redacted, page text labelled untrusted, files written only through a Save dialog.
>
> Sample app to try it in two minutes: `examples/rbac-demo`. Mac build not notarized (Open Anyway on first
> launch); running from source avoids that. Disclosure: I made it, and I'd like reports of what goes wrong.
>
> https://github.com/Hamzasohail123/sessionforge

### Reply: thread 136489 (persistent browser state / cookies for the built-in Playwright MCP)
One reply, only if the thread is still open and the workaround fits. Disclose authorship.
> Until this lands, a workaround that keeps the logins outside Cursor: I built an open-source browser,
> SessionForge, that holds one logged-in session per role and exposes it to Cursor over MCP (localhost,
> token, off by default). Cursor then acts in a session that's already signed in, so there's no cookie
> config. If you want the state in Playwright too, it can export each session as a storageState file you
> pass with `test.use({ storageState })`. Disclosure: I'm the author.
> https://github.com/Hamzasohail123/sessionforge

### Reply: thread 138341 (cookie management for the Cursor browser tool)
> One way around this today, if it helps: run the browser part outside Cursor. I made SessionForge (open
> source) for this: you log in once per role in it (or import a Chrome login), and Cursor uses those
> sessions through MCP without ever seeing cookie values. Agents can be limited per session to read-only,
> and production sessions are read-only by default. Disclosure: I'm the author.
> https://github.com/Hamzasohail123/sessionforge
---
## r/ClaudeAI
**Title**:
> Make Claude Code verify UI changes as each user role before it says "done" (CLAUDE.md snippet)

**Body**:
> Claude Code often says a change is done without opening the page as the users it affects. This block in
> `CLAUDE.md` fixes that for me. It uses SessionForge, an open-source browser I built that keeps one
> logged-in session per role and exposes them to Claude Code over MCP:
>
> (paste the "Copy-paste: AGENTS.md section" block from
> [docs/agents/sessionforge.md](https://github.com/Hamzasohail123/sessionforge/blob/main/docs/agents/sessionforge.md)
> here verbatim, inside a code block)
>
> Setup: `claude mcp add --transport http --scope user sessionforge http://127.0.0.1:34568/mcp --header 'Authorization: Bearer ${SESSIONFORGE_TOKEN}'`
> (single quotes keep the token out of `~/.claude.json`).
>
> With it, Claude Code opens the page in each role's session, runs `assert` per role (PASS/FAIL with a
> screenshot), and on request exports the run as a Playwright spec. The MCP server is off by default,
> localhost only, and production sessions are read-only.
>
> https://github.com/Hamzasohail123/sessionforge
---
## r/webdev
r/webdev allows self-promotion only in **Showoff Saturday**. 2026-11-29 is a Sunday, so this post waits for
**Saturday 2026-12-05**. Check the sidebar rules that day, and don't post identical text elsewhere on Reddit
the same day.

**Title**:
> [Showoff Saturday] SessionForge: your coding agent tests every role of your app, then hands you a Playwright test (open source)

**Body**:
> I got tired of logging in and out to test role-based features, and my coding agent couldn't log in at
> all, so I built a desktop browser for it.
>
> - Each role (Admin, Customer, Guest) is an isolated, logged-in session; up to 4 side by side.
> - A Chrome extension copies a real login into a new session with one click.
> - A local MCP server lets Cursor, Codex or Claude Code act as a named session: send the same request as
>   several users, `assert` the result with a screenshot per role.
> - New in 0.2.0: export each login as Playwright storageState and the agent's run as a .spec.ts. Set
>   `BASE_URL` to run it in CI or on staging, and keep `playwright/.auth/` out of git.
>
> Free and open source (Apache-2.0), no account, no telemetry. Limits: Google sign-in needs the
> Sign in with Chrome hand-off, the Mac build isn't notarized, Linux is the best-tested OS.
>
> Repo and demo: https://github.com/Hamzasohail123/sessionforge
---
## Dev.to / Hashnode outline
**Title**: How to let your coding agent test as Admin and Customer

1. The problem: agent browsers start logged out; "done" without checking as the affected users.
2. Setup: SessionForge, three sessions, `examples/rbac-demo` running on `127.0.0.1:4100`.
3. Connect Cursor, Codex or Claude Code (MCP config, token in the environment).
4. Add the agent rules block (`AGENTS.md` / `CLAUDE.md` / Cursor rule).
5. The prompt, and what the agent does: `send_request_as` 200 / 200 / 401, the fix, 200 / 403 / 401,
   `assert` per role with screenshots, the Test report.
6. Hand-off: `export_playwright_test`, Export for Playwright… per role into `playwright/.auth/`,
   `npx playwright test` passes. Add `playwright/.auth/` to `.gitignore`; `BASE_URL=… npx playwright test`
   runs the same spec in CI or on staging with logins exported from that host.
7. The safety model, and why the agent never sees cookie values in tool results.
8. Limits (the list above) and what's next (ROADMAP: network rules, Send as… panel, device emulation).
