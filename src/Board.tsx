import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { Color, Move, PieceSymbol, Square } from 'chess.js';
import { FILES, S, addPremove, boardMounted, canMove, checkCol, checkOf, checkSparks, clearMarks, clearPremoves, curSet, dom, emit, evalTitle, fxBurst, fxHost, fxLit, goto, groundTier, lightNow, pieceLight, mo, plateName, plateStat, posAt, prePieces, premoveSide, render, selTargets, setDragging, setDrop, clearDrop, side, sqEl, sqName, toggleMark, tryMove, type MarkColor } from './store';
import { Clock } from './Lichess';
import { pieceChar, pieceEl } from './packs';
import { Plan } from './Plan';

/** A piece in the current set. data-p picks its image when the set is made of images (see packs.applySetCss). */
export function Piece({ c, t, style }: { c: Color; t: PieceSymbol; style?: CSSProperties }) {
  return <span className={'pc ' + c} data-p={c + t} style={style}>{pieceChar(curSet(), t)}</span>;
}
/** The light a piece stands in, as CSS variables its colour is mixed from (style.css, .fx-lit): colour, amount and dimming. */
function litStyle(l: ReturnType<typeof pieceLight>): CSSProperties | undefined {
  return l ? { '--tc': l.col, '--ta': l.amt + '%', '--td': l.dim + '%' } as CSSProperties : undefined;
}

/** a square's screen column and row, honouring the board's orientation */
const colOf = (s: Square) => S.flipped ? 7 - FILES.indexOf(s[0]!) : FILES.indexOf(s[0]!);
const rowOf = (s: Square) => S.flipped ? Number(s[1]) - 1 : 8 - Number(s[1]);
/* hovering (or dragging over) a move target flares its dot and sheds sparks; capture brackets go red-hot */
let hot: HTMLElement | null = null;
function hover(x: number, y: number) {
  const el = S.sel ? document.elementFromPoint(x, y)?.closest<HTMLElement>('#board .sq') ?? null : null;
  const t = el && (el.classList.contains('mv') || el.classList.contains('cap')) ? el : null;
  if (t === hot) return;
  hot?.classList.remove('hot'); hot = t;
  if (!t || !mo('tgtfx')) return;
  t.classList.add('hot');
  fxBurst(t.dataset.s as Square, 'spark', t.classList.contains('cap') ? 10 : 6, t.classList.contains('cap') ? '#ff6a2a' : undefined);
}

let drag: { from: Square; el: HTMLSpanElement; moved: boolean; x: number; y: number } | null = null;
/* a right-button (or draw mode) press draws: release on the same square for a circle, on another for an arrow */
let drawing = false, cancelClick = false;
const sqAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('#board .sq')?.dataset.s as Square | undefined;
const markColor = (e: ReactPointerEvent): MarkColor => e.shiftKey ? 'g' : e.ctrlKey || e.metaKey ? 'r' : e.altKey ? 'b' : 'o';
/** A move from the board: played now on your turn, or queued as a premove on the opponent's. */
const moveOrPremove = (from: Square, to: Square) => canMove() ? tryMove(from, to, true) : premoveSide() ? addPremove(from, to) : false;

