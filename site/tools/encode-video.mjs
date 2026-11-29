// Builds site/assets/video/demo.{mp4,webm}, the poster and docs/release/demo.gif (README) from the frames
// capture.spec.ts "video" recorded. Each frame is the shell plus its pane views, composited here with sharp;
// every app frame keeps its real on-screen duration. While `npx playwright test` runs, the app frames are
// replaced by a terminal card with that run's real output (run-1.txt, run-2.txt). Captions come from frames.json.
// Tools come from a throwaway prefix (not the app's package.json):
//   npm install --prefix /tmp/sessionforge-site-tools sharp@0.35 ffmpeg-static@5 axe-core@4
// Usage: node site/tools/encode-video.mjs
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const toolsReq = createRequire(join(process.env.SF_SITE_TOOLS ?? '/tmp/sessionforge-site-tools', 'package.json'))
const sharp = toolsReq('sharp')
const ffmpeg = toolsReq('ffmpeg-static')

const FRAMES = join(ROOT, 'test-artifacts', 'screenshots', 'site-video')
const OUT = join(ROOT, 'site', 'assets', 'video')
const GIF = join(ROOT, 'docs', 'release', 'demo.gif')
const MAX_BYTES = 4 * 1024 * 1024
const MAX_GIF = 8 * 1024 * 1024
const WIDTH = 1280

const { marks, captions = [], cards = [], frames } = JSON.parse(readFileSync(join(FRAMES, 'frames.json'), 'utf8'))
if (frames.length < 60) throw new Error(`only ${frames.length} frames`)

const work = join(tmpdir(), 'sessionforge-video-frames')
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })
mkdirSync(OUT, { recursive: true })

const xml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// A caption: white text on a dark rounded box, centred near the bottom
const captionCache = new Map()
function captionSvg(text, height) {
  if (!captionCache.has(text)) {
    const size = 22
    const w = Math.min(WIDTH - 40, Math.round(text.length * size * 0.56) + 48)
    const h = 48
    const x = (WIDTH - w) / 2
    const y = height - h - 28
    captionCache.set(
      text,
      Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}">
<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#0b112b" fill-opacity="0.9"/>
<text x="${WIDTH / 2}" y="${y + h / 2 + 8}" text-anchor="middle" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="${size}" fill="#ffffff">${xml(text)}</text></svg>`)
    )
  }
  return captionCache.get(text)
}
const captionAt = (t) => captions.filter((c) => c.t <= t).at(-1)?.text

// A terminal card: the command and its real output in a monospace window
function terminalSvg(text, height) {
  const lines = text.split('\n')
  const size = lines.length > 34 ? 13 : 15
  const lh = Math.round(size * 1.45)
  const top = 64
  const body = lines
    .map((l, i) => {
      const fill = i === 0 ? '#22d3ee' : /✘|failed|Error/.test(l) ? '#f87171' : /✓|passed/.test(l) ? '#4ade80' : '#e5e7eb'
      return `<text x="56" y="${top + 36 + i * lh}" xml:space="preserve" font-family="DejaVu Sans Mono, Liberation Mono, monospace" font-size="${size}" fill="${fill}">${xml(l)}</text>`
    })
    .join('\n')
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}">
<rect width="${WIDTH}" height="${height}" fill="#0f172a"/>
<rect x="32" y="24" width="${WIDTH - 64}" height="${height - 120}" rx="12" fill="#020617" stroke="#334155"/>
<circle cx="58" cy="46" r="6" fill="#ef4444"/><circle cx="78" cy="46" r="6" fill="#eab308"/><circle cx="98" cy="46" r="6" fill="#10b981"/>
<text x="${WIDTH / 2}" y="51" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="13" fill="#94a3b8">Terminal</text>
${body}</svg>`)
}

const inCard = (t) => cards.find((c) => t >= c.from && t < c.to)

