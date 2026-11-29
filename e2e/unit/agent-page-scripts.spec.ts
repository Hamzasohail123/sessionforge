import { test, expect } from '@playwright/test'
import {
  ElementStateResult,
  FocusResult,
  KeydownResult,
  KeydownWatchResult,
  LocatorDescriptor,
  PrepareResult,
  ProbeResult,
  SelectResult,
  SnapshotResult,
  ValueResult,
  elementStateScript,
  focusScript,
  keydownPreventedScript,
  prepareActionScript,
  selectScript,
  snapshotScript,
  watchKeydownScript
} from '../../src/main/agent/page-scripts'

test('good fixtures parse', () => {
  expect(PrepareResult.safeParse({ ok: true, x: 1, y: 2, isPassword: false, editable: true }).success).toBe(true)
  expect(PrepareResult.safeParse({ ok: false, code: 'obscured', pageText: 'div ""' }).success).toBe(true)
  expect(SnapshotResult.safeParse({ title: 't', url: 'u', lines: ['- a'], next: 3, truncated: 0, visited: 5 }).success).toBe(true)
  expect(SelectResult.safeParse({ ok: true, selected: ['b'] }).success).toBe(true)
  expect(FocusResult.safeParse({ ok: true }).success).toBe(true)
  expect(ProbeResult.safeParse(true).success).toBe(true)
  expect(ValueResult.safeParse({ value: 'x', isPassword: false }).success).toBe(true)
  expect(KeydownWatchResult.safeParse(true).success).toBe(true)
  for (const v of [true, false, null]) expect(KeydownResult.safeParse(v).success, String(v)).toBe(true)
})

test('bad results are rejected', () => {
  for (const x of [Infinity, NaN, 1e6, -1e6])
    expect(PrepareResult.safeParse({ ok: true, x, y: 0, isPassword: false, editable: false }).success, String(x)).toBe(false)
  expect(PrepareResult.safeParse({ ok: false, code: 'boom' }).success).toBe(false)
  expect(PrepareResult.safeParse({ ok: false, code: 'obscured', pageText: 'x'.repeat(2001) }).success).toBe(false)
  const snap = { title: 't', url: 'u', next: 1, truncated: 0, visited: 0 }
  expect(SnapshotResult.safeParse({ ...snap, lines: Array(1501).fill('a') }).success).toBe(false)
  expect(SnapshotResult.safeParse({ ...snap, lines: ['x'.repeat(401)] }).success).toBe(false)
  expect(PrepareResult.safeParse('{"ok":true}').success).toBe(false)
  expect(ProbeResult.safeParse('true').success).toBe(false)
  expect(KeydownWatchResult.safeParse(false).success).toBe(false)
  for (const v of ['false', 0, undefined]) expect(KeydownResult.safeParse(v).success, String(v)).toBe(false)
})

test('arguments are embedded as JSON literals', () => {
  const s = prepareActionScript({ selector: '"]); alert(1); ("' }, { force: false, needEditable: false })
  expect(s).toContain(JSON.stringify({ selector: '"]); alert(1); ("' }))
  expect(() => new Function(s)).not.toThrow()
  expect(() => new Function(snapshotScript({ base: 1, interactiveOnly: false, maxChars: 1000 }))).not.toThrow()
  expect(() => new Function(watchKeydownScript())).not.toThrow()
  expect(() => new Function(keydownPreventedScript(1000))).not.toThrow()
})

test('ElementStateResult accepts good fixtures', () => {
  const base = { found: true, visible: true, enabled: false, isPassword: false }
  for (const checked of [true, false, null]) expect(ElementStateResult.safeParse({ ...base, checked }).success, String(checked)).toBe(true)
  expect(ElementStateResult.safeParse({ ...base, checked: null, value: 'x'.repeat(2000), valueMatches: true }).success).toBe(true)
  // Password fields: no value, only the in-page comparison
  expect(ElementStateResult.safeParse({ ...base, checked: null, isPassword: true, valueMatches: false }).success).toBe(true)
  expect(ElementStateResult.safeParse({ found: false }).success).toBe(true)
  for (const reason of ['not_found', 'stale_ref', 'invalid_selector'])
    expect(ElementStateResult.safeParse({ found: false, reason }).success, reason).toBe(true)
})

