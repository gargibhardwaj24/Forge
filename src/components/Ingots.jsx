import { useEffect, useRef, useState } from 'react';
import { getTheme, onTheme } from '../lib/theme';
import { Ingot } from './Metal';

/*
 * A row of metal bars, glowing by how recently each project was worked on. Drawn with one WebGL2 shader; without
 * WebGL2 it falls back to flat coloured bars.
 */
const N = 5;
const VERT = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 res; uniform float time; uniform float heat[${N}]; uniform float lift[${N}];
uniform float count; uniform float cols; uniform float turn; uniform float light;
out vec4 frag;
const float S = 1.25;
const vec3 B = vec3(.40, .27, .92);

float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return noise(p) * .55 + noise(p * 2.1) * .28 + noise(p * 4.3) * .17; }

// Heat to light: plum, magenta, orange, near white.
vec3 ramp(float h) {
  vec3 c = mix(vec3(0.), vec3(.20, .008, .045), smoothstep(.03, .24, h));
  c = mix(c, vec3(.95, .06, .17), smoothstep(.2, .48, h));
  c = mix(c, vec3(1.9, .42, .09), smoothstep(.44, .76, h));
  return mix(c, vec3(3.4, 1.75, .72), smoothstep(.74, 1.05, h));
}
float xOf(int i) { return (float(i) - (count - 1.) * .5) * S; }
int idOf(float x) { return int(clamp(round(x / S + (count - 1.) * .5), 0., count - 1.)); }
// A point as seen from bar i, which may be turned on the spot.
vec3 local(vec3 p, int i) {
  p.x -= xOf(i);
  float c = cos(turn), s = sin(turn);
  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  return p;
}
float bar(vec3 p, int i) {
  p = local(p, i);
  p.y -= B.y + .01 + lift[i];
  float t = 1. - .17 * clamp(p.y / B.y, -1., 1.2);
  p.xz /= vec2(t, mix(1., t, .35));
  vec3 q = abs(p) - B + .07;
  return (length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - .07) * .8;
}
vec3 normal(vec3 p, int i) {
  vec2 e = vec2(.002, 0);
  return normalize(vec3(bar(p + e.xyy, i) - bar(p - e.xyy, i), bar(p + e.yxy, i) - bar(p - e.yxy, i), bar(p + e.yyx, i) - bar(p - e.yyx, i)));
}
// Light the hot bars throw on a point, skipping one bar.
vec3 spill(vec3 p, vec3 n, int skip) {
  vec3 c = vec3(0.);
  for (int i = 0; i < ${N}; i++) {
    if (i == skip || i >= int(count)) continue;
    vec3 a = vec3(xOf(i), B.y + lift[i], clamp(p.z, -B.z, B.z));
    vec3 l = a - p; float d = dot(l, l);
    c += ramp(heat[i]) * heat[i] * max(dot(n, l / sqrt(d)), 0.) / (.25 + d * 2.2);
  }
  return c;
}
void main() {
  vec2 uv = (gl_FragCoord.xy * 2. - res) / res; 
  vec3 ro = vec3(0., 3.7, 7.6), ta = vec3(0., .22, 0.);
  vec3 f = normalize(ta - ro), r = normalize(cross(f, vec3(0,1,0))), u = cross(r, f);
  // Equal columns across the canvas line up with the bars' front faces, so HTML labels sit under them.
  float hx = cols * .5 * S / dot(vec3(0., .1, B.z) - ro, f);
  vec3 rd = normalize(f + r * uv.x * hx + u * uv.y * hx * res.y / res.x);
  float t = 5.; int hit = -1; vec3 glow = vec3(0.);
  float floorT = -ro.y / rd.y;
  for (int k = 0; k < 64; k++) {
    vec3 p = ro + rd * t; int i = idOf(p.x);
    float d = bar(p, i);
    // A neighbour may be nearer than this cell's bar.
    float cell = S * .5 - abs(p.x - xOf(i));
    if (count > 1.5 && cell > -.001) d = min(d, cell + .12);
    glow += ramp(heat[i]) * heat[i] * exp(-max(bar(p, i), 0.) * 7.) * .0055;
    if (bar(p, i) < .002) { hit = i; break; }
    t += max(d, .012);
    if (t > floorT || t > 16.) break;
  }
  vec3 col; float a = 1., shade = 0.;
  if (hit >= 0) {
    vec3 p = ro + rd * t, n = normal(p, hit);
    vec3 b = local(p, hit);
    vec3 q = b - vec3(0., lift[hit], 0.) + float(hit) * 7.;
    // Slow, broad drift inside the metal; fine brushed grain and a little scale on the surface.
    float g = fbm(q * vec3(1.7, 1.7, 1.1) + vec3(0., -time * .06, time * .03));
    float grain = noise(q * vec3(70., 70., 5.)) * .6 + noise(q * vec3(24., 24., 3.)) * .4;
    float crust = smoothstep(.60, .74, fbm(q * vec3(13., 13., 6.) + 3.));
    float h = heat[hit];
    // Heat sits in the middle and leaves through the edges and ends first.
    vec3 e = abs(vec3(q.x - float(hit) * 7., p.y - lift[hit] - B.y, b.z)) / B;
    float side = max(min(e.x, e.y), max(min(e.y, e.z), min(e.x, e.z)));
    float edge = smoothstep(.62, 1.02, side) * .30 + smoothstep(.2, 1., e.z) * .16;
    float glowing = h * (1.06 + (g - .5) * .38 - edge * (1.35 - h * .6) + (grain - .5) * .07) - crust * .10 * h * (1.4 - h);
    glowing *= 1. + .03 * sin(time * 1.3 + float(hit) * 2.);
    vec3 steel = vec3(.070, .064, .078) * (.55 + grain * .9) * (1. - crust * .45);
    vec3 key = normalize(vec3(-.35, .9, .45));
    float sp = pow(max(dot(reflect(rd, n), key), 0.), 14.);
    col = steel * (.35 + 1.5 * max(dot(n, key), 0.)) + sp * vec3(.26, .23, .28) * (1. - h) * (.35 + grain);
    col += spill(p, n, hit) * (.10 + steel * 2.);
    col += pow(1. - max(dot(n, -rd), 0.), 4.) * vec3(.13, .10, .14);
    col += ramp(glowing) * (.78 + .22 * max(n.y, 0.));
  } else {
    vec3 p = ro + rd * floorT;
    vec3 c = spill(p, vec3(0, 1, 0), -1) * .22;
    float g = fbm(vec3(p.xz * 6., 1.));
    // Streaky reflection on a worn floor.
    for (int i = 0; i < int(count); i++) {
      float x = abs(p.x - xOf(i)), z = max(p.z - B.z, 0.);
      c += ramp(heat[i]) * heat[i] * smoothstep(.5, .1, x) * exp(-z * 3.2) * step(B.z, p.z) * .16 * (.55 + g);
    }
    if (turn > 0.) c = ramp(heat[0]) * heat[0] * exp(-max(bar(vec3(p.x, .1, p.z), 0), 0.) * 4.) * .13;
    float near = 1.; int i = idOf(p.x);
    near = smoothstep(0., .22, max(bar(vec3(p.x, .05, p.z), i), 0.) + lift[i]);
    col = c * (.65 + g * .7) * mix(.35, 1., near);
    a = 0.;
    shade = light * .42 * exp(-max(bar(vec3(p.x, .12, p.z), i), 0.) * 5.);
  }
  col += glow;
  col = 1. - exp(-col * 1.35);
  col = pow(col, vec3(.94));
  col += (hash(vec3(gl_FragCoord.xy, 1.)) - .5) / 160.;
  float v = smoothstep(1., .82, abs(uv.x)) * smoothstep(1., .55, abs(uv.y));
  if (a < .5) { col *= v; a = max(max(col.r, max(col.g, col.b)), shade * v); }
  frag = vec4(max(col, 0.), clamp(a, 0., 1.));
}`;

function program(gl) {
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : null;
}

/** `items` is up to five projects with `heat` from 0 (cold) to 1. Without `onSelect` it is only a picture. */
export default function Ingots({ items, selected, onSelect, cols = N, turn = 0, label = 'Projects' }) {
  const canvas = useRef(null);
  const target = useRef(null);
  const wake = useRef(() => {});
  const [flat, setFlat] = useState(false);
  target.current = Array.from({ length: N }, (_, i) => ({
    heat: items[i]?.heat ?? 0,
    lift: onSelect && i === selected ? 0.16 : 0,
    count: items.length,
  }));

  useEffect(() => {
    wake.current();
  }, [items, selected]);

  useEffect(() => {
    const el = canvas.current;
    const gl = el.getContext('webgl2', { antialias: false, powerPreference: 'low-power' });
    const prog = gl && program(gl);
    if (!prog) {
      setFlat(true);
      return undefined;
    }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(prog, 0, 'p');
    gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
    const u = Object.fromEntries(['res', 'time', 'heat', 'lift', 'count', 'cols', 'turn', 'light'].map((k) => [k, gl.getUniformLocation(prog, k)]));

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const now = target.current.map((x) => ({ heat: still ? x.heat : 0, lift: x.lift }));
    let raf = 0;
    let last = 0;
    let visible = false;

    const draw = (t) => {
      raf = 0;
      if (t - last > 30) {
        const dt = Math.min((t - last) / 1000, 0.1);
        last = t;
        now.forEach((n, i) => {
          const to = target.current[i];
          const k = still ? 1 : 1 - Math.exp(-dt * (to.heat > n.heat ? 2.6 : 1.6));
          n.heat += (to.heat - n.heat) * k;
          n.lift += (to.lift - n.lift) * (still ? 1 : 1 - Math.exp(-dt * 7));
        });
        gl.uniform2f(u.res, el.width, el.height);
        gl.uniform1f(u.time, still ? 0 : (t / 1000) % 1000);
        gl.uniform1f(u.count, target.current[0].count);
        gl.uniform1f(u.cols, cols);
        gl.uniform1f(u.turn, turn);
        gl.uniform1f(u.light, getTheme() === 'light' ? 1 : 0);
        gl.uniform1fv(u.heat, now.map((n) => n.heat));
        gl.uniform1fv(u.lift, now.map((n) => n.lift));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      if (visible && !still) raf = requestAnimationFrame(draw);
    };
    const start = () => {
      if (!raf) {
        last = 0;
        raf = requestAnimationFrame(draw);
      }
    };
    wake.current = start;

    const size = new ResizeObserver(() => {
      const { width, height } = el.getBoundingClientRect();
      if (!width) return;
      // Capped so an ordinary laptop's graphics chip keeps up.
      const k = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(650000 / (width * height)));
      el.width = Math.round(width * k);
      el.height = Math.round(height * k);
      gl.viewport(0, 0, el.width, el.height);
      start();
    });
    size.observe(el);
    const seen = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) start();
    });
    seen.observe(el);
    const offTheme = onTheme(start);
    return () => {
      visible = false;
      offTheme();
      cancelAnimationFrame(raf);
      size.disconnect();
      seen.disconnect();
      wake.current = () => {};
    };
  }, [cols, turn]);

  if (flat && !onSelect) return <Ingot heat={items[0].heat} size={220} />;

  return (
    <div className={flat ? 'ingots flat' : 'ingots'}>
      <canvas ref={canvas} aria-hidden="true" hidden={flat} />
      {onSelect && (
        <div className="ingot-row" role="group" aria-label={label} style={{ '--n': items.length }}>
          {items.map((x, i) => (
            <button key={x.id || x.name} aria-pressed={i === selected} onClick={() => onSelect(i)}>
              {flat && <Ingot heat={x.heat} />}
              <b>{x.name}</b>
              <span>{x.when}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
