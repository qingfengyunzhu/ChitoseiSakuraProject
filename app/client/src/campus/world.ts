import * as THREE from "three";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";

import type { PhotoWallEntry } from "../bbs/api";
import type {
  ActionName,
  BlackboardData,
  CampusMeta,
  CampusNpcSnapshot,
  ExpressionName,
  InstrumentKind,
  PairEmoteType,
  PlayerInstrumentState,
  PlayerSnapshot,
  RoomMeta,
  TimePreset,
  WcMirrorMeta,
  WeatherType,
} from "../types";
import { CharacterAvatar } from "./avatar";
import { CampusAmbientAudio, type FootstepSurface } from "./campusAudio";
import { CampusNavigation } from "./collision";
import { CampusDecorManager, type RoomGridSpec } from "./decorManager";
import { CampusInteractables, type CampusInteractSpot } from "./interactables";
import { CampusLightmapSystem } from "./lightmapSystem";
import {
  TohokuAtmosphereController,
  computeTohokuSunState,
  fetchTohokuLiveWeather,
  type TohokuSunState,
} from "./skyAndLighting";

export type PhotoModeType = "off" | "rear" | "selfie" | "tripod";
export type GraphicsQuality = "low" | "balanced" | "high";
export type TargetFps = 30 | 60 | 120 | 0;

export interface PerfDiagnostics {
  gpuRenderer: string;
  isIntegratedGpu: boolean;
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  quality: GraphicsQuality;
  targetFps: TargetFps;
  baseFov: number;
  headBobEnabled: boolean;
  sfxMuted: boolean;
  sfxVolume: number;
}

const GFX_QUALITY_STORAGE_KEY = "chitosei_gfx_quality_v1";
const TARGET_FPS_STORAGE_KEY = "chitosei_target_fps_v1";
const BASE_FOV_STORAGE_KEY = "chitosei_base_fov_v1";
const HEAD_BOB_STORAGE_KEY = "chitosei_head_bob_v1";

interface QualityProfile {
  dprCap: number;
  shadows: boolean;
  shadowMapSize: number;
  anisotropy: number;
}

const QUALITY_PROFILES: Record<GraphicsQuality, QualityProfile> = {
  low: { dprCap: 1.0, shadows: false, shadowMapSize: 1024, anisotropy: 2 },
  balanced: { dprCap: 1.5, shadows: true, shadowMapSize: 2048, anisotropy: 4 },
  high: { dprCap: 2.0, shadows: true, shadowMapSize: 2048, anisotropy: 8 },
};

const NO_CAST_SHADOW_PATTERNS = [
  "Lamp",
  "Site_Ground_Roads",
  "Site_Onagawa_Coastal_Terrain",
  "Site_Playground_SportsField",
  "Site_Surrounding_Town_Harbor",
  "Asset_CampusShrub_",
  "Asset_Bookshelf",
  "Asset_UtilityRack",
  "Asset_LabBench",
  "Asset_WCStall",
  "Asset_WCSink",
  "Asset_MetalLocker",
  "Asset_SingleSofa",
  "Asset_OfficeDesk",
  "Site_Coastal_Forest",
  "Site_Coastal_Shoreline",
];

function shouldMeshCastShadow(name: string): boolean {
  for (let i = 0; i < NO_CAST_SHADOW_PATTERNS.length; i++) {
    if (name.includes(NO_CAST_SHADOW_PATTERNS[i])) return false;
  }
  return true;
}

function loadSavedQuality(): GraphicsQuality {
  try {
    const raw = localStorage.getItem(GFX_QUALITY_STORAGE_KEY);
    if (raw === "low" || raw === "balanced" || raw === "high") return raw;
  } catch {
    // ignore storage errors
  }
  return "balanced";
}

function loadSavedTargetFps(): TargetFps {
  try {
    const raw = Number(localStorage.getItem(TARGET_FPS_STORAGE_KEY));
    if (raw === 30 || raw === 60 || raw === 120 || raw === 0) return raw;
  } catch {
    // ignore
  }
  return 60;
}

function loadSavedBaseFov(): number {
  try {
    const raw = Number(localStorage.getItem(BASE_FOV_STORAGE_KEY));
    if (raw === 55 || raw === 64 || raw === 75) return raw;
  } catch {
    // ignore
  }
  return 64;
}

function loadSavedHeadBob(): boolean {
  try {
    const raw = localStorage.getItem(HEAD_BOB_STORAGE_KEY);
    if (raw === "0" || raw === "false") return false;
  } catch {
    // ignore
  }
  return true;
}

export interface NearbyPeerInfo {
  qq: string;
  nickname: string;
  charName: string;
  isNpc?: boolean;
}

export interface WorldCallbacks {
  onZoneChange: (zone: string) => void;
  onLockedNotice: (reason: string) => void;
  onLocalStateEmit: (
    pos: [number, number, number],
    rotY: number,
    action: ActionName,
    expr: ExpressionName,
  ) => void;
  onNearbyInteractChange?: (spot: CampusInteractSpot | null) => void;
  onNearbySeatChange?: (spot: CampusInteractSpot | null) => void;
  onNearbyPeerChange?: (peer: NearbyPeerInfo | null) => void;
  onDecoratableRoomChange?: (room: RoomMeta | null) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onLoadProgress: (text: string) => void;
  onReady: (meta: CampusMeta) => void;
}

/**
 * Pure First-Person 3D Campus World (with Anime Photo Mode for selfies & tripod group shots).
 * - Crisp textured Taisho campus shading (low-haze lighting, vivid brick/wood/plaster contrast)
 * - Strict 1F wall-segment & closed-door collision (must open doors to enter rooms)
 * - Smooth animated doors, front-wall chalkboards, rear-wall photo walls, rain & night lamps
 */
export class CampusWorld {
  private readonly canvas: HTMLCanvasElement;
  private readonly nameplateLayer: HTMLElement;
  private readonly callbacks: WorldCallbacks;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly gltfLoader: GLTFLoader;
  private dracoLoader: DRACOLoader | null = null;
  private campusRoot: THREE.Object3D | null = null;

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private ambientLight!: THREE.AmbientLight;
  private atmosphere!: TohokuAtmosphereController;
  private readonly lightmaps = new CampusLightmapSystem();
  private readonly ambientAudio = new CampusAmbientAudio();
  private readonly treeLodPairs: Array<{
    lod0: THREE.InstancedMesh;
    lod1: THREE.InstancedMesh;
    center: THREE.Vector3;
    switchDistSq: number;
  }> = [];
  private lastLodUpdateSec = -999;
  private lastAmbientUpdateSec = -999;

  private rainLines: THREE.LineSegments | null = null;
  private snowPoints: THREE.Points | null = null;
  private currentWeather: WeatherType = "clear";
  private cloudCover = 0.28;
  private readonly rainCount = 900;
  private readonly snowCount = 750;
  private weatherRefreshTimer: number | null = null;

  private nav: CampusNavigation | null = null;
  private interactables: CampusInteractables | null = null;
  private decorManager: CampusDecorManager | null = null;
  private avatars = new Map<string, CharacterAvatar>();
  private localQq = "";
  private wcMirrorsMeta: WcMirrorMeta[] = [];
  private wcMirrorReflector: Reflector | null = null;
  private activeWcMirrorKey = "";
  private lastDecorRoomKey = "";

  // 90-degree Top-Down Cutaway Room Decoration Camera state
  private decorMode = false;
  private decorTarget = new THREE.Vector3();
  private decorYaw = 0;
  private decorDist = 13.5;

  // Phase 4: Musical Instrument Stage Camera & Held Guitar state
  private instrumentMode = false;
  private instrumentCamPos = new THREE.Vector3();
  private instrumentCamTarget = new THREE.Vector3();
  private instrumentAutoSeated = false;
  private activeGuitarStand: { roomKey: string; itemId: string } | null = null;
  private remoteInstruments = new Map<string, PlayerInstrumentState>();
  private npcSnapshots = new Map<string, CampusNpcSnapshot>();
  private npcDialogueCursor = new Map<string, number>();
  private npcRevertTimers = new Map<string, number>();

  // First-person controls state
  private keys = new Set<string>();
  private fpPitch = -0.02;
  private photoPitch = 0.22;
  private photoYaw = Math.PI;
  private photoDistance = 4.2;
  private isDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  private localPos = new THREE.Vector3(114.75, 0.05, -51.75);
  private localRotY = Math.PI;
  private currentFloor = 1;
  private isIndoors = false;
  private verticalVel = 0;
  private isGrounded = true;
  private currentAction: ActionName = "Act_Idle";
  private manualPose: ActionName | null = null;
  private currentExpr: ExpressionName = "Neutral";
  private isSeated = false;
  private seatedChairId: string | null = null;
  private seatedStandPos: THREE.Vector3 | null = null;
  private seatedY: number | null = null;
  private seatedBodyRotY: number | null = null;
  private isPointerLocked = false;

  private lastZone = "";
  private lastBlockedToastAt = 0;
  private lastSpotId = "";
  private lastSpotLabel = "";
  private lastSeatId = "";
  private lastSeatLabel = "";
  private lastPeerQq = "";
  private syncAccumulator = 0;
  private clock = new THREE.Clock();
  private elapsedSec = 0;
  private rafId = 0;
  private disposed = false;

  // Camera Photo Mode state
  private photoMode: PhotoModeType = "off";
  private photoHeightOffset = 0;
  private baseExposure = 1.15;
  private photoExposureScale = 1.0;
  private tripodPos = new THREE.Vector3();
  private tripodLookAt = new THREE.Vector3();
  private modalOpen = false;

  // Timed one-shot action / expression auto-revert timers
  private actionRevertTimer: number | null = null;
  private exprRevertTimer: number | null = null;

  // 3D Map Bird's-Eye Overview Camera Mode
  private map3DMode = false;
  private map3DTarget = new THREE.Vector3(132, 0.3, -48);
  private map3DYaw = 0.45;
  private map3DPitch = 0.88;
  private map3DDist = 72;

  // Smooth phone pull-out focus animation (0 = normal, 1 = focused on phone)
  private phoneOpenTarget = 0;
  private phoneFocusLerp = 0;

  // Mobile touch look state
  private touchLookId: number | null = null;
  private lastTouchX = 0;
  private lastTouchY = 0;

