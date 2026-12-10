import * as THREE from 'three';
import type { FacilityMode3D, ShieldElementId } from './system3dSimulation.ts';

export const MAX_PV_PANELS_3D = 60;
export const MAX_PV_RAILS_3D = 16;

export interface AABB3D {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export function makeCenterBoxAABB(
  id: string,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
): AABB3D {
  return {
    id,
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minY: cy - h / 2,
    maxY: cy + h / 2,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
  };
}

export function boxesOverlap3D(a: AABB3D, b: AABB3D, padding = 0): boolean {
  return (
    a.minX - padding < b.maxX &&
    a.maxX + padding > b.minX &&
    a.minY - padding < b.maxY &&
    a.maxY + padding > b.minY &&
    a.minZ - padding < b.maxZ &&
    a.maxZ + padding > b.minZ
  );
}

export function findSceneCollisions(
  boxes: readonly AABB3D[],
  padding = 0,
): Array<{ a: string; b: string }> {
  const hits: Array<{ a: string; b: string }> = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxesOverlap3D(boxes[i], boxes[j], padding)) {
        hits.push({ a: boxes[i].id, b: boxes[j].id });
      }
    }
  }
  return hits;
}

export interface TechRoomEquipmentLayout {
  batteryPos: [number, number, number];
  batteryStacks: 1 | 2;
  inverterPos: [number, number, number];
  invScaleX: number;
  invScaleY: number;
  shieldPos: [number, number, number];
  gridPos: [number, number, number];
  equipmentAABBs: AABB3D[];
}

/**
 * Collision-free horizontal packing solver for interior technical room equipment.
 * Guarantees >= 0.16 units clearance between Battery (1 or 2 stacks), scaled Inverter, Shield, and side walls.
 */
export function resolveTechRoomEquipmentLayout(params: {
  facilityMode: FacilityMode3D;
  batteryModules: number;
  recommendedBatteryKwh: number;
  recommendedInverterKw: number;
}): TechRoomEquipmentLayout {
  const { facilityMode, batteryModules, recommendedBatteryKwh, recommendedInverterKw } = params;

  const shownBat = Math.min(
    10,
    Math.max(1, batteryModules || Math.ceil((recommendedBatteryKwh || 5) / 5)),
  );
  const batteryStacks: 1 | 2 = shownBat > 5 ? 2 : 1;

  const invKw = Math.max(3, recommendedInverterKw || 6);
  const invScaleX = THREE.MathUtils.clamp(0.9 + ((invKw - 5) / 45) * 0.28, 0.88, 1.18);
  const invScaleY = Math.min(1.12, invScaleX);

  // Inner clear X range & back-wall Z alignment per mode
  const roomMinX = facilityMode === 'warehouse' ? -5.78 : -5.42;
  const roomMaxX = facilityMode === 'warehouse' ? -0.78 : -0.44;
  const floorY = 0.27;
  const wallZ = facilityMode === 'warehouse' ? -1.96 : -1.68;
  const batZ = facilityMode === 'warehouse' ? -1.72 : -1.42;

  // Component local horizontal footprints:
  // Battery Stack 1: [-0.42, +0.42]; Dual stack (Stack 2 centered at +0.94): [-0.42, +1.36]
  const batLeftExt = 0.42;
  const batRightExt = batteryStacks === 2 ? 1.36 : 0.42;
  // Inverter fins + base: [-0.56 * invScaleX, +0.56 * invScaleX]
  const invHalfW = 0.56 * invScaleX;
  // Shield pedestal + ground stake: [-0.49, +0.53]
  const shieldLeftExt = 0.49;
  const shieldRightExt = 0.53;

  const wallMargin = 0.16;
  const totalOccupiedWidth =
    batLeftExt + batRightExt + invHalfW * 2 + shieldLeftExt + shieldRightExt;
  const freeSpan = Math.max(0.36, roomMaxX - roomMinX - wallMargin * 2 - totalOccupiedWidth);
  const gap = Math.max(0.16, freeSpan / 2);

  const batteryX = roomMinX + wallMargin + batLeftExt;
  const inverterX = batteryX + batRightExt + gap + invHalfW;
  const shieldX = inverterX + invHalfW + gap + shieldLeftExt;

  const batHeight = Math.min(5, shownBat) * 0.26 + 0.16;
  const batCenterX = batteryStacks === 2 ? batteryX + 0.47 : batteryX;
  const batWidth = batLeftExt + batRightExt;

  const gridPos: [number, number, number] =
    facilityMode === 'warehouse' ? [-7.2, 0.0, -1.5] : [-6.4, 0.0, 2.25];

  const equipmentAABBs: AABB3D[] = [
    makeCenterBoxAABB('eq_battery', batCenterX, floorY + batHeight / 2, batZ, batWidth, batHeight, 0.56),
    makeCenterBoxAABB(
      'eq_inverter',
      inverterX,
      floorY + (1.76 * invScaleY) / 2,
      wallZ,
      invHalfW * 2,
      1.76 * invScaleY,
      0.56,
    ),
    makeCenterBoxAABB('eq_shield', shieldX + 0.02, floorY + 0.8, wallZ, 1.02, 1.6, 0.44),
  ];

  return {
    batteryPos: [batteryX, floorY, batZ],
    batteryStacks,
    inverterPos: [inverterX, floorY, wallZ],
    invScaleX,
    invScaleY,
    shieldPos: [shieldX, floorY, wallZ],
    gridPos,
    equipmentAABBs,
  };
}

export interface PanelTransform3D {
  pos: [number, number, number];
  rotX: number;
  scale: [number, number, number];
}

export interface RailTransform3D {
  pos: [number, number, number];
  rotX: number;
  length: number;
}

export interface RoofPanelLayout3D {
  panels: PanelTransform3D[];
  rails: RailTransform3D[];
  combinerPos: [number, number, number];
  showHomeCarport: boolean;
  panelAABBs: AABB3D[];
  combinerAABB: AABB3D;
}

/**
 * Computes exact non-overlapping roof-mounted solar array transforms for 1..60 panels in Home or Warehouse mode.
 * Home mode:
 *   - Panels 1..20: 2 rows x 10 on the Main House south-facing pitched gable roof (~30 deg)
 *   - Panels 21..36: 2 rows x 8 on the Tech Wing back roof deck (tilted racks)
 *   - Panels 37..60: 3 rows x 8 on an attached right-side Solar Carport/Pergola canopy
 * Warehouse mode:
 *   - Panels 1..20: Back row (full 10.4m roof span)
 *   - Panels 21..40: Mid-back row (full 10.4m roof span)
 *   - Panels 41..50: Mid-front row over main logistics hall
 *   - Panels 51..60: Front row over main logistics hall
 */
export function computeRoofPanelTransforms(params: {
  facilityMode: FacilityMode3D;
  panelsCount: number;
  panelWatts?: number;
}): RoofPanelLayout3D {
  const count = Math.max(1, Math.min(MAX_PV_PANELS_3D, Math.round(params.panelsCount || 10)));
  const watts = Math.max(380, Math.min(720, params.panelWatts || 585));
  const sizeFactor = 0.9 + ((watts - 400) / 320) * 0.12;

  const panels: PanelTransform3D[] = [];
  const rails: RailTransform3D[] = [];
  const panelAABBs: AABB3D[] = [];

  if (params.facilityMode === 'home') {
    // Main House roof geometry: x in [-0.3, 4.9], ridge at (z=-0.1, y=4.35), front eave at (z=2.45, y=2.85)
    const roofAngle = Math.atan2(1.5, 2.55); // ~0.5317 rad (30.5 deg)
    const cosA = Math.cos(roofAngle);
    const sinA = Math.sin(roofAngle);
    const standoff = 0.15; // Clears roof tiles + winter snow cap cleanly

    const placeMainRoofRow = (slopeDistFromRidge: number, rowCount: number) => {
      if (rowCount <= 0) return;
      const pitchX = 0.49;
      const startX = 2.3 - ((rowCount - 1) * pitchX) / 2;
      const baseZ = -0.1 + slopeDistFromRidge * cosA;
      const baseY = 4.35 - slopeDistFromRidge * sinA;
      const posY = baseY + standoff * cosA;
      const posZ = baseZ + standoff * sinA;

      for (let i = 0; i < rowCount; i++) {
        const px = startX + i * pitchX;
        panels.push({
          pos: [px, posY, posZ],
          rotX: roofAngle,
          scale: [sizeFactor, 1, sizeFactor],
        });
        panelAABBs.push(
          makeCenterBoxAABB(
            `pv_home_${panels.length}`,
            px,
            posY,
            posZ,
            0.45 * sizeFactor,
            0.55 * sizeFactor,
            0.9 * sizeFactor,
          ),
        );
      }

      const railLen = Math.max(0.7, rowCount * pitchX + 0.14);
      const railOffsetY = (standoff - 0.045) * cosA;
      const railOffsetZ = (standoff - 0.045) * sinA;
      for (const deltaSlope of [-0.26, 0.26]) {
        const rs = slopeDistFromRidge + deltaSlope;
        const rz = -0.1 + rs * cosA + railOffsetZ;
        const ry = 4.35 - rs * sinA + railOffsetY;
        rails.push({ pos: [2.3, ry, rz], rotX: roofAngle, length: railLen });
      }
    };

    const row1Count = Math.min(10, count);
    const row2Count = Math.min(10, Math.max(0, count - 10));
    placeMainRoofRow(0.76, row1Count);
    placeMainRoofRow(2.04, row2Count);

    // Panels 21..36 on Tech Wing back deck (x in [-5.3, -0.7], z in [-2.35, -0.35], deck top y=3.01)
    const techWingPanels = Math.min(16, Math.max(0, count - 20));
    if (techWingPanels > 0) {
      const rackTilt = 0.36;
      const techRows = [Math.min(8, techWingPanels), Math.min(8, Math.max(0, techWingPanels - 8))];
      const techZ = [-1.92, -0.88];
      techRows.forEach((rc, rIdx) => {
        if (rc <= 0) return;
        const pitchX = 0.49;
        const centerX = -2.95;
        const startX = centerX - ((rc - 1) * pitchX) / 2;
        const py = 3.28;
        const pz = techZ[rIdx];
        for (let i = 0; i < rc; i++) {
          const px = startX + i * pitchX;
          panels.push({
            pos: [px, py, pz],
            rotX: rackTilt,
            scale: [sizeFactor * 0.95, 1, sizeFactor * 0.86],
          });
          panelAABBs.push(
            makeCenterBoxAABB(
              `pv_home_${panels.length}`,
              px,
              py,
              pz,
              0.43 * sizeFactor,
              0.38,
              0.84 * sizeFactor,
            ),
          );
        }
        rails.push({ pos: [centerX, 3.12, pz], rotX: 0, length: Math.max(0.7, rc * pitchX + 0.16) });
      });
    }

    // Panels 37..60 on Right-Side Solar Carport / Patio Pergola (x in [5.55, 9.25], beam top y=2.80)
    const carportPanels = Math.min(24, Math.max(0, count - 36));
    const showHomeCarport = carportPanels > 0;
    if (carportPanels > 0) {
      const tilt = 0.34;
      const cpRows = [
        Math.min(8, carportPanels),
        Math.min(8, Math.max(0, carportPanels - 8)),
        Math.min(8, Math.max(0, carportPanels - 16)),
      ];
      const cpZ = [-1.45, -0.25, 0.95];
      cpRows.forEach((rc, rIdx) => {
        if (rc <= 0) return;
        const pitchX = 0.47;
        const centerX = 7.35;
        const startX = centerX - ((rc - 1) * pitchX) / 2;
        for (let i = 0; i < rc; i++) {
          const px = startX + i * pitchX;
          panels.push({
            pos: [px, 3.06, cpZ[rIdx]],
            rotX: tilt,
            scale: [sizeFactor * 0.94, 1, sizeFactor * 0.88],
          });
          panelAABBs.push(
            makeCenterBoxAABB(
              `pv_home_${panels.length}`,
              px,
              3.06,
              cpZ[rIdx],
              0.42 * sizeFactor,
              0.38,
              0.86 * sizeFactor,
            ),
          );
        }
        rails.push({ pos: [centerX, 2.86, cpZ[rIdx]], rotX: 0, length: Math.max(0.7, rc * pitchX + 0.16) });
      });
    }

    const combinerPos: [number, number, number] = [-0.45, 3.18, -0.15];
    return {
      panels,
      rails,
      combinerPos,
      showHomeCarport,
      panelAABBs,
      combinerAABB: makeCenterBoxAABB('pv_combiner_home', combinerPos[0], combinerPos[1], combinerPos[2], 0.36, 0.28, 0.2),
    };
  }

  // WAREHOUSE MODE: Wide flat roof (hallRoof top = 3.54, winterSnow top = 3.585), panels elevated at y = 3.88
  const rackTilt = 0.35;
  const rowSpecs = [
    { z: -1.96, centerX: -0.35, maxCols: 20, pitchX: 0.51 },
    { z: -0.88, centerX: -0.35, maxCols: 20, pitchX: 0.51 },
    { z: 0.45, centerX: 2.35, maxCols: 10, pitchX: 0.52 },
    { z: 1.62, centerX: 2.35, maxCols: 10, pitchX: 0.52 },
  ];

  let remaining = count;
  for (const row of rowSpecs) {
    if (remaining <= 0) break;
    const rc = Math.min(row.maxCols, remaining);
    remaining -= rc;

    const startX = row.centerX - ((rc - 1) * row.pitchX) / 2;
    for (let i = 0; i < rc; i++) {
      const px = startX + i * row.pitchX;
      panels.push({
        pos: [px, 3.88, row.z],
        rotX: rackTilt,
        scale: [sizeFactor, 1, sizeFactor * 0.9],
      });
      panelAABBs.push(
        makeCenterBoxAABB(
          `pv_wh_${panels.length}`,
          px,
          3.88,
          row.z,
          0.45 * sizeFactor,
          0.38,
          0.88 * sizeFactor,
        ),
      );
    }
    const railLen = Math.max(0.8, rc * row.pitchX + 0.22);
    rails.push({ pos: [row.centerX, 3.66, row.z - 0.18], rotX: 0, length: railLen });
    rails.push({ pos: [row.centerX, 3.66, row.z + 0.18], rotX: 0, length: railLen });
  }

  // Roof DC Combiner mounted cleanly on the outer left roof parapet pad (clear of all 4 PV rows!)
  const combinerPos: [number, number, number] = [-5.78, 3.7, -1.42];
  return {
    panels,
    rails,
    combinerPos,
    showHomeCarport: false,
    panelAABBs,
    combinerAABB: makeCenterBoxAABB('pv_combiner_wh', combinerPos[0], combinerPos[1], combinerPos[2], 0.36, 0.28, 0.2),
  };
}

