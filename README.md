<p align="center">
  <a href="https://github.com/Hamzasohail123/sessionforge/releases/latest">
    <img src="./docs/assets/readme-banner.png" alt="SessionForge: every role, one window" width="100%">
  </a>
</p>

<h1 align="center">SessionForge</h1>

<div align="center">

**Your agent, logged in as every user.**

SessionForge is the logged-in browser for coding agents. Sign in as Admin, Customer and Guest once; Cursor, Codex or Claude Code then tests every role side by side, and you take the same logins into Playwright for CI. Open source, local, no account.

[![CI](https://github.com/Hamzasohail123/sessionforge/actions/workflows/ci.yml/badge.svg)](https://github.com/Hamzasohail123/sessionforge/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Hamzasohail123/sessionforge?include_prereleases)](https://github.com/Hamzasohail123/sessionforge/releases)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)
[![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey)](#prebuilt-downloads)

**[Download v0.2.2](https://github.com/Hamzasohail123/sessionforge/releases/latest)** for macOS, Windows or Linux

[Website](https://hamzasohail123.github.io/sessionforge/) · [Chrome extension](https://chromewebstore.google.com/detail/sessionforge-import/ofdnckgaoffbablejmfimchoifdlhjbf) · [MCP setup](#mcp-server--agent-bridge-cursor-codex-and-claude-code) · [Docs for agents](./docs/agents/sessionforge.md) · [Roadmap](./ROADMAP.md) · [Contributing](./CONTRIBUTING.md)

</div>

![SessionForge demo, a real recording: an agent opens billing as Admin and Customer in a sample billing app, the Customer wrongly sees every company's invoices and assert fails, the run is exported as a Playwright test that fails, and after the fix the Customer gets a 403 and the same test passes.](./docs/release/demo.gif)

Get notified of new versions: on GitHub click **Watch → Custom → Releases**. SessionForge v0.1.1 and later also tell you when an update is out (Settings → General → Check for updates).

- **Every role, logged in, side by side.** Each session has its own cookies and storage; split view shows up to four at once.
- **One click from Chrome.** The extension's "Send to SessionForge" copies a real Chrome login into a new session.
- **MCP Server / Agent Bridge.** A local MCP server connects Cursor, Codex and Claude Code to your logged-in SessionForge sessions. Off by default, localhost only, production sessions are read-only. See [MCP Server / Agent Bridge](#mcp-server--agent-bridge-cursor-codex-and-claude-code) and [docs/agents/](./docs/agents/sessionforge.md).
- **Playwright hand-off (new in 0.2.0).** Your agent checks each role with `assert` (PASS/FAIL with a screenshot), turns its run into a Playwright `.spec.ts`, and you export each session's login as a storageState file. `npx playwright test` runs it with no login script. Try it on the sample app in [examples/rbac-demo](./examples/rbac-demo/README.md).

SessionForge is a free, open-source, local-first desktop browser for developers and QA engineers. No account, no cloud, no telemetry.

## Features

- **🔒 Isolated Sessions** – Each session has its own cookies, storage, and cache. No cross-contamination.
- **↔️ Split View** – See Admin and Customer side by side. Watch one user's action appear for the other.
- **📥 Chrome Import** – The SessionForge Import extension sends a logged-in Chrome tab to a new session with one click.
- **🤖 MCP Server / Agent Bridge** – A local MCP server connects Cursor, Codex, Claude Code and other MCP clients to your sessions. Off by default.
- **🎭 Playwright hand-off** – Export each session's login as a Playwright storageState file, and turn an agent run into a `.spec.ts` that uses those logins.
- **✅ Pass/fail checks with evidence** – The `assert` tool returns PASS or FAIL with a screenshot per role; the Test report lists every result and exports to CSV with the screenshots.
- **⚠️ Environment Safety** – Production sessions get a red banner, and agents can't act in them without your typed confirmation.
- **🛠️ DevTools Built In** – Full Chromium DevTools for every tab.
- **🚀 Local First** – No account, no cloud, no telemetry.

## Installation

### Run from source (recommended)

Needs Node.js 20 or 22, npm and git. On macOS also run `xcode-select --install` once (for the native SQLite build); on Windows install the "Desktop development with C++" workload of Visual Studio Build Tools if `rebuild:native` asks for it. Works the same on macOS, Windows and Linux.

```bash
git clone https://github.com/Hamzasohail123/sessionforge
cd sessionforge
npm install
npm run rebuild:native
npm run electron:dev
```

### Prebuilt downloads

Get the file for your system from [GitHub Releases](https://github.com/Hamzasohail123/sessionforge/releases):

| System | File |
|---|---|
| macOS, Apple Silicon | `SessionForge-<version>-mac-arm64.dmg` |
| macOS, Intel | `SessionForge-<version>-mac-x64.dmg` |
| Windows 10/11 | `SessionForge-<version>-win-x64-setup.exe` |
| Linux (Debian, Ubuntu) | `SessionForge-<version>-linux-amd64.deb` |
| Linux (other distributions) | `SessionForge-<version>-linux-x86_64.AppImage` |

`SHA256SUMS.txt` in the release lists the checksums.

**macOS first launch.** The app is ad-hoc signed but not notarized (there is no Apple Developer account yet), so macOS blocks the first open. Drag SessionForge to Applications and open it once. Then either:
- go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to the SessionForge message (required on macOS 15 and later; also works on 13 and 14), or
- run `xattr -dr com.apple.quarantine /Applications/SessionForge.app` in Terminal.

**Windows first launch.** The installer is unsigned, so SmartScreen shows "Windows protected your PC". Click **More info → Run anyway**.

**Linux.** On Ubuntu 23.10 and later, use the .deb: `sudo apt install ./SessionForge-*-linux-amd64.deb`. Its install script sets up Chromium's sandbox helper, so the app starts with the sandbox on.

The AppImage works on distributions that allow unprivileged user namespaces: `chmod +x SessionForge-*.AppImage && ./SessionForge-*.AppImage`. On Ubuntu 23.10+ AppArmor blocks those namespaces, and the AppImage exits with "The SUID sandbox helper binary was found, but is not configured correctly". You can start it with `./SessionForge-*.AppImage --no-sandbox`, but that turns off Chromium's sandbox for every page you open, so a browser exploit on a malicious page would run with your user's full rights. Prefer the .deb, or an AppArmor profile that allows user namespaces for the AppImage.

### Chrome extension (SessionForge Import)

The extension copies the login of the current Chrome tab into a new SessionForge session. Install it from the [Chrome Web Store](https://chromewebstore.google.com/detail/sessionforge-import/ofdnckgaoffbablejmfimchoifdlhjbf), then, with SessionForge running, open a logged-in tab in Chrome, click the extension, click **Agree** the first time, then **Send to SessionForge**, and allow access to the site when Chrome asks.

To run the extension from source instead (for development), load it unpacked:

1. Get the `chrome-extension/` folder (clone the repo, or download the source zip from the release).
2. Open `chrome://extensions/` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `chrome-extension/` folder, then use it as described above.

The extension has no access to any website at install. It reads a site's cookies and localStorage only when you click Send, after you allowed that site, and sends them only to SessionForge on `127.0.0.1:34567`. After you agreed, the popup also asks GitHub for the latest SessionForge version number at most once a day, sending nothing about you, and shows a download link when your desktop app is older.

Details and troubleshooting: [chrome-extension/README.md](./chrome-extension/README.md).

## Quick Start

1. **Create a session** – Click the `+` button, name it (e.g., "Admin"), pick a color and environment.
2. **Log in** – Navigate to your app and log in as that role.
3. **Open split view** – Pick a layout with the layout buttons at the right of the session bar.
4. **Create another session** – Repeat for "Customer" or other roles.
5. **Send a login from Chrome** – In Chrome, click the SessionForge Import extension → "Send to SessionForge". The login opens in a new session, in a pane.

On a new install (no sessions yet), SessionForge opens a short tour of split view, Settings and the MCP server. It shows once; **Skip tour** or `Escape` ends it at any step. Profiles that already have sessions don't see it automatically. Replay it any time from Settings → General → **Show tour again** (or search Settings for "tour").

## Usage

### Sessions

- **Rename**: double-click a session in the session bar (or focus it and press `F2`), type, then `Enter` saves and `Escape` cancels. Clicking elsewhere also saves; an empty name keeps the old one.
- **Color**: while renaming, click the dot and pick a color.
- **Close**: the `×` next to a session closes it after a confirmation. Its tabs close, but its logins stay on disk, and `Cmd/Ctrl+Shift+T` reopens it with its tabs.
- **Reopen**: `Cmd/Ctrl+Shift+T` also reopens tabs closed with `×` or `Cmd/Ctrl+W`, newest first. SessionForge keeps your last 10 closed sessions and your last 25 closed tabs. Closing an 11th session deletes the oldest closed session for good, including its logins; closing tabs never deletes a closed session.
- **Delete permanently** (in the close confirmation) removes the session's cookies and storage. It can't be reopened.
- A session's environment can't be changed after it is created.
- Session names are unique, ignoring case: a new session with a taken name gets " 2", and renaming to a taken name is refused.

### Split View

The layout buttons at the right of the session bar switch between single, columns (two side by side), rows (two stacked) and a 2×2 grid. Each pane shows one tab from any session, under a header with the session and page name. Click a pane (or press `Cmd/Ctrl+1`–`4`) to focus it; the tab bar, address bar and session bar then act on that pane. Clicking a session fills the focused pane with that session's last tab. Layout and pane contents are restored on the next start.

Context-menu "open in new tab" items, `Cmd/Ctrl+U` and `window.open()` popups open in the pane they came from, in the same session. DevTools open in a separate window.

**One Google account per Chrome profile.** When several Google accounts are signed in to one Chrome profile, every session sent to SessionForge from that profile carries all of them, and signing out in one can sign out the others; keep each Google account in its own Chrome profile before sending it.

Cookies without an expiry date (session cookies) are kept for 30 days after import, so imported logins survive a restart.

### Signing in with Google

Google blocks Google Account sign-in inside embedded browsers on purpose, and SessionForge is one ([Google's announcement](https://developers.googleblog.com/en/guidance-to-developers-affected-by-our-effort-to-block-less-secure-browsers-and-applications/), [OAuth in embedded webviews](https://developers.googleblog.com/upcoming-security-changes-to-googles-oauth-20-authorization-endpoint-in-embedded-webviews/)). You see "Couldn't sign you in. This browser or app may not be secure." SessionForge does not disguise itself to get around this: its user agent and fingerprint stay as they are.

Instead, when a pane reaches a Google sign-in page, a banner at the top of that pane offers **Sign in with Chrome**:

1. Click **Sign in with Chrome**. Your browser opens the right Google sign-in page (or the site's login page for "Sign in with Google" on another site).
2. Sign in there as usual.
3. Click the SessionForge Import extension and choose **Send to <session> (SessionForge asked for this)**.

Don't have the extension yet? The banner's **Get the extension** button opens its Chrome Web Store page in your browser.

That's two clicks after signing in. The login goes into the session that asked for it (no new session), and the waiting pane continues where it left off. From the keyboard: press `Cmd/Ctrl+L`, then `Tab` until the banner's button is focused, and `Enter`. This works for Google services such as Gmail and YouTube, and for "Sign in with Google" / "Continue with Google" on other sites; in that case you sign in to that site, not to Google, in that session. For your own app the site must use https, except on localhost (`http://localhost:3000` works; LAN addresses over plain http don't).

Requirements: the [SessionForge Import extension](#chrome-extension-sessionforge-import) version 1.2.0 or later in the browser that opens (SessionForge tries Chrome, then Chromium, Edge and Brave, else your default browser), and SessionForge's import server on its default port 34567 (not changed with `SESSIONFORGE_IMPORT_PORT`). A request is valid for 10 minutes and works once. Keep [one Google account per Chrome profile](#split-view), as above.

Unverified: Chrome can bind Google sessions to the device ([Device Bound Session Credentials](https://developer.chrome.com/docs/web-platform/device-bound-session-credentials)). If your Google session is bound this way, the copy in SessionForge may sign out after a while; sign in with Chrome again if it does.

### Environment Safety

Sessions tagged `production` show a red banner. AI agents get read-only access to them unless you confirm by typing the session name (Settings → MCP Server / Agent Bridge). The environment can't be changed after a session is created, so a production session can't lose this protection. Renaming keeps it, and a closed production session comes back read-only for agents until you confirm again.

## MCP Server / Agent Bridge (Cursor, Codex and Claude Code)

The MCP Server / Agent Bridge connects Cursor, Codex (CLI and VS Code extension), Claude Code and other MCP clients to your logged-in SessionForge sessions. An agent can list your sessions, open pages in panes, read a compact page outline with element refs, click and type with real input events, read console and network logs, take screenshots, change the split layout, and send one HTTP request as several roles to compare what each gets. New in 0.2.0: `assert` checks one condition and returns PASS or FAIL with a screenshot, `export_playwright_test` turns the agent's recorded steps into a Playwright spec, and `export_storage_state` saves a session's login as a Playwright storageState file after you confirm and pick the file. It is an MCP server inside SessionForge at `http://127.0.0.1:34568/mcp` (set `SESSIONFORGE_MCP_PORT` to change the port). Instructions for agents: [docs/agents/sessionforge.md](docs/agents/sessionforge.md).

After updating SessionForge, restart your editor or toggle the SessionForge MCP server so it reloads the tool list.

To try it without your own app, run the sample in [examples/rbac-demo](./examples/rbac-demo/README.md): three demo logins and a seeded role bug, the same setup as the launch demo.

### Tools

| Tool | Access | What it does |
|---|---|---|
| `list_sessions` | Read | Your sessions (already logged in) with their tabs and your access. Call it first. |
| `open` | Control | Open a URL in a session and show it in a pane. |
| `navigate` | Control | Navigate a session tab to a URL. |
| `back` | Control | Go back in a session tab's history. |
| `reload` | Control | Reload a session tab. |
| `snapshot` | Read | A compact page outline with element refs for click, type, select and press. |
| `click` | Control | Click an element (ref or CSS selector) with a real mouse event. |
| `type` | Control | Type into a text field; optionally press Enter. |
| `select` | Control | Choose options of a `<select>` by value or label. |
| `press` | Control | Press one key, optionally with modifiers. |
| `wait_for` | Read | Wait for text, a selector, a URL or network idle. |
| `assert` | Read | Check one condition (text, URL, title or element state) and get PASS or FAIL with a screenshot. Results go to the Test report. |
| `screenshot` | Read | PNG of a session tab, or of all panes. For visual checks. |
| `console_logs` | Read | Console messages of a session tab since the bridge was enabled. |
| `network_log` | Read | Requests of a session tab with status and timing; secret headers redacted. |
| `send_request_as` | Read for GET, HEAD, OPTIONS; Control for others | Send one HTTP request as several sessions and compare the answers. Each body is cut at 1000 chars by default; raise `max_body_chars` (up to 100000) for more. |
| `get_layout` | Read | The split layout: mode, active pane, what each pane shows. |
| `set_layout` | Control | Change the layout mode, which session each pane shows, and the focused pane. Needs control on each session you place or replace; panes you leave out or list unchanged need none. |
| `export_storage_state` | Control | Save a session's login as a Playwright storageState file. You confirm and pick the file; the agent gets only the path and counts. Never for production. |
| `export_playwright_test` | Read | **Beta.** Turn the recorded steps (open, click, type, assert…) into a Playwright `.spec.ts` and return its text. Writes no file. Review the locators and the step order before you rely on it. |

### Playwright hand-off

![Admin and Customer side by side on /admin/billing of examples/rbac-demo, both panes with the yellow Agent label: the Customer pane wrongly lists every company's invoices (INV-1001 to INV-1006).](./site/assets/shots/handoff-split-1440.webp)

![Settings → MCP Server → Activity: the Test report with 1 passed, 1 failed (Customer is forbidden: FAIL, Admin sees invoices: PASS), Export CSV… and Clear, and the Playwright test card with Admin and Customer checked and Export Playwright test…, and the agent activity log with the assert, send_request_as and export calls.](./site/assets/shots/handoff-activity-modal-1x.webp)

- **Logins**: Settings → Sessions → **Export for Playwright…** (or right-click a session in the session bar) saves the session's cookies, plus the localStorage of its open tabs, as a Playwright [storageState](https://playwright.dev/docs/auth) file. A confirm box comes first (Cancel is the default), then a Save dialog; Playwright's usual folder is `playwright/.auth/`. Production sessions can't be exported. The file is plain text, so keep it out of git (the confirm box can copy the `.gitignore` line).
- **Checks**: `assert` results appear in Settings → Agent Bridge → Activity → **Test report**, with totals per session. **Export CSV…** saves the rows plus a folder of screenshots. The report and the recorded steps live in memory only. They are cleared when you turn the MCP server off, quit, or click Clear in the activity card, and a session's rows go when you set it to Hidden or close it.
- **Specs**: the agent calls `export_playwright_test` and saves the returned code in your tests folder, or you click **Export Playwright test…** in the **Playwright test** card next to the Test report. The spec header lists the login files it expects and the command to run it. `export_playwright_test` is in beta: check the locators and that steps run in the order you expect.
  Pages on the recorded app origin are opened with relative paths. The origin comes from `BASE_URL` if set, else `use.baseURL` in your `playwright.config.ts`, else the address the agent used, so the same spec runs in CI or on staging. Set `BASE_URL` to an origin such as `https://staging.example.com` (no path). A storageState file only works on the host it was exported from (cookies are bound to the domain, localStorage to the origin), so for another host export the logins from sessions signed in on that host. Never commit `playwright/.auth/`.

  ```sh
  BASE_URL=https://staging.example.com npx playwright test
  ```

### Setup

1. In SessionForge, open Settings (gear icon or `Cmd/Ctrl+,`) → MCP Server / Agent Bridge and turn on **Enable MCP server**.
2. Click **Copy export line** and add it to `~/.bashrc` or `~/.zshrc`:
   ```sh
   export SESSIONFORGE_TOKEN='sfa_…'
   ```
3. Add the server to your editor (the panel shows the same snippets with your real port and path):

   **Cursor**: `.cursor/mcp.json` in a project, or `~/.cursor/mcp.json` for all projects:
   ```json
   {
     "mcpServers": {
       "sessionforge": {
         "url": "http://127.0.0.1:34568/mcp",
         "headers": {
           "Authorization": "Bearer ${env:SESSIONFORGE_TOKEN}"
         }
       }
     }
   }
   ```

   **Codex** (CLI, VS Code extension and app share it): `~/.codex/config.toml`:
   ```toml
   [mcp_servers.sessionforge]
   url = "http://127.0.0.1:34568/mcp"
   bearer_token_env_var = "SESSIONFORGE_TOKEN"
   ```

   **Claude Code**: run once in a terminal. Keep the single quotes: they store `${SESSIONFORGE_TOKEN}` literally, and Claude Code fills it in from your environment when it connects, so the token never lands in `~/.claude.json`.
   ```sh
   claude mcp add --transport http --scope user sessionforge http://127.0.0.1:34568/mcp --header 'Authorization: Bearer ${SESSIONFORGE_TOKEN}'
   ```
4. Restart the editor from a shell that has `SESSIONFORGE_TOKEN` (or log out and in, since desktop-launched editors read the login environment). Start Claude Code from such a shell too.
5. Check that the tools are listed: Cursor → Settings → MCP; Codex → `codex mcp list`, or `/mcp` in the chat; Claude Code → `claude mcp list` (should say "✔ Connected"), or `/mcp` in a session.
6. Optional: give your agent the rules in [docs/agents/sessionforge.md](docs/agents/sessionforge.md) (a Cursor rule, and a section for `AGENTS.md` or Claude Code's `CLAUDE.md`).
### Approvals in your editor
Each editor decides on its own whether to ask before it runs an MCP tool. Settings (`Cmd/Ctrl+,`) → Agent Bridge → Editors → **Approvals** offers three presets per editor: **Ask every time**, **Auto-run read-only tools** (recommended: `list_sessions`, `snapshot`, `wait_for`, `assert`, `screenshot`, `console_logs`, `network_log`, `get_layout`, `export_playwright_test`, taken from the tools' `readOnlyHint` annotations) and **Auto-run all SessionForge tools** (for sessions you deliberately set to Control). Each preset shows the exact text to paste, and **Apply** edits the file for you after showing a preview: it makes a `<file>.bak-YYYYMMDD-HHmmss` backup, changes only SessionForge entries, keeps comments, and never writes the token. SessionForge's own limits (Hidden/Read/Control, read-only production sessions, Stop) apply whatever you choose.
- **Cursor**: `~/.cursor/permissions.json`, `mcpAllowlist` entries `sessionforge:<tool>` or `sessionforge:*`. Once this key exists, Cursor uses it *instead of* the MCP allowlist in Cursor Settings, so tools you allowed there for other servers (Figma, Notion and so on) ask again until you add them to the file. The allowlist only applies in Run Mode **Allowlist** or **Auto-review** (Cursor Settings → Agents → Approvals & Execution).
- **Claude Code**: `~/.claude/settings.json`, `permissions.allow` entries `mcp__sessionforge__<tool>` or `mcp__sessionforge__*` (no parentheses: Claude Code skips `mcp__…(…)` rules). Claude Code reloads the file by itself. An `ask` or `deny` rule that matches SessionForge (for example `mcp__*`) wins over `allow`; the panel then shows **Custom**.
- **Codex** (CLI, IDE extension, app): `default_tools_approval_mode` in your `[mcp_servers.sessionforge]` table of `~/.codex/config.toml`: `"prompt"` asks every time, `"approve"` never asks, and no key is the Codex default (read-only tools run, others ask). Restart Codex afterwards. A top-level `approval_policy = "never"` makes Codex refuse tools that would need approval, and per-tool `[mcp_servers.sessionforge.tools.<tool>]` `approval_mode` entries win over the server default (Apply refuses to edit those; edit them by hand).

### stdio alternative

Some setups prefer a command over a URL. `bin/sessionforge-mcp.mjs` is a dependency-free bridge (Node 18 or later) that forwards to the running app; its path is shown in the panel (packaged builds keep it in `resources/bin/`).

```json
{
  "mcpServers": {
    "sessionforge": {
      "type": "stdio",
      "command": "node",
      "args": [
        "<path>/sessionforge-mcp.mjs"
      ],
      "env": {
        "SESSIONFORGE_TOKEN": "${env:SESSIONFORGE_TOKEN}"
      }
    }
  }
}
```

```toml
[mcp_servers.sessionforge]
command = "node"
args = ["<path>/sessionforge-mcp.mjs"]
env_vars = ["SESSIONFORGE_TOKEN"]
```

Claude Code (remove an HTTP entry first with `claude mcp remove sessionforge`; the name must come before `--env`):
```sh
claude mcp add sessionforge --transport stdio --scope user --env 'SESSIONFORGE_TOKEN=${SESSIONFORGE_TOKEN}' -- node '<path>/sessionforge-mcp.mjs'
```

Without Node installed, run the bridge with the SessionForge executable itself: use the executable as `command` and add `ELECTRON_RUN_AS_NODE=1` to the server's environment. This relies on Electron's `RunAsNode` fuse, which electron-builder leaves enabled by default.

### Security

- Off by default. Nothing listens until you turn it on.
- Listens on 127.0.0.1 only, accepts only `127.0.0.1`/`localhost` `Host` headers, and refuses every request that carries an `Origin` header, so web pages cannot reach it.
- Every request needs a 256-bit bearer token, stored encrypted with the OS keyring (rotate it in the panel; old clients get 401).
- Per-session access: Hidden, Read or Control. New sessions start at Read. Hidden sessions are not listed and cannot be addressed.
- Production sessions are read-only for agents unless you type the session name to confirm; that lasts until SessionForge restarts.
- The session's URL guards apply to agent navigation, requests, redirects and popups. Agents can never call SessionForge's own import or MCP server.
- A "🤖 Agent" badge and a **Stop** button appear in the header of the pane an agent is using; Stop sets the session back to Read and ends the running call. An activity log in the panel lists every call.
- Cookie, Set-Cookie, Authorization and other secret headers, query parameters and JSON keys are redacted in results and the log; page content is wrapped and labelled as untrusted; calls are rate limited.
- There is no eval, CDP or shell tool, and no tool reads files or takes a file path. The only files SessionForge writes are ones you save in a Save dialog (Playwright logins, test reports, specs). A login file you export is plain text; any program with file access, including your coding agent, can read it.
- Production sessions can never be exported as Playwright logins, not even after you confirmed control.

### What's new in 0.2.2

- `send_request_as` returns the first 1000 characters of each body by default (was 4000). A cut body has `body_truncated`, `body_chars` and a `body_note` saying to pass a larger `max_body_chars` (up to 100000).
- Shorter tool descriptions: the tool list your editor loads is 16% smaller (18,899 → 15,917 bytes). Tool names, parameters and behaviour are unchanged.
- The homepage's Test report and Settings → Sessions shots are cropped so their text is readable side by side.

### What's new in 0.2.1

- Session names are unique, ignoring case: a new session with a taken name gets " 2", renaming to a taken name is refused, and duplicates from older versions get " 2" on the first start.
- `list_sessions` returns `sessionforge_version` and `tool_count`, so you can tell when your editor still has an older tool list (see [Upgrading](#upgrading)).
- `export_playwright_test` writes steps in the order the agent made the calls, also when calls in two sessions overlap. It is marked beta.
- `set_layout` needs control only for panes it changes, and pane errors name the pane and the session.
- GitHub issue forms for bug reports, install problems and feature requests.

### What's new in 0.2.0

- Three tools: `assert` (PASS/FAIL with a screenshot), `export_playwright_test` (the agent's run as a Playwright spec) and `export_storage_state` (a session's login as a storageState file, after you confirm and pick the file).
- In the app: **Export for Playwright…** in Settings → Sessions and in the session bar's right-click menu; the **Test report** card with CSV export and the **Playwright test** card in Settings → Agent Bridge → Activity.
- Agent rules for "verify as every role before saying done" and "hand off a test" in [docs/agents/sessionforge.md](./docs/agents/sessionforge.md).
- Re-apply the read-only preset to auto-run `assert` and `export_playwright_test`.

### Upgrading

After updating SessionForge, restart your editor or toggle the SessionForge MCP server so it reloads the tool list. Editors cache the tool list of a connection, so a new tool such as `assert` stays hidden until then.

`list_sessions` returns `sessionforge_version` and `tool_count`; if they don't match the version in Settings → About or the [Tools](#tools) table, reconnect.

### Troubleshooting

- **Port in use**: another SessionForge (or app) has port 34568. Quit it, or set `SESSIONFORGE_MCP_PORT`, then toggle the bridge off and on.
- **401 after rotating the token**: copy the new export line, update your shell profile and restart the editor.
- **"SessionForge is not running, or the Agent Bridge is turned off"** from the stdio bridge: start SessionForge and enable Settings → MCP Server / Agent Bridge.
- **`ui_busy`**: Settings, a dialog or a notification covers the panes; input tools pause until it closes. Read tools keep working.

## Keyboard Shortcuts

Shortcuts work both in the SessionForge toolbar and inside pages, and act on the focused pane. `Cmd` on macOS, `Ctrl` elsewhere; `Ctrl+Tab` is `Ctrl` on every OS. A combination with extra modifiers (for example `Ctrl+Shift+K`) goes to the page.

| Shortcut | Action |
|---|---|
| `Cmd/Ctrl+K` | Command palette |
| `Cmd/Ctrl+,` | Open Settings |
| `Cmd/Ctrl+T` | New tab |
| `Cmd/Ctrl+W` | Close tab |
| `Cmd/Ctrl+Shift+T` | Reopen closed tab or session |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Cmd/Ctrl+1`–`4` | Focus pane 1–4 |
| `Cmd/Ctrl+L` | Focus address bar |
| `Cmd/Ctrl+R`, `F5` | Reload |
| `Cmd/Ctrl+Shift+R`, `Shift+F5` | Hard reload (ignore cache) |
| `Alt+Left` / `Alt+Right` | Back / forward |
| `Escape` | Stop loading (while a page loads; otherwise the page gets it) |
| `F12`, `Cmd/Ctrl+Shift+I` | Toggle DevTools |
| `Cmd/Ctrl+Shift+J` | DevTools console |
| `Cmd/Ctrl+Shift+C` | Inspect element |
| `Cmd/Ctrl+U` | View page source |

The SessionForge window's own DevTools are in the menu (press `Alt`, then View → Toggle Developer Tools).

## Development

```bash
# Clone the repo
git clone https://github.com/Hamzasohail123/sessionforge.git
cd sessionforge

# Install dependencies and build the native SQLite module for Electron
npm install
npm run rebuild:native

# Run in development mode
npm run electron:dev

# Build an installer for the current OS (output in release/)
npm run package
```

See [DEVELOPMENT.md](./DEVELOPMENT.md) for prerequisites and platform notes.

### Tests

```bash
npm run test:e2e
```

This builds the app and runs the Playwright suite: unit specs (`e2e/unit/`) and Electron end-to-end specs (`e2e/*.spec.ts`). The e2e specs open real windows on your display, use a temporary profile and import port, and load pages only from a local test server; the `example.com` and Google checks are skipped when offline. Screenshots go to `test-artifacts/screenshots/`. Run the unit specs alone with `npx playwright test --project=unit`.

The Google sign-in specs never contact Google. Two test-only variables, read only when `SESSIONFORGE_E2E=1`, stand in for it: `SESSIONFORGE_TEST_GOOGLE_ORIGIN` (`http://127.0.0.1:<port>` or `http://localhost:<port>`) is matched like `https://accounts.google.com`, and `SESSIONFORGE_TEST_BROWSER_LOG` (an absolute path) receives the URL "Sign in with Chrome" would open instead of starting a browser. Outside e2e runs both are ignored, and production matching stays exactly `https://accounts.google.com`.
The first-run tour never auto-starts in e2e runs, so other specs don't have to dismiss it. `SESSIONFORGE_TEST_TOUR=1` (read only when `SESSIONFORGE_E2E=1`) lets it auto-start for a new profile, as `e2e/onboarding-tour.spec.ts` does.

See [CONTRIBUTING.md](./CONTRIBUTING.md) for details.

## Architecture

SessionForge is built with:

- **Electron** – Desktop framework with full Chromium
- **React + TypeScript** – UI layer
- **SQLite** – Local metadata storage (WAL mode)
- **Chromium Partitions** – Isolated storage per session

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full design.

## Known limitations

- **Google sign-in inside SessionForge is blocked by Google.** Use **Sign in with Chrome** in the banner (two clicks with the extension, see [Signing in with Google](#signing-in-with-google)). Logins kept in localStorage or IndexedDB are not carried by that hand-off; some Google sessions may be bound to the device in Chrome and could sign out after import (unverified).
- **The macOS build is not notarized.** It is ad-hoc signed only (no Apple Developer account yet), so the first launch needs the steps in [Installation](#prebuilt-downloads). The Windows installer is unsigned (SmartScreen → More info → Run anyway). Running from source avoids both.
- **Agent Bridge is new.** The MCP server first shipped in v0.1.0. It has no arbitrary JavaScript, file uploads, downloads or cross-origin iframe support, and it is off by default.
- **Playwright export limits.** localStorage is exported only from the session's open tabs. Production sessions can't be exported. Generated locators may need review on unusual markup. Text checks on content inside web components or iframes may need editing in the spec. `assert` and `wait_for` `url_contains` match the redacted URL in SessionForge but the real URL in the spec, so the two can disagree when the text names a redacted query value. Exported specs run in Playwright's Chromium, not in SessionForge.
- **Most testing so far has been on Linux.** CI runs the end-to-end suite on Linux and macOS. On Windows it runs only the typecheck and unit specs, so expect rough edges there.

## Roadmap

Done in 0.2.0: Playwright hand-off (storageState export, `assert` with a Test report, agent run → spec).

Next up, in order (details in [ROADMAP.md](./ROADMAP.md)):

- **M2 Network log and request rules**: a network drawer per session, header/block/redirect rules, Copy as cURL.
- **M3 "Send as…" panel**: send one request as several sessions and compare the answers.
- **M4 Device emulation per pane**: device presets and throttling, also as an agent tool.
- **M5 Launch kit**: signed and notarized builds once there is traction.

## Support

- **Bugs**: [Open an issue](https://github.com/Hamzasohail123/sessionforge/issues)
- **Discussions**: [GitHub Discussions](https://github.com/Hamzasohail123/sessionforge/discussions)
- **Security**: See [SECURITY.md](./SECURITY.md)

## Contributing

We welcome contributions! See [CONTRIBUTING.md](./CONTRIBUTING.md) for:
- How to set up your dev environment
- Code style and commit conventions
- How to run tests
- PR review process

## License

Apache-2.0. See [LICENSE](./LICENSE).

> **Promise:** Every feature of the SessionForge desktop app is and will stay open source under Apache-2.0. There is no paid "pro" version of the local app.

---

**Made for developers and QA engineers who need to test as multiple users.**

If you find SessionForge useful, please ⭐ star the repo and share it with your team.