test('ElementStateResult rejects bad results', () => {
  const base = { found: true, visible: true, enabled: true, isPassword: false }
  for (const checked of ['true', 1, undefined, 'mixed'])
    expect(ElementStateResult.safeParse({ ...base, checked }).success, String(checked)).toBe(false)
  expect(ElementStateResult.safeParse({ ...base, checked: null, value: 'x'.repeat(2001) }).success).toBe(false)
  expect(ElementStateResult.safeParse({ ...base, checked: null, valueMatches: 'yes' }).success).toBe(false)
  expect(ElementStateResult.safeParse({ ...base, visible: 'yes', checked: null }).success).toBe(false)
  expect(ElementStateResult.safeParse({ found: false, reason: 'boom' }).success).toBe(false)
  expect(ElementStateResult.safeParse({ found: 'false' }).success).toBe(false)
})

test('elementStateScript embeds its arguments as JSON literals', () => {
  const sel = '"]); alert(1); ("'
  const evil = "'); fetch('//x'); ('"
  const s = elementStateScript({ selector: sel }, evil)
  expect(s).toContain(JSON.stringify({ selector: sel }))
  expect(s).toContain(JSON.stringify(evil))
  expect(() => new Function(s)).not.toThrow()
  expect(elementStateScript({ ref: 'e3' })).toContain('const VALUE_EQUALS = null;')
})

test('LocatorDescriptor: count -1 and a css-only descriptor are accepted; over-long strings are rejected', () => {
  const min = { cssCount: -1, inFrame: false, isPassword: false }
  expect(LocatorDescriptor.safeParse(min).success).toBe(true)
  expect(LocatorDescriptor.safeParse({ ...min, css: '#x', cssCount: 1 }).success).toBe(true)
  const full = {
    ...min,
    testId: { attr: 'data-testid', value: 'save', count: -1 },
    role: { role: 'button', name: 'Save', count: -1 },
    label: { text: 'Note', count: 2 },
    placeholder: { text: 'Search', count: 1 },
    text: { text: 'Hello', count: 1 },
    css: 'body > div:nth-of-type(1)'
  }
  expect(LocatorDescriptor.safeParse(full).success).toBe(true)
  for (const bad of [
    { ...min, css: 'x'.repeat(501) },
    { ...min, role: { role: 'r'.repeat(41), name: 'x', count: 1 } },
    { ...min, role: { role: 'button', name: 'n'.repeat(201), count: 1 } },
    { ...min, label: { text: 'l'.repeat(201), count: 1 } },
    { ...min, text: { text: 't'.repeat(201), count: 1 } },
    { ...min, testId: { attr: 'data-qa', value: 'x', count: 1 } },
    { ...min, cssCount: 1.5 },
    { inFrame: false, isPassword: false }
  ])
    expect(LocatorDescriptor.safeParse(bad).success, JSON.stringify(bad).slice(0, 80)).toBe(false)
})

test('a bad descriptor drops loc, never the action result (finding 3)', () => {
  const ok = { ok: true, x: 1, y: 2, isPassword: false, editable: false }
  const good = PrepareResult.parse({ ...ok, loc: { css: '#a', cssCount: 1, inFrame: false, isPassword: false } })
  expect(good.ok && good.loc?.css).toBe('#a')
  const bad = PrepareResult.parse({ ...ok, loc: { css: 'x'.repeat(501), cssCount: 1, inFrame: false, isPassword: false } })
  expect(bad.ok && bad.loc).toBeUndefined()
  expect(FocusResult.parse({ ok: true, loc: 'nope' })).toEqual({ ok: true, loc: undefined })
  expect(SelectResult.safeParse({ ok: true, selected: ['a'] }).success).toBe(true)
  const st = ElementStateResult.parse({ found: true, visible: true, enabled: true, checked: null, isPassword: false, loc: { cssCount: 1 } })
  expect(st.found && st.loc).toBeUndefined()
})

test('action scripts describe the target inside try/catch, before acting', () => {
  for (const s of [
    prepareActionScript({ ref: 'e1' }, { force: false, needEditable: false }),
    focusScript({ ref: 'e1' }),
    selectScript({ ref: 'e1' }, ['a']),
    elementStateScript({ ref: 'e1' })
  ]) {
    expect(s).toContain('try { loc = describeEl(')
    expect(() => new Function(s)).not.toThrow()
  }
  const prep = prepareActionScript({ ref: 'e1' }, { force: false, needEditable: false })
  expect(prep.indexOf('describeEl(el)')).toBeLessThan(prep.indexOf('scrollIntoView'))
})
