import type { THEME_VARS } from './themes';

/* Look-and-feel settings: every effect has a switch, most have a slider for how much.
   sec: settings tab; k: on/off key; t: label; d: default; s: optional slider {k, t, min, max, d, u (unit)};
   only: a slider with no switch. PRESETS list what Lite and Minimal turn off. */
export type Section = 'board' | 'light' | 'motion' | 'ui';
/** f: optional formatter for the shown value (instead of value + u) */
interface Slider { k: string; t: string; min: number; max: number; d: number; u: string; f?: (v: number) => string }
interface SettingDef { sec: Section; k?: string; t?: string; d?: boolean; s?: Slider; only?: boolean }

/** Stockfish move delay, stored in tenths of a second */
export const fmtDelay = (v: number) => v ? (v / 10).toFixed(1) + ' s' : 'Off';

export const SETTINGS = [
  { sec: 'board', k: 'coords', t: 'Coordinates', d: true },
  { sec: 'board', k: 'targets', t: 'Show legal moves', d: true },
  { sec: 'board', k: 'lastmv', t: 'Highlight the last move', d: true },
  { sec: 'board', k: 'gx', t: 'Ground glyphs', d: true, s: { k: 'gxAmt', t: 'Visibility', min: 5, max: 100, d: 30, u: '%' } },
  { sec: 'board', k: 'fog', t: 'Fog around the edges', d: true, s: { k: 'fogAmt', t: 'Thickness', min: 5, max: 100, d: 55, u: '%' } },
  { sec: 'board', only: true, s: { k: 'bsize', t: 'Board size', min: 50, max: 100, d: 100, u: '%' } },
  { sec: 'board', only: true, s: { k: 'psize', t: 'Piece size', min: 70, max: 130, d: 100, u: '%' } },
  { sec: 'board', k: 'evalbar', t: 'Evaluation bar (vs Stockfish)', d: true },
  /* tenths of a second; the least time Stockfish takes per move, thinking included */
  { sec: 'board', only: true, s: { k: 'sfDelay', t: 'Stockfish move delay', min: 0, max: 100, d: 0, u: '', f: fmtDelay } },
  { sec: 'board', k: 'plates', t: 'Player name plates', d: true },
  { sec: 'board', k: 'caps', t: 'Captured pieces and score', d: true },
  /* the WebGL effects layer (fx.ts): it replaces the CSS piece lights and glow when it runs, and they come back if it can't */
  { sec: 'light', k: 'lighting', t: 'Stepped lighting', d: true, s: { k: 'darkAmt', t: 'Darkness', min: 0, max: 85, d: 35, u: '%' } },
  { sec: 'light', k: 'block', t: 'Pieces cast shadows', d: true },
  { sec: 'light', k: 'flicker', t: 'Flickering lights', d: true, s: { k: 'flickAmt', t: 'Flicker', min: 10, max: 100, d: 40, u: '%' } },
  { sec: 'light', k: 'bloom', t: 'Bloom', d: true },
  /* the mood's drifting glyphs (particles.ts): embers, snow, dust, bubbles... The keys keep their old names so saved settings still apply */
  { sec: 'light', k: 'embers', t: 'Drifting air', d: true, s: { k: 'emberAmt', t: 'Amount', min: 10, max: 100, d: 100, u: '%' } },
  { sec: 'light', k: 'airlight', t: 'Glowing particles light the floor', d: true },
  /* shader-pack effects: a low fog, sparkles on lit squares, and a tone curve over the board */
  { sec: 'light', k: 'haze', t: 'Drifting fog over the board', d: true, s: { k: 'hazeAmt', t: 'Thickness', min: 10, max: 100, d: 50, u: '%' } },
  { sec: 'light', k: 'glints', t: 'Glints on lit squares', d: true },
  { sec: 'light', k: 'grade', t: 'Colour grading', d: true, s: { k: 'gradeAmt', t: 'Strength', min: 10, max: 100, d: 60, u: '%' } },
  { sec: 'light', k: 'hiq', t: 'High-quality effects', d: true },
  { sec: 'light', k: 'glow', t: 'Piece lights', d: true, s: { k: 'glowAmt', t: 'Brightness', min: 10, max: 100, d: 100, u: '%' } },
  { sec: 'light', only: true, s: { k: 'glowSize', t: 'Light radius', min: 120, max: 420, d: 260, u: '%' } },
  { sec: 'light', k: 'halo', t: 'Glow around pieces', d: true },
  { sec: 'light', k: 'ambient', t: 'Background light', d: true },
  { sec: 'light', k: 'shadow', t: 'Board shadow', d: true },
  { sec: 'light', k: 'grain', t: 'Film grain', d: true, s: { k: 'grainAmt', t: 'Amount', min: 1, max: 30, d: 7, u: '%' } },
  { sec: 'light', k: 'vig', t: 'Vignette', d: true, s: { k: 'vigAmt', t: 'Darkness', min: 5, max: 100, d: 55, u: '%' } },
  /* the motion level (docs/look-and-feel.md): on is Lively (more flicker, embers, glyph shimmer and parallax), off is Gentle */
  { sec: 'motion', k: 'lively', t: 'Lively motion (off: gentle)', d: true },
  { sec: 'motion', k: 'breathe', t: 'Pieces breathe', d: true },
  { sec: 'motion', k: 'tilt', t: 'Board leans toward the pointer', d: true, s: { k: 'tiltAmt', t: 'Lean', min: 20, max: 300, d: 100, u: '%' } },
  { sec: 'motion', k: 'slide', t: 'Animate moves', d: true, s: { k: 'speed', t: 'Speed', min: 40, max: 250, d: 100, u: '%' } },
  { sec: 'motion', k: 'capfx', t: 'Capture effect', d: true },
  /* the debris and floor flashes of src/moments.ts, played on top of any animation style; the other switches keep their meaning */
  { sec: 'motion', k: 'momentfx', t: 'Move, capture and check effects', d: true },
  { sec: 'motion', k: 'turnfx', t: 'Spin the board when it turns', d: true },
  /* off, check is marked with still spark glyphs instead (key kept so saved settings carry over) */
  { sec: 'motion', k: 'pulse', t: 'Sparks circle a king in check', d: true },
  { sec: 'motion', k: 'intro', t: 'Pieces drop in on a new game', d: true },
  { sec: 'motion', k: 'planfx', t: 'Animate arrows and premoves', d: true },
  { sec: 'motion', k: 'tgtfx', t: 'Animate move dots', d: true },
  { sec: 'motion', k: 'uianim', t: 'Menu and dialog animations', d: true },
  { sec: 'ui', k: 'chip', t: 'Mode button on the board', d: true },
  { sec: 'ui', only: true, s: { k: 'cornerOp', t: 'Corner buttons when idle', min: 15, max: 100, d: 55, u: '%' } },
  { sec: 'ui', k: 'autohide', t: 'Hide the menu when you play', d: true },
  { sec: 'ui', k: 'push', t: 'Open menu moves the board aside', d: true },
  { sec: 'ui', k: 'confirm', t: 'Ask before abandoning a game', d: true },
] as const satisfies readonly SettingDef[];

