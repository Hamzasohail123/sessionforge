// Test report store and CSV (launch design §3.2, §3.5). Pure, plain Node.
import { test, expect } from '@playwright/test'
import {
  TestReport,
  csvField,
  localIso,
  reportFileName,
  screenshotRelPath,
  toCsv,
  type ReportRowInput
} from '../../src/main/agent/test-report'

const TOKEN = 'sfa_' + 'A'.repeat(43)

const row = (over: Partial<ReportRowInput> = {}): ReportRowInput => ({
  at: Date.UTC(2026, 10, 28, 12, 0, 0),
  caseName: 'case',
  sessionId: 's1',
  sessionName: 'Alice',
  check: 'text_visible',
  expected: 'text "Welcome" visible',
  actual: 'text found',
  result: 'pass',
  url: 'http://127.0.0.1/app',
  ...over
})

/** Minimal RFC 4180 parser for the checks below. */
function parseCsv(text: string): string[][] {
  const out: string[][] = []
  let rec: string[] = []
  let f = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') (f += '"'), i++
      else if (c === '"') q = false
      else f += c
    } else if (c === '"') q = true
    else if (c === ',') rec.push(f), (f = '')
    else if (c === '\r' && text[i + 1] === '\n') rec.push(f), out.push(rec), (rec = []), (f = ''), i++
    else f += c
  }
  if (f || rec.length) rec.push(f), out.push(rec)
  return out
}

test('quoting of comma, quote, CR and LF (RFC 4180)', () => {
  expect(csvField('plain')).toBe('plain')
  expect(csvField('a,b')).toBe('"a,b"')
  expect(csvField('say "hi"')).toBe('"say ""hi"""')
  expect(csvField('a\nb')).toBe('"a\nb"')
  expect(csvField('a\rb')).toBe('"a\rb"')
})

test('CSV injection: a leading = + - @ tab or CR gets a leading quote mark', () => {
  for (const c of ['=', '+', '-', '@', '\t', '\r']) {
    const v = csvField(c + 'SUM(A1)')
    const inner = v.startsWith('"') ? v.slice(1, -1) : v
    expect(inner.startsWith("'" + c), JSON.stringify(c)).toBe(true)
  }
  expect(csvField('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
  expect(csvField('a=b')).toBe('a=b')
})

test('BOM, CRLF, header, oldest row first, screenshot column', () => {
  const r = new TestReport()
  r.add(row({ caseName: 'first' }))
  r.add(row({ caseName: 'second', result: 'fail', png: Buffer.from('png') }))
  const csv = toCsv(r.list(), (x, n) => (x.hasScreenshot ? `shots/${n}.png` : ''))
  expect(csv.startsWith('\uFEFF')).toBe(true)
  expect(csv.endsWith('\r\n')).toBe(true)
  expect(csv.replace(/\r\n/g, '')).not.toMatch(/\n/)
  const recs = parseCsv(csv.slice(1))
  expect(recs[0]).toEqual(['time', 'case', 'session', 'check', 'expected', 'actual', 'result', 'url', 'screenshot'])
  expect(recs.slice(1).map((x) => [x[1], x[6], x[8]])).toEqual([
    ['first', 'pass', ''],
    ['second', 'fail', 'shots/2.png']
  ])
  expect(recs[1][4]).toBe('text "Welcome" visible')
  expect(recs[1][0]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/)
})

test('localIso keeps the instant', () => {
  const ms = Date.UTC(2026, 0, 2, 3, 4, 5)
  expect(new Date(localIso(ms)).getTime()).toBe(ms)
})

test('row cap 500: oldest rows dropped, totals still count every check since the last clear', () => {
  const r = new TestReport()
  for (let i = 0; i < 501; i++) r.add(row({ caseName: `c${i}`, result: i % 2 ? 'fail' : 'pass' }))
  const list = r.list()
  expect(list).toHaveLength(500)
  expect(list[0].caseName).toBe('c500')
  expect(list[list.length - 1].caseName).toBe('c1')
  expect(r.totals()).toEqual({ passed: 251, failed: 250 })
  r.clear()
  expect(r.list()).toEqual([])
  expect(r.summary()).toEqual({ passed: 0, failed: 0, sessions: [] })
})

test('PNG budget: the oldest rows lose their screenshot, rows stay', () => {
  const r = new TestReport({ maxPngBytes: 25 })
  for (let i = 0; i < 4; i++) r.add(row({ caseName: `c${i}`, png: Buffer.alloc(10) }))
  const list = r.list()
  expect(list).toHaveLength(4)
  expect(list.map((x) => x.hasScreenshot)).toEqual([true, true, false, false])
  expect(r.pngs().map((p) => p.id)).toEqual([3, 4])
})

test('dropSession removes rows, screenshots and counts of that session', () => {
  const r = new TestReport()
  r.add(row({ sessionId: 's1', sessionName: 'Alice', png: Buffer.alloc(4) }))
  r.add(row({ sessionId: 's2', sessionName: 'Bob', result: 'fail', png: Buffer.alloc(4) }))
  r.add(row({ sessionId: 's1', sessionName: 'Alice', result: 'fail' }))
  expect(r.summary()).toEqual({
    passed: 1,
    failed: 2,
    sessions: [
      { sessionId: 's1', name: 'Alice', passed: 1, failed: 1 },
      { sessionId: 's2', name: 'Bob', passed: 0, failed: 1 }
    ]
  })
  r.dropSession('s1')
  expect(r.list().map((x) => x.sessionName)).toEqual(['Bob'])
  expect(r.pngs()).toHaveLength(1)
  expect(r.summary()).toEqual({ passed: 0, failed: 1, sessions: [{ sessionId: 's2', name: 'Bob', passed: 0, failed: 1 }] })
})

test('add redacts sfa_ tokens and secret URL parameters in every field', () => {
  const r = new TestReport()
  const { row: added, totals } = r.add(
    row({
      caseName: `case ${TOKEN}`,
      sessionName: `S ${TOKEN}`,
      check: TOKEN,
      expected: `expected ${TOKEN}`,
      actual: `actual ${TOKEN}`,
      url: 'http://h/checks?token=t-secret&x=1'
    })
  )
  expect(totals).toEqual({ passed: 1, failed: 0 })
  const all = JSON.stringify(r.list()) + JSON.stringify(r.summary()) + toCsv(r.list(), () => '')
  expect(all).not.toContain(TOKEN)
  expect(all).not.toContain('t-secret')
  expect(added.url).toBe('http://h/checks?token=%5Bredacted%5D&x=1')
})

test('file names: default CSV name and screenshot paths', () => {
  expect(reportFileName(new Date(2026, 10, 8, 9, 5))).toBe('sessionforge-report-20261108-0905.csv')
  expect(screenshotRelPath('sessionforge-report-20261108-0905.csv', 7, 'alice', 'fail')).toBe(
    'sessionforge-report-20261108-0905-screenshots/007-alice-fail.png'
  )
  expect(screenshotRelPath('report', 12, 'bob', 'pass')).toBe('report-screenshots/012-bob-pass.png')
})
