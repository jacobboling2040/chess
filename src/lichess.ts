// Everything that talks to Lichess: message formats, sign-in, streams and requests. It knows nothing about the board or
// the store. scripts/lichess.test.mjs loads it straight into Node, so keep to types Node can strip and import only
// packages at runtime.
import { Chess, type Color } from 'chess.js';
import type { Result } from './types';

export type LiColor = 'white' | 'black';
export interface LiPlayer { id?: string; name?: string; title?: string | null; rating?: number; provisional?: boolean; aiLevel?: number }
export interface LiState {
  moves: string; wtime: number; btime: number; status: string; winner?: LiColor;
  wdraw?: boolean; bdraw?: boolean; wtakeback?: boolean; btakeback?: boolean;
}
export interface LiGameFull { type: 'gameFull'; id: string; rated: boolean; clock?: { initial: number; increment: number }; white: LiPlayer; black: LiPlayer; state: LiState }
export type LiGameEvent =
  | LiGameFull
  | (LiState & { type: 'gameState' })
  | { type: 'opponentGone'; gone: boolean; claimWinInSeconds?: number }
  | { type: 'chatLine' };
export interface LiGameInfo { gameId: string; color: LiColor; speed: string; variant: { key: string }; compat?: { board?: boolean }; ratingDiff?: number }
export type LiEvent = { type: 'gameStart' | 'gameFinish'; game: LiGameInfo } | { type: 'challenge' | 'challengeCanceled' | 'challengeDeclined' };

/* ---------- pure helpers ---------- */
// Rapid and Classical only: Lichess doesn't let apps like this one seek anything faster
export const TIME_CHOICES = ['10+0', '10+5', '15+10', '30+0', '30+20'] as const;
export type TimeChoice = typeof TIME_CHOICES[number];

export function seekBody(time: TimeChoice, rated: boolean): URLSearchParams {
  const [minutes = '10', increment = '0'] = time.split('+');
  return new URLSearchParams({ rated: String(rated), time: minutes, increment });
}

/** A live game this app can show and play. The ongoing-games list has no `compat`, so go by speed there. */
export function playable(g: LiGameInfo): boolean {
  if (g.variant.key !== 'standard' || g.speed === 'correspondence') return false;
  return g.compat ? g.compat.board === true : g.speed === 'rapid' || g.speed === 'classical';
}

/** The position after Lichess's move list, stopping at anything illegal. */
export function replay(moves: string, fen?: string): { game: Chess; ucis: string[] } {
  const game = new Chess(fen), ucis: string[] = [];
  for (const uci of moves.split(' ').filter(Boolean)) {
    const from = uci.slice(0, 2), piece = game.get(from as 'e1');
    let to = uci.slice(2, 4);
    // Lichess may write castling as the king taking its own rook
    if (piece?.type === 'k' && from[0] === 'e') {
      const rook = game.get(to as 'h1');
      if (rook?.type === 'r' && rook.color === piece.color) to = (to[0] === 'h' ? 'g' : 'c') + to[1];
    }
    try { game.move({ from, to, promotion: uci[4] }); } catch { break; }
    ucis.push(from + to + uci.slice(4));
  }
  return { game, ucis };
}

const plies = (moves: string) => moves.split(' ').filter(Boolean).length;

/** Time left for a side now, given when the state arrived. Lichess starts the clocks after both first moves. */
export function clockMs(s: LiState, c: Color, receivedAt: number, now: number): number {
  const n = plies(s.moves), running = s.status === 'started' && n >= 2 && (n % 2 === 0 ? 'w' : 'b') === c;
  return Math.max(0, (c === 'w' ? s.wtime : s.btime) - (running ? now - receivedAt : 0));
}

export function fmtClock(ms: number): string {
  const s = Math.floor(ms / 1000), two = (n: number) => String(n).padStart(2, '0');
  if (ms < 10000) return '0:0' + s + '.' + Math.floor(ms / 100) % 10;
  return s >= 3600 ? Math.floor(s / 3600) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60) : Math.floor(s / 60) + ':' + two(s % 60);
}

/** How Lichess says the game ended, or null while it's on. Only Lichess ends these games. */
export function resultOf(s: LiState, game: Chess): { result: Result; reason: string } | null {
  if (s.status === 'created' || s.status === 'started') return null;
  if (s.status === 'aborted' || s.status === 'noStart') return { result: 'aborted', reason: '' };
  const result: Result = s.winner === 'white' ? '1-0' : s.winner === 'black' ? '0-1' : '1/2-1/2';
  const drawn = () => game.isInsufficientMaterial() ? 'insufficient material' : game.isThreefoldRepetition() ? 'repetition'
    : game.isDrawByFiftyMoves() ? '50-move rule' : 'agreement';
  const reasons: Record<string, () => string> = {
    mate: () => 'checkmate', resign: () => 'resignation', stalemate: () => 'stalemate', outoftime: () => 'time',
    timeout: () => 'abandonment', draw: drawn, insufficientMaterialClaim: () => 'insufficient material', cheat: () => 'cheat detection',
  };
  return { result, reason: reasons[s.status]?.() ?? 'game over' };
}
