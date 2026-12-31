/**
 * A small WebGL 2 renderer: one shadow map, one pass, four materials.
 * It draws exactly what this site needs, which keeps it to a few kilobytes.
 */
import { lookAt, multiply, orthographic, type Mat4, type Vec3 } from './math.ts';
import { FRAGMENT, KIND, SHADOW_FRAGMENT, SHADOW_VERTEX, VERTEX } from './shaders.ts';
import type { Geometry } from './shapes.ts';

export interface Mesh {
  readonly vao: WebGLVertexArrayObject;
  readonly count: number;
}

export interface Material {
  kind: (typeof KIND)[keyof typeof KIND];
  color: Vec3;
  rim?: Vec3;
  rough?: number;
  /** Shifts the glaze pattern, so no two tiles match. */
  seed?: number;
  /** How dark the hairline cracks are, 0 for none. */
  craze?: number;
  /** For a screen: the picture it shows, and the one it is fading from. */
  screen?: { from: WebGLTexture | null; to: WebGLTexture | null; mix: number };
}

export interface Item {
  mesh: Mesh;
  /** A simpler mesh of the same outline, enough for its shadow. */
  shadow?: Mesh;
  model: Mat4;
  material: Material;
}

/** A window that reflects in the glaze: its middle, half its width and height as vectors, and its light. */
export interface Panel {
  at: Vec3;
  u: Vec3;
  v: Vec3;
  light: Vec3;
}

export interface Lighting {
  sky: Vec3;
  ground: Vec3;
  sun: Vec3;
  sunColor: Vec3;
  panels: readonly [Panel, Panel, Panel];
}

/** The part of the wall the shadow map covers. */
const SHADOW_REACH = 5.4;
const SHADOW_CENTER: Vec3 = [1, 0, 0];

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  /** Samples per pixel for shadow edges. Fewer is faster and grainier. */
  shadowTaps = 20;

  readonly #canvas: HTMLCanvasElement;
  readonly #main: Program;
  readonly #shadow: Program;
  readonly #shadowMap: WebGLTexture;
  readonly #shadowTarget: WebGLFramebuffer;
  readonly #blank: WebGLTexture;
  readonly #anisotropy: EXT_texture_filter_anisotropic | null;

  /** @param shadowSize width and height of the shadow map in pixels */
  constructor(
    canvas: HTMLCanvasElement,
    private readonly shadowSize: number,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL 2 context unavailable');
    this.gl = gl;
    this.#canvas = canvas;
    this.#main = new Program(gl, VERTEX, FRAGMENT);
    this.#shadow = new Program(gl, SHADOW_VERTEX, SHADOW_FRAGMENT);
    this.#anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');

    this.#shadowMap = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.#shadowMap);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, shadowSize, shadowSize);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.#shadowTarget = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.#shadowMap, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.#blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.#blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([32, 33, 29, 255]));
    gl.enable(gl.DEPTH_TEST);
  }

  mesh({ vertices, indices }: Geometry): Mesh {
    const { gl } = this;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    for (const location of [0, 1, 2]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 36, location * 12);
    }
    gl.bindVertexArray(null);
    return { vao, count: indices.length };
  }

  texture(source: TexImageSource): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (this.#anisotropy) gl.texParameterf(gl.TEXTURE_2D, this.#anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return texture;
  }

  /** Match the drawing buffer to the canvas's size on the page. Returns width over height. */
  resize(pixelRatio: number): number {
    const { clientWidth: w, clientHeight: h } = this.#canvas;
    const width = Math.round(w * pixelRatio);
    const height = Math.round(h * pixelRatio);
    if (width && height && (this.#canvas.width !== width || this.#canvas.height !== height)) {
      this.#canvas.width = width;
      this.#canvas.height = height;
    }
    return w / Math.max(1, h);
  }

  /** Draw everything. The first item is the wall, which receives shadows and casts none. */
  render(eye: Vec3, view: Mat4, light: Lighting, items: readonly Item[]): void {
    const { gl } = this;
    const [sx, sy, sz] = light.sun;
    const [cx, cy, cz] = SHADOW_CENTER;
    const fromSun = multiply(orthographic(SHADOW_REACH, 0.1, 30), lookAt([cx + sx * 14, cy + sy * 14, cz + sz * 14], SHADOW_CENTER));
    const draw = (mesh: Mesh) => {
      gl.bindVertexArray(mesh.vao);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    };

    const shadow = this.#shadow;
    shadow.use();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#shadowTarget);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    shadow.matrix('uLight', fromSun);
    for (const item of items.slice(1)) {
      shadow.matrix('uModel', item.model);
      draw(item.shadow ?? item.mesh);
    }

    const main = this.#main;
    main.use();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.#canvas.width, this.#canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    main.matrix('uView', view);
    main.matrix('uLight', fromSun);
    main.vectors('uEye', [eye]);
    main.vectors('uSky', [light.sky]);
    main.vectors('uGround', [light.ground]);
    main.vectors('uSun', [light.sun]);
    main.vectors('uSunColor', [light.sunColor]);
    main.vectors(
      'uPanelAt',
      light.panels.map((p) => p.at),
    );
    main.vectors(
      'uPanelU',
      light.panels.map((p) => p.u),
    );
    main.vectors(
      'uPanelV',
      light.panels.map((p) => p.v),
    );
    main.vectors(
      'uPanelLight',
      light.panels.map((p) => p.light),
    );
    main.integer('uShadowTaps', this.shadowTaps);
    main.integer('uScreenA', 0);
    main.integer('uScreenB', 1);
    main.integer('uShadowMap', 2);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.#shadowMap);
    // Nearest first, so what they hide is never shaded.
    for (const { mesh, model, material: m } of items.toReversed()) {
      main.matrix('uModel', model);
      main.vectors('uColor', [m.color]);
      main.vectors('uRimColor', [m.rim ?? m.color]);
      main.integer('uKind', m.kind);
      main.number('uRough', m.rough ?? 0.1);
      main.number('uSeed', m.seed ?? 0);
      main.number('uCraze', m.craze ?? 0);
      if (m.screen) {
        main.number('uMix', m.screen.mix);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, m.screen.from ?? this.#blank);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, m.screen.to ?? this.#blank);
      }
      draw(mesh);
    }
    gl.bindVertexArray(null);
  }

  /** Give everything back to the graphics card. The canvas can't be used again. */
  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

class Program {
  readonly #gl: WebGL2RenderingContext;
  readonly #program: WebGLProgram;
  readonly #uniforms = new Map<string, WebGLUniformLocation | null>();

  constructor(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
    this.#gl = gl;
    this.#program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader failed to compile');
      gl.attachShader(this.#program, shader);
    }
    gl.linkProgram(this.#program);
    if (!gl.getProgramParameter(this.#program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(this.#program) ?? 'Program failed to link');
  }

  #at(name: string): WebGLUniformLocation | null {
    let location = this.#uniforms.get(name);
    if (location === undefined) this.#uniforms.set(name, (location = this.#gl.getUniformLocation(this.#program, name)));
    return location;
  }

  use(): void {
    this.#gl.useProgram(this.#program);
  }
  matrix(name: string, value: Mat4): void {
    this.#gl.uniformMatrix4fv(this.#at(name), false, value);
  }
  vectors(name: string, values: readonly Vec3[]): void {
    this.#gl.uniform3fv(this.#at(name), values.flat());
  }
  number(name: string, value: number): void {
    this.#gl.uniform1f(this.#at(name), value);
  }
  integer(name: string, value: number): void {
    this.#gl.uniform1i(this.#at(name), value);
  }
}
