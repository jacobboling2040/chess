/* Jolts: the DOM side of the moment effects (docs/superpowers/specs/2026-12-09-moment-alive-design.md). The board takes the
   blow (it tips in 3D toward the hit and recoils along the attack), nearby pieces flinch, and the taken piece shatters into chips
   of itself instead of fading. Web Animations on the board and piece elements, added on top of what's already there, so they
   never fight the board's lean toward the pointer or an animation style. store.ts plays these; nothing here reads the store, so
   the caller passes the board in. Numbers come from the concept lab the owner approved. */
import type { Square } from 'chess.js';
import { FILES } from './lighting';

export interface JoltEnv {
  /** #board, and the .tilt wrapper that leans it */
  board: HTMLElement | null; tilt: HTMLElement | null;
  flipped: boolean;
  /** a piece is being dragged: the board stays put and nothing flinches */
  dragging: boolean;
  sqEl(sq: Square): HTMLElement | null;
}
type Pt = { x: number; y: number };

/** the centre of a square in board pixels (from the board's top left) */
function centre(env: JoltEnv, sq: Square): Pt {
  const s = (env.board?.clientWidth ?? 480) / 8, f = FILES.indexOf(sq[0]!) + .5, r = Number(sq[1]) - .5;
  return env.flipped ? { x: (8 - f) * s, y: r * s } : { x: f * s, y: (8 - r) * s };
}
const unit = (a: Pt, b: Pt): Pt => { const d = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / d, y: (b.y - a.y) / d }; };
/** the direction of a move on screen, as a unit vector */
export const screenDir = (env: JoltEnv, from: Square, to: Square) => unit(centre(env, from), centre(env, to));

/* a spring: out to the peak, back past rest, a smaller wobble, settled */
const SPRING = [0, 1, -.38, .16, -.05, 0], SPRING_AT = [0, .14, .4, .64, .84, 1];
let tipping: Animation[] = [];

/** The board takes a blow at a square: it tips (deg) pressing down where the hit lands, and recoils (px) along dir. A new hit
    replaces one still running, so fast play never stacks into a big lean. */
export function boardHit(env: JoltEnv, at: Square, dir: Pt, tip: { deg: number; px: number }, size: number) {
  if (env.dragging || !env.board) return;
  for (const a of tipping) a.cancel();
  tipping = [];
  const s = env.board.clientWidth / 8, c = centre(env, at);
  // where the hit lands, -1..1 from the board's centre, nudged along the attack so a hit in the middle still tips
  let nx = (c.x - 4 * s) / (4 * s) + dir.x * .4, ny = (c.y - 4 * s) / (4 * s) + dir.y * .4;
  const len = Math.hypot(nx, ny); if (len > 1) { nx /= len; ny /= len; }
  if (tip.deg && env.tilt) tipping.push(env.tilt.animate(SPRING.map((k, i) => ({ offset: SPRING_AT[i], transform: `rotateX(${-ny * tip.deg * k}deg) rotateY(${nx * tip.deg * k}deg)` })),
    { duration: 520 + size * 60, easing: 'ease-in-out', composite: 'add' }));
  if (tip.px) tipping.push(env.board.animate(SPRING.map((k, i) => ({ offset: SPRING_AT[i], transform: `translate(${dir.x * tip.px * k}px,${dir.y * tip.px * k}px)` })),
    { duration: 380 + size * 30, easing: 'ease-out', composite: 'add' }));
}

/** Pieces within 2 squares of a hit are pushed px straight away from it (half as far 2 squares out) and spring all the way back. */
export function flinch(env: JoltEnv, at: Square, skip: Square[], px: number) {
  if (env.dragging) return;
  const C = centre(env, at), f0 = FILES.indexOf(at[0]!), r0 = Number(at[1]);
  for (let f = f0 - 2; f <= f0 + 2; f++) for (let r = r0 - 2; r <= r0 + 2; r++) {
    if (f < 0 || f > 7 || r < 1 || r > 8) continue;
    const sq = (FILES[f]! + r) as Square, d = Math.max(Math.abs(f - f0), Math.abs(r - r0));
    if (!d || skip.includes(sq)) continue;
    const pc = env.sqEl(sq)?.querySelector<HTMLElement>('.pc:not(.ghost)');
    // a piece still moving under its animation style is left alone (its CSS breathing doesn't count)
    if (!pc || pc.getAnimations().some(a => !(a instanceof CSSAnimation) && a.playState === 'running')) continue;
    const u = unit(C, centre(env, sq)), m = px * (d === 1 ? 1 : .5);
    pc.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${u.x * m}px,${u.y * m}px)`, offset: .18 },
      { transform: `translate(${-u.x * m * .25}px,${-u.y * m * .25}px)`, offset: .6 }, { transform: 'translate(0,0)' }],
      { duration: 280, easing: 'ease-out', composite: 'add' });
  }
}

export interface Held {
  /** break the taken piece into chips that fly out along dir */
  shatter(dir: Pt): void;
  /** take it away with no chips (a newer move cut this one) */
  drop(): void;
}
/** Keep a copy of the taken piece (made by the caller with packs.pieceEl, class ghost) standing in its square until the attacker
    lands, then shatter it: 7 wedge chips fly out along their wedges, pushed on by the attack, tumble, drop and fade. */
export function holdVictim(env: JoltEnv, at: Square, piece: HTMLElement): Held {
  const host = env.sqEl(at);
  host?.appendChild(piece);
  let done = false;
  return {
    shatter(dir) {
      if (done) return; done = true;
      piece.remove();
      if (!host) return;
      const s = (env.board?.clientWidth ?? 480) / 8, n = 7;
      for (let i = 0; i < n; i++) {
        const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2, am = (a0 + a1) / 2, el = piece.cloneNode(true) as HTMLElement;
        const pt = (a: number) => `${50 + Math.cos(a) * 80}% ${50 + Math.sin(a) * 80}%`;
        el.style.clipPath = `polygon(50% 50%, ${pt(a0)}, ${pt(am)}, ${pt(a1)})`;
        host.appendChild(el);
        const d = (.55 + Math.random() * .5) * s, dx = Math.cos(am) * d + dir.x * s * .35, dy = Math.sin(am) * d + dir.y * s * .35 + s * .25;
        const rot = (Math.random() - .5) * 90;
        const anim = el.animate([{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: `translate(${dx * .6}px,${dy * .45}px) rotate(${rot * .6}deg)`, opacity: .9, offset: .35 },
          { transform: `translate(${dx}px,${dy}px) rotate(${rot}deg) scale(.7)`, opacity: 0 }], { duration: 520 + Math.random() * 160, easing: 'cubic-bezier(.15,.7,.4,1)', fill: 'forwards' });
        anim.onfinish = anim.oncancel = () => el.remove();
      }
    },
    drop() { if (!done) { done = true; piece.remove(); } },
  };
}
