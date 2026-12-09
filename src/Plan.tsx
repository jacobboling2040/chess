/* The planning overlay: arrows, circles and queued premoves, drawn over the board.
   ART: lit pixels like the move-target dots, lantern boxes, Silkscreen queue tags. Marks cast a soft shadow and lean with the
   pieces, so they sit on top of the board. Where a newer mark crosses an older one, the older one dims on those squares only.
   MOTION: a roguelike terminal. Everything moves in steps, never smoothly: arrows are drawn live under a blinking target cursor,
   brackets snap shut, marks glitch away through random glyphs, queue tags drop in and count down.
   Turned off by Settings › Motion › "Animate arrows and premoves" (planfx) and by reduced motion. */
import { useLayoutEffect, useRef, type Ref } from 'react';
import type { Square } from 'chess.js';
import { FILES, S, mo, sqEl, type Gone, type Mark, type QueuedPremove } from './store';
import { THEMES } from './themes';

const fx = () => mo('planfx');
type Pt = [number, number];

/** Square centre in board units (0–8), as seen from the current side. */
function xy(s: Square): Pt {
  const f = FILES.indexOf(s[0]!), r = Number(s[1]);
  return S.flipped ? [7 - f + .5, r - .5] : [f + .5, 8 - r + .5];
}
/** The arrow's corners: a knight's move bends, along the long side first. */
function corners(m: Mark): Pt[] {
  const a = xy(m.from), b = xy(m.to), dx = b[0] - a[0], dy = b[1] - a[1];
  return Math.abs(dx * dy) === 2 ? [a, Math.abs(dy) > Math.abs(dx) ? [a[0], b[1]] : [b[0], a[1]], b] : [a, b];
}
/** The pixels of an arrow: a trail that grows and brightens toward the target, then a five-pixel chevron. */
function trail(m: Mark) {
  const pts = corners(m), px: { x: number; y: number; k: number; o: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i]!, pts[i + 1]!], L = Math.hypot(b[0] - a[0], b[1] - a[1]), end = i === pts.length - 2 ? L - .3 : L;
    for (let t = i ? 0 : .32; t < end; t += .2) px.push({ x: a[0] + (b[0] - a[0]) * t / L, y: a[1] + (b[1] - a[1]) * t / L, k: 0, o: 0 });
  }
  px.forEach((p, i) => { const f = i / Math.max(1, px.length - 1); p.k = .07 + .05 * f; p.o = .45 + .5 * f; });
  const [x, y] = pts[pts.length - 1]!, [px0, py0] = pts[pts.length - 2]!, L = Math.hypot(x - px0, y - py0), ux = (x - px0) / L, uy = (y - py0) / L, q = .1;
  const head = ([[0, 0], [-1, -1], [-1, 1], [-2, -2], [-2, 2]] as const).map(([o, d]) => ({ x: x - ux * .18 + ux * o * q - uy * d * q, y: y - uy * .18 + uy * o * q + ux * d * q }));
  return { px, head, tip: { x: x - ux * .18, y: y - uy * .18 } };
}

/* ---------- motion helpers ---------- */
/** Keyframes that jump from one to the next instead of easing between them. */
const stepped = (k: Keyframe[]) => k.map(f => ({ easing: 'steps(1, end)', ...f }));
const tr = (x: number, y: number) => `translate(${x}px, ${y}px)`;
const jit = () => (Math.random() - .5) * .14;
const glitchChars = () => '#%&*+=?:;' + (THEMES[S.theme]?.gx ?? '');
const randChar = () => { const g = glitchChars(); return g[Math.floor(Math.random() * g.length)]!; };
/** Swap an element's text through random glyphs a few times. */
function scramble(el: Element, times: number, ms: number, last?: string) {
  for (let i = 1; i <= times; i++) setTimeout(() => { el.textContent = i === times && last !== undefined ? last : randChar(); }, i * ms);
}

