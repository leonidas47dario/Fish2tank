# 069 - A photo that swims

## What was asked (verbatim)

> I'd like to build a fish simulator where the input is just an image of one
> fish, and then a 3D model of this fish is generated. This would allow the fish
> to swim according to its natural, realistic behaviors inside a 3D tank virtual
> environment sandbox. This will be an add-on feature to the existing
> fish-to-tank project. You can source pictures from that project.

> It should be a branch in fish2tank so that we can merge it later down the
> road. And I'd like to see some demos.

## The problem behind it

Every fish in the app is a flat photograph. The catalog knows where a fish
lives in the water column, how big it grows and whether it shoals, but nothing
lets a keeper *see* that: a tetra and a pleco look the same on a tile. A 3D
sandbox turns the facts the catalog already holds into motion you can watch,
and it does it from the one input every fish in the app already has - a photo.

## In scope

1. **Photo to model, in the browser, with no server and no ML download.**
   `src/sim3d/` turns one side-on photo into a textured, closed 3D mesh:
   - `segment.ts` - cuts the fish out of its background (iterative colour
     models seeded from the photo's border and centre, smoothed, largest
     connected region, holes filled). Pure function of the pixels.
   - `silhouette.ts` - straightens the fish to a horizontal axis, decides which
     end is the head (the tail end has the narrow peduncle then the fin flare),
     and computes a distance field from the outline.
   - `fish-mesh.ts` - "inflates" the outline into a body: thickness grows with
     distance from the edge, so the body is round and the fins come out thin,
     with no separate fin detection. Front and back share their rim vertices,
     so the mesh is closed. The photo is projected onto both flanks.
2. **Behaviour from catalog facts.** `traits.ts` maps a catalog species to swim
   traits; `behavior.ts` is a pure steering model (wander, water-zone keeping,
   wall avoidance, separation, schooling, burst-and-glide, bottom resting).
   - `waterZone` sets the band a fish keeps to. A fish with **no recorded
     zone** swims all levels and the sandbox *says* the zone is not recorded
     (P6) rather than placing it in a band that looks likely.
   - `adultSizeIn` sets the fish's size in the tank. With **no recorded size**
     the fish is drawn at a stated default and labelled as such (P6).
   - A `shoal` social word makes several copies school; `kept alone` and
     `in a pair` set copy count 1 and 2.
3. **The sandbox.** `/sandbox` (inside the account gate) - pick a catalog fish
   or upload a photo, see the cut-out and the model, flip head/tail if the
   guess is wrong, add it to the tank, add more. A "Swim in 3D" link on the
   species page opens the sandbox with that fish.
4. **A demo build** (`npm run demo:sandbox`) - a standalone page of five
   catalog fish swimming, built from the same modules, for review without an
   account.

## Out of scope (and why)

- **An ML segmenter or single-image 3D reconstruction model.** Better results
  on busy backgrounds, but a multi-megabyte download and a new network
  dependency for an offline-first PWA (NFR-02). `segment()` returns a mask and
  a confidence, so a model can replace it later behind the same signature.
- **Saving sandbox tanks.** The sandbox is a toy, not a record; nothing here
  writes to Dexie, so there is no migration and nothing to sync.
- **Species-specific swimming styles** (eel undulation, pectoral-fin rowing of
  wrasses, a pleco's suction-cup crawl). One carangiform body wave for every
  fish, scaled by size and speed. Listed as a follow-up.

## Numbers this introduces, and what they are

The swim speeds (body lengths per second), turn rates, tail-beat frequency and
the default 42% width-to-height body ratio are **animation parameters**, chosen
to look right, not measured facts about any species. They live in
`src/sim3d/traits.ts` and `src/sim3d/fish-mesh.ts`, never on a screen as data.

## Acceptance criteria

- A catalog portrait with a reasonably plain background produces a model whose
  outline follows the fish; the confidence flag drops to `low` when the cut-out
  covers almost nothing or almost everything, and the UI asks for a tighter
  crop instead of showing a blob as a fish.
- Over 60 simulated seconds no fish leaves the tank, schoolers stay within a
  few body lengths of their group, and a `bottom` fish spends most of its time
  in the lowest third (tested in `behavior.test.ts`).
- The mesh is closed (every edge is shared by two triangles) - tested.
- Nothing in `src/ui` gains a colour literal; scene colours live in
  `src/sim3d/scene.ts`, which is rendering code, not UI chrome.

## Alternatives rejected

- **A billboard (the flat photo on a plane that turns to face the camera).**
  Cheap, and it reads as a sticker the moment the camera moves.
- **A generic fish mesh with the photo wrapped on it.** Every fish would have
  the same body; a discus and a loach would be the same shape.
- **Calling a hosted image-to-3D API.** Sends user photos to a third party,
  costs money per fish, and does not work offline.

## Requirements touched

New: `FR-X01` (3D sandbox from a photo). Reads FR-C catalog facts; writes none.
