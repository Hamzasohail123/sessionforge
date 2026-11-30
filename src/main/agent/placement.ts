// Pane placement for open and set_layout (design §14). Pure over the layout state.
import { AgentError } from './errors'
import type { LayoutMode, PaneId } from '../types'

export interface PlaceState {
  mode: LayoutMode
  activePaneId: PaneId
  panes: Array<{ paneId: PaneId; tabId: string | null; sessionId: string | null }>
}

const COUNTS: Record<LayoutMode, number> = { single: 1, columns: 2, rows: 2, grid: 4 }
export const paneIdOf = (n: number): PaneId => `pane-${n}` as PaneId
export const paneNumber = (id: PaneId): number => Number(id.slice(5))

function notInLayout(n: number): AgentError {
  return new AgentError(
    'pane_not_in_layout',
    `Pane ${n} is not in the current layout.`,
    `Call set_layout with a mode that has ${n} panes.`
  )
}

/** Name of a session for an error, or undefined when it is hidden from agents. */
export type NameOf = (sessionId: string) => string | undefined
const noNames: NameOf = () => undefined
/** `session "Bob"`, or a neutral phrase for a hidden session, so its name never reaches the agent */
const describe = (nameOf: NameOf, sessionId: string): string => {
  const name = nameOf(sessionId)
  return name === undefined ? 'a session not shared with agents' : `session "${name}"`
}

function cannotReplace(n: number, sessionId: string, nameOf: NameOf): AgentError {
  return new AgentError(
    'permission_denied',
    `Pane ${n} shows ${describe(nameOf, sessionId)}, which you can't control, so it can't be replaced.`,
    'Put the session in another pane; panes you leave out or list unchanged need no access.'
  )
}

export interface PaneChoice {
  paneId: PaneId
  /** Mode to switch to first (growing the layout) */
  grow?: LayoutMode
}

/**
 * For open: requested pane, a pane with this session, an empty pane, grow, then (all panes full) the
 * focused pane if you control its session, else another pane you control.
 */
export function choosePane(
  state: PlaceState,
  sessionId: string,
  canControl: (sessionId: string) => boolean,
  requested?: number,
  nameOf: NameOf = noNames
): PaneChoice {
  const occupantOk = (sid: string | null) => sid === null || sid === sessionId || canControl(sid)
  if (requested !== undefined) {
    const pane = state.panes.find((p) => p.paneId === paneIdOf(requested))
    if (!pane) throw notInLayout(requested)
    if (!occupantOk(pane.sessionId)) throw cannotReplace(requested, pane.sessionId!, nameOf)
    return { paneId: pane.paneId }
  }
  const same = state.panes.find((p) => p.sessionId === sessionId)
  if (same) return { paneId: same.paneId }
  const empty = state.panes.find((p) => p.tabId === null)
  if (empty) return { paneId: empty.paneId }
  const grown: LayoutMode | null = state.mode === 'single' ? 'columns' : state.mode === 'grid' ? null : 'grid'
  if (grown) return { paneId: paneIdOf(state.panes.length + 1), grow: grown }
  const controllable = state.panes.filter((p) => occupantOk(p.sessionId))
  const pick = controllable.find((p) => p.paneId === state.activePaneId) ?? controllable[0]
  if (pick) return { paneId: pick.paneId }
  const shown = state.panes.map((p) => `pane ${paneNumber(p.paneId)}: ${describe(nameOf, p.sessionId ?? '')}`).join(', ')
  throw new AgentError(
    'no_pane_available',
    `Every pane shows a session you can't control (${shown}).`,
    'Ask the user to free a pane or give agents control of one of these sessions.'
  )
}

export interface LayoutRequest {
  mode?: LayoutMode
  panes?: Array<{ pane: number; session: string | null }>
  focus?: number
}

export interface LayoutPlan {
  mode?: LayoutMode
  assignments: Array<{ paneId: PaneId; sessionId: string | null }>
  focus?: PaneId
}

/**
 * For set_layout. Sessions in req.panes are already resolved to ids. Control is needed only for what
 * changes: a session placed in a pane, the occupant it replaces, and occupants a smaller mode removes.
 * A listed pane that already shows its session (or stays empty) is unchanged and needs no access.
 */
export function planLayout(
  state: PlaceState,
  req: LayoutRequest,
  canControl: (sessionId: string) => boolean,
  nameOf: NameOf = noNames
): LayoutPlan {
  const mode = req.mode ?? state.mode
  const count = COUNTS[mode]
  const occupant = (n: number) => state.panes.find((p) => p.paneId === paneIdOf(n))?.sessionId ?? null

  if (req.mode && COUNTS[req.mode] < state.panes.length) {
    for (let n = COUNTS[req.mode] + 1; n <= state.panes.length; n++) {
      const sid = occupant(n)
      if (sid !== null && !canControl(sid)) {
        throw new AgentError(
          'permission_denied',
          `Mode ${req.mode} would remove pane ${n}, which shows ${describe(nameOf, sid)} that you can't control.`,
          `Use a mode that keeps pane ${n}, or leave mode out.`
        )
      }
    }
  }

  const assignments: LayoutPlan['assignments'] = []
  for (const a of req.panes ?? []) {
    if (a.pane > count) throw notInLayout(a.pane)
    const sid = occupant(a.pane)
    if (sid === a.session) continue
    if (a.session !== null && !canControl(a.session)) {
      const who = describe(nameOf, a.session)
      throw new AgentError(
        'permission_denied',
        `Pane ${a.pane}: ${who} is read-only for agents, so it can't be placed.`,
        `Leave pane ${a.pane} out of panes, or ask the user to give agents Control of ${who} in Settings → MCP Server / Agent Bridge (production sessions stay read-only).`
      )
    }
    if (sid !== null && !canControl(sid)) throw cannotReplace(a.pane, sid, nameOf)
    assignments.push({ paneId: paneIdOf(a.pane), sessionId: a.session })
  }

  let focus: PaneId | undefined
  if (req.focus !== undefined) {
    if (req.focus > count) throw notInLayout(req.focus)
    focus = paneIdOf(req.focus)
  }
  return { mode: req.mode, assignments, focus }
}
