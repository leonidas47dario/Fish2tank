# 070 — Encounters unlock species

## What was asked

> we should also start calling catch as encounters, the idea is that it unlocks new species rather than catches them.

(From the UAT review of spec 069. The same message rejected the showcase; that is a separate piece of work.)

## The problem

The app's own words disagree with what it does. Nothing is caught. You see a fish in a store, photograph it, and the first confirmed sighting **unlocks** the species in your catalog. The PRD already says so:
- Its tagline is "Catch the encounter".
- FR-R01: "Unlock a species on the first User Confirmed encounter".
- The data model calls each sighting an *encounter*.

The interface said "Catch", "Caught" and "Recent catches", which describes taking an animal, not meeting one.

## The words, decided once

| Thing | Was | Now |
|---|---|---|
| The act of photographing a fish you met (tab, screen, call to action) | Catch | **Encounter** (tab and screen: "Encounters") |
| A species badge on a card you have (met or kept) | Caught | **Unlocked** |
| Catalog filter: species you have confirmed in an encounter | Caught | **Encountered** |
| Catalog filter: species you have never had | Not yet | **Locked** |
| Home's collection ring | collected | **unlocked** |
| The first confirmed sighting of a species (reveal) | New species | **Species unlocked** |
| A repeat sighting of a species (reveal) | Caught again | **Met again** |
| One specimen's record | "this catch" | **this fish** / "this record" |
| A specimen with no name | Mystery Catch | **Mystery fish** |

**Why a specimen isn't called "an encounter":** one specimen already holds several *encounter chapters*, one per sighting (FR-R03). Calling the specimen itself an encounter would give us "encounters of an encounter". The model reads cleanly as: you have **encounters** with a **fish**, and the first confirmed one **unlocks** its **species**.

## In scope

- Every user-facing string: navigation, headings, buttons, empty states, badges, filters, the reveal ceremony, confirmation dialogs, toasts and accessible names.
- The route moves from `#/catch` to `#/encounter`, and `#/encounter/:id/identify` for the identify step. `#/catch` and `#/catch/:id/identify` stay as redirects, the same way `/collection` was kept when it was renamed. Installed PWAs, bookmarks and old story links must keep working.
- The CSS hook for the dock's highlighted tab (`nav__catch` → `nav__encounter`).
- Tests that assert the old copy.

## Out of scope

- **Internal identifiers:** `specimen`, `useRecentCatches`, `updateCatch`, `deleteCatch`, the card field `user.caught`, Dexie tables and the export format all stay as they are. Renaming them is churn with no visible effect. It would also risk the sync schema and older export files, which must still import. Code comments that explain the old word are left alone.
- **The PRD's historical text.** It already uses "encounter" and "unlock".
- **The showcase redesign** asked for in the same message. It gets its own spec.

## Acceptance criteria

1. No user-facing string in `src/ui` or `src/App.tsx` says "catch", "caught" or "catches" for the act of meeting a fish. Checked by grep, which excludes code (`try/catch`, `.catch(`, identifiers and comments).
2. The dock shows Home · Catalog · **Encounters** · Tanks · Journal. The Encounters tab keeps the highlighted style and fits at 390px wide without wrapping or truncating.
3. Catalog filters read All · **Encountered** · **Locked** · Kept, and the counts are unchanged. The filter is "Encountered", not "Unlocked", because it means confirmed in an encounter (`user.caught`). A fish you only keep is unlocked but was never encountered, and "Locked" stays the exact complement of the cards shown in colour.
4. A first confirmed sighting reveals "Species unlocked"; a repeat reveals "Met again".
5. Opening `#/catch` lands on `#/encounter`, and `#/catch/<id>/identify` lands on `#/encounter/<id>/identify`.
6. `tsc`, vitest and the build pass.

## Alternatives rejected

- **Rename the internals too.** That touches the sync schema and export compatibility for a change no user sees.
- **"Sighting" or "Discover".** The user asked for "encounters", and the PRD already uses the word.
- **Call each specimen an "encounter".** This collides with encounter chapters (see above).

## Requirements touched

FR-R01 (unlock on first confirmed encounter): the interface now says what the requirement says. FR-C03 and FR-R03 (encounter chapters): the wording is unchanged and now consistent.
