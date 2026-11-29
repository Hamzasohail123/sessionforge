// The export service (design §1.1): the only place SessionForge writes a file the user exports.
// Every write follows a native Save dialog the user answered; agents never pass a path.
import { app, clipboard, dialog, type BrowserWindow } from 'electron'
import { promises as fs, statSync } from 'fs'
import { randomBytes } from 'crypto'
import { dirname, isAbsolute, join, relative, resolve } from 'path'
import type { DatabaseManager } from './database'
import {
  CONFIRM_BUTTONS,
  confirmLoop,
  resolveSaveStub,
  safeFileName,
  startDirFor,
  type ExportKind
} from './save-dialog-core'

export type { ExportKind } from './save-dialog-core'

export interface SaveRequest {
  kind: ExportKind
  title: string
  /** File name only, no directories; sanitized again here */
  defaultName: string
  filters: Electron.FileFilter[]
  /** Omitted: no confirm step */
  confirm?: { message: string; detail: string; gitignoreLine?: string }
  /** Closes the confirm box only (Save dialogs cannot be closed) */
  signal?: AbortSignal
}

export type SaveOutcome = { saved: true; path: string } | { saved: false; reason: 'cancelled' | 'busy' }

const DEFAULT_GITIGNORE_LINE = 'playwright/.auth/\n'

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

export class ExportService {
  /** One dialog flow at a time across all kinds (UI double-clicks, agent spam) */
  private busy = false
  private lastDialog: Omit<SaveRequest, 'signal'> | null = null

  constructor(
    private readonly deps: {
      window: () => BrowserWindow | null
      settings: Pick<DatabaseManager, 'getSetting' | 'setSetting'>
    }
  ) {}

  /** Confirm (when asked) and Save dialogs. Writes nothing itself. */
  async pickPath(req: SaveRequest): Promise<SaveOutcome> {
    if (this.busy) return { saved: false, reason: 'busy' }
    this.busy = true
    try {
      return await this.dialogFlow(req)
    } finally {
      this.busy = false
    }
  }

  private async dialogFlow(req: SaveRequest): Promise<SaveOutcome> {
    const name = safeFileName(req.defaultName)
    if (process.env.SESSIONFORGE_E2E === '1') {
      // Never a real dialog in e2e: it would hang the run
      const stub = resolveSaveStub(process.env)
      if (!stub) throw new Error('E2E run without a valid SESSIONFORGE_TEST_SAVE_DIR')
      this.lastDialog = { kind: req.kind, title: req.title, defaultName: req.defaultName, filters: req.filters, confirm: req.confirm }
      if (req.signal?.aborted || stub.cancel) return { saved: false, reason: 'cancelled' }
      return { saved: true, path: join(stub.dir, name) }
    }

    const win = this.deps.window()
    if (!win || win.isDestroyed()) {
      console.error('[export] no window')
      throw new Error('Window not found')
    }
    if (req.confirm) {
      const { message, detail } = req.confirm
      const line = req.confirm.gitignoreLine ?? DEFAULT_GITIGNORE_LINE
      const answer = await confirmLoop(
        async () =>
          (
            await dialog.showMessageBox(win, {
              type: 'warning',
              buttons: [...CONFIRM_BUTTONS],
              defaultId: 0,
              cancelId: 0,
              noLink: true,
              title: req.title,
              message,
              detail,
              signal: req.signal
            })
          ).response,
        () => clipboard.writeText(line),
        req.signal
      )
      if (answer === 'cancelled') return { saved: false, reason: 'cancelled' }
    }

    const startDir = startDirFor(req.kind, this.lastDir(req.kind), isDir)
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: req.title,
      defaultPath: join(startDir, name),
      filters: req.filters,
      properties: ['createDirectory', 'showOverwriteConfirmation']
    })
    if (canceled || !filePath) return { saved: false, reason: 'cancelled' }
    if (!isAbsolute(filePath)) {
      console.warn('[export] dialog returned a non-absolute path')
      return { saved: false, reason: 'cancelled' }
    }
    // A folder the user picked, never file contents
    this.deps.settings.setSetting(`exports.lastDir.${req.kind}`, dirname(filePath))
    return { saved: true, path: filePath }
  }

  private lastDir(kind: ExportKind): string {
    const stored = this.deps.settings.getSetting(`exports.lastDir.${kind}`)
    if (stored && isAbsolute(stored) && isDir(stored)) return stored
    try {
      return app.getPath('documents')
    } catch {
      return app.getPath('home')
    }
  }

  /** Atomic write with mode 0600: temp file in the same folder, fchmod, rename. Mode is ignored on Windows. */
  async writeFile(path: string, data: string | Buffer): Promise<void> {
    if (!isAbsolute(path)) throw new Error('Export path must be absolute')
    const tmp = join(dirname(path), `.${safeFileName(path)}.${randomBytes(6).toString('hex')}.tmp`)
    let fh: fs.FileHandle | undefined
    try {
      fh = await fs.open(tmp, 'wx', 0o600)
      await fh.writeFile(data)
      // Umask-proof
      await fh.chmod(0o600)
      await fh.close()
      fh = undefined
      await fs.rename(tmp, path)
    } catch (e) {
      await fh?.close().catch(() => undefined)
      await fs.rm(tmp, { force: true }).catch(() => undefined)
      console.error(`[export] write failed: ${(e as NodeJS.ErrnoException).code ?? 'unknown'}`)
      throw e
    }
  }

  /** The main file plus files next to it (report screenshots); extra folders are created with mode 0700. */
  async writeFiles(path: string, main: string, extra: Array<{ relPath: string; data: Buffer }>): Promise<void> {
    const base = dirname(path)
    for (const f of extra) {
      const target = resolve(base, f.relPath)
      const rel = relative(base, target)
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('Extra export files must stay next to the main file')
      await fs.mkdir(dirname(target), { recursive: true, mode: 0o700 })
      await this.writeFile(target, f.data)
    }
    await this.writeFile(path, main)
  }

  /** The last request the e2e stub answered (null if none). */
  lastDialogForTest(): Omit<SaveRequest, 'signal'> | null {
    if (process.env.SESSIONFORGE_E2E !== '1') throw new Error('lastDialogForTest is only available in e2e runs')
    return this.lastDialog
  }
}
