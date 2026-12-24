/**
 * The 3D exhibit tank (spec 071, FR-G03 phase 0).
 *
 * Owns the renderer, scene, camera and the loop. Loaded only from the lab
 * route, by dynamic import, so three.js never enters the main bundle.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BODY_PLANS } from './bodyPlans';
import { spawn, step, type Agent, type Bounds, type Group, type Zone } from './behaviour';
import { AUTO_QUALITY, CAMERA, LIGHT, POST, QUALITY, SAND_LEVEL, TANK, WATER, type QualityTier } from './config';
import { buildEnvironment, sandHeight } from './environment';
import { buildKit, makeFish, type FishAsset, type FishInstance, type FishKit } from './fishModel';
import { GLOBAL, patchFog } from './patch';
import type { CutoutProfile } from './profile';
import type { Species3D } from './species3d';

export interface CastMember {
  def: Species3D;
  /** From the catalog: never restated in the engine. */
  lengthIn: number;
  zone: Zone;
}

export interface EngineOptions {
  cast: CastMember[];
  reducedMotion: boolean;
  quality: QualityTier | 'auto';
  /** Where public/ is served from (import.meta.env.BASE_URL). */
  base: string;
  onSelect(speciesId: string | null, index: number): void;
  onStats(s: { fps: number; tier: QualityTier }): void;
}

export interface AquariumHandle {
  setPaused(paused: boolean): void;
  /** Follow the next or previous fish; 0 releases. */
  cycle(dir: 1 | -1 | 0): void;
  setQuality(q: QualityTier | 'auto'): void;
  dispose(): void;
}

