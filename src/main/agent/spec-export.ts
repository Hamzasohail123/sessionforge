// Recorded agent steps → a Playwright .spec.ts (launch design §4.2, impl-plan finding 2). Pure.
// Every page or agent string is emitted only through lit(); comments hold SessionForge-built text and
// session names, with line breaks removed and "<" replaced, so no input can break out of a literal.
import type { LocatorDescriptor } from './page-scripts'
import type { RecordedStep } from './run-recorder'
import { sessionSlug } from '../storage-state'
import { stripUnsafeChars } from './untrusted'

export interface SpecSession {
  id: string
  name: string
  env: string
}

export interface BuildSpecInput {
  steps: RecordedStep[]
  testName: string
  sessions: SpecSession[]
  /** The recorder dropped its oldest steps (300-step cap) */
  droppedOldest?: boolean
  /** Header date (tests pass a fixed one) */
  date?: Date
}

export interface BuiltSpec {
  code: string
  storageStateFiles: Array<{ session: string; file: string }>
  envVars: string[]
  /** Statements emitted directly into the test(...) callback body (comments are not statements) */
  statementCount: number
}

export const SPEC_MAX_CHARS = 200_000

const FRAGILE = 'TODO: fragile locator, no unique test id, role, label or text'
const FRAGILE_MANY = 'TODO: fragile locator; it matched several elements, .first() keeps the first like SessionForge did'
const IN_FRAME = 'TODO: element is inside an iframe; wrap with page.frameLocator(...)'
const AGENT_SELECTOR = 'TODO: selector from the agent; may match several elements'

/** A JS string literal: JSON plus escaped U+2028/U+2029, and "<" as \u003c (no tag-like text in the source). */
export function lit(s: string): string {
  return JSON.stringify(String(s)).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029').replace(/</g, '\\u003c')
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
}

/** A // comment line: no line breaks or format characters, "<" shown as ‹. */
function comment(s: string): string {
  return '// ' + stripUnsafeChars(s.replace(/[\r\n\u2028\u2029]+/g, ' ')).replace(/</g, '‹')
}

const RESERVED = new Set(
  (
    'break case catch class const continue debugger default delete do else enum export extends false finally for function ' +
    'if import in instanceof new null return super switch this throw true try typeof var void while with yield let static ' +
    'implements interface package private protected public await async of arguments eval undefined NaN Infinity ' +
    'browser context page test expect process baseURL'
  ).split(' ')
)

/** camelCase of a slug; prefixed with s when it starts with a digit or is reserved. */
export function identifierFor(slug: string): string {
  const parts = slug.split('-').filter(Boolean)
  let id = parts.map((p, i) => (i === 0 ? p : p[0].toUpperCase() + p.slice(1))).join('') || 'session'
  if (/^\d/.test(id) || RESERVED.has(id)) id = 's' + id[0].toUpperCase() + id.slice(1)
  return id
}

export function envName(slug: string): string {
  return 'SF_' + slug.toUpperCase().replace(/[^A-Z0-9]/g, '_') + '_PASSWORD'
}

/** First free name: base, then base + sep + 2, 3, … */
function dedupe(base: string, used: Set<string>, sep: string): string {
  let name = base
  for (let n = 2; used.has(name); n++) name = `${base}${sep}${n}`
  used.add(name)
  return name
}

export interface ChosenLocator {
  /** null: no locator at all (the step becomes a TODO comment) */
  expr: string | null
  todo: string[]
}

