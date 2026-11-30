import { CANONICAL_ORIGIN } from '../deploymentPolicy.ts';
import { PRODUCT_STATS } from '../productStats.ts';
// Resident dictionaries: the browser's runtime locale (playMenu, studio) or both on the server, where
// middleware.ts imports the full catalog (src/ui/i18nCatalog.ts registers every locale).
import { catalogText } from '../ui/i18nDictionaries.ts';
import {
  hrefForLocale,
  localeAlternates,
  resolveLocalePath,
  type PublicRouteRecord,
} from '../ui/localeRouting.ts';
import { localeRecord, type SupportedLocale } from '../ui/localePrefix.ts';

/** The canonical origin, from the deployment policy module (src/deploymentPolicy.ts). */
export const SITE_ORIGIN = CANONICAL_ORIGIN;

type ShareVideo = { readonly path: string; readonly width: number; readonly height: number };

/**
 * Each page's share clip (og:video): H.264 High@4.0, faststart, no audio, at most 10 s and 3 MB. The game (with the
 * landing and the 404) and the Gallery keep the clips the owner chose in the media election of 2026-10-30; the Studio,
 * the manual's index and every chapter share their own banner take (og-r2, 2026-11-01), cut at 1280x720 into
 * /media/share-r1 from the take's master, so a chapter's share plays what the chapter opens on (src/docs/topics.ts);
 * Battlefields, whose banner is a still, plays the battlefields montage.
 * localizedHtml.ts writes it into every public page; seoMetadata.selftest.mjs reads each file's own size and limits.
 */
// (media-blob-279) each clip's whole path is written here, so the build rewrites it to its Vercel Blob URL
const shareClip = (path: string): ShareVideo => ({ path, width: 1280, height: 720 });
const SHARE_VIDEOS: Readonly<Partial<Record<PublicRouteRecord['id'], ShareVideo>>> = {
  game: { path: '/media/home-r2/vs03-reservoir-k2-vt4a1-1280.mp4', width: 1280, height: 720 },
  gallery: { path: '/media/home-r2/fleet-montage.mp4', width: 1280, height: 720 },
  studio: shareClip('/media/share-r1/s33-water-tower.mp4'),
  docs: shareClip('/media/share-r1/verdant-challenger3-t80u.mp4'),
  docsModes: shareClip('/media/share-r1/s21-fields-assault.mp4'),
  docsControls: shareClip('/media/share-r1/s26-minaret-fire.mp4'),
  docsStart: shareClip('/media/share-r1/frontier-t90m-leo2a6.mp4'),
  docsTanks: shareClip('/media/share-r1/s05-barn-advance.mp4'),
  docsFleet: shareClip('/media/share-r1/s227-oasis-duel.mp4'),
  docsCombat: shareClip('/media/share-r1/s29-fjord-road-kill.mp4'),
  docsBattlefields: shareClip('/media/share-r1/battlefields-montage.mp4'),
  docsBuild: shareClip('/media/share-r1/s23-village-crossroads.mp4'),
  docsModels: shareClip('/media/share-r1/verdant-challenger3-t80u.mp4'),
  docsAi: shareClip('/media/share-r1/s04-column-under-fire.mp4'),
  docsAudio: shareClip('/media/share-r1/s01-main-street-push.mp4'),
  docsSimulation: shareClip('/media/share-r1/s226-church-duel.mp4'),
  docsRendering: shareClip('/media/share-r1/s20-road-return-fire.mp4'),
  docsMultiplayer: shareClip('/media/share-r1/s18-street-knockout.mp4'),
  docsStudio: shareClip('/media/share-r1/s33-water-tower.mp4'),
  docsFilming: shareClip('/media/share-r1/s07-lake-shellfire.mp4'),
};

/** A public route's share clip: its own, else the game's (the landing and the 404 share the game's). */
export function shareVideoForRoute(routeId: PublicRouteRecord['id']): ShareVideo {
  return SHARE_VIDEOS[routeId] ?? SHARE_VIDEOS.game!;
}

type SiteMetadata = {
  title: string;
  description: string;
  canonical: string;
  url: string;
  image: string;
  imageAlt: string;
  type: 'website' | 'article';
  robots: string;
  ogTitle?: string;
  ogDescription?: string;
};

const INDEX_ROBOTS = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
const PRIVATE_ROBOTS = 'noindex, nofollow, noarchive, max-image-preview:large';