function onDown(e: ReactPointerEvent<HTMLDivElement>) {
  e.preventDefault();
  const sq = (e.target as Element).closest<HTMLElement>('.sq');
  if (e.button === 2 || (S.drawMode && e.button === 0)) {
    // a right-click with premoves queued only cancels them; dragging off the square still draws an arrow
    cancelClick = e.button === 2 && S.premoves.length > 0;
    if (cancelClick) clearPremoves();
    if (drag) { endDrag(); S.sel = null; }
    if (!sq) return;
    const s = sq.dataset.s as Square;
    drawing = true; setDragging(true); S.drawing = { from: s, to: s, c: S.drawMode ? 'o' : markColor(e) }; emit();
    e.currentTarget.setPointerCapture(e.pointerId);
    return;
  }
  if (e.button !== 0) return;
  clearMarks();   // a left-click on the board clears the arrows and circles
  if (S.viewPly !== null) { goto(S.game.history().length); return; }
  const pre = !canMove() && !!premoveSide();
  if (!sq || !(canMove() || pre)) return;
  const s = sq.dataset.s as Square, p = pre ? prePieces().get(s) : S.game.get(s);
  if (S.sel && S.sel !== s && moveOrPremove(S.sel, s)) return;
  if (p && p.color === (pre ? premoveSide() : side())) {
    S.sel = s; render();
    // the dragged piece follows the pointer outside React, so a drag never re-renders the board
    const el = pieceEl(curSet(), p.color, p.type, 'drag');
    const anyPc = dom.board?.querySelector('.pc');
    if (anyPc) el.style.fontSize = getComputedStyle(anyPc).fontSize;
    drag = { from: s, el, moved: false, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  } else { S.sel = null; render(); }
}
function onMove(e: ReactPointerEvent) {
  hover(e.clientX, e.clientY);
  if (drawing && S.drawing) {
    const to = sqAt(e.clientX, e.clientY) ?? S.drawing.from;
    if (to !== S.drawing.to) { S.drawing = { ...S.drawing, to }; emit(); }
    return;
  }
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
  if (!drag.moved) { drag.moved = true; setDragging(true); dom.stage?.appendChild(drag.el); S.dragFrom = drag.from; emit(); }
  drag.el.style.left = e.clientX + 'px'; drag.el.style.top = e.clientY + 'px';
}
function endDrag() {
  const d = drag; drag = null; setDragging(false);
  d?.el.remove();
  if (S.dragFrom) S.dragFrom = null;
  return d;
}
function onUp(e: ReactPointerEvent) {
  if (drawing) {
    drawing = false; setDragging(false);
    const m = S.drawing, to = sqAt(e.clientX, e.clientY);
    S.drawing = null;
    if (m && to && !(cancelClick && to === m.from)) toggleMark({ ...m, to }); else emit();
    return;
  }
  if (!drag) return;
  const d = endDrag()!;
  if (!d.moved) return;
  const t = document.elementFromPoint(e.clientX, e.clientY), sq = t?.closest<HTMLElement>('.sq');
  const to = sq?.dataset.s as Square | undefined;
  // a legal drop plays the animation style from where the pointer let go
  if (to && to !== d.from && canMove()) setDrop(e.clientX, e.clientY);
  if (!(to && to !== d.from && moveOrPremove(d.from, to))) {
    clearDrop(); render(); if (mo('slide') && sq) sqEl(d.from)?.querySelector('.pc')?.animate([{ transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 180 });
  }
}
function onCancel() {
  if (drawing) { drawing = false; setDragging(false); S.drawing = null; emit(); }
  if (drag) { endDrag(); render(); }
}

function Squares() {
  const full = S.game.history({ verbose: true });
  const live = S.viewPly === null, g = S.viewPly === null ? S.game : posAt(full, S.viewPly);
  const hist = S.viewPly === null ? full : full.slice(0, S.viewPly), last = hist[hist.length - 1];
  // on the opponent's turn the board shows your pieces where the queued premoves will put them
  const pre = live && !!S.premoves.length, pcs = pre ? prePieces() : null;
  const preTo = new Set(live ? S.premoves.map(m => m.to) : []);
  const targets = selTargets();
  const lm = fxLit() ? lightNow() : null;   // the glyph ramp and lit pieces show only while the effects layer draws the light
  const chk = checkOf(g), kingSq = chk?.king ?? null;
  // still spark glyphs mark the check when the effects layer isn't circling sparks there (Minimal, reduced motion, switched off)
  const still = chk && !checkSparks() ? { color: checkCol() } : null;
  const out = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const s = sqName(r, c), p = pcs ? pcs.get(s) : g.get(s), light = (r + c) % 2 === 0;
    const t = targets.find(m => m.to === s);
    let cls = 'sq ' + (light ? 'l' : 'd');
    if (last && (last.from === s || last.to === s)) cls += ' last';
    if (preTo.has(s)) cls += ' pre-to';
    if (S.hintMove && (S.hintMove.slice(0, 2) === s || S.hintMove.slice(2) === s)) cls += ' last hintsq';
    if (S.sel === s) cls += ' sel';
    if (kingSq === s) cls += ' chk';
    if (t) cls += p || t.ep ? ' cap' : ' mv';
    if (S.dragFrom === s) cls += ' dragfrom';
    const gt = groundTier(lm, s), gx = S.GX[s]?.[gt.tier];
    // move dots light up outward from the piece (--rd: king steps away) and pulse out of step with each other (--pd)
    const dot = t && S.sel ? { '--rd': Math.max(Math.abs(c - colOf(S.sel)), Math.abs(r - rowOf(S.sel))), '--pd': ((r * 5 + c * 3) % 7) * 230 + 'ms' } as CSSProperties : undefined;
    out.push(
      <div key={s} className={cls} data-s={s} style={dot} role="gridcell" aria-label={s + (p ? ' ' + (p.color === 'w' ? 'white ' : 'black ') + p.type : '')}>
        {gx && <span className={'gx' + (gt.cold ? ' cold' : '')} data-t={gt.tier} aria-hidden="true">{gx}</span>}
        {c === 0 && <span className="co r">{s[1]}</span>}
        {r === 7 && <span className="co f">{s[0]}</span>}
        {p && <><i className={'glow ' + p.color} /><Piece c={p.color} t={p.type} style={litStyle(pieceLight(lm, s))} /></>}
        {still && kingSq === s && <span className="chkm" style={still} aria-hidden="true"><i>*</i><i>+</i><i>'</i><i>+</i></span>}
        {still && chk?.by.includes(s) && <span className="chkm by" style={still} aria-hidden="true"><i>*</i></span>}
      </div>,
    );
  }
  return out;
}

const PIECE_VAL: Partial<Record<PieceSymbol, number>> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const CAP_ORDER = 'qrbnp';

/* pieces each side still has, replayed from the start: captures remove, promotions swap a pawn for the new piece */
type Count = Record<PieceSymbol, number>;
function material(hist: Move[]): Record<Color, Count> {
  const full = (): Count => ({ p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 }), left = { w: full(), b: full() };
  for (const m of hist) {
    if (m.captured) left[m.color === 'w' ? 'b' : 'w'][m.captured]--;
    if (m.promotion) { left[m.color].p--; left[m.color][m.promotion]++; }
  }
  return left;
}

function Plate({ c, hist, toMove }: { c: Color; hist: Move[]; toMove: Color }) {
  const o: Color = c === 'w' ? 'b' : 'w', name = plateName(c), left = material(hist);
  // only the net imbalance is shown: trades cancel out, so the row shrinks again when material evens up
  const caps: PieceSymbol[] = [];
  for (const t of CAP_ORDER as Iterable<PieceSymbol>) for (let i = left[c][t] - left[o][t]; i > 0; i--) caps.push(t);
  const score = (x: Color) => (Object.keys(left[x]) as PieceSymbol[]).reduce((a, t) => a + (PIECE_VAL[t] ?? 0) * left[x][t], 0);
  const adv = score(c) - score(o);
  const label = name + (caps.length ? ', up ' + caps.length + (caps.length === 1 ? ' piece' : ' pieces') : '') + (adv > 0 ? ', ahead by ' + adv : '');
  return (
    <div className={'plate' + (!S.over && toMove === c ? ' turn' : '')} data-c={c} aria-label={label}>
      <span className="pdot" /><span className="pname">{name}</span><span className="pstat">{plateStat(c, toMove)}</span>
      <span className="pcaps">{caps.map((t, i) => <Piece key={i} c={o} t={t} />)}</span><span className="padv">{adv > 0 ? '+' + adv : ''}</span>
      {S.mode === 'lichess' && <Clock c={c} />}
    </div>
  );
}

export function BoardColumn() {
  const boardRef = useRef<HTMLDivElement>(null), tiltRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dom.board = boardRef.current; dom.tilt = tiltRef.current; boardMounted();
    return () => { dom.board = null; dom.tilt = null; };
  }, []);
  const full = S.game.history({ verbose: true }), n = S.viewPly ?? full.length, hist = full.slice(0, n);
  const toMove: Color = n % 2 === 0 ? 'w' : 'b';
  const fill = 50 + 50 * (2 / (1 + Math.exp(-S.evalCp / 300)) - 1);
  return (
    <div className="boardcol">
      <Plate c={S.flipped ? 'w' : 'b'} hist={hist} toMove={toMove} />
      <div className="boardrow">
        <div className={'evalbar' + (S.flipped ? ' flip' : '')} title={evalTitle()} style={{ visibility: S.mode === 'ai' && S.cfg.evalbar ? 'visible' : 'hidden' }}>
          <i style={{ height: fill + '%' }} />
        </div>
        <div className="tilt" ref={tiltRef}>
          <div className="frame">
            <div id="board" ref={boardRef} role="grid" aria-label="Chess board" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel} onPointerLeave={() => hover(-1, -1)} onContextMenu={e => e.preventDefault()}>
              {/* the effects canvas (fx.ts) draws in here, over the squares and under the pieces */}
              <div className="fxl" ref={fxHost} aria-hidden="true" />
              <Squares />
            </div>
            {/* outside #board: inside it, the overlay would join the blend group of the moving piece lights */}
            <Plan />
          </div>
        </div>
      </div>
      <Plate c={S.flipped ? 'b' : 'w'} hist={hist} toMove={toMove} />
    </div>
  );
}
