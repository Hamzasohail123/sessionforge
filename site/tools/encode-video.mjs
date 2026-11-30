// Builds the demo video from what capture.spec.ts "video" recorded (frames.json version 2):
//   site/assets/video/demo.mp4 and demo.webm (1280x720, 30 fps, silent), demo-poster.webp, docs/release/demo.gif
//   (README) and a 1920x1080 master in test-artifacts/screenshots/site-video/ (not committed).
// Every output frame is rendered here with sharp (30 fps, 1920x1080), then ffmpeg encodes the image sequence.
// App frames are real recorder frames (the shell plus its pane views); the agent card shows the real MCP calls
// at their real times; the code card is the real export_playwright_test output; the terminal cards are the
// real `npx playwright test` output (run-*.txt, edits listed in capture.spec.ts terminalCard). Captions, the
// window frame, camera moves and fades are editorial and live in the EDL below.
// Regenerate everything (capture + encode): bash site/tools/make-demo-video.sh
// Tools come from a throwaway prefix (not the app's package.json):
//   npm install --prefix /tmp/sessionforge-site-tools sharp@0.35 ffmpeg-static@5 axe-core@4
// Usage: node site/tools/encode-video.mjs
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  H,
  W,
  WIN,
  agentCardSvg,
  backdropSvg,
  captionSvg,
  codeCardSvg,
  endCardSvg,
  terminalSvg,
  titleSvg,
  windowBarSvg,
  windowMaskSvg,
  windowShadowSvg
} from './video-cards.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const toolsReq = createRequire(join(process.env.SF_SITE_TOOLS ?? '/tmp/sessionforge-site-tools', 'package.json'))
const sharp = toolsReq('sharp')
const ffmpeg = toolsReq('ffmpeg-static')

const FRAMES = join(ROOT, 'test-artifacts', 'screenshots', 'site-video')
const OUT = join(ROOT, 'site', 'assets', 'video')
const GIF = join(ROOT, 'docs', 'release', 'demo.gif')
const MASTER = join(FRAMES, 'master-1080p.mp4')
const MAX_VIDEO = 1.8 * 1024 * 1024
const MAX_GIF = 8 * 1024 * 1024
const FPS = 30
const XF = 0.35
const FAVICON = readFileSync(join(ROOT, 'site', 'favicon.svg'), 'utf8')

const meta = JSON.parse(readFileSync(join(FRAMES, 'frames.json'), 'utf8'))
if (meta.version !== 2) throw new Error('frames.json is not version 2: re-run the capture (bash site/tools/make-demo-video.sh)')
const { marks, calls, rects, exports, frames, scale } = meta
if (frames.length < 60) throw new Error(`only ${frames.length} frames`)

// ---------------------------------------------------------------- guards on the real data
const expected = [
  ['open', '✓'],
  ['open', '✓'],
  ['send_request_as', 'Admin 200 · Customer 200'],
  ['assert', 'PASS'],
  ['assert', 'FAIL']
]
if (JSON.stringify(calls.map((c) => [c.tool, c.result])) !== JSON.stringify(expected)) {
  throw new Error(`unexpected agent calls: ${JSON.stringify(calls)}`)
}
const spec = readFileSync(join(FRAMES, 'exported.spec.ts'), 'utf8').split('\n')
const specStart = spec.findIndex((l) => l.startsWith('test("Billing is admin-only"'))
if (specStart < 0) throw new Error('exported.spec.ts has no test("Billing is admin-only"')
let specEnd = spec.length
while (specEnd > specStart && spec[specEnd - 1].trim() === '') specEnd--
const codeLines = spec.slice(specStart, specEnd)
const terminals = { 'run-1': readFileSync(join(FRAMES, 'run-1.txt'), 'utf8').split('\n'), 'run-2': readFileSync(join(FRAMES, 'run-2.txt'), 'utf8').split('\n') }
if (!terminals['run-1'].some((l) => /^\s*1 failed/.test(l))) throw new Error('run-1.txt has no "1 failed"')
if (!terminals['run-2'].some((l) => /^\s*1 passed/.test(l))) throw new Error('run-2.txt has no "1 passed"')
const shownText = [...codeLines, ...exports, ...terminals['run-1'], ...terminals['run-2'], ...calls.map((c) => c.label)].join('\n')
for (const bad of ['127.0.0.1', '/home/', '/tmp/', homedir(), 'token', 'cookie']) {
  if (shownText.toLowerCase().includes(bad.toLowerCase())) throw new Error(`text shown in the video contains "${bad}"`)
}

