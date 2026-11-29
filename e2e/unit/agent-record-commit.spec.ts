import { test, expect } from '@playwright/test'
import { commitIfOk } from '../../src/main/agent/record-commit'
import { RunRecorder, type RecordedStepInput } from '../../src/main/agent/run-recorder'

const step: RecordedStepInput = {
  at: 1,
  sessionId: 'a',
  sessionName: 'A',
  tabId: 't',
  kind: 'click',
  pageUrl: 'http://app.test/',
  pageUrlHadSecret: false
}

test('only a call that resolved commits its steps', () => {
  const r = new RunRecorder()
  const commit = (s: RecordedStepInput[]) => r.commit(s)
  expect(commitIfOk([step], 'error', commit)).toBe(0)
  expect(commitIfOk([step], 'aborted', commit)).toBe(0)
  expect(r.steps()).toEqual([])
  expect(commitIfOk([], 'ok', commit)).toBe(0)
  expect(commitIfOk([step, step], 'ok', commit)).toBe(2)
  expect(r.steps()).toHaveLength(2)
})

test('the committed steps are a copy of the buffer', () => {
  const buf = [step]
  let got: RecordedStepInput[] = []
  commitIfOk(buf, 'ok', (s) => (got = s))
  buf.push(step)
  expect(got).toHaveLength(1)
})
