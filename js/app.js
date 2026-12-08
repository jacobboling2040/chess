/* Chess: vs Stockfish, two players on one device, and online play (Firebase). */
'use strict';
window.addEventListener('error', e => { const el = document.getElementById('err'); if (el) el.textContent = 'Error: ' + e.message; });
const ONLINE_DB_URL = new URL('online-db.js', document.currentScript.src).href;
const ENGINE_URL = new URL('../vendor/stockfish.asm.js', document.currentScript.src).href;
if (typeof Chess === 'function') main();
else document.getElementById('status').textContent = 'Could not load the chess rules library (vendor/chess.js). Reload the page.';

function main() {
const G = {f:'♚♛♜♝♞♟', k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'};
const glyph = t => G[t] + '︎';
const LV = [
  {n:'Beginner', s:0, d:1, t:100},{n:'Novice', s:2, d:2, t:150},{n:'Casual', s:4, d:3, t:250},
  {n:'Club', s:6, d:5, t:400},{n:'Intermediate', s:9, d:7, t:600},{n:'Strong club', s:12, d:9, t:800},
  {n:'Expert', s:15, d:12, t:1100},{n:'Master', s:17, d:15, t:1500},{n:'Grandmaster', s:19, d:18, t:2000},
  {n:'Full strength', s:20, d:0, t:3000}];
const $ = id => document.getElementById(id);
const boardEl = $('board');
let game = new Chess(), me = 'w', choice = 'w', flipped = false, sel = null, ready = false, over = false;
let evalCp = 0, pendingPromo = null, hintMove = null, mode = 'ai', autoFlip = true, viewPly = null, theme = 0, lvl = 4;
/* ---------- look-and-feel settings: every effect has a switch, most have a slider for how much ----------
   sec: settings tab; k: on/off key; t: label; d: default; s: optional slider {k, t, min, max, d, u (unit)};
   only: a slider with no switch. presets list what Lite and Minimal turn off. */
const SETTINGS = [
  {sec:'board', k:'coords', t:'Coordinates', d:true},
  {sec:'board', k:'targets', t:'Show legal moves', d:true},
  {sec:'board', k:'lastmv', t:'Highlight the last move', d:true},
  {sec:'board', k:'gx', t:'Ground glyphs', d:true, s:{k:'gxAmt', t:'Visibility', min:5, max:100, d:30, u:'%'}},
  {sec:'board', k:'fog', t:'Fog around the edges', d:true, s:{k:'fogAmt', t:'Thickness', min:5, max:100, d:55, u:'%'}},
  {sec:'board', only:true, s:{k:'bsize', t:'Board size', min:50, max:100, d:100, u:'%'}},
  {sec:'board', only:true, s:{k:'psize', t:'Piece size', min:70, max:130, d:100, u:'%'}},
  {sec:'board', k:'evalbar', t:'Evaluation bar (vs Stockfish)', d:true},
  {sec:'board', k:'plates', t:'Player name plates', d:true},
  {sec:'board', k:'caps', t:'Captured pieces and score', d:true},
  {sec:'light', k:'glow', t:'Piece lights', d:true, s:{k:'glowAmt', t:'Brightness', min:10, max:100, d:100, u:'%'}},
  {sec:'light', only:true, s:{k:'glowSize', t:'Light radius', min:120, max:420, d:260, u:'%'}},
  {sec:'light', k:'halo', t:'Glow around pieces', d:true},
  {sec:'light', k:'ambient', t:'Background light', d:true},
  {sec:'light', k:'shadow', t:'Board shadow', d:true},
  {sec:'light', k:'grain', t:'Film grain', d:true, s:{k:'grainAmt', t:'Amount', min:1, max:30, d:7, u:'%'}},
  {sec:'light', k:'vig', t:'Vignette', d:true, s:{k:'vigAmt', t:'Darkness', min:5, max:100, d:55, u:'%'}},
  {sec:'motion', k:'tilt', t:'Board leans toward the pointer', d:true, s:{k:'tiltAmt', t:'Lean', min:20, max:300, d:100, u:'%'}},
  {sec:'motion', k:'slide', t:'Animate moves', d:true, s:{k:'speed', t:'Speed', min:40, max:250, d:100, u:'%'}},
  {sec:'motion', k:'capfx', t:'Capture effect', d:true},
  {sec:'motion', k:'turnfx', t:'Spin the board when it turns', d:true},
  {sec:'motion', k:'pulse', t:'Pulse when in check', d:true},
  {sec:'motion', k:'intro', t:'Pieces drop in on a new game', d:true},
  {sec:'motion', k:'uianim', t:'Menu and dialog animations', d:true},
  {sec:'ui', k:'chip', t:'Mode button on the board', d:true},
  {sec:'ui', only:true, s:{k:'cornerOp', t:'Corner buttons when idle', min:15, max:100, d:55, u:'%'}},
  {sec:'ui', k:'autohide', t:'Hide the menu when you play', d:true},
  {sec:'ui', k:'push', t:'Open menu moves the board aside', d:true},
  {sec:'ui', k:'confirm', t:'Ask before abandoning a game', d:true}];
const PRESETS = {full:{}, lite:{glow:false, tilt:false, grain:false, halo:false},
  minimal:{glow:false, tilt:false, grain:false, halo:false, gx:false, fog:false, vig:false, ambient:false, shadow:false, capfx:false, intro:false, turnfx:false}};
const CFG0 = {colors:{}};
SETTINGS.forEach(x => { if (x.k) CFG0[x.k] = x.d; if (x.s) CFG0[x.s.k] = x.s.d; });
let cfg = JSON.parse(JSON.stringify(CFG0));
try {
  const s = JSON.parse(localStorage.getItem('sf-chess') || '{}');
  if (+s.lvl >= 1 && +s.lvl <= 10) lvl = Math.round(+s.lvl); if (s.side) choice = s.side; if (s.mode === 'local' || s.mode === 'online') mode = s.mode;
  if (s.autoFlip === false) autoFlip = false; if (s.theme >= 0) theme = +s.theme;
  if (s.cfg && typeof s.cfg === 'object') for (const k in CFG0) { if (k === 'colors') { if (s.cfg.colors && typeof s.cfg.colors === 'object') cfg.colors = s.cfg.colors; } else if (typeof s.cfg[k] === typeof CFG0[k]) cfg[k] = s.cfg[k]; }
  else if (s.fx === 'lite') Object.assign(cfg, PRESETS.lite);   // older saves had a single Full/Lite switch
} catch (e) {}
const save = () => { try { localStorage.setItem('sf-chess', JSON.stringify({lvl, side:choice, mode, autoFlip, theme, cfg})); } catch (e) {} };

/* ui-sdk elements upgrade after this script runs: before that, write default-* attributes; after, the live property */
const upgraded = el => { const C = customElements.get(el.localName); return !!C && el instanceof C; };
function uiSet(el, k, v) {
  if (upgraded(el)) { if (el[k] !== v) el[k] = v; }
  else if (typeof v === 'boolean') el.toggleAttribute('default-' + k, v);
  else el.setAttribute('default-' + k, v);
}
const tbOff = (id, off) => { const w = $(id).closest('ui-toolbar-button'); if (w) w.toggleAttribute('disabled', !!off); else $(id).disabled = !!off; };
const tbHide = (id, hide) => { const w = $(id).closest('ui-toolbar-button'); (w || $(id)).hidden = !!hide; };

/* ---------- engine: tries several ways to start Stockfish, then a built-in fallback ---------- */
let searching = null, pending = null, stale = false, post = null, engName = '';
const send = c => post && post(c);
function handleLine(line) {
  if (line === 'uciok') { applyLevel(); send('isready'); }
  else if (line === 'readyok' && !ready) { ready = true; $('engname').textContent = 'Engine: ' + engName; if (mode === 'ai' && game.history().length === 0) newGame(); else render(); }
  else if (line.startsWith('info') && searching === 'move' && !stale) parseInfo(line);
  else if (line.startsWith('bestmove')) onBest(line.split(' ')[1]);
}
/* Stockfish 10 (asm.js) runs in a Web Worker from vendor/; if it can't start, a small built-in engine plays instead. */
const tries = [['worker', ENGINE_URL], ['builtin']];
const errs = [];
function nextTry() {
  const t = tries.shift(); if (!t) return;
  let done = false, timer = 0, w = null, lp = null;
  const fail = why => { if (done) return; done = true; clearTimeout(timer); errs.push(t[0] + ': ' + why); if (w) w.terminate(); $('engname').textContent = 'Stockfish could not start; using the built-in engine.'; nextTry(); };
  const onLine = line => {
    line = String(line);
    if (!done) { if (line !== 'uciok') return; done = true; clearTimeout(timer); post = lp; engName = t[0] === 'builtin' ? 'built-in (Stockfish could not load)' : 'Stockfish 10'; if (errs.length) $('err').textContent = 'Load notes: ' + errs.join(' · '); }
    if (post === lp) handleLine(line);
  };
  try {
    if (t[0] === 'worker') {
      w = new Worker(t[1]);
      w.onerror = e => { e.preventDefault && e.preventDefault(); fail(e.message || 'worker error'); };
      w.onmessage = e => onLine(e.data);
      lp = c => w.postMessage(c);
      timer = setTimeout(() => fail('timed out'), 15000);
      lp('uci');
    } else {
      lp = c => setTimeout(() => mini(c, onLine), 0);
      lp('uci');
    }
  } catch (e) { fail(e.message); }
}
/* small alpha-beta engine, used only if Stockfish cannot start */
let miniFen = null, miniSkill = 10;
const PV = {p:100, n:320, b:330, r:500, q:900, k:0};
function evalBoard(g) {
  let v = 0; const b = g.board();
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { const p = b[r][c]; if (!p) continue;
    let x = PV[p.type]; const cen = 3.5 - Math.max(Math.abs(3.5 - r), Math.abs(3.5 - c));
    if (p.type === 'n' || p.type === 'b') x += cen * 8; if (p.type === 'p') x += (p.color === 'w' ? 6 - r : r - 1) * 6 + cen * 4;
    v += p.color === 'w' ? x : -x; }
  return g.turn() === 'w' ? v : -v;
}
function order(ms) { const k = m => m.captured ? PV[m.captured] * 10 - PV[m.piece] : -10000; return ms.sort((x, y) => k(y) - k(x)); }
function nega(g, d, al, be) {
  if (g.in_checkmate()) return -100000 - d; if (g.in_draw() || g.in_stalemate()) return 0;
  if (d === 0) return evalBoard(g);
  for (const m of order(g.moves({verbose:true}))) { g.move(m); const v = -nega(g, d - 1, -be, -al); g.undo(); if (v >= be) return be; if (v > al) al = v; }
  return al;
}
function mini(c, out) {
  if (c === 'uci') out('uciok'); else if (c === 'isready') out('readyok');
  else if (c.startsWith('setoption name Skill Level value')) miniSkill = +c.split(' ').pop();
  else if (c.startsWith('position fen ')) miniFen = c.slice(13);
  else if (c.startsWith('go')) {
    const g = new Chess(miniFen), d = miniSkill < 4 ? 1 : miniSkill < 17 ? 2 : 3, noise = (20 - miniSkill) * 12;
    let best = null, bv = -Infinity;
    for (const m of order(g.moves({verbose:true}))) { g.move(m); const v = -nega(g, d - 1, -Infinity, Infinity) + (Math.random() - .5) * noise; g.undo(); if (v > bv) { bv = v; best = m; } }
    out('info depth ' + d + ' score cp ' + Math.round(bv));
    out('bestmove ' + (best ? best.from + best.to + (best.promotion || '') : '(none)'));
  }
}
nextTry();
setTimeout(() => { if (!ready) $('status').textContent = 'Loading Stockfish (about 1 MB)…'; }, 4000);
function applyLevel() { const L = LV[lvl - 1]; send('setoption name Skill Level value ' + L.s); $('lvlname').textContent = L.n; }
function search(kind) {
  if (!ready) return;
  if (searching) { pending = kind; stale = true; send('stop'); return; }
  start(kind);
}
function start(kind) {
  searching = kind; stale = false;
  const L = LV[lvl - 1];
  if (kind === 'move') applyLevel();
  send('position fen ' + game.fen());
  if (kind === 'hint') { send('setoption name Skill Level value 20'); send('go movetime 900'); }
  else send('go movetime ' + L.t + (L.d ? ' depth ' + L.d : ''));
  if (kind === 'move') { $('think').textContent = 'Stockfish is thinking…'; updStat(); }
}
function stopAll() { pending = null; if (searching) { stale = true; send('stop'); } $('think').textContent = ''; updStat(); }
function onBest(mv) {
  const kind = searching, wasStale = stale;
  searching = null; stale = false;
  if (kind === 'hint') applyLevel();
  if (pending) { const p = pending; pending = null; start(p); return; }
  if (wasStale || !mv || mv === '(none)') return;
  if (kind === 'move' && mode === 'ai' && game.turn() !== me && !over) {
    $('think').textContent = ''; updStat();
    const r = game.move({from:mv.slice(0,2), to:mv.slice(2,4), promotion:mv[4] || 'q'});
    if (r) after(r);
  } else if (kind === 'hint' && (mode === 'local' || game.turn() === me)) {
    hintMove = mv.slice(0,4);
    const m = game.moves({verbose:true}).find(x => x.from + x.to === hintMove);
    $('hinttxt').textContent = m ? 'Stockfish suggests ' + m.san : '';
    render();
  }
}
function parseInfo(line) {
  const m = line.match(/score (cp|mate) (-?\d+)/); if (!m) return;
  let v = +m[2]; v = m[1] === 'mate' ? (v > 0 ? 2000 : -2000) : v;
  evalCp = game.turn() === 'w' ? v : -v; drawEval();
}
function drawEval() {
  const p = 50 + 50 * (2 / (1 + Math.exp(-evalCp / 300)) - 1);
  $('evalfill').style.height = p + '%';
  $('evalbar').classList.toggle('flip', flipped);
  $('evalbar').title = 'Evaluation: ' + (Math.abs(evalCp) >= 2000 ? (evalCp > 0 ? 'White mates' : 'Black mates') : (evalCp > 0 ? '+' : '') + (evalCp / 100).toFixed(1));
}

/* ---------- board ---------- */
const files = 'abcdefgh';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mo = k => !reduceMotion && !!cfg[k];   // a motion setting that is on, unless the system asks for reduced motion
const side = () => mode === 'local' ? game.turn() : me;          // whose pieces the person at the screen may move
const canMove = () => viewPly === null && !over && (mode === 'local' || (mode === 'online' ? onlineCanMove() : ready && game.turn() === me));
const cname = c => c === 'w' ? 'White' : 'Black';
function sqName(r, c) { return flipped ? files[7 - c] + (r + 1) : files[c] + (8 - r); }
const sqEl = s => boardEl.querySelector('[data-s="' + s + '"]');
function posAt(full, n) { const g = new Chess(); for (let i = 0; i < n; i++) g.move(full[i].san); return g; }
function render(anim) {
  const full = game.history({verbose:true});
  if (viewPly !== null && viewPly >= full.length) viewPly = null;
  const live = viewPly === null, g = live ? game : posAt(full, viewPly);
  const hist = live ? full : full.slice(0, viewPly), last = hist[hist.length - 1];
  const targets = sel && live ? game.moves({square:sel, verbose:true}) : [];
  let kingSq = null;
  if (g.in_check()) for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { const s = files[c] + (8 - r), p = g.get(s); if (p && p.type === 'k' && p.color === g.turn()) kingSq = s; }
  let h = '';
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const s = sqName(r, c), p = g.get(s), light = (r + c) % 2 === 0;
    const t = targets.find(m => m.to === s);
    let cls = 'sq ' + (light ? 'l' : 'd');
    if (last && (last.from === s || last.to === s)) cls += ' last';
    if (hintMove && (hintMove.slice(0,2) === s || hintMove.slice(2) === s)) cls += ' last hintsq';
    if (sel === s) cls += ' sel';
    if (kingSq === s) cls += ' chk';
    if (t) cls += p || t.flags.includes('e') ? ' cap' : ' mv';
    h += '<div class="' + cls + '" data-s="' + s + '" role="gridcell" aria-label="' + s + (p ? ' ' + (p.color === 'w' ? 'white ' : 'black ') + p.type : '') + '">';
    if (GX[s]) h += '<span class="gx" aria-hidden="true">' + GX[s] + '</span>';
    if (c === 0) h += '<span class="co r">' + s[1] + '</span>';
    if (r === 7) h += '<span class="co f">' + s[0] + '</span>';
    if (p) h += '<i class="glow ' + p.color + '"></i><span class="pc ' + p.color + '">' + glyph(p.type) + '</span>';
    h += '</div>';
  }
  boardEl.innerHTML = h;
  if (anim && mo('slide')) animateMove(anim);
  $('stage').classList.toggle('reviewing', !live);
  renderSide(full, hist.length);
}
/* slide the moved piece (and castling rook) from its old square; fade out a captured piece */
function slide(from, to, ms) {
  const a = sqEl(from), b = sqEl(to), pc = b && b.querySelector('.pc:not(.ghost)'), gl = b && b.querySelector('.glow');
  if (!a || !pc) return;
  const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(), dx = ra.left - rb.left, dy = ra.top - rb.top;
  const opt = {duration:ms, easing:'cubic-bezier(.22,.8,.3,1)'};
  pc.style.zIndex = 5;
  pc.animate([{transform:'translate(' + dx + 'px,' + dy + 'px) scale(1.08)'}, {transform:'translate(0,0) scale(1)'}], opt).onfinish = () => { pc.style.zIndex = ''; };
  // the piece's light travels with it, flaring a little while it moves
  if (gl) gl.animate([{transform:'translate(calc(-50% + ' + dx + 'px),calc(-50% + ' + dy + 'px)) scale(1.15)', opacity:1}, {transform:'translate(-50%,-50%) scale(1)'}], opt);
}
function animateMove(m) {
  const dist = Math.hypot(files.indexOf(m.from[0]) - files.indexOf(m.to[0]), m.from[1] - m.to[1]);
  const ms = Math.round((170 + dist * 28) * 100 / cfg.speed);
  if (m.captured && cfg.capfx) {
    const at = m.flags.includes('e') ? m.to[0] + m.from[1] : m.to, host = sqEl(at);
    if (host) {
      const g = document.createElement('span'); g.className = 'pc ghost ' + (m.color === 'w' ? 'b' : 'w'); g.textContent = glyph(m.captured);
      host.appendChild(g);
      g.animate([{opacity:1, transform:'scale(1)'}, {opacity:1, offset:.55, transform:'scale(1)'}, {opacity:0, transform:'scale(.55) rotate(-12deg)'}], {duration:ms + 160, easing:'ease-in', fill:'forwards'}).onfinish = () => g.remove();
    }
  }
  slide(m.from, m.to, ms);
  if (m.flags.includes('k')) slide('h' + m.from[1], 'f' + m.from[1], ms + 60);
  if (m.flags.includes('q')) slide('a' + m.from[1], 'd' + m.from[1], ms + 60);
  if (m.promotion) { const pc = sqEl(m.to).querySelector('.pc:not(.ghost)'); pc && pc.animate([{filter:'brightness(1)'}, {filter:'brightness(1.8) drop-shadow(0 0 8px gold)'}, {filter:'brightness(1)'}], {duration:500, delay:ms}); }
}
function renderSide(full, n) {
  const hist = full.slice(0, n);
  const cell = i => full[i] ? '<span data-ply="' + (i + 1) + '"' + (i === n - 1 ? ' class="cur"' : '') + '>' + full[i].san + '</span>' : '<span></span>';
  let out = '';
  for (let i = 0; i < full.length; i += 2) out += '<span class="n">' + (i / 2 + 1) + '.</span>' + cell(i) + cell(i + 1);
  const mv = $('moves'); mv.innerHTML = out || '<span class="empty">Moves will appear here.</span>';
  const cur = mv.querySelector('.cur');
  if (viewPly === null) mv.scrollTop = mv.scrollHeight; else if (cur) cur.scrollIntoView({block:'nearest'});
  tbOff('nfirst', n === 0); tbOff('nprev', n === 0);
  tbOff('nnext', viewPly === null); tbOff('nlast', viewPly === null);
  $('pgn').disabled = full.length === 0;
  $('movecount').textContent = full.length ? Math.ceil(full.length / 2) : '';
  $('revnote').textContent = viewPly === null ? '' : viewPly === 0 ? 'Reviewing the starting position. Tap the board or press End to return to the game.' : 'Reviewing move ' + Math.ceil(viewPly / 2) + (viewPly % 2 ? '' : '…') + ' ' + full[viewPly - 1].san + '. Tap the board or press End to return to the game.';
  const val = {p:1,n:3,b:3,r:5,q:9}, cap = {w:[], b:[]};
  hist.forEach(m => { if (m.captured) cap[m.color].push(m.captured); });
  const order = 'qrbnp', sortc = a => a.sort((x, y) => order.indexOf(x) - order.indexOf(y));
  const score = c => cap[c].reduce((a, t) => a + val[t], 0);
  const toMove = n % 2 === 0 ? 'w' : 'b';
  [['plateTop', flipped ? 'w' : 'b'], ['plateBot', flipped ? 'b' : 'w']].forEach(([id, c]) => {
    const el = $(id), o = c === 'w' ? 'b' : 'w', adv = score(c) - score(o), name = plateName(c), caps = sortc(cap[c]);
    el.dataset.c = c;
    el.classList.toggle('turn', !over && toMove === c);
    el.querySelector('.pname').textContent = name;
    el.querySelector('.pcaps').textContent = caps.map(glyph).join('');
    el.querySelector('.padv').textContent = adv > 0 ? '+' + adv : '';
    el.querySelector('.pstat').textContent = plateStat(c, toMove);
    el.setAttribute('aria-label', name + (caps.length ? ', has captured ' + caps.length + (caps.length === 1 ? ' piece' : ' pieces') : '') + (adv > 0 ? ', ahead by ' + adv : ''));
  });
  $('turndot').style.background = game.turn() === 'w' ? 'var(--pw)' : 'var(--pb)';
  tbOff('undo', hist.length === 0 || (mode === 'ai' && !ready));
  tbOff('hintb', over || !ready || viewPly !== null || (mode === 'ai' && game.turn() !== me));
  if (!over) {
    const chk = game.in_check() ? 'Check! ' : '';
    $('status').textContent = mode === 'online' ? onlineStatus() : mode === 'local' ? chk + cname(game.turn()) + ' to move'
      : !ready ? 'Loading engine…' : game.turn() === me ? chk + 'Your move' : 'Stockfish to move';
  }
}
function plateStat(c, toMove) {
  if (over || viewPly !== null) return viewPly !== null && c === (flipped ? 'w' : 'b') ? 'reviewing' : '';
  if (mode === 'ai' && c !== me && searching === 'move' && !stale) return 'thinking…';
  if (toMove === c && game.in_check()) return 'check';
  return '';
}
const updStat = () => { const t = game.turn(); [['plateTop', flipped ? 'w' : 'b'], ['plateBot', flipped ? 'b' : 'w']].forEach(([id, c]) => { $(id).querySelector('.pstat').textContent = plateStat(c, t); }); };
function plateName(c) {
  if (mode === 'ai') return c === me ? 'You' : 'Stockfish · ' + LV[lvl - 1].n;
  const d = mode === 'online' ? net.game : null;
  if (d && d[c]) return nm(d[c]) + (d.ranked ? ' (' + num(d[c + 'r'], ELO0) + ')' : '');
  return cname(c);
}
function tryMove(from, to, animate) {
  const ms = game.moves({square:from, verbose:true}).filter(m => m.to === to);
  if (!ms.length) return false;
  if (ms.some(m => m.promotion)) { askPromo(from, to, animate); return true; }
  const r = game.move({from, to}); autoHide(); after(animate ? r : null); return true;
}
function askPromo(from, to, animate) {
  pendingPromo = {from, to, animate};
  const c = side(), names = {q:'queen', r:'rook', b:'bishop', n:'knight'};
  openDlg('promo', 'Promote your pawn', 'Choose the piece it becomes. Esc cancels the move.',
    '<div class="promo">' + ['q','r','b','n'].map(t => '<ui-dialog-close value="' + t + '"><button aria-label="Promote to ' + names[t] + '"><span class="pc ' + c + '">' + glyph(t) + '</span><span class="pl">' + names[t] + '</span></button></ui-dialog-close>').join('') + '</div>');
}
let flipTimer = 0;
function after(anim) {
  if (mode === 'online' && !net.applying) { viewPly = null; sel = null; checkOver(); render(anim); push(); renderOnline(); return; }
  viewPly = null; sel = null; hintMove = null; $('hinttxt').textContent = '';
  checkOver(); render(anim);
  if (mode === 'local' && autoFlip && !over) {
    clearTimeout(flipTimer);
    const want = game.turn() === 'b';
    if (want !== flipped) flipTimer = setTimeout(() => turnBoard(want), mo('turnfx') ? 520 : 0);
  }
  if (mode === 'ai' && !over && game.turn() !== me) search('move');
}
function turnBoard(want) {
  if (!mo('turnfx')) { flipped = want; render(); drawEval(); return; }
  const fr = boardEl.parentElement;
  fr.animate([{transform:'rotate(0)'}, {transform:'rotate(90deg) scale(.92)'}], {duration:180, easing:'ease-in'}).onfinish = () => {
    flipped = want; render();
    fr.animate([{transform:'rotate(-90deg) scale(.92)'}, {transform:'rotate(0)'}], {duration:200, easing:'ease-out'});
  };
}
let overKey = '';
function checkOver() {
  let winner = null, p, t;
  const d = mode === 'online' ? net.game : null;
  if (d && d.result) {
    if (d.result === 'aborted') { over = true; $('status').textContent = 'Game aborted'; return; }
    winner = d.result === '1-0' ? 'w' : d.result === '0-1' ? 'b' : null;
    p = d.reason ? d.reason[0].toUpperCase() + d.reason.slice(1) : 'Game over';
  } else if (game.game_over()) {
    if (game.in_checkmate()) { winner = game.turn() === 'w' ? 'b' : 'w'; p = 'Checkmate'; }
    else p = game.in_stalemate() ? 'Stalemate' : game.in_threefold_repetition() ? 'Threefold repetition' : game.insufficient_material() ? 'Insufficient material' : '50-move rule';
  } else return;
  over = true;
  t = !winner ? 'Draw' : mode === 'local' ? cname(winner) + ' wins!' : mode === 'online' ? (net.my ? (winner === net.my ? 'You win!' : 'You lost') : cname(winner) + ' wins')
    : winner === me ? 'You win!' : 'Stockfish wins';
  if (winner) { evalCp = winner === 'w' ? 2000 : -2000; drawEval(); }
  $('status').textContent = t + ' — ' + p.toLowerCase();
  const key = mode + (net.gid || '') + ':' + game.history().length + t;
  if (key === overKey) return; overKey = key;
  let extra = '';
  if (d) { const dl = ratingDelta(d); if (dl !== null) extra = ' · rating ' + (dl >= 0 ? '+' : '') + dl; }
  const close = (v, label, cls) => '<ui-dialog-close value="' + v + '"><button' + (cls ? ' class="' + cls + '"' : '') + '>' + label + '</button></ui-dialog-close>';
  const again = mode !== 'online' ? close('new', 'Play again', 'pri')
    : d && net.my && (d.kind === 'quick' || d.kind === 'ranked') ? close('again', 'Play again', 'pri') : close('menu', 'Back to menu', 'pri');
  const body = '<div class="row dlgrow">' + again + close('review', 'Review game') + close('close', 'View board') + '</div>';
  const desc = p + ' after ' + Math.ceil(game.history().length / 2) + ' moves' + extra;
  setTimeout(() => { if (over && overKey === key) openDlg('over', t, desc, body); }, 600);
}
function newGame() {
  stopAll(); clearTimeout(flipTimer); game = new Chess(); over = false; viewPly = null; sel = null; hintMove = null; evalCp = 0;
  me = mode === 'local' ? 'w' : choice === 'r' ? (Math.random() < .5 ? 'w' : 'b') : choice;
  flipped = mode === 'ai' && me === 'b'; closeDlg(); $('hinttxt').textContent = '';
  send('ucinewgame'); drawEval(); render();
  if (mo('intro')) boardEl.querySelectorAll('.pc').forEach((pc, i) => pc.animate([{opacity:0, transform:'translateY(-14px)'}, {opacity:1, transform:'none'}], {duration:300, delay:(i % 16) * 18, easing:'ease-out', fill:'backwards'}));
  if (mode === 'ai' && ready && me === 'b') search('move');
}
/* switch what you're playing. Only the New game dialog (and page load) call this, so a mode never changes by accident.
   resume: when going online, reopen the online game you were last in. */
function setMode(m, resume) {
  const was = mode; mode = m; save();
  ['undo', 'hintb'].forEach(id => tbHide(id, m === 'online'));
  $('onlinetab').hidden = m !== 'online'; $('ogame').hidden = m !== 'online';
  if (m !== 'online' && upgraded($('tabs')) && $('tabs').value === 'online') uiSet($('tabs'), 'value', 'moves');
  showEval();
  if (m === 'online') {
    stopAll(); clearTimeout(flipTimer); if (was !== 'online') resetBoard(); $('hinttxt').textContent = '';
    netInit(); if (resume && net.ok && !net.gid && net.saved) openGame(net.saved);
    renderOnline(); modeLabel(); return;
  }
  if (net.gid) { net.saved = net.gid; closeGame(true); }
  if (net.queue) stopQueue(false);
  newGame(); modeLabel();
}
const showEval = () => { $('evalbar').style.visibility = mode === 'ai' && cfg.evalbar ? 'visible' : 'hidden'; };
/* the mode button on the board and the card at the top of the menu say what you're playing */
function modeLabel() {
  const d = net.game;
  const t = mode === 'ai' ? 'vs Stockfish · ' + LV[lvl - 1].n : mode === 'local' ? 'Pass & play'
    : net.queue ? 'Online · finding ' + (net.queue.kind === 'ranked' ? 'ranked' : 'quick') + ' game…'
    : d ? 'Online · ' + (d.kind === 'ranked' ? 'Ranked' : d.kind === 'quick' ? 'Quick play' : d.name || 'Lobby') : 'Online';
  $('modetxt').textContent = t; $('modecardtxt').textContent = t;
  $('corner').dataset.mode = mode;
}

/* ---------- online: quick play, ranked, lobbies (Firebase Anonymous Auth + Firestore) ---------- */
const ELO0 = 1200, STALE_Q = 5 * 60e3, IDLE_CLAIM = 3 * 60e3, ABORT_AFTER = 60e3;
const net = {ok:false, started:false, msg:'', db:null, uid:null, canWrite:true, names:{}, myName:null, nameLoaded:false, renaming:false, rating:null, ratingLoaded:false,
  gid:null, ref:null, game:null, my:null, unsubG:null, first:false, applying:false, busy:false,
  queue:null, qList:[], qUnsub:null, qTimer:0, tick:0, all:[], board:[], rated:{}, overKey:''};
try { net.saved = localStorage.getItem('sf-chess-game') || null; } catch (e) {}
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const okUci = x => typeof x === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(x);
const uciOf = m => m.from + m.to + (m.promotion || '');
const fromUci = x => ({from:x.slice(0,2), to:x.slice(2,4), promotion:x[4] || undefined});
const idOk = x => typeof x === 'string' && /^[A-Za-z0-9_\-.~:@+]{1,120}$/.test(x);
const num = (v, d) => typeof v === 'number' && isFinite(v) ? v : d;
const ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({length:6}, () => ALPH[Math.floor(Math.random() * ALPH.length)]).join('');
const nm = id => !id ? 'Open seat' : id === net.uid ? 'You' : (net.names[id] || 'Player');
const ago = t => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? s + 's' : s < 3600 ? Math.round(s / 60) + 'm' : Math.round(s / 3600) + 'h'; };
const mmss = ms => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function oMsg(t) { net.msg = t; renderOnline(); }
function saveGid(id) { try { id ? localStorage.setItem('sf-chess-game', id) : localStorage.removeItem('sf-chess-game'); } catch (e) {} }

