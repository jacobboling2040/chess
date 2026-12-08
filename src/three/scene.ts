/* The 3D board: a three.js scene that mirrors the store. sync() is called after every store render and brings the scene up to date;
   animate() / intro() play the (phase 1, simple) motion. Game rules and state stay in the store.
   Coordinates: one square = 1 unit, the board top is y = 0, file a is −x, rank 1 is +z (white's side, where the camera starts). */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Color, Move, PieceSymbol, Square } from 'chess.js';
import { FILES, S, boardView, canMove, goto, mo, render, setDragging, side, tryMove, type Board3DApi } from '../store';
import { pieceGeometry } from './pieces';

const BORDER = .6, SIZE = 8 + BORDER * 2, ELEV = .84;
const sqPos = (s: string, y = 0) => new THREE.Vector3(FILES.indexOf(s[0]!) - 3.5, y, 3.5 - (Number(s[1]) - 1));
function sqAt(x: number, z: number): Square | null {
  const f = Math.floor(x + 4), i = Math.floor(4 - z);
  return f >= 0 && f < 8 && i >= 0 && i < 8 ? (FILES[f]! + (i + 1)) as Square : null;
}
const easeOut = (k: number) => 1 - (1 - k) ** 3;
const easeInOut = (k: number) => k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
const bounce = (k: number) => { const n = 7.5625, d = 2.75; return k < 1 / d ? n * k * k : k < 2 / d ? n * (k -= 1.5 / d) * k + .75 : k < 2.5 / d ? n * (k -= 2.25 / d) * k + .9375 : n * (k -= 2.625 / d) * k + .984375; };
const css = (k: string, d: string) => getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim() || d;

/** a soft round spot, white in the middle, used for piece lights and the check glow */
function spotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!, g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.45, 'rgba(255,255,255,.3)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

interface PieceObj { c: Color; t: PieceSymbol; mesh: THREE.Mesh; glow: THREE.Mesh; busy: boolean; dragging: boolean }
interface Tween { t0: number; dur: number; delay: number; tick(k: number): void; end?(): void }

export type Scene3D = Board3DApi & { sync(): void; resize(): void; dispose(): void };

