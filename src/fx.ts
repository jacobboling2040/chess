/* The effects layer: draws the light model (lighting.ts) and particles with PixiJS on a WebGL canvas inside the board.
   Code-split like online-db.ts: only store.ts loads it, with a dynamic import(), and only when an effect that needs it is on,
   so Minimal and reduced motion never download PixiJS. Pieces stay DOM elements above this canvas.

   Layers, bottom to top: darkness (black per square), light (the light colour per square, in hard bands),
   drifting fog, source glows (a soft additive glow
   under each piece: the bloom), glints (specular sparkles on lit squares), then particles (additive).
   The loop runs only while something moves (flicker, particles, a light easing to a new position), stops when the
   tab is hidden, and steps its own quality down when frames run long. */
// only the Pixi parts this layer uses; manageImports: false below stops Pixi pulling in the rest (events, accessibility, text...)
import 'pixi.js/particle-container';
import { Container, Particle, ParticleContainer, Sprite, Texture, WebGLRenderer } from 'pixi.js';
import type { Square } from 'chess.js';
import { BRIGHT, FILES, flicker, type LightMap, type Source } from './lighting';

export interface FxScene {
  map: LightMap; flipped: boolean;
  /** white and black light colours, #rrggbb */
  lw: string; lb: string;
  /** pieces that just moved (the mover and a castling rook): their glows travel along instead of jumping */
  moves?: { from: Square; to: Square }[]; ms?: number;
  /** jump straight to this scene (the board turned round) */
  snap?: boolean;
  /** points that shed sparks: along arrows and around circles. f and r in squares from a1's corner (a1's centre is .5, .5) */
  emit?: { f: number; r: number; col: string }[];
}
export interface FxOpts {
  lighting: boolean;
  /** how dark unlit squares get, 0..1 (never fully black: squares stay readable) */
  dark: number;
  /** light brightness 0..1 (the Piece lights brightness slider) */
  bright: number;
  /** flicker amount 0..1; 0 is off */
  flicker: number;
  bloom: boolean;
  /** ambient ember amount 0..1; 0 is off */
  embers: number;
  /** full particle budget and resolution (off: Lite) */
  hiq: boolean;
  /** the motion level: Lively, or Gentle (half the flicker and embers) */
  lively: boolean;
  /** drifting fog thickness 0..1; 0 is off */
  haze: number;
  /** specular glints on lit squares */
  glints: boolean;
}
/** A kind of particle: how it's born, moves and fades. Effects 2 (mood particles) and 3 (move and capture effects) add their own. */
export interface ParticleKind {
  /** colours to pick from, #rrggbb ('lw' / 'lb' mean the current light colours) */
  colors: string[];
  /** life in seconds [min, max], size in fractions of a square [min, max], peak alpha */
  life: [number, number]; size: [number, number]; alpha: number;
  /** start speed in squares per second [min, max], direction in radians (0 is right, -π/2 is up) with a spread */
  speed: [number, number]; dir: number; spread: number;
  /** squares per second², added each second; drag 0..1 lost per second; sideways wobble in squares */
  gravity: number; drag: number; wobble: number;
  /** dimmer in unlit squares, brighter in lit ones */
  lit?: boolean;
}
export interface FxLayer {
  scene(s: FxScene): void;
  opts(o: FxOpts): void;
  /** a burst of particles at a square or a point (f, r as in FxScene.emit), optionally all in one colour */
  burst(at: Square | { f: number; r: number }, kind: ParticleKind | 'spark' | 'mote', n: number, col?: string): void;
  /** how far the board leans toward the pointer, -1..1 each way: glints catch the light as it moves */
  lean(x: number, y: number): void;
  destroy(): void;
}

/** The built-in ambient proof: a few embers drifting up from the ground. Mood-specific sets come later. */
export const EMBERS: ParticleKind = {
  colors: ['lw', 'lw', 'lb', '#ffd9a0'], life: [4, 9], size: [.05, .12], alpha: .8,
  speed: [.15, .45], dir: -Math.PI / 2, spread: .7, gravity: -.02, drag: .1, wobble: .12, lit: true,
};