const VIGNETTE = {
  uniforms: {
    tDiffuse: { value: null },
    uAmount: { value: POST.vignette },
    uGrain: { value: POST.grain },
    uTime: GLOBAL.uTime!,
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uAmount;
    uniform float uGrain;
    uniform float uTime;
    varying vec2 vUv;
    float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
    void main() {
      vec4 c = texture2D( tDiffuse, vUv );
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - uAmount * smoothstep( 0.18, 0.75, dot( d, d ) * 2.2 );
      c.rgb += ( h( vUv * 913.0 + fract( uTime ) * 71.0 ) - 0.5 ) * uGrain * c.rgb;
      gl_FragColor = c;
    }`,
};

async function loadAsset(member: CastMember, base: string): Promise<FishAsset> {
  const id = member.def.speciesId;
  const [profile, img] = await Promise.all([
    fetch(`${base}fish3d/${id}.json`).then((r) => {
      if (!r.ok) throw new Error(`fish3d/${id}.json: ${r.status}`);
      return r.json() as Promise<CutoutProfile>;
    }),
    new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error(`fish3d/${id}.webp failed to load`));
      i.src = `${base}fish3d/${id}.webp`;
    }),
  ]);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, c.width, c.height);
  const texture = new THREE.Texture(img);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return { def: member.def, profile, texture, pixels, lengthIn: member.lengthIn };
}

export async function createAquarium(container: HTMLElement, opts: EngineOptions): Promise<AquariumHandle> {
  patchFog();
  let tier: QualityTier = opts.quality === 'auto' ? 'high' : opts.quality;
  let auto = opts.quality === 'auto';

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY[tier].pixelRatio));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = POST.exposure;
  renderer.shadowMap.enabled = QUALITY[tier].shadows > 0;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // The background IS the far water, so distant sand dissolves into it
  // instead of ending at a line.
  scene.background = new THREE.Color(WATER.color);
  scene.fog = new THREE.FogExp2(WATER.color, WATER.fogDensity);

  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.5, 600);
  camera.position.set(...CAMERA.eye);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...CAMERA.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = CAMERA.minDistance;
  controls.maxDistance = CAMERA.maxDistance;
  controls.maxPolarAngle = Math.PI * 0.62;
  controls.minPolarAngle = Math.PI * 0.18;
  controls.enablePan = false;
  controls.autoRotateSpeed = CAMERA.driftSpeed * 4;
  controls.update();

  const hemi = new THREE.HemisphereLight(LIGHT.sky, LIGHT.ground, LIGHT.hemiIntensity);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(LIGHT.sun, LIGHT.sunIntensity);
  sun.position.set(...LIGHT.sunFrom);
  sun.target.position.set(0, 0, 0);
  scene.add(sun, sun.target);
  const applyShadows = () => {
    const size = QUALITY[tier].shadows;
    sun.castShadow = size > 0;
    renderer.shadowMap.enabled = size > 0;
    if (size > 0) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      const s = sun.shadow.camera;
      s.left = -TANK.length * 0.62; s.right = TANK.length * 0.62;
      s.top = TANK.depth * 0.8; s.bottom = -TANK.depth * 0.8;
      s.near = 10; s.far = 160;
      s.updateProjectionMatrix();
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 0.04;
      sun.shadow.radius = 4;
    }
  };
  applyShadows();

  const env = buildEnvironment({ shadows: true });
  scene.add(env.group);

  // Fish.
  const assets = await Promise.all(opts.cast.map((m) => loadAsset(m, opts.base)));
  const kits: FishKit[] = assets.map(buildKit);
  const groups: Group[] = opts.cast.map((m) => {
    const plan = BODY_PLANS[m.def.plan];
    return {
      length: m.lengthIn,
      zone: m.zone,
      school: m.def.school,
      cruise: plan.cruise * m.lengthIn,
      rests: m.def.plan === 'eel',
    };
  });
  const margin = 3;
  const bounds: Bounds = {
    minX: -TANK.length / 2 + margin, maxX: TANK.length / 2 - margin,
    minY: SAND_LEVEL + 2.5, maxY: TANK.height - 2.5,
    minZ: -TANK.depth / 2 + margin, maxZ: TANK.depth / 2 - margin,
  };
  const agents: Agent[] = spawn(groups, opts.cast.map((m) => m.def.count), bounds, 71);
  const fish: FishInstance[] = agents.map((a, i) => {
    const f = makeFish(kits[a.group]!, a.seed + i * 0.37, true);
    f.pickable.userData.index = i;
    scene.add(f.group);
    return f;
  });
  const beat = agents.map(() => 0);
  // Half the body depth of each species, so bottom fish rest ON the sand.
  const halfDepth = kits.map((k) => Math.max(...k.shape.rings.map((r) => r.h)));

  // Post-processing.
  const size = new THREE.Vector2();
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), POST.bloomStrength, POST.bloomRadius, POST.bloomThreshold);
  composer.addPass(bloom);
  const vignette = new ShaderPass(VIGNETTE);
  composer.addPass(vignette);
  composer.addPass(new OutputPass());

  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY[tier].pixelRatio));
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    camera.aspect = w / h;
    // On a portrait phone, widen the view so the tank's length still reads.
    camera.fov = w < h ? CAMERA.fov * 1.25 : CAMERA.fov;
    camera.updateProjectionMatrix();
    renderer.getSize(size);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  // Selection and follow.
  let selected = -1;
  const lastTarget = new THREE.Vector3();
  const select = (i: number) => {
    selected = i;
    if (i >= 0) lastTarget.copy(fish[i]!.group.position);
    opts.onSelect(i >= 0 ? opts.cast[agents[i]!.group]!.def.speciesId : null, i);
  };
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down: { x: number; y: number; t: number } | null = null;
  let lastInput = performance.now();
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; lastInput = performance.now(); };
  const onUp = (e: PointerEvent) => {
    lastInput = performance.now();
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 8) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    // A generous pick: the nearest fish to the ray, within a few inches.
    let best = -1, bestD = Infinity;
    fish.forEach((f, i) => {
      const len = opts.cast[agents[i]!.group]!.lengthIn;
      const d = ray.ray.distanceToPoint(f.group.position);
      const reach = Math.max(2.5, len * 0.45);
      if (d < reach && d / reach < bestD) { bestD = d / reach; best = i; }
    });
    select(best);
  };
  renderer.domElement.addEventListener('pointerdown', onDown);
  renderer.domElement.addEventListener('pointerup', onUp);
  const onWheel = () => { lastInput = performance.now(); };
  renderer.domElement.addEventListener('wheel', onWheel, { passive: true });

  let paused = opts.reducedMotion;
  let disposed = false;
  let raf = 0;
  let last = performance.now();
  let simTime = 0;
  let fpsFrames = 0, fpsTime = 0;
  const tmp = new THREE.Vector3();

  const setTier = (t: QualityTier) => {
    tier = t;
    applyShadows();
    bloom.enabled = QUALITY[tier].bloom;
    resize();
  };
  setTier(tier);

  const frame = (now: number) => {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const rawDt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const dt = paused ? 0 : rawDt;
    simTime += dt;
    GLOBAL.uTime!.value = simTime;

    if (dt > 0) {
      // Two sub-steps keep the steering stable on slow frames.
      step(agents, groups, bounds, dt / 2, simTime);
      step(agents, groups, bounds, dt / 2, simTime + dt / 2);
    }
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i]!;
      const f = fish[i]!;
      const g = groups[a.group]!;
      const plan = BODY_PLANS[opts.cast[a.group]!.def.plan];
      // Never inside the sand: lift to the bed plus half the body.
      const bed = sandHeight(a.pos.x, a.pos.z) + halfDepth[a.group]! * (g.rests ? 0.75 : 1.2);
      if (a.pos.y < bed) { a.pos.y = bed; if (a.vel.y < 0) a.vel.y = 0; }
      f.group.position.set(a.pos.x, a.pos.y, a.pos.z);
      const flat = Math.hypot(a.vel.x, a.vel.z);
      const yaw = Math.atan2(a.vel.z, a.vel.x);
      const pitch = Math.atan2(a.vel.y, Math.max(flat, 1e-3)) * (1 - a.rest);
      const bank = THREE.MathUtils.clamp(-a.turn * 0.25, -0.45, 0.45);
      f.group.rotation.set(bank, -yaw, pitch, 'YZX');
      // Tail beat follows speed: faster swimming, faster beats, bigger turns too.
      const speed = Math.hypot(flat, a.vel.y) / g.cruise;
      const effort = THREE.MathUtils.clamp(0.35 + speed * 0.75 + Math.abs(a.turn) * 0.4, 0.15, 2.2) * (1 - 0.85 * a.rest);
      beat[i] = beat[i]! + Math.PI * 2 * plan.swim.beatHz * effort * dt;
      f.uniforms.uBeat!.value = beat[i]!;
      f.uniforms.uAmp!.value = plan.swim.amplitude * THREE.MathUtils.clamp(0.55 + 0.45 * effort, 0.4, 1.3);
      f.uniforms.uTurn!.value = THREE.MathUtils.clamp(a.turn * 0.05, -0.12, 0.12);
      for (const p of f.paddles) {
        p.obj.rotation.y = p.side * (0.55 + Math.sin(simTime * 4 + a.seed) * 0.35 * p.flap);
      }
    }

    // Follow: move the orbit target with the fish, and the camera with it.
    if (selected >= 0) {
      const p = fish[selected]!.group.position;
      tmp.copy(p).sub(lastTarget);
      lastTarget.copy(p);
      camera.position.add(tmp);
      controls.target.lerp(p, Math.min(1, rawDt * 3));
      const dist = camera.position.distanceTo(controls.target);
      const want = Math.max(CAMERA.minDistance + 2, opts.cast[agents[selected]!.group]!.lengthIn * 2.4);
      if (dist > want * 1.05) camera.position.lerp(controls.target, Math.min(0.5, rawDt * 1.2 * (1 - want / dist)));
    }
    controls.autoRotate = selected < 0 && !paused && now - lastInput > CAMERA.idleSeconds * 1000;
    controls.update(rawDt);
    env.update(dt, camera);

    if (QUALITY[tier].bloom) composer.render(rawDt);
    else renderer.render(scene, camera);

    // FPS, and auto quality: step down once if frames are slow.
    fpsFrames++;
    fpsTime += rawDt;
    if (fpsTime >= AUTO_QUALITY.sampleSeconds) {
      const fps = fpsFrames / fpsTime;
      fpsFrames = 0;
      fpsTime = 0;
      if (auto && fps < AUTO_QUALITY.minFps && tier !== 'low') setTier(tier === 'high' ? 'medium' : 'low');
      opts.onStats({ fps, tier });
    }
  };
  raf = requestAnimationFrame(frame);

  return {
    setPaused(p) { paused = p; },
    cycle(dir) {
      if (dir === 0 || fish.length === 0) { select(-1); return; }
      select(((selected < 0 ? (dir > 0 ? -1 : 0) : selected) + dir + fish.length) % fish.length);
    },
    setQuality(q) {
      auto = q === 'auto';
      setTier(q === 'auto' ? 'high' : q);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      controls.dispose();
      env.dispose();
      for (const f of fish) {
        f.group.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.Material | undefined;
          m?.dispose();
        });
      }
      for (const k of kits) {
        k.body.dispose();
        k.fins.forEach((x) => x.geometry.dispose());
        k.paddles.forEach((x) => x.geometry.dispose());
        k.eyes.forEach((e) => e.dispose());
        k.asset.texture.dispose();
      }
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
