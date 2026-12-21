# 069 — The tank is a gallery

## What was asked

> Set Northern star: The app feels like a game, one that's exciting and cool to
> showcase; the tank is a gallery, one that's fansy and beautify, easy to
> showcase (showcase mode), the user would feel like they are inside the tank
> and with the fish swimming through; Task: Let's upgrade the look and feel of
> this app so it's next gen; Success when: a team of subagent critics signs off
> on the app, how would you design the team? Boundary: do not remove essential
> core functionalities. When done, push it into the UAT branch and have me
> review.

## The problem

The Drawer redesign (`design/README.md`) made the app honest and fast. It did
not make it something you would hand to a guest. Measured on the smoke fixture
at 390×844:

- The tank screen — the one screen that exists to be shown off — opens on a
  back button, a name in body type, four grey stat boxes and a bar chart. The
  fish start 600px down. Nothing on it moves.
- Every surface is the same flat `#0e1a22` rectangle with a 1px border. The
  app reads as a settings panel with fish photos in it.
- There is no way to *present* a tank: no full-screen view, nothing that keeps
  the screen awake, nothing that works on a TV or a tablet propped by the tank.

The North Star is the opposite on every count: a game, a gallery, a place you
are inside.

## In scope

1. **Showcase mode** (new, claims **FR-G01**). A full-screen, immersive scene
   of one tank: deep-water light, god rays, caustics on a sand bed, swaying
   plants, rising bubbles and drifting particles, and the tank's residents
   swimming through it in three parallax depth planes.
   - Each fish swims **in the band of the water column its species actually
     uses** (`waterZone`: top / mid / bottom; "all" or unrecorded roams the
     whole height). The scene is drawn from the data, not decorated over it.
   - A holding of 6 draws up to 3 swimmers, never more than it has; the total
     is capped for frame rate. No decorative fish are added — every fish on
     screen is one the keeper owns (P6: never invent).
   - Tap a fish for its **gallery placard** (name, binomial, how many, where it
     swims, temperament — each only when recorded). A **gallery tour** cycles
     the placard through every resident on its own, for a screen left running.
   - Pointer / device tilt moves the depth planes against each other, which is
     what makes it read as *inside* rather than *in front of*.
   - Chrome fades after idle; full-screen and screen wake-lock where the
     browser offers them; Esc / back / close always exit.
   - Available to the owner **and** on the public shared page — the guest is
     the person this exists for.
2. **The aquarium window** (claims **FR-G02**). The top of a tank screen (owner
   and shared) is a live, smaller render of the same scene with the tank's
   name and headline numbers over it, and the way into showcase mode.
3. **Next-gen shell** (claims **NFR-G01**): an ambient ocean backdrop behind
   every screen (light shafts, slow caustics, marine snow), glass surfaces,
   a glowing primary, a display face (Unbounded, self-hosted, OFL) for titles
   and headline numbers, a floating dock nav, a collection-progress HUD on
   Home, and press/hover "juice" on every pressable. All values are tokens.
4. **Motion safety.** Every animation added here stops under both the OS
   reduced-motion setting and the in-app toggle (FR-R04), which the existing
   blanket rule already enforces; the showcase additionally holds its fish
   still and drops the rAF loop.

## Out of scope

- Information architecture: no route removed, no nav item renamed, no field
  removed. Editing, filters, charts, sharing, Who-lived-here and the
  coverage caveat on the value stat all stay exactly where they work today.
- Cut-out fish (background removal). Portraits are photographs with their own
  backgrounds; they are framed in an elliptical lens, not segmented.
- Sound design. `ui/sound.ts` is untouched.
- The two light territories get every new token with a value that works on
  them, but the art direction is tuned for Midnight Aquarium.

## Acceptance criteria

- `npm run typecheck`, `npm test` and `npm run build` pass.
- Every existing route renders without a page error on the smoke fixture.
- `src/ui/**` gains no colour, radius, spacing or duration literal.
- A tank with identified residents shows them swimming in the hero and in
  showcase mode, each within its recorded water-column band.
- Showcase mode opens from the tank screen and from a shared tank, and closes
  with the close button and with Esc.
- With reduced motion on, nothing in the shell or the scene animates.
- **The critic panel signs off** (below).

## The critic panel

Success is defined as sign-off by a team of independent subagent critics. Each
is given the North Star, this spec, the diff, and before/after screenshots
taken by a script at 390×844 and 1280×800, and must answer **SIGN-OFF** or
**BLOCK** with a numbered must-fix list. Any BLOCK sends the work back; the
loop ends only when all five sign off in the same round.

