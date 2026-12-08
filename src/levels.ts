/** Strength presets: name, Stockfish Skill Level (s), max depth (d, 0 = no cap) and movetime in ms (t). */
export interface Level { n: string; s: number; d: number; t: number }

export const LEVELS: readonly Level[] = [
  { n: 'Beginner', s: 0, d: 1, t: 100 }, { n: 'Novice', s: 2, d: 2, t: 150 }, { n: 'Casual', s: 4, d: 3, t: 250 },
  { n: 'Club', s: 6, d: 5, t: 400 }, { n: 'Intermediate', s: 9, d: 7, t: 600 }, { n: 'Strong club', s: 12, d: 9, t: 800 },
  { n: 'Expert', s: 15, d: 12, t: 1100 }, { n: 'Master', s: 17, d: 15, t: 1500 }, { n: 'Grandmaster', s: 19, d: 18, t: 2000 },
  { n: 'Full strength', s: 20, d: 0, t: 3000 },
];

/** 1-based level number → preset (clamped). */
export const level = (n: number): Level => LEVELS[Math.max(0, Math.min(LEVELS.length - 1, Math.round(n) - 1))]!;