/* ---------- art ----------
   The glow is a soft halo drawn under each pixel and bracket, not an SVG filter: GPU Chrome stops
   painting url() filters inside the leaning (3D-transformed) board until something forces a repaint. */
/** A soft shadow a little below a pixel: two faint dark squares, the wider one fainter, so the mark floats over the board. */
const SD = [[2.6, 'sd'], [1.6, 'sd sd2']] as const;
const shadow = (x: number, y: number, k: number) => SD.map(([f, c]) => <rect key={c} className={c} x={x - k * f / 2 + .015} y={y - k * f / 2 + .035} width={k * f} height={k * f} />);
/** dim: the pixel sits on a square a newer mark crosses. It is an inner group, so the idle spark (which animates the outer
    group's opacity) doesn't undo it. */
function Pixel({ cls, x, y, k, o, dim }: { cls: string; x: number; y: number; k: number; o: number; dim?: boolean }) {
  const h = k * 2.4;
  return <g className={cls} opacity={o}><g className={dim ? 'dim' : undefined}>{shadow(x, y, k)}<rect className="halo" x={x - h / 2} y={y - h / 2} width={h} height={h} /><rect x={x - k / 2} y={y - k / 2} width={k} height={k} /></g></g>;
}
const cell = (x: number, y: number) => Math.floor(x) + ',' + Math.floor(y);
function ArrowArt({ m, over }: { m: Mark; over?: Set<string> }) {
  const t = trail(m);
  return <>
    {t.px.map((p, i) => <Pixel key={i} cls="px" x={p.x} y={p.y} k={p.k} o={p.o} dim={over?.has(cell(p.x, p.y))} />)}
    {t.head.map((p, i) => <Pixel key={'h' + i} cls="hd" x={p.x} y={p.y} k={.1} o={1} dim={over?.has(cell(p.x, p.y))} />)}
  </>;
}
const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
/** Four corner brackets around a square, like the capture marker. */
function Brackets({ s, r = .42, l = .16, cls = 'br', over }: { s: Square; r?: number; l?: number; cls?: string; over?: Set<string> }) {
  const [cx, cy] = xy(s);
  return <g className={over?.has(cell(cx, cy)) ? 'dim' : undefined}>{CORNERS.map(([sx, sy]) => {
    const d = `M${cx + sx * r} ${cy + sy * (r - l)}V${cy + sy * r}H${cx + sx * (r - l)}`;
    return <g key={sx + ',' + sy} className={cls} data-x={sx} data-y={sy}><path className="sd" d={d} /><path className="halo" d={d} /><path d={d} /></g>;
  })}</g>;
}
/** over: the squares newer marks cross; this mark dims there so the newest reads first. */
const Art = ({ m, over }: { m: Mark; over?: Set<string> }) => m.from === m.to ? <Brackets s={m.from} over={over} /> : <ArrowArt m={m} over={over} />;

