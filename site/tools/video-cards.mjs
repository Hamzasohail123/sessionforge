// SVG builders for the demo video (encode-video.mjs). Pure functions: each returns an SVG Buffer that sharp
// (librsvg) renders. Canvas 1920x1080. Fonts: Noto Sans for UI text, DejaVu Sans Mono for code and terminal.
// Every text shown here comes from the caller (real call results, the exported spec, real terminal output);
// these functions only lay it out and colour it.

export const W = 1920
export const H = 1080
/** The app window on the canvas: a 36 px title bar above the 1600x900 app frame */
export const WIN = { x: 160, y: 126, width: 1600, height: 936, bar: 36 }

const SANS = "'Noto Sans', 'DejaVu Sans', 'Liberation Sans', sans-serif"
const MONO = "'DejaVu Sans Mono', 'Liberation Mono', monospace"

export const xml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const svg = (body, w = W, h = H) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`)

/** The SessionForge mark (site/favicon.svg) as an inner element at x, y and size */
export function logoMark(faviconSvg, x, y, size) {
  const inner = faviconSvg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 32 32">${inner}</svg>`
}

export function backdropSvg() {
  return svg(`<defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1020"/><stop offset="1" stop-color="#1e1b4b"/></linearGradient>
<radialGradient id="r" cx="0.12" cy="0" r="0.75"><stop offset="0" stop-color="#22d3ee" stop-opacity="0.16"/><stop offset="1" stop-color="#22d3ee" stop-opacity="0"/></radialGradient>
</defs><rect width="${W}" height="${H}" fill="url(#g)"/><rect width="${W}" height="${H}" fill="url(#r)"/>`)
}

/** Soft shadow under the window, drawn on the backdrop */
export function windowShadowSvg() {
  const { x, y, width, height } = WIN
  return svg(`<defs><filter id="s" x="-10%" y="-10%" width="120%" height="130%"><feGaussianBlur stdDeviation="22"/></filter></defs>
<rect x="${x}" y="${y + 18}" width="${width}" height="${height}" rx="14" fill="#000" fill-opacity="0.55" filter="url(#s)"/>`)
}

/** Title bar of the window (window-local coordinates, 1600x936) */
export function windowBarSvg() {
  const { width, height, bar } = WIN
  return svg(`<rect width="${width}" height="${bar + 12}" rx="12" fill="#1f2433"/>
<rect y="${bar - 1}" width="${width}" height="1" fill="#0b0f19"/>
<circle cx="22" cy="18" r="6.5" fill="#ff5f57"/><circle cx="44" cy="18" r="6.5" fill="#febc2e"/><circle cx="66" cy="18" r="6.5" fill="#28c840"/>
<text x="${width / 2}" y="24" text-anchor="middle" font-family="${SANS}" font-size="15" font-weight="600" fill="#aab2c5">SessionForge</text>`, width, height)
}

/** dest-in mask that rounds the window's corners */
export function windowMaskSvg() {
  return svg(`<rect width="${WIN.width}" height="${WIN.height}" rx="12" fill="#fff"/>`, WIN.width, WIN.height)
}

/** Caption pill at the top centre; `opacity` 0..1 */
export function captionSvg(text, opacity = 1) {
  const size = 40
  const w = Math.min(W - 120, Math.round(text.length * size * 0.53) + 72)
  const h = 76
  const x = (W - w) / 2
  const y = 26
  return svg(`<g opacity="${opacity.toFixed(3)}">
<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="38" fill="#0b1020" fill-opacity="0.86" stroke="#ffffff" stroke-opacity="0.14"/>
<text x="${W / 2}" y="${y + h / 2 + 14}" text-anchor="middle" font-family="${SANS}" font-size="${size}" font-weight="700" fill="#ffffff">${xml(text)}</text></g>`)
}

/** Hook title over the blurred first frame */
export function titleSvg(text, faviconSvg, opacity = 1) {
  return svg(`<g opacity="${opacity.toFixed(3)}">${logoMark(faviconSvg, W / 2 - 40, 340, 80)}
<text x="${W / 2}" y="580" text-anchor="middle" font-family="${SANS}" font-size="88" font-weight="700" fill="#ffffff">${xml(text)}</text></g>`)
}

/**
 * The agent's calls, bottom-left. `lines`: [{ label, result, done }]; a line without `done` shows "…".
 * Results are coloured: PASS / ✓ / 200 green, FAIL red.
 */