type Def = (typeof SETTINGS)[number];
export type FlagKey = Extract<Def, { k: string }>['k'];
export type AmtKey = Extract<Def, { s: Slider }>['s']['k'];
export type ColorKey = keyof typeof THEME_VARS;

/** pieces / anim: ids of the piece set and animation style (see packs.ts). animV: 1 once a save has had the By piece default
    offered (a save without it whose style is Slide, the old default, moves to By piece). */
export type Cfg = Record<FlagKey, boolean> & Record<AmtKey, number> & { colors: Partial<Record<ColorKey, string>>; pieces: string; pieceTint: boolean; anim: string; animV: number };

/** Widened view of a setting, for code that loops over all of them. */
export const DEFS: readonly SettingDef[] = SETTINGS;
export const FLAG_KEYS = DEFS.flatMap(x => x.k ? [x.k as FlagKey] : []);
export const AMT_KEYS = DEFS.flatMap(x => x.s ? [x.s.k as AmtKey] : []);
export const isFlag = (k: unknown): k is FlagKey => FLAG_KEYS.includes(k as FlagKey);
export const isAmt = (k: unknown): k is AmtKey => AMT_KEYS.includes(k as AmtKey);

export type PresetName = 'full' | 'lite' | 'minimal';
export const PRESETS: Record<PresetName, Partial<Record<FlagKey, boolean>>> = {
  full: {},
  lite: { glow: false, tilt: false, grain: false, halo: false, flicker: false, bloom: false, hiq: false, lively: false, haze: false, airlight: false },
  // Minimal must never load the effects layer: lighting, embers, haze and glints are the switches that start it
  minimal: { glow: false, tilt: false, grain: false, halo: false, lively: false, breathe: false, lighting: false, flicker: false, bloom: false, embers: false, airlight: false, haze: false, glints: false, grade: false, hiq: false, gx: false, fog: false, vig: false, ambient: false, shadow: false, capfx: false, momentfx: false, intro: false, turnfx: false, planfx: false, tgtfx: false },
};
export const isPreset = (p: unknown): p is PresetName => p === 'full' || p === 'lite' || p === 'minimal';