// Composite app frames: shell at device pixels, each view drawn at its bounds times the shell scale
const composed = []
let height = 0
for (const [i, f] of frames.entries()) {
  if (inCard(f.t)) continue
  const shell = sharp(join(FRAMES, f.file))
  const meta = await shell.metadata()
  const scale = meta.width / f.width
  const layers = []
  for (const v of f.views) {
    const w = Math.round(v.width * scale)
    const h = Math.round(v.height * scale)
    if (w < 1 || h < 1) continue
    layers.push({
      input: await sharp(join(FRAMES, v.file)).resize(w, h, { fit: 'fill' }).toBuffer(),
      left: Math.round(v.x * scale),
      top: Math.round(v.y * scale)
    })
  }
  const base = await shell.composite(layers).resize({ width: WIDTH }).png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true })
  height = base.info.height
  const text = captionAt(f.t)
  const file = join(work, `c${String(i).padStart(5, '0')}.png`)
  await sharp(base.data).composite(text ? [{ input: captionSvg(text, height), left: 0, top: 0 }] : []).png({ compressionLevel: 1 }).toFile(file)
  composed.push({ file, t: f.t })
}
for (const [i, c] of cards.entries()) {
  const file = join(work, `card${i}.png`)
  await sharp(terminalSvg(readFileSync(join(FRAMES, c.file), 'utf8'), height)).composite([{ input: captionSvg(c.caption, height), left: 0, top: 0 }]).png().toFile(file)
  c.png = file
}

// Timeline: app frames with real durations; a card stands where its run was, for `hold` ms
const segments = []
for (const [i, c] of composed.entries()) {
  const next = i + 1 < composed.length ? composed[i + 1].t : Math.max(marks.end, c.t + 100)
  const card = cards.find((k) => k.from >= c.t && k.from < next)
  segments.push({ file: c.file, ms: (card ? card.from : next) - c.t })
  if (card) segments.push({ file: card.png, ms: card.hold, card: true })
}
// A card after the last app frame (the second run ends the video)
for (const k of cards) if (!segments.some((s) => s.file === k.png)) segments.push({ file: k.png, ms: k.hold, card: true })
const lines = []
for (const s of segments) lines.push(`file '${s.file}'`, `duration ${(Math.max(s.ms, 1) / 1000).toFixed(3)}`)
lines.push(`file '${segments.at(-1).file}'`)
const list = join(work, 'list.txt')
writeFileSync(list, lines.join('\n'))
const total = segments.reduce((s, x) => s + x.ms, 0) / 1000
console.log(`${composed.length} app frames + ${cards.length} terminal cards, ${total.toFixed(1)} s`)

const vf = `scale=${WIDTH}:-2:flags=lanczos,fps=30,format=yuv420p`
const encode = (out, codecArgs) =>
  execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', vf, '-an', ...codecArgs, out], {
    stdio: 'inherit'
  })

for (let crf = 22; ; crf += 2) {
  const out = join(OUT, 'demo.mp4')
  encode(out, ['-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-profile:v', 'high', '-movflags', '+faststart'])
  const size = statSync(out).size
  console.log(`demo.mp4 crf ${crf}: ${(size / 1024).toFixed(0)} KB`)
  if (size <= MAX_BYTES) break
}
for (let crf = 32; ; crf += 2) {
  const out = join(OUT, 'demo.webm')
  encode(out, ['-c:v', 'libvpx-vp9', '-crf', String(crf), '-b:v', '0', '-row-mt', '1', '-deadline', 'good'])
  const size = statSync(out).size
  console.log(`demo.webm crf ${crf}: ${(size / 1024).toFixed(0)} KB`)
  if (size <= MAX_BYTES) break
}

// README GIF from the same timeline: smaller and fewer frames until it fits
for (const [w, fps] of [[960, 10], [880, 8], [800, 6]]) {
  execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf',
    `fps=${fps},scale=${w}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
    '-loop', '0', GIF], { stdio: 'inherit' })
  const size = statSync(GIF).size
  console.log(`demo.gif ${w} px ${fps} fps: ${(size / 1048576).toFixed(2)} MB`)
  if (size <= MAX_GIF) break
}

// Poster: just after the asserts, both panes on billing with their Agent labels and the FAIL caption
const posterAt = marks.assert + 1500
const poster = composed.reduce((a, b) => (Math.abs(b.t - posterAt) < Math.abs(a.t - posterAt) ? b : a))
await sharp(poster.file).webp({ quality: 80, effort: 6 }).toFile(join(OUT, 'demo-poster.webp'))
const pm = await sharp(poster.file).metadata()
console.log(`poster ${pm.width}x${pm.height} from ${((poster.t - composed[0].t) / 1000).toFixed(1)} s`)
// Composited frames for inspection: one per story step, and both cards
for (const [name, at] of Object.entries({ start: marks.start + 1500, assert: posterAt, report: marks.report + 1500, fixed: marks.fixed + 1500 })) {
  const c = composed.reduce((a, b) => (Math.abs(b.t - at) < Math.abs(a.t - at) ? b : a))
  await sharp(c.file).toFile(join(FRAMES, `check-${name}.png`))
}
for (const [i, c] of cards.entries()) await sharp(c.png).toFile(join(FRAMES, `check-card-${i + 1}.png`))
