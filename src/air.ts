/* The air: which particles exist, where they drift and which squares the glowing ones light.
   Pure TypeScript with no rendering in it, like lighting.ts: fx.ts draws what this returns. The registry it runs is particles.ts.

   Positions are in squares from the top left of the screen (0..8), so nothing here knows the board's size or whether it is
   flipped; fx.ts converts the hooks' squares on the way in. Particles are born anywhere and fade in and out, so they never
   arrive in a wave. Gentle and Lite run only each mood's core kinds, with the wind at its base; Lively adds the extras and gusts. */
import { ALL_GLYPHS, GLYPHS, KINDS, MOODS, type KindId, type MoodId, type ParticleKind } from './particles';

export interface AirParticle {
  kind: KindId;
  /** index into ALL_GLYPHS */
  ch: number;
  /** squares from the screen's top left */
  x: number; y: number;
  /** squares per second */
  vx: number; vy: number;
  age: number; life: number;
  /** glyph height in squares, and peak alpha */
  size: number; a: number;
  /** a theme token or #rrggbb */
  col: string;
  /** wobble phase, and blink / flicker phase (0..1) */
  w: number; ph: number;
  /** present: it circles a point instead of drifting (the check sparks). a: angle now; r, w: the radius (squares) and speed
      (rad/s) it settles to; r0, w0: where it starts (the flare when check lands), easing over tau seconds */
  orb?: { cx: number; cy: number; a: number; r: number; w: number; r0: number; w0: number; tau: number };
}
export interface AirOpts {
  mood: string;
  /** Lively (extras and gusts), else Gentle */
  lively: boolean;
  /** the effects are in their cheap mode (hiq off): fewer particles, no wind */
  lite: boolean;
  /** the Amount slider, 0..1; 0 is off */
  amount: number;
  /** adaptive quality, 0..1 */
  share: number;
}
export interface Air {
  particles: AirParticle[];
  /** this step's births and deaths, so the renderer can add and remove sprites; cleared at the start of each step */
  born: AirParticle[]; died: AirParticle[];
  opts(o: AirOpts): void;
  /** lit(c, r): the light level 0..1 on a screen cell, for the kinds that catch light */
  step(dt: number, t: number, lit: (c: number, r: number) => number): void;
  /** the alpha to draw a particle with, as of the last step's light */
  alpha(p: AirParticle, t: number): number;
  /** the screen cells lit by glowing particles, with the colour token and strength (0.3..1) of the strongest one in each */
  glows(t: number): { c: number; r: number; col: string; k: number }[];
  /** vk scales the kind's launch speed (a bigger capture throws its debris farther); life, in seconds, replaces the kind's own:
      each particle lives 45-100% of it (settled debris lingers longer after a bigger capture) */
  burst(kind: KindId, x: number, y: number, n: number, col?: string, vk?: number, life?: number): void;
  /** one particle of a kind showing exactly ch, at a point, that appears after delay ms, lives life ms and moves at vx, vy
      squares per second (a strike's glyphs, strikes.ts) */
  place(kind: KindId, ch: string, x: number, y: number, o: { delay: number; life: number; vx?: number; vy?: number; col?: string; alpha?: number }): void;
  /** n particles circling a point, evenly spaced, until end() fades them out (the check sparks, store.ts syncCheck) */
  orbit(kind: KindId, cx: number, cy: number, n: number, o: { r: number; w: number; r0?: number; w0?: number; tau?: number; col?: string }): { end(): void; move(cx: number, cy: number): void };
  /** 1 is normal; lower slows, dims and stops new particles; ms eases there */
  calm(level: number, ms?: number): void;
  /** a push through the air from a point, dir in radians (0 is right), strength in squares per second, fading over ms */
  gust(x: number, y: number, dir: number, strength: number, ms?: number): void;
  /** anything alive or about to be born, so the loop keeps running */
  active(): boolean;
}

