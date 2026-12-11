/* Chess: vs Stockfish, two players on one device, and online play (Firebase).
   Game, engine and online state live here as one mutable store; React components read it and re-render on emit(). */
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import type { CommandData } from '@ui-sdk/react/command';
import { startEngine } from './engine';
import { LEVELS, level, levelLabel } from './levels';
import { THEMES, THEME_VARS, TIERS, buildGround } from './themes';
import { COLS, DEFS, FLAG_KEYS, PRESETS, defaultCfg, defaultFlag, hexOk, isFlag, isPreset, loadCfg, type Cfg, type ColorKey, type FlagKey, type PresetName, isSynced, mergeStyle, styleAction, styleCfg } from './settings';
import { FIREBASE_CONFIG } from './firebase-config';
import * as lc from './lichess';
import { isRight, reportOf, seenAdd, startOf, type Difficulty, DIFFICULTIES } from './puzzles';
import * as packs from './packs';
import { ANIMS, SETS, findAnim, findSet, moveCtx, part, pieceEl, runPart, type Added, type AnimCtx } from './packs';
import { piecesOf, premoveTargets, withPremoves, type Premove } from './premove';
import type { Db, DocHandle, Snap } from './online-db';
import type { FlashCell, FxLayer, FxScene } from './fx';
import { MOODS, type KindId, type MoodId } from './particles';
import { createBudget, momentOf, planFor, tierOf } from './moments';
import { strikeGlyphs } from './strikes';
import { boardHit, flinch, holdVictim, screenDir, type Held, type JoltEnv } from './jolts';
import { BRIGHT, lightBoard, type Extra, type LightMap, type PieceAt } from './lighting';
import type { GameDoc, Mode, PlayerDoc, QueueDoc, QueueKind, RatingDoc, Result, SideChoice } from './types';

type MoveInput = string | { from: string; to: string; promotion?: string };
type Anim = Move | null | undefined;
export type OnlineSection = 'games' | 'lobbies' | 'board';
export type DlgAction = { v: string; label: string; pri?: boolean };
/** An arrow from → to, or a circle when from === to. Colours: o(range) plain right-click, g(reen) Shift, r(ed) Ctrl/⌘, b(lue) Alt. */
export type MarkColor = 'o' | 'g' | 'r' | 'b';
export type Mark = { from: Square; to: Square; c: MarkColor; id?: number };
export type QueuedPremove = Premove & { id: number };
/** Marks and premoves on their way out, kept a moment so they can animate: cleared, fired or cancelled. */
export type Gone = { id: number; how: 'out' | 'fire' | 'cancel'; mark?: Mark; pre?: QueuedPremove; n?: number };
export type Dlg = { kind: 'promo'; title: string; desc: string; color: Color } | { kind: 'over'; title: string; desc: string; actions: DlgAction[] };

export { glyph } from './packs';
export const FILES = 'abcdefgh';
const ENGINE_URL = import.meta.env.BASE_URL + 'stockfish.asm.js';
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const mo = (k: FlagKey) => !reduceMotion && S.cfg[k];
export const cname = (c: Color) => c === 'w' ? 'White' : 'Black';

/** chess.js 1.x throws on illegal moves; the game code expects null. */
function play(g: Chess, m: MoveInput): Move | null {
  try { return g.move(m); } catch { return null; }
}

/* ---------- the store ---------- */
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** Re-render now, so code right after can animate the updated DOM. */
export function emit() { version++; flushSync(() => listeners.forEach(l => l())); }
export const useStore = () => useSyncExternalStore(subscribe, () => version);

/** Elements the store animates or measures; the components register them. */
export const dom: { board: HTMLElement | null; stage: HTMLElement | null; tilt: HTMLElement | null; fx: HTMLElement | null } = { board: null, stage: null, tilt: null, fx: null };

const ELO0 = 1200, STALE_Q = 5 * 60e3, IDLE_CLAIM = 3 * 60e3, ABORT_AFTER = 60e3;
export { ELO0, STALE_Q, IDLE_CLAIM, ABORT_AFTER };

interface Net {
  ok: boolean; started: boolean; msg: string; db: Db | null; uid: string | null; google: boolean; canWrite: boolean;
  names: Record<string, string>; myName: string | null; nameLoaded: boolean; renaming: boolean;
  rating: RatingDoc | null; ratingLoaded: boolean;
  gid: string | null; ref: DocHandle<GameDoc> | null; game: GameDoc | null; my: Color | null; unsubG: (() => void) | null;
  first: boolean; applying: boolean; busy: boolean;
  queue: { kind: QueueKind; since: number } | null; qList: QueueDoc[]; qUnsub: (() => void) | null; qTimer: number; tick: number;
  all: GameDoc[]; board: RatingDoc[]; rated: Record<string, boolean>; saved: string | null;
  osec: OnlineSection;
}

interface Lichess {
  me: lc.Session | null; time: lc.TimeChoice; rated: boolean; msg: string;
  search: { since: number } | null; gid: string | null; my: Color; full: lc.LiGameFull | null;
  state: lc.LiState | null; stateAt: number;
  pending: string | null; claimAt: number | null; ratingDiff: number | null;
  perfs: lc.LiPerfs | null; perfsAt: number;
}
const liIdle = { search: null, gid: null, full: null, state: null, pending: null, claimAt: null, ratingDiff: null };

/** perm: 'ok' when results can be saved to Lichess, 'old' for a connection from before puzzles, 'none' when not connected,
    'checking' while we ask Lichess, 'unknown' when Lichess couldn't say. Results are sent only on 'ok'. */
interface Puzzles {
  p: lc.LiPuzzle | null; daily: boolean; step: number; my: Color; busy: boolean;
  state: 'idle' | 'loading' | 'solving' | 'done' | 'error'; failed: boolean; diff: number | null; msg: string;
  angle: string; difficulty: Difficulty; rated: boolean; perm: 'none' | 'old' | 'ok' | 'checking' | 'unknown';
}

export type View = 'main' | 'settings' | 'issues';
export const S = {
  game: new Chess(),
  me: 'w' as Color, choice: 'w' as SideChoice, flipped: false, sel: null as Square | null, ready: false, over: false,
  evalCp: 0, pendingPromo: null as { from: Square; to: Square; animate: boolean } | null, hintMove: null as string | null,
  mode: 'ai' as Mode, autoFlip: true, viewPly: null as number | null, theme: 0, lvl: 4,
  cfg: defaultCfg() as Cfg,
  GX: {} as Partial<Record<Square, string[]>>,
  searching: null as 'move' | 'hint' | null, pending: null as 'move' | 'hint' | null, stale: false,
  engName: '', engNote: '', think: '', hintTxt: '', err: '', overText: '', slowLoad: false,
  dragFrom: null as Square | null,
  /* premoves queued while it's the opponent's turn, and the arrows and circles drawn for planning */
  premoves: [] as QueuedPremove[],
  marks: [] as Mark[], drawing: null as Mark | null, drawMode: false, gone: [] as Gone[],
  pgnLabel: 'Copy PGN',
  /* menu drawer */
  reportKind: null as ReportKind | null,
  menuOpen: false, view: 'main' as View, tab: 'moves', setTab: 'look', narrow: false,
  /* dialogs */
  dlg: null as Dlg | null, dlgOpen: false,
  newOpen: false, cmdOpen: false, cmdPages: [] as string[], cmdQuery: '',
  ng: { mode: 'ai' as Mode, side: 'w' as SideChoice, lvl: 4, delay: 0, flip: true, sure: '' as string, warn: '' },
  net: {
    ok: false, started: false, msg: '', db: null, uid: null, google: false, canWrite: true, names: {}, myName: null, nameLoaded: false, renaming: false,
    rating: null, ratingLoaded: false, gid: null, ref: null, game: null, my: null, unsubG: null, first: false, applying: false, busy: false,
    queue: null, qList: [], qUnsub: null, qTimer: 0, tick: 0, all: [], board: [], rated: {}, saved: null, osec: 'games',
  } as Net,
  li: { ...liIdle, me: lc.session(), time: '10+0', rated: false, msg: '', my: 'w', stateAt: 0, perfs: null, perfsAt: 0 } as Lichess,
  pz: { p: null, daily: false, step: 0, my: 'w', busy: false, state: 'idle', failed: false, diff: null, msg: '', angle: 'mix', difficulty: 'normal', rated: true, perm: 'none' } as Puzzles,
};
const net = S.net;

window.addEventListener('error', e => { S.err = 'Error: ' + e.message; emit(); });

interface Saved { lvl?: number; side?: SideChoice; mode?: Mode; autoFlip?: boolean; theme?: number; cfg?: Cfg; fx?: string }
try {
  const s = JSON.parse(localStorage.getItem('sf-chess') ?? '{}') as Saved;
  if (Number(s.lvl) >= 1 && Number(s.lvl) <= 10) S.lvl = Math.round(Number(s.lvl));
  if (s.side === 'w' || s.side === 'b' || s.side === 'r') S.choice = s.side;
  if (s.mode === 'local' || s.mode === 'online' || s.mode === 'lichess' || s.mode === 'puzzle') S.mode = s.mode;
  if (s.autoFlip === false) S.autoFlip = false;
  if (typeof s.theme === 'number' && s.theme >= 0) S.theme = s.theme;
  S.cfg = loadCfg(s.cfg, s.fx);
} catch { /* corrupted settings: use defaults */ }
export const save = () => {
  try { localStorage.setItem('sf-chess', JSON.stringify({ lvl: S.lvl, side: S.choice, mode: S.mode, autoFlip: S.autoFlip, theme: S.theme, cfg: S.cfg } satisfies Saved)); } catch { /* storage blocked */ }
  styleChanged();
};
function remember(key: string, v: string | null) { try { if (v) localStorage.setItem(key, v); else localStorage.removeItem(key); } catch { /* storage blocked */ } }
function recall(key: string) { try { return localStorage.getItem(key); } catch { return null; } }

/* ---------- the style that follows a signed-in player (which settings those are: settings.ts) ---------- */
const GOOGLE = 'sf-chess-google';            // set while this device is signed in, so it connects at startup
const STYLE_DIRTY = 'sf-chess-style-dirty';  // changed here and not yet saved to the account
let styleDoc: DocHandle<{ data: string }> | null = null, styleSynced = false, styleTimer = 0, lastStyle = '';
const styleText = () => JSON.stringify({ theme: S.theme, lvl: S.lvl, side: S.choice, autoFlip: S.autoFlip, time: S.li.time, rated: S.li.rated, cfg: styleCfg(S.cfg) });
function styleChanged() {
  const now = styleText();
  if (!lastStyle || now === lastStyle) return;   // a device-only setting, or still starting up
  lastStyle = now;
  if (!recall(GOOGLE)) return;
  remember(STYLE_DIRTY, '1');
  clearTimeout(styleTimer);
  styleTimer = window.setTimeout(stylePush, 800);   // a colour picker fires all the way along a drag
}
function stylePush() {
  if (!styleSynced || !styleDoc) return;   // the first read decides; until then the flag holds the change
  const data = styleText();
  styleDoc.set({ data }).then(() => { if (data === styleText()) remember(STYLE_DIRTY, null); }, () => {});
}
/** Once per page, for a signed-in player: take the account's style, or save ours to it. */
function styleConnect(db: Db, uid: string) {
  if (styleDoc) return;
  const doc = styleDoc = db.doc<{ data: string }>('settings/' + uid);
  doc.get().then(snap => {
    const data = snap.exists ? snap.data()?.data : undefined;
    styleSynced = true;
    // the flag is read only now: a change may have been made while we waited
    if (styleAction(!!data, !!recall(STYLE_DIRTY)) === 'push') stylePush();
    else if (data) styleApply(data);
  }).catch(() => { styleDoc = null; });
}
function styleApply(data: string) {
  let a: Record<string, unknown>;
  try { a = Object(JSON.parse(data)) as Record<string, unknown>; } catch { return; }
  S.cfg = mergeStyle(S.cfg, a.cfg);
  if (typeof a.theme === 'number' && a.theme >= 0) S.theme = a.theme;
  // Stockfish keeps its strength in the middle of a game
  const midGame = S.mode === 'ai' && S.game.history().length > 0 && !S.over, lvl = Number(a.lvl);
  if (!midGame && lvl >= 1 && lvl <= 10) { S.lvl = Math.round(lvl); if (!S.searching) applyLevel(); }
  if (a.side === 'w' || a.side === 'b' || a.side === 'r') S.choice = a.side;
  if (typeof a.autoFlip === 'boolean') S.autoFlip = a.autoFlip;
  if (isTimeChoice(a.time)) S.li.time = a.time;
  if (typeof a.rated === 'boolean') S.li.rated = a.rated;
  // an open New game dialog holds copies, which would undo this on Start
  Object.assign(S.ng, { side: S.choice, lvl: S.lvl, delay: S.cfg.sfDelay, flip: S.autoFlip });
  applyTheme(S.theme); applyCfg();
  lastStyle = styleText();   // what we just took isn't a change of ours
  save(); liSave(); emit();
}
/** A signed-in device connects at startup, so its style arrives without opening Online. */
async function styleBoot() {
  if (!recall(GOOGLE)) return;
  try {
    const c = await (await import('./online-db')).connect(fbConfig());
    if (c.google) styleConnect(c.db, c.uid); else remember(GOOGLE, null);
  } catch { /* offline: opening Online tries again */ }
}
try { net.saved = localStorage.getItem('sf-chess-game'); } catch { /* storage blocked */ }

/* ---------- engine ---------- */
const engine = startEngine(ENGINE_URL, {
  onLine: handleLine,
  onFallback: () => { S.engNote = 'Stockfish could not start; using the built-in engine.'; emit(); },
  onStarted: (name, notes) => {
    S.engName = name;
    if (notes.length) { S.err = 'Load notes: ' + notes.join(' · '); emit(); }
  },
});
const send = (c: string) => engine.send(c);

function handleLine(line: string) {
  if (line === 'uciok') { applyLevel(); send('isready'); }
  else if (line === 'readyok' && !S.ready) {
    S.ready = true; S.engNote = 'Engine: ' + S.engName;
    if (S.mode === 'ai' && S.game.history().length === 0) newGame(); else render();
  }
  else if (line.startsWith('info') && S.searching === 'move' && !S.stale) parseInfo(line);
  else if (line.startsWith('bestmove')) onBest(line.split(' ')[1]);
}
setTimeout(() => { if (!S.ready) { S.slowLoad = true; emit(); } }, 4000);

function applyLevel() { send('setoption name Skill Level value ' + level(S.lvl).s); }
function search(kind: 'move' | 'hint') {
  if (!S.ready) return;
  if (S.searching) { S.pending = kind; S.stale = true; send('stop'); return; }
  start(kind);
}
/* move delay: Stockfish waits until cfg.sfDelay (tenths of a second) has passed since it started thinking */
let delayT = 0, moveAt = 0;
const delaying = () => delayT !== 0;
function start(kind: 'move' | 'hint') {
  S.searching = kind; S.stale = false;
  if (kind === 'move') moveAt = Date.now();
  const L = level(S.lvl);
  if (kind === 'move') applyLevel();
  send('position fen ' + S.game.fen());
  if (kind === 'hint') { send('setoption name Skill Level value 20'); send('go movetime 900'); }
  else send('go movetime ' + L.t + (L.d ? ' depth ' + L.d : ''));
  if (kind === 'move') { S.think = 'Stockfish is thinking…'; emit(); }
}
function stopAll() { S.pending = null; clearTimeout(delayT); delayT = 0; if (S.searching) { S.stale = true; send('stop'); } S.think = ''; }
function onBest(mv: string | undefined) {
  const kind = S.searching, wasStale = S.stale;
  S.searching = null; S.stale = false;
  if (kind === 'hint') applyLevel();
  if (S.pending) { const p = S.pending; S.pending = null; start(p); return; }
  if (wasStale || !mv || mv === '(none)') { emit(); return; }
  if (kind === 'move' && S.mode === 'ai' && S.game.turn() !== S.me && !S.over) {
    const go = () => {
      delayT = 0; S.think = '';
      const r = play(S.game, { from: mv.slice(0, 2), to: mv.slice(2, 4), promotion: mv[4] ?? 'q' });
      if (r) after(r); else emit();
    };
    const wait = S.cfg.sfDelay * 100 - (Date.now() - moveAt);
    if (wait <= 0) { go(); return; }
    const fen = S.game.fen();
    // dropped if the position changed meanwhile (stopAll clears the timer on new game, take back, mode switch)
    delayT = window.setTimeout(() => { if (S.game.fen() === fen && S.mode === 'ai' && !S.over) go(); else { delayT = 0; emit(); } }, wait);
    emit();
  } else if (kind === 'hint' && !remote() && (S.mode === 'local' || S.game.turn() === S.me)) {
    const hm = S.hintMove = mv.slice(0, 4);
    const m = S.game.moves({ verbose: true }).find(x => x.from + x.to === hm);
    S.hintTxt = m ? 'Stockfish suggests ' + m.san : '';
    render();
  } else emit();
}
function parseInfo(line: string) {
  const m = line.match(/score (cp|mate) (-?\d+)/); if (!m) return;
  let v = Number(m[2]); v = m[1] === 'mate' ? (v > 0 ? 2000 : -2000) : v;
  S.evalCp = S.game.turn() === 'w' ? v : -v; emit();
}
export const evalTitle = () => 'Evaluation: ' + (Math.abs(S.evalCp) >= 2000 ? (S.evalCp > 0 ? 'White mates' : 'Black mates') : (S.evalCp > 0 ? '+' : '') + (S.evalCp / 100).toFixed(1));

