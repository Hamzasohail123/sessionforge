// Launch design §5: the agent instructions name only real tools, the two copy-paste blocks match,
// the README Tools table lists exactly the shipped tools, and no doc or source still says "17 tools".
import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { extname, join, relative, sep } from 'node:path'
import { TOOL_NAMES } from '../fixtures/mcp'

const ROOT = join(__dirname, '..', '..')
const AGENT_DOC = join(ROOT, 'docs', 'agents', 'sessionforge.md')
const IDENT = '([a-z]+(?:_[a-z]+)*)'

/** Backticked identifiers used as tools: followed by "(", after "call "/"calls ", or the first cell of a Tool table. */
function toolMentions(md: string): string[] {
  const names: string[] = []
  for (const m of md.matchAll(new RegExp('`' + IDENT + '`\\(', 'g'))) names.push(m[1])
  for (const m of md.matchAll(new RegExp('\\b[Cc]alls? `' + IDENT + '`', 'g'))) names.push(m[1])
  names.push(...toolTableNames(md))
  return names
}

/** First-cell identifiers of every Markdown table whose header's first cell is "Tool". */
function toolTableNames(md: string): string[] {
  const names: string[] = []
  let inToolTable = false
  let prevWasRow = false
  for (const line of md.split('\n')) {
    const row = line.trim()
    if (!row.startsWith('|')) {
      inToolTable = false
      prevWasRow = false
      continue
    }
    const first = row.split('|')[1]?.trim() ?? ''
    if (!prevWasRow) inToolTable = first === 'Tool'
    else if (inToolTable && !/^:?-+:?$/.test(first)) {
      const m = new RegExp('^`' + IDENT + '`$').exec(first)
      if (m) names.push(m[1])
    }
    prevWasRow = true
  }
  return names
}

function unknownTools(md: string): string[] {
  return toolMentions(md).filter((n) => !TOOL_NAMES.includes(n))
}

/** A text file with LF line endings (Windows checkouts get CRLF). */
const readText = (file: string): string => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
/** The fenced markdown block that follows a heading. */
function blockAfter(md: string, heading: string): string {
  const at = md.indexOf(heading)
  expect(at, heading).toBeGreaterThanOrEqual(0)
  // \r?\n: Windows checkouts get CRLF line endings
  const m = /```markdown\r?\n([\s\S]*?)```/.exec(md.slice(at))
  expect(m, `code block after ${heading}`).not.toBeNull()
  return m![1]
}

/** Drop YAML frontmatter and Markdown headings; what is left are the rules. */
function rulesOnly(block: string): string {
  return block
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .split('\n')
    .filter((l) => !l.startsWith('#'))
    .join('\n')
    .trim()
}

test('every tool named in docs/agents/sessionforge.md exists', () => {
  const md = readText(AGENT_DOC)
  expect(toolMentions(md).length).toBeGreaterThan(5)
  expect(unknownTools(md)).toEqual([])
  // The new rules name the three launch tools in call positions
  for (const t of ['assert', 'export_playwright_test', 'export_storage_state']) expect(toolMentions(md)).toContain(t)
})

test('sanity: a misspelled tool in a call position fails; argument names are not checked', () => {
  expect(unknownTools('Then call `snapshott` on the page.')).toEqual(['snapshott'])
  expect(unknownTools('Use `snapshott`(session) first.')).toEqual(['snapshott'])
  expect(unknownTools('| Tool | Access |\n|---|---|\n| `snapshott` | Read |\n')).toEqual(['snapshott'])
  expect(unknownTools('Pass `timeout_ms` and `last_steps` and `value_equals`.')).toEqual([])
  expect(unknownTools('| Arg | Type |\n|---|---|\n| `timeout_ms` | number |\n')).toEqual([])
})

test('the Cursor rule and the AGENTS.md block have the same rules', () => {
  const md = readText(AGENT_DOC)
  const cursor = blockAfter(md, '## Copy-paste: Cursor rule')
  const agents = blockAfter(md, '## Copy-paste: AGENTS.md section')
  expect(cursor.startsWith('---\n')).toBe(true)
  expect(rulesOnly(cursor).length).toBeGreaterThan(200)
  expect(rulesOnly(cursor)).toBe(rulesOnly(agents))
})

test('the README Tools table lists exactly the shipped tools', () => {
  const names = toolTableNames(readText(join(ROOT, 'README.md')))
  expect([...names].sort()).toEqual([...TOOL_NAMES].sort())
})

const STALE_RE = /\b17 (?:Agent Bridge |SessionForge MCP |MCP )?tools\b/i
const SCAN = ['src', 'site', 'docs', 'README.md']
const SKIP = new Set(['site/docs', 'site/assets/js/docs-index.js', 'node_modules'])
const TEXT_EXT = new Set(['.ts', '.tsx', '.md', '.html', '.txt', '.js', '.mjs'])

function walk(rel: string, out: string[]): string[] {
  const posix = rel.split(sep).join('/')
  if (SKIP.has(posix) || posix.split('/').includes('node_modules')) return out
  const abs = join(ROOT, rel)
  if (statSync(abs).isDirectory()) for (const e of readdirSync(abs)) walk(join(rel, e), out)
  else if (TEXT_EXT.has(extname(rel))) out.push(abs)
  return out
}

test('no scanned file still says "17 tools"', () => {
  const files = SCAN.flatMap((p) => walk(p, []))
  expect(files.length).toBeGreaterThan(50)
  const stale = files.filter((f) => STALE_RE.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f))
  expect(stale).toEqual([])
})

test('sanity: the stale-count regex', () => {
  expect(STALE_RE.test('sessionforge should list 17 tools.')).toBe(true)
  expect(STALE_RE.test('The 17 Agent Bridge tools')).toBe(true)
  expect(STALE_RE.test('All 17 SessionForge MCP tools')).toBe(true)
  expect(STALE_RE.test('117 tools')).toBe(false)
  expect(STALE_RE.test('17 toolsets')).toBe(false)
})
