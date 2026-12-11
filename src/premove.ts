/* Premoves: moves queued while it's the opponent's turn. Their targets are worked out from piece geometry alone
   (the opponent's pieces may move or be taken first); each one is checked for legality only when its turn comes. */
import type { Chess, Color, PieceSymbol, Square } from 'chess.js';

export type Pc = { color: Color; type: PieceSymbol };
export type Pieces = Map<Square, Pc>;
export type Premove = { from: Square; to: Square };

const F = 'abcdefgh';
const at = (f: number, r: number) => (F[f]! + (r + 1)) as Square;
const fr = (s: Square) => [F.indexOf(s[0]!), Number(s[1]) - 1] as const;
const on = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;

export function piecesOf(g: Chess): Pieces {
  const b: Pieces = new Map();
  for (const row of g.board()) for (const p of row) if (p) b.set(p.square, { color: p.color, type: p.type });
  return b;
}

/** The pieces with the queued premoves played on them: castling brings its rook, a pawn reaching the last rank becomes a queen. */
export function withPremoves(b: Pieces, list: Premove[]): Pieces {
  const out = new Map(b);
  for (const { from, to } of list) {
    const p = out.get(from); if (!p) break;
    const [f0, r0] = fr(from), [f1, r1] = fr(to);
    out.delete(from);
    if (p.type === 'k' && Math.abs(f1 - f0) === 2) {
      const rf = f1 > f0 ? 7 : 0, rook = out.get(at(rf, r0));
      if (rook) { out.delete(at(rf, r0)); out.set(at(f1 > f0 ? 5 : 3, r0), rook); }
    }
    out.set(to, p.type === 'p' && (r1 === 0 || r1 === 7) ? { color: p.color, type: 'q' } : p);
  }
  return out;
}

/** Where the piece on `from` could be premoved: any square its moves reach, stopping at its own pieces. It may target
    one of them (not the king) to recapture if the opponent takes it; a pawn only diagonally.
    `castle` says which castling rights are still possible. */
export function premoveTargets(b: Pieces, from: Square, castle: { k: boolean; q: boolean }): Square[] {
  const p = b.get(from); if (!p) return [];
  const [f, r] = fr(from), out: Square[] = [];
  const own = (x: number, y: number) => b.get(at(x, y))?.color === p.color;
  const add = (x: number, y: number) => { if (on(x, y) && !(own(x, y) && b.get(at(x, y))!.type === 'k')) out.push(at(x, y)); };
  const ray = (dx: number, dy: number) => { for (let x = f + dx, y = r + dy; on(x, y); x += dx, y += dy) { add(x, y); if (own(x, y)) break; } };
  const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], LINE = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  switch (p.type) {
    case 'p': {
      const d = p.color === 'w' ? 1 : -1;
      if (on(f, r + d) && !own(f, r + d)) { add(f, r + d); if (r === (p.color === 'w' ? 1 : 6) && !own(f, r + 2 * d)) add(f, r + 2 * d); }
      add(f - 1, r + d); add(f + 1, r + d);
      break;
    }
    case 'n': for (const [dx, dy] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) add(f + dx!, r + dy!); break;
    case 'b': for (const [dx, dy] of DIAG) ray(dx!, dy!); break;
    case 'r': for (const [dx, dy] of LINE) ray(dx!, dy!); break;
    case 'q': for (const [dx, dy] of [...DIAG, ...LINE]) ray(dx!, dy!); break;
    case 'k': {
      for (const [dx, dy] of [...DIAG, ...LINE]) add(f + dx!, r + dy!);
      const home = p.color === 'w' ? 0 : 7, rookAt = (x: number) => { const q = b.get(at(x, home)); return q?.color === p.color && q.type === 'r'; };
      const clear = (xs: number[]) => xs.every(x => !b.has(at(x, home)));
      if (f === 4 && r === home) {
        if (castle.k && rookAt(7) && clear([5, 6])) out.push(at(6, home));
        if (castle.q && rookAt(0) && clear([1, 2, 3])) out.push(at(2, home));
      }
    }
  }
  return out;
}
