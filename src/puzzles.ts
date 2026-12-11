// The rules for solving a Lichess puzzle. It knows nothing about the board or the store, and the requests live in
// lichess.ts. scripts/puzzles.test.mjs loads it straight into Node, so keep to types Node can strip.
import { Chess, type Color } from 'chess.js';
import type { LiPuzzle } from './lichess';

export interface PuzzleStart { fen: string; last: { from: string; to: string; promotion?: string }; solver: Color }

/** Where the board starts: just before the opponent's move that sets the puzzle up. That move comes next. */
export function startOf(p: LiPuzzle): PuzzleStart {
  const g = new Chess(), sans = p.game.pgn.split(/\s+/).filter(s => s && !/^\d+\.+$/.test(s));
  for (const san of sans.slice(0, p.puzzle.initialPly)) g.move(san);
  const fen = g.fen(), m = g.move(sans[p.puzzle.initialPly]!);
  return { fen, last: { from: m.from, to: m.to, ...(m.promotion && { promotion: m.promotion }) }, solver: g.turn() };
}

/** A move is right if it's the listed one, or if it mates: Lichess accepts any mate. */
export function isRight(fen: string, uci: string, want: string): boolean {
  if (uci === want) return true;
  const g = new Chess(fen);
  try { g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return false; }
  return g.isCheckmate();
}

/** Puzzles seen on this device, newest last, so a player without an account isn't handed the same one again soon. */
export const seenAdd = (list: string[], id: string): string[] => [...list.filter(x => x !== id), id].slice(-200);

/** What to send to Lichess, if anything. As on lichess.org, a puzzle's result is sent once: a failure the moment it
    happens (so moving on doesn't dodge it), a win when it's solved cleanly. `reported` keeps the last 200 sent. */
export function reportOf(reported: string[], id: string, win: boolean): { send: { id: string; win: boolean } | null; reported: string[] } {
  if (reported.includes(id)) return { send: null, reported };
  return { send: { id, win }, reported: seenAdd(reported, id) };
}

// Lichess's own theme keys ("angles"), the common ones
export const THEMES = [
  { key: 'mix', name: 'Any' }, { key: 'mateIn1', name: 'Mate in 1' }, { key: 'mateIn2', name: 'Mate in 2' },
  { key: 'mateIn3', name: 'Mate in 3' }, { key: 'fork', name: 'Fork' }, { key: 'pin', name: 'Pin' }, { key: 'skewer', name: 'Skewer' },
  { key: 'discoveredAttack', name: 'Discovered attack' }, { key: 'hangingPiece', name: 'Hanging piece' },
  { key: 'sacrifice', name: 'Sacrifice' }, { key: 'deflection', name: 'Deflection' }, { key: 'backRankMate', name: 'Back rank mate' },
  { key: 'promotion', name: 'Promotion' }, { key: 'defensiveMove', name: 'Defensive move' }, { key: 'opening', name: 'Opening' },
  { key: 'middlegame', name: 'Middlegame' }, { key: 'endgame', name: 'Endgame' }, { key: 'short', name: 'Short' }, { key: 'long', name: 'Long' },
] as const;
export const DIFFICULTIES = ['easiest', 'easier', 'normal', 'harder', 'hardest'] as const;
export type Difficulty = typeof DIFFICULTIES[number];
export const themeName = (k: string) => THEMES.find(t => t.key === k)?.name ?? k.replace(/([A-Z])/g, ' $1').toLowerCase();