/** The first unique candidate, else the css fallback, else the agent's selector (finding 2). */
export function chooseLocator(p: string, loc?: LocatorDescriptor, selector?: string): ChosenLocator {
  if (loc && !loc.inFrame) {
    const t = loc.testId
    if (t && t.count === 1) {
      return {
        expr:
          t.attr === 'data-testid'
            ? `${p}.getByTestId(${lit(t.value)})`
            : `${p}.locator(${lit(`[${t.attr}=${JSON.stringify(t.value)}]`)})`,
        todo: []
      }
    }
    if (loc.role && loc.role.count === 1 && /^[a-z]+$/.test(loc.role.role)) {
      return { expr: `${p}.getByRole(${lit(loc.role.role)}, { name: ${lit(loc.role.name)}, exact: true })`, todo: [] }
    }
    if (loc.label && loc.label.count === 1) return { expr: `${p}.getByLabel(${lit(loc.label.text)}, { exact: true })`, todo: [] }
    if (loc.placeholder && loc.placeholder.count === 1) {
      return { expr: `${p}.getByPlaceholder(${lit(loc.placeholder.text)}, { exact: true })`, todo: [] }
    }
    if (loc.text && loc.text.count === 1) return { expr: `${p}.getByText(${lit(loc.text.text)}, { exact: true })`, todo: [] }
  }
  if (loc && loc.css !== undefined) {
    const todo = loc.inFrame ? [IN_FRAME] : []
    if (loc.cssCount === 1) return { expr: `${p}.locator(${lit(loc.css)})`, todo: [...todo, FRAGILE] }
    return { expr: `${p}.locator(${lit(loc.css)}).first()`, todo: [...todo, FRAGILE_MANY] }
  }
  if (selector !== undefined) return { expr: `${p}.locator(${lit(selector)}).first()`, todo: [AGENT_SELECTOR] }
  return { expr: null, todo: [] }
}

const isWebUrl = (u: string) => /^https?:\/\//i.test(u)

function parseUrl(u: string): URL | null {
  try {
    return new URL(u)
  } catch {
    return null
  }
}

/** The order the agent made the calls in (call start), then commit order within a call. */
const byRecordedOrder = (a: RecordedStep, b: RecordedStep) => a.callSeq - b.callSeq || a.seq - b.seq

/** The URL the spec will goto for this step, if any (same rules as the emitters in buildSpec). */
function gotoTarget(st: RecordedStep, firstOnTab: boolean): string | undefined {
  if (st.kind === 'open' || st.kind === 'navigate') return st.url ?? st.pageUrl
  if (!firstOnTab) return undefined
  return st.kind === 'back' && st.url !== undefined ? st.url : st.pageUrl
}

/** Web origins of every goto target, in first-use order, with how often each is used. */
function gotoOrigins(steps: RecordedStep[]): Map<string, number> {
  const counts = new Map<string, number>()
  const seen = new Set<string>()
  for (const st of [...steps].sort(byRecordedOrder)) {
    const first = !seen.has(st.tabId)
    seen.add(st.tabId)
    const u = gotoTarget(st, first)
    if (u === undefined || !isWebUrl(u)) continue
    const origin = parseUrl(u)?.origin
    if (origin && origin !== 'null') counts.set(origin, (counts.get(origin) ?? 0) + 1)
  }
  return counts
}

/** The origin most goto targets use (a tie goes to the one used first); null without web URLs. */
export function chooseBaseOrigin(steps: RecordedStep[]): string | null {
  let best: string | null = null
  let bestN = 0
  for (const [origin, n] of gotoOrigins(steps)) {
    if (n > bestN) {
      best = origin
      bestN = n
    }
  }
  return best
}

/** pathname + search + hash when u is on the base origin and has no credentials, else null. */
function relativeTo(base: string | null, u: string): string | null {
  if (!base || !isWebUrl(u)) return null
  const p = parseUrl(u)
  if (!p || p.origin !== base || p.username || p.password) return null
  return p.pathname + p.search + p.hash
}

const ELEMENT_MATCHER: Record<string, string> = {
  visible: '.toBeVisible()',
  hidden: '.toBeHidden()',
  enabled: '.toBeEnabled()',
  disabled: '.toBeDisabled()',
  checked: '.toBeChecked()',
  unchecked: '.not.toBeChecked()'
}

interface SessionInfo {
  id: string
  name: string
  env: string
  slug: string
  file: string
  ident: string
  password?: string
  tabs: number
}