async function needNames(ids) {
  const miss = [...new Set(ids)].filter(i => idOk(i) && i !== net.uid && !(i in net.names));
  if (!miss.length || !net.db) return;
  miss.forEach(i => { net.names[i] = ''; });
  await Promise.all(miss.map(async i => {
    try { const s = await net.db.doc('players/' + i).get(); const n = s.exists && s.data().name; net.names[i] = typeof n === 'string' ? n.slice(0, 24) : ''; } catch (e) {}
  }));
  renderOnline(); if (net.game) renderSide(game.history({verbose:true}), viewPly === null ? game.history().length : viewPly);
}
const cleanName = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 24);
async function saveName(v) {
  const name = cleanName(v);
  if (document.activeElement && document.activeElement.id === 'nick') document.activeElement.blur();
  if (!name) return oMsg('Enter a nickname (up to 24 characters).');
  try { await net.db.doc('players/' + net.uid).set({name, created:Date.now()}, {merge:true}); net.myName = name; net.renaming = false; net.msg = ''; renderOnline(); }
  catch (e) { oMsg('Could not save your nickname.'); }
}

async function netInit() {
  if (net.started) return; net.started = true; net.msg = 'Connecting…'; renderOnline();
  let cfg = window.FIREBASE_CONFIG;
  if (new URLSearchParams(location.search).has('emulator') && !(cfg && cfg.apiKey)) cfg = {apiKey:'demo-key', projectId:'demo-chess', authDomain:'localhost'};
  if (!cfg || !cfg.apiKey || !cfg.projectId) { net.msg = 'Online play is not set up yet: add your Firebase config to js/firebase-config.js (see README).'; return renderOnline(); }
  let db = null;
  try { const m = await import(ONLINE_DB_URL); const c = await m.connect(cfg); db = c.db; net.uid = c.uid; }
  catch (e) { net.started = false; net.msg = 'Could not connect to the game server' + (e && e.code ? ' (' + e.code + ')' : '') + '. Check your connection, then open Online again.'; return renderOnline(); }
  net.db = db;
  net.ok = true; net.msg = '';
  db.doc('players/' + net.uid).onSnapshot(s => {
    const n = s.exists && s.data().name; net.myName = typeof n === 'string' && n ? n : null; net.nameLoaded = true; renderOnline();
  }, () => { net.nameLoaded = true; renderOnline(); });
  db.collection('games').where('result', '==', '').limit(150).onSnapshot(s => {
    net.all = s.docs.filter(d => d.exists).map(d => d.data()).filter(d => d && idOk(d.id));
    renderOnline();
  }, () => oMsg('Could not load games.'));
  db.collection('ratings').orderBy('rating', 'desc').limit(15).onSnapshot(s => {
    net.board = s.docs.filter(d => d.exists).map(d => d.data()).filter(d => d && idOk(d.uid));
    renderOnline();
  }, () => {});
  db.doc('ratings/' + net.uid).onSnapshot(s => {
    net.rating = s.exists ? s.data() : null; net.ratingLoaded = true;
    if (net.game) applyRating(net.game); renderOnline();
  }, () => { net.ratingLoaded = true; });
  db.doc('queue/' + net.uid).onSnapshot(s => {
    const q = s.exists ? s.data() : null;
    if (q && idOk(q.game) && q.game !== net.gid) { stopQueue(true); openGame(q.game); }
  }, () => {});
  if (net.saved && mode === 'online') openGame(net.saved);
  renderOnline();
}
const myRating = () => num(net.rating && net.rating.rating, ELO0);

