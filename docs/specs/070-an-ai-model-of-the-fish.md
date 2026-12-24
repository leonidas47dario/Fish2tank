# 070 - An AI model of the fish

Follows spec 069 (a photo that swims). Same branch, `claude/a-photo-that-swims`.

## What was asked (verbatim)

> Some feedback: this is not bad for a first try.
>
> A couple of issues:
> • The fish, especially the bigger ones, kind of collide into each other. They shouldn't do that.
> • The 3D models look really gross. They don't look like real fish at all; the algorithm apparently is not that good.
>
> We need a dedicated engine. Use AI: why don't we create an engine that generates different angles of photos and then combines them? From one photo you generate a few more, and then you combine those into a 3D model.
>
> I bet there is other software we can piggyback on. Go look for packages: we don't need to create this from scratch. Borrow it, right? Steal like an artist. Look at how other people have done it. I'm sure people have already figured this out, so let's do it the smart way.

## The problems behind it

1. **Collisions.** Spec 069 kept fish apart with a centre-to-centre radius of
   0.6 x the two lengths, weighted like any other steering urge. Two long fish
   heading at each other could still overlap, because steering only *asks*.
2. **The models.** Silhouette inflation can only make a body whose cross
   section is an ellipse grown from the outline. It has no idea what the far
   side, the belly or the fins look like, so every fish comes out as a
   textured pillow. No amount of tuning fixes that; it is the method.

## What others do (the research)

Single-image-to-3D is a solved enough problem that we should not build it.
The working systems split it exactly as asked - imagine the other views, then
reconstruct:

| System | How | Licence | Where it runs |
|---|---|---|---|
| Zero123++ / InstantMesh | A diffusion model generates 6 consistent views; a large reconstruction model fuses them into a textured mesh | Apache-2.0 | GPU (~10 s) |
| Hunyuan3D 2 / 3 (Tencent) | Multi-view diffusion, then shape and texture models | Tencent community licence | GPU; hosted on fal.ai, about $0.30-0.60 a model |
| TRELLIS / TRELLIS.2 (Microsoft) | A 3D-native latent model trained on multi-view renders; outputs a GLB | MIT | GPU; hosted on fal.ai, about $0.02 a model |
| Stable Fast 3D, TripoSR | Feed-forward reconstruction from one view | Stability community / MIT | GPU, sub-second |

None of them runs in a phone browser: the weights are gigabytes and they want
a GPU. So the engine is a **hosted model behind our own Worker**, and the
on-device inflation from spec 069 stays as the offline fallback.

## In scope

1. **Bodies never pass through each other** (`behavior.ts`). Each fish is an
   ellipsoid (half a length long, a fifth of a length deep and wide).
   Steering keeps a body-to-body gap, looks ahead and steers round a fish in
   its path, and slows when blocked; a final constraint pass pushes any
   overlapping pair apart, the smaller fish further. Tested.
2. **A model engine seam** (`src/sim3d/engines/`). `quick` is spec 069's
   on-device inflation. `ai` asks the Worker for a GLB and turns it into the
   same swimmable geometry (`glb-fish.ts`: straighten, find the head, add the
   swimming wave's `along` attribute). The tank does not care which made it.
3. **Worker routes** `/model/start` and `/model/status` (authenticated, like
   the media routes). The photo is one the caller already uploaded to their
   own prefix. The Worker calls fal.ai's queue with a short-lived signed URL
   to it, stores the finished GLB at `users/{sub}/models/{blobKey}.{engine}.glb`
   and returns a signed URL. A fish costs once: a second request for the same
   photo and engine reads the stored model. The fal key is a Worker secret and
   never reaches the browser. A daily per-account cap (`MODEL_DAILY_LIMIT`)
   bounds the bill. With no key set, the routes answer 503 and the sandbox
   uses the quick model, saying so.
4. **Two engines, allow-listed**: `trellis` (fal-ai/trellis, default, cheap)
   and `hunyuan3d` (fal-ai/hunyuan3d-v3/image-to-3d, the multi-view pipeline,
   dearer). Nothing else can be named.
5. **Demo models**: `npm run models:demo` (needs `FAL_KEY`) generates GLBs for
   the demo's fish into `src/demo/models/`; the demo uses one where it exists
   and the quick model otherwise, and each fish's card says which.

## Out of scope

- Running a model on the device or in our own GPU box.
- Rigging (bones). The swim is a vertex-shader body wave along the length,
  as in spec 069, which works on any mesh.

## Decisions for Ryan, not made here

- Whether user photos may go to fal.ai (a third party) at all.
- Which fal account pays, and the daily cap.

## Acceptance criteria

- Over a simulated minute in a mixed tank, no two bodies overlap
  (`behavior.test.ts`), and cross-kind near-touches are rare.
- The Worker routes 401 an anonymous caller, 503 with no key, refuse an
  engine not on the list, never call fal for a photo the caller does not own,
  and serve a stored model without calling fal again (`worker` tests).
- A GLB of any orientation comes out one length long, head at +X, with an
  `along` attribute running 0 at the tail to 1 at the snout (tested with a
  synthetic mesh).

## Requirements touched

`FR-X01` (3D sandbox). New: `FR-X02` (AI model engine behind the Worker).
