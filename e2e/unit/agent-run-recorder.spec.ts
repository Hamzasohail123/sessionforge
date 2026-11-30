import { test, expect } from '@playwright/test'
import { RunRecorder, type RecordedStepInput } from '../../src/main/agent/run-recorder'

const step = (sessionId: string, n: number): RecordedStepInput => ({
  at: n,
  sessionId,
  sessionName: sessionId.toUpperCase(),
  tabId: `t-${sessionId}`,
  kind: 'reload',
  pageUrl: `http://app.test/${n}`,
  pageUrlHadSecret: false
})

test('commit numbers steps; the 300 cap drops the oldest', () => {
  const r = new RunRecorder()
  r.commit(Array.from({ length: 310 }, (_, i) => step('a', i)))
  const all = r.steps()
  expect(all).toHaveLength(300)
  expect(all[0].seq).toBe(11)
  expect(all[299].seq).toBe(310)
  expect(r.droppedOldest).toBe(true)
  const small = new RunRecorder(3)
  small.commit([step('a', 1), step('a', 2)])
  expect(small.droppedOldest).toBe(false)
  small.commit([step('a', 3), step('a', 4)])
  expect(small.steps().map((s) => s.at)).toEqual([2, 3, 4])
})

test('steps follow call-start tickets, whatever order the calls commit in; the cap drops the earliest tickets', () => {
  const r = new RunRecorder()
  const [t1, t2, t3] = [r.reserve(), r.reserve(), r.reserve()]
  r.commit([step('a', 3)], t3)
  r.commit([step('b', 1), step('b', 2)], t1)
  r.commit([step('a', 9)], t2)
  expect(r.steps().map((s) => s.at)).toEqual([1, 2, 9, 3])
  expect(r.steps().map((s) => s.callSeq)).toEqual([t1, t1, t2, t3])
  // seq is still commit order
  expect(r.steps().map((s) => s.seq)).toEqual([2, 3, 4, 1])
  // A commit without a ticket takes the next one
  r.commit([step('a', 10)])
  expect(r.steps().at(-1)?.callSeq).toBe(t3 + 1)

  const small = new RunRecorder(2)
  const [s1, s2, s3] = [small.reserve(), small.reserve(), small.reserve()]
  small.commit([step('a', 3)], s3)
  small.commit([step('a', 2)], s2)
  small.commit([step('a', 1)], s1)
  expect(small.steps().map((s) => s.at)).toEqual([2, 3])
  expect(small.droppedOldest).toBe(true)
})

test('lastSteps keeps the newest after the session filter', () => {
  const r = new RunRecorder()
  r.commit([step('a', 1), step('b', 2), step('a', 3), step('b', 4), step('a', 5)])
  expect(r.steps({ lastSteps: 2 }).map((s) => s.at)).toEqual([4, 5])
  expect(r.steps({ sessionIds: new Set(['a']), lastSteps: 2 }).map((s) => s.at)).toEqual([3, 5])
  expect(r.steps({ sessionIds: new Set(['b']) }).map((s) => s.at)).toEqual([2, 4])
  expect(r.steps({ sessionIds: new Set(['zzz']) })).toEqual([])
})

test('summary per session in first-step order; dropSession and clear', () => {
  const r = new RunRecorder()
  r.commit([step('b', 1), step('a', 2), step('b', 3)])
  expect(r.summary()).toEqual([
    { sessionId: 'b', sessionName: 'B', steps: 2 },
    { sessionId: 'a', sessionName: 'A', steps: 1 }
  ])
  r.dropSession('b')
  expect(r.summary()).toEqual([{ sessionId: 'a', sessionName: 'A', steps: 1 }])
  expect(r.steps().every((s) => s.sessionId === 'a')).toBe(true)
  r.clear()
  expect(r.summary()).toEqual([])
  expect(r.steps()).toEqual([])
  // seq keeps growing after a clear, so the generator's order never mixes runs
  r.commit([step('a', 9)])
  expect(r.steps()[0].seq).toBe(4)
})
