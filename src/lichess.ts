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
/** A puzzle as Lichess sends it. `initialPly` is the index of the opponent's move that sets it up; `solution` alternates
    the solver's moves and the opponent's replies, starting with the solver's. */
export interface LiPuzzle {
  game: { id: string; pgn: string };
  puzzle: { id: string; rating: number; plays: number; initialPly: number; solution: string[]; themes: string[] };
}
export type LiEvent = { type: 'gameStart' | 'gameFinish'; game: LiGameInfo } | { type: 'challenge' | 'challengeCanceled' | 'challengeDeclined' };
export interface LiPerf { rating: number; prov?: boolean }
export type LiSpeed = 'rapid' | 'classical';
export type LiPerfs = Partial<Record<LiSpeed, LiPerf>>;

/* ---------- pure helpers ---------- */
// Rapid and Classical only: Lichess doesn't let apps like this one seek anything faster
export const TIME_CHOICES = ['10+0', '10+5', '15+10', '30+0', '30+20'] as const;
export type TimeChoice = typeof TIME_CHOICES[number];

export function seekBody(time: TimeChoice, rated: boolean): URLSearchParams {
  const [minutes = '10', increment = '0'] = time.split('+');
  return new URLSearchParams({ rated: String(rated), time: minutes, increment });
}

/** Which rating a time control plays for: Lichess counts 40 moves' worth of increment, and 25 minutes or more is classical. */
export function speedOf(time: TimeChoice): LiSpeed {
  const [minutes = '10', increment = '0'] = time.split('+');
  return Number(minutes) * 60 + 40 * Number(increment) < 1500 ? 'rapid' : 'classical';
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

/** When the countdown for `next` began. A draw offer or a reconnect can repeat the times from the last move: counting
    from now would hand back the time already spent. */
export const clockSince = (prev: LiState | null, since: number, next: LiState, now: number): number =>
  prev && prev.moves === next.moves && prev.wtime === next.wtime && prev.btime === next.btime ? since : now;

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

/* ---------- requests and streams ---------- */
let host = 'https://lichess.org';
/** Point the client somewhere else (the local fake). Set at build time only: from a link it would leak the token. */
export function useHost(h: string | undefined) { if (h) host = h.replace(/\/$/, ''); }

const SESSION = 'sf-chess-li-session', OAUTH = 'sf-chess-li-oauth';
export interface Session { token: string; id: string; name: string }
export function session(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION) ?? 'null') as Session | null;
    return s?.token && s.id && s.name ? s : null;
  } catch { return null; }
}
/** Drops the sign-in from this device without revoking it on Lichess. */
export function forgetHere() { try { localStorage.removeItem(SESSION); } catch { /* storage blocked */ } }

/** Writes a sign-in that came from the player's account. */
export function adopt({ token, id, name }: Session) {
  try { localStorage.setItem(SESSION, JSON.stringify({ token, id, name } satisfies Session)); } catch { /* storage blocked */ }
}
/** Why the device and the account are being compared: just signed in, just connected Lichess, or just opening Online. */
export type SyncWhy = 'signin' | 'connected' | 'open';
export function syncAction(why: SyncWhy, device: Session | null, account: Session | null): 'pull' | 'push' | 'none' {
  if (device?.token === account?.token) return 'none';
  if (why === 'connected' && device) return 'push';
  if (account) return 'pull';
  return why === 'signin' ? 'push' : 'none';
}
let rejected: (token: string) => void = () => {};
/** Hear about a token Lichess no longer accepts, so no other copy of it survives. */
export function onRejected(fn: (token: string) => void) { rejected = fn; }

/** `what`, `why` and `until` are filled for "too many requests": what was refused, in Lichess's words, and when to try again. */
export class LiError extends Error {
  status: number; what: string; why: string; until: number;
  constructor(status: number, what = '', why = '', until = 0) {
    super('Lichess answered ' + status); this.status = status; this.what = what; this.why = why; this.until = until;
  }
}
export const limitText = (e: LiError, now: number): string =>
  'Lichess refused ' + e.what + ' (too many requests). Try again in ' + Math.max(1, Math.ceil((e.until - now) / 1000)) + ' seconds.'
  + (e.why ? ' Lichess said: “' + e.why + '”' : '');

const asked = (path: string) =>
  path === '/api/board/seek' ? 'the search' : path === '/api/stream/event' ? 'the wait for an opponent'
  : path === '/api/account/playing' ? 'the check for games in progress' : path === '/api/account' ? 'the rating check' : path.startsWith('/api/board/game/stream/') ? 'the game connection'
  : path.startsWith('/api/board/game/') ? 'your game action' : path.startsWith('/api/puzzle/batch') ? 'the puzzle result'
  : path.startsWith('/api/puzzle/') ? 'the puzzle' : 'the sign-in';
