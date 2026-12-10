/* Moments: what a move that was just played gets as an effect, sized by how much it matters
   (docs/superpowers/specs/2026-12-09-moment-animations-design.md). Every move leaves a trace; a capture breaks the victim into
   the mood's debris with a ring of floor light. Pure TypeScript with no Pixi or DOM in it, like lighting.ts and air.ts:
   the store plays what this returns through the effects layer (fx.ts). */
import type { Color, Move, PieceSymbol, Square } from 'chess.js';
import { BRIGHT, DIM, FILES, type Level } from './lighting';

/** Lively (default), Gentle, or Lite (the cheap preset): Lite wins, as in air.ts */
export type Tier = 'lively' | 'gentle' | 'lite';
export const tierOf = (o: { lively: boolean; lite: boolean }): Tier => o.lite ? 'lite' : o.lively ? 'lively' : 'gentle';

/** Each attacker's strike, drawn in glyphs on the target (strikes.ts). A bishop capturing from 3+ squares away snipes. */
export type Strike = 'stab' | 'stomp' | 'cut' | 'snipe' | 'ram' | 'slash' | 'crush';
const STRIKE: Record<PieceSymbol, Strike> = { p: 'stab', n: 'stomp', b: 'cut', r: 'ram', q: 'slash', k: 'crush' };
export interface Moment {
  id: number; kind: 'move' | 'capture';
  /** how much it matters: 1 a plain move, else the bigger of the attacker and the piece taken (pawn 2, knight or bishop 3,
      rook 4, queen or king 5); a snipe is at least 4 */
  size: number;
  /** the budget's unit: the same as size */
  rank: number;
  color: Color; from: Square; to: Square; attacker: PieceSymbol;
  /** where the victim stood: the landing square, except en passant */
  at: Square;
  victim?: PieceSymbol;
  strike?: Strike;
}
const RANK: Record<PieceSymbol, number> = { p: 2, n: 3, b: 3, r: 4, q: 5, k: 5 };
const FI = (sq: Square) => FILES.indexOf(sq[0]!);
const dist = (a: Square, b: Square) => Math.max(Math.abs(FI(a) - FI(b)), Math.abs(Number(a[1]) - Number(b[1])));
let nextId = 0;
export function momentOf(m: Move): Moment {
  const at = m.isEnPassant() ? (m.to[0]! + m.from[1]!) as Square : m.to, base = { id: ++nextId, color: m.color, from: m.from, to: m.to, attacker: m.piece, at };
  if (!m.captured) return { ...base, kind: 'move', size: 1, rank: 1 };
  const snipe = m.piece === 'b' && dist(m.from, m.to) >= 3, size = Math.max(RANK[m.piece], RANK[m.captured], snipe ? 4 : 0);
  return { ...base, kind: 'capture', size, rank: size, victim: m.captured, strike: snipe ? 'snipe' : STRIKE[m.piece] };
}
/** The squares a bishop's snipe runs along, from its start to its target. */
export function snipeLine(from: Square, to: Square): Square[] {
  const df = Math.sign(FI(to) - FI(from)), dr = Math.sign(Number(to[1]) - Number(from[1])), out: Square[] = [];
  for (let i = 0; i <= dist(from, to); i++) out.push((FILES[FI(from) + df * i]! + (Number(from[1]) + dr * i)) as Square);
  return out;
}

/** The on-board squares exactly r king steps from sq. */
export function ring(sq: Square, r: number): Square[] {
  const f = FILES.indexOf(sq[0]!), k = Number(sq[1]) - 1, out: Square[] = [];
  for (let x = f - r; x <= f + r; x++) for (let y = k - r; y <= k + r; y++)
    if (x >= 0 && x < 8 && y >= 0 && y < 8 && Math.max(Math.abs(x - f), Math.abs(y - k)) === r) out.push((FILES[x]! + (y + 1)) as Square);
  return out;
}

