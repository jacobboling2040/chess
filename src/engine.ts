import { Chess, type Move, type PieceSymbol } from 'chess.js';

/* A UCI engine behind one `send(cmd)` function. Stockfish 10 (asm.js) runs in a Web Worker from public/;
   if it can't start, a small built-in alpha-beta engine answers the same UCI subset instead. */

export interface EngineCallbacks {
  /** Every UCI line from the engine that won, starting with `uciok`. */
  onLine(line: string): void;
  /** Stockfish failed and the next option is being tried. */
  onFallback(): void;
  /** The handshake finished; `notes` lists why earlier options failed. */
  onStarted(name: string, notes: string[]): void;
}

export interface Engine { send(cmd: string): void }

type Attempt = { kind: 'worker'; url: string } | { kind: 'builtin' };

export function startEngine(workerUrl: string, cb: EngineCallbacks): Engine {
  const tries: Attempt[] = [{ kind: 'worker', url: workerUrl }, { kind: 'builtin' }];
  const errs: string[] = [];
  let post: ((c: string) => void) | null = null;

  function nextTry(): void {
    const t = tries.shift(); if (!t) return;
    let done = false, timer = 0, w: Worker | null = null;
    let lp: ((c: string) => void) | null = null;
    const fail = (why: string) => {
      if (done) return; done = true; clearTimeout(timer); errs.push(t.kind + ': ' + why);
      w?.terminate(); cb.onFallback(); nextTry();
    };
    const onLine = (raw: unknown) => {
      const line = String(raw);
      if (!done) {
        if (line !== 'uciok') return;
        done = true; clearTimeout(timer); post = lp;
        cb.onStarted(t.kind === 'builtin' ? 'built-in (Stockfish could not load)' : 'Stockfish 10', errs);
      }
      if (post === lp) cb.onLine(line);
    };
    try {
      if (t.kind === 'worker') {
        const worker = w = new Worker(t.url);
        worker.onerror = e => { e.preventDefault(); fail(e.message || 'worker error'); };
        worker.onmessage = e => onLine(e.data);
        lp = c => worker.postMessage(c);
        timer = window.setTimeout(() => fail('timed out'), 15000);
      } else {
        const mini = createMiniEngine();
        lp = c => { setTimeout(() => mini(c, onLine), 0); };
      }
      lp('uci');
    } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
  }
  nextTry();
  return { send: c => post?.(c) };
}

/* ---------- small alpha-beta engine, used only if Stockfish cannot start ---------- */
const PV: Record<PieceSymbol, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

function evalBoard(g: Chess): number {
  let v = 0;
  g.board().forEach((row, r) => row.forEach((p, c) => {
    if (!p) return;
    let x = PV[p.type];
    const cen = 3.5 - Math.max(Math.abs(3.5 - r), Math.abs(3.5 - c));
    if (p.type === 'n' || p.type === 'b') x += cen * 8;
    if (p.type === 'p') x += (p.color === 'w' ? 6 - r : r - 1) * 6 + cen * 4;
    v += p.color === 'w' ? x : -x;
  }));
  return g.turn() === 'w' ? v : -v;
}

function order(ms: Move[]): Move[] {
  const k = (m: Move) => m.captured ? PV[m.captured] * 10 - PV[m.piece] : -10000;
  return ms.sort((x, y) => k(y) - k(x));
}

function nega(g: Chess, d: number, al: number, be: number): number {
  if (g.isCheckmate()) return -100000 - d;
  if (g.isDraw() || g.isStalemate()) return 0;
  if (d === 0) return evalBoard(g);
  for (const m of order(g.moves({ verbose: true }))) {
    g.move(m); const v = -nega(g, d - 1, -be, -al); g.undo();
    if (v >= be) return be;
    if (v > al) al = v;
  }
  return al;
}

function createMiniEngine() {
  let fen: string | undefined, skill = 10;
  return (c: string, out: (line: string) => void) => {
    if (c === 'uci') out('uciok');
    else if (c === 'isready') out('readyok');
    else if (c.startsWith('setoption name Skill Level value')) skill = Number(c.split(' ').pop());
    else if (c.startsWith('position fen ')) fen = c.slice(13);
    else if (c.startsWith('go')) {
      const g = new Chess(fen), d = skill < 4 ? 1 : skill < 17 ? 2 : 3, noise = (20 - skill) * 12;
      let best: Move | null = null, bv = -Infinity;
      for (const m of order(g.moves({ verbose: true }))) {
        g.move(m);
        const v = -nega(g, d - 1, -Infinity, Infinity) + (Math.random() - .5) * noise;
        g.undo();
        if (v > bv) { bv = v; best = m; }
      }
      out('info depth ' + d + ' score cp ' + Math.round(bv));
      out('bestmove ' + (best ? best.from + best.to + (best.promotion ?? '') : '(none)'));
    }
  };
}