/* ---------- board ---------- */
/** Playing another person somewhere else: no take back, no hint, no engine. */
export const remote = () => S.mode === 'online' || S.mode === 'lichess';
/** No take back and no Stockfish hint: another person's game, or a puzzle (where they'd give the answer away). */
export const noHelp = () => remote() || S.mode === 'puzzle';
export const side = (): Color => S.mode === 'local' ? S.game.turn() : S.me;   // whose pieces the person at the screen may move
export const canMove = () => S.viewPly === null && !S.over && (S.mode === 'local' || (S.mode === 'online' ? onlineCanMove() : S.mode === 'lichess' ? liCanMove()
  : S.mode === 'puzzle' ? pzCanMove() : S.ready && S.game.turn() === S.me));
export const sqName = (r: number, c: number) => (S.flipped ? FILES[7 - c]! + (r + 1) : FILES[c]! + (8 - r)) as Square;
/** The squares the selected piece can move to (ep: an en passant capture): legal moves on your turn, premove targets otherwise. */
export function selTargets(): { to: Square; ep: boolean }[] {
  if (!S.sel || S.viewPly !== null) return [];
  return canMove() ? S.game.moves({ square: S.sel, verbose: true }).map(m => ({ to: m.to, ep: m.isEnPassant() })) : preTargets(S.sel).map(to => ({ to, ep: false }));
}
export const sqEl = (s: string) => dom.board?.querySelector<HTMLElement>('[data-s="' + s + '"]') ?? null;
/** The position after the first n moves (n < full.length). */
export const posAt = (full: Move[], n: number) => new Chess(full[n]!.before);

/** Re-render, then slide the move that was just played. */
export function render(anim?: Anim) {
  const len = S.game.history().length;
  if (S.viewPly !== null && S.viewPly >= len) S.viewPly = null;
  emit();
  if (anim && mo('slide')) animateMove(anim);
}
/* ---------- piece sets and animation styles (definitions and checks live in packs.ts) ---------- */
export const curSet = () => findSet(S.cfg.pieces);
export const curAnim = () => findAnim(S.cfg.anim);
const applyPieces = () => packs.applySetCss(curSet(), S.cfg.pieceTint ? { w: colOf('pw'), b: colOf('pb') } : null);
export function setPieceTint(v: boolean) { S.cfg.pieceTint = v; applyPieces(); save(); emit(); }
export function pickPieces(id: string) { if (!SETS.some(s => s.id === id)) return; S.cfg.pieces = id; applyPieces(); save(); emit(); }
export function pickAnim(id: string) {
  if (!ANIMS.some(a => a.id === id)) return;
  S.cfg.anim = id; save();
  // show it off: replay the last move
  const h = S.game.history({ verbose: true }), last = h[h.length - 1];
  if (S.viewPly === null && last) render(last); else emit();
}
/** Select what was just added (the last set and the last style). */
export function pickAdded(added: Added[]) {
  const p = added.filter(x => x.kind === 'pieces').pop(), a = added.filter(x => x.kind === 'anim').pop();
  if (p) pickPieces(p.id);
  if (a) pickAnim(a.id);
  if (!p && !a) emit();
}
export function removePack(kind: Added['kind'], id: string) {
  packs.removePack(kind, id);
  if (kind === 'pieces' && S.cfg.pieces === id) pickPieces('glyph');
  else if (kind === 'anim' && S.cfg.anim === id) pickAnim('slide');
  else emit();
}
/* for code: window.chessApp.addPieceSet({…}) / addAnimation({…}) / addPack(…); or set window.chessPacks = […] before the app loads.
   These last for the page load; Settings and .json imports are the ones kept in the browser. */
const fromCode = (fn: () => Added[]) => { const r = fn(); if (r.some(x => x.id === S.cfg.pieces)) applyPieces(); emit(); return r.map(x => x.id); };
declare global { interface Window { chessApp?: unknown; chessPacks?: unknown } }
window.chessApp = {
  addPieceSet: (d: unknown) => fromCode(() => [{ kind: 'pieces', id: packs.addPieceSet(d, false) }])[0],
  addAnimation: (d: unknown) => fromCode(() => [{ kind: 'anim', id: packs.addAnimation(d, false) }])[0],
  addPack: (d: unknown) => fromCode(() => packs.addPack(d, false)),
  usePieceSet: pickPieces, useAnimation: pickAnim,
  get pieceSets() { return SETS.map(s => ({ id: s.id, name: s.name, kind: s.kind })); },
  get animations() { return ANIMS.map(a => ({ id: a.id, name: a.name })); },
};
if (Array.isArray(window.chessPacks)) for (const d of window.chessPacks) try { packs.addPack(d, false); } catch (e) { console.error('chessPacks:', e); }

/* a copy of a piece (the captured one, or the mover at its old square), added outside React; it removes itself when its animation ends */
function ghost(host: HTMLElement | null, c: Color, t: PieceSymbol, p: ReturnType<typeof part>, ctx: AnimCtx, ms: number) {
  if (!host || !p) return;
  const g = pieceEl(curSet(), c, t, 'ghost'); host.appendChild(g);
  const a = runPart(g, p, ctx, ms, { fill: 'forwards' }), rm = () => g.remove();
  if (a) { a.onfinish = rm; a.oncancel = rm; } else setTimeout(rm, ms + 200);
}
/* a piece dropped by drag starts its move animation where the pointer let go, not at its old square */
let drop: { x: number; y: number; t: number } | null = null;
export const setDrop = (x: number, y: number) => { drop = { x, y, t: Date.now() }; };
export const clearDrop = () => { drop = null; };
function geo(from: string, to: string, fromDrop = false) {
  const a = sqEl(from), b = sqEl(to);
  if (!a || !b) return null;
  const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
  if (fromDrop && drop) return { a, b, ctx: moveCtx(drop.x - (rb.left + rb.width / 2), drop.y - (rb.top + rb.height / 2), rb.width) };
  return { a, b, ctx: moveCtx(ra.left - rb.left, ra.top - rb.top, rb.width) };
}
/* bring the moved piece (and castling rook) in from its old square, in the current animation style */
function slide(from: string, to: string, ms: number, fromDrop = false) {
  const g = geo(from, to, fromDrop), pc = g?.b.querySelector<HTMLElement>('.pc:not(.ghost)'), gl = g?.b.querySelector<HTMLElement>('.glow');
  if (!g || !pc) return;
  const st = curAnim(), mv = part(st, 'move'), { dx, dy } = g.ctx;
  pc.style.zIndex = '5';
  const a = runPart(pc, mv, g.ctx, ms), done = () => { pc.style.zIndex = ''; };
  if (a) { a.onfinish = done; a.oncancel = done; } else done();
  const t = pc.dataset.p;
  if (t) ghost(g.a, t[0] as Color, t[1] as PieceSymbol, part(st, 'leave'), g.ctx, ms);
  // the piece's light travels with it, flaring a little while it moves (or fades in where it lands)
  if (st.light === 'fade') gl?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'ease-out' });
  else if (st.light === 'follow') gl?.animate([{ transform: 'translate(calc(-50% + ' + dx + 'px),calc(-50% + ' + dy + 'px)) scale(1.15)', opacity: 1 }, { transform: 'translate(-50%,-50%) scale(1)' }],
    { duration: ms, easing: mv && typeof mv !== 'function' && mv.easing ? mv.easing : 'cubic-bezier(.22,.8,.3,1)' });
}
/** How long a move takes to land in the current style: a dropped piece starts where it was let go, so it travels no distance */
function moveMs(m: Move, dropped: boolean) {
  const dist = dropped ? 0 : Math.hypot(FILES.indexOf(m.from[0]!) - FILES.indexOf(m.to[0]!), Number(m.from[1]) - Number(m.to[1]));
  return Math.round((170 + dist * 28) * 100 / S.cfg.speed * curAnim().durationScale);
}
/* when the move animateMove just played lands, for the moment effects; the callers that play live moves reset it first, so a
   review step or a style replay can't leave a stale time behind */
let landMs = 0;
function animateMove(m: Move) {
  const dropped = !!drop && Date.now() - drop.t < 500; if (!dropped) drop = null;   // a stale drop (say, after the promotion dialog) is ignored
  const ms = landMs = moveMs(m, dropped);
  if (m.captured && S.cfg.capfx) {
    const at = m.isEnPassant() ? m.to[0]! + m.from[1]! : m.to, g = geo(m.from, m.to);
    if (g) ghost(sqEl(at), other(m.color), m.captured, part(curAnim(), 'capture'), g.ctx, ms + 160);
  }
  // a square with a premove on it shows your waiting piece, so a move landing there must not slide that one in
  if (!S.premoves.some(p => p.to === m.to)) slide(m.from, m.to, ms, dropped);
  drop = null;
  fxMove = { moves: [{ from: m.from, to: m.to }], ms };
  if (m.isKingsideCastle()) fxMove.moves.push({ from: 'h' + m.from[1] as Square, to: 'f' + m.from[1] as Square });
  if (m.isQueensideCastle()) fxMove.moves.push({ from: 'a' + m.from[1] as Square, to: 'd' + m.from[1] as Square });
  if (m.isKingsideCastle()) slide('h' + m.from[1], 'f' + m.from[1], ms + 60);
  if (m.isQueensideCastle()) slide('a' + m.from[1], 'd' + m.from[1], ms + 60);
  if (m.promotion) sqEl(m.to)?.querySelector('.pc:not(.ghost)')?.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.8) drop-shadow(0 0 8px gold)' }, { filter: 'brightness(1)' }], { duration: 500, delay: ms });
}

export function statusText(): string {
  if (S.over) return S.overText;
  const g = S.game, chk = g.inCheck() ? 'Check! ' : '';
  return S.mode === 'online' ? onlineStatus() : S.mode === 'lichess' ? liStatus() : S.mode === 'puzzle' ? pzStatus() : S.mode === 'local' ? chk + cname(g.turn()) + ' to move'
    : !S.ready ? (S.slowLoad ? 'Loading Stockfish (about 1 MB)…' : 'Loading engine…') : g.turn() === S.me ? chk + 'Your move' : 'Stockfish to move';
}
export function plateStat(c: Color, toMove: Color) {
  if (S.over || S.viewPly !== null) return S.viewPly !== null && c === (S.flipped ? 'w' : 'b') ? 'reviewing' : '';
  if (S.mode === 'ai' && c !== S.me && (S.searching === 'move' && !S.stale || delaying())) return 'thinking…';
  if (toMove === c && S.game.inCheck()) return 'check';
  return '';
}
export function plateName(c: Color) {
  if (S.mode === 'ai') return c === S.me ? 'You' : 'Stockfish · ' + levelLabel(S.lvl);
  if (S.mode === 'lichess') return liName(c);
  if (S.mode === 'puzzle') return c === pz.my ? 'You' : 'Opponent';
  const d = S.mode === 'online' ? net.game : null;
  if (d?.[c]) return nm(d[c]) + (d.ranked ? ' (' + num(c === 'w' ? d.wr : d.br, ELO0) + ')' : '');
  return cname(c);
}
export const undoOff = () => cur() === 0 || (S.mode === 'ai' && !S.ready);
export const hintOff = () => S.over || !S.ready || S.viewPly !== null || (S.mode === 'ai' && S.game.turn() !== S.me);

export function tryMove(from: Square, to: Square, animate: boolean) {
  const ms = S.game.moves({ square: from, verbose: true }).filter(m => m.to === to);
  if (!ms.length) return false;
  if (ms.some(m => m.promotion)) { askPromo(from, to, animate); return true; }
  const r = play(S.game, { from, to }); autoHide(); after(animate ? r : null, r); return true;
}
/* ---------- premoves (vs Stockfish and online): queued on the opponent's turn, played one per turn when it comes back ---------- */
/** The colour that may queue premoves right now, or null. */
export function premoveSide(): Color | null {
  if (S.viewPly !== null || S.over) return null;
  if (S.mode === 'ai') return S.ready && S.game.turn() !== S.me ? S.me : null;
  if (S.mode === 'lichess') return liLive() && li.state && S.game.turn() !== li.my ? li.my : null;
  const d = S.mode === 'online' ? net.game : null;
  return d && net.my && d.w && d.b && !d.result && S.game.turn() !== net.my ? net.my : null;
}
/** The pieces as they'll stand once the queued premoves are played. */
export const prePieces = () => withPremoves(piecesOf(S.game), S.premoves);
export function preTargets(from: Square) {
  const c = premoveSide(); if (!c) return [];
  const home = c === 'w' ? '1' : '8', moved = (s: string) => S.premoves.some(p => p.from === s);
  const r = S.game.getCastlingRights(c), king = moved('e' + home);
  return premoveTargets(prePieces(), from, { k: r.k && !king && !moved('h' + home), q: r.q && !king && !moved('a' + home) });
}
let planId = 0;
/* keep what just left for a moment so the overlay (Plan.tsx) can animate it out */
function bury(items: Omit<Gone, 'id'>[]) {
  if (!items.length || !mo('planfx')) return;
  for (const x of items) if (x.mark) fxBurst(x.mark.to, 'mote', 6, markCol(x.mark.c));   // a mark glitching away lets off a few motes
  const g = items.map(x => ({ ...x, id: ++planId }));
  S.gone.push(...g);
  setTimeout(() => { S.gone = S.gone.filter(x => !g.includes(x)); emit(); }, 520);
}
const cancelAll = () => { bury(S.premoves.map((p, i) => ({ how: 'cancel' as const, pre: p, n: i + 1 }))); S.premoves = []; };
/** Drop the arrows and circles (a move, a left-click, a step through review). */
function dropMarks() { bury(S.marks.map(m => ({ how: 'out' as const, mark: m }))); S.marks = []; S.drawing = null; }
export function addPremove(from: Square, to: Square) {
  if (!preTargets(from).includes(to)) return false;
  S.premoves.push({ from, to, id: ++planId }); S.sel = null; autoHide(); emit(); return true;
}
export function clearPremoves() { if (!S.premoves.length) return; cancelAll(); S.sel = null; emit(); }
let preT = 0;
/* play the next premove once it's our turn; an illegal one throws away the whole queue */
function runPremove() {
  clearTimeout(preT);
  if (!S.premoves.length) return;
  preT = window.setTimeout(() => {
    if (!S.premoves.length || !canMove()) return;
    const p = S.premoves[0]!;
    const m = S.game.moves({ square: p.from, verbose: true }).find(x => x.to === p.to && (!x.promotion || x.promotion === 'q'));
    if (!m) { cancelAll(); render(); return; }
    S.premoves.shift(); bury([{ how: 'fire', pre: p, n: 1 }]);
    // no slide: the piece is already standing on its square as a ghost; Plan.tsx flashes it solid
    after(null, play(S.game, { from: p.from, to: p.to, promotion: m.promotion }));
  }, 30);
}
function resetPlan() { clearTimeout(preT); S.premoves = []; S.marks = []; S.drawing = null; S.gone = []; }
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.defaultPrevented || !S.premoves.length || S.newOpen || S.cmdOpen || S.dlgOpen || S.menuOpen) return;
  clearPremoves();
});

