import { test, expect } from '@playwright/test'
import { choosePane, planLayout, type PlaceState } from '../../src/main/agent/placement'
import { AgentError } from '../../src/main/agent/errors'

const st = (mode: PlaceState['mode'], panes: Array<[string | null, string | null]>, active = 'pane-1'): PlaceState => ({
  mode,
  activePaneId: active as PlaceState['activePaneId'],
  panes: panes.map(([tabId, sessionId], i) => ({ paneId: `pane-${i + 1}` as PlaceState['activePaneId'], tabId, sessionId }))
})
const can = (ids: string[]) => (id: string) => ids.includes(id)
const code = (fn: () => unknown) => {
  try {
    fn()
    return 'ok'
  } catch (e) {
    return (e as AgentError).code
  }
}

test('choosePane: requested pane', () => {
  const s = st('columns', [['t1', 'B'], [null, null]])
  expect(choosePane(s, 'A', can(['A']), 2)).toEqual({ paneId: 'pane-2' })
  expect(code(() => choosePane(s, 'A', can(['A']), 3))).toBe('pane_not_in_layout')
  expect(code(() => choosePane(s, 'A', can(['A']), 1))).toBe('permission_denied')
  expect(choosePane(s, 'A', can(['A', 'B']), 1)).toEqual({ paneId: 'pane-1' })
})

test('choosePane: same session, empty pane, grow, controllable, none', () => {
  expect(choosePane(st('columns', [['t1', 'B'], ['t2', 'A']]), 'A', can([])).paneId).toBe('pane-2')
  expect(choosePane(st('columns', [['t1', 'B'], [null, null]]), 'A', can([])).paneId).toBe('pane-2')
  expect(choosePane(st('single', [['t1', 'B']]), 'A', can([]))).toEqual({ paneId: 'pane-2', grow: 'columns' })
  expect(choosePane(st('rows', [['t1', 'B'], ['t2', 'C']]), 'A', can([]))).toEqual({ paneId: 'pane-3', grow: 'grid' })
  const full = st('grid', [['1', 'B'], ['2', 'C'], ['3', 'D'], ['4', 'E']], 'pane-2')
  // All panes full: the focused pane if you control it, else another pane you control
  expect(choosePane(full, 'A', can(['C', 'D'])).paneId).toBe('pane-2')
  expect(choosePane(full, 'A', can(['C'])).paneId).toBe('pane-2')
  expect(choosePane(full, 'A', can(['D', 'E'])).paneId).toBe('pane-3')
  expect(code(() => choosePane(full, 'A', can([])))).toBe('no_pane_available')
})

const names: Record<string, string> = { A: 'Alice', B: 'Bob' }
const nameOf = (id: string) => names[id]
const err = (fn: () => unknown): AgentError => {
  try {
    fn()
  } catch (e) {
    return e as AgentError
  }
  throw new Error('expected an AgentError')
}

test('pane errors name the pane and the session, and say how to fix it', () => {
  const s = st('columns', [['t1', 'A'], ['t2', 'B']])
  const place = err(() => planLayout(s, { panes: [{ pane: 1, session: 'B' }] }, can(['A']), nameOf))
  expect(place.code).toBe('permission_denied')
  expect(place.message).toBe('Pane 1: session "Bob" is read-only for agents, so it can\'t be placed.')
  expect(place.hint).toContain('Leave pane 1 out of panes')
  const replace = err(() => planLayout(s, { panes: [{ pane: 2, session: 'A' }] }, can(['A']), nameOf))
  expect(replace.message).toBe('Pane 2 shows session "Bob", which you can\'t control, so it can\'t be replaced.')
  expect(replace.hint).toContain('list unchanged need no access')
  const shrink = err(() => planLayout(s, { mode: 'single' }, can(['A']), nameOf))
  expect(shrink.message).toBe('Mode single would remove pane 2, which shows session "Bob" that you can\'t control.')
  expect(shrink.hint).toContain('Use a mode that keeps pane 2')
  const open = err(() => choosePane(s, 'A', can(['A']), 2, nameOf))
  expect(open.message).toContain('Pane 2 shows session "Bob"')
  const full = err(() => choosePane(st('grid', [['1', 'B'], ['2', 'B'], ['3', 'B'], ['4', 'B']]), 'A', can([]), undefined, nameOf))
  expect(full.code).toBe('no_pane_available')
  expect(full.message).toContain('pane 1: session "Bob"')
  expect(full.message).toContain('pane 4: session "Bob"')
})

