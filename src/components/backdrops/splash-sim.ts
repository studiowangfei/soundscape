import { dryAt, fadeAt, keepAt, lastAt, lastColumns, lastCount, lobeOf, pourAt, pourDepth, pourStreams, pourStreamsAt, runOff, slowAt, type SplashTune } from "./splash";

/**
 * The splash's water, simulated (docs/plans/2026-12-07-splash-design.md; the user, 2026-12-07: "the water coming down
 * doesn't look realistic at all"). A film of water on the glass, on a grid of a few CSS px a cell, worked out on the GPU
 * (WebGL2, half-float textures) and drawn over the whole window:
 *
 * - Water pours in along the top for a moment, unevenly, then dies down to streams, many thin ones and a few wide ones
 *   (the plan: splash.ts runOff, pourStreams),
 *   and runs down under gravity. Thin water drags on the glass far more than thick water (it runs at about g·h²/K), so
 *   the front piles up into a ridge, speeds up where it's thicker and draws out into fingers, and the last streams come
 *   down slowly; the glass holds water back more in some places than others (patches about `lobe` px across), so no
 *   two fingers run alike. Water spreads a little from thick to thin.
 * - Water too thin to run stays where it is, unseen, and dries away towards the end (no beads: the user, 2026-12-07,
 *   "remove the water bubbling after the water down").
 * - Drawn: the scene behind the glass bent through the water's surface: its slope (the front a rounded lens; the surges
 *   in the sheet), a slow swell carried down with the water and waves running down it faster (the user, 2026-12-08:
 *   "more details of water flowing and refraction of the background album cover"), and where it runs thick and fast a
 *   crumpled, faceted surface carried along with the flow, in rougher and calmer patches, that breaks the scene up the
 *   way running water does; short streaks of light on the waves; white streaks near the top while it pours; dark at
 *   steep edges (light leaving the water there), with highlights; and wherever water has been, the glass washed clear
 *   (the scene as it is).
 *
 * Made for one splash and let go of entirely after it. Null where WebGL2 or float render targets aren't to be had.
 */
export type WaterSim = {
  /** Runs the water on to `t` s after the splash began (in fixed steps; a stalled page doesn't make it run away). */
  advance: (t: number) => void;
  /** Draws it as it is now. */
  draw: () => void;
  /** Where water has been (the washed glass): one byte a cell, row 0 at the top; the cells' size in CSS px. */
  wetMask: () => { data: Uint8Array; w: number; h: number; cell: number } | null;
  /** How long it lasts, s: by then the water has run off. */
  duration: number;
  dispose: () => void;
};

/** The deepest a stream pours, a share of the pour's depth (its last ones: STREAMS.lastD), as the uFlow row holds it. */
const FLOW_MAX = 1.5;

/** The simulation's step, s (24 a frame at 60 Hz). */
const DT = 1 / 1440;
/** The most steps one call runs (a long stall lets the water fall behind rather than hold the page up). */
const MAX_STEPS = 60;

const QUAD_VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const NOISE = `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 17.17)); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { return 0.55 * noise(p) + 0.3 * noise(p * 2.03 + 11.0) + 0.15 * noise(p * 4.1 + 23.0); }
`;

