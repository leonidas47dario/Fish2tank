/**
 * Catalog row to the facts the sandbox swims by - spec 069 (FR-X01).
 *
 * Copies only what the catalog actually holds; a missing field stays missing
 * so `traitsFor` can say "not recorded" (P6).
 */
import type { CatalogSpecies } from '@/data/catalog';
import { socialWord, type SpeciesFacts } from './traits';

export function factsFromCatalog(row: CatalogSpecies): SpeciesFacts {
  const social = socialWord(row.difficulty);
  return {
    commonName: row.commonName,
    ...(row.waterZone ? { waterZone: row.waterZone } : {}),
    ...(typeof row.adultSizeIn === 'number' ? { adultSizeIn: row.adultSizeIn } : {}),
    ...(social ? { social } : {}),
  };
}
