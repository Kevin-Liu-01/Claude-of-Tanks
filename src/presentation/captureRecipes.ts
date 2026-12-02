import type { RuntimeValue } from '../runtimeTypes.ts';
// The Scene Studio recipes behind the archive's media: the production batch's manifest holds them (its `media` maps a
// file to a recipe id, its `recipes` the recipes). arch-32: the older base catalog (capture-recipes-r1.json) went empty
// when the site fifty retired the showcase it was built from (2026-10-12), so this is the one source.
const RECIPES_URL = '/media/production-r1/manifest.json';
interface CaptureRecipeCatalog {
  media: Record<string, string>;
  recipes: Record<string, RuntimeValue>;
}

let recipesPromise: Promise<CaptureRecipeCatalog> | undefined;

/** The recipes, fetched once. An unpublished, unreachable or unreadable batch reads as no recipes, never an error. */
export function loadCaptureRecipes(): Promise<CaptureRecipeCatalog> {
  recipesPromise ??= fetch(RECIPES_URL)
    .then((response) => (response.ok ? response.json() as Promise<Partial<CaptureRecipeCatalog>> : null))
    .catch(() => null)
    .then((batch) => ({ media: { ...batch?.media }, recipes: { ...batch?.recipes } }));
  return recipesPromise;
}

function mediaPath(value: RuntimeValue): string {
  const source = String(value || '');
  if (!source) return '';
  try { return new URL(source, globalThis.location?.href || 'http://localhost/').pathname; }
  catch (_) { return source; }
}

export function recipeForMedia(catalog: CaptureRecipeCatalog, value: RuntimeValue): RuntimeValue | null {
  const id = catalog?.media?.[mediaPath(value)];
  return id ? catalog.recipes?.[id] || null : null;
}