test('a session hidden from agents is never named in a pane error', () => {
  // H is hidden: nameOf gives no name for it
  const s = st('columns', [['t1', 'A'], ['t2', 'H']])
  const e = err(() => planLayout(s, { panes: [{ pane: 2, session: 'A' }] }, can(['A']), nameOf))
  expect(e.message).toBe('Pane 2 shows a session not shared with agents, which you can\'t control, so it can\'t be replaced.')
  expect(JSON.stringify(e)).not.toContain('H"')
  const full = err(() => choosePane(st('grid', [['1', 'H'], ['2', 'H'], ['3', 'H'], ['4', 'H']]), 'A', can([]), undefined, nameOf))
  expect(full.message).toContain('pane 1: a session not shared with agents')
})

test('set_layout: listed panes that stay as they are need no access', () => {
  // Alice (control) in pane 1, Bob (read-only) in pane 2
  const s = st('columns', [['t1', 'A'], ['t2', 'B']])
  const plan = planLayout(
    s,
    { mode: 'columns', panes: [{ pane: 1, session: 'A' }, { pane: 2, session: 'B' }], focus: 1 },
    can(['A'])
  )
  expect(plan.assignments).toEqual([])
  expect(plan.focus).toBe('pane-1')
  // Unchanged even without control of either; an empty pane listed as empty is unchanged too
  expect(planLayout(s, { panes: [{ pane: 2, session: 'B' }] }, can([])).assignments).toEqual([])
  const e = st('columns', [['t1', 'A'], [null, null]])
  expect(planLayout(e, { panes: [{ pane: 2, session: null }] }, can([])).assignments).toEqual([])
  // A change next to an unchanged read-only pane is still checked on its own
  const g = st('grid', [['t1', 'A'], ['t2', 'B'], [null, null], [null, null]])
  expect(planLayout(g, { panes: [{ pane: 2, session: 'B' }, { pane: 3, session: 'A' }] }, can(['A'])).assignments).toEqual([
    { paneId: 'pane-3', sessionId: 'A' }
  ])
  expect(code(() => planLayout(g, { panes: [{ pane: 2, session: 'B' }, { pane: 3, session: 'B' }] }, can(['A'])))).toBe(
    'permission_denied'
  )
})

test('planLayout permission rules', () => {
  const s = st('columns', [['t1', 'B'], [null, null]])
  expect(planLayout(s, { mode: 'columns', panes: [{ pane: 2, session: 'A' }] }, can(['A'])).assignments).toEqual([
    { paneId: 'pane-2', sessionId: 'A' }
  ])
  expect(code(() => planLayout(s, { panes: [{ pane: 1, session: 'A' }] }, can(['A'])))).toBe('permission_denied')
  expect(code(() => planLayout(s, { panes: [{ pane: 2, session: 'A' }] }, can([])))).toBe('permission_denied')
  expect(code(() => planLayout(s, { panes: [{ pane: 3, session: 'A' }] }, can(['A'])))).toBe('pane_not_in_layout')
  expect(planLayout(s, { mode: 'grid', panes: [{ pane: 3, session: 'A' }] }, can(['A'])).mode).toBe('grid')
  // shrinking removes pane 2, which is empty → fine; removing a read-only occupant is not
  expect(code(() => planLayout(s, { mode: 'single' }, can([])))).toBe('ok')
  const s2 = st('columns', [[null, null], ['t1', 'B']])
  expect(code(() => planLayout(s2, { mode: 'single' }, can([])))).toBe('permission_denied')
  expect(planLayout(s2, { focus: 2 }, can([])).focus).toBe('pane-2')
  expect(code(() => planLayout(s2, { focus: 3 }, can([])))).toBe('pane_not_in_layout')
})