export function buildSpec(input: BuildSpecInput): BuiltSpec {
  const steps = [...input.steps].sort(byRecordedOrder)
  const known = new Map(input.sessions.map((s) => [s.id, s]))

  // Sessions in first-use order, with de-duplicated slugs, files and identifiers
  const sessions = new Map<string, SessionInfo>()
  const slugs = new Set<string>()
  const idents = new Set<string>()
  for (const st of steps) {
    if (sessions.has(st.sessionId)) continue
    const k = known.get(st.sessionId)
    const name = k?.name ?? st.sessionName
    const slugBase = sessionSlug(name)
    const slug = dedupe(slugBase, slugs, '-')
    sessions.set(st.sessionId, {
      id: st.sessionId,
      name,
      env: k?.env ?? 'local',
      slug: slugBase,
      file: `playwright/.auth/${slug}.json`,
      ident: dedupe(identifierFor(slug), idents, ''),
      tabs: 0
    })
  }
  const multi = sessions.size > 1
  const base = chooseBaseOrigin(steps)
  const otherOrigins = [...gotoOrigins(steps).keys()].filter((o) => o !== base)

  const envNames = new Set<string>()
  const envHints: Array<{ name: string; hint: string }> = []
  const envRef = (name: string) => `process.env[${JSON.stringify(name)}]!`
  let urlN = 0
  let secretN = 0
  const urlExpr = (u: string, hadSecret: boolean) => {
    const rel = relativeTo(base, u)
    if (!hadSecret) return lit(rel ?? u)
    const name = dedupe(`SF_URL_${++urlN}`, envNames, '_')
    const path = rel === null ? '' : `; a path such as ${parseUrl(u)!.pathname}?… works too and follows baseURL`
    envHints.push({ name, hint: `URL with a secret, redacted: ${u}${path}` })
    return envRef(name)
  }
  const passwordEnv = (s: SessionInfo) => {
    if (!s.password) {
      s.password = dedupe(envName(s.slug), envNames, '_')
      envHints.push({ name: s.password, hint: `password typed in session ${s.name}` })
    }
    return envRef(s.password)
  }
  const secretEnv = (s: SessionInfo) => {
    const name = dedupe(`SF_SECRET_${++secretN}`, envNames, '_')
    envHints.push({ name, hint: `redacted text typed in session ${s.name}` })
    return envRef(name)
  }
  const secretValue = (s: SessionInfo, st: RecordedStep, plain: string | undefined) =>
    st.secret === 'password' ? passwordEnv(s) : st.secret === 'redacted' ? secretEnv(s) : lit(plain ?? '')

  const body: string[] = []
  let statementCount = 0
  const stmt = (s: string) => {
    body.push('  ' + s)
    statementCount++
  }
  const note = (s: string) => body.push('  ' + comment(s))

  const startedSessions = new Set<string>()
  const pages = new Map<string, string>()
  const pageNames = new Set<string>(['page', 'context', 'browser', 'baseURL', ...idents])
  let usesContext = false
  let hasUrlCheck = false

  const pageFor = (st: RecordedStep, s: SessionInfo): string => {
    const existing = pages.get(st.tabId)
    if (existing) return existing
    if (multi && !startedSessions.has(s.id)) {
      startedSessions.add(s.id)
      stmt(`const ${s.ident} = await browser.newContext({ ${base ? 'baseURL, ' : ''}storageState: ${lit(s.file)} })`)
    }
    let p: string
    if (multi) {
      p = dedupe(`${s.ident}Page${s.tabs === 0 ? '' : s.tabs + 1}`, pageNames, '_')
      stmt(`const ${p} = await ${s.ident}.newPage()`)
    } else if (s.tabs === 0) {
      p = 'page'
    } else {
      p = dedupe(`page${s.tabs + 1}`, pageNames, '_')
      usesContext = true
      stmt(`const ${p} = await context.newPage()`)
    }
    s.tabs++
    pages.set(st.tabId, p)
    return p
  }

  const located = (p: string, st: RecordedStep): string | null => {
    const c = chooseLocator(p, st.loc, st.selector)
    for (const t of c.todo) note(t)
    if (c.expr === null) {
      note(`TODO: SessionForge had no locator for ref ${st.ref ?? '?'} (element was gone); add a check here`)
    }
    return c.expr
  }

  const textCheck = (p: string, t: string, absent: boolean) =>
    stmt(`await expect(${p}.locator("body"))${absent ? '.not' : ''}.toContainText(${lit(t)}, { useInnerText: true })`)
  const urlCheck = (p: string, x: string, absent: boolean) => {
    hasUrlCheck = true
    if (base && x.startsWith(base) && /^[/?#]/.test(x.slice(base.length))) {
      note('SessionForge: origin removed from this URL check so it follows BASE_URL')
      x = x.slice(base.length)
    }
    stmt(`await expect(${p})${absent ? '.not' : ''}.toHaveURL(new RegExp(${lit(escapeRegExp(x))}))`)
  }
  const keyCombo = (st: RecordedStep) => {
    const mods = st.modifiers ?? []
    return [...['Control', 'Meta', 'Shift'].filter((m) => mods.includes(m)), st.key ?? ''].join('+')
  }

  const started = new Set<string>()
  for (const st of steps) {
    const s = sessions.get(st.sessionId)!
    const p = pageFor(st, s)
    if (!started.has(st.tabId)) {
      started.add(st.tabId)
      if (st.kind !== 'open' && st.kind !== 'navigate') {
        // A fresh page has no history: a first `back` becomes a goto of the page it ended on
        const useAfter = st.kind === 'back' && st.url !== undefined
        const u = useAfter ? st.url! : st.pageUrl
        const had = useAfter ? !!st.urlHadSecret : st.pageUrlHadSecret
        if (isWebUrl(u)) {
          note('SessionForge: the agent started in an already-open tab')
          stmt(`await ${p}.goto(${urlExpr(u, had)})`)
        } else {
          note('TODO: the agent started on a non-web page; add a goto here')
        }
        if (st.kind === 'back') continue
      }
    }
    switch (st.kind) {
      case 'open':
      case 'navigate': {
        const u = st.url ?? st.pageUrl
        if (isWebUrl(u)) stmt(`await ${p}.goto(${urlExpr(u, !!st.urlHadSecret)})`)
        else note('TODO: the agent opened a non-web page; add a goto here')
        break
      }
      case 'back':
        stmt(`await ${p}.goBack()`)
        break
      case 'reload':
        stmt(`await ${p}.reload()`)
        break
      case 'click': {
        const l = located(p, st)
        if (l) stmt(`await ${l}.${st.clickCount === 2 ? 'dblclick' : 'click'}(${st.force ? '{ force: true }' : ''})`)
        break
      }
      case 'type': {
        const l = located(p, st)
        if (!l) break
        stmt(`await ${l}.${st.clear === false ? 'pressSequentially' : 'fill'}(${secretValue(s, st, st.text)})`)
        if (st.submit) stmt(`await ${l}.press("Enter")`)
        break
      }
      case 'select': {
        const l = located(p, st)
        if (l) stmt(`await ${l}.selectOption([${(st.values ?? []).map(lit).join(', ')}])`)
        break
      }
      case 'press': {
        if (st.loc || st.selector !== undefined || st.ref !== undefined) {
          const l = located(p, st)
          if (l) stmt(`await ${l}.press(${lit(keyCombo(st))})`)
        } else stmt(`await ${p}.keyboard.press(${lit(keyCombo(st))})`)
        break
      }
      case 'wait_for': {
        const w = st.wait
        if (!w) break
        const absent = w.state === 'absent'
        if (w.text !== undefined) textCheck(p, w.text, absent)
        else if (w.selector !== undefined) {
          note(AGENT_SELECTOR)
          stmt(`await expect(${p}.locator(${lit(w.selector)}).first())${absent ? '.toBeHidden()' : '.toBeVisible()'}`)
        } else if (w.urlContains !== undefined) urlCheck(p, w.urlContains, absent)
        else if (w.networkIdle) stmt(`await ${p}.waitForLoadState("networkidle")`)
        break
      }
      case 'assert': {
        const c = st.check
        if (!c) break
        if (c.result === 'fail') note('SessionForge: this check FAILED during the agent run')
        if (c.kind === 'text_visible' || c.kind === 'text_hidden') textCheck(p, c.value ?? '', c.kind === 'text_hidden')
        else if (c.kind === 'url_contains') urlCheck(p, c.value ?? '', false)
        else if (c.kind === 'title_contains') stmt(`await expect(${p}).toHaveTitle(new RegExp(${lit(escapeRegExp(c.value ?? ''))}))`)
        else {
          const l = located(p, st)
          if (!l) break
          stmt(`await expect(${l})${ELEMENT_MATCHER[c.state ?? 'visible'] ?? '.toBeVisible()'}`)
          if (c.valueEquals !== undefined || st.secret) stmt(`await expect(${l}).toHaveValue(${secretValue(s, st, c.valueEquals)})`)
        }
        break
      }
    }
  }
  if (multi) for (const s of sessions.values()) if (startedSessions.has(s.id)) stmt(`await ${s.ident}.close()`)

  // Header: SessionForge-built text plus session names and file names
  const list = [...sessions.values()]
  const date = (input.date ?? new Date()).toISOString().slice(0, 10)
  const specFile = `tests/${sessionSlug(input.testName)}.spec.ts`
  const header = [
    `Generated by SessionForge on ${date} from an agent run (export_playwright_test).`,
    `Source sessions: ${list.map((s) => `${s.name} (${s.env})`).join(', ')}`,
    ...(base
      ? [
          `App origin: ${base}. Pages on it are opened with relative paths against baseURL.`,
          `baseURL is BASE_URL if set, else use.baseURL from playwright.config.ts, else ${base}. Another environment: BASE_URL=https://staging.example.com npx playwright test ${specFile}`,
          'Logins in storageState only work on the host they were exported from: cookies are bound to the domain (any port), localStorage to the exact origin. For another host, export the logins from SessionForge sessions signed in on that host.',
          ...(otherOrigins.length ? [`Other origins stay absolute: ${otherOrigins.join(', ')}`] : [])
        ]
      : []),
    'Export each login first: in SessionForge, Settings → Sessions → Export for Playwright… (or the session\'s right-click menu), saved as:',
    ...list.map((s) =>
      s.env === 'production'
        ? `  ${s.name}: ${s.file} (production sessions can't be exported; replace with your own login setup)`
        : `  ${s.name}: ${s.file}`
    ),
    ...(envHints.length ? ['Env vars to set:', ...envHints.map((e) => `  ${e.name}: ${e.hint}`)] : []),
    `Run: npx playwright test ${specFile}`,
    `Recorded steps: ${steps.length} (oldest dropped: ${input.droppedOldest ? 'yes' : 'no'})`,
    'Text checks on content inside web components or iframes may need editing.',
    ...(hasUrlCheck
      ? [
          'assert url_contains and wait_for url_contains are matched against the redacted URL in SessionForge; the generated spec matches the real URL.'
        ]
      : []),
    'Needs @playwright/test 1.38 or later.'
  ]

  const fixtures = multi ? (base ? '{ browser, baseURL }' : '{ browser }') : usesContext ? '{ page, context }' : '{ page }'
  const lines = [
    ...header.map(comment),
    "import { test, expect } from '@playwright/test'",
    '',
    ...(base
      ? [
          `const RECORDED_BASE_URL = ${lit(base)}`,
          'test.use({ baseURL: async ({ baseURL }, use) => use(process.env["BASE_URL"] || baseURL || RECORDED_BASE_URL) })',
          ...(multi ? [''] : [])
        ]
      : []),
    ...(multi ? [] : [`test.use({ storageState: ${lit(list[0]?.file ?? 'playwright/.auth/session.json')} })`, '']),
    `test(${lit(input.testName)}, async (${fixtures}) => {`,
    ...body,
    '})',
    ''
  ]
  return {
    code: lines.join('\n'),
    storageStateFiles: list.map((s) => ({ session: s.name, file: s.file })),
    envVars: envHints.map((e) => e.name),
    statementCount
  }
}