/**
 * Returns complete static architectural + landscape + yard prop AABBs for collision verification in tests.
 */
export function getModeStaticCollisionProps(
  facilityMode: FacilityMode3D,
  showHomeCarport = false,
): AABB3D[] {
  if (facilityMode === 'home') {
    const props: AABB3D[] = [
      makeCenterBoxAABB('home_tech_back_wall', -2.95, 1.59, -2.18, 5.2, 2.7, 0.18),
      makeCenterBoxAABB('home_tech_left_wall', -5.52, 1.59, -0.3, 0.18, 2.7, 3.9),
      makeCenterBoxAABB('home_main_body', 2.3, 1.57, -0.1, 5.18, 2.66, 4.38),
      makeCenterBoxAABB('home_ac_unit', 5.04, 0.78, -1.25, 0.28, 0.58, 0.78),
      makeCenterBoxAABB('home_well_pump', 5.18, 0.44, -2.55, 0.36, 0.46, 0.36),
      makeCenterBoxAABB('home_grid_pole', -6.4, 1.6, 2.25, 0.65, 3.2, 0.65),
      makeCenterBoxAABB('home_fence_back', 1.1, 0.54, -4.75, 17.0, 1.05, 0.09),
      makeCenterBoxAABB('home_fence_left', -7.45, 0.54, 0.1, 0.09, 1.05, 9.7),
      makeCenterBoxAABB('home_fence_right', 9.65, 0.54, 0.1, 0.09, 1.05, 9.7),
    ];
    if (showHomeCarport) {
      for (const [idx, [px, pz]] of [
        [5.55, -1.85],
        [9.15, -1.85],
        [5.55, 1.45],
        [9.15, 1.45],
      ].entries()) {
        props.push(makeCenterBoxAABB(`home_carport_post_${idx}`, px, 1.38, pz, 0.12, 2.75, 0.12));
      }
    }
    return props;
  }

  return [
    makeCenterBoxAABB('wh_tech_back_wall', -3.3, 1.84, -2.55, 5.4, 3.2, 0.18),
    makeCenterBoxAABB('wh_tech_left_wall', -5.92, 1.84, -0.2, 0.18, 3.2, 4.8),
    makeCenterBoxAABB('wh_server_rack', -5.45, 1.02, 0.75, 0.55, 1.55, 0.65),
    makeCenterBoxAABB('wh_hall_body', 2.4, 1.82, 0.0, 5.95, 3.16, 5.12),
    makeCenterBoxAABB('wh_chiller', 6.0, 0.76, -0.7, 0.9, 1.24, 1.85),
    makeCenterBoxAABB('wh_forklift', 6.15, 0.58, 1.75, 0.8, 1.1, 1.3),
    makeCenterBoxAABB('wh_yard_pole', -7.0, 1.9, 2.3, 0.35, 3.8, 0.35),
    makeCenterBoxAABB('wh_grid_pole', -7.2, 1.6, -1.5, 0.65, 3.2, 0.65),
  ];
}

