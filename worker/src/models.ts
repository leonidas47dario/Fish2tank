/**
 * The AI model engine - spec 070 (FR-X02).
 *
 * Turns a photo the caller has already uploaded into a textured 3D model
 * (GLB), using a hosted image-to-3D model on fal.ai. Two routes:
 *
 *   POST /model/start  { blobKey, engine }  -> ready (stored model) | queued
 *   POST /model/status { blobKey, engine }  -> working | ready | failed
 *
 * WHAT KEEPS THIS SAFE AND CHEAP
 *   - Only the caller's own photo: the key is built from the validated
 *     subject, exactly like the media routes, and must exist before fal is
 *     ever called.
 *   - Only allow-listed engines; the request names a short id, never a model.
 *   - The fal key is a Worker secret. Without it every call is a 503 and the
 *     app falls back to its on-device model.
 *   - A model is made once per photo and engine, then served from R2.
 *   - A daily per-account cap bounds the bill.
 *   - The fal request id is stored server-side at start; /status reads that,
 *     so nobody can attach someone else's job to their own prefix.
 */
import type { AwsClient } from 'aws4fetch';

export const ENGINES = {
  /** Microsoft TRELLIS (MIT). About $0.02 a model on fal.ai at time of writing. */
  trellis: { endpoint: 'fal-ai/trellis', input: { texture_size: '1024' } },
  /** Tencent Hunyuan3D v3: multi-view generation, then reconstruction. Dearer. */
  hunyuan3d: { endpoint: 'fal-ai/hunyuan3d-v3/image-to-3d', input: {} },
} as const;
export type EngineId = keyof typeof ENGINES;

/** Largest GLB accepted back from the model, bytes. */
const MAX_GLB_BYTES = 40 * 1024 * 1024;
const QUEUE = 'https://queue.fal.run';

export interface ModelDeps {
  aws: AwsClient;
  endpointFor: (key: string) => string;
  sub: string;
  falKey: string | undefined;
  dailyLimit: number;
  ttlSeconds: number;
  /** For tests. */
  now?: () => Date;
}

export interface ModelResult { status: number; body: Record<string, unknown> }

export function isEngine(value: unknown): value is EngineId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ENGINES, value);
}

/** `fal-ai/hunyuan3d-v3/image-to-3d` -> `fal-ai/hunyuan3d-v3`: status URLs drop the subpath. */
export function appOf(endpoint: string): string {
  return endpoint.split('/').slice(0, 2).join('/');
}

/** The first `.url` in a result that points at a GLB, wherever the model put it. */
export function findGlbUrl(result: unknown): string | undefined {
  const seen = new Set<unknown>();
  const walk = (v: unknown): string | undefined => {
    if (!v || typeof v !== 'object' || seen.has(v)) return undefined;
    seen.add(v);
    const o = v as Record<string, unknown>;
    if (typeof o.url === 'string' && o.url.startsWith('https://')) {
      const type = typeof o.content_type === 'string' ? o.content_type : '';
      const name = typeof o.file_name === 'string' ? o.file_name : '';
      if (/gltf-binary|glb/i.test(type) || /\.glb($|\?)/i.test(name) || /\.glb($|\?)/i.test(o.url)) return o.url;
    }
    for (const child of Object.values(o)) {
      const hit = walk(child);
      if (hit) return hit;
    }
    return undefined;
  };
  return walk(result);
}

const userKey = (sub: string, rest: string) => `users/${encodeURIComponent(sub)}/${rest}`;

async function signedGet(deps: ModelDeps, key: string): Promise<string> {
  const signed = await deps.aws.sign(
    new Request(`${deps.endpointFor(key)}?X-Amz-Expires=${deps.ttlSeconds}`, { method: 'GET' }),
    { aws: { signQuery: true } },
  );
  return signed.url;
}

async function exists(deps: ModelDeps, key: string): Promise<boolean> {
  const res = await deps.aws.fetch(deps.endpointFor(key), { method: 'HEAD' });
  return res.ok;
}

async function readJson<T>(deps: ModelDeps, key: string): Promise<T | undefined> {
  const res = await deps.aws.fetch(deps.endpointFor(key));
  if (!res.ok) return undefined;
  try { return (await res.json()) as T; } catch { return undefined; }
}