/* ----- matchmaking ----- */
async function joinQueue(kind) {
  if (!net.ok || !net.canWrite || net.queue) return;
  closeGame(); resetBoard();
  net.queue = {kind, since:Date.now()}; net.msg = ''; renderOnline();
  try {
    await net.db.doc('queue/' + net.uid).set({uid:net.uid, kind, rating:myRating(), joined:Date.now(), game:''});
  } catch (e) { net.queue = null; return oMsg('Could not join the queue' + (e && e.code === 'permission-denied' ? ': permission denied (check the Firestore rules).' : '.')); }
  net.qUnsub = net.db.collection('queue').where('kind', '==', kind).limit(100).onSnapshot(s => {
    net.qList = s.docs.filter(d => d.exists).map(d => d.data()).filter(q => q && idOk(q.uid)); mmTick();
  }, () => {});
  net.qTimer = setInterval(() => { const el = $('qtime'); if (el && net.queue) el.textContent = mmss(Date.now() - net.queue.since); if (++net.tick % 4 === 0) mmTick(); }, 1000);
}
function stopQueue(keepDoc) {
  clearInterval(net.qTimer); if (net.qUnsub) net.qUnsub(); net.qUnsub = null; net.qList = [];
  if (net.db && net.uid) net.db.doc('queue/' + net.uid).delete().catch(() => {});
  net.queue = null; renderOnline();
}
let mmBusy = false;
async function mmTick() {
  if (!net.queue || mmBusy) return;
  const now = Date.now(), kind = net.queue.kind, me_ = net.qList.find(q => q.uid === net.uid);
  if (!me_ || me_.game) return;
  const wait = (now - net.queue.since) / 1000, win = kind === 'ranked' ? 100 + wait * 10 : Infinity, r0 = myRating();
  const cands = net.qList.filter(q => q.uid !== net.uid && !q.game && now - num(q.joined, 0) < STALE_Q && Math.abs(num(q.rating, ELO0) - r0) <= win)
    .sort((a, b) => num(a.joined, 0) - num(b.joined, 0));
  if (!cands.length) return;
  mmBusy = true;
  try {
    // Atomically: both queue entries still waiting → create the game and mark both entries.
    // If the other player is paired by someone else at the same moment, Firestore retries/aborts the transaction.
    const id = newCode();
    const myQ = net.db.doc('queue/' + net.uid), theirQ = net.db.doc('queue/' + cands[0].uid), gRef = net.db.doc('games/' + id);
    const paired = await net.db.transaction(async tx => {
      const [a, b, g] = [await tx.get(myQ), await tx.get(theirQ), await tx.get(gRef)];
      if (!a.exists || !b.exists || g.exists || !net.queue) return false;
      const A = a.data(), B = b.data();
      if (A.game || B.game || B.kind !== kind) return false;
      const white = Math.random() < .5 ? net.uid : B.uid, black = white === net.uid ? B.uid : net.uid;
      const rA = r0, rB = num(B.rating, ELO0), t = Date.now();
      tx.set(gRef, {id, kind, ranked:kind === 'ranked', w:white, b:black, wr:white === net.uid ? rA : rB, br:black === net.uid ? rA : rB,
        moves:[], result:'', reason:'', draw:'', open:false, private:false, name:'', host:net.uid, created:t, updated:t, rated:{}});
      tx.update(theirQ, {game:id});
      tx.update(myQ, {game:id});
      return true;
    });
    if (paired) { stopQueue(false); if (net.gid !== id) openGame(id); }
  } catch (e) { /* try again on the next tick */ } finally { mmBusy = false; }
}

