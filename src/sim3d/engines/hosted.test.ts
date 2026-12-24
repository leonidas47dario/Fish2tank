/**
 * Spec 070: the client side of the AI model engine, against a fake Worker.
 */
import { describe, expect, it, vi } from 'vitest';
import { createHostedEngine, EngineError } from './hosted';

function fakeWorker(script: Record<string, Array<{ status: number; body: unknown }>>) {
  return vi.fn(async (url: string, _init?: RequestInit) => {
    const route = Object.keys(script).find((r) => url.endsWith(r));
    if (route) {
      const next = script[route]!.length > 1 ? script[route]!.shift()! : script[route]![0]!;
      return new Response(JSON.stringify(next.body), { status: next.status });
    }
    if (url.startsWith('https://r2/put')) return new Response(null, { status: 200 });
    if (url.startsWith('https://r2/model')) return new Response(new Uint8Array([0x67, 0x6c, 0x54, 0x46]));
    return new Response('?', { status: 500 });
  });
}

const photo = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });

describe('hosted engine', () => {
  it('uploads, waits, and returns the model', async () => {
    const fetchImpl = fakeWorker({
      '/presign/put': [{ status: 200, body: { url: 'https://r2/put' } }],
      '/model/start': [{ status: 202, body: { status: 'queued' } }],
      '/model/status': [{ status: 200, body: { status: 'working' } }, { status: 200, body: { status: 'ready', url: 'https://r2/model' } }],
    });
    const engine = createHostedEngine({ workerUrl: 'https://w', getAccessToken: () => 't', fetchImpl: fetchImpl as never, pollMs: 1 });
    const stages: string[] = [];
    const glb = await engine.generate(photo, 'trellis', (s) => stages.push(s));
    expect(new Uint8Array(glb)[0]).toBe(0x67);
    expect(stages).toContain('uploading');
    expect(stages.at(-1)).toBe('downloading');
  });

  it('says plainly when AI models are off, and does not offer a retry', async () => {
    const fetchImpl = fakeWorker({
      '/presign/put': [{ status: 200, body: { url: 'https://r2/put' } }],
      '/model/start': [{ status: 503, body: { error: 'model engine not configured' } }],
    });
    const engine = createHostedEngine({ workerUrl: 'https://w', getAccessToken: () => 't', fetchImpl: fetchImpl as never });
    const err = await engine.generate(photo).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EngineError);
    expect((err as EngineError).retryable).toBe(false);
  });

  it('needs a signed-in account', async () => {
    const engine = createHostedEngine({ workerUrl: 'https://w', getAccessToken: () => undefined, fetchImpl: vi.fn() as never });
    await expect(engine.generate(photo)).rejects.toThrow(/Sign in/);
  });
});
