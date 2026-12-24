/**
 * The 3D tank sandbox, inside the app - spec 069 (FR-X01).
 *
 * `/sandbox?species=<id>` opens it with that species already swimming, from
 * its catalog portrait and catalog facts; "Swim in 3D" on a species page links
 * here. Everything else lives in `ui/sandbox/SandboxView.tsx`, which the
 * standalone demo shares.
 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CATALOG, CATALOG_BY_SPECIES, portraitAsset, portraitCredit } from '@/data/catalog';
import { factsFromCatalog } from '@/sim3d/catalog-facts';
import { createHostedEngine } from '@/sim3d/engines/hosted';
import { MEDIA_WORKER_URL } from '@/build-info';
import { db } from '@/data/db';
import SandboxView, { type PresetFish } from '../sandbox/SandboxView';

export default function Sandbox() {
  const [params] = useSearchParams();
  const speciesId = params.get('species');

  const presets = useMemo<PresetFish[]>(() => {
    if (!speciesId) return [];
    const row = CATALOG_BY_SPECIES.get(speciesId);
    const src = portraitAsset(speciesId);
    if (!row || !src) return [];
    return [{
      id: row.speciesId,
      name: row.commonName,
      src,
      facts: factsFromCatalog(row),
      ...(row.portrait ? { credit: portraitCredit(row.portrait) } : {}),
    }];
  }, [speciesId]);

  // Spec 070: the AI engine lives behind the media Worker, so it exists only
  // in builds that have one. Whether the Worker has a model key is the
  // Worker's answer to give; the sandbox says so if it has none.
  const aiEngine = useMemo(() => (MEDIA_WORKER_URL
    ? createHostedEngine({
      workerUrl: MEDIA_WORKER_URL,
      getAccessToken: () => db.cloud.currentUser?.value?.accessToken,
    })
    : undefined), []);

  const findFacts = (query: string) => {
    const q = query.trim().toLowerCase();
    return CATALOG.species
      .filter((s) => (s.organismKind ?? 'fish') === 'fish'
        && (s.commonName.toLowerCase().includes(q) || s.scientificName?.toLowerCase().includes(q)))
      .slice(0, 6)
      .map((s) => ({ label: s.commonName, facts: factsFromCatalog(s) }));
  };

  return (
    <div className="stack">
      <header>
        <h1>3D tank</h1>
        <p className="muted small">A fish from one photo, swimming the way the catalog says it lives.</p>
      </header>
      <SandboxView
        presets={presets}
        tankNote="A 36 × 18 × 18 in tank, for trying fish out."
        findFacts={findFacts}
        {...(aiEngine ? { aiEngine } : {})}
      />
    </div>
  );
}
