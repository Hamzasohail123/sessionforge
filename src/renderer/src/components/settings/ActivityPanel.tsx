import { Fragment, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '../ui/button'
import { callMain } from '../../lib/ipc'
import { cn } from '../../lib/utils'
import { toast } from '../ui/use-toast'
import { Badge, SettingsCard, SettingsPage } from './shared'
import { useActivity, useAgentBridgeData, useRecorder, useReport } from './agent-data'
const OUTCOME_TONE = { ok: 'green', error: 'red', denied: 'amber' } as const
const RESULT_TONE = { pass: 'green', fail: 'red' } as const
function TestReportCard() {
  const { queryClient } = useAgentBridgeData()
  const { data } = useReport()
  const rows = data?.rows ?? []
  const summary = data?.summary
  const exportCsv = async () => {
    const o = await callMain(window.api.agent.report.exportCsv())
    if (!o) return
    if (o.saved) toast({ title: `Saved ${o.rows} checks and ${o.screenshots} screenshots`, description: o.path })
    else if (o.reason === 'busy') toast({ title: 'Another export is already open', description: 'Finish or cancel it first.' })
    else if (o.reason === 'cancelled') toast({ title: 'Export cancelled' })
    else toast({ title: 'No checks to export yet' })
  }
  const clear = () =>
    callMain(window.api.agent.report.clear()).then(() => queryClient.invalidateQueries({ queryKey: ['agent-report'] }))
  return (
    <SettingsCard
      testid="report-card"
      title="Test report"
      description="PASS/FAIL checks from the assert tool since the last clear, with screenshots. Kept in memory only."
      action={
        <div className="flex gap-2">
          <Button size="sm" variant="outline" data-testid="report-export" disabled={rows.length === 0} onClick={() => void exportCsv()}>
            Export CSV…
          </Button>
          <Button size="sm" variant="outline" data-testid="report-clear" disabled={rows.length === 0} onClick={() => void clear()}>
            Clear
          </Button>
        </div>
      }
    >
      {rows.length === 0 ? (
        <p data-testid="report-empty" className="text-[13px] text-muted-foreground">
          No checks yet. Agents add rows with the assert tool.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="space-y-1 text-[13px]">
            <p data-testid="report-totals" className="font-semibold">
              {summary?.passed ?? 0} passed, {summary?.failed ?? 0} failed
            </p>
            <ul className="space-y-0.5 text-muted-foreground">
              {(summary?.sessions ?? []).map((s) => (
                <li key={s.sessionId} data-testid="report-session">
                  {s.name}: {s.passed} passed, {s.failed} failed
                </li>
              ))}
            </ul>
          </div>
          <div className="max-h-[30vh] overflow-auto rounded-lg border">
            <table className="w-full table-fixed text-xs">
              <thead className="sticky top-0 bg-muted/90 text-left text-[11px] uppercase tracking-wide text-muted-foreground backdrop-blur">
                <tr>
                  <th className="w-20 px-2 py-2 font-medium">Time</th>
                  <th className="px-2 py-2 font-medium">Case</th>
                  <th className="w-28 px-2 py-2 font-medium">Session</th>
                  <th className="w-36 px-2 py-2 font-medium">Check</th>
                  <th className="w-16 px-2 py-2 font-medium">Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-testid="report-row" className="border-t hover:bg-muted/40">
                    <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{new Date(r.at).toLocaleTimeString()}</td>
                    <td className="truncate px-2 py-1.5" title={r.caseName}>
                      {r.caseName}
                    </td>
                    <td className="truncate px-2 py-1.5">{r.sessionName}</td>
                    <td className="truncate px-2 py-1.5" title={`Expected: ${r.expected}\nActual: ${r.actual}`}>
                      {r.check}
                    </td>
                    <td className="px-2 py-1.5">
                      <Badge tone={RESULT_TONE[r.result]}>{r.result.toUpperCase()}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </SettingsCard>
  )
}
/** Recorded agent steps → a Playwright spec (launch design §4.4). All sessions start checked. */
function PlaywrightTestCard() {
  const { data: summary = [] } = useRecorder()
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set())
  const checked = summary.filter((s) => !unchecked.has(s.sessionId))
  const toggle = (id: string) =>
    setUnchecked((u) => {
      const n = new Set(u)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const exportSpec = async () => {
    const o = await callMain(window.api.agent.recorder.exportSpec({ sessionIds: checked.map((s) => s.sessionId).slice(0, 8) }))
    if (!o) return
    if (o.saved) toast({ title: 'Saved the Playwright test', description: `${o.path}. Export these logins first: ${o.loginFiles.join(', ')}` })
    else if (o.reason === 'busy') toast({ title: 'Another export is already open', description: 'Finish or cancel it first.' })
    else if (o.reason === 'cancelled') toast({ title: 'Export cancelled' })
    else toast({ title: 'No recorded steps to export yet' })
  }
  return (
    <SettingsCard
      testid="spec-card"
      title="Playwright test"
      description="The agent's successful steps (open, click, type, assert…) as a .spec.ts. Kept in memory until the bridge stops."
      action={
        <Button size="sm" variant="outline" data-testid="export-spec" disabled={checked.length === 0} onClick={() => void exportSpec()}>
          Export Playwright test…
        </Button>
      }
    >
      {summary.length === 0 ? (
        <p data-testid="spec-empty" className="text-[13px] text-muted-foreground">
          No recorded steps yet.
        </p>
      ) : (
        <ul className="space-y-1 text-[13px]">
          {summary.map((s) => (
            <li key={s.sessionId}>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  data-testid={`spec-session-${s.sessionId}`}
                  checked={!unchecked.has(s.sessionId)}
                  onChange={() => toggle(s.sessionId)}
                  className="h-4 w-4 accent-[hsl(var(--primary))]"
                />
                {s.sessionName} ({s.steps} {s.steps === 1 ? 'step' : 'steps'})
              </label>
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  )
}
export function ActivityPanel() {
  const { queryClient } = useAgentBridgeData()
  const { data: activity = [] } = useActivity()
  const [open, setOpen] = useState<Set<number>>(new Set())
  const toggle = (id: number) =>
    setOpen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  return (
    <SettingsPage>
      <TestReportCard />
      <PlaywrightTestCard />
      <SettingsCard
        title="Agent activity"
        description="Every tool call, newest first. Kept in memory only, with secrets redacted. Clear also clears the test report and the recorded steps."
        action={
          <Button
            size="sm"
            variant="outline"
            data-testid="activity-clear"
            onClick={() =>
              callMain(window.api.agent.clearActivity()).then(() => {
                queryClient.setQueryData(['agent-activity'], [])
                void queryClient.invalidateQueries({ queryKey: ['agent-report'] })
                void queryClient.invalidateQueries({ queryKey: ['agent-recorder'] })
              })
            }
          >
            Clear
          </Button>
        }
      >
        <div data-testid="agent-activity" className="max-h-[52vh] overflow-auto rounded-lg border">
          {activity.length === 0 ? (
            <p className="p-3 text-[13px] text-muted-foreground">No agent activity yet.</p>
          ) : (
            <table className="w-full table-fixed text-xs">
              <thead className="sticky top-0 bg-muted/90 text-left text-[11px] uppercase tracking-wide text-muted-foreground backdrop-blur">
                <tr>
                  <th className="w-8 px-2 py-2" aria-label="Details" />
                  <th className="w-20 px-2 py-2 font-medium">Time</th>
                  <th className="w-32 px-2 py-2 font-medium">Client</th>
                  <th className="w-32 px-2 py-2 font-medium">Tool</th>
                  <th className="px-2 py-2 font-medium">Session</th>
                  <th className="w-36 px-2 py-2 font-medium">Outcome</th>
                  <th className="w-20 px-2 py-2 text-right font-medium">Duration</th>
                </tr>
              </thead>
              <tbody>
                {activity.map((e) => {
                  const expanded = open.has(e.id)
                  return (
                    <Fragment key={e.id}>
                      <tr data-testid="agent-activity-row" className="border-t hover:bg-muted/40">
                        <td className="px-2 py-1.5">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            aria-label={`Arguments of ${e.tool}`}
                            onClick={() => toggle(e.id)}
                            className="rounded p-0.5 text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', expanded && 'rotate-90')} />
                          </button>
                        </td>
                        <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{new Date(e.at).toLocaleTimeString()}</td>
                        <td className="truncate px-2 py-1.5" title={e.client}>
                          {e.client}
                        </td>
                        <td className="truncate px-2 py-1.5 font-mono font-semibold">{e.tool}</td>
                        <td className="truncate px-2 py-1.5">{e.sessionName ?? ''}</td>
                        <td className="px-2 py-1.5">
                          <Badge tone={OUTCOME_TONE[e.outcome]} className="max-w-full truncate">
                            {e.outcome}
                            {e.code ? ` ${e.code}` : ''}
                          </Badge>
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">{e.durationMs} ms</td>
                      </tr>
                      <tr data-testid="agent-activity-args" hidden={!expanded} className="bg-muted/30">
                        <td />
                        <td colSpan={6} className="px-2 pb-2">
                          <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-muted-foreground">{e.args}</pre>
                        </td>
                      </tr>
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </SettingsCard>
    </SettingsPage>
  )
}