// ---------------------------------------------------------------- the edit decision list
const failAt = calls[4].t1
const agentFrom = marks.agent - 200
const agentSpeed = (marks.assert + 6500 - agentFrom) / 10_000
if (agentSpeed < 1 || agentSpeed > 1.6) {
  throw new Error(`agent beat: ${(marks.assert + 6500 - agentFrom) / 1000} s of recording for 10 s of video (speed ${agentSpeed.toFixed(2)}); fix the sleeps in capture.spec.ts`)
}
const local = (recT, from, speed = 1) => (recT - from) / 1000 / speed
const zoomIn = local(marks.customerOpen + 600, agentFrom, agentSpeed)

const EDL = [
  { name: 'hook', kind: 'hook', dur: 3.0 },
  {
    name: 'setup', kind: 'live', dur: 5.0, from: marks.setup + 300, speed: 1,
    camera: [[0, 'rest'], [5, 'push']],
    captions: [[0, 'Admin and Customer. Two real logins.']]
  },
  {
    name: 'agent', kind: 'live', dur: 10.0, from: agentFrom, speed: agentSpeed, agentCard: true,
    camera: [[0, 'rest'], [zoomIn, 'rest'], [zoomIn + 0.9, 'customer'], [9.2, 'customer'], [10, 'rest']],
    captions: [[0, 'Your agent checks billing as both roles'], [local(failAt, agentFrom, agentSpeed), "Bug: Customer sees every company's invoices"]]
  },
  {
    name: 'report', kind: 'live', dur: 3.5, from: marks.report + 200, speed: 1,
    camera: [[0, 'rest'], [0.3, 'rest'], [1.1, 'report']],
    captions: [[0, 'Every check lands in a test report']]
  },
  { name: 'code', kind: 'code', dur: 6.0, captions: [[0, 'Exported as a Playwright test']] },
  { name: 'run1', kind: 'term', file: 'run-1', dur: 4.0, captions: [[0, 'npx playwright test: fails on the bug']] },
  {
    name: 'fixed', kind: 'live', dur: 3.0, from: marks.fixed, speed: 1,
    camera: [[0, 'rest'], [0.6, 'customer']],
    captions: [[0, 'Fix it. Customer now gets 403.']]
  },
  { name: 'run2', kind: 'term', file: 'run-2', dur: 3.0, captions: [[0, 'Same test, same logins: passes']] },
  { name: 'end', kind: 'end', dur: 3.5 }
]
let at = 0
for (const s of EDL) {
  s.start = at
  at += s.dur
}
const TOTAL = at
if (TOTAL < 30 || TOTAL > 45) throw new Error(`total ${TOTAL} s is outside 30-45 s`)
for (const s of EDL) for (const [, text] of s.captions ?? []) if (text.split(/\s+/).length > 8) throw new Error(`caption over 8 words: ${text}`)

// ---------------------------------------------------------------- camera
const APP = { x: WIN.x, y: WIN.y + WIN.bar }
const toCanvas = (r) => ({ x: APP.x + r.x * scale, y: APP.y + r.y * scale, width: r.width * scale, height: r.height * scale })
const TOP_RESERVE = 130
const clampRect = (r) => ({
  width: r.width,
  height: r.height,
  x: Math.min(Math.max(r.x, 0), W - r.width),
  y: Math.min(Math.max(r.y, 0), H - r.height)
})
function zoomOn(target, zoom, anchor) {
  const width = W / zoom
  const height = H / zoom
  const x = anchor === 'right' ? target.x + target.width + 16 - width : target.x + target.width / 2 - width / 2
  // The target's top lands TOP_RESERVE px below the screen top, under the caption
  const y = target.y - TOP_RESERVE / zoom
  return clampRect({ x, y, width, height })
}
const CAMERA = {
  rest: { x: 0, y: 0, width: W, height: H },
  push: clampRect({ x: (W - W / 1.04) / 2, y: WIN.y + WIN.height / 2 - H / 1.04 / 2, width: W / 1.04, height: H / 1.04 }),
  customer: zoomOn(toCanvas(rects.customer), 1.45, 'right'),
  report: zoomOn(toCanvas(rects.report), 1.35, 'center')
}
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
function cameraAt(keys, t) {
  if (t <= keys[0][0]) return CAMERA[keys[0][1]]
  for (let i = 1; i < keys.length; i++) {
    const [t1, k1] = keys[i]
    const [t0, k0] = keys[i - 1]
    if (t <= t1) {
      const a = ease((t - t0) / (t1 - t0 || 1))
      const r0 = CAMERA[k0]
      const r1 = CAMERA[k1]
      return Object.fromEntries(['x', 'y', 'width', 'height'].map((k) => [k, r0[k] + (r1[k] - r0[k]) * a]))
    }
  }
  return CAMERA[keys.at(-1)[1]]
}