| Critic | Owns | Blocks when |
|---|---|---|
| **Art Director** | Next-gen visual quality, cohesion, hierarchy, type, "AI-template" tells | It looks like a restyled settings app, or two screens disagree on the system |
| **Game-Feel Designer** | Juice, motion, reward, the "I want to show this" moment | Interactions feel dead, or the showcase is a slideshow rather than a place |
| **Gallery Curator** | Showcase mode as an exhibit: placard, tour, guest flow, TV/tablet use | A guest could not run it unaided, or the fish are props rather than the exhibit |
| **Accessibility & Motion Safety** | WCAG contrast on glass, focus, tap targets, reduced motion, NFR-06 | Any text under AA on its real surface, or anything moving after "reduce motion" |
| **Core-Function Guardian** | Regressions, P6 honesty, token rule, performance | An essential function is gone or harder to reach, a number is invented, or the catalog/showcase drops frames |

Why these five: the North Star has three adjectives (game, gallery, inside)
and each gets an owner who can only be satisfied by that quality; the
boundary ("do not remove essential core functionalities") and the project's
own non-negotiables (P6, the token contract, NFR-06) get two owners whose job
is to say no. A panel of only taste critics would sign off on a beautiful
regression.

### Panel record

Each round below is a full review by all five critics of one build. Scores
are each critic's own, out of 10. The critics' scripts and evidence lived
in the session scratchpad and are not committed; what they found is here.

| Round | Build | Art | Game-feel | Curator | A11y | Guardian | What blocked, and the fix |
|---|---|---|---|---|---|---|---|
| 1 | `38634c0` | BLOCK | BLOCK | BLOCK | BLOCK | BLOCK | Tank name over a fish at 1.6:1 (glass title plate); Tab escaped the dialog (every other child of `<body>` inert, Tab wraps); showcase closed itself when the page behind re-rendered (history effect no longer depends on `onClose`); a developer comment rendered as text on the shared page; ambient animation cost the catalog half its frame rate (only near snow animates). |
| 2 | `08f32ad` | 8 | 8 | BLOCK | 8 | 8 | Esc during the tour could not leave the showcase: the first Esc now stops the tour and clears the placard, the second exits. |
| 3 | `0c6b2fc` | 8 | BLOCK | 8 | 8 | 8 | The Art Director's edge-strip note led to a real bug: parallax never reached the planes (`.aqscene` pinned `--look-x/y` to 0). Once fixed, tilt pushed the spotlit fish under the placard on a phone: the spotlit fish now cancels its plane's parallax, and the clearance counts the lens scale. |
| 4 | `12507ba` | 8 | 8 | 8 | 8 | 8 | No block. The Guardian's token-rule note (easing, placard margins and showcase timings named in `src/ui`) was taken up before shipping: they now read `--ease-rise`, `--space-3/5`, `--showcase-idle` and `--showcase-dwell`. |
| 5 | `786e397` | 8 | 8 | 8 | 8 | 8 | **All five sign off on the build that ships.** No block, no new must-fix. |

Known and accepted, not blocking: showcase at 1280×800 measured 30–45 fps in
headless Chromium with no GPU (55–60 at phone size); it needs a look on a
real tablet or TV before promotion to production. Fins and tails are still
flat shapes; Tanks-list cards still show a placeholder glyph; ambient motion
has no one-tap pause in the showcase (Settings → Reduce motion stops it). Closing a showcase that was
opened from the Tanks list leaves focus on `<body>`, because the opener's
screen is no longer mounted (WCAG 2.4.3 weakness, not a trap); it should land
on the tank screen's Showcase button instead.

## Alternatives rejected

- **A WebGL / three.js scene.** Heavier by an order of magnitude on a PWA
  whose bundle is already 4.5 MB, and unnecessary: three parallax planes of
  transformed DOM nodes run at frame rate on a phone for the fish counts real
  tanks have.
- **Decorative schools of generic fish for atmosphere.** Livelier, and a lie:
  a guest would count fish the keeper does not own. Atmosphere comes from
  light, water and plants only.
- **Showcase as its own route.** Linkable, but the shared page has no router
  state to keep and the owner's back stack already returns to the tank; an
  overlay with Esc/back handling serves both callers identically.

## Requirements touched

FR-G01, FR-G02, NFR-G01 (new). Touches FR-R04 (reduced motion), NFR-06
(non-colour cues), P6 (never invent), PRD 7.3 (token contract), spec 023/025
(shared page renders the same viewer).
