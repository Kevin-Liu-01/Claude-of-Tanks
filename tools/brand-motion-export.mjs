#!/usr/bin/env node
// The living mark's exports (owner, 2026-10-24: "an animated version where hes rolling along"): the loop of
// src/ui/brandMarkMotion.ts rendered frame by frame (every animation's clock set exactly, so the loop closes) and encoded
// for socials and the README. Copyright © 2026 Kevin B. Liu.
//   node tools/brand-motion-export.mjs [scene]   (a scene's name renders that scene alone; the manifest lists them all)
//   node tools/brand-motion-export.mjs --check   exit 1 when a scene's inputs moved since its files were rendered (no browser)
// (arch-35) Each scene's files record the digest of what was rendered: the page, the frames and the encodes. The check
// computes it in Node, so a moved mark or title card reads its loops stale (tools/generated-freshness.selftest.mjs).
// Writes public/brand/motion/commander-loop.{mp4,webm,gif} (the tank alone, 1280x720; the GIF 640x360) and
// public/brand/motion/title-card-loop.{mp4,webm} (the tank over the name on one line, 1080x1080). One headless browser
// (3 GB heap) renders the frames; ffmpeg encodes them.
import { launchGuardedBrowser } from './browser-launch.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND_MOTION_CSS, brandMarkMotionSVG } from '../src/ui/brandMarkMotion.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public/brand/motion');
const FPS = 30, LOOP_S = 1.2, LOOPS = 4;
const FRAMES = Math.round(FPS * LOOP_S);
const GROUND = '#0b0e11';
const titleCard = readFileSync(join(ROOT, 'public/brand/title-card.svg'), 'utf8');

const scenes = [
  { name: 'commander-loop', w: 1280, h: 720, gif: 640,
    body: `<div style="width:760px">${brandMarkMotionSVG(438, '#f6f3ec', '#f0a030').replace(/width="\d+" height="\d+"/, 'width="760" height="438"')}</div>` },
  { name: 'title-card-loop', w: 1080, h: 1080,
    body: `<div style="width:864px">${titleCard.replace(/^<svg /, '<svg width="864" ').replace(/<!--[\s\S]*?-->/, '')}</div>` },
];

/** A scene's page, as the browser renders it. */
const pageOf = (scene) => `<!doctype html><html><head><style>html,body{margin:0;height:100%;background:${GROUND};color:#f6f3ec;--accent:#f0a030}`
  + `body{display:grid;place-items:center}${BRAND_MOTION_CSS}</style></head><body>${scene.body}</body></html>`;
const ENCODES = 'libx264 yuv420p crf 18 slow faststart; libvpx-vp9 crf 30 row-mt; gif lanczos palette 64 no dither loop 0';
/** What a scene's files are made from: its page, frame size, loop and encodes. */
const inputDigest = (scene) => createHash('sha256').update(JSON.stringify({ page: pageOf(scene), w: scene.w, h: scene.h, gif: scene.gif ?? null,
  fps: FPS, loopS: LOOP_S, loops: LOOPS, encodes: ENCODES })).digest('hex').slice(0, 16);
const only = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? null;
const rendering = scenes.filter((item) => !only || item.name === only);
// a scene this run does not render keeps the digest its files were rendered from
let recorded = {};
try { recorded = Object.fromEntries(JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8')).items.map((item) => [item.file, item.inputSha256])); } catch { /* none yet */ }
const digestOf = (scene, file) => (rendering.includes(scene) ? inputDigest(scene) : recorded[file] ?? null);
const filesOf = (scene) => [[`${scene.name}.mp4`, `${scene.w}x${scene.h}`], [`${scene.name}.webm`, `${scene.w}x${scene.h}`],
  ...(scene.gif ? [[`${scene.name}.gif`, `${scene.gif}x${Math.round(scene.gif * scene.h / scene.w)}`]] : [])];
const manifestFor = (digest) => `${JSON.stringify({
  libraryId: 'claude-of-tanks-brand-motion-245', author: 'Kevin B. Liu', copyright: 'Copyright © 2026 Kevin B. Liu',
  license: 'LicenseRef-Claude-of-Tanks-Proprietary-Content-1.0',
  thirdParty: 'The commander figure is the Claude Code mascot glyph (Anthropic), verbatim; see docs/ATTRIBUTION.md.',
  generatedBy: 'node tools/brand-motion-export.mjs (src/ui/brandMarkMotion.ts), ffmpeg (libx264 crf 18, libvpx-vp9 crf 30, GIF palette 64)',
  loop: { seconds: LOOP_S, fps: FPS, loops: LOOPS },
  items: scenes.flatMap((scene) => filesOf(scene).map(([file, size]) => ({ file, size, inputSha256: digest(scene, file) }))),
}, null, 1)}\n`;
if (process.argv.includes('--check')) {
  const expected = manifestFor((scene) => inputDigest(scene));
  const stale = [
    ...(existsSync(join(OUT, 'manifest.json')) && readFileSync(join(OUT, 'manifest.json'), 'utf8') === expected ? [] : ['manifest.json (a scene\'s inputs moved since it was rendered)']),
    ...scenes.flatMap((scene) => filesOf(scene).map(([file]) => file)).filter((file) => !existsSync(join(OUT, file))).map((file) => `${file} (absent)`),
  ];
  if (stale.length) { console.error(`brand-motion: ${stale.join(', ')}; run node tools/brand-motion-export.mjs in a render hold`); process.exit(1); }
  console.log(`brand-motion: ${scenes.length} scenes current with their inputs`);
  process.exit(0);
}
const { default: puppeteer } = await import('puppeteer');

mkdirSync(OUT, { recursive: true });
const browser = await launchGuardedBrowser(puppeteer, { headless: 'shell', args: ['--js-flags=--max-old-space-size=3072'] });
try {
  for (const scene of rendering) {
    const frames = mkdtempSync(join(tmpdir(), `brand-motion-${scene.name}-`));
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: scene.w, height: scene.h, deviceScaleFactor: 1 });
      await page.setContent(pageOf(scene));
      for (let frame = 0; frame < FRAMES; frame++) {
        await page.evaluate((ms) => { for (const animation of document.getAnimations()) { animation.pause(); animation.currentTime = ms; } }, (frame / FPS) * 1000);
        await page.screenshot({ path: join(frames, `f${String(frame).padStart(3, '0')}.png`) });
      }
      await page.close();
      const input = ['-v', 'error', '-y', '-stream_loop', String(LOOPS - 1), '-framerate', String(FPS), '-i', join(frames, 'f%03d.png')];
      execFileSync('ffmpeg', [...input, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'slow', '-movflags', '+faststart',
        join(OUT, `${scene.name}.mp4`)]);
      execFileSync('ffmpeg', [...input, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', '-row-mt', '1', join(OUT, `${scene.name}.webm`)]);
      if (scene.gif) {
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', join(frames, 'f%03d.png'), '-vf',
          `scale=${scene.gif}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none`, '-loop', '0',
          join(OUT, `${scene.name}.gif`)]);
      }
      console.log('brand-motion:', scene.name, FRAMES, 'frames');
    } finally {
      rmSync(frames, { recursive: true, force: true });
    }
  }
} finally {
  await browser.close();
}
writeFileSync(join(OUT, 'manifest.json'), manifestFor(digestOf));
