// The production batch is optional on the public pages: a missing, offline or HTML-fallback batch leaves the archive as it
// was; a published one replaces its overviews. Its manifest is also the one source of the Scene Studio capture recipes
// (arch-32): the base catalog public/media/capture-recipes-r1.json went empty when the site fifty retired its showcase.
// Pass rules for the recipes, written before measuring (arch-32): over this checkout's public/ the catalog is exactly the
// production manifest's media and recipes, in one fetch; a planted capture-recipes-r1.json is never requested and its
// recipe never served; an unpublished, offline or HTML batch reads as no recipes, never an error. Control: the two-source
// loader (the stub merged under the batch, as before arch-32) fails the same judge.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const archiveShot = { src: '/archive.webp', title: 'Archive', alt: 'Archive', map: 'coastal', feature: 'world system', kind: 'battlefield' };
const actionShot = { ...archiveShot, src: '/action.webp', kind: 'studio' };
const freshShot = { ...archiveShot, src: '/fresh.webp', previewSrc: '/fresh-preview.webp', title: 'Fresh' };
const baseRecipes = { media: { '/archive.webp': 'old' }, recipes: { old: { map: 'coastal' } } };
const production = { shots: [freshShot], media: { '/fresh.webp': 'new' }, recipes: { new: { map: 'reservoir' } } };
const response = (value) => ({ ok: true, status: 200, json: async () => value });
const scenarios = [
  ['unpublished', async () => ({ ok: false, status: 404 }), false],
  ['offline', async () => { throw new Error('network unavailable'); }, false],
  ['html fallback', async () => ({ ok: true, json: async () => { throw new SyntaxError('HTML, not JSON'); } }), false],
  ['published', async () => response(production), true],
];

