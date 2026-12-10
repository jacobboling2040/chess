/* The effects layer: draws the light model (lighting.ts) and particles with PixiJS on a WebGL canvas inside the board.
   Code-split like online-db.ts: only store.ts loads it, with a dynamic import(), and only when an effect that needs it is on,
   so Minimal and reduced motion never download PixiJS. Pieces stay DOM elements above this canvas.

   Layers, bottom to top: darkness (black per square), light (the light colour per square, in hard bands),
   drifting fog, source glows (a soft additive glow
   under each piece: the bloom), glints (specular sparkles on lit squares), then particles (additive).
   Every particle is a glyph (docs/look-and-feel.md): particles.ts defines them, air.ts moves them, and this file draws them
   from one small sheet of characters, so they cost what the old soft dots did.
   The loop runs only while something moves (flicker, particles, a light easing to a new position), stops when the
   tab is hidden, and steps its own quality down when frames run long. */
// only the Pixi parts this layer uses; manageImports: false below stops Pixi pulling in the rest (events, accessibility, text...)
import 'pixi.js/particle-container';
import { Container, Particle, ParticleContainer, Rectangle, Sprite, Texture, WebGLRenderer } from 'pixi.js';
import type { Square } from 'chess.js';
import { BRIGHT, DIM, FILES, flicker, type Level, type LightMap, type Source } from './lighting';
import { flashLevel } from './moments';
import { createAir, type AirParticle } from './air';
import { ALL_GLYPHS, type KindId } from './particles';
import type { StrikeGlyph } from './strikes';

export interface FxScene {
  map: LightMap; flipped: boolean;
  /** white and black light colours, #rrggbb */
  lw: string; lb: string;
  /** the mood's accent, ground-glyph and text colours, #rrggbb: the colour tokens particle kinds can use besides lw and lb */
  palette: { acc: string; gl: string; ink: string };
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
  /** ambient particle amount 0..1 (the Drifting air slider); 0 is off */
  air: number;
  /** the mood's air (themes.ts Theme.air, a particles.ts MOODS id) */
  mood: string;
  /** glowing particles light the floor under them */
  airlight: boolean;
  /** full resolution and particle counts (off: Lite) */
  hiq: boolean;
  /** the motion level: Lively, or Gentle (half the flicker, and only the core particles) */
  lively: boolean;
  /** drifting fog thickness 0..1; 0 is off */
  haze: number;
  /** specular glints on lit squares */
  glints: boolean;
}
/** A floor cell stepped up to peak for ms, starting delay ms from now, in col (#rrggbb): rings, rays and climbs are made of these */
export interface FlashCell { sq: Square; peak: Level; col: string; delay: number; ms: number }
export interface FxLayer {
  scene(s: FxScene): void;
  opts(o: FxOpts): void;
  /* The hooks the moment effects (moments.ts, through store.ts) and the planning marks use: particles are picked by name
     from particles.ts. */
  /** a burst of n particles of one kind at a square or a point (f, r as in FxScene.emit), optionally all in one colour */
  /** vk scales the launch speed; life (seconds) replaces the kind's own, each particle living 45-100% of it */
  burst(at: Square | { f: number; r: number }, kind: KindId, n: number, col?: string, vk?: number, life?: number): void;
  /** a strike's glyphs (strikes.ts), in the attacker's light colour, under the pieces */
  strike(glyphs: StrikeGlyph[], col: string): void;
  /** the listed floor cells drop one band for ms (a bishop's snipe dims the rest of the board); end() lifts it at once */
  dim(sqs: Square[], ms: number): { end(): void };
  /** n particles circling a square (dy: squares up the screen from its centre) until end(): the check sparks */
  orbit(at: Square, kind: KindId, n: number, o: { r: number; w: number; r0?: number; w0?: number; tau?: number; col?: string; dy?: number }): { end(): void };
  /** 1 is normal; lower slows the air, dims it and stops new particles; ms eases there */
  calm(level: number, ms?: number): void;
  /** a push through the air from a square or point. dir is in board terms (0 toward the h-file, -π/2 toward rank 8), turned
      for you when the board is flipped; strength in squares per second; it fades over ms */
  gust(from: Square | { f: number; r: number }, dir: number, strength: number, ms?: number): void;
  /** step floor cells up for a moment, falling back in steps (moments.flashLevel); end() removes them at once and the cells
      ease back. Does nothing while the lighting is off or the quality step has dropped the floor light */
  flash(cells: FlashCell[]): { end(): void };
  /** how far the board leans toward the pointer, -1..1 each way: glints catch the light as it moves */
  lean(x: number, y: number): void;
  destroy(): void;
}

