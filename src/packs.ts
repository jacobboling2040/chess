/* Piece sets and animation styles: a few built in, more added from Settings (image files, a URL pattern, JSON packs) or from code.

   A piece set is glyphs, text (chars) or images (img: wk…bp). A tinted image set is drawn as a mask in the mood's piece colours,
   so one silhouette per piece is enough.

   An animation style has up to four parts, each a list of Web Animations keyframes:
     move     the piece arriving at its square (it starts {dx},{dy} px away)
     leave    a copy of the piece fading out at the square it left
     capture  the piece that was taken
     intro    every piece appearing when a new game starts
   String values may use tokens: {dx} {dy} (start offset, px), {sq} (square size, px), {dist} (squares travelled), {lift} (a hop height, px).
   Styles registered from code may give a function (el, ctx) => Animation for any part instead. */
import type { Color, PieceSymbol } from 'chess.js';
import { tinted, type Art } from './tint';

export const PT = ['k', 'q', 'r', 'b', 'n', 'p'] as const satisfies readonly PieceSymbol[];
export const PNAME: Record<PieceSymbol, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
export type PieceKey = `${Color}${PieceSymbol}`;
const KEYS = (['w', 'b'] as const).flatMap(c => PT.map(t => (c + t) as PieceKey));

interface SetBase { id: string; name: string; scale: number; builtin?: boolean; custom?: boolean; saved?: boolean }
export type PieceSet =
  | SetBase & { kind: 'glyph' }
  | SetBase & { kind: 'text'; chars: Record<PieceSymbol, string>; font: string }
  | SetBase & { kind: 'image'; tint: boolean; img: Record<PieceKey, string>; art?: Art };   // art: a full-colour set the mood can recolour

export type Frame = Record<string, string | number>;
export interface AnimCtx { dx: number; dy: number; sq: number; dist: number; lift: number }
export type PartFn = (el: HTMLElement, ctx: AnimCtx & { ms: number }) => Animation | void;
export type Part = { frames: Frame[]; easing?: string; duration?: number } | PartFn;
export const PARTS = ['move', 'leave', 'capture', 'intro'] as const;
type PartName = (typeof PARTS)[number];
export type Light = 'follow' | 'fade' | 'none';
export interface AnimStyle extends Partial<Record<PartName, Part | null>> {
  id: string; name: string; about: string; durationScale: number; light: Light; builtin?: boolean; custom?: boolean; saved?: boolean;
}

/* ---------- built-ins ---------- */
const GLYPH: Record<PieceSymbol, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
export const glyph = (t: PieceSymbol) => GLYPH[t] + '︎';

/* Drawn sets from lichess. The artwork and its licences are in public/pieces/ (see CREDITS.md there). */
const artSet = (id: string, name: string, art: Art): PieceSet => ({ id, name, kind: 'image', tint: false, art, scale: 1, builtin: true,
  // absolute: a relative url() in a CSS variable resolves against the stylesheet's folder, not the page
  img: Object.fromEntries(KEYS.map(k => [k, new URL('pieces/' + id + '/' + k[0] + k[1]!.toUpperCase() + '.svg', document.baseURI).href])) as Record<PieceKey, string> });
export const SETS: PieceSet[] = [
  { id: 'glyph', name: 'Glyphs', kind: 'glyph', scale: 1, builtin: true },
  { id: 'letters', name: 'Letters', kind: 'text', chars: { k: 'K', q: 'Q', r: 'R', b: 'B', n: 'N', p: 'P' }, font: 'var(--fh)', scale: .72, builtin: true },
  artSet('cburnett', 'Cburnett', 'line'), artSet('merida', 'Merida', 'line'), artSet('fantasy', 'Fantasy', 'shaded'),
  artSet('chessnut', 'Chessnut', 'line'), artSet('mpchess', 'MPChess', 'line'), artSet('celtic', 'Celtic', 'shaded'),
  artSet('spatial', 'Spatial', 'shaded'), artSet('rhosgfx', 'RhosGFX', 'rhos'), artSet('pixel', 'Pixel', 'dim'),
];