// ---------------------------------------------------------------- rendering
const RAW = { raw: { width: W, height: H, channels: 3 } }
const png = (svgBuf) => sharp(svgBuf).png().toBuffer()
const PLAIN = await sharp(await png(backdropSvg())).removeAlpha().raw().toBuffer()
const BACKDROP = await sharp(PLAIN, RAW).composite([{ input: await png(windowShadowSvg()) }]).removeAlpha().raw().toBuffer()
const BAR = await png(windowBarSvg())
const MASK = await png(windowMaskSvg())

const frameIndexAt = (recT) => {
  let lo = 0
  let hi = frames.length - 1
  if (recT <= frames[0].t) return 0
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (frames[mid].t <= recT) lo = mid
    else hi = mid - 1
  }
  return lo
}

const canvasCache = new Map()
async function canvasFor(idx) {
  if (canvasCache.has(idx)) return canvasCache.get(idx)
  const f = frames[idx]
  const shell = sharp(join(FRAMES, f.file))
  const s = (await shell.metadata()).width / f.width
  const layers = []
  for (const v of f.views) {
    const w = Math.round(v.width * s)
    const h = Math.round(v.height * s)
    if (w < 1 || h < 1) continue
    layers.push({ input: await sharp(join(FRAMES, v.file)).resize(w, h, { fit: 'fill' }).toBuffer(), left: Math.round(v.x * s), top: Math.round(v.y * s) })
  }
  const app = await shell.composite(layers).resize(WIN.width, WIN.height - WIN.bar, { fit: 'fill' }).png({ compressionLevel: 0 }).toBuffer()
  const win = await sharp(BAR).composite([{ input: app, left: 0, top: WIN.bar }, { input: MASK, blend: 'dest-in' }]).png({ compressionLevel: 0 }).toBuffer()
  const canvas = await sharp(BACKDROP, RAW).composite([{ input: win, left: WIN.x, top: WIN.y }]).removeAlpha().raw().toBuffer()
  canvasCache.set(idx, canvas)
  if (canvasCache.size > 8) canvasCache.delete(canvasCache.keys().next().value)
  return canvas
}