/* ----- lobbies ----- */
async function createLobby() {
  if (!net.ok || !net.canWrite) return;
  const name = ($('lname').value || '').trim().slice(0, 40) || 'Casual game';
  let c = $('lcolor').value; if (c === 'r') c = Math.random() < .5 ? 'w' : 'b';
  const priv = $('lpriv').checked, id = newCode(), t = Date.now();
  try {
    await net.db.doc('games/' + id).set({id, kind:'lobby', ranked:false, w:c === 'w' ? net.uid : '', b:c === 'b' ? net.uid : '', wr:0, br:0,
      moves:[], result:'', reason:'', draw:'', open:true, private:priv, name, host:net.uid, created:t, updated:t, rated:{}});
    openGame(id);
  } catch (e) { oMsg('Could not create the lobby' + (e && e.code ? ' (' + e.code + ').' : '.')); }
}
async function joinGame(id) {
  id = String(id || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!idOk(id)) return oMsg('Enter a 6-character game code.');
  if (!net.ok) return;
  const ref = net.db.doc('games/' + id);
  try {
    // Take the empty seat atomically; a full or finished game opens for watching.
    const found = await net.db.transaction(async tx => {
      const s = await tx.get(ref);
      if (!s.exists) return false;
      const d = s.data();
      if (d.w === net.uid || d.b === net.uid || !d.open || d.result) return true;
      const seat = !d.w ? 'w' : !d.b ? 'b' : null;
      if (seat) tx.update(ref, {[seat]:net.uid, open:false, updated:Date.now()});
      return true;
    });
    if (!found) return oMsg('No game with code ' + id + '.');
    openGame(id);
  } catch (e) { oMsg('Could not join that game.'); }
}

/* ----- an open game ----- */
function openGame(id) {
  if (!idOk(id) || !net.ok) return;
  if (net.queue) stopQueue(false);
  closeGame(true);
  net.gid = id; net.first = true; net.msg = ''; saveGid(id);
  resetBoard();
  net.ref = net.db.doc('games/' + id);
  const loadTimer = setTimeout(() => { if (!net.game && net.gid === id) oMsg('Still loading this game…'); }, 10000);
  net.unsubG = net.ref.onSnapshot(s => { clearTimeout(loadTimer); applyGame(s); }, () => { clearTimeout(loadTimer); oMsg('Lost the connection to this game.'); });
  renderOnline();
}
function closeGame(keepSaved) {
  if (net.unsubG) net.unsubG(); net.unsubG = null;
  net.ref = null; net.game = null; net.gid = null; net.my = null;
  if (!keepSaved) saveGid(null);
}
function resetBoard() {
  game = new Chess(); over = false; viewPly = null; sel = null; hintMove = null; me = 'w'; flipped = false;
  closeDlg(); render();
}
function applyGame(snap) {
  if (!snap) return;
  if (!snap.exists) { if (net.gid) { closeGame(); resetBoard(); oMsg('That game no longer exists.'); } return; }
  const d = snap.data(); if (!d || d.id !== net.gid) return;
  net.game = d;
  net.my = d.w === net.uid ? 'w' : d.b === net.uid ? 'b' : null;
  me = net.my || 'w';
  const wasFirst = net.first;
  if (net.first) { net.first = false; flipped = net.my === 'b'; }
  needNames([d.w, d.b]);
  const mv = (Array.isArray(d.moves) ? d.moves : []).filter(okUci).slice(0, 1200);
  const cur = game.history({verbose:true}).map(uciOf);
  net.applying = true;
  try {
    const same = mv.length === cur.length && mv.every((x, i) => x === cur[i]);
    if (!same) {
      let r = null;
      if (mv.length === cur.length + 1 && cur.every((x, i) => x === mv[i])) r = game.move(fromUci(mv[mv.length - 1]));
      if (!r) { const g = new Chess(); for (const x of mv) if (!g.move(fromUci(x))) break; game = g; }
      over = false; viewPly = null; sel = null; hintMove = null;
      checkOver(); render(r || null);
    } else { checkOver(); if (wasFirst) render(); else sideOnly(); }
  } finally { net.applying = false; }
  applyRating(d); renderOnline();
}
async function push() {
  if (!net.ref || !net.game) return;
  const mv = game.history({verbose:true}).map(uciOf);
  let result = '', reason = '';
  if (game.in_checkmate()) { result = game.turn() === 'w' ? '0-1' : '1-0'; reason = 'checkmate'; }
  else if (game.in_stalemate()) { result = '1/2-1/2'; reason = 'stalemate'; }
  else if (game.in_threefold_repetition()) { result = '1/2-1/2'; reason = 'repetition'; }
  else if (game.insufficient_material()) { result = '1/2-1/2'; reason = 'insufficient material'; }
  else if (game.in_draw()) { result = '1/2-1/2'; reason = '50-move rule'; }
  net.busy = true; sideOnly();
  try {
    await net.ref.update({moves:mv, result, reason, draw:'', updated:Date.now()});
  } catch (e) {
    oMsg('Your move could not be saved. Reloading the game…');
    net.ref.get().then(applyGame, () => {});
  } finally { net.busy = false; sideOnly(); }
}
async function setResult(result, reason) {
  if (!net.ref) return;
  try { await net.ref.update({result, reason, draw:'', open:false, updated:Date.now()}); } catch (e) { oMsg('Could not update the game.'); }
}
async function setDraw(v) { if (!net.ref) return; try { await net.ref.update({draw:v}); } catch (e) {} }
const winFor = c => c === 'w' ? '1-0' : '0-1';
async function applyRating(d) {
  if (!d || !d.ranked || !net.my || !d.result || d.result === 'aborted' || !net.ratingLoaded) return;
  if ((d.rated && d.rated[net.my]) || net.rated[d.id]) return;
  net.rated[d.id] = true;
  const mine = num(net.my === 'w' ? d.wr : d.br, ELO0), opp = num(net.my === 'w' ? d.br : d.wr, ELO0);
  const s = d.result === '1/2-1/2' ? .5 : d.result === winFor(net.my) ? 1 : 0;
  const delta = Math.round(32 * (s - 1 / (1 + 10 ** ((opp - mine) / 400))));
  const cur = net.rating || {};
  try {
    await net.db.doc('ratings/' + net.uid).set({uid:net.uid, rating:num(cur.rating, ELO0) + delta, games:num(cur.games, 0) + 1,
      wins:num(cur.wins, 0) + (s === 1 ? 1 : 0), losses:num(cur.losses, 0) + (s === 0 ? 1 : 0), draws:num(cur.draws, 0) + (s === .5 ? 1 : 0), updated:Date.now()});
    await net.ref.update({['rated.' + net.my]:true});   // dotted path: don't overwrite the other player's flag
  } catch (e) { net.rated[d.id] = false; }
}
const ratingDelta = d => {
  if (!d || !d.ranked || !net.my || !d.result || d.result === 'aborted') return null;
  const mine = num(net.my === 'w' ? d.wr : d.br, ELO0), opp = num(net.my === 'w' ? d.br : d.wr, ELO0);
  const s = d.result === '1/2-1/2' ? .5 : d.result === winFor(net.my) ? 1 : 0;
  return Math.round(32 * (s - 1 / (1 + 10 ** ((opp - mine) / 400))));
};
const sideOnly = () => { const f = game.history({verbose:true}); renderSide(f, viewPly === null ? f.length : viewPly); };
const onlineCanMove = () => { const d = net.game; return !!(d && net.my && d.w && d.b && !d.result && game.turn() === net.my && !net.busy); };
function onlineStatus() {
  const d = net.game;
  if (net.queue) return 'Finding an opponent…';
  if (!d) return net.gid ? 'Loading game…' : 'Play online';
  if (!d.w || !d.b) return 'Waiting for an opponent…';
  const chk = game.in_check() ? 'Check! ' : '';
  if (!net.my) return chk + cname(game.turn()) + ' to move';
  return game.turn() === net.my ? chk + 'Your move' : "Opponent's move";
}

