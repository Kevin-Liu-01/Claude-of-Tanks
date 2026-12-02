#!/usr/bin/env node
// Refresh the instructional manual photographs, not public promotional selections.
// nice -n 19 node tools/field-guide-capture.mjs [--only=crew,modules] [--out=public/field-guide]
// node tools/field-guide-capture.mjs --check   (arch-35) no browser: every scene has its photograph, taken from today's
// recipe for that scene (sceneSha256: its entry in field-guide-scenes.mjs and the staging code, so an edit to one scene
// re-takes that one alone) and still the bytes its manifest records. A shot from before the per-scene pin carries only the
// whole recipe file's sha256 and reads unverified until it is re-taken. What the recipe stages (the world, the fleet) is not
// keyed here: that is the deferred GPU world keys class (TESTS-OWED, 2026-12-02).
import { launchGuardedBrowser } from './browser-launch.mjs';
import {createServer} from 'vite';
import puppeteer from 'puppeteer';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {filterPublishedImage} from './media-r5/master-filter.mjs';
import {createHash} from 'node:crypto';
import {FIELD_GUIDE_SCENES,stageFieldGuide} from './field-guide-scenes.mjs';
import { openCaptureHold } from './capture-hold.mjs';
let hold; // the capture hold (tools/capture-hold.mjs openCaptureHold: refresh, cap, signals, release at exit)
import {nativeBrowserLaunchOptions,verifyNativeBrowserLaunch} from './native-browser-launch.mjs';
import { BOOT_LOADED_EXPRESSION } from './game-readiness.mjs';
const arg=(name,fallback)=>process.argv.find(v=>v.startsWith(`--${name}=`))?.slice(name.length+3)??fallback;
const only=arg('only','').split(',').filter(Boolean);
if(only.some(id=>!FIELD_GUIDE_SCENES.some(job=>job.id===id)))throw new Error('Unknown field guide');
const jobs=FIELD_GUIDE_SCENES.filter(job=>!only.length||only.includes(job.id));
const out=resolve(arg('out','public/field-guide'));mkdirSync(out,{recursive:true});
const manifestPath=resolve(out,'manifest.json');
const previous=existsSync(manifestPath)?JSON.parse(readFileSync(manifestPath,'utf8')):{shots:[]};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const sourceCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const recipeSha256=sha(readFileSync(new URL('./field-guide-scenes.mjs',import.meta.url)));
/** One scene's recipe: its entry and the staging code every scene runs through. */
const sceneSha256=job=>sha(`${JSON.stringify(job)}\n${stageFieldGuide.toString()}`);
if(process.argv.includes('--check')){
  const stale=[],shots=new Map((previous.shots??[]).map(shot=>[shot.id,shot]));
  for(const job of FIELD_GUIDE_SCENES){
    const shot=shots.get(job.id);
    if(!shot){stale.push(`${job.id}: no photograph`);continue;}
    if(!shot.sceneSha256)stale.push(`${job.id}: taken before the per-scene pin (re-take it once to record it)`);
    else if(shot.sceneSha256!==sceneSha256(job))stale.push(`${job.id}: its scene or the staging moved since it was taken`);
    const file=resolve(out,shot.file);
    if(!existsSync(file))stale.push(`${shot.file} absent`);else if(sha(readFileSync(file))!==shot.sha256)stale.push(`${shot.file} is not the file its manifest records`);
  }
  for(const id of shots.keys())if(!FIELD_GUIDE_SCENES.some(job=>job.id===id))stale.push(`${id}: a photograph no scene takes`);
  if(stale.length){console.error(`[field-guide] stale (recapture in a render hold):\n  ${stale.join('\n  ')}`);process.exit(1);}
  console.log(`[field-guide] ${FIELD_GUIDE_SCENES.length} photographs current with today's recipe and their recorded bytes`);process.exit(0);
}
let server,browser;const errors=[];
hold = await openCaptureHold({ label: 'field-guide-capture', timeoutMs: 3600000, signals: [] /* its own signal handler cleans up */ });
async function cleanup(){await browser?.close();await server?.close();await hold?.release();}
process.once('SIGINT',()=>cleanup().then(()=>process.exit(130)));
process.once('SIGTERM',()=>cleanup().then(()=>process.exit(143)));
try{
  server=await createServer({root:process.cwd(),logLevel:'error',server:{port:5206,strictPort:false,hmr:false,watch:{ignored:['**/*']}}});await server.listen();
  browser=await launchGuardedBrowser(puppeteer, nativeBrowserLaunchOptions({headless:true,args:['--use-gl=angle','--enable-webgl','--no-sandbox']}));
  const launch=verifyNativeBrowserLaunch(browser),page=await browser.newPage();
  await page.setViewport({width:1600,height:900,deviceScaleFactor:1});
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://localhost:${server.config.server.port}/?studio=1&map=verdant&nogate=1&debug=1`,{waitUntil:'domcontentloaded',timeout:180000});
  await page.waitForFunction(`${BOOT_LOADED_EXPRESSION} && window.__STUDIO?.active`,{timeout:240000});
  const renderer=await page.evaluate(()=>{const gl=__DEBUG.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);});
  if(/swiftshader|llvmpipe|software/i.test(renderer))throw new Error(`Hardware capture required: ${renderer}`);
  const manifest={version:1,width:1600,height:900,shots:previous.shots.filter(shot=>!jobs.some(job=>job.id===shot.id))};
  for(const job of jobs){
    console.log(`[field-guide] ${job.id}`);
    const receipt=await page.evaluate(async job=>{const {stageFieldGuide}=await import('/tools/field-guide-scenes.mjs');return stageFieldGuide(job);},job);
    if(!receipt?.textures?.applied)throw new Error(`Missing capture receipt: ${job.id}`);
    const result=await page.evaluate(()=>__STUDIO.capture({width:1600,height:900,type:'image/webp',quality:.88}));
    const bytes=await filterPublishedImage(Buffer.from(result.dataURL.split(',')[1],'base64'),`fieldguide-${job.id}`,{type:'image/webp',quality:88});
    writeFileSync(resolve(out,`${job.id}.webp`),bytes);
    manifest.shots.push({id:job.id,file:`${job.id}.webp`,sha256:sha(bytes),sourceCommit,recipeSha256,sceneSha256:sceneSha256(job),renderer,launch,...receipt});
  }
  if(errors.length)throw new Error(errors.join('\n'));
  manifest.shots.sort((a,b)=>a.id.localeCompare(b.id));
  writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');
  console.log(`[field-guide] ${jobs.length} photographs saved to ${out}`);
}finally{await cleanup();}
