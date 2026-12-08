/* Chess: vs Stockfish, two players on one device, and online play (Firebase). */
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import type {
  UiCommandElement, UiDialogElement, UiDrawerElement, UiSegmentedControlElement, UiSliderElement,
  UiSwitchElement, UiTabsElement, UiTooltipElement,
} from '@ui-sdk/web';
import { $, $maybe, esc, uiSet, upgraded } from './dom';
import { startEngine } from './engine';
import { LEVELS, level } from './levels';
import { THEMES, THEME_VARS, buildGround } from './themes';
import { COLS, DEFS, FLAG_KEYS, PRESETS, defaultCfg, hexOk, isAmt, isFlag, isPreset, loadCfg, type AmtKey, type Cfg, type ColorKey, type FlagKey, type PresetName } from './settings';
import { FIREBASE_CONFIG } from './firebase-config';
import type { Db, DocHandle, Snap } from './online-db';
import type { GameDoc, Mode, PlayerDoc, QueueDoc, QueueKind, RatingDoc, Result, SideChoice } from './types';

declare global {
  interface Document { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void }
  interface HTMLElement { webkitRequestFullscreen?: () => void }
}

type MoveInput = string | { from: string; to: string; promotion?: string };
type Anim = Move | null | undefined;

window.addEventListener('error', e => { const el = $maybe('err'); if (el) el.textContent = 'Error: ' + e.message; });

const GLYPH: Record<PieceSymbol, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const glyph = (t: PieceSymbol) => GLYPH[t] + '︎';
const FILES = 'abcdefgh';
const ENGINE_URL = import.meta.env.BASE_URL + 'stockfish.asm.js';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A motion setting that is on, unless the system asks for reduced motion. */
const mo = (k: FlagKey) => !reduceMotion && cfg[k];

/** chess.js 1.x throws on illegal moves; the game code expects null. */
function play(g: Chess, m: MoveInput): Move | null {
  try { return g.move(m); } catch { return null; }
}

/* ---------- DOM ---------- */
const boardEl = $('board');
const stage = $('stage');
const tilt = $('tilt');
const dlg = $<UiDialogElement>('dlg');
const menu = $<UiDrawerElement>('menu');
const cmdk = $<UiDialogElement>('cmdk');
const cmd = $<UiCommandElement>('cmd');
const tabsEl = $<UiTabsElement>('tabs');
const ngmodeEl = $<UiSegmentedControlElement>('ngmode');
const osecEl = $<UiSegmentedControlElement>('osec');
const settabsEl = $<UiTabsElement>('settabs');
const newdlg = $<UiDialogElement>('newdlg');
const sideEl = $<UiSegmentedControlElement>('side');
const themesEl = $<UiSegmentedControlElement>('themes');
const levelEl = $<UiSliderElement>('level');
const autoflipEl = $<UiSwitchElement>('autoflip');
const tipEl = $<UiTooltipElement>('tbtip');
const pgnBtn = $<HTMLButtonElement>('pgn');

const tbOff = (id: string, off: boolean) => {
  const el = $(id), w = el.closest('ui-toolbar-button');
  if (w) w.toggleAttribute('disabled', off); else if (el instanceof HTMLButtonElement) el.disabled = off;
};
const tbHide = (id: string, hide: boolean) => { const el = $(id); (el.closest<HTMLElement>('ui-toolbar-button') ?? el).hidden = hide; };

/* ---------- state ---------- */
let game = new Chess();
let me: Color = 'w', choice: SideChoice = 'w', flipped = false, sel: Square | null = null, ready = false, over = false;
let evalCp = 0, pendingPromo: { from: Square; to: Square; animate: boolean } | null = null, hintMove: string | null = null;
let mode: Mode = 'ai', autoFlip = true, viewPly: number | null = null, theme = 0, lvl = 4;
let cfg: Cfg = defaultCfg();
let GX: Partial<Record<Square, string>> = {};

interface Saved { lvl?: number; side?: SideChoice; mode?: Mode; autoFlip?: boolean; theme?: number; cfg?: Cfg; fx?: string }
try {
  const s = JSON.parse(localStorage.getItem('sf-chess') ?? '{}') as Saved;
  if (Number(s.lvl) >= 1 && Number(s.lvl) <= 10) lvl = Math.round(Number(s.lvl));
  if (s.side === 'w' || s.side === 'b' || s.side === 'r') choice = s.side;
  if (s.mode === 'local' || s.mode === 'online') mode = s.mode;
  if (s.autoFlip === false) autoFlip = false;
  if (typeof s.theme === 'number' && s.theme >= 0) theme = s.theme;
  cfg = loadCfg(s.cfg, s.fx);
} catch { /* corrupted settings: use defaults */ }
const save = () => {
  try { localStorage.setItem('sf-chess', JSON.stringify({ lvl, side: choice, mode, autoFlip, theme, cfg } satisfies Saved)); } catch { /* storage blocked */ }
};

/* ---------- engine ---------- */
let searching: 'move' | 'hint' | null = null, pending: 'move' | 'hint' | null = null, stale = false;
const engine = startEngine(ENGINE_URL, {
  onLine: handleLine,
  onFallback: () => { $('engname').textContent = 'Stockfish could not start; using the built-in engine.'; },
  onStarted: (name, notes) => {
    engName = name;
    if (notes.length) $('err').textContent = 'Load notes: ' + notes.join(' · ');
  },
});
let engName = '';
const send = (c: string) => engine.send(c);

function handleLine(line: string) {
  if (line === 'uciok') { applyLevel(); send('isready'); }
  else if (line === 'readyok' && !ready) {
    ready = true; $('engname').textContent = 'Engine: ' + engName;
    if (mode === 'ai' && game.history().length === 0) newGame(); else render();
  }
  else if (line.startsWith('info') && searching === 'move' && !stale) parseInfo(line);
  else if (line.startsWith('bestmove')) onBest(line.split(' ')[1]);
}
setTimeout(() => { if (!ready) $('status').textContent = 'Loading Stockfish (about 1 MB)…'; }, 4000);

function applyLevel() { const L = level(lvl); send('setoption name Skill Level value ' + L.s); $('lvlname').textContent = L.n; }
function search(kind: 'move' | 'hint') {
  if (!ready) return;
  if (searching) { pending = kind; stale = true; send('stop'); return; }
  start(kind);
}
function start(kind: 'move' | 'hint') {
  searching = kind; stale = false;
  const L = level(lvl);
  if (kind === 'move') applyLevel();
  send('position fen ' + game.fen());
  if (kind === 'hint') { send('setoption name Skill Level value 20'); send('go movetime 900'); }
  else send('go movetime ' + L.t + (L.d ? ' depth ' + L.d : ''));
  if (kind === 'move') { $('think').textContent = 'Stockfish is thinking…'; updStat(); }
}
function stopAll() { pending = null; if (searching) { stale = true; send('stop'); } $('think').textContent = ''; updStat(); }
function onBest(mv: string | undefined) {
  const kind = searching, wasStale = stale;
  searching = null; stale = false;
  if (kind === 'hint') applyLevel();
  if (pending) { const p = pending; pending = null; start(p); return; }
  if (wasStale || !mv || mv === '(none)') return;
  if (kind === 'move' && mode === 'ai' && game.turn() !== me && !over) {
    $('think').textContent = ''; updStat();
    const r = play(game, { from: mv.slice(0, 2), to: mv.slice(2, 4), promotion: mv[4] ?? 'q' });
    if (r) after(r);
  } else if (kind === 'hint' && (mode === 'local' || game.turn() === me)) {
    const hm = hintMove = mv.slice(0, 4);
    const m = game.moves({ verbose: true }).find(x => x.from + x.to === hm);
    $('hinttxt').textContent = m ? 'Stockfish suggests ' + m.san : '';
    render();
  }
}
function parseInfo(line: string) {
  const m = line.match(/score (cp|mate) (-?\d+)/); if (!m) return;
  let v = Number(m[2]); v = m[1] === 'mate' ? (v > 0 ? 2000 : -2000) : v;
  evalCp = game.turn() === 'w' ? v : -v; drawEval();
}
function drawEval() {
  const p = 50 + 50 * (2 / (1 + Math.exp(-evalCp / 300)) - 1);
  $('evalfill').style.height = p + '%';
  $('evalbar').classList.toggle('flip', flipped);
  $('evalbar').title = 'Evaluation: ' + (Math.abs(evalCp) >= 2000 ? (evalCp > 0 ? 'White mates' : 'Black mates') : (evalCp > 0 ? '+' : '') + (evalCp / 100).toFixed(1));
}

/* ---------- board ---------- */
const side = (): Color => mode === 'local' ? game.turn() : me;   // whose pieces the person at the screen may move
const canMove = () => viewPly === null && !over && (mode === 'local' || (mode === 'online' ? onlineCanMove() : ready && game.turn() === me));
const cname = (c: Color) => c === 'w' ? 'White' : 'Black';
const sqName = (r: number, c: number) => (flipped ? FILES[7 - c]! + (r + 1) : FILES[c]! + (8 - r)) as Square;
const sqEl = (s: string) => boardEl.querySelector<HTMLElement>('[data-s="' + s + '"]');
/** The position after the first n moves (n < full.length). */
const posAt = (full: Move[], n: number) => new Chess(full[n]!.before);