  // Performance, GPU diagnostics, FPS pacing & first-person feel
  private graphicsQuality: GraphicsQuality = loadSavedQuality();
  private targetFps: TargetFps = loadSavedTargetFps();
  private baseFov: number = loadSavedBaseFov();
  private headBobEnabled: boolean = loadSavedHeadBob();
  private headBobPhase = 0;
  private headBobAmp = 0;
  private landingDip = 0;
  private indoorExposureBoost = 0;
  private gpuRendererName = "Unknown GPU";
  private isIntegratedGpu = false;
  private readonly texturedMaterials: THREE.MeshStandardMaterial[] = [];
  private shadowDirty = true;
  private lastShadowUpdateSec = -999;
  private shadowAnchorInitialized = false;
  private lastShadowMode: "" | "normal" | "decor" | "map3d" = "";
  private lastShadowFrustumHalf = 0;
  private readonly shadowAnchor = new THREE.Vector3(140, 0, -58);
  private readonly lastShadowDir = new THREE.Vector3(0, 1, 0);
  private readonly campusOverviewCenter = new THREE.Vector3(140, 0, -58);
  private readonly tmpShadowRight = new THREE.Vector3();
  private readonly tmpShadowUp = new THREE.Vector3();
  private readonly tmpShadowWorldUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpShadowAltUp = new THREE.Vector3(0, 0, 1);
  private lastSunStateSec = -999;
  private cachedSunState: TohokuSunState = computeTohokuSunState(new Date());
  private lastRenderDrawCalls = 0;
  private lastRenderTriangles = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private smoothedFrameMs = 16.6;
  private lastFrameTimestamp = 0;
  private isPageHidden = typeof document !== "undefined" ? document.hidden : false;
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    nameplateLayer: HTMLElement,
    callbacks: WorldCallbacks,
  ) {
    this.canvas = canvas;
    this.nameplateLayer = nameplateLayer;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });
    const profile = QUALITY_PROFILES[this.graphicsQuality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.dprCap));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.baseExposure;
    this.renderer.shadowMap.enabled = profile.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = profile.shadows;
    this.detectGpuRenderer();

    this.camera = new THREE.PerspectiveCamera(
      this.baseFov,
      window.innerWidth / window.innerHeight,
      0.22,
      1150,
    );

    const draco = new DRACOLoader();
    draco.setDecoderPath("/draco/");
    this.dracoLoader = draco;
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(draco);

    this.setupLights();
    this.atmosphere = new TohokuAtmosphereController(this.scene, this.renderer);
    this.setupRainSystem();
    this.setupSnowSystem();
    this.startLiveWeatherSync();
    this.bindInputEvents();
    this.animate();
  }

  private detectGpuRenderer(): void {
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const raw = dbg
        ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "")
        : String(gl.getParameter(gl.RENDERER) || "");
      this.gpuRendererName = raw || "WebGL2 Renderer";
      const lower = this.gpuRendererName.toLowerCase();
      this.isIntegratedGpu =
        (lower.includes("intel") && !lower.includes("arc")) ||
        lower.includes("uhd graphics") ||
        lower.includes("iris") ||
        lower.includes("radeon(tm) graphics") ||
        lower.includes("vega") ||
        lower.includes("swiftshader") ||
        lower.includes("basic render driver");
      console.info(
        `[GPU] WebGL2 Renderer: ${this.gpuRendererName} (${this.isIntegratedGpu ? "Integrated/Low-Power" : "Discrete/High-Perf"})`,
      );
    } catch {
      this.gpuRendererName = "WebGL2";
    }
  }

  getGraphicsQuality(): GraphicsQuality {
    return this.graphicsQuality;
  }

  setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;
    try {
      localStorage.setItem(GFX_QUALITY_STORAGE_KEY, quality);
    } catch {
      // ignore storage errors
    }
    const profile = QUALITY_PROFILES[quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.dprCap));
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    const maxAniso = Math.min(profile.anisotropy, this.renderer.capabilities.getMaxAnisotropy());
    for (let i = 0; i < this.texturedMaterials.length; i++) {
      const m = this.texturedMaterials[i];
      if (m.map && m.map.anisotropy !== maxAniso) {
        m.map.anisotropy = maxAniso;
        m.map.needsUpdate = true;
      }
      if (m.roughnessMap && m.roughnessMap.anisotropy !== maxAniso) {
        m.roughnessMap.anisotropy = maxAniso;
        m.roughnessMap.needsUpdate = true;
      }
    }

    this.renderer.shadowMap.enabled = profile.shadows;
    this.sunLight.castShadow = profile.shadows;
    this.lastShadowMode = "";
    if (profile.shadows) {
      if (
        this.sunLight.shadow.mapSize.x !== profile.shadowMapSize ||
        this.sunLight.shadow.mapSize.y !== profile.shadowMapSize
      ) {
        this.sunLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
        if (this.sunLight.shadow.map) {
          this.sunLight.shadow.map.dispose();
          this.sunLight.shadow.map = null;
        }
      }
      this.markShadowDirty();
    } else if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  setTargetFps(fps: TargetFps): void {
    this.targetFps = fps;
    try {
      localStorage.setItem(TARGET_FPS_STORAGE_KEY, String(fps));
    } catch {
      // ignore
    }
  }

  setBaseFov(fov: number): void {
    const clamped = Math.max(50, Math.min(85, Math.round(fov)));
    this.baseFov = clamped;
    try {
      localStorage.setItem(BASE_FOV_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
    if (this.photoMode === "off") {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
  }

  setHeadBobEnabled(enabled: boolean): void {
    this.headBobEnabled = enabled;
    if (!enabled) {
      this.headBobAmp = 0;
      this.landingDip = 0;
    }
    try {
      localStorage.setItem(HEAD_BOB_STORAGE_KEY, enabled ? "1" : "0");
    } catch {
      // ignore
    }
  }

  setSfxMuted(muted: boolean): void {
    this.ambientAudio.setMuted(muted);
  }

  setSfxVolume(vol: number): void {
    this.ambientAudio.setVolume(vol);
  }

  getPerfDiagnostics(): PerfDiagnostics {
    return {
      gpuRenderer: this.gpuRendererName,
      isIntegratedGpu: this.isIntegratedGpu,
      fps: this.currentFps,
      frameTimeMs: Math.round(this.smoothedFrameMs * 10) / 10,
      drawCalls: this.lastRenderDrawCalls,
      triangles: this.lastRenderTriangles,
      quality: this.graphicsQuality,
      targetFps: this.targetFps,
      baseFov: this.baseFov,
      headBobEnabled: this.headBobEnabled,
      sfxMuted: this.ambientAudio.isMuted(),
      sfxVolume: this.ambientAudio.getVolume(),
    };
  }

  markShadowDirty(): void {
    this.shadowDirty = true;
  }

  private setupLights(): void {
    this.hemiLight = new THREE.HemisphereLight(0xeef6ff, 0x9b8672, 1.05);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(0xfff9f2, 0.36);
    this.scene.add(this.ambientLight);

    const profile = QUALITY_PROFILES[this.graphicsQuality];
    this.sunLight = new THREE.DirectionalLight(0xfff4e2, 1.9);
    this.sunLight.position.set(190, 150, -45);
    this.sunLight.castShadow = profile.shadows;
    this.sunLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 230;
    const d = this.graphicsQuality === "high" ? 44 : 50;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.radius = 1.25;
    const initTexel = (d * 2) / profile.shadowMapSize;
    this.sunLight.shadow.normalBias = initTexel * (0.95 * 1.25 + 0.62);
    this.sunLight.shadow.bias = -0.0001;
    this.lastShadowFrustumHalf = d;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
  }

  /**
   * Generates a linear micro-roughness map aligned 1:1 with a material's albedo texture so
   * plank seams / tile grout stay matte while wood fibers exhibit natural varied satin sheen.
   */
  private createDerivedRoughnessMap(
    sourceTex: THREE.Texture | null,
    minRough: number,
    maxRough: number,
    maxAniso: number,
  ): THREE.CanvasTexture | null {
    if (!sourceTex || !sourceTex.image) return null;
    try {
      const img = sourceTex.image as CanvasImageSource & {
        width?: number;
        height?: number;
        naturalWidth?: number;
        naturalHeight?: number;
      };
      const rawW = img.width || img.naturalWidth || 0;
      const rawH = img.height || img.naturalHeight || 0;
      if (rawW <= 0 || rawH <= 0) return null;
      const w = Math.min(256, rawW);
      const h = Math.min(256, rawH);

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;

      let lumMin = 255;
      let lumMax = 0;
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (lum < lumMin) lumMin = lum;
        if (lum > lumMax) lumMax = lum;
      }
      const span = Math.max(12, lumMax - lumMin);

      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        const norm = Math.max(0, Math.min(1, (lum - lumMin) / span));
        // Darker plank grooves & grain pores map to matte maxRough; worn wood flats to soft satin minRough
        const shaped = Math.pow(1 - norm, 0.85);
        const rough = minRough + (maxRough - minRough) * shaped;
        const v = Math.max(0, Math.min(255, Math.round(rough * 255)));
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 255;
      }
      ctx.putImageData(imgData, 0, 0);

      const roughTex = new THREE.CanvasTexture(canvas);
      roughTex.colorSpace = THREE.NoColorSpace;
      roughTex.wrapS = sourceTex.wrapS;
      roughTex.wrapT = sourceTex.wrapT;
      roughTex.repeat.copy(sourceTex.repeat);
      roughTex.offset.copy(sourceTex.offset);
      roughTex.center.copy(sourceTex.center);
      roughTex.rotation = sourceTex.rotation;
      roughTex.flipY = sourceTex.flipY;
      roughTex.anisotropy = maxAniso;
      roughTex.generateMipmaps = true;
      roughTex.minFilter = THREE.LinearMipmapLinearFilter;
      roughTex.magFilter = THREE.LinearFilter;
      roughTex.needsUpdate = true;
      return roughTex;
    } catch {
      return null;
    }
  }

  /**
   * Calibrates exported glTF architectural materials to avoid plastic uniform specular blowouts
   * on Taisho wooden floors, paneling, tiles, and roofs while preserving crisp glass/mirror/water.
   */
  private calibrateCampusMaterial(
    std: THREE.MeshStandardMaterial,
    maxAniso: number,
  ): void {
    const lower = (std.name || "").toLowerCase();
    if (
      lower.includes("glass_window") ||
      lower.includes("door_glass") ||
      lower.includes("mirror_silver") ||
      lower.includes("ocean_pacific") ||
      lower.includes("lamp_milk_glass")
    ) {
      return;
    }

    const applyMicroRoughness = (
      minRough: number,
      maxRough: number,
      fallbackRough: number,
    ): void => {
      if (!std.roughnessMap && std.map) {
        const rMap = this.createDerivedRoughnessMap(
          std.map,
          minRough,
          maxRough,
          maxAniso,
        );
        if (rMap) {
          std.roughnessMap = rMap;
          std.roughness = 1.0;
          std.needsUpdate = true;
          return;
        }
      }
      std.roughness = Math.max(std.roughness, fallbackRough);
    };

    if (lower.includes("floor_wood_classroom")) {
      std.metalness = 0;
      applyMicroRoughness(0.62, 0.90, 0.70);
    } else if (lower.includes("floor_terrazzo")) {
      // Taisho corridor oiled chestnut floorboards
      std.metalness = 0;
      applyMicroRoughness(0.64, 0.92, 0.72);
    } else if (lower.includes("floor_wood_gym")) {
      std.metalness = 0;
      applyMicroRoughness(0.50, 0.78, 0.58);
    } else if (lower.includes("floor_tile_wc")) {
      std.metalness = 0;
      applyMicroRoughness(0.46, 0.86, 0.54);
    } else if (
      lower.includes("wood_wainscot") ||
      lower.includes("door_wood") ||
      lower.includes("stair_tread") ||
      lower.includes("furn_desk_top") ||
      lower.includes("furn_dark_wood")
    ) {
      std.metalness = 0;
      applyMicroRoughness(0.60, 0.88, 0.66);
    } else if (lower.includes("frame_dark_alu") || lower.includes("wood_beam")) {
      std.metalness = 0;
      std.roughness = Math.max(std.roughness, 0.62);
    } else if (lower.includes("roof_tile_terracotta") || lower.includes("roof_metal_bluegray")) {
      std.roughness = Math.max(std.roughness, 0.66);
      std.metalness = Math.min(std.metalness, 0.14);
    } else if (lower.includes("int_wall_white") || lower.includes("ceiling_white")) {
      std.metalness = 0;
      std.roughness = Math.max(std.roughness, 0.84);
    }
  }

  private setupSnowSystem(): void {
    const positions = new Float32Array(this.snowCount * 3);
    for (let i = 0; i < this.snowCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 48;
      positions[i * 3 + 1] = Math.random() * 20;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 48;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xf4f8ff,
      size: 0.14,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(geo, mat);
    this.snowPoints.visible = false;
    this.snowPoints.frustumCulled = false;
    this.scene.add(this.snowPoints);
  }

  private startLiveWeatherSync(): void {
    const refresh = async () => {
      const live = await fetchTohokuLiveWeather();
      if (this.disposed) return;
      this.currentWeather = live.weather;
      this.cloudCover = live.cloudCover;
      this.syncPrecipitationVisibility();
    };
    refresh();
    this.weatherRefreshTimer = window.setInterval(refresh, 15 * 60 * 1000);
  }

  private syncPrecipitationVisibility(): void {
    if (this.rainLines) {
      this.rainLines.visible = this.currentWeather === "rain" && !this.isIndoors;
    }
    if (this.snowPoints) {
      this.snowPoints.visible = this.currentWeather === "snow" && !this.isIndoors;
    }
  }

  private setupRainSystem(): void {
    const positions = new Float32Array(this.rainCount * 2 * 3);
    for (let i = 0; i < this.rainCount; i++) {
      const rx = (Math.random() - 0.5) * 44;
      const ry = Math.random() * 20;
      const rz = (Math.random() - 0.5) * 44;
      const idx = i * 6;
      positions[idx] = rx;
      positions[idx + 1] = ry;
      positions[idx + 2] = rz;
      positions[idx + 3] = rx - 0.08;
      positions[idx + 4] = ry - 0.55;
      positions[idx + 5] = rz - 0.04;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xaad8ff,
      transparent: true,
      opacity: 0.45,
    });
    this.rainLines = new THREE.LineSegments(geo, mat);
    this.rainLines.visible = false;
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);
  }

  setWeather(weather: WeatherType, cloudCover?: number): void {
    this.currentWeather = weather;
    if (cloudCover !== undefined) {
      this.cloudCover = Math.max(0, Math.min(1, cloudCover));
    }
    this.syncPrecipitationVisibility();
  }

  setTimePreset(_preset: TimePreset): void {
    // Real-time Tohoku (UTC+9) solar lighting governs the skybox & interior lamps continuously.
  }

  async loadCampus(): Promise<CampusMeta> {
    this.callbacks.onLoadProgress("正在加载校园地形、墙体与门洞数据...");
    const metaRes = await fetch(`/assets/campus_meta.json?v=${Date.now()}`);
    if (!metaRes.ok) {
      throw new Error("无法加载校园元数据 campus_meta.json");
    }
    const meta = (await metaRes.json()) as CampusMeta;
    this.nav = new CampusNavigation(meta);

    this.callbacks.onLoadProgress("正在加载全三层「千岁樱学园」3D 校园与烘焙光场...");
    const [gltf] = await Promise.all([
      this.gltfLoader.loadAsync("/assets/campus.glb?v=p16"),
      this.lightmaps.preloadVolumes(),
    ]);
    if (this.disposed) return meta;

    const profile = QUALITY_PROFILES[this.graphicsQuality];
    const maxAniso = Math.min(profile.anisotropy, this.renderer.capabilities.getMaxAnisotropy());
    const seenTexMats = new Set<THREE.Material>();
    const calibratedMats = new Set<THREE.Material>();

    gltf.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const parentName = mesh.parent?.name || "";
        const fullName = `${parentName} ${mesh.name}`;
        const isLampMesh = fullName.includes("Lamp");
        mesh.receiveShadow = !isLampMesh;
        let canCast = !isLampMesh && shouldMeshCastShadow(fullName);
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          if (!std) continue;
          if (!calibratedMats.has(std)) {
            calibratedMats.add(std);
            this.calibrateCampusMaterial(std, maxAniso);
          }
          if ((std.map || std.roughnessMap) && !seenTexMats.has(std)) {
            seenTexMats.add(std);
            if (std.map) std.map.anisotropy = maxAniso;
            if (std.roughnessMap) std.roughnessMap.anisotropy = maxAniso;
            this.texturedMaterials.push(std);
          }
          if (std.transparent) {
            canCast = false;
            // Keep vintage glass windows crisp and non-occluding
            std.depthWrite = false;
          }
        }
        mesh.castShadow = canCast;
      }
    });

    // Collapse thousands of repeated static glTF primitives (lamps, trees, shelves, benches...)
    // into spatially-chunked GPU InstancedMesh batches (~3,900 draw calls -> ~270 draw calls + frustum culling!).
    this.batchStaticCampusMeshes(gltf.scene);

    // Free Draco WASM worker threads now that campus.glb is decoded (YSM character GLBs don't use Draco)
    if (this.dracoLoader) {
      this.dracoLoader.dispose();
      this.dracoLoader = null;
    }

    this.lightmaps.attachToObject(gltf.scene);
    this.campusRoot = gltf.scene;
    this.scene.add(gltf.scene);

    this.atmosphere.registerCampusLamps(meta.lamps || [], gltf.scene);
    this.interactables = new CampusInteractables(meta);
    this.lightmaps.attachToObject(this.interactables.group);
    this.atmosphere.registerReflectiveObject(this.interactables.group);
    this.scene.add(this.interactables.group);

    this.decorManager = new CampusDecorManager(
      meta,
      this.nav,
      this.interactables,
      this.lightmaps,
      () => this.markShadowDirty(),
    );
    this.scene.add(this.decorManager.group);
    this.markShadowDirty();

    // Single proximity-gated real planar mirror for WC sinks (0 ms cost outside WC!)
    this.wcMirrorsMeta = meta.wc_mirrors || [];
    if (this.wcMirrorsMeta.length > 0 && !this.wcMirrorReflector) {
      const refl = new Reflector(new THREE.PlaneGeometry(2.16, 0.74), {
        clipBias: 0.003,
        textureWidth: 512,
        textureHeight: 512,
        color: 0xc2ced6,
      });
      refl.visible = false;
      const origBeforeRender = refl.onBeforeRender.bind(refl);
      refl.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
        const localAv = this.avatars.get(this.localQq);
        const wasHidden = Boolean(localAv && !localAv.root.visible);
        if (wasHidden && localAv) localAv.root.visible = true;
        origBeforeRender(renderer, scene, camera, geometry, material, group);
        if (wasHidden && localAv) localAv.root.visible = false;
      };
      this.wcMirrorReflector = refl;
      this.scene.add(refl);
    }

    this.localPos.set(
      meta.default_spawn[0],
      meta.default_spawn[1],
      meta.default_spawn[2],
    );
    this.shadowAnchorInitialized = false;
    this.markShadowDirty();
    this.localRotY = Math.PI; // Face North toward the Taisho main building across the Courtyard
    const localAvatar = this.avatars.get(this.localQq);
    if (localAvatar) {
      localAvatar.root.position.copy(this.localPos);
      localAvatar.root.rotation.y = this.localRotY;
    }
    this.emitCurrentZone();

    // Pre-compile WebGL shaders during the loading screen to eliminate first-turn frame stutters
    this.callbacks.onLoadProgress("正在预编译着色器与光影管线...");
    try {
      if (typeof this.renderer.compileAsync === "function") {
        await this.renderer.compileAsync(this.scene, this.camera);
      } else {
        this.renderer.compile(this.scene, this.camera);
      }
    } catch {
      // Non-fatal fallback
    }
    if (this.disposed) return meta;

    this.callbacks.onReady(meta);
    return meta;
  }

  /**
   * Batches repeated static meshes (same BufferGeometry + Material + shadow flags) into
   * GPU-instanced Three.InstancedMesh objects. High-poly batches (>30k total tris, e.g. trees/lamps)
   * are split into 60m×60m spatial chunks so Three.js frustum culling drops off-screen geometry.
   */
  private batchStaticCampusMeshes(root: THREE.Object3D): void {
    root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    this.treeLodPairs.length = 0;

    // 1. Extract optional __LOD1_* decimated proxy templates exported by Blender (hidden from scene)
    const lod1Templates = new Map<string, Map<string, THREE.BufferGeometry>>();
    const lod1NodesToRemove: THREE.Object3D[] = [];
    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const m = obj as THREE.Mesh;
      const pName = m.parent?.name || "";
      const rawName = pName.startsWith("__LOD1_") ? pName : m.name.startsWith("__LOD1_") ? m.name : "";
      if (!rawName) return;
      const baseKey = rawName.replace(/^__LOD1_/, "").replace(/\.\d+$/, "");
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      if (mat && m.geometry) {
        let byMat = lod1Templates.get(baseKey);
        if (!byMat) {
          byMat = new Map();
          lod1Templates.set(baseKey, byMat);
        }
        byMat.set(mat.uuid, m.geometry);
      }
      lod1NodesToRemove.push(pName.startsWith("__LOD1_") && m.parent ? m.parent : m);
    });
    for (const node of lod1NodesToRemove) {
      node.parent?.remove(node);
    }

    const groups = new Map<string, THREE.Mesh[]>();

    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.InstancedMesh).isInstancedMesh) {
        return;
      }
      const mesh = obj as THREE.Mesh;
      if (Array.isArray(mesh.material) || !mesh.geometry || !mesh.material) return;
      const key = `${mesh.geometry.uuid}|${mesh.material.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}`;
      let list = groups.get(key);
      if (!list) {
        list = [];
        groups.set(key, list);
      }
      list.push(mesh);
    });

    const localMat = new THREE.Matrix4();
    const posTmp = new THREE.Vector3();
    let collapsedMeshes = 0;
    let createdBatches = 0;

    const findLod1Geo = (mesh: THREE.Mesh): THREE.BufferGeometry | null => {
      const mat = mesh.material as THREE.Material;
      const candidates = [
        (mesh.geometry.name || "").replace(/\.\d+$/, ""),
        (mesh.parent?.name || "").replace(/\.\d+$/, ""),
        (mesh.name || "").replace(/\.\d+$/, ""),
      ];
      for (const c of candidates) {
        for (const [k, map] of lod1Templates) {
          if (c.includes(k)) {
            const g = map.get(mat.uuid);
            if (g) return g;
          }
        }
      }
      return null;
    };

    const createInstancedBatch = (meshes: THREE.Mesh[], suffix: string) => {
      const first = meshes[0];
      const inst = new THREE.InstancedMesh(first.geometry, first.material, meshes.length);
      inst.name = `${first.parent?.name || first.name || "Batch"}_${suffix}_${meshes.length}`;
      inst.castShadow = first.castShadow;
      inst.receiveShadow = first.receiveShadow;
      for (let i = 0; i < meshes.length; i++) {
        localMat.multiplyMatrices(rootInv, meshes[i].matrixWorld);
        inst.setMatrixAt(i, localMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingBox();
      inst.computeBoundingSphere();
      inst.frustumCulled = true;
      root.add(inst);
      createdBatches += 1;

      // Pair with decimated LOD1 chunk if available (auto-swapped at >= 58m from camera!)
      const lod1Geo = findLod1Geo(first);
      if (lod1Geo && inst.boundingSphere) {
        const instLod1 = new THREE.InstancedMesh(lod1Geo, first.material, meshes.length);
        instLod1.name = `${inst.name}_LOD1`;
        instLod1.castShadow = false;
        instLod1.receiveShadow = first.receiveShadow;
        instLod1.instanceMatrix.copy(inst.instanceMatrix);
        instLod1.instanceMatrix.needsUpdate = true;
        instLod1.boundingBox = inst.boundingBox?.clone() ?? null;
        instLod1.boundingSphere = inst.boundingSphere.clone();
        instLod1.frustumCulled = true;
        instLod1.visible = false;
        root.add(instLod1);
        const switchDist = 58 + inst.boundingSphere.radius * 0.45;
        this.treeLodPairs.push({
          lod0: inst,
          lod1: instLod1,
          center: inst.boundingSphere.center.clone(),
          switchDistSq: switchDist * switchDist,
        });
      }
    };

    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const firstGeo = list[0].geometry;
      const trisPerMesh = firstGeo.index
        ? firstGeo.index.count / 3
        : (firstGeo.attributes.position?.count || 0) / 3;
      const totalGroupTris = trisPerMesh * list.length;

      // Partition heavy instanced groups (trees, lamps, shrubs, shelves) into 60m spatial chunks
      // so off-camera instances are frustum-culled instead of rasterized from across the campus.
      if (totalGroupTris > 30000 && list.length >= 16) {
        const CHUNK_M = 60;
        const cells = new Map<string, THREE.Mesh[]>();
        for (let i = 0; i < list.length; i++) {
          posTmp.setFromMatrixPosition(list[i].matrixWorld);
          const ck = `${Math.floor(posTmp.x / CHUNK_M)}_${Math.floor(posTmp.z / CHUNK_M)}`;
          let bucket = cells.get(ck);
          if (!bucket) {
            bucket = [];
            cells.set(ck, bucket);
          }
          bucket.push(list[i]);
        }
        for (const [ck, bucket] of cells) {
          createInstancedBatch(bucket, `Chunk${ck}`);
        }
      } else {
        createInstancedBatch(list, "Instanced");
      }

      for (let i = 0; i < list.length; i++) {
        list[i].parent?.remove(list[i]);
      }
      collapsedMeshes += list.length;
    }

    // Prune now-empty container nodes so per-frame frustum traversal stays lean
    const pruneEmpty = (node: THREE.Object3D): void => {
      for (let i = node.children.length - 1; i >= 0; i--) {
        const child = node.children[i];
        pruneEmpty(child);
        if (
          !(child as THREE.Mesh).isMesh &&
          !(child as THREE.Light).isLight &&
          child.children.length === 0
        ) {
          node.remove(child);
        }
      }
    };
    pruneEmpty(root);

    if (createdBatches > 0) {
      console.info(
        `[Perf] Instanced batching collapsed ${collapsedMeshes} meshes into ${createdBatches} InstancedMesh draw calls`,
      );
    }
  }

  getDecorManager(): CampusDecorManager | null {
    return this.decorManager;
  }

  getCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  addSceneHelper(obj: THREE.Object3D): void {
    this.scene.add(obj);
  }

  enterDecorView(grid: RoomGridSpec): void {
    this.releasePointerLock();
    this.keys.clear();
    this.decorMode = true;
    this.modalOpen = true;
    this.nameplateLayer.style.display = "none";

    const b = grid.room.bounds_three;
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const roomW = Math.max(4, b.maxX - b.minX);
    const roomD = Math.max(4, b.maxZ - b.minZ);
    const vFovRad = (this.camera.fov * Math.PI) / 180;
    const tanHalfV = Math.tan(vFovRad * 0.5);
    const tanHalfH = tanHalfV * Math.max(0.8, this.camera.aspect);
    // Fit entire room cleanly inside the 90° top-down view with breathing room for top/bottom UI bars
    const fitH = (roomD * 0.72) / tanHalfV;
    const fitW = (roomW * 0.62) / tanHalfH;

    this.decorTarget.set(cx, grid.floorY, cz);
    this.decorYaw = 0; // North up, East right (matches 2D floorplan!)
    this.decorDist = Math.max(7.5, Math.min(22.0, Math.max(fitH, fitW)));

    // Horizontal ceiling cutaway clipping plane at floorY + 2.75m so ceiling & upper floors stay hidden
    this.renderer.localClippingEnabled = true;
    this.renderer.clippingPlanes = [
      new THREE.Plane(new THREE.Vector3(0, -1, 0), grid.floorY + 2.75),
    ];

    const localAv = this.avatars.get(this.localQq);
    if (localAv) localAv.root.visible = true;

    // Snap camera immediately to 90° top-down view
    this.camera.up.set(-Math.sin(this.decorYaw), 0, -Math.cos(this.decorYaw));
    this.camera.position.set(cx, grid.floorY + this.decorDist, cz);
    this.camera.lookAt(this.decorTarget);
    this.markShadowDirty();
  }

  orbitDecorView(dYaw: number, dZoom = 0): void {
    if (!this.decorMode) return;
    this.decorYaw += dYaw;
    if (dZoom !== 0) {
      this.decorDist = Math.max(5.5, Math.min(24.0, this.decorDist + dZoom));
    }
  }

  exitDecorView(): void {
    this.decorMode = false;
    this.modalOpen = false;
    this.camera.up.set(0, 1, 0);
    this.renderer.clippingPlanes = [];
    this.renderer.localClippingEnabled = false;
    this.nameplateLayer.style.display = this.photoMode === "off" ? "block" : "none";
    const localAv = this.avatars.get(this.localQq);
    if (localAv && this.photoMode === "off" && !this.map3DMode && !this.instrumentMode) {
      localAv.root.visible = false;
    }
    this.markShadowDirty();
  }

  // ==================== Phase 4: Musical Instrument Performance Stage ====================
  enterInstrumentPerformance(
    instrument: InstrumentKind,
    roomKey: string,
    itemId: string,
  ): void {
    this.releasePointerLock();
    this.keys.clear();
    this.modalOpen = true;
    this.instrumentMode = true;
    this.instrumentAutoSeated = false;

    const localAv = this.avatars.get(this.localQq);
    if (instrument === "piano" || instrument === "drum") {
      const seatSpot = this.interactables?.findSeatSpotForItem(roomKey, itemId);
      if (seatSpot) {
        const alreadyHere = this.isSeated && this.seatedChairId === seatSpot.chairId;
        this.instrumentAutoSeated = !alreadyHere;
        if (!alreadyHere) {
          this.sitAtSpot(seatSpot);
        }
      }
      const facing = this.seatedBodyRotY ?? this.localRotY;
      // 3/4 side-rear stage camera so it stays inside the room even if piano is against a wall
      const camYaw = facing + Math.PI * 0.72;
      const dist = 1.95;
      this.instrumentCamTarget.set(
        this.localPos.x + Math.sin(facing) * 0.28,
        this.localPos.y + 0.92,
        this.localPos.z + Math.cos(facing) * 0.28,
      );
      this.instrumentCamPos.set(
        this.localPos.x + Math.sin(camYaw) * dist,
        this.localPos.y + 1.56,
        this.localPos.z + Math.cos(camYaw) * dist,
      );
    } else {
      // Handheld instruments (guitar / bass / trumpet / violin): stand up, take off stand/case & hold
      if (this.isSeated) {
        this.standUp();
      }
      this.activeGuitarStand = { roomKey, itemId };
      this.decorManager?.setGuitarTaken(roomKey, itemId, true);
      localAv?.setHeldInstrument(instrument);
      const facing = this.localRotY;
      const camYaw = facing + 0.34;
      const dist = 1.82;
      this.instrumentCamTarget.set(
        this.localPos.x,
        this.localPos.y + 1.02,
        this.localPos.z,
      );
      this.instrumentCamPos.set(
        this.localPos.x + Math.sin(camYaw) * dist,
        this.localPos.y + 1.38,
        this.localPos.z + Math.cos(camYaw) * dist,
      );
    }

    if (localAv) {
      localAv.root.visible = true;
    }
  }

  exitInstrumentPerformance(): void {
    if (!this.instrumentMode) return;
    this.instrumentMode = false;
    this.modalOpen = false;

    const localAv = this.avatars.get(this.localQq);
    if (this.activeGuitarStand) {
      this.decorManager?.setGuitarTaken(
        this.activeGuitarStand.roomKey,
        this.activeGuitarStand.itemId,
        false,
      );
      this.activeGuitarStand = null;
      localAv?.setHeldInstrument(null);
    }

    if (this.instrumentAutoSeated) {
      this.instrumentAutoSeated = false;
      this.standUp();
    }

    if (localAv && this.photoMode === "off" && !this.map3DMode && !this.decorMode) {
      localAv.root.visible = false;
    }
  }

  applyPlayerInstrumentState(
    qq: string,
    instrument: InstrumentKind | null,
    roomKey = "",
    itemId = "",
  ): void {
    if (qq === this.localQq) return;
    const isHandheld = (inst?: InstrumentKind | null) =>
      inst === "guitar" || inst === "bass" || inst === "trumpet" || inst === "violin";
    const prev = this.remoteInstruments.get(qq);
    if (prev && isHandheld(prev.instrument)) {
      this.decorManager?.setGuitarTaken(prev.roomKey, prev.itemId, false);
    }
    const av = this.avatars.get(qq);
    if (!instrument) {
      this.remoteInstruments.delete(qq);
      av?.setHeldInstrument(null);
      return;
    }
    const state: PlayerInstrumentState = { qq, instrument, roomKey, itemId };
    this.remoteInstruments.set(qq, state);
    if (isHandheld(instrument)) {
      this.decorManager?.setGuitarTaken(roomKey, itemId, true);
      av?.setHeldInstrument(instrument);
    } else {
      av?.setHeldInstrument(null);
    }
  }

  /** Pulses avatar performance feedback and returns world distance to local player (meters). */
  pulsePlayerInstrument(qq: string, icon: string): number {
    const av = this.avatars.get(qq);
    if (!av) return 999;
    av.pulseInstrumentMotion();
    av.showEmoteSticker(icon, 1100);
    if (qq === this.localQq) return 0;
    return Math.hypot(
      av.root.position.x - this.localPos.x,
      av.root.position.y - this.localPos.y,
      av.root.position.z - this.localPos.z,
    );
  }

  // ==================== Doors & Phase 3 Sync Helpers ====================
  setDoorOpen(doorId: string, open: boolean, playSound = false): void {
    this.nav?.setDoorOpen(doorId, open);
    this.interactables?.setDoorOpen(doorId, open);
    this.markShadowDirty();
    if (playSound) {
      this.ambientAudio.playDoorToggle(open);
    }
    // Refresh prompt text immediately if player is standing next to this door
    this.lastSpotLabel = "";
  }

  isDoorOpen(doorId: string): boolean {
    return this.interactables?.isDoorOpen(doorId) ?? false;
  }

  updateBlackboard(data: BlackboardData): void {
    this.interactables?.updateBlackboard(data);
  }

  getBlackboard(roomId: string): BlackboardData | null {
    return this.interactables?.getBlackboard(roomId) || null;
  }

  async updatePhotoWall(entries: PhotoWallEntry[]): Promise<void> {
    await this.interactables?.setPhotoWallEntries(entries);
  }

  getPhotoWallEntries(): PhotoWallEntry[] {
    return this.interactables?.getPhotoWallEntries() || [];
  }

  isPlayerSeated(): boolean {
    return this.isSeated;
  }

  sitAtSpot(spot: CampusInteractSpot): void {
    const fallbackStand = this.localPos.clone();
    this.localPos.set(spot.pos.x, spot.pos.y, spot.pos.z);
    if (spot.seatRotY !== undefined) this.localRotY = spot.seatRotY;
    this.verticalVel = 0;
    this.isGrounded = true;
    const act = spot.seatAction || "Act_Sit";
    this.manualPose = act;
    this.isSeated = true;
    this.seatedChairId = spot.chairId || null;
    this.seatedStandPos = spot.standPos ? spot.standPos.clone() : fallbackStand;
    this.seatedY = spot.pos.y;
    this.seatedBodyRotY = spot.seatRotY !== undefined ? spot.seatRotY : this.localRotY;
    if (act === "Act_Lie") {
      this.fpPitch = 0.28;
    }
    this.nav?.setSeatedChairId(this.seatedChairId);
    this.setLocalAction(act);
    this.ambientAudio.playSeatTransition(true);
    // Force seat prompt to immediately switch to "[R] 起身"
    this.lastSeatId = "";
    this.lastSeatLabel = "";
    this.forceEmitState();
  }

  standUp(): void {
    if (!this.isSeated && !this.seatedChairId && !this.seatedStandPos) return;
    if (this.seatedStandPos) {
      this.localPos.copy(this.seatedStandPos);
    }
    this.isSeated = false;
    this.seatedChairId = null;
    this.seatedStandPos = null;
    this.seatedY = null;
    this.seatedBodyRotY = null;
    this.nav?.setSeatedChairId(null);
    if (this.manualPose === "Act_Sit" || this.manualPose === "Act_Lie") {
      this.manualPose = null;
    }
    this.setLocalAction("Act_Idle");
    this.ambientAudio.playSeatTransition(false);
    this.lastSeatId = "";
    this.lastSeatLabel = "";
    this.emitCurrentZone();
    this.forceEmitState();
  }

  private standUpFromChair(): void {
    this.standUp();
  }

  releasePointerLock(): void {
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
  }

  playPairEmoteWith(peerQq: string, emote: PairEmoteType): void {
    const peerAv = this.avatars.get(peerQq);
    if (peerAv) {
      const dx = peerAv.root.position.x - this.localPos.x;
      const dz = peerAv.root.position.z - this.localPos.z;
      if (Math.hypot(dx, dz) > 0.05) {
        this.localRotY = Math.atan2(dx, dz);
      }
    }
    if (emote === "highfive" || emote === "heart_pose") {
      this.manualPose = "Act_Wave";
      this.setLocalAction("Act_Wave");
      this.setLocalExpression("Smile");
    } else {
      this.manualPose = "Act_Think";
      this.setLocalAction("Act_Think");
      this.setLocalExpression("Thinking");
    }
    this.forceEmitState();
  }

  initLocalAndPeers(self: PlayerSnapshot, peers: PlayerSnapshot[]): void {
    this.localQq = self.qq;
    if (this.nav) {
      const sp = this.nav.meta.default_spawn;
      this.localPos.set(sp[0], sp[1], sp[2]);
      self.pos = [sp[0], sp[1], sp[2]];
    } else {
      this.localPos.set(self.pos[0], self.pos[1], self.pos[2]);
    }
    this.localRotY = Math.PI;
    this.currentExpr = self.expr || "Neutral";

    for (const av of this.avatars.values()) {
      this.scene.remove(av.root);
      av.dispose();
    }
    this.avatars.clear();

    this.spawnAvatar(self, true);
    for (const peer of peers) {
      this.spawnAvatar(peer, false);
    }
    this.emitCurrentZone();
    this.shadowAnchorInitialized = false;
    this.markShadowDirty();
    this.callbacks.onLocalStateEmit(
      [this.localPos.x, this.localPos.y, this.localPos.z],
      this.localRotY,
      this.currentAction,
      this.currentExpr,
    );
  }

  spawnAvatar(snapshot: PlayerSnapshot, isLocal: boolean): void {
    const existing = this.avatars.get(snapshot.qq);
    if (existing) {
      this.scene.remove(existing.root);
      existing.dispose();
    }
    const avatar = new CharacterAvatar(
      snapshot,
      isLocal,
      this.gltfLoader,
      this.nameplateLayer,
      (modelRoot) => this.lightmaps.attachToObject(modelRoot),
    );
    // Pure First-Person: always hide local character body except during camera photo mode
    if (isLocal && this.photoMode === "off") {
      avatar.root.visible = false;
    }
    this.scene.add(avatar.root);
    this.avatars.set(snapshot.qq, avatar);
  }

  removeAvatar(qq: string): void {
    const prevInst = this.remoteInstruments.get(qq);
    if (prevInst && prevInst.instrument === "guitar") {
      this.decorManager?.setGuitarTaken(prevInst.roomKey, prevInst.itemId, false);
    }
    this.remoteInstruments.delete(qq);
    const av = this.avatars.get(qq);
    if (!av) return;
    this.scene.remove(av.root);
    av.dispose();
    this.avatars.delete(qq);
  }

  applyRemoteState(update: {
    qq: string;
    pos: [number, number, number];
    rotY: number;
    action: ActionName;
    expr: ExpressionName;
  }): void {
    const av = this.avatars.get(update.qq);
    if (!av || av.isLocal) return;
    av.targetPos.set(update.pos[0], update.pos[1], update.pos[2]);
    av.targetRotY = update.rotY;
    av.setAction(update.action);
    av.setExpression(update.expr);
  }

  showPlayerBubble(qq: string, text: string, durationMs = 6500): void {
    const av = this.avatars.get(qq);
    av?.showBubble(text, durationMs);
  }

  showPlayerEmote(qq: string, expr: ExpressionName, sticker: string, durationMs = 3400): void {
    const av = this.avatars.get(qq);
    if (!av) return;
    av.setExpression(expr);
    if (sticker) av.showEmoteSticker(sticker, durationMs);
  }

  getLocalPose(): { x: number; y: number; z: number; rotY: number; floor: number } {
    return {
      x: this.localPos.x,
      y: this.localPos.y,
      z: this.localPos.z,
      rotY: this.localRotY,
      floor: this.currentFloor,
    };
  }

  getOnlineCount(): number {
    return Math.max(1, this.avatars.size - this.npcSnapshots.size);
  }

  /** Discussion 01: Synchronizes scheduled Alumni NPCs into the live 3D campus world */
  syncNpcs(list: CampusNpcSnapshot[]): void {
    const incomingIds = new Set(list.map((n) => n.npcId));
    for (const oldId of Array.from(this.npcSnapshots.keys())) {
      if (!incomingIds.has(oldId)) {
        const t = this.npcRevertTimers.get(oldId);
        if (t !== undefined) {
          clearTimeout(t);
          this.npcRevertTimers.delete(oldId);
        }
        this.npcSnapshots.delete(oldId);
        this.removeAvatar(oldId);
      }
    }

    for (const npc of list) {
      this.npcSnapshots.set(npc.npcId, npc);
      const existing = this.avatars.get(npc.npcId);
      if (!existing) {
        this.spawnAvatar(
          {
            qq: npc.npcId,
            nickname: `${npc.displayName} · 校友`,
            charId: npc.charId,
            charName: npc.charName,
            glbUrl: npc.glbUrl,
            pos: npc.pos,
            rotY: npc.rotY,
            action: npc.action,
            expr: npc.expr,
            bubble: null,
          },
          false,
        );
      } else {
        existing.targetPos.set(npc.pos[0], npc.pos[1], npc.pos[2]);
        existing.targetRotY = npc.rotY;
        existing.setAction(npc.action);
        existing.setExpression(npc.expr);
      }
    }
  }

  interactWithNpc(npcId: string): void {
    const npc = this.npcSnapshots.get(npcId);
    const av = this.avatars.get(npcId);
    if (!npc || !av) return;

    const prevTimer = this.npcRevertTimers.get(npcId);
    if (prevTimer !== undefined) clearTimeout(prevTimer);

    const dx = this.localPos.x - av.root.position.x;
    const dz = this.localPos.z - av.root.position.z;
    if (npc.action !== "Act_Sit") {
      av.targetRotY = Math.atan2(dx, dz);
      av.setAction("Act_Wave");
    }
    av.setExpression("Smile");

    const lines = npc.dialogues && npc.dialogues.length > 0 ? npc.dialogues : ["好久不见！来合张影吧～"];
    const idx = this.npcDialogueCursor.get(npcId) ?? 0;
    const line = lines[idx % lines.length];
    this.npcDialogueCursor.set(npcId, idx + 1);
    av.showBubble(line, 5600);

    const timer = window.setTimeout(() => {
      const latest = this.npcSnapshots.get(npcId);
      const latestAv = this.avatars.get(npcId);
      if (latest && latestAv) {
        latestAv.targetRotY = latest.rotY;
        latestAv.setAction(latest.action);
        latestAv.setExpression(latest.expr);
      }
      this.npcRevertTimers.delete(npcId);
    }, 5200);
    this.npcRevertTimers.set(npcId, timer);
  }

  playPairEmoteWithNpc(npcId: string, emote: PairEmoteType): void {
    const npc = this.npcSnapshots.get(npcId);
    const av = this.avatars.get(npcId);
    if (!npc || !av) return;

    const prevTimer = this.npcRevertTimers.get(npcId);
    if (prevTimer !== undefined) clearTimeout(prevTimer);

    this.playPairEmoteWith(npcId, emote);
    const dx = this.localPos.x - av.root.position.x;
    const dz = this.localPos.z - av.root.position.z;
    if (npc.action !== "Act_Sit") {
      av.targetRotY = Math.atan2(dx, dz);
      av.setAction(emote === "think_together" ? "Act_Think" : "Act_Wave");
    }
    av.setExpression(emote === "think_together" ? "Thinking" : "Smile");
    const reaction =
      emote === "highfive"
        ? "击掌！✨"
        : emote === "think_together"
          ? "嗯…一起想想看！"
          : "比心合影～ 📷";
    av.showBubble(reaction, 4000);

    const timer = window.setTimeout(() => {
      const latest = this.npcSnapshots.get(npcId);
      const latestAv = this.avatars.get(npcId);
      if (latest && latestAv) {
        latestAv.targetRotY = latest.rotY;
        latestAv.setAction(latest.action);
        latestAv.setExpression(latest.expr);
      }
      this.npcRevertTimers.delete(npcId);
    }, 3900);
    this.npcRevertTimers.set(npcId, timer);
  }

  projectWorldToScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    const v = this.tmpVecA.set(x, y, z);
    v.project(this.camera);
    const visible = v.z < 1 && v.x >= -1.15 && v.x <= 1.15 && v.y >= -1.15 && v.y <= 1.15;
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
      visible,
    };
  }

  setVirtualKey(code: string, down: boolean): void {
    if (down) {
      this.keys.add(code);
      if (code === "Space" && this.isGrounded && !this.isSeated && !this.modalOpen && !this.map3DMode) {
        this.triggerLocalAction("Act_Jump");
      }
    } else {
      this.keys.delete(code);
    }
  }

  playTimedAction(action: ActionName, durationMs = 2600): void {
    if (action === "Act_Jump") {
      this.triggerLocalAction("Act_Jump");
      return;
    }
    if (action === "Act_Sit") {
      this.callbacks.onLockedNotice("靠近椅子按 E 坐下");
      return;
    }
    if (this.actionRevertTimer !== null) {
      clearTimeout(this.actionRevertTimer);
      this.actionRevertTimer = null;
    }
    if (this.isSeated && action === "Act_Lie") {
      this.standUp();
    }
    this.manualPose = action;
    this.setLocalAction(action);
    this.forceEmitState();

    this.actionRevertTimer = window.setTimeout(() => {
      this.actionRevertTimer = null;
      if (this.manualPose === action) {
        if (this.isSeated) {
          this.manualPose = "Act_Sit";
          this.setLocalAction("Act_Sit");
        } else {
          this.manualPose = null;
          this.setLocalAction("Act_Idle");
        }
        this.forceEmitState();
      }
    }, durationMs);
  }

  playTimedExpression(expr: ExpressionName, sticker: string, durationMs = 3400): void {
    if (this.exprRevertTimer !== null) {
      clearTimeout(this.exprRevertTimer);
      this.exprRevertTimer = null;
    }
    this.currentExpr = expr;
    const localAv = this.avatars.get(this.localQq);
    localAv?.setExpression(expr);
    if (sticker) localAv?.showEmoteSticker(sticker, durationMs);
    this.forceEmitState();

    if (expr !== "Neutral") {
      this.exprRevertTimer = window.setTimeout(() => {
        this.exprRevertTimer = null;
        if (this.currentExpr === expr) {
          this.currentExpr = "Neutral";
          this.avatars.get(this.localQq)?.setExpression("Neutral");
          this.forceEmitState();
        }
      }, durationMs);
    }
  }

  setMap3DMode(active: boolean): void {
    this.map3DMode = active;
    const localAv = this.avatars.get(this.localQq);
    if (active) {
      this.releasePointerLock();
      this.keys.clear();
      this.map3DTarget.set(this.localPos.x, this.localPos.y, this.localPos.z);
      this.map3DDist = 68;
      this.map3DPitch = 0.9;
      this.nameplateLayer.style.display = "none";
      if (localAv) localAv.root.visible = true;
    } else {
      this.nameplateLayer.style.display = this.photoMode === "off" ? "block" : "none";
      if (localAv && this.photoMode === "off") localAv.root.visible = false;
    }
    this.markShadowDirty();
  }

  focusMap3D(x: number, z: number): void {
    this.map3DTarget.set(x, 0.3, z);
  }

  triggerLocalAction(action: ActionName): void {
    // Sitting is strictly restricted to interacting with a real chair!
    if (action === "Act_Sit") {
      this.callbacks.onLockedNotice("请靠近教室或大厅里的椅子按 E 坐下");
      return;
    }
    if (action === "Act_Jump") {
      if (this.isGrounded && !this.isSeated) {
        this.verticalVel = 4.6;
        this.isGrounded = false;
        this.manualPose = null;
        this.setLocalAction("Act_Jump");
      }
      return;
    }
    if (this.seatedChairId && action === "Act_Lie") {
      this.standUpFromChair();
    }
    if (this.manualPose === action) {
      this.manualPose = null;
      this.setLocalAction("Act_Idle");
    } else {
      this.manualPose = action;
      this.setLocalAction(action);
    }
    this.forceEmitState();
  }

  setLocalExpression(expr: ExpressionName): void {
    this.currentExpr = expr;
    const localAv = this.avatars.get(this.localQq);
    localAv?.setExpression(expr);
    this.forceEmitState();
  }

  teleportTo(pos: [number, number, number]): void {
    this.standUpFromChair();
    this.localPos.set(pos[0], pos[1], pos[2]);
    this.verticalVel = 0;
    this.isGrounded = true;
    this.manualPose = null;
    const localAv = this.avatars.get(this.localQq);
    localAv?.root.position.copy(this.localPos);
    this.shadowAnchorInitialized = false;
    this.markShadowDirty();
    this.emitCurrentZone();
    this.forceEmitState();
  }

  // ==================== Phone / Modal & Camera Photo Mode ====================
  setPhoneOpen(open: boolean): void {
    this.modalOpen = open;
    this.phoneOpenTarget = open ? 1 : 0;
    if (open) {
      this.releasePointerLock();
      this.keys.clear();
      if (!this.manualPose) {
        this.setLocalAction("Act_Think");
        this.forceEmitState();
      }
    } else if (this.currentAction === "Act_Think" && !this.manualPose) {
      this.setLocalAction("Act_Idle");
      this.forceEmitState();
    }
  }

  setModalOpen(open: boolean): void {
    this.modalOpen = open;
    if (open) {
      this.releasePointerLock();
      this.keys.clear();
    }
  }

  setPhotoMode(mode: PhotoModeType): void {
    this.photoMode = mode;
    const localAv = this.avatars.get(this.localQq);
    if (mode === "off") {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
      this.photoHeightOffset = 0;
      this.photoExposureScale = 1.0;
      this.renderer.toneMappingExposure = this.baseExposure;
      this.nameplateLayer.style.display = "block";
      if (localAv) localAv.root.visible = false;
      return;
    }

    this.releasePointerLock();
    this.nameplateLayer.style.display = "none";

    if (mode === "rear") {
      // Rear phone camera: look forward from handheld eye height (hide own body to avoid clipping)
      if (localAv) localAv.root.visible = false;
      this.photoHeightOffset = 0;
      this.camera.fov = 54;
      this.camera.updateProjectionMatrix();
    } else if (mode === "selfie") {
      // Front selfie camera: flip lens toward self & show character for posing
      if (localAv) localAv.root.visible = true;
      this.photoYaw = this.localRotY;
      this.photoPitch = 0.14;
      this.photoDistance = 1.85;
      this.photoHeightOffset = 0.14;
      this.camera.fov = 44;
      this.camera.updateProjectionMatrix();
    } else if (mode === "tripod") {
      // Tripod camera: place camera slightly in front/back of player & let player walk into frame
      if (localAv) localAv.root.visible = true;
      // If coming from rear/first-person eye position, step camera back 2.8m in front of player so they're framed
      const eyeDist = Math.hypot(
        this.camera.position.x - this.localPos.x,
        this.camera.position.z - this.localPos.z,
      );
      if (eyeDist < 0.8) {
        this.camera.position.set(
          this.localPos.x + Math.sin(this.localRotY) * 2.8,
          this.localPos.y + 1.5,
          this.localPos.z + Math.cos(this.localRotY) * 2.8,
        );
      }
      this.lockTripodHere();
    }
  }

  lockTripodHere(): void {
    this.tripodPos.copy(this.camera.position);
    this.tripodLookAt.set(
      this.localPos.x,
      this.localPos.y + 1.32 + this.photoHeightOffset,
      this.localPos.z,
    );
  }

  setPhotoOptions(opts: {
    fov?: number;
    exposureScale?: number;
    heightOffset?: number;
  }): void {
    if (opts.fov !== undefined) {
      this.camera.fov = Math.max(24, Math.min(78, opts.fov));
      this.camera.updateProjectionMatrix();
    }
    if (opts.exposureScale !== undefined) {
      this.photoExposureScale = Math.max(0.65, Math.min(1.5, opts.exposureScale));
      this.renderer.toneMappingExposure = this.baseExposure * this.photoExposureScale;
    }
    if (opts.heightOffset !== undefined) {
      this.photoHeightOffset = Math.max(-0.6, Math.min(1.2, opts.heightOffset));
    }
  }

  capturePhoto(cssFilter: string, softDepth: boolean): {
    dataUrl: string;
    width: number;
    height: number;
  } {
    this.renderer.render(this.scene, this.camera);
    const src = this.renderer.domElement;
    const out = document.createElement("canvas");
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext("2d")!;

    if (cssFilter && cssFilter !== "none") {
      ctx.filter = cssFilter;
    }
    ctx.drawImage(src, 0, 0, out.width, out.height);
    ctx.filter = "none";

    if (softDepth) {
      const cx = out.width / 2;
      const cy = out.height / 2;
      const rOuter = Math.hypot(cx, cy);
      const grad = ctx.createRadialGradient(cx, cy, rOuter * 0.42, cx, cy, rOuter);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, "rgba(18,22,28,0.34)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, out.width, out.height);
    }

    return {
      dataUrl: out.toDataURL("image/png"),
      width: out.width,
      height: out.height,
    };
  }

  private setLocalAction(action: ActionName): void {
    if (this.currentAction === action) return;
    this.currentAction = action;
    const localAv = this.avatars.get(this.localQq);
    localAv?.setAction(action);
  }

  private forceEmitState(): void {
    const bodyRot = this.isSeated && this.seatedBodyRotY !== null ? this.seatedBodyRotY : this.localRotY;
    this.callbacks.onLocalStateEmit(
      [this.localPos.x, this.localPos.y, this.localPos.z],
      bodyRot,
      this.currentAction,
      this.currentExpr,
    );
    this.syncAccumulator = 0;
  }

  private emitCurrentZone(): void {
    if (!this.nav) return;
    const zInfo = this.nav.getZoneAt(this.localPos.x, this.localPos.z, this.localPos.y);
    this.currentFloor = zInfo.floor;
    this.isIndoors = zInfo.isIndoors;
    this.syncPrecipitationVisibility();
    if (zInfo.zoneLabel !== this.lastZone) {
      this.lastZone = zInfo.zoneLabel;
      this.callbacks.onZoneChange(zInfo.zoneLabel);
    }
    this.checkDecoratableRoom();
  }

  private checkDecoratableRoom(): void {
    if (!this.nav || !this.callbacks.onDecoratableRoomChange) return;
    const rm = this.nav.getRoomAt(this.localPos.x, this.localPos.z, this.localPos.y);
    const decorRm = rm && rm.decoratable ? rm : null;
    const key = decorRm ? `${decorRm.floor}F_${decorRm.name}` : "";
    if (key !== this.lastDecorRoomKey) {
      this.lastDecorRoomKey = key;
      this.callbacks.onDecoratableRoomChange(decorRm);
    }
  }

  private isTypingInInput(): boolean {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName.toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select";
  }

  private onKeyDown = (e: KeyboardEvent) => {
    this.ambientAudio.unlock();
    if (this.isTypingInInput() || this.modalOpen) return;
    const code = e.code;
    this.keys.add(code);
    if (code === "Space" && this.isGrounded && !this.isSeated) {
      e.preventDefault();
      this.triggerLocalAction("Act_Jump");
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onPointerLockChange = () => {
    this.isPointerLocked = document.pointerLockElement === this.canvas;
    this.callbacks.onPointerLockChange?.(this.isPointerLocked);
  };

  private onMouseDown = (e: MouseEvent) => {
    this.ambientAudio.unlock();
    if (e.button === 0 || e.button === 2) {
      this.isDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;

      // In normal first-person gameplay, clicking the 3D canvas locks pointer so moving mouse turns view freely!
      if (
        e.button === 0 &&
        this.photoMode === "off" &&
        !this.map3DMode &&
        !this.modalOpen &&
        !this.isTypingInInput() &&
        document.pointerLockElement !== this.canvas
      ) {
        this.canvas.requestPointerLock?.();
      }
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    // 1. Pointer-locked FPS direct mouse look (no button hold needed!)
    if (this.isPointerLocked && this.photoMode === "off" && !this.modalOpen && !this.map3DMode) {
      const dx = e.movementX || 0;
      const dy = e.movementY || 0;
      // Mouse moves left (dx < 0) -> localRotY increases -> view turns left!
      this.localRotY -= dx * 0.0026;
      this.fpPitch = Math.max(-1.05, Math.min(1.05, this.fpPitch - dy * 0.0024));
      return;
    }

    if (!this.isDragging) return;
    const dx = e.clientX - this.lastMouseX;
    const dy = e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;

    if (this.map3DMode) {
      if (e.buttons === 2 || e.shiftKey) {
        // Right-drag or Shift+drag orbits 3D map
        this.map3DYaw -= dx * 0.006;
        this.map3DPitch = Math.max(0.35, Math.min(1.42, this.map3DPitch + dy * 0.005));
      } else {
        // Left-drag pans 3D map smoothly relative to yaw
        const scale = this.map3DDist * 0.0018;
        const cosY = Math.cos(this.map3DYaw);
        const sinY = Math.sin(this.map3DYaw);
        this.map3DTarget.x -= (dx * cosY + dy * sinY) * scale;
        this.map3DTarget.z -= (-dx * sinY + dy * cosY) * scale;
      }
      return;
    }

    if (this.photoMode === "selfie") {
      this.photoYaw -= dx * 0.0055;
      this.photoPitch = Math.max(-0.25, Math.min(1.15, this.photoPitch + dy * 0.0045));
      return;
    }

    // Rear camera or non-locked drag: rotate view smoothly matching mouse direction
    this.localRotY -= dx * 0.005;
    this.fpPitch = Math.max(-1.05, Math.min(1.05, this.fpPitch - dy * 0.0042));
  };

  private onMouseUp = () => {
    this.isDragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.map3DMode) {
      this.map3DDist = Math.max(24, Math.min(155, this.map3DDist + e.deltaY * 0.06));
      return;
    }
    if (this.photoMode === "off") return;
    this.photoDistance = Math.max(1.15, Math.min(10.0, this.photoDistance + e.deltaY * 0.004));
  };

  private onTouchStart = (e: TouchEvent) => {
    if (this.modalOpen && !this.map3DMode) return;
    if (this.touchLookId === null && e.changedTouches.length > 0) {
      const t = e.changedTouches[0];
      this.touchLookId = t.identifier;
      this.lastTouchX = t.clientX;
      this.lastTouchY = t.clientY;
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    if (this.touchLookId === null) return;
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.touchLookId) {
        const dx = t.clientX - this.lastTouchX;
        const dy = t.clientY - this.lastTouchY;
        this.lastTouchX = t.clientX;
        this.lastTouchY = t.clientY;

        if (this.map3DMode) {
          const scale = this.map3DDist * 0.0022;
          const cosY = Math.cos(this.map3DYaw);
          const sinY = Math.sin(this.map3DYaw);
          this.map3DTarget.x -= (dx * cosY + dy * sinY) * scale;
          this.map3DTarget.z -= (-dx * sinY + dy * cosY) * scale;
        } else if (this.photoMode === "selfie") {
          this.photoYaw -= dx * 0.0065;
          this.photoPitch = Math.max(-0.25, Math.min(1.15, this.photoPitch + dy * 0.005));
        } else {
          this.localRotY -= dx * 0.0055;
          this.fpPitch = Math.max(-1.05, Math.min(1.05, this.fpPitch - dy * 0.0046));
        }
        break;
      }
    }
  };

  private onTouchEnd = (e: TouchEvent) => {
    if (this.touchLookId === null) return;
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.touchLookId) {
        this.touchLookId = null;
        break;
      }
    }
  };

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onResize = () => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    const profile = QUALITY_PROFILES[this.graphicsQuality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.dprCap));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  private onVisibilityChange = () => {
    this.isPageHidden = document.hidden;
    if (this.isPageHidden) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    } else if (!this.disposed && this.rafId === 0) {
      this.clock.getDelta();
      this.animate();
    }
  };

  private bindInputEvents(): void {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("resize", this.onResize);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("mousemove", this.onMouseMove);
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.canvas.addEventListener("mousedown", this.onMouseDown);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: true });
    this.canvas.addEventListener("contextmenu", this.onContextMenu);
    this.canvas.addEventListener("touchstart", this.onTouchStart, { passive: true });
    this.canvas.addEventListener("touchmove", this.onTouchMove, { passive: true });
    this.canvas.addEventListener("touchend", this.onTouchEnd, { passive: true });
    this.canvas.addEventListener("touchcancel", this.onTouchEnd, { passive: true });
  }

  private detectFootstepSurface(): FootstepSurface {
    const z = this.lastZone || "";
    if (z.includes("和室")) return "tatami";
    if (z.includes("操场")) return "track";
    if (z.includes("中庭") || z.includes("走廊") || z.includes("大厅") || z.includes("WC") || z.includes("连廊")) {
      return "stone";
    }
    if (this.isIndoors) return "wood";
    if (z.includes("道路") || z.includes("停车")) return "asphalt";
    return "grass";
  }

  private updateLocalMovement(dt: number): void {
    const localAv = this.avatars.get(this.localQq);
    if (!localAv) return;

    const canMove =
      !this.isTypingInInput() &&
      !this.modalOpen &&
      !this.map3DMode &&
      !this.isSeated &&
      this.photoMode !== "selfie";

    // Both WASD and Arrow keys move relative to character's own facing (no arrow-key turning!)
    let moveForward = 0;
    let moveRight = 0;
    if (canMove) {
      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) moveForward += 1;
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) moveForward -= 1;
      if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) moveRight -= 1;
      if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) moveRight += 1;
    }

    const isMoving = moveForward !== 0 || moveRight !== 0;
    const isRunning = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
    const initZone = this.nav
      ? this.nav.getZoneAt(this.localPos.x, this.localPos.z, this.localPos.y)
      : { groundY: 0.05, floor: 1, isIndoors: false, zoneLabel: "" };
    let groundY =
      !isMoving && this.seatedY !== null ? this.seatedY : initZone.groundY;
    this.currentFloor = initZone.floor;
    this.isIndoors = initZone.isIndoors;

    const prevPosX = this.localPos.x;
    const prevPosZ = this.localPos.z;
    if (isMoving) {
      this.manualPose = null;
      this.standUpFromChair();

      // Forward = (sin(rotY), cos(rotY)); Left = (cos(rotY), -sin(rotY)); Right = (-cos(rotY), sin(rotY))
      const fwdX = Math.sin(this.localRotY);
      const fwdZ = Math.cos(this.localRotY);
      const rightX = -Math.cos(this.localRotY);
      const rightZ = Math.sin(this.localRotY);

      let dirX = fwdX * moveForward + rightX * moveRight;
      let dirZ = fwdZ * moveForward + rightZ * moveRight;
      const len = Math.hypot(dirX, dirZ) || 1;
      dirX /= len;
      dirZ /= len;

      const baseSpeed = isRunning && moveForward > 0 ? 5.6 : 3.2;
      const nextX = this.localPos.x + dirX * baseSpeed * dt;
      const nextZ = this.localPos.z + dirZ * baseSpeed * dt;

      if (this.nav) {
        const res = this.nav.resolveMove(
          this.localPos.x,
          this.localPos.z,
          nextX,
          nextZ,
          this.localPos.y,
        );
        this.localPos.x = res.x;
        this.localPos.z = res.z;
        groundY = res.y;
        this.currentFloor = res.floor;
        this.isIndoors = res.isIndoors;
        this.syncPrecipitationVisibility();
        if (res.zoneLabel !== this.lastZone) {
          this.lastZone = res.zoneLabel;
          this.callbacks.onZoneChange(res.zoneLabel);
        }
        this.checkDecoratableRoom();
        if (res.blockedReason && Date.now() - this.lastBlockedToastAt > 1600) {
          this.lastBlockedToastAt = Date.now();
          this.callbacks.onLockedNotice(res.blockedReason);
        }
      } else {
        this.localPos.x = nextX;
        this.localPos.z = nextZ;
      }
    }

    if (!this.isGrounded) {
      this.verticalVel -= 14.0 * dt;
      this.localPos.y += this.verticalVel * dt;
      if (this.localPos.y <= groundY) {
        if (this.verticalVel < -1.5) {
          if (this.headBobEnabled) {
            this.landingDip = Math.min(0.085, Math.abs(this.verticalVel) * 0.014);
          }
          this.ambientAudio.playLanding(this.detectFootstepSurface(), this.verticalVel);
        }
        this.localPos.y = groundY;
        this.verticalVel = 0;
        this.isGrounded = true;
      }
    } else {
      this.localPos.y += (groundY - this.localPos.y) * Math.min(1, dt * 15);
    }

    const movedStepDist = Math.hypot(this.localPos.x - prevPosX, this.localPos.z - prevPosZ);
    this.ambientAudio.tickMovement(
      movedStepDist,
      isRunning && moveForward > 0,
      this.isGrounded,
      this.detectFootstepSurface(),
    );

    // Subtle natural first-person walking/running head-bob locked to real footstep stride cadence
    const isRunningFwd = isRunning && moveForward > 0;
    if (
      this.headBobEnabled &&
      isMoving &&
      movedStepDist > 0.0005 &&
      this.isGrounded &&
      this.photoMode === "off" &&
      !this.decorMode &&
      !this.map3DMode &&
      !this.instrumentMode
    ) {
      const stride = isRunningFwd ? 1.65 : 1.25;
      const targetAmp = isRunningFwd ? 0.038 : 0.022;
      this.headBobPhase += (movedStepDist / stride) * Math.PI * 2;
      this.headBobAmp += (targetAmp - this.headBobAmp) * Math.min(1, dt * 12);
    } else {
      this.headBobAmp += (0 - this.headBobAmp) * Math.min(1, dt * 12);
    }
    this.landingDip += (0 - this.landingDip) * Math.min(1, dt * 11);

    if (!this.isGrounded) {
      this.setLocalAction("Act_Jump");
    } else if (isMoving) {
      this.setLocalAction(isRunning && moveForward > 0 ? "Act_Run" : "Act_Walk");
    } else if (this.manualPose) {
      this.setLocalAction(this.manualPose);
    } else {
      this.setLocalAction("Act_Idle");
    }

    localAv.root.position.copy(this.localPos);
    // Keep seated/lying body cleanly aligned with the chair or bed while camera looks around freely
    localAv.root.rotation.y =
      this.isSeated && this.seatedBodyRotY !== null ? this.seatedBodyRotY : this.localRotY;

    // Smooth smartphone pull-out focus ease
    this.phoneFocusLerp += (this.phoneOpenTarget - this.phoneFocusLerp) * Math.min(1, dt * 9);

    // ==================== Camera Placement (Decor 90° Top-Down / Instrument Stage / 3D Map / Photo / First-Person) ====================
    if (this.decorMode) {
      this.camera.up.set(-Math.sin(this.decorYaw), 0, -Math.cos(this.decorYaw));
      this.camera.position.lerp(
        this.tmpVecA.set(this.decorTarget.x, this.decorTarget.y + this.decorDist, this.decorTarget.z),
        1 - Math.exp(-14 * dt),
      );
      this.camera.lookAt(this.decorTarget);
    } else if (this.instrumentMode) {
      this.camera.up.set(0, 1, 0);
      this.camera.position.lerp(this.instrumentCamPos, 1 - Math.exp(-10 * dt));
      this.camera.lookAt(this.instrumentCamTarget);
    } else if (this.map3DMode) {
      const cx =
        this.map3DTarget.x +
        Math.sin(this.map3DYaw) * Math.cos(this.map3DPitch) * this.map3DDist;
      const cy = this.map3DTarget.y + Math.sin(this.map3DPitch) * this.map3DDist;
      const cz =
        this.map3DTarget.z +
        Math.cos(this.map3DYaw) * Math.cos(this.map3DPitch) * this.map3DDist;
      this.camera.position.lerp(this.tmpVecA.set(cx, cy, cz), 1 - Math.exp(-10 * dt));
      this.camera.lookAt(this.map3DTarget);
    } else if (this.photoMode === "tripod") {
      this.camera.position.lerp(this.tripodPos, 1 - Math.exp(-16 * dt));
      this.camera.lookAt(this.tripodLookAt);
    } else if (this.photoMode === "selfie") {
      const lookTarget = this.tmpVecA.set(
        this.localPos.x,
        this.localPos.y + 1.38 + this.photoHeightOffset,
        this.localPos.z,
      );
      const camX =
        lookTarget.x + Math.sin(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDistance;
      const camY = lookTarget.y + Math.sin(this.photoPitch) * this.photoDistance;
      const camZ =
        lookTarget.z + Math.cos(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDistance;
      this.camera.position.lerp(
        this.tmpVecB.set(camX, Math.max(groundY + 0.35, camY), camZ),
        1 - Math.exp(-16 * dt),
      );
      this.camera.lookAt(lookTarget);
    } else {
      // Pure First-Person View OR Rear Phone Camera (shoot forward!)
      const isLying = this.currentAction === "Act_Lie";
      const baseEye = isLying ? 0.50 : this.currentAction === "Act_Sit" ? 1.18 : 1.56;
      // When lying down, shift eye from feet origin toward pillow/head along -forward(bodyRot)
      const lieRot = this.seatedBodyRotY ?? this.localRotY;
      const lieHeadOffset = isLying ? 1.15 : 0;
      const bobY =
        this.photoMode === "off" && this.headBobEnabled
          ? Math.sin(this.headBobPhase) * this.headBobAmp - this.landingDip
          : 0;
      const bobSide =
        this.photoMode === "off" && this.headBobEnabled
          ? Math.cos(this.headBobPhase * 0.5) * this.headBobAmp * 0.45
          : 0;
      const eye = this.tmpVecA.set(
        this.localPos.x - Math.sin(lieRot) * lieHeadOffset - Math.cos(this.localRotY) * bobSide,
        this.localPos.y +
          baseEye +
          bobY +
          (this.photoMode === "rear" ? this.photoHeightOffset : 0) -
          this.phoneFocusLerp * 0.08,
        this.localPos.z - Math.cos(lieRot) * lieHeadOffset + Math.sin(this.localRotY) * bobSide,
      );
      this.camera.position.copy(eye);
      const pitchWithPhone = this.fpPitch - this.phoneFocusLerp * 0.24;
      const cosP = Math.cos(pitchWithPhone);
      const lookAt = this.tmpVecB.set(
        eye.x + Math.sin(this.localRotY) * cosP * 5,
        eye.y + Math.sin(pitchWithPhone) * 5,
        eye.z + Math.cos(this.localRotY) * cosP * 5,
      );
      this.camera.lookAt(lookAt);
    }

    // Detect nearby non-seat action spot ([E]) AND seat/bed spot ([R]) independently so
    // seated players can interact with desktop items via [E] OR stand up via [R]!
    if (this.interactables) {
      const { actionSpot, seatSpot } = this.interactables.findNearestSpots(this.localPos);
      if (this.callbacks.onNearbyInteractChange) {
        const aid = actionSpot?.id || "";
        const alabel = actionSpot?.label || "";
        if (aid !== this.lastSpotId || alabel !== this.lastSpotLabel) {
          this.lastSpotId = aid;
          this.lastSpotLabel = alabel;
          this.callbacks.onNearbyInteractChange(actionSpot);
        }
      }
      if (this.callbacks.onNearbySeatChange) {
        const activeSeat: CampusInteractSpot | null = this.isSeated
          ? {
              id: "__stand_up__",
              kind: "seat",
              label: "起身",
              pos: this.localPos.clone(),
              radius: 1.5,
            }
          : seatSpot;
        const sid = activeSeat?.id || "";
        const slabel = activeSeat?.label || "";
        if (sid !== this.lastSeatId || slabel !== this.lastSeatLabel) {
          this.lastSeatId = sid;
          this.lastSeatLabel = slabel;
          this.callbacks.onNearbySeatChange(activeSeat);
        }
      }
    }

    if (this.callbacks.onNearbyPeerChange) {
      let nearPeer: NearbyPeerInfo | null = null;
      let bestDist = 2.8;
      for (const [qq, av] of this.avatars.entries()) {
        if (qq === this.localQq) continue;
        if (Math.abs(av.root.position.y - this.localPos.y) > 1.75) continue;
        const d = Math.hypot(
          av.root.position.x - this.localPos.x,
          av.root.position.z - this.localPos.z,
        );
        if (d < bestDist) {
          bestDist = d;
          nearPeer = {
            qq,
            nickname: av.nickname,
            charName: av.charName,
            isNpc: this.npcSnapshots.has(qq),
          };
        }
      }
      const pKey = nearPeer?.qq || "";
      if (pKey !== this.lastPeerQq) {
        this.lastPeerQq = pKey;
        this.callbacks.onNearbyPeerChange(nearPeer);
      }
    }

    // Discussion 01: Nearby standing Alumni NPCs gently face the camera & smile during Photo Mode for group shots
    if (this.npcSnapshots.size > 0) {
      for (const [npcId, npc] of this.npcSnapshots.entries()) {
        if (this.npcRevertTimers.has(npcId)) continue;
        const av = this.avatars.get(npcId);
        if (!av) continue;
        const dist = Math.hypot(
          av.root.position.x - this.localPos.x,
          av.root.position.z - this.localPos.z,
        );
        const sameFloor = Math.abs(av.root.position.y - this.localPos.y) < 1.8;
        if (this.photoMode !== "off" && sameFloor && dist < 6.5) {
          if (npc.action !== "Act_Sit") {
            av.targetRotY = Math.atan2(
              this.camera.position.x - av.root.position.x,
              this.camera.position.z - av.root.position.z,
            );
          }
          av.setExpression("Smile");
        } else {
          av.targetRotY = npc.rotY;
          av.setExpression(npc.expr);
        }
      }
    }

    this.syncAccumulator += dt;
    if (this.syncAccumulator >= 1 / 15) {
      this.syncAccumulator = 0;
      const bodyRot = this.isSeated && this.seatedBodyRotY !== null ? this.seatedBodyRotY : this.localRotY;
      this.callbacks.onLocalStateEmit(
        [this.localPos.x, this.localPos.y, this.localPos.z],
        bodyRot,
        this.currentAction,
        this.currentExpr,
      );
    }
  }

  private updateWcMirror(): void {
    const refl = this.wcMirrorReflector;
    if (!refl || this.wcMirrorsMeta.length === 0) return;

    // Only activate the single reusable planar Reflector when the player is inside a WC near a sink
    if (this.map3DMode || this.decorMode || !this.lastZone.includes("WC")) {
      refl.visible = false;
      return;
    }

    let best: WcMirrorMeta | null = null;
    let bestDistSq = 6.5 * 6.5;
    for (let i = 0; i < this.wcMirrorsMeta.length; i++) {
      const m = this.wcMirrorsMeta[i];
      if (m.floor !== this.currentFloor) continue;
      const dx = m.pos[0] - this.localPos.x;
      const dz = m.pos[2] - this.localPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = m;
      }
    }

    if (!best) {
      refl.visible = false;
      return;
    }

    const key = `${best.floor}_${best.pos[0]}_${best.pos[2]}`;
    if (key !== this.activeWcMirrorKey) {
      this.activeWcMirrorKey = key;
      refl.position.set(best.pos[0], best.pos[1], best.pos[2]);
      refl.rotation.set(0, best.rotY, 0);
    }
    refl.visible = true;
  }

  private updatePrecipitation(dt: number): void {
    if (this.rainLines && this.rainLines.visible) {
      const attr = this.rainLines.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const fall = 18 * dt;
      for (let i = 0; i < this.rainCount; i++) {
        const idx = i * 6;
        arr[idx + 1] -= fall;
        arr[idx + 4] -= fall;
        if (arr[idx + 1] < 0) {
          const ny = 18 + Math.random() * 4;
          arr[idx + 1] = ny;
          arr[idx + 4] = ny - 0.55;
        }
      }
      attr.needsUpdate = true;
      this.rainLines.position.set(this.localPos.x, this.localPos.y, this.localPos.z);
    }

    if (this.snowPoints && this.snowPoints.visible) {
      const attr = this.snowPoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const fall = 1.8 * dt;
      for (let i = 0; i < this.snowCount; i++) {
        const idx = i * 3;
        arr[idx] += Math.sin(this.elapsedSec * 0.9 + i) * 0.35 * dt;
        arr[idx + 1] -= fall;
        if (arr[idx + 1] < 0) {
          arr[idx + 1] = 18 + Math.random() * 3;
        }
      }
      attr.needsUpdate = true;
      this.snowPoints.position.set(this.localPos.x, this.localPos.y, this.localPos.z);
    }
  }

  private animate = (nowMs = performance.now()) => {
    if (this.disposed || this.isPageHidden) {
      this.rafId = 0;
      return;
    }
    this.rafId = requestAnimationFrame(this.animate);

    // Configurable FPS cap (e.g. 30 / 60 / 120 FPS; 0 = unlimited / native refresh rate)
    if (this.targetFps > 0 && this.lastFrameTimestamp > 0) {
      const minIntervalMs = 1000 / this.targetFps - 1.5;
      if (nowMs - this.lastFrameTimestamp < minIntervalMs) {
        return;
      }
    }
    const frameStartMs = performance.now();
    this.lastFrameTimestamp = nowMs;

    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsedSec += dt;

    this.fpsFrames += 1;
    this.fpsAccum += dt;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    this.updateLocalMovement(dt);

    // Throttle astronomical sun calculation to 2 Hz (solar elevation moves ~0.004 deg/s)
    if (this.elapsedSec - this.lastSunStateSec >= 0.5) {
      this.lastSunStateSec = this.elapsedSec;
      this.cachedSunState = computeTohokuSunState(new Date());
    }
    const sunState = this.cachedSunState;
    const lightmapsReady = this.lightmaps.isReady();
    this.lightmaps.setNightFactor(sunState.nightFactor);
    this.baseExposure = this.atmosphere.update({
      elapsedSec: this.elapsedSec,
      sunState,
      weather: this.currentWeather,
      cloudCover: this.cloudCover,
      playerPos: this.localPos,
      playerFloor: this.currentFloor,
      isIndoors: this.isIndoors,
      cameraPos: this.camera.position,
      sunLight: this.sunLight,
      hemiLight: this.hemiLight,
      ambientLight: this.ambientLight,
      scene: this.scene,
      lightmapsReady,
      shadowsEnabled: this.renderer.shadowMap.enabled,
      manageSunTransform: true,
    });
    // Subtle eye-adaptation auto-exposure when stepping between sunlit outdoors and shaded interiors
    const targetIndoorBoost = this.isIndoors ? 0.05 * sunState.dayFactor : 0;
    this.indoorExposureBoost += (targetIndoorBoost - this.indoorExposureBoost) * Math.min(1, dt * 3.5);
    this.renderer.toneMappingExposure =
      (this.baseExposure + this.indoorExposureBoost) * this.photoExposureScale;

    this.updatePrecipitation(dt);
    this.updateWcMirror();
    this.interactables?.update(dt, this.elapsedSec);

    // Update ambient coastal breeze, ocean surf, nature chirps & rain soundscape (4 Hz)
    if (this.elapsedSec - this.lastAmbientUpdateSec >= 0.25) {
      this.lastAmbientUpdateSec = this.elapsedSec;
      this.ambientAudio.updateEnvironment(
        this.elapsedSec,
        this.isIndoors,
        this.currentWeather,
        this.currentFloor === 4,
        sunState.nightFactor > 0.5,
      );
    }

    // Distance-based LOD swapping for distant tree chunks (4 Hz)
    if (this.treeLodPairs.length > 0 && this.elapsedSec - this.lastLodUpdateSec >= 0.25) {
      this.lastLodUpdateSec = this.elapsedSec;
      const cx = this.camera.position.x;
      const cy = this.camera.position.y;
      const cz = this.camera.position.z;
      for (let i = 0; i < this.treeLodPairs.length; i++) {
        const pair = this.treeLodPairs[i];
        const dx = pair.center.x - cx;
        const dy = pair.center.y - cy;
        const dz = pair.center.z - cz;
        const useLod1 = dx * dx + dy * dy + dz * dz > pair.switchDistSq;
        pair.lod0.visible = !useLod1;
        pair.lod1.visible = useLod1;
      }
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    let hasVisibleAvatars = false;
    for (const av of this.avatars.values()) {
      av.update(dt, this.camera, w, h);
      if (av.root.visible) hasVisibleAvatars = true;
    }

    // Player-centered, texel-snapped directional shadow scheduling:
    // - Keeps shadow texels tight (~4.3-4.9cm) around the player to eliminate Vogel-disk PCF
    //   shadow-acne banding & light leaks without re-rendering shadows every frame.
    this.updateSunShadowFrustum(this.atmosphere.activeLightDir, hasVisibleAvatars);

    this.renderer.render(this.scene, this.camera);
    this.lastRenderDrawCalls = this.renderer.info.render.calls;
    this.lastRenderTriangles = this.renderer.info.render.triangles;
    const cpuFrameMs = performance.now() - frameStartMs;
    this.smoothedFrameMs = this.smoothedFrameMs * 0.9 + cpuFrameMs * 0.1;
  };

  private updateSunShadowFrustum(
    lightDir: THREE.Vector3,
    hasVisibleAvatars: boolean,
  ): void {
    if (!this.renderer.shadowMap.enabled) {
      this.sunLight.target.position.copy(this.campusOverviewCenter);
      this.sunLight.position
        .copy(this.campusOverviewCenter)
        .addScaledVector(lightDir, 210);
      this.sunLight.updateMatrixWorld();
      this.sunLight.target.updateMatrixWorld();
      return;
    }

    const mode: "normal" | "decor" | "map3d" = this.map3DMode
      ? "map3d"
      : this.decorMode
        ? "decor"
        : "normal";

    let frustumHalf: number;
    let lightDist: number;
    let camNear: number;
    let camFar: number;
    let shadowRadius: number;
    let reanchorDistSq: number;
    let desiredAnchor: THREE.Vector3;

    if (mode === "map3d") {
      frustumHalf = 165;
      lightDist = 210;
      camNear = 20;
      camFar = 480;
      shadowRadius = 1.0;
      reanchorDistSq = 1;
      desiredAnchor = this.campusOverviewCenter;
    } else if (mode === "decor") {
      frustumHalf = 26;
      lightDist = 80;
      camNear = 10;
      camFar = 160;
      shadowRadius = 1.25;
      reanchorDistSq = 4;
      desiredAnchor = this.decorTarget;
    } else {
      frustumHalf = this.graphicsQuality === "high" ? 44 : 50;
      lightDist = 115;
      camNear = 10;
      camFar = 230;
      shadowRadius = 1.25;
      reanchorDistSq = 100; // Re-center once player walks > 10m from current anchor
      desiredAnchor = this.localPos;
    }

    const dx = desiredAnchor.x - this.shadowAnchor.x;
    const dy = desiredAnchor.y - this.shadowAnchor.y;
    const dz = desiredAnchor.z - this.shadowAnchor.z;
    const modeChanged = mode !== this.lastShadowMode;
    const anchorMoved =
      !this.shadowAnchorInitialized ||
      dx * dx + dz * dz >= reanchorDistSq ||
      Math.abs(dy) >= 2.5;
    const dirChanged = this.lastShadowDir.dot(lightDir) < 0.99998; // ~0.36 deg drift or sun<->moon switch
    const sinceShadow = this.elapsedSec - this.lastShadowUpdateSec;
    const doorsMoving = this.interactables?.hasActiveDoorMotion() ?? false;

    const needShadowRefresh =
      this.shadowDirty ||
      modeChanged ||
      anchorMoved ||
      dirChanged ||
      (doorsMoving && sinceShadow >= 0.05) ||
      (hasVisibleAvatars && sinceShadow >= 0.066) ||
      sinceShadow >= 10.0;

    if (!needShadowRefresh) return;

    if (modeChanged || anchorMoved || this.shadowDirty) {
      this.shadowAnchor.copy(desiredAnchor);
      this.shadowAnchorInitialized = true;
    }
    this.lastShadowMode = mode;
    this.lastShadowDir.copy(lightDir);

    const cam = this.sunLight.shadow.camera;
    if (
      this.lastShadowFrustumHalf !== frustumHalf ||
      cam.near !== camNear ||
      cam.far !== camFar
    ) {
      cam.left = -frustumHalf;
      cam.right = frustumHalf;
      cam.top = frustumHalf;
      cam.bottom = -frustumHalf;
      cam.near = camNear;
      cam.far = camFar;
      cam.updateProjectionMatrix();
      this.lastShadowFrustumHalf = frustumHalf;
    }

    const mapSize = Math.max(512, this.sunLight.shadow.mapSize.x);
    const texelSize = (frustumHalf * 2) / mapSize;
    this.sunLight.shadow.radius = shadowRadius;
    // Guarantee normalBias >= (0.95 * radius + 0.5) * texelSize so Three.js 0.187 Vogel-disk PCF
    // never self-shadows flat floors at any solar elevation, while staying < 0.15m interior walls.
    if (mode === "map3d") {
      this.sunLight.shadow.normalBias = Math.min(
        0.28,
        texelSize * (0.95 * shadowRadius + 0.55),
      );
      this.sunLight.shadow.bias = -0.00012;
    } else {
      this.sunLight.shadow.normalBias =
        texelSize * (0.95 * shadowRadius + 0.62);
      this.sunLight.shadow.bias = -0.0001;
    }

    // Texel-snap shadow target in light-camera basis to prevent sub-texel swimming when re-anchoring
    const worldUp =
      Math.abs(lightDir.y) > 0.99 ? this.tmpShadowAltUp : this.tmpShadowWorldUp;
    this.tmpShadowRight.crossVectors(worldUp, lightDir).normalize();
    this.tmpShadowUp.crossVectors(lightDir, this.tmpShadowRight).normalize();

    const projR = this.shadowAnchor.dot(this.tmpShadowRight);
    const projU = this.shadowAnchor.dot(this.tmpShadowUp);
    const projD = this.shadowAnchor.dot(lightDir);
    const snapR = Math.round(projR / texelSize) * texelSize;
    const snapU = Math.round(projU / texelSize) * texelSize;

    this.sunLight.target.position
      .set(0, 0, 0)
      .addScaledVector(this.tmpShadowRight, snapR)
      .addScaledVector(this.tmpShadowUp, snapU)
      .addScaledVector(lightDir, projD);
    this.sunLight.position
      .copy(this.sunLight.target.position)
      .addScaledVector(lightDir, lightDist);
    this.sunLight.updateMatrixWorld();
    this.sunLight.target.updateMatrixWorld();

    this.renderer.shadowMap.needsUpdate = true;
    this.shadowDirty = false;
    this.lastShadowUpdateSec = this.elapsedSec;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    if (this.weatherRefreshTimer !== null) clearInterval(this.weatherRefreshTimer);
    if (this.dracoLoader) {
      this.dracoLoader.dispose();
      this.dracoLoader = null;
    }
    this.interactables?.dispose();
    this.ambientAudio.dispose();
    this.lightmaps.dispose();
    if (this.rainLines) {
      this.rainLines.geometry.dispose();
      (this.rainLines.material as THREE.Material).dispose();
      this.rainLines = null;
    }
    if (this.snowPoints) {
      this.snowPoints.geometry.dispose();
      (this.snowPoints.material as THREE.Material).dispose();
      this.snowPoints = null;
    }
    if (this.campusRoot) {
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      this.campusRoot.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const m = obj as THREE.Mesh;
        if (m.geometry && !disposedGeos.has(m.geometry)) {
          disposedGeos.add(m.geometry);
          m.geometry.dispose();
        }
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat && !disposedMats.has(mat)) {
            disposedMats.add(mat);
            const std = mat as THREE.MeshStandardMaterial;
            std.map?.dispose();
            std.normalMap?.dispose();
            std.roughnessMap?.dispose();
            std.metalnessMap?.dispose();
            std.aoMap?.dispose();
            mat.dispose();
          }
        }
      });
      this.campusRoot = null;
    }
    if (this.wcMirrorReflector) {
      this.wcMirrorReflector.geometry.dispose();
      this.wcMirrorReflector.dispose();
      this.wcMirrorReflector = null;
    }
    this.atmosphere.dispose();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    document.removeEventListener("pointerlockchange", this.onPointerLockChange);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.releasePointerLock();
    if (this.actionRevertTimer !== null) clearTimeout(this.actionRevertTimer);
    if (this.exprRevertTimer !== null) clearTimeout(this.exprRevertTimer);
    this.canvas.removeEventListener("mousedown", this.onMouseDown);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
    this.canvas.removeEventListener("touchstart", this.onTouchStart);
    this.canvas.removeEventListener("touchmove", this.onTouchMove);
    this.canvas.removeEventListener("touchend", this.onTouchEnd);
    this.canvas.removeEventListener("touchcancel", this.onTouchEnd);
    for (const av of this.avatars.values()) av.dispose();
    this.avatars.clear();
    this.renderer.dispose();
  }
}