const GAME_METADATA: SiteMetadata = {
  title: `Claude of Tanks · Free Browser Tank Game · ${PRODUCT_STATS.productionVehicles} Tanks, ${PRODUCT_STATS.battlefields} Battlefields`,
  description: `Claude of Tanks is a free browser-native armored warfare game with ${PRODUCT_STATS.productionVehicles} production vehicles, ${PRODUCT_STATS.battlefields} battlefields, bot and multiplayer battles, X-ray killcams, and a cinematic scene studio — pure Three.js, no install, no account.`,
  canonical: `${SITE_ORIGIN}/`,
  url: `${SITE_ORIGIN}/`,
  image: `${SITE_ORIGIN}/brand/og-r2/game.jpg`,
  imageAlt: 'Claude of Tanks in-engine armored battle with the commander mark',
  type: 'website',
  robots: INDEX_ROBOTS,
  ogTitle: 'Claude of Tanks · Free Browser Tank Game',
  ogDescription: `Free-roam armored warfare in the browser, with ${PRODUCT_STATS.productionVehicles} production vehicles, ${PRODUCT_STATS.battlefields} battlefields, bot and multiplayer battles, and killcam X-rays. Pure Three.js, no install.`,
};

export const STUDIO_METADATA: SiteMetadata = {
  title: 'Scene Studio · Claude of Tanks',
  description: 'Open the Claude of Tanks Scene Studio to stage vehicles, maps, cameras, weather, articulation, effects, timelines, stills, GIFs, and cinematic battle videos directly in your browser.',
  canonical: `${SITE_ORIGIN}/studio`,
  url: `${SITE_ORIGIN}/studio`,
  image: `${SITE_ORIGIN}/brand/og-r2/studio.jpg`,
  imageAlt: 'Claude of Tanks Scene Studio composing an in-engine urban tank battle',
  type: 'website',
  robots: INDEX_ROBOTS,
  ogTitle: 'Scene Studio · Claude of Tanks',
  ogDescription: 'Compose cinematic tank scenes with current vehicles, maps, cameras, weather, effects, timelines, stills, GIFs, and video.',
};

/** The brand's own cards (the game and the landing): the lockup alone, no words, one card for both languages. */
const WORDLESS_CARDS: ReadonlySet<string> = new Set(['game', 'home']);
/** A page's social card: the English card, or its zh-CN twin with the title in Chinese (tools/marketing-shots/generate-og-images.mjs).
 *  The folder is new per design round (og-r2, 2026-11-01), so a platform that caches a card by URL fetches the new one. */
export function socialCardUrl(card: string, locale: SupportedLocale): string {
  return `${SITE_ORIGIN}/brand/og-r2/${locale === 'zh-CN' && !WORDLESS_CARDS.has(card) ? 'zh/' : ''}${card}.jpg`;
}

export function localizedGameMetadata(locale: SupportedLocale): SiteMetadata {
  if (locale === 'en-US') return GAME_METADATA;
  const canonical = `${SITE_ORIGIN}${hrefForLocale('/', locale)}`;
  const title = catalogText(locale, 'metadata.game.title');
  const description = catalogText(locale, 'metadata.game.description');
  return {
    ...GAME_METADATA,
    title,
    description,
    canonical,
    url: canonical,
    imageAlt: catalogText(locale, 'metadata.imageAlt'),
    ogTitle: title,
    ogDescription: description,
  };
}

export function localizedStudioMetadata(locale: SupportedLocale): SiteMetadata {
  if (locale === 'en-US') return STUDIO_METADATA;
  const canonical = `${SITE_ORIGIN}${hrefForLocale('/studio', locale)}`;
  const title = catalogText(locale, 'metadata.studio.title');
  const description = catalogText(locale, 'metadata.studio.description');
  return {
    ...STUDIO_METADATA,
    title,
    description,
    canonical,
    url: canonical,
    image: socialCardUrl('studio', locale),
    imageAlt: catalogText(locale, 'metadata.imageAlt'),
    ogTitle: title,
    ogDescription: description,
  };
}

export function normalizeRoomCode(value: string | null): string {
  const ambiguousCharacters: Readonly<Record<string, string>> = {
    0: 'Q', 1: 'L', I: 'L', O: 'Q',
  };
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/[01IO]/g, (character) => ambiguousCharacters[character] || character)
    .slice(0, 6);
}

function normalizeHostName(value: string | null): string {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 24);
}

export function privateRoomMetadata(url: URL, locale: SupportedLocale = 'en-US'): SiteMetadata | null {
  const roomCode = normalizeRoomCode(url.searchParams.get('room'));
  if (roomCode.length !== 6) return null;

  const hostName = normalizeHostName(url.searchParams.get('host'));
  const isLan = url.searchParams.get('mode')?.toLowerCase() === 'lan';
  const title = hostName
    ? catalogText(locale, isLan ? 'metadata.room.title.hostLan' : 'metadata.room.title.hostPrivate', {
      host: hostName,
    })
    : catalogText(locale, 'metadata.room.title.room', { room: roomCode });
  const description = catalogText(locale,
    hostName
      ? (isLan ? 'metadata.room.description.hostLan' : 'metadata.room.description.hostPrivate')
      : 'metadata.room.description.room',
    { host: hostName, room: roomCode });
  const canonical = `${SITE_ORIGIN}${hrefForLocale('/', locale)}`;

  return {
    title,
    description,
    canonical,
    url: url.href,
    image: socialCardUrl('private-room', locale),
    imageAlt: catalogText(locale, 'metadata.room.imageAlt'),
    type: 'website',
    robots: PRIVATE_ROBOTS,
    ogTitle: title.replace(' · Claude of Tanks', ''),
    ogDescription: description,
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] || character);
}