/* ---------- arrows and circles for planning: right-click (or draw mode on touch screens) ---------- */
export function toggleMark(m: Mark) {
  const i = S.marks.findIndex(x => x.from === m.from && x.to === m.to), old = S.marks[i];
  m = { ...m, id: ++planId };
  if (old) bury([{ how: 'out', mark: old }]);
  if (!old || old.c !== m.c) fxBurst(m.to, 'spark', 9, markCol(m.c));   // a puff of sparks where an arrow lands or a circle snaps shut
  if (!old) S.marks.push(m);
  else if (old.c === m.c) S.marks.splice(i, 1);
  else S.marks[i] = m;
  emit();
}
export function clearMarks() { if (!S.marks.length) return; dropMarks(); emit(); }
export function setDrawMode(v: boolean) { S.drawMode = v; S.sel = null; emit(); }

function askPromo(from: Square, to: Square, animate: boolean) {
  S.pendingPromo = { from, to, animate };
  openDlg({ kind: 'promo', title: 'Promote your pawn', desc: 'Choose the piece it becomes. Esc cancels the move.', color: side() });
}
let flipTimer = 0;
/** A live move was just played. anim: the move to slide in (null when it isn't animated: a premove, some drops); played: the
    move itself, for the moment effects, which play either way. */
function after(anim: Anim, played: Anim = anim) {
  dropMarks();   // a move clears the arrows and circles
  landMs = 0;
  if (S.mode === 'puzzle') {
    S.viewPly = null; S.sel = null; S.hintMove = null; render(anim);
    if (played) { noteMove(played); if (played.color === pz.my) pzMoved(played); }
    return;
  }
  if (S.mode === 'lichess') {
    S.viewPly = null; S.sel = null; render(anim);
    if (played) { noteMove(played); void liSend(uciOf(played)); }
    return;
  }
  if (S.mode === 'online' && !net.applying) { S.viewPly = null; S.sel = null; checkOver(); render(anim); if (played) noteMove(played); void push(); return; }
  S.viewPly = null; S.sel = null; S.hintMove = null; S.hintTxt = '';
  checkOver(); render(anim); if (played) noteMove(played);
  if (S.mode === 'local' && S.autoFlip && !S.over) {
    clearTimeout(flipTimer);
    const want = S.game.turn() === 'b';
    if (want !== S.flipped) flipTimer = window.setTimeout(() => turnBoard(want), mo('turnfx') ? 520 : 0);
  }
  if (S.mode === 'ai' && !S.over && S.game.turn() !== S.me) search('move');
  else runPremove();
}
function turnBoard(want: boolean) {
  const fr = dom.board?.parentElement;
  if (!mo('turnfx') || !fr) { S.flipped = want; render(); return; }
  fr.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(90deg) scale(.92)' }], { duration: 180, easing: 'ease-in' }).onfinish = () => {
    S.flipped = want; render();
    fr.animate([{ transform: 'rotate(-90deg) scale(.92)' }, { transform: 'rotate(0)' }], { duration: 200, easing: 'ease-out' });
  };
}
let overKey = '';
function checkOver() {
  let winner: Color | null = null, p: string;
  const g = S.game, d = S.mode === 'online' ? net.game : null;
  // Lichess alone ends its games: chess.js would call a repetition a draw that Lichess leaves open
  const end = S.mode === 'lichess' ? li.state && lc.resultOf(li.state, g) : d?.result ? d : null;
  if (end) {
    if (end.result === 'aborted') { S.over = true; S.overText = 'Game aborted'; clearTimeout(preT); S.premoves = []; return; }
    winner = end.result === '1-0' ? 'w' : end.result === '0-1' ? 'b' : null;
    p = end.reason ? end.reason[0]!.toUpperCase() + end.reason.slice(1) : 'Game over';
  } else if (S.mode !== 'lichess' && g.isGameOver()) {
    if (g.isCheckmate()) { winner = g.turn() === 'w' ? 'b' : 'w'; p = 'Checkmate'; }
    else p = g.isStalemate() ? 'Stalemate' : g.isThreefoldRepetition() ? 'Threefold repetition' : g.isInsufficientMaterial() ? 'Insufficient material' : '50-move rule';
  } else return;
  S.over = true; clearTimeout(preT); S.premoves = [];
  const t = !winner ? 'Draw' : S.mode === 'local' ? cname(winner) + ' wins!' : S.mode === 'online' ? (net.my ? (winner === net.my ? 'You win!' : 'You lost') : cname(winner) + ' wins')
    : S.mode === 'lichess' ? (winner === li.my ? 'You win!' : 'You lost') : winner === S.me ? 'You win!' : 'Stockfish wins';
  if (winner) S.evalCp = winner === 'w' ? 2000 : -2000;
  S.overText = t + ' — ' + p.toLowerCase();
  const key = S.mode + (net.gid ?? '') + (li.gid ?? '') + ':' + g.history().length + t;
  if (key === overKey) return; overKey = key;
  let extra = '';
  if (d) { const dl = ratingDelta(d); if (dl !== null) extra = ' · rating ' + (dl >= 0 ? '+' : '') + dl; }
  const again: DlgAction = S.mode === 'lichess' ? { v: 'liagain', label: 'Play again', pri: true }
    : S.mode !== 'online' ? { v: 'new', label: 'Play again', pri: true }
    : d && net.my && (d.kind === 'quick' || d.kind === 'ranked') ? { v: 'again', label: 'Play again', pri: true } : { v: 'menu', label: 'Back to menu', pri: true };
  const desc = p + ' after ' + Math.ceil(g.history().length / 2) + ' moves' + extra;
  setTimeout(() => { if (S.over && overKey === key) openDlg({ kind: 'over', title: t, desc: desc + (S.mode === 'lichess' ? ratingText(li.ratingDiff) : ''), actions: [again, { v: 'review', label: 'Review game' }, { v: 'close', label: 'View board' }] }); }, 600);
}
let introPending = false;
export function newGame() {
  stopAll(); clearTimeout(flipTimer); resetPlan(); S.game = new Chess(); S.over = false; S.viewPly = null; S.sel = null; S.hintMove = null; S.evalCp = 0;
  S.me = S.mode === 'local' ? 'w' : S.choice === 'r' ? (Math.random() < .5 ? 'w' : 'b') : S.choice;
  S.flipped = S.mode === 'ai' && S.me === 'b'; closeDlg(); S.hintTxt = '';
  send('ucinewgame'); render();
  if (mo('intro')) { if (dom.board) intro(); else introPending = true; }
  if (S.mode === 'ai' && S.ready && S.me === 'b') search('move');
}
function intro() {
  const p = part(curAnim(), 'intro'), sq = dom.board?.querySelector<HTMLElement>('.sq')?.offsetWidth ?? 60, ctx = moveCtx(0, 0, sq);
  dom.board?.querySelectorAll<HTMLElement>('.pc').forEach((pc, i) => runPart(pc, p, ctx, 300, { delay: (i % 16) * 18, fill: 'backwards' }));
}
/** The board mounted: play an intro that was asked for before it existed. */
export function boardMounted() { if (introPending) { introPending = false; intro(); } }

/* switch what you're playing. Only the New game dialog (and page load) call this, so a mode never changes by accident.
   resume: when going online, reopen the online game you were last in. */
export function setMode(m: Mode, resume = false) {
  const was = S.mode; S.mode = m; save();
  if (m !== 'online' && S.tab === 'online') S.tab = 'moves';
  if (m !== 'lichess') liLeave();
  if (m !== 'puzzle') pzStop();
  if (m === 'online') {
    stopAll(); clearTimeout(flipTimer); if (was !== 'online') resetBoard(); S.hintTxt = '';
    void netInit(); if (resume && net.ok && !net.gid && net.saved) openGame(net.saved);
    emit(); return;
  }
  if (net.gid) { net.saved = net.gid; closeGame(true); }
  if (net.queue) stopQueue(false);
  if (m === 'lichess') {
    stopAll(); clearTimeout(flipTimer); if (was !== 'lichess') resetBoard(); S.hintTxt = '';
    if (resume) void liResume();
    emit(); return;
  }
  if (m === 'puzzle') {
    stopAll(); clearTimeout(flipTimer); S.hintTxt = '';
    pzPerm();
    if (resume) pzLoad(pzSaved.id ? { id: pzSaved.id, daily: pzSaved.daily } : 'daily');
    emit(); return;
  }
  newGame();
}
/* the mode button on the board and the card at the top of the menu say what you're playing */
export function modeLabel() {
  const d = net.game;
  if (S.mode === 'lichess') return liLabel();
  if (S.mode === 'puzzle') return 'Puzzle' + (pz.daily ? ' · daily' : pz.p ? ' · ' + pz.p.puzzle.rating : '');
  return S.mode === 'ai' ? 'vs Stockfish · ' + levelLabel(S.lvl) : S.mode === 'local' ? 'Pass & play'
    : net.queue ? 'Online · finding ' + (net.queue.kind === 'ranked' ? 'ranked' : 'quick') + ' game…'
    : d ? 'Online · ' + (d.kind === 'ranked' ? 'Ranked' : d.kind === 'quick' ? 'Quick play' : d.name || 'Lobby') : 'Online';
}

/* ---------- online: quick play, ranked, lobbies (Firebase Anonymous Auth + Firestore) ---------- */
const okUci = (x: unknown): x is string => typeof x === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(x);
const uciOf = (m: Move) => m.from + m.to + (m.promotion ?? '');
const fromUci = (x: string) => ({ from: x.slice(0, 2), to: x.slice(2, 4), promotion: x[4] });
const idOk = (x: unknown): x is string => typeof x === 'string' && /^[A-Za-z0-9_\-.~:@+]{1,120}$/.test(x);
export const num = (v: unknown, d: number): number => typeof v === 'number' && isFinite(v) ? v : d;
const ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => ALPH[Math.floor(Math.random() * ALPH.length)]).join('');
export const nm = (id: string | null | undefined) => !id ? 'Open seat' : id === net.uid ? 'You' : (net.names[id] || 'Player');
export const mmss = (ms: number) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const errCode = (e: unknown) => (e && typeof e === 'object' && 'code' in e && typeof e.code === 'string') ? e.code : '';
export function oMsg(t: string) { net.msg = t; emit(); }
function saveGid(id: string | null) { try { if (id) localStorage.setItem('sf-chess-game', id); else localStorage.removeItem('sf-chess-game'); } catch { /* storage blocked */ } }
const dbOf = () => { if (!net.db || !net.uid) throw new Error('Not connected'); return { db: net.db, uid: net.uid }; };

export async function needNames(ids: (string | null | undefined)[]) {
  const miss = [...new Set(ids)].filter((i): i is string => idOk(i) && i !== net.uid && !(i in net.names));
  const db = net.db;
  if (!miss.length || !db) return;
  miss.forEach(i => { net.names[i] = ''; });
  await Promise.all(miss.map(async i => {
    try { const s = await db.doc<PlayerDoc>('players/' + i).get(); const n = s.exists && s.data()?.name; net.names[i] = typeof n === 'string' ? n.slice(0, 24) : ''; } catch { /* keep "Player" */ }
  }));
  emit();
}
const cleanName = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
export async function saveName(v: string) {
  const name = cleanName(v);
  if (!name) return oMsg('Enter a nickname (up to 24 characters).');
  try {
    const { db, uid } = dbOf();
    await db.doc<PlayerDoc>('players/' + uid).set({ name, created: Date.now() }, { merge: true });
    net.myName = name; net.renaming = false; net.msg = ''; emit();
  } catch { oMsg('Could not save your nickname.'); }
}

// an unconfigured copy of the app can still use the local emulators
function fbConfig() {
  return new URLSearchParams(location.search).has('emulator') && !FIREBASE_CONFIG.apiKey ? { apiKey: 'demo-key', projectId: 'demo-chess', authDomain: 'localhost' } : FIREBASE_CONFIG;
}

export async function netInit() {
  if (net.started) return; net.started = true; net.msg = 'Connecting…'; emit();
  const cfg = fbConfig();
  if (!cfg.apiKey || !cfg.projectId) { net.msg = 'Online play is not set up yet: add your Firebase config to src/firebase-config.ts (see README).'; return emit(); }
  let db: Db, uid: string;
  try { const m = await import('./online-db'); ({ db, uid, google: net.google } = await m.connect(cfg)); net.uid = uid; fb = m; }
  catch (e) { net.started = false; net.msg = 'Could not connect to the game server' + (errCode(e) ? ' (' + errCode(e) + ')' : '') + '. Check your connection, then open Online again.'; return emit(); }
  net.db = db;
  net.ok = true; net.msg = '';
  remember(GOOGLE, net.google ? '1' : null);
  if (net.google) styleConnect(db, uid);
  liAccountSync();
  db.doc<PlayerDoc>('players/' + uid).onSnapshot(s => {
    const n = s.exists && s.data()?.name; net.myName = typeof n === 'string' && n ? n : null; net.nameLoaded = true; emit();
  }, () => { net.nameLoaded = true; emit(); });
  db.collection<GameDoc>('games').where('result', '==', '').limit(150).onSnapshot(s => {
    net.all = s.docs.filter(d => d.exists).map(d => d.data()).filter((d): d is GameDoc => !!d && idOk(d.id));
    emit();
  }, () => oMsg('Could not load games.'));
  db.collection<RatingDoc>('ratings').orderBy('rating', 'desc').limit(15).onSnapshot(s => {
    net.board = s.docs.filter(d => d.exists).map(d => d.data()).filter((d): d is RatingDoc => !!d && idOk(d.uid));
    emit();
  }, () => {});
  db.doc<RatingDoc>('ratings/' + uid).onSnapshot(s => {
    net.rating = s.exists ? s.data() ?? null : null; net.ratingLoaded = true;
    if (net.game) void applyRating(net.game); emit();
  }, () => { net.ratingLoaded = true; });
  db.doc<QueueDoc>('queue/' + uid).onSnapshot(s => {
    const q = s.exists ? s.data() : undefined;
    if (q && idOk(q.game) && q.game !== net.gid) { stopQueue(true); openGame(q.game); }
  }, () => {});
  if (net.saved && S.mode === 'online') openGame(net.saved);
  emit();
}
export const myRating = () => num(net.rating?.rating, ELO0);

/* ----- account: an optional Google sign-in on top of the anonymous one ----- */
let fb: typeof import('./online-db') | null = null;
const ACCOUNT = 'sf-chess-account';   // carried across the reload that follows signing in or out
function reloadAs(why: 'signin' | 'signout') {
  saveGid(null);   // the open game may belong to the player we just stopped being
  try { sessionStorage.setItem(ACCOUNT, why); } catch { /* storage blocked */ }
  location.reload();
}
export function accountSignIn() {
  // reloading would lose an unfinished game
  guard('signin', () => {
    // nothing may be awaited before this: the pop-up has to open from the click itself
    fb?.signInGoogle().then(() => { remember(GOOGLE, '1'); remember(STYLE_DIRTY, null); remember(LI_PENDING, 'signin'); reloadAs('signin'); }, (e: unknown) => {
      const code = errCode(e);
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
      oMsg(code === 'auth/popup-blocked' ? 'Your browser blocked the Google window. Allow pop-ups and try again.'
        : 'Could not sign in' + (code ? ' (' + code + ')' : '') + '.');
    });
  });
}
export function accountSignOut() {
  guard('signout', () => {
    fb?.signOutAccount().then(() => { lc.forgetHere(); remember(LI_PENDING, null); remember(GOOGLE, null); remember(STYLE_DIRTY, null); reloadAs('signout'); }, () => oMsg('Could not sign out.'));
  });
}
/** After that reload, show Online again. */
function accountBoot() {
  let why = '';
  try { why = sessionStorage.getItem(ACCOUNT) ?? ''; sessionStorage.removeItem(ACCOUNT); } catch { /* storage blocked */ }
  if (why) openNew('online');
}

