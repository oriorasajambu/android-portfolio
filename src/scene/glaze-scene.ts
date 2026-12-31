/**
 * The glazed wall: cut ceramic tiles with a phone in front. Scrolling turns the phone and gives the wall
 * the next chapter's glaze.
 *
 * Loaded only through a dynamic import, so it never counts against the first load. It draws only when
 * something moves, and stops while it is offscreen or the page is in the background.
 */
import { FAILED, glazeColor, glazeSet, type Glaze } from './glazes.ts';
import { clamp, cross, ease, linear, lookAt, mix, multiply, normalize, perspective, scale, transform, type Vec3 } from './math.ts';
import { buildPhone, PHONE_HEIGHT } from './phone.ts';
import { Renderer, type Item, type Lighting, type Mesh, type Panel } from './renderer.ts';
import { KIND } from './shaders.ts';
import { cutTile, rectangle, roundCorners, solid } from './shapes.ts';
import { GAP, layWall, PITCH, type Layout, type Tile } from './wall.ts';

/** A numbered callout on a screen; x and y are percentages of the screen. */
export interface Pin {
  x: number;
  y: number;
  text: string;
}
export interface Screen {
  image: string;
  pins: Pin[];
}
/** One stop in the story. */
export interface Chapter {
  /** Feature whose glazes the wall wears, or "hero" for the opening colors. */
  glaze: string;
  /** The phone keeps facing forward between two chapters on the same feature. */
  feature: string;
  /** This step shows a failure, so one tile turns red. */
  fails: boolean;
}

export interface GlazeSceneOptions {
  /** Receives the canvas and the area that turns the phone when dragged. */
  host: HTMLElement;
  /** Mouse movement over this element tilts the view slightly. */
  pointerArea: HTMLElement;
  screens: Record<string, Screen[]>;
  chapters: Chapter[];
  start: { feature: string; step: number };
  dark: boolean;
  /** Without a graphics card the scene starts at its fastest quality. */
  fast: boolean;
  reducedMotion: () => boolean;
  onFailure: (reason: 'context' | 'screen') => void;
}

export interface GlazeScene {
  show(feature: string, step: number): void;
  /** Position in the story, counted in chapters: 1.5 is halfway from the second to the third. */
  scrollTo(position: number): void;
  setTheme(dark: boolean): void;
  /** The wall alone as a picture, for the still that stands in for the scene (scripts/build-stills.mjs). */
  still(): string;
  /** For tests: how far the visitor has turned the phone, and how many frames were drawn. */
  inspect(): { turn: number; frames: number };
  dispose(): void;
}

const TAU = Math.PI * 2;
const FOV = (28 * Math.PI) / 180;
const EYE_Z = 8.4;
const WALL_Z = -0.95;
const PHONE_Z = 0.55;
const SCREEN_W = 540;
const SCREEN_H = 1140;
/** Screens kept on the graphics card. */
const MAX_TEXTURES = 8;
/** From sharp to fast: pixels per CSS pixel, and samples per shadow edge. */
const QUALITY = [
  { ratio: 1.75, taps: 20 },
  { ratio: 1.25, taps: 12 },
  { ratio: 0.9, taps: 8 },
  { ratio: 0.6, taps: 6 },
] as const;
/** Move down a quality step after eight frames slower than this (ms), or one slower than the second number. */
const SLOW_FRAME = 30;
const STUCK_FRAME = 250;

/** A window facing the wall. */
function panel(at: Vec3, halfWidth: number, halfHeight: number, light: Vec3): Panel {
  const facing = normalize([-at[0], -at[1], -at[2] - 0.9]);
  const u = normalize(cross([0, 1, 0], facing));
  return { at, u: scale(u, halfWidth), v: scale(cross(facing, u), halfHeight), light };
}

/** The light in the room, and the plaster behind the tiles. */
interface Room extends Omit<Lighting, 'sun' | 'panels'> {
  window: { halfWidth: number; halfHeight: number; light: Vec3 };
  sides: [Panel, Panel];
  wall: Vec3;
}
const LIGHT: Record<'day' | 'night', Room> = {
  day: {
    sky: [0.72, 0.71, 0.69],
    ground: [0.43, 0.41, 0.38],
    sunColor: [0.62, 0.595, 0.56],
    window: { halfWidth: 1.35, halfHeight: 1.75, light: [5.2, 5.1, 4.8] },
    sides: [panel([-7, 1.5, 4], 0.8, 3.4, [1.5, 1.47, 1.4]), panel([7.5, -1, 3], 0.5, 3, [0.5, 0.48, 0.44])],
    wall: linear('#F3EEE6'),
  },
  night: {
    sky: [0.17, 0.175, 0.165],
    ground: [0.06, 0.058, 0.052],
    sunColor: [0.62, 0.56, 0.46],
    window: { halfWidth: 1.2, halfHeight: 1.6, light: [3.4, 3.0, 2.4] },
    sides: [panel([-7, 1, 4], 0.35, 3.4, [0.55, 0.62, 0.58]), panel([7.5, 0, 2.5], 0.25, 3, [0.5, 0.42, 0.34])],
    wall: linear('#22231F'),
  },
};