function render(anim?: Anim) {
  const full = game.history({ verbose: true });
  if (viewPly !== null && viewPly >= full.length) viewPly = null;
  const live = viewPly === null, g = viewPly === null ? game : posAt(full, viewPly);
  const hist = viewPly === null ? full : full.slice(0, viewPly), last = hist[hist.length - 1];
  const targets = sel && live ? game.moves({ square: sel, verbose: true }) : [];
  let kingSq: Square | null = null;
  if (g.inCheck()) for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const s = (FILES[c]! + (8 - r)) as Square, p = g.get(s);
    if (p && p.type === 'k' && p.color === g.turn()) kingSq = s;
  }
  let h = '';
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const s = sqName(r, c), p = g.get(s), light = (r + c) % 2 === 0;
    const t = targets.find(m => m.to === s);
    let cls = 'sq ' + (light ? 'l' : 'd');
    if (last && (last.from === s || last.to === s)) cls += ' last';
    if (hintMove && (hintMove.slice(0, 2) === s || hintMove.slice(2) === s)) cls += ' last hintsq';
    if (sel === s) cls += ' sel';
    if (kingSq === s) cls += ' chk';
    if (t) cls += p || t.isEnPassant() ? ' cap' : ' mv';
    h += '<div class="' + cls + '" data-s="' + s + '" role="gridcell" aria-label="' + s + (p ? ' ' + (p.color === 'w' ? 'white ' : 'black ') + p.type : '') + '">';
    if (GX[s]) h += '<span class="gx" aria-hidden="true">' + GX[s] + '</span>';
    if (c === 0) h += '<span class="co r">' + s[1] + '</span>';
    if (r === 7) h += '<span class="co f">' + s[0] + '</span>';
    if (p) h += '<i class="glow ' + p.color + '"></i><span class="pc ' + p.color + '">' + glyph(p.type) + '</span>';
    h += '</div>';
  }
  boardEl.innerHTML = h;
  if (anim && mo('slide')) animateMove(anim);
  stage.classList.toggle('reviewing', !live);
  renderSide(full, hist.length);
}
/* slide the moved piece (and castling rook) from its old square; fade out a captured piece */
function slide(from: string, to: string, ms: number) {
  const a = sqEl(from), b = sqEl(to), pc = b?.querySelector<HTMLElement>('.pc:not(.ghost)'), gl = b?.querySelector<HTMLElement>('.glow');
  if (!a || !b || !pc) return;
  const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(), dx = ra.left - rb.left, dy = ra.top - rb.top;
  const opt: KeyframeAnimationOptions = { duration: ms, easing: 'cubic-bezier(.22,.8,.3,1)' };
  pc.style.zIndex = '5';
  pc.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(1.08)' }, { transform: 'translate(0,0) scale(1)' }], opt).onfinish = () => { pc.style.zIndex = ''; };
  // the piece's light travels with it, flaring a little while it moves
  gl?.animate([{ transform: 'translate(calc(-50% + ' + dx + 'px),calc(-50% + ' + dy + 'px)) scale(1.15)', opacity: 1 }, { transform: 'translate(-50%,-50%) scale(1)' }], opt);
}
function animateMove(m: Move) {
  const dist = Math.hypot(FILES.indexOf(m.from[0]!) - FILES.indexOf(m.to[0]!), Number(m.from[1]) - Number(m.to[1]));
  const ms = Math.round((170 + dist * 28) * 100 / cfg.speed);
  if (m.captured && cfg.capfx) {
    const at = m.isEnPassant() ? m.to[0]! + m.from[1]! : m.to, host = sqEl(at);
    if (host) {
      const g = document.createElement('span'); g.className = 'pc ghost ' + (m.color === 'w' ? 'b' : 'w'); g.textContent = glyph(m.captured);
      host.appendChild(g);
      g.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 1, offset: .55, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.55) rotate(-12deg)' }], { duration: ms + 160, easing: 'ease-in', fill: 'forwards' }).onfinish = () => g.remove();
    }
  }
  slide(m.from, m.to, ms);
  if (m.isKingsideCastle()) slide('h' + m.from[1], 'f' + m.from[1], ms + 60);
  if (m.isQueensideCastle()) slide('a' + m.from[1], 'd' + m.from[1], ms + 60);
  if (m.promotion) sqEl(m.to)?.querySelector('.pc:not(.ghost)')?.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.8) drop-shadow(0 0 8px gold)' }, { filter: 'brightness(1)' }], { duration: 500, delay: ms });
}
const PIECE_VAL: Partial<Record<PieceSymbol, number>> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const CAP_ORDER = 'qrbnp';
const plates = (): [string, Color][] => [['plateTop', flipped ? 'w' : 'b'], ['plateBot', flipped ? 'b' : 'w']];
function renderSide(full: Move[], n: number) {
  const hist = full.slice(0, n);
  const cell = (i: number) => full[i] ? '<span data-ply="' + (i + 1) + '"' + (i === n - 1 ? ' class="cur"' : '') + '>' + full[i]!.san + '</span>' : '<span></span>';
  let out = '';
  for (let i = 0; i < full.length; i += 2) out += '<span class="n">' + (i / 2 + 1) + '.</span>' + cell(i) + cell(i + 1);
  const mv = $('moves'); mv.innerHTML = out || '<span class="empty">Moves will appear here.</span>';
  const cur = mv.querySelector('.cur');
  if (viewPly === null) mv.scrollTop = mv.scrollHeight; else cur?.scrollIntoView({ block: 'nearest' });
  tbOff('nfirst', n === 0); tbOff('nprev', n === 0);
  tbOff('nnext', viewPly === null); tbOff('nlast', viewPly === null);
  pgnBtn.disabled = full.length === 0;
  $('movecount').textContent = full.length ? String(Math.ceil(full.length / 2)) : '';
  $('revnote').textContent = viewPly === null ? '' : viewPly === 0 ? 'Reviewing the starting position. Tap the board or press End to return to the game.'
    : 'Reviewing move ' + Math.ceil(viewPly / 2) + (viewPly % 2 ? '' : '…') + ' ' + full[viewPly - 1]!.san + '. Tap the board or press End to return to the game.';
  const cap: Record<Color, PieceSymbol[]> = { w: [], b: [] };
  hist.forEach(m => { if (m.captured) cap[m.color].push(m.captured); });
  const sortc = (a: PieceSymbol[]) => a.sort((x, y) => CAP_ORDER.indexOf(x) - CAP_ORDER.indexOf(y));
  const score = (c: Color) => cap[c].reduce((a, t) => a + (PIECE_VAL[t] ?? 0), 0);
  const toMove: Color = n % 2 === 0 ? 'w' : 'b';
  plates().forEach(([id, c]) => {
    const el = $(id), o: Color = c === 'w' ? 'b' : 'w', adv = score(c) - score(o), name = plateName(c), caps = sortc(cap[c]);
    el.dataset.c = c;
    el.classList.toggle('turn', !over && toMove === c);
    el.querySelector('.pname')!.textContent = name;
    el.querySelector('.pcaps')!.textContent = caps.map(glyph).join('');
    el.querySelector('.padv')!.textContent = adv > 0 ? '+' + adv : '';
    el.querySelector('.pstat')!.textContent = plateStat(c, toMove);
    el.setAttribute('aria-label', name + (caps.length ? ', has captured ' + caps.length + (caps.length === 1 ? ' piece' : ' pieces') : '') + (adv > 0 ? ', ahead by ' + adv : ''));
  });
  $('turndot').style.background = game.turn() === 'w' ? 'var(--pw)' : 'var(--pb)';
  tbOff('undo', hist.length === 0 || (mode === 'ai' && !ready));
  tbOff('hintb', over || !ready || viewPly !== null || (mode === 'ai' && game.turn() !== me));
  if (!over) {
    const chk = game.inCheck() ? 'Check! ' : '';
    $('status').textContent = mode === 'online' ? onlineStatus() : mode === 'local' ? chk + cname(game.turn()) + ' to move'
      : !ready ? 'Loading engine…' : game.turn() === me ? chk + 'Your move' : 'Stockfish to move';
  }
}
function plateStat(c: Color, toMove: Color) {
  if (over || viewPly !== null) return viewPly !== null && c === (flipped ? 'w' : 'b') ? 'reviewing' : '';
  if (mode === 'ai' && c !== me && searching === 'move' && !stale) return 'thinking…';
  if (toMove === c && game.inCheck()) return 'check';
  return '';
}
const updStat = () => { const t = game.turn(); plates().forEach(([id, c]) => { $(id).querySelector('.pstat')!.textContent = plateStat(c, t); }); };
function plateName(c: Color) {
  if (mode === 'ai') return c === me ? 'You' : 'Stockfish · ' + level(lvl).n;
  const d = mode === 'online' ? net.game : null;
  if (d?.[c]) return nm(d[c]) + (d.ranked ? ' (' + num(c === 'w' ? d.wr : d.br, ELO0) + ')' : '');
  return cname(c);
}
function tryMove(from: Square, to: Square, animate: boolean) {
  const ms = game.moves({ square: from, verbose: true }).filter(m => m.to === to);
  if (!ms.length) return false;
  if (ms.some(m => m.promotion)) { askPromo(from, to, animate); return true; }
  const r = play(game, { from, to }); autoHide(); after(animate ? r : null); return true;
}
const PROMO_NAMES = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' } as const;
function askPromo(from: Square, to: Square, animate: boolean) {
  pendingPromo = { from, to, animate };
  const c = side();
  openDlg('promo', 'Promote your pawn', 'Choose the piece it becomes. Esc cancels the move.',
    '<div class="promo">' + (['q', 'r', 'b', 'n'] as const).map(t => '<ui-dialog-close value="' + t + '"><button aria-label="Promote to ' + PROMO_NAMES[t] + '"><span class="pc ' + c + '">' + glyph(t) + '</span><span class="pl">' + PROMO_NAMES[t] + '</span></button></ui-dialog-close>').join('') + '</div>');
}
let flipTimer = 0;
function after(anim: Anim) {
  if (mode === 'online' && !net.applying) { viewPly = null; sel = null; checkOver(); render(anim); void push(); renderOnline(); return; }
  viewPly = null; sel = null; hintMove = null; $('hinttxt').textContent = '';
  checkOver(); render(anim);
  if (mode === 'local' && autoFlip && !over) {
    clearTimeout(flipTimer);
    const want = game.turn() === 'b';
    if (want !== flipped) flipTimer = window.setTimeout(() => turnBoard(want), mo('turnfx') ? 520 : 0);
  }
  if (mode === 'ai' && !over && game.turn() !== me) search('move');
}
function turnBoard(want: boolean) {
  if (!mo('turnfx')) { flipped = want; render(); drawEval(); return; }
  const fr = boardEl.parentElement!;
  fr.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(90deg) scale(.92)' }], { duration: 180, easing: 'ease-in' }).onfinish = () => {
    flipped = want; render();
    fr.animate([{ transform: 'rotate(-90deg) scale(.92)' }, { transform: 'rotate(0)' }], { duration: 200, easing: 'ease-out' });
  };
}
let overKey = '';
function checkOver() {
  let winner: Color | null = null, p: string;
  const d = mode === 'online' ? net.game : null;
  if (d?.result) {
    if (d.result === 'aborted') { over = true; $('status').textContent = 'Game aborted'; return; }
    winner = d.result === '1-0' ? 'w' : d.result === '0-1' ? 'b' : null;
    p = d.reason ? d.reason[0]!.toUpperCase() + d.reason.slice(1) : 'Game over';
  } else if (game.isGameOver()) {
    if (game.isCheckmate()) { winner = game.turn() === 'w' ? 'b' : 'w'; p = 'Checkmate'; }
    else p = game.isStalemate() ? 'Stalemate' : game.isThreefoldRepetition() ? 'Threefold repetition' : game.isInsufficientMaterial() ? 'Insufficient material' : '50-move rule';
  } else return;
  over = true;
  const t = !winner ? 'Draw' : mode === 'local' ? cname(winner) + ' wins!' : mode === 'online' ? (net.my ? (winner === net.my ? 'You win!' : 'You lost') : cname(winner) + ' wins')
    : winner === me ? 'You win!' : 'Stockfish wins';
  if (winner) { evalCp = winner === 'w' ? 2000 : -2000; drawEval(); }
  $('status').textContent = t + ' — ' + p.toLowerCase();
  const key = mode + (net.gid ?? '') + ':' + game.history().length + t;
  if (key === overKey) return; overKey = key;
  let extra = '';
  if (d) { const dl = ratingDelta(d); if (dl !== null) extra = ' · rating ' + (dl >= 0 ? '+' : '') + dl; }
  const close = (v: string, label: string, cls?: string) => '<ui-dialog-close value="' + v + '"><button' + (cls ? ' class="' + cls + '"' : '') + '>' + label + '</button></ui-dialog-close>';
  const again = mode !== 'online' ? close('new', 'Play again', 'pri')
    : d && net.my && (d.kind === 'quick' || d.kind === 'ranked') ? close('again', 'Play again', 'pri') : close('menu', 'Back to menu', 'pri');
  const body = '<div class="row dlgrow">' + again + close('review', 'Review game') + close('close', 'View board') + '</div>';
  const desc = p + ' after ' + Math.ceil(game.history().length / 2) + ' moves' + extra;
  setTimeout(() => { if (over && overKey === key) openDlg('over', t, desc, body); }, 600);
}
function newGame() {
  stopAll(); clearTimeout(flipTimer); game = new Chess(); over = false; viewPly = null; sel = null; hintMove = null; evalCp = 0;
  me = mode === 'local' ? 'w' : choice === 'r' ? (Math.random() < .5 ? 'w' : 'b') : choice;
  flipped = mode === 'ai' && me === 'b'; closeDlg(); $('hinttxt').textContent = '';
  send('ucinewgame'); drawEval(); render();
  if (mo('intro')) boardEl.querySelectorAll('.pc').forEach((pc, i) => pc.animate([{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: (i % 16) * 18, easing: 'ease-out', fill: 'backwards' }));
  if (mode === 'ai' && ready && me === 'b') search('move');
}
/* switch what you're playing. Only the New game dialog (and page load) call this, so a mode never changes by accident.
   resume: when going online, reopen the online game you were last in. */
function setMode(m: Mode, resume = false) {
  const was = mode; mode = m; save();
  ['undo', 'hintb'].forEach(id => tbHide(id, m === 'online'));
  $('onlinetab').hidden = m !== 'online'; $('ogame').hidden = m !== 'online';
  if (m !== 'online' && upgraded(tabsEl) && tabsEl.value === 'online') uiSet(tabsEl, 'value', 'moves');
  showEval();
  if (m === 'online') {
    stopAll(); clearTimeout(flipTimer); if (was !== 'online') resetBoard(); $('hinttxt').textContent = '';
    void netInit(); if (resume && net.ok && !net.gid && net.saved) openGame(net.saved);
    renderOnline(); modeLabel(); return;
  }
  if (net.gid) { net.saved = net.gid; closeGame(true); }
  if (net.queue) stopQueue(false);
  newGame(); modeLabel();
}
const showEval = () => { $('evalbar').style.visibility = mode === 'ai' && cfg.evalbar ? 'visible' : 'hidden'; };
/* the mode button on the board and the card at the top of the menu say what you're playing */
function modeLabel() {
  const d = net.game;
  const t = mode === 'ai' ? 'vs Stockfish · ' + level(lvl).n : mode === 'local' ? 'Pass & play'
    : net.queue ? 'Online · finding ' + (net.queue.kind === 'ranked' ? 'ranked' : 'quick') + ' game…'
    : d ? 'Online · ' + (d.kind === 'ranked' ? 'Ranked' : d.kind === 'quick' ? 'Quick play' : d.name || 'Lobby') : 'Online';
  $('modetxt').textContent = t; $('modecardtxt').textContent = t;
  $('corner').dataset.mode = mode;
}

/* ---------- online: quick play, ranked, lobbies (Firebase Anonymous Auth + Firestore) ---------- */
const ELO0 = 1200, STALE_Q = 5 * 60e3, IDLE_CLAIM = 3 * 60e3, ABORT_AFTER = 60e3;
interface Net {
  ok: boolean; started: boolean; msg: string; db: Db | null; uid: string | null; canWrite: boolean;
  names: Record<string, string>; myName: string | null; nameLoaded: boolean; renaming: boolean;
  rating: RatingDoc | null; ratingLoaded: boolean;
  gid: string | null; ref: DocHandle<GameDoc> | null; game: GameDoc | null; my: Color | null; unsubG: (() => void) | null;
  first: boolean; applying: boolean; busy: boolean;
  queue: { kind: QueueKind; since: number } | null; qList: QueueDoc[]; qUnsub: (() => void) | null; qTimer: number; tick: number;
  all: GameDoc[]; board: RatingDoc[]; rated: Record<string, boolean>; saved: string | null;
  /** which list the Online tab shows */
  osec: OnlineSection;
}
type OnlineSection = 'games' | 'lobbies' | 'board';
const net: Net = {
  ok: false, started: false, msg: '', db: null, uid: null, canWrite: true, names: {}, myName: null, nameLoaded: false, renaming: false,
  rating: null, ratingLoaded: false, gid: null, ref: null, game: null, my: null, unsubG: null, first: false, applying: false, busy: false,
  queue: null, qList: [], qUnsub: null, qTimer: 0, tick: 0, all: [], board: [], rated: {}, saved: null, osec: 'games',
};
try { net.saved = localStorage.getItem('sf-chess-game'); } catch { /* storage blocked */ }
const okUci = (x: unknown): x is string => typeof x === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(x);
const uciOf = (m: Move) => m.from + m.to + (m.promotion ?? '');
const fromUci = (x: string) => ({ from: x.slice(0, 2), to: x.slice(2, 4), promotion: x[4] });
const idOk = (x: unknown): x is string => typeof x === 'string' && /^[A-Za-z0-9_\-.~:@+]{1,120}$/.test(x);
const num = (v: unknown, d: number): number => typeof v === 'number' && isFinite(v) ? v : d;
const ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => ALPH[Math.floor(Math.random() * ALPH.length)]).join('');
const nm = (id: string | null | undefined) => !id ? 'Open seat' : id === net.uid ? 'You' : (net.names[id] || 'Player');
const mmss = (ms: number) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const errCode = (e: unknown) => (e && typeof e === 'object' && 'code' in e && typeof e.code === 'string') ? e.code : '';
function oMsg(t: string) { net.msg = t; renderOnline(); }
function saveGid(id: string | null) { try { if (id) localStorage.setItem('sf-chess-game', id); else localStorage.removeItem('sf-chess-game'); } catch { /* storage blocked */ } }
/** Narrowing helpers: online actions only run after netInit succeeded. */
const dbOf = () => { if (!net.db || !net.uid) throw new Error('Not connected'); return { db: net.db, uid: net.uid }; };