const MAX = 300, MAX_LITE = 120, MIN_GLOW = .3;
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createAir(rand: () => number = Math.random, max = MAX): Air {
  const rnd = (a: number, b: number) => a + rand() * (b - a);
  let o: AirOpts = { mood: 'forest', lively: true, lite: false, amount: 0, share: 1 };
  let mood: MoodId = 'forest';
  const particles: AirParticle[] = [], born: AirParticle[] = [], died: AirParticle[] = [];
  const own = new WeakSet<AirParticle>();   // bursts and children: they don't count toward the ambient target
  let lit: (c: number, r: number) => number = () => 1;
  let calm = 1, calmTo = 1, calmRate = 0;
  let impulses: { x: number; y: number; dir: number; s: number; age: number; life: number }[] = [];
  // the mood's own gusts: a countdown to the next one, and the one blowing now
  let gustIn = rnd(4, 10), gustAge = 0, gustLife = 0;

  const cap = () => o.lite ? Math.min(max, MAX_LITE) : max;
  const mix = () => MOODS[mood];
  const gustNow = () => gustLife ? Math.sin(Math.PI * gustAge / gustLife) * (mix().wind.gusts) : 0;

  function spawn(id: KindId, x: number, y: number, ambient: boolean, col?: string, vk = 1, life?: number) {
    if (particles.length >= cap()) return;
    const k: ParticleKind = KINDS[id], chars = GLYPHS[k.glyphs] ?? '·';
    // a radial kind is born on a ring around the point and heads outward (capture debris clears the piece standing there)
    const ring = k.radial ? rnd(0, Math.PI * 2) : 0;
    if (k.radial) { x += Math.cos(ring) * k.radial; y += Math.sin(ring) * k.radial; }
    const ch = ALL_GLYPHS.indexOf(chars[Math.floor(rand() * chars.length)]!), dir = (k.radial ? ring : k.dir) + rnd(-k.spread, k.spread), v = rnd(k.speed[0], k.speed[1]) * vk;
    const p: AirParticle = { kind: id, ch: Math.max(0, ch), x, y, vx: Math.cos(dir) * v, vy: Math.sin(dir) * v, age: 0, life: life ? life * rnd(.45, 1) : rnd(k.life[0], k.life[1]),
      size: rnd(k.size[0], k.size[1]), a: k.alpha, col: col ?? k.colors[Math.floor(rand() * k.colors.length)]!, w: rnd(0, 6.28), ph: rand() };
    if (!ambient) own.add(p);
    particles.push(p); born.push(p);
    return p;
  }

  /** the kind to bring in next: core kinds always, extras only when Lively, gust-only kinds only while a gust blows */
  function pick(gust: number): KindId | null {
    let sum = 0;
    const opts = mix().kinds.flatMap(m => {
      const k: ParticleKind = KINDS[m.kind];
      if (m.tier === 'extra' && !o.lively) return [];
      if (k.gustOnly && gust < .15) return [];
      // the wind-borne kinds thicken in a gust
      const w = m.w * (k.gustOnly ? gust : 1 + ((k.wind ?? 0) >= .8 ? gust : 0));
      sum += w; return [{ kind: m.kind, w: sum }];
    });
    const r = rand() * sum;
    return opts.find(x => r <= x.w)?.kind ?? opts[opts.length - 1]?.kind ?? null;
  }

  const fade = (p: AirParticle) => {
    if (p.orb) return Math.max(0, Math.min(1, p.age / .35, (p.life - p.age) / .5));
    const x = Math.min(1, p.age / p.life);
    return (KINDS[p.kind] as ParticleKind).hold ? Math.min(1, x / .1, (1 - x) / .4) : Math.sin(Math.PI * x);
  };
  /** 0..1: how much a blinking or flickering kind shines right now */
  function shine(p: AirParticle, t: number) {
    const k: ParticleKind = KINDS[p.kind];
    let s = 1;
    if (k.blink) s *= smooth(Math.cos(Math.PI * k.blink.duty) - .15, Math.cos(Math.PI * k.blink.duty) + .15, Math.sin(Math.PI * 2 * (k.blink.rate * t + p.ph)));
    if (k.flicker) { const a = Math.PI * 2 * (.5 * t + p.ph); s *= 1 + k.flicker * (Math.sin(a) * .8 + Math.sin(a * 2.37 + 1.3) * .2); }
    return s;
  }

  return {
    particles, born, died,
    opts(n) {
      const to: MoodId = Object.hasOwn(MOODS, n.mood) ? n.mood as MoodId : 'forest';
      // a new mood: the old mood's particles fade out in under a second instead of lingering or vanishing
      if (to !== mood) for (const p of particles) p.life = Math.min(p.life, p.age + .8);
      mood = to; o = n;
    },
    step(dtIn, t, litFn) {
      born.length = 0; died.length = 0; lit = litFn;
      const dt = Math.max(0, Math.min(dtIn, .1));   // a tab coming back after a minute is one short step, not a minute of drift
      if (calm !== calmTo) calm = calmRate ? (calmTo > calm ? Math.min(calmTo, calm + calmRate * dt) : Math.max(calmTo, calm - calmRate * dt)) : calmTo;
      const m = mix(), mv = dt * calm;
      // the mood's own gusts (Lively only), and the wind everything with a wind factor leans on
      if (o.lively && m.wind.gusts > 0) {
        if (gustLife) { gustAge += dt; if (gustAge >= gustLife) { gustLife = 0; gustIn = rnd(8, 20); } }
        else if ((gustIn -= dt) <= 0) { gustLife = rnd(3, 6); gustAge = 0; }
      } else gustLife = 0;
      const gust = gustNow(), blow = o.lite ? 0 : m.wind.base + gust, wx = Math.cos(m.wind.dir) * blow, wy = Math.sin(m.wind.dir) * blow;
      impulses = impulses.filter(g => (g.age += dt) < g.life);

      // top up the ambient particles two at a time; trim a few at a time (by shortening their life) if the target fell
      const level = o.lite ? 'lite' : o.lively ? 'lively' : 'gentle', want = Math.round(m.n[level] * Math.max(0, o.amount) * Math.max(0, o.share) * calm);
      let amb = 0;
      for (const p of particles) if (!own.has(p)) amb++;
      for (let i = 0; i < 2 && amb < want; i++, amb++) { const id = pick(gust); if (id) spawn(id, rnd(0, 8), rnd(0, 8), true); }
      if (amb > want) for (const p of particles) if (!own.has(p) && amb > want && p.life > p.age + .6) { p.life = p.age + .6; amb--; }

      const keep: AirParticle[] = [];
      for (const p of particles) {
        const k: ParticleKind = KINDS[p.kind];
        p.age += dt;
        if (p.age >= p.life) {
          died.push(p);
          if (k.then) for (let i = 0; i < k.then.n; i++) if (Object.hasOwn(KINDS, k.then.kind)) spawn(k.then.kind as KindId, p.x, p.y, false);
          continue;
        }
        if (p.age < 0) { keep.push(p); continue; }   // placed with a delay: not here yet
        if (p.orb) {
          const q = p.orb, e = Math.exp(-p.age / q.tau), w = q.w + (q.w0 - q.w) * e, r = q.r + (q.r0 - q.r) * e;
          q.a += w * mv;
          // a slight breathing in the radius, each spark out of step, so the ring never looks mechanical
          const rr = r * (1 + .07 * Math.sin(t * 1.3 + p.w));
          p.x = q.cx + Math.cos(q.a) * rr; p.y = q.cy + Math.sin(q.a) * rr * .92;
          keep.push(p); continue;
        }
        p.vy += k.gravity * mv; const d = Math.pow(1 - k.drag, mv); p.vx *= d; p.vy *= d;
        const wf = k.wind ?? 0;
        let px = p.vx + Math.sin(t * 1.7 + p.w) * k.wobble + wx * wf, py = p.vy + wy * wf;
        for (const g of impulses) {
          const away = Math.hypot(p.x - g.x, p.y - g.y), push = g.s * wf * Math.exp(-away / 2.5) * (1 - g.age / g.life);
          px += Math.cos(g.dir) * push; py += Math.sin(g.dir) * push;
        }
        p.x += px * mv; p.y += py * mv;
        if (p.x < -1 || p.x > 9 || p.y < -1 || p.y > 9) { died.push(p); continue; }
        keep.push(p);
      }
      particles.length = 0; particles.push(...keep);
    },
    alpha(p, t) {
      if (p.age < 0) return 0;
      const k: ParticleKind = KINDS[p.kind];
      const c = Math.floor(p.x), r = Math.floor(p.y), light = k.lit ? .35 + .65 * (c < 0 || c > 7 || r < 0 || r > 7 ? 0 : lit(c, r)) : 1;
      return p.a * fade(p) * shine(p, t) * light * Math.sqrt(calm);
    },
    glows(t) {
      const best = new Map<number, { c: number; r: number; col: string; k: number }>();
      for (const p of particles) {
        const k: ParticleKind = KINDS[p.kind];
        if (!k.light) continue;
        const c = Math.floor(p.x), r = Math.floor(p.y), s = k.light * Math.min(1, shine(p, t)) * Math.min(1, fade(p) * 1.5) * Math.sqrt(calm);
        if (c < 0 || c > 7 || r < 0 || r > 7 || s < MIN_GLOW) continue;
        const key = r * 8 + c, cur = best.get(key);
        if (!cur || s > cur.k) best.set(key, { c, r, col: p.col, k: s });
      }
      return [...best.values()];
    },
    burst(kind, x, y, n, col, vk, life) {
      if (!Object.hasOwn(KINDS, kind)) return;
      for (let i = 0; i < n; i++) spawn(kind, x, y, false, col, vk, life);
    },
    place(kind, ch, x, y, o) {
      if (!Object.hasOwn(KINDS, kind)) return;
      const p = spawn(kind, x, y, false, o.col); if (!p) return;
      p.ch = Math.max(0, ALL_GLYPHS.indexOf(ch)); p.vx = o.vx ?? 0; p.vy = o.vy ?? 0;
      p.age = -o.delay / 1000; p.life = o.life / 1000; p.w = 0;
      if (o.alpha !== undefined) p.a *= o.alpha;
    },
    orbit(kind, cx, cy, n, oo) {
      const mine: AirParticle[] = [];
      if (Object.hasOwn(KINDS, kind)) for (let i = 0; i < n; i++) {
        const p = spawn(kind, cx, cy, false, oo.col); if (!p) break;
        // evenly spaced with a little jitter; alternate sparks a touch faster so they drift past each other
        const a = i / n * Math.PI * 2 + rnd(-.25, .25), wk = i % 2 ? 1.18 : 1;
        p.vx = 0; p.vy = 0; p.life = 1e6;
        p.orb = { cx, cy, a, r: oo.r, w: oo.w * wk, r0: oo.r0 ?? oo.r, w0: (oo.w0 ?? oo.w) * wk, tau: oo.tau ?? .5 };
        mine.push(p);
      }
      return {
        end() { for (const p of mine) p.life = Math.min(p.life, p.age + .5); },
        move(x, y) { for (const p of mine) if (p.orb) { p.orb.cx = x; p.orb.cy = y; } },
      };
    },
    calm(level, ms = 0) {
      calmTo = Math.max(0, Math.min(1, level));
      calmRate = ms > 0 ? Math.abs(calmTo - calm) / (ms / 1000) : 0;
      if (!ms) calm = calmTo;
    },
    gust(x, y, dir, strength, ms = 1500) { impulses.push({ x, y, dir, s: strength, age: 0, life: Math.max(.05, ms / 1000) }); },
    active() { return particles.length > 0 || (o.amount > 0 && o.share > 0 && calm > 0); },
  };
}