async function reason(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try { const { error } = JSON.parse(text) as { error?: unknown }; return typeof error === 'string' ? error : ''; }
  catch { return text.startsWith('<') ? '' : text.trim().slice(0, 200); }   // a web page says nothing useful
}

let limited: LiError | null = null;
/** anon: leave the token off, for requests anyone may make that an older token isn't allowed to. */
async function send(path: string, init: RequestInit, anon = false): Promise<Response> {
  if (limited && Date.now() < limited.until) throw limited;   // Lichess asks for a full minute of quiet
  const token = anon ? undefined : session()?.token, headers = new Headers(init.headers);
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const res = await fetch(host + path, { ...init, headers });
  if (res.ok) return res;
  if (res.status === 429) throw limited = new LiError(429, asked(path), await reason(res), Date.now() + 60000);
  void res.body?.cancel();
  if (res.status === 401 && token) {   // revoked on lichess.org, or expired
    if (session()?.token === token) forgetHere();
    rejected(token);
  }
  throw new LiError(res.status);
}

// Lichess asks for one request at a time (open streams aside)
let queue: Promise<unknown> = Promise.resolve();
function request<T>(path: string, init: RequestInit, read: (r: Response) => Promise<T>, anon = false): Promise<T> {
  const run = queue.then(async () => read(await send(path, { ...init, signal: AbortSignal.timeout(10000) }, anon)));
  queue = run.catch(() => {});
  return run;
}
const done = async (r: Response) => { await r.arrayBuffer(); };

export interface StreamOpts<T> { signal: AbortSignal; onEvent?: (e: T) => void; onOpen?: () => void; idleMs?: number }
/** Reads an ndjson stream until the server closes it or `signal` aborts. Rejects on errors, or after `idleMs` of nothing. */
async function stream<T>(path: string, o: StreamOpts<T>, init: RequestInit = {}): Promise<void> {
  if (o.signal.aborted) return;
  const ctl = new AbortController(), stop = () => ctl.abort();
  let timer: ReturnType<typeof setTimeout> | undefined, quiet = false;
  // a phone that slept or changed networks can leave a connection open that will never speak again
  const alive = () => { if (!o.idleMs) return; clearTimeout(timer); timer = setTimeout(() => { quiet = true; ctl.abort(); }, o.idleMs); };
  o.signal.addEventListener('abort', stop);
  try {
    alive();
    const res = await send(path, { ...init, signal: ctl.signal });
    o.onOpen?.();
    const reader = res.body?.getReader(), text = new TextDecoder();
    let buf = '';
    while (reader) {
      const chunk = await reader.read();
      if (chunk.done) break;
      alive();
      buf += text.decode(chunk.value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) if (line.trim() && !o.signal.aborted) o.onEvent?.(JSON.parse(line) as T);
    }
  } catch (e) {
    if (o.signal.aborted) return;
    throw quiet ? new Error('Lichess went quiet') : e;
  } finally {
    clearTimeout(timer); o.signal.removeEventListener('abort', stop);
  }
}

// Lichess sends an empty line every 7 seconds, so 20 without one means the connection is gone
export const eventStream = (o: StreamOpts<LiEvent>) => stream('/api/stream/event', { idleMs: 20000, ...o });
export const gameStream = (id: string, o: StreamOpts<LiGameEvent>) => stream('/api/board/game/stream/' + encodeURIComponent(id), { idleMs: 20000, ...o });
/** The seek lasts as long as the request does: aborting `signal` withdraws it, and Lichess closes it once it's taken. */
export const seek = (time: TimeChoice, rated: boolean, signal: AbortSignal) =>
  stream('/api/board/seek', { signal }, { method: 'POST', body: seekBody(time, rated) });

export const playing = () => request('/api/account/playing', {}, async r => ((await r.json()) as { nowPlaying?: LiGameInfo[] }).nowPlaying ?? []);
/** The player's current ratings. The token's scope doesn't matter for this. */
export const perfs = () => request('/api/account', {}, async r => {
  const p = ((await r.json()) as { perfs?: Record<string, LiPerf | undefined> }).perfs ?? {}, out: LiPerfs = {};
  for (const k of ['rapid', 'classical'] as const) { const v = p[k]; if (typeof v?.rating === 'number') out[k] = { rating: v.rating, prov: v.prov === true }; }
  return out;
});
const post = (id: string, what: string) => request('/api/board/game/' + encodeURIComponent(id) + '/' + what, { method: 'POST' }, done);
export const move = (id: string, uci: string) => post(id, 'move/' + uci);
export const resign = (id: string) => post(id, 'resign');
export const abort = (id: string) => post(id, 'abort');
export const draw = (id: string, yes: boolean) => post(id, 'draw/' + (yes ? 'yes' : 'no'));
export const declineTakeback = (id: string) => post(id, 'takeback/no');
export const claimVictory = (id: string) => post(id, 'claim-victory');

