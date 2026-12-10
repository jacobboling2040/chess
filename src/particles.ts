/* Every particle in the game: the glyphs they're drawn with, the kinds (how each one lives) and each mood's mix.
   Data only, like themes.ts: air.ts runs it and fx.ts draws it. Every particle is a character (docs/look-and-feel.md), so a new
   look picks kinds from here by name and never defines its own. Add a glyph to GLYPHS, a kind to KINDS, then use it in a MOODS
   entry or from a hook (fx burst). Characters stay ASCII plus ° · ≈ ˙ × so phones never substitute a font. */

export const GLYPHS: Record<string, string> = {
  flake: '*+·', ember: "^'°", firefly: '*+', soul: '°*', flame: '^*', plank: '°+·', bubble: 'oO°', wisp: '~≈-', dust: ".,'~", leaf: ",'\"",
  pollen: '·*', mote: "·'", spark: "'`+×", streak: '-/_', sand: '-_', drip: "'`", strike: '/\\|-#=*+', splash: '.:', silt: '.,', current: '≈~', heat: '~',
  petal: "°'`", moth: 'vw', star: '+*·', meteor: '\\', glint: '+×', rain: "|'\\", check: "*+'",
};
/** every distinct glyph, in the order of the glyph sheet fx.ts draws */
export const ALL_GLYPHS: readonly string[] = [...new Set(Object.values(GLYPHS).join(''))];

/** How a kind of particle is born, moves and fades. Units: squares and seconds; dir in radians (0 is right, -π/2 is up). */
export interface ParticleKind {
  /** a GLYPHS id; each particle picks one of its characters */
  glyphs: string;
  /** theme tokens ('lw' / 'lb' are the current light colours, 'acc', 'gl', 'ink') or #rrggbb */
  colors: string[];
  life: [number, number]; size: [number, number]; alpha: number;
  speed: [number, number]; dir: number; spread: number;
  /** squares per second², added each second; drag 0..1 lost per second; sideways wobble in squares */
  gravity: number; drag: number; wobble: number;
  /** dimmer in unlit squares, brighter in lit ones (a glowing kind is its own light and doesn't need it) */
  lit?: boolean;
  /** how much the mood's wind pushes it, 0..1 */
  wind?: number;
  /** present: it glows and lifts the floor under it by this much, 0..1 */
  light?: number;
  /** slow on and off (fireflies): cycles per second, and the share of the cycle it's on */
  blink?: { rate: number; duty: number };
  /** a slow, shallow waver in brightness (candle sparks): depth 0..1 */
  flicker?: number;
  /** only born while a gust blows */
  gustOnly?: boolean;
  /** born on a ring this many squares around a burst's point, moving outward. Particles draw under the pieces, so debris
      from a capture must start outside the piece standing there (about 0.83 of a square) or it is hidden */
  radial?: number;
  /** fades in over the first 10% of its life, holds, and fades out over the last 40% (settled debris), instead of rising and falling */
  hold?: boolean;
  /** when it dies, n of this kind (a KINDS id) are born where it was */
  then?: { kind: string; n: number };
}

const UP = -Math.PI / 2, DOWN = Math.PI / 2;