/** Draw an illustration (SVG) and its numbered pins, ready to become the phone's screen. */
async function drawScreen({ image, pins }: Screen): Promise<HTMLCanvasElement> {
  const response = await fetch(image);
  if (!response.ok) throw new Error(`Screen request failed (${response.status}): ${image}`);
  const url = URL.createObjectURL(await response.blob());
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = SCREEN_W;
    canvas.height = SCREEN_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    ctx.drawImage(picture, 0, 0, SCREEN_W, SCREEN_H);
    // The font inside an SVG can arrive just after its first drawing, so draw it once more.
    await new Promise((done) => setTimeout(done));
    ctx.drawImage(picture, 0, 0, SCREEN_W, SCREEN_H);

    ctx.font = '600 27px Figtree, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    pins.forEach((pin, i) => {
      const x = (pin.x / 100) * SCREEN_W;
      const y = (pin.y / 100) * SCREEN_H;
      for (const [radius, color] of [
        [29, '#FDFBF7'],
        [25, '#3D5047'],
      ] as const) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, TAU);
        ctx.fillStyle = color;
        ctx.fill();
      }
      ctx.fillStyle = '#FDFBF7';
      ctx.fillText(String(i + 1), x, y + 2);
    });
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function createGlazeScene(options: GlazeSceneOptions): Promise<GlazeScene> {
  const { host, pointerArea, chapters, reducedMotion } = options;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const handle = document.createElement('div');
  handle.className = 'handle';
  handle.title = 'Drag to turn the phone';
  host.append(canvas, handle);

  let disposed = false;
  const removers: (() => void)[] = [() => canvas.remove(), () => handle.remove()];
  const listen = <K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
    target.addEventListener(type, fn);
    removers.push(() => target.removeEventListener(type, fn));
  };
  const cleanUp = () => {
    disposed = true;
    removers.forEach((remove) => remove());
  };

  let renderer: Renderer;
  try {
    renderer = new Renderer(canvas, options.fast ? 2048 : 1024);
  } catch (error) {
    cleanUp();
    throw error;
  }
  removers.push(() => renderer.dispose());

  const wall = renderer.mesh(solid(roundCorners(rectangle(40, 24), 0.1, 1), 0.1, 0.02));
  const tileMeshes = new Map<string, { mesh: Mesh; shadow: Mesh }>();
  const tileMesh = ({ cols, rows }: Tile) => {
    const key = `${cols}x${rows}`;
    let meshes = tileMeshes.get(key);
    if (!meshes) {
      const outline = roundCorners(cutTile(cols * PITCH - GAP, rows * PITCH - GAP, 0.13), 0.028, 3);
      meshes = {
        mesh: renderer.mesh(solid(outline, 0.16, 0.036, 0.05, 6, 4)),
        shadow: renderer.mesh(solid(outline, 0.16, 0.036, 0, 1, 1)),
      };
      tileMeshes.set(key, meshes);
    }
    return meshes;
  };
  const phone = buildPhone(renderer);

  // ---------- screens: loaded when needed, the least recently used one dropped ----------
  const textures = new Map<string, Promise<WebGLTexture>>();
  const screenKey = (feature: string, step: number) => `${feature}.${step}`;
  const load = (feature: string, step: number): Promise<WebGLTexture> => {
    const key = screenKey(feature, step);
    let texture = textures.get(key);
    if (!texture) {
      const screen = options.screens[feature]?.[step];
      texture = screen ? drawScreen(screen).then((c) => renderer.texture(c)) : Promise.reject(new Error(`No screen ${key}`));
      texture.catch(() => textures.delete(key)); // a failed screen can be tried again
    }
    textures.delete(key);
    textures.set(key, texture);
    return texture;
  };
  const trimTextures = () => {
    for (const [key, texture] of textures) {
      if (textures.size <= MAX_TEXTURES) break;
      if (key === wanted) continue;
      textures.delete(key);
      void texture.then((t) => {
        if (t !== fade.from && t !== fade.to) renderer.gl.deleteTexture(t);
      });
    }
  };

  // ---------- state ----------
  let layout: Layout = { tiles: [], phone: { x: 0, y: 0, size: 1 }, narrow: false };
  let aspect = 0;
  let dark = options.dark;
  let position = 0;
  let wanted = screenKey(options.start.feature, options.start.step);
  const fade: { from: WebGLTexture | null; to: WebGLTexture | null; mix: number } = { from: null, to: null, mix: 1 };
  const pointer = { x: 0, y: 0, toX: 0, toY: 0 };
  const spin = { turn: 0, speed: 0, dragX: null as number | null };
  let frames = 0;
  let quality = options.fast ? 0 : QUALITY.length - 1;
  renderer.shadowTaps = QUALITY[quality]!.taps;
  let slowFrames = 0;
  /** When the previous frame was drawn, if this one follows straight after it. */
  let previousFrame: number | null = null;

  try {
    fade.to = await load(options.start.feature, options.start.step);
  } catch (error) {
    cleanUp();
    throw error;
  }

  /** Keep the drag area over the phone. */
  const placeHandle = () => {
    const half = (EYE_Z - PHONE_Z) * Math.tan(FOV / 2);
    const height = (PHONE_HEIGHT * layout.phone.size) / half / 2;
    const { clientWidth: w, clientHeight: h } = canvas;
    handle.style.left = `${(0.5 + layout.phone.x / (half * aspect) / 2) * w}px`;
    handle.style.top = `${(0.5 - layout.phone.y / half / 2) * h}px`;
    handle.style.height = `${height * h}px`;
    handle.style.width = `${height * h * 0.5}px`;
  };

  const resize = () => {
    const now = renderer.resize(Math.min(window.devicePixelRatio || 1, QUALITY[quality]!.ratio));
    if (Math.abs(now - aspect) > 1e-3) {
      aspect = now;
      const halfH = (EYE_Z - WALL_Z) * Math.tan(FOV / 2);
      layout = layWall(halfH * aspect, halfH);
    }
    placeHandle();
  };

  const lighting = (reduced: boolean): Lighting => {
    const { sky, ground, sunColor, window: w, sides } = LIGHT[dark ? 'night' : 'day'];
    // The reflected window drifts as the story moves, so the glaze catches the light in new places.
    const drift = reduced ? 0 : position;
    const at: Vec3 = [2.3 + Math.sin(drift * 1.3) * 1.5, 3 + Math.cos(drift * 0.9) * 0.6, 7.2];
    return {
      sky,
      ground,
      sunColor,
      sun: normalize(layout.narrow ? [-0.2, 0.34, 0.95] : [-0.42, 0.72, 0.95]),
      panels: [panel(at, w.halfWidth, w.halfHeight, w.light), ...sides],
    };
  };

  const glazeOf = (chapter: Chapter, tile: Tile): Glaze =>
    chapter.fails && tile.breaks ? FAILED : (glazeSet(chapter.glaze)[tile.glaze] ?? 'paper');

  const wallItems = (reduced: boolean): Item[] => {
    const i = Math.min(Math.floor(position), chapters.length - 1);
    const here = chapters[i]!;
    const next = chapters[Math.min(i + 1, chapters.length - 1)]!;
    const t = position - i;
    const lum = dark ? 0.8 : 1;
    return layout.tiles.map((tile) => {
      const [a, b] = [glazeOf(here, tile), glazeOf(next, tile)];
      const change = a === b ? 0 : ease(clamp((t - 0.34 - tile.turn * 0.6) / 0.32));
      // A tile flips over and shows its new glaze from halfway. With reduced motion the color simply fades.
      const color = mix(glazeColor(a), glazeColor(b), reduced ? change : change > 0.5 ? 1 : 0);
      return {
        ...tileMesh(tile),
        model: transform([tile.x, tile.y, -0.97 + (reduced ? 0 : Math.sin(change * Math.PI) * 0.45)], [reduced ? 0 : change * TAU, 0, 0]),
        material: {
          kind: KIND.ceramic,
          color: scale(color, lum),
          rim: scale(color.map((c) => Math.min(1, c * 0.55 + 0.42)) as unknown as Vec3, lum),
          rough: 0.045,
          seed: tile.seed,
          craze: tile.craze,
        },
      };
    });
  };

  const phoneItems = (reduced: boolean): Item[] => {
    const i = Math.min(Math.floor(position), chapters.length - 1);
    const next = chapters[i + 1];
    const turnsAround = !reduced && next && (i === 0 || next.feature !== chapters[i]!.feature);
    const story = reduced ? 0 : 0.16 * Math.sin(position * 2.1) + (turnsAround ? ease(clamp((position - i - 0.3) / 0.45)) * TAU : 0);
    const { x, y, size } = layout.phone;
    const model = transform([x, y, PHONE_Z], [0.05 + pointer.y * 0.1, -0.42 + story + pointer.x * 0.22 + spin.turn, 0.05], size);
    return phone(model, { dark, screen: fade });
  };

  const draw = (withPhone = true) => {
    const reduced = reducedMotion();
    const eye: Vec3 = [pointer.x * 0.55, -pointer.y * 0.35, EYE_Z];
    const view = multiply(perspective(FOV, aspect, 0.5, 30), lookAt(eye, [pointer.x * 0.1, 0, 0]));
    const plaster: Item = {
      mesh: wall,
      model: transform([0, 0, -1.12]),
      material: { kind: KIND.plaster, color: LIGHT[dark ? 'night' : 'day'].wall },
    };
    renderer.render(eye, view, lighting(reduced), [plaster, ...wallItems(reduced), ...(withPhone ? phoneItems(reduced) : [])]);
  };

  /** Move everything one step closer to where it is going. Returns whether anything still moves. */
  const advance = (): boolean => {
    const reduced = reducedMotion();
    let moving = false;
    for (const [at, to] of [
      ['x', 'toX'],
      ['y', 'toY'],
    ] as const) {
      const gap = pointer[to] - pointer[at];
      if (Math.abs(gap) < 1e-3) continue;
      pointer[at] += reduced ? gap : gap * 0.08;
      moving = true;
    }
    if (spin.dragX === null && (spin.turn !== 0 || spin.speed !== 0)) {
      if (Math.abs(spin.speed) > 8e-4 && !reduced) {
        spin.turn += spin.speed;
        spin.speed *= 0.94;
      } else {
        // Then settle back to facing the visitor, the short way around.
        spin.speed = 0;
        const back = Math.round(spin.turn / TAU) * TAU - spin.turn;
        spin.turn = reduced || Math.abs(back) < 1e-3 ? 0 : spin.turn + back * 0.05;
      }
      moving = true;
    }
    if (fade.mix < 1) {
      fade.mix = reduced ? 1 : Math.min(1, fade.mix + 0.06);
      moving = true;
    }
    return moving;
  };

  // ---------- drawing on demand ----------
  let frame = 0;
  let visible = true;
  const request = () => {
    if (!frame && !disposed && visible && !document.hidden) frame = requestAnimationFrame(tick);
  };
  const tick = (now: number) => {
    frame = 0;
    if (disposed) return;
    const moving = advance();
    resize();
    draw();
    frames++;
    // Only back-to-back frames say how fast this device is.
    const took = previousFrame === null ? 0 : now - previousFrame;
    slowFrames = took > SLOW_FRAME ? slowFrames + 1 : Math.max(0, slowFrames - 1);
    if ((slowFrames > 8 || took > STUCK_FRAME) && quality < QUALITY.length - 1) {
      quality++;
      slowFrames = 0;
      renderer.shadowTaps = QUALITY[quality]!.taps;
    }
    previousFrame = moving ? now : null;
    if (moving) request();
  };

  // ---------- pointer ----------
  const release = () => {
    spin.dragX = null;
    request();
  };
  listen(handle, 'pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    handle.setPointerCapture(e.pointerId);
    spin.dragX = e.clientX;
    spin.speed = 0;
  });
  listen(handle, 'pointermove', (e) => {
    if (spin.dragX === null) return;
    spin.speed = (e.clientX - spin.dragX) * 0.011;
    spin.turn += spin.speed;
    spin.dragX = e.clientX;
    request();
  });
  listen(handle, 'pointerup', release);
  listen(handle, 'pointercancel', release);
  listen(pointerArea, 'pointermove', (e) => {
    if (e.pointerType !== 'mouse' || reducedMotion()) return;
    pointer.toX = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.toY = (e.clientY / window.innerHeight) * 2 - 1;
    request();
  });

  // ---------- page events ----------
  const sizes = new ResizeObserver(request);
  sizes.observe(host);
  const views = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    request();
  });
  views.observe(host);
  document.addEventListener('visibilitychange', request);
  removers.unshift(() => {
    sizes.disconnect();
    views.disconnect();
    document.removeEventListener('visibilitychange', request);
    cancelAnimationFrame(frame);
  });
  const onLost = (e: Event) => {
    e.preventDefault();
    if (!disposed) options.onFailure('context');
  };
  canvas.addEventListener('webglcontextlost', onLost);

  resize();
  draw();

  return {
    show(feature, step) {
      const key = screenKey(feature, step);
      if (wanted === key) return;
      wanted = key;
      load(feature, step)
        .then((texture) => {
          if (disposed || wanted !== key) return;
          fade.from = fade.to;
          fade.to = texture;
          fade.mix = 0;
          trimTextures();
          request();
        })
        .catch(() => {
          if (!disposed && wanted === key) options.onFailure('screen');
        });
    },
    scrollTo(next) {
      const clamped = clamp(next, 0, chapters.length - 1);
      if (clamped === position) return;
      position = clamped;
      request();
    },
    setTheme(next) {
      dark = next;
      request();
    },
    still() {
      draw(false);
      const picture = canvas.toDataURL('image/webp', 0.82);
      request();
      return picture;
    },
    inspect: () => ({ turn: spin.turn, frames }),
    dispose: () => {
      if (!disposed) cleanUp();
    },
  };
}
