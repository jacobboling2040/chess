/* Colours a piece set's own art with the mood: every colour in the SVG becomes a mix of dark ink and the side's piece colour.
   Only colours change, so the tinted piece is exactly as sharp as the original. */
import type { Color } from 'chess.js';

/** How a set's black pieces are drawn: line art (black body, light details), shaded, dim (all deep greys) or RhosGFX's palette. */
export type Art = 'line' | 'shaded' | 'dim' | 'rhos';

const INK = [0x17, 0x0f, 0x08];
// RhosGFX's shades sit too close in brightness to map by formula, so each gets its own step (share of the mood colour)
const RHOS: Record<string, number> = { '1a1a1a': 0, fff2d4: 1, ffdfb5: .9, f4c38e: .62, eba969: .4, d1774b: 1, bb5938: .64, '9c3d29': .36 };
const rgb = (h: string) => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));

function recolor(svg: string, c: Color, art: Art, mood: string): string {
  const to = rgb(mood.slice(1));
  const mix = (h: string) => {
    const six = (h.length === 3 ? [...h].map(x => x + x).join('') : h).toLowerCase();
    const [r, g, b] = rgb(six) as [number, number, number], l = (.2126 * r + .7152 * g + .0722 * b) / 255;
    const t = (art === 'rhos' ? RHOS[six] : undefined)
      ?? (c === 'w' ? l : art === 'line' ? 1 - l : Math.min(1, l * (art === 'dim' ? 5 : 2.5)));
    return '#' + INK.map((a, i) => Math.round(a + (to[i]! - a) * t).toString(16).padStart(2, '0')).join('');
  };
  // Cburnett's black pieces use one black for body and outline, so both would take the mood colour. White here comes out as ink.
  // Its black queen's dots have no stroke at all, so they get the white queen's radius and an outline
  if (c === 'b' && art === 'line') svg = svg.replaceAll('stroke="#000"', 'stroke="#fff"')
    .replace('<g stroke="none">', '<g>').replaceAll('r="2.75"', 'r="2"');
  return svg.replace(/([:="])(white|black)\b/g, (_, p: string, n: string) => p + (n === 'white' ? '#fff' : '#000'))
    // url(#…) and href="#…" name gradients, not colours. No lookbehind: before iOS 16.4 it stops the whole app from loading
    .replace(/(url\(|href=")?#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/g, (m, ref: string | undefined, h: string) => ref ? m : mix(h))
    .replace('<svg', '<svg fill="' + mix('000') + '"');   // shapes with no fill default to black
}

const files = new Map<string, Promise<string>>();
function load(url: string) {
  let f = files.get(url);
  if (!f) {
    f = fetch(url).then(r => { if (!r.ok) throw new Error(url + ': ' + r.status); return r.text(); });
    f.catch(() => files.delete(url));
    files.set(url, f);
  }
  return f;
}
/** The piece at url, coloured for side c, as a data URL. mood is a #rrggbb colour. */
export const tinted = (url: string, c: Color, art: Art, mood: string) =>
  load(url).then(svg => 'data:image/svg+xml,' + encodeURIComponent(recolor(svg, c, art, mood)));