/* ---------- a mark: typed in by a block cursor (arrows) or snapped shut (circles), then idles ---------- */
function typeIn(g: SVGGElement, m: Mark) {
  if (m.from === m.to) {
    g.querySelectorAll<SVGGElement>('.br').forEach(p => {
      const sx = Number(p.dataset.x) * .3, sy = Number(p.dataset.y) * .3;
      p.animate([{ transform: tr(sx, sy), opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 150, easing: 'steps(3)' });
    });
    // idle: the brackets blink like a terminal cursor
    g.animate(stepped([{ opacity: 1 }, { opacity: .55, offset: .5 }, { opacity: .55 }]), { duration: 1200, delay: 400, iterations: Infinity });
    return;
  }
  // the arrow was already drawn live while aiming, so it stays put when you let go.
  // idle: every few seconds a spark of light runs down the trail toward the target
  const px = [...g.querySelectorAll<SVGGElement>('.px')];
  px.forEach((r, i) => r.animate(stepped([{ opacity: Number(r.getAttribute('opacity')) }, { opacity: 1, offset: .03 }, { opacity: Number(r.getAttribute('opacity')), offset: .06 }]),
    { duration: 2800, delay: 1200 + i * 40, iterations: Infinity }));
}
function MarkG({ m, over }: { m: Mark; over: Set<string> }) {
  const ref = useRef<SVGGElement>(null);
  useLayoutEffect(() => { if (fx() && ref.current) typeIn(ref.current, m); }, []);
  return <g ref={ref} className={'mk c-' + m.c}><Art m={m} over={over} /></g>;
}
/** The squares a mark passes over, to find where a newer mark crosses an older one. */
function cells(m: Mark) {
  const out = new Set<string>(), pts = corners(m);
  if (m.from === m.to) out.add(cell(...pts[0]!));
  for (let i = 0; i < pts.length - 1; i++) {
    const [p, q] = [pts[i]!, pts[i + 1]!], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    for (let t = 0; t <= L; t += .25) out.add(cell(p[0] + (q[0] - p[0]) * t / L, p[1] + (q[1] - p[1]) * t / L));
  }
  return out;
}
/** For each mark, the squares that newer marks (and the one being drawn) pass over. */
function overMarks(ms: Mark[]) {
  const cs = ms.map(cells);
  return ms.map((_, i) => new Set(cs.slice(i + 1).flatMap(c => [...c])));
}

/* ---------- a mark leaving: every pixel jitters and flickers out, and a few random glyphs flash where it was ---------- */
function GoneMark({ m }: { m: Mark }) {
  const ref = useRef<SVGGElement>(null);
  const glyphs = (m.from === m.to ? [{ x: xy(m.from)[0], y: xy(m.from)[1] }] : trail(m).px.filter((_, i) => i % 4 === 1)).slice(0, 5);
  useLayoutEffect(() => {
    const g = ref.current; if (!g) return;
    g.querySelectorAll('.px,.hd,.br').forEach(el => {
      el.animate(stepped([{ opacity: 1 }, { opacity: .15, transform: tr(jit(), jit()) }, { opacity: 1, transform: tr(jit(), jit()) }, { opacity: 0 }]),
        { duration: 210, delay: Math.random() * 120, fill: 'forwards' });
    });
    g.querySelectorAll('text').forEach(el => {
      el.animate(stepped([{ opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: 0, offset: .9 }]), { duration: 260, delay: Math.random() * 140, fill: 'both' });
      scramble(el, 4, 60);
    });
  }, []);
  return (
    <g ref={ref} className={'mk c-' + m.c}>
      <Art m={m} />
      {glyphs.map((p, i) => <text key={i} className="gly" x={p.x} y={p.y}>{randChar()}</text>)}
    </g>
  );
}

/* ---------- while drawing: the arrow itself, live, snapping square to square,
   plus a blinking targeting cursor on the square you're pointing at, like a roguelike's "look" command ---------- */
function Aim({ m }: { m: Mark }) {
  return (
    <g className={'aim mk c-' + m.c}>
      {m.from !== m.to && <ArrowArt m={m} />}
      <Brackets s={m.to} r={.47} l={.14} cls="ret" />
    </g>
  );
}

/* ---------- premoves: the piece waits on its square as a ghost inside dashed lantern light ---------- */
function LanternBox({ ref, x, y }: { ref: Ref<SVGGElement>; x: number; y: number }) {
  return <g ref={ref}><rect className="pboxh" x={x - .44} y={y - .44} width={.88} height={.88} /><rect className="pbox" x={x - .44} y={y - .44} width={.88} height={.88} /></g>;
}
function PreBox({ p }: { p: QueuedPremove }) {
  const ref = useRef<SVGGElement>(null), [x, y] = xy(p.to), [fx0, fy0] = xy(p.from);
  useLayoutEffect(() => {
    if (!fx()) return;
    ref.current?.animate([{ transform: 'scale(1.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 150, easing: 'steps(3)' });
    sqEl(p.to)?.querySelector('.pc')?.animate([{ opacity: 0 }, { opacity: .55 }], { duration: 180, easing: 'steps(3)' });
  }, []);
  return <>
    <rect className="pfrom" x={fx0 - .44} y={fy0 - .44} width={.88} height={.88} />
    <LanternBox ref={ref} x={x} y={y} />
  </>;
}
function GoneBox({ g }: { g: Gone }) {
  const p = g.pre!, ref = useRef<SVGGElement>(null), [x, y] = xy(p.to);
  useLayoutEffect(() => {
    const r = ref.current; if (!r) return;
    if (g.how === 'fire') {
      // the box bursts outward and the piece flashes solid
      r.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(1.8)', opacity: 0 }], { duration: 200, easing: 'steps(3)', fill: 'forwards' });
      sqEl(p.to)?.querySelector('.pc')?.animate(stepped([{ filter: 'brightness(2.6)' }, { filter: 'brightness(1.5)', offset: .4 }, { filter: 'none', offset: .8 }]), { duration: 260 });
    } else {
      r.animate(stepped([{ opacity: 1 }, { opacity: .2, offset: .25 }, { opacity: .8, offset: .5 }, { opacity: 0, offset: .75 }]), { duration: 220, fill: 'forwards' });
      sqEl(p.from)?.querySelector('.pc')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'steps(3)' });
    }
  }, []);
  return <LanternBox ref={ref} x={x} y={y} />;
}
/** The queue number on a premove's square: drops in, flips when the queue moves up. */
function Tag({ p, n, gone }: { p: QueuedPremove; n: number; gone?: Gone['how'] }) {
  const ref = useRef<HTMLSpanElement>(null), was = useRef(n), [x, y] = xy(p.to);
  useLayoutEffect(() => {
    const el = ref.current; if (!el || !fx()) return;
    if (gone === 'fire') el.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(1.9)', opacity: 0 }], { duration: 200, easing: 'steps(3)', fill: 'forwards' });
    else if (gone === 'cancel') { scramble(el, 4, 45); el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1, delay: 220, fill: 'forwards' }); }
    else el.animate(stepped([{ transform: 'translateY(-150%)', opacity: 0 }, { transform: 'translateY(-90%)', opacity: 1, offset: .2 }, { transform: 'translateY(-40%)', offset: .4 }, { transform: 'translateY(15%)', offset: .6 }, { transform: 'none', offset: .8 }]), { duration: 240, delay: 90, fill: 'backwards' });
  }, []);
  useLayoutEffect(() => {
    if (was.current === n) return;
    was.current = n;
    if (fx()) ref.current?.animate(stepped([{ transform: 'scaleY(0)' }, { transform: 'scaleY(.5)', offset: .33 }, { transform: 'none', offset: .66 }]), { duration: 150 });
  }, [n]);
  return <div className="pcell" style={{ left: (x - .5) * 12.5 + '%', top: (y - .5) * 12.5 + '%' }}><span ref={ref} className="ptag">{n}</span></div>;
}

export function Plan() {
  const pres = S.viewPly === null ? S.premoves : [];
  // always mounted: a layer that comes and goes over the board can change how the pieces' blended lights render
  return (
    <div className="plan" aria-hidden="true">
      <svg viewBox="0 0 8 8">
        {pres.map(p => <PreBox key={p.id} p={p} />)}
        {S.gone.map(g => g.pre ? <GoneBox key={g.id} g={g} /> : g.mark ? <GoneMark key={g.id} m={g.mark} /> : null)}
        {(() => { const over = overMarks(S.drawing ? [...S.marks, S.drawing] : S.marks); return S.marks.map((m, i) => <MarkG key={m.id} m={m} over={over[i]!} />); })()}
        {S.drawing && <Aim m={S.drawing} />}
      </svg>
      {pres.map((p, i) => <Tag key={p.id} p={p} n={i + 1} />)}
      {S.gone.map(g => g.pre ? <Tag key={g.id} p={g.pre} n={g.n ?? 1} gone={g.how} /> : null)}
    </div>
  );
}