export function createScene(host: HTMLElement): Scene3D {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .95;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement; host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, .1, 200);
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .3, .45, .88);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ----- lights: a dim fill, a key light that casts shadows, and each side's light colour from the mood ----- */
  const hemi = new THREE.HemisphereLight(0xffffff, 0x101010, .55); scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 1.9); key.position.set(-4, 10, 6); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0004; key.shadow.normalBias = .02;
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 }); scene.add(key);
  const lightW = new THREE.PointLight(0xffffff, 5, 12, 1.8); lightW.position.set(0, 3.4, 4.6); scene.add(lightW);
  const lightB = new THREE.PointLight(0xffffff, 5, 12, 1.8); lightB.position.set(0, 3.4, -4.6); scene.add(lightB);

  /* ----- the board: one box; its top is a canvas texture with squares, ground glyphs and coordinates ----- */
  const texCanvas = document.createElement('canvas'); texCanvas.width = texCanvas.height = 1536;
  const boardTex = new THREE.CanvasTexture(texCanvas); boardTex.colorSpace = THREE.SRGBColorSpace; boardTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const sideMat = new THREE.MeshStandardMaterial({ roughness: .8 }), topMat = new THREE.MeshStandardMaterial({ map: boardTex, roughness: .88 });
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(SIZE, .5, SIZE).translate(0, -.25, 0), [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
  plinth.receiveShadow = true; scene.add(plinth);
  let texKey = '', texFlip = S.flipped;
  function drawBoard() {
    const W = texCanvas.width, u = W / SIZE, x = texCanvas.getContext('2d')!, cfg = S.cfg;
    const k = [texFlip, css('lt', ''), css('dk', ''), css('gl', ''), css('f1', ''), css('f2', ''), cfg.coords, cfg.gx, cfg.gxAmt, JSON.stringify(S.GX).length, S.theme].join('|');
    if (k === texKey) return; texKey = k;
    x.save();
    // drawn as the viewer sees it; turned round when the camera is on black's side
    if (texFlip) { x.translate(W / 2, W / 2); x.rotate(Math.PI); x.translate(-W / 2, -W / 2); }
    const fr = x.createLinearGradient(0, 0, W, W); fr.addColorStop(0, css('f1', '#1b2214')); fr.addColorStop(1, css('f2', '#0b0e09'));
    x.fillStyle = fr; x.fillRect(0, 0, W, W);
    const name = (c: number, j: number) => (texFlip ? FILES[7 - c]! + (8 - j) : FILES[c]! + (j + 1)) as Square;
    for (let c = 0; c < 8; c++) for (let j = 0; j < 8; j++) {
      const px = (c + BORDER) * u, py = (7 - j + BORDER) * u, dark = (c + j) % 2 === 0;
      x.fillStyle = css(dark ? 'dk' : 'lt', dark ? '#222b1b' : '#2f3a25'); x.fillRect(px, py, u + .5, u + .5);
      const gx = S.GX[name(c, j)];
      if (cfg.gx && gx) {
        x.fillStyle = css('gl', '#7f9c55'); x.globalAlpha = cfg.gxAmt / 100 * (dark ? .67 : 1);
        x.font = '400 ' + Math.round(u / 5.2) + 'px "IBM Plex Mono", monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
        gx.split('\n').forEach((line, i) => x.fillText(line, px + u / 2, py + u * (.27 + i * .23)));
        x.globalAlpha = 1;
      }
    }
    if (cfg.coords) {
      x.fillStyle = css('gl', '#7f9c55'); x.globalAlpha = .75; x.font = '600 ' + Math.round(u * .32) + 'px "IBM Plex Mono", monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
      for (let c = 0; c < 8; c++) x.fillText(name(c, 0)[0]!, (c + BORDER + .5) * u, W - BORDER * u / 2);
      for (let j = 0; j < 8; j++) x.fillText(name(0, j).slice(1), BORDER * u / 2, (7 - j + BORDER + .5) * u);
      x.globalAlpha = 1;
    }
    x.restore();
    boardTex.needsUpdate = true;
  }

  /* ----- markers on squares: last move, selection, hint, check, legal targets ----- */
  const spot = spotTexture();
  const markers = new THREE.Group(); scene.add(markers);
  const flatMat = (o: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, ...o });
  const squareGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), dotGeo = new THREE.CircleGeometry(.11, 24).rotateX(-Math.PI / 2), ringGeo = new THREE.RingGeometry(.36, .45, 40).rotateX(-Math.PI / 2);
  const mats = { last: flatMat({}), sel: flatMat({}), chk: flatMat({ map: spot, color: 0xff3020, opacity: .95, blending: THREE.AdditiveBlending }), dot: flatMat({ opacity: .95 }), ring: flatMat({ opacity: .8 }) };
  function mark(geo: THREE.BufferGeometry, mat: THREE.Material, s: string, y: number, scale = 1) {
    const m = new THREE.Mesh(geo, mat); m.position.copy(sqPos(s, y)); m.scale.setScalar(scale); m.renderOrder = 2; markers.add(m);
  }

  /* ----- pieces ----- */
  const matW = new THREE.MeshStandardMaterial({ roughness: .42, metalness: .08 }), matB = new THREE.MeshStandardMaterial({ roughness: .42, metalness: .08 });
  const glowMat = { w: flatMat({ map: spot, blending: THREE.AdditiveBlending }), b: flatMat({ map: spot, blending: THREE.AdditiveBlending }) };
  const pieces = new Map<Square, PieceObj>();
  const pieceGroup = new THREE.Group(); scene.add(pieceGroup);
  let setKey = '';
  const facing = (c: Color, t: PieceSymbol) => t === 'n' ? (c === 'w' ? -Math.PI / 4 : Math.PI * .75) : (c === 'w' ? 0 : Math.PI);
  function makePiece(c: Color, t: PieceSymbol, sq: Square): PieceObj {
    const mesh = new THREE.Mesh(pieceGeometry(S.cfg.pieces3d, t), c === 'w' ? matW : matB);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.rotation.y = facing(c, t); mesh.userData.sq = sq;
    const glow = new THREE.Mesh(squareGeo, glowMat[c]); glow.renderOrder = 1;
    pieceGroup.add(mesh, glow);
    return { c, t, mesh, glow, busy: false, dragging: false };
  }
  function dropPiece(o: PieceObj) { pieceGroup.remove(o.mesh, o.glow); }
  /** put a piece at rest on its square (selected pieces float a little) */
  function home(o: PieceObj, sq: Square) {
    o.mesh.userData.sq = sq;
    const p = sqPos(sq, S.sel === sq ? .1 : 0); o.mesh.position.copy(p); o.glow.position.set(p.x, .004, p.z);
  }
  function styleGlow(o: PieceObj, sq: Square) {
    const sel = S.sel === sq, k = S.cfg.glowSize / 100 * (sel ? 1.38 : 1);
    o.glow.scale.set(k, 1, k); o.glow.visible = S.cfg.glow;
  }

  /* ----- camera: fixed three-quarter view behind your side; it swings round when the board flips ----- */
  let az = S.flipped ? Math.PI : 0, dist = 20, tiltX = 0, tiltY = 0, flipped = S.flipped;
  function placeCamera() {
    const tk = S.cfg.tilt ? S.cfg.tiltAmt / 100 : 0, a = az + tiltX * .07 * tk, e = ELEV - tiltY * .05 * tk;
    camera.position.set(dist * Math.cos(e) * Math.sin(a), dist * Math.sin(e), dist * Math.cos(e) * Math.cos(a));
    camera.lookAt(0, .2, 0);
  }
  /* the closest distance that keeps the whole board (and the far pieces' tops) in view */
  function fit() {
    const h = SIZE / 2, pts = [[-h, 0, -h], [h, 0, -h], [-h, 0, h], [h, 0, h], [-4, 1.2, -3.5], [4, 1.2, -3.5], [-4, 1.2, 3.5], [4, 1.2, 3.5]].map(p => new THREE.Vector3(...p as [number, number, number]));
    let lo = 4, hi = 80;
    const saved = az; az = 0;
    for (let i = 0; i < 24; i++) {
      dist = (lo + hi) / 2; placeCamera(); camera.updateMatrixWorld();
      const ok = pts.every(p => { const q = p.clone().project(camera); return Math.abs(q.x) < .97 && Math.abs(q.y) < .95; });
      if (ok) hi = dist; else lo = dist;
    }
    dist = hi; az = saved; placeCamera();
  }

  /* ----- the frame loop: renders only while something moves ----- */
  const tweens: Tween[] = [];
  let raf = 0;
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  const tween = (dur: number, tick: Tween['tick'], end?: Tween['end'], delay = 0) => { tweens.push({ t0: performance.now(), dur: Math.max(1, dur), delay, tick, end }); kick(); };
  function frame(now: number) {
    raf = 0;
    for (const tw of [...tweens]) {
      const k = (now - tw.t0 - tw.delay) / tw.dur;
      if (k < 0) continue;
      tw.tick(Math.min(1, k));
      if (k >= 1) { tweens.splice(tweens.indexOf(tw), 1); tw.end?.(); }
    }
    placeCamera();
    composer.render();
    if (tweens.length) kick();
  }

  /* ----- bring the scene in line with the store ----- */
  let styleKey = '';
  function restyle() {
    const cfg = S.cfg, k = [css('pw', ''), css('pb', ''), css('lw', ''), css('lb', ''), css('acc', ''), css('f2', ''), cfg.glowAmt, cfg.halo, cfg.pieces3d].join('|');
    if (k === styleKey) return; styleKey = k;
    const col = (v: string, d: string) => new THREE.Color(css(v, d));
    matW.color = col('pw', '#f4e7c6'); matB.color = col('pb', '#ee6a3c');
    matW.emissive = col('lw', '#ffb24a'); matB.emissive = col('lb', '#ff5424');
    matW.emissiveIntensity = matB.emissiveIntensity = cfg.halo ? .07 : 0;
    const voxel = cfg.pieces3d === 'voxel'; matW.flatShading = matB.flatShading = voxel; matW.roughness = matB.roughness = voxel ? .75 : .42; matW.needsUpdate = matB.needsUpdate = true;
    glowMat.w.color = col('lw', '#ffb24a'); glowMat.b.color = col('lb', '#ff5424'); glowMat.w.opacity = glowMat.b.opacity = cfg.glowAmt / 100 * .28;
    lightW.color = col('lw', '#ffb24a'); lightB.color = col('lb', '#ff5424');
    sideMat.color = col('f2', '#0b0e09');
    mats.last.color = col('acc', '#e3a447'); mats.last.opacity = .3;
    mats.sel.color = col('lw', '#ffb24a'); mats.sel.opacity = .26;
    mats.dot.color = col('lw', '#ffb24a'); mats.ring.color = col('lw', '#ffb24a');
    bloom.enabled = cfg.halo; bloom.strength = .15 + .25 * cfg.glowAmt / 100;
  }
  function sync() {
    restyle();
    if (S.cfg.pieces3d !== setKey) { setKey = S.cfg.pieces3d; for (const o of pieces.values()) dropPiece(o); pieces.clear(); }
    if (S.flipped !== flipped) swing(S.flipped);
    drawBoard();
    const { g, last, targets, kingSq } = boardView(), cfg = S.cfg;
    // pieces: keep the ones still on their square, replace the rest
    const want = new Map<Square, { c: Color; t: PieceSymbol }>();
    for (const row of g.board()) for (const p of row) if (p) want.set(p.square, { c: p.color, t: p.type });
    for (const [sq, o] of pieces) { const w = want.get(sq); if (!o.dragging && (!w || w.c !== o.c || w.t !== o.t)) { dropPiece(o); pieces.delete(sq); } }
    for (const [sq, w] of want) if (!pieces.has(sq)) pieces.set(sq, makePiece(w.c, w.t, sq));
    pieceGroup.scale.setScalar(1);
    for (const [sq, o] of pieces) {
      o.mesh.scale.setScalar(cfg.psize / 100);
      styleGlow(o, sq);
      if (!o.busy && !o.dragging) home(o, sq);
    }
    // markers
    markers.clear();
    if (cfg.lastmv && last) for (const s of [last.from, last.to]) mark(squareGeo, mats.last, s, .002);
    if (S.hintMove) for (const s of [S.hintMove.slice(0, 2), S.hintMove.slice(2, 4)]) mark(squareGeo, mats.last, s, .002);
    if (S.sel) mark(squareGeo, mats.sel, S.sel, .003);
    if (kingSq) mark(squareGeo, mats.chk, kingSq, .005, 1.6);
    if (cfg.targets) for (const m of targets) { if (g.get(m.to) || m.isEnPassant()) mark(ringGeo, mats.ring, m.to, .006); else mark(dotGeo, mats.dot, m.to, .006); }
    kick();
  }

  function swing(want: boolean) {
    flipped = want;
    const from = az, to = want ? Math.PI : 0;
    if (!mo('turnfx')) { az = to; texFlip = want; return; }
    const span = to - from || Math.PI;
    tween(750, k => { const e = easeInOut(k); az = from + span * e; if (k > .5 && texFlip !== want) { texFlip = want; drawBoard(); } }, () => { az = to % (Math.PI * 2); });
  }

  /* ----- motion (phase 1: glides; knights hop) ----- */
  let drop: { p: THREE.Vector3; t: number } | null = null;
  function glide(sq: Square, from: THREE.Vector3, dur: number, arc: number) {
    const o = pieces.get(sq); if (!o) return;
    o.busy = true; const to = sqPos(sq);
    tween(dur, k => {
      const e = easeOut(k), p = from.clone().lerp(to, e);
      p.y = from.y * (1 - e) + arc * 4 * e * (1 - e);
      o.mesh.position.copy(p); o.glow.position.set(p.x, .004, p.z);
    }, () => { o.busy = false; home(o, sq); });
  }
  function fallAway(c: Color, t: PieceSymbol, sq: string, dur: number) {
    const mat = (c === 'w' ? matW : matB).clone(); mat.transparent = true;
    const m = new THREE.Mesh(pieceGeometry(S.cfg.pieces3d, t), mat); m.rotation.y = facing(c, t); m.scale.setScalar(S.cfg.psize / 100);
    const p = sqPos(sq); m.position.copy(p); pieceGroup.add(m);
    tween(dur, k => { m.position.y = -.35 * k * k; m.rotation.z = .5 * k; m.scale.setScalar(S.cfg.psize / 100 * (1 - .35 * k)); mat.opacity = 1 - k; },
      () => { pieceGroup.remove(m); mat.dispose(); });
  }
  function animate(m: Move) {
    const dist2 = Math.hypot(FILES.indexOf(m.from[0]!) - FILES.indexOf(m.to[0]!), Number(m.from[1]) - Number(m.to[1]));
    const dur = Math.round((220 + dist2 * 40) * 100 / S.cfg.speed);
    const start = drop && performance.now() - drop.t < 500 ? drop.p : sqPos(m.from); drop = null;
    if (m.captured && S.cfg.capfx) fallAway(m.color === 'w' ? 'b' : 'w', m.captured, m.isEnPassant() ? m.to[0]! + m.from[1]! : m.to, dur + 200);
    glide(m.to as Square, start, dur, m.piece === 'n' ? .9 : .12);
    const r = m.from[1]!;
    if (m.isKingsideCastle()) glide(('f' + r) as Square, sqPos('h' + r), dur + 80, .5);
    if (m.isQueensideCastle()) glide(('d' + r) as Square, sqPos('a' + r), dur + 80, .5);
  }
  function intro() {
    const list = [...pieces.entries()].sort(([a], [b]) => (S.flipped ? -1 : 1) * (Number(b[1]) - Number(a[1])) || a.charCodeAt(0) - b.charCodeAt(0));
    list.forEach(([sq, o], i) => {
      o.busy = true; const to = sqPos(sq);
      o.mesh.position.set(to.x, 4, to.z); o.glow.visible = false;
      tween(520, k => { o.mesh.position.y = 4 * (1 - bounce(k)); }, () => { o.busy = false; styleGlow(o, sq); home(o, sq); }, i * 22);
    });
  }

  /* ----- input: click to select and move, or drag; same rules as the 2D board ----- */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function aim(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  function groundAt(e: PointerEvent) { aim(e); return ray.ray.intersectPlane(ground, new THREE.Vector3()); }
  /** the square under the pointer: a piece's own square if one is hit, else the square on the board */
  function pick(e: PointerEvent): Square | null {
    aim(e);
    const hit = ray.intersectObjects([...pieces.values()].filter(o => !o.dragging).map(o => o.mesh), false)[0];
    if (hit) return hit.object.userData.sq as Square;
    const p = ray.ray.intersectPlane(ground, new THREE.Vector3());
    return p ? sqAt(p.x, p.z) : null;
  }
  let dragging: { from: Square; moved: boolean; x: number; y: number } | null = null;
  function onDown(e: PointerEvent) {
    e.preventDefault();
    if (S.viewPly !== null) { goto(S.game.history().length); return; }
    const sq = pick(e); if (!sq || !canMove()) return;
    const p = S.game.get(sq);
    if (S.sel && S.sel !== sq && tryMove(S.sel, sq, true)) return;
    if (p && p.color === side()) { S.sel = sq; render(); dragging = { from: sq, moved: false, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); }
    else { S.sel = null; render(); }
  }
  function onMove(e: PointerEvent) {
    if (!dragging) { const sq = pick(e), p = sq && S.game.get(sq); canvas.style.cursor = p && canMove() && p.color === side() ? 'grab' : ''; return; }
    if (!dragging.moved && Math.hypot(e.clientX - dragging.x, e.clientY - dragging.y) < 5) return;
    const o = pieces.get(dragging.from); if (!o) return;
    if (!dragging.moved) { dragging.moved = true; o.dragging = true; setDragging(true); canvas.style.cursor = 'grabbing'; }
    const p = groundAt(e); if (!p) return;
    o.mesh.position.set(p.x, .45, p.z); o.glow.position.set(p.x, .004, p.z); kick();
  }
  function endDrag() { const d = dragging; dragging = null; setDragging(false); canvas.style.cursor = ''; return d; }
  function onUp(e: PointerEvent) {
    const d = endDrag(); if (!d?.moved) return;
    const o = pieces.get(d.from), p = groundAt(e), to = p && sqAt(p.x, p.z);
    if (o) o.dragging = false;
    if (o && to && to !== d.from) { drop = { p: o.mesh.position.clone(), t: performance.now() }; if (tryMove(d.from, to, true)) return; }
    drop = null;
    // not a legal drop: float back
    if (o) { const from = o.mesh.position.clone(); glide(d.from, from, 200, 0); }
  }
  function onCancel() { const d = endDrag(); if (d) { const o = pieces.get(d.from); if (o) o.dragging = false; sync(); } }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);

  function resize() {
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); composer.setSize(w, h); bloom.resolution.set(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix(); fit(); kick();
  }
  resize();

  return {
    sync, resize, animate, intro,
    tilt(x, y) { tiltX = x; tiltY = y; kick(); },
    dispose() {
      cancelAnimationFrame(raf); tweens.length = 0;
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointercancel', onCancel);
      composer.dispose(); renderer.dispose(); boardTex.dispose(); spot.dispose(); canvas.remove();
    },
  };
}
