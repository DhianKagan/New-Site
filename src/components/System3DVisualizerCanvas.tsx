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
  SystemNode3DId,
  { target: [number, number, number]; camOffset: [number, number, number] }
> = {
  panels: { target: [-3.4, 1.0, -1.5], camOffset: [-4.0, 4.4, 4.2] },
  inverter: { target: [-0.2, 1.05, -1.1], camOffset: [0.3, 3.2, 4.6] },
  battery: { target: [-2.3, 0.8, 1.2], camOffset: [-3.6, 3.2, 5.2] },
  shield: { target: [1.35, 1.0, -0.35], camOffset: [1.9, 2.7, 3.9] },
  grid: { target: [3.2, 1.2, -2.0], camOffset: [4.6, 4.0, 4.4] },
  facility: { target: [3.3, 1.1, 1.4], camOffset: [4.2, 4.6, 7.6] },
};

const DEFAULT_CAM_POS = new THREE.Vector3(0.6, 6.2, 10.6);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0.2, 0.75, 0.0);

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

function createSolarCellTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#071329');
  grad.addColorStop(0.5, '#0c2348');
  grad.addColorStop(1, '#050e1f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const cols = 6;
  const rows = 12;
  const cw = 512 / cols;
  const ch = 512 / rows;

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.22)';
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

  ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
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

  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.fillRect(0, 253, 512, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createStageGridTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f2238';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function drawInverterScreen(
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

  // LEDs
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

  // LCD window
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

  // Center circle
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

  // Tactile buttons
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

function drawBatteryDial(canvas: HTMLCanvasElement, socPct: number, flowKw: number, totalKwh: number) {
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

function drawBreakerShieldCanvas(
  canvas: HTMLCanvasElement,
  params: {
    phases: 1 | 3;
    blackout: boolean;
    includePanels: boolean;
    includeBattery: boolean;
    breakerStates: boolean[]; // up to 8 group breakers
    loadWarning: boolean;
  },
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 512, 640);

  // Inner dark DIN cabinet recess
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(22, 24, 468, 592);

  // Header label bar
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(32, 34, 448, 42);
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`SHIELD ${params.phases}Ф · SPD + MCB + AVR`, 46, 61);

  // Row 1: DC Protection & Input AVR (Panels SPD, Battery Breaker, AC Main, Voltage Relay, Transfer I-0-II)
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

    // Status LED window
    ctx.fillStyle = isOn ? '#22c55e' : '#ef4444';
    ctx.fillRect(x + w / 2 - 12, y + 16, 24, 9);

    // Lever toggle bar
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

  // DIN Rail 1 background
  ctx.fillStyle = '#64748b';
  ctx.fillRect(36, 150, 440, 12);

  drawDinDevice(44, 102, 76, 126, 'PV SPD', '1000V', '#f59e0b', params.includePanels);
  drawDinDevice(128, 102, 76, 126, 'BAT DC', '125A', '#10b981', params.includeBattery);
  drawDinDevice(212, 102, 76, 126, 'AC IN', params.phases === 3 ? '3P C40' : 'C40', '#6366f1', !params.blackout);

  // Digital Voltage Relay screen (Zubr style)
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

  // Transfer switch I - 0 - II
  drawDinDevice(386, 102, 82, 126, 'AVR', params.blackout ? 'II:UPS' : 'I:SYNC', '#0284c7', true);

  // Row 2: 4 Group Breakers (QF1..QF4)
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

  // Row 3: 4 Group Breakers (QF5..QF8) + Copper Ground Bar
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

  // Bottom PE Copper Grounding Busbar + N Busbar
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

function drawMeterScreen(canvas: HTMLCanvasElement, gridKw: number, blackout: boolean) {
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
  }, [selectedNodeId]);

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
    renderer.toneMappingExposure = 1.1;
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
    scene.fog = new THREE.FogExp2(initialSeason.skyHorizonHex, 0.018);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(width < 600 ? 48 : 40, width / height, 0.1, 100);
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 4.2;
    controls.maxDistance = 17.5;
    controls.minPolarAngle = 0.28;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.target.copy(DEFAULT_CAM_TARGET);
    controls.update();

    // 3-point balanced studio & sun lighting
    const hemiLight = new THREE.HemisphereLight(0x9bd1ff, 0x3b4d34, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4d6, 2.2);
    keyLight.position.set(6, 9, 5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 34;
    keyLight.shadow.camera.left = -9;
    keyLight.shadow.camera.right = 9;
    keyLight.shadow.camera.top = 9;
    keyLight.shadow.camera.bottom = -9;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.65);
    rimLight.position.set(-8, 5, -7);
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
            float h = clamp(vDir.y * 1.2, 0.0, 1.0);
            gl_FragColor = vec4(mix(uHorizon, uZenith, pow(h, 0.65)), 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }),
    );
    scene.add(new THREE.Mesh(trackDisp(new THREE.SphereGeometry(42, 24, 16)), skyMat));

    // Sun Orb
    const sunOrbMat = trackDisp(new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    const sunOrb = new THREE.Mesh(trackDisp(new THREE.SphereGeometry(0.45, 16, 16)), sunOrbMat);
    scene.add(sunOrb);

    // Stage & Seasonal Ground Apron
    const floorTex = trackDisp(createStageGridTexture(maxAniso));
    const groundApronMat = trackDisp(
      new THREE.MeshStandardMaterial({
        color: initialSeason.groundTintHex,
        roughness: 0.92,
        metalness: 0.04,
      }),
    );
    const groundApron = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(18, 19, 0.25, 48)), groundApronMat);
    groundApron.position.set(0, -0.35, 0);
    groundApron.receiveShadow = true;
    scene.add(groundApron);

    const plinthMat = trackDisp(
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.72, metalness: 0.16 }),
    );
    const plinth = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(11.6, 0.22, 6.8)), plinthMat);
    plinth.position.set(0.2, -0.11, 0);
    plinth.receiveShadow = true;
    scene.add(plinth);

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
    const sandwichPanelMat = trackDisp(
      new THREE.MeshStandardMaterial({ color: 0xdbe3ec, metalness: 0.35, roughness: 0.48 }),
    );
    const slateRoofMat = trackDisp(
      new THREE.MeshStandardMaterial({ color: 0x3b3532, metalness: 0.2, roughness: 0.72 }),
    );
    const winterSnowMat = trackDisp(
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.04, roughness: 0.9 }),
    );

    // Textures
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

    // Interactive Node Registry & Selection Rings
    const nodeGroups = new Map<SystemNode3DId, THREE.Group>();
    const nodeRings = new Map<SystemNode3DId, THREE.Mesh>();
    const hitProxies: THREE.Mesh[] = [];
    const ringGeo = trackDisp(new THREE.RingGeometry(0.95, 1.07, 48));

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
      ring.position.set(group.position.x, 0.02, group.position.z);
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
      hitProxies.push(proxy);
    }

    // 1. SOLAR PV ARRAY + DC COMBINER/SPD BOX
    const panelsGroup = new THREE.Group();
    panelsGroup.position.set(-3.45, 0, -1.5);
    const panelLegGeo = trackDisp(new THREE.CylinderGeometry(0.04, 0.05, 1.0, 10));
    for (const lx of [-1.0, 1.0]) {
      const legBack = new THREE.Mesh(panelLegGeo, aluminumMat);
      legBack.position.set(lx, 0.65, -0.5);
      legBack.scale.y = 1.3;
      legBack.castShadow = true;
      const legFront = new THREE.Mesh(panelLegGeo, aluminumMat);
      legFront.position.set(lx, 0.34, 0.5);
      legFront.scale.y = 0.68;
      legFront.castShadow = true;
      panelsGroup.add(legBack, legFront);
    }
    const panelTilt = new THREE.Group();
    panelTilt.position.set(0, 0.96, 0);
    panelTilt.rotation.x = 0.44;
    const railGeo = trackDisp(new THREE.BoxGeometry(2.8, 0.05, 0.05));
    const r1 = new THREE.Mesh(railGeo, aluminumMat);
    r1.position.set(0, -0.04, -0.4);
    const r2 = new THREE.Mesh(railGeo, aluminumMat);
    r2.position.set(0, -0.04, 0.4);
    panelTilt.add(r1, r2);

    const pvModuleMeshes: THREE.Group[] = [];
    const modFrameGeo = trackDisp(new THREE.BoxGeometry(0.62, 0.045, 1.38));
    const modCellGeo = trackDisp(new THREE.PlaneGeometry(0.58, 1.32));
    for (let idx = 0; idx < 4; idx++) {
      const mod = new THREE.Group();
      const mx = -1.02 + idx * 0.68;
      mod.position.set(mx, 0, 0);
      const fr = new THREE.Mesh(modFrameGeo, blackAnodizedMat);
      fr.castShadow = true;
      const cells = new THREE.Mesh(modCellGeo, panelCellMat);
      cells.rotation.x = -Math.PI / 2;
      cells.position.y = 0.025;
      mod.add(fr, cells);
      panelTilt.add(mod);
      pvModuleMeshes.push(mod);
    }
    panelsGroup.add(panelTilt);

    // DC String Combiner & Surge Arrester Box (УЗІП PV DC)
    const dcSpdBox = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.42, 0.32, 0.22)), housingWhiteMat);
    dcSpdBox.position.set(0.85, 0.42, 0.32);
    dcSpdBox.castShadow = true;
    const dcSpdBreakerRed = new THREE.Mesh(
      trackDisp(new THREE.BoxGeometry(0.14, 0.09, 0.03)),
      trackDisp(new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35 })),
    );
    dcSpdBreakerRed.position.set(0.85, 0.44, 0.435);
    panelsGroup.add(dcSpdBox, dcSpdBreakerRed);
    registerNode('panels', panelsGroup, '#f59e0b', [3.0, 1.8, 2.0], [0, 0.9, 0], 1.5);

    // 2. HYBRID INVERTER
    const inverterGroup = new THREE.Group();
    inverterGroup.position.set(-0.2, 0, -1.1);
    const invBase = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.32, 0.08, 0.64)), darkMetalMat);
    invBase.position.y = 0.04;
    const invStand = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.88, 1.58, 0.09)), darkMetalMat);
    invStand.position.set(0, 0.82, -0.2);
    const invChassis = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.06, 1.18, 0.34)), housingWhiteMat);
    invChassis.position.set(0, 1.08, 0.02);
    invChassis.castShadow = true;
    const invLowerBay = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.98, 0.28, 0.3)), darkMetalMat);
    invLowerBay.position.set(0, 0.38, 0.01);
    const invMedallion = new THREE.Mesh(
      trackDisp(new THREE.CircleGeometry(0.39, 36)),
      trackDisp(
        new THREE.MeshBasicMaterial({
          map: invTex,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      ),
    );
    invMedallion.position.set(0, 1.14, 0.2);
    const invFinGeo = trackDisp(new THREE.BoxGeometry(0.045, 1.06, 0.28));
    for (let i = 0; i < 3; i++) {
      const fL = new THREE.Mesh(invFinGeo, aluminumMat);
      fL.position.set(-0.555, 1.08, -0.02 + (i - 1) * 0.04);
      const fR = new THREE.Mesh(invFinGeo, aluminumMat);
      fR.position.set(0.555, 1.08, -0.02 + (i - 1) * 0.04);
      inverterGroup.add(fL, fR);
    }
    const glandGeo = trackDisp(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 10));
    const portCols = [
      [-0.36, 0xf59e0b],
      [-0.12, 0x10b981],
      [0.12, 0x0284c7],
      [0.36, 0x6366f1],
    ] as const;
    for (const [gx, col] of portCols) {
      const gMat = trackDisp(
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.4, roughness: 0.3 }),
      );
      const g = new THREE.Mesh(glandGeo, gMat);
      g.position.set(gx, 0.21, 0.04);
      inverterGroup.add(g);
    }
    inverterGroup.add(invBase, invStand, invChassis, invLowerBay, invMedallion);
    registerNode('inverter', inverterGroup, '#38bdf8', [1.45, 2.0, 0.9], [0, 1.0, 0], 1.1);

    // 3. MODULAR LiFePO4 BATTERY TOWER (scales 1..6 modules cleanly)
    const batteryGroup = new THREE.Group();
    batteryGroup.position.set(-2.3, 0, 1.25);
    const batPlinth = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.16, 0.08, 0.68)), darkMetalMat);
    batPlinth.position.y = 0.04;
    batteryGroup.add(batPlinth);

    const batModuleMeshes: THREE.Group[] = [];
    const batModGeo = trackDisp(new THREE.BoxGeometry(1.04, 0.25, 0.56));
    const batTrimGeo = trackDisp(new THREE.BoxGeometry(1.06, 0.025, 0.58));
    for (let m = 0; m < 6; m++) {
      const tier = new THREE.Group();
      tier.position.set(0, 0.21 + m * 0.27, 0);
      const body = new THREE.Mesh(batModGeo, housingWhiteMat);
      body.castShadow = true;
      const seam = new THREE.Mesh(batTrimGeo, darkMetalMat);
      seam.position.y = -0.12;
      const led = new THREE.Mesh(
        trackDisp(new THREE.BoxGeometry(0.18, 0.032, 0.02)),
        trackDisp(new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 1.1 })),
      );
      led.position.set(0.36, 0, 0.285);
      tier.add(body, seam, led);
      batteryGroup.add(tier);
      batModuleMeshes.push(tier);
    }

    const batCapGroup = new THREE.Group();
    const batCap = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.08, 0.07, 0.6)), aluminumMat);
    const batDialFace = new THREE.Mesh(
      trackDisp(new THREE.CircleGeometry(0.16, 28)),
      trackDisp(new THREE.MeshBasicMaterial({ map: batTex })),
    );
    batDialFace.position.set(0, 0.82, 0.295);
    batCapGroup.add(batCap);
    batteryGroup.add(batCapGroup, batDialFace);
    registerNode('battery', batteryGroup, '#10b981', [1.4, 1.9, 0.9], [0, 0.9, 0], 1.1);

    // 4. ELECTRICAL PROTECTION & DISTRIBUTION SHIELD (Автомати, реле напруги, УЗІП, АВР, шина заземлення)
    const shieldGroup = new THREE.Group();
    shieldGroup.position.set(1.35, 0, -0.35);
    const shieldPedestal = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.12, 0.1, 0.5)), darkMetalMat);
    shieldPedestal.position.y = 0.05;
    const shieldPost = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.92, 1.56, 0.1)), darkMetalMat);
    shieldPost.position.set(0, 0.82, -0.16);
    const shieldCab = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.02, 1.28, 0.34)), housingWhiteMat);
    shieldCab.position.set(0, 1.0, 0.04);
    shieldCab.castShadow = true;

    const shieldFrontFace = new THREE.Mesh(
      trackDisp(new THREE.PlaneGeometry(0.92, 1.16)),
      trackDisp(new THREE.MeshBasicMaterial({ map: shieldTex })),
    );
    shieldFrontFace.position.set(0, 1.0, 0.214);

    // Smoked glass polycarbonate protective door frame
    const shieldDoorMat = trackDisp(
      new THREE.MeshPhysicalMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: isSoftwareGl ? 0.22 : 0.18,
        roughness: 0.08,
        depthWrite: false,
      }),
    );
    const shieldDoor = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.96, 1.2, 0.03)), shieldDoorMat);
    shieldDoor.position.set(0, 1.0, 0.235);
    shieldDoor.renderOrder = 2;

    // Grounding stake next to shield
    const groundStake = new THREE.Mesh(
      trackDisp(new THREE.CylinderGeometry(0.03, 0.03, 0.35, 10)),
      trackDisp(new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.4, metalness: 0.6 })),
    );
    groundStake.position.set(0.58, 0.12, -0.08);
    shieldGroup.add(shieldPedestal, shieldPost, shieldCab, shieldFrontFace, shieldDoor, groundStake);
    registerNode('shield', shieldGroup, '#fbbf24', [1.3, 1.85, 0.85], [0, 0.95, 0], 1.0);

    // 5. UTILITY GRID POLE & BIDIRECTIONAL SMART METER
    const gridGroup = new THREE.Group();
    gridGroup.position.set(3.2, 0, -2.0);
    const poleMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.72, metalness: 0.25 }));
    const pole = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.1, 0.13, 2.8, 12)), poleMat);
    pole.position.y = 1.4;
    pole.castShadow = true;
    const crossArm = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(1.15, 0.08, 0.08)), darkMetalMat);
    crossArm.position.set(0, 2.58, 0);
    const meterBox = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.48, 0.56, 0.24)), housingWhiteMat);
    meterBox.position.set(0, 1.15, 0.15);
    meterBox.castShadow = true;
    const meterScreen = new THREE.Mesh(
      trackDisp(new THREE.PlaneGeometry(0.36, 0.23)),
      trackDisp(new THREE.MeshBasicMaterial({ map: meterTex })),
    );
    meterScreen.position.set(0, 1.24, 0.275);
    gridGroup.add(pole, crossArm, meterBox, meterScreen);
    registerNode('grid', gridGroup, '#6366f1', [1.2, 2.8, 1.0], [0, 1.4, 0], 1.0);

    // 6. FACILITY (HOME vs WAREHOUSE, with live seasonal & appliance props)
    const facilityGroup = new THREE.Group();
    facilityGroup.position.set(3.35, 0, 1.4);

    // --- 6A. HOME MODEL ---
    const homeSubgroup = new THREE.Group();
    const housePad = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(2.3, 0.08, 1.9)), darkMetalMat);
    housePad.position.y = 0.04;
    const houseBody = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(2.02, 1.18, 1.56)), housingWhiteMat);
    houseBody.position.y = 0.67;
    houseBody.castShadow = true;
    houseBody.receiveShadow = true;
    const houseRoof = new THREE.Mesh(trackDisp(new THREE.ConeGeometry(1.58, 0.62, 4)), slateRoofMat);
    houseRoof.rotation.y = Math.PI / 4;
    houseRoof.scale.set(1.04, 1.0, 0.82);
    houseRoof.position.y = 1.56;
    houseRoof.castShadow = true;
    const houseWinterRoof = new THREE.Mesh(trackDisp(new THREE.ConeGeometry(1.54, 0.58, 4)), winterSnowMat);
    houseWinterRoof.rotation.y = Math.PI / 4;
    houseWinterRoof.scale.set(1.03, 1.0, 0.81);
    houseWinterRoof.position.y = 1.6;
    houseWinterRoof.visible = false;

    const homeWinMat = trackDisp(
      new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.9,
        roughness: 0.2,
      }),
    );
    const homeWin1 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.56, 0.44, 0.04)), homeWinMat);
    homeWin1.position.set(-0.46, 0.72, 0.79);
    const homeWin2 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.56, 0.44, 0.04)), homeWinMat);
    homeWin2.position.set(0.46, 0.72, 0.79);

    // Home Consumer Props: AC outdoor unit (spinning fan) + Well Pump cylinder
    const homeAcBox = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.48, 0.36, 0.22)), housingWhiteMat);
    homeAcBox.position.set(-1.12, 0.62, 0.2);
    const homeAcFan = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 8)), darkMetalMat);
    homeAcFan.rotation.z = Math.PI / 2;
    homeAcFan.position.set(-1.24, 0.62, 0.2);

    const homeWellPump = new THREE.Mesh(
      trackDisp(new THREE.CylinderGeometry(0.14, 0.14, 0.32, 14)),
      trackDisp(new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.3, metalness: 0.55 })),
    );
    homeWellPump.position.set(-0.98, 0.22, -0.68);
    homeSubgroup.add(
      housePad,
      houseBody,
      houseRoof,
      houseWinterRoof,
      homeWin1,
      homeWin2,
      homeAcBox,
      homeAcFan,
      homeWellPump,
    );

    // --- 6B. WAREHOUSE MODEL (Business object) ---
    const warehouseSubgroup = new THREE.Group();
    const whApron = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(3.2, 0.08, 2.5)), darkMetalMat);
    whApron.position.y = 0.04;
    const whHall = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(2.75, 1.48, 2.05)), sandwichPanelMat);
    whHall.position.y = 0.82;
    whHall.castShadow = true;
    whHall.receiveShadow = true;
    const whRoof = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(2.9, 0.12, 2.2)), blackAnodizedMat);
    whRoof.position.y = 1.62;
    whRoof.castShadow = true;
    const whWinterRoof = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(2.86, 0.06, 2.16)), winterSnowMat);
    whWinterRoof.position.y = 1.71;
    whWinterRoof.visible = false;

    // 2 Sectional Dock Doors + Dock Bumpers
    const whDoorMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.45, roughness: 0.45 }));
    const whDoor1 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.78, 0.92, 0.06)), whDoorMat);
    whDoor1.position.set(-0.56, 0.54, 1.03);
    const whDoor2 = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.78, 0.92, 0.06)), whDoorMat);
    whDoor2.position.set(0.56, 0.54, 1.03);

    // Skylight / High-Bay LED glowing strip
    const whHighBayMat = trackDisp(
      new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.0,
        roughness: 0.2,
      }),
    );
    const whSkylight = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(2.3, 0.14, 0.05)), whHighBayMat);
    whSkylight.position.set(0, 1.32, 1.03);

    // Warehouse Consumer Props: Industrial Cold-Room Chiller Unit + Forklift at Charger
    const whChiller = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.7, 0.55, 0.45)), aluminumMat);
    whChiller.position.set(-1.55, 0.35, -0.35);
    whChiller.castShadow = true;
    const whChillerFan = new THREE.Mesh(trackDisp(new THREE.CylinderGeometry(0.18, 0.18, 0.05, 8)), darkMetalMat);
    whChillerFan.rotation.z = Math.PI / 2;
    whChillerFan.position.set(-1.91, 0.38, -0.35);

    const whForkliftBody = new THREE.Mesh(
      trackDisp(new THREE.BoxGeometry(0.46, 0.36, 0.62)),
      trackDisp(new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.25 })),
    );
    whForkliftBody.position.set(-1.35, 0.26, 0.72);
    const whForkliftMast = new THREE.Mesh(trackDisp(new THREE.BoxGeometry(0.32, 0.62, 0.08)), darkMetalMat);
    whForkliftMast.position.set(-1.35, 0.42, 1.06);

    warehouseSubgroup.add(
      whApron,
      whHall,
      whRoof,
      whWinterRoof,
      whDoor1,
      whDoor2,
      whSkylight,
      whChiller,
      whChillerFan,
      whForkliftBody,
      whForkliftMast,
    );

    facilityGroup.add(homeSubgroup, warehouseSubgroup);
    registerNode('facility', facilityGroup, '#38bdf8', [3.0, 2.1, 2.4], [0, 1.0, 0], 1.6);

    // 7. ELECTRICAL CONDUIT WIRING (TubeGeometry connecting every equipment node cleanly via the Shield!)
    interface WireLink {
      key: 'pv' | 'bat' | 'grid' | 'load';
      curve: THREE.CatmullRomCurve3;
      mesh: THREE.Mesh;
      mat: THREE.MeshStandardMaterial;
    }

    const createCable = (
      key: WireLink['key'],
      points: THREE.Vector3[],
      colorHex: number,
      radius = 0.032,
    ): WireLink => {
      const curve = new THREE.CatmullRomCurve3(points);
      const geo = trackDisp(new THREE.TubeGeometry(curve, 36, radius, 8, false));
      const mat = trackDisp(
        new THREE.MeshStandardMaterial({
          color: colorHex,
          roughness: 0.42,
          metalness: 0.15,
        }),
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !isSoftwareGl;
      scene.add(mesh);
      return { key, curve, mesh, mat };
    };

    const wireLinks: WireLink[] = [
      // Panels -> Shield DC PV SPD -> Inverter PV
      createCable(
        'pv',
        [
          new THREE.Vector3(-2.6, 0.42, -1.18),
          new THREE.Vector3(-1.3, 0.16, -0.82),
          new THREE.Vector3(0.95, 0.24, -0.32),
          new THREE.Vector3(0.35, 0.24, -0.78),
          new THREE.Vector3(-0.56, 0.22, -1.06),
        ],
        0xf59e0b,
        0.03,
      ),
      // Battery -> Shield DC Breaker -> Inverter BAT
      createCable(
        'bat',
        [
          new THREE.Vector3(-1.85, 0.48, 1.15),
          new THREE.Vector3(-0.65, 0.16, 0.48),
          new THREE.Vector3(0.95, 0.3, -0.26),
          new THREE.Vector3(0.15, 0.22, -0.62),
          new THREE.Vector3(-0.32, 0.22, -1.06),
        ],
        0x10b981,
        0.036,
      ),
      // Grid Meter -> Shield AC In / AVR -> Inverter GRID
      createCable(
        'grid',
        [
          new THREE.Vector3(3.1, 1.0, -1.86),
          new THREE.Vector3(2.45, 0.2, -1.3),
          new THREE.Vector3(1.55, 0.26, -0.45),
          new THREE.Vector3(0.68, 0.24, -0.92),
          new THREE.Vector3(0.16, 0.22, -1.06),
        ],
        0x6366f1,
        0.032,
      ),
      // Inverter LOAD -> Shield Group Breakers -> Facility
      createCable(
        'load',
        [
          new THREE.Vector3(-0.08, 0.22, -1.06),
          new THREE.Vector3(0.88, 0.28, -0.42),
          new THREE.Vector3(1.55, 0.34, -0.24),
          new THREE.Vector3(2.1, 0.22, 0.55),
          new THREE.Vector3(2.55, 0.42, 1.25),
        ],
        0x0284c7,
        0.036,
      ),
    ];

    // Earth grounding cable (Shield PE -> ground stake)
    createCable(
      'load',
      [
        new THREE.Vector3(1.55, 0.22, -0.3),
        new THREE.Vector3(1.85, 0.12, -0.42),
        new THREE.Vector3(1.93, 0.22, -0.43),
      ],
      0xeab308,
      0.02,
    );

    // Energy Pulse Particles along each wire using InstancedMesh (4 pulses per link = 16 total)
    const pulsesPerLink = 4;
    const pulseCount = wireLinks.length * pulsesPerLink;
    const pulseMat = trackDisp(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const pulseInstanced = new THREE.InstancedMesh(
      trackDisp(new THREE.SphereGeometry(0.065, 10, 10)),
      pulseMat,
      pulseCount,
    );
    pulseInstanced.frustumCulled = false;
    scene.add(pulseInstanced);

    const pulseColors = [0xfef08a, 0x34d399, 0xa5b4fc, 0x38bdf8];
    for (let i = 0; i < wireLinks.length; i++) {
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
      const preset = NODE_CAMERA_TARGETS[nodeId];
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

      // Component visibility & dynamic sizing
      panelsGroup.visible = cfg.includePanels;
      const shownPanels = Math.min(4, Math.max(1, Math.ceil(cfg.panelsCount / 3)));
      pvModuleMeshes.forEach((m, i) => {
        m.visible = i < shownPanels;
      });

      inverterGroup.visible = cfg.includeInverter || cfg.includePanels || cfg.includeBattery;

      batteryGroup.visible = cfg.includeBattery;
      const shownBatTiers = Math.min(6, Math.max(1, cfg.batteryModules || Math.ceil(cfg.recommendedBatteryKwh / 5)));
      batModuleMeshes.forEach((m, i) => {
        m.visible = i < shownBatTiers;
      });
      const topBatY = 0.21 + shownBatTiers * 0.27;
      batCapGroup.position.y = topBatY - 0.08;
      batDialFace.position.y = Math.min(topBatY - 0.14, 0.82);

      // Facility switch
      homeSubgroup.visible = fMode === 'home';
      warehouseSubgroup.visible = fMode === 'warehouse';
      houseWinterRoof.visible = fMode === 'home' && seas === 'winter';
      whWinterRoof.visible = fMode === 'warehouse' && seas === 'winter';

      // Glow windows & highbay based on lighting/office loads and hour
      const pt = sim.selectedHourPoint;
      const isNight = hr < 6 || hr > 20;
      const homeLightActive = lStates.home_lighting?.enabled ?? true;
      homeWinMat.emissiveIntensity = homeLightActive && (isNight || hr >= 17 || hr <= 8) ? 1.15 : 0.22;
      const whLightActive = lStates.wh_led_highbay?.enabled ?? true;
      whHighBayMat.emissiveIntensity = whLightActive ? 1.15 : 0.08;

      // Season & Sun position
      const prof = SEASON_PROFILES_3D[seas];
      const dayProgress =
        hr >= prof.sunriseHour && hr <= prof.sunsetHour
          ? (hr - prof.sunriseHour) / Math.max(1, prof.sunsetHour - prof.sunriseHour)
          : -1;

      if (dayProgress >= 0) {
        const arcAngle = dayProgress * Math.PI;
        const elevRad = THREE.MathUtils.degToRad(prof.peakSunElevationDeg * Math.sin(arcAngle));
        const sunDist = 14;
        const sx = -Math.cos(arcAngle) * sunDist;
        const sy = Math.max(1.5, Math.sin(elevRad) * sunDist);
        const sz = 4.5 - (prof.peakSunElevationDeg / 66) * 2.5;
        sunOrb.position.set(sx, sy, sz);
        sunOrb.visible = true;
        keyLight.position.set(sx * 0.7, Math.max(3.5, sy), sz * 0.7);
        _cKey.set(prof.ambientSunHex);
        keyLight.color.copy(_cKey);
        keyLight.intensity = 1.4 + Math.sin(arcAngle) * 1.1;
        _cSkyZenith.set(prof.skyZenithHex);
        _cSkyHorizon.set(prof.skyHorizonHex);
        _cHemiSky.set('#bae6fd');
        hemiLight.intensity = 0.72;
      } else {
        sunOrb.visible = false;
        keyLight.position.set(-4, 7, 5);
        keyLight.color.set(0x93c5fd);
        keyLight.intensity = 0.55;
        _cSkyZenith.set('#071324');
        _cSkyHorizon.set('#132845');
        _cHemiSky.set('#3b82f6');
        hemiLight.intensity = 0.36;
      }

      skyMat.uniforms.uZenith.value.copy(_cSkyZenith);
      skyMat.uniforms.uHorizon.value.copy(_cSkyHorizon);
      (scene.background as THREE.Color).copy(_cSkyHorizon);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(_cSkyHorizon);
      }
      _cGround.set(prof.groundTintHex);
      groundApronMat.color.copy(_cGround);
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
        invKw: cfg.recommendedInverterKw || 6,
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

      // Cable visibility synced to active blocks
      wireLinks[0].mesh.visible = cfg.includePanels;
      wireLinks[1].mesh.visible = cfg.includeBattery;
      wireLinks[2].mesh.visible = !blk;
      wireLinks[3].mesh.visible = true;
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
      if (dist > 6) return; // drag orbit, not click
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitProxies, false);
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

    // Software WebGL frame pacer (never setTimeout right after render)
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

      const { selectedNodeId: selId, simulation: sim, autoPlay: playing, selectedHour: hr, facilityMode: fMode, loadStates: lSt } = stateRef.current;

      // Optional auto-cycle hour advancement
      if (playing) {
        hourAccumulator += delta;
        if (hourAccumulator >= 1.25) {
          hourAccumulator = 0;
          onChangeHourRef.current((hr + 1) % 24);
        }
      }

      // Smooth damped camera preset motion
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

      // Highlight selected node ring smoothly
      for (const [nId, ring] of nodeRings.entries()) {
        const mat = ring.material as THREE.MeshBasicMaterial;
        const targetOpacity = selId === nId ? 0.65 : 0.14;
        mat.opacity = THREE.MathUtils.damp(mat.opacity, targetOpacity, 6, delta);
      }

      // Spin outdoor AC / Chiller fan when active
      if (fMode === 'home' && (lSt.home_climate?.enabled ?? true)) {
        homeAcFan.rotation.x += delta * 12;
      }
      if (fMode === 'warehouse' && (lSt.wh_cold_room?.enabled ?? true)) {
        whChillerFan.rotation.x += delta * 14;
      }

      // Update current flow particles along active wires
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

      for (let wIdx = 0; wIdx < wireLinks.length; wIdx++) {
        const f = flows[wIdx];
        for (let pIdx = 0; pIdx < pulsesPerLink; pIdx++) {
          const instanceIdx = wIdx * pulsesPerLink + pIdx;
          if (!f.active) {
            _dummy.position.set(0, -10, 0);
            _dummy.scale.setScalar(0.001);
          } else {
            let t = (elapsed * f.speed + pIdx / pulsesPerLink) % 1;
            if (f.dir < 0) t = 1 - t;
            wireLinks[wIdx].curve.getPointAt(t, _v3);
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
    ...(config.includePanels ? [{ id: 'panels' as const, labelUk: 'Панелі', labelRu: 'Панели' }] : []),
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
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 text-white text-sm font-bold">
          {tr('Відновлення WebGL-контексту…', 'Восстановление WebGL-контекста…')}
        </div>
      )}

      {/* Minimal Top-Left Live Telemetry Strip (solid rgba, zero backdrop-filter over WebGL) */}
      <div className="absolute top-3 left-3 z-10 pointer-events-none flex flex-wrap items-center gap-2 max-w-[92%]">
        <div className="rounded-lg bg-[#081526]/90 border border-sky-400/30 px-3 py-1.5 text-[11px] font-mono text-sky-100 tabular-nums shadow-md">
          <span className="text-amber-300 font-bold">PV {pt.pvKw.toFixed(1)} кВт</span>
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

      {/* Collapsible Unified Bottom Control Dock (solid dark slate, zero viewport occlusion) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 w-[min(94%,740px)] flex flex-col items-center">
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
            {/* Row 1: Camera Focus Presets + Blackout Toggle */}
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

            {/* Row 2: Hour Slider (00:00 -> 23:00) + Auto-Cycle Play */}
            <div className="flex items-center gap-3 pt-1 border-t border-white/10">
              <button
                type="button"
                onClick={() => setAutoPlay((v) => !v)}
                aria-label={autoPlay ? tr('Пауза циклу доби', 'Пауза цикла суток') : tr('Запустити цикл доби', 'Запустить цикл суток')}
                className="w-8 h-8 rounded-md bg-white/10 hover:bg-white/20 flex items-center justify-center text-sky-100 shrink-0 cursor-pointer"
              >
                {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>

              <div className="flex-1 flex items-center gap-2.5">
                <label htmlFor="visualizer-3d-hour-slider" className="text-[11px] font-bold text-sky-200 whitespace-nowrap">
                  {tr('Час доби', 'Время суток')}:
                </label>
                <input
                  id="visualizer-3d-hour-slider"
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
                <span className="font-mono text-xs font-extrabold text-amber-300 tabular-nums w-12 text-right">
                  {String(selectedHour).padStart(2, '0')}:00
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
