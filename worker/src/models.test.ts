/**
 * Spec 070 (FR-X02): the AI model engine's routes, with R2 and fal.ai faked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from './index';
import { appOf, findGlbUrl } from './models';

const ORIGIN = 'https://leonidas47dario.github.io';
const base: Env = {
  DEXIE_DATABASE_URL: 'https://zblsiza99.dexie.cloud',
  R2_BUCKET: 'fish2tank-media-uat',
  R2_ACCOUNT_ID: 'acct123',
  ALLOWED_ORIGINS: ORIGIN,
  ENVIRONMENT: 'uat',
  R2_ACCESS_KEY_ID: 'k',
  R2_SECRET_ACCESS_KEY: 's',
  APP_BASE_URL: 'https://leonidas47dario.github.io/Fish2tank/uat/',
};
const withKey: Env = { ...base, FAL_KEY: 'fal-test', MODEL_DAILY_LIMIT: '2' };

const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0]);
let r2: Map<string, Uint8Array | string>;
let falCalls: string[];
let falStatus: string;
let seq = 0;

function r2Path(url: string) { return decodeURIComponent(new URL(url).pathname.replace('/fish2tank-media-uat/', '')); }

beforeEach(() => {
  r2 = new Map();
  falCalls = [];
  falStatus = 'IN_PROGRESS';
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const url = req.url;
    if (url.endsWith('/token/validate')) {
      return Response.json({ valid: true, claims: { sub: 'ryan@example.com', aud: [base.DEXIE_DATABASE_URL], exp: Math.floor(Date.now() / 1000) + 3600 } });
    }
    if (url.includes('.r2.cloudflarestorage.com')) {
      const key = r2Path(url);
      if (req.method === 'HEAD') return new Response(null, { status: r2.has(key) ? 200 : 404 });
      if (req.method === 'PUT') { r2.set(key, new Uint8Array(await req.arrayBuffer())); return new Response(null, { status: 200 }); }
      const v = r2.get(key);
      return v === undefined ? new Response(null, { status: 404 }) : new Response(v);
    }
    if (url.startsWith('https://queue.fal.run/')) {
      falCalls.push(`${req.method} ${url}`);
      if (req.method === 'POST') return Response.json({ request_id: 'req-12345678' });
      if (url.endsWith('/status')) return Response.json({ status: falStatus });
      return Response.json({ model_mesh: { url: 'https://cdn.fal.media/out/fish.glb', content_type: 'model/gltf-binary' } });
    }
    if (url === 'https://cdn.fal.media/out/fish.glb') return new Response(GLB);
    return new Response('unexpected', { status: 500 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

function post(route: string, body: unknown, token: string | null = `t-${++seq}`) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Origin: ORIGIN };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`https://worker.example${route}`, { method: 'POST', headers, body: JSON.stringify(body) });
}

const PHOTO = 'users/ryan%40example.com/blob_fish';

describe('model engine routes', () => {
  it('refuses an anonymous caller', async () => {
    const res = await worker.fetch(post('/model/start', { blobKey: 'blob_fish' }, null), withKey);
    expect(res.status).toBe(401);
  });

  it('is off, and says so, without a fal key', async () => {
    const res = await worker.fetch(post('/model/start', { blobKey: 'blob_fish' }), base);
    expect(res.status).toBe(503);
    expect(falCalls).toHaveLength(0);
  });

  it('refuses an engine that is not on the list', async () => {
    const res = await worker.fetch(post('/model/start', { blobKey: 'blob_fish', engine: 'fal-ai/anything' }), withKey);
    expect(res.status).toBe(400);
    expect(falCalls).toHaveLength(0);
  });

  it('never calls fal for a photo the caller has not uploaded', async () => {
    const res = await worker.fetch(post('/model/start', { blobKey: 'blob_fish' }), withKey);
    expect(res.status).toBe(404);
    expect(falCalls).toHaveLength(0);
  });

  it('queues, reports progress, then stores and serves the model', async () => {
    r2.set(decodeURIComponent(PHOTO), 'jpeg');
    const start = await worker.fetch(post('/model/start', { blobKey: 'blob_fish' }), withKey);
    expect(start.status).toBe(202);
    expect(falCalls[0]).toBe('POST https://queue.fal.run/fal-ai/trellis');

    const working = await (await worker.fetch(post('/model/status', { blobKey: 'blob_fish' }), withKey)).json() as Record<string, unknown>;
    expect(working.status).toBe('working');

    falStatus = 'COMPLETED';
    const done = await (await worker.fetch(post('/model/status', { blobKey: 'blob_fish' }), withKey)).json() as Record<string, unknown>;
    expect(done.status).toBe('ready');
    expect(r2.has('users/ryan@example.com/models/blob_fish.trellis.glb')).toBe(true);

    // A second request costs nothing.
    falCalls = [];
    const again = await (await worker.fetch(post('/model/start', { blobKey: 'blob_fish' }), withKey)).json() as Record<string, unknown>;
    expect(again.status).toBe('ready');
    expect(again.cached).toBe(true);
    expect(falCalls).toHaveLength(0);
  });

  it('stops at the daily cap', async () => {
    for (const k of ['a1', 'a2', 'a3']) r2.set(`users/ryan@example.com/blob_${k}`, 'jpeg');
    expect((await worker.fetch(post('/model/start', { blobKey: 'blob_a1' }), withKey)).status).toBe(202);
    expect((await worker.fetch(post('/model/start', { blobKey: 'blob_a2' }), withKey)).status).toBe(202);
    expect((await worker.fetch(post('/model/start', { blobKey: 'blob_a3' }), withKey)).status).toBe(429);
  });
});

describe('helpers', () => {
  it('drops the endpoint subpath for status URLs', () => {
    expect(appOf('fal-ai/hunyuan3d-v3/image-to-3d')).toBe('fal-ai/hunyuan3d-v3');
    expect(appOf('fal-ai/trellis')).toBe('fal-ai/trellis');
  });

  it('finds the GLB wherever a model puts it', () => {
    expect(findGlbUrl({ model_glb: { url: 'https://x/y.glb' }, thumbnail: { url: 'https://x/t.png' } })).toBe('https://x/y.glb');
    expect(findGlbUrl({ a: [{ url: 'https://x/m', content_type: 'model/gltf-binary' }] })).toBe('https://x/m');
    expect(findGlbUrl({ image: { url: 'https://x/t.png' } })).toBeUndefined();
  });
});