/* ----- matchmaking ----- */
export async function joinQueue(kind: QueueKind) {
  if (!net.ok || !net.canWrite || net.queue) return;
  const { db, uid } = dbOf();
  closeGame(); resetBoard();
  net.queue = { kind, since: Date.now() }; net.msg = ''; emit();
  try {
    await db.doc<QueueDoc>('queue/' + uid).set({ uid, kind, rating: myRating(), joined: Date.now(), game: '' });
  } catch (e) { net.queue = null; return oMsg('Could not join the queue' + (errCode(e) === 'permission-denied' ? ': permission denied (check the Firestore rules).' : '.')); }
  net.qUnsub = db.collection<QueueDoc>('queue').where('kind', '==', kind).limit(100).onSnapshot(s => {
    net.qList = s.docs.filter(d => d.exists).map(d => d.data()).filter((q): q is QueueDoc => !!q && idOk(q.uid)); emit(); void mmTick();
  }, () => {});
  net.qTimer = window.setInterval(() => {
    if (net.queue) emit();
    if (++net.tick % 4 === 0) void mmTick();
  }, 1000);
}
export function stopQueue(_keepDoc: boolean) {
  clearInterval(net.qTimer); net.qUnsub?.(); net.qUnsub = null; net.qList = [];
  if (net.db && net.uid) net.db.doc('queue/' + net.uid).delete().catch(() => {});
  net.queue = null; emit();
}
let mmBusy = false;
async function mmTick() {
  if (!net.queue || mmBusy) return;
  const { db, uid } = dbOf();
  const now = Date.now(), kind = net.queue.kind, mine = net.qList.find(q => q.uid === uid);
  if (!mine || mine.game) return;
  const wait = (now - net.queue.since) / 1000, win = kind === 'ranked' ? 100 + wait * 10 : Infinity, r0 = myRating();
  const cands = net.qList.filter(q => q.uid !== uid && !q.game && now - num(q.joined, 0) < STALE_Q && Math.abs(num(q.rating, ELO0) - r0) <= win)
    .sort((a, b) => num(a.joined, 0) - num(b.joined, 0));
  const them = cands[0];
  if (!them) return;
  mmBusy = true;
  try {
    // Atomically: both queue entries still waiting → create the game and mark both entries.
    // If the other player is paired by someone else at the same moment, Firestore retries/aborts the transaction.
    const id = newCode();
    const myQ = db.doc<QueueDoc>('queue/' + uid), theirQ = db.doc<QueueDoc>('queue/' + them.uid), gRef = db.doc<GameDoc>('games/' + id);
    const paired = await db.transaction(async tx => {
      const [a, b, g] = [await tx.get(myQ), await tx.get(theirQ), await tx.get(gRef)];
      const A = a.data(), B = b.data();
      if (!a.exists || !b.exists || g.exists || !net.queue || !A || !B) return false;
      if (A.game || B.game || B.kind !== kind) return false;
      const white = Math.random() < .5 ? uid : B.uid, black = white === uid ? B.uid : uid;
      const rA = r0, rB = num(B.rating, ELO0), t = Date.now();
      tx.set(gRef, {
        id, kind, ranked: kind === 'ranked', w: white, b: black, wr: white === uid ? rA : rB, br: black === uid ? rA : rB,
        moves: [], result: '', reason: '', draw: '', open: false, private: false, name: '', host: uid, created: t, updated: t, rated: {},
      });
      tx.update(theirQ, { game: id });
      tx.update(myQ, { game: id });
      return true;
    });
    if (paired) { stopQueue(false); if (net.gid !== id) openGame(id); }
  } catch { /* try again on the next tick */ } finally { mmBusy = false; }
}

/* ----- lobbies ----- */
export async function createLobby(opts: { name: string; color: string; priv: boolean }) {
  if (!net.ok || !net.canWrite) return;
  const { db, uid } = dbOf();
  const name = opts.name.trim().slice(0, 40) || 'Casual game';
  let c = opts.color; if (c === 'r') c = Math.random() < .5 ? 'w' : 'b';
  const id = newCode(), t = Date.now();
  try {
    await db.doc<GameDoc>('games/' + id).set({
      id, kind: 'lobby', ranked: false, w: c === 'w' ? uid : '', b: c === 'b' ? uid : '', wr: 0, br: 0,
      moves: [], result: '', reason: '', draw: '', open: true, private: opts.priv, name, host: uid, created: t, updated: t, rated: {},
    });
    openGame(id);
  } catch (e) { oMsg('Could not create the lobby' + (errCode(e) ? ' (' + errCode(e) + ').' : '.')); }
}
export async function joinGame(raw: string | undefined) {
  const id = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!idOk(id)) return oMsg('Enter a 6-character game code.');
  if (!net.ok) return;
  const { db, uid } = dbOf();
  const ref = db.doc<GameDoc>('games/' + id);
  try {
    // Take the empty seat atomically; a full or finished game opens for watching.
    const found = await db.transaction(async tx => {
      const s = await tx.get(ref), d = s.data();
      if (!s.exists || !d) return false;
      if (d.w === uid || d.b === uid || !d.open || d.result) return true;
      const t = Date.now();
      if (!d.w) tx.update(ref, { w: uid, open: false, updated: t });
      else if (!d.b) tx.update(ref, { b: uid, open: false, updated: t });
      return true;
    });
    if (!found) return oMsg('No game with code ' + id + '.');
    openGame(id);
  } catch { oMsg('Could not join that game.'); }
}

/* ----- an open game ----- */
export function openGame(id: string) {
  if (!idOk(id) || !net.ok || !net.db || S.mode !== 'online') return;   // a late reply must not take over another board
  if (net.queue) stopQueue(false);
  closeGame(true);
  net.gid = id; net.first = true; net.msg = ''; saveGid(id);
  resetBoard();
  net.ref = net.db.doc<GameDoc>('games/' + id);
  const loadTimer = setTimeout(() => { if (!net.game && net.gid === id) oMsg('Still loading this game…'); }, 10000);
  net.unsubG = net.ref.onSnapshot(s => { clearTimeout(loadTimer); applyGame(s); }, () => { clearTimeout(loadTimer); oMsg('Lost the connection to this game.'); });
  emit();
}
export function closeGame(keepSaved = false) {
  net.unsubG?.(); net.unsubG = null;
  net.ref = null; net.game = null; net.gid = null; net.my = null;
  if (!keepSaved) saveGid(null);
}
export function resetBoard() {
  resetPlan(); S.game = new Chess(); S.over = false; S.viewPly = null; S.sel = null; S.hintMove = null; S.me = 'w'; S.flipped = false;
  closeDlg(); render();
}
function applyGame(snap: Snap<GameDoc>) {
  if (!snap.exists) { if (net.gid) { closeGame(); resetBoard(); oMsg('That game no longer exists.'); } return; }
  const d = snap.data(); if (!d || d.id !== net.gid) return;
  net.game = d;
  net.my = d.w === net.uid ? 'w' : d.b === net.uid ? 'b' : null;
  S.me = net.my ?? 'w';
  if (net.first) { net.first = false; S.flipped = net.my === 'b'; }
  void needNames([d.w, d.b]);
  const mv = (Array.isArray(d.moves) ? d.moves : []).filter(okUci).slice(0, 1200);
  const cur = S.game.history({ verbose: true }).map(uciOf);
  net.applying = true;
  try {
    const same = mv.length === cur.length && mv.every((x, i) => x === cur[i]);
    if (!same) {
      let r: Move | null = null;
      const lastUci = mv[mv.length - 1];
      if (lastUci && mv.length === cur.length + 1 && cur.every((x, i) => x === mv[i])) r = play(S.game, fromUci(lastUci));
      if (!r) { const g = new Chess(); for (const x of mv) if (!play(g, fromUci(x))) break; S.game = g; resetPlan(); }
      S.over = false; S.viewPly = null; S.sel = null; S.hintMove = null; dropMarks();
      checkOver(); landMs = 0; render(r); if (r) noteMove(r);
      runPremove();
    } else { checkOver(); emit(); }
  } finally { net.applying = false; }
  void applyRating(d);
}
async function push() {
  const ref = net.ref;
  if (!ref || !net.game) return;
  const g = S.game, mv = g.history({ verbose: true }).map(uciOf);
  let result: Result = '', reason = '';
  if (g.isCheckmate()) { result = g.turn() === 'w' ? '0-1' : '1-0'; reason = 'checkmate'; }
  else if (g.isStalemate()) { result = '1/2-1/2'; reason = 'stalemate'; }
  else if (g.isThreefoldRepetition()) { result = '1/2-1/2'; reason = 'repetition'; }
  else if (g.isInsufficientMaterial()) { result = '1/2-1/2'; reason = 'insufficient material'; }
  else if (g.isDraw()) { result = '1/2-1/2'; reason = '50-move rule'; }
  net.busy = true; emit();
  try {
    await ref.update({ moves: mv, result, reason, draw: '', updated: Date.now() });
  } catch {
    oMsg('Your move could not be saved. Reloading the game…');
    ref.get().then(applyGame, () => {});
  } finally { net.busy = false; emit(); }
}
export async function setResult(result: Result, reason: string) {
  if (!net.ref) return;
  try { await net.ref.update({ result, reason, draw: '', open: false, updated: Date.now() }); } catch { oMsg('Could not update the game.'); }
}
export async function setDraw(v: GameDoc['draw']) { if (!net.ref) return; try { await net.ref.update({ draw: v }); } catch { /* ignore */ } }
export const winFor = (c: Color): Result => c === 'w' ? '1-0' : '0-1';
export const other = (c: Color): Color => c === 'w' ? 'b' : 'w';
export function ratingDelta(d: GameDoc): number | null {
  if (!d.ranked || !net.my || !d.result || d.result === 'aborted') return null;
  const mine = num(net.my === 'w' ? d.wr : d.br, ELO0), opp = num(net.my === 'w' ? d.br : d.wr, ELO0);
  const s = d.result === '1/2-1/2' ? .5 : d.result === winFor(net.my) ? 1 : 0;
  return Math.round(32 * (s - 1 / (1 + 10 ** ((opp - mine) / 400))));
}
async function applyRating(d: GameDoc) {
  if (!net.ratingLoaded || !net.my || !net.ref) return;
  const delta = ratingDelta(d);
  if (delta === null || d.rated?.[net.my] || net.rated[d.id]) return;
  net.rated[d.id] = true;
  const s = d.result === '1/2-1/2' ? .5 : d.result === winFor(net.my) ? 1 : 0;
  const cur = net.rating, { db, uid } = dbOf();
  try {
    await db.doc<RatingDoc>('ratings/' + uid).set({
      uid, rating: num(cur?.rating, ELO0) + delta, games: num(cur?.games, 0) + 1,
      wins: num(cur?.wins, 0) + (s === 1 ? 1 : 0), losses: num(cur?.losses, 0) + (s === 0 ? 1 : 0), draws: num(cur?.draws, 0) + (s === .5 ? 1 : 0), updated: Date.now(),
    });
    await net.ref.update({ ['rated.' + net.my]: true });   // dotted path: don't overwrite the other player's flag
  } catch { net.rated[d.id] = false; }
}
const onlineCanMove = () => { const d = net.game; return !!(d && net.my && d.w && d.b && !d.result && S.game.turn() === net.my && !net.busy); };
function onlineStatus() {
  const d = net.game;
  if (net.queue) return 'Finding an opponent…';
  if (!d) return net.gid ? 'Loading game…' : 'Play online';
  if (!d.w || !d.b) return 'Waiting for an opponent…';
  const chk = S.game.inCheck() ? 'Check! ' : '';
  if (!net.my) return chk + cname(S.game.turn()) + ' to move';
  return S.game.turn() === net.my ? chk + 'Your move' : "Opponent's move";
}
export const moveCount = (g: GameDoc) => Array.isArray(g.moves) ? g.moves.length : 0;
export const needsNick = () => !net.myName || net.renaming;
export function resultText(d: Pick<GameDoc, 'result' | 'reason'>) {
  if (d.result === 'aborted') return 'Game aborted';
  const w = d.result === '1-0' ? 'w' : d.result === '0-1' ? 'b' : null;
  return (w ? cname(w) + ' won' : 'Draw') + (d.reason ? ' by ' + d.reason : '');
}
export function lists() {
  const now = Date.now();
  const mine = net.all.filter(g => (g.w === net.uid || g.b === net.uid) && g.id !== net.gid);
  const lobbies = net.all.filter(g => g.open && !g.private && g.kind === 'lobby' && now - num(g.created, 0) < 3 * 3600e3 && g.w !== net.uid && g.b !== net.uid);
  const live = net.all.filter(g => !g.open && g.w && g.b && now - num(g.updated, 0) < 2 * 3600e3 && g.w !== net.uid && g.b !== net.uid).sort((a, b) => num(b.updated, 0) - num(a.updated, 0)).slice(0, 8);
  return { mine, lobbies, live };
}
export function leaveGame() { closeGame(); resetBoard(); }
export function playAgain(kind: QueueKind) { closeGame(); void joinQueue(kind); }
export function cancelLobby() { net.ref?.delete().catch(() => {}); closeGame(); resetBoard(); }
/* things that start or open a game from the New game dialog switch to online first */
export function goOnline(key: string, fn: () => void) { guard(key, () => { closeNew(); if (S.mode !== 'online') setMode('online'); fn(); }); }
export function setOsec(v: OnlineSection) { net.osec = v; emit(); }
export function rename(v: boolean) { net.renaming = v; net.msg = ''; emit(); }
setInterval(() => {
  if (S.mode === 'online' && net.game && !net.game.result && !/INPUT|SELECT/.test(document.activeElement?.tagName ?? '')) emit();
}, 15000);
window.addEventListener('pagehide', () => { if (net.queue && net.db) net.db.doc('queue/' + net.uid).delete().catch(() => {}); });

/* ---------- Lichess: games against Lichess players, beside our own online play (the wire side is lichess.ts) ---------- */
const li = S.li;
// build-time only (for the local fake): a URL parameter here would let a link send the token anywhere
lc.useHost(import.meta.env.VITE_LICHESS_HOST as string | undefined);
export const isTimeChoice = (v: unknown): v is lc.TimeChoice => (lc.TIME_CHOICES as readonly unknown[]).includes(v);
try {
  const s = JSON.parse(localStorage.getItem('sf-chess-li') ?? '{}') as { time?: unknown; rated?: unknown };
  if (isTimeChoice(s.time)) li.time = s.time;
  li.rated = s.rated === true;
} catch { /* defaults */ }
const liSave = () => {
  try { localStorage.setItem('sf-chess-li', JSON.stringify({ time: li.time, rated: li.rated })); } catch { /* storage blocked */ }
  styleChanged();
};
export function liSetTime(t: lc.TimeChoice) { li.time = t; liSave(); emit(); }
export function liSetRated(v: boolean) { li.rated = v; liSave(); emit(); }
const liMsg = (t: string) => { li.msg = t; emit(); };
export function liConnect() {
  // signing in leaves the page, which would lose an unfinished game
  guard('lichess', () => {
    liMsg('');
    lc.beginSignIn().catch(() => liMsg('Could not open Lichess. Check that this browser allows site storage.'));
  });
}
export function liDisconnect() {
  if (li.search) liEndSearch('');
  // remembered in case the account can't be reached now: the next sync removes that copy
  const token = lc.session()?.token;
  if (token) remember(LI_DEAD, token);
  remember(LI_PENDING, null);
  liQueue(async () => {
    const doc = liDoc();
    if (doc) await doc.delete().catch(() => liMsg('Could not remove Lichess from your account.'));
  });
  lc.disconnect()
    .then(() => { li.msg = ''; }, (e: unknown) => {
      li.msg = e instanceof lc.LiError && e.status === 401 ? '' : 'Lichess could not be reached. Remove access at lichess.org/account/oauth/token.';
    })
    .finally(() => { li.me = lc.session(); li.perfs = null; li.perfsAt = 0; pzPerm(); emit(); });
}
/** Fetch the player's ratings, at most every 30 seconds unless `force`d. Failing quietly is fine: they're only shown. */
export function liRatings(force = false) {
  const me = li.me?.id;
  if (!me || (!force && Date.now() - li.perfsAt < 30000)) return;
  li.perfsAt = Date.now();
  lc.perfs().then(p => { if (li.me?.id === me) { li.perfs = p; emit(); } }, () => { li.perfsAt = 0; });
}
/* The account's copy of the Lichess sign-in. localStorage stays the one lichess.ts reads; this only copies it. */
const LI_PENDING = 'sf-chess-li-pending';   // why the next sync happens, kept until one succeeds
const LI_DEAD = 'sf-chess-li-dead';         // a token that no longer works and mustn't come back from the account
const liDoc = () => net.google && net.db && net.uid ? net.db.doc<lc.Session>('lichess/' + net.uid) : null;
// one at a time, so a sync can't put back what a disconnect is removing
let liTail: Promise<unknown> = Promise.resolve();
function liQueue(fn: () => Promise<void>) { liTail = liTail.then(fn).catch(() => {}); }
function liAccountSync() {
  liQueue(async () => {
    const doc = liDoc();
    if (!doc) return;
    try {
      const snap = await doc.get();
      let account = snap.exists ? snap.data() ?? null : null;
      if (account && account.token === recall(LI_DEAD)) { await doc.delete(); account = null; }
      // read the device only now: a connect may have finished while we waited
      const pending = recall(LI_PENDING), device = lc.session();
      const action = lc.syncAction(pending === 'signin' || pending === 'connected' ? pending : 'open', device, account);
      if (action === 'push' && device) await doc.set(device);
      // never swap accounts under a game or a search
      else if (action === 'pull' && account && !li.search && !liLive()) lc.adopt(account);
      remember(LI_PENDING, null);
      li.me = lc.session(); emit();
    } catch { liMsg(lc.session() ? "Lichess is connected here but wasn't saved to your account." : 'Could not check your account for Lichess. Reload to try again.'); }
  });
}
lc.onRejected(token => { remember(LI_DEAD, token); liAccountSync(); });
/** Back from lichess.org: finish signing in and reopen the pane the player left from. */
async function liBoot() {
  const r = await lc.finishSignIn();
  if (r === 'none') return;
  li.me = lc.session();
  li.msg = r === 'ok' ? '' : r === 'denied' ? "Lichess wasn't connected." : 'Could not connect to Lichess. Try again.';
  if (r === 'ok') { remember(LI_PENDING, 'connected'); liAccountSync(); }
  pzPerm();
  openNew(S.mode === 'puzzle' ? 'puzzle' : 'online');
}