/* adaptive quality steps: particle share, bloom allowed, full resolution allowed, glowing particles light the floor.
   The order they drop in: half the particles (and burst debris), then the floor-light, moment flashes and gusts (and the
   bloom and resolution), then none. */
const STEPS = [{ p: 1, bloom: true, res: true, light: true }, { p: .5, bloom: true, res: true, light: true }, { p: .25, bloom: false, res: false, light: false }, { p: 0, bloom: false, res: false, light: false }];
const SLOW_MS = 1000 / 45, SAMPLE = 60;
/* flicker and the drifting air are slow: 30 frames a second is plenty, and it halves the cost on phones (and quarters it on
   120 Hz screens). A light easing after a move still draws every frame. */
const AMBIENT_MS = 1000 / 30;
/** the glyph sheet: every character in particles.ts once, in white, GLYPH_PX square each; fonts are given this long to load */
const GLYPH_PX = 64, SHEET_COLS = 8, FONT_WAIT_MS = 1500;
/** the glyphs are drawn at this share of their cell, which leaves room for the tallest ones */
const GLYPH_FILL = .8;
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

/** Draw the glyph sheet in the ground glyphs' font and cut one texture per glyph (the order of ALL_GLYPHS). Waits a moment for
    the web font, then draws with whatever the browser has, so blocked fonts never keep the particles away. */