export function agentCardSvg(lines) {
  const size = 24
  const lh = 42
  const w = 640
  const x = 48
  // A result that doesn't fit beside its label goes on its own line, right-aligned
  const fits = (l) => (l.label.length + 2 + l.result.length) * size * 0.61 <= w - 44
  const rowsNeeded = lines.reduce((n, l) => n + (fits(l) ? 1 : 2), 0)
  const h = 70 + Math.max(rowsNeeded, 1) * lh + 14
  const y = H - 48 - h
  let row = 0
  const rows = lines
    .map((l) => {
      const ty = y + 70 + row * lh + 26
      const two = !fits(l)
      row += two ? 2 : 1
      const r = l.done ? l.result : '…'
      const fill = !l.done ? '#94a3b8' : /FAIL|✗/.test(r) ? '#f87171' : '#4ade80'
      return `<text x="${x + 22}" y="${ty}" font-family="${MONO}" font-size="${size}" fill="#e2e8f0" xml:space="preserve">${xml(l.label)}</text>
<text x="${x + w - 22}" y="${ty + (two ? lh : 0)}" text-anchor="end" font-family="${MONO}" font-size="${size}" font-weight="700" fill="${fill}">${xml(r)}</text>`
    })
    .join('\n')
  return svg(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="#0b1020" fill-opacity="0.92" stroke="#22d3ee" stroke-opacity="0.35"/>
<circle cx="${x + 30}" cy="${y + 36}" r="7" fill="#22d3ee"/>
<text x="${x + 48}" y="${y + 44}" font-family="${SANS}" font-size="24" font-weight="700" fill="#ffffff">demo-agent</text>
<text x="${x + w - 22}" y="${y + 44}" text-anchor="end" font-family="${SANS}" font-size="20" fill="#94a3b8">MCP · SessionForge tools</text>
<rect x="${x}" y="${y + 62}" width="${w}" height="1" fill="#ffffff" fill-opacity="0.1"/>
${rows}`)
}

// Simple TypeScript colouring: strings, keywords, comments
const KEYWORDS = /\b(await|async|const|import|from|test|expect)\b/g
function codeLine(line) {
  const comment = line.indexOf('//')
  const code = comment >= 0 ? line.slice(0, comment) : line
  const parts = []
  const re = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g
  let last = 0
  for (const m of code.matchAll(re)) {
    parts.push({ t: code.slice(last, m.index), kind: 'code' }, { t: m[0], kind: 'str' })
    last = m.index + m[0].length
  }
  parts.push({ t: code.slice(last), kind: 'code' })
  let out = ''
  for (const p of parts) {
    if (p.kind === 'str') out += `<tspan fill="#a5d6ff">${xml(p.t)}</tspan>`
    else {
      let s = ''
      let i = 0
      for (const m of p.t.matchAll(KEYWORDS)) {
        s += xml(p.t.slice(i, m.index)) + `<tspan fill="#ff7b72">${xml(m[0])}</tspan>`
        i = m.index + m[0].length
      }
      out += s + xml(p.t.slice(i))
    }
  }
  if (comment >= 0) out += `<tspan fill="#8b949e">${xml(line.slice(comment))}</tspan>`
  return out
}

/** The exported spec in an editor card; `reveal` 0..1 shows lines top-down. `chips`: the exported login files. */
export function codeCardSvg(path, lines, firstLineNo, reveal, chips) {
  const size = 24
  const lh = 38
  const x = 110
  const w = W - 2 * x
  const y = 140
  const h = 96 + lines.length * lh + 30
  const shown = Math.round(lines.length * Math.min(1, Math.max(0, reveal)))
  const rows = lines
    .slice(0, shown)
    .map((l, i) => {
      const ty = y + 96 + i * lh + 26
      return `<text x="${x + 72}" y="${ty}" text-anchor="end" font-family="${MONO}" font-size="${size}" fill="#6e7681">${firstLineNo + i}</text>
<text x="${x + 100}" y="${ty}" font-family="${MONO}" font-size="${size}" fill="#e6edf3" xml:space="preserve">${codeLine(l)}</text>`
    })
    .join('\n')
  const cy = y + h + 36
  let cx = x
  const chipEls = chips
    .map((c) => {
      const cw = Math.round(c.length * 22 * 0.6) + 76
      const el = `<rect x="${cx}" y="${cy}" width="${cw}" height="56" rx="28" fill="#0d1117" stroke="#4ade80" stroke-opacity="0.6"/>
<text x="${cx + 26}" y="${cy + 37}" font-family="${SANS}" font-size="24" font-weight="700" fill="#4ade80">✓</text>
<text x="${cx + 52}" y="${cy + 36}" font-family="${MONO}" font-size="22" fill="#e6edf3">${xml(c)}</text>`
      cx += cw + 16
      return el
    })
    .join('\n')
  return svg(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="#0d1117" stroke="#30363d"/>
<path d="M${x} ${y + 16}a16 16 0 0 1 16-16h${w - 32}a16 16 0 0 1 16 16v40h-${w}z" fill="#161b22"/>
<rect x="${x + 16}" y="${y + 8}" width="${Math.round(path.length * 22 * 0.6) + 48}" height="48" rx="8" fill="#0d1117"/>
<text x="${x + 40}" y="${y + 40}" font-family="${MONO}" font-size="22" fill="#e6edf3">${xml(path)}</text>
<text x="${x + w - 24}" y="${y + 40}" text-anchor="end" font-family="${SANS}" font-size="20" fill="#8b949e">from export_playwright_test</text>
${rows}
${chipEls}`)
}

