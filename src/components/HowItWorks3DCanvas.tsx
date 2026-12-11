import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Building2, Home, Pause, Play, RotateCcw } from 'lucide-react';
import {
  MODE_TARGET_PHASE,
  normalizeCyclePhase,
  sampleSolarCycleState,
  SYSTEM_MODES,
  SYSTEM_NODES,
  type SystemFlowMode,
  type SystemNodeId,
} from '../lib/howItWorksNodes.ts';
import type { FacilityMode3D } from '../lib/system3dSimulation.ts';
import {
  buildDetailedHome,
  buildDetailedShieldAssembly,
  buildDetailedWarehouse,
  computeRoofPanelTransforms,
  createSolarCellTexture,
  drawBatteryDial,
  drawInverterScreen,
  drawMeterScreen,
  MAX_PV_PANELS_3D,
  MAX_PV_RAILS_3D,
  resolveTechRoomEquipmentLayout,
} from '../lib/system3dSceneBuilders.ts';
import { tr } from '../lib/i18n.ts';

interface HowItWorks3DCanvasProps {
  selectedNodeId: SystemNodeId;
  activeMode: SystemFlowMode;
  onSelectNode: (id: SystemNodeId) => void;
  onSelectMode: (mode: SystemFlowMode) => void;
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(0.0, 8.6, 15.6);
const DEFAULT_CAMERA_TARGET = new THREE.Vector3(0.1, 1.6, 0.0);

// Pre-allocated math helpers (zero GC inside render loop)
const _v3 = new THREE.Vector3();
const _vTarget = new THREE.Vector3();
const _vCamTarget = new THREE.Vector3();
const _vSunDir = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _cBg = new THREE.Color();
const _cSkyZenith = new THREE.Color();
const _cKey = new THREE.Color();
const _cHemiSky = new THREE.Color();
const _cHemiGround = new THREE.Color();
const _cRim = new THREE.Color();
const _cSun = new THREE.Color();
const _cSunGlow = new THREE.Color();
const _cGround = new THREE.Color();
const CYCLE_DURATION_SECONDS = 24;

interface ShowcasePreset {
  phases: 1 | 3;
  inverterKw: number;
  batteryModules: number;
  batteryKwh: number;
  panelsCount: number;
  panelWatts: number;
}

const FACILITY_PRESETS: Record<FacilityMode3D, ShowcasePreset> = {
  home: {
    phases: 1,
    inverterKw: 10,
    batteryModules: 3,
    batteryKwh: 15,
    panelsCount: 18,
    panelWatts: 585,
  },
  warehouse: {
    phases: 3,
    inverterKw: 20,
    batteryModules: 6,
    batteryKwh: 30,
    panelsCount: 36,
    panelWatts: 585,
  },
};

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

function createGlowSpriteTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 6, 128, 128, 126);
  grad.addColorStop(0, innerHex);
  grad.addColorStop(0.35, midHex);
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getTelemetryForMode(
  mode: SystemFlowMode,
  facilityMode: FacilityMode3D,
): {
  pvKw: number;
  loadKw: number;
  batKw: number;
  gridKw: number; // negative = export to grid, positive = import from grid
  socPct: number;
  blackout: boolean;
} {
  const scale = facilityMode === 'warehouse' ? 2.2 : 1.0;
  if (mode === 'day_solar') {
    return {
      pvKw: +(8.4 * scale).toFixed(1),
      loadKw: +(3.2 * scale).toFixed(1),
      batKw: +(2.4 * scale).toFixed(1),
      gridKw: +(-2.8 * scale).toFixed(1),
      socPct: 92,
      blackout: false,
    };
  }
  if (mode === 'evening_battery') {
    return {
      pvKw: 0,
      loadKw: +(3.4 * scale).toFixed(1),
      batKw: +(-3.4 * scale).toFixed(1),
      gridKw: 0,
      socPct: 68,
      blackout: false,
    };
  }
  if (mode === 'blackout') {
    return {
      pvKw: +(2.1 * scale).toFixed(1),
      loadKw: +(3.6 * scale).toFixed(1),
      batKw: +(-1.5 * scale).toFixed(1),
      gridKw: 0,
      socPct: 74,
      blackout: true,
    };
  }
  return {
    pvKw: 0,
    loadKw: +(1.4 * scale).toFixed(1),
    batKw: +(3.1 * scale).toFixed(1),
    gridKw: +(4.5 * scale).toFixed(1),
    socPct: 45,
    blackout: false,
  };
}