async function buildSheet() {
  const family = getComputedStyle(document.documentElement).getPropertyValue('--fb').trim() || 'monospace';
  try { await Promise.race([document.fonts.load('500 32px "IBM Plex Mono"'), new Promise(done => setTimeout(done, FONT_WAIT_MS))]); } catch { /* draw with the fallback font */ }
  const rows = Math.ceil(ALL_GLYPHS.length / SHEET_COLS), c = document.createElement('canvas');
  c.width = SHEET_COLS * GLYPH_PX; c.height = rows * GLYPH_PX;
  const g = c.getContext('2d')!;
  g.font = `500 ${GLYPH_PX * GLYPH_FILL}px ${family}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
  ALL_GLYPHS.forEach((ch, i) => g.fillText(ch, (i % SHEET_COLS + .5) * GLYPH_PX, (Math.floor(i / SHEET_COLS) + .5) * GLYPH_PX));
  const sheet = Texture.from(c);
  return { sheet, tex: ALL_GLYPHS.map((_, i) => new Texture({ source: sheet.source, frame: new Rectangle((i % SHEET_COLS) * GLYPH_PX, Math.floor(i / SHEET_COLS) * GLYPH_PX, GLYPH_PX, GLYPH_PX) })) };
}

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

/** Start the layer in host (a box over the board's squares). null if WebGL can't start: the caller keeps the CSS lights.
    onLift gets the squares a glowing particle is lifting by a full band, whenever that set changes (the board thins their ground glyphs). */
export async function startFx(host: HTMLElement, onLost: (lost: boolean) => void, onLift?: (sqs: Square[]) => void): Promise<FxLayer | null> {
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
  // uvs: each particle shows its own glyph from the one sheet
  const parts = new ParticleContainer({ dynamicProperties: { position: true, color: true, vertex: true, uvs: true } });
  glowL.blendMode = 'add'; parts.blendMode = 'add'; glintL.blendMode = 'add';
  stage.addChild(darkL, lightL, hazeL, glowL, glintL, parts);
  const glowTex = softTexture(128, .25), starTex = starTexture();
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
    // b*: the target from the light map alone; t*: that plus a glowing particle's lift; occ: a piece stands here (no lift)
    return { d, l, dark: 0, light: 0, col: 0, tDark: 0, tLight: 0, tCol: 0, bDark: 0, bLight: 0, bCol: 0, src: -1, lvl: 0, shade: 0, occ: false, liftT: -9 };
  });

  let size = 0, o: FxOpts = { lighting: true, dark: .35, bright: 1, flicker: .4, bloom: true, air: 1, mood: 'forest', airlight: true, hiq: true, lively: true, haze: 0, glints: false };
  let sc: FxScene | null = null, lw = 0xffffff, lb = 0xffffff, acc = 0xffffff, gl = 0xffffff, ink = 0xffffff, tau = .09;
  let q = 0, frames = 0, slowSum = 0, raf = 0, last = 0, tick = 0, urgent = true, lost = false, dead = false, t0 = performance.now();
  /* source glows; a glow that's travelling with its piece eases from (fx, fy) to its square */
  let glows: { s: Sprite; L: Source; x: number; y: number; fx: number; fy: number; t: number; ms: number }[] = [];
  /* the air (air.ts) decides what exists; each of its particles gets one Pixi particle, made once the glyph sheet is ready */
  const air = createAir();
  const view = new Map<AirParticle, Particle>();
  let tex: Texture[] | null = null, sheet: Texture | null = null;

  const cell = () => size / 8;
  /** screen cell of a square, honouring the board's orientation */
  const at = (sq: Square) => {
    const f = FILES.indexOf(sq[0]!), rk = Number(sq[1]) - 1;
    return sc?.flipped ? { c: 7 - f, r: rk } : { c: f, r: 7 - rk };
  };
  const center = (sq: Square) => { const p = at(sq), s = cell(); return { x: (p.c + .5) * s, y: (p.r + .5) * s }; };
  /** a point in squares from a1's corner (FxScene.emit) to squares from the screen's top left, which is what air.ts works in */
  const ptSq = (p: { f: number; r: number }) => ({ x: sc?.flipped ? 8 - p.f : p.f, y: sc?.flipped ? p.r : 8 - p.r });
  const sqSq = (sq: Square) => { const p = at(sq); return { x: p.c + .5, y: p.r + .5 }; };
  /** a colour token from particles.ts, or #rrggbb */
  const colorOf = (c: string) => c === 'lw' ? lw : c === 'lb' ? lb : c === 'acc' ? acc : c === 'gl' ? gl : c === 'ink' ? ink : hex(c);
  const step = () => STEPS[q]!;
  const res = () => step().res && o.hiq ? dpr() : 1;
  const syncAir = () => air.opts({ mood: o.mood, lively: o.lively, lite: !o.hiq, amount: o.air, share: step().p });

  function layout() {
    const w = host.clientWidth;
    if (!w) return;
    size = w;
    r.resize(w, w, res());
    const s = cell();
    cells.forEach((c, i) => { for (const sp of [c.d, c.l]) { sp.x = (i % 8) * s; sp.y = Math.floor(i / 8) * s; sp.width = sp.height = s; } });
    for (const g of glows) { const p = center(g.L.sq); g.x = g.fx = p.x; g.y = g.fy = p.y; g.s.width = g.s.height = s * 2.2; }
    for (const g of glints) { g.s.x = (g.i % 8 + .2 + hash(g.i, 1) * .6) * s; g.s.y = (Math.floor(g.i / 8) + .2 + hash(g.i, 2) * .6) * s; g.s.width = g.s.height = s * .16; }
    buildHaze();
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
  /* darkness and light for a band: darkness falls with each band, light colour rises with it. Shade (light a piece blocks) darkens
     only mildly: the glyph ramp shows it (docs/look-and-feel.md), plus a cool tint */
  const bandDark = (lvl: number, shade: number) => o.lighting ? Math.min(.9, o.dark * ([1, .62, .3, 0][lvl]! + shade * .08)) : 0;
  const bandLight = (lvl: number, shade: number) => o.lighting ? o.bright * ([0, .05, .1, .16][lvl]! + (shade ? .05 + shade * .025 : 0)) : 0;
  /* targets per cell from the light map */
  function targets() {
    if (!sc) return;
    for (const c of cells) c.occ = false;
    for (const L of sc.map.sources) if (!L.kind) { const p = at(L.sq); cells[p.r * 8 + p.c]!.occ = true; }
    for (const [sq, L] of Object.entries(sc.map.squares) as [Square, LightMap['squares'][Square]][]) {
      const p = at(sq), c = cells[p.r * 8 + p.c]!;
      c.lvl = L.level; c.src = L.src; c.shade = L.shade;
      c.bDark = bandDark(L.level, L.shade);
      // a mark or move target shows its own colour wherever its light is at least as bright as the pieces'
      const warm = L.xc && L.x >= Math.max(L.w, L.b) ? hex(L.xc) : L.w && L.b ? mix(lw, lb, L.b / (L.w + L.b)) : L.b ? lb : lw;
      c.bLight = bandLight(L.level, L.shade);
      c.bCol = L.shade ? mix(warm, COLD, Math.min(1, .55 + L.shade * .15)) : warm;
      c.tDark = c.bDark; c.tLight = c.bLight; c.tCol = c.bCol;
    }
  }
  /* glowing particles (air.ts glows) lift the empty square under them by a band, tinted with their colour: the target moves
     toward the next band's darkness and light, and the cells' easing does the rest. Never above DIM, so never brighter than a
     piece's own light reaches. Cheap on purpose: 64 cells and a few dozen particles, no light-map recompute, no React. */
  let lifted = '';
  const ks = new Float32Array(64), cols = new Array<number>(64).fill(0);
  /* moment flashes (FxLayer.flash): start and length in ms on the loop's clock (t * 1000) */
  type Flash = { sq: Square; peak: Level; col: number; start: number; ms: number };
  let flashes: Flash[] = [];
  let dims: { sqs: Square[]; start: number; ms: number }[] = [];
  /** returns true while a flash runs, so the loop draws every frame for it (they last under half a second) */
  function lift(t: number) {
    const on = o.airlight && o.lighting && step().light;
    ks.fill(0);
    if (on) for (const g of air.glows(t)) {
      const i = g.r * 8 + g.c, c = cells[i]!;
      if (c.occ || c.lvl >= DIM) continue;
      // a step, not a smooth fade: half a band for a faint glow, a full band for a bright one
      ks[i] = Math.max(ks[i]!, g.k >= .5 ? 1 : .5); cols[i] = colorOf(g.col); c.liftT = t;
    }
    const lit: Square[] = [];
    cells.forEach((c, i) => {
      const k = ks[i]!;
      c.tDark = k ? c.bDark + (bandDark(c.lvl + 1, 0) - c.bDark) * k : c.bDark;
      c.tLight = k ? c.bLight + (bandLight(c.lvl + 1, 0) - c.bLight) * k : c.bLight;
      c.tCol = k ? mix(c.bCol, cols[i]!, k * .6) : c.bCol;
      if (k === 1) { const col = i % 8, row = i >> 3; lit.push((FILES[sc?.flipped ? 7 - col : col]! + (sc?.flipped ? row + 1 : 8 - row)) as Square); }
    });
    const key = lit.sort().join();
    if (key !== lifted) { lifted = key; onLift?.(lit); }
    // moment flashes go over everything else, pieces' squares included (a king or a victim's square flares too); cells are
    // found by square every frame, so a flash follows the board if it turns
    const ms = t * 1000;
    // a dim drops its cells one band, never below dark; a flash on the same cell wins
    dims = dims.filter(d => ms - d.start < d.ms);
    for (const d of dims) if (ms >= d.start) for (const sq of d.sqs) {
      const pos = at(sq), c = cells[pos.r * 8 + pos.c]!, band = Math.max(0, c.lvl - 1);
      c.tDark = Math.max(c.tDark, bandDark(band, c.shade)); c.tLight = Math.min(c.tLight, bandLight(band, c.shade));
    }
    flashes = flashes.filter(f => ms - f.start < f.ms);
    for (const f of flashes) {
      const p = (ms - f.start) / f.ms;
      if (p < 0) continue;
      const pos = at(f.sq), c = cells[pos.r * 8 + pos.c]!, band = flashLevel(f.peak, c.lvl as Level, p);
      if (band <= c.lvl || bandLight(band, 0) <= c.tLight) continue;
      c.tDark = bandDark(band, 0); c.tLight = bandLight(band, 0); c.tCol = mix(c.bCol, f.col, .6);
    }
    return flashes.length > 0 || dims.length > 0;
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
  /** a Pixi particle for each air particle that doesn't have one yet, and drop the ones that died; then place and fade them all */
  function drawAir(t: number) {
    for (const p of air.died) { const sp = view.get(p); if (sp) { parts.removeParticle(sp); view.delete(p); } }
    if (!tex) return;
    const s = cell();
    for (const p of air.particles) {
      let sp = view.get(p);
      if (!sp) { sp = new Particle({ texture: tex[p.ch]!, anchorX: .5, anchorY: .5, alpha: 0, tint: colorOf(p.col) }); parts.addParticle(sp); view.set(p, sp); }
      sp.x = p.x * s; sp.y = p.y * s; sp.scaleX = sp.scaleY = p.size * s / (GLYPH_PX * GLYPH_FILL); sp.alpha = air.alpha(p, t);
    }
  }
  function drawSheet() {
    void buildSheet().then(b => {
      if (dead) { b.tex.forEach(x => x.destroy()); b.sheet.destroy(true); return; }
      tex = b.tex; sheet = b.sheet;
      // the container draws every particle with its shared texture (its first particle's, unless set): the sheet, so set it now
      parts.texture = tex[0]!;
      kick();
    });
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
    let moving = lift(t);
    for (const c of cells) {
      c.dark += (c.tDark - c.dark) * k; c.light += (c.tLight - c.light) * k; c.col = mix(c.col, c.tCol, k);
      // easing after a move draws every frame; a glowing particle's lift (now or just ended) is ambient, so it keeps to 30 fps
      if ((Math.abs(c.tDark - c.dark) > .003 || Math.abs(c.tLight - c.light) > .003) && t - c.liftT > 1) moving = true;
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
      const p = ptSq(e); air.burst('mote', p.x + rnd(-.08, .08), p.y + rnd(-.08, .08), 1, e.col);
    }
    air.step(dt, t, (c, rr) => cells[rr * 8 + c]!.lvl / BRIGHT);
    drawAir(t);
    r.render(stage);
    urgent = moving;
    if (o.flicker || air.active() || sc?.emit?.length || o.haze || o.glints || moving) raf = requestAnimationFrame(frame);
    else { last = 0; tick = 0; }
  }
  function kick() { urgent = true; if (!raf && !dead && !lost) raf = requestAnimationFrame(frame); }
  function degrade() {
    q++; host.dataset.q = String(q); syncAir();
    r.resize(size, size, res());
  }

  const onVis = () => { if (!document.hidden) { last = 0; kick(); } };
  const onLoss = (e: Event) => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0; onLost(true); };
  const onBack = () => { lost = false; onLost(false); layout(); };   // Pixi uploads the glyph sheet again from its canvas
  document.addEventListener('visibilitychange', onVis);
  cv.addEventListener('webglcontextlost', onLoss); cv.addEventListener('webglcontextrestored', onBack);
  const ro = new ResizeObserver(layout); ro.observe(host);
  host.dataset.q = '0';
  layout(); drawSheet();

  return {
    scene(s) {
      const first = !sc; sc = s; lw = hex(s.lw); lb = hex(s.lb); acc = hex(s.palette.acc); gl = hex(s.palette.gl); ink = hex(s.palette.ink);
      tau = s.ms ? Math.max(.06, s.ms / 3000) : .09;   // the light follows a moving piece about as fast as it slides
      targets(); setGlows(s);
      if (first || s.snap) for (const c of cells) { c.dark = c.tDark; c.light = c.tLight; c.col = c.tCol; }
      kick();
    },
    opts(n) {
      // Gentle: half the flicker (air.ts runs only the core particles)
      const resChanged = n.hiq !== o.hiq, hazeChanged = !n.haze !== !o.haze;
      o = n.lively ? n : { ...n, flicker: n.flicker / 2 };
      syncAir();
      if (resChanged) layout(); else if (hazeChanged) buildHaze();
      targets(); kick();
    },
    burst(where, kind, n, col, vk, life) {
      const p = typeof where === 'string' ? sqSq(where) : ptSq(where);
      // the first quality step-down halves the bursts too; the last stops them
      const k = Math.round(n * step().p); if (!k) return;
      air.burst(kind, p.x, p.y, k, col, vk, life); kick();
    },
    strike(glyphs, col) {
      if (!step().p) return;
      // board directions to screen ones: r points up the board, y down the screen, and both turn round when the board is flipped
      const fl = sc?.flipped ? -1 : 1;
      for (const g of glyphs) {
        const p = ptSq(g);
        air.place('strike', g.ch, p.x, p.y + (g.sy ?? 0), { delay: g.delay, life: g.life, vx: (g.vf ?? 0) * fl, vy: -(g.vr ?? 0) * fl + (g.svy ?? 0), col, alpha: g.alpha });
      }
      kick();
    },
    dim(sqs, ms) {
      if (!o.lighting || !step().light || !sqs.length) return { end() { /* nothing started */ } };
      const d = { sqs, start: performance.now() - t0, ms };
      dims.push(d); kick();
      return { end() { dims = dims.filter(x => x !== d); kick(); } };
    },
    orbit(where, kind, n, oo) {
      if (!step().p) return { end() { /* frames are too slow for particles */ } };
      const p = sqSq(where), h = air.orbit(kind, p.x, p.y - (oo.dy ?? 0), n, oo); kick();
      return { end() { h.end(); kick(); } };
    },
    calm(level, ms) { air.calm(level, ms); kick(); },
    gust(from, dir, strength, ms) {
      if (!step().light) return;   // dropped with the floor light when frames run slow
      const p = typeof from === 'string' ? sqSq(from) : ptSq(from);
      air.gust(p.x, p.y, sc?.flipped ? dir + Math.PI : dir, strength, ms); kick();
    },
    flash(list) {
      if (!o.lighting || !step().light || !list.length) return { end() { /* nothing started */ } };
      const now = performance.now() - t0, mine = list.map(f => ({ sq: f.sq, peak: f.peak, col: hex(f.col), start: now + f.delay, ms: f.ms }));
      flashes.push(...mine); kick();
      return { end() { flashes = flashes.filter(f => !mine.includes(f)); kick(); } };
    },
    lean(x, y) { leanX = x; leanY = y; if (o.glints) kick(); },
    destroy() {
      dead = true; cancelAnimationFrame(raf); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      cv.removeEventListener('webglcontextlost', onLoss); cv.removeEventListener('webglcontextrestored', onBack);
      onLift?.([]); cv.remove(); r.destroy(); glowTex.destroy(true); starTex.destroy(true); tex?.forEach(x => x.destroy()); sheet?.destroy(true);
    },
  };
}