async function needNames(ids: (string | null | undefined)[]) {
  const miss = [...new Set(ids)].filter((i): i is string => idOk(i) && i !== net.uid && !(i in net.names));
  const db = net.db;
  if (!miss.length || !db) return;
  miss.forEach(i => { net.names[i] = ''; });
  await Promise.all(miss.map(async i => {
    try { const s = await db.doc<PlayerDoc>('players/' + i).get(); const n = s.exists && s.data()?.name; net.names[i] = typeof n === 'string' ? n.slice(0, 24) : ''; } catch { /* keep "Player" */ }
  }));
  renderOnline(); if (net.game) renderSide(game.history({ verbose: true }), viewPly ?? game.history().length);
}
const cleanName = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
async function saveName(v: string) {
  const name = cleanName(v);
  if (document.activeElement instanceof HTMLElement && document.activeElement.id === 'nick') document.activeElement.blur();
  if (!name) return oMsg('Enter a nickname (up to 24 characters).');
  try {
    const { db, uid } = dbOf();
    await db.doc<PlayerDoc>('players/' + uid).set({ name, created: Date.now() }, { merge: true });
    net.myName = name; net.renaming = false; net.msg = ''; renderOnline();
  } catch { oMsg('Could not save your nickname.'); }
}

async function netInit() {
  if (net.started) return; net.started = true; net.msg = 'Connecting…'; renderOnline();
  let cfg = FIREBASE_CONFIG;
  if (new URLSearchParams(location.search).has('emulator') && !cfg.apiKey) cfg = { apiKey: 'demo-key', projectId: 'demo-chess', authDomain: 'localhost' };
  if (!cfg.apiKey || !cfg.projectId) { net.msg = 'Online play is not set up yet: add your Firebase config to src/firebase-config.ts (see README).'; return renderOnline(); }
  let db: Db, uid: string;
  try { const m = await import('./online-db'); ({ db, uid } = await m.connect(cfg)); net.uid = uid; }
  catch (e) { net.started = false; net.msg = 'Could not connect to the game server' + (errCode(e) ? ' (' + errCode(e) + ')' : '') + '. Check your connection, then open Online again.'; return renderOnline(); }
  net.db = db;
  net.ok = true; net.msg = '';
  db.doc<PlayerDoc>('players/' + uid).onSnapshot(s => {
    const n = s.exists && s.data()?.name; net.myName = typeof n === 'string' && n ? n : null; net.nameLoaded = true; renderOnline();
  }, () => { net.nameLoaded = true; renderOnline(); });
  db.collection<GameDoc>('games').where('result', '==', '').limit(150).onSnapshot(s => {
    net.all = s.docs.filter(d => d.exists).map(d => d.data()).filter((d): d is GameDoc => !!d && idOk(d.id));
    renderOnline();
  }, () => oMsg('Could not load games.'));
  db.collection<RatingDoc>('ratings').orderBy('rating', 'desc').limit(15).onSnapshot(s => {
    net.board = s.docs.filter(d => d.exists).map(d => d.data()).filter((d): d is RatingDoc => !!d && idOk(d.uid));
    renderOnline();
  }, () => {});
  db.doc<RatingDoc>('ratings/' + uid).onSnapshot(s => {
    net.rating = s.exists ? s.data() ?? null : null; net.ratingLoaded = true;
    if (net.game) void applyRating(net.game); renderOnline();
  }, () => { net.ratingLoaded = true; });
  db.doc<QueueDoc>('queue/' + uid).onSnapshot(s => {
    const q = s.exists ? s.data() : undefined;
    if (q && idOk(q.game) && q.game !== net.gid) { stopQueue(true); openGame(q.game); }
  }, () => {});
  if (net.saved && mode === 'online') openGame(net.saved);
  renderOnline();
}
const myRating = () => num(net.rating?.rating, ELO0);

