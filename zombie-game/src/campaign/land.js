// The ground and the water of a chapter in the country (src/campaign/levels/c2-willow.js): bare earth instead of a
// town's slabs, and ponds, a canal and a ditch that show the sky. The level world (src/campaign/levelworld.js)
// makes both for a level whose dress has `land`, lays them, and gives them back with the chapter.
//
// The water has no picture and no second look at the scene: it is black, and works out for each of its points what
// a mirror there would show of the few things that shine at night: the sky down to its edge, the moon, the
// light over the threshing ground, the lamps, and the sheet itself, bright beyond the wall. Small waves pull
// all of that down into streaks. What it asks is asked of the sky's own numbers and of the film's one light
// (src/campaign/filmlook.js), so that it goes dark in the same moment as they do.
import * as THREE from 'three';
import { makeCanvas, softBlob, toTexture } from '../world.js';
import { mulberry32 } from '../mathutil.js';
import { CLOTH } from './cloth.js';
import { paintEarth } from './fieldpaint.js';

const EARTH = 256;                     // points of the picture; it is `tile` metres of ground (the level's `land`)

/**
 * Earth: a picture that repeats, and the same picture again, much wider, that makes some of it lighter and some
 * darker, so that nobody sees it repeat. {material, dispose()}
 */
export function createEarth(anisotropy) {
  const canvas = makeCanvas(EARTH, EARTH);
  paintEarth(canvas.getContext('2d'), EARTH, mulberry32(77), softBlob);
  const map = toTexture(canvas, { repeat: true, anisotropy });
  const material = new THREE.MeshLambertMaterial({ map, vertexColors: true });
  material.name = 'level:earth';
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
\tfloat wide = texture2D( map, vMapUv * 0.083 + 0.31 ).g;
\tdiffuseColor.rgb *= 0.45 + wide * 2.1;`);
  };
  material.customProgramCacheKey = () => 'earth';
  return { material, dispose() { map.dispose(); material.dispose(); } };
}

const LAMPS = 3;                       // how many lamps the water shows

/**
 * The water of a chapter.
 * @param {object} o
 *   sky      the sky's uniforms {uHorizon, uZenith, uMoonDir, uMoonColor} (src/world.js), or null
 *   film     {value: THREE.Color}: the film's light as it is now, black in the dark
 *   sheet    {x, z}: where it hangs, or null
 *   lamps    [{x, y, z, head}]: lamps near the water; head: which of the level's lamps each is
 *   fog      the scene's fog {color, density}
 * @returns {{material: THREE.ShaderMaterial, step: Function, dispose: Function}} step(dt, heads): time goes on; a lamp that is out is out in the water too
 */
export function createWater({ sky, film, sheet, lamps, fog }) {
  const own = (v) => ({ value: v });
  const lamp = Array.from({ length: LAMPS }, (_, i) => (lamps[i] ? new THREE.Vector4(lamps[i].x, lamps[i].y, lamps[i].z, 1) : new THREE.Vector4(0, 1, 0, 0)));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uHorizon: (sky && sky.uHorizon) || own(new THREE.Color(0x141a22)), uZenith: (sky && sky.uZenith) || own(new THREE.Color(0x05070b)),
      uMoonDir: (sky && sky.uMoonDir) || own(new THREE.Vector3(0, 1, 0)), uMoonColor: (sky && sky.uMoonColor) || own(new THREE.Color(0)),
      uFilm: film, uTime: own(0), uLamps: own(lamp),
      uSheet: own(sheet ? new THREE.Vector4(sheet.x, sheet.z, CLOTH.w / 2 - CLOTH.border, 0) : new THREE.Vector4(0, 1e6, 0, 0)),
      uUp: own(new THREE.Vector2(CLOTH.y + CLOTH.border, CLOTH.y + CLOTH.h - CLOTH.border)),
      uFog: own(fog ? fog.color : new THREE.Color(0)), uThick: own(fog && fog.density ? fog.density : 0),
    },
    vertexShader: `varying vec3 vAt;
void main() { vec4 p = modelMatrix * vec4(position, 1.0); vAt = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    // path(): a small light in moving water: narrow from side to side, long toward whoever looks. Then: two long waves and two short ones,
    // the farther off, the less of them is left; the sky, and along its foot the dark of the far bank with everything that grows on it;
    // the moon; the fan of light over the threshing ground (filmlook.js draws it in the sky); the sheet, where the mirrored ray meets it,
    // and what the waves throw of it farther down, toward whoever looks (the wall before it is left out: by rights it would stand in the way until
    // fifty metres from it); and the lamps.
    fragmentShader: `uniform vec3 uHorizon, uZenith, uMoonDir, uMoonColor, uFilm, uFog;
uniform float uTime, uThick;
uniform vec2 uUp;
uniform vec4 uSheet, uLamps[${LAMPS}];
varying vec3 vAt;
float path(vec3 r, vec3 l, float across, float along) {
  vec2 a = normalize(r.xz);
  vec2 b = normalize(l.xz + 1e-5);
  float side = a.x * b.y - a.y * b.x;
  float up = r.y - l.y;
  return dot(a, b) > 0.0 ? exp(-side * side * across - up * up * along) : 0.0;
}
void main() {
  vec3 to = vAt - cameraPosition;
  float far = length(to);
  vec3 v = to / far;
  vec2 p = vAt.xz;
  float calm = 1.0 / (1.0 + far * 0.03);
  float a = dot(p, vec2(0.9, 2.3)) + uTime * 1.1;
  float b = dot(p, vec2(-1.7, 1.6)) + uTime * 0.9;
  float c = dot(p, vec2(6.1, 3.9)) - uTime * 2.3;
  float d = dot(p, vec2(-4.3, 8.7)) + uTime * 2.7;
  float gust = 0.55 + 0.45 * sin(p.x * 0.11 + uTime * 0.13) * sin(p.y * 0.09 - uTime * 0.1);
  vec2 n = (vec2(0.9, 2.3) * cos(a) + vec2(-1.7, 1.6) * cos(b)) * 0.0105 + (vec2(6.1, 3.9) * cos(c) + vec2(-4.3, 8.7) * cos(d)) * 0.0042 * calm;
  vec3 r = reflect(v, normalize(vec3(-n.x * gust, 1.0, -n.y * gust)));
  r.y = abs(r.y) + 0.002;
  vec3 seen = mix(uHorizon, uZenith, 1.0 - exp(-r.y * 3.2)) * (0.3 + 0.7 * smoothstep(0.015, 0.075, r.y));
  float moon = max(dot(r, uMoonDir), 0.0);
  seen += uMoonColor * (path(r, uMoonDir, 1100.0, 26.0) * 1.7 + pow(moon, 40.0) * 0.07 + pow(moon, 7.0) * 0.025);
  vec2 s = uSheet.xy - vAt.xz;
  float off = length(s);
  float ahead = dot(r.xz, s) / off;
  if (ahead > 0.0) {
    float side = (r.x * s.y - r.z * s.x) / off;
    float fan = clamp(1.0 - length(vec2(side / ahead * 1.63, r.y / ahead * 2.02)), 0.0, 1.0);
    seen += uFilm * fan * fan * 0.95;
  }
  if (r.z < -0.01 && uSheet.y < 1e5) {
    float t = s.y / r.z;
    vec2 hit = vec2(vAt.x + r.x * t - uSheet.x, vAt.y + r.y * t);
    float on = smoothstep(0.7, -0.7, abs(hit.x) - uSheet.z) * smoothstep(-0.35, 0.35, hit.y - uUp.x) * exp(-max(0.0, hit.y - uUp.y) * 0.16);
    seen += uFilm * on * 2.4;
  }
  for (int i = 0; i < ${LAMPS}; i++) {
    vec3 l = uLamps[i].xyz - vAt;
    float near = dot(l, l);
    seen += vec3(1.0, 0.62, 0.28) * uLamps[i].w * path(r, l / sqrt(near), 1500.0, 60.0) * 1.7 / (1.0 + near * 0.0008);
  }
  float up = 1.0 - max(-v.y, 0.0);
  float mirror = 0.10 + 0.90 * up * up * up * up;
  vec3 body = vec3(0.0045, 0.0085, 0.0075) + uHorizon * 0.05;
  vec3 col = mix(body, seen, mirror);
  float haze = 1.0 - exp(-uThick * uThick * far * far);
  gl_FragColor = vec4(mix(col, uFog, haze), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  material.name = 'level:water';
  return {
    material,
    step(dt, heads) {
      if (dt > 0) material.uniforms.uTime.value += dt;
      for (let i = 0; i < LAMPS && i < lamps.length; i++) { const h = heads[lamps[i].head]; lamp[i].w = h && !h.lit ? 0 : h ? h.flicker : 1; }
    },
    dispose() { material.dispose(); },
  };
}
