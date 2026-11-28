// In-memory test report of assert results (launch design §3.2) and its CSV form. Pure: no fs, no
// Electron. Every string is redacted on add, so the list, IPC and the CSV hold nothing the tool
// result didn't.
import { redactText, redactUrl } from './redact'
import type { TestReportRow, TestReportSummary } from './types'

export interface ReportRowInput {
  at: number
  caseName: string
  sessionId: string
  sessionName: string
  check: string
  expected: string
  actual: string
  result: 'pass' | 'fail'
  url: string
  png?: Buffer
}

export interface Totals {
  passed: number
  failed: number
}

interface Stored {
  row: TestReportRow
  png?: Buffer
}

export const REPORT_LIMITS = { maxRows: 500, maxPngBytes: 100 * 1024 * 1024 } as const

export class TestReport {
  private rows: Stored[] = []
  private nextId = 1
  private pngBytes = 0
  /** Counts since the last clear, per session; rows dropped by the row cap still count */
  private perSession = new Map<string, { name: string; passed: number; failed: number }>()
  private readonly maxRows: number
  private readonly maxPngBytes: number

  constructor(opts: { maxRows?: number; maxPngBytes?: number } = {}) {
    this.maxRows = opts.maxRows ?? REPORT_LIMITS.maxRows
    this.maxPngBytes = opts.maxPngBytes ?? REPORT_LIMITS.maxPngBytes
  }

  add(r: ReportRowInput): { id: number; row: TestReportRow; totals: Totals } {
    const row: TestReportRow = {
      id: this.nextId++,
      at: r.at,
      caseName: redactText(r.caseName),
      sessionId: r.sessionId,
      sessionName: redactText(r.sessionName),
      check: redactText(r.check),
      expected: redactText(r.expected),
      actual: redactText(r.actual),
      result: r.result,
      url: redactUrl(r.url),
      hasScreenshot: !!r.png && r.png.length > 0
    }
    const stored: Stored = row.hasScreenshot ? { row, png: r.png } : { row }
    this.rows.push(stored)
    if (stored.png) this.pngBytes += stored.png.length
    while (this.rows.length > this.maxRows) {
      const old = this.rows.shift()!
      if (old.png) this.pngBytes -= old.png.length
    }
    // Over the PNG budget: the oldest rows lose their screenshot, the rows stay
    for (const s of this.rows) {
      if (this.pngBytes <= this.maxPngBytes) break
      if (!s.png) continue
      this.pngBytes -= s.png.length
      delete s.png
      s.row = { ...s.row, hasScreenshot: false }
    }
    const c = this.perSession.get(r.sessionId) ?? { name: row.sessionName, passed: 0, failed: 0 }
    c.name = row.sessionName
    if (r.result === 'pass') c.passed++
    else c.failed++
    this.perSession.set(r.sessionId, c)
    return { id: row.id, row: this.rows.find((s) => s.row.id === row.id)?.row ?? row, totals: this.totals() }
  }

  /** Newest first, without PNG data */
  list(): TestReportRow[] {
    return this.rows.map((s) => s.row).reverse()
  }

  totals(): Totals {
    let passed = 0
    let failed = 0
    for (const c of this.perSession.values()) {
      passed += c.passed
      failed += c.failed
    }
    return { passed, failed }
  }

  summary(): TestReportSummary {
    return {
      ...this.totals(),
      sessions: [...this.perSession.entries()].map(([sessionId, c]) => ({ sessionId, name: c.name, passed: c.passed, failed: c.failed }))
    }
  }

  pngs(): Array<{ id: number; png: Buffer }> {
    return this.rows.filter((s) => s.png).map((s) => ({ id: s.row.id, png: s.png! }))
  }

  /** A hidden, closed or deleted session: its rows, screenshots and counts are gone. */
  dropSession(sessionId: string): void {
    this.rows = this.rows.filter((s) => {
      if (s.row.sessionId !== sessionId) return true
      if (s.png) this.pngBytes -= s.png.length
      return false
    })
    this.perSession.delete(sessionId)
  }

  clear(): void {
    this.rows = []
    this.pngBytes = 0
    this.perSession.clear()
  }
}

// ---------------------------------------------------------------- CSV

export const CSV_HEADER = ['time', 'case', 'session', 'check', 'expected', 'actual', 'result', 'url', 'screenshot'] as const

const pad = (n: number, w = 2) => String(Math.trunc(Math.abs(n))).padStart(w, '0')

/** ISO 8601 in local time with the UTC offset, e.g. 2026-11-28T14:03:09+01:00. */
export function localIso(ms: number): string {
  const d = new Date(ms)
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(off / 60)}:${pad(off % 60)}`
  )
}

/** One CSV field: a leading ' against formula injection, then RFC 4180 quoting. */
export function csvField(v: string): string {
  let s = String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * UTF-8 BOM, CRLF line ends, oldest row first. screenshotPath gets each row and its 1-based row
 * number in the CSV and returns the relative screenshot path, or '' for none.
 */
export function toCsv(rows: TestReportRow[], screenshotPath: (row: TestReportRow, n: number) => string): string {
  const ordered = [...rows].sort((a, b) => a.id - b.id)
  const lines = [CSV_HEADER.join(',')]
  ordered.forEach((r, i) => {
    lines.push(
      [localIso(r.at), r.caseName, r.sessionName, r.check, r.expected, r.actual, r.result, r.url, screenshotPath(r, i + 1)]
        .map(csvField)
        .join(',')
    )
  })
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}

/** Default file name of the CSV export: sessionforge-report-YYYYMMDD-HHmm.csv in local time. */
export function reportFileName(now: Date): string {
  return `sessionforge-report-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.csv`
}

/** POSIX path of a row's screenshot next to the CSV: <csvBase>-screenshots/NNN-<slug>-<pass|fail>.png */
export function screenshotRelPath(csvBaseName: string, n: number, slug: string, result: 'pass' | 'fail'): string {
  const base = csvBaseName.replace(/\.csv$/i, '') || 'report'
  return `${base}-screenshots/${String(n).padStart(3, '0')}-${slug}-${result}.png`
}