export const KINDS = {
  // Forest
  ember: { glyphs: 'ember', colors: ['lw', 'lw', 'lb', '#ffd9a0'], life: [4, 9], size: [.36, .44], alpha: .7, speed: [.15, .45], dir: UP, spread: .7, gravity: -.02, drag: .1, wobble: .12, wind: .3, light: .7 },
  firefly: { glyphs: 'firefly', colors: ['#d8f07a', '#f4ff9a'], life: [6, 12], size: [.36, .44], alpha: .7, speed: [.05, .2], dir: 0, spread: Math.PI, gravity: 0, drag: .3, wobble: .25, wind: .1, light: .6, blink: { rate: .35, duty: .5 } },
  leaf: { glyphs: 'leaf', colors: ['gl', '#a8b86a'], life: [6, 11], size: [.36, .44], alpha: .6, speed: [.08, .2], dir: DOWN, spread: .6, gravity: .01, drag: .2, wobble: .3, wind: .8, lit: true },
  pollen: { glyphs: 'pollen', colors: ['#e8e0a0'], life: [5, 10], size: [.36, .44], alpha: .5, speed: [.03, .1], dir: UP, spread: Math.PI, gravity: 0, drag: .3, wobble: .2, wind: .5, lit: true },
  // Crypt
  wisp: { glyphs: 'wisp', colors: ['gl', 'ink'], life: [7, 13], size: [.34, .5], alpha: .45, speed: [.04, .12], dir: 0, spread: .5, gravity: -.005, drag: .2, wobble: .18, wind: .2, lit: true },
  dust: { glyphs: 'dust', colors: ['gl', 'ink'], life: [6, 12], size: [.36, .44], alpha: .45, speed: [.01, .05], dir: UP, spread: Math.PI, gravity: 0, drag: .4, wobble: .05, wind: .1, lit: true },
  soulspark: { glyphs: 'soul', colors: ['lw'], life: [5, 9], size: [.36, .5], alpha: .7, speed: [.1, .25], dir: UP, spread: .4, gravity: -.03, drag: .15, wobble: .1, light: .6, flicker: .2 },
  drip: { glyphs: 'drip', colors: ['gl'], life: [.5, .9], size: [.36, .44], alpha: .6, speed: [.4, .8], dir: DOWN, spread: .05, gravity: 1.2, drag: 0, wobble: 0, lit: true, then: { kind: 'splash', n: 2 } },
  splash: { glyphs: 'splash', colors: ['gl'], life: [.4, .8], size: [.36, .44], alpha: .5, speed: [.15, .4], dir: UP, spread: Math.PI, gravity: .6, drag: .5, wobble: 0, lit: true },
  candle: { glyphs: 'flame', colors: ['#ffd08a'], life: [3, 6], size: [.36, .44], alpha: .7, speed: [.1, .25], dir: UP, spread: .5, gravity: -.03, drag: .2, wobble: .08, light: .5, flicker: .3 },
  // Snowfield
  snow: { glyphs: 'flake', colors: ['ink', 'gl'], life: [7, 12], size: [.32, .46], alpha: .65, speed: [.12, .3], dir: DOWN, spread: .35, gravity: .01, drag: .1, wobble: .15, wind: 1, lit: true },
  streak: { glyphs: 'streak', colors: ['ink'], life: [.8, 1.6], size: [.32, .45], alpha: .45, speed: [.8, 1.6], dir: 0, spread: .15, gravity: 0, drag: .1, wobble: 0, wind: 1, lit: true, gustOnly: true },
  // Desert ruins
  grit: { glyphs: 'dust', colors: ['gl', '#f0d8a8'], life: [5, 10], size: [.36, .44], alpha: .5, speed: [.1, .3], dir: 0, spread: .4, gravity: 0, drag: .2, wobble: .08, wind: 1, lit: true },
  sand: { glyphs: 'sand', colors: ['gl'], life: [.9, 1.8], size: [.32, .45], alpha: .5, speed: [.8, 1.8], dir: 0, spread: .15, gravity: 0, drag: .1, wobble: 0, wind: 1, lit: true, gustOnly: true },
  heat: { glyphs: 'heat', colors: ['gl'], life: [4, 8], size: [.4, .5], alpha: .35, speed: [.1, .25], dir: UP, spread: .3, gravity: -.01, drag: .1, wobble: .25, wind: .3, lit: true },
  windember: { glyphs: 'ember', colors: ['#ff9a4a', 'lw'], life: [3, 6], size: [.36, .44], alpha: .7, speed: [.3, .7], dir: 0, spread: .5, gravity: -.02, drag: .1, wobble: .1, wind: .9, light: .6 },
  // Sunken temple
  bubble: { glyphs: 'bubble', colors: ['ink', 'gl'], life: [4, 8], size: [.32, .46], alpha: .55, speed: [.15, .4], dir: UP, spread: .3, gravity: -.03, drag: .1, wobble: .2, wind: .15, lit: true },
  plankton: { glyphs: 'plank', colors: ['lw'], life: [6, 12], size: [.36, .44], alpha: .65, speed: [.03, .12], dir: 0, spread: Math.PI, gravity: 0, drag: .3, wobble: .2, wind: .15, light: .5, blink: { rate: .25, duty: .65 } },
  silt: { glyphs: 'silt', colors: ['gl'], life: [6, 12], size: [.36, .44], alpha: .4, speed: [.05, .12], dir: DOWN, spread: .4, gravity: .01, drag: .3, wobble: .1, wind: .2, lit: true },
  current: { glyphs: 'current', colors: ['gl'], life: [5, 9], size: [.4, .5], alpha: .4, speed: [.1, .25], dir: 0, spread: .3, gravity: 0, drag: .2, wobble: .2, wind: .8, lit: true },
  // Moonlit garden
  petal: { glyphs: 'petal', colors: ['gl', '#f0d8ff', '#ffc4e0'], life: [6, 11], size: [.34, .44], alpha: .6, speed: [.06, .18], dir: DOWN, spread: .7, gravity: .01, drag: .2, wobble: .3, wind: .8, lit: true },
  moth: { glyphs: 'moth', colors: ['ink', 'lw'], life: [5, 10], size: [.34, .42], alpha: .6, speed: [.08, .25], dir: 0, spread: Math.PI, gravity: 0, drag: .25, wobble: .35, wind: .2, lit: true, blink: { rate: .4, duty: .7 } },
  moonmote: { glyphs: 'mote', colors: ['lw'], life: [6, 12], size: [.36, .44], alpha: .5, speed: [.02, .08], dir: UP, spread: Math.PI, gravity: 0, drag: .3, wobble: .15, wind: .3, light: .35, blink: { rate: .2, duty: .6 } },
  // Starfall
  star: { glyphs: 'star', colors: ['lb', 'lw', 'acc'], life: [7, 14], size: [.32, .44], alpha: .65, speed: [0, .03], dir: 0, spread: Math.PI, gravity: 0, drag: .5, wobble: .02, light: .4, blink: { rate: .3, duty: .6 } },
  stardust: { glyphs: 'mote', colors: ['acc', 'ink'], life: [6, 11], size: [.34, .42], alpha: .45, speed: [.04, .12], dir: DOWN, spread: .6, gravity: .005, drag: .2, wobble: .1, wind: .3, lit: true },
  meteor: { glyphs: 'meteor', colors: ['acc', '#fff4cc'], life: [.6, 1.1], size: [.36, .46], alpha: .75, speed: [2, 3], dir: DOWN - .6, spread: .08, gravity: 0, drag: 0, wobble: 0, light: .5, gustOnly: true, then: { kind: 'spark', n: 2 } },
  // Autumn hollow
  autumnleaf: { glyphs: 'leaf', colors: ['gl', '#e0642e', '#f0b040', '#a8442a'], life: [6, 11], size: [.36, .46], alpha: .65, speed: [.08, .22], dir: DOWN, spread: .6, gravity: .015, drag: .2, wobble: .35, wind: .9, lit: true },
  seed: { glyphs: 'pollen', colors: ['#f2dcb0'], life: [5, 10], size: [.34, .42], alpha: .45, speed: [.03, .1], dir: UP, spread: Math.PI, gravity: 0, drag: .3, wobble: .2, wind: .6, lit: true },
  gustleaf: { glyphs: 'leaf', colors: ['#e0642e', '#f0b040'], life: [1, 2], size: [.36, .46], alpha: .6, speed: [.9, 1.6], dir: 0, spread: .3, gravity: .05, drag: .1, wobble: .2, wind: 1, lit: true, gustOnly: true },
  // Crystal cavern
  glint: { glyphs: 'glint', colors: ['lw', 'lb'], life: [5, 10], size: [.32, .42], alpha: .7, speed: [0, .02], dir: 0, spread: Math.PI, gravity: 0, drag: .5, wobble: 0, light: .5, blink: { rate: .25, duty: .4 } },
  crystalmote: { glyphs: 'mote', colors: ['lw', 'lb', 'gl'], life: [6, 12], size: [.34, .42], alpha: .55, speed: [.04, .12], dir: UP, spread: .5, gravity: -.01, drag: .2, wobble: .12, light: .35, flicker: .2 },
  // Rain-soaked city
  rain: { glyphs: 'rain', colors: ['ink', 'gl'], life: [.4, .8], size: [.34, .46], alpha: .5, speed: [1.4, 2], dir: DOWN - .25, spread: .05, gravity: .6, drag: 0, wobble: 0, wind: .6, lit: true, then: { kind: 'splash', n: 1 } },
  mist: { glyphs: 'wisp', colors: ['gl', 'lw', 'lb'], life: [7, 13], size: [.36, .5], alpha: .35, speed: [.04, .12], dir: 0, spread: .4, gravity: 0, drag: .2, wobble: .15, wind: .4, lit: true },
  downpour: { glyphs: 'rain', colors: ['ink'], life: [.4, .7], size: [.34, .46], alpha: .45, speed: [2, 2.8], dir: DOWN - .4, spread: .05, gravity: .6, drag: 0, wobble: 0, wind: 1, lit: true, gustOnly: true },
  // bursts (arrows, circles, move dots; piece 3's effects add theirs here)
  // bursts (arrows, circles, move dots, and the move and capture effects of moments.ts)
  spark: { glyphs: 'spark', colors: ['lw'], life: [.25, .6], size: [.36, .44], alpha: .7, speed: [.6, 1.5], dir: UP, spread: Math.PI * .9, gravity: 1.6, drag: .6, wobble: 0 },
  mote: { glyphs: 'mote', colors: ['lw'], life: [.7, 1.5], size: [.36, .44], alpha: .7, speed: [.05, .25], dir: UP, spread: 1, gravity: -.1, drag: .4, wobble: .06 },
  // a plain move (moments.ts): a little dust where the piece left, a puff where it landed
  scuff: { glyphs: 'dust', colors: ['gl'], life: [.4, .8], size: [.3, .38], alpha: .55, speed: [.1, .3], dir: UP, spread: Math.PI, gravity: .3, drag: .6, wobble: 0, lit: true },
  puff: { glyphs: 'splash', colors: ['gl', 'ink'], life: [.35, .7], size: [.3, .4], alpha: .6, speed: [.3, .6], dir: 0, spread: Math.PI, gravity: 0, drag: .8, wobble: 0, lit: true, radial: .35 },
  // a capture: the victim breaks into its mood's debris (MOODS debris), thrown out past the capturing piece. They glow with
  // nothing (no light): a burst lighting the floor would fight the capture's own ring of light
  emberDebris: { glyphs: 'ember', colors: ['lw', 'lw', 'lb', '#ffd9a0'], life: [.7, 1.5], size: [.36, .5], alpha: .7, speed: [.5, 1.3], dir: 0, spread: .35, gravity: -.4, drag: .8, wobble: .05, wind: .2, lit: true, radial: .4 },
  flakeDebris: { glyphs: 'flake', colors: ['ink', 'gl'], life: [.7, 1.5], size: [.34, .48], alpha: .7, speed: [.5, 1.3], dir: 0, spread: .35, gravity: .35, drag: .8, wobble: .1, wind: .2, lit: true, radial: .4 },
  wispDebris: { glyphs: 'wisp', colors: ['gl', 'ink'], life: [.7, 1.5], size: [.36, .5], alpha: .6, speed: [.4, 1.1], dir: 0, spread: .35, gravity: -.25, drag: .8, wobble: .12, wind: .2, lit: true, radial: .4 },
  sandDebris: { glyphs: 'dust', colors: ['gl', '#f0d8a8'], life: [.7, 1.5], size: [.36, .46], alpha: .65, speed: [.5, 1.3], dir: 0, spread: .35, gravity: .5, drag: .8, wobble: .04, wind: .2, lit: true, radial: .4 },
  bubbleDebris: { glyphs: 'bubble', colors: ['ink', 'gl'], life: [.7, 1.5], size: [.32, .48], alpha: .65, speed: [.4, 1.1], dir: 0, spread: .35, gravity: -.6, drag: .8, wobble: .15, wind: .2, lit: true, radial: .4 },
  petalDebris: { glyphs: 'petal', colors: ['gl', '#f0d8ff', '#ffc4e0'], life: [.8, 1.6], size: [.34, .46], alpha: .65, speed: [.4, 1.1], dir: 0, spread: .35, gravity: .2, drag: .8, wobble: .15, wind: .3, lit: true, radial: .4 },
  starDebris: { glyphs: 'star', colors: ['acc', 'lw', 'lb'], life: [.7, 1.5], size: [.32, .46], alpha: .7, speed: [.5, 1.3], dir: 0, spread: .35, gravity: 0, drag: .8, wobble: .03, wind: .1, lit: true, radial: .4 },
  leafDebris: { glyphs: 'leaf', colors: ['gl', '#e0642e', '#f0b040'], life: [.8, 1.6], size: [.36, .48], alpha: .7, speed: [.5, 1.3], dir: 0, spread: .35, gravity: .3, drag: .8, wobble: .15, wind: .4, lit: true, radial: .4 },
  glintDebris: { glyphs: 'glint', colors: ['lw', 'lb', 'gl'], life: [.6, 1.3], size: [.32, .46], alpha: .7, speed: [.6, 1.4], dir: 0, spread: .35, gravity: .4, drag: .8, wobble: 0, wind: .1, lit: true, radial: .4 },
  rainDebris: { glyphs: 'splash', colors: ['ink', 'gl'], life: [.5, 1.1], size: [.34, .46], alpha: .65, speed: [.5, 1.3], dir: 0, spread: .35, gravity: .7, drag: .8, wobble: 0, wind: .2, lit: true, radial: .4 },
  // a strike (strikes.ts): one glyph placed on a path that lights up in order; air.place picks the exact character
  strike: { glyphs: 'strike', colors: ['lw'], life: [.3, .3], size: [.4, .46], alpha: .95, speed: [0, 0], dir: 0, spread: 0, gravity: 0, drag: 0, wobble: 0, light: .5 },
  // a third of a capture's debris comes to rest on the floor, glows faintly, then goes its mood's way (sinks, rises, melts)
  emberSettle: { glyphs: 'ember', colors: ['lw', 'lb', '#ffd9a0'], life: [2, 3.5], size: [.32, .42], alpha: .75, speed: [.5, 1.3], dir: 0, spread: .35, gravity: 0, drag: .97, wobble: .02, lit: true, light: .3, radial: .4, hold: true, flicker: .3 },
  wispSettle: { glyphs: 'wisp', colors: ['gl', 'ink'], life: [2, 3.5], size: [.32, .44], alpha: .6, speed: [.4, 1.1], dir: 0, spread: .35, gravity: .05, drag: .97, wobble: .05, lit: true, radial: .4, hold: true },
  flakeSettle: { glyphs: 'flake', colors: ['ink', 'gl'], life: [2, 3.5], size: [.3, .42], alpha: .7, speed: [.5, 1.3], dir: 0, spread: .35, gravity: 0, drag: .97, wobble: 0, lit: true, radial: .4, hold: true },
  sandSettle: { glyphs: 'dust', colors: ['gl', '#f0d8a8'], life: [2, 3.5], size: [.3, .42], alpha: .65, speed: [.5, 1.3], dir: 0, spread: .35, gravity: 0, drag: .97, wobble: 0, lit: true, radial: .4, hold: true },
  bubbleSettle: { glyphs: 'bubble', colors: ['ink', 'gl'], life: [2, 3.5], size: [.3, .44], alpha: .65, speed: [.4, 1.1], dir: 0, spread: .35, gravity: -.08, drag: .97, wobble: .1, lit: true, radial: .4, hold: true },
  petalSettle: { glyphs: 'petal', colors: ['gl', '#f0d8ff', '#ffc4e0'], life: [2, 3.5], size: [.3, .42], alpha: .65, speed: [.4, 1.1], dir: 0, spread: .35, gravity: 0, drag: .97, wobble: .03, lit: true, radial: .4, hold: true },
  starSettle: { glyphs: 'star', colors: ['acc', 'lw'], life: [2, 3.5], size: [.3, .42], alpha: .7, speed: [.5, 1.3], dir: 0, spread: .35, gravity: 0, drag: .97, wobble: 0, lit: true, light: .3, radial: .4, hold: true, blink: { rate: .5, duty: .6 } },
  leafSettle: { glyphs: 'leaf', colors: ['gl', '#e0642e', '#f0b040'], life: [2, 3.5], size: [.32, .44], alpha: .7, speed: [.5, 1.3], dir: 0, spread: .35, gravity: 0, drag: .97, wobble: .02, lit: true, radial: .4, hold: true },
  glintSettle: { glyphs: 'glint', colors: ['lw', 'lb'], life: [2, 3.5], size: [.3, .42], alpha: .7, speed: [.6, 1.4], dir: 0, spread: .35, gravity: 0, drag: .97, wobble: 0, lit: true, light: .3, radial: .4, hold: true, flicker: .3 },
  rainSettle: { glyphs: 'splash', colors: ['ink', 'gl'], life: [1.5, 2.5], size: [.3, .42], alpha: .6, speed: [.5, 1.3], dir: 0, spread: .35, gravity: 0, drag: .97, wobble: 0, lit: true, radial: .4, hold: true },
  // the sparks that circle a king in check (air.ts orbit); the colour is always passed in: the mood's light, pushed hotter
  checkspark: { glyphs: 'check', colors: ['lw'], life: [1, 1], size: [.3, .38], alpha: .9, speed: [0, 0], dir: 0, spread: 0, gravity: 0, drag: 0, wobble: 0, light: .8, flicker: .25 },
} as const satisfies Record<string, ParticleKind>;
export type KindId = keyof typeof KINDS;

