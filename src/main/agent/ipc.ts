// agent:* IPC handlers (design §16). Zod-validated; the token never crosses IPC (copies run in main).
import { clipboard, ipcMain } from 'electron'
import { homedir } from 'os'
import { basename } from 'path'
import { z } from 'zod'
import type { AgentBridge } from './mcp-server'
import { APPROVAL_PRESETS, EDITOR_IDS, SNIPPET_KINDS, type ReportExportOutcome, type SpecExportOutcome } from './types'
import { specFor } from './tools'
import { reportFileName, screenshotRelPath, toCsv } from './test-report'
import { sessionSlug } from '../storage-state'
import { shellExport } from './snippets'
import { applyApproval, getApprovals, previewApproval, type ApprovalDeps } from './approvals'
import { editorDisplayPath, resolveConfigPaths } from './approvals/paths'
import { presetText } from './approvals/presets'
const Id = z.string().uuid()
const SetGrant = z.object({
  sessionId: Id,
  level: z.enum(['hidden', 'read', 'control']),
  confirm: z.string().max(200).optional()
})
const CopySnippet = z.object({ kind: z.enum(SNIPPET_KINDS), inlineToken: z.boolean() })
// Editor approvals: only an editor id and a preset id (plus the previewed hash) ever cross IPC; main picks the path
const ApprovalPickSchema = z.object({ editor: z.enum(EDITOR_IDS), preset: z.enum(APPROVAL_PRESETS) }).strict()
const ApprovalApplySchema = ApprovalPickSchema.extend({ expectedSha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict()
const NoInput = z.undefined()
const CSV_FILTERS = [{ name: 'CSV', extensions: ['csv'] }]
const SPEC_FILTERS = [{ name: 'TypeScript', extensions: ['ts'] }]
const ExportSpecInput = z.object({ sessionIds: z.array(Id).min(1).max(8) }).strict()

/** sessionforge-YYYYMMDD-HHmm.spec.ts in local time */
function specFileName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `sessionforge-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.spec.ts`
}

/** The same spec as export_playwright_test, saved where the user picks (finding 9: no steps, no dialog). */
async function exportSpec(bridge: AgentBridge, sessionIds: string[]): Promise<SpecExportOutcome> {
  const sessions = () =>
    sessionIds.map((id) => bridge.sm.getSession(id)).filter((s): s is NonNullable<typeof s> => !!s)
  if (!specFor(bridge, sessions(), 'SessionForge agent run')) return { saved: false, reason: 'empty' }
  if (!bridge.exports) throw new Error('Export is not available')
  const pick = await bridge.exports.pickPath({
    kind: 'spec',
    title: 'Export Playwright test',
    defaultName: specFileName(new Date()),
    filters: SPEC_FILTERS
  })
  if (!pick.saved) return { saved: false, reason: pick.reason }
  // Built after the dialog: a session hidden meanwhile is already gone from the recorder
  const spec = specFor(bridge, sessions(), 'SessionForge agent run')
  if (!spec) return { saved: false, reason: 'empty' }
  await bridge.exports.writeFile(pick.path, spec.code)
  console.log(`[export] Playwright spec saved (${spec.statementCount} statements)`)
  return { saved: true, path: pick.path, loginFiles: spec.storageStateFiles.map((f) => f.file) }
}

/** CSV next to a screenshots folder, written through the export service after the Save dialog. */
async function exportReportCsv(bridge: AgentBridge): Promise<ReportExportOutcome> {
  if (bridge.report.list().length === 0) return { saved: false, reason: 'empty' }
  if (!bridge.exports) throw new Error('Export is not available')
  const pick = await bridge.exports.pickPath({
    kind: 'report',
    title: 'Export test report',
    defaultName: reportFileName(new Date()),
    filters: CSV_FILTERS
  })
  if (!pick.saved) return { saved: false, reason: pick.reason }
  // Read after the dialog: a session hidden meanwhile is already gone from the report
  const rows = bridge.report.list()
  const pngs = new Map(bridge.report.pngs().map((p) => [p.id, p.png]))
  const extra: Array<{ relPath: string; data: Buffer }> = []
  const csv = toCsv(rows, (row, n) => {
    const png = pngs.get(row.id)
    if (!png) return ''
    const relPath = screenshotRelPath(basename(pick.path), n, sessionSlug(row.sessionName), row.result)
    extra.push({ relPath, data: png })
    return relPath
  })
  await bridge.exports.writeFiles(pick.path, csv, extra)
  console.log(`[export] test report saved (${rows.length} rows, ${extra.length} screenshots)`)
  return { saved: true, path: pick.path, rows: rows.length, screenshots: extra.length }
}
function valid<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input)
  if (!r.success) {
    console.warn('[approvals] invalid input')
    throw new Error('Invalid input')
  }
  return r.data
}
export function registerAgentIpc(bridge: AgentBridge): void {
  ipcMain.handle('agent:getStatus', async () => bridge.getStatus())
  ipcMain.handle('agent:setEnabled', async (_, enabled: unknown) => bridge.setEnabled(z.boolean().parse(enabled)))
  ipcMain.handle('agent:copyToken', async () => {
    clipboard.writeText(bridge.tokenValue())
  })
  ipcMain.handle('agent:copyExportLine', async () => {
    clipboard.writeText(shellExport({ port: 0, scriptPath: '', token: bridge.tokenValue() }))
  })
  ipcMain.handle('agent:rotateToken', async () => bridge.rotateToken())
  ipcMain.handle('agent:getGrants', async () => bridge.getGrants())
  ipcMain.handle('agent:setGrant', async (_, input: unknown) => {
    const { sessionId, level, confirm } = SetGrant.parse(input)
    return bridge.setGrant(sessionId, level, confirm)
  })
  ipcMain.handle('agent:stop', async (_, sessionId: unknown) => {
    bridge.stopSession(Id.parse(sessionId))
  })
  ipcMain.handle('agent:getSnippets', async () => bridge.getSnippets(false))
  ipcMain.handle('agent:copySnippet', async (_, input: unknown) => {
    const { kind, inlineToken } = CopySnippet.parse(input)
    clipboard.writeText(bridge.getSnippets(inlineToken)[kind].text)
  })
  ipcMain.handle('agent:getActivity', async () => bridge.getActivity())
  ipcMain.handle('agent:clearActivity', async () => {
    bridge.clearActivity()
  })
  // Test report (assert results): no arguments cross; the Save dialog picks the CSV path in main
  ipcMain.handle('agent:report:list', async (_, input: unknown) => {
    NoInput.parse(input)
    return { summary: bridge.report.summary(), rows: bridge.report.list() }
  })
  ipcMain.handle('agent:report:clear', async (_, input: unknown) => {
    NoInput.parse(input)
    bridge.clearReport()
  })
  ipcMain.handle('agent:report:exportCsv', async (_, input: unknown): Promise<ReportExportOutcome> => {
    NoInput.parse(input)
    return exportReportCsv(bridge)
  })
  // Recorded agent steps → Playwright spec; only session ids cross, main picks the path in a Save dialog
  ipcMain.handle('agent:recorder:summary', async (_, input: unknown) => {
    NoInput.parse(input)
    return bridge.recorderSummary()
  })
  ipcMain.handle('agent:recorder:exportSpec', async (_, input: unknown): Promise<SpecExportOutcome> => {
    const { sessionIds } = ExportSpecInput.parse(input)
    return exportSpec(bridge, sessionIds)
  })
  // Editor approval presets. Paths come from the environment once at startup: the injected
  // SESSIONFORGE_EDITOR_CONFIG_HOME (tests) always wins, and a relative value disables the feature.
  const paths = resolveConfigPaths(process.env, homedir())
  if (paths.error) console.error('[approvals]', paths.error)
  const deps = (): ApprovalDeps => ({
    paths,
    homedir: homedir(),
    readOnlyTools: bridge.readOnlyToolNames(),
    liveToken: bridge.tokenValue()
  })
  ipcMain.handle('agent:getApprovals', async () => getApprovals(deps()))
  ipcMain.handle('agent:previewApproval', async (_, input: unknown) =>
    previewApproval(deps(), valid(ApprovalPickSchema, input))
  )
  ipcMain.handle('agent:applyApproval', async (_, input: unknown) => applyApproval(deps(), valid(ApprovalApplySchema, input)))
  ipcMain.handle('agent:copyApprovalText', async (_, input: unknown) => {
    const { editor, preset } = valid(ApprovalPickSchema, input)
    if (paths.error) throw new Error(paths.error)
    clipboard.writeText(presetText(editor, preset, bridge.readOnlyToolNames(), editorDisplayPath(paths, editor, homedir())))
  })
}
