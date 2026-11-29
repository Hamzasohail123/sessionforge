// Isolated-world page scripts and the Zod schemas their results must match (design §10.0–10.6). Pure.
// Scripts are strings; arguments are embedded with JSON.stringify, which yields a JS literal that
// cannot break out. The renderer is untrusted, so main parses every result with its schema.
import { z } from 'zod'

const Coord = z.number().finite().min(-100_000).max(100_000)

export const SCRIPT_FAIL_CODES = [
  'stale_ref',
  'not_found',
  'disabled',
  'not_visible_element',
  'obscured',
  'not_editable',
  'not_a_select',
  'option_not_found',
  'invalid_arguments'
] as const
export type ScriptFailCode = (typeof SCRIPT_FAIL_CODES)[number]

export const ScriptFail = z.object({
  ok: z.literal(false),
  code: z.enum(SCRIPT_FAIL_CODES),
  pageText: z.string().max(2000).optional()
})

/**
 * Where an element is, for the generated Playwright spec (launch design §1.4, impl-plan findings 2 and 3).
 * Candidates are computed lazily in chooseLocator order and stop at the first unique one. `count` and
 * `cssCount` are matches in the top document plus open shadow roots, over-counted on purpose; -1 means
 * the bounded walk ran out before the count finished (never treated as unique).
 */
export const LocatorDescriptor = z.object({
  testId: z
    .object({ attr: z.enum(['data-testid', 'data-test-id', 'data-test']), value: z.string().max(200), count: z.number().int() })
    .optional(),
  role: z.object({ role: z.string().max(40), name: z.string().max(200), count: z.number().int() }).optional(),
  label: z.object({ text: z.string().max(200), count: z.number().int() }).optional(),
  placeholder: z.object({ text: z.string().max(200), count: z.number().int() }).optional(),
  text: z.object({ text: z.string().max(200), count: z.number().int() }).optional(),
  css: z.string().max(500).optional(),
  cssCount: z.number().int(),
  inFrame: z.boolean(),
  isPassword: z.boolean()
})
export type LocatorDescriptor = z.infer<typeof LocatorDescriptor>
/** A descriptor that fails its schema is dropped, never the action result (finding 3). */
const OptionalLoc = LocatorDescriptor.optional().catch(undefined)

export const PrepareResult = z.union([
  z.object({
    ok: z.literal(true),
    x: Coord,
    y: Coord,
    isPassword: z.boolean(),
    editable: z.boolean(),
    loc: OptionalLoc
  }),
  ScriptFail
])
export const SnapshotResult = z.object({
  title: z.string().max(400),
  url: z.string().max(8192),
  lines: z.array(z.string().max(400)).max(1500),
  next: z.number().int().min(0).max(1e9),
  truncated: z.number().int().min(0),
  visited: z.number().int().min(0)
})
export const SelectResult = z.union([
  z.object({ ok: z.literal(true), selected: z.array(z.string().max(500)).max(50), loc: OptionalLoc }),
  ScriptFail
])
export const FocusResult = z.union([z.object({ ok: z.literal(true), loc: OptionalLoc }), ScriptFail])
export const ProbeResult = z.boolean()
export const ValueResult = z.object({ value: z.string().max(10_000), isPassword: z.boolean() })
export const KeydownWatchResult = z.literal(true)
/** true: the page prevented the keydown's default; null: no keydown reached the top window in time. */
export const KeydownResult = z.boolean().nullable()
/**
 * assert element (launch design §1.4). States follow Playwright's definitions. value and valueMatches
 * exist only for input, textarea and select; a password field never returns its value.
 */
export const ElementStateResult = z.union([
  z.object({ found: z.literal(false), reason: z.enum(['not_found', 'stale_ref', 'invalid_selector']).optional() }),
  z.object({
    found: z.literal(true),
    visible: z.boolean(),
    enabled: z.boolean(),
    checked: z.boolean().nullable(),
    isPassword: z.boolean(),
    value: z.string().max(2000).optional(),
    valueMatches: z.boolean().optional(),
    loc: OptionalLoc
  })
])

export type Target = { ref: string } | { selector: string }