// One step of the film: h (thickness), u, v (velocity, CSS px/s, v down the glass), wet (water has been here).
const SIM_FS = `#version 300 es
precision highp float;
uniform sampler2D uS;
uniform sampler2D uHeld;
uniform vec2 uN;
uniform sampler2D uFlow;
uniform sampler2D uHold;
uniform float uDt, uCell, uG, uK, uP, uT, uPour, uStreams, uPin, uSlow, uDeep, uHin, uVin, uUneven, uLobe, uSeed, uEvap, uVmax, uTen, uVisc, uDry;
out vec4 o;
${NOISE}
vec4 at(ivec2 c) { return texelFetch(uS, clamp(c, ivec2(0), ivec2(uN) - 1), 0); }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); // row 0 is the window's top
  vec4 s0 = at(c);
  vec4 sl = at(c + ivec2(-1, 0));
  vec4 sr = at(c + ivec2(1, 0));
  vec4 su = at(c + ivec2(0, -1));
  vec4 sd = at(c + ivec2(0, 1));
  vec2 pos = gl_FragCoord.xy * uCell; // CSS px
  // How much the glass holds it back along the last streams' paths (uHold, a row) as they linger.
  float slow = uSlow * texelFetch(uHold, ivec2(c.x, 0), 0).r;
  // Water carried across the cell's sides at the speed of the cell it leaves, its momentum with it (so none is made or
  // lost, slow thin water isn't dragged along by fast water beside it, and water arriving on dry glass arrives moving).
  // Walls at the sides; it runs off at the foot.
  float h = s0.x;
  vec2 V0 = s0.yz, Vl = sl.yz, Vr = sr.yz, Vu = su.yz, Vd = sd.yz;
  bool right = c.x == int(uN.x) - 1, left = c.x == 0, top = c.y == 0, foot = c.y == int(uN.y) - 1;
  float oR = max(V0.x, 0.0) * h, iR = right ? 0.0 : min(Vr.x, 0.0) * sr.x;
  float iL = left ? 0.0 : max(Vl.x, 0.0) * sl.x, oL = min(V0.x, 0.0) * h;
  float oD = max(V0.y, 0.0) * h, iD = foot ? 0.0 : min(Vd.y, 0.0) * sd.x;
  float iU = top ? 0.0 : max(Vu.y, 0.0) * su.x, oU = min(V0.y, 0.0) * h;
  if (right) oR = 0.0;
  if (left) oL = 0.0;
  if (top) oU = 0.0;
  float fR = oR + iR, fL = iL + oL, fD = oD + iD, fU = iU + oU;
  vec2 mR = oR * V0 + iR * Vr, mL = iL * Vl + oL * V0, mD = oD * V0 + iD * Vd, mU = iU * Vu + oU * V0;
  float k0 = uDt / uCell;
  // and it evens out a little (surface tension: no ripples a cell wide), more so where it's thick, its momentum with it.
  // Once it dies down (uPin), water's sides hold where they meet the thin film beside them: streams keep to themselves
  // and stay narrow, as on a window, rather than creeping sideways over the wet glass (they spread from 8 px to about 40).
  float pinL = 1.0 - uPin * 0.85 * (1.0 - smoothstep(0.15, 0.5, min(h, sl.x)));
  float pinR = 1.0 - uPin * 0.85 * (1.0 - smoothstep(0.15, 0.5, min(h, sr.x)));
  // (held back, it spreads no faster than it runs: a lingering stream keeps its shape)
  float ten = uTen * min(h, 1.0) / (1.0 + slow);
  float hn = max(0.0, h - k0 * (fR - fL + fD - fU) + ten * (pinL * (sl.x - h) + pinR * (sr.x - h) + su.x + sd.x - 2.0 * h));
  vec2 mom = h * V0 - k0 * (mR - mL + mD - mU) + ten * (pinL * (sl.x * Vl - h * V0) + pinR * (sr.x * Vr - h * V0) + su.x * Vu + sd.x * Vd - 2.0 * h * V0);
  // Its velocity, pulled down by gravity, pushed from thick to thin, and held back by the glass: thin water hardly
  // moves, thick water runs (at about g h^2 / K), more slowly over the patches that hold it.
  vec2 vel = hn > 1e-4 ? mom / hn : vec2(0.0);
  // Viscosity: neighbouring water moves together, as much as there's water on both sides to do it (a trace of water
  // ahead doesn't hold a sheet back).
  float hw = max(hn, 0.05);
  vec2 vn = min(sl.x, hw) * (Vl - vel) + min(sr.x, hw) * (Vr - vel) + min(su.x, hw) * (Vu - vel) + min(sd.x, hw) * (Vd - vel);
  vn /= hw;
  vel += uVisc * vn * step(1e-4, hn);
  vel.y += uG * uDt;
  vel -= uP * vec2(pinR * (sr.x - h) + pinL * (h - sl.x), sd.x - su.x) / (2.0 * uCell) * uDt;
  float held = texelFetch(uHeld, c, 0).r;
  float k = uK * (1.0 + uUneven * 1.6 * (held - 0.45));
  // Dry glass holds the water's edge back, more on some patches than others: the front fingers.
  k *= 1.0 + (1.0 - s0.w) * uUneven * uDry * smoothstep(0.3, 0.75, held);
  // The last streams, pouring alone, are held back more and more along their paths: they creep and linger.
  k *= 1.0 + slow;
  float he = max(hn, 0.03);
  vel /= 1.0 + max(k, 0.1 * uK) * uDt / (he * he);
  float sp = length(vel);
  if (sp > uVmax) vel *= uVmax / sp;
  // Pouring in along the top, unevenly, for a moment.
  if (c.y < 4 && uPour > 0.0) {
    float n = fbm(vec2(pos.x / uLobe + uSeed * 3.1, uT * 1.6));
    // in irregular surges, out of step across the width: they run down as rolling waves, broken up
    float surge = smoothstep(0.25, 0.8, fbm(vec2(pos.x / (uLobe * 0.6) + uSeed * 2.3, uT * 7.0)));
    // As it dies down, only where its streams still pour (uFlow, a row: each stream's depth in it over FLOW_MAX, 0
    // between them), and less deep. (It once blended towards the full pour by how much was still pouring: every step, so the sheet stayed
    // full until the pour stopped, and then all of it ran off at once.)
    float d = uStreams > 0.5 ? ${FLOW_MAX.toFixed(2)} * texelFetch(uFlow, ivec2(c.x, 0), 0).r : 1.0;
    float m = step(0.002, d);
    hn = mix(hn, uHin * uDeep * d * max(0.2, 1.0 + uUneven * 1.5 * (n - 0.5)) * (0.65 + 0.7 * surge), m);
    vel.y = max(vel.y, uVin * uDeep * d * m);
  }
  // Water too thin to run dries away towards the end.
  if (hn < 0.3) hn = max(0.0, hn - uEvap * uDt * (0.4 + 0.6 * noise(pos / 23.0 + uSeed)));
  float wet = max(s0.w, smoothstep(0.015, 0.06, hn));
  o = vec4(hn, vel, wet);
}`;