/* ----- matchmaking ----- */
async function joinQueue(kind: QueueKind) {
  if (!net.ok || !net.canWrite || net.queue) return;
  const { db, uid } = dbOf();
  closeGame(); resetBoard();
  net.queue = { kind, since: Date.now() }; net.msg = ''; renderOnline();
  try {
    await db.doc<QueueDoc>('queue/' + uid).set({ uid, kind, rating: myRating(), joined: Date.now(), game: '' });
  } catch (e) { net.queue = null; return oMsg('Could not join the queue' + (errCode(e) === 'permission-denied' ? ': permission denied (check the Firestore rules).' : '.')); }
  net.qUnsub = db.collection<QueueDoc>('queue').where('kind', '==', kind).limit(100).onSnapshot(s => {
    net.qList = s.docs.filter(d => d.exists).map(d => d.data()).filter((q): q is QueueDoc => !!q && idOk(q.uid)); void mmTick();
  }, () => {});
  net.qTimer = window.setInterval(() => {
    const el = $maybe('qtime'); if (el && net.queue) el.textContent = mmss(Date.now() - net.queue.since);
    if (++net.tick % 4 === 0) void mmTick();
  }, 1000);
}
function stopQueue(_keepDoc: boolean) {
  clearInterval(net.qTimer); net.qUnsub?.(); net.qUnsub = null; net.qList = [];
  if (net.db && net.uid) net.db.doc('queue/' + net.uid).delete().catch(() => {});
  net.queue = null; renderOnline();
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
async function createLobby() {
  if (!net.ok || !net.canWrite) return;
  const { db, uid } = dbOf();
  const name = ($maybe<HTMLInputElement>('lname')?.value ?? '').trim().slice(0, 40) || 'Casual game';
  let c = $maybe<HTMLSelectElement>('lcolor')?.value ?? 'r'; if (c === 'r') c = Math.random() < .5 ? 'w' : 'b';
  const priv = !!$maybe<HTMLInputElement>('lpriv')?.checked, id = newCode(), t = Date.now();
  try {
    await db.doc<GameDoc>('games/' + id).set({
      id, kind: 'lobby', ranked: false, w: c === 'w' ? uid : '', b: c === 'b' ? uid : '', wr: 0, br: 0,
      moves: [], result: '', reason: '', draw: '', open: true, private: priv, name, host: uid, created: t, updated: t, rated: {},
    });
    openGame(id);
  } catch (e) { oMsg('Could not create the lobby' + (errCode(e) ? ' (' + errCode(e) + ').' : '.')); }
}
async function joinGame(raw: string | undefined) {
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
function openGame(id: string) {
  if (!idOk(id) || !net.ok || !net.db) return;
  if (net.queue) stopQueue(false);
  closeGame(true);
  net.gid = id; net.first = true; net.msg = ''; saveGid(id);
  resetBoard();
  net.ref = net.db.doc<GameDoc>('games/' + id);
  const loadTimer = setTimeout(() => { if (!net.game && net.gid === id) oMsg('Still loading this game…'); }, 10000);
  net.unsubG = net.ref.onSnapshot(s => { clearTimeout(loadTimer); applyGame(s); }, () => { clearTimeout(loadTimer); oMsg('Lost the connection to this game.'); });
  renderOnline();
}
function closeGame(keepSaved = false) {
  net.unsubG?.(); net.unsubG = null;
  net.ref = null; net.game = null; net.gid = null; net.my = null;
  if (!keepSaved) saveGid(null);
}
function resetBoard() {
  game = new Chess(); over = false; viewPly = null; sel = null; hintMove = null; me = 'w'; flipped = false;
  closeDlg(); render();
}
function applyGame(snap: Snap<GameDoc>) {
  if (!snap.exists) { if (net.gid) { closeGame(); resetBoard(); oMsg('That game no longer exists.'); } return; }
  const d = snap.data(); if (!d || d.id !== net.gid) return;
  net.game = d;
  net.my = d.w === net.uid ? 'w' : d.b === net.uid ? 'b' : null;
  me = net.my ?? 'w';
  const wasFirst = net.first;
  if (net.first) { net.first = false; flipped = net.my === 'b'; }
  void needNames([d.w, d.b]);
  const mv = (Array.isArray(d.moves) ? d.moves : []).filter(okUci).slice(0, 1200);
  const cur = game.history({ verbose: true }).map(uciOf);
  net.applying = true;
  try {
    const same = mv.length === cur.length && mv.every((x, i) => x === cur[i]);
    if (!same) {
      let r: Move | null = null;
      const lastUci = mv[mv.length - 1];
      if (lastUci && mv.length === cur.length + 1 && cur.every((x, i) => x === mv[i])) r = play(game, fromUci(lastUci));
      if (!r) { const g = new Chess(); for (const x of mv) if (!play(g, fromUci(x))) break; game = g; }
      over = false; viewPly = null; sel = null; hintMove = null;
      checkOver(); render(r);
    } else { checkOver(); if (wasFirst) render(); else sideOnly(); }
  } finally { net.applying = false; }
  void applyRating(d); renderOnline();
}
async function push() {
  const ref = net.ref;
  if (!ref || !net.game) return;
  const mv = game.history({ verbose: true }).map(uciOf);
  let result: Result = '', reason = '';
  if (game.isCheckmate()) { result = game.turn() === 'w' ? '0-1' : '1-0'; reason = 'checkmate'; }
  else if (game.isStalemate()) { result = '1/2-1/2'; reason = 'stalemate'; }
  else if (game.isThreefoldRepetition()) { result = '1/2-1/2'; reason = 'repetition'; }
  else if (game.isInsufficientMaterial()) { result = '1/2-1/2'; reason = 'insufficient material'; }
  else if (game.isDraw()) { result = '1/2-1/2'; reason = '50-move rule'; }
  net.busy = true; sideOnly();
  try {
    await ref.update({ moves: mv, result, reason, draw: '', updated: Date.now() });
  } catch {
    oMsg('Your move could not be saved. Reloading the game…');
    ref.get().then(applyGame, () => {});
  } finally { net.busy = false; sideOnly(); }
}
async function setResult(result: Result, reason: string) {
  if (!net.ref) return;
  try { await net.ref.update({ result, reason, draw: '', open: false, updated: Date.now() }); } catch { oMsg('Could not update the game.'); }
}
async function setDraw(v: GameDoc['draw']) { if (!net.ref) return; try { await net.ref.update({ draw: v }); } catch { /* ignore */ } }
const winFor = (c: Color): Result => c === 'w' ? '1-0' : '0-1';
const other = (c: Color): Color => c === 'w' ? 'b' : 'w';
function ratingDelta(d: GameDoc): number | null {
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
const sideOnly = () => { const f = game.history({ verbose: true }); renderSide(f, viewPly ?? f.length); };
const onlineCanMove = () => { const d = net.game; return !!(d && net.my && d.w && d.b && !d.result && game.turn() === net.my && !net.busy); };
function onlineStatus() {
  const d = net.game;
  if (net.queue) return 'Finding an opponent…';
  if (!d) return net.gid ? 'Loading game…' : 'Play online';
  if (!d.w || !d.b) return 'Waiting for an opponent…';
  const chk = game.inCheck() ? 'Check! ' : '';
  if (!net.my) return chk + cname(game.turn()) + ' to move';
  return game.turn() === net.my ? chk + 'Your move' : "Opponent's move";
}

/* ----- panels: the open game (menu), who you are (Online tab), Games / Lobbies / Leaderboard (Online tab), and the Online pane of the New game dialog ----- */
const moveCount = (g: GameDoc) => Array.isArray(g.moves) ? g.moves.length : 0;
const ngOnlineOpen = () => upgraded(newdlg) && newdlg.open && ngMode === 'online';
function nickForm() {
  return '<div class="ocard"><b>' + (net.myName ? 'Change your nickname' : 'Choose a nickname') + '</b><p class="mute">Other players see this name in games, lobbies and the leaderboard.</p>' +
    '<div class="row"><input id="nick" maxlength="24" placeholder="Nickname" autocomplete="nickname" aria-label="Nickname" value="' + esc(net.myName ?? '') + '"><button class="pri" data-act="savename">Save</button>' +
    (net.myName ? '<button data-act="cancelname">Cancel</button>' : '') + '</div></div>';
}
const msgHtml = () => net.msg ? '<p class="omsg">' + esc(net.msg) + '</p>' : '';
const needsNick = () => !net.myName || net.renaming;
/* fill a box without wiping what someone is typing, an open <details>, or focus */
function fill(box: HTMLElement, h: string) {
  const active = document.activeElement;
  const keep = active && box.contains(active) ? active.id : '';
  if (keep === 'nick') return;
  const fields = () => box.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[id],select[id]');
  const vals: Record<string, string | boolean> = {};
  fields().forEach(el => { vals[el.id] = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value; });
  const open = [...box.querySelectorAll('details')].map(d => d.open);
  box.innerHTML = h;
  fields().forEach(el => {
    const v = vals[el.id];
    if (v === undefined) return;
    if (typeof v === 'boolean') { if (el instanceof HTMLInputElement) el.checked = v; } else el.value = v;
  });
  box.querySelectorAll('details').forEach((d, i) => { if (open[i]) d.open = true; });
  if (keep) $maybe(keep)?.focus();
}
function curCard() {
  const d = net.game, now = Date.now();
  if (net.queue) return '<div class="ocard searching"><b>Finding a ' + (net.queue.kind === 'ranked' ? 'ranked' : 'quick play') + ' opponent</b> <span id="qtime">' + mmss(now - net.queue.since) + '</span>' +
    '<p class="mute">' + net.qList.filter(q => q.uid !== net.uid && !q.game && now - num(q.joined, 0) < STALE_Q).length + ' other player(s) searching</p><div class="row"><button data-act="stopq">Cancel</button></div></div>';
  if (!net.gid) return '';
  const label = !d ? 'Loading…' : d.kind === 'ranked' ? 'Ranked game' : d.kind === 'quick' ? 'Quick play' : 'Lobby: ' + esc(d.name || 'Casual game');
  let h = '<div class="ocard"><div class="orow"><b>' + label + '</b><span class="badge">Code ' + esc(net.gid) + '</span></div>';
  if (d) {
    const rt = (id: string, r: number) => esc(nm(id)) + (d.ranked && id ? ' <span class="mute">(' + num(r, ELO0) + ')</span>' : '');
    h += '<div class="players"><span><i class="dot" style="background:var(--pw)"></i>' + rt(d.w, d.wr) + '</span><span><i class="dot" style="background:var(--pb)"></i>' + rt(d.b, d.br) + '</span></div>';
    const opp = net.my ? other(net.my) : 'w', moves = moveCount(d), idle = now - num(d.updated, now);
    if (!d.w || !d.b) h += '<p class="mute">Share code <b>' + esc(net.gid) + '</b>, or wait for someone to join from the lobby list.</p>';
    if (!net.my) h += '<p class="mute">You are watching this game.</p>';
    h += '<div class="row">';
    if (net.my && !d.result) {
      if (!d.w || !d.b) h += '<button data-act="cancel">Cancel lobby</button>';
      else {
        if (d.draw === opp) h += '<button class="pri" data-act="acceptdraw">Accept draw</button><button data-act="declinedraw">Decline</button>';
        else if (d.draw === net.my) h += '<button disabled>Draw offered</button>';
        else h += '<button data-act="offerdraw">Offer draw</button>';
        h += '<button data-act="resign">Resign</button>';
        if (game.turn() !== net.my && moves < 2 && idle > ABORT_AFTER) h += '<button data-act="abort">Abort game</button>';
        else if (game.turn() !== net.my && idle > IDLE_CLAIM) h += '<button data-act="claim">Claim win (opponent away)</button>';
      }
    }
    if (d.result && (d.kind === 'quick' || d.kind === 'ranked') && net.my) h += '<button class="pri" data-act="again" data-k="' + d.kind + '">Play again</button>';
    h += '<button data-act="leave">' + (d.result || !net.my ? 'Leave' : 'Leave for now') + '</button></div>';
    if (d.result) { const dl = ratingDelta(d); h += '<p class="mute">' + esc(resultText(d)) + (dl !== null ? ' · rating ' + (dl >= 0 ? '+' : '') + dl : '') + '</p>'; }
  }
  return h + '</div>';
}
function idRow() {
  const r = net.rating;
  return '<div class="orow"><span>Playing as <b>' + esc(net.myName) + '</b> · <b>' + myRating() + '</b> <span class="mute">' + (r ? num(r.wins, 0) + 'W ' + num(r.losses, 0) + 'L ' + num(r.draws, 0) + 'D' : 'unrated') + '</span></span><button data-act="rename">Rename</button></div>';
}
function lists() {
  const now = Date.now();
  const mine = net.all.filter(g => (g.w === net.uid || g.b === net.uid) && g.id !== net.gid);
  const lobbies = net.all.filter(g => g.open && !g.private && g.kind === 'lobby' && now - num(g.created, 0) < 3 * 3600e3 && g.w !== net.uid && g.b !== net.uid);
  const live = net.all.filter(g => !g.open && g.w && g.b && now - num(g.updated, 0) < 2 * 3600e3 && g.w !== net.uid && g.b !== net.uid).sort((a, b) => num(b.updated, 0) - num(a.updated, 0)).slice(0, 8);
  void needNames([...mine, ...lobbies, ...live].flatMap(g => [g.w, g.b, g.host]).concat(net.board.map(x => x.uid)));
  return { mine, lobbies, live };
}
function sectionHtml(sec: OnlineSection) {
  const { mine, lobbies, live } = lists();
  const dis = net.canWrite ? '' : ' disabled';
  if (sec === 'games') {
    let h = '<h3>Your games</h3>' + (mine.length ? mine.map(g => {
      const opp = g.w === net.uid ? g.b : g.w, myC: Color = g.w === net.uid ? 'w' : 'b';
      const turn: Color = moveCount(g) % 2 === 0 ? 'w' : 'b', st = !opp ? 'waiting' : turn === myC ? 'your move' : 'their move';
      return '<div class="orow"><span>vs ' + esc(opp ? nm(opp) : 'nobody yet') + ' <span class="mute">· ' + st + '</span></span><button data-act="open" data-id="' + esc(g.id) + '">Resume</button></div>';
    }).join('') : '<p class="mute">No other games in progress. Start one from New game.</p>');
    h += '<h3>Live games</h3>' + (live.length ? live.map(g => '<div class="orow"><span>' + esc(nm(g.w)) + ' vs ' + esc(nm(g.b)) + ' <span class="mute">· ' + (g.ranked ? 'ranked · ' : '') + 'move ' + Math.ceil((moveCount(g) + 1) / 2) + '</span></span><button data-act="open" data-id="' + esc(g.id) + '">Watch</button></div>').join('') : '<p class="mute">Nobody else is playing right now.</p>');
    return h;
  }
  if (sec === 'lobbies') {
    let h = lobbies.length ? lobbies.map(g => '<div class="orow"><span>' + esc(g.name || 'Casual game') + ' <span class="mute">· ' + esc(nm(g.host)) + ' · ' + (g.w ? 'you play Black' : 'you play White') + '</span></span><button data-act="join" data-id="' + esc(g.id) + '"' + dis + '>Join</button></div>').join('') : '<p class="mute">No open lobbies right now. Create one below.</p>';
    h += '<details class="ocard"' + (net.canWrite ? '' : ' hidden') + '><summary>Create a lobby</summary><div class="form"><input id="lname" maxlength="40" placeholder="Lobby name" autocomplete="off">' +
      '<select id="lcolor" aria-label="Your colour"><option value="r">Random colour</option><option value="w">I play White</option><option value="b">I play Black</option></select>' +
      '<label class="cbx"><input type="checkbox" id="lpriv"> Private (join by code only)</label><button class="pri" data-act="create">Create lobby</button></div></details>';
    h += '<div class="row"><input id="jcode" maxlength="8" placeholder="Game code" autocomplete="off" autocapitalize="characters" aria-label="Game code"><button data-act="code" data-src="jcode">Join or watch</button></div>';
    return h;
  }
  return net.board.length ? '<table class="lb"><thead><tr><th>#</th><th>Player</th><th>Rating</th><th>W/L/D</th></tr></thead><tbody>' + net.board.map((x, i) =>
    '<tr' + (x.uid === net.uid ? ' class="meRow"' : '') + '><td>' + (i + 1) + '</td><td>' + esc(nm(x.uid)) + '</td><td>' + num(x.rating, ELO0) + '</td><td>' + num(x.wins, 0) + '/' + num(x.losses, 0) + '/' + num(x.draws, 0) + '</td></tr>').join('') + '</tbody></table>' : '<p class="mute">No ranked games yet. Play one to get on the board.</p>';
}
function ngOnlineHtml() {
  let h = msgHtml();
  if (!net.ok) return h || '<p class="mute">Connecting…</p>';
  if (!net.nameLoaded) return h + '<p class="mute">Connecting…</p>';
  if (needsNick()) return h + nickForm();
  if (net.queue) return h + curCard();
  const off = net.canWrite ? '' : ' disabled';
  h += '<p class="mute ngwho">Playing as <b>' + esc(net.myName) + '</b> · rating <b>' + myRating() + '</b> <button class="linkbtn" data-act="rename">Rename</button></p>';
  h += '<div class="row qbtns"><button class="pri" data-act="quick"' + off + '><b>Quick play</b><small>Anyone, unrated</small></button><button class="pri alt" data-act="ranked"' + off + '><b>Ranked</b><small>Near your rating</small></button></div>';
  h += '<div class="row"><button data-act="browse" class="grow">Browse lobbies &amp; live games</button></div>';
  h += '<div class="row"><input id="ngcode" maxlength="8" placeholder="Game code" autocomplete="off" autocapitalize="characters" aria-label="Game code"><button data-act="code" data-src="ngcode">Join</button></div>';
  if (net.gid && net.game && !net.game.result && net.my) h += '<p class="mute">Starting another game leaves your current one; resume it any time from Online › Games.</p>';
  return h;
}
function renderOnline() {
  modeLabel();
  if (ngOnlineOpen()) fill($('ngonline'), ngOnlineHtml());
  if (mode !== 'online') return;
  const ready = net.ok && net.nameLoaded;
  const nickHere = ready && needsNick() && !ngOnlineOpen();
  fill($('ogame'), msgHtml() + (!net.ok && !net.msg ? '<p class="mute">Connecting…</p>' : '') + (nickHere ? nickForm() : ready ? curCard() : ''));
  fill($('oid'), ready && net.myName && !net.renaming ? idRow() : '');
  osecEl.hidden = !ready || needsNick();
  fill($('online'), ready && !needsNick() ? sectionHtml(net.osec) : '');
}
function resultText(d: GameDoc) {
  if (d.result === 'aborted') return 'Game aborted';
  const w = d.result === '1-0' ? 'w' : d.result === '0-1' ? 'b' : null;
  return (w ? cname(w) + ' won' : 'Draw') + (d.reason ? ' by ' + d.reason : '');
}
const isSection = (v: unknown): v is OnlineSection => v === 'games' || v === 'lobbies' || v === 'board';
osecEl.addEventListener('valuechange', e => { if (isSection(e.detail.value)) { net.osec = e.detail.value; renderOnline(); } });
/* one click handler for every online box (menu, Online tab, New game dialog) */
const OBOXES = ['ogame', 'oid', 'online', 'ngonline'];
function onlineAct(b: HTMLElement) {
  const a = b.dataset.act, d = net.game, fromDlg = !!b.closest('#ngonline');
  net.msg = '';
  // things that start or open a game from the New game dialog switch to online first
  const goOnline = (fn: () => void) => guard(b, () => { closeNew(); if (mode !== 'online') setMode('online'); fn(); });
  if (a === 'savename') void saveName($maybe<HTMLInputElement>('nick')?.value ?? '');
  else if (a === 'rename') { net.renaming = true; renderOnline(); $maybe('nick')?.focus(); }
  else if (a === 'cancelname') { net.renaming = false; renderOnline(); }
  else if (a === 'quick' || a === 'ranked') goOnline(() => { void joinQueue(a); openMenu('moves'); });
  else if (a === 'browse') goOnline(() => { net.osec = 'lobbies'; uiSet(osecEl, 'value', 'lobbies'); renderOnline(); openMenu('online'); });
  else if (a === 'code') {
    const v = $maybe<HTMLInputElement>(b.dataset.src ?? '')?.value;
    if (fromDlg) goOnline(() => void joinGame(v)); else void joinGame(v);
  }
  else if (a === 'stopq') stopQueue(false);
  else if (a === 'create') void createLobby();
  else if (a === 'join') void joinGame(b.dataset.id);
  else if (a === 'open') openGame(b.dataset.id ?? '');
  else if (a === 'leave') { closeGame(); resetBoard(); renderOnline(); }
  else if (a === 'again') { const k = b.dataset.k === 'ranked' ? 'ranked' : 'quick'; closeGame(); void joinQueue(k); }
  else if (!d || !net.my) return;
  else if (a === 'resign') { if (b.dataset.sure) void setResult(winFor(other(net.my)), 'resignation'); else { b.dataset.sure = '1'; b.textContent = 'Tap again to resign'; } }
  else if (a === 'offerdraw') void setDraw(net.my);
  else if (a === 'acceptdraw') void setResult('1/2-1/2', 'agreement');
  else if (a === 'declinedraw') void setDraw('');
  else if (a === 'claim') void setResult(winFor(net.my), 'abandonment');
  else if (a === 'abort') void setResult('aborted', '');
  else if (a === 'cancel') { net.ref?.delete().catch(() => {}); closeGame(); resetBoard(); renderOnline(); }
}
OBOXES.forEach(id => {
  $(id).addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-act]');
    if (b && !b.disabled) onlineAct(b);
  });
  $(id).addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const t = e.target as HTMLInputElement;
    if (t.id === 'nick') void saveName(t.value);
    else if (t.id === 'jcode' || t.id === 'ngcode') { const b = t.parentElement?.querySelector<HTMLElement>('[data-act=code]'); if (b) onlineAct(b); }
  });
});
setInterval(() => {
  if (mode === 'online' && net.game && !net.game.result && !/INPUT|SELECT/.test(document.activeElement?.tagName ?? '')) renderOnline();
}, 15000);
window.addEventListener('pagehide', () => { if (net.queue && net.db) net.db.doc('queue/' + net.uid).delete().catch(() => {}); });

