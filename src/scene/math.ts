/** The little vector and matrix math the scene needs. Matrices are column-major, as WebGL expects. */
export type Vec3 = readonly [number, number, number];
export type Mat4 = Float32Array;

export const clamp = (x: number, min = 0, max = 1): number => Math.min(max, Math.max(min, x));
/** Slow start, slow end. */
export const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / (Math.hypot(...a) || 1));

/** "#RRGGBB" to linear light, which is what the shader adds up. */
export function linear(hex: string): Vec3 {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + r]! * b[c * 4 + k]!;
      out[c * 4 + r] = sum;
    }
  return out;
}

export function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const t = 1 / Math.tan(fovY / 2);
  const d = near - far;
  return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (far + near) / d, -1, 0, 0, (2 * far * near) / d, 0]);
}

/** A square view without perspective, for the shadow map. */
export function orthographic(half: number, near: number, far: number): Mat4 {
  const d = far - near;
  return new Float32Array([1 / half, 0, 0, 0, 0, 1 / half, 0, 0, 0, 0, -2 / d, 0, 0, 0, -(far + near) / d, 1]);
}

export function lookAt(eye: Vec3, target: Vec3): Mat4 {
  const z = normalize(sub(eye, target));
  const x = normalize(cross([0, 1, 0], z));
  const y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}

/** Scale, then turn around z, x and y, then move. */
export function transform(move: Vec3, turn: Vec3 = [0, 0, 0], size: number | Vec3 = 1): Mat4 {
  const [sx, sy, sz] = turn.map(Math.sin) as [number, number, number];
  const [cx, cy, cz] = turn.map(Math.cos) as [number, number, number];
  const [a, b, c]: Vec3 = typeof size === 'number' ? [size, size, size] : size;
  return new Float32Array([
    ...[(cy * cz + sy * sx * sz) * a, cx * sz * a, (-sy * cz + cy * sx * sz) * a, 0],
    ...[(-cy * sz + sy * sx * cz) * b, cx * cz * b, (sy * sz + cy * sx * cz) * b, 0],
    ...[sy * cx * c, -sx * c, cy * cx * c, 0],
    ...[move[0], move[1], move[2], 1],
  ]);
}
