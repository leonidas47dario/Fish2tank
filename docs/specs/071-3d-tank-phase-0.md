# 071 — The 3D tank, phase 0: a prototype to judge

## What was asked

> I didn't like the tank showcase, everything else is okay. […] Then for the show case functionality, how can we reimagine it so that the gallery experience is enhanced? How can we design and build a 3D engine that lets the fish swim in a ultra realistic environment?

The answer proposed four phases. Phase 0 was a prototype, *one realistic tank and three body shapes, viewable on your phone*, with the decision point *does this look good enough to continue?* The reply:

> Yes go ahead and build phase 0

## The problem

The spec 069 showcase moved **photographs** around: rectangles at 480px, each carrying its own gravel, glass or studio background. They were feathered at the edges and slid across a CSS gradient. No styling makes a photo look like a living fish. Before spending phases 1–3 on a 3D engine, the cheap question has to be answered first: **can this app's own data drive 3D fish that look real?** Answering it means building one tank, putting it on the keeper's phone, and letting the keeper say yes or no.

## What phase 0 builds

A lab page at `#/lab/3d`, lazy-loaded, so nothing else in the app pays for it.

**Environment.** three.js, in WebGL2:
- **Water.** Colour is absorbed per channel with distance (red goes first), with in-scattered haze.
- **Light.** Animated caustics on the sand, rocks, plants and fish, and slanting light shafts from the surface.
- **The tank.** A rippled sand bed, rocks and driftwood, swaying vallisneria-style plants, drifting particles, a bubbling air stone, and the surface seen from below.
- **Rendering.** Shadows from fish on the sand, ACES tone mapping, bloom and a vignette.

**Fish.** Four species from the keeper's 75G list, in three body types:

| Body type | Species | Swims |
|---|---|---|
| Slim, schooling | Pinktail Chalceus | Carangiform: tail-driven, in a school |
| Deep-bodied | Super Red Severum, Kissing Gourami | Subcarangiform: slower, more body |
| Eel | Tire Track Eel | Anguilliform: a wave travels the whole body; stays near the bottom |

Each fish is built from its catalog portrait like this:
1. **Cut-out (offline).** `scripts/fish3d/cutout.py` removes the photo's background and writes `public/fish3d/<speciesId>.webp`.
2. **Body (in the browser).** The cut-out's silhouette, read column by column, becomes a lofted 3D body. Its thickness comes from the body type. The photo is wrapped onto both flanks, fitted column by column, so the photographed body lands exactly on the 3D body. A clear, glossy cornea over the eye the photo already shows, and a scale bump from the photo's own detail, add depth. (A 3D pupil was tried. It doubled the photographed eye and looked goggle-eyed, so it was dropped.)
3. **Fins (generated).** Background removal drops translucent fins, so fins are translucent membranes with rays, tinted from the photo. Shapes come from the body type plus a per-species setting.
4. **Motion.** The swim is a travelling wave in the vertex shader, its form set by the body type, so no animation is hand-authored. Tail-beat frequency follows speed.

**Behaviour.** Fish steer by wander, a soft-walled tank, separation, and schooling for schooling species. Each species keeps to the band of the water column its catalog record names (`waterZone`). Fish bank on turns.

**Gallery prototype.**
- Drag to look around. When idle, the camera drifts slowly.
- Tap a fish and the camera follows it, with a placard: name, binomial, and the portrait's credit and licence.

**Honesty.**
- Each fish's length is its catalog adult size, at one unit per inch.
- The tank is labelled a *prototype tank*, 96 × 48 × 30 in. That is exhibit size, not the keeper's tank, so no claim is made about what lives where. (72 × 24 × 24 was planned. A 36 in eel can't turn in 24 in of depth, so the tank grew rather than the fish shrinking.)
- The eel's body depth comes from its body type (7.5% of body length), not from its photo. Its portrait is foreshortened, and its outline read about 30% as deep as it is long. The photo still provides the skin.
- A species with no adult size in the catalog is left out of the tank, never drawn at a guessed length.
- Photo credits are shown, as CC BY and CC BY-SA require. The cut-outs are derivatives and carry the same licences.

