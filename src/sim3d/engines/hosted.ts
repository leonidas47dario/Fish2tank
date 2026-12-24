/**
 * The AI model engine, client side - spec 070 (FR-X02).
 *
 * Uploads the photo to the caller's own media prefix, asks the Worker to make
 * a model of it, waits, and returns the GLB bytes. The Worker holds the
 * model-service key; this file never sees it.
 */
export type EngineId = 'trellis' | 'hunyuan3d';

export interface HostedEngineOptions {
  workerUrl: string;
  getAccessToken: () => string | undefined;
  fetchImpl?: typeof fetch;
  /** Milliseconds between status checks. */
  pollMs?: number;
  /** Give up after this long, milliseconds. */
  timeoutMs?: number;
}

export type Progress = (stage: 'uploading' | 'queued' | 'working' | 'downloading', detail?: string) => void;

/** Why the AI model could not be made, in words for the person, plus whether trying again could help. */
export class EngineError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); this.name = 'EngineError'; }
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function createHostedEngine(options: HostedEngineOptions) {
  const doFetch = options.fetchImpl ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
  const base = options.workerUrl.replace(/\/+$/, '');
  const pollMs = options.pollMs ?? 3000;
  const timeoutMs = options.timeoutMs ?? 5 * 60 * 1000;

  async function call(route: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    const token = options.getAccessToken();
    if (!token) throw new EngineError('Sign in to make AI models.', false);
    const res = await doFetch(`${base}${route}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    let json: Record<string, unknown> = {};
    try { json = (await res.json()) as Record<string, unknown>; } catch { /* empty body */ }
    return { status: res.status, json };
  }

  return {
    /** Photo in (JPEG or PNG), GLB bytes out. */
    async generate(photo: Blob, engine: EngineId = 'trellis', onProgress?: Progress): Promise<ArrayBuffer> {
      // Same photo, same key: the Worker then serves a model it already made.
      const blobKey = `sandbox_${(await sha256Hex(photo)).slice(0, 32)}`;
      onProgress?.('uploading');
      const put = await call('/presign/put', { blobKey });
      if (put.status !== 200 || typeof put.json.url !== 'string') {
        throw new EngineError('The photo could not be uploaded for the AI model.', put.status >= 500);
      }
      const up = await doFetch(put.json.url, { method: 'PUT', body: photo, headers: { 'Content-Type': photo.type || 'image/jpeg' } });
      if (!up.ok) throw new EngineError('The photo could not be uploaded for the AI model.', true);

      let out = await call('/model/start', { blobKey, engine });
      if (out.status === 503) throw new EngineError('AI models are not switched on for this app yet.', false);
      if (out.status === 429) throw new EngineError('Today\u2019s AI model allowance is used up. The quick model still works.', false);
      if (out.status >= 400) throw new EngineError(String(out.json.error ?? 'The AI model could not be started.'), out.status >= 500);

      const started = Date.now();
      while (out.json.status !== 'ready') {
        if (Date.now() - started > timeoutMs) throw new EngineError('The AI model is taking too long. Try again later.', true);
        onProgress?.(out.json.status === 'queued' ? 'queued' : 'working', typeof out.json.stage === 'string' ? out.json.stage : undefined);
        await new Promise((r) => setTimeout(r, pollMs));
        out = await call('/model/status', { blobKey, engine });
        if (out.json.status === 'failed') throw new EngineError(String(out.json.error ?? 'The AI model failed.'), true);
        if (out.status >= 400) throw new EngineError(String(out.json.error ?? 'The AI model failed.'), out.status >= 500);
      }
      onProgress?.('downloading');
      const file = await doFetch(String(out.json.url));
      if (!file.ok) throw new EngineError('The AI model could not be downloaded.', true);
      return file.arrayBuffer();
    },
  };
}

export type HostedEngine = ReturnType<typeof createHostedEngine>;
