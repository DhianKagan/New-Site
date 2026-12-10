import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  applyEquipmentReplacement,
  computeSystem3DRecommendation,
  createInitialLoadStates,
  getCatalogReplacementOptions,
  getFacilityLoadsCatalog,
  getSystemProtectionScheme,
  HOME_3D_LOADS,
  SEASON_PROFILES_3D,
  simulateFacilitySystem,
  WAREHOUSE_3D_LOADS,
  type System3DConfig,
} from '../src/lib/system3dSimulation.ts';
import {
  ENGINEER_CONTINUOUS_APPLIANCES,
} from '../src/lib/engineerLoads.ts';
import {
  computeRoofPanelTransforms,
  findSceneCollisions,
  getModeStaticCollisionProps,
  MAX_PV_PANELS_3D,
  resolveTechRoomEquipmentLayout,
  SHIELD_ELEMENT_FOCUS_OFFSETS,
} from '../src/lib/system3dSceneBuilders.ts';
import type { Product } from '../src/types.ts';

function loadCatalogProducts(): Product[] {
  const raw = JSON.parse(fs.readFileSync(new URL('../server/seed/catalog.json', import.meta.url), 'utf8'));
  return raw.map((item: Record<string, unknown>) => ({
    id: String(item.id),
    title: String(item.title),
    sku: String(item.sku ?? item.id),
    cat: String(item.cat) as Product['cat'],
    rawCats: Array.isArray(item.rawCats) ? item.rawCats.map(String) : [],
    brand: String(item.brand ?? ''),
    isKit: Boolean(item.isKit || item.cat === 'kits'),
    price: Number(item.price ?? 0),
    oldPrice: Number(item.oldPrice ?? 0),
    inStock: item.inStock !== false,
    statusLabel: String(item.statusLabel ?? ''),
    img: String(item.img ?? ''),
    specs: Array.isArray(item.specs) ? (item.specs as [string, string][]) : [],
    description: String(item.description ?? ''),
    sourceUrl: String(item.sourceUrl ?? ''),
  }));
}

const CATALOG = loadCatalogProducts();

function makeBaseConfig(overrides: Partial<System3DConfig> = {}): System3DConfig {
  return {
    facilityMode: 'home',
    includeInverter: true,
    includeBattery: true,
    includePanels: true,
    phases: 1,
    recommendedInverterKw: 6,
    recommendedBatteryKwh: 10,
    batteryModules: 2,
    recommendedPanelsKw: 6,
    panelsCount: 10,
    panelWatts: 585,
    monthlyKwh: 600,
    tariffUah: 4.32,
    outageHours: 8,
    totalCostUah: 240000,
    matchedInverter: null,
    matchedBattery: null,
    matchedPanel: null,
    matchedKit: null,
    ...overrides,
  };
}

test('HOME_3D_LOADS derives wattage and specs from engineerLoads engineering table', () => {
  assert.equal(HOME_3D_LOADS.length, 8);
  assert.equal(getFacilityLoadsCatalog('home'), HOME_3D_LOADS);

  const wifi = ENGINEER_CONTINUOUS_APPLIANCES.find((a) => a.id === 'wifi_router')!;
  const onu = ENGINEER_CONTINUOUS_APPLIANCES.find((a) => a.id === 'onu_gpon')!;
  const comm = HOME_3D_LOADS.find((l) => l.id === 'home_comm')!;
  assert.equal(comm.nominalW, wifi.nominalW + onu.nominalW);
  assert.equal(comm.avgWhPerHour, wifi.avgWhPerHour + onu.avgWhPerHour);

  const fridge = ENGINEER_CONTINUOUS_APPLIANCES.find((a) => a.id === 'fridge_standard')!;
  const freezer = ENGINEER_CONTINUOUS_APPLIANCES.find((a) => a.id === 'freezer')!;
  const cold = HOME_3D_LOADS.find((l) => l.id === 'home_cold')!;
  assert.equal(cold.avgWhPerHour, fridge.avgWhPerHour + freezer.avgWhPerHour);
  assert.equal(cold.critical, true);
});

