/**
 * Shader features added to three.js's own materials (spec 071).
 *
 * Rather than writing whole shaders, the engine keeps three's physically based
 * materials (lighting, shadows, fog, tone mapping) and splices in what water
 * needs: a swimming wave, swaying plants, and caustics. Each feature is a
 * handful of GLSL lines inserted at a named chunk.
 */
import * as THREE from 'three';
import { CAUSTICS, TANK, WATER } from './config';

export type Uniforms = Record<string, THREE.IUniform>;

/** Shared by every material: scene time in seconds. */
export const GLOBAL: Uniforms = { uTime: { value: 0 } };

/**
 * Water's colour loss with distance, for every material at once.
 * three's own fog only blends toward a colour; real water also absorbs red
 * first, so a fish loses its reds before it fades.
 */
let fogPatched = false;
export function patchFog() {
  if (fogPatched) return;
  fogPatched = true;
  const [r, g, b] = WATER.absorb;
  THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  vec3 aqAbsorb = exp( - vec3( ${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)} ) * vFogDepth );
  gl_FragColor.rgb = mix( gl_FragColor.rgb * aqAbsorb, fogColor, fogFactor );
#endif
`;
}

const SWIM_PARS = /* glsl */ `
uniform float uBeat;
uniform float uPhase;
uniform float uAmp;
uniform float uWave;
uniform float uExp;
uniform float uBase;
uniform float uTurn;
uniform float uNoseX;
uniform float uLen;
float aqLat( float x ) {
  float s = clamp( ( uNoseX - x ) / uLen, 0.0, 1.0 );
  float env = uBase + ( 1.0 - uBase ) * pow( s, uExp );
  float ph = 6.28318 * s / uWave - uBeat + uPhase;
  return uAmp * uLen * env * sin( ph ) + uTurn * uLen * s * s;
}
`;

const CAUSTIC_PARS_V = /* glsl */ `
varying vec3 vAqWorld;
`;
const CAUSTIC_WORLD = /* glsl */ `
{
  vec4 aqW = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    aqW = instanceMatrix * aqW;
  #endif
  vAqWorld = ( modelMatrix * aqW ).xyz;
}
`;
const CAUSTIC_PARS_F = /* glsl */ `
uniform float uTime;
varying vec3 vAqWorld;
// The widely used iterative water-caustic pattern (after joltz0r, Shadertoy).
float aqCaustic( vec2 p, float t ) {
  vec2 i = p;
  float c = 1.0;
  float inten = 0.005;
  for ( int n = 0; n < 4; n++ ) {
    float tt = t * ( 1.0 - ( 3.5 / float( n + 1 ) ) );
    i = p + vec2( cos( tt - i.x ) + sin( tt + i.y ), sin( tt - i.y ) + cos( tt + i.x ) );
    c += 1.0 / length( vec2( p.x / ( sin( i.x + tt ) / inten ), p.y / ( cos( i.y + tt ) / inten ) ) );
  }
  c /= 4.0;
  c = 1.17 - pow( c, 1.4 );
  return pow( abs( c ), 8.0 );
}
`;
const causticLight = (k: number) => /* glsl */ `
{
  vec3 aqUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
  float aqFacing = clamp( dot( normal, aqUp ) * 0.8 + 0.2, 0.0, 1.0 );
  float aqDepth = exp( - ( ${TANK.height.toFixed(1)} - vAqWorld.y ) * 0.03 );
  vec2 aqP = vAqWorld.xz * ${CAUSTICS.scale.toFixed(3)};
  float aqC = aqCaustic( mod( aqP, 6.28318 ) - 250.0, uTime * ${CAUSTICS.speed.toFixed(3)} );
  reflectedLight.directDiffuse += diffuseColor.rgb * min( aqC, 2.0 ) * ${(CAUSTICS.strength * k).toFixed(3)} * aqFacing * aqDepth;
}
`;

const SWAY_PARS = /* glsl */ `
uniform float uTime;
attribute float aBend;
`;
const SWAY = /* glsl */ `
{
  vec3 aqRoot = vec3( 0.0 );
  #ifdef USE_INSTANCING
    aqRoot = instanceMatrix[3].xyz;
  #endif
  float aqK = aBend * aBend;
  float aqPh = uTime * 0.7 + aqRoot.x * 0.15 + aqRoot.z * 0.11;
  transformed.x += aqK * ( sin( aqPh ) * 1.6 + sin( aqPh * 2.3 + 1.3 ) * 0.5 );
  transformed.z += aqK * ( cos( aqPh * 0.8 + 0.4 ) * 1.1 );
}
`;

export interface Features {
  swim?: Uniforms;
  /** Caustic strength, as a share of CAUSTICS.strength (1 for the bed, less on fish). */
  caustics?: number;
  sway?: boolean;
}

/** Splice the requested features into a three.js material. */
export function patch<M extends THREE.Material>(material: M, f: Features): M {
  const key = `aq:${f.swim ? 's' : ''}${f.caustics ? `c${f.caustics}` : ''}${f.sway ? 'w' : ''}`;
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader) => {
    if (f.swim) Object.assign(shader.uniforms, f.swim);
    if (f.caustics || f.sway) shader.uniforms.uTime = GLOBAL.uTime!;

    let vs = shader.vertexShader;
    let fs = shader.fragmentShader;
    const pars = [f.swim ? SWIM_PARS : '', f.caustics ? CAUSTIC_PARS_V : '', f.sway ? SWAY_PARS : ''].join('\n');
    vs = vs.replace('#include <common>', `#include <common>\n${pars}`);
    if (f.swim) {
      vs = vs.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
{
  float aqE = 0.02 * uLen;
  float aqD = ( aqLat( position.x + aqE ) - aqLat( position.x - aqE ) ) / ( 2.0 * aqE );
  objectNormal = normalize( vec3( objectNormal.x - aqD * objectNormal.z, objectNormal.y, objectNormal.z ) );
}`);
      vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed.z += aqLat( position.x );`);
    }
    if (f.sway) vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}`);
    if (f.caustics) {
      vs = vs.replace('#include <project_vertex>', `#include <project_vertex>\n${CAUSTIC_WORLD}`);
      fs = fs.replace('#include <common>', `#include <common>\n${CAUSTIC_PARS_F}`);
      fs = fs.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${causticLight(f.caustics)}`);
    }
    shader.vertexShader = vs;
    shader.fragmentShader = fs;
  };
  return material;
}

/** Per-fish swim uniforms, shared by that fish's body, fins, eyes and shadow. */
export function swimUniforms(init: {
  amp: number; wave: number; exp: number; base: number; noseX: number; len: number; phase: number;
}): Uniforms {
  return {
    uBeat: { value: 0 },
    uPhase: { value: init.phase },
    uAmp: { value: init.amp },
    uWave: { value: init.wave },
    uExp: { value: init.exp },
    uBase: { value: init.base },
    uTurn: { value: 0 },
    uNoseX: { value: init.noseX },
    uLen: { value: init.len },
  };
}
