import { clamp } from './math.ts';

/** The tile grid's spacing and the gap between tiles, in scene units. */
export const PITCH = 0.62;
export const GAP = 0.07;

export interface Tile {
  /** Size in grid cells. */
  cols: number;
  rows: number;
  x: number;
  y: number;
  /** Which of the chapter's five glazes it wears: 0 and 1 are for large tiles. */
  glaze: number;
  /** Shifts the glaze pattern and the cracks. */
  seed: number;
  craze: number;
  /** When it turns during a change, 0 (first) to 1 (last). */
  turn: number;
  /** The one tile that breaks when a step shows a failure. */
  breaks: boolean;
}

export interface Layout {
  tiles: Tile[];
  /** Where the phone stands, and how large it is. */
  phone: { x: number; y: number; size: number };
  narrow: boolean;
}

/** The same numbers every time, so the wall never changes between visits. */
function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) | 0;
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  };
}

/** Below this shape the words sit under the wall instead of beside it. Matches the CSS in Story.astro. */
export const NARROW_ASPECT = 0.95;

/**
 * Lay the wall for a view that is `halfW` by `halfH` scene units from its middle to its edges.
 * It starts beside the words on a wide screen and above them on a narrow one.
 */
export function layWall(halfW: number, halfH: number): Layout {
  const aspect = halfW / halfH;
  const narrow = aspect < NARROW_ASPECT;
  const phone = narrow
    ? { x: 0, y: halfH * 0.29, size: 0.82 * Math.min(1, aspect / 0.46) }
    : { x: halfW * 0.46, y: 0, size: Math.min(1.42, halfW * 0.42) };
  const left = narrow ? -halfW - 0.5 : Math.max(-0.1, halfW * 0.02);
  const right = halfW + (narrow ? 0.5 : 0.7);
  const bottom = narrow ? -halfH * 0.06 : -halfH - 0.7;
  const top = halfH + (narrow ? 0.6 : 0.7);

  const cols = Math.ceil((right - left) / PITCH);
  const rows = Math.ceil((top - bottom) / PITCH);
  const taken = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const random = seededRandom(11);
  const cells = (i: number, j: number, w: number, h: number) =>
    Array.from({ length: w * h }, (_, k): [number, number] => [j + Math.floor(k / w), i + (k % w)]);
  const fits = (i: number, j: number, w: number, h: number) =>
    i + w <= cols && j + h <= rows && cells(i, j, w, h).every(([r, c]) => !taken[r]![c]);

  const tiles: Tile[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      if (taken[j]![i]) continue;
      const pick = random();
      const [w, h] = pick < 0.2 && fits(i, j, 2, 3) ? [2, 3] : pick < 0.55 && fits(i, j, 2, 2) ? [2, 2] : [1, 1];
      for (const [r, c] of cells(i, j, w, h)) taken[r]![c] = true;
      const large = w > 1;
      // The edge nearest the words thins out, so the wall looks unfinished rather than cut off.
      const edge = narrow ? j : i;
      if (!large && edge < 2 && random() < (edge ? 0.3 : 0.62)) continue;
      const x = left + (i + w / 2) * PITCH;
      tiles.push({
        cols: w,
        rows: h,
        x,
        y: bottom + (j + h / 2) * PITCH,
        glaze: large ? Math.floor(random() * 2.2) : 2 + Math.floor(random() * 3),
        seed: random() * 9,
        turn: random() * 0.32 + clamp((x - left) / (right - left)) * 0.18,
        craze: random() < 0.35 ? 0.16 : 0,
        breaks: false,
      });
    }

  // The tile that breaks: a large one in clear view, beside the phone.
  const target: [number, number] = narrow ? [-halfW * 0.62, phone.y] : [phone.x - 0.98 * phone.size, -0.1];
  const distance = (t: Tile) => Math.hypot(t.x - target[0], t.y - target[1]);
  const large = tiles.filter((t) => t.cols > 1).sort((a, b) => distance(a) - distance(b));
  if (large[0]) large[0].breaks = true;
  return { tiles, phone, narrow };
}
