import type { Square } from 'chess.js';
import type { MoodId } from './particles';

/* Mood presets. Each preset is a place: ground tones (lt/dk), the scatter of ground glyphs (gx), piece colours (pw/pb),
   the light each side gives off (lw/lb), and the panel palette (bg/pn/ln/ink/mu/acc). */
export interface Theme {
  n: string; gx: string;
  /** the mood's air (particles.ts MOODS) */
  air: MoodId;
  lt: string; dk: string; gl: string; pw: string; pb: string; lw: string; lb: string;
  bg: string; pn: string; ln: string; ink: string; mu: string; acc: string; f1: string; f2: string;
}

export const THEMES: readonly Theme[] = [
  { n: 'Forest', air: 'forest', gx: ".,'\"`", lt: '#2f3a25', dk: '#222b1b', gl: '#7f9c55', pw: '#f4e7c6', pb: '#ee6a3c', lw: '#ffb24a', lb: '#ff5424',
    bg: '#0a0d08', pn: '#11160e', ln: '#27301f', ink: '#e9e1c9', mu: '#8f927a', acc: '#e3a447', f1: '#1b2214', f2: '#0b0e09' },
  { n: 'Crypt', air: 'crypt', gx: ".:·'", lt: '#363a41', dk: '#25282e', gl: '#808a9a', pw: '#e9eff1', pb: '#b994ff', lw: '#b6ff98', lb: '#9466ff',
    bg: '#09090c', pn: '#111318', ln: '#262a32', ink: '#dadee4', mu: '#868e9a', acc: '#93d66c', f1: '#1a1c22', f2: '#0a0b0e' },
  { n: 'Snowfield', air: 'snowfield', gx: "*.'·", lt: '#3d4c63', dk: '#2b374a', gl: '#c9d9f0', pw: '#fff8ea', pb: '#79b6ff', lw: '#d4e9ff', lb: '#5894ff',
    bg: '#0a0f17', pn: '#111925', ln: '#25334a', ink: '#e5edf8', mu: '#8a9bb5', acc: '#8fcaff', f1: '#1a2333', f2: '#0a0e15' },
  { n: 'Desert ruins', air: 'desert', gx: '.~,_', lt: '#594027', dk: '#44301c', gl: '#e0ae6c', pw: '#fff1d2', pb: '#ff7c3e', lw: '#ffc06c', lb: '#ff5a1e',
    bg: '#110b06', pn: '#1a120b', ln: '#3b2b1a', ink: '#f4e3c5', mu: '#a88e6b', acc: '#ff8c3e', f1: '#2b1d10', f2: '#120c06' },
  { n: 'Sunken temple', air: 'sunken', gx: "~≈.'", lt: '#183a3c', dk: '#0f2a2c', gl: '#52b8ae', pw: '#ebfffb', pb: '#ffd46a', lw: '#5ffff0', lb: '#ffb830',
    bg: '#050d0f', pn: '#0b1618', ln: '#1b3235', ink: '#d6f2ee', mu: '#7aa4a1', acc: '#3fe2d2', f1: '#0f2224', f2: '#040b0c' },
];

/** Theme key → CSS custom property name (without the leading --). */
export const THEME_VARS = {
  lt: 'lt', dk: 'dk', gl: 'gl', pw: 'pw', pb: 'pb', lw: 'lw', lb: 'lb', bg: 'bg', pn: 'panel', ln: 'line',
  ink: 'ink', mu: 'mute', acc: 'acc', f1: 'f1', f2: 'f2',
} as const satisfies Partial<Record<keyof Theme, string>>;

const FILES = 'abcdefgh';

/* The glyph density ramp: how ground glyphs show darkness (see docs/look-and-feel.md). Tier 0 is a lit square, just the mood's
   own sparse marks; each darker tier adds more marks in heavier characters, and tier 4 is a square in a piece's shadow. */
export const RAMP = [{ n: 0, ch: '' }, { n: 1, ch: ",:" }, { n: 3, ch: ":;" }, { n: 5, ch: ";*" }, { n: 7, ch: '#%@' }] as const;
export const TIERS = RAMP.length;

/** A fixed scatter of ground glyphs per square, one string per ramp tier, seeded by square name so it never shimmers between
    renders. Each tier keeps the marks of the lighter ones in place and fills more cells, so darkening reads as the ground
    filling in, not as the pattern jumping. */
export function buildGround(t: Theme): Partial<Record<Square, string[]>> {
  const gx: Partial<Record<Square, string[]>> = {};
  for (let c = 0; c < 8; c++) for (let r = 1; r <= 8; r++) {
    const s = (FILES[c]! + r) as Square;
    let h = 2166136261;
    for (const ch of s + t.n) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
    const cells: string[] = Array(12).fill(' '), n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) cells[Math.floor(rnd() * 12)] = t.gx[Math.floor(rnd() * t.gx.length)]!;
    // the empty cells in a fixed random order, and a fixed pick per cell, so tier k is tier k-1 plus a few more marks
    const free = cells.flatMap((x, i) => x === ' ' ? [i] : []).map(i => ({ i, k: rnd(), pick: rnd() })).sort((a, b) => a.k - b.k);
    gx[s] = RAMP.map(tier => {
      const out = cells.slice();
      free.slice(0, tier.n).forEach(f => { if (tier.ch) out[f.i] = tier.ch[Math.floor(f.pick * tier.ch.length)]!; });
      return [0, 4, 8].map(i => out.slice(i, i + 4).join('')).join('\n');
    });
  }
  return gx;
}