/* ----- panels: the open game (menu), who you are (Online tab), Games / Lobbies / Leaderboard (Online tab), and the Online pane of the New game dialog ----- */
net.osec = 'games';
const ngOnlineOpen = () => upgraded($('newdlg')) && $('newdlg').open && ngMode === 'online';
function nickForm() {
  return '<div class="ocard"><b>' + (net.myName ? 'Change your nickname' : 'Choose a nickname') + '</b><p class="mute">Other players see this name in games, lobbies and the leaderboard.</p>' +
    '<div class="row"><input id="nick" maxlength="24" placeholder="Nickname" autocomplete="nickname" aria-label="Nickname" value="' + esc(net.myName || '') + '"><button class="pri" data-act="savename">Save</button>' +
    (net.myName ? '<button data-act="cancelname">Cancel</button>' : '') + '</div></div>';
}
const msgHtml = () => net.msg ? '<p class="omsg">' + esc(net.msg) + '</p>' : '';
const needsNick = () => !net.myName || net.renaming;
/* fill a box without wiping what someone is typing, an open <details>, or focus */
function fill(box, h) {
  if (!box) return;
  const keep = document.activeElement && box.contains(document.activeElement) && document.activeElement.id;
  if (keep === 'nick') return;
  const vals = {}; box.querySelectorAll('input[id],select[id]').forEach(el => { vals[el.id] = el.type === 'checkbox' ? el.checked : el.value; });
  const open = [...box.querySelectorAll('details')].map(d => d.open);
  box.innerHTML = h;
  box.querySelectorAll('input[id],select[id]').forEach(el => { if (el.id in vals) { if (el.type === 'checkbox') el.checked = vals[el.id]; else el.value = vals[el.id]; } });
  box.querySelectorAll('details').forEach((d, i) => { if (open[i]) d.open = true; });
  if (keep && $(keep)) $(keep).focus();
}
function curCard() {
  const d = net.game, now = Date.now();
  if (net.queue) return '<div class="ocard searching"><b>Finding a ' + (net.queue.kind === 'ranked' ? 'ranked' : 'quick play') + ' opponent</b> <span id="qtime">' + mmss(now - net.queue.since) + '</span>' +
    '<p class="mute">' + Math.max(0, net.qList.filter(q => q.uid !== net.uid && !q.game && now - num(q.joined, 0) < STALE_Q).length) + ' other player(s) searching</p><div class="row"><button data-act="stopq">Cancel</button></div></div>';
  if (!net.gid) return '';
  const label = !d ? 'Loading…' : d.kind === 'ranked' ? 'Ranked game' : d.kind === 'quick' ? 'Quick play' : 'Lobby: ' + esc(d.name || 'Casual game');
  let h = '<div class="ocard"><div class="orow"><b>' + label + '</b><span class="badge">Code ' + esc(net.gid) + '</span></div>';
  if (d) {
    const rt = (id, r) => esc(nm(id)) + (d.ranked && id ? ' <span class="mute">(' + num(r, ELO0) + ')</span>' : '');
    h += '<div class="players"><span><i class="dot" style="background:var(--pw)"></i>' + rt(d.w, d.wr) + '</span><span><i class="dot" style="background:var(--pb)"></i>' + rt(d.b, d.br) + '</span></div>';
    const opp = net.my === 'w' ? 'b' : 'w', moves = Array.isArray(d.moves) ? d.moves.length : 0, idle = now - num(d.updated, now);
    if (!d.w || !d.b) h += '<p class="mute">Share code <b>' + esc(net.gid) + '</b>, or wait for someone to join from the lobby list.</p>';
    if (!net.my) h += '<p class="mute">You are watching this game.</p>';
    h += '<div class="row">';
    if (net.my && !d.result) {
      if (!d.w || !d.b) h += '<button data-act="cancel">Cancel lobby</button>';
      else {
        if (d.draw === opp) h += '<button class="pri" data-act="acceptdraw">Accept draw</button><button data-act="declinedraw">Decline</button>';
        else if (d.draw === net.my) h += '<button disabled>Draw offered</button>';
        else h += '<button data-act="offerdraw">Offer draw</button>';
        h += '<button data-act="resign">Resign</button>';
        if (game.turn() !== net.my && moves < 2 && idle > ABORT_AFTER) h += '<button data-act="abort">Abort game</button>';
        else if (game.turn() !== net.my && idle > IDLE_CLAIM) h += '<button data-act="claim">Claim win (opponent away)</button>';
      }
    }
    if (d.result && (d.kind === 'quick' || d.kind === 'ranked') && net.my) h += '<button class="pri" data-act="again" data-k="' + d.kind + '">Play again</button>';
    h += '<button data-act="leave">' + (d.result || !net.my ? 'Leave' : 'Leave for now') + '</button></div>';
    if (d.result) { const dl = ratingDelta(d); h += '<p class="mute">' + esc(resultText(d)) + (dl !== null ? ' · rating ' + (dl >= 0 ? '+' : '') + dl : '') + '</p>'; }
  }
  return h + '</div>';
}
function idRow() {
  const r = net.rating;
  return '<div class="orow"><span>Playing as <b>' + esc(net.myName) + '</b> · <b>' + myRating() + '</b> <span class="mute">' + (r ? num(r.wins, 0) + 'W ' + num(r.losses, 0) + 'L ' + num(r.draws, 0) + 'D' : 'unrated') + '</span></span><button data-act="rename">Rename</button></div>';
}
function lists() {
  const now = Date.now();
  const mine = net.all.filter(g => (g.w === net.uid || g.b === net.uid) && g.id !== net.gid);
  const lobbies = net.all.filter(g => g.open && !g.private && g.kind === 'lobby' && now - num(g.created, 0) < 3 * 3600e3 && g.w !== net.uid && g.b !== net.uid);
  const live = net.all.filter(g => !g.open && g.w && g.b && now - num(g.updated, 0) < 2 * 3600e3 && g.w !== net.uid && g.b !== net.uid).sort((a, b) => num(b.updated, 0) - num(a.updated, 0)).slice(0, 8);
  needNames([...mine, ...lobbies, ...live].flatMap(g => [g.w, g.b, g.host]).concat(net.board.map(x => x.uid)));
  return {mine, lobbies, live};
}
function sectionHtml(sec) {
  const {mine, lobbies, live} = lists();
  if (sec === 'games') {
    let h = '<h3>Your games</h3>' + (mine.length ? mine.map(g => {
      const opp = g.w === net.uid ? g.b : g.w, moves = Array.isArray(g.moves) ? g.moves.length : 0, myC = g.w === net.uid ? 'w' : 'b';
      const turn = moves % 2 === 0 ? 'w' : 'b', st = !opp ? 'waiting' : turn === myC ? 'your move' : 'their move';
      return '<div class="orow"><span>vs ' + esc(opp ? nm(opp) : 'nobody yet') + ' <span class="mute">· ' + st + '</span></span><button data-act="open" data-id="' + esc(g.id) + '">Resume</button></div>';
    }).join('') : '<p class="mute">No other games in progress. Start one from New game.</p>');
    h += '<h3>Live games</h3>' + (live.length ? live.map(g => '<div class="orow"><span>' + esc(nm(g.w)) + ' vs ' + esc(nm(g.b)) + ' <span class="mute">· ' + (g.ranked ? 'ranked · ' : '') + 'move ' + Math.ceil(((Array.isArray(g.moves) ? g.moves.length : 0) + 1) / 2) + '</span></span><button data-act="open" data-id="' + esc(g.id) + '">Watch</button></div>').join('') : '<p class="mute">Nobody else is playing right now.</p>');
    return h;
  }
  if (sec === 'lobbies') {
    let h = (lobbies.length ? lobbies.map(g => '<div class="orow"><span>' + esc(g.name || 'Casual game') + ' <span class="mute">· ' + esc(nm(g.host)) + ' · ' + (g.w ? 'you play Black' : 'you play White') + '</span></span><button data-act="join" data-id="' + esc(g.id) + '"' + (net.canWrite ? '' : ' disabled') + '>Join</button></div>').join('') : '<p class="mute">No open lobbies right now. Create one below.</p>');
    h += '<details class="ocard"' + (net.canWrite ? '' : ' hidden') + '><summary>Create a lobby</summary><div class="form"><input id="lname" maxlength="40" placeholder="Lobby name" autocomplete="off">' +
      '<select id="lcolor" aria-label="Your colour"><option value="r">Random colour</option><option value="w">I play White</option><option value="b">I play Black</option></select>' +
      '<label class="cbx"><input type="checkbox" id="lpriv"> Private (join by code only)</label><button class="pri" data-act="create">Create lobby</button></div></details>';
    h += '<div class="row"><input id="jcode" maxlength="8" placeholder="Game code" autocomplete="off" autocapitalize="characters" aria-label="Game code"><button data-act="code" data-src="jcode">Join or watch</button></div>';
    return h;
  }
  return net.board.length ? '<table class="lb"><thead><tr><th>#</th><th>Player</th><th>Rating</th><th>W/L/D</th></tr></thead><tbody>' + net.board.map((x, i) =>
    '<tr' + (x.uid === net.uid ? ' class="meRow"' : '') + '><td>' + (i + 1) + '</td><td>' + esc(nm(x.uid)) + '</td><td>' + num(x.rating, ELO0) + '</td><td>' + num(x.wins, 0) + '/' + num(x.losses, 0) + '/' + num(x.draws, 0) + '</td></tr>').join('') + '</tbody></table>' : '<p class="mute">No ranked games yet. Play one to get on the board.</p>';
}
function ngOnlineHtml() {
  let h = msgHtml();
  if (!net.ok) return h || '<p class="mute">Connecting…</p>';
  if (!net.nameLoaded) return h + '<p class="mute">Connecting…</p>';
  if (needsNick()) return h + nickForm();
  if (net.queue) return h + curCard();
  const off = net.canWrite ? '' : ' disabled';
  h += '<p class="mute ngwho">Playing as <b>' + esc(net.myName) + '</b> · rating <b>' + myRating() + '</b> <button class="linkbtn" data-act="rename">Rename</button></p>';
  h += '<div class="row qbtns"><button class="pri" data-act="quick"' + off + '><b>Quick play</b><small>Anyone, unrated</small></button><button class="pri alt" data-act="ranked"' + off + '><b>Ranked</b><small>Near your rating</small></button></div>';
  h += '<div class="row"><button data-act="browse" class="grow">Browse lobbies &amp; live games</button></div>';
  h += '<div class="row"><input id="ngcode" maxlength="8" placeholder="Game code" autocomplete="off" autocapitalize="characters" aria-label="Game code"><button data-act="code" data-src="ngcode">Join</button></div>';
  if (net.gid && net.game && !net.game.result && net.my) h += '<p class="mute">Starting another game leaves your current one; resume it any time from Online › Games.</p>';
  return h;
}
function renderOnline() {
  modeLabel();
  if (ngOnlineOpen()) fill($('ngonline'), ngOnlineHtml());
  if (mode !== 'online') return;
  const ready = net.ok && net.nameLoaded;
  const nickHere = ready && needsNick() && !ngOnlineOpen();
  fill($('ogame'), msgHtml() + (!net.ok && !net.msg ? '<p class="mute">Connecting…</p>' : '') + (nickHere ? nickForm() : ready ? curCard() : ''));
  fill($('oid'), ready && net.myName && !net.renaming ? idRow() : '');
  $('osec').hidden = !ready || needsNick();
  fill($('online'), ready && !needsNick() ? sectionHtml(net.osec) : '');
}
function resultText(d) {
  if (d.result === 'aborted') return 'Game aborted';
  const w = d.result === '1-0' ? 'w' : d.result === '0-1' ? 'b' : null;
  return (w ? cname(w) + ' won' : 'Draw') + (d.reason ? ' by ' + d.reason : '');
}
$('osec').addEventListener('valuechange', e => { if (e.detail.value) { net.osec = e.detail.value; renderOnline(); } });
/* one click handler for every online box (menu, Online tab, New game dialog) */
const OBOXES = ['ogame', 'oid', 'online', 'ngonline'];
function onlineAct(b) {
  const a = b.dataset.act, d = net.game, fromDlg = !!b.closest('#ngonline');
  net.msg = '';
  // things that start or open a game from the New game dialog switch to online first
  const goOnline = fn => guard(b, () => { closeNew(); if (mode !== 'online') setMode('online'); fn(); });
  if (a === 'savename') saveName($('nick').value);
  else if (a === 'rename') { net.renaming = true; renderOnline(); const n = $('nick'); n && n.focus(); }
  else if (a === 'cancelname') { net.renaming = false; renderOnline(); }
  else if (a === 'quick' || a === 'ranked') goOnline(() => { joinQueue(a); openMenu('moves'); });
  else if (a === 'browse') goOnline(() => { net.osec = 'lobbies'; uiSet($('osec'), 'value', 'lobbies'); renderOnline(); openMenu('online'); });
  else if (a === 'code') { const v = $(b.dataset.src).value; if (fromDlg) goOnline(() => joinGame(v)); else joinGame(v); }
  else if (a === 'stopq') stopQueue(false);
  else if (a === 'create') createLobby();
  else if (a === 'join') joinGame(b.dataset.id);
  else if (a === 'open') openGame(b.dataset.id);
  else if (a === 'leave') { closeGame(); resetBoard(); renderOnline(); }
  else if (a === 'again') { const k = b.dataset.k; closeGame(); joinQueue(k); }
  else if (!d || !net.my) return;
  else if (a === 'resign') { if (b.dataset.sure) setResult(winFor(net.my === 'w' ? 'b' : 'w'), 'resignation'); else { b.dataset.sure = '1'; b.textContent = 'Tap again to resign'; } }
  else if (a === 'offerdraw') setDraw(net.my);
  else if (a === 'acceptdraw') setResult('1/2-1/2', 'agreement');
  else if (a === 'declinedraw') setDraw('');
  else if (a === 'claim') setResult(winFor(net.my), 'abandonment');
  else if (a === 'abort') setResult('aborted', '');
  else if (a === 'cancel') { net.ref.delete().catch(() => {}); closeGame(); resetBoard(); renderOnline(); }
}
OBOXES.forEach(id => {
  $(id).addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) onlineAct(b); });
  $(id).addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'nick') saveName(e.target.value);
    else if (e.target.id === 'jcode' || e.target.id === 'ngcode') { const b = e.target.parentElement.querySelector('[data-act=code]'); b && onlineAct(b); }
  });
});
setInterval(() => { if (mode === 'online' && net.game && !net.game.result && !(document.activeElement && /INPUT|SELECT/.test(document.activeElement.tagName))) renderOnline(); }, 15000);
window.addEventListener('pagehide', () => { if (net.queue) try { net.db.doc('queue/' + net.uid).delete(); } catch (e) {} });