export const defaultFlag = (k: FlagKey) => DEFS.find(x => x.k === k)?.d ?? true;

export function defaultCfg(): Cfg {
  const c: Record<string, unknown> = { colors: {}, pieces: 'glyph', pieceTint: true, anim: 'piece', animV: 1 };
  for (const x of DEFS) { if (x.k) c[x.k] = x.d; if (x.s) c[x.s.k] = x.s.d; }
  return c as Cfg;
}

/** Saved settings, keeping only known keys with the right type. Older saves had a single Full/Lite switch (fx). */
export function loadCfg(saved: unknown, legacyFx: unknown): Cfg {
  const cfg = defaultCfg();
  if (saved && typeof saved === 'object') {
    const s = saved as Record<string, unknown>;
    for (const k of FLAG_KEYS) if (typeof s[k] === 'boolean') cfg[k] = s[k];
    // a save from before a switch existed: if it was a preset, the new switch follows that preset (so Minimal stays minimal)
    const had = FLAG_KEYS.filter(k => typeof s[k] === 'boolean'), p = (Object.keys(PRESETS) as PresetName[]).find(p => had.every(k => cfg[k] === (PRESETS[p][k] ?? defaultFlag(k))));
    if (p && had.length < FLAG_KEYS.length) for (const k of FLAG_KEYS) if (!had.includes(k)) cfg[k] = PRESETS[p][k] ?? defaultFlag(k);
    for (const k of AMT_KEYS) if (typeof s[k] === 'number') cfg[k] = s[k];
    if (s.colors && typeof s.colors === 'object') cfg.colors = s.colors as Cfg['colors'];
    // kept even if that set isn't registered yet: one added from code may arrive after the settings load
    if (typeof s.pieces === 'string') cfg.pieces = s.pieces;
    if (typeof s.pieceTint === 'boolean') cfg.pieceTint = s.pieceTint;
    if (typeof s.anim === 'string') cfg.anim = s.anim === 'slide' && s.animV === undefined ? 'piece' : s.anim;
  } else if (legacyFx === 'lite') Object.assign(cfg, PRESETS.lite);
  return cfg;
}

/* What follows a signed-in player: taste and game choices. Everything else is about one screen (sizes, effects,
   layout) and stays on the device, so a phone going Lite doesn't take the laptop with it. */
export const SYNC_FLAGS: readonly FlagKey[] = ['coords', 'targets', 'lastmv', 'evalbar', 'plates', 'caps', 'confirm'];
export const isSynced = (k: FlagKey) => SYNC_FLAGS.includes(k);
const SYNC_CFG: readonly (keyof Cfg)[] = [...SYNC_FLAGS, 'sfDelay', 'colors', 'pieces', 'pieceTint', 'anim', 'animV'];
export const styleCfg = (cfg: Cfg): Partial<Cfg> => Object.fromEntries(SYNC_CFG.map(k => [k, cfg[k]]));
/** The device's settings with the account's style on top, checked like any saved settings. */
export function mergeStyle(device: Cfg, account: unknown): Cfg {
  if (!account || typeof account !== 'object') return device;
  const a = account as Record<string, unknown>, merged: Record<string, unknown> = { ...device };
  for (const k of SYNC_CFG) if (typeof a[k] === typeof device[k]) merged[k] = a[k];
  return loadCfg(merged, undefined);
}
export const styleAction = (accountHas: boolean, changedHere: boolean): 'push' | 'pull' => !accountHas || changedHere ? 'push' : 'pull';

/* colours you can override one by one on top of the mood; the rest of the palette follows the mood */
export const COLS: readonly [ColorKey, string][] = [
  ['lt', 'Light squares'], ['dk', 'Dark squares'], ['gl', 'Glyphs and coordinates'], ['pw', 'White pieces'], ['pb', 'Black pieces'],
  ['lw', 'White light'], ['lb', 'Black light'], ['acc', 'Accent'], ['bg', 'Background'], ['pn', 'Menu panel'], ['ink', 'Text'],
];
export const hexOk = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
