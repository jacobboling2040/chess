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
  /** the brightest light from each side falling on this piece from other pieces (its own doesn't count): the piece takes on
      that colour, so a piece standing in the other side's light visibly picks it up */
  litW: Level; litB: Level;
  /** not a piece: a planning mark (arrow or circle) or a square the selected piece can move to. It has its own colour,
      ignores blockers, and doesn't tint pieces. Pieces have neither. */
  kind?: 'mark' | 'target'; col?: string;
  /** an extra light's level on its own square (pieces are always bright there) */
  lv?: Level;
}
/** An extra light: a square on an arrow's path or under a circle, or a move target. lv on its own square, one band less per step. */
export interface Extra { sq: Square; col: string; lv: Level; reach: number; kind: 'mark' | 'target' }
export interface SquareLight {
  /** the brightest band reaching this square */
  level: Level;
  /** each side's brightest band here, so the renderer can mix the two light colours */
  w: Level; b: Level;
  /** index into sources of the light that gives this square its level (-1 if none); its flicker drives the square */
  src: number;
  /** how many bands blocking took away: the level the square would have with no pieces in the way, minus the level it has.
      A square still lit by a weaker light is in partial shadow, so shadows show all over a crowded board, not only in the dark. */
  shade: number;
  /** within reach of a light but every such light is blocked by a piece in between */
  shadow: boolean;
  /** the brightest extra light here (marks and move targets) and its colour, mixed in when it's as bright as the pieces' */
  x: Level; xc: string | null;
}
export interface LightMap { sources: Source[]; squares: Record<Square, SquareLight> }

export interface LightOpts {
  /** reach in king steps for an ordinary piece (1..4); pawns carry one step less, a selected piece one more */
  reach: number;
  /** pieces stop light (off: light passes through, no shadows) */
  block: boolean;
  /** the selected piece burns a little brighter */
  sel?: Square | null;
  /** planning marks and move targets that give off light too */
  extra?: Extra[];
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

/** Light level a source gives at king distance d: bright only on its own square, then one band down per step until it runs
    out, so reach 3 gives bright, dim, dim, faint, dark. Keeping bright to the piece's own square leaves room for the bands
    (and the ground glyph ramp) to show on a crowded board. */
const band = (reach: number, d: number): Level => (d === 0 ? BRIGHT : Math.max(0, Math.min(DIM, reach + 1 - d))) as Level;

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
    sources.push({ sq, color: p.color, type: p.type, reach, rate: (big ? .3 : p.type === 'p' ? .55 : .4) + h * .25, depth: big ? .2 : .12, phase: hash(h + sq), litW: DARK, litB: DARK });
  }
  for (const x of o.extra ?? []) {
    const h = hash(x.sq + x.kind + x.col);
    sources.push({ sq: x.sq, color: 'w', type: 'p', reach: x.reach, rate: .5 + h * .4, depth: .15, phase: h, litW: DARK, litB: DARK, kind: x.kind, col: x.col, lv: x.lv });
  }
  const squares = {} as Record<Square, SquareLight>;
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) {
    const s: SquareLight = { level: DARK, w: DARK, b: DARK, src: -1, shade: 0, shadow: false, x: DARK, xc: null };
    const here = at(sqAt(f, r)), me = here ? sources.find(L => L.sq === sqAt(f, r)) : undefined;
    let open: number = DARK;   // the level this square would have if nothing blocked the light
    sources.forEach((L, i) => {
      const lf = fileOf(L.sq), lr = rankOf(L.sq), d = Math.max(Math.abs(f - lf), Math.abs(r - lr));
      if (L.kind) {
        // an extra light: no blocking, no shade, no tint on pieces; one band less per step out to its reach
        const lv = (d > L.reach ? DARK : Math.max(DARK, (L.lv ?? DIM) - d)) as Level;
        if (lv > s.x) { s.x = lv; s.xc = L.col ?? null; }
        if (lv > s.level) { s.level = lv; s.src = i; }
        return;
      }
      const lv = band(L.reach, d);
      if (!lv) return;
      open = Math.max(open, lv);
      if (o.block && !clear(at, lf, lr, f, r)) return;
      if (L.color === 'w') s.w = Math.max(s.w, lv) as Level; else s.b = Math.max(s.b, lv) as Level;
      if (lv > s.level) { s.level = lv; s.src = i; }
      if (me && L !== me) { if (L.color === 'w') me.litW = Math.max(me.litW, lv) as Level; else me.litB = Math.max(me.litB, lv) as Level; }
    });
    // a piece's own square is always bright from its own light, so shade only counts on empty squares
    s.shade = here ? 0 : Math.max(0, open - s.level); s.shadow = s.shade > 0 && s.level === DARK;
    squares[sqAt(f, r)] = s;
  }
  return { sources, squares };
}

/** The flicker of a source at time t (seconds): a multiplier around 1, from two out-of-step waves so it never looks periodic. */
export function flicker(L: Source, t: number, amount: number) {
  const a = Math.PI * 2 * (L.rate * t + L.phase), w = Math.sin(a) * .8 + Math.sin(a * 2.37 + 1.3) * .2;
  return 1 + w * L.depth * amount;
}
