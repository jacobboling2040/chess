/* Moments: what a move that was just played gets as an effect, sized by how much it matters
   (docs/superpowers/specs/2026-12-09-moment-animations-design.md). Every move leaves a trace; a capture breaks the victim into
   the mood's debris with a ring of floor light. Pure TypeScript with no Pixi or DOM in it, like lighting.ts and air.ts:
   the store plays what this returns through the effects layer (fx.ts). */
import type { Color, Move, PieceSymbol, Square } from 'chess.js';
import { BRIGHT, DIM, FILES, type Level } from './lighting';

/** Lively (default), Gentle, or Lite (the cheap preset): Lite wins, as in air.ts */
export type Tier = 'lively' | 'gentle' | 'lite';
export const tierOf = (o: { lively: boolean; lite: boolean }): Tier => o.lite ? 'lite' : o.lively ? 'lively' : 'gentle';

export interface Moment {
  id: number; kind: 'move' | 'capture';
  /** how much it matters: 1 a plain move, then by what was taken (pawn 2, knight or bishop 3, rook 4, queen 5) */
  rank: number;
  color: Color; from: Square; to: Square;
  /** where the victim stood: the landing square, except en passant */
  at: Square;
  victim?: PieceSymbol;
}
const RANK: Record<PieceSymbol, number> = { p: 2, n: 3, b: 3, r: 4, q: 5, k: 5 };
let nextId = 0;
export function momentOf(m: Move): Moment {
  const at = m.isEnPassant() ? (m.to[0]! + m.from[1]!) as Square : m.to;
  return m.captured ? { id: ++nextId, kind: 'capture', rank: RANK[m.captured], color: m.color, from: m.from, to: m.to, at, victim: m.captured }
    : { id: ++nextId, kind: 'move', rank: 1, color: m.color, from: m.from, to: m.to, at };
}

/** The on-board squares exactly r king steps from sq. */
export function ring(sq: Square, r: number): Square[] {
  const f = FILES.indexOf(sq[0]!), k = Number(sq[1]) - 1, out: Square[] = [];
  for (let x = f - r; x <= f + r; x++) for (let y = k - r; y <= k + r; y++)
    if (x >= 0 && x < 8 && y >= 0 && y < 8 && Math.max(Math.abs(x - f), Math.abs(y - k)) === r) out.push((FILES[x]! + (y + 1)) as Square);
  return out;
}

export interface Plan {
  /** plain move: a few dust glyphs where it left, and a puff where it landed */
  dust: { sq: Square; n: number } | null; puff: { sq: Square; n: number } | null;
  /** capture: the mood's debris from where the victim stood */
  debris: { sq: Square; n: number } | null;
  /** floor cells stepped up to peak for ms, starting delay ms after landing */
  flashes: { sq: Square; peak: Level; delay: number; ms: number }[];
  gust: { sq: Square; strength: number; ms: number } | null;
  /** when its last effect ends, in ms after landing (for the budget) */
  ms: number;
}

/* starting guesses, to tune by eye: debris per victim at Lively, and the share Gentle and Lite keep */
const DEBRIS: Record<PieceSymbol, number> = { p: 3, n: 6, b: 6, r: 9, q: 14, k: 14 };
const SHARE: Record<Tier, number> = { lively: 1, gentle: .5, lite: 1 / 3 };
const RING_MS = 300, RING2_DELAY = 120, DEBRIS_MS = 1500, GUST = { strength: 1.2, ms: 1200 };

export function planFor(m: Moment, tier: Tier): Plan {
  const p: Plan = { dust: null, puff: null, debris: null, flashes: [], gust: null, ms: 0 };
  const rings = (n: number, peak: Level) => { for (let i = 1; i <= n; i++) for (const sq of ring(m.to, i)) p.flashes.push({ sq, peak, delay: (i - 1) * RING2_DELAY, ms: RING_MS }); };
  if (m.kind === 'move') {
    // the plain trace is decoration: Lively only, and its pulse never goes above dim (look-and-feel.md)
    if (tier === 'lively') { p.dust = { sq: m.from, n: 2 }; p.puff = { sq: m.to, n: 3 }; rings(1, DIM); }
  } else {
    const v = m.victim ?? 'p';
    p.debris = { sq: m.at, n: Math.ceil(DEBRIS[v] * SHARE[tier]) };
    // Lite drops the floor light first, as a phone does
    if (tier !== 'lite') rings(m.rank >= 4 ? 2 : 1, m.rank >= 3 ? BRIGHT : DIM);
    if (m.rank >= 5 && tier === 'lively') p.gust = { sq: m.at, ...GUST };
  }
  p.ms = Math.max(p.debris ? DEBRIS_MS : 0, p.gust ? p.gust.ms : 0, ...p.flashes.map(f => f.delay + f.ms));
  return p;
}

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