/* ---------- input: click and drag ---------- */
let drag = null;
boardEl.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (viewPly !== null) { goto(game.history().length); return; }
  const sq = e.target.closest('.sq'); if (!sq || !canMove()) return;
  const s = sq.dataset.s, p = game.get(s);
  if (sel && sel !== s && tryMove(sel, s, true)) return;
  if (p && p.color === side()) {
    sel = s; render();
    const el = document.createElement('span'); el.className = 'pc ' + p.color + ' drag'; el.textContent = glyph(p.type);
    el.style.fontSize = getComputedStyle(boardEl.querySelector('.pc')).fontSize;
    drag = {from:s, el, moved:false, x:e.clientX, y:e.clientY};
    boardEl.setPointerCapture(e.pointerId);
  } else { sel = null; render(); }
});
boardEl.addEventListener('pointermove', e => {
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
  if (!drag.moved) { drag.moved = true; stage.appendChild(drag.el); const f = sqEl(drag.from); f && f.classList.add('dragfrom'); }
  drag.el.style.left = e.clientX + 'px'; drag.el.style.top = e.clientY + 'px';
});
boardEl.addEventListener('pointerup', e => {
  if (!drag) return;
  const d = drag; drag = null; d.el.remove();
  if (!d.moved) return;
  const t = document.elementFromPoint(e.clientX, e.clientY), sq = t && t.closest && t.closest('.sq');
  if (!(sq && sq.dataset.s !== d.from && tryMove(d.from, sq.dataset.s, false))) {
    render(); if (mo('slide') && sq) { const pc = sqEl(d.from).querySelector('.pc'); pc && pc.animate([{transform:'scale(1.15)'}, {transform:'scale(1)'}], {duration:180}); }
  } else if (mo('slide')) {
    const pc = sqEl(sq.dataset.s) && sqEl(sq.dataset.s).querySelector('.pc'); pc && pc.animate([{transform:'scale(1.12)'}, {transform:'scale(1)'}], {duration:160, easing:'ease-out'});
  }
});
/* ---------- full screen ---------- */
const stage = $('stage');
const isFs = () => document.fullscreenElement === stage || document.webkitFullscreenElement === stage || document.body.classList.contains('max');
function updFs() { const t = isFs() ? 'Exit full screen' : 'Full screen'; $('fs').setAttribute('aria-label', t); $('fs').parentElement.setAttribute('payload', t); }
function enterFs() {
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  const fallback = () => { document.body.classList.add('max'); updFs(); };
  try {
    if (navigator.maxTouchPoints > 0) fallback();   // touch devices: fill the page instead (iPad Safari interrupts real full screen with prompts)
    else if (stage.requestFullscreen) stage.requestFullscreen().then(updFs, fallback);
    else if (stage.webkitRequestFullscreen) { stage.webkitRequestFullscreen(); setTimeout(() => { if (!isFs()) fallback(); else updFs(); }, 300); }
    else fallback();
  } catch (e) { fallback(); }
}
function exitFs() {
  document.body.classList.remove('max');
  try { if (document.fullscreenElement) document.exitFullscreen(); else if (document.webkitFullscreenElement) document.webkitExitFullscreen(); } catch (e) {}
  updFs();
}
$('fs').onclick = () => isFs() ? exitFs() : enterFs();
$('fsexit').onclick = exitFs;
document.addEventListener('fullscreenchange', updFs);
document.addEventListener('webkitfullscreenchange', updFs);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('max')) exitFs(); });
const mirror = () => { $('fsstatus').textContent = $('status').textContent; $('fsdot').style.background = $('turndot').style.background; };
new MutationObserver(mirror).observe($('status'), {childList:true, characterData:true, subtree:true});
new MutationObserver(mirror).observe($('turndot'), {attributes:true});
boardEl.addEventListener('pointercancel', () => { if (drag) { drag.el.remove(); drag = null; render(); } });

/* ---------- dialogs: promotion and game over share one ui-dialog; its close parts carry the choice ---------- */
const dlg = $('dlg');
let dlgKind = null;
function openDlg(kind, title, desc, body) {
  dlgKind = kind; $('dlgtitle').textContent = title; $('dlgdesc').textContent = desc; $('dlgbody').innerHTML = body;
  customElements.whenDefined('ui-dialog').then(() => { if (dlgKind === kind) dlg.open = true; });
}
function closeDlg() { dlgKind = null; if (upgraded(dlg) && dlg.open) dlg.open = false; }
dlg.addEventListener('openchange', e => {
  if (e.detail.value) return;
  const kind = dlgKind, v = e.detail.returnValue; dlgKind = null;
  if (kind === 'promo') {
    const pp = pendingPromo; pendingPromo = null;
    if (pp && 'qrbn'.includes(v || '-')) { const r = game.move({from:pp.from, to:pp.to, promotion:v}); autoHide(); after(pp.animate ? r : null); } else render();
  } else if (kind === 'over') {
    if (v === 'new') setTimeout(newGame);
    else if (v === 'again') { const k = net.game && net.game.kind; closeGame(); joinQueue(k === 'ranked' ? 'ranked' : 'quick'); }
    else if (v === 'menu') { closeGame(); resetBoard(); renderOnline(); }
    else if (v === 'review') { goto(0); showTab('moves'); }
  }
});
/* ---------- review ---------- */
function goto(n) {
  const len = game.history().length, prev = viewPly === null ? len : viewPly;
  n = Math.max(0, Math.min(len, n));
  const full = game.history({verbose:true});
  viewPly = n >= len ? null : n; sel = null;
  render(n === prev + 1 ? full[n - 1] : null);
}
const cur = () => viewPly === null ? game.history().length : viewPly;
$('nfirst').onclick = () => goto(0);
$('nprev').onclick = () => goto(cur() - 1);
$('nnext').onclick = () => goto(cur() + 1);
$('nlast').onclick = () => goto(Infinity);
$('moves').addEventListener('click', e => { const t = e.target.closest('[data-ply]'); if (t) goto(+t.dataset.ply); });
document.addEventListener('keydown', e => {
  // ui-sdk controls (tabs, toolbar, sliders…) use the arrow keys themselves
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (e.target.closest && e.target.closest('input,select,textarea,[data-slot],[contenteditable]'))) return;
  const to = {ArrowLeft:cur() - 1, ArrowRight:cur() + 1, Home:0, End:Infinity}[e.key];
  if (to !== undefined) { goto(to); e.preventDefault(); }
});
$('pgn').onclick = () => {
  const done = t => { $('pgn').textContent = t; setTimeout(() => { $('pgn').textContent = 'Copy PGN'; }, 1600); };
  try { navigator.clipboard.writeText(game.pgn()).then(() => done('Copied'), () => done('Copy blocked')); } catch (e) { done('Copy blocked'); }
};
/* ---------- mood presets ----------
   Each preset is a place: ground tones (lt/dk), the scatter of ground glyphs (gx), piece colours (pw/pb),
   the light each side gives off (lw/lb), and the panel palette (bg/pn/ln/ink/mu/acc). */