/* ---------- input: click and drag ---------- */
let drag: { from: Square; el: HTMLSpanElement; moved: boolean; x: number; y: number } | null = null;
boardEl.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (viewPly !== null) { goto(game.history().length); return; }
  const sq = (e.target as Element).closest<HTMLElement>('.sq'); if (!sq || !canMove()) return;
  const s = sq.dataset.s as Square, p = game.get(s);
  if (sel && sel !== s && tryMove(sel, s, true)) return;
  if (p && p.color === side()) {
    sel = s; render();
    const el = document.createElement('span'); el.className = 'pc ' + p.color + ' drag'; el.textContent = glyph(p.type);
    const anyPc = boardEl.querySelector('.pc');
    if (anyPc) el.style.fontSize = getComputedStyle(anyPc).fontSize;
    drag = { from: s, el, moved: false, x: e.clientX, y: e.clientY };
    boardEl.setPointerCapture(e.pointerId);
  } else { sel = null; render(); }
});
boardEl.addEventListener('pointermove', e => {
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
  if (!drag.moved) { drag.moved = true; stage.appendChild(drag.el); sqEl(drag.from)?.classList.add('dragfrom'); }
  drag.el.style.left = e.clientX + 'px'; drag.el.style.top = e.clientY + 'px';
});
boardEl.addEventListener('pointerup', e => {
  if (!drag) return;
  const d = drag; drag = null; d.el.remove();
  if (!d.moved) return;
  const t = document.elementFromPoint(e.clientX, e.clientY), sq = t?.closest<HTMLElement>('.sq');
  const to = sq?.dataset.s as Square | undefined;
  if (!(to && to !== d.from && tryMove(d.from, to, false))) {
    render(); if (mo('slide') && sq) sqEl(d.from)?.querySelector('.pc')?.animate([{ transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 180 });
  } else if (mo('slide')) {
    sqEl(to)?.querySelector('.pc')?.animate([{ transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 160, easing: 'ease-out' });
  }
});
boardEl.addEventListener('pointercancel', () => { if (drag) { drag.el.remove(); drag = null; render(); } });

/* ---------- full screen ---------- */
const isFs = () => document.fullscreenElement === stage || document.webkitFullscreenElement === stage || document.body.classList.contains('max');
function updFs() { const t = isFs() ? 'Exit full screen' : 'Full screen'; $('fs').setAttribute('aria-label', t); $('fs').parentElement!.setAttribute('payload', t); }
function enterFs() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  const fallback = () => { document.body.classList.add('max'); updFs(); };
  try {
    if (navigator.maxTouchPoints > 0) fallback();   // touch devices: fill the page instead (iPad Safari interrupts real full screen with prompts)
    else if (stage.requestFullscreen) stage.requestFullscreen().then(updFs, fallback);
    else if (stage.webkitRequestFullscreen) { stage.webkitRequestFullscreen(); setTimeout(() => { if (!isFs()) fallback(); else updFs(); }, 300); }
    else fallback();
  } catch { fallback(); }
}
function exitFs() {
  document.body.classList.remove('max');
  try { if (document.fullscreenElement) void document.exitFullscreen(); else if (document.webkitFullscreenElement) document.webkitExitFullscreen?.(); } catch { /* not in full screen */ }
  updFs();
}
$('fsexit').onclick = exitFs;
document.addEventListener('fullscreenchange', updFs);
document.addEventListener('webkitfullscreenchange', updFs);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('max')) exitFs(); });
const mirror = () => { $('fsstatus').textContent = $('status').textContent; $('fsdot').style.background = $('turndot').style.background; };
new MutationObserver(mirror).observe($('status'), { childList: true, characterData: true, subtree: true });
new MutationObserver(mirror).observe($('turndot'), { attributes: true });

