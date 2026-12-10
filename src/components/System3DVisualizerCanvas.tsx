import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
  ZapOff,
} from 'lucide-react';
import { tr } from '../lib/i18n.ts';
import {
  SEASON_PROFILES_3D,
  type ActiveFacilityLoadState,
  type FacilityMode3D,
  type FacilitySimulationResult,
  type Season3D,
  type System3DConfig,
  type SystemNode3DId,
} from '../lib/system3dSimulation.ts';
import {
  buildDetailedHome,
  buildDetailedWarehouse,
  computeRoofPanelTransforms,
  createSolarCellTexture,
  drawBatteryDial,
  drawBreakerShieldCanvas,
  drawInverterScreen,
  drawMeterScreen,
  MAX_PV_PANELS_3D,
  MAX_PV_RAILS_3D,
} from '../lib/system3dSceneBuilders.ts';

export interface System3DVisualizerCanvasProps {
  config: System3DConfig;
  facilityMode: FacilityMode3D;
  season: Season3D;
  selectedHour: number;
  blackout: boolean;
  selectedNodeId: SystemNode3DId | null;
  simulation: FacilitySimulationResult;
  loadStates: Record<string, ActiveFacilityLoadState>;
  onSelectNode: (id: SystemNode3DId | null) => void;
  onChangeHour: (hour: number) => void;
  onToggleBlackout: () => void;
}

const NODE_CAMERA_TARGETS: Record<
  FacilityMode3D,
  Record<SystemNode3DId, { target: [number, number, number]; camOffset: [number, number, number] }>
> = {
  home: {
    panels: { target: [2.1, 3.4, 0.8], camOffset: [2.2, 7.2, 7.8] },
    inverter: { target: [-1.85, 1.35, -1.65], camOffset: [-1.7, 2.35, 3.3] },
    battery: { target: [-3.55, 1.1, -1.35], camOffset: [-3.2, 2.3, 3.4] },
    shield: { target: [-0.82, 1.3, -1.65], camOffset: [-0.7, 2.25, 3.1] },
    grid: { target: [-6.0, 1.35, 2.2], camOffset: [-4.4, 2.9, 6.4] },
    facility: { target: [1.6, 1.8, 0.0], camOffset: [3.4, 6.2, 11.4] },
  },
  warehouse: {
    panels: { target: [0.3, 3.7, -0.4], camOffset: [0.5, 8.6, 8.4] },
    inverter: { target: [-2.35, 1.45, -1.95], camOffset: [-2.1, 2.6, 3.6] },
    battery: { target: [-4.0, 1.15, -1.65], camOffset: [-3.7, 2.45, 3.8] },
    shield: { target: [-1.05, 1.35, -1.95], camOffset: [-0.9, 2.5, 3.4] },
    grid: { target: [-6.75, 1.45, -1.6], camOffset: [-4.8, 3.2, 3.2] },
    facility: { target: [1.8, 1.8, 0.2], camOffset: [4.2, 6.8, 12.6] },
  },
};

const NODE_WORLD_LAYOUT: Record<
  FacilityMode3D,
  {
    battery: [number, number, number];
    inverter: [number, number, number];
    shield: [number, number, number];
    grid: [number, number, number];
    panelsHit: { pos: [number, number, number]; size: [number, number, number]; ringPos: [number, number, number]; ringRadius: number };
    facilityHit: { pos: [number, number, number]; size: [number, number, number]; ringPos: [number, number, number]; ringRadius: number };
  }
> = {
  home: {
    battery: [-3.6, 0.27, -1.35],
    inverter: [-1.85, 0.27, -1.68],
    shield: [-0.78, 0.27, -1.68],
    grid: [-6.0, 0.0, 2.2],
    panelsHit: { pos: [2.2, 3.65, 0.8], size: [5.8, 1.8, 3.6], ringPos: [2.3, 0.08, -0.1], ringRadius: 2.9 },
    facilityHit: { pos: [2.3, 1.5, 0.0], size: [5.4, 2.8, 4.4], ringPos: [2.3, 0.08, -0.1], ringRadius: 3.1 },
  },
  warehouse: {
    battery: [-4.0, 0.27, -1.65],
    inverter: [-2.35, 0.27, -1.95],
    shield: [-1.02, 0.27, -1.95],
    grid: [-6.75, 0.0, -1.6],
    panelsHit: { pos: [0.3, 3.8, -0.35], size: [10.4, 1.3, 4.6], ringPos: [0.0, 0.08, 0.0], ringRadius: 4.2 },
    facilityHit: { pos: [2.4, 1.8, 0.1], size: [6.2, 3.3, 5.2], ringPos: [2.4, 0.08, 0.0], ringRadius: 3.8 },
  },
};

const DEFAULT_CAM_POS = new THREE.Vector3(0.4, 7.6, 13.6);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0.1, 1.5, 0.0);

// Pre-allocated math helpers (zero GC inside animation loop)
const _v3 = new THREE.Vector3();
const _vCamTarget = new THREE.Vector3();
const _vTargetLook = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _cSkyZenith = new THREE.Color();
const _cSkyHorizon = new THREE.Color();
const _cKey = new THREE.Color();
const _cHemiSky = new THREE.Color();
const _cHemiGround = new THREE.Color();
const _cGround = new THREE.Color();

