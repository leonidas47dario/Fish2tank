// Spec 070: make the demo's AI fish models with the same hosted model the
// Worker uses, and write them to src/demo/models/ as GLB.
//
//   FAL_KEY=... node scripts/generate-fish-models.mjs [engine] [only-id ...]
//
// engine: trellis (default, about $0.02 a model on fal.ai) or hunyuan3d.
// The photos are read from this repository's public raw URLs, which every
// model service can fetch. A model that already exists is skipped, so a
// re-run only pays for what is missing.
import { existsSync, writeFileSync } from 'node:fs';

const ENGINES = {
  trellis: { endpoint: 'fal-ai/trellis', input: { texture_size: '1024' } },
  hunyuan3d: { endpoint: 'fal-ai/hunyuan3d-v3/image-to-3d', input: {} },
};
const RAW = 'https://raw.githubusercontent.com/leonidas47dario/Fish2tank/claude/a-photo-that-swims/src/data/seed/assets';
const FISH = {
  'the-panther': 'the-panther.jpg',
  sp_neon_tetra: 'portraits/sp_neon_tetra.jpg',
  sp_danio_rerio: 'portraits/sp_danio_rerio.jpg',
  sp_symphysodon_aequifasciatus: 'portraits/sp_symphysodon_aequifasciatus.jpg',
  sp_botia_macracantha: 'portraits/sp_botia_macracantha.jpg',
  sp_betta: 'portraits/sp_betta.jpg',
  sp_amphiprion_ocellaris: 'portraits/sp_amphiprion_ocellaris.jpg',
  sp_acanthurus_guttatus: 'portraits/sp_acanthurus_guttatus.jpg',
  sp_astronotus_ocellatus: 'portraits/sp_astronotus_ocellatus.jpg',
  sp_paracheirodon_axelrodi: 'portraits/sp_paracheirodon_axelrodi.jpg',
  sp_corydoras_aeneus: 'portraits/sp_corydoras_aeneus.jpg',
};

const key = process.env.FAL_KEY;
if (!key) { console.error('Set FAL_KEY first.'); process.exit(1); }
const [engineArg, ...only] = process.argv.slice(2);
const engine = ENGINES[engineArg ?? 'trellis'] ? (engineArg ?? 'trellis') : 'trellis';
const spec = ENGINES[engine];
const app = spec.endpoint.split('/').slice(0, 2).join('/');
const auth = { Authorization: `Key ${key}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findGlb(v, seen = new Set()) {
  if (!v || typeof v !== 'object' || seen.has(v)) return undefined;
  seen.add(v);
  if (typeof v.url === 'string' && (/gltf-binary|glb/i.test(v.content_type ?? '') || /\.glb($|\?)/i.test(v.file_name ?? v.url))) return v.url;
  for (const c of Object.values(v)) { const hit = findGlb(c, seen); if (hit) return hit; }
  return undefined;
}

for (const [id, path] of Object.entries(FISH)) {
  if (only.length && !only.includes(id)) continue;
  const out = new URL(`../src/demo/models/${id}.glb`, import.meta.url);
  if (existsSync(out)) { console.log(`${id}: exists, skipped`); continue; }
  const submit = await fetch(`https://queue.fal.run/${spec.endpoint}`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...spec.input, image_url: `${RAW}/${path}` }),
  });
  if (!submit.ok) { console.error(`${id}: submit failed ${submit.status} ${await submit.text()}`); continue; }
  const { request_id } = await submit.json();
  process.stdout.write(`${id}: queued`);
  let status;
  for (let i = 0; i < 120; i++) {
    await sleep(3000);
    status = await (await fetch(`https://queue.fal.run/${app}/requests/${request_id}/status`, { headers: auth })).json();
    process.stdout.write('.');
    if (status.status === 'COMPLETED' || status.error) break;
  }
  if (status?.status !== 'COMPLETED') { console.error(`\n${id}: did not finish (${status?.error ?? status?.status})`); continue; }
  const result = await (await fetch(`https://queue.fal.run/${app}/requests/${request_id}`, { headers: auth })).json();
  const glbUrl = findGlb(result);
  if (!glbUrl) { console.error(`\n${id}: no GLB in the result`); continue; }
  const bytes = new Uint8Array(await (await fetch(glbUrl)).arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 4)) !== 'glTF') { console.error(`\n${id}: not a GLB`); continue; }
  writeFileSync(out, bytes);
  console.log(` saved ${(bytes.length / 1024).toFixed(0)} KB`);
}