test('WAREHOUSE_3D_LOADS provides typical commercial warehouse consumers and 3-phase feeders', () => {
  assert.equal(WAREHOUSE_3D_LOADS.length, 8);
  assert.equal(getFacilityLoadsCatalog('warehouse'), WAREHOUSE_3D_LOADS);

  const ids = new Set(WAREHOUSE_3D_LOADS.map((i) => i.id));
  assert.ok(ids.has('wh_cold_room'));
  assert.ok(ids.has('wh_led_highbay'));
  assert.ok(ids.has('wh_forklift_charger'));
  assert.ok(ids.has('wh_server_wms'));
  assert.ok(ids.has('wh_cctv_access'));
  assert.ok(ids.has('wh_dock_gates'));

  const coldRoom = WAREHOUSE_3D_LOADS.find((i) => i.id === 'wh_cold_room')!;
  assert.match(coldRoom.breakerLabel, /3P/i);
  assert.match(coldRoom.cableSpec, /5×/);
});

test('getSystemProtectionScheme sizes breakers, SPD, relays, and cables per configuration', () => {
  const homeScheme = getSystemProtectionScheme(makeBaseConfig({ phases: 1, recommendedInverterKw: 6 }));
  const dcPv = homeScheme.find((e) => e.id === 'dc_pv_spd')!;
  const batFuse = homeScheme.find((e) => e.id === 'dc_bat_fuse')!;
  const acIn = homeScheme.find((e) => e.id === 'ac_in_ats')!;
  const loadGroups = homeScheme.find((e) => e.id === 'ac_load_groups')!;

  assert.equal(dcPv.active, true);
  assert.equal(batFuse.active, true);
  assert.match(acIn.rating, /1P\+N C40/);
  assert.match(acIn.cableSpec, /3×10 мм²/);
  assert.equal(loadGroups.active, true);

  const warehouseScheme = getSystemProtectionScheme(
    makeBaseConfig({
      facilityMode: 'warehouse',
      phases: 3,
      recommendedInverterKw: 20,
      recommendedBatteryKwh: 30,
      batteryModules: 6,
      recommendedPanelsKw: 20,
      includePanels: true,
      includeBattery: false,
    }),
  );
  const whAcIn = warehouseScheme.find((e) => e.id === 'ac_in_ats')!;
  const whBatFuse = warehouseScheme.find((e) => e.id === 'dc_bat_fuse')!;
  assert.match(whAcIn.rating, /3P C40/);
  assert.match(whAcIn.cableSpec, /5×/);
  assert.equal(whBatFuse.active, false);
});

test('simulateFacilitySystem computes 4 seasons, 24h balance, and blackout critical-load shedding', () => {
  const cfg = makeBaseConfig();
  const loads = createInitialLoadStates('home', cfg.monthlyKwh);

  const summer = simulateFacilitySystem({
    config: cfg,
    facilityMode: 'home',
    season: 'summer',
    selectedHour: 13,
    blackout: false,
    loadStates: loads,
  });

  const winter = simulateFacilitySystem({
    config: cfg,
    facilityMode: 'home',
    season: 'winter',
    selectedHour: 13,
    blackout: false,
    loadStates: loads,
  });

  assert.equal(summer.hourly.length, 24);
  assert.equal(summer.seasonalSummary.length, 4);
  assert.ok(summer.totalDailyPvKwh > winter.totalDailyPvKwh);
  assert.ok(SEASON_PROFILES_3D.summer.dailyYieldPerKw > SEASON_PROFILES_3D.winter.dailyYieldPerKw);

  const blackoutSim = simulateFacilitySystem({
    config: cfg,
    facilityMode: 'home',
    season: 'summer',
    selectedHour: 19,
    blackout: true,
    loadStates: loads,
  });
  const normalEvening = simulateFacilitySystem({
    config: cfg,
    facilityMode: 'home',
    season: 'summer',
    selectedHour: 19,
    blackout: false,
    loadStates: loads,
  });

  assert.equal(blackoutSim.dailyGridImportKwh, 0);
  assert.ok(blackoutSim.totalDailyLoadKwh <= normalEvening.totalDailyLoadKwh);
  assert.equal(blackoutSim.selectedHourPoint.gridFlowKw, 0);
});

