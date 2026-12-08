/* 3D piece sets, built in code (no model files). Units: one square is 1 × 1; pieces stand on y = 0.
   turned: lathe-turned bodies with simple caps, crowns and a carved knight head.
   voxel:  the Pixel set's 12×12 silhouettes, spun into round stacks of cubes (the knight is extruded as a cut-out). */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PieceSymbol } from 'chess.js';
import { PIX } from '../packs';
import type { Pieces3d } from '../settings';

type G = THREE.BufferGeometry;
/** Merge parts into one geometry (non-indexed, position + normal only, so any parts mix). */
function merge(parts: G[]): G {
  const clean = parts.map(p => {
    const g = p.index ? p.toNonIndexed() : p.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    return g;
  });
  const out = mergeGeometries(clean)!;
  clean.forEach(g => g.dispose()); parts.forEach(g => g.dispose());
  return out;
}
const lathe = (pts: [number, number][], seg = 40) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
const at = (g: G, x: number, y: number, z: number) => g.translate(x, y, z);

/* a shared turned foot: base, collar, and the start of the stem */
const foot = (r: number): [number, number][] => [[0, 0], [r, 0], [r, .05], [r - .04, .08], [r - .05, .11], [r - .12, .15]];

function turned(t: PieceSymbol): G {
  switch (t) {
    case 'p': return merge([
      lathe([...foot(.3), [.11, .2], [.085, .33], [.15, .36], [.15, .39], [.08, .41], [0, .41]]),
      at(new THREE.SphereGeometry(.13, 28, 18), 0, .52, 0)]);
    case 'r': {
      const body = lathe([...foot(.34), [.21, .22], [.19, .5], [.25, .55], [.26, .68], [0, .68]]);
      const merlons = [0, 1, 2, 3].map(i => { const a = i * Math.PI / 2 + Math.PI / 4; return at(new THREE.BoxGeometry(.12, .1, .12), Math.cos(a) * .18, .73, Math.sin(a) * .18); });
      return merge([body, ...merlons]);
    }
    case 'b': return merge([
      lathe([...foot(.32), [.12, .25], [.09, .52], [.17, .56], [.17, .59], [.09, .61], [0, .61]]),
      new THREE.SphereGeometry(.15, 28, 18).scale(1, 1.4, 1).translate(0, .78, 0),
      at(new THREE.SphereGeometry(.05, 14, 10), 0, 1.0, 0)]);
    case 'q': {
      const body = lathe([...foot(.36), [.13, .3], [.11, .62], [.2, .67], [.2, .7], [.13, .72], [.22, .9], [0, .9]]);
      const points = Array.from({ length: 9 }, (_, i) => { const a = i / 9 * Math.PI * 2; return at(new THREE.SphereGeometry(.045, 12, 8), Math.cos(a) * .2, .93, Math.sin(a) * .2); });
      return merge([body, at(new THREE.TorusGeometry(.2, .028, 10, 40).rotateX(Math.PI / 2), 0, .9, 0), ...points, at(new THREE.SphereGeometry(.07, 16, 12), 0, .97, 0)]);
    }
    case 'k': return merge([
      lathe([...foot(.36), [.13, .32], [.11, .66], [.2, .71], [.2, .74], [.14, .76], [.22, .92], [0, .92]]),
      at(new THREE.BoxGeometry(.07, .26, .07), 0, 1.06, 0), at(new THREE.BoxGeometry(.21, .07, .07), 0, 1.09, 0)]);
    case 'n': {
      // a carved horse head facing −x, extruded and centred
      const s = new THREE.Shape();
      const head: [number, number][] = [[.19, .2], [.2, .42], [.15, .6], [.09, .72], [.03, .82], [-.01, .88], [-.04, .8], [-.12, .74], [-.25, .62], [-.31, .53], [-.27, .47], [-.14, .5], [-.05, .45], [-.12, .34], [-.17, .2]];
      s.moveTo(...head[0]!); head.slice(1).forEach(p => s.lineTo(...p)); s.closePath();
      const h = new THREE.ExtrudeGeometry(s, { depth: .18, bevelEnabled: true, bevelThickness: .03, bevelSize: .025, bevelSegments: 2 }).translate(0, 0, -.09);
      return merge([lathe([...foot(.33), [.2, .22], [0, .22]]), h]);
    }
  }
}

/* voxels: each '#' of the 12×12 bitmap; rows become rings whose radius is that row's half-width */
const V = 1 / 12;
function voxel(t: PieceSymbol): G {
  const rows = PIX[t].slice().reverse(), cubes: G[] = [], box = () => new THREE.BoxGeometry(V, V, V);
  rows.forEach((row, y) => {
    const cy = (y + .5) * V - V;   // the bitmaps have an empty bottom row
    if (t === 'n') {
      for (let x = 0; x < 12; x++) if (row[x] === '#') for (let z = -1; z <= 1; z++) cubes.push(at(box(), (x - 5.5) * V, cy, z * V));
      return;
    }
    const filled = [...row].map((c, i) => c === '#' ? i : -1).filter(i => i >= 0);
    if (!filled.length) return;
    const r = (Math.max(...filled) - Math.min(...filled) + 1) / 2 * .68;   // slimmer than the flat silhouette, so pieces keep to their squares
    for (let x = -6; x < 6; x++) for (let z = -6; z < 6; z++) if (Math.hypot(x + .5, z + .5) <= r) cubes.push(at(box(), (x + .5) * V, cy, (z + .5) * V));
  });
  return merge(cubes).scale(1.05, 1.05, 1.05);
}

const cache = new Map<string, G>();
/** The geometry for one piece type in a set (built once, shared by every piece). */
export function pieceGeometry(set: Pieces3d, t: PieceSymbol): G {
  const k = set + t;
  let g = cache.get(k);
  if (!g) { g = set === 'voxel' ? voxel(t) : turned(t); g.computeBoundingBox(); cache.set(k, g); }
  return g;
}
