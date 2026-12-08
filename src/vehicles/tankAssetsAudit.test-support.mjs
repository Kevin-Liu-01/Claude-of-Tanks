// Asset, metadata and authored-shadow contracts of every tank (formerly tankAssets.selftest.mjs): the generators and the
// public manifest, first-party authorship and taxonomy metadata, public names, and on every build the bounded,
// articulation-aware shadow proxies that replace the detailed casters. A fleet audit (fleetPass.test-support.mjs) on the
// factory's default build; fleetPassDefault.selftest runs it. Its fixed-casemate pose probe restores what it moves.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readTankAssets } from '../../tools/tank-assets-store.mjs';
import {
  ALL_TANK_IDS,
  DEVELOPMENT_TANK_IDS,
  RETIRED_EXTERNAL_PLACEHOLDER_IDS,
  getSpec,
} from './specs.ts';
import {
  TANK_ASSET_SCHEMA_VERSION, TANK_ASSET_VIEWS, expectedMuzzleBoreCount, metadataFingerprint,
  requiredTankAssetFiles, tankAssetMetadata, technicalLabelsFile,
} from './tankAssets.ts';
import { VEHICLE_ERA_META } from './taxonomy.ts';
import {
  TANK_PRESENTATION_ANCHORS,
  TANK_PRESENTATION_PROJECTIONS,
} from './presentationAnchors.generated.ts';
import { isKillcamGhostSurface } from '../game/killcamGhostPolicy.ts';
import { FIRST_PARTY_LICENSE } from '../authorship.ts';

/** The body of `function <name>(...) {` up to its closing brace at column 0, or null. */
function functionBody(source, name) {
  return source.match(new RegExp(`\\nfunction ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`))?.[0] ?? null;
}