/** Helpers shared by every script: state, deep query, ref resolution, accessible names. */
const COMMON = String.raw`
const st = window.__sfAgent;
const clean = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s };
const frameDoc = (el) => { try { return el.contentDocument } catch (e) { return null } };
const isFrame = (el) => el.localName === 'iframe' || el.localName === 'frame';
const deepQuery = (root, sel) => {
  const direct = root.querySelector(sel); if (direct) return direct;
  for (const el of root.querySelectorAll('*')) {
    if (el.shadowRoot) { const f = deepQuery(el.shadowRoot, sel); if (f) return f }
    if (isFrame(el)) { const d = frameDoc(el); if (d) { const f = deepQuery(d, sel); if (f) return f } }
  }
  return null;
};
const resolveTarget = (T) => {
  if (T.ref) {
    const w = st && st.refs.get(T.ref); const el = w && w.deref();
    if (!el || !el.isConnected) return { fail: 'stale_ref' };
    return { el };
  }
  let found = null;
  try { found = deepQuery(document, T.selector) } catch (e) { return { fail: 'invalid_arguments' } }
  return found ? { el: found } : { fail: 'not_found' };
};
const TEXT_TYPES = ['text', 'email', 'url', 'tel', 'search', 'password', 'number', ''];
const inputType = (el) => (el.getAttribute('type') || 'text').toLowerCase();
const isEditable = (el) => {
  if (el.localName === 'textarea') return !el.readOnly;
  if (el.localName === 'input') return TEXT_TYPES.includes(inputType(el)) && !el.readOnly;
  if (el.isContentEditable) return true;
  return (el.getAttribute('role') || '') === 'textbox';
};
const isPassword = (el) => el.localName === 'input' && inputType(el) === 'password';
const nameOf = (el) => {
  const doc = el.ownerDocument; let n = '';
  const lb = el.getAttribute('aria-labelledby');
  if (lb) n = lb.split(/\s+/).map((id) => { const t = doc.getElementById(id); return t ? t.textContent : '' }).join(' ');
  if (!n.trim()) n = el.getAttribute('aria-label') || '';
  if (!n.trim() && el.labels && el.labels.length) n = Array.from(el.labels).map((l) => l.textContent).join(' ');
  if (!n.trim()) n = el.getAttribute('alt') || '';
  if (!n.trim()) n = el.getAttribute('title') || '';
  if (!n.trim()) n = el.getAttribute('placeholder') || '';
  const tag = el.localName;
  if (!n.trim() && tag !== 'input' && tag !== 'select' && tag !== 'textarea') n = el.innerText || el.textContent || '';
  if (!n.trim() && tag === 'input' && ['submit', 'button', 'reset'].includes(inputType(el))) n = el.value || '';
  return clean(n, 80);
};
const INTERACTIVE = new Set(['link', 'button', 'textbox', 'searchbox', 'spinbutton', 'checkbox', 'radio', 'slider', 'combobox', 'listbox', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option']);
const IMPLICIT = { nav: 'navigation', main: 'main', header: 'banner', footer: 'contentinfo', aside: 'complementary', form: 'form', dialog: 'dialog', button: 'button', summary: 'button', textarea: 'textbox' };
const roleOf = (el) => {
  const explicit = (el.getAttribute('role') || '').trim().split(/\s+/)[0];
  if (explicit) return explicit.toLowerCase();
  const tag = el.localName;
  if (tag === 'a') return el.hasAttribute('href') ? 'link' : null;
  if (tag === 'input') {
    const t = inputType(el);
    if (t === 'hidden') return 'hidden';
    if (t === 'checkbox' || t === 'radio') return t;
    if (t === 'range') return 'slider';
    if (['submit', 'button', 'reset', 'image'].includes(t)) return 'button';
    if (t === 'number') return 'spinbutton';
    if (t === 'search') return 'searchbox';
    return 'textbox';
  }
  if (tag === 'select') return el.multiple || el.size > 1 ? 'listbox' : 'combobox';
  if (/^h[1-6]$/.test(tag)) return 'heading';
  if (tag === 'img') return el.getAttribute('alt') !== null ? 'img' : null;
  if (IMPLICIT[tag]) return IMPLICIT[tag];
  if (el.isContentEditable && el.hasAttribute('contenteditable')) return 'textbox';
  return null;
};
// ---- locator descriptor for the generated Playwright spec (launch design §1.4, impl-plan findings 1-3)
const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const idRefs = (el, ids) => {
  const root = el.getRootNode(); const out = [];
  for (const id of String(ids).split(/\s+/)) { if (!id) continue; const t = root.getElementById ? root.getElementById(id) : el.ownerDocument.getElementById(id); if (t) out.push(t) }
  return out;
};
/** Playwright's role: explicit role attribute or native implicit role; never the contenteditable branch of roleOf. */
const pwRole = (el) => {
  const ex = (el.getAttribute('role') || '').trim();
  if (ex) return ex.split(/\s+/)[0].toLowerCase();
  const tag = el.localName;
  if (tag === 'summary') return null;
  if (tag === 'input') {
    const t = String(el.type || 'text').toLowerCase();
    if (el.hasAttribute('list') && ['search', 'email', 'tel', 'text', 'url', ''].includes(t)) return 'combobox';
    if (t === 'file') return 'button';
  }
  const r = roleOf(el);
  if (r === 'textbox' && tag !== 'input' && tag !== 'textarea') return null;
  return r;
};
/** Playwright's accessible name (1.56 order), and whether it came from the element's content. */
const pwNameOf = (el) => {
  const lb = el.getAttribute('aria-labelledby');
  if (lb) { const n = norm(idRefs(el, lb).map((r) => r.textContent).join(' ')); if (n) return { name: n, content: false } }
  const al = norm(el.getAttribute('aria-label')); if (al) return { name: al, content: false };
  if (el.labels && el.labels.length) { const n = norm(Array.from(el.labels).map((l) => l.textContent).join(' ')); if (n) return { name: n, content: false } }
  const tag = el.localName;
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const t = norm(el.getAttribute('title')); if (t) return { name: t, content: false };
    const p = norm(el.getAttribute('placeholder')); if (p) return { name: p, content: false };
    if (tag === 'input' && ['submit', 'button', 'reset'].includes(inputType(el))) return { name: norm(el.value), content: false };
    return { name: '', content: false };
  }
  const c = norm(el.textContent); if (c) return { name: c, content: true };
  return { name: norm(el.getAttribute('title')), content: false };
};
const COMPLEX_CONTENT = 'img,svg,[aria-label],[aria-labelledby],[aria-hidden],[hidden],slot,input,select,textarea';
const hasShadowInside = (el) => { if (el.shadowRoot) return true; for (const d of el.querySelectorAll('*')) if (d.shadowRoot) return true; return false };
/** Content names are offered only when they are plain text, so Playwright computes the same name. */
const plainContent = (el) => !el.querySelector(COMPLEX_CONTENT) && !hasShadowInside(el) && norm(el.innerText) === norm(el.textContent);
const LABELABLE = ['button', 'meter', 'output', 'progress', 'select', 'textarea', 'input'];
/** The texts Playwright's getByLabel matches for an element, in its priority order. */
const labelTexts = (e) => {
  const lb = e.getAttribute('aria-labelledby');
  if (lb !== null) { const refs = idRefs(e, lb); if (refs.length) return refs.map((r) => norm(r.textContent)) }
  const al = e.getAttribute('aria-label'); if (al !== null && al.trim()) return [norm(al)];
  if (LABELABLE.includes(e.localName) && !(e.localName === 'input' && e.type === 'hidden') && e.labels) return Array.from(e.labels).map((l) => norm(l.textContent));
  return [];
};
/** Every label text of any source (over-counts on purpose). */
const anyLabelTexts = (e) => {
  const out = [];
  const lb = e.getAttribute('aria-labelledby');
  if (lb) { const refs = idRefs(e, lb); for (const r of refs) out.push(norm(r.textContent)); out.push(norm(refs.map((r) => r.textContent).join(' '))) }
  const al = e.getAttribute('aria-label'); if (al) out.push(norm(al));
  if (e.labels) for (const l of e.labels) out.push(norm(l.textContent));
  return out;
};
const cssPath = (el) => {
  const root = el.getRootNode();
  const tagSel = (t) => (/^[a-z][a-z0-9-]*$/i.test(t) ? t : CSS.escape(t));
  const uniqueId = (e) => {
    const id = e.getAttribute('id');
    if (!id || !/^[A-Za-z][\w-]*$/.test(id)) return null;
    try { return root.querySelectorAll('#' + id).length === 1 ? '#' + id : null } catch (x) { return null }
  };
  const parts = []; let e = el;
  while (e && e.nodeType === 1) {
    const u = uniqueId(e); if (u) { parts.unshift(u); break }
    const tag = e.localName;
    if (tag === 'body' || tag === 'html') { parts.unshift(tag); break }
    let n = 1; for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.localName === tag) n++;
    parts.unshift(tagSel(tag) + ':nth-of-type(' + n + ')');
    e = e.parentElement;
  }
  return parts.join(' > ');
};
/**
 * Bounded: one walk over the top document and open shadow roots, at most 20 000 elements and 150 ms
 * (checked every 256 elements). Counts not finished are -1. Candidates stop at the first unique one.
 */
const describeEl = (el) => {
  const t0 = performance.now(); const CAP = 20000; const BUDGET_MS = 150;
  const inFrame = el.ownerDocument !== document;
  const out = { cssCount: -1, inFrame, isPassword: isPassword(el) };
  let all = null; let spent = false;
  const late = () => { if (performance.now() - t0 > BUDGET_MS) spent = true; return spent };
  const collect = () => {
    if (all !== null) return all;
    const els = []; const roots = [document]; let n = 0;
    for (let i = 0; i < roots.length && !spent; i++) {
      const w = document.createTreeWalker(roots[i], NodeFilter.SHOW_ELEMENT);
      for (let e = w.nextNode(); e; e = w.nextNode()) {
        if (++n > CAP || ((n & 255) === 0 && late())) { spent = true; break }
        els.push(e);
        if (e.shadowRoot) roots.push(e.shadowRoot);
      }
    }
    all = spent ? false : { els, roots };
    return all;
  };
  const count = (pred) => {
    if (spent) return -1;
    const a = collect(); if (!a) return -1;
    let c = 0; let i = 0;
    for (const e of a.els) {
      if ((++i & 255) === 0 && late()) return -1;
      if (pred(e)) c++;
    }
    return late() ? -1 : c;
  };
  const unique = (cand) => !!cand && cand.count === 1;
  if (!inFrame) {
    for (const attr of ['data-testid', 'data-test-id', 'data-test']) {
      const v = el.getAttribute(attr);
      if (v !== null && v !== '' && v.length <= 200) { out.testId = { attr, value: v, count: count((e) => e.getAttribute(attr) === v) }; break }
    }
    if (!unique(out.testId)) {
      const role = pwRole(el);
      const offer = role && (INTERACTIVE.has(role) || role === 'heading') && /^[a-z]+$/.test(role) &&
        !(el.localName === 'input' && el.hasAttribute('list')) && !el.closest('[aria-hidden="true"]');
      if (offer) {
        const pn = pwNameOf(el);
        if (pn.name && pn.name.length <= 200 && (!pn.content || plainContent(el))) {
          const name = pn.name;
          const roleHit = (e) => roleOf(e) === role || pwRole(e) === role || (e.getAttribute('role') || '').toLowerCase().split(/\s+/).includes(role);
          const nameHit = (e) => {
            if (e.querySelector(COMPLEX_CONTENT) || e.shadowRoot) return true;
            const srcs = anyLabelTexts(e);
            srcs.push(norm(e.textContent), norm(e.getAttribute('title')), norm(e.getAttribute('placeholder')), norm(e.getAttribute('alt')));
            if (e.localName === 'input') srcs.push(norm(e.value));
            return srcs.includes(name);
          };
          out.role = { role, name, count: count((e) => roleHit(e) && nameHit(e)) };
        }
      }
    }
    if (!unique(out.testId) && !unique(out.role)) {
      const lt = labelTexts(el).find((t) => t);
      if (lt && lt.length <= 200) {
        out.label = { text: lt, count: count((e) => (e.hasAttribute('aria-labelledby') || e.hasAttribute('aria-label') || (e.labels && e.labels.length > 0)) && anyLabelTexts(e).includes(lt)) };
      }
    }
    if (!unique(out.testId) && !unique(out.role) && !unique(out.label)) {
      const p = el.getAttribute('placeholder');
      if (p && p === norm(p) && p.length <= 200) out.placeholder = { text: p, count: count((e) => e.hasAttribute('placeholder') && norm(e.getAttribute('placeholder')) === p) };
    }
    if (!unique(out.testId) && !unique(out.role) && !unique(out.label) && !unique(out.placeholder)) {
      const tag = el.localName;
      const t = norm(el.textContent);
      const innermost = !Array.from(el.children).some((c) => norm(c.textContent) === t);
      if (!['input', 'textarea', 'select', 'option'].includes(tag) && t.length >= 1 && t.length <= 80 && innermost && !el.shadowRoot) {
        const maxLen = 20 * t.length + 20;
        out.text = {
          text: t,
          count: count((e) => {
            if (e.localName === 'input') { const ty = String(e.type || '').toLowerCase(); return (ty === 'submit' || ty === 'button' || ty === 'reset') && norm(e.value) === t }
            const raw = e.textContent || '';
            if (raw.length > maxLen || norm(raw) !== t) return false;
            for (const c of e.children) if (norm(c.textContent) === t) return false;
            return true;
          })
        };
      }
    }
  }
  const css = cssPath(el);
  if (css && css.length <= 500) {
    out.css = css;
    if (inFrame) { try { out.cssCount = el.ownerDocument.querySelectorAll(css).length } catch (e) { out.cssCount = -1 } }
    else if (!spent) {
      const a = collect();
      if (a) {
        let c = 0;
        try { for (const r of a.roots) c += r.querySelectorAll(css).length } catch (e) { c = -1 }
        out.cssCount = late() ? -1 : c;
      }
    }
  }
  return out;
};
`