// the open requests; liGen moves on whenever a search or game is started or dropped, so late replies do nothing
let liSeekCtl: AbortController | null = null, liEvents: AbortController | null = null, liGame: AbortController | null = null, liGen = 0;
export const liLive = () => !!li.gid && (!li.state || li.state.status === 'started' || li.state.status === 'created');
const liCanMove = () => liLive() && !!li.state && S.game.turn() === li.my && !li.pending;
/** My rating before this game, as Lichess sent it with the game. */
const liRatingBefore = () => li.full?.[li.my === 'w' ? 'white' : 'black'].rating ?? null;
/** "1500 → 1508 (+8)", or just "+8" when the rating before isn't known. */
export function liRatingChange(n: number): string {
  const was = liRatingBefore(), d = (n >= 0 ? '+' : '') + n;
  return was === null ? d : was + ' → ' + (was + n) + ' (' + d + ')';
}
const ratingText = (n: number | null) => n === null ? '' : ' · rating ' + liRatingChange(n);

function liErrText(e: unknown, fallback: string) {
  if (!(e instanceof lc.LiError)) return fallback;
  if (e.status === 401) { li.me = lc.session(); return 'Lichess disconnected. Connect again.'; }
  return e.status === 429 ? lc.limitText(e, Date.now()) : fallback;
}
const liSignedOut = (e: unknown) => e instanceof lc.LiError && e.status === 401;

function liStop() {
  liGen++;
  liSeekCtl?.abort(); liEvents?.abort(); liGame?.abort();
  Object.assign(li, liIdle);
}
/** Drop the game or search and say why, where it will be seen. */
function liLost(msg: string) { liStop(); li.msg = msg; openMenu('moves'); }
/** Switching to another mode. */
function liLeave() {
  const searching = !!li.search;
  liStop(); li.msg = '';
  if (searching) liLate();
}
/** A search was just withdrawn: an opponent may have taken it in that same moment, and that game's clock would be running. */
function liLate() {
  const gen = liGen;
  setTimeout(() => {
    if (gen !== liGen) return;
    lc.playing().then(list => {
      const g = list.find(lc.playable);
      if (!g || gen !== liGen) return;
      if (S.mode === 'lichess') liOpen(g); else liMsg('A Lichess game started as you cancelled. Press Play on Lichess to join it.');
    }, () => {});
  }, 1500);
}

export function liPlay() {
  if (S.mode === 'lichess' && liLive()) { closeNew(); openMenu('moves'); return; }
  guard('lichess', () => {
    closeNew(); li.me = lc.session();
    if (!li.me) { emit(); return; }
    if (S.mode !== 'lichess') setMode('lichess');
    openMenu('moves'); void liSearch();
  });
}
export function liPlayAgain() { void liSearch(); }
async function liSearch() {
  liStop();
  const gen = liGen;
  li.search = { since: Date.now() }; li.msg = '';
  resetBoard();
  try {
    // a game already running on this account comes first: its clock is ticking
    const live = (await lc.playing()).find(lc.playable);
    if (gen !== liGen) return;
    // listen before seeking, or a quick opponent's game start could be missed
    if (live) liOpen(live); else liListen(() => { if (gen === liGen) liSeek(gen); });
  } catch (e) { if (gen === liGen) liEndSearch(liErrText(e, 'Could not reach Lichess.')); }
}
function liSeek(gen: number) {
  const ctl = liSeekCtl = new AbortController(), wanted = () => gen === liGen && !!li.search && !ctl.signal.aborted;
  lc.seek(li.time, li.rated, ctl.signal).then(() => {
    // Lichess closes the seek when someone takes it or when it gives up; give the game start a moment to arrive
    setTimeout(async () => {
      if (!wanted()) return;
      const g = await lc.playing().then(l => l.find(lc.playable), () => undefined);
      if (!wanted()) return;
      if (g) liOpen(g); else liEndSearch('No opponent found.');
    }, 3000);
  }, (e: unknown) => { if (wanted()) liSearchBroke(e, 'Could not search on Lichess.'); });
}
function liEndSearch(msg: string) {
  liGen++; liSeekCtl?.abort(); liEvents?.abort();
  li.search = null; li.msg = msg; render();
}
/** The search broke rather than being withdrawn: someone may have taken it meanwhile (a phone that slept, say). */
function liSearchBroke(e: unknown, msg: string) { liEndSearch(liErrText(e, msg)); if (!liSignedOut(e)) liLate(); }
export function liCancel() { if (!li.search) return; liEndSearch(''); liLate(); }

/** The account's event stream: game starts while searching, and the rating change when a game finishes. */
function liListen(onOpen?: () => void) {
  liEvents?.abort();
  const ctl = liEvents = new AbortController();
  lc.eventStream({ signal: ctl.signal, onOpen, onEvent: liEvent }).then(
    // Lichess keeps one of these per account and closes the older one, so don't fight another tab for it
    () => { if (!ctl.signal.aborted && li.search) liSearchBroke(null, 'Search stopped: this account is searching somewhere else.'); },
    (e: unknown) => {
      if (ctl.signal.aborted) return;
      if (li.search) liSearchBroke(e, 'Lost the connection to Lichess.');
      else if (!liSignedOut(e)) setTimeout(() => { if (liEvents === ctl && liLive()) liListen(); }, 8000);
    });
}
function liEvent(e: lc.LiEvent) {
  if (e.type === 'gameStart') { if (lc.playable(e.game) && (li.search || !li.gid)) liOpen(e.game); }
  else if (e.type === 'gameFinish' && e.game.gameId === li.gid) {
    li.ratingDiff = e.game.ratingDiff ?? null; liEvents?.abort();
    if (S.dlg?.kind === 'over' && li.ratingDiff !== null && !S.dlg.desc.includes(' · rating ')) S.dlg = { ...S.dlg, desc: S.dlg.desc + ratingText(li.ratingDiff) };
    // Lichess can take a moment to file the new rating under the account
    if (e.game.ratingDiff !== undefined) setTimeout(() => liRatings(true), 2000);
    emit();
  }
}

function liOpen(g: lc.LiGameInfo) {
  liGen++;
  liSeekCtl?.abort(); liGame?.abort();
  Object.assign(li, liIdle, { gid: g.gameId, my: g.color === 'black' ? 'b' : 'w', msg: '' });
  resetBoard(); S.me = li.my; S.flipped = li.my === 'b';
  if (!liEvents || liEvents.signal.aborted) liListen();
  render();
  void liFollow(g.gameId);
}
async function liResume() {
  if (!li.me) return;
  const gen = ++liGen;
  try {
    const g = (await lc.playing()).find(lc.playable);
    if (g && gen === liGen && S.mode === 'lichess') liOpen(g);
  } catch (e) { if (gen === liGen) liMsg(liErrText(e, 'Could not reach Lichess.')); }
}
/** Follow one game, reconnecting until it's over. Every connection starts with the whole game, so it resyncs itself. */
async function liFollow(id: string) {
  const ctl = liGame = new AbortController();
  let wait = 1000;
  while (!ctl.signal.aborted) {
    try {
      await lc.gameStream(id, { signal: ctl.signal, onEvent: e => { wait = 1000; liGameEvent(e); } });
    } catch (e) {
      if (ctl.signal.aborted) return;
      if (liSignedOut(e) || e instanceof lc.LiError && e.status === 404) { liLost(liErrText(e, 'That game is no longer on Lichess.')); return; }
    }
    if (ctl.signal.aborted || !liLive()) return;
    await new Promise(r => setTimeout(r, wait));
    wait = Math.min(wait * 2, 15000);
  }
}
function liGameEvent(e: lc.LiGameEvent) {
  if (e.type === 'gameFull') { li.full = e; liApply(e.state); }
  else if (e.type === 'gameState') liApply(e);
  else if (e.type === 'opponentGone') {
    li.claimAt = e.gone && e.claimWinInSeconds !== undefined ? Date.now() + e.claimWinInSeconds * 1000 : null;
    emit();
  }
}
function liApply(s: lc.LiState) {
  const theirs = (x: lc.LiState | null) => !!(li.my === 'w' ? x?.btakeback : x?.wtakeback);
  const asked = theirs(s) && !theirs(li.state);
  li.stateAt = lc.clockSince(li.state, li.stateAt, s, Date.now());
  li.state = s;
  if (asked) liAct(lc.declineTakeback);   // take back stays off here: say no, once per request
  liSync(s);
}
/** Make the board show what Lichess says. */
function liSync(s: lc.LiState) {
  const { game, ucis } = lc.replay(s.moves), cur = S.game.history({ verbose: true }).map(uciOf);
  const matches = (n: number) => ucis.length === n && ucis.every((x, i) => x === cur[i]);
  // our move is still on its way: a state without it (a draw offer, say) must not take it off the board
  const waiting = s.status === 'started' && !!li.pending && cur[cur.length - 1] === li.pending && matches(cur.length - 1);
  if (!waiting) li.pending = null;
  if (waiting || matches(cur.length)) { checkOver(); emit(); return; }
  let r: Move | null = null;
  const last = ucis[ucis.length - 1];
  if (last && ucis.length === cur.length + 1 && cur.every((x, i) => x === ucis[i])) r = play(S.game, fromUci(last));
  if (!r) { S.game = game; resetPlan(); }
  S.over = false; S.viewPly = null; S.sel = null; dropMarks();
  checkOver(); landMs = 0; render(r); if (r) noteMove(r);
  runPremove();
}
async function liSend(uci: string) {
  const id = li.gid;
  // the game ended under an open promotion dialog: put the board back
  if (!id || !liLive()) { if (li.state) liSync(li.state); return; }
  li.pending = uci; li.msg = ''; emit();
  try { await lc.move(id, uci); }
  catch (e) {
    if (li.gid !== id || li.pending !== uci) return;
    li.pending = null;
    if (liSignedOut(e)) { liLost(liErrText(e, '')); return; }
    li.msg = liErrText(e, "Lichess didn't take that move.");
    if (li.state) liSync(li.state);
    openMenu('moves');
  }
}
function liAct(fn: (id: string) => Promise<void>) {
  const id = li.gid;
  if (!id) return;
  li.msg = '';
  fn(id).catch((e: unknown) => {
    if (li.gid !== id) return;
    if (liSignedOut(e)) liLost(liErrText(e, '')); else liMsg(liErrText(e, 'Lichess did not respond. Try again.'));
  });
}
export const liResign = () => liAct(lc.resign);
export const liAbort = () => liAct(lc.abort);
export const liDraw = (yes: boolean) => liAct(id => lc.draw(id, yes));
export const liClaim = () => liAct(lc.claimVictory);

function liStatus() {
  if (li.search) return 'Finding an opponent…';
  if (!li.gid) return 'Play on Lichess';
  if (!li.state) return 'Loading game…';
  const chk = S.game.inCheck() ? 'Check! ' : '';
  return chk + (S.game.turn() === li.my ? 'Your move' : "Opponent's move");
}
function liName(c: Color) {
  const p = li.full?.[c === 'w' ? 'white' : 'black'];
  if (!p) return cname(c);
  if (p.aiLevel) return 'Lichess computer · level ' + p.aiLevel;
  return (p.title ? p.title + ' ' : '') + (p.name ?? 'Anonymous') + (p.rating ? ' (' + p.rating + (p.provisional ? '?' : '') + ')' : '');
}
function liLabel() {
  if (li.search) return 'Lichess · finding ' + li.time + ' game…';
  const f = li.full;
  if (!f) return 'Lichess';
  return 'Lichess · ' + (f.clock ? f.clock.initial / 60000 + '+' + f.clock.increment / 1000 + ' · ' : '') + (f.rated ? 'Rated' : 'Casual');
}

/* ---------- puzzles: the Lichess daily puzzle and random ones (requests: lichess.ts, rules: puzzles.ts) ---------- */
const pz = S.pz;
const PZ_KEY = 'sf-chess-pz';
interface PzSaved { angle?: unknown; difficulty?: unknown; rated?: unknown; id?: string; daily?: boolean; reported?: string[]; seen?: string[] }
let pzSaved: PzSaved = {};
try { pzSaved = Object(JSON.parse(localStorage.getItem(PZ_KEY) ?? '{}')) as PzSaved; } catch { /* defaults */ }
if (typeof pzSaved.angle === 'string') pz.angle = pzSaved.angle;
if ((DIFFICULTIES as readonly unknown[]).includes(pzSaved.difficulty)) pz.difficulty = pzSaved.difficulty as Difficulty;
pz.rated = pzSaved.rated !== false;
const pzSave = (o: Partial<PzSaved>) => {
  pzSaved = { ...pzSaved, ...o, angle: pz.angle, difficulty: pz.difficulty, rated: pz.rated };
  try { localStorage.setItem(PZ_KEY, JSON.stringify(pzSaved)); } catch { /* storage blocked */ }
};
export function pzSetAngle(k: string) { pz.angle = k; pzSave({}); emit(); }
export function pzSetDifficulty(k: Difficulty) { pz.difficulty = k; pzSave({}); emit(); }
export function pzSetRated(v: boolean) { pz.rated = v; pzSave({}); emit(); }

/** Can results go to Lichess? A connection made before puzzles may only play games. */
function pzPerm() {
  const token = lc.session()?.token;
  if (!token) { if (pz.perm !== 'none') { pz.perm = 'none'; emit(); } return; }
  if (pz.perm !== 'ok' && pz.perm !== 'old') pz.perm = 'checking';
  lc.scopes().then(sc => {
    if (lc.session()?.token !== token) return;
    pz.perm = sc.includes('puzzle:write') ? 'ok' : 'old'; emit();
  }, () => { if (lc.session()?.token === token) { pz.perm = 'unknown'; emit(); } });
}