/** A spark: a quick, hot flick that falls back down (hovering a move target, drawing a mark). */
export const SPARK: ParticleKind = {
  colors: ['lw'], life: [.25, .6], size: [.03, .07], alpha: 1,
  speed: [.6, 1.5], dir: -Math.PI / 2, spread: Math.PI * .9, gravity: 1.6, drag: .6, wobble: 0,
};
/** A mote: a slow speck that lifts off an arrow or circle and fades. */
export const MOTE: ParticleKind = {
  colors: ['lw'], life: [.7, 1.5], size: [.025, .055], alpha: .9,
  speed: [.05, .25], dir: -Math.PI / 2, spread: 1, gravity: -.1, drag: .4, wobble: .06,
};

/* Particle budgets: the most live particles at once. Measured in headless Chromium with software WebGL (SwiftShader) on an
   860 px board at DPR 2: 60 fps up to 500 soft additive particles, 57 at 1,000, 52 at 2,000. A real GPU does better, so
   these leave headroom; adaptive quality halves them if frames still run long. Ambient embers use a small part of it. */
export const BUDGET = { full: 800, lite: 250 } as const;
const AMBIENT = { full: 90, lite: 30 } as const;

/* adaptive quality steps: particle share, bloom allowed, full resolution allowed */
const STEPS = [{ p: 1, bloom: true, res: true }, { p: .5, bloom: true, res: true }, { p: .25, bloom: false, res: false }, { p: 0, bloom: false, res: false }];
const SLOW_MS = 1000 / 45, SAMPLE = 60;
/* flicker and drifting embers are slow: 30 frames a second is plenty, and it halves the cost on phones (and quarters it on
   120 Hz screens). A light easing after a move still draws every frame. */
const AMBIENT_MS = 1000 / 30;
/** the tint of squares in shade: a cold blue, so the side away from a light reads as shade, not just as dark */
const COLD = 0x6f8fd0;
/** fog: a cool grey, and the thickest it gets at full strength */
const MIST = 0x8d99ab, HAZE_A = .26;
/** fog cells per square side (Lite: half) */
const GRID_N = { full: 3, lite: 2 } as const;
/** a number in 0..1 that is the same for the same square every time, for placing glints */
const hash = (i: number, k: number) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
/** round down to steps: the stepped look of the light bands, applied to fog and glints */
const stepTo = (v: number, n: number) => Math.floor(Math.max(0, Math.min(1, v)) * n) / n;

const hex = (c: string) => parseInt(c.slice(1), 16) || 0;
const mix = (a: number, b: number, t: number) => {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s;
  return ch(16) | ch(8) | ch(0);
};
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** A soft round dot: white with a hot centre, fading out. Tinted per sprite. */
function softTexture(px: number, core: number) {
  const c = document.createElement('canvas'); c.width = c.height = px;
  const g = c.getContext('2d')!, h = px / 2, gr = g.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(core, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, px, px);
  return Texture.from(c);
}
/** A glint: a small pixel star (a plus with a bright centre), drawn hard-edged. */
function starTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 7;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(255,255,255,.45)'; g.fillRect(3, 0, 1, 7); g.fillRect(0, 3, 7, 1);
  g.fillStyle = '#fff'; g.fillRect(3, 2, 1, 3); g.fillRect(2, 3, 3, 1);
  const t = Texture.from(c); t.source.scaleMode = 'nearest';
  return t;
}