// Exercise the public mount boundary with a small DOM, including the image
// selected for an archive card, without substituting either manifest loader.
class Element {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.dataset = {}; this.classList = { add() {} }; }
  setAttribute() {}
  addEventListener() {}
  append(...children) { this.children.push(...children); }
  appendChild(child) { this.append(child); return child; }
  replaceChildren(...children) { this.children = children; }
  querySelectorAll(selector) {
    return this.children.flatMap((child) => [
      ...(selector === child.tagName ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
}

let recipeCounts = null;
const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
try {
  // the capture recipes
  const PRODUCTION_URL = '/media/production-r1/manifest.json';
  const planted = { media: { '/planted.webp': 'stub' }, recipes: { stub: { map: 'verdant' } } };
  /** What a loader does under a fetch that serves the batch (or fails it) and a planted stub: [catalog, urls asked]. */
  const run = async (loader, freshResponse) => {
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(url);
      if (url.includes('capture-recipes')) return response(planted);
      return url.includes('production-r1') ? freshResponse() : { ok: false, status: 404 };
    };
    const catalog = await loader();
    await loader();
    return [catalog, calls];
  };
  const judge = async (load) => {
    const problems = [];
    for (const [name, freshResponse, published] of scenarios) {
      let catalog, calls;
      try { [catalog, calls] = await run(load(name), freshResponse); }
      catch (error) { problems.push(`${name}: threw ${error.message}`); continue; }
      const recipe = (await import('./captureRecipes.ts')).recipeForMedia;
      if (JSON.stringify(calls) !== JSON.stringify([PRODUCTION_URL])) problems.push(`${name}: asked ${JSON.stringify(calls)}, not the batch once`);
      if (recipe(catalog, '/planted.webp') !== null) problems.push(`${name}: served the planted stub's recipe`);
      const want = published ? production.recipes.new : null;
      if (JSON.stringify(recipe(catalog, '/fresh.webp')) !== JSON.stringify(want)) problems.push(`${name}: the batch's recipe is ${JSON.stringify(recipe(catalog, '/fresh.webp'))}`);
    }
    return problems;
  };
  assert.deepEqual(await judge((name) => async () => (await import(`./captureRecipes.ts?recipes=${encodeURIComponent(name)}`)).loadCaptureRecipes()), [],
    'the recipes are the batch\'s, in one fetch; a planted stub is never read; a missing batch reads as none');
  // control: the loader as it was (the stub required, the batch merged over it)
  const twoSource = () => { let promise; return () => (promise ??= Promise.all([
    fetch('/media/capture-recipes-r1.json').then((r) => { if (!r.ok) throw new Error(`Capture recipes unavailable (${r.status})`); return r.json(); }),
    fetch(PRODUCTION_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]).then(([base, fresh]) => ({ media: { ...base.media, ...fresh?.media }, recipes: { ...base.recipes, ...fresh?.recipes } }))); };
  const controlProblems = await judge(() => twoSource());
  assert.ok(controlProblems.some((line) => line.includes('planted stub')) && controlProblems.some((line) => line.includes('not the batch once')),
    `control: the two-source loader fails the judge (${controlProblems.length} problems)`);
  // this checkout's batch: the docs page's recipes are exactly its manifest's
  const batch = JSON.parse(readFileSync(new URL('../../public/media/production-r1/manifest.json', import.meta.url), 'utf8'));
  globalThis.fetch = async (url) => (url === PRODUCTION_URL ? response(batch) : { ok: false, status: 404 });
  const real = await (await import('./captureRecipes.ts?this-checkout')).loadCaptureRecipes();
  assert.ok(Object.keys(batch.recipes ?? {}).length > 0, 'the published batch carries recipes');
  assert.deepEqual(real, { media: batch.media, recipes: batch.recipes }, 'the catalog is the batch\'s media and recipes, nothing more');
  recipeCounts = [Object.keys(real.media).length, Object.keys(real.recipes).length];

  for (const [name, freshResponse, published] of scenarios) {
    globalThis.fetch = async (url) => {
      if (url.includes('production-r1')) return freshResponse();
      return response({ shots: [archiveShot, actionShot] });
    };
    globalThis.document = { createElement: (tag) => new Element(tag) };
    const { mountMediaArchive } = await import(`./mediaArchive.ts?archive=${encodeURIComponent(name)}`);
    const root = new Element();
    const result = await mountMediaArchive(root, { filters: false });
    assert.deepEqual(result.manifest.shots, published ? [freshShot, actionShot] : [archiveShot, actionShot], `${name}: replace old overviews, preserve staged action`);
    const images = root.querySelectorAll('img');
    assert.deepEqual(images.map((image) => image.src), published ? ['/fresh-preview.webp', '/action.webp'] : ['/archive.webp', '/action.webp']);
  }

  globalThis.fetch = async () => ({ ok: false, status: 503 });
  const recipes = await import('./captureRecipes.ts?required-failure');
  assert.deepEqual(await recipes.loadCaptureRecipes(), { media: {}, recipes: {} }, 'a failed batch reads as no recipes');
  const archive = await import('./mediaArchive.ts?required-failure');
  await assert.rejects(archive.mountMediaArchive(new Element()), /Presentation archive unavailable \(503\)/);
  // (improve-271 plan 028) the page's own failure notice is text, never the error parsed as HTML
  const archiveSource = readFileSync(new URL('./mediaArchive.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(archiveSource, /innerHTML = `<p class="media-archive-count">\$\{message\}/, 'the error never reaches innerHTML');
  assert.match(archiveSource, /notice\.textContent = ARCHIVE_UNAVAILABLE;\s*root\.replaceChildren\(notice\);/, 'the notice is the archive\'s fixed sentence, as text');
} finally {
  globalThis.fetch = originalFetch;
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
}
console.log(`optionalProduction.selftest: missing/offline/HTML batches preserve the archive and read as no recipes; a published batch merges; the archive's required failure stays visible; the recipes are the batch's (${recipeCounts[0]} media, ${recipeCounts[1]} recipes) in one fetch, a planted stub never read (control: the two-source loader fails)`);