const SEED_FS = `#version 300 es
precision highp float;
out vec4 o;
void main() { o = vec4(0.0); }`;

// How strongly each part of the glass holds water back (patches about lobe px across, and smaller ones), made once.
const HELD_FS = `#version 300 es
precision highp float;
uniform float uCell, uLobe, uSeed;
out vec4 o;
${NOISE}
void main() {
  vec2 pos = gl_FragCoord.xy * uCell;
  o = vec4(0.65 * fbm(pos / uLobe + uSeed) + 0.35 * fbm(pos / (uLobe * 0.3) + uSeed * 1.7), 0.0, 0.0, 1.0);
}`;

// The wet mask as bytes, to hand to the 2D glass when the water's gone.
const MASK_FS = `#version 300 es
precision highp float;
uniform sampler2D uS;
out vec4 o;
void main() { float w = texelFetch(uS, ivec2(gl_FragCoord.xy), 0).w; o = vec4(w, w, w, 1.0); }`;

// A pattern that tiles (one repeat to a unit), made once into a texture: (height, its slope across, its slope down), the
// slopes per tile.
const tileFs = (surf: string) => `#version 300 es
precision highp float;
uniform float uN;
out vec4 o;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// Gradient noise, 0 … 1 about 0.5, repeating every P (value noise's slope is nil along its lattice lines: the scene seen
// through it showed a grid).
float dotG(vec2 i, vec2 f, float P) { float a = 6.2831853 * hash(mod(i, P)); return dot(vec2(cos(a), sin(a)), f); }
float noiseP(vec2 p, float P) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dotG(i, f, P), b = dotG(i + vec2(1.0, 0.0), f - vec2(1.0, 0.0), P);
  float c = dotG(i + vec2(0.0, 1.0), f - vec2(0.0, 1.0), P), d = dotG(i + 1.0, f - 1.0, P);
  return clamp(0.5 + 0.75 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y), 0.0, 1.0);
}
float ridge(vec2 p, float P) { return 1.0 - abs(2.0 * noiseP(p, P) - 1.0); }
${surf}
void main() {
  vec2 uv = gl_FragCoord.xy / uN;
  float e = 1.0 / uN;
  vec2 g = vec2(surf(uv + vec2(e, 0.0)) - surf(uv - vec2(e, 0.0)), surf(uv + vec2(0.0, e)) - surf(uv - vec2(0.0, e))) / (2.0 * e);
  o = vec4(surf(uv), g, 1.0);
}`;

// The running water's surface: crumpled and faceted (creased ridges at three sizes, warped). Drawn out across the flow and
// carried faster than the water, the same pattern makes the waves that run down a sheet of water.
const DETAIL_FS = tileFs(`float surf(vec2 uv) {
  vec2 w = vec2(noiseP(uv * 3.0, 3.0), noiseP(uv * 3.0 + 11.0, 3.0)) - 0.5;
  vec2 q = uv + 0.12 * w;
  return 0.5 * ridge(q * 5.0, 5.0) + 0.32 * ridge(q * 11.0 + 3.0, 11.0) + 0.18 * ridge(q * 23.0 + 7.0, 23.0);
}`);

// Its slower swell: smooth rounded humps at three sizes, warped.
const SWELL_FS = tileFs(`float surf(vec2 uv) {
  vec2 w = vec2(noiseP(uv * 2.0, 2.0), noiseP(uv * 2.0 + 5.0, 2.0)) - 0.5;
  vec2 q = uv + 0.18 * w;
  return 0.55 * noiseP(q * 3.0, 3.0) + 0.3 * noiseP(q * 6.0 + 2.0, 6.0) + 0.15 * noiseP(q * 12.0 + 9.0, 12.0);
}`);

const DRAW_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uS;
uniform sampler2D uTex;
uniform sampler2D uDet;
uniform sampler2D uSw;
uniform sampler2D uHold;
uniform vec2 uRes, uSim;
uniform vec4 uScene;
uniform float uT, uBend, uHi, uFoam, uCell, uSeed, uFade, uMaxLod, uDebug, uAir, uU, uSize, uSlow;
out vec4 o;
// How much each part of the surface bends the scene: the surges in the simulated sheet, its swell, the waves running down.
#define SURGE 8.0
#define SWELL 0.035
#define ROLL 0.011
// How much more a lingering stream's sides bend the scene (held back, it beads up).
#define BEAD 1.5
${NOISE}
vec4 S(vec2 p) { return texture(uS, p / uSim); }
// The film's thickness as drawn: what's too thin to run isn't seen.
float film(float h) { return h * smoothstep(0.12, 0.3, h); }