async function crop(raw, r) {
  if (r.x === 0 && r.y === 0 && r.width === W && r.height === H) return raw
  const e = { left: Math.round(r.x), top: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
  e.width = Math.min(e.width, W - e.left)
  e.height = Math.min(e.height, H - e.top)
  return sharp(raw, RAW).extract(e).resize(W, H, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer()
}

const svgCache = new Map()
async function svgPng(key, make) {
  if (!svgCache.has(key)) {
    svgCache.set(key, await png(make()))
    if (svgCache.size > 64) svgCache.delete(svgCache.keys().next().value)
  }
  return svgCache.get(key)
}

/** Caption layers for local time t: a 0.25 s crossfade when the text changes */
function captionLayers(seg, t) {
  const list = seg.captions ?? []
  const i = list.findLastIndex(([ct]) => ct <= t)
  if (i < 0) return []
  const a = Math.min(1, (t - list[i][0]) / 0.25)
  const out = [[list[i][1], i === 0 ? 1 : a]]
  if (i > 0 && a < 1) out.unshift([list[i - 1][1], 1 - a])
  return out.map(([text, alpha]) => ({ text, alpha: Math.round(alpha * 20) / 20 }))
}

/** A segment at local time t: { key, render() } so identical frames are rendered once */
function segmentFrame(seg, t) {
  const caps = captionLayers(seg, t)
  const capKey = caps.map((c) => `${c.text}@${c.alpha}`).join('+')
  const overlay = async (raw, extra = []) => {
    const layers = [...extra]
    for (const c of caps) layers.push({ input: await svgPng(`cap|${c.text}|${c.alpha}`, () => captionSvg(c.text, c.alpha)) })
    return layers.length ? sharp(raw, RAW).composite(layers).removeAlpha().raw().toBuffer() : raw
  }
  if (seg.kind === 'live') {
    const recT = seg.from + t * 1000 * seg.speed
    const idx = frameIndexAt(recT)
    const cam = cameraAt(seg.camera, t)
    const camKey = ['x', 'y', 'width', 'height'].map((k) => Math.round(cam[k])).join(',')
    const lines = seg.agentCard ? calls.filter((c) => c.t0 <= recT).map((c) => ({ label: c.label, result: c.result, done: c.t1 <= recT })) : []
    const linesKey = lines.map((l) => `${l.label}${l.done}`).join(';')
    return {
      key: `${seg.name}|${idx}|${camKey}|${capKey}|${linesKey}`,
      render: async () => {
        const raw = await crop(await canvasFor(idx), cam)
        const extra = lines.length ? [{ input: await svgPng(`agent|${linesKey}`, () => agentCardSvg(lines)) }] : []
        return overlay(raw, extra)
      }
    }
  }
  if (seg.kind === 'hook') {
    const alpha = Math.round(Math.min(1, t / 0.4) * 20) / 20
    return {
      key: `hook|${alpha}`,
      render: async () => {
        const first = await canvasFor(frameIndexAt(EDL[1].from))
        const blurred = await sharp(first, RAW).blur(14).linear(0.45, 0).raw().toBuffer()
        return sharp(blurred, RAW).composite([{ input: await svgPng(`title|${alpha}`, () => titleSvg('Your agent, logged in as every role.', FAVICON, alpha)) }]).removeAlpha().raw().toBuffer()
      }
    }
  }
  if (seg.kind === 'code') {
    const reveal = Math.round(Math.min(1, t / 1.0) * codeLines.length)
    return {
      key: `code|${reveal}|${capKey}`,
      render: async () => {
        const card = await svgPng(`codecard|${reveal}`, () => codeCardSvg('tests/billing-is-admin-only.spec.ts', codeLines, specStart + 1, reveal / codeLines.length, exports))
        return overlay(await sharp(PLAIN, RAW).composite([{ input: card }]).removeAlpha().raw().toBuffer())
      }
    }
  }
  if (seg.kind === 'term') {
    const lines = terminals[seg.file]
    const typed = Math.round(lines[0].length * Math.min(1, t / 0.5))
    const reveal = Math.round(Math.min(1, Math.max(0, (t - 0.6) / 0.8)) * (lines.length - 1))
    return {
      key: `${seg.name}|${typed}|${reveal}|${capKey}`,
      render: async () => {
        const card = await svgPng(`term|${seg.file}|${typed}|${reveal}`, () => terminalSvg(lines, typed, reveal / (lines.length - 1)))
        return overlay(await sharp(PLAIN, RAW).composite([{ input: card }]).removeAlpha().raw().toBuffer())
      }
    }
  }
  if (seg.kind === 'end') {
    return {
      key: 'end',
      render: async () => sharp(PLAIN, RAW).composite([{ input: await svgPng('end', () => endCardSvg(FAVICON)) }]).removeAlpha().raw().toBuffer()
    }
  }
  throw new Error(`unknown segment ${seg.kind}`)
}

function blend(a, b, alpha) {
  const out = Buffer.allocUnsafe(a.length)
  const k = Math.round(alpha * 256)
  for (let i = 0; i < a.length; i++) out[i] = (a[i] * (256 - k) + b[i] * k) >> 8
  return out
}

const work = join(tmpdir(), 'sessionforge-video-v2')
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })
mkdirSync(OUT, { recursive: true })

