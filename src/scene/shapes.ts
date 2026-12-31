/** Builds the scene's shapes: cut tiles, the phone body and its parts, all as solids with rounded rims. */
import { normalize } from './math.ts';

/** A corner of a flat outline. */
export type Point = readonly [x: number, y: number];
/** A point on a rounded outline, with the direction it faces. */
type EdgePoint = readonly [x: number, y: number, nx: number, ny: number];

/** Nine numbers per vertex: position, normal, then u, v and how close the vertex is to the rim (0 to 1). */
export interface Geometry {
  vertices: number[];
  indices: number[];
}

export const rectangle = (w: number, h: number): Point[] => [
  [-w / 2, -h / 2],
  [w / 2, -h / 2],
  [w / 2, h / 2],
  [-w / 2, h / 2],
];

/** The brand's tile: a rectangle with every corner cut at 45 degrees. */
export const cutTile = (w: number, h: number, cut: number): Point[] => [
  [-w / 2 + cut, -h / 2],
  [w / 2 - cut, -h / 2],
  [w / 2, -h / 2 + cut],
  [w / 2, h / 2 - cut],
  [w / 2 - cut, h / 2],
  [-w / 2 + cut, h / 2],
  [-w / 2, h / 2 - cut],
  [-w / 2, -h / 2 + cut],
];

export const circle = (r: number, sides = 20): Point[] =>
  Array.from({ length: sides }, (_, i) => [Math.cos((i / sides) * 2 * Math.PI) * r, Math.sin((i / sides) * 2 * Math.PI) * r]);

/** Round every corner of a counter-clockwise polygon. */
export function roundCorners(points: Point[], radius: number, segments = 5): EdgePoint[] {
  const out: EdgePoint[] = [];
  const n = points.length;
  points.forEach((corner, i) => {
    const toward = (p: Point): [number, number, number] => {
      const dx = p[0] - corner[0];
      const dy = p[1] - corner[1];
      const length = Math.hypot(dx, dy);
      return [dx / length, dy / length, length];
    };
    const [ax, ay, la] = toward(points[(i + n - 1) % n]!);
    const [bx, by, lb] = toward(points[(i + 1) % n]!);
    const half = Math.acos(Math.max(-1, Math.min(1, ax * bx + ay * by))) / 2;
    const inset = Math.min(radius / Math.tan(half), la * 0.49, lb * 0.49);
    const r = inset * Math.tan(half);
    const middle = Math.hypot(ax + bx, ay + by);
    const cx = corner[0] + (((ax + bx) / middle) * r) / Math.sin(half);
    const cy = corner[1] + (((ay + by) / middle) * r) / Math.sin(half);
    const from = Math.atan2(corner[1] + ay * inset - cy, corner[0] + ax * inset - cx);
    let to = Math.atan2(corner[1] + by * inset - cy, corner[0] + bx * inset - cx);
    while (to - from > Math.PI) to -= 2 * Math.PI;
    while (to - from < -Math.PI) to += 2 * Math.PI;
    for (let k = 0; k <= segments; k++) {
      const t = from + ((to - from) * k) / segments;
      out.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r, Math.cos(t), Math.sin(t)]);
    }
  });
  return out;
}

/** Add points along straight sides, so reflections bend smoothly across a pillowed face. */
function subdivide(edge: EdgePoint[], spacing = 0.07): EdgePoint[] {
  return edge.flatMap((p, i) => {
    const q = edge[(i + 1) % edge.length]!;
    const steps = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / spacing));
    return Array.from({ length: steps }, (_, j): EdgePoint => {
      const at = (k: 0 | 1 | 2 | 3) => p[k] + ((q[k] - p[k]) * j) / steps;
      return [at(0), at(1), at(2), at(3)];
    });
  });
}

/**
 * Give an outline thickness and a rounded rim.
 * @param pillow how far the front face swells in the middle, like poured glaze
 * @param rings how many rings of vertices shape that swelling
 * @param rimSteps how finely each half of the rim curves
 */
export function solid(outline: EdgePoint[], depth: number, bevel: number, pillow = 0, rings = 1, rimSteps = 5): Geometry {
  const edge = rings > 1 ? subdivide(outline) : outline;
  const n = edge.length;
  const vertices: number[] = [];
  const indices: number[] = [];
  const add = (x: number, y: number, z: number, nx: number, ny: number, nz: number, rim: number) => {
    vertices.push(x, y, z, nx, ny, nz, x, y, rim);
    return vertices.length / 9 - 1;
  };
  const join = (a: number[], b: number[]) => {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      indices.push(a[i]!, a[j]!, b[j]!, a[i]!, b[j]!, b[i]!);
    }
  };

  // The rim, from the back face around to the front face.
  let previous: number[] | null = null;
  for (let k = -rimSteps; k <= rimSteps + 1; k++) {
    const front = k > 0;
    const turn = ((front ? k - 1 : -k) / rimSteps) * (Math.PI / 2);
    const inset = bevel * (1 - Math.cos(turn));
    const z = (depth / 2 - bevel + bevel * Math.sin(turn)) * (front ? 1 : -1);
    const nz = Math.sin(turn) * (front ? 1 : -1);
    const loop = edge.map(([x, y, nx, ny]) =>
      add(x - nx * inset, y - ny * inset, z, nx * Math.cos(turn), ny * Math.cos(turn), nz, 1 - Math.abs(nz) * 0.75),
    );
    if (previous) join(previous, loop);
    previous = loop;
  }

  // Both faces, as rings closing in on the middle.
  for (const side of [1, -1]) {
    const swell = side > 0 ? pillow : 0;
    const count = side > 0 ? rings : 1;
    let outer: number[] | null = null;
    for (let k = 0; k <= count; k++) {
      const t = 1 - k / count;
      const slope = swell * 4 * t ** 3;
      const ring = edge.map(([px, py, nx, ny]) => {
        const l = Math.hypot(px, py);
        const [a, b, c] = normalize([(px / l / l) * slope, (py / l / l) * slope, 1]);
        return add(
          (px - nx * bevel) * t,
          (py - ny * bevel) * t,
          (depth / 2 + swell * (1 - t ** 4)) * side,
          a,
          b,
          c * side,
          t > 0.98 ? 0.25 : 0,
        );
      });
      if (outer) join(outer, ring);
      outer = ring;
    }
  }
  return { vertices, indices };
}

/** A flat face with 0 to 1 texture coordinates: the phone's screen. */
export function screenFace(edge: EdgePoint[], w: number, h: number): Geometry {
  const vertices = [0, 0, 0, 0, 0, 1, 0.5, 0.5, 0];
  const indices: number[] = [];
  edge.forEach(([x, y], i) => {
    vertices.push(x, y, 0, 0, 0, 1, x / w + 0.5, 0.5 - y / h, 0);
    indices.push(0, i + 1, ((i + 1) % edge.length) + 1);
  });
  return { vertices, indices };
}