const r2 = (v: number) => Math.round(v * 100) / 100;
const EASE = 'cubic-bezier(.22,.8,.3,1)', SPRING = 'cubic-bezier(.3,1.6,.5,1)';
/* By piece: a pawn steps, a knight hops in an arc leaning into the jump, a bishop glides leaning with the move, a rook winds up and
   shoves with a thud, the queen sweeps fast and overshoots, the king walks with two small bobs. dx, dy: where the piece starts,
   relative to where it lands */
const byPiece: PartFn = (el, c) => {
  const t = el.dataset.p?.[1] ?? 'p', { dx, dy, sq: L, dist, ms } = c, sx = -Math.sign(dx) || 1;
  const T = (k: number, up = 0, extra = '') => 'translate(' + r2(dx * k) + 'px,' + r2(dy * k - up) + 'px) ' + extra;
  const F: Record<string, Keyframe[]> = {
    p: [{ transform: T(1) }, { offset: .5, transform: T(.5, L * .14, 'scale(1.06)'), easing: 'ease-in' }, { offset: .82, transform: T(0, 0, 'scale(1.1,.88)') }, { transform: 'none' }],
    n: [{ transform: T(1), easing: 'cubic-bezier(.3,.6,.5,1)' }, { offset: .45, transform: T(.42, L * (.6 + dist * .05), 'rotate(' + sx * 14 + 'deg) scale(1.16)'), easing: 'cubic-bezier(.5,0,.8,.4)' },
      { offset: .8, transform: T(0, 0, 'scale(1.2,.78)') }, { offset: .91, transform: 'scale(.94,1.07)' }, { transform: 'none' }],
    b: [{ transform: T(1, 0, 'skewX(0)') }, { offset: .5, transform: T(.42, L * .05, 'skewX(' + -sx * 9 + 'deg) scale(1.07)') }, { offset: .9, transform: T(-.02, 0, 'skewX(' + sx * 2 + 'deg)') }, { transform: 'none' }],
    r: [{ transform: T(1) }, { offset: .2, transform: T(1.07, 0, 'scale(.96)'), easing: 'cubic-bezier(.6,0,.9,.6)' }, { offset: .74, transform: T(-.05, 0, 'scale(1.05)') },
      { offset: .87, transform: T(0, 0, 'scale(1.12,.88)') }, { transform: 'none' }],
    q: [{ transform: T(1), easing: 'cubic-bezier(.2,.9,.3,1)' }, { offset: .5, transform: T(.1, L * .08, 'scale(1.15)') }, { offset: .78, transform: T(-.05, 0, 'scale(1.04)') }, { transform: 'none' }],
    k: [{ transform: T(1) }, { offset: .25, transform: T(.76, L * .07, 'rotate(-3deg)') }, { offset: .5, transform: T(.5) }, { offset: .75, transform: T(.25, L * .07, 'rotate(3deg)') },
      { offset: .92, transform: T(0, 0, 'scale(1.04,.96)') }, { transform: 'none' }],
  };
  return el.animate(F[t] ?? F.p!, { duration: ms, easing: t === 'b' ? 'cubic-bezier(.45,0,.25,1)' : t === 'k' ? 'ease-in-out' : 'linear' });
};
export const ANIMS: AnimStyle[] = [
  { id: 'slide', name: 'Slide', about: 'Glides across the board', builtin: true, light: 'follow', durationScale: 1,
    move: { easing: EASE, frames: [{ transform: 'translate({dx}px,{dy}px) scale(1.08)' }, { transform: 'translate(0,0) scale(1)' }] },
    capture: { easing: 'ease-in', frames: [{ opacity: 1, transform: 'scale(1)' }, { opacity: 1, offset: .55, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.55) rotate(-12deg)' }] },
    intro: { easing: 'ease-out', duration: 300, frames: [{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 1, transform: 'none' }] } },
  // the default: each piece moves its own way (docs/superpowers/specs/2026-12-09-moment-alive-design.md, tuned in the concept
  // lab). No capture part: with the moment effects on, the taken piece shatters instead (store.ts)
  { id: 'piece', name: 'By piece', about: 'Each piece moves its own way', builtin: true, light: 'follow', durationScale: 1, move: byPiece, capture: null,
    intro: { easing: 'ease-out', duration: 300, frames: [{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 1, transform: 'none' }] } },
  { id: 'hop', name: 'Hop', about: 'Jumps in an arc, lands with a squash', builtin: true, light: 'follow', durationScale: 1.3,
    move: { easing: 'linear', frames: [
      { transform: 'translate({dx}px,{dy}px)' },
      { offset: .22, transform: 'translate(calc({dx}px * .75), calc({dy}px * .75 - {lift}px * .75)) scale(1.1)' },
      { offset: .44, transform: 'translate(calc({dx}px * .5), calc({dy}px * .5 - {lift}px)) scale(1.15)' },
      { offset: .66, transform: 'translate(calc({dx}px * .25), calc({dy}px * .25 - {lift}px * .75)) scale(1.1)' },
      { offset: .88, transform: 'translate(0,0) scale(1.12,.86)' }, { transform: 'none' }] },
    capture: { easing: 'ease-out', frames: [{ opacity: 1, transform: 'none' },
      { opacity: 1, offset: .35, transform: 'translate(calc({dx}px * -.15), calc({dy}px * -.15 - {sq}px * .3)) rotate(-25deg)' },
      { opacity: 0, transform: 'translate(calc({dx}px * -.4), calc({dy}px * -.4 + {sq}px * .2)) rotate(-70deg) scale(.7)' }] },
    intro: { easing: 'linear', duration: 420, frames: [{ opacity: 0, transform: 'translateY(calc({sq}px * -.8))', easing: 'cubic-bezier(.5,0,.9,.5)' },
      { opacity: 1, offset: .7, transform: 'translateY(0) scale(1.1,.85)' }, { opacity: 1, transform: 'none' }] } },
  { id: 'snap', name: 'Snap', about: 'Quick, with a springy overshoot', builtin: true, light: 'follow', durationScale: .75,
    move: { easing: SPRING, frames: [{ transform: 'translate({dx}px,{dy}px)' }, { transform: 'none' }] },
    capture: { easing: 'ease-out', frames: [{ opacity: 1, transform: 'scale(1)', filter: 'brightness(1)' }, { opacity: .9, offset: .25, transform: 'scale(1.3)', filter: 'brightness(2.4)' }, { opacity: 0, transform: 'scale(1.8)', filter: 'brightness(3) blur(4px)' }] },
    intro: { easing: SPRING, duration: 340, frames: [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 1, transform: 'none' }] } },
  { id: 'blink', name: 'Blink', about: 'Vanishes and reappears', builtin: true, light: 'fade', durationScale: 1,
    leave: { easing: 'ease-in', frames: [{ opacity: 1, transform: 'none', filter: 'blur(0)' }, { opacity: 0, transform: 'scale(1.35)', filter: 'blur(5px)' }] },
    move: { easing: 'ease-out', frames: [{ opacity: 0, transform: 'scale(.6)', filter: 'blur(5px)' }, { opacity: 0, offset: .35, transform: 'scale(.6)', filter: 'blur(5px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }] },
    capture: { easing: 'ease-in', frames: [{ opacity: 1, filter: 'blur(0) brightness(1)' }, { opacity: 0, filter: 'blur(6px) brightness(2)' }] },
    intro: { easing: 'ease-out', duration: 500, frames: [{ opacity: 0, filter: 'blur(6px)' }, { opacity: 1, filter: 'blur(0)' }] } },
];
export const findSet = (id: string) => SETS.find(s => s.id === id) ?? SETS[0]!;
export const findAnim = (id: string) => ANIMS.find(a => a.id === id) ?? ANIMS[0]!;

/* ---------- drawing pieces ---------- */
export const pieceChar = (s: PieceSet, t: PieceSymbol) => s.kind === 'text' ? s.chars[t] : glyph(t);
/** A piece made outside React (the dragged piece, animation ghosts). */
export function pieceEl(s: PieceSet, c: Color, t: PieceSymbol, cls = '') {
  const el = document.createElement('span');
  el.className = 'pc ' + c + (cls ? ' ' + cls : ''); el.dataset.p = c + t; el.textContent = pieceChar(s, t);
  return el;
}
export const cssUrl = (u: string) => 'url("' + u.replace(/["\\\n\r]/g, encodeURIComponent) + '")';
let psStyle: HTMLStyleElement | null = null, psShown = '', psSeq = 0;
/** Body classes and per-piece image rules for the set on the board. mood: the piece colours to recolour a set's art with. */
export function applySetCss(s: PieceSet, mood: Record<Color, string> | null) {
  const b = document.body, st = document.documentElement.style, seq = ++psSeq;
  const art = s.kind === 'image' && mood ? s.art : undefined;
  b.classList.toggle('ps-image', s.kind === 'image'); b.classList.toggle('ps-tint', s.kind === 'image' && s.tint);
  b.classList.toggle('ps-washed', !!art);
  if (s.kind === 'text') st.setProperty('--pcfont', s.font); else st.removeProperty('--pcfont');
  st.setProperty('--pck', String(s.scale));
  const el = psStyle ??= document.head.appendChild(document.createElement('style'));
  const rules = (img: Record<PieceKey, string>) => { el.textContent = KEYS.map(k => '.pc[data-p=' + k + ']{--img:' + cssUrl(img[k]) + '}').join('\n'); };
  if (s.kind !== 'image') { el.textContent = ''; psShown = ''; return; }
  // on a mood change keep the old colours up until the new ones are ready, so the originals don't flash
  if (!art || psShown !== s.id) rules(s.img);
  psShown = s.id;
  if (art) Promise.all(KEYS.map(k => tinted(s.img[k], k[0] as Color, art, mood![k[0] as Color])))
    .then(urls => { if (seq === psSeq) rules(Object.fromEntries(KEYS.map((k, i) => [k, urls[i]!])) as Record<PieceKey, string>); })
    .catch(e => console.error(e));
}

/* ---------- playing an animation style ---------- */
export function fillFrames(frames: Frame[], ctx: AnimCtx): Keyframe[] {
  return frames.map(f => {
    const o: Keyframe = {};
    for (const [k, v] of Object.entries(f)) o[k] = typeof v === 'string' ? v.replace(/\{(dx|dy|sq|dist|lift)\}/g, (_, n: keyof AnimCtx) => String(ctx[n])) : v;
    return o;
  });
}
/** A part of a style; custom styles borrow Slide's move, capture and intro when they leave one out. */
export function part(st: AnimStyle, k: PartName): Part | null {
  const p = st[k];
  return p ?? (st.custom && k !== 'leave' ? ANIMS[0]![k] ?? null : null);
}
export function runPart(el: HTMLElement, p: Part | null, ctx: AnimCtx, ms: number, extra: KeyframeAnimationOptions = {}): Animation | null {
  if (!p) return null;
  if (typeof p === 'function') {
    try { const a = p(el, { ...ctx, ms }); return a instanceof Animation ? a : null; } catch (e) { console.error(e); return null; }
  }
  return el.animate(fillFrames(p.frames, ctx), { duration: p.duration || ms, easing: p.easing || 'linear', ...extra });
}
export function moveCtx(dx: number, dy: number, sq: number): AnimCtx {
  const dist = Math.hypot(dx, dy) / (sq || 1);
  return { dx: r2(dx), dy: r2(dy), sq: r2(sq), dist: r2(dist), lift: r2(sq * (.35 + dist * .06)) };
}

/* ---------- checking what people add ---------- */
const clamp = (v: unknown, lo: number, hi: number, d: number) => typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
const okUrl = (u: unknown): u is string => typeof u === 'string' && u.length < 600000 && (
  /^data:image\/(png|jpeg|gif|webp|svg\+xml)[;,]/i.test(u) || /^https?:\/\/[^\s"'()\\<>]+$/i.test(u) || /^(\.?\/)?[\w\-./]+\.(svg|png|webp|jpe?g|gif)$/i.test(u));
const okFont = (f: unknown): f is string => typeof f === 'string' && (/^var\(--(fh|fb|sym)\)$/.test(f) || /^[\w\s,"'-]{1,80}$/.test(f));
const okId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_-]{1,40}$/i.test(v);
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const nameOf = (v: unknown, d: string) => String(v ?? '').trim().slice(0, 40) || d;

type NewSet = PieceSet extends infer T ? T extends PieceSet ? Omit<T, 'id'> : never : never;
function normSet(d: unknown): NewSet {
  if (!obj(d)) throw new Error('A piece set must be a JSON object.');
  const name = nameOf(d.name, 'My pieces'), scale = clamp(d.scale, .3, 1.6, 1);
  if (obj(d.chars)) {
    const ch = d.chars, chars = {} as Record<PieceSymbol, string>;
    for (const t of PT) {
      const v = ch[t] ?? ch[t.toUpperCase()];
      if (typeof v !== 'string' || !v || v.length > 3) throw new Error('"chars" needs k, q, r, b, n and p, 1 to 3 characters each.');
      chars[t] = v;
    }
    return { kind: 'text', name, scale, chars, font: okFont(d.font) ? d.font : 'var(--fh)' };
  }
  const src: Record<string, unknown> = {};
  if (typeof d.url === 'string') {
    const pat = d.url;
    if (!/\{(p|P|piece)\}/.test(pat)) throw new Error('The URL pattern needs {p}, {P} or {piece} where the piece goes (and {c} or {color} for the colour).');
    for (const k of KEYS) {
      const c = k[0] as Color, t = k[1] as PieceSymbol;
      src[k] = pat.replace(/\{c\}/g, c).replace(/\{p\}/g, t).replace(/\{P\}/g, t.toUpperCase()).replace(/\{color\}/g, c === 'w' ? 'white' : 'black').replace(/\{piece\}/g, PNAME[t]);
    }
  } else if (obj(d.pieces)) for (const [k, v] of Object.entries(d.pieces)) src[k.toLowerCase()] = v;
  else throw new Error('Give "pieces" (12 images, or 6 coloured by the mood), "url" (a pattern) or "chars" (letters).');
  let tint = d.tint === true;
  const img = {} as Record<PieceKey, string>, miss: string[] = [];
  for (const k of KEYS) {
    const own = src[k], u = own ?? src[k[1]!];
    if (own === undefined && src[k[1]!] !== undefined) tint = true;   // one image for both colours only works coloured by the mood
    if (okUrl(u)) img[k] = u; else miss.push((k[0] === 'w' ? 'white ' : 'black ') + PNAME[k[1] as PieceSymbol]);
  }
  if (miss.length) throw new Error('Missing or unusable image' + (miss.length > 1 ? 's' : '') + ': ' + miss.join(', ') + '.');
  return { kind: 'image', name, scale, tint, img };
}

const FRAME_KEYS = ['offset', 'easing', 'composite', 'transform', 'opacity', 'filter', 'scale', 'rotate', 'translate'];
const DEMO: AnimCtx = { dx: -120, dy: 60, sq: 60, dist: 2.2, lift: 30 };
function normPart(p: unknown, k: string): Part | null {
  if (p == null) return null;
  if (typeof p === 'function') return p as PartFn;
  const s = Array.isArray(p) ? { frames: p } : p;
  if (!obj(s) || !Array.isArray(s.frames) || s.frames.length < 1 || s.frames.length > 24) throw new Error('"' + k + '" needs "frames": a list of 1 to 24 keyframes.');
  const frames = s.frames.map((f: unknown, i: number) => {
    if (!obj(f)) throw new Error(k + ' keyframe ' + (i + 1) + ' is not an object.');
    for (const [prop, v] of Object.entries(f)) {
      if (!FRAME_KEYS.includes(prop)) throw new Error(k + ' keyframe ' + (i + 1) + ': "' + prop + '" is not allowed (use ' + FRAME_KEYS.join(', ') + ').');
      if (!((typeof v === 'number' && isFinite(v)) || (typeof v === 'string' && v.length <= 400))) throw new Error(k + ' keyframe ' + (i + 1) + ': bad value for "' + prop + '".');
    }
    return f as Frame;
  });
  const out: Part = { frames };
  if (s.easing != null) out.easing = String(s.easing).slice(0, 120);
  const dur = clamp(s.duration, 0, 5000, 0); if (dur) out.duration = dur;
  // let the browser check easings and offsets before the style is saved
  try { document.createElement('div').animate(fillFrames(frames, DEMO), { duration: 1, easing: out.easing || 'linear' }).cancel(); }
  catch (e) { throw new Error('"' + k + '": ' + (e instanceof Error ? e.message : String(e))); }
  return out;
}
type NewAnim = Omit<AnimStyle, 'id'> & { id?: string };
function normAnim(d: unknown): NewAnim {
  if (!obj(d)) throw new Error('An animation must be a JSON object.');
  const a: NewAnim = {
    name: nameOf(d.name, 'My animation'), about: String(d.about ?? 'Your own').slice(0, 80),
    durationScale: clamp(d.durationScale, .2, 4, 1), light: d.light === 'fade' || d.light === 'none' ? d.light : 'follow',
  };
  for (const k of PARTS) a[k] = normPart(d[k], k);
  if (PARTS.every(k => !a[k])) throw new Error('Give at least one of "move", "leave", "capture" or "intro".');
  return a;
}

/* ---------- JSON form (for saving, sharing and the editor) ---------- */
export const setJson = (s: PieceSet) => ({ type: 'pieces', name: s.name, scale: s.scale,
  ...(s.kind === 'text' ? { chars: s.chars, font: s.font } : s.kind === 'image' ? { tint: s.tint, pieces: s.img } : {}) });
export function animJson(a: AnimStyle) {
  const o: Record<string, unknown> = { type: 'animation', name: a.name, about: a.about, durationScale: a.durationScale, light: a.light };
  for (const k of PARTS) { const p = a[k]; if (p && typeof p !== 'function') o[k] = { ...(p.easing ? { easing: p.easing } : {}), ...(p.duration ? { duration: p.duration } : {}), frames: p.frames }; }
  return o;
}

/* ---------- adding, removing, storing ---------- */
const KEY = 'sf-chess-packs';
function store() {
  const data = JSON.stringify({
    pieces: SETS.filter(s => s.saved).map(s => ({ ...setJson(s), id: s.id })),
    anims: ANIMS.filter(a => a.saved).map(a => ({ ...animJson(a), id: a.id })),
  });
  try { localStorage.setItem(KEY, data); }
  catch { throw new Error('Not enough browser storage for this. Try smaller images, or remove another custom set.'); }
}
/* reuse an id: the one given, else a custom one with the same name (so saving again overwrites it), else a new one */
function idFor(list: { id: string; name: string; builtin?: boolean; custom?: boolean }[], given: unknown, name: string) {
  if (okId(given)) { if (list.some(o => o.id === given && o.builtin)) throw new Error('"' + given + '" is a built-in name.'); return given; }
  return list.find(o => o.custom && o.name === name)?.id ?? 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}
function put<T extends { id: string }>(list: T[], x: T, persist: boolean) {
  const i = list.findIndex(o => o.id === x.id), old = list[i];
  if (i >= 0) list[i] = x; else list.push(x);
  if (persist) try { store(); } catch (e) { if (old) list[i] = old; else list.splice(list.indexOf(x), 1); throw e; }
  return x.id;
}
/** persist: keep it in this browser (Settings and JSON imports do; code registers again on every load). */
export function addPieceSet(d: unknown, persist: boolean) {
  const s = normSet(d);
  return put(SETS, { ...s, id: idFor(SETS, obj(d) ? d.id : undefined, s.name), custom: true, saved: persist } as PieceSet, persist);
}
export function addAnimation(d: unknown, persist: boolean) {
  const a = normAnim(d);
  return put(ANIMS, { ...a, id: idFor(ANIMS, obj(d) ? d.id : undefined, a.name), custom: true, saved: persist }, persist);
}
export type Added = { kind: 'pieces' | 'anim'; id: string };
/** A pack is one set or style, a list of them, or {packs: […]}; "type" says which, else it's guessed from the keys. */
export function addPack(d: unknown, persist: boolean): Added[] {
  if (Array.isArray(d)) return d.flatMap(x => addPack(x, persist));
  if (obj(d) && Array.isArray(d.packs)) return addPack(d.packs, persist);
  const anim = obj(d) && (d.type === 'animation' || (d.type !== 'pieces' && PARTS.some(k => k in d)));
  return [anim ? { kind: 'anim', id: addAnimation(d, persist) } : { kind: 'pieces', id: addPieceSet(d, persist) }];
}
export function removePack(kind: Added['kind'], id: string) {
  const list: { id: string; custom?: boolean }[] = kind === 'anim' ? ANIMS : SETS, i = list.findIndex(o => o.id === id && o.custom);
  if (i < 0) return;
  list.splice(i, 1);
  try { store(); } catch { /* removing only frees space */ }
}
try {
  const p: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  if (obj(p)) {
    // a set saved with an id that has since become a built-in gets a new id instead of being dropped
    const free = (d: unknown) => obj(d) && SETS.some(s => s.builtin && s.id === d.id) ? { ...d, id: undefined } : d;
    for (const d of Array.isArray(p.pieces) ? p.pieces : []) try { const id = addPieceSet(free(d), false); SETS.find(s => s.id === id)!.saved = true; } catch { /* skip a broken one */ }
    for (const d of Array.isArray(p.anims) ? p.anims : []) try { const id = addAnimation(d, false); ANIMS.find(a => a.id === id)!.saved = true; } catch { /* skip a broken one */ }
  }
} catch { /* storage blocked or corrupted */ }

/* ---------- image files → a piece set ---------- */
/** Which piece a file is, from its name: wK.svg, bN.png, white-knight.png, Chess_klt45.svg (Wikimedia), or king.svg (colourless). */
export function pieceKey(file: string): string | null {
  const s = file.replace(/\.[a-z0-9]+$/i, '').toLowerCase();
  let m = s.match(/^([wb])([kqrbnp])(?![a-z])/) ?? s.match(/(?:^|[^a-z])([wb])([kqrbnp])$/);
  if (m) return m[1]! + m[2]!;
  if ((m = s.match(/chess_([kqrbnp])([ld])t/))) return (m[2] === 'l' ? 'w' : 'b') + m[1]!;
  const c = /white|light/.test(s) ? 'w' : /black|dark/.test(s) ? 'b' : '', t = PT.find(x => s.includes(PNAME[x]));
  if (t) return c + t;
  return /^[kqrbnp]$/.test(s) ? s : null;
}
/** SVGs are kept as they are; other images are scaled down to 160 px so a set fits in browser storage. */
async function imgUrl(f: File): Promise<string> {
  if (/svg/.test(f.type) || /\.svg$/i.test(f.name)) {
    if (f.size > 300e3) throw new Error(f.name + ' is over 300 KB.');
    const bytes = new TextEncoder().encode(await f.text());
    let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
    return 'data:image/svg+xml;base64,' + btoa(bin);
  }
  const u = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(f.name + ' is not an image this browser can read.')); i.src = u; });
    const k = Math.min(1, 160 / Math.max(img.naturalWidth, img.naturalHeight, 1)), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
    cv.getContext('2d')?.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/png');
  } finally { URL.revokeObjectURL(u); }
}
/** Files picked in Settings: .json packs, and image files that together make one piece set. */
export async function importFiles(files: File[], opts: { name: string; tint: boolean }): Promise<Added[]> {
  const added: Added[] = [], json = files.filter(f => /\.json$/i.test(f.name) || f.type === 'application/json'), imgs = files.filter(f => !json.includes(f));
  for (const f of json) {
    let d: unknown;
    try { d = JSON.parse(await f.text()); } catch { throw new Error(f.name + ' is not valid JSON.'); }
    added.push(...addPack(d, true));
  }
  if (imgs.length) {
    const pieces: Record<string, string> = {}, unknown: string[] = [];
    for (const f of imgs) { const k = pieceKey(f.name); if (k) pieces[k] = await imgUrl(f); else unknown.push(f.name); }
    if (unknown.length) throw new Error('Can’t tell which piece these are: ' + unknown.join(', ') + '. Name them like wK.png or black-knight.png.');
    added.push({ kind: 'pieces', id: addPieceSet({ name: opts.name || 'My pieces', tint: opts.tint, pieces }, true) });
  }
  return added;
}