export function snapshotScript(opts: { base: number; interactiveOnly: boolean; maxChars: number }): string {
  return String.raw`(() => {
const BASE = ${JSON.stringify(opts.base)}; const ONLY = ${JSON.stringify(opts.interactiveOnly)};
const MAX_CHARS = ${JSON.stringify(opts.maxChars)}; const MAX_LINES = 1500; const MAX_VISIT = 20000;
if (!window.__sfAgent) window.__sfAgent = { ids: new WeakMap(), refs: new Map(), next: BASE };
${COMMON}
const refOf = (el) => { let r = st.ids.get(el); if (!r) { r = 'e' + st.next++; st.ids.set(el, r); st.refs.set(r, new WeakRef(el)) } return r };
const q = (s) => JSON.stringify(s);
const SKIP = new Set(['script', 'style', 'noscript', 'template', 'head', 'meta', 'link', 'title']);
const LANDMARK = new Set(['navigation', 'main', 'banner', 'contentinfo', 'complementary', 'form', 'dialog', 'alertdialog', 'alert', 'status', 'region', 'search']);
const hrefOf = (el) => {
  try { const u = new URL(el.getAttribute('href'), el.baseURI); return clean(u.origin === location.origin ? u.pathname + u.search + u.hash : u.href, 120) } catch (e) { return '' }
};
const stateOf = (el, role) => {
  const out = [];
  const tag = el.localName;
  if ((tag === 'input' && isEditable(el)) || tag === 'textarea') {
    if (isPassword(el)) out.push(el.value ? 'value=•••' : 'value=""');
    else out.push('value=' + q(clean(el.value, 80)));
  }
  if ((role === 'checkbox' || role === 'radio' || role === 'switch') && (el.checked || el.getAttribute('aria-checked') === 'true')) out.push('checked');
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') out.push('disabled');
  const exp = el.getAttribute('aria-expanded'); if (exp === 'true' || exp === 'false') out.push('expanded=' + exp);
  if (tag === 'select') { const o = el.selectedOptions && el.selectedOptions[0]; out.push('selected=' + q(o ? clean(o.label || o.textContent, 80) : '')) }
  if (role === 'link' && el.hasAttribute('href')) out.push('-> ' + hrefOf(el));
  if (el.required) out.push('required');
  let invalid = el.getAttribute('aria-invalid') === 'true';
  try { invalid = invalid || el.matches(':user-invalid') } catch (e) {}
  if (invalid) out.push('invalid');
  return out.length ? ' ' + out.join(' ') : '';
};
const lines = []; let chars = 0; let visited = 0; let truncated = 0; let stopped = false; let over = false;
const emit = (depth, s) => {
  if (stopped) { truncated++; return }
  const line = ('  '.repeat(Math.min(depth, 20)) + s).slice(0, 400);
  if (lines.length >= MAX_LINES || chars + line.length + 1 > MAX_CHARS) { stopped = true; truncated++; return }
  lines.push(line); chars += line.length + 1;
};
const kids = (el) => {
  if (el.shadowRoot) return Array.from(el.shadowRoot.children);
  if (el.localName === 'slot') { const a = el.assignedElements({ flatten: true }); return a.length ? a : Array.from(el.children) }
  return Array.from(el.children);
};
const ownText = (el) => { let s = ''; for (const n of el.childNodes) if (n.nodeType === 3) s += n.textContent; return clean(s, 120) };
const visit = (el, depth, quiet) => {
  if (over) return;
  if (++visited > MAX_VISIT) { over = true; truncated++; return }
  const tag = el.localName;
  if (SKIP.has(tag)) return;
  if (el.getAttribute('aria-hidden') === 'true') return;
  if (typeof el.checkVisibility === 'function' && tag !== 'html' && tag !== 'body' && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return;
  if (tag === 'svg') {
    const t = el.querySelector('title'); const n = clean(el.getAttribute('aria-label') || (t ? t.textContent : ''), 80);
    if (n && !ONLY) emit(depth, '- img ' + q(n));
    return;
  }
  if (isFrame(el)) {
    const d = frameDoc(el);
    if (d && d.documentElement) {
      emit(depth, '- iframe ' + q(clean(el.getAttribute('title') || el.getAttribute('name') || '', 80)) + ' [ref=' + refOf(el) + ']');
      visit(d.documentElement, depth + 1, false);
    } else {
      let origin = ''; try { origin = new URL(el.src, location.href).origin } catch (e) {}
      emit(depth, '- iframe (cross-origin, not inspected) ' + origin);
    }
    return;
  }
  const role = roleOf(el);
  if (role === 'hidden') return;
  let next = depth; let q2 = quiet;
  if (role && INTERACTIVE.has(role)) {
    emit(depth, '- ' + role + ' ' + q(nameOf(el)) + ' [ref=' + refOf(el) + ']' + stateOf(el, role));
    q2 = true;
  } else if (role === 'heading') {
    const level = /^h([1-6])$/.exec(tag); const lv = level ? level[1] : (el.getAttribute('aria-level') || '2');
    emit(depth, '- heading ' + q(nameOf(el)) + ' [level=' + lv + ']');
    q2 = true;
  } else if (role && LANDMARK.has(role)) {
    const n = role === 'alert' || role === 'status' ? clean(el.innerText || '', 120) : clean(el.getAttribute('aria-label') || '', 80);
    emit(depth, '- ' + role + (n ? ' ' + q(n) : ''));
    next = depth + 1;
    if (role === 'alert' || role === 'status') q2 = true;
  } else if (role === 'img') {
    if (!ONLY) emit(depth, '- img ' + q(nameOf(el)));
  } else if (!quiet && !ONLY) {
    const t = ownText(el); if (t) emit(depth, '- text ' + q(t));
  }
  for (const c of kids(el)) visit(c, next, q2);
};
visit(document.documentElement, 0, false);
return { title: String(document.title || '').slice(0, 400), url: location.href.slice(0, 8192), lines, next: st.next, truncated, visited };
})()`
}

