// Commit-on-success for recorded steps (launch design §1.3). Pure: the runner buffers a call's steps
// and only a call whose run() resolved without an abort commits them.

export type CallOutcome = 'ok' | 'error' | 'aborted'

/** Commits the buffer only for 'ok' with at least one step; returns how many steps were committed. */
export function commitIfOk<T>(buffer: readonly T[], outcome: CallOutcome, commit: (steps: T[]) => void): number {
  if (outcome !== 'ok' || buffer.length === 0) return 0
  commit([...buffer])
  return buffer.length
}
