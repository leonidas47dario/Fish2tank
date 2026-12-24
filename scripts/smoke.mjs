/**
 * End-to-end smoke test: drives the PRD section 10 Panther scenario through
 * the real built app in a real browser, and screenshots each step.
 *
 * This is the check the unit tests cannot make. It is what caught the bug
 * where a screening run's per-tank timestamps differed by a millisecond and
 * the 75G silently vanished from the results list.
 *
 *   npm run build && npm run preview &
 *   node scripts/smoke.mjs
 *
 * Env: BASE_URL (default http://localhost:4173), SHOTS (screenshot dir),
 * CHROMIUM_PATH (defaults to playwright's own download).
 */
import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const SHOTS = process.env.SHOTS ?? 'smoke-shots';
/** Regenerate with `npm run fixture:smoke` if the archive format changes. */
const FIXTURE = process.env.FIXTURE ?? 'src/data/seed/fixtures/smoke-collection.zip';
mkdirSync(SHOTS, { recursive: true });

if (!existsSync(FIXTURE)) {
  // Better to stop here than to run the whole journey against an empty
  // database and fail later with a confusing "no screened tank row".
  throw new Error(`Smoke fixture missing at ${FIXTURE}. Run: npm run fixture:smoke`);
}

const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);
const ctx = await browser.newContext({ viewport: { width: 414, height: 896 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);

// --- Restore the sample collection -----------------------------------------
// The app no longer seeds anybody's tanks or fish; see the comment at the top
// of src/data/bootstrap.ts for the three reasons why. The sample collection is
// restored here through the real import code, which means every smoke run also
// proves that backup and restore still work (spec 006).
await page.goto(`${BASE}#/settings`, { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
await page.setInputFiles('input[type="file"][accept*="zip"]', FIXTURE);
await page.waitForSelector('text=/Restored \\d+ records/', { timeout: 30000 });
console.log('RESTORED:', await page.locator('text=/Restored \\d+ records/').first().innerText());

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.screenshot({ path: `${SHOTS}/01-home.png`, fullPage: true });
console.log('HOME h1:', await page.locator('h1').first().innerText());

// --- Encounter -----------------------------------------------------------------
await page.getByRole('link', { name: /New encounter/i }).click();
await page.waitForTimeout(400);

// A tiny valid PNG stands in for the store photo.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAHUlEQVR42mNk+M9Qz0AEYBxVSF+FjIyMDEQoBABtqgb9pC1lQwAAAABJRU5ErkJggg==',
  'base64');
await page.setInputFiles('#capture', { name: 'panther.png', mimeType: 'image/png', buffer: png });
// Capture now leads straight into the guided identify step rather than
// dropping you on the full record (PRD 3.3 / FR-I03).
await page.waitForURL(/#\/catch\/.+\/identify/, { timeout: 10000 });
await page.waitForTimeout(500);
console.log('DRAFT URL:', page.url());
await page.screenshot({ path: `${SHOTS}/02-draft.png`, fullPage: true });

// --- Identify in the guided flow -------------------------------------------
// A binomial pasted out of a visual search is the highest-precision path, so
// this exercises the same route a real Lens handoff would come back through.
await page.fill('#idq', 'Parachromis managuensis');
await page.waitForTimeout(400);
const leadHit = page.locator('.identify__hit').first();
console.log('TOP CANDIDATE:', (await leadHit.innerText()).split('\n')[0]);
await leadHit.click();

// --- Reveal ceremony (PRD 7.5) ---------------------------------------------
await page.waitForSelector('[data-testid="reveal-ceremony"]', { timeout: 10000 });
await page.waitForTimeout(300);
await page.screenshot({ path: `${SHOTS}/02b-reveal.png`, fullPage: true });
// Must be skippable at any frame, not merely fast.
await page.getByRole('button', { name: /^Skip$/ }).click();
await page.waitForFunction(
  () => document.querySelector('[data-testid="reveal-ceremony"]')?.getAttribute('data-beat') === 'done',
  { timeout: 3000 });
console.log('REVEAL: skipped to final frame');
await page.getByRole('button', { name: /See the full record/i }).click();
await page.waitForURL(/#\/specimen\//, { timeout: 10000 });
await page.waitForTimeout(400);

await page.fill('#nickname', 'the Panther');
await page.locator('#nickname').blur();
await page.waitForTimeout(300);

// --- Price and size --------------------------------------------------------
await page.fill('#asking', '100');
// No '#member' fill: the member-price input was removed from PriceForm on uat
// and this line kept passing only because the shared preview server on :4173
// was serving a different working copy. Left as a comment rather than deleted
// silently, because member price is still a field on PriceObservation and
// something should exercise it again if the input comes back.
await page.fill('#size', '6');
await page.getByRole('button', { name: /^Record$/ }).click();
await page.waitForTimeout(500);
await page.screenshot({ path: `${SHOTS}/03-identified.png`, fullPage: true });

// --- Evaluate --------------------------------------------------------------
await page.getByRole('button', { name: /Check my tanks/i }).click();
await page.waitForTimeout(900);
const verdicts = await page.locator('.badge').allInnerTexts();
console.log('VERDICT BADGES:', JSON.stringify(verdicts.slice(0, 12)));
await page.screenshot({ path: `${SHOTS}/04-evaluate.png`, fullPage: true });

// Expand a tank, then a factor inside it, to prove the working is inspectable.
// The factors used to be printed unconditionally, so this step only had to
// find a <details>. They now live one tap behind the tank row that owns them,
// and FR-E04 is satisfied by REACHABILITY rather than by everything being on
// screen at once - so the check has to walk the two steps a user walks.
const tankRow = page.locator('.tankrow[aria-expanded]').first();
if (!(await tankRow.count())) throw new Error('No screened tank row to expand');
await tankRow.click();
await page.waitForTimeout(300);
const factor = page.locator('.factor-item').first();
if (!(await factor.count())) throw new Error('Tank row expanded but exposed no inspectable factor');
await factor.locator('summary').click();
await page.waitForTimeout(300);
const shownInputs = await page.locator('.factor__detail').first().innerText();
console.log('FACTOR INPUTS:', JSON.stringify(shownInputs.split('\n').slice(0, 3)));
await page.screenshot({ path: `${SHOTS}/05-factors.png`, fullPage: true });

// --- Reveal, on revisiting --------------------------------------------------
// The ceremony already played in the capture flow, so the specimen page shows
// the stored snapshot rather than a Reveal button. PRD 7.5: "no full-screen
// delay after the first viewing." revealSpecimen() is idempotent, so the tier
// here must be the same one the ceremony stamped.
// ":not(.scarcity)" matters: the market scarcity badge reuses the tier pill's
// styling, so a bare ".tier" can match it instead of the Discovery tier.
await page.waitForSelector('.tier:not(.scarcity)', { timeout: 10000 });
await page.screenshot({ path: `${SHOTS}/06-reveal.png`, fullPage: true });
const tierText = await page.locator('.tier:not(.scarcity)').first().innerText();
console.log('TIER (persisted, not replayed):', tierText);
if (await page.getByRole('button', { name: /^Reveal$/ }).count()) {
  throw new Error('Specimen page still offers Reveal after the ceremony already ran');
}

/**
 * Chromium cannot rasterise a surface taller than 16,384px, and `fullPage`
 * asks it to. The catalog stands well above that even two-up with windowing,
 * so the request fails with "Unable to capture screenshot" and takes the whole
 * smoke run down with it.
 *
 * Falling back to a viewport shot keeps the run meaningful - the page still
 * has to load, render and report no console errors, which is what this step
 * is actually asserting. It says so when it triggers rather than quietly
 * capturing less than it claims.
 */
const MAX_SURFACE_PX = 16384;
async function shoot(name) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const fullPage = height <= MAX_SURFACE_PX;
  if (!fullPage) {
    console.log(`  ${name}: page is ${height}px, above Chromium's ${MAX_SURFACE_PX}px limit - viewport only`);
  }
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
}

// --- Theme comparison (PRD 7.6) -------------------------------------------
for (const theme of ['playful-collector', 'expedition-fieldbook']) {
  await page.goto(`${BASE}/#/settings`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.locator(`input[name="theme"][value="${theme}"]`).check();
  await page.waitForTimeout(300);
  await page.goBack();
  await page.waitForTimeout(600);
  await shoot(`07-${theme}`);
}

// --- Other screens ---------------------------------------------------------
await page.goto(`${BASE}/#/settings`, { waitUntil: 'networkidle' });
await page.locator('input[name="theme"][value="midnight-aquarium"]').check();
await page.waitForTimeout(300);
for (const [route, name] of [['collection','08-collection'],['tanks','09-tanks'],['journal','10-journal'],['settings','11-settings']]) {
  await page.goto(`${BASE}/#/${route}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await shoot(name);
}

console.log('CONSOLE ERRORS:', errors.length ? JSON.stringify(errors, null, 2) : 'none');
await browser.close();