/** Resolve, check, scroll, wait for a stable box, hit-test; returns the centre in top-level CSS px. */
export function prepareActionScript(target: Target, opts: { force: boolean; needEditable: boolean }): string {
  return String.raw`(async () => {
const T = ${JSON.stringify(target)}; const FORCE = ${JSON.stringify(opts.force)}; const NEED_EDITABLE = ${JSON.stringify(opts.needEditable)};
${COMMON}
const r0 = resolveTarget(T); if (r0.fail) return { ok: false, code: r0.fail };
const el = r0.el;
if (el.disabled || el.getAttribute('aria-disabled') === 'true') return { ok: false, code: 'disabled' };
const editable = isEditable(el);
if (NEED_EDITABLE && !editable) return { ok: false, code: 'not_editable' };
// Before acting, so the descriptor reflects the page before a click navigates; never fails the action
let loc; try { loc = describeEl(el) } catch (e) { loc = undefined }
el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
const frame = () => Promise.race([new Promise((r) => requestAnimationFrame(() => r(null))), new Promise((r) => setTimeout(r, 50))]);
const t0 = Date.now(); let prev = null; let box = el.getBoundingClientRect();
for (let i = 0; i < 10 && Date.now() - t0 < 300; i++) {
  await frame(); box = el.getBoundingClientRect();
  if (prev && prev.x === box.x && prev.y === box.y && prev.width === box.width && prev.height === box.height) break;
  prev = box;
}
if (box.width < 1 || box.height < 1) return { ok: false, code: 'not_visible_element' };
let x = box.left + box.width / 2; let y = box.top + box.height / 2;
let win = el.ownerDocument.defaultView;
while (win && win !== window && win.frameElement) {
  const fe = win.frameElement; const fr = fe.getBoundingClientRect(); const cs = getComputedStyle(fe);
  x += fr.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
  y += fr.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop);
  win = win.parent;
}
const deepHit = (px, py) => {
  let hit = document.elementFromPoint(px, py); let ox = 0; let oy = 0;
  for (let g = 0; hit && g < 20; g++) {
    if (hit.shadowRoot) { const inner = hit.shadowRoot.elementFromPoint(px - ox, py - oy); if (inner && inner !== hit) { hit = inner; continue } }
    if (isFrame(hit)) {
      const d = frameDoc(hit);
      if (d) {
        const fr = hit.getBoundingClientRect(); const cs = getComputedStyle(hit);
        ox += fr.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
        oy += fr.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop);
        const inner = d.elementFromPoint(px - ox, py - oy); if (inner) { hit = inner; continue }
      }
    }
    break;
  }
  return hit;
};
if (!FORCE) {
  const hit = deepHit(x, y);
  let ok = false;
  for (let n = hit; n; n = n.parentNode || n.host) { if (n === el) { ok = true; break } }
  if (!ok && hit) { const lab = hit.closest && hit.closest('label'); if (lab && lab.control === el) ok = true }
  if (!ok) return { ok: false, code: 'obscured', pageText: hit ? (hit.localName + ' ' + JSON.stringify(nameOf(hit))).slice(0, 300) : 'nothing' };
}
return { ok: true, x, y, isPassword: isPassword(el), editable, loc };
})()`
}