// pzGen moves on with every puzzle and mode switch, so a late reply or timer does nothing
let pzT = 0, pzGen = 0;
type PzWhat = 'daily' | 'next' | { id: string; daily?: boolean };
let pzLast: PzWhat = 'daily';
function pzStop() { pzGen++; clearTimeout(pzT); pz.busy = false; }
const pzWant = () => pz.p?.puzzle.solution[pz.step];
const pzCanMove = () => pz.state === 'solving' && !pz.busy && S.game.turn() === pz.my;
/** One step later, unless the puzzle or mode has changed meanwhile. */
function pzLater(ms: number, fn: () => void) { const gen = pzGen; clearTimeout(pzT); pzT = window.setTimeout(() => { if (gen === pzGen) fn(); }, ms); }

function pzLoad(what: PzWhat) {
  pzStop(); stopAll(); resetPlan(); closeDlg();
  const gen = pzGen;
  pzLast = what;
  Object.assign(pz, { p: null, state: 'loading', failed: false, diff: null, msg: '', step: 0, daily: what === 'daily' || (typeof what === 'object' && !!what.daily) });
  S.over = false; S.viewPly = null; S.sel = null; S.hintMove = null; S.hintTxt = '';
  emit();
  (async () => {
    if (what === 'daily') return lc.puzzleDaily();
    if (typeof what === 'object') return lc.puzzleById(what.id);
    const auth = pz.perm === 'ok';
    // without an account Lichess may hand back one seen here lately: ask again, twice at most
    for (let i = 0; ; i++) {
      const p = await lc.puzzleNext({ angle: pz.angle, difficulty: pz.difficulty, auth });
      if (auth || i >= 2 || !(pzSaved.seen ?? []).includes(p.puzzle.id)) return p;
    }
  })().then(p => { if (gen === pzGen) pzBegin(p); }, (e: unknown) => {
    if (gen !== pzGen) return;
    pz.state = 'error'; pz.msg = liErrText(e, 'Could not load a puzzle from Lichess.'); emit();
  });
}
/** Set the board just before the opponent's move, solver's side at the bottom from the start, then play that move. */
function pzBegin(p: lc.LiPuzzle) {
  let st;
  try { st = startOf(p); } catch { pz.state = 'error'; pz.msg = "This puzzle couldn't be read."; emit(); return; }
  pz.p = p; pz.my = S.me = st.solver; pz.state = 'solving'; pz.busy = true;
  S.game = new Chess(st.fen); S.flipped = st.solver === 'b';
  pzSave({ id: p.puzzle.id, daily: pz.daily, seen: seenAdd(pzSaved.seen ?? [], p.puzzle.id) });
  render();
  pzLater(500, () => { pz.busy = false; after(play(S.game, st.last)); });
}
function pzMoved(m: Move) {
  const want = pzWant();
  if (pz.state !== 'solving' || !want) return;
  if (!isRight(m.before, uciOf(m), want)) {
    pzFail(); pz.busy = true; pz.msg = "That's not the move. Try again."; emit();
    pzLater(600, () => { pz.busy = false; S.game.undo(); render(); });
    return;
  }
  pz.msg = ''; pz.step++;
  if (S.game.isCheckmate() || !pzWant()) { pzDone(); return; }
  pz.busy = true; emit();
  pzLater(500, () => { const r = pzWant()!; pz.step++; pz.busy = false; after(play(S.game, fromUci(r))); if (!pzWant()) pzDone(); });
}
function pzDone() {
  const p = pz.p; if (!p) return;
  pz.state = 'done'; pz.busy = false; S.over = true; S.hintMove = null;
  S.overText = pz.failed ? '✗ Puzzle failed' : '✓ Solved';
  emit();
  if (!pz.failed) pzReport(true);
}
/** The first mistake, hint or look at the solution: the puzzle is failed, and Lichess hears so now. */
function pzFail() { if (pz.failed) return; pz.failed = true; pzReport(false); }
function pzReport(win: boolean) {
  const p = pz.p;
  if (!p || pz.perm !== 'ok') return;
  // once per puzzle, ever: a reload or a second try at the daily puzzle sends nothing
  const r = reportOf(Array.isArray(pzSaved.reported) ? pzSaved.reported : [], p.puzzle.id, win);
  if (!r.send) return;
  pzSave({ reported: r.reported });
  const gen = pzGen;
  lc.puzzleReport({ ...r.send, rated: pz.rated }).then(d => {
    if (gen === pzGen) { pz.diff = d; emit(); }
  }, (e: unknown) => { if (gen === pzGen) { pz.msg = liErrText(e, "Lichess didn't save this result."); emit(); } });
}

/** From New game: switch to puzzles and load one. */
function pzStart(what: PzWhat) {
  closeNew();
  if (S.mode !== 'puzzle') setMode('puzzle');
  autoHide(); pzLoad(what);
}
export const pzDaily = () => pzStart('daily');
export const pzNext = () => pzStart('next');
export const pzRetry = () => pzLoad(pzLast);
/** Lights the piece to move. Like on Lichess, the puzzle then counts as failed. */
export function pzHint() {
  const want = pzWant();
  if (!pzCanMove() || !want) return;
  pzFail();
  S.hintMove = want.slice(0, 2) + want.slice(0, 2);   // the board lights both squares of a hint: here, just the piece's
  emit();
}
/** Plays the rest of the line, a move at a time. */
export function pzSolution() {
  if (pz.state !== 'solving' || pz.busy) return;
  pzFail(); pz.busy = true; pz.msg = ''; S.hintMove = null; S.viewPly = null;
  const next = () => {
    const u = pzWant();
    if (!u) { pzDone(); return; }
    pz.step++;
    S.viewPly = null; S.sel = null; render(play(S.game, fromUci(u)));
    pzLater(600, next);
  };
  next();
}
function pzStatus() {
  if (pz.state === 'loading') return 'Loading puzzle…';
  if (pz.state === 'error') return 'No puzzle';
  if (pz.state === 'done') return pz.failed ? '✗ Puzzle failed' : '✓ Solved';
  if (pz.state !== 'solving') return 'Puzzles';
  const chk = S.game.inCheck() ? 'Check! ' : '';
  return chk + (S.game.turn() === pz.my ? 'Your turn: find the best move for ' + cname(pz.my) : "Opponent's move");
}

/* ---------- dialogs: promotion and game over share one dialog; its close parts carry the choice ---------- */
function openDlg(d: Dlg) { S.dlg = d; S.dlgOpen = true; emit(); }
function closeDlg() { if (S.dlgOpen) { S.dlgOpen = false; S.pendingPromo = null; } }
export function onDlgChange(open: boolean, v: unknown) {
  if (open) return;
  const kind = S.dlgOpen ? S.dlg?.kind : null; S.dlgOpen = false;
  if (kind === 'promo') {
    const pp = S.pendingPromo; S.pendingPromo = null;
    if (pp && typeof v === 'string' && 'qrbn'.includes(v || '-')) { const r = play(S.game, { from: pp.from, to: pp.to, promotion: v }); autoHide(); after(pp.animate ? r : null, r); } else render();
  } else if (kind === 'over') {
    if (v === 'new') setTimeout(newGame);
    else if (v === 'liagain') liPlayAgain();
    else if (v === 'again') { playAgain(net.game?.kind === 'ranked' ? 'ranked' : 'quick'); }
    else if (v === 'menu') leaveGame();
    else if (v === 'review') { goto(0); openMenu('moves'); }
    else emit();
  } else emit();
}

/* ---------- review ---------- */
export function goto(n: number) {
  const len = S.game.history().length, prev = S.viewPly ?? len;
  n = Math.max(0, Math.min(len, n));
  const full = S.game.history({ verbose: true });
  if (n !== prev) dropMarks();   // marks belong to the position they were drawn on
  S.viewPly = n >= len ? null : n; S.sel = null;
  render(n === prev + 1 ? full[n - 1] : null);
  if (S.viewPly === null) runPremove();   // back from review: a premove may have been waiting
}
export const cur = () => S.viewPly ?? S.game.history().length;
const NAV_KEYS: Record<string, () => number> = { ArrowLeft: () => cur() - 1, ArrowRight: () => cur() + 1, Home: () => 0, End: () => Infinity };
document.addEventListener('keydown', e => {
  // ui-sdk controls (tabs, toolbar, sliders…) use the arrow keys themselves
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (e.target as Element).closest?.('input,select,textarea,[data-slot],[contenteditable]')) return;
  const to = NAV_KEYS[e.key];
  if (to) { goto(to()); e.preventDefault(); }
});
export function copyPgn() {
  const done = (t: string) => { S.pgnLabel = t; emit(); setTimeout(() => { S.pgnLabel = 'Copy PGN'; emit(); }, 1600); };
  try { navigator.clipboard.writeText(S.game.pgn()).then(() => done('Copied'), () => done('Copy blocked')); } catch { done('Copy blocked'); }
}

/* ---------- mood presets, with colours you can override one by one ---------- */
export const colOf = (k: ColorKey): string => { const c = S.cfg.colors[k]; return hexOk(c) ? c : THEMES[S.theme]![k]; };
export function applyTheme(i: number) {
  S.theme = THEMES[i] ? i : 0; const t = THEMES[S.theme]!, st = document.documentElement.style;
  for (const [k, cssVar] of Object.entries(THEME_VARS)) st.setProperty('--' + cssVar, colOf(k as ColorKey));
  const meta = document.querySelector<HTMLMetaElement>('meta[name=theme-color]'); if (meta) meta.content = colOf('bg');
  S.GX = buildGround(t);
  applyPieces();   // recoloured piece art follows the mood
}
export function pickMood(i: number) { if (i === S.theme) return; S.cfg.colors = {}; applyTheme(i); save(); emit(); }
export function setColor(k: ColorKey, v: string | null) { if (v) S.cfg.colors[k] = v; else delete S.cfg.colors[k]; applyTheme(S.theme); emit(); }
export function resetColors() { S.cfg.colors = {}; applyTheme(S.theme); save(); emit(); }
export const isColor = (k: unknown): k is ColorKey => COLS.some(([c]) => c === k);

/* ---------- look-and-feel settings: applied as body classes (on/off) and CSS variables (amounts) ---------- */
const pct = (v: number) => (v / 100).toFixed(3);
export function applyCfg() {
  const b = document.body, st = document.documentElement.style, cfg = S.cfg;
  for (const k of FLAG_KEYS) b.classList.toggle('no-' + k, !cfg[k]);
  st.setProperty('--gxo', pct(cfg.gxAmt)); st.setProperty('--fogk', cfg.fogAmt + '%');
  st.setProperty('--bscale', pct(cfg.bsize)); st.setProperty('--pscale', pct(cfg.psize));
  st.setProperty('--glowk', pct(cfg.glowAmt)); st.setProperty('--glowsz', cfg.glowSize + '%'); st.setProperty('--glowsel', Math.round(cfg.glowSize * 1.38) + '%');
  st.setProperty('--grain', pct(cfg.grainAmt)); st.setProperty('--vig', pct(cfg.vigAmt)); st.setProperty('--gradek', pct(cfg.gradeAmt));
  st.setProperty('--tiltk', pct(cfg.tiltAmt)); st.setProperty('--cornerop', pct(cfg.cornerOp));
  if (!mo('tilt')) tiltTo(0, 0);
}
// presets are about how heavy the game is to draw, so they leave the choices that follow the player alone
export const curPreset = () => (Object.keys(PRESETS) as PresetName[]).find(p => FLAG_KEYS.every(k => isSynced(k) || S.cfg[k] === (PRESETS[p][k] ?? defaultFlag(k))));
export function applyPreset(p: PresetName) { for (const k of FLAG_KEYS) if (!isSynced(k)) S.cfg[k] = PRESETS[p][k] ?? defaultFlag(k); applyCfg(); save(); emit(); }
export function setFlag(k: FlagKey, v: boolean) { if (S.cfg[k] === v) return; S.cfg[k] = v; applyCfg(); save(); emit(); }
export function setAmt(k: keyof Cfg, v: number) { if (S.cfg[k] === v) return; (S.cfg as Record<string, unknown>)[k] = v; applyCfg(); emit(); }
export function resetAll() { S.cfg = defaultCfg(); applyTheme(0); applyCfg(); applyPieces(); save(); emit(); }

/* parallax: the board leans gently toward the pointer (or with the phone's tilt) */
let tiltRaf = 0, tx = 0, ty = 0;
function tiltTo(x: number, y: number) {
  tx = Math.max(-1, Math.min(1, x)); ty = Math.max(-1, Math.min(1, y));
  if (tiltRaf) return;
  tiltRaf = requestAnimationFrame(() => { tiltRaf = 0; dom.tilt?.style.setProperty('--px', tx.toFixed(3)); dom.tilt?.style.setProperty('--py', ty.toFixed(3)); fx?.lean(tx, ty); });
}
export let dragging = false;
export const setDragging = (v: boolean) => { dragging = v; };
const tiltOn = () => mo('tilt') && !dragging;
if (!reduceMotion) {
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    window.addEventListener('pointermove', e => {
      if (!tiltOn() || !dom.tilt) return;
      const r = dom.tilt.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      tiltTo((e.clientX - cx) / (r.width * .9), (e.clientY - cy) / (r.height * .9));
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => tiltTo(0, 0));
  } else if ('DeviceOrientationEvent' in window && !('requestPermission' in DeviceOrientationEvent)) {
    let base: number | null = null;   // iOS needs a permission prompt for motion; there we simply leave the board still
    window.addEventListener('deviceorientation', e => {
      if (e.beta === null || e.gamma === null || !tiltOn()) return;
      base ??= e.beta;
      base += (e.beta - base) * .01;   // slowly re-centre on however the phone is being held
      tiltTo(e.gamma / 25, (e.beta - base) / 25);
    }, { passive: true });
  }
}

/* ---------- the effects layer (fx.ts, PixiJS on WebGL): lighting and particles under the pieces ----------
   Code-split like online-db.ts and loaded only when Stepped lighting or Drifting embers is on, motion isn't reduced and
   WebGL works. Until it runs, or if it can't, the CSS piece lights stay. It follows every store change; fxKey skips
   recomputing the light map when nothing it depends on changed. */
