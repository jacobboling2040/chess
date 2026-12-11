import type { Color } from 'chess.js';

export type Mode = 'ai' | 'local' | 'online' | 'lichess' | 'puzzle';
export type SideChoice = Color | 'r';
export type GameKind = 'quick' | 'ranked' | 'lobby';
export type QueueKind = 'quick' | 'ranked';
export type Result = '' | '1-0' | '0-1' | '1/2-1/2' | 'aborted';

/** games/{id} */
export interface GameDoc {
  id: string;
  kind: GameKind;
  ranked: boolean;
  w: string;
  b: string;
  wr: number;
  br: number;
  moves: string[];
  result: Result;
  reason: string;
  draw: '' | Color;
  open: boolean;
  private: boolean;
  name: string;
  host: string;
  created: number;
  updated: number;
  rated: Partial<Record<Color, boolean>>;
}

/** queue/{uid} */
export interface QueueDoc {
  uid: string;
  kind: QueueKind;
  rating: number;
  joined: number;
  game: string;
}

/** ratings/{uid} */
export interface RatingDoc {
  uid: string;
  rating: number;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  updated: number;
}

/** players/{uid} */
export interface PlayerDoc {
  name: string;
  created: number;
}
