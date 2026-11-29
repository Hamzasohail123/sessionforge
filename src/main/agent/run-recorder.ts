// The agent's successful actions, kept in memory for export_playwright_test (launch design §4.1). Pure.
// Steps hold redacted URLs and never a typed password (the step builder in tools.ts enforces that).
import type { LocatorDescriptor } from './page-scripts'

export type StepKind = 'open' | 'navigate' | 'back' | 'reload' | 'click' | 'type' | 'select' | 'press' | 'wait_for' | 'assert'

export interface RecordedStep {
  seq: number
  at: number
  sessionId: string
  sessionName: string
  tabId: string
  kind: StepKind
  /** Redacted URL of the tab before the action (every step) */
  pageUrl: string
  /** redactUrl changed pageUrl */
  pageUrlHadSecret: boolean
  /** Redacted target URL (open/navigate); the URL after the action (back) */
  url?: string
  urlHadSecret?: boolean
  loc?: LocatorDescriptor
  selector?: string
  /** element ref the agent used (for the "element was gone" TODO) */
  ref?: string
  /** type: only when not secret */
  text?: string
  /** type / value_equals: the raw text was NOT stored */
  secret?: 'password' | 'redacted'
  clear?: boolean
  submit?: boolean
  clickCount?: 1 | 2
  force?: boolean
  values?: string[]
  key?: string
  modifiers?: string[]
  wait?: { text?: string; selector?: string; urlContains?: string; networkIdle?: true; state: 'present' | 'absent' }
  check?: {
    kind: 'text_visible' | 'text_hidden' | 'url_contains' | 'title_contains' | 'element'
    value?: string
    state?: string
    valueEquals?: string
    result: 'pass' | 'fail'
  }
}

export type RecordedStepInput = Omit<RecordedStep, 'seq'>

export interface RecorderSummaryEntry {
  sessionId: string
  sessionName: string
  steps: number
}

export class RunRecorder {
  private list: RecordedStep[] = []
  private nextSeq = 1
  private droppedCount = 0

  constructor(private readonly max = 300) {}

  /** Oldest steps are dropped beyond max. */
  commit(steps: RecordedStepInput[]): void {
    for (const s of steps) this.list.push({ ...s, seq: this.nextSeq++ })
    const over = this.list.length - this.max
    if (over > 0) {
      this.list.splice(0, over)
      this.droppedCount += over
    }
  }

  /** In seq order; lastSteps keeps the newest n after the session filter. */
  steps(filter: { sessionIds?: Set<string>; lastSteps?: number } = {}): RecordedStep[] {
    let out = filter.sessionIds ? this.list.filter((s) => filter.sessionIds!.has(s.sessionId)) : [...this.list]
    if (filter.lastSteps !== undefined) out = out.slice(Math.max(0, out.length - filter.lastSteps))
    return out
  }

  /** Per session, in first-step order. */
  summary(): RecorderSummaryEntry[] {
    const by = new Map<string, RecorderSummaryEntry>()
    for (const s of this.list) {
      const e = by.get(s.sessionId)
      if (e) {
        e.steps++
        e.sessionName = s.sessionName
      } else by.set(s.sessionId, { sessionId: s.sessionId, sessionName: s.sessionName, steps: 1 })
    }
    return [...by.values()]
  }

  /** Whether the cap dropped steps since the last clear. */
  get droppedOldest(): boolean {
    return this.droppedCount > 0
  }

  dropSession(id: string): void {
    this.list = this.list.filter((s) => s.sessionId !== id)
  }

  clear(): void {
    this.list = []
    this.droppedCount = 0
  }
}
