// Launch design §1.2: the agent tool modules and the export builders never import fs or child_process.
// Only src/main/save-dialog.ts writes files (from a path the user picked in a Save dialog).
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(__dirname, '..', '..')
const FILES = [
  'src/main/agent/tools.ts',
  'src/main/agent/test-report.ts',
  'src/main/agent/run-recorder.ts',
  'src/main/agent/spec-export.ts',
  'src/main/agent/page-scripts.ts',
  'src/main/agent/record-commit.ts',
  'src/main/storage-state.ts',
  'src/main/storage-export.ts'
]
// import … from 'x', import 'x', export … from 'x', require('x'), import('x')
const SPECIFIER_RE = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g
const FORBIDDEN_RE = /^(?:node:)?(?:fs|fs\/promises|child_process)$|^node:fs\//

function forbiddenImports(source: string): string[] {
  return [...source.matchAll(SPECIFIER_RE)].map((m) => m[1]).filter((s) => FORBIDDEN_RE.test(s))
}

test('the listed modules import no fs, fs/promises, node:fs* or child_process', () => {
  for (const f of FILES) expect(forbiddenImports(readFileSync(join(ROOT, f), 'utf8')), f).toEqual([])
})

test('sanity: the scan catches every import form', () => {
  for (const src of [
    "import { writeFile } from 'fs'",
    'import * as fs from "node:fs"',
    "import { readFile } from 'fs/promises'",
    "import { readFile } from 'node:fs/promises'",
    "const cp = require('child_process')",
    "await import('node:child_process')",
    "export { spawn } from 'child_process'"
  ])
    expect(forbiddenImports(src), src).toHaveLength(1)
  expect(forbiddenImports("import { z } from 'zod'\nimport { join } from 'path'\nimport x from './fsx'")).toEqual([])
})