function isRendererSoftwareWebGL(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export function System3DVisualizerCanvas({
  config,
  facilityMode,
  season,
  selectedHour,
  blackout,
  selectedNodeId,
  simulation,
  loadStates,
  onSelectNode,
  onChangeHour,
  onToggleBlackout,
}: System3DVisualizerCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const stateRef = useRef({
    config,
    facilityMode,
    season,
    selectedHour,
    blackout,
    selectedNodeId,
    simulation,
    loadStates,
    autoPlay,
  });
  stateRef.current = {
    config,
    facilityMode,
    season,
    selectedHour,
    blackout,
    selectedNodeId,
    simulation,
    loadStates,
    autoPlay,
  };

  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;
  const onChangeHourRef = useRef(onChangeHour);
  onChangeHourRef.current = onChangeHour;

  const focusNodeFnRef = useRef<((nodeId: SystemNode3DId | null) => void) | null>(null);
  const syncSceneFnRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    focusNodeFnRef.current?.(selectedNodeId);
  }, [selectedNodeId, facilityMode]);

  useEffect(() => {
    syncSceneFnRef.current?.();
  }, [config, facilityMode, season, selectedHour, blackout, simulation, loadStates]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const isSoftwareGl = isRendererSoftwareWebGL(renderer.getContext());
    let frameId = 0;
    let disposed = false;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute(
      'aria-label',
      tr('Інтерактивна 3D-модель сонячної електростанції, автоматів і споживачів', 'Интерактивная 3D-модель солнечной электростанции, автоматов и потребителей'),
    );
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const initialSeason = SEASON_PROFILES_3D[stateRef.current.season];
    scene.background = new THREE.Color(initialSeason.skyHorizonHex);
    scene.fog = new THREE.FogExp2(initialSeason.skyHorizonHex, 0.013);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(width < 600 ? 48 : 41, width / height, 0.1, 140);
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 3.6;
    controls.maxDistance = 24.0;
    controls.minPolarAngle = 0.24;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.target.copy(DEFAULT_CAM_TARGET);
    controls.update();

    // 3-point balanced studio & sun lighting (1 shadow caster with tight bounds)
    const hemiLight = new THREE.HemisphereLight(0x9bd1ff, 0x3b4d34, 0.78);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4d6, 2.25);
    keyLight.position.set(7, 11, 7);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 42;
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.68);
    rimLight.position.set(-10, 6, -9);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const disposables: Array<{ dispose: () => void }> = [envTarget];
    const trackDisp = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    // Sky Dome
    const skyMat = trackDisp(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uZenith: { value: new THREE.Color(initialSeason.skyZenithHex) },
          uHorizon: { value: new THREE.Color(initialSeason.skyHorizonHex) },
        },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uZenith;
          uniform vec3 uHorizon;
          varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y * 1.25, 0.0, 1.0);
            gl_FragColor = vec4(mix(uHorizon, uZenith, pow(h, 0.65)), 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }),
    );
    scene.add(new THREE.Mesh(trackDisp(new THREE.SphereGeometry(60, 24, 16)), skyMat));

    // Sun Orb
    const sunOrbMat = trackDisp(new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    const sunOrb = new THREE.Mesh(trackDisp(new THREE.SphereGeometry(0.55, 16, 16)), sunOrbMat);
    scene.add(sunOrb);

    // Horizon Surroundings Ground Disc
    const groundApronMat = trackDisp(
      new THREE.MeshStandardMaterial({
        color: initialSeason.groundTintHex,
        roughness: 0.94,
        metalness: 0.02,
      }),
    );
    const groundApron = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(36, 38, 0.3, 48)), groundApronMat);
    groundApron.position.set(0, -0.18, 0);
    groundApron.receiveShadow = true;
    scene.add(groundApron);

    // Shared PBR Materials (distinct roughness & metalness >= 0.25 gap)
    const aluminumMat = trackDisp(
      new THREE.MeshStandardMaterial({ color: 0xdbeafe, metalness: 0.86, roughness: 0.22 }),
    );
    const darkMetalMat = trackDisp(
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.68, roughness: 0.38 }),
    );
    const blackAnodizedMat = trackDisp(
      new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.72, roughness: 0.28 }),
    );
    const housingWhiteMat = trackDisp(
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.1, roughness: 0.45 }),
    );
    const winterSnowMat = trackDisp(
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.04, roughness: 0.9 }),
    );

    // Dynamic Equipment Textures
    const solarTex = trackDisp(createSolarCellTexture(maxAniso));
    const panelCellMat = trackDisp(
      new THREE.MeshPhysicalMaterial({
        map: solarTex,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.25,
        roughness: 0.14,
        metalness: 0.3,
        clearcoat: isSoftwareGl ? 0 : 0.85,
      }),
    );

    const invCanvas = document.createElement('canvas');
    invCanvas.width = 512;
    invCanvas.height = 512;
    const invTex = trackDisp(new THREE.CanvasTexture(invCanvas));
    invTex.colorSpace = THREE.SRGBColorSpace;
    invTex.anisotropy = maxAniso;

    const batCanvas = document.createElement('canvas');
    batCanvas.width = 256;
    batCanvas.height = 256;
    const batTex = trackDisp(new THREE.CanvasTexture(batCanvas));
    batTex.colorSpace = THREE.SRGBColorSpace;
    batTex.anisotropy = maxAniso;

    const shieldCanvas = document.createElement('canvas');
    shieldCanvas.width = 512;
    shieldCanvas.height = 640;
    const shieldTex = trackDisp(new THREE.CanvasTexture(shieldCanvas));
    shieldTex.colorSpace = THREE.SRGBColorSpace;
    shieldTex.anisotropy = maxAniso;

    const meterCanvas = document.createElement('canvas');
    meterCanvas.width = 256;
    meterCanvas.height = 160;
    const meterTex = trackDisp(new THREE.CanvasTexture(meterCanvas));
    meterTex.colorSpace = THREE.SRGBColorSpace;
    meterTex.anisotropy = maxAniso;

    // 1. DETAILED ARCHITECTURAL BUILDINGS (Home & Warehouse)
    const homeHandles = buildDetailedHome({
      trackDisp,
      maxAniso,
      isSoftwareGl,
      darkMetalMat,
      aluminumMat,
      blackAnodizedMat,
      housingWhiteMat,
      winterSnowMat,
    });
    const whHandles = buildDetailedWarehouse({
      trackDisp,
      maxAniso,
      isSoftwareGl,
      darkMetalMat,
      aluminumMat,
      blackAnodizedMat,
      housingWhiteMat,
      winterSnowMat,
    });

    const facilityGroup = new THREE.Group();
    facilityGroup.add(homeHandles.group, whHandles.group);

    // Interactive Node Registry & Selection Rings
    const nodeGroups = new Map<SystemNode3DId, THREE.Group>();
    const nodeRings = new Map<SystemNode3DId, THREE.Mesh>();
    const hitProxies = new Map<SystemNode3DId, THREE.Mesh>();
    const hitProxyList: THREE.Mesh[] = [];
    const ringGeo = trackDisp(new THREE.RingGeometry(0.95, 1.05, 48));

    function registerNode(
      id: SystemNode3DId,
      group: THREE.Group,
      accentHex: string,
      hitSize: [number, number, number],
      hitCenter: [number, number, number],
      ringRadius = 1.0,
    ) {
      group.userData.nodeId = id;
      scene.add(group);
      nodeGroups.set(id, group);

      const ringMat = trackDisp(
        new THREE.MeshBasicMaterial({
          color: accentHex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
        }),
      );
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(group.position.x, 0.08, group.position.z);
      ring.scale.setScalar(ringRadius);
      scene.add(ring);
      nodeRings.set(id, ring);

      const proxy = new THREE.Mesh(
        trackDisp(new THREE.BoxGeometry(hitSize[0], hitSize[1], hitSize[2])),
        trackDisp(new THREE.MeshBasicMaterial({ visible: false })),
      );
      proxy.position.set(
        group.position.x + hitCenter[0],
        group.position.y + hitCenter[1],
        group.position.z + hitCenter[2],
      );
      proxy.layers.set(1);
      proxy.userData.nodeId = id;
      scene.add(proxy);
      hitProxies.set(id, proxy);
      hitProxyList.push(proxy);
    }

    registerNode('facility', facilityGroup, '#38bdf8', [5.6, 3.2, 4.6], [2.3, 1.6, 0.0], 3.1);

    // 2. ROOF-MOUNTED SCALABLE SOLAR PV ARRAY (InstancedMesh up to 60 panels + mounting rails + DC SPD combiner)
    const panelsGroup = new THREE.Group();
    const pvFrameGeo = trackDisp(new THREE.BoxGeometry(0.45, 0.04, 1.04));
    const pvFrameInstanced = new THREE.InstancedMesh(pvFrameGeo, blackAnodizedMat, MAX_PV_PANELS_3D);
    pvFrameInstanced.castShadow = !isSoftwareGl;
    pvFrameInstanced.frustumCulled = false;

    const pvCellGeo = trackDisp(new THREE.BoxGeometry(0.41, 0.014, 0.98));
    pvCellGeo.translate(0, 0.021, 0);
    const pvCellInstanced = new THREE.InstancedMesh(pvCellGeo, panelCellMat, MAX_PV_PANELS_3D);
    pvCellInstanced.frustumCulled = false;

    const pvRailGeo = trackDisp(new THREE.BoxGeometry(1.0, 0.045, 0.05));
    const pvRailInstanced = new THREE.InstancedMesh(pvRailGeo, aluminumMat, MAX_PV_RAILS_3D);
    pvRailInstanced.frustumCulled = false;

    // Roof DC Combiner / УЗІП Box
    const dcCombinerGroup = new THREE.Group();
    const dcSpdBox = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.36, 0.28, 0.2)), housingWhiteMat);
    dcSpdBox.castShadow = true;
    const dcSpdBreaker = new THREE.Mesh(
      trackDisp(new THREE.BoxGeometry(0.14, 0.08, 0.03)),
      trackDisp(new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35 })),
    );
    dcSpdBreaker.position.set(0, 0.02, 0.11);
    dcCombinerGroup.add(dcSpdBox, dcSpdBreaker);

    panelsGroup.add(pvFrameInstanced, pvCellInstanced, pvRailInstanced, dcCombinerGroup);
    registerNode('panels', panelsGroup, '#f59e0b', [5.8, 1.8, 3.6], [2.2, 3.65, 0.8], 2.9);

    // 3. HYBRID INVERTER (Cutaway Technical Room, scales visually by kW & 1Ф/3Ф)
    const inverterGroup = new THREE.Group();
    const invBase = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.12, 0.08, 0.56)), darkMetalMat);
    invBase.position.y = 0.04;
    const invMountPlate = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.92, 1.64, 0.08)), darkMetalMat);
    invMountPlate.position.set(0, 0.86, -0.18);
    const invChassis = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.96, 1.18, 0.34)), housingWhiteMat);
    invChassis.position.set(0, 1.12, 0.02);
    invChassis.castShadow = true;
    const invLowerBay = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.88, 0.28, 0.3)), darkMetalMat);
    invLowerBay.position.set(0, 0.4, 0.01);

    const invMedallion = new THREE.Mesh(
      trackDisp(new THREE.CircleGeometry(0.36, 36)),
      trackDisp(
        new THREE.MeshBasicMaterial({
          map: invTex,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      ),
    );
    invMedallion.position.set(0, 1.16, 0.2);

    const invFinGeo = trackDisp(new THREE.BoxGeometry(0.04, 1.06, 0.28));
    for (let i = 0; i < 3; i++) {
      const fL = new THREE.Mesh(invFinGeo, aluminumMat);
      fL.position.set(-0.5, 1.12, -0.02 + (i - 1) * 0.04);
      const fR = new THREE.Mesh(invFinGeo, aluminumMat);
      fR.position.set(0.5, 1.12, -0.02 + (i - 1) * 0.04);
      inverterGroup.add(fL, fR);
    }

    // 3-phase Top Cooling Shroud (shown when 3Ф or >= 12 kW)
    const invThreePhaseTop = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.98, 0.16, 0.32)), darkMetalMat);
    invThreePhaseTop.position.set(0, 1.78, 0.02);
    invThreePhaseTop.visible = false;

    const glandGeo = trackDisp(new THREE.CylinderGeometry(0.036, 0.036, 0.12, 10));
    const portCols = [
      [-0.32, 0xf59e0b],
      [-0.11, 0x10b981],
      [0.11, 0x0284c7],
      [0.32, 0x6366f1],
    ] as const;
    for (const [gx, col] of portCols) {
      const gMat = trackDisp(
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.4, roughness: 0.3 }),
      );
      const g = new THREE.Mesh(glandGeo, gMat);
      g.position.set(gx, 0.22, 0.04);
      inverterGroup.add(g);
    }
    inverterGroup.add(invBase, invMountPlate, invChassis, invLowerBay, invMedallion, invThreePhaseTop);
    registerNode('inverter', inverterGroup, '#38bdf8', [1.3, 2.0, 0.9], [0, 1.0, 0], 0.85);

    // 4. MODULAR LiFePO4 BATTERY BANK (Cutaway Technical Room, scales 1..10 modules across 1 or 2 stacks!)
    const batteryGroup = new THREE.Group();
    const batPlinth1 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.84, 0.07, 0.56)), darkMetalMat);
    batPlinth1.position.set(0, 0.035, 0);
    const batPlinth2 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.84, 0.07, 0.56)), darkMetalMat);
    batPlinth2.position.set(0.9, 0.035, 0);
    batPlinth2.visible = false;
    batteryGroup.add(batPlinth1, batPlinth2);

    const batModuleMeshes: THREE.Group[] = [];
    const batModGeo = trackDisp(new THREE.BoxGeometry(0.76, 0.24, 0.48));
    const batTrimGeo = trackDisp(new THREE.BoxGeometry(0.78, 0.025, 0.5));
    for (let m = 0; m < 10; m++) {
      const stackIdx = m < 5 ? 0 : 1;
      const tierIdx = m % 5;
      const tier = new THREE.Group();
      tier.position.set(stackIdx * 0.9, 0.2 + tierIdx * 0.26, 0);
      const body = new THREE.Mesh(batModGeo, housingWhiteMat);
      body.castShadow = true;
      const seam = new THREE.Mesh(batTrimGeo, darkMetalMat);
      seam.position.y = -0.115;
      const led = new THREE.Mesh(
        trackDisp(new THREE.BoxGeometry(0.15, 0.03, 0.02)),
        trackDisp(new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 1.1 })),
      );
      led.position.set(0.24, 0, 0.245);
      tier.add(body, seam, led);
      batteryGroup.add(tier);
      batModuleMeshes.push(tier);
    }

    const batCap1 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.8, 0.06, 0.52)), aluminumMat);
    const batCap2 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.8, 0.06, 0.52)), aluminumMat);
    batCap2.position.x = 0.9;
    batCap2.visible = false;

    const batDialFace = new THREE.Mesh(
      trackDisp(new THREE.CircleGeometry(0.145, 28)),
      trackDisp(new THREE.MeshBasicMaterial({ map: batTex })),
    );
    batDialFace.position.set(0, 0.72, 0.255);
    batteryGroup.add(batCap1, batCap2, batDialFace);
    registerNode('battery', batteryGroup, '#10b981', [1.5, 1.85, 0.9], [0.25, 0.9, 0], 0.9);

    // 5. ELECTRICAL PROTECTION & DISTRIBUTION SHIELD (Inside Cutaway Technical Room)
    const shieldGroup = new THREE.Group();
    const shieldPedestal = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.98, 0.08, 0.44)), darkMetalMat);
    shieldPedestal.position.y = 0.04;
    const shieldPost = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.82, 1.54, 0.08)), darkMetalMat);
    shieldPost.position.set(0, 0.8, -0.14);
    const shieldCab = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.92, 1.24, 0.3)), housingWhiteMat);
    shieldCab.position.set(0, 0.98, 0.04);
    shieldCab.castShadow = true;

    const shieldFrontFace = new THREE.Mesh(
      trackDisp(new THREE.PlaneGeometry(0.84, 1.12)),
      trackDisp(new THREE.MeshBasicMaterial({ map: shieldTex })),
    );
    shieldFrontFace.position.set(0, 0.98, 0.194);

    const shieldDoorMat = trackDisp(
      new THREE.MeshPhysicalMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: isSoftwareGl ? 0.22 : 0.18,
        roughness: 0.08,
        depthWrite: false,
      }),
    );
    const shieldDoor = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.88, 1.16, 0.03)), shieldDoorMat);
    shieldDoor.position.set(0, 0.98, 0.214);
    shieldDoor.renderOrder = 2;

    const groundStake = new THREE.Mesh(
      trackDisp(new THREE.CylinderGeometry(0.025, 0.025, 0.32, 10)),
      trackDisp(new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.4, metalness: 0.6 })),
    );
    groundStake.position.set(0.5, 0.12, -0.06);
    shieldGroup.add(shieldPedestal, shieldPost, shieldCab, shieldFrontFace, shieldDoor, groundStake);
    registerNode('shield', shieldGroup, '#fbbf24', [1.15, 1.85, 0.85], [0, 0.95, 0], 0.8);

    // 6. UTILITY GRID POLE & BIDIRECTIONAL SMART METER
    const gridGroup = new THREE.Group();
    gridGroup.rotation.y = 0.42;
    const poleMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.72, metalness: 0.25 }));
    const pole = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.11, 0.15, 3.2, 12)), poleMat);
    pole.position.y = 1.6;
    pole.castShadow = true;
    const crossArm = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.25, 0.09, 0.09)), darkMetalMat);
    crossArm.position.set(0, 2.95, 0);
    const meterBox = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.52, 0.62, 0.26)), housingWhiteMat);
    meterBox.position.set(0, 1.25, 0.17);
    meterBox.castShadow = true;
    const meterScreen = new THREE.Mesh(
      trackDisp(new THREE.PlaneGeometry(0.4, 0.25)),
      trackDisp(new THREE.MeshBasicMaterial({ map: meterTex })),
    );
    meterScreen.position.set(0, 1.33, 0.306);
    gridGroup.add(pole, crossArm, meterBox, meterScreen);
    registerNode('grid', gridGroup, '#6366f1', [1.3, 3.2, 1.1], [0, 1.6, 0], 0.95);

    // 7. ELECTRICAL CONDUIT WIRING SETS (Home vs Warehouse exact port-to-port paths)
    interface WireLink {
      key: 'pv' | 'bat' | 'grid' | 'load';
      curve: THREE.CatmullRomCurve3;
      mesh: THREE.Mesh;
    }

    const createCableSet = (pointsByKey: Record<WireLink['key'], { pts: THREE.Vector3[]; col: number; rad: number }>): WireLink[] => {
      const order: WireLink['key'][] = ['pv', 'bat', 'grid', 'load'];
      return order.map((key) => {
        const spec = pointsByKey[key];
        const curve = new THREE.CatmullRomCurve3(spec.pts);
        const geo = trackDisp(new THREE.TubeGeometry(curve, 36, spec.rad, 8, false));
        const mat = trackDisp(
          new THREE.MeshStandardMaterial({
            color: spec.col,
            roughness: 0.42,
            metalness: 0.15,
          }),
        );
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = !isSoftwareGl;
        scene.add(mesh);
        return { key, curve, mesh };
      });
    };

    const homeWires = createCableSet({
      pv: {
        pts: [
          new THREE.Vector3(-0.25, 3.15, -0.55),
          new THREE.Vector3(-0.28, 2.85, -1.85),
          new THREE.Vector3(-2.12, 2.45, -1.96),
          new THREE.Vector3(-2.12, 0.85, -1.72),
          new THREE.Vector3(-2.14, 0.48, -1.66),
        ],
        col: 0xf59e0b,
        rad: 0.032,
      },
      bat: {
        pts: [
          new THREE.Vector3(-3.3, 0.72, -1.35),
          new THREE.Vector3(-2.75, 0.44, -1.68),
          new THREE.Vector3(-1.96, 0.48, -1.66),
        ],
        col: 0x10b981,
        rad: 0.036,
      },
      grid: {
        pts: [
          new THREE.Vector3(-5.95, 1.25, 2.15),
          new THREE.Vector3(-5.2, 0.22, 1.75),
          new THREE.Vector3(-4.5, 0.3, -1.68),
          new THREE.Vector3(-0.92, 0.38, -1.68),
          new THREE.Vector3(-1.74, 0.48, -1.66),
        ],
        col: 0x6366f1,
        rad: 0.032,
      },
      load: {
        pts: [
          new THREE.Vector3(-1.54, 0.48, -1.66),
          new THREE.Vector3(-0.78, 0.56, -1.66),
          new THREE.Vector3(-0.25, 0.72, -1.1),
          new THREE.Vector3(1.2, 0.72, -0.2),
          new THREE.Vector3(2.3, 0.72, 0.5),
        ],
        col: 0x0284c7,
        rad: 0.036,
      },
    });

    const warehouseWires = createCableSet({
      pv: {
        pts: [
          new THREE.Vector3(-1.1, 3.65, -2.05),
          new THREE.Vector3(-1.4, 3.3, -2.35),
          new THREE.Vector3(-2.64, 2.85, -2.32),
          new THREE.Vector3(-2.64, 0.9, -1.98),
          new THREE.Vector3(-2.65, 0.48, -1.92),
        ],
        col: 0xf59e0b,
        rad: 0.036,
      },
      bat: {
        pts: [
          new THREE.Vector3(-3.68, 0.72, -1.65),
          new THREE.Vector3(-3.12, 0.44, -1.95),
          new THREE.Vector3(-2.46, 0.48, -1.92),
        ],
        col: 0x10b981,
        rad: 0.04,
      },
      grid: {
        pts: [
          new THREE.Vector3(-6.7, 1.3, -1.55),
          new THREE.Vector3(-5.7, 0.25, -1.65),
          new THREE.Vector3(-4.8, 0.34, -2.0),
          new THREE.Vector3(-1.16, 0.38, -1.95),
          new THREE.Vector3(-2.24, 0.48, -1.92),
        ],
        col: 0x6366f1,
        rad: 0.036,
      },
      load: {
        pts: [
          new THREE.Vector3(-2.04, 0.48, -1.92),
          new THREE.Vector3(-1.02, 0.56, -1.92),
          new THREE.Vector3(-0.35, 0.76, -1.2),
          new THREE.Vector3(1.5, 0.76, -0.2),
          new THREE.Vector3(3.2, 0.76, 0.7),
        ],
        col: 0x0284c7,
        rad: 0.04,
      },
    });

    // Energy Pulse Particles along active wires using InstancedMesh
    const pulsesPerLink = 4;
    const pulseCount = 4 * pulsesPerLink;
    const pulseMat = trackDisp(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const pulseInstanced = new THREE.InstancedMesh(
      trackDisp(new THREE.SphereGeometry(0.075, 10, 10)),
      pulseMat,
      pulseCount,
    );
    pulseInstanced.frustumCulled = false;
    scene.add(pulseInstanced);

    const pulseColors = [0xfef08a, 0x34d399, 0xa5b4fc, 0x38bdf8];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < pulsesPerLink; j++) {
        pulseInstanced.setColorAt(i * pulsesPerLink + j, new THREE.Color(pulseColors[i]));
      }
    }
    if (pulseInstanced.instanceColor) pulseInstanced.instanceColor.needsUpdate = true;

    // Camera transition state
    let camTransitionActive = false;
    const camGoalPos = new THREE.Vector3().copy(DEFAULT_CAM_POS);
    const camGoalTarget = new THREE.Vector3().copy(DEFAULT_CAM_TARGET);

    controls.addEventListener('start', () => {
      camTransitionActive = false;
    });

    focusNodeFnRef.current = (nodeId: SystemNode3DId | null) => {
      if (!nodeId) {
        camGoalPos.copy(DEFAULT_CAM_POS);
        camGoalTarget.copy(DEFAULT_CAM_TARGET);
        camTransitionActive = true;
        return;
      }
      const modeTargets = NODE_CAMERA_TARGETS[stateRef.current.facilityMode];
      const preset = modeTargets[nodeId];
      if (!preset) return;
      camGoalTarget.set(...preset.target);
      camGoalPos.set(...preset.camOffset);
      camTransitionActive = true;
    };

    const syncSceneVisuals = () => {
      const {
        config: cfg,
        facilityMode: fMode,
        season: seas,
        selectedHour: hr,
        blackout: blk,
        simulation: sim,
        loadStates: lStates,
      } = stateRef.current;

      const layout = NODE_WORLD_LAYOUT[fMode];

      // Position Cutaway Technical Room Hardware & Grid Pole cleanly inside active building
      batteryGroup.position.set(...layout.battery);
      inverterGroup.position.set(...layout.inverter);
      shieldGroup.position.set(...layout.shield);
      gridGroup.position.set(...layout.grid);

      // Update Selection Rings & Raycast Hit Proxies for active building mode
      const updateProxyAndRing = (
        id: SystemNode3DId,
        pos: [number, number, number],
        size: [number, number, number],
        ringPos: [number, number, number],
        ringRadius: number,
      ) => {
        const proxy = hitProxies.get(id);
        if (proxy) {
          proxy.position.set(...pos);
          // Scale unit box? Base geometries differ, adjust proxy scale relative to initial box
          const baseParams = (proxy.geometry as THREE.BoxGeometry).parameters;
          proxy.scale.set(
            size[0] / Math.max(0.1, baseParams.width),
            size[1] / Math.max(0.1, baseParams.height),
            size[2] / Math.max(0.1, baseParams.depth),
          );
        }
        const ring = nodeRings.get(id);
        if (ring) {
          ring.position.set(ringPos[0], 0.08, ringPos[2]);
          ring.scale.setScalar(ringRadius);
        }
      };

      updateProxyAndRing('battery', [layout.battery[0] + 0.25, layout.battery[1] + 0.9, layout.battery[2]], [1.5, 1.85, 0.9], [layout.battery[0] + 0.25, 0.27, layout.battery[2]], 0.9);
      updateProxyAndRing('inverter', [layout.inverter[0], layout.inverter[1] + 1.0, layout.inverter[2]], [1.3, 2.0, 0.9], [layout.inverter[0], 0.27, layout.inverter[2]], 0.85);
      updateProxyAndRing('shield', [layout.shield[0], layout.shield[1] + 0.95, layout.shield[2]], [1.15, 1.85, 0.85], [layout.shield[0], 0.27, layout.shield[2]], 0.8);
      updateProxyAndRing('grid', [layout.grid[0], 1.6, layout.grid[2]], [1.3, 3.2, 1.1], layout.grid, 0.95);
      updateProxyAndRing('panels', layout.panelsHit.pos, layout.panelsHit.size, layout.panelsHit.ringPos, layout.panelsHit.ringRadius);
      updateProxyAndRing('facility', layout.facilityHit.pos, layout.facilityHit.size, layout.facilityHit.ringPos, layout.facilityHit.ringRadius);

      // 1. Scale Roof Solar Panels (1..60 panels!)
      panelsGroup.visible = cfg.includePanels;
      const roofLayout = computeRoofPanelTransforms({
        facilityMode: fMode,
        panelsCount: cfg.panelsCount,
        panelWatts: cfg.panelWatts,
      });
      homeHandles.homeCarportGroup.visible = fMode === 'home' && roofLayout.showHomeCarport;
      dcCombinerGroup.position.set(...roofLayout.combinerPos);

      for (let i = 0; i < MAX_PV_PANELS_3D; i++) {
        const p = roofLayout.panels[i];
        if (!p || !cfg.includePanels) {
          _dummy.position.set(0, -30, 0);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.setScalar(0.0001);
        } else {
          _dummy.position.set(...p.pos);
          _dummy.rotation.set(p.rotX, 0, 0);
          _dummy.scale.set(...p.scale);
        }
        _dummy.updateMatrix();
        pvFrameInstanced.setMatrixAt(i, _dummy.matrix);
        pvCellInstanced.setMatrixAt(i, _dummy.matrix);
      }
      pvFrameInstanced.instanceMatrix.needsUpdate = true;
      pvCellInstanced.instanceMatrix.needsUpdate = true;
      pvFrameInstanced.computeBoundingSphere();
      pvCellInstanced.computeBoundingSphere();

      for (let r = 0; r < MAX_PV_RAILS_3D; r++) {
        const rail = roofLayout.rails[r];
        if (!rail || !cfg.includePanels) {
          _dummy.position.set(0, -30, 0);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.setScalar(0.0001);
        } else {
          _dummy.position.set(...rail.pos);
          _dummy.rotation.set(rail.rotX, 0, 0);
          _dummy.scale.set(rail.length, 1, 1);
        }
        _dummy.updateMatrix();
        pvRailInstanced.setMatrixAt(r, _dummy.matrix);
      }
      pvRailInstanced.instanceMatrix.needsUpdate = true;
      pvRailInstanced.computeBoundingSphere();

      // 2. Scale Inverter by kW & Phases
      inverterGroup.visible = cfg.includeInverter || cfg.includePanels || cfg.includeBattery;
      const invKw = Math.max(3, cfg.recommendedInverterKw || 6);
      const invScale = THREE.MathUtils.clamp(0.92 + ((invKw - 5) / 45) * 0.28, 0.9, 1.2);
      inverterGroup.scale.set(invScale, Math.min(1.12, invScale), 1.0);
      invThreePhaseTop.visible = cfg.phases === 3 || invKw >= 12;

      // 3. Scale Battery Bank (1..10 modules across 1 or 2 stacks)
      batteryGroup.visible = cfg.includeBattery;
      const shownBatTiers = Math.min(
        10,
        Math.max(1, cfg.batteryModules || Math.ceil((cfg.recommendedBatteryKwh || 5) / 5)),
      );
      batModuleMeshes.forEach((m, i) => {
        m.visible = i < shownBatTiers;
      });
      const stack1Count = Math.min(5, shownBatTiers);
      const stack2Count = Math.max(0, shownBatTiers - 5);
      const topBat1Y = 0.2 + stack1Count * 0.26;
      batCap1.position.y = topBat1Y - 0.05;
      batDialFace.position.y = Math.min(topBat1Y - 0.14, 0.78);

      batPlinth2.visible = stack2Count > 0;
      batCap2.visible = stack2Count > 0;
      if (stack2Count > 0) {
        batCap2.position.y = 0.2 + stack2Count * 0.26 - 0.05;
      }

      // 4. Facility Mode & Seasonal Roof Snow / Greenery
      homeHandles.group.visible = fMode === 'home';
      whHandles.group.visible = fMode === 'warehouse';
      homeHandles.homeWinterRoof.visible = fMode === 'home' && seas === 'winter';
      whHandles.whWinterRoof.visible = fMode === 'warehouse' && seas === 'winter';

      // Glow windows & highbay based on lighting/office loads and hour
      const pt = sim.selectedHourPoint;
      const isNight = hr < 6 || hr > 20;
      const homeLightActive = lStates.home_lighting?.enabled ?? true;
      homeHandles.homeWinMat.emissiveIntensity = homeLightActive && (isNight || hr >= 17 || hr <= 8) ? 1.2 : 0.24;
      homeHandles.homePorchLightMat.emissiveIntensity = homeLightActive && (isNight || hr >= 18 || hr <= 7) ? 1.3 : 0.15;

      const whLightActive = lStates.wh_led_highbay?.enabled ?? true;
      whHandles.whHighBayMat.emissiveIntensity = whLightActive ? 1.15 : 0.08;
      const whServerActive = lStates.wh_server_wms?.enabled ?? true;
      whHandles.whServerLedMat.emissiveIntensity = whServerActive ? 1.1 : 0.08;
      const whForkliftActive = lStates.wh_forklift_charger?.enabled ?? true;
      whHandles.whForkliftGroup.visible = whForkliftActive;

      // Season & Sun Arc
      const prof = SEASON_PROFILES_3D[seas];
      const dayProgress =
        hr >= prof.sunriseHour && hr <= prof.sunsetHour
          ? (hr - prof.sunriseHour) / Math.max(1, prof.sunsetHour - prof.sunriseHour)
          : -1;

      if (dayProgress >= 0) {
        const arcAngle = dayProgress * Math.PI;
        const elevRad = THREE.MathUtils.degToRad(prof.peakSunElevationDeg * Math.sin(arcAngle));
        const sunDist = 18;
        const sx = -Math.cos(arcAngle) * sunDist;
        const sy = Math.max(1.8, Math.sin(elevRad) * sunDist);
        const sz = 5.5 - (prof.peakSunElevationDeg / 66) * 2.5;
        sunOrb.position.set(sx, sy, sz);
        sunOrb.visible = true;
        keyLight.position.set(sx * 0.72, Math.max(4.5, sy), sz * 0.72);
        _cKey.set(prof.ambientSunHex);
        keyLight.color.copy(_cKey);
        keyLight.intensity = 1.45 + Math.sin(arcAngle) * 1.1;
        _cSkyZenith.set(prof.skyZenithHex);
        _cSkyHorizon.set(prof.skyHorizonHex);
        _cHemiSky.set('#bae6fd');
        hemiLight.intensity = 0.76;
      } else {
        sunOrb.visible = false;
        keyLight.position.set(-5, 8, 6);
        keyLight.color.set(0x93c5fd);
        keyLight.intensity = 0.58;
        _cSkyZenith.set('#071324');
        _cSkyHorizon.set('#132845');
        _cHemiSky.set('#3b82f6');
        hemiLight.intensity = 0.38;
      }

      skyMat.uniforms.uZenith.value.copy(_cSkyZenith);
      skyMat.uniforms.uHorizon.value.copy(_cSkyHorizon);
      (scene.background as THREE.Color).copy(_cSkyHorizon);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(_cSkyHorizon);
      }
      _cGround.set(prof.groundTintHex);
      groundApronMat.color.copy(_cGround);
      homeHandles.homeLawnMat.color.set(seas === 'winter' ? '#dbeafe' : seas === 'autumn' ? '#b8a97a' : '#ffffff');
      _cHemiGround.set(prof.groundTintHex);
      hemiLight.color.copy(_cHemiSky);
      hemiLight.groundColor.copy(_cHemiGround);

      panelCellMat.emissiveIntensity = pt.pvKw > 0.1 ? 0.35 + Math.min(0.4, pt.pvKw / 20) : 0.08;

      // Update Dynamic Canvas Textures
      drawInverterScreen(invCanvas, {
        pvKw: pt.pvKw,
        loadKw: pt.loadKw,
        batKw: pt.batteryFlowKw,
        gridKw: pt.gridFlowKw,
        socPct: pt.batterySocPct,
        phases: cfg.phases,
        blackout: blk,
        invKw,
      });
      invTex.needsUpdate = true;

      drawBatteryDial(batCanvas, pt.batterySocPct, pt.batteryFlowKw, cfg.recommendedBatteryKwh);
      batTex.needsUpdate = true;

      const breakerStates = sim.loadBreakdown.map((b) => b.enabled);
      drawBreakerShieldCanvas(shieldCanvas, {
        phases: cfg.phases,
        blackout: blk,
        includePanels: cfg.includePanels,
        includeBattery: cfg.includeBattery,
        breakerStates,
        loadWarning: sim.breakerWarning,
      });
      shieldTex.needsUpdate = true;

      drawMeterScreen(meterCanvas, pt.gridFlowKw, blk);
      meterTex.needsUpdate = true;

      // Cable set & visibility synced to active mode + blocks
      homeWires.forEach((w) => {
        if (fMode !== 'home') {
          w.mesh.visible = false;
        } else if (w.key === 'pv') {
          w.mesh.visible = cfg.includePanels;
        } else if (w.key === 'bat') {
          w.mesh.visible = cfg.includeBattery;
        } else if (w.key === 'grid') {
          w.mesh.visible = !blk;
        } else {
          w.mesh.visible = true;
        }
      });

      warehouseWires.forEach((w) => {
        if (fMode !== 'warehouse') {
          w.mesh.visible = false;
        } else if (w.key === 'pv') {
          w.mesh.visible = cfg.includePanels;
        } else if (w.key === 'bat') {
          w.mesh.visible = cfg.includeBattery;
        } else if (w.key === 'grid') {
          w.mesh.visible = !blk;
        } else {
          w.mesh.visible = true;
        }
      });
    };

    syncSceneFnRef.current = syncSceneVisuals;
    syncSceneVisuals();

    // Raycasting on pointer click
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNdc = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitProxyList, false);
      const hitNode = hits[0]?.object?.userData?.nodeId as SystemNode3DId | undefined;
      if (hitNode) {
        onSelectNodeRef.current(hitNode);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ResizeObserver
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || disposed) return;
      const w = Math.max(entry.contentRect.width, 280);
      const h = Math.max(entry.contentRect.height, 260);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    }

    const clock = new THREE.Clock();
    let hourAccumulator = 0;

    function tick() {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();

      const {
        selectedNodeId: selId,
        simulation: sim,
        autoPlay: playing,
        selectedHour: hr,
        facilityMode: fMode,
        loadStates: lSt,
      } = stateRef.current;

      if (playing) {
        hourAccumulator += delta;
        if (hourAccumulator >= 1.25) {
          hourAccumulator = 0;
          onChangeHourRef.current((hr + 1) % 24);
        }
      }

      if (camTransitionActive) {
        const factor = 1 - Math.exp(-5.5 * delta);
        _vCamTarget.copy(camGoalPos);
        _vTargetLook.copy(camGoalTarget);
        camera.position.lerp(_vCamTarget, factor);
        controls.target.lerp(_vTargetLook, factor);
        if (camera.position.distanceTo(camGoalPos) < 0.04) {
          camTransitionActive = false;
        }
      }

      for (const [nId, ring] of nodeRings.entries()) {
        const mat = ring.material as THREE.MeshBasicMaterial;
        const targetOpacity = selId === nId ? 0.65 : 0.14;
        mat.opacity = THREE.MathUtils.damp(mat.opacity, targetOpacity, 6, delta);
      }

      // Spin outdoor HVAC / Chiller fans when active
      if (fMode === 'home' && (lSt.home_climate?.enabled ?? true)) {
        homeHandles.homeAcFan.rotation.x += delta * 12;
      }
      if (fMode === 'warehouse' && (lSt.wh_cold_room?.enabled ?? true)) {
        whHandles.whChillerFan1.rotation.x += delta * 14;
        whHandles.whChillerFan2.rotation.x += delta * 14;
      }

      // Energy flow particles along active building's conduits
      const activeWireLinks = fMode === 'warehouse' ? warehouseWires : homeWires;
      const pt = sim.selectedHourPoint;
      const flows: Array<{ active: boolean; dir: 1 | -1; speed: number }> = [
        { active: stateRef.current.config.includePanels && pt.pvKw > 0.05, dir: 1, speed: Math.min(0.9, 0.2 + pt.pvKw / 25) },
        {
          active: stateRef.current.config.includeBattery && Math.abs(pt.batteryFlowKw) > 0.05,
          dir: pt.batteryFlowKw >= 0 ? -1 : 1,
          speed: Math.min(0.9, 0.2 + Math.abs(pt.batteryFlowKw) / 15),
        },
        {
          active: !stateRef.current.blackout && Math.abs(pt.gridFlowKw) > 0.05,
          dir: pt.gridFlowKw >= 0 ? 1 : -1,
          speed: Math.min(0.9, 0.2 + Math.abs(pt.gridFlowKw) / 20),
        },
        { active: pt.loadKw > 0.05, dir: 1, speed: Math.min(0.95, 0.22 + pt.loadKw / 20) },
      ];

      for (let wIdx = 0; wIdx < activeWireLinks.length; wIdx++) {
        const f = flows[wIdx];
        for (let pIdx = 0; pIdx < pulsesPerLink; pIdx++) {
          const instanceIdx = wIdx * pulsesPerLink + pIdx;
          if (!f.active) {
            _dummy.position.set(0, -30, 0);
            _dummy.scale.setScalar(0.001);
          } else {
            let t = (elapsed * f.speed + pIdx / pulsesPerLink) % 1;
            if (f.dir < 0) t = 1 - t;
            activeWireLinks[wIdx].curve.getPointAt(t, _v3);
            _dummy.position.copy(_v3);
            _dummy.scale.setScalar(1);
          }
          _dummy.updateMatrix();
          pulseInstanced.setMatrixAt(instanceIdx, _dummy.matrix);
        }
      }
      pulseInstanced.instanceMatrix.needsUpdate = true;

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      for (const d of disposables) {
        d.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (webglUnavailable) {
    return (
      <div className="w-full h-full min-h-[360px] flex flex-col items-center justify-center bg-slate-900 text-slate-200 p-6 text-center">
        <p className="text-sm font-bold">
          {tr('WebGL недоступний у цьому браузері — відкрийте інженерну схему та графіки праворуч.', 'WebGL недоступен в этом браузере — откройте инженерную схему и графики справа.')}
        </p>
      </div>
    );
  }

  const cameraPresets: Array<{ id: SystemNode3DId | null; labelUk: string; labelRu: string }> = [
    { id: null, labelUk: 'Огляд', labelRu: 'Обзор' },
    ...(config.includePanels ? [{ id: 'panels' as const, labelUk: 'Панелі на даху', labelRu: 'Панели на крыше' }] : []),
    { id: 'inverter', labelUk: 'Інвертор', labelRu: 'Инвертор' },
    ...(config.includeBattery ? [{ id: 'battery' as const, labelUk: 'АКБ', labelRu: 'АКБ' }] : []),
    { id: 'shield', labelUk: 'Щит / Автомати', labelRu: 'Щит / Автоматы' },
    { id: 'grid', labelUk: 'Мережа', labelRu: 'Сеть' },
    {
      id: 'facility',
      labelUk: facilityMode === 'warehouse' ? 'Склад' : 'Дім',
      labelRu: facilityMode === 'warehouse' ? 'Склад' : 'Дом',
    },
  ];

  const pt = simulation.selectedHourPoint;

  return (
    <div className="relative w-full h-full min-h-[420px] select-none overflow-hidden bg-[#0a1a2e]">
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 text-white text-sm font-bold">
          {tr('Відновлення WebGL-контексту…', 'Восстановление WebGL-контекста…')}
        </div>
      )}

      {/* Minimal Top-Left Live Telemetry Strip (solid rgba, zero backdrop-filter over WebGL) */}
      <div className="absolute top-3 left-3 z-10 pointer-events-none flex flex-wrap items-center gap-2 max-w-[92%]">
        <div className="rounded-lg bg-[#081526]/90 border border-sky-400/30 px-3 py-1.5 text-[11px] font-mono text-sky-100 tabular-nums shadow-md">
          <span className="text-amber-300 font-bold">
            PV {pt.pvKw.toFixed(1)} кВт ({config.includePanels ? `${config.panelsCount} шт.` : '—'})
          </span>
          <span className="mx-2 text-slate-500">·</span>
          <span className="text-sky-300 font-bold">
            {tr('Навант.', 'Нагр.')} {pt.loadKw.toFixed(1)} кВт
          </span>
          {config.includeBattery && (
            <>
              <span className="mx-2 text-slate-500">·</span>
              <span className="text-emerald-300 font-bold">АКБ {pt.batterySocPct}%</span>
            </>
          )}
          <span className="mx-2 text-slate-500">·</span>
          <span className={blackout ? 'text-rose-400 font-bold' : 'text-indigo-300 font-bold'}>
            {blackout ? 'BLACKOUT' : `${pt.gridFlowKw < 0 ? '+' : ''}${pt.gridFlowKw.toFixed(1)} кВт`}
          </span>
        </div>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 w-[min(94%,760px)] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="px-3 py-1 rounded-t-lg bg-[#081526]/95 border border-b-0 border-sky-400/30 text-[11px] font-bold text-sky-100 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{dockCollapsed ? tr('Показати керування 3D', 'Показать управление 3D') : tr('Згорнути панель 3D', 'Свернуть панель 3D')}</span>
        </button>

        {!dockCollapsed && (
          <div className="w-full rounded-xl bg-[#081526]/95 border border-sky-400/30 p-3 shadow-xl space-y-2.5 text-white">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {cameraPresets.map((cam) => {
                  const active = selectedNodeId === cam.id;
                  return (
                    <button
                      key={cam.id ?? 'overview'}
                      type="button"
                      onClick={() => onSelectNode(cam.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#0b66b2] text-white'
                          : 'bg-white/10 text-sky-100 hover:bg-white/20'
                      }`}
                    >
                      {tr(cam.labelUk, cam.labelRu)}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => onSelectNode(null)}
                  title={tr('Скинути камеру', 'Сбросить камеру')}
                  aria-label={tr('Скинути камеру', 'Сбросить камеру')}
                  className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 text-sky-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={onToggleBlackout}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                  blackout
                    ? 'bg-rose-600 text-white'
                    : 'bg-white/10 text-amber-200 hover:bg-white/20'
                }`}
              >
                <ZapOff className="w-3.5 h-3.5" />
                <span>{blackout ? tr('Блекаут: УВІМК', 'Блэкаут: ВКЛ') : tr('Тест блекауту', 'Тест блэкаута')}</span>
              </button>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setAutoPlay((v) => !v)}
                aria-label={autoPlay ? tr('Пауза доби', 'Пауза суток') : tr('Автоцикл 24 год', 'Автоцикл 24 ч')}
                className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-white/10 hover:bg-white/20 text-amber-300 cursor-pointer shrink-0"
              >
                {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <label className="flex-1 flex items-center gap-2 text-[11px] font-semibold text-sky-100">
                <span className="shrink-0">{tr('Час доби:', 'Время суток:')}</span>
                <input
                  type="range"
                  min={0}
                  max={23}
                  step={1}
                  value={selectedHour}
                  onChange={(e) => {
                    setAutoPlay(false);
                    onChangeHour(Number(e.target.value));
                  }}
                  className="flex-1 ec-range-slider cursor-pointer"
                />
                <span className="font-mono font-extrabold text-amber-300 w-11 text-right tabular-nums">
                  {String(selectedHour).padStart(2, '0')}:00
                </span>
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