/** Select the existing content of an editable element so inserted text replaces it. */
export function selectContentScript(target: Target): string {
  return String.raw`(() => {
const T = ${JSON.stringify(target)};
${COMMON}
const r0 = resolveTarget(T); if (r0.fail) return { ok: false, code: r0.fail };
const el = r0.el;
if (el.localName === 'input' || el.localName === 'textarea') { el.focus(); el.select(); return { ok: true } }
const doc = el.ownerDocument; const range = doc.createRange(); range.selectNodeContents(el);
const sel = doc.defaultView.getSelection(); sel.removeAllRanges(); sel.addRange(range);
return { ok: true };
})()`
}

export function focusScript(target: Target): string {
  return String.raw`(() => {
const T = ${JSON.stringify(target)};
${COMMON}
const r0 = resolveTarget(T); if (r0.fail) return { ok: false, code: r0.fail };
let loc; try { loc = describeEl(r0.el) } catch (e) { loc = undefined }
r0.el.focus(); return { ok: true, loc };
})()`
}

/**
 * press on macOS, before the keys are sent: remember the next non-modifier keydown on the top window.
 * The capture listener runs before the page's listeners, so keydownPreventedScript reads the result.
 */
export function watchKeydownScript(): string {
  return String.raw`(() => {
const w = window; const old = w.__sfKeydown;
if (old) w.removeEventListener('keydown', old.on, true);
const k = { ev: null, wake: null };
k.on = (e) => {
  if (e.key === 'Meta' || e.key === 'Control' || e.key === 'Shift' || e.key === 'Alt') return;
  w.removeEventListener('keydown', k.on, true); k.ev = e; if (k.wake) setTimeout(k.wake, 0);
};
w.__sfKeydown = k; w.addEventListener('keydown', k.on, true);
return true;
})()`
}