/* ---------- dialogs: promotion and game over share one ui-dialog; its close parts carry the choice ---------- */
let dlgKind: 'promo' | 'over' | null = null;
function openDlg(kind: 'promo' | 'over', title: string, desc: string, body: string) {
  dlgKind = kind; $('dlgtitle').textContent = title; $('dlgdesc').textContent = desc; $('dlgbody').innerHTML = body;
  void customElements.whenDefined('ui-dialog').then(() => { if (dlgKind === kind) dlg.open = true; });
}
function closeDlg() { dlgKind = null; if (upgraded(dlg) && dlg.open) dlg.open = false; }
dlg.addEventListener('openchange', e => {
  if (e.detail.value) return;
  const kind = dlgKind, v = e.detail.returnValue; dlgKind = null;
  if (kind === 'promo') {
    const pp = pendingPromo; pendingPromo = null;
    if (pp && typeof v === 'string' && 'qrbn'.includes(v || '-')) { const r = play(game, { from: pp.from, to: pp.to, promotion: v }); autoHide(); after(pp.animate ? r : null); } else render();
  } else if (kind === 'over') {
    if (v === 'new') setTimeout(newGame);
    else if (v === 'again') { const k = net.game?.kind === 'ranked' ? 'ranked' : 'quick'; closeGame(); void joinQueue(k); }
    else if (v === 'menu') { closeGame(); resetBoard(); renderOnline(); }
    else if (v === 'review') { goto(0); showTab('moves'); }
  }
});

/* ---------- review ---------- */
function goto(n: number) {
  const len = game.history().length, prev = viewPly ?? len;
  n = Math.max(0, Math.min(len, n));
  const full = game.history({ verbose: true });
  viewPly = n >= len ? null : n; sel = null;
  render(n === prev + 1 ? full[n - 1] : null);
}
const cur = () => viewPly ?? game.history().length;
$('nfirst').onclick = () => goto(0);
$('nprev').onclick = () => goto(cur() - 1);
$('nnext').onclick = () => goto(cur() + 1);
$('nlast').onclick = () => goto(Infinity);
$('moves').addEventListener('click', e => { const t = (e.target as Element).closest<HTMLElement>('[data-ply]'); if (t) goto(Number(t.dataset.ply)); });
const NAV_KEYS: Record<string, () => number> = { ArrowLeft: () => cur() - 1, ArrowRight: () => cur() + 1, Home: () => 0, End: () => Infinity };
document.addEventListener('keydown', e => {
  // ui-sdk controls (tabs, toolbar, sliders…) use the arrow keys themselves
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (e.target as Element).closest?.('input,select,textarea,[data-slot],[contenteditable]')) return;
  const to = NAV_KEYS[e.key];
  if (to) { goto(to()); e.preventDefault(); }
});
pgnBtn.onclick = () => {
  const done = (t: string) => { pgnBtn.textContent = t; setTimeout(() => { pgnBtn.textContent = 'Copy PGN'; }, 1600); };
  try { navigator.clipboard.writeText(game.pgn()).then(() => done('Copied'), () => done('Copy blocked')); } catch { done('Copy blocked'); }
};