export function createTankAssetsAudit() {
  const technicalGenerator = readFileSync(
    new URL('../../tools/icons-page.html', import.meta.url),
    'utf8',
  );
  const portraitFraming = readFileSync(
    new URL('../ui/portraitFraming.ts', import.meta.url),
    'utf8',
  );
  const portraitGenerator = readFileSync(
    new URL('../../tools/genIcons.mjs', import.meta.url),
    'utf8',
  );
  const assetChecker = readFileSync(
    new URL('../../tools/tank-assets-check.mjs', import.meta.url),
    'utf8',
  );
  const technicalLabels = readFileSync(
    new URL('../ui/technicalDiagramLabels.ts', import.meta.url),
    'utf8',
  );
  assert.match(technicalGenerator, /const overlayMode = kind === 'modules' \|\| kind === 'crew' \? kind : 'armor'/,
    'each technical card selects its matching live Studio/Gallery diagnostic layer');
  assert.match(technicalGenerator, /createInspectionOverlay\(spec, visual, overlayMode\)/,
    'technical cards render through the shared Studio/Gallery overlay implementation');
  assert.match(technicalGenerator, /\[\['armor', 'armorSide'\], \['modules', 'modulesSide'\], \['crew', 'crewSide'\]\]/,
    'each technical view renders its own overlay kind: armour, canonical module models, seated crew models');
  assert.match(technicalGenerator,
    /orthoCam\(center, size, \[-1, 0, 0\], \[0, 1, 0\], halfHeight \* 2, halfHeight\)/,
    'technical diagrams preserve the established exact side projection');
  // 253: the technical rasters carry no text; their callouts ship in a JSON sidecar that the UI draws as DOM text
  // (src/ui/technicalDiagramLabels.ts) at the displayed size, in the reader's language
  assert.match(technicalGenerator, /files\[technicalLabelsFile\(id\)\] = technicalLabelData\(id, stages\)/,
    'every technical render writes its callout sidecar');
  const technicalRaster = technicalGenerator.match(/function technicalDiagram\(stage\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(technicalRaster, 'the technical raster drawer is present');
  assert.doesNotMatch(technicalRaster, /fillText|strokeText|\.font\b/, 'technical diagram rasters carry no text');
  assert.match(technicalLabels, /function packRows\(desired: readonly number\[\], minY: number, maxY: number, gap: number\)/,
    'technical callouts use deterministic minimum-displacement row packing');
  assert.match(technicalLabels,
    /left\.total \/ left\.count <= right\.total \/ right\.count/,
    'technical callout packing balances colliding rows around their projected anchors');
  assert.doesNotMatch(technicalGenerator,
    /drawPlateDiagram|drawModuleDiagram|sideProjection|plate\.verts\.map|hitZonesSide|hit_zones_side|kind === 'zones'/,
    'retired metadata reconstruction and redundant hit-zone rendering are absent');
  assert.match(technicalGenerator, /from '\/src\/ui\/portraitFraming\.ts'/,
    'asset generation imports the same DOM-free portrait policy as the Garage');
  // fleet-reds-281: read the normalizer's own body, whatever its parameters (270 added the card's whip-free placement
  // canvas, and a pinned parameter list kept this audit red for ten releases); the placement still runs through the
  // shared measure and placement math, and the source is drawn where it puts it
  const anglePortrait = functionBody(technicalGenerator, 'normalizeAnglePortrait');
  assert.match(anglePortrait ?? '',
    /measurePortraitCoreBounds\([\s\S]*directPortraitPlacement\([\s\S]*drawImage\(src, dx, dy, drawWidth, drawHeight\)/,
    'angle portraits normalize dense chassis pixels through the shared placement math');
  assert.match(portraitFraming,
    /widthRatio: 0\.54[\s\S]*heightRatio: 0\.68[\s\S]*baselineRatio: 0\.88[\s\S]*new Float64Array/,
    'one reusable policy excludes sparse equipment and owns fleet framing');
  assert.match(technicalGenerator,
    /angleSource = capture\(angleCam, BASE \* 2, BASE \* 2\);[\s\S]*angleCanvas = normalizeAnglePortrait\(angleSource, BASE\);/,
    'the shipped garage angle asset always passes through the shared portrait normalizer');
  assert.match(technicalGenerator,
    /thumbCanvas = normalizeAnglePortrait\(angleSource, BASE \/ 2\)[\s\S]*files\[`thumbs\/\$\{angleFile\}`\]/,
    'one capture atomically emits normalized 512px and 256px portraits');
  assert.match(portraitGenerator, /mkdirSync\(dirname\(outputPath\), \{ recursive: true \}\)/,
    'portrait generation creates the nested thumbnail output deterministically');
  assert.match(portraitGenerator,
    /portraitOnly && previous\?\.tanks\?\.\[id\][\s\S]*previous\.tanks\[id\][\s\S]*tanks\[id\] = \{ \.\.\.record, assets \}/,
    'portrait-only generation preserves independent anatomy and presentation receipts');
  assert.match(assetChecker, /__AUDIT_PORTRAITS[\s\S]*portrait framing outside fleet envelope/,
    'the tank asset release checker rejects missing or misframed thumbnails');
  // fleet-reds-281: the ladder's azimuths reach the camera through one helper (270); every one keeps the fixed elevation
  // and forward direction, and the shipped capture walks the ladder
  assert.match(technicalGenerator,
    /const ladder = portraitSideRatios\(\);[\s\S]*?const (\w+) = \(ratio\) => \{\s*const dir = new THREE\.Vector3\(ratio, 0\.34, 1\.0\)[\s\S]*?for \(const ratio of ladder\) \{\s*const angleCam = \1\(ratio\);/,
    'portrait-only azimuth policy preserves fixed elevation and forward direction');
  assert.match(technicalGenerator, /from '\/tools\/portrait-camera\.ts'/,
    'portrait azimuth uses the separately regression-tested bounded policy');

  assert.equal(Object.keys(TANK_ASSET_VIEWS).length, 9,
    'release contract includes five views plus separate armor, module, crew, and markings diagrams');
  assert.equal(Object.keys(TANK_PRESENTATION_ANCHORS).length, DEVELOPMENT_TANK_IDS.length,
    'rendered-pixel presentation receipt count matches the development fleet');
  assert.equal(Object.keys(TANK_PRESENTATION_PROJECTIONS).length, DEVELOPMENT_TANK_IDS.length,
    'orthographic projection receipt count matches the development fleet');
  for (const id of DEVELOPMENT_TANK_IDS) {
    assert.ok(TANK_PRESENTATION_ANCHORS[id],
      `${id}: rendered-pixel presentation receipt covers the saved development tank`);
    const projection = TANK_PRESENTATION_PROJECTIONS[id];
    assert.ok(Number.isFinite(projection?.centerYM)
      && Number.isFinite(projection?.topHalfM) && projection.topHalfM > 0
      && Number.isFinite(projection?.sideHalfM) && projection.sideHalfM > 0,
    `${id}: generated asset projection carries finite top/side fit envelopes`);
  }
  const assetManifest = readTankAssets(fileURLToPath(new URL('../../public/icons', import.meta.url)));
  assert.equal(assetManifest.schemaVersion, TANK_ASSET_SCHEMA_VERSION,
    'generated manifest uses the current public taxonomy schema');
  for (const id of DEVELOPMENT_TANK_IDS) {
    const record = assetManifest.tanks?.[id] || {};
    const assets = record.assets || {};
    assert.deepEqual(Object.keys(assets).filter((key) => key !== 'technicalLabels').sort(), Object.keys(TANK_ASSET_VIEWS).sort(),
      `${id}: all nine local-development presentation assets are indexed`);
    assert.equal(assets.technicalLabels?.file, technicalLabelsFile(id),
      `${id}: the technical diagrams' callout sidecar is indexed`);
    assert.ok(Number.isFinite(record.presentationAnchor?.xM)
      && Number.isFinite(record.presentationAnchor?.zM),
    `${id}: generated assets record their rendered-body presentation center`);
    assert.deepEqual(record.presentationProjection, TANK_PRESENTATION_PROJECTIONS[id],
      `${id}: public icon manifest and runtime hit-marker projection share one fit receipt`);
    assert.match(record.presentationHash || '', /^[0-9a-f]{8}$/,
      `${id}: generated assets fingerprint their structural presentation center`);
    for (const asset of Object.values(assets)) {
      assert(existsSync(new URL(`../../public/icons/${asset.file}`, import.meta.url)),
        `${id}: missing ${asset.file}`);
    }
    const thumbnail = assets.angle.thumbnail;
    assert.equal(thumbnail.file, `thumbs/${assets.angle.file}`,
      `${id}: angle portrait owns its Garage thumbnail record`);
    assert.equal(thumbnail.width, 256, `${id}: Garage thumbnail width`);
    assert.equal(thumbnail.height, 256, `${id}: Garage thumbnail height`);
    assert.match(thumbnail.sha256, /^[0-9a-f]{64}$/,
      `${id}: Garage thumbnail has a release hash`);
    assert(existsSync(new URL(`../../public/icons/${thumbnail.file}`, import.meta.url)),
      `${id}: missing ${thumbnail.file}`);
  }
  assert.equal(expectedMuzzleBoreCount(getSpec('t72b3m_2022')), 1,
    'single-cannon profiles require one bore/rim pair');
  assert.equal(expectedMuzzleBoreCount(getSpec('bmpt_terminator2')), 2,
    'twin autocannon profiles require one bore/rim pair per barrel');

  assert.equal(expectedMuzzleBoreCount(getSpec('aft10')), 0,
    'sealed missile canisters retain firing tips without decorative cannon bores');

  const displayNames = new Set();
  const HULL_ONLY_SHADOW_IDS = new Set(['udes03', 'strv103b', 'strv103b_net', 'strv103a', 'strv103e', 'strv152']);
  // This independently authored fixed casemate has a separate moving cannon.
  // Unlike the old donor's hull-only assembly, it needs hull + gun, no turret.
  const FIXED_CASEMATE_GUN_SHADOW_IDS = new Set(['jpz_e100']);

  for (const id of ALL_TANK_IDS) {
    const spec = getSpec(id);
    assert.equal(spec.community, undefined, `${id}: obsolete community/source credit leaked into selectable spec`);
    assert.notEqual(String(spec.nation || '').toLowerCase(), 'community', `${id}: Community nation is not selectable`);
    assert.equal(spec.authorship?.creator, 'Kevin B. Liu', `${id}: named first-party creator`);
    assert.equal(spec.authorship?.copyright, 'Copyright © 2026 Kevin B. Liu', `${id}: first-party copyright`);
    assert.equal(spec.authorship?.license, FIRST_PARTY_LICENSE, `${id}: first-party license`);
    assert.equal(spec.authorship?.geometry, 'first-party-procedural', `${id}: first-party geometry authorship`);
    assert.equal(spec.authorship?.runtimeExternalGeometry, false, `${id}: runtime external geometry disabled`);
    assert.equal(spec.publicVisualFallback, undefined, `${id}: own first-party public visuals`);
    const metadata = tankAssetMetadata(spec);
    assert.equal(Object.hasOwn(metadata, 'class'), false, `${id}: retired class is absent from asset metadata`);
    assert.ok(VEHICLE_ERA_META[metadata.era], `${id}: asset metadata uses a canonical era`);
    const files = Object.values(requiredTankAssetFiles(id));
    assert.equal(new Set(files).size, 9, `${id}: asset filenames are unique`);
    assert(Number.isInteger(metadata.tier) && metadata.tier >= 1 && metadata.tier <= 10, `${id}: tier`);
    assert(metadata.tierNumeral, `${id}: Roman tier`);
    assert(metadata.countryCode, `${id}: flag country code`);
    assert.equal(metadata.markings.countryCode, metadata.countryCode, `${id}: flag and painted insignia country agree`);
    assert(metadata.markings.designation && metadata.markings.insignia, `${id}: tactical designation and insignia`);
    assert.equal(metadata.name, metadata.label.displayName, `${id}: canonical display label`);
    assert(metadata.label.shortName && metadata.label.shortName.length <= 28, `${id}: compact card label`);
    assert.equal(metadata.label.id, id, `${id}: stable id label key`);
    assert(!/\bMk\./.test(metadata.name), `${id}: consistent Mk typography`);
    assert(!displayNames.has(metadata.name), `${id}: unique display label (${metadata.name})`);
    displayNames.add(metadata.name);
    assert(metadata.gun.caliberMm > 0, `${id}: gun caliber`);
    assert(metadata.gun.shells.length > 0, `${id}: penetration data`);
    assert(metadata.armor.plates.length > 0, `${id}: armor hit areas`);
    assert(metadata.armor.modules.length > 0, `${id}: module volumes`);
    assert.equal(metadata.armor.schemaVersion, 3, `${id}: segmented combat-anatomy schema`);
    assert.equal(new Set(metadata.armor.plates.map((plate) => plate.hitboxId)).size, metadata.armor.plates.length, `${id}: unique hitbox ids`);
    assert.equal(new Set(metadata.armor.modules.map((box) => box.volumeId)).size, metadata.armor.modules.length, `${id}: unique module ids`);
    assert.equal(metadataFingerprint(metadata), metadataFingerprint(tankAssetMetadata(spec)), `${id}: stable metadata hash`);
  }

  const sepv2Metadata = tankAssetMetadata(getSpec('m1a1_abrams_aim'));
  const sepv2OpticsMetadata = sepv2Metadata.armor.modules.find((box) => box.name === 'optics');
  assert(sepv2OpticsMetadata.parts.length >= 4,
    'SEPv2 asset metadata fingerprints the separate CROWS and sight volumes');

  for (const id of RETIRED_EXTERNAL_PLACEHOLDER_IDS) {
    assert.equal(ALL_TANK_IDS.includes(id), false, `${id}: retired external placeholder is not selectable`);
  }

  assert.equal(getSpec('m1a1_abrams_hc').name, 'M1A1 Abrams HC', '2026-09-15: the Tejas hull is the M1A1 HC mark; the X study is the canonical M1A2');
  assert.equal(getSpec('m1a1ha').name, 'M1A1 Abrams HA', 'Abrams family naming is consistent');
  assert.equal(getSpec('m1a1_abrams_fep').name, 'M1A1 Abrams FEP', 'the older SEPv3 hull carries the M1A1 FEP mark');
  assert.equal(getSpec('bwp1').name, 'BWP-1 (Bojowy Wóz Piechoty 1)',
    'BMP-derived Upior entry is publicly named BWP-1');
  assert.equal(ALL_TANK_IDS.includes('upior_ifv'), false,
    'retired Upior IFV id is absent from the runtime roster');
  assert.equal(getSpec('upior').name, 'Upiór IFV',
    'separate ground-up Upior identity remains unchanged');
  assert.equal(getSpec('strv122').name, 'Stridsvagn 122', 'the Strv 122 study carries the canonical name (owner 2026-09-15)');
  assert.equal(getSpec('strv121').name, 'Stridsvagn 121',
    'Swedish vehicle uses its operator-standard public name');
  assert.equal(getSpec('k2_black_panther').label.shortName, 'K2',
    'the K2 study keeps the canonical designation as its concise public label (owner 2026-09-15)');
  assert.equal(getSpec('xk2_black_panther').label.shortName, 'XK2', 'the older K2 hull carries the prototype designation');
  assert.equal(getSpec('spz_puma').name, 'Schützenpanzer Puma',
    'Puma uses the Bundeswehr vehicle-class designation');
  assert.equal(getSpec('marder1a3').name, 'Schützenpanzer Marder 1A3',
    'Marder uses the standardized German vehicle-class designation');
  assert.equal(ALL_TANK_IDS.includes('m1a2_tejas'), false, 'retired Tejas alias is not selectable');
  function verifyAuthoredShadowCasters(id, tank) {
    const casters = [];
    const submittedCasters = [];
    tank.root.traverse((object) => {
      if (object.userData?.authoredShadowProxy) casters.push(object);
      if ((object.isMesh || object.isInstancedMesh) && object.castShadow) {
        submittedCasters.push(object);
      }
    });
    const expectedNames = HULL_ONLY_SHADOW_IDS.has(id)
      ? ['procShadow_hull']
      : FIXED_CASEMATE_GUN_SHADOW_IDS.has(id)
        ? ['procShadow_gun', 'procShadow_hull']
        : ['procShadow_gun', 'procShadow_hull', 'procShadow_turret'];
    assert.deepEqual(casters.map((object) => object.name).sort(), expectedNames,
      `${id}: complete bounded articulation-aware shadow caster set`);
    assert.deepEqual(submittedCasters.map((object) => object.name).sort(), expectedNames,
      `${id}: detailed render meshes never leak into CSM submissions`);
    let proxyTriangles = 0;
    let sourceTriangles = 0;
    for (const caster of casters) {
      const position = caster.geometry.getAttribute('position');
      const triangles = (caster.geometry.index?.count || position.count) / 3;
      proxyTriangles += triangles;
      sourceTriangles += caster.geometry.userData.shadowSourceTriangles;
      assert.equal(caster.castShadow, true, `${id}/${caster.name}: casts`);
      assert.equal(caster.material.colorWrite, false, `${id}/${caster.name}: shadow-only material`);
      assert.equal(isKillcamGhostSurface(caster), false,
        `${id}/${caster.name}: shadow hull never leaks into kill-cam x-ray`);
      assert.equal(caster.customDepthMaterial?.name, 'ProceduralShadowProxyDepth',
        `${id}/${caster.name}: isolated biased depth material`);
      assert.equal(caster.customDepthMaterial.polygonOffset, true,
        `${id}/${caster.name}: shadow-depth slope bias enabled`);
      assert.equal(caster.geometry.userData.authoredShadowHull, true,
        `${id}/${caster.name}: derived from authored geometry`);
      assert(caster.geometry.userData.shadowInsetM > 0,
        `${id}/${caster.name}: caster inset inside visible armor`);
      assert(caster.geometry.userData.shadowAxisScale.every((scale) => scale <= 1 && scale >= 0.8),
        `${id}/${caster.name}: bounded inset axis scale`);
      assert(triangles <= 120,
        `${id}/${caster.name}: bounded shadow triangle budget (${triangles})`);
    }
    // Selected convex-hull support is deliberately sparse on efficient authored
    // shells. Its richness is provenance, not the rendering work being replaced.
    // Retain that count and compare the unchanged 8x savings requirement with
    // actual pre-suppression near-LOD caster submissions, including instances.
    assert(sourceTriangles >= proxyTriangles,
      `${id}: convex proxy cannot invent complexity beyond its authored support`);
    const replaced = tank.root.userData.shadowReplacementReceipt;
    assert.equal(replaced?.lod, 'near', `${id}: real pre-replacement near caster receipt`);
    assert.equal(replaced.cameraLayerMask, 1, `${id}: default vehicle camera layer`);
    assert(replaced.triangles > proxyTriangles * 8,
      `${id}: near-detail shadow work must shrink by more than eightfold`);
    assert(replaced.draws >= casters.length,
      `${id}: proxies cannot increase near-detail caster draw count`);
    assert(proxyTriangles <= 320,
      `${id}: authored shadow budget (${proxyTriangles} triangles)`);
    if (FIXED_CASEMATE_GUN_SHADOW_IDS.has(id)) {
      const hull = tank.root.getObjectByName('hull');
      const hullProxy = tank.root.getObjectByName('procShadow_hull');
      const gunProxy = tank.root.getObjectByName('procShadow_gun');
      const hullRig = tank.root.getObjectByName('rig_hull');
      const yaw = tank.root.getObjectByName('rig_turret');
      const gun = tank.root.getObjectByName('rig_gun');
      assert.ok(tank.root.getObjectByName('turret') === undefined, 'fixed casemate never masquerades as rotating turret stock');
      assert.ok(hull.parent === hullRig, 'physical casemate remains hull-owned');
      assert.ok(hullProxy.parent === hullRig, 'fixed casemate shadow stays hull-owned');
      assert.ok(gunProxy.parent === gun, 'separate cannon and mantlet shadow follows the pitched gun');
      hull.geometry.computeBoundingBox(); hullProxy.geometry.computeBoundingBox();
      assert.ok(hull.geometry.boundingBox.max.y > 3.15, 'actual source-height fighting compartment remains in hull stock');
      assert.ok(hullProxy.geometry.boundingBox.max.y > 3.10
        && hullProxy.geometry.boundingBox.max.y < hull.geometry.boundingBox.max.y,
      'bounded inset hull proxy includes the tall casemate, not merely the lower tub');
      tank.root.updateMatrixWorld(true);
      const fixed = hullProxy.matrixWorld.toArray(), moving = gunProxy.matrixWorld.toArray();
      const oldYaw = yaw.rotation.y, oldPitch = gun.rotation.x;
      try {
        yaw.rotation.y = .31; gun.rotation.x = -.12; tank.root.updateMatrixWorld(true);
        assert.deepEqual(hullProxy.matrixWorld.toArray(), fixed, 'casemate shadow cannot rotate with internal cradle');
        assert.notDeepEqual(gunProxy.matrixWorld.toArray(), moving, 'gun shadow must follow actual limited traverse and pitch');
      } finally { yaw.rotation.y = oldYaw; gun.rotation.x = oldPitch; tank.root.updateMatrixWorld(true); }
    }
    if (id === 'm1a1_abrams_hc') {
      assert(proxyTriangles > 92,
        'authored silhouette carries more shape information than the retired box/cylinder proxy');
    }
  }

  return {
    async check(id, tank) {
      // Profile microtasks used to overwrite factory shadow geometry. Give any
      // future callback the opportunity to run before certifying the final tree.
      await Promise.resolve();
      verifyAuthoredShadowCasters(id, tank);
    },
    finish() {
      console.log(`tankAssets: ${ALL_TANK_IDS.length} tanks have tier, flag, gun, hit-area and module metadata`);
    },
  };
}