/** After the keys were sent: whether the page prevented the watched keydown, read once its dispatch is over. */
export function keydownPreventedScript(waitMs: number): string {
  return String.raw`new Promise((resolve) => {
const w = window; const k = w.__sfKeydown;
if (!k) { resolve(null); return }
const done = () => {
  w.removeEventListener('keydown', k.on, true); if (w.__sfKeydown === k) w.__sfKeydown = undefined;
  resolve(k.ev ? k.ev.defaultPrevented : null);
};
if (k.ev) { done(); return }
k.wake = done; setTimeout(done, ${JSON.stringify(waitMs)});
})`
}

export function valueScript(target: Target): string {
  return String.raw`(() => {
const T = ${JSON.stringify(target)};
${COMMON}
const r0 = resolveTarget(T); if (r0.fail) return { value: '', isPassword: false };
const el = r0.el;
const v = el.localName === 'input' || el.localName === 'textarea' ? el.value : (el.innerText || '');
return { value: String(v).slice(0, 10000), isPassword: isPassword(el) };
})()`
}

export function selectScript(target: Target, values: string[]): string {
  return String.raw`(() => {
const T = ${JSON.stringify(target)}; const VALUES = ${JSON.stringify(values)};
${COMMON}
const r0 = resolveTarget(T); if (r0.fail) return { ok: false, code: r0.fail };
const el = r0.el;
if (el.localName !== 'select') return { ok: false, code: 'not_a_select' };
if (!el.multiple && VALUES.length > 1) return { ok: false, code: 'invalid_arguments' };
let loc; try { loc = describeEl(el) } catch (e) { loc = undefined }
const opts = Array.from(el.options); const picked = [];
for (const v of VALUES) {
  const o = opts.find((x) => x.value === v) || opts.find((x) => clean(x.label || x.textContent, 500).toLowerCase() === v.trim().toLowerCase());
  if (!o) return { ok: false, code: 'option_not_found', pageText: opts.slice(0, 20).map((x) => clean(x.label || x.textContent, 80)).join(', ').slice(0, 2000) };
  picked.push(o);
}
for (const o of opts) o.selected = picked.includes(o);
el.dispatchEvent(new Event('input', { bubbles: true }));
el.dispatchEvent(new Event('change', { bubbles: true }));
return { ok: true, selected: picked.map((o) => String(o.value).slice(0, 500)), loc };
})()`
}