/* ---------- puzzles: anyone may load them; saving a result needs puzzle:write ---------- */
const asPuzzle = async (r: Response) => (await r.json()) as LiPuzzle;
export const puzzleDaily = () => request('/api/puzzle/daily', {}, asPuzzle, true);
export const puzzleById = (id: string) => request('/api/puzzle/' + encodeURIComponent(id), {}, asPuzzle, true);
/** auth: send the token, so Lichess skips puzzles the player has seen and sets difficulty from their rating. */
export function puzzleNext(o: { angle?: string; difficulty?: string; auth: boolean }) {
  const q = new URLSearchParams();
  if (o.angle && o.angle !== 'mix') q.set('angle', o.angle);
  if (o.difficulty && o.difficulty !== 'normal') q.set('difficulty', o.difficulty);
  return request('/api/puzzle/next' + (q.size ? '?' + q : ''), {}, asPuzzle, !o.auth);
}
/** Saves one finished puzzle to the player's Lichess history. Returns the rating change, or null when it didn't count. */
export const puzzleReport = (r: { id: string; win: boolean; rated: boolean }) =>
  request('/api/puzzle/batch/mix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ solutions: [r] }) },
    async res => ((await res.json()) as { rounds?: { ratingDiff?: number }[] }).rounds?.[0]?.ratingDiff ?? null);

// a token's permissions don't change, so ask once per token per page
const scopeCache = new Map<string, Promise<string[]>>();
/** What the current token may do. Tokens from before puzzles may only play games. */
export function scopes(): Promise<string[]> {
  const token = session()?.token;
  if (!token) return Promise.resolve([]);
  let p = scopeCache.get(token);
  if (!p) {
    p = request('/api/token/test', { method: 'POST', body: token }, async r => {
      const t = ((await r.json()) as Record<string, { scopes?: string } | null>)[token];
      return t?.scopes ? t.scopes.split(',') : [];
    }, true);
    p.catch(() => scopeCache.delete(token));   // ask again next time
    scopeCache.set(token, p);
  }
  return p;
}

/* ---------- sign-in: OAuth with PKCE, which needs no server and no app registration ---------- */
const CLIENT_ID = 'jacobboling2040.github.io/chess';
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));

/** Leaves the page for lichess.org. Throws, staying put, if the browser won't let the answer be kept. */
export async function beginSignIn() {
  localStorage.setItem(SESSION + '-probe', '1'); localStorage.removeItem(SESSION + '-probe');
  const verifier = random(), state = random();
  const redirect = location.origin + location.pathname + (new URLSearchParams(location.search).has('emulator') ? '?emulator' : '');
  sessionStorage.setItem(OAUTH, JSON.stringify({ verifier, state, redirect }));
  const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  location.assign(host + '/oauth?' + new URLSearchParams({
    response_type: 'code', client_id: CLIENT_ID, redirect_uri: redirect, scope: 'board:play puzzle:read puzzle:write',
    code_challenge_method: 'S256', code_challenge: challenge, state,
  }));
}

type Pending = { verifier: string; state: string; redirect: string };
/** On page load: if Lichess just sent the player back, swap the code for a token. */
export async function finishSignIn(): Promise<'none' | 'ok' | 'denied' | 'failed'> {
  let saved: Pending | null = null;
  try { saved = JSON.parse(sessionStorage.getItem(OAUTH) ?? 'null') as Pending | null; } catch { /* storage blocked */ }
  if (!saved) return 'none';
  const url = new URL(location.href), q = url.searchParams, code = q.get('code'), state = q.get('state'), error = q.get('error');
  if (!code && !error) return 'none';
  sessionStorage.removeItem(OAUTH);
  for (const k of ['code', 'state', 'error', 'error_description']) q.delete(k);
  history.replaceState(history.state, '', url.pathname + url.search.replace(/=(?=&|$)/g, '') + url.hash);
  if (state !== saved.state) return 'failed';
  if (!code) return error === 'access_denied' ? 'denied' : 'failed';
  try {
    const res = await fetch(host + '/api/token', {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: saved.verifier, redirect_uri: saved.redirect, client_id: CLIENT_ID }),
    });
    if (!res.ok) return 'failed';
    const { access_token: token } = (await res.json()) as { access_token: string };
    const me = await fetch(host + '/api/account', { headers: { Authorization: 'Bearer ' + token } });
    if (!me.ok) return 'failed';
    const { id, username } = (await me.json()) as { id: string; username: string };
    localStorage.setItem(SESSION, JSON.stringify({ token, id, name: username } satisfies Session));
    return 'ok';
  } catch { return 'failed'; }
}

/** Revokes the token on Lichess and forgets it here, even if Lichess can't be reached. */
export async function disconnect() {
  try { await request('/api/token', { method: 'DELETE' }, done); }
  finally { forgetHere(); }
}