test('calculator components integrate System3DVisualizerModal and Three.js electrical scene controls', () => {
  const homeSrc = fs.readFileSync(new URL('../src/components/HomeView.tsx', import.meta.url), 'utf8');
  const paybackSrc = fs.readFileSync(new URL('../src/components/SolarSavingsCalculator.tsx', import.meta.url), 'utf8');
  const modalSrc = fs.readFileSync(new URL('../src/components/System3DVisualizerModal.tsx', import.meta.url), 'utf8');
  const canvasSrc = fs.readFileSync(new URL('../src/components/System3DVisualizerCanvas.tsx', import.meta.url), 'utf8');

  assert.match(homeSrc, /System3DVisualizerModal/);
  assert.match(homeSrc, /open-3d-modal-btn/);
  assert.match(paybackSrc, /System3DVisualizerModal/);
  assert.match(paybackSrc, /solar-savings-open-3d-btn/);

  assert.match(modalSrc, /system-3d-visualizer-modal/);
  assert.match(modalSrc, /visualizer-facility-home/);
  assert.match(modalSrc, /visualizer-facility-warehouse/);
  assert.match(modalSrc, /visualizer-season-\$\{sKey\}/);
  assert.match(modalSrc, /visualizer-apply-recommendation-btn/);
  assert.match(modalSrc, /swap-open-inverter/);
  assert.match(modalSrc, /swap-open-battery/);
  assert.match(modalSrc, /swap-open-panels/);

  assert.match(canvasSrc, /WebGLRenderer/);
  assert.match(canvasSrc, /RoomEnvironment/);
  assert.match(canvasSrc, /isRendererSoftwareWebGL/);
  assert.match(canvasSrc, /dispose/);
});

test('getCatalogReplacementOptions and applyEquipmentReplacement support swapping inverters, batteries, and solar panels', () => {
  const baseCfg = makeBaseConfig();
  const options = getCatalogReplacementOptions(CATALOG, baseCfg, 42);

  assert.ok(options.inverters.length > 0);
  assert.ok(options.batteries.length > 0);
  assert.ok(options.panels.length > 0);

  const pickedInv = options.inverters.find((o) => o.kw >= 10) ?? options.inverters[0];
  const afterInv = applyEquipmentReplacement(baseCfg, { inverterProduct: pickedInv.product }, 42);
  assert.equal(afterInv.matchedInverter?.id, pickedInv.product.id);
  assert.equal(afterInv.recommendedInverterKw, pickedInv.kw);
  assert.equal(afterInv.phases, pickedInv.phases);

  const pickedBat = options.batteries[0];
  const afterBat = applyEquipmentReplacement(afterInv, { batteryProduct: pickedBat.product, batteryModules: 3 }, 42);
  assert.equal(afterBat.matchedBattery?.id, pickedBat.product.id);
  assert.equal(afterBat.batteryModules, 3);
  assert.ok(afterBat.recommendedBatteryKwh >= pickedBat.moduleKwh * 3 - 0.2);

  const pickedPanel = options.panels[0];
  const afterPanels = applyEquipmentReplacement(afterBat, { panelProduct: pickedPanel.product, panelsCount: 16 }, 42);
  assert.equal(afterPanels.matchedPanel?.id, pickedPanel.product.id);
  assert.equal(afterPanels.panelsCount, 16);
  assert.equal(afterPanels.panelWatts, pickedPanel.watts);
  assert.ok(afterPanels.totalCostUah > 0);

  // Never allows disabling all 3 blocks simultaneously
  const keepOne = applyEquipmentReplacement(
    afterPanels,
    { includeInverter: false, includeBattery: false, includePanels: false },
    42,
  );
  assert.equal(keepOne.includeInverter, true);
});

test('computeSystem3DRecommendation analyzes warehouse consumers and returns matched 3-phase hardware', () => {
  const smallHomeCfg = makeBaseConfig({
    facilityMode: 'warehouse',
    phases: 1,
    recommendedInverterKw: 5,
    recommendedBatteryKwh: 5,
    batteryModules: 1,
    recommendedPanelsKw: 5,
    panelsCount: 9,
  });
  const whLoads = createInitialLoadStates('warehouse', 4500);
  const whSim = simulateFacilitySystem({
    config: smallHomeCfg,
    facilityMode: 'warehouse',
    season: 'winter',
    selectedHour: 11,
    blackout: false,
    loadStates: whLoads,
  });

  const rec = computeSystem3DRecommendation({
    config: smallHomeCfg,
    simulation: whSim,
    outageHours: 8,
    products: CATALOG,
    usdUahRate: 42,
  });

  assert.equal(rec.status, 'upgrade_needed');
  assert.equal(rec.recommendedPhases, 3);
  assert.ok(rec.recommendedInverterKw >= 10);
  assert.ok(rec.recommendedBatteryKwh >= 15);
  assert.ok(rec.reasonsUk.length >= 2);
  assert.ok(rec.suggestedConfig.totalCostUah > smallHomeCfg.totalCostUah);
  assert.equal(rec.suggestedConfig.phases, 3);
});