/** wait_for probe: visible text (shadow roots and same-origin iframes) or a visible deep selector. */
export function probeScript(probe: { text: string } | { selector: string }): string {
  return String.raw`(() => {
const P = ${JSON.stringify(probe)};
${COMMON}
if (P.selector !== undefined) {
  let el = null; try { el = deepQuery(document, P.selector) } catch (e) { return false }
  return !!el && (typeof el.checkVisibility !== 'function' || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
}
const has = (root) => {
  const body = root.body || root;
  const own = body.innerText !== undefined ? body.innerText : Array.from(body.children || []).map((c) => c.innerText || '').join('\n');
  if (own && own.includes(P.text)) return true;
  for (const el of root.querySelectorAll('*')) {
    if (el.shadowRoot && has(el.shadowRoot)) return true;
    if (isFrame(el)) { const d = frameDoc(el); if (d && d.body && has(d)) return true }
  }
  return false;
};
return has(document);
})()`
}

/**
 * assert element: Playwright's visible / enabled / checked rules (launch design §1.4). With valueEquals,
 * the comparison runs in the page, so a password value never leaves it.
 */
export function elementStateScript(target: Target, valueEquals?: string): string {
  return String.raw`(() => {
const T = ${JSON.stringify(target)}; const VALUE_EQUALS = ${JSON.stringify(valueEquals ?? null)};
${COMMON}
const r0 = resolveTarget(T);
if (r0.fail) return { found: false, reason: r0.fail === 'invalid_arguments' ? 'invalid_selector' : r0.fail };
const el = r0.el;
let loc; try { loc = describeEl(el) } catch (e) { loc = undefined }
const rect = el.getBoundingClientRect();
const visible = rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility === 'visible';
const NATIVE = ['button', 'input', 'select', 'textarea', 'option', 'optgroup', 'fieldset'];
const isDisabled = () => {
  if (NATIVE.includes(el.localName) && el.disabled === true) return true;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.localName === 'fieldset' && p.hasAttribute('disabled')) {
      const legend = Array.from(p.children).find((c) => c.localName === 'legend');
      if (!legend || !legend.contains(el)) return true;
    }
  }
  for (let n = el; n; n = n.parentElement) if (n.getAttribute('aria-disabled') === 'true') return true;
  return false;
};
let checked = null;
if (el.localName === 'input' && ['checkbox', 'radio'].includes(inputType(el))) checked = !!el.checked;
else {
  const role = (el.getAttribute('role') || '').trim().split(/\s+/)[0].toLowerCase();
  if (['checkbox', 'radio', 'switch', 'menuitemcheckbox', 'menuitemradio'].includes(role) && el.hasAttribute('aria-checked')) checked = el.getAttribute('aria-checked') === 'true';
}
const out = { found: true, visible, enabled: !isDisabled(), checked, isPassword: isPassword(el), loc };
if (el.localName === 'input' || el.localName === 'textarea' || el.localName === 'select') {
  const v = String(el.value == null ? '' : el.value);
  if (!out.isPassword) out.value = v.slice(0, 2000);
  if (VALUE_EQUALS !== null) out.valueMatches = v === VALUE_EQUALS;
}
return out;
})()`
}

