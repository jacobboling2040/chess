// A local stand-in for lichess.org, for testing without a real account or a real opponent.
//   node scripts/fake-lichess.mjs                          (port 8765)
//   VITE_LICHESS_HOST=http://127.0.0.1:8765 npm run dev
// Edge cases are driven with POST /_fake/<name> (see `controls`); GET /_fake/log and /_fake/state show what it saw.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { Chess } from 'chess.js';

const ID = 'fakegame', TOKEN = 'fake-token';
// one puzzle, the Blackburne Shilling trap: Black to play Qxe4+, Be2, Nf3#
export const PUZZLE = {
  game: { id: 'fakepz', pgn: 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1' },
  puzzle: { id: 'Pz001', rating: 1420, plays: 5000, initialPly: 10, solution: ['g2e4', 'c4e2', 'd4f3'], themes: ['mateIn2', 'opening', 'short'] },
};

export function startFake(port = 8765) {
  let game = null, flags = {}, log = [], pz = [], timers = new Set(), seeks = new Set(), maxSeeks = 0;
  const events = new Set(), games = new Set();

  const later = (ms, fn) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
  const write = (set, o) => { if (!flags.silent) for (const r of set) r.write(JSON.stringify(o) + '\n'); };
  const endAll = set => { for (const r of set) r.end(); set.clear(); };
  const live = () => game && game.status === 'started';
  const mine = () => game.color === 'white' ? 'w' : 'b';
  const board = () => { const g = new Chess(); for (const u of game.moves) g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return g; };
  const info = () => ({ gameId: ID, fullId: ID + 'full', color: game.color, speed: 'rapid', variant: { key: 'standard' }, rated: game.rated });
  const state = () => ({
    type: 'gameState', moves: game.moves.join(' '), wtime: game.wtime, btime: game.btime, winc: 0, binc: 0, status: game.status,
    ...(game.winner && { winner: game.winner }),
    ...Object.fromEntries(['wdraw', 'bdraw', 'wtakeback', 'btakeback'].filter(k => game[k]).map(k => [k, true])),
  });
  const full = () => {
    const me = { id: 'tester', name: 'Tester', rating: 1500 }, them = { id: 'rival', name: 'Rival', title: 'FM', rating: 1530, provisional: true };
    return {
      type: 'gameFull', id: ID, rated: game.rated, speed: 'rapid', variant: { key: 'standard' }, initialFen: 'startpos',
      clock: { initial: game.initial, increment: game.inc }, white: game.color === 'white' ? me : them, black: game.color === 'white' ? them : me, state: state(),
    };
  };
  const publish = () => {
    write(games, state());
    if (game.status !== 'started') {
      write(events, { type: 'gameFinish', game: { ...info(), compat: { board: true }, ...(game.rated && { ratingDiff: game.winner === game.color ? 8 : -8 }) } });
      endAll(games);
    }
  };
  const finish = (status, winner) => { game.status = status; game.winner = winner; publish(); };
  const theirs = () => game.color === 'white' ? 'black' : 'white';

  function apply(uci) {
    const g = board(), side = g.turn();
    g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    if (game.moves.length >= 2) {
      const k = side + 'time';
      game[k] = Math.max(0, game[k] - (Date.now() - game.at)) + game.inc;
    }
    game.at = Date.now(); game.moves.push(uci);
    game.wdraw = game.bdraw = game.wtakeback = game.btakeback = false;
    if (g.isCheckmate()) finish('mate', side === 'w' ? 'white' : 'black');
    else if (g.isStalemate()) finish('stalemate');
    else publish();
  }
  const reply = () => later(flags.slowReply ? 6000 : 800, () => {
    if (!live()) return;
    const g = board(), m = g.turn() !== mine() && g.moves({ verbose: true })[0];
    if (m) apply(m.from + m.to + (m.promotion ?? ''));
  });

  function start(form) {
    const inc = Number(form.get('increment') ?? 0) * 1000, initial = Number(form.get('time') ?? 10) * 60000;
    game = { moves: [], status: 'started', color: flags.black ? 'black' : 'white', rated: form.get('rated') === 'true', initial, inc, wtime: initial, btime: initial, at: Date.now() };
    write(events, { type: 'gameStart', game: { ...info(), compat: { board: true } } });
    if (game.color === 'black') reply();
  }

  const reset = () => {
    for (const t of timers) clearTimeout(t);
    timers = new Set(); endAll(events); endAll(games); endAll(seeks);
    game = null; flags = {}; log = []; pz = []; maxSeeks = 0;
  };
  const controls = {
    reset,
    drop: () => { endAll(events); endAll(games); },
    silent: () => { flags.silent = true; later(1500, () => { flags.silent = false; }); },
    gone: () => write(games, { type: 'opponentGone', gone: true, claimWinInSeconds: 2 }),
    'offer-draw': () => { game[theirs()[0] + 'draw'] = true; write(games, state()); },
    takeback: () => { game[theirs()[0] + 'takeback'] = true; write(games, state()); },
    flag: () => finish('outoftime', game.color),
    'reject-move': () => { flags.rejectMove = true; },
    'slow-move': () => { flags.slowMove = true; },
    'slow-reply': () => { flags.slowReply = true; },
    revoke: () => { flags.revoked = true; },
    'rate-limit': () => { flags.rateLimit = true; },
    'expire-seek': () => { flags.expireSeek = true; },
    'pair-on-cancel': () => { flags.pairOnCancel = true; },   // an opponent takes the seek as it is withdrawn
    black: () => { flags.black = true; },
    deny: () => { flags.deny = true; },
    'old-token': () => { flags.oldToken = true; },   // /api/token/test answers board:play only
    clock: url => { game.wtime = Number(url.searchParams.get('w') ?? game.wtime); game.btime = Number(url.searchParams.get('b') ?? game.btime); game.at = Date.now(); write(games, state()); },
    moves: url => { game.moves = (url.searchParams.get('m') ?? '').split(' ').filter(Boolean); game.at = Date.now(); write(games, state()); },
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://fake'), path = url.pathname;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'OPTIONS, GET, POST, DELETE');
    const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const open = set => { res.writeHead(200, { 'Content-Type': 'application/x-ndjson' }); res.write('\n'); set.add(res); res.on('close', () => set.delete(res)); };
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
      if (req.method === 'OPTIONS') return res.writeHead(204).end();
      if (path === '/_fake/log') return json(log);
      if (path === '/_fake/puzzles') return json(pz);
      if (path === '/_fake/state') return json({ openSeeks: seeks.size, maxSeeks, game, flags });
      if (path.startsWith('/_fake/')) {
        const fn = controls[path.slice(7)];
        if (!fn) return json({ error: 'no such control' }, 404);
        fn(url); return json({ ok: true });
      }
      if (path === '/oauth') {
        const back = url.searchParams.get('redirect_uri'), st = url.searchParams.get('state');
        const q = flags.deny ? 'error=access_denied' : 'code=fake-code';
        return res.writeHead(302, { Location: back + (back.includes('?') ? '&' : '?') + q + '&state=' + st }).end();
      }
      log.push(req.method + ' ' + path);
      // puzzles: open to anyone, and tell us whether the token came along
      if (path.startsWith('/api/puzzle/')) pz.push({ path: path + url.search, auth: !!req.headers.authorization, body });
      if (path === '/api/token/test') {
        const scopes = flags.oldToken ? 'board:play' : 'board:play,puzzle:read,puzzle:write';
        return json(Object.fromEntries(body.split(',').map(t => [t, t === TOKEN || t === 'old-token' ? { scopes, userId: 'tester', expires: null } : null])));
      }
      if (req.method === 'GET' && (path === '/api/puzzle/daily' || path === '/api/puzzle/next' || path === '/api/puzzle/' + PUZZLE.puzzle.id)) return json(PUZZLE);
      if (path === '/api/token' && req.method === 'POST') return json({ token_type: 'Bearer', access_token: TOKEN, expires_in: 31536000 });
      if (flags.revoked || req.headers.authorization !== 'Bearer ' + TOKEN) return json({ error: 'No such token' }, 401);
      if (flags.rateLimit) { flags.rateLimit = false; return json({ error: 'Too many requests' }, 429); }
      if (path === '/api/token') return res.writeHead(204).end();
      if (path === '/api/puzzle/batch/mix' && req.method === 'POST') {
        const { solutions } = JSON.parse(body);
        return json({ rounds: solutions.map(x => ({ id: x.id, win: x.win, ratingDiff: x.win ? 9 : -9 })), puzzles: [] });
      }
      if (path === '/api/account') return json({ id: 'tester', username: 'Tester', perfs: { rapid: { rating: 1500, prov: false, games: 12 }, classical: { rating: 1620, prov: true, games: 3 } } });
      if (path === '/api/account/playing') return json({ nbMyTurn: 0, nowPlaying: live() ? [info()] : [] });
      if (path === '/api/stream/event') {
        endAll(events); open(events);   // Lichess keeps one event stream per token
        if (live()) write(events, { type: 'gameStart', game: { ...info(), compat: { board: true } } });
        return;
      }
      if (path === '/api/board/seek') {
        open(seeks); maxSeeks = Math.max(maxSeeks, seeks.size);
        const t = later(flags.expireSeek ? 300 : 1000, () => { if (!flags.expireSeek) start(new URLSearchParams(body)); res.end(); });
        res.on('close', () => {   // closing the request withdraws the seek
          clearTimeout(t);
          if (flags.pairOnCancel && !res.writableEnded) { flags.pairOnCancel = false; start(new URLSearchParams(body)); }
        });
        return;
      }
      if (path === '/api/board/game/stream/' + ID && game) {
        open(games); res.write(JSON.stringify(full()) + '\n');
        if (!live()) res.end();
        return;
      }
      const m = path.match(/^\/api\/board\/game\/fakegame\/(.+)$/);
      if (!m || !game) return json({ error: 'Not found' }, 404);
      const [what, arg] = m[1].split('/');
      if (!live()) return json({ error: 'Game over' }, 400);
      if (what === 'move') {
        const run = () => {
          if (flags.rejectMove) { flags.rejectMove = false; return json({ error: 'Not your turn' }, 400); }
          try { if (board().turn() !== mine()) throw new Error(); apply(arg); } catch { return json({ error: 'Illegal move' }, 400); }
          reply(); json({ ok: true });
        };
        if (flags.slowMove) { flags.slowMove = false; later(3000, run); } else run();
        return;
      }
      if (what === 'resign') finish('resign', theirs());
      else if (what === 'abort') finish('aborted');
      else if (what === 'claim-victory') finish('timeout', game.color);
      else if (what === 'takeback') { game.wtakeback = game.btakeback = false; write(games, state()); }
      else if (what === 'draw' && arg === 'yes') {
        if (game[theirs()[0] + 'draw']) finish('draw');
        else { game[mine() + 'draw'] = true; write(games, state()); later(1500, () => { if (live()) finish('draw'); }); }
      } else if (what === 'draw') { game.wdraw = game.bdraw = false; write(games, state()); }
      else return json({ error: 'Not found' }, 404);
      json({ ok: true });
    });
  });
  const keepAlive = setInterval(() => { if (!flags.silent) for (const r of [...events, ...games]) r.write('\n'); }, 7000);

  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve({
    url: 'http://127.0.0.1:' + server.address().port,
    close: () => { clearInterval(keepAlive); reset(); server.closeAllConnections(); server.close(); },
  })));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const fake = await startFake(Number(process.argv[2] ?? 8765));
  console.log('Fake Lichess on ' + fake.url);
}