const count = Math.round(TOTAL * FPS)
let prevKey = ''
let rendered = 0
const t0 = Date.now()
for (let i = 0; i < count; i++) {
  const T = i / FPS
  const si = EDL.findLastIndex((s) => s.start <= T)
  const seg = EDL[si]
  const cur = segmentFrame(seg, T - seg.start)
  let key = cur.key
  let render = cur.render
  if (si > 0 && T - seg.start < XF) {
    const prev = EDL[si - 1]
    const old = segmentFrame(prev, Math.min(T - prev.start, prev.dur + XF))
    const a = Math.round(ease((T - seg.start) / XF) * 32) / 32
    key = `${old.key}>${cur.key}@${a}`
    render = async () => blend(await old.render(), await cur.render(), a)
  }
  const file = join(work, `f${String(i).padStart(5, '0')}.jpg`)
  if (key === prevKey) copyFileSync(join(work, `f${String(i - 1).padStart(5, '0')}.jpg`), file)
  else {
    await sharp(await render(), RAW).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toFile(file)
    rendered++
  }
  prevKey = key
}
console.log(`${count} frames (${rendered} rendered) in ${((Date.now() - t0) / 1000).toFixed(0)} s, total ${TOTAL.toFixed(1)} s`)
for (const s of EDL) console.log(`  ${s.start.toFixed(2).padStart(5)}–${(s.start + s.dur).toFixed(2).padStart(5)} s  ${s.name}`)

// ---------------------------------------------------------------- encode
const run = (args) => execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: 'inherit' })
run(['-framerate', String(FPS), '-i', join(work, 'f%05d.jpg'), '-c:v', 'libx264', '-crf', '16', '-preset', 'slow', '-pix_fmt', 'yuv420p', MASTER])
const kb = (f) => `${(statSync(f).size / 1024).toFixed(0)} KB`

const site = '-vf scale=1280:720:flags=lanczos,format=yuv420p'.split(' ')
for (let crf = 23; ; crf += 2) {
  const out = join(OUT, 'demo.mp4')
  run(['-i', MASTER, ...site, '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-profile:v', 'high', '-movflags', '+faststart', out])
  console.log(`demo.mp4 crf ${crf}: ${kb(out)}`)
  if (statSync(out).size <= MAX_VIDEO) break
}
for (let crf = 33; ; crf += 2) {
  const out = join(OUT, 'demo.webm')
  run(['-i', MASTER, ...site, '-an', '-c:v', 'libvpx-vp9', '-crf', String(crf), '-b:v', '0', '-row-mt', '1', '-deadline', 'good', out])
  console.log(`demo.webm crf ${crf}: ${kb(out)}`)
  if (statSync(out).size <= MAX_VIDEO) break
}
for (const [w, fps, colors] of [[960, 12, 128], [960, 12, 96], [960, 12, 64], [960, 10, 64]]) {
  run(['-i', MASTER, '-vf', `fps=${fps},scale=${w}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, '-loop', '0', GIF])
  console.log(`demo.gif ${w} px ${fps} fps ${colors} colours: ${(statSync(GIF).size / 1048576).toFixed(2)} MB`)
  if (statSync(GIF).size <= MAX_GIF) break
}

// Poster: beat 2, both dashboards and their role badges
const frameAt = (sec) => join(work, `f${String(Math.min(count - 1, Math.round(sec * FPS))).padStart(5, '0')}.jpg`)
await sharp(frameAt(6.0)).resize(1280, 720).webp({ quality: 80, effort: 6 }).toFile(join(OUT, 'demo-poster.webp'))
console.log(`demo-poster.webp: ${kb(join(OUT, 'demo-poster.webp'))}`)
// One frame per beat for inspection (960 px wide)
const checks = { hook: 1.5, setup: 6, agent: 9.5, zoom: 15, report: 20.5, code: 24, run1: 30.5, fixed: 33.8, run2: 36.5, end: 39.5 }
for (const [name, sec] of Object.entries(checks)) await sharp(frameAt(sec)).resize(960).jpeg({ quality: 88 }).toFile(join(FRAMES, `check-${name}.jpg`))
console.log(`master ${kb(MASTER)}; check frames in ${FRAMES}`)