const THEMES = [
  {n:'Forest', gx:".,'\"`", lt:'#2f3a25', dk:'#222b1b', gl:'#7f9c55', pw:'#f4e7c6', pb:'#ee6a3c', lw:'#ffb24a', lb:'#ff5424',
    bg:'#0a0d08', pn:'#11160e', ln:'#27301f', ink:'#e9e1c9', mu:'#8f927a', acc:'#e3a447', f1:'#1b2214', f2:'#0b0e09'},
  {n:'Crypt', gx:".:·'", lt:'#363a41', dk:'#25282e', gl:'#808a9a', pw:'#e9eff1', pb:'#b994ff', lw:'#b6ff98', lb:'#9466ff',
    bg:'#09090c', pn:'#111318', ln:'#262a32', ink:'#dadee4', mu:'#868e9a', acc:'#93d66c', f1:'#1a1c22', f2:'#0a0b0e'},
  {n:'Snowfield', gx:"*.'·", lt:'#3d4c63', dk:'#2b374a', gl:'#c9d9f0', pw:'#fff8ea', pb:'#79b6ff', lw:'#d4e9ff', lb:'#5894ff',
    bg:'#0a0f17', pn:'#111925', ln:'#25334a', ink:'#e5edf8', mu:'#8a9bb5', acc:'#8fcaff', f1:'#1a2333', f2:'#0a0e15'},
  {n:'Desert ruins', gx:".~,_", lt:'#594027', dk:'#44301c', gl:'#e0ae6c', pw:'#fff1d2', pb:'#ff7c3e', lw:'#ffc06c', lb:'#ff5a1e',
    bg:'#110b06', pn:'#1a120b', ln:'#3b2b1a', ink:'#f4e3c5', mu:'#a88e6b', acc:'#ff8c3e', f1:'#2b1d10', f2:'#120c06'},
  {n:'Sunken temple', gx:"~≈.'", lt:'#183a3c', dk:'#0f2a2c', gl:'#52b8ae', pw:'#ebfffb', pb:'#ffd46a', lw:'#5ffff0', lb:'#ffb830',
    bg:'#050d0f', pn:'#0b1618', ln:'#1b3235', ink:'#d6f2ee', mu:'#7aa4a1', acc:'#3fe2d2', f1:'#0f2224', f2:'#040b0c'}];
const VARS = {lt:'lt', dk:'dk', gl:'gl', pw:'pw', pb:'pb', lw:'lw', lb:'lb', bg:'bg', pn:'panel', ln:'line', ink:'ink', mu:'mute', acc:'acc', f1:'f1', f2:'f2'};
let GX = {};
/* a sparse, fixed scatter of ground glyphs per square (seeded by square name, so it never shimmers between renders) */
function buildGround(t) {
  GX = {};
  for (let c = 0; c < 8; c++) for (let r = 1; r <= 8; r++) {
    const s = files[c] + r; let h = 2166136261;
    for (const ch of s + t.n) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
    const cells = Array(12).fill(' '), n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) cells[Math.floor(rnd() * 12)] = t.gx[Math.floor(rnd() * t.gx.length)];
    GX[s] = [0, 4, 8].map(i => cells.slice(i, i + 4).join('')).join('\n').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  }
}
/* colours you can override one by one on top of the mood; the rest of the palette follows the mood */
const COLS = [['lt', 'Light squares'], ['dk', 'Dark squares'], ['gl', 'Glyphs and coordinates'], ['pw', 'White pieces'], ['pb', 'Black pieces'],
  ['lw', 'White light'], ['lb', 'Black light'], ['acc', 'Accent'], ['bg', 'Background'], ['pn', 'Menu panel'], ['ink', 'Text']];
const hexOk = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const colOf = k => hexOk(cfg.colors[k]) ? cfg.colors[k] : THEMES[theme][k];
function applyTheme(i) {
  theme = THEMES[i] ? i : 0; const t = THEMES[theme], st = document.documentElement.style;
  for (const k in VARS) st.setProperty('--' + VARS[k], colOf(k));
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = colOf('bg');
  buildGround(t);
  uiSet($('themes'), 'value', String(theme));
  COLS.forEach(([k]) => { const el = $('col-' + k); if (el) { el.value = colOf(k); el.closest('.col').classList.toggle('custom', hexOk(cfg.colors[k])); } });
}
$('themes').innerHTML = '<ui-segmented-control-indicator></ui-segmented-control-indicator>' + THEMES.map((t, i) => '<ui-segmented-control-item value="' + i + '" style="--sl:' + t.lt + ';--sd:' + t.dk + ';--sw:' + t.pw + ';--sb:' + t.pb + ';--sg:' + t.lw + ';--sbg:' + t.bg + '"><span class="sw" aria-hidden="true"><i>♞</i><i>♞</i></span><span class="mname">' + t.n + '</span></ui-segmented-control-item>').join('');
$('themes').addEventListener('valuechange', e => { if (e.detail.value == null || +e.detail.value === theme) return; cfg.colors = {}; applyTheme(+e.detail.value); save(); render(); });
$('cols').innerHTML = COLS.map(([k, l]) => '<label class="col"><input type="color" id="col-' + k + '" data-col="' + k + '"><span>' + l + '</span><button type="button" class="colreset" data-colreset="' + k + '" aria-label="Reset ' + l + ' to the mood" title="Reset to the mood">↺</button></label>').join('');
$('cols').addEventListener('input', e => { const k = e.target.dataset.col; if (!k) return; cfg.colors[k] = e.target.value; applyTheme(theme); });
$('cols').addEventListener('change', e => { if (e.target.dataset.col) { save(); render(); } });
$('cols').addEventListener('click', e => { const k = e.target.dataset && e.target.dataset.colreset; if (!k) return; e.preventDefault(); delete cfg.colors[k]; applyTheme(theme); save(); render(); });
$('rescols').onclick = () => { cfg.colors = {}; applyTheme(theme); save(); render(); };

/* ---------- look-and-feel settings: built from SETTINGS, applied as body classes (on/off) and CSS variables (amounts) ---------- */
const pct = v => (v / 100).toFixed(3);
function applyCfg() {
  const b = document.body, st = document.documentElement.style;
  SETTINGS.forEach(x => { if (x.k) b.classList.toggle('no-' + x.k, !cfg[x.k]); });
  st.setProperty('--gxo', pct(cfg.gxAmt)); st.setProperty('--fogk', cfg.fogAmt + '%');
  st.setProperty('--bscale', pct(cfg.bsize)); st.setProperty('--pscale', pct(cfg.psize));
  st.setProperty('--glowk', pct(cfg.glowAmt)); st.setProperty('--glowsz', cfg.glowSize + '%'); st.setProperty('--glowsel', Math.round(cfg.glowSize * 1.38) + '%');
  st.setProperty('--grain', pct(cfg.grainAmt)); st.setProperty('--vig', pct(cfg.vigAmt));
  st.setProperty('--tiltk', pct(cfg.tiltAmt)); st.setProperty('--cornerop', pct(cfg.cornerOp));
  if (!mo('tilt')) tiltTo(0, 0);
  showEval();
  SETTINGS.forEach(x => {
    if (x.k) uiSet($('set-' + x.k), 'checked', !!cfg[x.k]);
    if (x.s) { uiSet($('set-' + x.s.k), 'value', cfg[x.s.k]); $('set-' + x.s.k).toggleAttribute('disabled', !!x.k && !cfg[x.k]); $('val-' + x.s.k).textContent = cfg[x.s.k] + x.s.u; }
  });
  const cur = Object.keys(PRESETS).find(p => SETTINGS.every(x => !x.k || cfg[x.k] === (x.k in PRESETS[p] ? PRESETS[p][x.k] : x.d)));
  $('presets').querySelectorAll('[data-preset]').forEach(el => el.classList.toggle('on', el.dataset.preset === cur));
}
document.querySelectorAll('[data-sec]').forEach(box => {
  box.innerHTML = SETTINGS.filter(x => x.sec === box.dataset.sec).map(x => {
    let h = '<div class="setrow' + (x.only ? ' only' : '') + '">';
    if (x.k) h += '<label class="swrow"><ui-switch id="set-' + x.k + '" data-set="' + x.k + '"><ui-switch-thumb></ui-switch-thumb></ui-switch>' + x.t + '</label>';
    if (x.s) h += '<div class="setslider"><div class="lvlhead"><span class="slabel">' + (x.only ? '<b>' + x.s.t + '</b>' : x.s.t) + '</span><b class="sval" id="val-' + x.s.k + '"></b></div>' +
      '<ui-slider id="set-' + x.s.k + '" data-set="' + x.s.k + '" min="' + x.s.min + '" max="' + x.s.max + '" default-value="' + cfg[x.s.k] + '" aria-label="' + (x.t ? x.t + ': ' : '') + x.s.t + '">' +
      '<ui-slider-control><ui-slider-track><ui-slider-indicator></ui-slider-indicator><ui-slider-thumb></ui-slider-thumb></ui-slider-track></ui-slider-control></ui-slider></div>';
    return h + '</div>';
  }).join('');
});
const setEl = e => e.target.closest && e.target.closest('[data-set]');
// ui-sdk change events don't bubble, so the settings view listens in the capture phase
$('setview').addEventListener('checkedchange', e => { const el = setEl(e); if (!el || cfg[el.dataset.set] === !!e.detail.value) return; cfg[el.dataset.set] = !!e.detail.value; applyCfg(); save(); render(); }, true);
$('setview').addEventListener('valuechange', e => { const el = setEl(e); if (!el || el.localName !== 'ui-slider') return; const v = Math.round(+e.detail.value); if (cfg[el.dataset.set] === v) return; cfg[el.dataset.set] = v; applyCfg(); }, true);
$('setview').addEventListener('valuecommit', e => { if (setEl(e)) save(); }, true);
function applyPreset(p) { SETTINGS.forEach(x => { if (x.k) cfg[x.k] = x.k in PRESETS[p] ? PRESETS[p][x.k] : x.d; }); applyCfg(); save(); render(); }
$('presets').addEventListener('click', e => { const b = e.target.closest('[data-preset]'); if (b) applyPreset(b.dataset.preset); });
$('resetall').onclick = e => {
  const b = e.currentTarget;
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to reset everything'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Reset all settings'; }, 3000); return; }
  delete b.dataset.sure; b.textContent = 'Reset all settings';
  cfg = JSON.parse(JSON.stringify(CFG0)); applyTheme(0); applyCfg(); save(); render();
};

/* parallax: the board leans gently toward the pointer (or with the phone's tilt); glyph layers drift at different depths */
const tilt = $('tilt');
let tiltRaf = 0, tx = 0, ty = 0;
function tiltTo(x, y) {
  tx = Math.max(-1, Math.min(1, x)); ty = Math.max(-1, Math.min(1, y));
  if (tiltRaf) return;
  tiltRaf = requestAnimationFrame(() => { tiltRaf = 0; tilt.style.setProperty('--px', tx.toFixed(3)); tilt.style.setProperty('--py', ty.toFixed(3)); });
}
const tiltOn = () => mo('tilt') && !drag && !isFs();
if (!reduceMotion) {
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    window.addEventListener('pointermove', e => {
      if (!tiltOn()) return;
      const r = tilt.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      tiltTo((e.clientX - cx) / (r.width * .9), (e.clientY - cy) / (r.height * .9));
    }, {passive:true});
    document.documentElement.addEventListener('pointerleave', () => tiltTo(0, 0));
  } else if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission !== 'function') {
    let base = null;   // iOS needs a permission prompt for motion; there we simply leave the board still
    window.addEventListener('deviceorientation', e => {
      if (e.beta === null || !tiltOn()) return;
      if (base === null) base = e.beta;
      base += (e.beta - base) * .01;   // slowly re-centre on however the phone is being held
      tiltTo(e.gamma / 25, (e.beta - base) / 25);
    }, {passive:true});
  }
}
applyTheme(theme);
applyCfg();

