// Spec 069: the sandbox demo needs the catalog facts of a handful of species,
// not the 2.9 MB catalog. Copies those rows' swim-relevant fields VERBATIM
// from the generated mart, so the demo cannot drift into made-up facts.
// Run: node scripts/build-demo-facts.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const IDS = [
  'sp_jaguar_cichlid', 'sp_neon_tetra', 'sp_danio_rerio', 'sp_corydoras_aeneus',
  'sp_botia_macracantha', 'sp_betta', 'sp_amphiprion_ocellaris', 'sp_acanthurus_guttatus',
  'sp_astronotus_ocellatus', 'sp_symphysodon_aequifasciatus', 'sp_paracheirodon_axelrodi',
];
const catalog = JSON.parse(readFileSync(new URL('../src/data/seed/marts/catalog.json', import.meta.url)));
const byId = new Map(catalog.species.map((s) => [s.speciesId, s]));
const out = {};
for (const id of IDS) {
  const s = byId.get(id);
  if (!s) throw new Error(`${id} is not in the catalog`);
  out[id] = {
    commonName: s.commonName,
    waterZone: s.waterZone,
    adultSizeIn: s.adultSizeIn,
    social: s.difficulty?.find((d) => d.measure === 'social')?.word,
    tankBaseLengthIn: s.tankBaseLengthIn,
    tankBaseWidthIn: s.tankBaseWidthIn,
    // Same wording rule as portraitCredit() in src/data/catalog.ts.
    credit: s.portrait ? (s.portrait.artist ? `Photo: ${s.portrait.artist}, ${s.portrait.license ?? ''}` : `Photo: ${s.portrait.license ?? 'source not recorded'}`).replace(/, $/, '') : undefined,
  };
}
writeFileSync(new URL('../src/demo/demo-facts.json', import.meta.url), JSON.stringify({ builtFrom: catalog.builtAt, species: out }, null, 2) + '\n');
console.log(`wrote ${Object.keys(out).length} species`);