export interface Plan {
  /** 'start': the effect is timed from when the move starts (a snipe's tracer runs ahead of the bishop); 'land': from when it lands */
  anchor: 'start' | 'land';
  /** ms after the anchor when the capture beats (debris, settle, flinch, tip, gust) play: after the strike has hit */
  beat: number;
  strike: { kind: Strike; from: Square; to: Square } | null;
  /** plain move: dust where it left, a puff where it landed, motes along the path */
  dust: { sq: Square; n: number } | null; puff: { sq: Square; n: number } | null; trail: { n: number } | null;
  /** capture: the mood's debris thrown from where the victim stood (vk scales its launch speed), and the share that settles */
  debris: { sq: Square; n: number; vk: number } | null;
  settle: { sq: Square; n: number; linger: number } | null;
  /** floor cells stepped up to peak for ms, starting delay ms after the anchor */
  flashes: { sq: Square; peak: Level; delay: number; ms: number }[];
  /** a snipe: the rest of the board drops a band for ms */
  dim: { sqs: Square[]; ms: number } | null;
  /** the board tips toward the hit (degrees) and recoils along the attack (px); nearby pieces flinch (px at distance 1) */
  tip: { deg: number; px: number } | null;
  flinch: { px: number } | null;
  gust: { sq: Square; strength: number; ms: number } | null;
  /** when its last effect ends, in ms after the anchor (for the budget) */
  ms: number;
}

/* the ladder by size (docs/superpowers/specs/2026-12-09-moment-alive-design.md, tuned in the concept lab) */
const LADDER: Record<number, { n: number; vk: number; linger: number; rings: number; deg: number; px: number }> = {
  2: { n: 12, vk: 1.1, linger: 2, rings: 2, deg: 2.5, px: 4 },
  3: { n: 16, vk: 1.9, linger: 2.5, rings: 2, deg: 3.5, px: 6 },
  4: { n: 22, vk: 2.8, linger: 3, rings: 3, deg: 5, px: 9 },
  5: { n: 28, vk: 3.7, linger: 3.5, rings: 4, deg: 6.5, px: 12 },
};
const SHARE: Record<Tier, number> = { lively: 1, gentle: .5, lite: 1 / 3 };
/** how long each strike takes to hit, in ms after landing; a snipe's tracer takes SNIPE_MS from the move's start */
export const STRIKE_HIT: Record<Strike, number> = { stab: 130, stomp: 0, cut: 80, snipe: 0, ram: 60, slash: 150, crush: 220 };
export const SNIPE_MS = 170;
const LITE_STRIKES: Strike[] = ['stab', 'stomp', 'slash', 'snipe'];
const FLINCH_PX = 3.5, DEBRIS_MS = 1500, GUST = { strength: 1.2, ms: 1200 }, PLAIN_RING_MS = 300, DIM_MS = 420;
const SURGE_PEAK = (r: number) => (r <= 1 ? BRIGHT : r === 2 ? DIM : 1) as Level;