export function createSolarCellTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#07152e');
  grad.addColorStop(0.5, '#0e2a57');
  grad.addColorStop(1, '#040d1d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const cols = 6;
  const rows = 12;
  const cw = 512 / cols;
  const ch = 512 / rows;

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.24)';
  ctx.lineWidth = 1;
  for (let c = 0; c < cols; c++) {
    for (let b = 1; b <= 4; b++) {
      const bx = c * cw + (cw * b) / 5;
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx, 512);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = 'rgba(226, 232, 240, 0.48)';
  ctx.lineWidth = 2;
  for (let c = 0; c <= cols; c++) {
    ctx.beginPath();
    ctx.moveTo(c * cw, 0);
    ctx.lineTo(c * cw, 512);
    ctx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * ch);
    ctx.lineTo(512, r * ch);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(241, 245, 249, 0.78)';
  ctx.fillRect(0, 253, 512, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createPlasterWallTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e6ddd0';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % 512;
    const y = (i * 137) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(100, 116, 139, 0.12)' : 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(x, y, 3, 2);
  }
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.24)';
  ctx.lineWidth = 2;
  for (let y = 128; y < 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createRoofTileTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 512, 512);

  for (let x = 0; x < 512; x += 32) {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x, 0, 4, 512);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.fillRect(x + 4, 0, 3, 512);
  }
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.lineWidth = 2;
  for (let y = 0; y < 512; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createSandwichPanelTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c4d0de';
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 32) {
    ctx.fillStyle = 'rgba(71, 85, 105, 0.28)';
    ctx.fillRect(0, y, 512, 3);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.36)';
    ctx.fillRect(0, y + 3, 512, 2);
  }
  ctx.fillStyle = 'rgba(30, 41, 59, 0.36)';
  for (let x = 0; x < 512; x += 128) {
    ctx.fillRect(x, 0, 3, 512);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createTechRoomWallTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#233044';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 1400; i++) {
    const x = (i * 67) % 512;
    const y = (i * 149) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(15, 23, 42, 0.2)' : 'rgba(148, 163, 184, 0.05)';
    ctx.fillRect(x, y, 2, 2);
  }

  for (let x = 0; x < 512; x += 128) {
    ctx.fillStyle = '#151e2e';
    ctx.fillRect(x, 0, 4, 512);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.fillRect(x + 4, 0, 2, 512);
  }
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.lineWidth = 3;
  for (let y = 128; y < 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Lower industrial wainscot band for strong architectural contrast behind bases & cables
  ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
  ctx.fillRect(0, 392, 512, 120);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.fillRect(0, 390, 512, 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createTechFloorTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#2d3a4b';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 1600; i++) {
    const x = (i * 83) % 512;
    const y = (i * 173) % 512;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.18)';
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.5)';
  ctx.lineWidth = 2;
  for (let p = 64; p < 512; p += 64) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createAsphaltYardTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#252d38';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 3500; i++) {
    const x = (i * 97) % 512;
    const y = (i * 193) % 512;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 12]);
  ctx.strokeRect(24, 24, 464, 464);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createLawnYardTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#4f7a43';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 2500; i++) {
    const x = (i * 89) % 512;
    const y = (i * 179) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(134, 239, 172, 0.08)' : 'rgba(20, 83, 45, 0.14)';
    ctx.fillRect(x, y, 3, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function drawInverterScreen(
  canvas: HTMLCanvasElement,
  params: {
    pvKw: number;
    loadKw: number;
    batKw: number;
    gridKw: number;
    socPct: number;
    phases: 1 | 3;
    blackout: boolean;
    invKw: number;
  },
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const s = 512;
  ctx.clearRect(0, 0, s, s);

  const metalGrad = ctx.createLinearGradient(0, 0, s, s);
  metalGrad.addColorStop(0, '#e2e8f0');
  metalGrad.addColorStop(0.5, '#cbd5e1');
  metalGrad.addColorStop(1, '#94a3b8');
  ctx.fillStyle = metalGrad;
  ctx.beginPath();
  ctx.arc(256, 256, 250, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 6;
  ctx.stroke();

  ctx.fillStyle = '#0f4c81';
  ctx.font = 'bold 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`HYBRID ${params.invKw}kW`, 256, 86);

  const leds = [
    { label: 'DC', x: 148, col: params.pvKw > 0.05 ? '#22c55e' : '#475569' },
    { label: 'AC', x: 218, col: params.blackout ? '#475569' : '#22c55e' },
    { label: 'ON', x: 294, col: '#22c55e' },
    { label: 'UPS', x: 366, col: params.blackout ? '#f59e0b' : '#475569' },
  ];
  ctx.font = 'bold 13px sans-serif';
  for (const led of leds) {
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(led.x, 114, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = led.col;
    ctx.beginPath();
    ctx.arc(led.x, 114, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1e293b';
    ctx.fillText(led.label, led.x, 136);
  }

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(108, 152, 296, 204);
  ctx.fillStyle = '#ecfeff';
  ctx.fillRect(114, 158, 284, 192);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${params.phases}Ф ${params.phases === 3 ? '400V' : '230V'}`, 124, 178);
  ctx.textAlign = 'right';
  ctx.fillText(params.blackout ? 'BACKUP <10ms' : 'GRID SYNC', 388, 178);

  const drawQuad = (cx: number, cy: number, title: string, val: string, col: string) => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, cx, cy - 5);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(val, cx, cy + 12);
  };

  drawQuad(166, 224, 'PV', `${params.pvKw.toFixed(1)}kW`, '#f59e0b');
  drawQuad(346, 224, 'GRID', params.blackout ? 'OFF' : `${params.gridKw.toFixed(1)}`, params.blackout ? '#ef4444' : '#6366f1');
  drawQuad(166, 304, `BAT ${params.socPct}%`, `${params.batKw >= 0 ? '+' : ''}${params.batKw.toFixed(1)}`, '#10b981');
  drawQuad(346, 304, 'LOAD', `${params.loadKw.toFixed(1)}kW`, '#0284c7');

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(256, 264, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = params.blackout ? '#f59e0b' : '#16a34a';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = params.blackout ? '#d97706' : '#16a34a';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(params.blackout ? 'UPS' : 'ON', 256, 269);

  const keys = ['Esc', '▲', '▼', 'OK'];
  keys.forEach((lbl, idx) => {
    const kx = 148 + idx * 72;
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.fillRect(kx - 22, 384, 44, 34);
    ctx.strokeRect(kx - 22, 384, 44, 34);
    ctx.fillStyle = '#1d4ed8';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(lbl, kx, 406);
  });
}

export function drawBatteryDial(canvas: HTMLCanvasElement, socPct: number, flowKw: number, totalKwh: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, 256, 256);

  ctx.fillStyle = '#09111f';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  const col = flowKw > 0.05 ? '#38bdf8' : flowKw < -0.05 ? '#10b981' : '#f59e0b';
  const modeLbl = flowKw > 0.05 ? 'CHARGE' : flowKw < -0.05 ? 'SUPPLY' : 'IDLE';

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = col;
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(128, 128, 96, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * Math.max(5, socPct)) / 100);
  ctx.stroke();

  ctx.fillStyle = '#93c5fd';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`LiFePO4 · ${totalKwh.toFixed(0)} kWh`, 128, 86);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 50px monospace';
  ctx.fillText(`${socPct}%`, 128, 146);

  ctx.fillStyle = col;
  ctx.font = 'bold 18px monospace';
  ctx.fillText(`${modeLbl} ${flowKw >= 0 ? '+' : ''}${flowKw.toFixed(1)}kW`, 128, 184);
}

export function drawBreakerShieldCanvas(
  canvas: HTMLCanvasElement,
  params: {
    phases: 1 | 3;
    blackout: boolean;
    includePanels: boolean;
    includeBattery: boolean;
    breakerStates: boolean[];
    loadWarning: boolean;
  },
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 512, 640);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(22, 24, 468, 592);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(32, 34, 448, 42);
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`SHIELD ${params.phases}Ф · SPD + MCB + AVR`, 46, 61);

  const drawDinDevice = (
    x: number,
    y: number,
    w: number,
    h: number,
    title: string,
    sub: string,
    leverColor: string,
    isOn: boolean,
  ) => {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = isOn ? '#22c55e' : '#ef4444';
    ctx.fillRect(x + w / 2 - 12, y + 16, 24, 9);

    ctx.fillStyle = leverColor;
    ctx.fillRect(x + 8, isOn ? y + 48 : y + 66, w - 16, 18);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(title, x + w / 2, y + h - 28);
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(sub, x + w / 2, y + h - 10);
  };

  ctx.fillStyle = '#64748b';
  ctx.fillRect(36, 150, 440, 12);

  drawDinDevice(44, 102, 76, 126, 'PV SPD', '1000V', '#f59e0b', params.includePanels);
  drawDinDevice(128, 102, 76, 126, 'BAT DC', '125A', '#10b981', params.includeBattery);
  drawDinDevice(212, 102, 76, 126, 'AC IN', params.phases === 3 ? '3P C40' : 'C40', '#6366f1', !params.blackout);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(296, 102, 82, 126);
  ctx.strokeStyle = '#64748b';
  ctx.strokeRect(296, 102, 82, 126);
  ctx.fillStyle = '#090d16';
  ctx.fillRect(306, 118, 62, 46);
  ctx.fillStyle = params.blackout ? '#ef4444' : '#34d399';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(params.blackout ? '000V' : params.phases === 3 ? '398V' : '231V', 337, 148);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('RELAY', 337, 200);
  ctx.fillText('ZUBR', 337, 218);

  drawDinDevice(386, 102, 82, 126, 'AVR', params.blackout ? 'II:UPS' : 'I:SYNC', '#0284c7', true);

  ctx.fillStyle = '#64748b';
  ctx.fillRect(36, 315, 440, 12);
  for (let i = 0; i < 4; i++) {
    const active = params.breakerStates[i] ?? true;
    drawDinDevice(
      44 + i * 108,
      268,
      96,
      126,
      `QF${i + 1}`,
      i < 2 ? 'CRIT' : 'AUTO',
      params.loadWarning && active ? '#ef4444' : '#0284c7',
      active,
    );
  }

  ctx.fillStyle = '#64748b';
  ctx.fillRect(36, 476, 440, 12);
  for (let i = 0; i < 4; i++) {
    const active = params.breakerStates[4 + i] ?? true;
    drawDinDevice(
      44 + i * 108,
      430,
      96,
      126,
      `QF${5 + i}`,
      i === 0 ? 'LIGHT' : 'POWER',
      params.blackout && i > 0 ? '#64748b' : '#2563eb',
      active && !(params.blackout && i > 0),
    );
  }

  ctx.fillStyle = '#eab308';
  ctx.fillRect(46, 578, 196, 22);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('PE GROUND BAR 10mm²', 144, 594);

  ctx.fillStyle = '#2563eb';
  ctx.fillRect(268, 578, 196, 22);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('NEUTRAL BUS (N)', 366, 594);
}

export function drawMeterScreen(canvas: HTMLCanvasElement, gridKw: number, blackout: boolean) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = blackout ? '#2d0a12' : '#082032';
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = blackout ? '#ef4444' : gridKw < -0.05 ? '#34d399' : '#38bdf8';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 154);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(blackout ? 'LINE FAULT' : gridKw < -0.05 ? 'NET BILLING' : 'SMART METER', 128, 38);

  ctx.fillStyle = blackout ? '#f87171' : gridKw < -0.05 ? '#34d399' : '#93c5fd';
  ctx.font = 'bold 34px monospace';
  ctx.fillText(
    blackout
      ? 'OFFLINE'
      : `${gridKw < 0 ? '+' : ''}${Math.abs(gridKw).toFixed(2)} kW`,
    128,
    92,
  );

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(
    blackout ? 'ISOLATED <10ms' : gridKw < -0.05 ? 'EXPORT -> GRID' : 'IMPORT <- GRID',
    128,
    134,
  );
}

export interface DetailedHomeHandles {
  group: THREE.Group;
  homeWinMat: THREE.MeshStandardMaterial;
  homeAcFan: THREE.Mesh;
  homeWinterRoof: THREE.Mesh;
  homeCarportGroup: THREE.Group;
  homePorchLightMat: THREE.MeshStandardMaterial;
  homeLawnMat: THREE.MeshStandardMaterial;
}

export function buildDetailedHome(params: {
  trackDisp: <T extends { dispose: () => void }>(item: T) => T;
  maxAniso: number;
  isSoftwareGl: boolean;
  darkMetalMat: THREE.Material;
  aluminumMat: THREE.Material;
  blackAnodizedMat: THREE.Material;
  housingWhiteMat: THREE.Material;
  winterSnowMat: THREE.Material;
}): DetailedHomeHandles {
  const {
    trackDisp,
    maxAniso,
    isSoftwareGl,
    darkMetalMat,
    aluminumMat,
    blackAnodizedMat,
    housingWhiteMat,
    winterSnowMat,
  } = params;

  const group = new THREE.Group();

  const plasterTex = trackDisp(createPlasterWallTexture(maxAniso));
  const roofTex = trackDisp(createRoofTileTexture(maxAniso));
  const lawnTex = trackDisp(createLawnYardTexture(maxAniso));
  const techWallTex = trackDisp(createTechRoomWallTexture(maxAniso));
  const techFloorTex = trackDisp(createTechFloorTexture(maxAniso));

  const wallMat = trackDisp(
    new THREE.MeshStandardMaterial({ map: plasterTex, roughness: 0.84, metalness: 0.04 }),
  );
  const techWallMat = trackDisp(
    new THREE.MeshStandardMaterial({ map: techWallTex, roughness: 0.88, metalness: 0.08 }),
  );
  const stonePlinthMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x3b4758, roughness: 0.88, metalness: 0.08 }),
  );
  const timberMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x92623a, roughness: 0.72, metalness: 0.04 }),
  );
  const roofMat = trackDisp(
    new THREE.MeshStandardMaterial({ map: roofTex, color: 0x475569, roughness: 0.56, metalness: 0.36 }),
  );
  const techFloorMat = trackDisp(
    new THREE.MeshStandardMaterial({ map: techFloorTex, roughness: 0.64, metalness: 0.16 }),
  );
  const techSafetyStripeMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.46, metalness: 0.18 }),
  );
  const techLedMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x7dd3fc,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    }),
  );
  const paveStoneMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.84, metalness: 0.06 }),
  );
  const homeLawnMat = trackDisp(
    new THREE.MeshStandardMaterial({ map: lawnTex, color: 0xffffff, roughness: 0.92, metalness: 0.02 }),
  );
  const glassTrimMat = trackDisp(
    new THREE.MeshPhysicalMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: isSoftwareGl ? 0.24 : 0.2,
      roughness: 0.08,
      depthWrite: false,
    }),
  );

  // Landscaped Residential Yard & Concrete Driveway (x: -7.5 .. +9.7)
  const lawn = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(17.4, 0.06, 10.6)), homeLawnMat);
  lawn.position.set(1.1, 0.0, 0.3);
  lawn.receiveShadow = true;
  group.add(lawn);

  const driveway = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(4.6, 0.04, 3.3)), paveStoneMat);
  driveway.position.set(-2.95, 0.03, 3.15);
  driveway.receiveShadow = true;
  const frontPath = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.5, 0.04, 2.8)), paveStoneMat);
  frontPath.position.set(2.3, 0.03, 3.25);
  frontPath.receiveShadow = true;
  const terraceDeck = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(3.8, 0.08, 3.4)), timberMat);
  terraceDeck.position.set(7.35, 0.05, -0.2);
  terraceDeck.receiveShadow = true;
  group.add(driveway, frontPath, terraceDeck);

  // Perimeter Fence (clean clearance outside carport and utility pole)
  const fenceBack = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(17.0, 1.05, 0.09)), timberMat);
  fenceBack.position.set(1.1, 0.54, -4.75);
  const fenceLeft = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.09, 1.05, 9.7)), timberMat);
  fenceLeft.position.set(-7.45, 0.54, 0.1);
  const fenceRight = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.09, 1.05, 9.7)), timberMat);
  fenceRight.position.set(9.65, 0.54, 0.1);
  group.add(fenceBack, fenceLeft, fenceRight);

  // Stylized Garden Trees (back perimeter, clear of fences & roofs)
  const barkMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 }));
  const leafMat1 = trackDisp(new THREE.MeshStandardMaterial({ color: 0x2e6f40, roughness: 0.85 }));
  const leafMat2 = trackDisp(new THREE.MeshStandardMaterial({ color: 0x3b8c52, roughness: 0.82 }));
  const treeCoords: Array<[number, number, number]> = [
    [-6.4, -3.5, 1.05],
    [-1.4, -3.7, 0.95],
    [6.1, -3.6, 1.1],
    [8.2, -3.4, 0.88],
  ];
  for (const [tx, tz, sc] of treeCoords) {
    const tree = new THREE.Group();
    tree.position.set(tx, 0.03, tz);
    tree.scale.setScalar(sc);
    const trunk = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.11, 0.16, 1.35, 8)), barkMat);
    trunk.position.y = 0.67;
    trunk.castShadow = true;
    const c1 = new THREE.Mesh(trackDisp(new THREE.DodecahedronGeometry(0.68, 1)), leafMat1);
    c1.position.set(0, 1.55, 0);
    c1.castShadow = true;
    const c2 = new THREE.Mesh(trackDisp(new THREE.DodecahedronGeometry(0.52, 1)), leafMat2);
    c2.position.set(0.28, 1.95, 0.15);
    const c3 = new THREE.Mesh(trackDisp(new THREE.DodecahedronGeometry(0.46, 1)), leafMat1);
    c3.position.set(-0.25, 1.88, -0.15);
    tree.add(trunk, c1, c2, c3);
    group.add(tree);
  }

  // --- LEFT WING: ARCHITECTURAL CUTAWAY TECHNICAL & UTILITY ROOM (x: -5.6 .. -0.3, z: -2.3 .. +1.7) ---
  const techPlinth = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.35, 0.24, 4.05)), stonePlinthMat);
  techPlinth.position.set(-2.95, 0.12, -0.3);
  techPlinth.receiveShadow = true;
  const techFloor = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.2, 0.03, 3.88)), techFloorMat);
  techFloor.position.set(-2.95, 0.255, -0.3);
  techFloor.receiveShadow = true;

  const techBackWall = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.3, 2.7, 0.18)), wallMat);
  techBackWall.position.set(-2.95, 1.59, -2.18);
  techBackWall.castShadow = true;
  techBackWall.receiveShadow = true;

  const techLeftWall = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.18, 2.7, 3.9)), wallMat);
  techLeftWall.position.set(-5.52, 1.59, -0.3);
  techLeftWall.castShadow = true;

  // High-contrast matte dark-slate interior lining inside cutaway technical room (0.13m+ clear of equipment)
  const techBackInnerWall = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.1, 2.66, 0.02)), techWallMat);
  techBackInnerWall.position.set(-2.95, 1.59, -2.08);
  techBackInnerWall.receiveShadow = true;

  const techLeftInnerWall = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.02, 2.66, 3.86)), techWallMat);
  techLeftInnerWall.position.set(-5.42, 1.59, -0.3);
  techLeftInnerWall.receiveShadow = true;

  const techRightInnerWall = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.02, 2.66, 3.74)), techWallMat);
  techRightInnerWall.position.set(-0.305, 1.59, -0.24);
  techRightInnerWall.receiveShadow = true;

  const techMountRail = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(4.85, 0.055, 0.025)), darkMetalMat);
  techMountRail.position.set(-2.9, 1.48, -2.06);

  const techFloorEdgeStripe = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.12, 0.012, 0.06)), techSafetyStripeMat);
  techFloorEdgeStripe.position.set(-2.95, 0.272, 1.58);

  const techBackRoof = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.5, 0.14, 2.25)), roofMat);
  techBackRoof.position.set(-2.95, 2.94, -1.28);
  techBackRoof.castShadow = true;

  const techCeilingLed = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(4.2, 0.035, 0.12)), techLedMat);
  techCeilingLed.position.set(-2.95, 2.85, -1.18);

  const cornerColGeo = trackDisp(new THREE.BoxGeometry(0.12, 2.68, 0.12));
  const colFrontLeft = new THREE.Mesh(cornerColGeo, darkMetalMat);
  colFrontLeft.position.set(-5.52, 1.58, 1.62);
  const topSideBeam = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.12, 0.12, 3.9)), darkMetalMat);
  topSideBeam.position.set(-5.52, 2.88, -0.3);
  const frontGlassCurb = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.15, 0.22, 0.05)), glassTrimMat);
  frontGlassCurb.position.set(-2.95, 0.36, 1.62);
  frontGlassCurb.renderOrder = 2;

  group.add(
    techPlinth,
    techFloor,
    techFloorEdgeStripe,
    techBackWall,
    techLeftWall,
    techBackInnerWall,
    techLeftInnerWall,
    techRightInnerWall,
    techMountRail,
    techBackRoof,
    techCeilingLed,
    colFrontLeft,
    topSideBeam,
    frontGlassCurb,
  );

  // --- RIGHT WING: DETAILED GABLE LIVING COTTAGE (x: -0.3 .. +4.9, z: -2.3 .. +2.1) ---
  const mainPlinth = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.35, 0.24, 4.55)), stonePlinthMat);
  mainPlinth.position.set(2.3, 0.12, -0.1);
  mainPlinth.receiveShadow = true;

  const mainBody = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.18, 2.66, 4.38)), wallMat);
  mainBody.position.set(2.3, 1.57, -0.1);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;

  const timberBand = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.75, 2.62, 0.06)), timberMat);
  timberBand.position.set(2.3, 1.57, 2.1);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-2.55, 0);
  gableShape.lineTo(2.55, 0);
  gableShape.lineTo(0, 1.5);
  gableShape.closePath();
  const gableGeo = trackDisp(new THREE.ExtrudeGeometry(gableShape, { depth: 5.7, bevelEnabled: false }));
  gableGeo.rotateY(Math.PI / 2);
  const mainRoof = new THREE.Mesh(gableGeo, roofMat);
  mainRoof.position.set(-0.55, 2.85, -0.1);
  mainRoof.castShadow = true;
  mainRoof.receiveShadow = true;

  const snowShape = new THREE.Shape();
  snowShape.moveTo(-2.5, 0.03);
  snowShape.lineTo(2.5, 0.03);
  snowShape.lineTo(0, 1.53);
  snowShape.closePath();
  const snowGeo = trackDisp(new THREE.ExtrudeGeometry(snowShape, { depth: 5.62, bevelEnabled: false }));
  snowGeo.rotateY(Math.PI / 2);
  const homeWinterRoof = new THREE.Mesh(snowGeo, winterSnowMat);
  homeWinterRoof.position.set(-0.51, 2.86, -0.1);
  homeWinterRoof.visible = false;

  const chimney = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.42, 0.95, 0.42)), stonePlinthMat);
  chimney.position.set(4.15, 4.15, -0.55);
  chimney.castShadow = true;
  const chimneyCap = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.52, 0.08, 0.52)), darkMetalMat);
  chimneyCap.position.set(4.15, 4.66, -0.55);

  const porchStep1 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.5, 0.12, 0.65)), stonePlinthMat);
  porchStep1.position.set(2.3, 0.06, 2.48);
  const porchCanopy = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.65, 0.1, 0.85)), darkMetalMat);
  porchCanopy.position.set(2.3, 2.28, 2.48);
  porchCanopy.castShadow = true;
  const frontDoor = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.92, 1.92, 0.08)), darkMetalMat);
  frontDoor.position.set(2.3, 1.2, 2.13);
  const doorHandle = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.05, 0.34, 0.05)), aluminumMat);
  doorHandle.position.set(2.62, 1.18, 2.18);

  const homePorchLightMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      roughness: 0.25,
    }),
  );
  const porchLamp = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.18, 0.22, 0.12)), homePorchLightMat);
  porchLamp.position.set(1.68, 1.88, 2.16);

  const homeWinMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    }),
  );
  const addWindow = (wx: number, wy: number, wz: number, rotY = 0, w = 1.15, h = 1.08) => {
    const wg = new THREE.Group();
    wg.position.set(wx, wy, wz);
    wg.rotation.y = rotY;
    const frame = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.06)), darkMetalMat);
    const glass = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(w, h, 0.075)), homeWinMat);
    const mullionV = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.05, h, 0.09)), darkMetalMat);
    const mullionH = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(w, 0.05, 0.09)), darkMetalMat);
    const sill = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(w + 0.18, 0.06, 0.14)), stonePlinthMat);
    sill.position.y = -h / 2 - 0.04;
    sill.position.z = 0.04;
    wg.add(frame, glass, mullionV, mullionH, sill);
    group.add(wg);
  };
  addWindow(0.68, 1.48, 2.12, 0, 1.18, 1.12);
  addWindow(3.92, 1.48, 2.12, 0, 1.18, 1.12);
  addWindow(4.92, 1.52, 0.55, Math.PI / 2, 1.35, 1.25);

  const homeAcBox = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.28, 0.58, 0.78)), housingWhiteMat);
  homeAcBox.position.set(5.04, 0.78, -1.25);
  homeAcBox.castShadow = true;
  const homeAcFan = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 10)), darkMetalMat);
  homeAcFan.rotation.z = Math.PI / 2;
  homeAcFan.position.set(5.19, 0.78, -1.25);

  // Well pump positioned cleanly behind rear wall clear of carport posts & AC unit
  const homeWellPump = new THREE.Mesh(
    trackDisp(new THREE.CylinderGeometry(0.18, 0.18, 0.46, 14)),
    trackDisp(new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.3, metalness: 0.55 })),
  );
  homeWellPump.position.set(5.18, 0.44, -2.55);

  const commMast = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.03, 0.03, 0.45, 8)), aluminumMat);
  commMast.position.set(0.05, 3.08, 2.28);
  const commDish = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.32, 0.04, 0.24)), housingWhiteMat);
  commDish.position.set(0.05, 3.3, 2.3);
  commDish.rotation.x = 0.45;

  // Optional Right-Side Solar Carport / Patio Pergola Structure (x: 5.55..9.15, inside fence x=9.65)
  const homeCarportGroup = new THREE.Group();
  const cpPostGeo = trackDisp(new THREE.BoxGeometry(0.12, 2.75, 0.12));
  for (const [px, pz] of [
    [5.55, -1.85],
    [9.15, -1.85],
    [5.55, 1.45],
    [9.15, 1.45],
  ]) {
    const post = new THREE.Mesh(cpPostGeo, darkMetalMat);
    post.position.set(px, 1.38, pz);
    post.castShadow = true;
    homeCarportGroup.add(post);
  }
  const cpBeam1 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(3.8, 0.12, 0.14)), darkMetalMat);
  cpBeam1.position.set(7.35, 2.74, -1.85);
  const cpBeam2 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(3.8, 0.12, 0.14)), darkMetalMat);
  cpBeam2.position.set(7.35, 2.74, 1.45);
  homeCarportGroup.add(cpBeam1, cpBeam2);
  homeCarportGroup.visible = false;

  group.add(
    mainPlinth,
    mainBody,
    timberBand,
    mainRoof,
    homeWinterRoof,
    chimney,
    chimneyCap,
    porchStep1,
    porchCanopy,
    frontDoor,
    doorHandle,
    porchLamp,
    homeAcBox,
    homeAcFan,
    homeWellPump,
    commMast,
    commDish,
    homeCarportGroup,
  );

  return {
    group,
    homeWinMat,
    homeAcFan,
    homeWinterRoof,
    homeCarportGroup,
    homePorchLightMat,
    homeLawnMat,
  };
}

export interface DetailedWarehouseHandles {
  group: THREE.Group;
  whHighBayMat: THREE.MeshStandardMaterial;
  whChillerFan1: THREE.Mesh;
  whChillerFan2: THREE.Mesh;
  whWinterRoof: THREE.Mesh;
  whForkliftGroup: THREE.Group;
  whServerLedMat: THREE.MeshStandardMaterial;
}

export function buildDetailedWarehouse(params: {
  trackDisp: <T extends { dispose: () => void }>(item: T) => T;
  maxAniso: number;
  isSoftwareGl: boolean;
  darkMetalMat: THREE.Material;
  aluminumMat: THREE.Material;
  blackAnodizedMat: THREE.Material;
  housingWhiteMat: THREE.Material;
  winterSnowMat: THREE.Material;
}): DetailedWarehouseHandles {
  const {
    trackDisp,
    maxAniso,
    isSoftwareGl,
    darkMetalMat,
    aluminumMat,
    blackAnodizedMat,
    housingWhiteMat,
    winterSnowMat,
  } = params;

  const group = new THREE.Group();

  const sandwichTex = trackDisp(createSandwichPanelTexture(maxAniso));
  const asphaltTex = trackDisp(createAsphaltYardTexture(maxAniso));
  const techWallTex = trackDisp(createTechRoomWallTexture(maxAniso));
  const techFloorTex = trackDisp(createTechFloorTexture(maxAniso));

  const claddingMat = trackDisp(
    new THREE.MeshStandardMaterial({ map: sandwichTex, roughness: 0.48, metalness: 0.36 }),
  );
  const techWallMat = trackDisp(
    new THREE.MeshStandardMaterial({ map: techWallTex, roughness: 0.88, metalness: 0.08 }),
  );
  const asphaltMat = trackDisp(
    new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.88, metalness: 0.08 }),
  );
  const concreteMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.82, metalness: 0.08 }),
  );
  const safetyYellowMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42, metalness: 0.25 }),
  );
  const safetyOrangeMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.36, metalness: 0.28 }),
  );
  const dockDoorMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.52 }),
  );
  const roofDeckMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.62, metalness: 0.42 }),
  );
  const epoxyFloorMat = trackDisp(
    new THREE.MeshStandardMaterial({ map: techFloorTex, roughness: 0.58, metalness: 0.18 }),
  );
  const techLedMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x7dd3fc,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    }),
  );
  const glassTrimMat = trackDisp(
    new THREE.MeshPhysicalMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: isSoftwareGl ? 0.22 : 0.18,
      roughness: 0.08,
      depthWrite: false,
    }),
  );

  // Asphalt Logistics Yard & Concrete Loading Apron (x: -8.6 .. +8.6)
  const yard = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(17.8, 0.06, 11.4)), asphaltMat);
  yard.position.set(0.0, 0.0, 0.35);
  yard.receiveShadow = true;
  group.add(yard);

  const loadingApron = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(12.2, 0.08, 4.4)), concreteMat);
  loadingApron.position.set(-0.2, 0.05, 2.8);
  loadingApron.receiveShadow = true;
  group.add(loadingApron);

  // --- LEFT BAY: CUTAWAY ELECTRICAL, BATTERY & WMS SERVER ROOM (x: -6.0 .. -0.6, z: -2.6 .. +2.2) ---
  const techPlinth = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.45, 0.24, 4.85)), concreteMat);
  techPlinth.position.set(-3.3, 0.12, -0.2);
  techPlinth.receiveShadow = true;
  const techFloor = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.3, 0.03, 4.7)), epoxyFloorMat);
  techFloor.position.set(-3.3, 0.255, -0.2);
  techFloor.receiveShadow = true;

  const techBackWall = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.4, 3.2, 0.18)), claddingMat);
  techBackWall.position.set(-3.3, 1.84, -2.55);
  techBackWall.castShadow = true;
  techBackWall.receiveShadow = true;

  const techLeftWall = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.18, 3.2, 4.8)), claddingMat);
  techLeftWall.position.set(-5.92, 1.84, -0.2);
  techLeftWall.castShadow = true;

  // High-contrast matte dark-slate interior lining inside electrical bay (0.18m+ clear of equipment)
  const techBackInnerWall = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.26, 3.16, 0.02)), techWallMat);
  techBackInnerWall.position.set(-3.3, 1.84, -2.45);
  techBackInnerWall.receiveShadow = true;

  const techLeftInnerWall = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.02, 3.16, 4.66)), techWallMat);
  techLeftInnerWall.position.set(-5.82, 1.84, -0.2);
  techLeftInnerWall.receiveShadow = true;

  const techRightInnerWall = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.02, 3.16, 4.7)), techWallMat);
  techRightInnerWall.position.set(-0.59, 1.84, -0.18);
  techRightInnerWall.receiveShadow = true;

  const techMountRail = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(4.95, 0.06, 0.025)), darkMetalMat);
  techMountRail.position.set(-3.25, 1.54, -2.43);

  const techFloorEdgeStripe = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.2, 0.012, 0.065)), safetyYellowMat);
  techFloorEdgeStripe.position.set(-3.3, 0.272, 2.09);

  const techBackRoof = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.55, 0.16, 2.45)), roofDeckMat);
  techBackRoof.position.set(-3.3, 3.45, -1.42);
  techBackRoof.castShadow = true;
  techBackRoof.receiveShadow = true;

  const techCeilingLed = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(4.35, 0.04, 0.14)), techLedMat);
  techCeilingLed.position.set(-3.3, 3.35, -1.35);

  const colGeo = trackDisp(new THREE.BoxGeometry(0.16, 3.22, 0.16));
  const frontColL = new THREE.Mesh(colGeo, darkMetalMat);
  frontColL.position.set(-5.92, 1.85, 2.15);
  const topLeftBeam = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.14, 0.16, 4.8)), darkMetalMat);
  topLeftBeam.position.set(-5.92, 3.38, -0.2);
  const glassCurb = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.15, 0.26, 0.06)), glassTrimMat);
  glassCurb.position.set(-3.3, 0.38, 2.15);
  glassCurb.renderOrder = 2;

  const bollardGeo = trackDisp(new THREE.CylinderGeometry(0.06, 0.06, 0.56, 10));
  for (const bx of [-5.7, -4.1, -2.5, -0.5, 1.6, 3.8, 5.45]) {
    const b = new THREE.Mesh(bollardGeo, safetyYellowMat);
    b.position.set(bx, 0.34, 2.85);
    b.castShadow = true;
    group.add(b);
  }

  // WMS Server Cabinet inside Electrical Bay (front-left corner x=-5.45, z=0.75, clear of battery stacks)
  const serverCab = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.55, 1.55, 0.65)), blackAnodizedMat);
  serverCab.position.set(-5.45, 1.02, 0.75);
  serverCab.castShadow = true;
  const whServerLedMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.0,
    }),
  );
  for (let r = 0; r < 5; r++) {
    const strip = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.03, 0.05, 0.48)), whServerLedMat);
    strip.position.set(-5.16, 0.58 + r * 0.24, 0.75);
    group.add(strip);
  }

  group.add(
    techPlinth,
    techFloor,
    techFloorEdgeStripe,
    techBackWall,
    techLeftWall,
    techBackInnerWall,
    techLeftInnerWall,
    techRightInnerWall,
    techMountRail,
    techBackRoof,
    techCeilingLed,
    frontColL,
    topLeftBeam,
    glassCurb,
    serverCab,
  );

  // --- RIGHT BAY: INDUSTRIAL LOGISTICS & COLD-STORAGE HALL (x: -0.6 .. +5.4, z: -2.6 .. +2.6) ---
  const hallPlinth = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(6.1, 0.24, 5.3)), concreteMat);
  hallPlinth.position.set(2.4, 0.12, 0.0);
  hallPlinth.receiveShadow = true;

  const hallBody = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.95, 3.16, 5.12)), claddingMat);
  hallBody.position.set(2.4, 1.82, 0.0);
  hallBody.castShadow = true;
  hallBody.receiveShadow = true;

  const hallRoof = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(6.18, 0.18, 5.36)), roofDeckMat);
  hallRoof.position.set(2.4, 3.45, 0.0);
  hallRoof.castShadow = true;
  hallRoof.receiveShadow = true;

  const parapetFront = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(6.2, 0.14, 0.12)), darkMetalMat);
  parapetFront.position.set(2.4, 3.58, 2.62);
  const parapetRight = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.12, 0.14, 5.36)), darkMetalMat);
  parapetRight.position.set(5.43, 3.58, 0.0);

  // Winter snow cap sits below solar rail height (3.56 vs rails 3.66, panels 3.88)
  const whWinterRoof = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(11.2, 0.04, 4.95)), winterSnowMat);
  whWinterRoof.position.set(-0.3, 3.56, -0.1);
  whWinterRoof.visible = false;

  for (const cx of [-0.55, 2.4, 5.35]) {
    const col = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.18, 3.24, 0.18)), darkMetalMat);
    col.position.set(cx, 1.84, 2.58);
    col.castShadow = true;
    group.add(col);
  }

  const dockCanopy = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.2, 0.12, 0.95)), darkMetalMat);
  dockCanopy.position.set(2.4, 2.62, 2.95);
  dockCanopy.castShadow = true;

  for (const dx of [0.92, 3.88]) {
    const doorFrame = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(2.1, 2.15, 0.12)), darkMetalMat);
    doorFrame.position.set(dx, 1.28, 2.56);
    const doorPanel = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.9, 2.0, 0.08)), dockDoorMat);
    doorPanel.position.set(dx, 1.25, 2.6);
    for (let s = 0; s < 4; s++) {
      const slat = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.92, 0.03, 0.1)), blackAnodizedMat);
      slat.position.set(dx, 0.65 + s * 0.42, 2.61);
      group.add(slat);
    }
    const bumperL = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.14, 0.34, 0.16)), safetyYellowMat);
    bumperL.position.set(dx - 0.92, 0.35, 2.68);
    const bumperR = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.14, 0.34, 0.16)), safetyYellowMat);
    bumperR.position.set(dx + 0.92, 0.35, 2.68);
    group.add(doorFrame, doorPanel, bumperL, bumperR);
  }

  const whHighBayMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.15,
      roughness: 0.2,
    }),
  );
  const clerestoryLight = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(5.1, 0.26, 0.08)), whHighBayMat);
  clerestoryLight.position.set(2.4, 3.04, 2.58);
  const sideClerestory = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.08, 0.26, 4.3)), whHighBayMat);
  sideClerestory.position.set(5.4, 3.04, 0.0);

  const chillerPad = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.15, 0.14, 2.2)), concreteMat);
  chillerPad.position.set(6.0, 0.07, -0.7);
  const chillerBody = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.86, 1.24, 1.85)), aluminumMat);
  chillerBody.position.set(6.0, 0.76, -0.7);
  chillerBody.castShadow = true;
  const chillerGrill = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.05, 0.95, 1.55)), darkMetalMat);
  chillerGrill.position.set(6.44, 0.78, -0.7);

  const fanGeo = trackDisp(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 10));
  const whChillerFan1 = new THREE.Mesh(fanGeo, blackAnodizedMat);
  whChillerFan1.rotation.z = Math.PI / 2;
  whChillerFan1.position.set(6.48, 0.78, -1.12);
  const whChillerFan2 = new THREE.Mesh(fanGeo, blackAnodizedMat);
  whChillerFan2.rotation.z = Math.PI / 2;
  whChillerFan2.position.set(6.48, 0.78, -0.28);

  const whForkliftGroup = new THREE.Group();
  whForkliftGroup.position.set(6.15, 0.06, 1.75);
  whForkliftGroup.rotation.y = -0.35;
  const fkBody = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.68, 0.44, 0.96)), safetyOrangeMat);
  fkBody.position.set(0, 0.34, 0);
  fkBody.castShadow = true;
  const fkCage = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.62, 0.62, 0.64)), darkMetalMat);
  fkCage.position.set(0, 0.85, -0.05);
  const fkMast = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.46, 1.15, 0.1)), darkMetalMat);
  fkMast.position.set(0, 0.72, 0.54);
  const fkForkL = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.08, 0.04, 0.62)), aluminumMat);
  fkForkL.position.set(-0.14, 0.14, 0.86);
  const fkForkR = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.08, 0.04, 0.62)), aluminumMat);
  fkForkR.position.set(0.14, 0.14, 0.86);
  const wheelGeo = trackDisp(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 12));
  for (const [wx, wz] of [
    [-0.36, 0.32],
    [0.36, 0.32],
    [-0.34, -0.34],
    [0.34, -0.34],
  ]) {
    const w = new THREE.Mesh(wheelGeo, blackAnodizedMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, 0.14, wz);
    whForkliftGroup.add(w);
  }
  whForkliftGroup.add(fkBody, fkCage, fkMast, fkForkL, fkForkR);

  const yardLightPole = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.05, 0.07, 3.8, 10)), darkMetalMat);
  yardLightPole.position.set(-7.0, 1.9, 2.3);
  const yardLampHead = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.45, 0.08, 0.24)), whHighBayMat);
  yardLampHead.position.set(-6.8, 3.8, 2.3);

  group.add(
    hallPlinth,
    hallBody,
    hallRoof,
    parapetFront,
    parapetRight,
    whWinterRoof,
    dockCanopy,
    clerestoryLight,
    sideClerestory,
    chillerPad,
    chillerBody,
    chillerGrill,
    whChillerFan1,
    whChillerFan2,
    whForkliftGroup,
    yardLightPole,
    yardLampHead,
  );

  return {
    group,
    whHighBayMat,
    whChillerFan1,
    whChillerFan2,
    whWinterRoof,
    whForkliftGroup,
    whServerLedMat,
  };
}

export interface ShieldElementFocusOffset {
  targetOffset: [number, number, number];
  cameraOffset: [number, number, number];
  frameCenter: [number, number, number];
  frameSize: [number, number];
  accentHex: string;
}

export const SHIELD_ELEMENT_FOCUS_OFFSETS: Record<ShieldElementId, ShieldElementFocusOffset> = {
  dc_pv_spd: {
    targetOffset: [-0.24, 1.32, 0.06],
    cameraOffset: [-0.14, 1.40, 1.08],
    frameCenter: [-0.24, 1.32, 0.105],
    frameSize: [0.27, 0.24],
    accentHex: '#f59e0b',
  },
  dc_bat_fuse: {
    targetOffset: [-0.01, 1.32, 0.06],
    cameraOffset: [0.05, 1.38, 1.04],
    frameCenter: [-0.01, 1.32, 0.105],
    frameSize: [0.16, 0.25],
    accentHex: '#10b981',
  },
  ac_in_ats: {
    targetOffset: [0.23, 1.32, 0.06],
    cameraOffset: [0.27, 1.38, 1.10],
    frameCenter: [0.23, 1.32, 0.105],
    frameSize: [0.30, 0.24],
    accentHex: '#6366f1',
  },
  ac_load_groups: {
    targetOffset: [0.0, 0.78, 0.06],
    cameraOffset: [0.10, 0.90, 1.42],
    frameCenter: [0.0, 0.80, 0.105],
    frameSize: [0.78, 0.66],
    accentHex: '#38bdf8',
  },
};

export interface DetailedShieldHandles {
  group: THREE.Group;
  doorPivot: THREE.Group;
  hitProxies: THREE.Mesh[];
  updateState: (params: {
    phases: 1 | 3;
    blackout: boolean;
    includePanels: boolean;
    includeBattery: boolean;
    includeInverter: boolean;
    loadWarning: boolean;
    breakerStates: boolean[];
    selectedShieldElementId: ShieldElementId | null;
  }) => void;
  stepAnimation: (delta: number, elapsed: number, doorOpen: boolean) => void;
}

function makeMiniLabelTex(
  trackDisp: <T extends { dispose: () => void }>(item: T) => T,
  maxAniso: number,
  bg: string,
  fg: string,
  line1: string,
  line2 = '',
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  if (line2) {
    ctx.font = 'bold 21px monospace';
    ctx.fillText(line1, 64, 27);
    ctx.font = 'bold 16px monospace';
    ctx.fillText(line2, 64, 51);
  } else {
    ctx.font = 'bold 23px monospace';
    ctx.fillText(line1, 64, 41);
  }
  const tex = trackDisp(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function drawZubrRelayCanvas(
  canvas: HTMLCanvasElement,
  params: { phases: 1 | 3; blackout: boolean },
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#070c16';
  ctx.fillRect(0, 0, 128, 96);
  ctx.strokeStyle = params.blackout ? '#ef4444' : '#334155';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 124, 92);

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 15px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(params.blackout ? 'FAULT' : 'ZUBR OK', 64, 24);

  ctx.fillStyle = params.blackout ? '#f87171' : '#34d399';
  ctx.font = 'bold 34px monospace';
  ctx.fillText(params.blackout ? '000V' : params.phases === 3 ? '398V' : '231V', 64, 62);

  ctx.fillStyle = params.blackout ? '#fbbf24' : '#38bdf8';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(params.blackout ? 'GRID OFF' : `${params.phases}Ф 50Hz`, 64, 84);
}

export function buildDetailedShieldAssembly(params: {
  trackDisp: <T extends { dispose: () => void }>(item: T) => T;
  maxAniso: number;
  isSoftwareGl: boolean;
  darkMetalMat: THREE.Material;
  aluminumMat: THREE.Material;
  housingWhiteMat: THREE.Material;
}): DetailedShieldHandles {
  const { trackDisp, maxAniso, isSoftwareGl, darkMetalMat, aluminumMat, housingWhiteMat } = params;

  const group = new THREE.Group();

  // Structural materials with distinct roughness / metalness contrast
  const slateBackMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78, metalness: 0.14 }),
  );
  const dinModuleMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.36, metalness: 0.06 }),
  );
  const darkMoldedMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x263142, roughness: 0.44, metalness: 0.22 }),
  );
  const brassMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0xd9a429, roughness: 0.24, metalness: 0.85 }),
  );
  const copperMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0xb86b35, roughness: 0.26, metalness: 0.86 }),
  );
  const ceramicMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.55, metalness: 0.04 }),
  );
  const spdOrangeMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.34, metalness: 0.1 }),
  );
  const batEmeraldMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.34, metalness: 0.14 }),
  );
  const acIndigoMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x6366f1, roughness: 0.34, metalness: 0.12 }),
  );
  const loadBlueMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.34, metalness: 0.12 }),
  );
  const peYellowMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.42, metalness: 0.1 }),
  );
  const nBlueMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.42, metalness: 0.1 }),
  );
  const redCableMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.56, metalness: 0.08 }),
  );
  const blackCableMat = trackDisp(
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6, metalness: 0.08 }),
  );

  // Pedestal, Wall Post & Recessed Cabinet Enclosure (outer footprint 0.92 x 1.24 x 0.30)
  const pedestal = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.98, 0.08, 0.44)), darkMetalMat);
  pedestal.position.y = 0.04;
  const post = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.82, 1.54, 0.08)), darkMetalMat);
  post.position.set(0, 0.8, -0.14);

  const cabBack = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.92, 1.24, 0.05)), housingWhiteMat);
  cabBack.position.set(0, 0.98, -0.085);
  cabBack.castShadow = true;
  const cabTop = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.92, 0.045, 0.25)), housingWhiteMat);
  cabTop.position.set(0, 1.577, 0.065);
  const cabBot = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.92, 0.045, 0.25)), housingWhiteMat);
  cabBot.position.set(0, 0.382, 0.065);
  const cabLeft = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.045, 1.15, 0.25)), housingWhiteMat);
  cabLeft.position.set(-0.437, 0.98, 0.065);
  const cabRight = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.045, 1.15, 0.25)), housingWhiteMat);
  cabRight.position.set(0.437, 0.98, 0.065);

  const innerBackplane = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.83, 1.15, 0.02)), slateBackMat);
  innerBackplane.position.set(0, 0.98, -0.05);
  innerBackplane.receiveShadow = true;

  // Header badge & 3 galvanized 35mm DIN rails
  const headerTex = makeMiniLabelTex(trackDisp, maxAniso, '#0f172a', '#fbbf24', 'SHIELD DIN-35', 'SPD + MCB + AVR');
  const headerPlate = new THREE.Mesh(
    trackDisp(new THREE.BoxGeometry(0.76, 0.065, 0.015)),
    trackDisp(new THREE.MeshBasicMaterial({ map: headerTex })),
  );
  headerPlate.position.set(0, 1.505, -0.032);

  const dinRailGeo = trackDisp(new THREE.BoxGeometry(0.78, 0.042, 0.014));
  for (const ry of [1.32, 1.00, 0.68]) {
    const rail = new THREE.Mesh(dinRailGeo, aluminumMat);
    rail.position.set(0, ry, -0.032);
    group.add(rail);
  }

  const groundStake = new THREE.Mesh(
    trackDisp(new THREE.CylinderGeometry(0.025, 0.025, 0.32, 10)),
    brassMat,
  );
  groundStake.position.set(0.5, 0.12, -0.06);

  group.add(
    pedestal,
    post,
    cabBack,
    cabTop,
    cabBot,
    cabLeft,
    cabRight,
    innerBackplane,
    headerPlate,
    groundStake,
  );

  // Shared miniature sub-geometries
  const poleBodyGeo = trackDisp(new THREE.BoxGeometry(0.046, 0.185, 0.085));
  const poleStepGeo = trackDisp(new THREE.BoxGeometry(0.046, 0.105, 0.11));
  const screwHoleGeo = trackDisp(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 8));
  const flagGeo = trackDisp(new THREE.BoxGeometry(0.024, 0.014, 0.012));
  const toggleBarGeo = trackDisp(new THREE.BoxGeometry(0.034, 0.018, 0.038));

  const createFlagMat = (hex = 0x22c55e) =>
    trackDisp(new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.45, roughness: 0.3 }));

  const addBadge = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    bg: string,
    fg: string,
    l1: string,
    l2 = '',
  ) => {
    const tex = makeMiniLabelTex(trackDisp, maxAniso, bg, fg, l1, l2);
    const badge = new THREE.Mesh(
      trackDisp(new THREE.PlaneGeometry(w, h)),
      trackDisp(new THREE.MeshBasicMaterial({ map: tex })),
    );
    badge.position.set(x, y, z);
    parent.add(badge);
  };

  // --- 1. dc_pv_spd: Top Left (2P DC Breaker + 3-Cartridge SPD 1000V) ---
  const pvGroup = new THREE.Group();
  pvGroup.position.set(-0.25, 1.32, 0.02);

  // 2P DC MCB (local x = -0.07)
  for (const px of [-0.094, -0.046]) {
    const body = new THREE.Mesh(poleBodyGeo, dinModuleMat);
    body.position.set(px, 0, 0);
    body.castShadow = true;
    const step = new THREE.Mesh(poleStepGeo, dinModuleMat);
    step.position.set(px, 0, 0.015);
    const sTop = new THREE.Mesh(screwHoleGeo, brassMat);
    sTop.rotation.x = Math.PI / 2;
    sTop.position.set(px, 0.072, 0.038);
    const sBot = new THREE.Mesh(screwHoleGeo, brassMat);
    sBot.rotation.x = Math.PI / 2;
    sBot.position.set(px, -0.072, 0.038);
    pvGroup.add(body, step, sTop, sBot);
  }
  const pvFlagMat = createFlagMat(0x22c55e);
  const pvFlag = new THREE.Mesh(flagGeo, pvFlagMat);
  pvFlag.position.set(-0.07, 0.038, 0.07);
  const pvTogglePivot = new THREE.Group();
  pvTogglePivot.position.set(-0.07, 0.005, 0.072);
  const pvToggle = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.078, 0.02, 0.042)), spdOrangeMat);
  pvToggle.position.set(0, 0, 0.016);
  pvTogglePivot.add(pvToggle);
  pvTogglePivot.rotation.x = -0.45; // UP = ON
  addBadge(pvGroup, -0.07, -0.044, 0.072, 0.076, 0.034, '#fffbeb', '#b45309', 'PV DC', '2P 25A');

  // PV incoming leads (+ red / - black)
  const pvLeadPos = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.01, 0.01, 0.14, 8)), redCableMat);
  pvLeadPos.position.set(-0.094, 0.15, 0.01);
  const pvLeadNeg = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.01, 0.01, 0.14, 8)), blackCableMat);
  pvLeadNeg.position.set(-0.046, 0.15, 0.01);

  // Type II 1000V DC SPD with 3 pluggable orange varistor cartridges (local x = +0.06)
  const spdBase = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.125, 0.185, 0.08)), darkMoldedMat);
  spdBase.position.set(0.06, 0, 0);
  spdBase.castShadow = true;
  pvGroup.add(spdBase, pvFlag, pvTogglePivot, pvLeadPos, pvLeadNeg);

  const spdFlags: THREE.MeshStandardMaterial[] = [];
  for (let c = 0; c < 3; c++) {
    const cx = 0.02 + c * 0.04;
    const cart = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.034, 0.12, 0.06)), spdOrangeMat);
    cart.position.set(cx, 0.005, 0.052);
    cart.castShadow = true;
    const fMat = createFlagMat(0x22c55e);
    spdFlags.push(fMat);
    const fMesh = new THREE.Mesh(flagGeo, fMat);
    fMesh.position.set(cx, 0.042, 0.084);
    pvGroup.add(cart, fMesh);
  }
  addBadge(pvGroup, 0.06, -0.058, 0.083, 0.105, 0.034, '#fff7ed', '#c2410c', 'SPD II', '1000V');
  group.add(pvGroup);

  // --- 2. dc_bat_fuse: Top Center-Left (125A-200A DC MCCB / NH00 Knife Fuse-Switch) ---
  const batGroup = new THREE.Group();
  batGroup.position.set(-0.01, 1.32, 0.025);

  const batBody = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.142, 0.21, 0.11)), darkMoldedMat);
  batBody.castShadow = true;
  const batShroudTop = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.132, 0.03, 0.095)), housingWhiteMat);
  batShroudTop.position.set(0, 0.11, -0.005);
  const batShroudBot = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.132, 0.03, 0.095)), housingWhiteMat);
  batShroudBot.position.set(0, -0.11, -0.005);

  // Twin NH00 ceramic fuse links visible in recessed pocket
  for (const fx of [-0.034, 0.034]) {
    const fuseCeramic = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.04, 0.065, 0.022)), ceramicMat);
    fuseCeramic.position.set(fx, 0.042, 0.052);
    const bladeTop = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.018, 0.016, 0.02)), copperMat);
    bladeTop.position.set(fx, 0.08, 0.052);
    batGroup.add(fuseCeramic, bladeTop);
  }

  const batFlagMat = createFlagMat(0x10b981);
  const batFlag = new THREE.Mesh(flagGeo, batFlagMat);
  batFlag.position.set(0, 0.085, 0.058);

  const batHandlePivot = new THREE.Group();
  batHandlePivot.position.set(0, -0.01, 0.06);
  const batLever = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.092, 0.024, 0.05)), batEmeraldMat);
  batLever.position.set(0, 0, 0.022);
  batHandlePivot.add(batLever);
  batHandlePivot.rotation.x = -0.45;

  const batLeadPos = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.015, 0.015, 0.11, 10)), redCableMat);
  batLeadPos.position.set(-0.036, -0.16, 0.01);
  const batLeadNeg = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.015, 0.015, 0.11, 10)), blackCableMat);
  batLeadNeg.position.set(0.036, -0.16, 0.01);

  addBadge(batGroup, 0, -0.065, 0.058, 0.115, 0.036, '#ecfdf5', '#065f46', 'BAT NH00', '125A DC');
  batGroup.add(batBody, batShroudTop, batShroudBot, batFlag, batHandlePivot, batLeadPos, batLeadNeg);
  group.add(batGroup);

  // --- 3. ac_in_ats: Top Right (1P+N/3P Main AC MCB + ZUBR Voltage Relay + AVR I-0-II Switch) ---
  const acInGroup = new THREE.Group();
  acInGroup.position.set(0.23, 1.32, 0.02);

  // AC Main Input Breaker (poles at local -0.145, -0.110, optional -0.075 for 3P)
  const poleAcGeo = trackDisp(new THREE.BoxGeometry(0.034, 0.185, 0.085));
  const poleAcStepGeo = trackDisp(new THREE.BoxGeometry(0.034, 0.105, 0.11));
  for (const px of [-0.145, -0.11]) {
    const b = new THREE.Mesh(poleAcGeo, dinModuleMat);
    b.position.set(px, 0, 0);
    b.castShadow = true;
    const st = new THREE.Mesh(poleAcStepGeo, dinModuleMat);
    st.position.set(px, 0, 0.015);
    acInGroup.add(b, st);
  }
  const acPole3Group = new THREE.Group();
  const b3 = new THREE.Mesh(poleAcGeo, dinModuleMat);
  b3.position.set(-0.075, 0, 0);
  const st3 = new THREE.Mesh(poleAcStepGeo, dinModuleMat);
  st3.position.set(-0.075, 0, 0.015);
  acPole3Group.add(b3, st3);
  acInGroup.add(acPole3Group);

  const acFlagMat = createFlagMat(0x22c55e);
  const acFlag = new THREE.Mesh(flagGeo, acFlagMat);
  acFlag.position.set(-0.125, 0.038, 0.07);
  const acTogglePivot = new THREE.Group();
  acTogglePivot.position.set(-0.112, 0.005, 0.072);
  const acToggle = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.088, 0.018, 0.038)), acIndigoMat);
  acToggle.position.set(0, 0, 0.015);
  acTogglePivot.add(acToggle);
  acTogglePivot.rotation.x = -0.45;
  addBadge(acInGroup, -0.115, -0.044, 0.072, 0.082, 0.034, '#eef2ff', '#3730a3', 'AC IN', 'C32/C40');
  acInGroup.add(acFlag, acTogglePivot);

  // ZUBR Digital Voltage Relay (local x = +0.015)
  const zubrBody = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.088, 0.185, 0.09)), dinModuleMat);
  zubrBody.position.set(0.015, 0, 0.002);
  zubrBody.castShadow = true;
  const zubrStep = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.088, 0.115, 0.11)), dinModuleMat);
  zubrStep.position.set(0.015, 0, 0.016);

  const zubrCanvas = document.createElement('canvas');
  zubrCanvas.width = 128;
  zubrCanvas.height = 96;
  const zubrTex = trackDisp(new THREE.CanvasTexture(zubrCanvas));
  zubrTex.colorSpace = THREE.SRGBColorSpace;
  zubrTex.anisotropy = maxAniso;
  drawZubrRelayCanvas(zubrCanvas, { phases: 1, blackout: false });

  const zubrScreen = new THREE.Mesh(
    trackDisp(new THREE.PlaneGeometry(0.072, 0.056)),
    trackDisp(new THREE.MeshBasicMaterial({ map: zubrTex })),
  );
  zubrScreen.position.set(0.015, 0.018, 0.073);

  for (let bIdx = 0; bIdx < 3; bIdx++) {
    const btn = new THREE.Mesh(
      trackDisp(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 8)),
      darkMoldedMat,
    );
    btn.rotation.x = Math.PI / 2;
    btn.position.set(-0.008 + bIdx * 0.023, -0.026, 0.074);
    acInGroup.add(btn);
  }
  addBadge(acInGroup, 0.015, -0.062, 0.058, 0.078, 0.028, '#f1f5f9', '#0f172a', 'ZUBR', 'RELAY');
  acInGroup.add(zubrBody, zubrStep, zubrScreen);

  // Manual/Auto AVR I-0-II Rotary Switch (local x = +0.118)
  const avrBody = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.078, 0.185, 0.09)), dinModuleMat);
  avrBody.position.set(0.118, 0, 0.002);
  avrBody.castShadow = true;
  const avrDialPlate = new THREE.Mesh(
    trackDisp(new THREE.CylinderGeometry(0.032, 0.032, 0.018, 18)),
    darkMoldedMat,
  );
  avrDialPlate.rotation.x = Math.PI / 2;
  avrDialPlate.position.set(0.118, 0.012, 0.055);

  const avrKnobPivot = new THREE.Group();
  avrKnobPivot.position.set(0.118, 0.012, 0.07);
  const avrKnobBar = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.016, 0.054, 0.026)), loadBlueMat);
  avrKnobBar.position.set(0, 0, 0.006);
  avrKnobPivot.add(avrKnobBar);
  avrKnobPivot.rotation.z = 0.52; // I = Grid

  const avrLedMat = createFlagMat(0x22c55e);
  const avrLed = new THREE.Mesh(flagGeo, avrLedMat);
  avrLed.position.set(0.118, 0.065, 0.054);
  addBadge(acInGroup, 0.118, -0.058, 0.054, 0.07, 0.03, '#e0f2fe', '#0369a1', 'AVR', 'I-0-II');
  acInGroup.add(avrBody, avrDialPlate, avrKnobPivot, avrLed);
  group.add(acInGroup);

  // --- 4. ac_load_groups: Middle & Lower DIN Rails (RCD ПЗВ 30mA + QF1..QF8 + PE/N Busbars) ---
  const loadGroupsObj = new THREE.Group();

  // Master RCD / ПЗВ 30mA (Middle rail left, x = -0.315, y = 1.00)
  for (const px of [-0.338, -0.292]) {
    const b = new THREE.Mesh(poleBodyGeo, dinModuleMat);
    b.position.set(px, 1.00, 0.02);
    b.castShadow = true;
    const st = new THREE.Mesh(poleStepGeo, dinModuleMat);
    st.position.set(px, 1.00, 0.035);
    loadGroupsObj.add(b, st);
  }
  const rcdTestBtn = new THREE.Mesh(
    trackDisp(new THREE.CylinderGeometry(0.01, 0.01, 0.016, 10)),
    nBlueMat,
  );
  rcdTestBtn.rotation.x = Math.PI / 2;
  rcdTestBtn.position.set(-0.338, 1.036, 0.09);
  const rcdFlagMat = createFlagMat(0x22c55e);
  const rcdFlag = new THREE.Mesh(flagGeo, rcdFlagMat);
  rcdFlag.position.set(-0.292, 1.038, 0.09);
  const rcdToggle = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.068, 0.02, 0.04)), loadBlueMat);
  rcdToggle.position.set(-0.315, 1.005, 0.105);
  rcdToggle.rotation.x = -0.45;
  addBadge(loadGroupsObj, -0.315, 0.956, 0.092, 0.082, 0.032, '#e0f2fe', '#075985', 'ПЗВ', '30 mA');
  loadGroupsObj.add(rcdTestBtn, rcdFlag, rcdToggle);

  // 8 Individual Circuit Breakers QF1..QF8 across Middle Rail (QF1..4) & Lower Rail (QF5..8)
  const qfCoords: Array<{ x: number; y: number; code: string; sub: string }> = [
    { x: -0.145, y: 1.00, code: 'QF1', sub: 'CRIT' },
    { x: 0.01, y: 1.00, code: 'QF2', sub: 'CRIT' },
    { x: 0.165, y: 1.00, code: 'QF3', sub: 'LINE' },
    { x: 0.32, y: 1.00, code: 'QF4', sub: 'LINE' },
    { x: -0.255, y: 0.68, code: 'QF5', sub: 'LIGHT' },
    { x: -0.085, y: 0.68, code: 'QF6', sub: 'PWR' },
    { x: 0.085, y: 0.68, code: 'QF7', sub: 'CLIM' },
    { x: 0.255, y: 0.68, code: 'QF8', sub: 'HEAVY' },
  ];

  const qfToggles: THREE.Group[] = [];
  const qfFlags: THREE.MeshStandardMaterial[] = [];

  for (const qf of qfCoords) {
    const qBody = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.086, 0.185, 0.085)), dinModuleMat);
    qBody.position.set(qf.x, qf.y, 0.02);
    qBody.castShadow = true;
    const qStep = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.086, 0.105, 0.11)), dinModuleMat);
    qStep.position.set(qf.x, qf.y, 0.035);

    const fMat = createFlagMat(0x22c55e);
    qfFlags.push(fMat);
    const fMesh = new THREE.Mesh(flagGeo, fMat);
    fMesh.position.set(qf.x, qf.y + 0.038, 0.09);

    const togglePivot = new THREE.Group();
    togglePivot.position.set(qf.x, qf.y + 0.005, 0.09);
    const lever = new THREE.Mesh(toggleBarGeo, loadBlueMat);
    lever.scale.set(1.5, 1, 1);
    lever.position.set(0, 0, 0.016);
    togglePivot.add(lever);
    togglePivot.rotation.x = -0.45;
    qfToggles.push(togglePivot);

    addBadge(loadGroupsObj, qf.x, qf.y - 0.044, 0.092, 0.076, 0.032, '#f8fafc', '#0f172a', qf.code, qf.sub);
    loadGroupsObj.add(qBody, qStep, fMesh, togglePivot);
  }

  // Bottom PE (Brass/Yellow) and N (Copper/Blue) Busbars (y = 0.455)
  const peHolder = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.32, 0.052, 0.042)), peYellowMat);
  peHolder.position.set(-0.19, 0.455, 0.005);
  const peBrassStrip = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.28, 0.022, 0.032)), brassMat);
  peBrassStrip.position.set(-0.19, 0.455, 0.026);
  const nHolder = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.32, 0.052, 0.042)), nBlueMat);
  nHolder.position.set(0.19, 0.455, 0.005);
  const nCopperStrip = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.28, 0.022, 0.032)), copperMat);
  nCopperStrip.position.set(0.19, 0.455, 0.026);

  const busScrewGeo = trackDisp(new THREE.CylinderGeometry(0.008, 0.008, 0.016, 8));
  for (let i = 0; i < 5; i++) {
    const sxPe = -0.3 + i * 0.055;
    const sc1 = new THREE.Mesh(busScrewGeo, aluminumMat);
    sc1.rotation.x = Math.PI / 2;
    sc1.position.set(sxPe, 0.455, 0.044);
    const sxN = 0.08 + i * 0.055;
    const sc2 = new THREE.Mesh(busScrewGeo, aluminumMat);
    sc2.rotation.x = Math.PI / 2;
    sc2.position.set(sxN, 0.455, 0.044);
    loadGroupsObj.add(sc1, sc2);
  }
  loadGroupsObj.add(peHolder, peBrassStrip, nHolder, nCopperStrip);
  group.add(loadGroupsObj);

  // --- Selection Highlight Bracket Frame ---
  const highlightGroup = new THREE.Group();
  const hlMat = trackDisp(
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
  );
  const hlTop = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1, 0.016, 0.016)), hlMat);
  const hlBot = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1, 0.016, 0.016)), hlMat);
  const hlLeft = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.016, 1, 0.016)), hlMat);
  const hlRight = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.016, 1, 0.016)), hlMat);
  highlightGroup.add(hlTop, hlBot, hlLeft, hlRight);
  highlightGroup.visible = false;
  group.add(highlightGroup);

  // --- Hinged Smoked-Glass Door (pivots smoothly open on inspection!) ---
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-0.44, 0.98, 0.205);

  const doorGlassMat = trackDisp(
    new THREE.MeshPhysicalMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: isSoftwareGl ? 0.18 : 0.14,
      roughness: 0.08,
      metalness: 0.05,
      depthWrite: false,
    }),
  );
  const doorGlass = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.84, 1.12, 0.014)), doorGlassMat);
  doorGlass.position.set(0.44, 0, 0);
  doorGlass.renderOrder = 2;

  const doorFrameTop = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.88, 0.032, 0.024)), darkMetalMat);
  doorFrameTop.position.set(0.44, 0.565, 0);
  const doorFrameBot = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.88, 0.032, 0.024)), darkMetalMat);
  doorFrameBot.position.set(0.44, -0.565, 0);
  const doorFrameL = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.032, 1.16, 0.024)), darkMetalMat);
  doorFrameL.position.set(0.015, 0, 0);
  const doorFrameR = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.032, 1.16, 0.024)), darkMetalMat);
  doorFrameR.position.set(0.865, 0, 0);
  const doorLatch = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.024, 0.11, 0.038)), aluminumMat);
  doorLatch.position.set(0.855, 0, 0.018);

  doorPivot.add(doorGlass, doorFrameTop, doorFrameBot, doorFrameL, doorFrameR, doorLatch);
  doorPivot.rotation.y = -0.06;
  group.add(doorPivot);

  // --- Layer 1 Hit Proxies for individual DIN modules + cabinet body ---
  const hitProxies: THREE.Mesh[] = [];
  const addSubProxy = (
    shieldElementId: ShieldElementId | null,
    pos: [number, number, number],
    size: [number, number, number],
  ) => {
    const proxy = new THREE.Mesh(
      trackDisp(new THREE.BoxGeometry(...size)),
      trackDisp(new THREE.MeshBasicMaterial({ visible: false })),
    );
    proxy.position.set(...pos);
    proxy.layers.set(1);
    proxy.userData.nodeId = 'shield';
    proxy.userData.shieldElementId = shieldElementId;
    group.add(proxy);
    hitProxies.push(proxy);
  };

  addSubProxy('dc_pv_spd', [-0.25, 1.32, 0.06], [0.26, 0.24, 0.2]);
  addSubProxy('dc_bat_fuse', [-0.01, 1.32, 0.06], [0.16, 0.25, 0.2]);
  addSubProxy('ac_in_ats', [0.23, 1.32, 0.06], [0.28, 0.24, 0.2]);
  addSubProxy('ac_load_groups', [0.0, 0.78, 0.06], [0.78, 0.66, 0.2]);
  addSubProxy(null, [0.0, 0.98, -0.08], [0.96, 1.3, 0.16]);

  return {
    group,
    doorPivot,
    hitProxies,
    updateState: ({
      phases,
      blackout,
      includePanels,
      includeBattery,
      includeInverter,
      loadWarning,
      breakerStates,
      selectedShieldElementId,
    }) => {
      // 1. PV DC + SPD
      pvTogglePivot.rotation.x = includePanels ? -0.45 : 0.45;
      pvFlagMat.color.setHex(includePanels ? 0x22c55e : 0xef4444);
      pvFlagMat.emissive.setHex(includePanels ? 0x22c55e : 0xef4444);
      for (const f of spdFlags) {
        f.color.setHex(includePanels ? 0x22c55e : 0x64748b);
        f.emissive.setHex(includePanels ? 0x22c55e : 0x64748b);
      }

      // 2. Battery NH00 Isolator
      batHandlePivot.rotation.x = includeBattery ? -0.45 : 0.45;
      batFlagMat.color.setHex(includeBattery ? 0x10b981 : 0xef4444);
      batFlagMat.emissive.setHex(includeBattery ? 0x10b981 : 0xef4444);

      // 3. AC Main + ZUBR Voltage Relay + AVR I-0-II
      const acActive = !blackout && (includeInverter || includeBattery || includePanels);
      acPole3Group.visible = phases === 3;
      acTogglePivot.rotation.x = acActive ? -0.45 : 0.45;
      acFlagMat.color.setHex(acActive ? 0x22c55e : 0xef4444);
      acFlagMat.emissive.setHex(acActive ? 0x22c55e : 0xef4444);

      drawZubrRelayCanvas(zubrCanvas, { phases, blackout });
      zubrTex.needsUpdate = true;

      avrKnobPivot.rotation.z = blackout ? -0.52 : 0.52;
      avrLedMat.color.setHex(blackout ? 0xf59e0b : 0x22c55e);
      avrLedMat.emissive.setHex(blackout ? 0xf59e0b : 0x22c55e);

      // 4. RCD + QF1..QF8 breaker levers
      rcdFlagMat.color.setHex(loadWarning ? 0xf59e0b : 0x22c55e);
      rcdFlagMat.emissive.setHex(loadWarning ? 0xf59e0b : 0x22c55e);

      for (let i = 0; i < qfToggles.length; i++) {
        const active = breakerStates[i] ?? true;
        qfToggles[i].rotation.x = active ? -0.45 : 0.45;
        const flagColor = !active ? 0xef4444 : loadWarning ? 0xf59e0b : 0x22c55e;
        qfFlags[i].color.setHex(flagColor);
        qfFlags[i].emissive.setHex(flagColor);
      }

      // Highlight bracket frame around selected shield sub-element
      if (selectedShieldElementId) {
        const spec = SHIELD_ELEMENT_FOCUS_OFFSETS[selectedShieldElementId];
        const [cx, cy, cz] = spec.frameCenter;
        const [fw, fh] = spec.frameSize;
        highlightGroup.visible = true;
        highlightGroup.position.set(cx, cy, cz);
        hlMat.color.set(spec.accentHex);
        hlTop.scale.set(fw, 1, 1);
        hlTop.position.set(0, fh / 2, 0);
        hlBot.scale.set(fw, 1, 1);
        hlBot.position.set(0, -fh / 2, 0);
        hlLeft.scale.set(1, fh, 1);
        hlLeft.position.set(-fw / 2, 0, 0);
        hlRight.scale.set(1, fh, 1);
        hlRight.position.set(fw / 2, 0, 0);
      } else {
        highlightGroup.visible = false;
      }
    },
    stepAnimation: (delta, elapsed, doorOpen) => {
      const targetAngle = doorOpen ? -1.22 : -0.06;
      doorPivot.rotation.y = THREE.MathUtils.damp(doorPivot.rotation.y, targetAngle, 7.0, delta);
      if (highlightGroup.visible) {
        hlMat.opacity = 0.72 + Math.sin(elapsed * 5.0) * 0.22;
      }
    },
  };
}

