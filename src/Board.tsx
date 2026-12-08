import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { Color, Move, PieceSymbol, Square } from 'chess.js';
import { FILES, S, addPremove, boardMounted, canMove, clearMarks, clearPremoves, curSet, dom, emit, evalTitle, goto, mo, plateName, plateStat, posAt, prePieces, preTargets, premoveSide, render, setDragging, setDrop, clearDrop, side, sqEl, sqName, toggleMark, tryMove, type Mark, type MarkColor } from './store';
import { pieceChar, pieceEl } from './packs';

/** A piece in the current set. data-p picks its image when the set is made of images (see packs.applySetCss). */
export function Piece({ c, t }: { c: Color; t: PieceSymbol }) {
  return <span className={'pc ' + c} data-p={c + t}>{pieceChar(curSet(), t)}</span>;
}

let drag: { from: Square; el: HTMLSpanElement; moved: boolean; x: number; y: number } | null = null;
/* a right-button (or draw mode) press draws: release on the same square for a circle, on another for an arrow */
let drawing = false;
const sqAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('#board .sq')?.dataset.s as Square | undefined;
const markColor = (e: ReactPointerEvent): MarkColor => e.shiftKey ? 'g' : e.ctrlKey || e.metaKey ? 'r' : e.altKey ? 'b' : 'o';
/** A move from the board: played now on your turn, or queued as a premove on the opponent's. */
const moveOrPremove = (from: Square, to: Square) => canMove() ? tryMove(from, to, true) : premoveSide() ? addPremove(from, to) : false;

function onDown(e: ReactPointerEvent<HTMLDivElement>) {
  e.preventDefault();
  const sq = (e.target as Element).closest<HTMLElement>('.sq');
  if (e.button === 2 || (S.drawMode && e.button === 0)) {
    if (e.button === 2) clearPremoves();   // right-click cancels the premoves (and still draws)
    if (drag) { endDrag(); S.sel = null; }
    if (!sq) return;
    const s = sq.dataset.s as Square;
    drawing = true; S.drawing = { from: s, to: s, c: S.drawMode ? 'o' : markColor(e) }; emit();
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
    drawing = false;
    const m = S.drawing, to = sqAt(e.clientX, e.clientY);
    S.drawing = null;
    if (m && to) toggleMark({ ...m, to }); else emit();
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
  if (drawing) { drawing = false; S.drawing = null; emit(); }
  if (drag) { endDrag(); render(); }
}

function Squares() {
  const full = S.game.history({ verbose: true });
  const live = S.viewPly === null, g = S.viewPly === null ? S.game : posAt(full, S.viewPly);
  const hist = S.viewPly === null ? full : full.slice(0, S.viewPly), last = hist[hist.length - 1];
  // on the opponent's turn the board shows your pieces where the queued premoves will put them
  const pre = live && !!S.premoves.length, pcs = pre ? prePieces() : null;
  const preSq = new Set(live ? S.premoves.flatMap(m => [m.from, m.to]) : []);
  const targets: { to: Square; ep: boolean }[] = !S.sel || !live ? []
    : canMove() ? S.game.moves({ square: S.sel, verbose: true }).map(m => ({ to: m.to, ep: m.isEnPassant() }))
    : preTargets(S.sel).map(to => ({ to, ep: false }));
  let kingSq: Square | null = null;
  if (g.inCheck()) for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const s = (FILES[c]! + (8 - r)) as Square, p = g.get(s);
    if (p && p.type === 'k' && p.color === g.turn()) kingSq = s;
  }
  const out = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const s = sqName(r, c), p = pcs ? pcs.get(s) : g.get(s), light = (r + c) % 2 === 0;
    const t = targets.find(m => m.to === s);
    let cls = 'sq ' + (light ? 'l' : 'd');
    if (last && (last.from === s || last.to === s)) cls += ' last';
    if (preSq.has(s)) cls += ' pre';
    if (S.hintMove && (S.hintMove.slice(0, 2) === s || S.hintMove.slice(2) === s)) cls += ' last hintsq';
    if (S.sel === s) cls += ' sel';
    if (kingSq === s) cls += ' chk';
    if (t) cls += p || t.ep ? ' cap' : ' mv';
    if (S.dragFrom === s) cls += ' dragfrom';
    const gx = S.GX[s];
    out.push(
      <div key={s} className={cls} data-s={s} role="gridcell" aria-label={s + (p ? ' ' + (p.color === 'w' ? 'white ' : 'black ') + p.type : '')}>
        {gx && <span className="gx" aria-hidden="true">{gx}</span>}
        {c === 0 && <span className="co r">{s[1]}</span>}
        {r === 7 && <span className="co f">{s[0]}</span>}
        {p && <><i className={'glow ' + p.color} /><Piece c={p.color} t={p.type} /></>}
      </div>,
    );
  }
  return out;
}

/* arrows and circles, drawn over the board in square units (0–8) */
const MARK_COL: Record<MarkColor, string> = { o: '#ffa41b', g: '#4fbf5a', r: '#e5484d', b: '#3d8ff0' };
function xy(s: Square) {
  const f = FILES.indexOf(s[0]!), r = Number(s[1]);
  return S.flipped ? [7 - f + .5, r - .5] : [f + .5, 8 - r + .5];
}
function MarkShape({ m, live }: { m: Mark; live?: boolean }) {
  const col = MARK_COL[m.c], [x0, y0] = xy(m.from), [x1, y1] = xy(m.to);
  if (m.from === m.to) return <circle cx={x0} cy={y0} r={.44} fill="none" stroke={col} strokeWidth={.075} opacity={live ? .6 : .85} />;
  // a knight's move bends: along the long side first, then the short one
  const dx = x1! - x0!, dy = y1! - y0!, knight = Math.abs(dx * dy) === 2;
  const pts = knight ? [[x0!, y0!], Math.abs(dy) > Math.abs(dx) ? [x0!, y1!] : [x1!, y0!], [x1!, y1!]] : [[x0!, y0!], [x1!, y1!]];
  const [ax, ay] = pts[pts.length - 2]!, len = Math.hypot(x1! - ax!, y1! - ay!), ux = (x1! - ax!) / len, uy = (y1! - ay!) / len;
  const head = .42, half = .3, bx = x1! - ux * head, by = y1! - uy * head;
  const line = [...pts.slice(0, -1), [bx, by]].map(p => p.join(',')).join(' ');
  return (
    <g opacity={live ? .6 : .82} fill={col} stroke={col}>
      <polyline points={line} fill="none" strokeWidth={.18} strokeLinejoin="round" />
      <polygon points={[[x1!, y1!], [bx - uy * half, by + ux * half], [bx + uy * half, by - ux * half]].map(p => p.join(',')).join(' ')} stroke="none" />
    </g>
  );
}
function Marks() {
  if (!S.marks.length && !S.drawing) return null;
  return (
    <svg className="marks" viewBox="0 0 8 8" aria-hidden="true">
      {S.marks.map(m => <MarkShape key={m.from + m.to} m={m} />)}
      {S.drawing && <MarkShape m={S.drawing} live />}
    </svg>
  );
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
            <div id="board" ref={boardRef} role="grid" aria-label="Chess board" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel} onContextMenu={e => e.preventDefault()}>
              <Squares />
              <Marks />
            </div>
          </div>
        </div>
      </div>
      <Plate c={S.flipped ? 'b' : 'w'} hist={hist} toMove={toMove} />
    </div>
  );
}