/* ---------- mood presets, with colours you can override one by one ---------- */
const colOf = (k: ColorKey): string => { const c = cfg.colors[k]; return hexOk(c) ? c : THEMES[theme]![k]; };
function applyTheme(i: number) {
  theme = THEMES[i] ? i : 0; const t = THEMES[theme]!, st = document.documentElement.style;
  for (const [k, cssVar] of Object.entries(THEME_VARS)) st.setProperty('--' + cssVar, colOf(k as ColorKey));
  const meta = document.querySelector<HTMLMetaElement>('meta[name=theme-color]'); if (meta) meta.content = colOf('bg');
  GX = buildGround(t);
  uiSet(themesEl, 'value', String(theme));
  COLS.forEach(([k]) => {
    const el = $maybe<HTMLInputElement>('col-' + k);
    if (el) { el.value = colOf(k); el.closest('.col')?.classList.toggle('custom', hexOk(cfg.colors[k])); }
  });
}
themesEl.innerHTML = '<ui-segmented-control-indicator></ui-segmented-control-indicator>' + THEMES.map((t, i) => '<ui-segmented-control-item value="' + i + '" style="--sl:' + t.lt + ';--sd:' + t.dk + ';--sw:' + t.pw + ';--sb:' + t.pb + ';--sg:' + t.lw + ';--sbg:' + t.bg + '"><span class="sw" aria-hidden="true"><i>♞</i><i>♞</i></span><span class="mname">' + t.n + '</span></ui-segmented-control-item>').join('');
themesEl.addEventListener('valuechange', e => {
  if (e.detail.value == null || Number(e.detail.value) === theme) return;
  cfg.colors = {}; applyTheme(Number(e.detail.value)); save(); render();
});
const colsEl = $('cols');
const isColor = (k: unknown): k is ColorKey => COLS.some(([c]) => c === k);
colsEl.innerHTML = COLS.map(([k, l]) => '<label class="col"><input type="color" id="col-' + k + '" data-col="' + k + '"><span>' + l + '</span><button type="button" class="colreset" data-colreset="' + k + '" aria-label="Reset ' + l + ' to the mood" title="Reset to the mood">↺</button></label>').join('');
colsEl.addEventListener('input', e => {
  const t = e.target as HTMLInputElement, k = t.dataset.col;
  if (isColor(k)) { cfg.colors[k] = t.value; applyTheme(theme); }
});
colsEl.addEventListener('change', e => { if ((e.target as HTMLElement).dataset.col) { save(); render(); } });
colsEl.addEventListener('click', e => {
  const k = (e.target as HTMLElement).dataset?.colreset; if (!isColor(k)) return;
  e.preventDefault(); delete cfg.colors[k]; applyTheme(theme); save(); render();
});
$('rescols').onclick = () => { cfg.colors = {}; applyTheme(theme); save(); render(); };

/* ---------- look-and-feel settings: built from SETTINGS, applied as body classes (on/off) and CSS variables (amounts) ---------- */
const pct = (v: number) => (v / 100).toFixed(3);
function applyCfg() {
  const b = document.body, st = document.documentElement.style;
  for (const k of FLAG_KEYS) b.classList.toggle('no-' + k, !cfg[k]);
  st.setProperty('--gxo', pct(cfg.gxAmt)); st.setProperty('--fogk', cfg.fogAmt + '%');
  st.setProperty('--bscale', pct(cfg.bsize)); st.setProperty('--pscale', pct(cfg.psize));
  st.setProperty('--glowk', pct(cfg.glowAmt)); st.setProperty('--glowsz', cfg.glowSize + '%'); st.setProperty('--glowsel', Math.round(cfg.glowSize * 1.38) + '%');
  st.setProperty('--grain', pct(cfg.grainAmt)); st.setProperty('--vig', pct(cfg.vigAmt));
  st.setProperty('--tiltk', pct(cfg.tiltAmt)); st.setProperty('--cornerop', pct(cfg.cornerOp));
  if (!mo('tilt')) tiltTo(0, 0);
  showEval();
  for (const x of DEFS) {
    const k = x.k as FlagKey | undefined;
    if (k) uiSet($<UiSwitchElement>('set-' + k), 'checked', cfg[k]);
    if (x.s) {
      const sk = x.s.k as AmtKey, el = $<UiSliderElement>('set-' + sk);
      uiSet(el, 'value', cfg[sk]);
      el.toggleAttribute('disabled', !!k && !cfg[k]);
      $('val-' + sk).textContent = cfg[sk] + x.s.u;
    }
  }
  const curPreset = (Object.keys(PRESETS) as PresetName[]).find(p => FLAG_KEYS.every(k => cfg[k] === (PRESETS[p][k] ?? defaultFlag(k))));
  $('presets').querySelectorAll<HTMLElement>('[data-preset]').forEach(el => el.classList.toggle('on', el.dataset.preset === curPreset));
}
const defaultFlag = (k: FlagKey) => DEFS.find(x => x.k === k)?.d ?? true;
document.querySelectorAll<HTMLElement>('[data-sec]').forEach(box => {
  box.innerHTML = DEFS.filter(x => x.sec === box.dataset.sec).map(x => {
    let h = '<div class="setrow' + (x.only ? ' only' : '') + '">';
    if (x.k) h += '<label class="swrow"><ui-switch id="set-' + x.k + '" data-set="' + x.k + '"><ui-switch-thumb></ui-switch-thumb></ui-switch>' + x.t + '</label>';
    if (x.s) h += '<div class="setslider"><div class="lvlhead"><span class="slabel">' + (x.only ? '<b>' + x.s.t + '</b>' : x.s.t) + '</span><b class="sval" id="val-' + x.s.k + '"></b></div>' +
      '<ui-slider id="set-' + x.s.k + '" data-set="' + x.s.k + '" min="' + x.s.min + '" max="' + x.s.max + '" default-value="' + cfg[x.s.k as AmtKey] + '" aria-label="' + (x.t ? x.t + ': ' : '') + x.s.t + '">' +
      '<ui-slider-control><ui-slider-track><ui-slider-indicator></ui-slider-indicator><ui-slider-thumb></ui-slider-thumb></ui-slider-track></ui-slider-control></ui-slider></div>';
    return h + '</div>';
  }).join('');
});
const setKey = (e: Event) => (e.target as Element).closest?.<HTMLElement>('[data-set]') ?? null;
const setview = $('setview');
// ui-sdk change events don't bubble, so the settings view listens in the capture phase
setview.addEventListener('checkedchange', e => {
  const el = setKey(e), k = el?.dataset.set, v = !!(e as CustomEvent<{ value: unknown }>).detail.value;
  if (!isFlag(k) || cfg[k] === v) return;
  cfg[k] = v; applyCfg(); save(); render();
}, true);
setview.addEventListener('valuechange', e => {
  const el = setKey(e), k = el?.dataset.set;
  if (!el || el.localName !== 'ui-slider' || !isAmt(k)) return;
  const v = Math.round(Number((e as CustomEvent<{ value: unknown }>).detail.value));
  if (cfg[k] === v) return;
  cfg[k] = v; applyCfg();
}, true);
setview.addEventListener('valuecommit', e => { if (setKey(e)) save(); }, true);
function applyPreset(p: PresetName) { for (const k of FLAG_KEYS) cfg[k] = PRESETS[p][k] ?? defaultFlag(k); applyCfg(); save(); render(); }
$('presets').addEventListener('click', e => { const p = (e.target as Element).closest<HTMLElement>('[data-preset]')?.dataset.preset; if (isPreset(p)) applyPreset(p); });
$<HTMLButtonElement>('resetall').onclick = e => {
  const b = e.currentTarget as HTMLButtonElement;
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to reset everything'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Reset all settings'; }, 3000); return; }
  delete b.dataset.sure; b.textContent = 'Reset all settings';
  cfg = defaultCfg(); applyTheme(0); applyCfg(); save(); render();
};