async function writeJson(deps: ModelDeps, key: string, value: unknown): Promise<void> {
  const res = await deps.aws.fetch(deps.endpointFor(key), {
    method: 'PUT', body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error(`write ${key} failed: ${res.status}`);
}

function keys(sub: string, blobKey: string, engine: EngineId, day: string) {
  return {
    photo: userKey(sub, blobKey),
    model: userKey(sub, `models/${blobKey}.${engine}.glb`),
    job: userKey(sub, `models/${blobKey}.${engine}.job.json`),
    quota: userKey(sub, `models/quota-${day}.json`),
  };
}

export async function startModel(deps: ModelDeps, blobKey: string, engine: EngineId): Promise<ModelResult> {
  if (!deps.falKey) return { status: 503, body: { error: 'model engine not configured' } };
  const day = (deps.now?.() ?? new Date()).toISOString().slice(0, 10);
  const k = keys(deps.sub, blobKey, engine, day);

  // Made before: serve it, and spend nothing.
  if (await exists(deps, k.model)) {
    return { status: 200, body: { status: 'ready', url: await signedGet(deps, k.model), cached: true } };
  }
  if (!(await exists(deps, k.photo))) return { status: 404, body: { error: 'no such photo' } };

  const quota = (await readJson<{ count: number }>(deps, k.quota)) ?? { count: 0 };
  if (quota.count >= deps.dailyLimit) {
    return { status: 429, body: { error: 'daily model limit reached', limit: deps.dailyLimit } };
  }

  const spec = ENGINES[engine];
  const submit = await fetch(`${QUEUE}/${spec.endpoint}`, {
    method: 'POST',
    headers: { Authorization: `Key ${deps.falKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...spec.input, image_url: await signedGet(deps, k.photo) }),
  });
  if (!submit.ok) {
    return { status: 502, body: { error: `model service refused the job: ${submit.status}` } };
  }
  const queued = (await submit.json()) as { request_id?: string };
  if (!queued.request_id || !/^[A-Za-z0-9-]{8,80}$/.test(queued.request_id)) {
    return { status: 502, body: { error: 'model service gave no request id' } };
  }
  await writeJson(deps, k.job, { requestId: queued.request_id, engine, startedAt: new Date().toISOString() });
  await writeJson(deps, k.quota, { count: quota.count + 1 });
  return { status: 202, body: { status: 'queued' } };
}

export async function modelStatus(deps: ModelDeps, blobKey: string, engine: EngineId): Promise<ModelResult> {
  if (!deps.falKey) return { status: 503, body: { error: 'model engine not configured' } };
  const k = keys(deps.sub, blobKey, engine, 'x');
  if (await exists(deps, k.model)) {
    return { status: 200, body: { status: 'ready', url: await signedGet(deps, k.model) } };
  }
  const job = await readJson<{ requestId: string }>(deps, k.job);
  if (!job) return { status: 404, body: { error: 'no job for this photo' } };

  const base = `${QUEUE}/${appOf(ENGINES[engine].endpoint)}/requests/${job.requestId}`;
  const auth = { Authorization: `Key ${deps.falKey}` };
  const st = await fetch(`${base}/status`, { headers: auth });
  if (!st.ok) return { status: 502, body: { error: `model service status failed: ${st.status}` } };
  const s = (await st.json()) as { status?: string; queue_position?: number; error?: string };
  if (s.error) return { status: 200, body: { status: 'failed', error: s.error } };
  if (s.status !== 'COMPLETED') {
    return { status: 200, body: { status: 'working', stage: s.status ?? 'unknown', queuePosition: s.queue_position ?? null } };
  }

  const res = await fetch(base, { headers: auth });
  if (!res.ok) return { status: 200, body: { status: 'failed', error: `result unavailable: ${res.status}` } };
  const glbUrl = findGlbUrl(await res.json());
  if (!glbUrl) return { status: 200, body: { status: 'failed', error: 'the model service returned no GLB' } };

  const file = await fetch(glbUrl);
  if (!file.ok) return { status: 200, body: { status: 'failed', error: `model download failed: ${file.status}` } };
  const bytes = new Uint8Array(await file.arrayBuffer());
  // "glTF" magic: refuse to store anything that is not a binary glTF.
  if (bytes.length < 12 || bytes.length > MAX_GLB_BYTES
    || bytes[0] !== 0x67 || bytes[1] !== 0x6c || bytes[2] !== 0x54 || bytes[3] !== 0x46) {
    return { status: 200, body: { status: 'failed', error: 'the model service returned something that is not a GLB' } };
  }
  const put = await deps.aws.fetch(deps.endpointFor(k.model), {
    method: 'PUT', body: bytes, headers: { 'Content-Type': 'model/gltf-binary' },
  });
  if (!put.ok || !(await exists(deps, k.model))) {
    return { status: 502, body: { error: 'model could not be stored' } };
  }
  return { status: 200, body: { status: 'ready', url: await signedGet(deps, k.model), bytes: bytes.length } };
}
