/* Strikes: the shape each attacking piece draws on its target, as placed glyphs (docs/superpowers/specs/2026-12-09-moment-alive-design.md).
   A pawn stabs, a knight stomps, a bishop cuts (or snipes from 3+ squares away), a rook rams, the queen slashes (the sword) and the
   king crushes. Pure TypeScript like moments.ts: fx.ts draws what this returns with the particle glyphs, under the pieces.

   Positions are board coordinates (f, r from a1's corner; a1's centre is .5, .5) with r pointing up, so a shape holds on a
   flipped board: line glyphs read the same turned round, and fx.ts turns positions and velocities. Shapes, counts and timings
   come from the concept lab the owner approved. */
import type { Square } from 'chess.js';
import { FILES } from './lighting';
import type { Strike } from './moments';

export interface StrikeGlyph {
  ch: string;
  /** board coordinates of the glyph at birth */
  f: number; r: number;
  /** ms after the strike starts when it appears, and how long it lives */
  delay: number; life: number;
  /** velocity in squares per second, board directions */
  vf?: number; vr?: number;
  /** screen-relative fall: born sy squares lower on screen (negative is above) and moving svy squares per second down the screen */
  sy?: number; svy?: number;
  /** peak alpha, 0..1 (default 1) */
  alpha?: number;
}

/** The line glyph that best matches a direction on the board (r up). It reads the same for a direction and its opposite. */
export function lineCh(df: number, dr: number): '-' | '/' | '|' | '\\' {
  const t = ((Math.atan2(dr, df) % Math.PI) + Math.PI) % Math.PI;
  return t < Math.PI / 8 || t > 7 * Math.PI / 8 ? '-' : t < 3 * Math.PI / 8 ? '/' : t < 5 * Math.PI / 8 ? '|' : '\\';
}

const centre = (sq: Square) => ({ f: FILES.indexOf(sq[0]!) + .5, r: Number(sq[1]) - .5 });

export function strikeGlyphs(kind: Strike, from: Square, to: Square): StrikeGlyph[] {
  const T = centre(to), F = centre(from), len = Math.hypot(T.f - F.f, T.r - F.r) || 1, u = { f: (T.f - F.f) / len, r: (T.r - F.r) / len };
  const out: StrikeGlyph[] = [], line = lineCh(u.f, u.r), at = (k: number) => ({ f: T.f + u.f * k, r: T.r + u.r * k });
  const ringOut = (n: number, ch: (i: number) => string, r0: number, r1: number, delay: number, life: number) => {
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, v = (r1 - r0) / (life / 1000);
      out.push({ ch: ch(i), f: T.f + Math.cos(a) * r0, r: T.r + Math.sin(a) * r0, vf: Math.cos(a) * v, vr: Math.sin(a) * v, delay, life });
    }
  };
  switch (kind) {
    case 'stab':   // a quick thrust along the move, then a pop
      for (let i = 0; i < 7; i++) out.push({ ch: line, ...at(-1 + i * .26), delay: i * 18, life: 260 });
      for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; out.push({ ch: i % 2 ? '+' : '*', f: T.f + Math.cos(a) * .6, r: T.r + Math.sin(a) * .6, delay: 130, life: 300 }); }
      break;
    case 'stomp':   // two rings burst out from the landing square, like a shockwave
      ringOut(12, i => i % 2 ? '+' : '*', .45, 1.15, 0, 380);
      ringOut(16, () => '·', .5, 1.7, 90, 380);
      break;
    case 'cut':   // a thin slash along the move's line
      for (let i = 0; i < 8; i++) out.push({ ch: line, ...at(-.8 + i * .23), delay: i * 14, life: 240 });
      break;
    case 'snipe': {   // a tracer runs the whole diagonal ahead of the bishop and bursts on the target
      const n = Math.round(len * 4);
      for (let i = 0; i <= n; i++) { const k = i / n; out.push({ ch: i === n ? '*' : line, f: F.f + (T.f - F.f) * k, r: F.r + (T.r - F.r) * k, delay: k * 170, life: 380 }); }
      break;
    }
    case 'ram': {   // a wall of dust shoved forward from the target, along the move
      const w = { f: -u.r, r: u.f }, v = 1 / .42;
      for (let row = 0; row < 2; row++) for (let i = -2; i <= 2; i++) {
        const k = .5 - row * .22;
        out.push({ ch: row ? '=' : '#', f: T.f + u.f * k + w.f * i * .28, r: T.r + u.r * k + w.r * i * .28, vf: u.f * v, vr: u.r * v, delay: row * 40, life: 420, alpha: row ? .7 : 1 });
      }
      break;
    }
    case 'slash': {   // a wide sword arc swept across the target
      const ang = Math.atan2(u.r, u.f);
      for (const [rad, n, d0, alpha] of [[.85, 13, 0, 1], [.62, 9, 30, .6]] as const) for (let i = 0; i < n; i++) {
        const a = ang - Math.PI * .65 + i / (n - 1) * Math.PI * 1.3;
        out.push({ ch: lineCh(Math.cos(a + Math.PI / 2), Math.sin(a + Math.PI / 2)), f: T.f + Math.cos(a) * rad, r: T.r + Math.sin(a) * rad, delay: d0 + i * 16, life: 320, alpha });
      }
      break;
    }
    case 'crush':   // glyphs drop onto the square from above the screen, then burst
      for (let c = -1; c <= 1; c++) for (let i = 0; i < 4; i++) out.push({ ch: '|', f: T.f + c * .3, r: T.r, sy: -1.8, svy: 6.7, delay: i * 25 + Math.abs(c) * 30, life: 230 });
      ringOut(9, () => '*', 0, .9, 220, 320);
      break;
  }
  return out;
}
