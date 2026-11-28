// Pure parts of the export service (design §1.1, impl-plan D1): the e2e Save-dialog stub, the
// confirm loop and the start-folder rule. No electron import, so unit specs load it in plain Node.
import { basename, isAbsolute, join } from 'path'

export type ExportKind = 'auth' | 'report' | 'spec'

export interface SaveStub {
  dir: string
  cancel: boolean
}

/**
 * Test-only Save dialog: null unless SESSIONFORGE_E2E=1 and SESSIONFORGE_TEST_SAVE_DIR is an absolute
 * path. SESSIONFORGE_TEST_SAVE_CANCEL=1 makes it cancel. Read per call, never cached.
 */
export function resolveSaveStub(env: NodeJS.ProcessEnv): SaveStub | null {
  if (env.SESSIONFORGE_E2E !== '1') return null
  const dir = env.SESSIONFORGE_TEST_SAVE_DIR
  if (!dir || !isAbsolute(dir)) return null
  return { dir, cancel: env.SESSIONFORGE_TEST_SAVE_CANCEL === '1' }
}

/** Confirm-box buttons, in order: Cancel (default and cancel id), Copy .gitignore line, Export… */
export const CONFIRM_BUTTONS = ['Cancel', 'Copy .gitignore line', 'Export…'] as const
export const CONFIRM_COPY = 1
export const CONFIRM_EXPORT = 2
/** "Copy .gitignore line" re-shows the box at most this many times, then counts as Cancel */
export const MAX_CONFIRM_COPIES = 5

/**
 * Show the confirm box until the user exports or cancels. "Copy .gitignore line" copies and shows it
 * again. An aborted signal is checked before every show (the first included) and after each answer.
 */
export async function confirmLoop(
  show: () => Promise<number>,
  copy: () => void,
  signal?: AbortSignal
): Promise<'export' | 'cancelled'> {
  for (let copies = 0; copies < MAX_CONFIRM_COPIES; ) {
    if (signal?.aborted) return 'cancelled'
    const response = await show()
    if (signal?.aborted) return 'cancelled'
    if (response === CONFIRM_EXPORT) return 'export'
    if (response !== CONFIRM_COPY) return 'cancelled'
    copy()
    copies++
  }
  return 'cancelled'
}

/** Folder the Save dialog opens in: Playwright's usual folders under lastDir when they exist. */
export function startDirFor(kind: ExportKind, lastDir: string, exists: (dir: string) => boolean): string {
  const sub = kind === 'auth' ? join(lastDir, 'playwright', '.auth') : kind === 'spec' ? join(lastDir, 'tests') : null
  return sub && exists(sub) ? sub : lastDir
}

/** A default file name without folders or characters file systems reject. */
export function safeFileName(name: string, fallback = 'export'): string {
  // eslint-disable-next-line no-control-regex -- control characters are not valid in file names
  const cleaned = basename(name.replace(/\\/g, '/')).replace(/[<>:"|?*\u0000-\u001f]/g, '_').trim()
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : fallback
}