let fx: FxLayer | null = null, fxLoading = false, fxDead = false, fxLost = false, fxKey = '', fxFlip = false, fxQueued = false;
let fxMove: { moves: { from: Square; to: Square }[]; ms: number } | null = null;
let webgl: boolean | null = null;
function hasWebGL() {
  if (webgl === null) try {
    const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl');
    webgl = !!gl; gl?.getExtension('WEBGL_lose_context')?.loseContext();   // free the test context straight away
  } catch { webgl = false; }
  return webgl;
}
const fxWanted = () => (mo('lighting') || mo('embers') || mo('haze') || mo('glints')) && !fxDead && hasWebGL();
/** What the board shows right now: a position under review, the board with premoves played, or the game. */
function shownAt(): PieceAt {
  const full = S.game.history({ verbose: true });
  if (S.viewPly !== null) { const g = posAt(full, S.viewPly); return s => g.get(s); }
  if (S.premoves.length) { const m = prePieces(); return s => m.get(s); }
  return s => S.game.get(s);
}
/** Is the layer drawing the lighting right now? The board then shows the glyph ramp and lit pieces too. */
export const fxLit = () => !!fx && !fxLost && mo('lighting');
let litWas = false;
function fxClasses() {
  const on = fxLit();
  document.body.classList.toggle('fx-lit', on);
  document.body.classList.toggle('fx-bloom', on && mo('bloom'));
  // the board's glyphs and piece colours depend on it, so re-render when it changes (after this emit, if inside one)
  if (on !== litWas) { litWas = on; queueMicrotask(emit); }
}
/* the light colours: each side's light leans toward the mood's light (its accent), keeping only a tint of its own colour */
const hexMix = (a: string, b: string, t: number) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.substr(i, 2), 16) * (1 - t) + parseInt(b.substr(i, 2), 16) * t).toString(16).padStart(2, '0')).join('');
export const lightCol = (c: Color) => hexMix(colOf('acc'), colOf(c === 'w' ? 'lw' : 'lb'), .4);
/* the light map for the board as shown, shared by the canvas and the board (glyph ramp, lit pieces); recomputed only when it changes */
let lightKey = '', lightMap: LightMap | null = null;
export function lightNow(): LightMap {
  const c = S.cfg, reach = Math.max(1, Math.min(4, Math.round(c.glowSize / 100))), at = shownAt(), extra = extras();
  let key = (S.sel ?? '') + reach + c.block + extra.map(x => x.sq + x.lv + x.col).join();
  for (let i = 0; i < 64; i++) { const p = at((FILES[i % 8]! + (1 + (i >> 3))) as Square); key += p ? p.color + p.type : '.'; }
  if (key !== lightKey || !lightMap) { lightKey = key; lightMap = lightBoard(at, { reach, block: c.block, sel: S.sel, extra }); }
  return lightMap;
}
/** A planning mark's colour, as Plan's CSS mixes it: plain is the white light, Shift/Ctrl/Alt tint it green, red or blue. */
export const markCol = (m: MarkColor) => m === 'o' ? colOf('lw') : hexMix(colOf('lw'), m === 'g' ? '#5ee06a' : m === 'r' ? '#ff3d3d' : '#4fa2ff', m === 'g' ? .72 : .75);
/** A mark's path in squares from a1's corner: a knight's move bends along the long side first, like Plan.tsx draws it. */
function markPath(m: Mark): { f: number; r: number }[] {
  const a = { f: FILES.indexOf(m.from[0]!) + .5, r: Number(m.from[1]) - .5 }, b = { f: FILES.indexOf(m.to[0]!) + .5, r: Number(m.to[1]) - .5 };
  const df = b.f - a.f, dr = b.r - a.r;
  return Math.abs(df * dr) === 2 ? [a, Math.abs(dr) > Math.abs(df) ? { f: a.f, r: b.r } : { f: b.f, r: a.r }, b] : [a, b];
}
/** Points spaced along a path (or the four corners around a circle's square), for lights and for sparks. */
function markPoints(m: Mark, step: number) {
  if (m.from === m.to) { const p = markPath(m)[0]!; return [-.36, .36].flatMap(df => [-.36, .36].map(dr => ({ f: p.f + df, r: p.r + dr }))); }
  const pts = markPath(m), out: { f: number; r: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!, b = pts[i + 1]!, L = Math.hypot(b.f - a.f, b.r - a.r);
    for (let t = i ? 0 : .4; t <= L; t += step) out.push({ f: a.f + (b.f - a.f) * t / L, r: a.r + (b.r - a.r) * t / L });
  }
  return out;
}
/* the extra lights: each square an arrow or circle covers glows in the mark's colour, and each square the selected piece
   can reach lights up a band, so the piece's reach reads as light spreading out from it */
function extras(): Extra[] {
  const out: Extra[] = [];
  for (const m of S.drawing ? [...S.marks, S.drawing] : S.marks) {
    const col = markCol(m.c), seen = new Set<string>();
    for (const p of markPoints(m, .5)) {
      const sq = (FILES[Math.floor(p.f)]! + (Math.floor(p.r) + 1)) as Square;
      if (FILES[Math.floor(p.f)] && p.r >= 0 && p.r < 8 && !seen.has(sq)) { seen.add(sq); out.push({ sq, col, lv: 2, reach: 1, kind: 'mark' }); }
    }
  }
  if (S.sel && mo('tgtfx')) {
    const p = shownAt()(S.sel), col = p ? lightCol(p.color) : colOf('lw');
    for (const t of selTargets()) out.push({ sq: t.to, col, lv: 2, reach: 0, kind: 'target' });
  }
  return out;
}
/** A burst of one of the registry's particles (particles.ts) from the effects layer, if it's running: 'spark' flicks up and falls, 'mote' drifts off. */
export function fxBurst(at: Square, kind: KindId, n: number, col?: string) { if (fxLit()) fx?.burst(at, kind, n, col); }
/* the hooks the moment effects use (noteMove below; docs/superpowers/specs/2026-12-09-moment-animations-design.md). They do
   nothing when the layer isn't running: the effects never start it themselves */
export function fxCalm(level: number, ms?: number) { if (fx && !fxLost) fx.calm(level, ms); }
export function fxGust(from: Square, dir: number, strength: number, ms?: number) { if (fx && !fxLost) fx.gust(from, dir, strength, ms); }
const NO_FLASH = { end() { /* nothing started */ } };
export function fxFlash(cells: FlashCell[]): { end(): void } { return fx && !fxLost ? fx.flash(cells) : NO_FLASH; }

/* ---------- check: sparks circle the king, and one hovers over each piece giving check (docs/look-and-feel.md) ----------
   They run in the effects layer when it's up and both Move, capture and check effects and the check switch are on. Otherwise
   the board draws still spark glyphs on the same squares (Board.tsx). A fresh check flares wide and fast, then settles to a
   slow orbit; Gentle has fewer sparks and a smaller flare. The floor light under the sparks follows Glowing particles light
   the floor, so Lite drops it. */
const CHECK = { lively: { n: 6, burst: 18, flare: 1.5 }, gentle: { n: 4, burst: 9, flare: 1 } } as const;
const CHECK_R = .58, CHECK_W = 1.1, CHECK_HEAT = .75, CHECK_LAND_MS = 300;
/** the check sparks' colour: the mood's light, pushed toward white-hot */
export const checkCol = () => hexMix(colOf('acc'), '#fff6e6', CHECK_HEAT);
/** the king in check in a position, and the pieces giving check */
export function checkOf(g: Chess): { king: Square; by: Square[] } | null {
  if (!g.inCheck()) return null;
  const me = g.turn();
  for (const f of FILES) for (let r = 1; r <= 8; r++) {
    const sq = (f + r) as Square, p = g.get(sq);
    if (p && p.type === 'k' && p.color === me) return { king: sq, by: g.attackers(sq, other(me)) };
  }
  return null;
}
const chk = { key: '', fen: '', live: false, timer: 0, ends: [] as { end(): void }[] };
/** Are the check sparks drawn in the effects layer right now? If not, the board draws still ones. */
export const checkSparks = () => chk.live;
function syncCheck() {
  const g = S.viewPly === null ? S.game : posAt(S.game.history({ verbose: true }), S.viewPly);
  const c = checkOf(g), on = !!c && !!fx && !fxLost && mo('momentfx') && mo('pulse');
  if (on !== chk.live) { chk.live = on; queueMicrotask(emit); }
  const tier = mo('lively') ? 'lively' : 'gentle', col = checkCol(), fen = c ? g.fen() : '';
  const key = on ? fen + S.flipped + col + tier : '';
  if (key === chk.key) return;
  // a check that just landed in the live game flares; the same check shown again (a flip, a new mood) just circles
  const fresh = on && S.viewPly === null && fen !== chk.fen;
  for (const e of chk.ends) e.end();
  chk.ends = []; clearTimeout(chk.timer);
  chk.key = key; chk.fen = fen;
  if (!on || !c || !fx) return;
  const L = fx, k = CHECK[tier], flare = fresh ? k.flare : 0;
  const start = () => {
    chk.ends.push(L.orbit(c.king, 'checkspark', k.n, { r: CHECK_R, w: CHECK_W, r0: CHECK_R + .35 * flare, w0: CHECK_W * (1 + 4 * flare), tau: .45, col }));
    for (const a of c.by) chk.ends.push(L.orbit(a, 'checkspark', 1, { r: .06, w: 2, dy: .44, col }));
    if (!fresh) return;
    L.burst(c.king, 'spark', k.burst, col, 1.2);
    if (mo('lighting')) chk.ends.push(L.flash([{ sq: c.king, peak: BRIGHT, col, delay: 0, ms: 450 }]));
  };
  // a fresh check waits for the checking piece to land
  if (fresh) chk.timer = window.setTimeout(start, CHECK_LAND_MS); else start();
}
/** the layer went away: whatever it drew is gone, so the next one starts the sparks again */
function dropCheck() { clearTimeout(chk.timer); chk.ends = []; chk.key = ''; }

/* ---------- moment effects: every live move leaves a trace; a capture is struck, breaks, and the board takes the blow ----------
   moments.ts decides what each move gets and keeps fast play bounded (newest wins, the small stuff is shed); strikes.ts draws
   the attacker's strike; jolts.ts moves the board and pieces. This plays it, from when the piece lands (a snipe from when it
   starts), and never holds up the game. The DOM parts (the shatter, the tip, the flinch) play even when the effects layer
   isn't running; the glyphs and light need it. */
const budget = createBudget();
interface Running { timers: number[]; ends: { end(): void }[]; held: Held | null }
const running = new Map<number, Running>();
function stopMoment(id: number) {
  const r = running.get(id); if (!r) return;
  // the newest move wins: an older move's light is cut to its end state, its taken piece goes without shattering, and what
  // hasn't played yet never starts. Debris already thrown, settled glyphs included, plays out
  for (const t of r.timers) clearTimeout(t);
  for (const e of r.ends) e.end();
  r.held?.drop();
  running.delete(id);
}
const joltEnv = (): JoltEnv => ({ board: dom.board, tilt: dom.tilt, flipped: S.flipped, dragging, sqEl: sq => sqEl(sq) });
const sqPt = (sq: Square) => ({ f: FILES.indexOf(sq[0]!) + .5, r: Number(sq[1]) - .5 });
function noteMove(m: Move) {
  const ms = landMs; landMs = 0;
  if (!mo('momentfx')) return;
  const tier = tierOf({ lively: mo('lively'), lite: !S.cfg.hiq }), moment = momentOf(m), plan = planFor(moment, tier);
  const now = performance.now(), t0 = plan.anchor === 'start' ? 0 : ms, a = budget.admit(moment, tier, now, now + t0 + plan.ms);
  for (const x of [...a.cut, ...a.drop]) stopMoment(x.id);
  // the taken piece stands until it's hit, then shatters, when the style has no capture part of its own (By piece); a style
  // that has one keeps its own (animateMove plays it)
  const held = moment.victim && S.cfg.capfx && !part(curAnim(), 'capture') ? holdVictim(joltEnv(), moment.at, pieceEl(curSet(), other(m.color), moment.victim, 'ghost')) : null;
  if (!a.ok) { held?.shatter(screenDir(joltEnv(), m.from, moment.at)); return; }
  const run: Running = { timers: [], ends: [], held };
  running.set(moment.id, run);
  const later = (t: number, f: () => void) => { run.timers.push(window.setTimeout(f, t)); };
  const col = lightCol(moment.color), live = () => fx && !fxLost ? fx : null;
  const air = THEMES[S.theme]!.air, mood = Object.hasOwn(MOODS, air) ? MOODS[air as MoodId] : MOODS.forest;
  // a plain move's motes follow the piece along its path
  if (plan.trail && ms) {
    const A = sqPt(m.from), B = sqPt(m.to), n = plan.trail.n;
    for (let i = 1; i <= n; i++) later(ms * i / (n + 1), () => live()?.burst({ f: A.f + (B.f - A.f) * i / (n + 1), r: A.r + (B.r - A.r) * i / (n + 1) }, 'mote', 1, col));
  }
  later(t0, () => {
    const L = live();
    if (L) {
      if (plan.dust) L.burst(plan.dust.sq, 'scuff', plan.dust.n);
      if (plan.puff) L.burst(plan.puff.sq, 'puff', plan.puff.n);
      if (plan.strike) L.strike(strikeGlyphs(plan.strike.kind, plan.strike.from, plan.strike.to), col);
      // the floor light only plays where the stepped lighting is on; everything else plays either way
      if (mo('lighting')) {
        if (plan.flashes.length) run.ends.push(L.flash(plan.flashes.map(f => ({ ...f, col }))));
        if (plan.dim) run.ends.push(L.dim(plan.dim.sqs, plan.dim.ms));
      }
    }
    if (moment.kind === 'move' && plan.tip) boardHit(joltEnv(), m.to, screenDir(joltEnv(), m.from, m.to), plan.tip, 1);
  });
  if (moment.kind === 'capture') later(t0 + plan.beat, () => {
    const env = joltEnv(), dir = screenDir(env, m.from, moment.at), L = live();
    run.held?.shatter(dir); run.held = null;
    if (L && plan.debris) L.burst(plan.debris.sq, mood.debris, plan.debris.n, undefined, plan.debris.vk);
    if (L && plan.settle) L.burst(plan.settle.sq, mood.settle, plan.settle.n, undefined, plan.debris?.vk, plan.settle.linger);
    if (plan.flinch) flinch(env, moment.at, [m.to, moment.at], plan.flinch.px);
    if (plan.tip) boardHit(env, moment.at, dir, plan.tip, moment.size);
    if (plan.gust) fxGust(plan.gust.sq, 0, plan.gust.strength, plan.gust.ms);
  });
  later(t0 + plan.ms, () => running.delete(moment.id));
}
/** Which ramp tier of ground glyphs a square shows (themes.RAMP), and whether it's in cold shade. lm: lightNow(), or null when
    the layer isn't drawing (tier 0, the plain look). */
export function groundTier(lm: LightMap | null, sq: Square): { tier: number; cold: boolean } {
  if (!lm) return { tier: 0, cold: false };
  const L = lm.squares[sq];
  return L.shadow ? { tier: TIERS - 1, cold: true } : { tier: Math.min(TIERS - 2, 3 - L.level + L.shade), cold: L.shade > 0 };
}
/** How the light falling on a piece colours it: a piece standing in the other side's light picks up that colour noticeably
    (up to 45%); its own side's light only keeps it bright. A piece with no other light on it is a touch dimmer. */
export function pieceLight(lm: LightMap | null, sq: Square): { col: string; amt: number; dim: number } | null {
  const L = lm?.sources.find(x => x.sq === sq);
  if (!L) return null;
  const foe = L.color === 'w' ? L.litB : L.litW, own = L.color === 'w' ? L.litW : L.litB, most = Math.max(foe, own);
  return { col: lightCol(L.color === 'w' ? 'b' : 'w'), amt: Math.round(foe / BRIGHT * 45), dim: Math.round((BRIGHT - most) / BRIGHT * 14) };
}
/* the squares a glowing particle is lifting by a band: their ground glyphs settle back to the lit look (style.css .gx[data-lift]).
   Written straight to the DOM, not through React: it changes as often as an ember crosses a square line. */
let liftedSq: Square[] = [];
function liftGround(sqs: Square[]) {
  for (const sq of liftedSq) if (!sqs.includes(sq)) sqEl(sq)?.querySelector('.gx')?.removeAttribute('data-lift');
  for (const sq of sqs) sqEl(sq)?.querySelector('.gx')?.setAttribute('data-lift', '');
  liftedSq = sqs;
}
function syncFx() {
  fxQueued = false;
  if (!fxWanted() || !dom.fx) {
    if (fx) { fx.destroy(); fx = null; fxKey = ''; dropCheck(); }
    fxClasses(); syncCheck(); return;
  }
  if (!fx) {
    if (fxLoading) return;
    fxLoading = true;
    void import('./fx').then(m => m.startFx(dom.fx!, lost => { fxLost = lost; fxClasses(); }, liftGround)).then(l => {
      fxLoading = false;
      if (!l) { fxDead = true; fxClasses(); return; }   // WebGL refused: stay on the CSS lights for this page load
      if (!fxWanted() || !dom.fx) { l.destroy(); return; }
      fx = l; syncFx();
    }, e => { fxLoading = false; fxDead = true; console.warn('Effects layer failed to load:', e); });
    return;
  }
  const c = S.cfg;
  fx.opts({ lighting: mo('lighting'), dark: c.darkAmt / 100, bright: c.glowAmt / 100, flicker: mo('flicker') ? c.flickAmt / 100 : 0,
    bloom: mo('bloom'), air: mo('embers') ? c.emberAmt / 100 : 0, mood: THEMES[S.theme]!.air, airlight: mo('airlight'), hiq: c.hiq, lively: mo('lively'),
    haze: mo('haze') ? c.hazeAmt / 100 : 0, glints: mo('glints') });
  const map = lightNow(), lw = lightCol('w'), lb = lightCol('b'), pal = { acc: colOf('acc'), gl: colOf('gl'), ink: colOf('ink') }, key = lightKey + S.flipped + lw + lb + mo('planfx') + pal.acc + pal.gl + pal.ink;
  if (key !== fxKey) {
    fxKey = key;
    // arrows and circles shed motes from points along them (when their animations are on)
    const emit = mo('planfx') ? S.marks.flatMap(m => markPoints(m, .7).map(p => ({ ...p, col: markCol(m.c) }))) : [];
    const scene: FxScene = { map, flipped: S.flipped, lw, lb, palette: pal, snap: fxFlip !== S.flipped, emit };
    if (fxMove) { scene.moves = fxMove.moves; scene.ms = fxMove.ms; }
    fx.scene(scene); fxFlip = S.flipped;
  }
  fxMove = null;
  fxClasses(); syncCheck();
}
/* now and then a ground glyph catches the light and brightens for a moment: rarely when Gentle, more often when Lively */
function shimmer() {
  const wait = mo('lively') ? 700 : 2200;
  setTimeout(shimmer, wait + Math.random() * wait);
  if (document.hidden || !fxLit() || !mo('gx')) return;
  const gs = dom.board?.querySelectorAll<HTMLElement>('.gx');
  const g = gs?.[Math.floor(Math.random() * gs.length)];
  if (!g) return;
  // opacity, not a filter: the compositor can run it without repainting the glyphs
  const op = Number(getComputedStyle(g).opacity);
  g.animate([{ opacity: op }, { opacity: Math.min(1, op * 2.6) }, { opacity: op }], { duration: 1400, easing: 'ease-in-out' });
}
if (!reduceMotion) setTimeout(shimmer, 2000);
/* after the current render: render() animates the move right after emit(), and the layer wants to know about that move */
listeners.add(() => { if (!fxQueued) { fxQueued = true; queueMicrotask(syncFx); } });
/** The board mounted (or unmounted) the box the layer draws in. */
export function fxHost(el: HTMLElement | null) { if (fx && !el) { fx.destroy(); fx = null; fxKey = ''; dropCheck(); } dom.fx = el; syncFx(); }