/* parallax: the board leans gently toward the pointer (or with the phone's tilt) */
let tiltRaf = 0, tx = 0, ty = 0;
function tiltTo(x: number, y: number) {
  tx = Math.max(-1, Math.min(1, x)); ty = Math.max(-1, Math.min(1, y));
  if (tiltRaf) return;
  tiltRaf = requestAnimationFrame(() => { tiltRaf = 0; tilt.style.setProperty('--px', tx.toFixed(3)); tilt.style.setProperty('--py', ty.toFixed(3)); });
}
const tiltOn = () => mo('tilt') && !drag && !isFs();
if (!reduceMotion) {
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    window.addEventListener('pointermove', e => {
      if (!tiltOn()) return;
      const r = tilt.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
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
applyTheme(theme);
applyCfg();

/* ---------- New game dialog: pick an opponent and options; nothing changes until Start (or Quick play / Ranked / Join) ---------- */
let ngMode: Mode = mode, ngSide: SideChoice = choice, ngLvl = lvl, ngFlip = autoFlip;
const inProgress = () => mode !== 'online' && game.history().length > 0 && !over;
const ngstart = $<HTMLButtonElement>('ngstart');
function ngShow() {
  $('ngai').hidden = ngMode !== 'ai'; $('nglocal').hidden = ngMode !== 'local'; $('ngonline').hidden = ngMode !== 'online';
  ngstart.hidden = ngMode === 'online';
  ngstart.textContent = 'Start game';
  delete ngstart.dataset.sure;
  $('ngwarn').hidden = true;
  if (ngMode === 'online') { void netInit(); fill($('ngonline'), ngOnlineHtml()); }
}
/* the first press of a button that would throw away a game in progress asks again */
function guard(btn: HTMLElement, fn: () => void) {
  if (!cfg.confirm || !inProgress() || btn.dataset.sure) { fn(); return; }
  btn.dataset.sure = '1';
  const w = $('ngwarn'); w.hidden = false;
  const n = game.history().length;
  w.textContent = 'This ends your current ' + (mode === 'ai' ? 'game against Stockfish' : 'pass-and-play game') + ' (' + Math.ceil(n / 2) + (n > 2 ? ' moves' : ' move') + '). Press again to continue.';
  if (btn.id === 'ngstart') btn.textContent = 'Abandon and start';
}
function openNew(m?: Mode) {
  ngMode = m ?? mode; ngSide = choice; ngLvl = lvl; ngFlip = autoFlip;
  uiSet(ngmodeEl, 'value', ngMode); uiSet(sideEl, 'value', ngSide); uiSet(levelEl, 'value', ngLvl); uiSet(autoflipEl, 'checked', ngFlip);
  $('lvlname').textContent = level(ngLvl).n;
  ngShow();
  void customElements.whenDefined('ui-dialog').then(() => { if (upgraded(cmdk) && cmdk.open) cmdk.open = false; newdlg.open = true; });
}
function closeNew() { if (upgraded(newdlg) && newdlg.open) newdlg.open = false; }
const asSide = (v: string | null | undefined): SideChoice | null => v === 'w' || v === 'b' || v === 'r' ? v : null;
const asMode = (v: string | null | undefined): Mode | null => v === 'ai' || v === 'local' || v === 'online' ? v : null;
newdlg.addEventListener('openchange', e => { if (!e.detail.value && net.renaming) { net.renaming = false; renderOnline(); } });
ngmodeEl.addEventListener('valuechange', e => { const m = asMode(e.detail.value); if (m && m !== ngMode) { ngMode = m; ngShow(); } });
sideEl.addEventListener('valuechange', e => { const c = asSide(e.detail.value); if (c) ngSide = c; });
levelEl.addEventListener('valuechange', e => { ngLvl = Math.max(1, Math.min(10, Math.round(Number(e.detail.value)) || 4)); $('lvlname').textContent = level(ngLvl).n; });
void customElements.whenDefined('ui-slider').then(() => { levelEl.format = v => level(v).n; });
autoflipEl.addEventListener('checkedchange', e => { ngFlip = !!e.detail.value; });
ngstart.onclick = () => guard(ngstart, () => {
  choice = ngSide; autoFlip = ngFlip; setLevel(ngLvl);
  closeNew(); setMode(ngMode); autoHide();
});
$('modechip').onclick = $('modecard').onclick = () => openNew();

/* ---------- actions: shared by the menu, the corner buttons and the command palette ---------- */
const usable = (id: string) => {
  const b = $(id), w = b.closest<HTMLElement>('ui-toolbar-button');
  return w ? !(w.hasAttribute('disabled') || w.hidden) : !((b instanceof HTMLButtonElement && b.disabled) || b.hidden);
};
const act = {
  new: () => openNew(),
  flip: () => { clearTimeout(flipTimer); turnBoard(!flipped); setTimeout(drawEval, 400); },
  hint: () => { if (usable('hintb') && !over && (mode === 'local' || game.turn() === me)) search('hint'); },
  undo: () => {
    if (!usable('undo')) return;
    stopAll(); clearTimeout(flipTimer); over = false; viewPly = null; closeDlg();
    game.undo(); if (mode === 'ai' && game.turn() !== me) game.undo();
    sel = null; hintMove = null; $('hinttxt').textContent = '';
    if (mode === 'local' && autoFlip) flipped = game.turn() === 'b';
    render();
    if (mode === 'ai' && game.turn() !== me) search('move');
  },
  fs: () => isFs() ? exitFs() : enterFs(),
  pgn: () => pgnBtn.click(),
  settings: () => openSettings(),
  first: () => goto(0), prev: () => goto(cur() - 1), next: () => goto(cur() + 1), last: () => goto(Infinity),
};
type ActKey = keyof typeof act;
const isAct = (k: string): k is ActKey => k in act;
$('newg').onclick = act.new;
$('flip').onclick = act.flip;
$('hintb').onclick = act.hint;
$('undo').onclick = act.undo;
$('fs').onclick = act.fs;
tipEl.addEventListener('payloadchange', e => { $('tbtipc').textContent = e.detail.value == null ? '' : String(e.detail.value); });
/* strength only changes when a game starts from the dialog or from the palette (which applies it to the game in progress) */
function setLevel(v: unknown) {
  lvl = Math.max(1, Math.min(10, Math.round(Number(v)) || 4));
  if (!searching) applyLevel(); save(); modeLabel(); if (mode === 'ai') render();
}
if (/Mac|iPhone|iPad/.test(navigator.platform)) { $('kbdcmd').textContent = '⌘ K'; $('cmdbtn').setAttribute('aria-keyshortcuts', 'Meta+K'); }
document.addEventListener('keydown', e => {
  if (e.key.toLowerCase() !== 'n' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if ((e.target as Element).closest?.('input,select,textarea,[contenteditable]')) return;
  if ((upgraded(newdlg) && newdlg.open) || (upgraded(cmdk) && cmdk.open) || (upgraded(dlg) && dlg.open)) return;
  e.preventDefault(); openNew();
});

/* ---------- menu drawer: a side panel on wide screens, a bottom sheet on phones; closed until you open it ---------- */
const narrow = matchMedia('(max-width: 700px)');
function placeMenu() {
  if (narrow.matches) { menu.setAttribute('side', 'bottom'); menu.setAttribute('snap-points', '0.46,0.92'); menu.setAttribute('default-snap-point', '0.46'); menu.setAttribute('modal-above', '0.46'); }
  else { menu.setAttribute('side', 'right'); ['snap-points', 'default-snap-point', 'modal-above'].forEach(a => menu.removeAttribute(a)); }
}
placeMenu();
narrow.addEventListener('change', () => { setMenu(false); placeMenu(); });
menu.addEventListener('openchange', e => document.body.classList.toggle('menu-open', !!e.detail.value));
function showView(v: 'main' | 'settings') { $('mainview').hidden = v !== 'main'; setview.hidden = v !== 'settings'; }
function openMenu(tab?: string) {
  showView('main');
  if (tab) uiSet(tabsEl, 'value', tab);
  void customElements.whenDefined('ui-drawer').then(() => { if (!menu.open) setMenu(true); });
}
const showTab = openMenu;
function openSettings(tab?: string) {
  if (tab) uiSet(settabsEl, 'value', tab);
  showView('settings');
  void customElements.whenDefined('ui-drawer').then(() => { if (!menu.open) setMenu(true); });
}
$('setbtn').onclick = () => openSettings();
/* auto-hide: your own move, a tap on the empty space around the board, or starting a game closes the menu */
// setting .open from code doesn't fire openchange, so keep body.menu-open in step here
function setMenu(v: boolean) { if (upgraded(menu)) menu.open = v; document.body.classList.toggle('menu-open', v); }
function autoHide() { if (cfg.autohide && upgraded(menu) && menu.open) setMenu(false); }
// capture phase: the board re-renders on pointerdown, which detaches e.target before it could bubble here
stage.addEventListener('pointerdown', e => { if (!(e.target as Element).closest('.boardcol')) autoHide(); }, true);
$('setback').onclick = () => showView('main');

/* ---------- command palette (ui-sdk Command in a Dialog, Ctrl/⌘+K) ---------- */
type CmdItem = { value: string; label: string; disabled?: boolean; keywords?: string[]; items?: CmdItem[] };
type CmdGroup = { type: 'group'; label: string; items: CmdItem[] };
function commands(): CmdGroup[] {
  const online = mode === 'online', n = game.history().length;
  const pick = (on: boolean, v: string, label: string): CmdItem => ({ value: v, label: (on ? '● ' : '○ ') + label });
  return [
    { type: 'group', label: 'Game', items: [
      { value: 'new', label: 'New game…', keywords: ['mode', 'start', 'restart'] },
      { value: 'undo', label: 'Take back move', disabled: online || !usable('undo') },
      { value: 'hint', label: 'Hint: ask Stockfish', disabled: online || !usable('hintb') },
      { value: 'flip', label: 'Flip board', keywords: ['rotate', 'turn'] },
      { value: 'fs', label: isFs() ? 'Exit full screen' : 'Full screen', keywords: ['fullscreen', 'maximise', 'maximize'] },
      { value: 'pgn', label: 'Copy PGN', disabled: !n, keywords: ['export', 'clipboard'] }] },
    { type: 'group', label: 'Review', items: [
      { value: 'first', label: 'Go to first position', disabled: !n },
      { value: 'prev', label: 'Previous move', disabled: cur() === 0 },
      { value: 'next', label: 'Next move', disabled: viewPly === null },
      { value: 'last', label: 'Go to current position', disabled: viewPly === null }] },
    { type: 'group', label: 'Play', items: [
      { value: 'mode', label: 'Switch mode…', keywords: ['online', 'two players', 'pass and play', 'stockfish', 'game mode'], items: [
        pick(mode === 'ai', 'mode:ai', 'vs Stockfish'), pick(mode === 'local', 'mode:local', 'Pass & play'), pick(online, 'mode:online', 'Online')] },
      { value: 'lvl', label: 'Stockfish strength…', keywords: ['level', 'difficulty', 'elo'], disabled: mode !== 'ai', items: LEVELS.map((L, i) => pick(lvl === i + 1, 'lvl:' + (i + 1), (i + 1) + ' · ' + L.n)) }] },
    { type: 'group', label: 'Look', items: [
      { value: 'mood', label: 'Mood…', keywords: ['theme', 'colours', 'colors'], items: THEMES.map((t, i) => pick(theme === i, 'mood:' + i, t.n)) },
      { value: 'preset', label: 'Quick look…', keywords: ['effects', 'performance', 'lite', 'minimal', 'full'], items: ([['full', 'Full'], ['lite', 'Lite'], ['minimal', 'Minimal']] as const).map(([v, l]) => ({ value: 'preset:' + v, label: l })) },
      { value: 'toggle', label: 'Turn an effect on or off…', keywords: ['settings', 'toggle', 'switch'], items: DEFS.flatMap(x => isFlag(x.k) ? [pick(cfg[x.k], 'toggle:' + x.k, x.t ?? x.k)] : []) },
      { value: 'settings', label: 'Open settings', keywords: ['preferences', 'options', 'customise', 'customize'] }] },
    { type: 'group', label: 'Panel', items: [{ value: 'tab:moves', label: 'Show moves' }, ...(online ? [{ value: 'tab:online', label: 'Show online games, lobbies and leaderboard' }] : [])] },
  ];
}
function runCmd(v: string) {
  const [k = '', arg] = v.split(':');
  if (isAct(k) && !arg) { act[k](); return k !== 'new'; }
  if (!arg) return false;
  if (k === 'mode') { const m = asMode(arg); if (m) openNew(m); return false; }
  else if (k === 'lvl') setLevel(arg);
  else if (k === 'mood') { cfg.colors = {}; applyTheme(Number(arg)); save(); render(); }
  else if (k === 'preset') { if (isPreset(arg)) applyPreset(arg); }
  else if (k === 'toggle') { if (isFlag(arg)) { cfg[arg] = !cfg[arg]; applyCfg(); save(); render(); } }
  else if (k === 'tab') openMenu(arg);
  else return false;
  return true;
}
void customElements.whenDefined('ui-command').then(() => { cmd.items = commands(); });
function resetPalette() {
  if (!upgraded(cmd)) return;
  cmd.items = commands(); cmd.api.setPages([]); cmd.api.setQuery('');
  $('cmdcrumb').textContent = '>';
}
cmdk.addEventListener('openchange', e => { if (e.detail.value) resetPalette(); });
// the palette's trigger lives in the menu, which is usually closed, so Ctrl/⌘+K is bound here
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
  e.preventDefault();
  if (!upgraded(cmdk)) return;
  if (cmdk.open) cmdk.open = false; else { resetPalette(); cmdk.open = true; }
});
cmd.addEventListener('pageschange', e => {
  const pg = e.detail.value, top = pg[pg.length - 1], it = commands().flatMap(g => g.items).find(x => x.value === top);
  $('cmdcrumb').textContent = it ? '> ' + it.label.replace('…', '') + ' >' : '>';
});
// mode:* and New game open the New game dialog, which closes the palette itself
cmd.addEventListener('action', e => { if (runCmd(e.detail.value)) cmdk.open = false; });

setMode(mode, true);
