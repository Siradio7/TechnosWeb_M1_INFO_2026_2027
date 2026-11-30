/** Sources GLSL ES 3.00 du visualiseur psychédélique. */

/** Triangle plein écran généré à partir de gl_VertexID (aucun tampon). */
export const FULLSCREEN_VERT = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Passe « warp » : zoom, rotation, ondulation, kaléidoscope, décroissance, rotation de teinte. */
export const WARP_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uPrev;
uniform float uTime;
uniform float uAspect;
uniform float uZoom;
uniform float uRot;
uniform float uWarpAmount;
uniform float uWarpSpeed;
uniform float uDecay;
uniform float uHue;
uniform float uSat;
uniform float uKaleido;
uniform float uTreb;

const float PI = 3.14159265;

vec3 hueRotate(vec3 c, float a) {
  // Rotation dans le plan chromatique YIQ.
  mat3 toYiq = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);
  mat3 toRgb = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);
  vec3 yiq = toYiq * c;
  float cs = cos(a), sn = sin(a);
  yiq.yz = mat2(cs, sn, -sn, cs) * yiq.yz * uSat;
  return toRgb * yiq;
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453);
}

void main() {
  vec2 p = vUv - 0.5;
  p.x *= uAspect;
  if (uKaleido > 0.5) {
    float seg = 2.0 * PI / uKaleido;
    float a = atan(p.y, p.x);
    float r = length(p);
    a = mod(a, seg);
    a = abs(a - seg * 0.5);
    p = vec2(cos(a), sin(a)) * r;
  }
  p /= uZoom;
  float cs = cos(uRot), sn = sin(uRot);
  p = mat2(cs, sn, -sn, cs) * p;
  float t = uTime * uWarpSpeed;
  float amp = uWarpAmount * (1.0 + uTreb);
  p += amp * vec2(sin(p.y * 7.0 + t), cos(p.x * 6.0 - t * 1.3));
  p.x /= uAspect;
  vec2 uv = p + 0.5;
  vec3 c = texture(uPrev, uv).rgb;
  c = hueRotate(c, uHue) * uDecay;
  c += (hash(vUv * 513.0) - 0.5) / 255.0;
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

/** Passe « forme d'onde » : un sommet par échantillon. */
export const WAVE_VERT = `#version 300 es
in float aSample;
uniform float uCount;
uniform int uMode;
uniform float uScale;
uniform float uAspect;
uniform vec2 uOffset;
uniform float uTime;
const float PI = 3.14159265;
void main() {
  float f = float(gl_VertexID) / max(uCount - 1.0, 1.0);
  float s = aSample * uScale;
  vec2 pos;
  if (uMode == 0) {
    pos = vec2(f * 2.0 - 1.0, s * 0.5);
  } else if (uMode == 1) {
    float a = f * 2.0 * PI + uTime * 0.2;
    float r = 0.35 + s * 0.15;
    pos = vec2(cos(a) * r / uAspect, sin(a) * r) * 2.0;
  } else {
    float a = f * 6.0 * PI + uTime * 0.3;
    float r = 0.05 + f * 0.4 + s * 0.08;
    pos = vec2(cos(a) * r / uAspect, sin(a) * r) * 2.0;
  }
  gl_Position = vec4(pos + uOffset, 0.0, 1.0);
}`;

export const WAVE_FRAG = `#version 300 es
precision mediump float;
uniform vec3 uColor;
out vec4 outColor;
void main() {
  outColor = vec4(uColor, 1.0);
}`;

/** Passe « composition » : vignette et flash de battement. */
export const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform float uFlash;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  vec2 d = vUv - 0.5;
  float vig = 1.0 - smoothstep(0.35, 0.75, length(d));
  c *= mix(0.55, 1.0, vig);
  c *= 1.0 + uFlash;
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