/** One mood's air. tier: 'core' kinds run at every motion level; 'extra' ones only when Lively. w: how often a kind is picked.
    wind: dir in radians, base: always blowing (0..1), gusts: how strong the gusts get (Lively only). n: particles on the board. */
export interface MoodMix {
  kinds: { kind: KindId; w: number; tier: 'core' | 'extra' }[];
  wind: { dir: number; base: number; gusts: number };
  n: { lively: number; gentle: number; lite: number };
  /** the kind a captured piece breaks into (moments.ts), and the kind the share of it that comes to rest uses */
  debris: KindId; settle: KindId;
}
const N = { lively: 40, gentle: 20, lite: 12 };

export const MOODS = {
  forest: { kinds: [{ kind: 'ember', w: 1, tier: 'core' }, { kind: 'firefly', w: .8, tier: 'core' }, { kind: 'leaf', w: .7, tier: 'extra' }, { kind: 'pollen', w: .6, tier: 'extra' }],
    wind: { dir: 0, base: .15, gusts: .3 }, n: N, debris: 'emberDebris', settle: 'emberSettle' },
  crypt: { kinds: [{ kind: 'wisp', w: 1, tier: 'core' }, { kind: 'dust', w: .8, tier: 'core' }, { kind: 'soulspark', w: .12, tier: 'extra' }, { kind: 'drip', w: .35, tier: 'extra' }, { kind: 'candle', w: .25, tier: 'extra' }],
    wind: { dir: 0, base: 0, gusts: 0 }, n: N, debris: 'wispDebris', settle: 'wispSettle' },
  snowfield: { kinds: [{ kind: 'snow', w: 1, tier: 'core' }, { kind: 'streak', w: .6, tier: 'extra' }],
    wind: { dir: .35, base: .5, gusts: .7 }, n: N, debris: 'flakeDebris', settle: 'flakeSettle' },
  desert: { kinds: [{ kind: 'grit', w: 1, tier: 'core' }, { kind: 'sand', w: .5, tier: 'extra' }, { kind: 'heat', w: .5, tier: 'extra' }, { kind: 'windember', w: .08, tier: 'extra' }],
    wind: { dir: .15, base: .6, gusts: .8 }, n: N, debris: 'sandDebris', settle: 'sandSettle' },
  sunken: { kinds: [{ kind: 'bubble', w: 1, tier: 'core' }, { kind: 'plankton', w: .8, tier: 'core' }, { kind: 'silt', w: .6, tier: 'extra' }, { kind: 'current', w: .4, tier: 'extra' }],
    wind: { dir: .4, base: .08, gusts: .1 }, n: N, debris: 'bubbleDebris', settle: 'bubbleSettle' },
  moonlit: { kinds: [{ kind: 'petal', w: 1, tier: 'core' }, { kind: 'moth', w: .5, tier: 'core' }, { kind: 'moonmote', w: .4, tier: 'extra' }],
    wind: { dir: .2, base: .12, gusts: .35 }, n: N, debris: 'petalDebris', settle: 'petalSettle' },
  starfall: { kinds: [{ kind: 'star', w: 1, tier: 'core' }, { kind: 'stardust', w: .7, tier: 'core' }, { kind: 'meteor', w: .15, tier: 'extra' }],
    wind: { dir: .6, base: .03, gusts: .4 }, n: N, debris: 'starDebris', settle: 'starSettle' },
  autumn: { kinds: [{ kind: 'autumnleaf', w: 1, tier: 'core' }, { kind: 'seed', w: .5, tier: 'extra' }, { kind: 'gustleaf', w: .6, tier: 'extra' }],
    wind: { dir: .25, base: .3, gusts: .9 }, n: N, debris: 'leafDebris', settle: 'leafSettle' },
  crystal: { kinds: [{ kind: 'glint', w: 1, tier: 'core' }, { kind: 'dust', w: .6, tier: 'core' }, { kind: 'crystalmote', w: .5, tier: 'extra' }, { kind: 'drip', w: .3, tier: 'extra' }],
    wind: { dir: 0, base: 0, gusts: 0 }, n: N, debris: 'glintDebris', settle: 'glintSettle' },
  rain: { kinds: [{ kind: 'rain', w: 1, tier: 'core' }, { kind: 'mist', w: .3, tier: 'extra' }, { kind: 'downpour', w: .8, tier: 'extra' }],
    wind: { dir: .3, base: .25, gusts: .5 }, n: N, debris: 'rainDebris', settle: 'rainSettle' },
} as const satisfies Record<string, MoodMix>;
export type MoodId = keyof typeof MOODS;
