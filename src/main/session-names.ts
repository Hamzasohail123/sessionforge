// Session name rules shared by create, rename, import and the startup migration. No Electron imports.
import { SESSION_NAME_MAX } from './constants'

const key = (name: string) => name.trim().toLowerCase()

/** Two names are the same session name when they match ignoring case and surrounding spaces. */
export function sameName(a: string, b: string): boolean {
  return key(a) === key(b)
}

/**
 * base when no taken name matches it (ignoring case), else " 2" … " 99", then a timestamp suffix. The
 * base is cut so the name with its suffix fits SESSION_NAME_MAX, the limit rename checks.
 */
export function uniqueSessionName(base: string, taken: Iterable<string>): string {
  const used = new Set(Array.from(taken, key))
  const trimmed = base.trim()
  const fit = (suffix: string) => `${trimmed.slice(0, SESSION_NAME_MAX - suffix.length).trimEnd()}${suffix}`
  const name = fit('')
  if (!used.has(key(name))) return name
  for (let i = 2; i <= 99; i++) {
    const numbered = fit(` ${i}`)
    if (!used.has(key(numbered))) return numbered
  }
  return fit(` ${Date.now()}`)
}

/**
 * Renames that make stored names unique: the oldest holder of a name (by createdAt, then id) keeps it,
 * later ones get " 2", " 3" …. Returns only the sessions whose name changes; ids never change.
 */
export function planNameMigration(
  sessions: ReadonlyArray<{ id: string; name: string; createdAt: number }>
): Array<{ id: string; name: string }> {
  const ordered = [...sessions].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  // Every original name plus each new one, so a rename never takes a name a later session already
  // holds ("test", "Test", "test 2" → "Test" becomes "Test 3")
  const claimed = new Set(ordered.map((s) => key(s.name)))
  const kept = new Set<string>()
  const renames: Array<{ id: string; name: string }> = []
  for (const s of ordered) {
    if (!kept.has(key(s.name))) {
      kept.add(key(s.name))
      continue
    }
    const name = uniqueSessionName(s.name, claimed)
    kept.add(key(name))
    claimed.add(key(name))
    renames.push({ id: s.id, name })
  }
  return renames
}