applyTheme(S.theme);
applyCfg();
applyPieces();

/* ---------- New game dialog: pick an opponent and options; nothing changes until Start (or Quick play / Ranked / Join) ---------- */
// a puzzle is never "in progress": leaving one costs nothing
const inProgress = () => S.mode === 'lichess' ? liLive() : S.mode !== 'online' && S.mode !== 'puzzle' && S.game.history().length > 0 && !S.over;
/* the first press of a button that would throw away a game in progress asks again */
export function guard(key: string, fn: () => void) {
  // leaving a live Lichess game costs real clock time, so ask even with confirmations off
  const lichess = S.mode === 'lichess';
  if (!(lichess || S.cfg.confirm) || !inProgress() || S.ng.sure === key) { fn(); return; }
  S.ng.sure = key;
  const n = S.game.history().length;
  S.ng.warn = lichess ? 'Your Lichess game is still on, and your clock keeps running. Press again to leave it.' : 'This ends your current ' + (S.mode === 'ai' ? 'game against Stockfish' : 'pass-and-play game') + ' (' + Math.ceil(n / 2) + (n > 2 ? ' moves' : ' move') + '). Press again to continue.';
  emit();
}
export function ngSetMode(m: Mode) {
  if (m === S.ng.mode) return;
  S.ng.mode = m; S.ng.sure = ''; S.ng.warn = '';
  if (m === 'online') void netInit();
  emit();
}
/* fill the dialog from the current game; runs every time it opens, however it was opened */
let ngPrepAt = 0;
function prepNew(m?: Mode) {
  S.ng = { mode: m ?? (S.mode === 'lichess' ? 'online' : S.mode), side: S.choice, lvl: S.lvl, delay: S.cfg.sfDelay, flip: S.autoFlip, sure: '', warn: '' };
  li.me = lc.session(); pzPerm();   // it may have been connected or removed in another tab
  if (S.ng.mode === 'online') void netInit();
}
/* open from code (palette, N key). The board and menu buttons use DialogTrigger instead, which is what
   iOS Safari needs: a dialog opened from a plain button's click there never shows. */
export function openNew(m?: Mode) {
  prepNew(m); ngPrepAt = Date.now();
  // from the palette: let it finish closing (and hand focus back) before the next dialog opens
  if (S.cmdOpen) { S.cmdOpen = false; emit(); setTimeout(() => { S.newOpen = true; emit(); }, 260); }
  else { S.newOpen = true; emit(); }
}
export function onNewChange(open: boolean) {
  if (open && Date.now() - ngPrepAt > 800) prepNew();
  S.newOpen = open;
  if (!open && net.renaming) net.renaming = false;
  emit();
}
export function closeNew() { if (S.newOpen) { S.newOpen = false; if (net.renaming) net.renaming = false; } }
export function startNew() {
  guard('start', () => {
    S.choice = S.ng.side; S.autoFlip = S.ng.flip; S.cfg.sfDelay = S.ng.delay; setLevel(S.ng.lvl);
    closeNew(); setMode(S.ng.mode); autoHide();
  });
}

/* ---------- actions: shared by the menu, the corner buttons and the command palette ---------- */
export const act = {
  new: () => openNew(),
  flip: () => { clearTimeout(flipTimer); turnBoard(!S.flipped); },
  hint: () => { if (!noHelp() && !hintOff() && (S.mode === 'local' || S.game.turn() === S.me)) search('hint'); },
  undo: () => {
    if (noHelp() || undoOff()) return;
    stopAll(); clearTimeout(flipTimer); resetPlan(); S.over = false; S.viewPly = null; closeDlg();
    S.game.undo(); if (S.mode === 'ai' && S.game.turn() !== S.me) S.game.undo();
    S.sel = null; S.hintMove = null; S.hintTxt = '';
    if (S.mode === 'local' && S.autoFlip) S.flipped = S.game.turn() === 'b';
    render();
    if (S.mode === 'ai' && S.game.turn() !== S.me) search('move');
  },
  pgn: () => copyPgn(),
  settings: () => openSettings(),
  issues: () => openIssues(),
  report: () => openIssues('bug'),
  first: () => goto(0), prev: () => goto(cur() - 1), next: () => goto(cur() + 1), last: () => goto(Infinity),
};
type ActKey = keyof typeof act;
const isAct = (k: string): k is ActKey => k in act;
/* strength only changes when a game starts from the dialog or from the palette (which applies it to the game in progress) */
export function setLevel(v: unknown) {
  S.lvl = Math.max(1, Math.min(10, Math.round(Number(v)) || 4));
  if (!S.searching) applyLevel(); save(); emit();
}
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
document.addEventListener('keydown', e => {
  // e.key is missing on the keydown Chrome fires when an autofill suggestion is picked
  if (e.key?.toLowerCase() !== 'n' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if ((e.target as Element).closest?.('input,select,textarea,[contenteditable]')) return;
  if (S.newOpen || S.cmdOpen || S.dlgOpen) return;
  e.preventDefault(); openNew();
});

/* ---------- menu drawer: a side panel on wide screens, a bottom sheet on phones; closed until you open it ---------- */
const narrow = matchMedia('(max-width: 700px)');
S.narrow = narrow.matches;
narrow.addEventListener('change', () => { S.narrow = narrow.matches; setMenu(false); });
export function setMenu(v: boolean) { S.menuOpen = v; document.body.classList.toggle('menu-open', v); emit(); }
export function openMenu(tab?: string) {
  S.view = 'main';
  if (tab) S.tab = tab;
  setMenu(true);
}
export function openSettings(tab?: string) {
  if (tab) S.setTab = tab;
  S.view = 'settings';
  setMenu(true);
}
export function showView(v: View) { S.view = v; emit(); }
export function openIssues(form: ReportKind | null = null) { S.view = 'issues'; S.reportKind = form; setMenu(true); }

/* ---------- issues: reports are written in the app, saved to Firestore, and a GitHub Action
   (.github/workflows/sync-reports.yml) turns each one into a GitHub issue ---------- */
export const REPO = 'jacobboling2040/chess', GH = 'https://github.com/' + REPO;
export type ReportKind = 'bug' | 'idea';
export interface ReportDoc { kind: ReportKind; title: string; body: string; env: string; uid: string; created: number }
export const REPORT_LIMITS = { title: 120, body: 4000, env: 4000 };
/** What the report includes about this session: the game and the device. */
export function reportEnv() {
  const moves = S.game.history();
  return [
    '**Mode:** ' + modeLabel(),
    '**Position (FEN):** `' + S.game.fen() + '`',
    moves.length ? '**Moves:** ' + S.game.pgn().replace(/\[[^\]]*\]\s*/g, '').trim() : '',
    '**Browser:** ' + navigator.userAgent,
    '**Screen:** ' + innerWidth + '×' + innerHeight + ' @' + devicePixelRatio + 'x',
  ].filter(Boolean).join('\n').slice(0, REPORT_LIMITS.env);
}
const SENT_KEY = 'chess.reportSent', REPORT_GAP = 30e3;
/** Saves a report for the GitHub sync; throws an Error with a message fit to show. */
export async function sendReport(r: { kind: ReportKind; title: string; body: string; withEnv: boolean }) {
  const title = r.title.trim(), body = r.body.trim();
  if (!title) throw new Error('Add a short title.');
  const wait = Number(localStorage.getItem(SENT_KEY) ?? 0) + REPORT_GAP - Date.now();
  if (wait > 0) throw new Error('You just sent one. Try again in ' + Math.ceil(wait / 1000) + 's.');
  let cfg = FIREBASE_CONFIG;
  if (new URLSearchParams(location.search).has('emulator') && !cfg.apiKey) cfg = { apiKey: 'demo-key', projectId: 'demo-chess', authDomain: 'localhost' };
  if (!cfg.apiKey || !cfg.projectId) throw new Error('Reporting is not set up yet (no Firebase config).');
  try {
    const { db, uid } = net.db && net.uid ? { db: net.db, uid: net.uid } : await (await import('./online-db')).connect(cfg);
    await db.doc<ReportDoc>('reports/' + crypto.randomUUID()).set({
      kind: r.kind, title: title.slice(0, REPORT_LIMITS.title), body: body.slice(0, REPORT_LIMITS.body),
      env: r.withEnv ? reportEnv() : '', uid, created: Date.now(),
    });
  } catch (e) {
    throw new Error('Could not send the report' + (errCode(e) ? ' (' + errCode(e) + ')' : '') + '. Check your connection and try again.');
  }
  localStorage.setItem(SENT_KEY, String(Date.now()));
}
/* auto-hide: your own move, a tap on the empty space around the board, or starting a game closes the menu */
export function autoHide() { if (S.cfg.autohide && S.menuOpen) setMenu(false); }

/* ---------- command palette (ui-sdk Command in a Dialog, Ctrl/⌘+K) ---------- */
type CmdItem = { value: string; label: string; disabled?: boolean; keywords?: string[]; items?: CmdItem[] };
type CmdGroup = { type: 'group'; label: string; items: CmdItem[] };
export function commands(): CmdGroup[] {
  const online = remote(), help = !noHelp(), n = S.game.history().length;
  const pick = (on: boolean, v: string, label: string): CmdItem => ({ value: v, label: (on ? '● ' : '○ ') + label });
  return [
    { type: 'group', label: 'Game', items: [
      { value: 'new', label: 'New game…', keywords: ['mode', 'start', 'restart'] },
      { value: 'undo', label: 'Take back move', disabled: !help || undoOff() },
      { value: 'hint', label: 'Hint: ask Stockfish', disabled: !help || hintOff() },
      { value: 'flip', label: 'Flip board', keywords: ['rotate', 'turn'] },
      { value: 'pgn', label: 'Copy PGN', disabled: !n, keywords: ['export', 'clipboard'] }] },
    { type: 'group', label: 'Review', items: [
      { value: 'first', label: 'Go to first position', disabled: !n },
      { value: 'prev', label: 'Previous move', disabled: cur() === 0 },
      { value: 'next', label: 'Next move', disabled: S.viewPly === null },
      { value: 'last', label: 'Go to current position', disabled: S.viewPly === null }] },
    { type: 'group', label: 'Play', items: [
      { value: 'mode', label: 'Switch mode…', keywords: ['online', 'two players', 'pass and play', 'stockfish', 'game mode'], items: [
        pick(S.mode === 'ai', 'mode:ai', 'vs Stockfish'), pick(S.mode === 'local', 'mode:local', 'Pass & play'), pick(online, 'mode:online', 'Online'), pick(S.mode === 'puzzle', 'mode:puzzle', 'Puzzles')] },
      { value: 'lvl', label: 'Stockfish strength…', keywords: ['level', 'difficulty', 'elo'], disabled: S.mode !== 'ai', items: LEVELS.map((L, i) => pick(S.lvl === i + 1, 'lvl:' + (i + 1), (i + 1) + ' · ' + L.n + ' · ~' + L.e + ' Elo')) }] },
    { type: 'group', label: 'Look', items: [
      { value: 'mood', label: 'Mood…', keywords: ['theme', 'colours', 'colors'], items: THEMES.map((t, i) => pick(S.theme === i, 'mood:' + i, t.n)) },
      { value: 'preset', label: 'Quick look…', keywords: ['effects', 'performance', 'lite', 'minimal', 'full'], items: ([['full', 'Full'], ['lite', 'Lite'], ['minimal', 'Minimal']] as const).map(([v, l]) => ({ value: 'preset:' + v, label: l })) },
      { value: 'pieces', label: 'Piece set…', keywords: ['pieces', 'style', 'images', 'letters'], items: SETS.map(s => pick(curSet().id === s.id, 'pieces:' + s.id, s.name)) },
      { value: 'anim', label: 'Animation style…', keywords: ['animation', 'motion', 'hop', 'snap', 'blink'], items: ANIMS.map(a => pick(curAnim().id === a.id, 'anim:' + a.id, a.name)) },
      { value: 'toggle', label: 'Turn an effect on or off…', keywords: ['settings', 'toggle', 'switch'], items: DEFS.flatMap(x => isFlag(x.k) ? [pick(S.cfg[x.k], 'toggle:' + x.k, x.t ?? x.k)] : []) },
      { value: 'settings', label: 'Open settings', keywords: ['preferences', 'options', 'customise', 'customize'] }] },
    { type: 'group', label: 'Panel', items: [{ value: 'tab:moves', label: 'Show moves' }, ...(S.mode === 'online' ? [{ value: 'tab:online', label: 'Show online games, lobbies and leaderboard' }] : [])] },
    { type: 'group', label: 'Help', items: [
      { value: 'issues', label: 'Show issues', keywords: ['bugs', 'github', 'feedback', 'tracker'] },
      { value: 'report', label: 'Report a bug', keywords: ['issue', 'feedback', 'problem', 'broken'] }] },
  ];
}
export const commandData = (): CommandData => commands();
const asMode = (v: string | null | undefined): Mode | null => v === 'ai' || v === 'local' || v === 'online' || v === 'puzzle' ? v : null;
/** Run a palette command; true when the palette should close. */
export function runCmd(v: string): boolean {
  const [k = '', arg] = v.split(':');
  if (isAct(k) && !arg) { act[k](); return k !== 'new'; }
  if (!arg) return false;
  if (k === 'mode') { const m = asMode(arg); if (m) openNew(m); return false; }
  else if (k === 'lvl') setLevel(arg);
  else if (k === 'mood') { S.cfg.colors = {}; applyTheme(Number(arg)); save(); emit(); }
  else if (k === 'preset') { if (isPreset(arg)) applyPreset(arg); }
  else if (k === 'toggle') { if (isFlag(arg)) setFlag(arg, !S.cfg[arg]); }
  else if (k === 'pieces') pickPieces(arg);
  else if (k === 'anim') pickAnim(arg);
  else if (k === 'tab') openMenu(arg);
  else return false;
  return true;
}
export function setCmdOpen(v: boolean) {
  if (v) { S.cmdPages = []; S.cmdQuery = ''; }
  S.cmdOpen = v; emit();
}
// the palette's trigger lives in the menu, which is usually closed, so Ctrl/⌘+K is bound here
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key?.toLowerCase() !== 'k') return;
  e.preventDefault();
  setCmdOpen(!S.cmdOpen);
});
export function cmdCrumb() {
  const top = S.cmdPages[S.cmdPages.length - 1], it = commands().flatMap(g => g.items).find(x => x.value === top);
  return it ? '> ' + it.label.replace('…', '') + ' >' : '>';
}

lastStyle = styleText();
setMode(S.mode, true);
void liBoot();
accountBoot();
void styleBoot();