/* ---------- New game dialog: pick an opponent and options; nothing changes until Start (or Quick play / Ranked / Join) ---------- */
const newdlg = $('newdlg');
let ngMode = mode, ngSide = choice, ngLvl = lvl, ngFlip = autoFlip;
const inProgress = () => mode !== 'online' && game.history().length > 0 && !over;
function ngShow() {
  $('ngai').hidden = ngMode !== 'ai'; $('nglocal').hidden = ngMode !== 'local'; $('ngonline').hidden = ngMode !== 'online';
  $('ngstart').hidden = ngMode === 'online';
  $('ngstart').textContent = 'Start game';
  delete $('ngstart').dataset.sure;
  $('ngwarn').hidden = true;
  if (ngMode === 'online') { netInit(); fill($('ngonline'), ngOnlineHtml()); }
}
/* the first press of a button that would throw away a game in progress asks again */
function guard(btn, fn) {
  if (!cfg.confirm || !inProgress() || btn.dataset.sure) { fn(); return; }
  btn.dataset.sure = '1';
  const w = $('ngwarn'); w.hidden = false;
  w.textContent = 'This ends your current ' + (mode === 'ai' ? 'game against Stockfish' : 'pass-and-play game') + ' (' + Math.ceil(game.history().length / 2) + (game.history().length > 2 ? ' moves' : ' move') + '). Press again to continue.';
  if (btn.id === 'ngstart') btn.textContent = 'Abandon and start';
}
function openNew(m) {
  ngMode = m || mode; ngSide = choice; ngLvl = lvl; ngFlip = autoFlip;
  uiSet($('ngmode'), 'value', ngMode); uiSet($('side'), 'value', ngSide); uiSet($('level'), 'value', ngLvl); uiSet($('autoflip'), 'checked', ngFlip);
  $('lvlname').textContent = LV[ngLvl - 1].n;
  ngShow();
  customElements.whenDefined('ui-dialog').then(() => { if (upgraded(cmdk) && cmdk.open) cmdk.open = false; newdlg.open = true; });
}
function closeNew() { if (upgraded(newdlg) && newdlg.open) newdlg.open = false; }
newdlg.addEventListener('openchange', e => { if (!e.detail.value && net.renaming) { net.renaming = false; renderOnline(); } });
$('ngmode').addEventListener('valuechange', e => { if (e.detail.value && e.detail.value !== ngMode) { ngMode = e.detail.value; ngShow(); } });
$('side').addEventListener('valuechange', e => { if (e.detail.value) ngSide = e.detail.value; });
$('level').addEventListener('valuechange', e => { ngLvl = Math.max(1, Math.min(10, Math.round(+e.detail.value) || 4)); $('lvlname').textContent = LV[ngLvl - 1].n; });
customElements.whenDefined('ui-slider').then(() => { $('level').format = v => (LV[Math.round(v) - 1] || LV[0]).n; });
$('autoflip').addEventListener('checkedchange', e => { ngFlip = !!e.detail.value; });
$('ngstart').onclick = e => guard(e.currentTarget, () => {
  choice = ngSide; autoFlip = ngFlip; setLevel(ngLvl);
  closeNew(); setMode(ngMode); autoHide();
});
$('modechip').onclick = $('modecard').onclick = () => openNew();

/* ---------- actions: shared by the menu, the corner buttons and the command palette ---------- */
const usable = id => { const b = $(id), w = b.closest('ui-toolbar-button'); return w ? !(w.hasAttribute('disabled') || w.hidden) : !(b.disabled || b.hidden); };
const act = {
  new: () => openNew(),
  flip: () => { clearTimeout(flipTimer); turnBoard(!flipped); setTimeout(drawEval, 400); },
  hint: () => { if (usable('hintb') && !over && (mode === 'local' || game.turn() === me)) search('hint'); },
  undo: () => {
    if (!usable('undo')) return;
    stopAll(); clearTimeout(flipTimer); over = false; viewPly = null; closeDlg();
    game.undo(); if (mode === 'ai' && game.turn() !== me) game.undo();
    sel = null; hintMove = null; $('hinttxt').textContent = '';
    if (mode === 'local' && autoFlip) flipped = game.turn() === 'b';
    render();
    if (mode === 'ai' && game.turn() !== me) search('move');
  },
  fs: () => isFs() ? exitFs() : enterFs(),
  pgn: () => $('pgn').click(),
  settings: () => openSettings(),
  first: () => goto(0), prev: () => goto(cur() - 1), next: () => goto(cur() + 1), last: () => goto(Infinity),
};
$('newg').onclick = act.new;
$('flip').onclick = act.flip;
$('hintb').onclick = act.hint;
$('undo').onclick = act.undo;
$('fs').onclick = act.fs;
$('tbtip').addEventListener('payloadchange', e => { $('tbtipc').textContent = e.detail.value || ''; });
/* strength only changes when a game starts from the dialog or from the palette (which applies it to the game in progress) */
function setLevel(v) {
  lvl = Math.max(1, Math.min(10, Math.round(+v) || 4));
  if (!searching) applyLevel(); save(); modeLabel(); if (mode === 'ai') render();
}
if (/Mac|iPhone|iPad/.test(navigator.platform)) { $('kbdcmd').textContent = '⌘ K'; $('cmdbtn').setAttribute('aria-keyshortcuts', 'Meta+K'); }
document.addEventListener('keydown', e => {
  if (e.key.toLowerCase() !== 'n' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.target.closest && e.target.closest('input,select,textarea,[contenteditable]')) return;
  if ((upgraded(newdlg) && newdlg.open) || (upgraded(cmdk) && cmdk.open) || (upgraded(dlg) && dlg.open)) return;
  e.preventDefault(); openNew();
});

/* ---------- menu drawer: a side panel on wide screens, a bottom sheet on phones; closed until you open it ---------- */
const menu = $('menu'), narrow = matchMedia('(max-width: 700px)');
function placeMenu() {
  if (narrow.matches) { menu.setAttribute('side', 'bottom'); menu.setAttribute('snap-points', '0.46,0.92'); menu.setAttribute('default-snap-point', '0.46'); menu.setAttribute('modal-above', '0.46'); }
  else { menu.setAttribute('side', 'right'); ['snap-points', 'default-snap-point', 'modal-above'].forEach(a => menu.removeAttribute(a)); }
}
placeMenu();
narrow.addEventListener('change', () => { setMenu(false); placeMenu(); });
menu.addEventListener('openchange', e => document.body.classList.toggle('menu-open', !!e.detail.value));
function showView(v) { $('mainview').hidden = v !== 'main'; $('setview').hidden = v !== 'settings'; }
function openMenu(tab) {
  showView('main');
  if (tab) uiSet($('tabs'), 'value', tab);
  customElements.whenDefined('ui-drawer').then(() => { if (!menu.open) setMenu(true); });
}
const showTab = openMenu;
function openSettings(tab) {
  if (tab) uiSet($('settabs'), 'value', tab);
  showView('settings');
  customElements.whenDefined('ui-drawer').then(() => { if (!menu.open) setMenu(true); });
}
$('setbtn').onclick = () => openSettings();
/* auto-hide: your own move, a tap on the empty space around the board, or starting a game closes the menu */
// setting .open from code doesn't fire openchange, so keep body.menu-open in step here
function setMenu(v) { if (upgraded(menu)) menu.open = v; document.body.classList.toggle('menu-open', v); }
function autoHide() { if (cfg.autohide && upgraded(menu) && menu.open) setMenu(false); }
// capture phase: the board re-renders on pointerdown, which detaches e.target before it could bubble here
stage.addEventListener('pointerdown', e => { if (!e.target.closest('.boardcol')) autoHide(); }, true);
$('setback').onclick = () => showView('main');

/* ---------- command palette (ui-sdk Command in a Dialog, Ctrl/⌘+K) ---------- */
const cmdk = $('cmdk'), cmd = $('cmd');
function commands() {
  const online = mode === 'online', n = game.history().length;
  const pick = (cur, v, label) => ({value:v, label:(cur ? '● ' : '○ ') + label});
  return [
    {type:'group', label:'Game', items:[
      {value:'new', label:'New game…', keywords:['mode', 'start', 'restart']},
      {value:'undo', label:'Take back move', disabled:online || !usable('undo')},
      {value:'hint', label:'Hint: ask Stockfish', disabled:online || !usable('hintb')},
      {value:'flip', label:'Flip board', keywords:['rotate', 'turn']},
      {value:'fs', label:isFs() ? 'Exit full screen' : 'Full screen', keywords:['fullscreen', 'maximise', 'maximize']},
      {value:'pgn', label:'Copy PGN', disabled:!n, keywords:['export', 'clipboard']}]},
    {type:'group', label:'Review', items:[
      {value:'first', label:'Go to first position', disabled:!n},
      {value:'prev', label:'Previous move', disabled:cur() === 0},
      {value:'next', label:'Next move', disabled:viewPly === null},
      {value:'last', label:'Go to current position', disabled:viewPly === null}]},
    {type:'group', label:'Play', items:[
      {value:'mode', label:'Switch mode…', keywords:['online', 'two players', 'pass and play', 'stockfish', 'game mode'], items:[
        pick(mode === 'ai', 'mode:ai', 'vs Stockfish'), pick(mode === 'local', 'mode:local', 'Pass & play'), pick(online, 'mode:online', 'Online')]},
      {value:'lvl', label:'Stockfish strength…', keywords:['level', 'difficulty', 'elo'], disabled:mode !== 'ai', items:LV.map((L, i) => pick(lvl === i + 1, 'lvl:' + (i + 1), (i + 1) + ' · ' + L.n))}]},
    {type:'group', label:'Look', items:[
      {value:'mood', label:'Mood…', keywords:['theme', 'colours', 'colors'], items:THEMES.map((t, i) => pick(theme === i, 'mood:' + i, t.n))},
      {value:'preset', label:'Quick look…', keywords:['effects', 'performance', 'lite', 'minimal', 'full'], items:[['full', 'Full'], ['lite', 'Lite'], ['minimal', 'Minimal']].map(([v, l]) => ({value:'preset:' + v, label:l}))},
      {value:'toggle', label:'Turn an effect on or off…', keywords:['settings', 'toggle', 'switch'], items:SETTINGS.filter(x => x.k).map(x => pick(cfg[x.k], 'toggle:' + x.k, x.t))},
      {value:'settings', label:'Open settings', keywords:['preferences', 'options', 'customise', 'customize']}]},
    {type:'group', label:'Panel', items:[{value:'tab:moves', label:'Show moves'}].concat(online ? [{value:'tab:online', label:'Show online games, lobbies and leaderboard'}] : [])}];
}
function runCmd(v) {
  const [k, arg] = v.split(':');
  if (act[k] && !arg) { act[k](); return k !== 'new'; }
  if (!arg) return false;
  if (k === 'mode') { openNew(arg); return false; }
  else if (k === 'lvl') setLevel(arg);
  else if (k === 'mood') { cfg.colors = {}; applyTheme(+arg); save(); render(); }
  else if (k === 'preset') applyPreset(arg);
  else if (k === 'toggle') { cfg[arg] = !cfg[arg]; applyCfg(); save(); render(); }
  else if (k === 'tab') openMenu(arg);
  else return false;
  return true;
}
customElements.whenDefined('ui-command').then(() => { cmd.items = commands(); });
function resetPalette() {
  if (!upgraded(cmd)) return;
  cmd.items = commands(); cmd.api.setPages([]); cmd.api.setQuery('');
  $('cmdcrumb').textContent = '>';
}
cmdk.addEventListener('openchange', e => { if (e.detail.value) resetPalette(); });
// the palette's trigger lives in the menu, which is usually closed, so Ctrl/⌘+K is bound here
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
  e.preventDefault();
  if (!upgraded(cmdk)) return;
  if (cmdk.open) cmdk.open = false; else { resetPalette(); cmdk.open = true; }
});
cmd.addEventListener('pageschange', e => {
  const pg = e.detail.value, top = pg[pg.length - 1], it = commands().flatMap(g => g.items).find(x => x.value === top);
  $('cmdcrumb').textContent = it ? '> ' + it.label.replace('…', '') + ' >' : '>';
});
// mode:* and New game open the New game dialog, which closes the palette itself
cmd.addEventListener('action', e => { if (runCmd(e.detail.value)) cmdk.open = false; });
setMode(mode, true);
}