**Performance.**
- Quality tiers (pixel ratio, shadows, bloom) are chosen automatically from the frame time and can be overridden.
- A frame-rate readout is available, so the keeper can report real numbers. This environment has no GPU.

**Reduced motion.** The scene opens paused, with a play button.

## Out of scope (later phases)

- Rendering the keeper's own tanks and all of their species. That needs automatic fitting from any portrait, plus a fallback for a portrait that is missing or bad (phase 1).
- Replacing the spec 069 showcase (phase 1, after this gate).
- The Species Hall (phase 2) and per-species model upgrades (phase 3).
- Higher-resolution textures. Every portrait was downloaded from a much larger Wikimedia original (for example 3488 px for the gourami), but only the 480 px copy is in the repo, and this environment cannot reach Wikimedia. Phase 1's pipeline should take the originals.

## Acceptance criteria

1. `#/lab/3d` renders the scene with all four species swimming, on desktop Chromium (headless, software GL) with no page errors.
2. The three.js code is in its own lazy chunk. The main bundle grows by less than 2 KB gzipped, measured.
3. Tapping a fish follows it and shows its placard with the credit. Tapping empty water releases it.
4. Under reduced motion the scene opens paused.
5. `tsc`, vitest (including new tests for the pure steering and profile maths) and the build pass.
6. **The real criterion is the keeper's verdict on their phone.** I can't measure that here.

## Alternatives rejected

- **Write the renderer from scratch.** That means months of work to reach what three.js does already, which costs about 200 KB gzipped (measured: core 106 KB + module 92 KB), loaded only on this page.
- **Image-to-3D models now.** They need GPU compute and services outside this environment, and they're unproven on 480 px photos. That's phase 3.
- **Inflate the cut-out directly** (thickness from the silhouette's distance field). It was tried on the four cut-outs: background removal drops translucent fins, so the result was fin-less blobs. That's why fins are generated instead.
- **Use the photo as a flat card in 3D.** That's the spec 069 problem in a 3D scene.

## Requirements touched

FR-G01 (showcase mode) is to be superseded after this gate. NFR-06 (reduced motion) is honoured. P6: nothing invented; sizes and zones come from the catalog, and the tank is labelled as a prototype. This spec claims **FR-G03, the 3D aquarium engine**. Phase 0 is a prototype; the requirement is only "built" once phase 1 ships.

## Build record

Measured on the commit that ships this spec:

- **Main bundle:** 719,816 → 720,366 bytes gzipped (`gzip -9` of the `index-*.js` chunk, `origin/uat` against this branch). That is +550 bytes, the lazy route stub and the extra CSS.
- **Lab chunks:** the `AquariumEngine` chunk is 638,622 bytes, 163.81 kB gzipped as Vite reports it, and includes three.js. The `Lab3D` page is 6,214 bytes. Both load only at `#/lab/3d`.
- **Assets:** the four cut-outs and profiles in `public/fish3d/` total 55,683 bytes.
- **Frame rate:** about 10 fps in headless Chromium on SwiftShader (software GL, no GPU), where auto quality stepped down to *medium*. That says nothing about a phone. The readout is on screen so the keeper can report a real number.
- **Tests:** 8 new tests in `src/aquarium3d/aquarium3d.test.ts`. They cover seeded determinism, every fish staying inside the tank, zone bands holding, schools staying tighter than loners, the climb limit, every cast member having a profile and a catalog adult size, and body shape at catalog length.

Tuning done from screenshots before shipping:
- Water absorption was cut about 4× after the first render turned every fish teal. Red was gone within 5 ft.
- The background was set to the fog colour, so the far sand dissolves into it instead of ending at a line.
- Caustics on fish were cut to 30% of the bed's.
- Rock normals were merged, so rocks read as rock, not facets.
- Light shafts were feathered on all sides and kept below the surface.
