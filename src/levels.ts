/** Strength presets: name, rough Elo (e), Stockfish Skill Level (s), max depth (d, 0 = no cap) and movetime in ms (t).
    Stockfish 10 has no UCI_Elo option, so e is an estimate of how each preset plays, not a setting. */
export interface Level { n: string; e: number; s: number; d: number; t: number }

export const LEVELS: readonly Level[] = [
  { n: 'Beginner', e: 600, s: 0, d: 1, t: 100 }, { n: 'Novice', e: 900, s: 2, d: 2, t: 150 }, { n: 'Casual', e: 1100, s: 4, d: 3, t: 250 },
  { n: 'Club', e: 1400, s: 6, d: 5, t: 400 }, { n: 'Intermediate', e: 1600, s: 9, d: 7, t: 600 }, { n: 'Strong club', e: 1800, s: 12, d: 9, t: 800 },
  { n: 'Expert', e: 2000, s: 15, d: 12, t: 1100 }, { n: 'Master', e: 2300, s: 17, d: 15, t: 1500 }, { n: 'Grandmaster', e: 2600, s: 19, d: 18, t: 2000 },
  { n: 'Full strength', e: 3000, s: 20, d: 0, t: 3000 },
];

/** 1-based level number → preset (clamped). */
export const level = (n: number): Level => LEVELS[Math.max(0, Math.min(LEVELS.length - 1, Math.round(n) - 1))]!;
/** e.g. "Club · ~1400 Elo" */
export const levelLabel = (n: number): string => { const L = level(n); return L.n + ' · ~' + L.e + ' Elo'; };