/**
 * App-internal (Playwright export, EXPORT_WORLD_ID, never an agent tool): the top frame's origin and
 * localStorage entries, or why they were skipped. Limits match StorageStateSchema so the file
 * re-imports: 5000 entries, names 1024, values 1 000 000 characters, 10 MB per origin (UTF-16).
 */
export function localStorageScript(): string {
  return String.raw`(() => {
const origin = String(location.origin);
if (!/^https?:$/.test(location.protocol) || origin === 'null') return { origin: origin.slice(0, 2048), skipped: 'opaque' };
if (origin.length > 2048) return { origin: origin.slice(0, 2048), skipped: 'too_large' };
let ls = null;
try { ls = window.localStorage } catch (e) { return { origin, skipped: 'denied' } }
if (!ls) return { origin, skipped: 'denied' };
const n = ls.length;
if (n > 5000) return { origin, skipped: 'too_large' };
const entries = [];
let bytes = 0;
for (let i = 0; i < n; i++) {
  const k = ls.key(i);
  if (k === null) continue;
  const v = ls.getItem(k);
  const value = v === null ? '' : v;
  if (k.length > 1024 || value.length > 1000000) return { origin, skipped: 'too_large' };
  bytes += (k.length + value.length) * 2;
  if (bytes > 10 * 1024 * 1024) return { origin, skipped: 'too_large' };
  entries.push([k, value]);
}
return { origin, entries, bytes };
})()`
}
