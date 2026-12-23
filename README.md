<p align="center">
  <a href="https://github.com/Hamzasohail123/sessionforge/releases/latest">
    <img src="./docs/assets/readme-banner.png" alt="SessionForge: every role, one window" width="100%">
  </a>
</p>

<h1 align="center">SessionForge</h1>

<div align="center">

**Chrome profiles meet Playwright: test logged-in roles side by side, then export the run to CI.**

[![CI](https://github.com/Hamzasohail123/sessionforge/actions/workflows/ci.yml/badge.svg)](https://github.com/Hamzasohail123/sessionforge/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Hamzasohail123/sessionforge?include_prereleases)](https://github.com/Hamzasohail123/sessionforge/releases)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)
[![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey)](#prebuilt-downloads)

**[Download](https://github.com/Hamzasohail123/sessionforge/releases/latest)** · **[Documentation](https://hamzasohail123.github.io/sessionforge/docs/)**

[Website](https://hamzasohail123.github.io/sessionforge/) · [Chrome extension](https://chromewebstore.google.com/detail/sessionforge-import/ofdnckgaoffbablejmfimchoifdlhjbf) · [MCP setup](https://hamzasohail123.github.io/sessionforge/docs/mcp-setup/) · [Agent guide](./docs/agents/sessionforge.md) · [Roadmap](./ROADMAP.md) · [Contributing](./CONTRIBUTING.md)

</div>

SessionForge is a free, open-source desktop browser for developers and QA engineers. It keeps each role in an isolated session and connects those sessions to coding agents through a local MCP server.

## Demo

![SessionForge demo showing an agent test Admin and Customer, record a failed role check, export the run to Playwright, and pass after the app is fixed](./docs/release/demo.gif)

Try the same three-role flow in the [RBAC demo app](./examples/rbac-demo/README.md).

## Why SessionForge?

| Capability | Chrome profiles | Playwright | SessionForge |
|---|---|---|---|
| Persistent real logins | ✓ | storageState | ✓ |
| Roles side by side | Separate windows | — | Up to four |
| Agent checks + evidence | — | Test output | PASS/FAIL + shots |
| CI execution | — | ✓ | Hands off to Playwright |

Chrome profiles remain useful for manual signed-in browsing. Playwright remains the test runner for CI. SessionForge provides interactive logged-in sessions, then hands the generated spec and storageState files to Playwright.

## Workflow

```mermaid
flowchart LR
  A[Log in once] --> B[Test Admin, Customer, and Guest side by side]
  B --> C[Agent asserts and records evidence]
  C --> D[Export storageState and .spec.ts]
  D --> E[Playwright CI]
```

Log in once, test each role side by side, record assertions and evidence, export the logins and spec, then run the test in Playwright CI.

## What you get

- **Isolated sessions.** Each session has separate cookies, storage, and cache.

- **Split view.** View up to four roles at once in columns, rows, or a grid.

- **Chrome import.** Send the current Chrome login to SessionForge with one click.

- **MCP Server / Agent Bridge.** Connect Cursor, Codex, Claude Code, or another MCP client to your sessions.

- **Checks with evidence.** Get PASS or FAIL with a screenshot, then export the report and screenshots as CSV.

- **Playwright hand-off.** Export each login as storageState and turn the agent run into a `.spec.ts`.

> SessionForge has no account, cloud sync, analytics, crash reporting, or telemetry. Its optional update check asks GitHub for the latest release at most once a day and can be disabled.

## Quick start

Choose a release download or run the app from source. Full platform instructions are in the [install guide](https://hamzasohail123.github.io/sessionforge/docs/install/).

## Prebuilt downloads

Download the file for your system from [GitHub Releases](https://github.com/Hamzasohail123/sessionforge/releases/latest).

| System | File |
|---|---|
| macOS Apple Silicon | `mac-arm64.dmg` |
| macOS Intel | `mac-x64.dmg` |
| Windows 10/11 x64 | `win-x64-setup.exe` |
| Debian/Ubuntu x64 | `linux-amd64.deb` |
| Other Linux x64 | `linux-x86_64.AppImage` |

Release names start with `SessionForge-<version>-`. Every release includes `SHA256SUMS.txt`.

> macOS builds are ad-hoc signed but not notarized. Windows builds are unsigned. Follow the [first-launch instructions](https://hamzasohail123.github.io/sessionforge/docs/install/) and the Linux sandbox guidance in the install guide.

### Run from source

You need Node.js 20 or 22, npm, and git.

```bash
git clone https://github.com/Hamzasohail123/sessionforge && cd sessionforge
npm install
npm run rebuild:native
npm run electron:dev
```

See [Installation](https://hamzasohail123.github.io/sessionforge/docs/install/) for native build prerequisites and [DEVELOPMENT.md](./DEVELOPMENT.md) for the development setup.

## Test roles side by side

1. Create a session for the first role, such as Admin.

2. Open your app and sign in normally.

3. Add sessions for Customer, Guest, or other roles.

4. Choose a split layout and place each role in a pane.

5. Focus a pane before using its session, tabs, or address bar.

Layouts and pane contents return on the next start. The [documentation](https://hamzasohail123.github.io/sessionforge/docs/) covers session management and split view in detail.

Use Development or Staging sessions for agent-controlled checks.

Production sessions keep agent access read-only until you type the session name to confirm control.

## Import a Chrome login

Install [SessionForge Import from the Chrome Web Store](https://chromewebstore.google.com/detail/sessionforge-import/ofdnckgaoffbablejmfimchoifdlhjbf). With SessionForge running, open a signed-in Chrome tab, click the extension, and choose **Send to SessionForge**. Chrome asks you to allow that site before the extension reads it.

The extension has no access to websites at install. It reads cookies and current-origin localStorage only after you click Send, then sends them to SessionForge on `127.0.0.1`.

For Google accounts, use the targeted **Sign in with Chrome** flow. Keep separate Google accounts in separate Chrome profiles. Read the [extension guide](./chrome-extension/README.md) and [Google sign-in guide](https://hamzasohail123.github.io/sessionforge/docs/google-sign-in/) for details.

## Connect your coding agent

1. Open **Settings → MCP Server / Agent Bridge** and enable the MCP server.
2. Copy the export line from the panel to set `SESSIONFORGE_TOKEN` in your environment.
3. Follow the setup for [Cursor](https://hamzasohail123.github.io/sessionforge/docs/mcp-setup/#cursor), [Codex](https://hamzasohail123.github.io/sessionforge/docs/mcp-setup/#codex), or [Claude Code](https://hamzasohail123.github.io/sessionforge/docs/mcp-setup/#claude-code), then reconnect and check the tool list.

The bridge is optional and has no built-in AI. Your MCP client drives it. See the [MCP overview](https://hamzasohail123.github.io/sessionforge/docs/mcp/) and [agent guide](./docs/agents/sessionforge.md).

## Playwright hand-off

<p align="center">
  <img src="./site/assets/shots/handoff-activity-modal-1x.webp" alt="SessionForge Activity view showing the Test report and Playwright test export card" width="720">
</p>

- **Logins:** Use **Settings → Sessions → Export for Playwright…** or right-click a session. Each role gets a storageState file.
- **Evidence:** Open **Settings → MCP Server → Activity → Test report** to review checks and export CSV with screenshots.
- **Spec:** Open **Settings → MCP Server → Activity → Playwright test**, or call `export_playwright_test`. **Beta:** review generated locators and step order.

StorageState files contain live cookies and tokens in plaintext and only work for the host they came from. Never commit `playwright/.auth/` or any exported auth file. Read the [hand-off guide](https://hamzasohail123.github.io/sessionforge/docs/mcp-tools/#exported-playwright-specs) and [Playwright authentication guide](https://playwright.dev/docs/auth).

## Security defaults

| Default | Protection |
|---|---|
| Bridge | Off until enabled |
| Network | `127.0.0.1` only; rejects Origin requests |
| Authentication | 256-bit bearer token in the OS keyring |
| Session access | Hidden, Read, or Control; new sessions use Read |
| Production | Read-only until its name is typed; resets on restart |
| Production exports | Never allowed |
| Sensitive data | Secrets redacted; page content marked untrusted |
| Stop | Returns the session to Read and ends the call |

Read the [MCP security model](https://hamzasohail123.github.io/sessionforge/docs/mcp-security/) and the project [security policy](./SECURITY.md).

## Known limits

- Google blocks sign-in inside embedded browsers. Use **Sign in with Chrome** and the extension. See [Google sign-in](https://hamzasohail123.github.io/sessionforge/docs/google-sign-in/).

- macOS builds are not notarized, and Windows builds are unsigned. See [Install](https://hamzasohail123.github.io/sessionforge/docs/install/).

- Agent Bridge cannot inspect cross-origin iframes or closed shadow DOM. DOM snapshots do not interpret canvas pixels. It exposes no arbitrary JavaScript/eval, file upload/download, or CDP tool.

- StorageState contains plaintext credentials. LocalStorage comes only from open tabs, and exports are host-bound. Never commit exported auth files.

- Generated specs are beta. Review their locators and step order before relying on them.

See [MCP troubleshooting](https://hamzasohail123.github.io/sessionforge/docs/mcp-troubleshooting/), [extension troubleshooting](https://hamzasohail123.github.io/sessionforge/docs/extension-troubleshooting/), and the [privacy policy](https://hamzasohail123.github.io/sessionforge/docs/privacy/) for details.

## MCP Tools

The bridge ships these 20 tools. The [tools documentation](https://hamzasohail123.github.io/sessionforge/docs/mcp-tools/) covers parameters, responses, and examples.

| Tool | Access | Purpose |
|---|---|---|
| `list_sessions` | Read | List available sessions and tabs. |
| `open` | Control | Open a URL in a session. |
| `navigate` | Control | Navigate a session tab. |
| `back` | Control | Go back in tab history. |
| `reload` | Control | Reload a tab. |
| `snapshot` | Read | Read a compact page outline. |
| `click` | Control | Click an element. |
| `type` | Control | Type into a field. |
| `select` | Control | Select an option. |
| `press` | Control | Press a key. |
| `wait_for` | Read | Wait for page state. |
| `assert` | Read | Return PASS/FAIL with a screenshot. |
| `screenshot` | Read | Capture one tab or all panes. |
| `console_logs` | Read | Read captured console messages. |
| `network_log` | Read | Read redacted request records. |
| `send_request_as` | Read for safe methods; Control otherwise | Compare a request across sessions. |
| `get_layout` | Read | Read pane layout and focus. |
| `set_layout` | Control | Change panes and focus. |
| `export_storage_state` | Control | Save a confirmed non-production login. |
| `export_playwright_test` | Read | **Beta.** Generate a `.spec.ts` for review. |

## Keyboard Shortcuts

`Cmd` applies on macOS and `Ctrl` elsewhere. See the [keyboard shortcut guide](https://hamzasohail123.github.io/sessionforge/docs/keyboard-shortcuts/).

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

## Development and support

Development setup, architecture, and release instructions live in [DEVELOPMENT.md](./DEVELOPMENT.md). Run the main checks before opening a pull request:

```bash
npm run typecheck
npx playwright test --project=unit
npm run test:e2e
```

Never commit cookies, tokens, storageState files, `playwright/.auth/`, or other exported authentication material.

- [Contributing guide](./CONTRIBUTING.md)

- [Issues](https://github.com/Hamzasohail123/sessionforge/issues) and [discussions](https://github.com/Hamzasohail123/sessionforge/discussions)

- [Roadmap](./ROADMAP.md) and [releases](https://github.com/Hamzasohail123/sessionforge/releases)

- [Security policy](./SECURITY.md)

- [Apache-2.0 license](./LICENSE)

To hear about releases, use **GitHub → Watch → Custom → Releases** or enable **Settings → General → Check for updates** in SessionForge.
