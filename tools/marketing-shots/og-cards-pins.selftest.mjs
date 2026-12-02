// og-cards-pins.selftest.mjs — each social card's pin moves with its own inputs and no other card's (arch-36, T-gen-4).
// Pass rules, written before measuring (~/cot-lanes/arch-governance/r36/PASS-RULES.md, og card pins):
// O1 the check holds every render to its pin: a pin set made from today's keys and bytes reads current; a missing pin, a
//    moved input and a pin no card renders each read stale.
// O2 one card's title moved moves exactly its renders' keys (en and zh); the lockup's bytes moved move every key.
//    Control: unchanged inputs move none.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { brandAssets, cardInputKey, OG_IMAGE_CARDS, OG_ZH_LABELS, ogCardPath, ogStale } from './generate-og-images.mjs';

const root = new URL('../../', import.meta.url);
const renders = (cards) => cards.flatMap((card) => [['en', card], ...(card[1] ? [['zh', card]] : [])]);
const keysOf = (cards, assets = brandAssets()) => new Map(renders(cards).map(([locale, card]) => [`${locale}:${card[0]}`, cardInputKey(card, locale, assets)]));
const moved = (a, b) => [...a.keys()].filter((id) => a.get(id) !== b.get(id)).sort();
const base = keysOf(OG_IMAGE_CARDS);
assert.equal(base.size, OG_IMAGE_CARDS.length + Object.keys(OG_ZH_LABELS).length, 'setup: one key per render');

// O2
assert.deepEqual(moved(base, keysOf(OG_IMAGE_CARDS)), [], 'O2 control: unchanged inputs move no key');
const retitled = OG_IMAGE_CARDS.map((card) => (card[0] === 'docs-ai' ? [card[0], `${card[1]}!`, ...card.slice(2)] : card));
// the zh twin carries the catalog's words, not the English title: moving the card's focus moves both renders
const refocused = OG_IMAGE_CARDS.map((card) => (card[0] === 'docs-ai' ? [...card.slice(0, 3), '40% 50%', card[4]] : card));
assert.deepEqual(moved(base, keysOf(retitled)), ['en:docs-ai'], 'O2: an English title moves its own render alone');
assert.deepEqual(moved(base, keysOf(refocused)), ['en:docs-ai', 'zh:docs-ai'], 'O2: a card\'s framing moves exactly its two renders');
const assets = brandAssets();
assert.equal(moved(base, keysOf(OG_IMAGE_CARDS, { ...assets, lockup: Buffer.concat([assets.lockup, Buffer.from('\n')]) })).length, base.size,
  'O2: the lockup moved moves every key');

// O1
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const present = renders(OG_IMAGE_CARDS).filter(([locale, card]) => existsSync(new URL(ogCardPath(card[0], locale), root)));
assert.equal(present.length, base.size, 'setup: every card is rendered');
const pins = { cards: present.map(([locale, card]) => ({ id: card[0], locale, file: ogCardPath(card[0], locale), inputSha256: base.get(`${locale}:${card[0]}`),
  sha256: sha(readFileSync(new URL(ogCardPath(card[0], locale), root))) })) };
assert.deepEqual(ogStale(pins), [], 'O1 control: pins from today\'s keys and bytes read current');
assert.deepEqual(ogStale({ cards: pins.cards.slice(1) }), [`${pins.cards[0].file}: rendered before the pin (render it once to record it)`], 'O1: a missing pin reads stale');
assert.deepEqual(ogStale(pins, refocused), ['public/brand/og-r2/docs-ai.jpg: its inputs moved since it was rendered',
  'public/brand/og-r2/zh/docs-ai.jpg: its inputs moved since it was rendered'], 'O1: a moved input reads stale, that card alone');
assert.deepEqual(ogStale({ cards: [...pins.cards, { ...pins.cards[0], id: 'retired' }] }), [`${pins.cards[0].locale}:retired: a pin no card renders`],
  'O1: a pin no card renders reads stale');
assert.deepEqual(ogStale({ cards: pins.cards.map((row, at) => (at ? row : { ...row, sha256: '0' })) }), [`${pins.cards[0].file} is not the file its pin records`],
  'O1: other bytes than the pinned read stale');
console.log(`og-cards-pins.selftest: PASS (${base.size} renders keyed; a title moves its render, framing its two, the lockup all; `
  + 'missing, moved, orphan and byte-changed pins read stale; controls: unchanged inputs move none, today\'s pins read current)');
