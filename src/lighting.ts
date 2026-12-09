/* The light model: which squares each piece lights, how brightly, and which squares sit in shadow.
   Pure TypeScript with no rendering in it, so it's easy to read and to reuse: fx.ts draws what this returns.

   Three ideas, combined:
   - Stepped light: light falls off in hard bands (bright, dim, faint, dark) that follow the grid, like a roguelike's
     field of view, rather than a smooth round gradient. Distance is counted in king steps, so each band is a square ring.
   - Blocked light: light travels in straight lines from the piece and stops at the first piece in its way.
     The blocker itself is lit; the squares behind it are in its shadow.
   - Flickering sources: each piece gets its own flicker (rate, depth, phase), so lights waver out of step with each other.
     The renderer moves a source's whole patch of squares with its flicker, so they shimmer together. */
import type { Color, PieceSymbol, Square } from 'chess.js';

export const FILES = 'abcdefgh';
/** Light bands, brightest first. Level 0 is unlit: dimmed by the Darkness setting, never hidden. */
export const BRIGHT = 3, DIM = 2, FAINT = 1, DARK = 0;
export type Level = 0 | 1 | 2 | 3;

export interface Source {
  sq: Square; color: Color; type: PieceSymbol;
  /** how many king steps the light carries before it's dark */
  reach: number;
  /** flicker: cycles per second, depth (0..1 of the light) and phase (0..1); fixed per piece so it doesn't jump between renders */
  rate: number; depth: number; phase: number;
}
export interface SquareLight {
  /** the brightest band reaching this square */
  level: Level;
  /** each side's brightest band here, so the renderer can mix the two light colours */
  w: Level; b: Level;
  /** index into sources of the light that gives this square its level (-1 if none); its flicker drives the square */
  src: number;
  /** within reach of a light but every such light is blocked by a piece in between */
  shadow: boolean;
}
export interface LightMap { sources: Source[]; squares: Record<Square, SquareLight> }

export interface LightOpts {
  /** reach in king steps for an ordinary piece (1..4); pawns carry one step less, a selected piece one more */
  reach: number;
  /** pieces stop light (off: light passes through, no shadows) */
  block: boolean;
  /** the selected piece burns a little brighter */
  sel?: Square | null;
}

/** A board as chess.js gives it: Chess.get, or a Map of pieces (premove boards). */
export type PieceAt = (sq: Square) => { color: Color; type: PieceSymbol } | null | undefined;

export const sqAt = (f: number, r: number) => (FILES[f]! + (r + 1)) as Square;
const fileOf = (s: Square) => FILES.indexOf(s[0]!), rankOf = (s: Square) => Number(s[1]) - 1;

/** A stable 0..1 hash, so a piece's flicker doesn't change from one render to the next. */
function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Light level a source gives at king distance d: one band per step, so reach 3 gives bright, bright, dim, faint, dark. */
const band = (reach: number, d: number): Level => Math.max(0, Math.min(BRIGHT, reach + 1 - d)) as Level;

/** Is the straight line between two squares clear of pieces (the end squares don't count)?
    Walks the cells the line passes through, the way a roguelike traces line of sight. */
function clear(at: PieceAt, f0: number, r0: number, f1: number, r1: number) {
  const n = Math.max(Math.abs(f1 - f0), Math.abs(r1 - r0));
  for (let i = 1; i < n; i++) {
    // one step along the longer axis; the other axis can fall between two cells (a knight-shaped line).
    // Then the light squeezes through unless both cells are taken, so A lights B exactly when B lights A.
    const f = f0 + (f1 - f0) * i / n, r = r0 + (r1 - r0) * i / n;
    const fs = f % 1 ? [Math.floor(f), Math.ceil(f)] : [f], rs = r % 1 ? [Math.floor(r), Math.ceil(r)] : [r];
    if (fs.every(x => rs.every(y => at(sqAt(x, y))))) return false;
  }
  return true;
}

export function lightBoard(at: PieceAt, o: LightOpts): LightMap {
  const sources: Source[] = [];
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) {
    const sq = sqAt(f, r), p = at(sq);
    if (!p) continue;
    const reach = Math.max(1, o.reach - (p.type === 'p' ? 1 : 0) + (o.sel === sq ? 1 : 0));
    const h = hash(sq + p.color + p.type);
    // a slow, shallow waver rather than a strobe: pawns a little quicker (small candles), the king and queen slower and deeper (torches)
    const big = p.type === 'k' || p.type === 'q';
    sources.push({ sq, color: p.color, type: p.type, reach, rate: (big ? .3 : p.type === 'p' ? .55 : .4) + h * .25, depth: big ? .2 : .12, phase: hash(h + sq) });
  }
  const squares = {} as Record<Square, SquareLight>;
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) {
    const s: SquareLight = { level: DARK, w: DARK, b: DARK, src: -1, shadow: false };
    let blocked = false;
    sources.forEach((L, i) => {
      const lf = fileOf(L.sq), lr = rankOf(L.sq), lv = band(L.reach, Math.max(Math.abs(f - lf), Math.abs(r - lr)));
      if (!lv) return;
      if (o.block && !clear(at, lf, lr, f, r)) { blocked = true; return; }
      if (L.color === 'w') s.w = Math.max(s.w, lv) as Level; else s.b = Math.max(s.b, lv) as Level;
      if (lv > s.level) { s.level = lv; s.src = i; }
    });
    s.shadow = blocked && s.level === DARK;
    squares[sqAt(f, r)] = s;
  }
  return { sources, squares };
}

/** The flicker of a source at time t (seconds): a multiplier around 1, from two out-of-step waves so it never looks periodic. */
export function flicker(L: Source, t: number, amount: number) {
  const a = Math.PI * 2 * (L.rate * t + L.phase), w = Math.sin(a) * .8 + Math.sin(a * 2.37 + 1.3) * .2;
  return 1 + w * L.depth * amount;
}