test('System3DVisualizerModal preserves equipment replacements and open swap pickers across parent re-renders', () => {
  const modalSrc = fs.readFileSync(new URL('../src/components/System3DVisualizerModal.tsx', import.meta.url), 'utf8');
  const homeSrc = fs.readFileSync(new URL('../src/components/HomeView.tsx', import.meta.url), 'utf8');
  const paybackSrc = fs.readFileSync(new URL('../src/components/SolarSavingsCalculator.tsx', import.meta.url), 'utf8');

  // Guard prevents parent re-renders (e.g. hero carousel timer) from collapsing swapTarget or wiping localConfig
  assert.match(modalSrc, /wasOpenRef\s*=\s*useRef\(false\)/);
  assert.match(modalSrc, /if\s*\(!open\)\s*\{\s*wasOpenRef\.current\s*=\s*false;\s*return;\s*\}\s*if\s*\(wasOpenRef\.current\)\s*return;\s*wasOpenRef\.current\s*=\s*true;/);
  assert.match(homeSrc, /const\s+homeSystem3DConfig\s*=\s*useMemo<System3DConfig>/);
  assert.match(homeSrc, /config=\{homeSystem3DConfig\}/);
  assert.match(paybackSrc, /const\s+system3DConfig\s*=\s*useMemo<System3DConfig>/);

  // Sequential replacement patches retain previously selected products
  const baseCfg = makeBaseConfig();
  const options = getCatalogReplacementOptions(CATALOG, baseCfg, 42);
  const inv = options.inverters.find((o) => o.kw >= 10) ?? options.inverters[0];
  const bat = options.batteries[0];
  const pan = options.panels[0];

  const s1 = applyEquipmentReplacement(baseCfg, { inverterProduct: inv.product }, 42);
  const s2 = applyEquipmentReplacement(s1, { batteryProduct: bat.product }, 42);
  const s3 = applyEquipmentReplacement(s2, { batteryModules: 4 }, 42);
  const s4 = applyEquipmentReplacement(s3, { panelProduct: pan.product }, 42);
  const s5 = applyEquipmentReplacement(s4, { panelsCount: 18 }, 42);

  assert.equal(s5.matchedInverter?.id, inv.product.id);
  assert.equal(s5.matchedBattery?.id, bat.product.id);
  assert.equal(s5.batteryModules, 4);
  assert.equal(s5.matchedPanel?.id, pan.product.id);
  assert.equal(s5.panelsCount, 18);
});

test('computeRoofPanelTransforms scales roof-mounted PV arrays from 4 to 60 modules for Home and Warehouse', () => {
  const homeSmall = computeRoofPanelTransforms({ facilityMode: 'home', panelsCount: 6, panelWatts: 450 });
  const homeMedium = computeRoofPanelTransforms({ facilityMode: 'home', panelsCount: 20, panelWatts: 585 });
  const homeLarge = computeRoofPanelTransforms({ facilityMode: 'home', panelsCount: 48, panelWatts: 620 });

  assert.equal(homeSmall.panels.length, 6);
  assert.equal(homeSmall.showHomeCarport, false);
  assert.ok(homeSmall.panels.every((p) => p.pos[1] > 2.8), 'Home panels must sit elevated on the roof');

  assert.equal(homeMedium.panels.length, 20);
  assert.equal(homeMedium.showHomeCarport, false);
  assert.ok(homeMedium.panels[0].scale[0] > homeSmall.panels[0].scale[0], 'Higher wattage panels scale larger');

  assert.equal(homeLarge.panels.length, 48);
  assert.equal(homeLarge.showHomeCarport, true, 'Over 36 panels activates the home solar carport canopy');

  const wh24 = computeRoofPanelTransforms({ facilityMode: 'warehouse', panelsCount: 24, panelWatts: 585 });
  const wh60 = computeRoofPanelTransforms({ facilityMode: 'warehouse', panelsCount: 75, panelWatts: 585 });

  assert.equal(wh24.panels.length, 24);
  assert.ok(wh24.panels.every((p) => p.pos[1] > 3.4), 'Warehouse panels must sit on the flat warehouse roof');
  assert.equal(wh60.panels.length, MAX_PV_PANELS_3D);
  assert.ok(wh60.rails.length >= 6);

  const canvasSrc = fs.readFileSync(new URL('../src/components/System3DVisualizerCanvas.tsx', import.meta.url), 'utf8');
  assert.match(canvasSrc, /buildDetailedHome/);
  assert.match(canvasSrc, /buildDetailedWarehouse/);
  assert.match(canvasSrc, /InstancedMesh/);
  assert.match(canvasSrc, /resolveTechRoomEquipmentLayout/);
});

