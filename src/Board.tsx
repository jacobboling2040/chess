import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { Color, Move, PieceSymbol, Square } from 'chess.js';
import { FILES, S, boardMounted, canMove, curSet, dom, emit, evalTitle, goto, mo, plateName, plateStat, posAt, render, setDragging, setDrop, clearDrop, side, sqEl, sqName, tryMove } from './store';
import { pieceChar, pieceEl } from './packs';

/** A piece in the current set. data-p picks its image when the set is made of images (see packs.applySetCss). */
export function Piece({ c, t }: { c: Color; t: PieceSymbol }) {
  return <span className={'pc ' + c} data-p={c + t}>{pieceChar(curSet(), t)}</span>;
}

let drag: { from: Square; el: HTMLSpanElement; moved: boolean; x: number; y: number } | null = null;

function onDown(e: ReactPointerEvent<HTMLDivElement>) {
  e.preventDefault();
  if (S.viewPly !== null) { goto(S.game.history().length); return; }
  const sq = (e.target as Element).closest<HTMLElement>('.sq'); if (!sq || !canMove()) return;
  const s = sq.dataset.s as Square, p = S.game.get(s);
  if (S.sel && S.sel !== s && tryMove(S.sel, s, true)) return;
  if (p && p.color === side()) {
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
  if (!drag) return;
  const d = endDrag()!;
  if (!d.moved) return;
  const t = document.elementFromPoint(e.clientX, e.clientY), sq = t?.closest<HTMLElement>('.sq');
  const to = sq?.dataset.s as Square | undefined;
  // a legal drop plays the animation style from where the pointer let go
  if (to && to !== d.from) setDrop(e.clientX, e.clientY);
  if (!(to && to !== d.from && tryMove(d.from, to, true))) {
    clearDrop(); render(); if (mo('slide') && sq) sqEl(d.from)?.querySelector('.pc')?.animate([{ transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 180 });
  }
}
function onCancel() { if (drag) { endDrag(); render(); } }

function Squares() {
  const full = S.game.history({ verbose: true });
  const live = S.viewPly === null, g = S.viewPly === null ? S.game : posAt(full, S.viewPly);
  const hist = S.viewPly === null ? full : full.slice(0, S.viewPly), last = hist[hist.length - 1];
  const targets = S.sel && live ? S.game.moves({ square: S.sel, verbose: true }) : [];
  let kingSq: Square | null = null;
  if (g.inCheck()) for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const s = (FILES[c]! + (8 - r)) as Square, p = g.get(s);
    if (p && p.type === 'k' && p.color === g.turn()) kingSq = s;
  }
  const out = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const s = sqName(r, c), p = g.get(s), light = (r + c) % 2 === 0;
    const t = targets.find(m => m.to === s);
    let cls = 'sq ' + (light ? 'l' : 'd');
    if (last && (last.from === s || last.to === s)) cls += ' last';
    if (S.hintMove && (S.hintMove.slice(0, 2) === s || S.hintMove.slice(2) === s)) cls += ' last hintsq';
    if (S.sel === s) cls += ' sel';
    if (kingSq === s) cls += ' chk';
    if (t) cls += p || t.isEnPassant() ? ' cap' : ' mv';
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
            <div id="board" ref={boardRef} role="grid" aria-label="Chess board" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}>
              <Squares />
            </div>
          </div>
        </div>
      </div>
      <Plate c={S.flipped ? 'b' : 'w'} hist={hist} toMove={toMove} />
    </div>
  );
}