// A surface pattern (a tile) carried along at vel, L px a tile, drawn out along the way it goes by stretch (two phases
// of a flow map, crossfaded, so it moves with the water without stretching for ever): (height, its slope across the
// screen, its slope down it, per tile).
vec3 carried(sampler2D tex, vec2 p, vec2 vel, float L, float stretch, float seed) {
  float sp = length(vel);
  vec2 dir = sp > 1.0 ? vel / sp : vec2(0.0, 1.0);
  vec2 side = vec2(dir.y, -dir.x);
  const float T = 0.3;
  float f1 = fract(uT / T + seed * 0.29);
  float f2 = fract(f1 + 0.5);
  float w = abs(2.0 * f1 - 1.0);
  vec2 q1 = p - vel * f1 * T;
  vec2 q2 = p - vel * f2 * T;
  vec3 d1 = texture(tex, vec2(dot(q1, side), dot(q1, dir) / stretch) / L + seed).xyz;
  vec3 d2 = texture(tex, vec2(dot(q2, side), dot(q2, dir) / stretch) / L + seed + 0.43).xyz;
  vec3 d = mix(d1, d2, w);
  return vec3(d.x, d.y * side + d.z / stretch * dir);
}

void main() {
  vec2 p = vUv * uRes;
  vec4 s = S(p);
  float h = s.x, wet = s.w;
  vec2 vel = s.yz;
  if (uDebug > 0.5) { o = vec4(clamp(h / 3.0, 0.0, 1.0), clamp(length(vel) / 2500.0, 0.0, 1.0), wet * 0.5, 1.0); return; }
  float fh = film(h);
  if (wet < 0.002 && fh < 0.002) { o = vec4(0.0); return; }
  // The film's slope over a few px (its front a rounded ridge, not a step).
  const float E = 4.0;
  vec4 sR = S(p + vec2(E, 0.0)), sL = S(p - vec2(E, 0.0)), sD = S(p + vec2(0.0, E)), sU = S(p - vec2(0.0, E));
  float fr = film(sR.x), fl = film(sL.x), fd = film(sD.x), fu = film(sU.x);
  // Dry glass just beside (where the water's edge is advancing, not where it's draining away).
  float dryNear = 1.0 - min(min(sR.w, sL.w), min(sD.w, sU.w));
  vec2 Gf = vec2(fr - fl, fd - fu) / (2.0 * E);
  // Its edge from the thickness smoothed over those few px (the grid's cells don't show as steps).
  float soft = (fh * 2.0 + fr + fl + fd + fu) / 6.0;
  float sp = length(vel);
  // How fast it runs: window heights per crossing time.
  float su = sp / uU;
  // How much the glass holds it back here (the last streams, lingering: uSlow along their paths, uHold). Its surface is
  // drawn as it would run if it weren't held (it keeps its look as it creeps, rather than going smooth and unseen), and
  // held, it beads up: rounder, it bends the scene more at its sides (below).
  float held = uSlow * texture(uHold, vec2(p.x / uSim.x, 0.5)).r;
  float sLook = su * (1.0 + held);
  // The thickness over a wider span: the surges in the sheet as they come down (the scene through them shifts and
  // swells), inside the sheet only, clear of the front (its edge is the rounded front above). It's made 8 times what it
  // is (SURGE) to show: on the front's slopes that drew the front a second time behind it (the user, 2026-12-08:
  // "something like two waves"): where the span first lay all in water, about 25 px behind the edge, and on the back
  // of the ridge the front piles up into (some 40-80 px behind it, as steep as the front's face once made 8 times). So
  // it starts only where there's water 36 and 72 px away all round (36 too: a narrow gap between fingers).
  const float E2 = 18.0;
  float br = film(S(p + vec2(E2, 0.0)).x), bl = film(S(p - vec2(E2, 0.0)).x), bd = film(S(p + vec2(0.0, E2)).x), bu = film(S(p - vec2(0.0, E2)).x);
  float far = min(min(min(film(S(p + vec2(2.0 * E2, 0.0)).x), film(S(p - vec2(2.0 * E2, 0.0)).x)), min(film(S(p + vec2(0.0, 2.0 * E2)).x), film(S(p - vec2(0.0, 2.0 * E2)).x))),
                  min(min(film(S(p + vec2(4.0 * E2, 0.0)).x), film(S(p - vec2(4.0 * E2, 0.0)).x)), min(film(S(p + vec2(0.0, 4.0 * E2)).x), film(S(p - vec2(0.0, 4.0 * E2)).x))));
  vec2 Gb = smoothstep(0.6, 1.4, min(far, min(min(br, bl), min(bd, bu)))) * vec2(br - bl, bd - bu) / (2.0 * E2);
  // A sheet of water is never still: a slow swell carried down with it, and waves running down it faster than the water
  // (their crests across the flow), wherever it's thick enough, more so as it runs. Measured against the crossing time,
  // not in px/s, so slower water isn't left still and unseen; smaller and gentler in a small window.
  float waves = smoothstep(0.25, 1.0, h) * (0.45 + 0.55 * smoothstep(0.03, 0.4, sLook));
  vec2 Gw = vec2(0.0);
  if (waves > 0.0) {
    vec3 sw = carried(uSw, p, vel, 520.0 * uSize, 1.4, 0.2);
    vec3 rl = carried(uSw, p, vel * 2.0, 260.0 * uSize, 0.35, 0.5);
    Gw = waves * min(h, 2.0) * uSize * (SWELL * sw.yz + ROLL * rl.yz);
  }
  // Where it runs thick and fast its surface is broken up, in rougher and calmer patches: the scene through it crumpled
  // into shards.
  float rough = smoothstep(0.07, 1.15, sLook) * smoothstep(0.15, 0.9, h);
  vec2 Gd = vec2(0.0);
  if (rough > 0.0) {
    float patchy = smoothstep(0.3, 0.7, carried(uDet, p, vel, 1100.0, 1.6, 0.6).x);
    float amp = 0.45 * rough * min(h, 2.5) * (0.25 + 0.75 * patchy);
    Gd = amp * (carried(uDet, p, vel, 320.0, 2.0, 0.1).yz / 320.0 + 0.5 * carried(uDet, p, vel, 190.0, 3.0, 0.7).yz / 190.0);
  }
  vec2 G = Gf * (1.0 + BEAD * min(1.0, held)) + SURGE * Gb + Gw + Gd;
  float slope = length(G);
  // (fading to the washed glass at the very end, if any is left)
  float water = smoothstep(0.01, 0.24, soft) * uFade;
  // The pour's top edge, as it thins, eased out (no line along the window's top).
  water *= smoothstep(0.0, 10.0, p.y);
  // White streaks where it's poured in thick and fast (air in it), near the top, while it pours, carried with it.
  float milk = uFoam * uAir * smoothstep(1.6, 3.0, h) * smoothstep(0.83, 2.17, su) * (1.0 - smoothstep(0.1, 0.35, p.y / uRes.y));
  if (milk > 0.0) milk *= smoothstep(0.4, 0.8, carried(uDet, p, vel, 240.0, 3.0, 0.3).x);
  // The scene bent through the surface: by its slope, more through thicker water; blurred a little where it's milky or
  // steep, a touch where it's crumpled (clear water stays clear: the scene through it bent, not smeared).
  vec2 off = -G * uBend * (24.0 + 7.0 * min(h, 3.0));
  float lod = min(uMaxLod, milk * 1.5 + rough * 0.2 + smoothstep(0.4, 2.0, h) * 0.15 + min(slope, 1.0) * 0.3);
  vec2 sc = (p + off - uScene.xy) / uScene.zw;
  vec3 bent = textureLod(uTex, clamp(sc, vec2(0.001), vec2(0.999)), lod).rgb;
  vec3 clear = textureLod(uTex, clamp((p - uScene.xy) / uScene.zw, vec2(0.001), vec2(0.999)), 0.0).rgb;
  // Light leaves through steep edges (darker rims), and catches on the curves (highlights from above).
  // (not on the sheet's swell and waves: dark there reads as dirt on the glass)
  bent *= 1.0 - 0.45 * smoothstep(0.15, 0.8, length(G - 0.8 * Gw));
  // (the sheet's swell and waves catch the light more softly than its edges and crumples: a window, not a lake)
  vec2 Gl = G - 0.3 * Gw;
  vec3 n = normalize(vec3(-Gl * 1.6, 1.0));
  vec3 hv = normalize(normalize(vec3(-0.25, -0.75, 0.6)) + vec3(0.0, 0.0, 1.0));
  float spec = max(0.0, pow(max(dot(n, hv), 0.0), 50.0) - pow(hv.z, 50.0));
  bent += vec3(spec) * 0.7 * uHi;
  // Glints on running water: short streaks along the flow where finer ripples catch the light (in the lighting only:
  // the scene through the water isn't bent by them).
  float lit = max(rough, 0.3 * waves);
  if (lit > 0.05) {
    vec3 st = carried(uDet, p, vel, 60.0, 5.0, 0.9);
    vec3 nf = normalize(vec3(-(Gl * 1.6 + st.yz / 60.0 * 3.0 * lit * min(h, 2.0)), 1.0));
    float glint = max(0.0, pow(max(dot(nf, hv), 0.0), 140.0) - pow(hv.z, 140.0));
    bent += vec3(glint) * 1.2 * uHi * lit;
  }
  // A faint veil where it's thick, and while it runs (light scattered by the air in it): with Foam, as the air is (the
  // user, 2026-12-09, Foam and Highlights at 0: "they look more white and not transparent enough… i want water to look
  // mostly transparent and clear"; as it was from Foam 0.5).
  bent = mix(bent, vec3(0.86, 0.89, 0.92), min(1.0, 2.0 * uFoam) * (0.04 * smoothstep(0.4, 2.0, h) + 0.03 * rough));
  float lum = dot(bent, vec3(0.299, 0.587, 0.114));
  bent = mix(bent, vec3(0.85, 0.88, 0.92) * (0.65 + 0.45 * lum), clamp(milk, 0.0, 0.5));
  vec3 col = mix(clear, bent, water);
  // The water's edge on dry glass: a fine dark line (light bent away at the curve where it meets the glass).
  col *= 1.0 - 0.3 * water * (1.0 - water) * 4.0 * dryNear;
  float a = max(wet, water);
  o = vec4(min(col, vec3(1.0)) * a, a);
}`;

export function createWaterSim(
  host: HTMLElement,
  scene: HTMLCanvasElement | HTMLImageElement,
  opts: { seed: number; tune: SplashTune; sceneBox: () => { x: number; y: number; w: number; h: number }; debug?: { view?: boolean; ten?: number; visc?: number; dry?: number; pin?: number } },
): WaterSim | null {
  const W = host.clientWidth;
  const H = host.clientHeight;
  const sw = scene instanceof HTMLImageElement ? scene.naturalWidth : scene.width;
  const sh = scene instanceof HTMLImageElement ? scene.naturalHeight : scene.height;
  if (!W || !H || !sw || !sh) return null;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.dataset.splash = "";
  canvas.className = "pointer-events-none absolute inset-0 h-full w-full";
  // Drawn at up to 2 px a CSS px (1.5 on phones: their GPUs, and moving water hides the difference).
  const q = Math.min(window.matchMedia("(pointer: coarse)").matches ? 1.5 : 2, window.devicePixelRatio || 1);
  canvas.width = Math.round(W * q);
  canvas.height = Math.round(H * q);
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl || !gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) {
    canvas.width = canvas.height = 0;
    return null;
  }
  let lost = false;
  let gone = false;
  canvas.addEventListener("webglcontextlost", () => (lost = true));
  const made: { programs: WebGLProgram[]; shaders: WebGLShader[]; textures: WebGLTexture[]; fbs: WebGLFramebuffer[]; bufs: WebGLBuffer[] } = { programs: [], shaders: [], textures: [], fbs: [], bufs: [] };
  const dispose = () => {
    if (gone) return;
    gone = true;
    if (!lost) {
      made.textures.forEach((t) => gl.deleteTexture(t));
      made.fbs.forEach((f) => gl.deleteFramebuffer(f));
      made.bufs.forEach((b) => gl.deleteBuffer(b));
      made.programs.forEach((p) => gl.deleteProgram(p));
      made.shaders.forEach((s) => gl.deleteShader(s));
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
    canvas.width = canvas.height = 0;
    canvas.remove();
  };
  const program = (fs: string) => {
    const one = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      made.shaders.push(s);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`splash shader: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const p = gl.createProgram()!;
    made.programs.push(p);
    gl.attachShader(p, one(gl.VERTEX_SHADER, QUAD_VS));
    gl.attachShader(p, one(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "aPos");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`splash program: ${gl.getProgramInfoLog(p)}`);
    const u = (name: string) => gl.getUniformLocation(p, name);
    return { p, u };
  };

  const t = opts.tune;
  // The grid: about 90 000 cells, 2 to 4 CSS px each.
  const cell = Math.min(4, Math.max(2, Math.round(Math.sqrt((W * H) / 90000))));
  const NX = Math.ceil(W / cell);
  const NY = Math.ceil(H / cell);
  // How deep the water pours in (cells' units): less than a bucketful (the user, 2026-12-07: "reduce the water amount").
  const HIN = 2.0;
  // When it pours, how fast it runs, when the film dries: all so the last of it is off the glass at secs + drain.
  const plan = runOff(t.secs, t.drain);
  const duration = plan.end;
  const lobe = lobeOf(t.lobe);
  let sim: ReturnType<typeof program>, seedP: ReturnType<typeof program>, heldP: ReturnType<typeof program>, draw: ReturnType<typeof program>, mask: ReturnType<typeof program>, detailP: ReturnType<typeof program>, swellP: ReturnType<typeof program>;
  try {
    sim = program(SIM_FS);
    seedP = program(SEED_FS);
    heldP = program(HELD_FS);
    draw = program(DRAW_FS);
    mask = program(MASK_FS);
    detailP = program(DETAIL_FS);
    swellP = program(SWELL_FS);
  } catch (e) {
    console.warn(e);
    dispose();
    return null;
  }
  const buf = gl.createBuffer()!;
  made.bufs.push(buf);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const tex = (w: number, h: number, internal: number, format: number, type: number, filter: number) => {
    const x = gl.createTexture()!;
    made.textures.push(x);
    gl.bindTexture(gl.TEXTURE_2D, x);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return x;
  };
  const fbo = (x: WebGLTexture) => {
    const f = gl.createFramebuffer()!;
    made.fbs.push(f);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0);
    return f;
  };
  const state = [0, 1].map(() => tex(NX, NY, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR));
  const fbs = state.map(fbo);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    dispose();
    return null;
  }
  for (const f of fbs) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.viewport(0, 0, NX, NY);
    gl.useProgram(seedP.p);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  const seed = (opts.seed % 1000) / 7.3;
  const heldTex = tex(NX, NY, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST);
  // Where its streams pour as it dies down: a row, the stream's depth in it (a cell whose middle is in one), else 0.
  const flowTex = tex(NX, 1, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.NEAREST);
  const flow = new Uint8Array(NX);
  const streams = pourStreams(W, opts.seed);
  const lastN = lastCount(W);
  // Where the glass holds the last streams back as they linger: a row, 255 along their paths, easing off 8 px beyond.
  const holdTex = tex(NX, 1, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.LINEAR);
  {
    const row = new Uint8Array(NX);
    const cols = lastColumns(streams, W, plan);
    for (let i = 0; i < NX; i++) {
      const x = (i + 0.5) * cell;
      let v = 0;
      for (const c of cols) v = Math.max(v, Math.min(1, Math.max(0, 1 - (Math.abs(x - c.x) - c.half) / 8)));
      row[i] = Math.round(255 * v);
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NX, 1, gl.RED, gl.UNSIGNED_BYTE, row);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo(heldTex));
  gl.viewport(0, 0, NX, NY);
  gl.useProgram(heldP.p);
  gl.uniform1f(heldP.u("uCell"), cell);
  gl.uniform1f(heldP.u("uLobe"), lobe);
  gl.uniform1f(heldP.u("uSeed"), seed);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  // The running water's surface patterns, each one tile that repeats.
  const tile = (pr: ReturnType<typeof program>, n: number) => {
    const x = tex(n, n, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo(x));
    gl.viewport(0, 0, n, n);
    gl.useProgram(pr.p);
    gl.uniform1f(pr.u("uN"), n);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return x;
  };
  const detailTex = tile(detailP, 512);
  const swellTex = tile(swellP, 256);
  // The scene behind the glass, with its smaller copies (blur where the water's rough).
  const sceneTex = tex(sw, sh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
  gl.bindTexture(gl.TEXTURE_2D, sceneTex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, scene);
  } catch {
    dispose();
    return null;
  }
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const maxLod = Math.max(0, Math.floor(Math.log2(Math.max(sw, sh))) - 3);

  let cur = 0;
  let simT = 0;
  gl.useProgram(sim.p);
  gl.uniform2f(sim.u("uN"), NX, NY);
  gl.uniform1f(sim.u("uCell"), cell);
  gl.uniform1f(sim.u("uHin"), HIN);
  gl.uniform1f(sim.u("uVin"), 0.35 * H / t.secs);
  gl.uniform1f(sim.u("uUneven"), t.uneven);
  gl.uniform1f(sim.u("uLobe"), lobe);
  gl.uniform1f(sim.u("uSeed"), seed);
  gl.uniform1i(sim.u("uS"), 0);
  gl.uniform1i(sim.u("uHeld"), 2);
  gl.uniform1i(sim.u("uFlow"), 4);
  gl.uniform1i(sim.u("uHold"), 5);
  const dbg = opts.debug ?? {};
  gl.uniform1f(sim.u("uTen"), dbg.ten ?? 0.06);
  gl.uniform1f(sim.u("uVisc"), dbg.visc ?? 0.06);
  gl.uniform1f(sim.u("uDry"), dbg.dry ?? 14);
  // Gravity and drag, from the crossing time: the front crosses the window in about `secs`; water as deep as it pours in
  // runs at most about 6 window heights per crossing time, thinner water far slower (h^2), the thinnest hardly at all.
  // The step grows with the crossing time over 1.5 s, so the water takes as many steps to cross however slowly it goes:
  // tension and viscosity act per step, and half floats can't hold the tiny change a step makes to a slow sheet's speed
  // (at 5 s the front stalled halfway down, at 3 s it took 3.7 s).
  const dt = DT * Math.max(1, t.secs / 1.5);
  const g = (4.0 * H) / (t.secs * t.secs);
  gl.uniform1f(sim.u("uG"), g);
  gl.uniform1f(sim.u("uK"), (g * HIN * HIN) / ((6.1 * H) / t.secs));
  gl.uniform1f(sim.u("uP"), 900 * (g / 1250));
  gl.uniform1f(sim.u("uDt"), dt);
  gl.uniform1f(sim.u("uVmax"), (0.65 * cell) / dt);
  const evap = 0.02 * Math.min(1, 1.5 / t.secs);
  // The streams, drawn into their row: again every 1/120 s while it dies down.
  let flowT = -Infinity;
  const pourFlow = (pour: number) => {
    flow.fill(0);
    for (const s of pourStreamsAt(streams, W, pour, simT, keepAt(plan, simT, streams.length, lastN), lastAt(plan, simT))) {
      const a = Math.max(0, Math.ceil((s.x - s.w / 2) / cell - 0.5));
      const b = Math.min(NX - 1, Math.floor((s.x + s.w / 2) / cell - 0.5));
      const v = Math.round((255 * s.d) / FLOW_MAX);
      for (let i = a; i <= b; i++) flow[i] = Math.max(flow[i], v);
    }
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, flowTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NX, 1, gl.RED, gl.UNSIGNED_BYTE, flow);
  };
  const step = () => {
    const pour = pourAt(plan, simT);
    const streaming = pour > 0 && pour < 1;
    if (streaming && simT - flowT >= 1 / 120) {
      flowT = simT;
      pourFlow(pour);
    }
    gl.uniform1f(sim.u("uT"), simT);
    gl.uniform1f(sim.u("uPour"), pour);
    gl.uniform1f(sim.u("uStreams"), streaming ? 1 : 0);
    gl.uniform1f(sim.u("uSlow"), t.linger * slowAt(plan, simT));
    gl.uniform1f(sim.u("uPin"), (dbg.pin ?? 1) * Math.min(1, Math.max(0, (simT - plan.pourFull) / (0.1 * t.secs))));
    gl.uniform1f(sim.u("uDeep"), pourDepth(pour));
    gl.uniform1f(sim.u("uEvap"), evap + dryAt(plan, simT));
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, holdTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, heldTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, state[cur]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbs[1 - cur]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    cur = 1 - cur;
    simT += dt;
  };

  host.appendChild(canvas);
  return {
    duration,
    advance: (to) => {
      if (gone || lost) return;
      gl.useProgram(sim.p);
      gl.viewport(0, 0, NX, NY);
      for (let n = 0; simT + dt <= to && n < MAX_STEPS; n++) step();
    },
    draw: () => {
      if (gone || lost) return;
      const b = opts.sceneBox();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(draw.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, state[cur]);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, sceneTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, detailTex);
      gl.uniform1i(draw.u("uS"), 0);
      gl.uniform1i(draw.u("uTex"), 1);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, swellTex);
      gl.uniform1i(draw.u("uDet"), 2);
      gl.uniform1i(draw.u("uSw"), 3);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, holdTex);
      gl.uniform1i(draw.u("uHold"), 5);
      gl.uniform2f(draw.u("uRes"), W, H);
      gl.uniform2f(draw.u("uSim"), NX * cell, NY * cell);
      gl.uniform4f(draw.u("uScene"), b.x, b.y, b.w || 1, b.h || 1);
      gl.uniform1f(draw.u("uT"), simT);
      gl.uniform1f(draw.u("uU"), H / t.secs);
      // (a phone's window is small: the same waves would bend its cover far more, for its size, than a desktop's)
      gl.uniform1f(draw.u("uSize"), Math.sqrt(Math.min(1, Math.max(0.3, Math.min(W, H) / 900))));
      gl.uniform1f(draw.u("uBend"), t.bend);
      gl.uniform1f(draw.u("uHi"), t.highlights);
      gl.uniform1f(draw.u("uFoam"), t.foam);
      gl.uniform1f(draw.u("uCell"), cell);
      gl.uniform1f(draw.u("uSeed"), seed);
      gl.uniform1f(draw.u("uMaxLod"), maxLod);
      gl.uniform1f(draw.u("uFade"), fadeAt(plan, simT));
      gl.uniform1f(draw.u("uSlow"), t.linger * slowAt(plan, simT));
      // (air in the water while it pours hard)
      gl.uniform1f(draw.u("uAir"), Math.min(1, Math.max(0, (pourAt(plan, simT) - 1 / 3) * 1.5)));
      gl.uniform1f(draw.u("uDebug"), dbg.view ? 1 : 0);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.activeTexture(gl.TEXTURE0);
    },
    wetMask: () => {
      if (gone || lost) return null;
      const out = tex(NX, NY, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST);
      fbo(out);
      gl.viewport(0, 0, NX, NY);
      gl.useProgram(mask.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, state[cur]);
      gl.uniform1i(mask.u("uS"), 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const px = new Uint8Array(NX * NY * 4);
      gl.readPixels(0, 0, NX, NY, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const data = new Uint8Array(NX * NY);
      for (let i = 0; i < NX * NY; i++) data[i] = px[i * 4];
      return { data, w: NX, h: NY, cell };
    },
    dispose,
  };
}