export function HowItWorks3DCanvas({
  selectedNodeId,
  activeMode,
  onSelectNode,
  onSelectMode,
}: HowItWorks3DCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [facilityMode, setFacilityMode] = useState<FacilityMode3D>('home');
  const [autoCycle, setAutoCycle] = useState(() =>
    typeof window !== 'undefined'
      ? !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      : true,
  );

  const selectedNodeRef = useRef<SystemNodeId>(selectedNodeId);
  selectedNodeRef.current = selectedNodeId;

  const activeModeRef = useRef<SystemFlowMode>(activeMode);
  activeModeRef.current = activeMode;

  const facilityModeRef = useRef<FacilityMode3D>(facilityMode);
  facilityModeRef.current = facilityMode;

  const autoCycleRef = useRef(autoCycle);
  autoCycleRef.current = autoCycle;

  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;

  const onSelectModeRef = useRef(onSelectMode);
  onSelectModeRef.current = onSelectMode;

  const clockLabelRef = useRef<HTMLSpanElement | null>(null);
  const resetCameraFnRef = useRef<(() => void) | null>(null);
  const focusNodeFnRef = useRef<((nodeId: SystemNodeId) => void) | null>(null);
  const syncFacilityFnRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    focusNodeFnRef.current?.(selectedNodeId);
  }, [selectedNodeId, facilityMode]);

  useEffect(() => {
    syncFacilityFnRef.current?.();
  }, [facilityMode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const isSoftwareGl = isRendererSoftwareWebGL(renderer.getContext());
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const isCoarseMobile =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768);

    let frameId = 0;
    let disposed = false;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.03;
    renderer.setPixelRatio(
      isSoftwareGl
        ? 1
        : Math.min(window.devicePixelRatio || 1, isCoarseMobile ? 1.25 : 2),
    );
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl && !isCoarseMobile;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute(
      'aria-label',
      tr(
        'Інтерактивна 3D-схема сонячної електростанції та резервного живлення',
        'Интерактивная 3D-схема солнечной электростанции и резервного питания',
      ),
    );

    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const initialCyclePhase = 0.14;
    let cyclePhase = initialCyclePhase;
    const initialAtm = sampleSolarCycleState(
      initialCyclePhase,
      activeModeRef.current === 'blackout',
    );

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initialAtm.skyHorizonHex);
    scene.fog = new THREE.FogExp2(initialAtm.skyHorizonHex, 0.012);
    scene.environmentIntensity = initialAtm.envIntensity;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const initialFov = width < 520 ? 50 : width < 768 ? 45 : 41;
    const camera = new THREE.PerspectiveCamera(initialFov, width / height, 0.1, 150);
    camera.position.copy(DEFAULT_CAMERA_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 4.2;
    controls.maxDistance = 24.0;
    controls.minPolarAngle = 0.26;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.target.copy(DEFAULT_CAMERA_TARGET);
    controls.update();

    // 3-point celestial & studio lighting rig (1 shadow caster with tight bounds)
    const hemiLight = new THREE.HemisphereLight(
      initialAtm.hemiSkyHex,
      initialAtm.hemiGroundHex,
      initialAtm.hemiIntensity,
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initialAtm.keyHex, initialAtm.keyIntensity);
    keyLight.position.set(...initialAtm.lightPos);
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

    const rimLight = new THREE.DirectionalLight(initialAtm.rimHex, initialAtm.rimIntensity);
    rimLight.position.set(-10, 6, -9);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const disposables: Array<{ dispose: () => void }> = [envTarget];
    const trackDisp = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    // Procedural Sky Gradient Dome
    const skyDomeGeo = trackDisp(new THREE.SphereGeometry(65, 28, 18));
    const skyDomeMat = trackDisp(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uZenithColor: { value: new THREE.Color(initialAtm.skyZenithHex) },
          uHorizonColor: { value: new THREE.Color(initialAtm.skyHorizonHex) },
          uSunDir: { value: new THREE.Vector3(...initialAtm.sunPos).normalize() },
          uSunGlowColor: { value: new THREE.Color(initialAtm.sunGlowHex) },
          uSunGlowStrength: { value: initialAtm.sunGlowStrength },
        },
        vertexShader: `
          varying vec3 vWorldDir;
          void main() {
            vWorldDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uZenithColor;
          uniform vec3 uHorizonColor;
          uniform vec3 uSunDir;
          uniform vec3 uSunGlowColor;
          uniform float uSunGlowStrength;
          varying vec3 vWorldDir;
          void main() {
            vec3 dir = normalize(vWorldDir);
            float h = clamp(dir.y * 1.18, 0.0, 1.0);
            vec3 col = mix(uHorizonColor, uZenithColor, pow(h, 0.62));
            float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
            col += uSunGlowColor * pow(sunDot, 10.0) * uSunGlowStrength;
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }),
    );
    scene.add(new THREE.Mesh(skyDomeGeo, skyDomeMat));

    // Horizon Ground Disc
    const groundApronMat = trackDisp(
      new THREE.MeshStandardMaterial({
        color: 0x3b593f,
        roughness: 0.94,
        metalness: 0.02,
      }),
    );
    const groundApron = new THREE.Mesh(
      trackDisp(new THREE.CylinderGeometry(42, 44, 0.3, 48)),
      groundApronMat,
    );
    groundApron.position.set(0, -0.18, 0);
    groundApron.receiveShadow = true;
    scene.add(groundApron);

    // Sun, Moon, Starfield
    const sunHaloTex = trackDisp(
      createGlowSpriteTexture('rgba(254, 240, 138, 0.95)', 'rgba(245, 158, 11, 0.42)'),
    );
    const moonHaloTex = trackDisp(
      createGlowSpriteTexture('rgba(219, 234, 254, 0.88)', 'rgba(96, 165, 250, 0.3)'),
    );

    const sunGroup = new THREE.Group();
    sunGroup.position.set(initialAtm.sunPos[0] * 1.8, initialAtm.sunPos[1] * 1.65 + 1.4, -7.5);
    const sunCoreMat = trackDisp(
      new THREE.MeshBasicMaterial({
        color: initialAtm.sunHex,
        transparent: true,
        opacity: initialAtm.sunOpacity,
      }),
    );
    const sunCore = new THREE.Mesh(trackDisp(new THREE.SphereGeometry(0.65, 20, 20)), sunCoreMat);
    const sunHaloMat = trackDisp(
      new THREE.SpriteMaterial({
        map: sunHaloTex,
        transparent: true,
        opacity: initialAtm.sunOpacity * 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const sunHalo = new THREE.Sprite(sunHaloMat);
    sunHalo.scale.set(3.8, 3.8, 1);
    sunGroup.add(sunCore, sunHalo);
    scene.add(sunGroup);

    const moonGroup = new THREE.Group();
    moonGroup.position.set(initialAtm.moonPos[0] * 1.8, initialAtm.moonPos[1] * 1.6 + 1.4, -7.5);
    const moonCoreMat = trackDisp(
      new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: initialAtm.moonOpacity,
      }),
    );
    const moonCore = new THREE.Mesh(trackDisp(new THREE.SphereGeometry(0.5, 20, 20)), moonCoreMat);
    const moonHaloMat = trackDisp(
      new THREE.SpriteMaterial({
        map: moonHaloTex,
        transparent: true,
        opacity: initialAtm.moonOpacity * 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const moonHalo = new THREE.Sprite(moonHaloMat);
    moonHalo.scale.set(2.8, 2.8, 1);
    moonGroup.add(moonCore, moonHalo);
    scene.add(moonGroup);

    const starCount = 120;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const angle = (i / starCount) * Math.PI * 2 + (i % 7) * 0.37;
      const radius = 24 + (i % 6) * 3.5;
      starPositions[i * 3] = Math.cos(angle) * radius;
      starPositions[i * 3 + 1] = 4.5 + ((i * 19) % 12) * 1.25;
      starPositions[i * 3 + 2] = Math.sin(angle) * radius - 4.0;
    }
    const starGeo = trackDisp(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = trackDisp(
      new THREE.PointsMaterial({
        color: 0xe0f2fe,
        size: 0.22,
        transparent: true,
        opacity: initialAtm.starOpacity,
        depthWrite: false,
        fog: false,
      }),
    );
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

    // Shared PBR Materials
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
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.08, roughness: 0.34 }),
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
        emissiveIntensity: initialAtm.panelEmissive,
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

    const meterCanvas = document.createElement('canvas');
    meterCanvas.width = 256;
    meterCanvas.height = 160;
    const meterTex = trackDisp(new THREE.CanvasTexture(meterCanvas));
    meterTex.colorSpace = THREE.SRGBColorSpace;
    meterTex.anisotropy = maxAniso;

    // 1. DETAILED ARCHITECTURAL BUILDINGS (Home & Warehouse from Calculator 3D Model)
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
    facilityGroup.userData.nodeId = 'loads';
    facilityGroup.add(homeHandles.group, whHandles.group);
    scene.add(facilityGroup);

    // Interactive Node Registry & Selection Rings
    const nodeRings = new Map<SystemNodeId, THREE.Mesh>();
    const hitProxies = new Map<string, THREE.Mesh>();
    const hitProxyList: THREE.Mesh[] = [];
    const ringGeo = trackDisp(new THREE.RingGeometry(0.95, 1.05, 48));

    function registerHitProxy(
      key: string,
      nodeId: SystemNodeId,
      size: [number, number, number],
      center: [number, number, number],
    ) {
      const proxy = new THREE.Mesh(
        trackDisp(new THREE.BoxGeometry(size[0], size[1], size[2])),
        trackDisp(new THREE.MeshBasicMaterial({ visible: false })),
      );
      proxy.position.set(...center);
      proxy.layers.set(1);
      proxy.userData.nodeId = nodeId;
      scene.add(proxy);
      hitProxies.set(key, proxy);
      hitProxyList.push(proxy);
    }

    function registerNode(
      id: SystemNodeId,
      group: THREE.Group,
      accentHex: string,
      hitSize: [number, number, number],
      hitCenter: [number, number, number],
      ringRadius = 1.0,
    ) {
      group.userData.nodeId = id;
      scene.add(group);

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

      registerHitProxy(id, id, hitSize, [
        group.position.x + hitCenter[0],
        group.position.y + hitCenter[1],
        group.position.z + hitCenter[2],
      ]);
    }

    // Extra hit proxy on the main residential/warehouse building mapped to 'loads'
    registerHitProxy('facility_loads', 'loads', [5.6, 3.2, 4.6], [2.3, 1.6, 0.0]);

    // 2. ROOF-MOUNTED SCALABLE SOLAR PV ARRAY (InstancedMesh + rails + DC SPD combiner)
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

    // 3. HYBRID INVERTER (Cutaway Technical Room)
    const inverterGroup = new THREE.Group();
    const invBase = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.12, 0.08, 0.56)), darkMetalMat);
    invBase.position.y = 0.04;
    const invMountPlate = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.92, 1.64, 0.08)), darkMetalMat);
    invMountPlate.position.set(0, 0.86, -0.18);
    const invBackBezel = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.01, 1.23, 0.06)), darkMetalMat);
    invBackBezel.position.set(0, 1.12, -0.13);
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
    inverterGroup.add(invBase, invMountPlate, invBackBezel, invChassis, invLowerBay, invMedallion, invThreePhaseTop);
    registerNode('inverter', inverterGroup, '#38bdf8', [1.3, 2.0, 0.9], [0, 1.0, 0], 0.85);

    // 4. MODULAR LiFePO4 BATTERY BANK (Cutaway Technical Room, 1 or 2 stacks + animated SOC bars)
    const batteryGroup = new THREE.Group();
    const batPlinth1 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.84, 0.07, 0.56)), darkMetalMat);
    batPlinth1.position.set(0, 0.035, 0);
    const batPlinth2 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.84, 0.07, 0.56)), darkMetalMat);
    batPlinth2.position.set(0.94, 0.035, 0);
    batPlinth2.visible = false;
    batteryGroup.add(batPlinth1, batPlinth2);

    const batModuleMeshes: THREE.Group[] = [];
    const batSocMats: THREE.MeshStandardMaterial[] = [];
    const batModGeo = trackDisp(new THREE.BoxGeometry(0.76, 0.24, 0.48));
    const batTrimGeo = trackDisp(new THREE.BoxGeometry(0.78, 0.025, 0.5));
    const batLedGeo = trackDisp(new THREE.BoxGeometry(0.15, 0.03, 0.02));
    for (let m = 0; m < 10; m++) {
      const stackIdx = m < 5 ? 0 : 1;
      const tierIdx = m % 5;
      const tier = new THREE.Group();
      tier.position.set(stackIdx * 0.94, 0.2 + tierIdx * 0.26, 0);
      const body = new THREE.Mesh(batModGeo, housingWhiteMat);
      body.castShadow = true;
      const seam = new THREE.Mesh(batTrimGeo, darkMetalMat);
      seam.position.y = -0.115;
      const ledMat = trackDisp(
        new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 1.1 }),
      );
      batSocMats.push(ledMat);
      const led = new THREE.Mesh(batLedGeo, ledMat);
      led.position.set(0.24, 0, 0.245);
      tier.add(body, seam, led);
      batteryGroup.add(tier);
      batModuleMeshes.push(tier);
    }

    const batCap1 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.8, 0.06, 0.52)), aluminumMat);
    const batCap2 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.8, 0.06, 0.52)), aluminumMat);
    batCap2.position.x = 0.94;
    batCap2.visible = false;

    const batDialFace = new THREE.Mesh(
      trackDisp(new THREE.CircleGeometry(0.145, 28)),
      trackDisp(new THREE.MeshBasicMaterial({ map: batTex })),
    );
    batDialFace.position.set(0, 0.72, 0.255);
    batteryGroup.add(batCap1, batCap2, batDialFace);
    registerNode('battery', batteryGroup, '#10b981', [1.5, 1.85, 0.9], [0.25, 0.9, 0], 0.9);

    // 5. ELECTRICAL PROTECTION & DISTRIBUTION SHIELD (3D DIN-Rail Modules -> maps to 'loads')
    const shieldHandles = buildDetailedShieldAssembly({
      trackDisp,
      maxAniso,
      isSoftwareGl,
      darkMetalMat,
      aluminumMat,
      housingWhiteMat,
    });
    const shieldGroup = shieldHandles.group;
    registerNode('loads', shieldGroup, '#60a5fa', [1.25, 1.85, 0.9], [0, 0.95, 0], 0.85);

    // 6. UTILITY GRID POLE, BIDIRECTIONAL SMART METER & STREETLIGHT (turns off during Blackout!)
    const gridGroup = new THREE.Group();
    gridGroup.rotation.y = 0.42;
    const poleMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.72, metalness: 0.25 }));
    const pole = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.11, 0.15, 3.2, 12)), poleMat);
    pole.position.y = 1.6;
    pole.castShadow = true;
    const crossArm = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.25, 0.09, 0.09)), darkMetalMat);
    crossArm.position.set(0, 2.95, 0);

    const insulatorGeo = trackDisp(new THREE.CylinderGeometry(0.045, 0.055, 0.14, 10));
    const insulatorMat = trackDisp(
      new THREE.MeshPhysicalMaterial({ color: 0x93c5fd, roughness: 0.15, metalness: 0.1 }),
    );
    const wireLineMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5 }));
    for (const ix of [-0.46, 0, 0.46]) {
      const ins = new THREE.Mesh(insulatorGeo, insulatorMat);
      ins.position.set(ix, 3.05, 0);
      const overheadCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(ix, 3.1, 0),
        new THREE.Vector3(ix - 0.55, 2.86, -0.65),
        new THREE.Vector3(ix - 1.15, 2.95, -1.35),
      ]);
      const overheadWire = new THREE.Mesh(
        trackDisp(new THREE.TubeGeometry(overheadCurve, 10, 0.012, 6, false)),
        wireLineMat,
      );
      gridGroup.add(ins, overheadWire);
    }

    const meterBox = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.52, 0.62, 0.26)), housingWhiteMat);
    meterBox.position.set(0, 1.25, 0.17);
    meterBox.castShadow = true;
    const meterScreen = new THREE.Mesh(
      trackDisp(new THREE.PlaneGeometry(0.4, 0.25)),
      trackDisp(new THREE.MeshBasicMaterial({ map: meterTex })),
    );
    meterScreen.position.set(0, 1.33, 0.306);

    const gridStatusMat = trackDisp(
      new THREE.MeshStandardMaterial({
        color: 0x818cf8,
        emissive: 0x818cf8,
        emissiveIntensity: 1.3,
        roughness: 0.2,
      }),
    );
    const gridStatusLed = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.28, 0.045, 0.03)), gridStatusMat);
    gridStatusLed.position.set(0, 1.07, 0.305);

    const lampArm = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.6, 0.06, 0.06)), aluminumMat);
    lampArm.position.set(0.28, 2.75, 0.14);
    const streetLampMat = trackDisp(
      new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0xfde68a,
        emissiveIntensity: initialAtm.streetLampGlow,
        roughness: 0.25,
      }),
    );
    const streetLampHead = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.28, 0.075, 0.16)), streetLampMat);
    streetLampHead.position.set(0.54, 2.71, 0.14);

    gridGroup.add(pole, crossArm, meterBox, meterScreen, gridStatusLed, lampArm, streetLampHead);
    registerNode('grid', gridGroup, '#818cf8', [1.3, 3.2, 1.1], [0, 1.6, 0], 0.95);

    // 7. COLLISION-AWARE DYNAMIC CONDUIT WIRING + TRAVELING ENERGY PULSES
    interface WireLink {
      key: 'pv' | 'bat' | 'grid' | 'load';
      curve: THREE.CatmullRomCurve3;
      mesh: THREE.Mesh;
      mat: THREE.MeshStandardMaterial;
    }

    const wireColors: Record<WireLink['key'], { col: number; rad: number }> = {
      pv: { col: 0xf59e0b, rad: 0.034 },
      bat: { col: 0x10b981, rad: 0.038 },
      grid: { col: 0x818cf8, rad: 0.034 },
      load: { col: 0x38bdf8, rad: 0.038 },
    };

    const wireLinks: WireLink[] = (['pv', 'bat', 'grid', 'load'] as const).map((key) => {
      const spec = wireColors[key];
      const dummyCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.5, 0)]);
      const geo = new THREE.TubeGeometry(dummyCurve, 8, spec.rad, 6, false);
      const mat = trackDisp(
        new THREE.MeshStandardMaterial({
          color: spec.col,
          emissive: spec.col,
          emissiveIntensity: 0.22,
          roughness: 0.4,
          metalness: 0.15,
          transparent: true,
          opacity: 0.85,
        }),
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !isSoftwareGl;
      scene.add(mesh);
      return { key, curve: dummyCurve, mesh, mat };
    });
    disposables.push({
      dispose: () => {
        for (const w of wireLinks) w.mesh.geometry.dispose();
      },
    });

    const pulsesPerLink = 5;
    const pulseCount = 4 * pulsesPerLink;
    const pulseMat = trackDisp(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const pulseInstanced = new THREE.InstancedMesh(
      trackDisp(new THREE.SphereGeometry(0.08, 10, 10)),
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

    // 8. SOLAR PHOTON STREAMS (Descending from sky sun onto roof-mounted PV array)
    const photonCount = 15;
    const photonMat = trackDisp(
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: initialAtm.photonOpacity,
      }),
    );
    const photonGeo = trackDisp(new THREE.SphereGeometry(0.075, 8, 8));
    const photonStreams: Array<{ mesh: THREE.Mesh; offsetX: number; offsetZ: number; phase: number }> = [];
    for (let i = 0; i < photonCount; i++) {
      const m = new THREE.Mesh(photonGeo, photonMat);
      scene.add(m);
      photonStreams.push({
        mesh: m,
        offsetX: ((i % 5) - 2) * 0.85,
        offsetZ: (Math.floor(i / 5) - 1) * 0.65,
        phase: (i / photonCount) % 1,
      });
    }

    // Apply layout & equipment transforms when switching Home <-> Warehouse
    const syncFacilityScene = () => {
      const fMode = facilityModeRef.current;
      const preset = FACILITY_PRESETS[fMode];
      const layout = resolveTechRoomEquipmentLayout({
        facilityMode: fMode,
        batteryModules: preset.batteryModules,
        recommendedBatteryKwh: preset.batteryKwh,
        recommendedInverterKw: preset.inverterKw,
      });

      batteryGroup.position.set(...layout.batteryPos);
      inverterGroup.position.set(...layout.inverterPos);
      shieldGroup.position.set(...layout.shieldPos);
      gridGroup.position.set(...layout.gridPos);

      const updateProxyAndRing = (
        id: SystemNodeId,
        pos: [number, number, number],
        size: [number, number, number],
        ringPos: [number, number, number],
        ringRadius: number,
      ) => {
        const proxy = hitProxies.get(id);
        if (proxy) {
          proxy.position.set(...pos);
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

      const batCenterX = layout.batteryPos[0] + (layout.batteryStacks === 2 ? 0.47 : 0);
      const batProxyW = layout.batteryStacks === 2 ? 1.85 : 0.95;
      updateProxyAndRing(
        'battery',
        [batCenterX, layout.batteryPos[1] + 0.9, layout.batteryPos[2]],
        [batProxyW, 1.85, 0.85],
        [batCenterX, 0.27, layout.batteryPos[2]],
        layout.batteryStacks === 2 ? 1.15 : 0.8,
      );
      updateProxyAndRing(
        'inverter',
        [layout.inverterPos[0], layout.inverterPos[1] + 1.0, layout.inverterPos[2]],
        [1.3 * layout.invScaleX, 2.0, 0.85],
        [layout.inverterPos[0], 0.27, layout.inverterPos[2]],
        0.85,
      );
      updateProxyAndRing(
        'loads',
        [layout.shieldPos[0], layout.shieldPos[1] + 0.95, layout.shieldPos[2]],
        [1.2, 1.85, 0.85],
        [layout.shieldPos[0], 0.27, layout.shieldPos[2]],
        0.8,
      );
      updateProxyAndRing(
        'grid',
        [layout.gridPos[0], 1.6, layout.gridPos[2]],
        [1.3, 3.2, 1.1],
        layout.gridPos,
        0.95,
      );

      const facProxy = hitProxies.get('facility_loads');
      if (facProxy) {
        if (fMode === 'warehouse') {
          facProxy.position.set(2.4, 1.8, 0.1);
          facProxy.scale.set(6.2 / 5.6, 3.3 / 3.2, 5.2 / 4.6);
          updateProxyAndRing('panels', [-0.2, 3.9, -0.35], [10.6, 1.3, 4.6], [0.0, 0.08, 0.0], 4.2);
        } else {
          facProxy.position.set(2.3, 1.5, 0.0);
          facProxy.scale.set(5.4 / 5.6, 2.8 / 3.2, 4.4 / 4.6);
          updateProxyAndRing('panels', [2.2, 3.65, 0.8], [5.8, 1.8, 3.6], [2.3, 0.08, -0.1], 2.9);
        }
      }

      // Roof solar array instances
      const roofLayout = computeRoofPanelTransforms({
        facilityMode: fMode,
        panelsCount: preset.panelsCount,
        panelWatts: preset.panelWatts,
      });
      homeHandles.homeCarportGroup.visible = fMode === 'home' && roofLayout.showHomeCarport;
      dcCombinerGroup.position.set(...roofLayout.combinerPos);

      for (let i = 0; i < MAX_PV_PANELS_3D; i++) {
        const p = roofLayout.panels[i];
        if (!p) {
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
        if (!rail) {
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

      // Inverter & Battery scaling
      inverterGroup.scale.set(layout.invScaleX, layout.invScaleY, 1.0);
      invThreePhaseTop.visible = preset.phases === 3;

      batModuleMeshes.forEach((m, i) => {
        m.visible = i < preset.batteryModules;
      });
      const stack1Count = Math.min(5, preset.batteryModules);
      const stack2Count = Math.max(0, preset.batteryModules - 5);
      const topBat1Y = 0.2 + stack1Count * 0.26;
      batCap1.position.y = topBat1Y - 0.05;
      batDialFace.position.y = Math.min(topBat1Y - 0.14, 0.78);

      batPlinth2.visible = stack2Count > 0;
      batCap2.visible = stack2Count > 0;
      if (stack2Count > 0) {
        batCap2.position.y = 0.2 + stack2Count * 0.26 - 0.05;
      }

      homeHandles.group.visible = fMode === 'home';
      whHandles.group.visible = fMode === 'warehouse';
      homeHandles.homeWinterRoof.visible = false;
      whHandles.whWinterRoof.visible = false;

      // Re-route dynamic conduit tubes to exact moved ports
      const [bx, by, bz] = layout.batteryPos;
      const [ix, iy, iz] = layout.inverterPos;
      const [sx, sy, sz] = layout.shieldPos;
      const [gx, , gz] = layout.gridPos;
      const [cx, cy, cz] = roofLayout.combinerPos;
      const batRightX = bx + (layout.batteryStacks === 2 ? 1.32 : 0.38);
      const wallTraceZ = fMode === 'warehouse' ? -2.38 : -2.02;

      const nextPts: Record<WireLink['key'], THREE.Vector3[]> = {
        pv: [
          new THREE.Vector3(cx, cy, cz),
          new THREE.Vector3(cx, cy - 0.35, wallTraceZ),
          new THREE.Vector3(ix - 0.32 * layout.invScaleX, 2.55, wallTraceZ),
          new THREE.Vector3(ix - 0.32 * layout.invScaleX, iy + 0.55, iz),
          new THREE.Vector3(ix - 0.32 * layout.invScaleX, iy + 0.2, iz + 0.04),
        ],
        bat: [
          new THREE.Vector3(batRightX, by + 0.55, bz),
          new THREE.Vector3((batRightX + ix) / 2, by + 0.16, iz),
          new THREE.Vector3(ix - 0.11 * layout.invScaleX, iy + 0.2, iz + 0.04),
        ],
        grid: [
          new THREE.Vector3(gx, 1.25, gz),
          new THREE.Vector3(gx + 1.0, 0.22, gz * 0.55),
          new THREE.Vector3(fMode === 'warehouse' ? -5.65 : -5.2, 0.3, wallTraceZ + 0.08),
          new THREE.Vector3(sx - 0.15, sy + 0.12, sz),
          new THREE.Vector3(ix + 0.32 * layout.invScaleX, iy + 0.2, iz + 0.04),
        ],
        load: [
          new THREE.Vector3(ix + 0.11 * layout.invScaleX, iy + 0.2, iz + 0.04),
          new THREE.Vector3(sx, sy + 0.28, sz),
          new THREE.Vector3(fMode === 'warehouse' ? -0.35 : -0.15, 0.72, -1.1),
          new THREE.Vector3(fMode === 'warehouse' ? 2.4 : 2.1, 0.72, 0.3),
        ],
      };

      for (const w of wireLinks) {
        const spec = wireColors[w.key];
        w.curve = new THREE.CatmullRomCurve3(nextPts[w.key]);
        w.mesh.geometry.dispose();
        w.mesh.geometry = new THREE.TubeGeometry(w.curve, 36, spec.rad, 8, false);
      }
    };

    syncFacilityFnRef.current = syncFacilityScene;
    syncFacilityScene();

    // Smooth camera focus presets
    let transitionActive = false;
    const targetGoal = new THREE.Vector3().copy(DEFAULT_CAMERA_TARGET);
    const camGoal = new THREE.Vector3().copy(DEFAULT_CAMERA_POS);

    const onControlStart = () => {
      transitionActive = false;
    };
    controls.addEventListener('start', onControlStart);

    focusNodeFnRef.current = (nodeId: SystemNodeId) => {
      const fMode = facilityModeRef.current;
      const preset = FACILITY_PRESETS[fMode];
      const layout = resolveTechRoomEquipmentLayout({
        facilityMode: fMode,
        batteryModules: preset.batteryModules,
        recommendedBatteryKwh: preset.batteryKwh,
        recommendedInverterKw: preset.inverterKw,
      });

      if (nodeId === 'panels') {
        if (fMode === 'warehouse') {
          targetGoal.set(0.1, 3.8, -0.3);
          camGoal.set(0.3, 9.2, 8.8);
        } else {
          targetGoal.set(2.0, 3.5, 0.7);
          camGoal.set(2.1, 7.6, 8.2);
        }
      } else if (nodeId === 'inverter') {
        targetGoal.set(layout.inverterPos[0], 1.35, layout.inverterPos[2]);
        camGoal.set(layout.inverterPos[0] + 0.15, 2.55, layout.inverterPos[2] + 4.9);
      } else if (nodeId === 'battery') {
        const bx = layout.batteryPos[0] + (layout.batteryStacks === 2 ? 0.45 : 0);
        targetGoal.set(bx, 1.15, layout.batteryPos[2]);
        camGoal.set(bx + 0.25, 2.5, layout.batteryPos[2] + 4.9);
      } else if (nodeId === 'loads') {
        if (fMode === 'warehouse') {
          targetGoal.set(0.8, 1.8, 0.0);
          camGoal.set(3.0, 6.2, 12.2);
        } else {
          targetGoal.set(0.8, 1.5, 0.0);
          camGoal.set(2.2, 5.4, 11.2);
        }
      } else if (nodeId === 'grid') {
        targetGoal.set(layout.gridPos[0], 1.5, layout.gridPos[2]);
        camGoal.set(layout.gridPos[0] + 2.2, 3.2, layout.gridPos[2] + 5.2);
      }
      transitionActive = true;
    };

    resetCameraFnRef.current = () => {
      targetGoal.copy(DEFAULT_CAMERA_TARGET);
      camGoal.copy(DEFAULT_CAMERA_POS);
      transitionActive = true;
    };

    // Raycasting on hover & click
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNdc = new THREE.Vector2();
    let hoveredNode: SystemNodeId | null = null;
    let lastRaycastTime = 0;
    let pointerDownPos = { x: 0, y: 0 };

    let cachedDomRect: DOMRect | null = null;
    const invalidateDomRect = () => {
      cachedDomRect = null;
    };
    window.addEventListener('scroll', invalidateDomRect, { passive: true });
    window.addEventListener('resize', invalidateDomRect, { passive: true });

    const updateNdc = (clientX: number, clientY: number) => {
      if (!cachedDomRect) {
        cachedDomRect = renderer.domElement.getBoundingClientRect();
      }
      const rect = cachedDomRect;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycastTime < 45) return;
      lastRaycastTime = now;
      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitProxyList, false);
      const hitId = hits.length > 0 ? (hits[0].object.userData.nodeId as SystemNodeId) : null;
      if (hitId !== hoveredNode) {
        hoveredNode = hitId;
        renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      if (dx * dx + dy * dy > 36) return;
      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitProxyList, false);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.nodeId as SystemNodeId;
        if (hitId) {
          onSelectNodeRef.current(hitId);
        }
      }
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      cachedDomRect = null;
      const nextW = Math.max(Math.floor(entry.contentRect.width), 280);
      const nextH = Math.max(Math.floor(entry.contentRect.height), 260);
      camera.fov = nextW < 520 ? 50 : nextW < 768 ? 45 : 41;
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH);
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const timer = new THREE.Timer();
    timer.connect(document);
    let lastRenderedSignature = '';
    let lastClockText = '';
    let isViewportVisible = true;
    let isTabVisible = typeof document === 'undefined' ? true : !document.hidden;
    let loopPaused = false;

    function scheduleNextFrame() {
      if (disposed || loopPaused) return;
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    function syncPlaybackState() {
      const shouldPause = !isViewportVisible || !isTabVisible;
      if (shouldPause === loopPaused) return;
      loopPaused = shouldPause;
      if (loopPaused) {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
      } else {
        timer.reset();
        scheduleNextFrame();
      }
    }

    const flowPhases = [0, 0, 0, 0];

    function tick(timestamp?: number) {
      if (disposed || loopPaused) return;

      timer.update(typeof timestamp === 'number' ? timestamp : undefined);
      const delta = Math.min(timer.getDelta(), 0.1);
      const elapsed = timer.getElapsed();

      const currentMode = activeModeRef.current;
      const fMode = facilityModeRef.current;
      const preset = FACILITY_PRESETS[fMode];

      if (autoCycleRef.current && !prefersReducedMotion) {
        cyclePhase = normalizeCyclePhase(cyclePhase + delta / CYCLE_DURATION_SECONDS);
      } else {
        const targetPhase = MODE_TARGET_PHASE[currentMode];
        const forwardDelta = (targetPhase - cyclePhase + 1) % 1;
        const arcDelta = forwardDelta <= 0.65 ? forwardDelta : forwardDelta - 1;
        if (Math.abs(arcDelta) > 0.0005) {
          cyclePhase = normalizeCyclePhase(
            cyclePhase + arcDelta * (1 - Math.exp(-3.2 * delta)),
          );
        } else {
          cyclePhase = targetPhase;
        }
      }

      const atm = sampleSolarCycleState(
        cyclePhase,
        !autoCycleRef.current && currentMode === 'blackout',
      );

      if (autoCycleRef.current && atm.suggestedMode !== currentMode) {
        activeModeRef.current = atm.suggestedMode;
        onSelectModeRef.current(atm.suggestedMode);
      }

      const effectiveMode = autoCycleRef.current ? atm.suggestedMode : currentMode;
      const modeDef = SYSTEM_MODES.find((m) => m.id === effectiveMode) ?? SYSTEM_MODES[0];

      if (clockLabelRef.current && atm.clockLabel !== lastClockText) {
        lastClockText = atm.clockLabel;
        clockLabelRef.current.textContent = atm.clockLabel;
      }

      // Redraw Inverter Medallion LCD, Battery Dial, Protection Shield, Smart Meter on mode/facility change
      const screenSignature = `${effectiveMode}|${fMode}`;
      if (lastRenderedSignature !== screenSignature) {
        lastRenderedSignature = screenSignature;
        const tel = getTelemetryForMode(effectiveMode, fMode);

        drawInverterScreen(invCanvas, {
          pvKw: tel.pvKw,
          loadKw: tel.loadKw,
          batKw: tel.batKw,
          gridKw: tel.gridKw,
          socPct: tel.socPct,
          phases: preset.phases,
          blackout: tel.blackout,
          invKw: preset.inverterKw,
        });
        invTex.needsUpdate = true;

        drawBatteryDial(batCanvas, tel.socPct, tel.batKw, preset.batteryKwh);
        batTex.needsUpdate = true;

        shieldHandles.updateState({
          phases: preset.phases,
          blackout: tel.blackout,
          includePanels: true,
          includeBattery: true,
          includeInverter: true,
          breakerStates: [true, true, true, true, true, !tel.blackout, !tel.blackout, !tel.blackout],
          loadWarning: false,
          selectedShieldElementId: null,
        });

        drawMeterScreen(meterCanvas, tel.gridKw, tel.blackout);
        meterTex.needsUpdate = true;
      }

      // Smooth Day / Dusk / Blue Night / Blackout atmosphere interpolation
      const bgColor = scene.background as THREE.Color;
      const lerpAlpha = 1 - Math.exp(-5.0 * delta);

      _cBg.setHex(atm.skyHorizonHex);
      bgColor.lerp(_cBg, lerpAlpha);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(bgColor);
      }

      _cSkyZenith.setHex(atm.skyZenithHex);
      skyDomeMat.uniforms.uZenithColor.value.lerp(_cSkyZenith, lerpAlpha);
      skyDomeMat.uniforms.uHorizonColor.value.copy(bgColor);
      _vSunDir.set(atm.sunPos[0], atm.sunPos[1], atm.sunPos[2]).normalize();
      skyDomeMat.uniforms.uSunDir.value.copy(_vSunDir);
      _cSunGlow.setHex(atm.sunGlowHex);
      skyDomeMat.uniforms.uSunGlowColor.value.lerp(_cSunGlow, lerpAlpha);
      skyDomeMat.uniforms.uSunGlowStrength.value = THREE.MathUtils.damp(
        skyDomeMat.uniforms.uSunGlowStrength.value,
        atm.sunGlowStrength,
        4.5,
        delta,
      );

      // Ground surround apron shifts naturally between sunlit day & deep blue night
      _cGround.setHex(atm.starOpacity > 0.35 ? 0x162436 : 0x3f5e42);
      groundApronMat.color.lerp(_cGround, lerpAlpha);
      _cGround.setHex(atm.sunElevation < 0 ? 0x94a3b8 : 0xffffff);
      homeHandles.homeLawnMat.color.lerp(_cGround, lerpAlpha);

      keyLight.position.x = THREE.MathUtils.damp(keyLight.position.x, atm.lightPos[0], 4.5, delta);
      keyLight.position.y = THREE.MathUtils.damp(keyLight.position.y, atm.lightPos[1], 4.5, delta);
      keyLight.position.z = THREE.MathUtils.damp(keyLight.position.z, atm.lightPos[2], 4.5, delta);

      _cKey.setHex(atm.keyHex);
      keyLight.color.lerp(_cKey, lerpAlpha);
      keyLight.intensity = THREE.MathUtils.damp(keyLight.intensity, atm.keyIntensity, 4.5, delta);

      _cHemiSky.setHex(atm.hemiSkyHex);
      _cHemiGround.setHex(atm.hemiGroundHex);
      hemiLight.color.lerp(_cHemiSky, lerpAlpha);
      hemiLight.groundColor.lerp(_cHemiGround, lerpAlpha);
      hemiLight.intensity = THREE.MathUtils.damp(hemiLight.intensity, atm.hemiIntensity, 4.5, delta);

      _cRim.setHex(atm.rimHex);
      rimLight.color.lerp(_cRim, lerpAlpha);
      rimLight.intensity = THREE.MathUtils.damp(rimLight.intensity, atm.rimIntensity, 4.5, delta);
      scene.environmentIntensity = THREE.MathUtils.damp(
        scene.environmentIntensity,
        atm.envIntensity,
        4.5,
        delta,
      );

      // Sun & Moon arc over full architectural property
      const targetSunX = atm.sunPos[0] * 1.8;
      const targetSunY = atm.sunPos[1] * 1.65 + 1.4;
      const targetSunZ = -7.5 + atm.sunElevation * 1.2;
      sunGroup.position.x = THREE.MathUtils.damp(sunGroup.position.x, targetSunX, 6.0, delta);
      sunGroup.position.y = THREE.MathUtils.damp(sunGroup.position.y, targetSunY, 6.0, delta);
      sunGroup.position.z = THREE.MathUtils.damp(sunGroup.position.z, targetSunZ, 6.0, delta);
      _cSun.setHex(atm.sunHex);
      sunCoreMat.color.lerp(_cSun, lerpAlpha);
      sunHaloMat.color.lerp(_cSunGlow, lerpAlpha);
      sunCoreMat.opacity = THREE.MathUtils.damp(sunCoreMat.opacity, atm.sunOpacity, 5.5, delta);
      sunHaloMat.opacity = sunCoreMat.opacity * (0.88 + Math.sin(elapsed * 2.2) * 0.1);
      sunGroup.visible = sunCoreMat.opacity > 0.02;

      const targetMoonX = atm.moonPos[0] * 1.8;
      const targetMoonY = atm.moonPos[1] * 1.6 + 1.4;
      moonGroup.position.x = THREE.MathUtils.damp(moonGroup.position.x, targetMoonX, 6.0, delta);
      moonGroup.position.y = THREE.MathUtils.damp(moonGroup.position.y, targetMoonY, 6.0, delta);
      moonGroup.position.z = THREE.MathUtils.damp(moonGroup.position.z, -7.5, 6.0, delta);
      moonCoreMat.opacity = THREE.MathUtils.damp(moonCoreMat.opacity, atm.moonOpacity, 5.5, delta);
      moonHaloMat.opacity = moonCoreMat.opacity * 0.85;
      moonGroup.visible = moonCoreMat.opacity > 0.02;

      const twinkle = 0.85 + Math.sin(elapsed * 2.5) * 0.15;
      starMat.opacity = THREE.MathUtils.damp(starMat.opacity, atm.starOpacity * twinkle, 4.0, delta);
      starField.visible = starMat.opacity > 0.02;

      // Solar sheen, House windows/porch, Warehouse highbay, Utility streetlight
      panelCellMat.emissiveIntensity = THREE.MathUtils.damp(
        panelCellMat.emissiveIntensity,
        atm.panelEmissive,
        4.0,
        delta,
      );
      homeHandles.homeWinMat.emissiveIntensity = THREE.MathUtils.damp(
        homeHandles.homeWinMat.emissiveIntensity,
        atm.windowGlow,
        4.5,
        delta,
      );
      homeHandles.homePorchLightMat.emissiveIntensity = THREE.MathUtils.damp(
        homeHandles.homePorchLightMat.emissiveIntensity,
        atm.porchGlow,
        4.5,
        delta,
      );
      whHandles.whHighBayMat.emissiveIntensity = THREE.MathUtils.damp(
        whHandles.whHighBayMat.emissiveIntensity,
        Math.max(0.45, atm.windowGlow * 0.85),
        4.5,
        delta,
      );
      whHandles.whServerLedMat.emissiveIntensity = 1.05;
      streetLampMat.emissiveIntensity = THREE.MathUtils.damp(
        streetLampMat.emissiveIntensity,
        atm.streetLampGlow,
        5.5,
        delta,
      );

      // Spin active HVAC / Chiller fans
      if (!prefersReducedMotion) {
        if (fMode === 'home') {
          homeHandles.homeAcFan.rotation.x += delta * 10;
        } else {
          whHandles.whChillerFan1.rotation.x += delta * 12;
          whHandles.whChillerFan2.rotation.x += delta * 12;
        }
      }

      // Solar Photon Beams landing cleanly on roof PV arrays
      photonMat.opacity = THREE.MathUtils.damp(photonMat.opacity, atm.photonOpacity, 4.5, delta);
      const showPhotons = photonMat.opacity > 0.03;
      const pvCenterX = fMode === 'warehouse' ? -0.2 : 2.3;
      const pvCenterY = fMode === 'warehouse' ? 4.0 : 3.7;
      const pvCenterZ = fMode === 'warehouse' ? -0.35 : 0.7;
      for (const p of photonStreams) {
        p.mesh.visible = showPhotons;
        if (!showPhotons) continue;
        if (!prefersReducedMotion) {
          p.phase = (p.phase + delta * atm.photonSpeed) % 1;
        }
        p.mesh.position.set(
          THREE.MathUtils.lerp(sunGroup.position.x + p.offsetX * 0.6, pvCenterX + p.offsetX, p.phase),
          THREE.MathUtils.lerp(sunGroup.position.y - 0.3, pvCenterY, p.phase),
          THREE.MathUtils.lerp(sunGroup.position.z + p.offsetZ * 0.5, pvCenterZ + p.offsetZ, p.phase),
        );
        const s = 0.6 + Math.sin(p.phase * Math.PI) * 0.55;
        p.mesh.scale.setScalar(s);
      }

      // Animated LiFePO4 Battery Tier LEDs
      const batFlow = modeDef.flows.invToBat;
      const maxTier = Math.min(5, preset.batteryModules);
      const chargeSweep = (elapsed * 1.4) % maxTier;
      for (let i = 0; i < batSocMats.length; i++) {
        if (i >= preset.batteryModules) continue;
        const tierIdx = i % 5;
        let targetEmissive = 1.0;
        if (batFlow > 0) {
          const dist = Math.abs(chargeSweep - tierIdx);
          targetEmissive = dist < 0.85 ? 2.1 : 0.75;
        } else if (batFlow < 0) {
          const revSweep = maxTier - 1 - chargeSweep;
          const dist = Math.abs(revSweep - tierIdx);
          targetEmissive = dist < 0.85 ? 1.9 : 0.65;
        }
        batSocMats[i].emissiveIntensity = THREE.MathUtils.damp(
          batSocMats[i].emissiveIntensity,
          targetEmissive,
          8,
          delta,
        );
      }

      // Utility Grid beacon (red fault blink during blackout)
      if (modeDef.gridOnline) {
        gridStatusMat.color.setHex(0x818cf8);
        gridStatusMat.emissive.setHex(0x818cf8);
        gridStatusMat.emissiveIntensity = 1.3;
      } else {
        gridStatusMat.color.setHex(0xef4444);
        gridStatusMat.emissive.setHex(0xef4444);
        gridStatusMat.emissiveIntensity = 0.6 + Math.abs(Math.sin(elapsed * 5.0)) * 1.2;
      }

      // Node rings highlight
      const currentSelected = selectedNodeRef.current;
      shieldHandles.stepAnimation(delta, elapsed, currentSelected === 'loads');
      for (const [id, ring] of nodeRings.entries()) {
        const mat = ring.material as THREE.MeshBasicMaterial;
        const isSel = id === currentSelected;
        const isHov = id === hoveredNode;
        const targetOpacity = isSel ? 0.82 : isHov ? 0.52 : 0.14;
        mat.opacity = THREE.MathUtils.damp(mat.opacity, targetOpacity, 8, delta);
      }

      // Conduit wire opacities & traveling energy pulse instances
      // Wire order: 0='pv', 1='bat', 2='grid', 3='load'
      // Flow speeds mapped to conduit direction:
      //   pv: >0 pv->inv
      //   bat: invToBat > 0 means inv->bat (cable starts at batRightX -> inv, so reverse for charging!)
      //   grid: invToGrid < 0 means grid->inv (cable starts at grid -> inv, so +dir for import, -dir for export!)
      //   load: invToLoads > 0 inv->loads
      const linkConfigs: Array<{ speed: number }> = [
        { speed: modeDef.flows.pvToInv },
        { speed: -modeDef.flows.invToBat },
        { speed: -modeDef.flows.invToGrid },
        { speed: modeDef.flows.invToLoads },
      ];

      for (let wIdx = 0; wIdx < wireLinks.length; wIdx++) {
        const link = wireLinks[wIdx];
        const speed = linkConfigs[wIdx].speed;
        if (speed === 0) {
          link.mat.opacity = THREE.MathUtils.damp(link.mat.opacity, 0.2, 6, delta);
          for (let pIdx = 0; pIdx < pulsesPerLink; pIdx++) {
            const instIdx = wIdx * pulsesPerLink + pIdx;
            _dummy.position.set(0, -30, 0);
            _dummy.scale.setScalar(0.001);
            _dummy.updateMatrix();
            pulseInstanced.setMatrixAt(instIdx, _dummy.matrix);
          }
          continue;
        }

        link.mat.opacity = THREE.MathUtils.damp(link.mat.opacity, 0.88, 6, delta);
        const animSpeed = prefersReducedMotion ? 0 : speed * 0.42;
        flowPhases[wIdx] = (flowPhases[wIdx] + delta * animSpeed + 10) % 1;

        for (let pIdx = 0; pIdx < pulsesPerLink; pIdx++) {
          const instIdx = wIdx * pulsesPerLink + pIdx;
          const t = (flowPhases[wIdx] + pIdx / pulsesPerLink) % 1;
          link.curve.getPointAt(t, _v3);
          _dummy.position.copy(_v3);
          const sc = 0.85 + Math.sin(elapsed * 4 + pIdx) * 0.15;
          _dummy.scale.setScalar(sc);
          _dummy.updateMatrix();
          pulseInstanced.setMatrixAt(instIdx, _dummy.matrix);
        }
      }
      pulseInstanced.instanceMatrix.needsUpdate = true;

      // Smooth damped camera focus transition
      if (transitionActive) {
        controls.target.x = THREE.MathUtils.damp(controls.target.x, targetGoal.x, 5.5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, targetGoal.y, 5.5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, targetGoal.z, 5.5, delta);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, camGoal.x, 5.5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, camGoal.y, 5.5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, camGoal.z, 5.5, delta);

        _vTarget.copy(controls.target);
        _vCamTarget.copy(camera.position);
        if (
          _vTarget.distanceTo(targetGoal) < 0.02 &&
          _vCamTarget.distanceTo(camGoal) < 0.04
        ) {
          transitionActive = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      scheduleNextFrame();
    }

    const viewportObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              isViewportVisible = entries.some((entry) => entry.isIntersecting);
              syncPlaybackState();
            },
            { rootMargin: '120px 0px' },
          )
        : null;
    viewportObserver?.observe(container);

    const handleVisibilityChange = () => {
      isTabVisible = !document.hidden;
      syncPlaybackState();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    renderer.render(scene, camera);
    scheduleNextFrame();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      viewportObserver?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      timer.disconnect();
      timer.dispose();
      resizeObserver.disconnect();
      window.removeEventListener('scroll', invalidateDomRect);
      window.removeEventListener('resize', invalidateDomRect);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const activeNode = SYSTEM_NODES.find((n) => n.id === selectedNodeId) ?? SYSTEM_NODES[0];
  const activeModeObj = SYSTEM_MODES.find((m) => m.id === activeMode) ?? SYSTEM_MODES[0];

  if (webglUnavailable || contextLost) {
    return (
      <div className="relative w-full h-[380px] sm:h-[440px] rounded-2xl bg-[#0b1929] border border-slate-800 flex flex-col items-center justify-center p-6 text-center text-white">
        <p className="text-sm font-bold mb-2">
          {tr('Інтерактивна 2D-схема роботи СЕС', 'Интерактивная 2D-схема работы СЭС')}
        </p>
        <p className="text-xs text-slate-300 max-w-md mb-5">
          {tr(
            'Оберіть вузол системи нижче, щоб переглянути схему підключення, призначення та економічний ефект.',
            'Выберите узел системы ниже, чтобы посмотреть схему подключения, назначение и экономический эффект.',
          )}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {SYSTEM_NODES.map((node) => (
            <button
              key={node.id}
              type="button"
              onClick={() => onSelectNode(node.id)}
              className={`px-3 py-2 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                node.id === selectedNodeId
                  ? 'bg-[#1769aa] border-sky-400 text-white'
                  : 'bg-white/10 border-white/15 text-slate-200 hover:bg-white/15'
              }`}
            >
              {node.order}. {tr(node.titleUk, node.titleRu)}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl overflow-hidden border border-sky-200/35 bg-[#07182e] shadow-xl select-none">
      {/* Unobstructed Architectural 3D Viewport */}
      <div className="relative w-full h-[320px] sm:h-[440px] lg:h-[500px] bg-[#0b1929]">
        <div ref={mountRef} className="w-full h-full" />

        {/* Compact Top Corner Status, Facility Switch & Reset */}
        <div className="pointer-events-none absolute top-2.5 inset-x-2.5 sm:top-3.5 sm:inset-x-3.5 z-10 flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-lg bg-[#091523]/88 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white">
            <span className="text-sky-300 font-mono">{activeNode.order}</span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span ref={clockLabelRef} className="font-mono text-amber-300 tabular-nums">
              09:20
            </span>
            <span className="hidden sm:inline text-slate-400" aria-hidden="true">·</span>
            <span className="hidden sm:inline text-sky-100">
              {tr(activeModeObj.labelUk, activeModeObj.labelRu)}
            </span>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            <div className="inline-flex rounded-lg bg-[#091523]/88 border border-white/15 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setFacilityMode('home')}
                aria-pressed={facilityMode === 'home'}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  facilityMode === 'home'
                    ? 'bg-[#0b66b2] text-white'
                    : 'text-slate-200 hover:text-white'
                }`}
              >
                <Home className="w-3 h-3" />
                <span>{tr('Дім', 'Дом')}</span>
              </button>
              <button
                type="button"
                onClick={() => setFacilityMode('warehouse')}
                aria-pressed={facilityMode === 'warehouse'}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  facilityMode === 'warehouse'
                    ? 'bg-[#0b66b2] text-white'
                    : 'text-slate-200 hover:text-white'
                }`}
              >
                <Building2 className="w-3 h-3" />
                <span>{tr('Склад', 'Склад')}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => resetCameraFnRef.current?.()}
              aria-label={tr('Загальний вигляд 3D-сцени', 'Общий вид 3D-сцены')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#091523]/88 hover:bg-[#0b66b2] border border-white/15 px-2.5 py-1 text-[11px] font-bold text-slate-100 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{tr('Загальний вигляд', 'Общий вид')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Integrated Control & Readout Bar Below 3D Scene */}
      <div className="border-t border-sky-200/20 bg-gradient-to-r from-[#071c36] via-[#0b2e55] to-[#072342] px-4 py-3.5 sm:px-5 sm:py-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs sm:text-[13px]">
          <div className="font-extrabold text-white">
            {activeNode.order} · {tr(activeNode.titleUk, activeNode.titleRu)}
            <span className="mx-2 text-sky-400/70" aria-hidden="true">—</span>
            <span className="font-semibold text-amber-300">
              {tr(activeModeObj.labelUk, activeModeObj.labelRu)}
            </span>
          </div>
          <p className="text-xs sm:text-[13px] text-sky-100/90 font-medium leading-[1.55] sm:text-right">
            {tr(activeModeObj.summaryUk, activeModeObj.summaryRu)}
          </p>
        </div>

        <div className="pt-2.5 border-t border-sky-200/15 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={tr('Режим роботи станції', 'Режим работы станции')}>
            {SYSTEM_MODES.map((mode) => {
              const isActive = mode.id === activeMode;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    setAutoCycle(false);
                    onSelectMode(mode.id);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#f59e0b] text-[#061c36] shadow-xs'
                      : 'bg-white/10 text-sky-100 hover:bg-white/18'
                  }`}
                >
                  {tr(mode.labelUk, mode.labelRu)}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={autoCycle}
              onClick={() => setAutoCycle((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                autoCycle
                  ? 'bg-sky-500/25 border border-sky-400/50 text-sky-100 hover:bg-sky-500/35'
                  : 'bg-white/10 border border-transparent text-sky-100/80 hover:bg-white/20'
              }`}
            >
              {autoCycle ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{tr('Цикл доби', 'Цикл суток')}</span>
            </button>

            <button
              type="button"
              onClick={() => resetCameraFnRef.current?.()}
              className="sm:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold text-sky-100 whitespace-nowrap cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{tr('Загальний вигляд', 'Общий вид')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