test('3D collision model detects zero overlaps across all extreme equipment, panel, and architectural configs', () => {
  const modes = ['home', 'warehouse'] as const;
  const batteryCounts = [1, 5, 6, 10];
  const inverterKws = [3, 15, 23, 50];
  const panelCounts = [4, 20, 36, 48, 60];
  const panelWattsList = [450, 585, 620];

  for (const facilityMode of modes) {
    for (const batteryModules of batteryCounts) {
      for (const recommendedInverterKw of inverterKws) {
        const eqLayout = resolveTechRoomEquipmentLayout({
          facilityMode,
          batteryModules,
          recommendedBatteryKwh: batteryModules * 5,
          recommendedInverterKw,
        });

        assert.equal(eqLayout.batteryStacks, batteryModules > 5 ? 2 : 1);
        const eqCollisions = findSceneCollisions(eqLayout.equipmentAABBs, 0.05);
        assert.deepEqual(
          eqCollisions,
          [],
          `Equipment collision in ${facilityMode} (bat=${batteryModules}, kw=${recommendedInverterKw}): ${JSON.stringify(eqCollisions)}`,
        );

        for (const panelsCount of panelCounts) {
          for (const panelWatts of panelWattsList) {
            const roofLayout = computeRoofPanelTransforms({
              facilityMode,
              panelsCount,
              panelWatts,
            });
            const staticProps = getModeStaticCollisionProps(facilityMode, roofLayout.showHomeCarport);
            const allBoxes = [
              ...eqLayout.equipmentAABBs,
              ...roofLayout.panelAABBs,
              roofLayout.combinerAABB,
              ...staticProps,
            ];
            const isCornerJoint = (idA: string, idB: string) => {
              const pair = [idA, idB].sort().join('|');
              return (
                pair === 'home_tech_back_wall|home_tech_left_wall' ||
                pair === 'wh_tech_back_wall|wh_tech_left_wall' ||
                pair === 'home_fence_back|home_fence_left' ||
                pair === 'home_fence_back|home_fence_right'
              );
            };
            const hits = findSceneCollisions(allBoxes, 0.01).filter((h) => !isCornerJoint(h.a, h.b));
            assert.deepEqual(
              hits,
              [],
              `Scene collision in ${facilityMode} (bat=${batteryModules}, kw=${recommendedInverterKw}, pv=${panelsCount}x${panelWatts}W): ${JSON.stringify(hits)}`,
            );
          }
        }
      }
    }
  }
});

test('3D protection shield provides individual 3D DIN-rail element models and interactive sub-element switching', () => {
  const scheme = getSystemProtectionScheme(makeBaseConfig());
  assert.equal(scheme.length, 4);

  for (const el of scheme) {
    const offset = SHIELD_ELEMENT_FOCUS_OFFSETS[el.id];
    assert.ok(offset, `Missing 3D focus preset for shield element ${el.id}`);
    assert.equal(offset.targetOffset.length, 3);
    assert.equal(offset.cameraOffset.length, 3);
    assert.ok(offset.cameraOffset[2] > offset.targetOffset[2], 'Camera must sit cleanly in front of shield module');
    assert.ok(offset.frameSize[0] > 0 && offset.frameSize[1] > 0);
  }

  const canvasSrc = fs.readFileSync(new URL('../src/components/System3DVisualizerCanvas.tsx', import.meta.url), 'utf8');
  const modalSrc = fs.readFileSync(new URL('../src/components/System3DVisualizerModal.tsx', import.meta.url), 'utf8');
  const howItWorksSrc = fs.readFileSync(new URL('../src/components/HowItWorks3DCanvas.tsx', import.meta.url), 'utf8');

  assert.match(canvasSrc, /buildDetailedShieldAssembly/);
  assert.match(canvasSrc, /SHIELD_ELEMENT_FOCUS_OFFSETS/);
  assert.match(canvasSrc, /shield-element-dock-switcher/);
  assert.match(canvasSrc, /selectedShieldElementId/);
  assert.match(modalSrc, /selectedShieldElementId/);
  assert.match(modalSrc, /shield-scheme-card-\$\{el\.id\}/);
  assert.match(howItWorksSrc, /buildDetailedShieldAssembly/);
});