/** Start the layer in host (a box over the board's squares). null if WebGL can't start: the caller keeps the CSS lights. */
export async function startFx(host: HTMLElement, onLost: (lost: boolean) => void): Promise<FxLayer | null> {
  const dpr = () => Math.min(window.devicePixelRatio || 1, 1.5);   // blocky light and soft glows gain little past 1.5x, and phones pay for every pixel
  const r = new WebGLRenderer();
  try {
    await r.init({ width: host.clientWidth || 1, height: host.clientHeight || 1, resolution: dpr(), autoDensity: false, backgroundAlpha: 0, antialias: false, powerPreference: 'low-power',
      manageImports: false });
  } catch (e) { console.warn('Effects layer: WebGL failed, keeping the CSS lights.', e); return null; }
  const cv = r.canvas;
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  host.appendChild(cv);

  const stage = new Container(), darkL = new Container(), lightL = new Container(), glowL = new Container();
  const hazeL = new Container(), glintL = new Container();
  const parts = new ParticleContainer({ dynamicProperties: { position: true, color: true, vertex: true } });
  glowL.blendMode = 'add'; parts.blendMode = 'add'; glintL.blendMode = 'add';
  stage.addChild(darkL, lightL, hazeL, glowL, glintL, parts);
  const glowTex = softTexture(128, .25), dotTex = softTexture(32, .3), starTex = starTexture();
  /* fog: a grid of small flat cells (GRID_N per square side), thicker over dark squares. Flat cells, not soft puffs: puffs
     overlap, and every overlapping pixel costs fill rate, which phones lack */
  type GridCell = { s: Sprite; u: number; v: number };
  let haze: GridCell[] = [], hazeN = 0;
  /* glints: one per square, at a fixed spot, facing a fixed way (nx, ny); it catches the light when the board leans that way */
  const glints = Array.from({ length: 64 }, (_, i) => {
    const sp = new Sprite(starTex); sp.anchor.set(.5); glintL.addChild(sp);
    const a = hash(i, 3) * Math.PI * 2;
    return { s: sp, i, nx: Math.cos(a), ny: Math.sin(a), ph: hash(i, 4) * 6.28, rate: .25 + hash(i, 5) * .35 };
  });
  let leanX = 0, leanY = 0;
  // one darkness and one light quad per screen cell (row-major from the top left); their target values come from the light map
  const cells = Array.from({ length: 64 }, () => {
    const d = new Sprite(Texture.WHITE), l = new Sprite(Texture.WHITE);
    d.tint = 0; darkL.addChild(d); lightL.addChild(l);
    return { d, l, dark: 0, light: 0, col: 0, tDark: 0, tLight: 0, tCol: 0, src: -1, lvl: 0 };
  });

  let size = 0, o: FxOpts = { lighting: true, dark: .35, bright: 1, flicker: .4, bloom: true, embers: 1, hiq: true, lively: true, haze: 0, glints: false };
  let sc: FxScene | null = null, lw = 0xffffff, lb = 0xffffff, tau = .09;
  let q = 0, frames = 0, slowSum = 0, raf = 0, last = 0, tick = 0, urgent = true, lost = false, dead = false, t0 = performance.now();
  /* source glows; a glow that's travelling with its piece eases from (fx, fy) to its square */
  let glows: { s: Sprite; L: Source; x: number; y: number; fx: number; fy: number; t: number; ms: number }[] = [];
  type P = { p: Particle; k: ParticleKind; vx: number; vy: number; age: number; life: number; a: number; w: number; ambient: boolean };
  let live: P[] = [];

  const cell = () => size / 8;
  /** screen cell of a square, honouring the board's orientation */
  const at = (sq: Square) => {
    const f = FILES.indexOf(sq[0]!), rk = Number(sq[1]) - 1;
    return sc?.flipped ? { c: 7 - f, r: rk } : { c: f, r: 7 - rk };
  };
  const center = (sq: Square) => { const p = at(sq), s = cell(); return { x: (p.c + .5) * s, y: (p.r + .5) * s }; };
  /** a point in squares from a1's corner (FxScene.emit) to canvas pixels */
  const point = (p: { f: number; r: number }) => { const s = cell(); return { x: (sc?.flipped ? 8 - p.f : p.f) * s, y: (sc?.flipped ? p.r : 8 - p.r) * s }; };
  const colorOf = (c: string) => c === 'lw' ? lw : c === 'lb' ? lb : hex(c);
  const step = () => STEPS[q]!;
  const res = () => step().res && o.hiq ? dpr() : 1;
  const cap = () => Math.round((o.hiq ? BUDGET.full : BUDGET.lite) * step().p);
  const ambientWant = () => Math.min(cap(), Math.round((o.hiq ? AMBIENT.full : AMBIENT.lite) * o.embers * step().p));

  function layout() {
    const w = host.clientWidth;
    if (!w) return;
    const old = size; size = w;
    r.resize(w, w, res());
    const s = cell();
    cells.forEach((c, i) => { for (const sp of [c.d, c.l]) { sp.x = (i % 8) * s; sp.y = Math.floor(i / 8) * s; sp.width = sp.height = s; } });
    for (const g of glows) { const p = center(g.L.sq); g.x = g.fx = p.x; g.y = g.fy = p.y; g.s.width = g.s.height = s * 2.2; }
    for (const g of glints) { g.s.x = (g.i % 8 + .2 + hash(g.i, 1) * .6) * s; g.s.y = (Math.floor(g.i / 8) + .2 + hash(g.i, 2) * .6) * s; g.s.width = g.s.height = s * .16; }
    buildHaze();
    if (old) for (const pt of live) { pt.p.x *= w / old; pt.p.y *= w / old; }
    kick();
  }

  /* ---------- fog ---------- */
  /** a grid of n × n cells per square in a layer; u, v: a cell's centre in squares from the top left */
  function grid(old: GridCell[], n: number, layer: Container, tint: number) {
    for (const g of old) g.s.destroy();
    const out: GridCell[] = [];
    for (let y = 0; y < 8 * n; y++) for (let x = 0; x < 8 * n; x++) {
      const sp = new Sprite(Texture.WHITE); sp.tint = tint; layer.addChild(sp);
      out.push({ s: sp, u: (x + .5) / n, v: (y + .5) / n });
    }
    return out;
  }
  const place = (g: GridCell[], n: number) => { for (const r of g) { r.s.x = (r.u - .5 / n) * cell(); r.s.y = (r.v - .5 / n) * cell(); r.s.width = r.s.height = cell() / n + .5; } };
  function buildHaze() {
    const h = o.haze ? (o.hiq ? GRID_N.full : GRID_N.lite) : 0;
    if (h !== hazeN) { haze = grid(haze, h, hazeL, MIST); hazeN = h; }
    place(haze, h);
  }
  /* targets per cell from the light map: darkness falls with each band, light colour rises with it */
  function targets() {
    if (!sc) return;
    for (const [sq, L] of Object.entries(sc.map.squares) as [Square, LightMap['squares'][Square]][]) {
      const p = at(sq), c = cells[p.r * 8 + p.c]!;
      c.lvl = L.level; c.src = L.src;
      // shade (light a piece blocks) darkens only mildly: the glyph ramp shows it (docs/look-and-feel.md), plus a cool tint
      c.tDark = o.lighting ? Math.min(.9, o.dark * ([1, .62, .3, 0][L.level]! + L.shade * .08)) : 0;
      // a mark or move target shows its own colour wherever its light is at least as bright as the pieces'
      const warm = L.xc && L.x >= Math.max(L.w, L.b) ? hex(L.xc) : L.w && L.b ? mix(lw, lb, L.b / (L.w + L.b)) : L.b ? lb : lw;
      c.tLight = o.lighting ? o.bright * ([0, .05, .1, .16][L.level]! + (L.shade ? .05 + L.shade * .025 : 0)) : 0;
      c.tCol = L.shade ? mix(warm, COLD, Math.min(1, .55 + L.shade * .15)) : warm;
    }
  }

  function setGlows(s: FxScene) {
    const key = (L: Source) => L.sq + (L.kind ?? '');
    const prev = new Map(glows.map(g => [key(g.L), { x: g.s.x, y: g.s.y }]));
    for (const g of glows) g.s.destroy();
    // move targets light the floor but get no glow of their own: a glow on every reachable square would wash the board out
    glows = s.map.sources.filter(L => L.kind !== 'target').map(L => {
      const sp = new Sprite(glowTex); sp.anchor.set(.5); sp.tint = L.col ? hex(L.col) : L.color === 'w' ? lw : lb; glowL.addChild(sp);
      sp.width = sp.height = cell() * 2.2;
      const to = center(L.sq), mv = s.snap ? undefined : s.moves?.find(m => m.to === L.sq);
      // a moving piece's glow starts at its old square; a piece that stayed keeps its glow where it is
      const from = mv && !L.kind ? center(mv.from) : s.snap ? to : prev.get(key(L)) ?? to;
      sp.x = from.x; sp.y = from.y;
      return { s: sp, L, x: to.x, y: to.y, fx: from.x, fy: from.y, t: performance.now(), ms: mv ? s.ms ?? 250 : 0 };
    });
  }

  /* ---------- particles ---------- */
  function spawn(k: ParticleKind, x: number, y: number, ambient: boolean, col?: string) {
    if (live.length >= cap()) return;
    const s = cell(), sz = rnd(k.size[0], k.size[1]) * s, dir = k.dir + rnd(-k.spread, k.spread), v = rnd(k.speed[0], k.speed[1]) * s;
    const p = new Particle({ texture: dotTex, x, y, anchorX: .5, anchorY: .5, scaleX: sz / 32, scaleY: sz / 32, alpha: 0, tint: colorOf(col ?? k.colors[Math.floor(Math.random() * k.colors.length)]!) });
    parts.addParticle(p);
    live.push({ p, k, vx: Math.cos(dir) * v, vy: Math.sin(dir) * v, age: 0, life: rnd(k.life[0], k.life[1]), a: k.alpha, w: Math.random() * 6.28, ambient });
  }
  /** light level (0..1) under a point, so lit embers brighten as they drift through a lit patch */
  function litAt(x: number, y: number) {
    const s = cell(), c = Math.floor(x / s), rr = Math.floor(y / s);
    return c < 0 || c > 7 || rr < 0 || rr > 7 ? 0 : cells[rr * 8 + c]!.lvl / BRIGHT;
  }
  function stepParticles(dt: number, t: number) {
    const s = cell(), want = o.embers > 0 ? ambientWant() : 0;
    let amb = 0;
    for (const pt of live) if (pt.ambient) amb++;
    // top the embers up a few at a time, born anywhere on the board, so they never arrive in a wave
    for (let i = 0; i < 2 && amb < want; i++, amb++) spawn(EMBERS, Math.random() * size, Math.random() * size, true);
    const keep: P[] = [];
    for (const pt of live) {
      const k = pt.k; pt.age += dt;
      if (pt.age >= pt.life || (pt.ambient && amb-- > want)) { parts.removeParticle(pt.p); continue; }
      pt.vy += k.gravity * s * dt; const d = Math.pow(1 - k.drag, dt); pt.vx *= d; pt.vy *= d;
      pt.p.x += (pt.vx + Math.sin(t * 1.7 + pt.w) * k.wobble * s) * dt; pt.p.y += pt.vy * dt;
      if (pt.p.y < -s) pt.p.y += size + 2 * s;
      const life = Math.sin(Math.PI * pt.age / pt.life);   // fade in and out
      pt.p.alpha = pt.a * life * (k.lit ? .35 + .65 * litAt(pt.p.x, pt.p.y) : 1);
      keep.push(pt);
    }
    live = keep;
  }

  /* ---------- the loop ---------- */
  function frame(now: number) {
    raf = 0;
    if (dead || lost || document.hidden || !size) { tick = 0; return; }
    // watch the browser's frame times (skipped frames included) while animating; ignore single long hitches (GC, a tab switch)
    const gap = tick ? now - tick : 0; tick = now;
    if (gap > 0 && gap < 100) { slowSum += gap; if (++frames >= SAMPLE) { if (slowSum / frames > SLOW_MS && q < STEPS.length - 1) degrade(); frames = 0; slowSum = 0; } }
    if (!urgent && last && now - last < AMBIENT_MS - 2) { raf = requestAnimationFrame(frame); return; }
    const dt = Math.min((now - (last || now)) / 1000, .1), t = (now - t0) / 1000; last = now;
    const k = 1 - Math.exp(-dt / tau);
    let moving = false;
    for (const c of cells) {
      c.dark += (c.tDark - c.dark) * k; c.light += (c.tLight - c.light) * k; c.col = mix(c.col, c.tCol, k);
      if (Math.abs(c.tDark - c.dark) > .003 || Math.abs(c.tLight - c.light) > .003) moving = true;
      // a lit cell shimmers with the flicker of the light that lights it
      const f = o.flicker && c.src >= 0 && sc ? flicker(sc.map.sources[c.src]!, t, o.flicker) : 1;
      // the darkness gives way only half as much as the light rises, so the floor doesn't pulse
      c.d.alpha = c.lvl ? c.dark * (1 + (1 - f) * .5) : c.dark; c.l.alpha = c.light * f; c.l.tint = c.col;
    }
    const bloom = o.bloom && step().bloom && o.lighting;
    glowL.visible = bloom;
    for (const g of glows) {
      const e = g.ms ? Math.min(1, (now - g.t) / g.ms) : 1, ease = 1 - Math.pow(1 - e, 3);
      g.s.x = g.fx + (g.x - g.fx) * ease; g.s.y = g.fy + (g.y - g.fy) * ease;
      if (e < 1) moving = true;
      g.s.alpha = .26 * o.bright * (o.flicker ? flicker(g.L, t, o.flicker) : 1) * (g.L.type === 'p' ? .7 : 1);
    }
    // fog: slow drifting banks, thicker over dark squares, in steps like the light
    hazeL.visible = haze.length > 0;
    for (const h of haze) {
      const lvl = cells[Math.floor(h.v) * 8 + Math.floor(h.u)]!.lvl;
      const n = .5 + .35 * Math.sin(h.u * .8 + t * .13) * Math.sin(h.v * .95 - t * .1 + 1.7) + .15 * Math.sin((h.u + h.v) * 1.7 + t * .21);
      h.s.alpha = HAZE_A * o.haze * (.3 + .7 * (3 - Math.min(3, lvl)) / 3) * stepTo(n, 4);
    }
    // glints: lit squares sparkle where the board's lean turns a glint toward the light; still, they twinkle now and then
    glintL.visible = o.glints && o.lighting;
    if (glintL.visible) for (const g of glints) {
      const lvl = cells[g.i]!.lvl;
      if (!lvl) { g.s.alpha = 0; continue; }
      const face = Math.max(0, g.nx * leanX + g.ny * leanY), tw = Math.pow(Math.max(0, Math.sin(t * g.rate + g.ph)), 16);
      g.s.alpha = stepTo(face * face * 1.4 + tw, 3) * (.35 + .65 * lvl / BRIGHT) * .9;
      g.s.tint = mix(0xffffff, cells[g.i]!.col, .35);
    }
    // arrows and circles shed motes: about one and a half a second per point when Lively, half that when Gentle
    if (sc?.emit && o.lighting) for (const e of sc.emit) if (Math.random() < dt * (o.lively ? 1.5 : .6)) {
      const p = point(e); spawn(MOTE, p.x + rnd(-.08, .08) * cell(), p.y + rnd(-.08, .08) * cell(), false, e.col);
    }
    stepParticles(dt, t);
    r.render(stage);
    urgent = moving;
    if (o.flicker || live.length || (o.embers && ambientWant()) || sc?.emit?.length || o.haze || o.glints || moving) raf = requestAnimationFrame(frame);
    else { last = 0; tick = 0; }
  }
  function kick() { urgent = true; if (!raf && !dead && !lost) raf = requestAnimationFrame(frame); }
  function degrade() {
    q++; host.dataset.q = String(q);
    while (live.length > cap()) parts.removeParticle(live.pop()!.p);
    r.resize(size, size, res());
  }

  const onVis = () => { if (!document.hidden) { last = 0; kick(); } };
  const onLoss = (e: Event) => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0; onLost(true); };
  const onBack = () => { lost = false; onLost(false); layout(); };
  document.addEventListener('visibilitychange', onVis);
  cv.addEventListener('webglcontextlost', onLoss); cv.addEventListener('webglcontextrestored', onBack);
  const ro = new ResizeObserver(layout); ro.observe(host);
  host.dataset.q = '0';
  layout();

  return {
    scene(s) {
      const first = !sc; sc = s; lw = hex(s.lw); lb = hex(s.lb);
      tau = s.ms ? Math.max(.06, s.ms / 3000) : .09;   // the light follows a moving piece about as fast as it slides
      targets(); setGlows(s);
      if (first || s.snap) for (const c of cells) { c.dark = c.tDark; c.light = c.tLight; c.col = c.tCol; }
      kick();
    },
    opts(n) {
      // Gentle: half the flicker and half the embers of Lively
      const resChanged = n.hiq !== o.hiq, hazeChanged = !n.haze !== !o.haze;
      o = n.lively ? n : { ...n, flicker: n.flicker / 2, embers: n.embers / 2 };
      if (resChanged) layout(); else if (hazeChanged) buildHaze();
      while (live.length > cap()) parts.removeParticle(live.pop()!.p);
      targets(); kick();
    },
    burst(where, kind, n, col) {
      const p = typeof where === 'string' ? center(where) : point(where);
      const k = kind === 'spark' ? SPARK : kind === 'mote' ? MOTE : kind;
      for (let i = 0; i < n; i++) spawn(k, p.x, p.y, false, col);
      kick();
    },
    lean(x, y) { leanX = x; leanY = y; if (o.glints) kick(); },
    destroy() {
      dead = true; cancelAnimationFrame(raf); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      cv.removeEventListener('webglcontextlost', onLoss); cv.removeEventListener('webglcontextrestored', onBack);
      cv.remove(); r.destroy(); glowTex.destroy(true); dotTex.destroy(true); starTex.destroy(true);
    },
  };
}
