/** What a surface is made of. The numbers are read by the fragment shader. */
export const KIND = { ceramic: 1, screen: 2, metal: 3, plaster: 4 } as const;

export const VERTEX = `#version 300 es
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aExtra; // u, v, closeness to the rim
uniform mat4 uView, uModel, uLight;
out vec3 vWorld, vNormal;
out vec2 vLocal, vUv;
out float vRim;
out vec4 vShadow;
void main() {
  vec4 world = uModel * vec4(aPosition, 1.);
  vWorld = world.xyz;
  vNormal = mat3(uModel) * aNormal;
  vLocal = aPosition.xy;
  vUv = aExtra.xy;
  vRim = aExtra.z;
  vShadow = uLight * world;
  gl_Position = uView * world;
}`;

/** Gloss here is reflected light only: three windows around the room, seen in the glaze. Nothing glows. */
export const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vWorld, vNormal;
in vec2 vLocal, vUv;
in float vRim;
in vec4 vShadow;
out vec4 outColor;
uniform vec3 uEye, uSky, uGround, uSun, uSunColor, uColor, uRimColor;
uniform int uKind, uShadowTaps;
uniform float uRough, uSeed, uCraze, uMix;
uniform vec3 uPanelAt[3], uPanelU[3], uPanelV[3], uPanelLight[3];
uniform sampler2D uScreenA, uScreenB;
uniform sampler2DShadow uShadowMap;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float clouds(vec2 p) { return noise(p) * .5 + noise(p * 2.03 + 7.) * .25 + noise(p * 4.1 + 3.) * .125 + noise(p * 8.3) * .0625; }

// Distance to the nearest hairline crack, as in crackled glaze.
float crack(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float a = 9., b = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y);
    vec2 c = g + vec2(hash(i + g), hash(i + g + 31.)) - f;
    float d = dot(c, c);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return sqrt(b) - sqrt(a);
}

// The light arriving from direction R: soft sky and ground, plus the windows.
vec3 surroundings(vec3 P, vec3 R, float rough) {
  vec3 c = mix(uGround, uSky, smoothstep(-.35 - rough, .55 + rough, R.y));
  for (int i = 0; i < 3; i++) {
    vec3 n = normalize(cross(uPanelU[i], uPanelV[i]));
    float d = dot(R, n);
    if (abs(d) < 1e-4) continue;
    float k = dot(uPanelAt[i] - P, n) / d;
    if (k <= 0.) continue;
    vec3 q = P + R * k - uPanelAt[i];
    float a = dot(q, uPanelU[i]) / dot(uPanelU[i], uPanelU[i]);
    float b = dot(q, uPanelV[i]) / dot(uPanelV[i], uPanelV[i]);
    float blur = .03 + rough * k * .42;
    float sa = blur / length(uPanelU[i]), sb = blur / length(uPanelV[i]);
    float m = (1. - smoothstep(1. - sa, 1. + sa, abs(a))) * (1. - smoothstep(1. - sb, 1. + sb, abs(b)));
    if (i == 0) { // the main window has two by three panes
      float bar = .035;
      float panes = smoothstep(bar - sa * .5, bar + sa * .5, abs(a)) * smoothstep(bar * .7 - sb * .5, bar * .7 + sb * .5, min(abs(b - .34), abs(b + .34)));
      m *= mix(1., panes, 1. - smoothstep(0., .35, rough));
    }
    c += uPanelLight[i] * m;
  }
  return c;
}

float lit() {
  vec3 q = vShadow.xyz / vShadow.w * .5 + .5;
  if (q.z > 1. || any(lessThan(q.xy, vec2(0))) || any(greaterThan(q.xy, vec2(1)))) return 1.;
  float sum = 0., start = hash(gl_FragCoord.xy) * 6.283, taps = float(uShadowTaps);
  for (int i = 0; i < uShadowTaps; i++) {
    float r = sqrt((float(i) + .5) / taps) * .0075, a = start + float(i) * 2.39996;
    sum += texture(uShadowMap, vec3(q.xy + r * vec2(cos(a), sin(a)), q.z - .0022));
  }
  return sum / taps;
}

void main() {
  vec3 N = normalize(vNormal), E = normalize(uEye - vWorld);
  if (dot(N, E) < 0.) N = -N;
  vec3 base = uColor;
  if (uKind == ${KIND.ceramic}) { // the glaze wavers, pools in the middle and thins at the rim
    vec2 q = vLocal + uSeed * 3.7, w = q * 1.7;
    float e = .02;
    float h = noise(w) + .35 * noise(w * 2.3 + 5.);
    float hx = noise(w + vec2(e, 0)) + .35 * noise((w + vec2(e, 0)) * 2.3 + 5.);
    float hy = noise(w + vec2(0, e)) + .35 * noise((w + vec2(0, e)) * 2.3 + 5.);
    N = normalize(N - vec3(hx - h, hy - h, 0.) / e * .021);
    base *= mix(.86, 1.1, clouds(q * 1.3 + 4.));
    base = mix(base, uRimColor, vRim * .62);
    if (uCraze > 0.) base *= 1. - uCraze * (1. - smoothstep(0., .03, crack(q * 5.2 + clouds(q * 3.) * .9)));
  } else if (uKind == ${KIND.plaster}) {
    base *= mix(.965, 1.03, clouds(vWorld.xy * 7.));
  }

  float light = lit();
  vec3 diffuse = uSunColor * max(dot(N, uSun), 0.) * light + mix(uGround, uSky, N.y * .5 + .5) * .95;
  vec3 R = reflect(-E, N);
  float fresnel = pow(1. - max(dot(N, E), 0.), 5.);
  vec3 col;
  if (uKind == ${KIND.screen}) {
    vec3 a = pow(texture(uScreenA, vUv).rgb, vec3(2.2)), b = pow(texture(uScreenB, vUv).rgb, vec3(2.2));
    col = mix(a, b, uMix) * uColor + surroundings(vWorld, R, 0.) * (.035 + .9 * fresnel);
  } else if (uKind == ${KIND.metal}) {
    col = uColor * surroundings(vWorld, R, uRough) * 1.15 + uColor * diffuse * .12;
  } else if (uKind == ${KIND.plaster}) {
    col = base * diffuse;
  } else {
    col = base * diffuse + surroundings(vWorld, R, uRough) * (.06 + .94 * fresnel) * mix(.6, 1., light);
  }

  col = col / (1. + max(max(max(col.r, col.g), col.b) - .82, 0.) * .75); // soften the brightest highlights
  col = pow(clamp(col, 0., 1.), vec3(1. / 2.2)) + (hash(gl_FragCoord.xy) - .5) / 255.; // a hint of grain hides banding
  outColor = vec4(col, 1.);
}`;

export const SHADOW_VERTEX = `#version 300 es
layout(location=0) in vec3 aPosition;
uniform mat4 uLight, uModel;
void main() { gl_Position = uLight * uModel * vec4(aPosition, 1.); }`;

export const SHADOW_FRAGMENT = `#version 300 es
precision lowp float;
void main() {}`;