export function planFor(m: Moment, tier: Tier): Plan {
  const p: Plan = { anchor: 'land', beat: 0, strike: null, dust: null, puff: null, trail: null, debris: null, settle: null, flashes: [], dim: null, tip: null, flinch: null, gust: null, ms: 0 };
  if (m.kind === 'move') {
    // the plain trace is decoration: Lively only, and its pulse never goes above dim (look-and-feel.md)
    if (tier === 'lively') {
      p.dust = { sq: m.from, n: 2 }; p.puff = { sq: m.to, n: 6 }; p.trail = { n: 6 }; p.tip = { deg: 1, px: 0 };
      for (const sq of ring(m.to, 1)) p.flashes.push({ sq, peak: DIM, delay: 0, ms: PLAIN_RING_MS });
    }
  } else {
    const L = LADDER[m.size]!, kind = m.strike ?? 'stab', snipe = kind === 'snipe';
    if (tier !== 'lite' || LITE_STRIKES.includes(kind)) p.strike = { kind, from: m.from, to: m.at };
    if (snipe) { p.anchor = 'start'; p.beat = SNIPE_MS; } else p.beat = p.strike ? STRIKE_HIT[kind] : 0;
    const n = Math.ceil(L.n * SHARE[tier]);
    p.debris = { sq: m.at, n, vk: L.vk };
    // Lite drops the floor light, the settling debris and the board's tip first, as a phone does
    if (tier !== 'lite') {
      p.settle = { sq: m.at, n: Math.round(n / 3), linger: L.linger };
      p.tip = tier === 'lively' ? { deg: L.deg, px: L.px } : { deg: L.deg / 2, px: 0 };
      const rings = tier === 'lively' ? L.rings : Math.min(2, L.rings);
      p.flashes.push({ sq: m.at, peak: BRIGHT, delay: p.beat, ms: 750 });
      for (let r = 1; r <= rings; r++) for (const sq of ring(m.at, r)) p.flashes.push({ sq, peak: SURGE_PEAK(r), delay: p.beat + r * 120, ms: 900 - r * 80 });
      if (snipe) {
        const line = snipeLine(m.from, m.to);
        line.forEach((sq, i) => p.flashes.push({ sq, peak: DIM, delay: i * SNIPE_MS / line.length, ms: 500 }));
        p.dim = { sqs: allSquares().filter(sq => !line.includes(sq)), ms: DIM_MS };
      }
    }
    p.flinch = { px: tier === 'gentle' ? FLINCH_PX / 2 : FLINCH_PX };
    if (m.size >= 5 && tier === 'lively') p.gust = { sq: m.at, ...GUST };
  }
  p.ms = Math.max(p.debris ? p.beat + DEBRIS_MS : 0, p.settle ? p.beat + p.settle.linger * 1000 : 0, p.gust ? p.beat + p.gust.ms : 0,
    p.dim ? p.dim.ms : 0, ...p.flashes.map(f => f.delay + f.ms));
  return p;
}
const allSquares = () => [...FILES].flatMap(f => [1, 2, 3, 4, 5, 6, 7, 8].map(r => (f + r) as Square));

/** The band a flash shows at progress p (0..1): its peak, then one band lower, then the square's own band, in steps
    rather than a smooth fade (look-and-feel.md: stepped, not smooth). Never below the square's own band. */
export function flashLevel(peak: Level, base: Level, p: number): Level {
  return Math.max(base, p < .35 ? peak : p < .7 ? peak - 1 : base) as Level;
}

/* Fast play: newest wins, the small stuff is shed. Limits are in rank units (starting guesses). */
const LIMIT: Record<Tier, number> = { lively: 10, gentle: 6, lite: 4 };
/** cut: the moments still running, whose light the caller ends (the newest move wins); drop: moments shed to make room,
    which the caller ends completely; ok false: the new moment itself was shed. */
export interface Admit { ok: boolean; cut: Moment[]; drop: Moment[] }
export function createBudget() {
  let live: { m: Moment; until: number }[] = [];
  return {
    /** now and until are ms on the caller's clock */
    admit(m: Moment, tier: Tier, now: number, until: number): Admit {
      live = live.filter(x => x.until > now);
      // shed what ranks no higher than the new one, lowest first (the older of equals: the new one is newest), until it
      // fits; if that isn't enough, the new one is the smallest thing in the way and is shed instead, dropping nothing
      let sum = live.reduce((s, x) => s + x.m.rank, 0) + m.rank;
      const drop: Moment[] = [];
      for (const x of live.filter(x => x.m.rank <= m.rank).sort((a, b) => a.m.rank - b.m.rank)) {
        if (sum <= LIMIT[tier]) break;
        drop.push(x.m); sum -= x.m.rank;
      }
      // a moment alone always fits
      if (sum > LIMIT[tier] && drop.length < live.length) return { ok: false, cut: [], drop: [] };
      live = live.filter(x => !drop.includes(x.m));
      const cut = live.map(x => x.m);
      live.push({ m, until });
      return { ok: true, cut, drop };
    },
  };
}