function replaceAttribute(tag: string, name: string, value: string): string {
  const escaped = escapeHtml(value);
  const pattern = new RegExp(`(${name}\\s*=\\s*["'])[^"']*(["'])`, 'i');
  return pattern.test(tag)
    ? tag.replace(pattern, (_match, open: string, close: string) => `${open}${escaped}${close}`)
    : tag.replace(/\s*\/?>$/, () => ` ${name}="${escaped}" />`);
}

function replaceMeta(html: string, selector: 'name' | 'property', key: string, value: string): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<meta\\b[^>]*\\b${selector}\\s*=\\s*["']${escapedKey}["'][^>]*>`, 'i');
  return html.replace(pattern, (tag) => replaceAttribute(tag, 'content', value));
}

/**
 * Replace an existing page's complete social metadata without touching its app body. og:type stays the document's:
 * localizedHtml.ts makes every public page video.other beside its share clip, and a room invite, the game's document,
 * keeps the game's clip.
 */
export function injectSiteMetadata(html: string, metadata: SiteMetadata): string {
  let output = html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtml(metadata.title)}</title>`);
  output = replaceMeta(output, 'name', 'description', metadata.description);
  output = replaceMeta(output, 'name', 'robots', metadata.robots);
  output = output.replace(/<link\b[^>]*\brel\s*=\s*["']canonical["'][^>]*>/i,
    (tag) => replaceAttribute(tag, 'href', metadata.canonical));
  output = replaceMeta(output, 'property', 'og:title', metadata.ogTitle || metadata.title);
  output = replaceMeta(output, 'property', 'og:description', metadata.ogDescription || metadata.description);
  output = replaceMeta(output, 'property', 'og:url', metadata.url);
  output = replaceMeta(output, 'property', 'og:image', metadata.image);
  output = replaceMeta(output, 'property', 'og:image:type', metadata.image.endsWith('.png') ? 'image/png' : 'image/jpeg');
  output = replaceMeta(output, 'property', 'og:image:alt', metadata.imageAlt);
  output = replaceMeta(output, 'name', 'twitter:title', metadata.ogTitle || metadata.title);
  output = replaceMeta(output, 'name', 'twitter:description', metadata.ogDescription || metadata.description);
  output = replaceMeta(output, 'name', 'twitter:image', metadata.image);
  output = replaceMeta(output, 'name', 'twitter:image:alt', metadata.imageAlt);
  return output;
}

/** Keep metadata correct when the single playable document changes modes. */
export function applySiteMetadataToDocument(document: Document, metadata: SiteMetadata): void {
  const setMeta = (selector: string, value: string): void => {
    document.head.querySelector<HTMLMetaElement>(selector)?.setAttribute('content', value);
  };
  document.title = metadata.title;
  document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.setAttribute('href', metadata.canonical);
  const canonicalUrl = new URL(metadata.canonical, SITE_ORIGIN);
  const route = resolveLocalePath(canonicalUrl.pathname);
  const locale = route.locale ?? 'en-US';
  document.documentElement.lang = locale;
  for (const [hreflang, path] of localeAlternates(route.pathname)) {
    const href = `${SITE_ORIGIN}${path}`;
    let alternate = document.head.querySelector<HTMLLinkElement>(
      `link[rel="alternate"][hreflang="${hreflang}"]`,
    );
    if (!alternate) {
      alternate = document.createElement('link');
      alternate.rel = 'alternate';
      alternate.hreflang = hreflang;
      document.head.append(alternate);
    }
    alternate.href = href;
  }
  setMeta('meta[name="description"]', metadata.description);
  setMeta('meta[name="robots"]', metadata.robots);
  setMeta('meta[property="og:title"]', metadata.ogTitle || metadata.title);
  setMeta('meta[property="og:description"]', metadata.ogDescription || metadata.description);
  setMeta('meta[property="og:type"]', metadata.type);
  setMeta('meta[property="og:url"]', metadata.url);
  setMeta('meta[property="og:locale"]', localeRecord(locale).og);
  setMeta('meta[property="og:image"]', metadata.image);
  setMeta('meta[property="og:image:type"]', metadata.image.endsWith('.png') ? 'image/png' : 'image/jpeg');
  setMeta('meta[property="og:image:alt"]', metadata.imageAlt);
  setMeta('meta[name="twitter:title"]', metadata.ogTitle || metadata.title);
  setMeta('meta[name="twitter:description"]', metadata.ogDescription || metadata.description);
  setMeta('meta[name="twitter:image"]', metadata.image);
  setMeta('meta[name="twitter:image:alt"]', metadata.imageAlt);
}