/**
 * A terminal with the command and its real output. `typed`: characters of the command shown so far;
 * `reveal` 0..1: output lines shown. The summary line ("1 failed" / "1 passed") is drawn larger.
 */
export function terminalSvg(lines, typed, reveal) {
  const x = 80
  const w = W - 2 * x
  const y = 128
  const [cmd, ...out] = lines
  const bigCount = out.filter((l) => /^\s*\d+ (failed|passed)/.test(l)).length
  // The card is sized for the whole output (it doesn't grow while lines appear) and fits above the bottom edge
  const room = H - y - 28 - (64 + 24 + 6 + 36) - bigCount * 32
  const lh = Math.min(30, Math.floor(room / Math.max(out.length + 1, 1)))
  const size = Math.min(22, Math.floor(lh * 0.74))
  const h = Math.max(420, 64 + 24 + 6 + 36 + bigCount * 32 + (out.length + 1) * lh)
  const shownOut = Math.round(out.length * Math.min(1, Math.max(0, reveal)))
  const colour = (l) => {
    if (/^\s*\d+ failed/.test(l) || /✘|Error:/.test(l)) return '#f87171'
    if (/^\s*\d+ passed/.test(l) || /✓/.test(l)) return '#4ade80'
    if (/^\s*- /.test(l)) return '#4ade80'
    if (/^\s*\+( |$)/.test(l)) return '#f87171'
    return '#d1d5db'
  }
  const rows = []
  let ty = y + 64 + 24
  const c = cmd.slice(0, typed)
  rows.push(`<text x="${x + 32}" y="${ty}" font-family="${MONO}" font-size="${size + 2}" fill="#22d3ee" xml:space="preserve">${xml(c)}${typed < cmd.length ? '▌' : ''}</text>`)
  ty += lh + 6
  for (const l of out.slice(0, shownOut)) {
    const big = /^\s*\d+ (failed|passed)/.test(l)
    const text = l.replace(/\t/g, '    ')
    if (big) ty += 10
    rows.push(`<text x="${x + 32}" y="${ty + (big ? 8 : 0)}" font-family="${MONO}" font-size="${big ? 34 : size}" font-weight="${big ? 700 : 400}" fill="${colour(l)}" xml:space="preserve">${xml(text)}</text>`)
    ty += big ? lh + 22 : lh
  }
  return svg(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="#0b0f19" stroke="#334155"/>
<path d="M${x} ${y + 16}a16 16 0 0 1 16-16h${w - 32}a16 16 0 0 1 16 16v28h-${w}z" fill="#161b26"/>
<circle cx="${x + 26}" cy="${y + 22}" r="7" fill="#ff5f57"/><circle cx="${x + 50}" cy="${y + 22}" r="7" fill="#febc2e"/><circle cx="${x + 74}" cy="${y + 22}" r="7" fill="#28c840"/>
<text x="${W / 2}" y="${y + 29}" text-anchor="middle" font-family="${SANS}" font-size="18" fill="#94a3b8">Terminal</text>
${rows.join('\n')}`)
}

/** The closing card; `opacity` 0..1 for its fade-in */
export function endCardSvg(faviconSvg, opacity = 1) {
  return svg(`<g opacity="${opacity.toFixed(3)}">${logoMark(faviconSvg, W / 2 - 80, 250, 160)}
<text x="${W / 2}" y="560" text-anchor="middle" font-family="${SANS}" font-size="96" font-weight="700" fill="#ffffff">SessionForge</text>
<text x="${W / 2}" y="640" text-anchor="middle" font-family="${SANS}" font-size="36" fill="#a5b4fc">Open source · Works with Cursor, Codex, Claude Code</text>
<text x="${W / 2}" y="730" text-anchor="middle" font-family="${MONO}" font-size="36" fill="#22d3ee">github.com/Hamzasohail123/sessionforge</text></g>`)
}
