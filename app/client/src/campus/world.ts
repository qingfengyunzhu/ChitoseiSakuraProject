import * as THREE from "three";
import { WebGPURenderer } from "three/webgpu";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import type { PhotoWallEntry } from "../bbs/api";
import type {
  ActionName,
  BlackboardData,
  CampusMeta,
  ExpressionName,
  PairEmoteType,
  PlayerSnapshot,
  TimePreset,
  WeatherType,
} from "../types";
import { CharacterAvatar } from "./avatar";
import { CampusNavigation } from "./collision";
import { CampusVisibilityCuller } from "./culling";
import { optimizeCampusScene } from "./instancing";
import { CampusInteractables, type CampusInteractSpot } from "./interactables";
import { CampusLightmapSystem } from "./lightmapSystem";
import {
  TohokuAtmosphereController,
  computeTohokuSunState,
  fetchTohokuLiveWeather,
} from "./skyAndLighting";

export type PhotoModeType = "off" | "rear" | "selfie" | "tripod";

export interface NearbyPeerInfo {
  qq: string;
  nickname: string;
  charName: string;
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
  onNearbyPeerChange?: (peer: NearbyPeerInfo | null) => void;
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

  private readonly renderer: WebGPURenderer;
  private rendererReady = false;
  private readonly rendererInitPromise: Promise<void>;
  private backendName: "WebGPU" | "WebGL2" = "WebGPU";
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly gltfLoader: GLTFLoader;
  private culler: CampusVisibilityCuller | null = null;

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private ambientLight!: THREE.AmbientLight;
  private atmosphere!: TohokuAtmosphereController;

  private rainLines: THREE.LineSegments | null = null;
  private snowPoints: THREE.Points | null = null;
  private currentWeather: WeatherType = "clear";
  private cloudCover = 0.28;
  private readonly rainCount = 900;
  private readonly snowCount = 750;
  private weatherRefreshTimer: number | null = null;

  private nav: CampusNavigation | null = null;
  private interactables: CampusInteractables | null = null;
  private avatars = new Map<string, CharacterAvatar>();
  private readonly remoteShadowPos = new Map<string, THREE.Vector3>();
  private localQq = "";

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
  private seatedChairId: string | null = null;
  private seatedStandPos: THREE.Vector3 | null = null;
  private seatedY: number | null = null;
  private isPointerLocked = false;

  private lastZone = "";
  private lastBlockedToastAt = 0;
  private lastSpotId = "";
  private lastSpotLabel = "";
  private lastPeerQq = "";
  private syncAccumulator = 0;
  private clock = new THREE.Clock();
  private elapsedSec = 0;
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
  private readonly lightmapSystem = new CampusLightmapSystem();
  private timeOverrideHour: number | null = null;
  private fpsSmoothed = 60;
  private frameMsSmoothed = 16.6;
  private lastNightFactor = 0;
  private lastJstHour = 12;
  private optInstancedMeshes = 0;
  private optStaticMeshes = 0;
  private perfHudEl: HTMLDivElement | null = null;
  private perfHudVisible = false;
  private lastPerfHudAt = 0;
  private cameraSensitivity = 1.0;
  private pendingUrlTp: [number, number, number, number | undefined] | null = null;
  private readonly tmpCamTarget = new THREE.Vector3();
  private readonly tmpLookTarget = new THREE.Vector3();
  private readonly tmpEye = new THREE.Vector3();
  private readonly tmpLookAt = new THREE.Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    nameplateLayer: HTMLElement,
    callbacks: WorldCallbacks,
  ) {
    this.canvas = canvas;
    this.nameplateLayer = nameplateLayer;
    this.callbacks = callbacks;

    const params = new URLSearchParams(window.location.search);
    const forceWebGL = params.get("backend") === "webgl";

    this.renderer = new WebGPURenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      forceWebGL,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.baseExposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.camera = new THREE.PerspectiveCamera(
      64,
      window.innerWidth / window.innerHeight,
      0.1,
      2600,
    );

    const draco = new DRACOLoader();
    draco.setDecoderPath("/draco/");
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(draco);

    this.setupLights();
    this.atmosphere = new TohokuAtmosphereController(this.scene);
    this.setupRainSystem();
    this.setupSnowSystem();
    this.startLiveWeatherSync();
    this.bindInputEvents();
    this.installPerfDebugHandle();
    this.rendererInitPromise = this.initRendererBackend();
  }

  private async initRendererBackend(): Promise<void> {
    await this.renderer.init();
    if (this.disposed) return;
    const isWebGPU = Boolean(
      (this.renderer.backend as { isWebGPUBackend?: boolean } | undefined)?.isWebGPUBackend,
    );
    this.backendName = isWebGPU ? "WebGPU" : "WebGL2";
    this.rendererReady = true;
    console.info(`[CampusWorld] Renderer initialized on ${this.backendName} backend.`);
    await this.renderer.setAnimationLoop(this.animate);
  }

  private getPerfSnapshot() {
    const cull = this.culler?.stats;
    return {
      backend: this.backendName,
      fps: Math.round(this.fpsSmoothed * 10) / 10,
      frameMs: Math.round(this.frameMsSmoothed * 100) / 100,
      drawCalls: this.renderer.info.render.drawCalls,
      triangles: Math.round(this.renderer.info.render.triangles),
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      instancedMeshes: this.optInstancedMeshes,
      staticMeshes: this.optStaticMeshes,
      staticChunksVisible: cull?.visibleStaticChunks ?? this.optStaticMeshes,
      staticChunksTotal: cull?.totalStaticChunks ?? this.optStaticMeshes,
      instancedVisible: cull?.visibleInstances ?? 0,
      instancedTotal: cull?.totalInstances ?? 0,
      cullTrisVisible: cull?.visibleTrackedTris ?? 0,
      cullTrisTotal: cull?.totalTrackedTris ?? 0,
      culledRatio: Math.round((cull?.culledRatio ?? 0) * 1000) / 1000,
      shadowPass: this.atmosphere?.isShadowPassActive() ?? false,
      lightmapsLoaded: `${this.lightmapSystem.loadedAtlases}/${this.lightmapSystem.totalAtlases}`,
      probeLoaded: this.lightmapSystem.probeLoaded,
      nightFactor: Math.round(this.lastNightFactor * 1000) / 1000,
      jstHour: Math.round(this.lastJstHour * 100) / 100,
    };
  }

  setPerfHudVisible(visible: boolean): void {
    this.togglePerfHud(visible);
  }

  setCameraSensitivity(multiplier: number): void {
    this.cameraSensitivity = Math.max(0.35, Math.min(2.5, multiplier));
  }

  setGraphicsQuality(quality: "low" | "medium" | "high" | "ultra"): void {
    const dpr = window.devicePixelRatio || 1;
    const cap =
      quality === "low" ? 1.0 : quality === "medium" ? 1.25 : quality === "high" ? 1.65 : 2.0;
    this.renderer.setPixelRatio(Math.min(dpr, cap));
    this.renderer.shadowMap.enabled = quality !== "low";
    this.atmosphere?.invalidateShadows();
  }

  private togglePerfHud(force?: boolean): void {
    const next = force !== undefined ? force : !this.perfHudVisible;
    this.perfHudVisible = next;
    if (next && !this.perfHudEl) {
      const el = document.createElement("div");
      el.id = "campus-perf-hud";
      el.style.cssText =
        "position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:9999;" +
        "pointer-events:none;font:12px/1.4 ui-monospace,Consolas,monospace;" +
        "color:#eaf6ff;background:rgba(10,16,28,0.78);border:1px solid rgba(140,200,255,0.28);" +
        "border-radius:8px;padding:6px 10px;backdrop-filter:blur(6px);white-space:nowrap;";
      document.body.appendChild(el);
      this.perfHudEl = el;
    }
    if (this.perfHudEl) {
      this.perfHudEl.style.display = next ? "block" : "none";
    }
  }

  private readonly onPerfKeyDown = (e: KeyboardEvent): void => {
    if (e.code === "F3") {
      e.preventDefault();
      this.togglePerfHud();
    }
  };

  private installPerfDebugHandle(): void {
    const params = new URLSearchParams(window.location.search);
    const hourParam = params.get("hour");
    if (hourParam !== null && hourParam.trim() !== "") {
      const h = Number(hourParam);
      if (Number.isFinite(h)) this.timeOverrideHour = h;
    }
    const tpParam = params.get("tp");
    if (tpParam) {
      const parts = tpParam.split(",").map((s) => Number(s.trim()));
      if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
        this.pendingUrlTp = [
          parts[0],
          parts[1],
          parts[2],
          Number.isFinite(parts[3]) ? parts[3] : undefined,
        ];
      }
    }
    if (params.get("perf") === "1") {
      this.togglePerfHud(true);
    }
    window.addEventListener("keydown", this.onPerfKeyDown);

    const win = window as unknown as Record<string, unknown>;
    win.__campusPerf = () => this.getPerfSnapshot();
    win.__campusSetTimeOverride = (hour: number | null) => {
      if (this.timeOverrideHour !== hour) {
        this.timeOverrideHour = hour;
        this.atmosphere?.invalidateShadows();
      }
    };
    win.__campusTeleport = (x: number, y: number, z: number, rotY?: number) => {
      this.teleportTo([x, y, z]);
      if (typeof rotY === "number") {
        this.localRotY = rotY;
      }
    };
  }

  private setupLights(): void {
    this.hemiLight = new THREE.HemisphereLight(0xeef6ff, 0x9b8672, 1.05);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(0xfff9f2, 0.36);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4e2, 2.05);
    this.sunLight.position.set(190, 150, -45);
    this.sunLight.castShadow = true;
    // Tight texel-snapped local frustum (38m indoors / 64m outdoors) with 5-tap Vogel-disk PCFShadowMap
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 64;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.radius = 2.0;
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.normalBias = 0.045;
    this.sunLight.shadow.autoUpdate = false;
    this.sunLight.shadow.needsUpdate = true;
    // Enable Layer 2 so the local player's first-person avatar STILL casts its real 3D shadow!
    this.sunLight.shadow.camera.layers.enable(2);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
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
      const changed =
        this.currentWeather !== live.weather || Math.abs(this.cloudCover - live.cloudCover) > 0.05;
      this.currentWeather = live.weather;
      this.cloudCover = live.cloudCover;
      this.syncPrecipitationVisibility();
      if (changed) {
        this.atmosphere?.invalidateShadows();
      }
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

  setWeather(weather: WeatherType): void {
    if (this.currentWeather !== weather) {
      this.currentWeather = weather;
      this.syncPrecipitationVisibility();
      this.atmosphere?.invalidateShadows();
    }
  }

  setTimePreset(_preset: TimePreset): void {
    // Real-time Tohoku (UTC+9) solar lighting governs the skybox & interior lamps continuously.
  }

  async loadCampus(): Promise<CampusMeta> {
    this.callbacks.onLoadProgress("正在初始化 WebGPU 引擎并加载校园数据...");
    const [, metaRes] = await Promise.all([
      this.rendererInitPromise,
      fetch(`/assets/campus_meta.json?v=${Date.now()}`),
      this.lightmapSystem.preloadVolumes(),
    ]);
    if (!metaRes.ok) {
      throw new Error("无法加载校园元数据 campus_meta.json");
    }
    const meta = (await metaRes.json()) as CampusMeta;
    if (this.disposed) return meta;
    this.nav = new CampusNavigation(meta);

    const maxAniso = Math.min(16, this.renderer.getMaxAnisotropy() || 8);

    this.callbacks.onLoadProgress("正在加载全三层「千岁樱学园」3D 校园...");
    const gltf = await this.gltfLoader.loadAsync("/assets/campus.glb?v=p12-webgpu");
    if (this.disposed) return meta;

    const optReport = optimizeCampusScene(gltf.scene, maxAniso);
    this.scene.add(gltf.scene);

    this.interactables = new CampusInteractables(meta);
    this.scene.add(this.interactables.group);

    this.callbacks.onLoadProgress("正在绑定 WebGPU 600 盏夜景光影体积与可见性剔除树...");
    await this.lightmapSystem.loadAndApply(
      optReport.staticMeshes,
      optReport.instancedMeshes,
      maxAniso,
    );
    if (this.disposed) return meta;
    this.lightmapSystem.attachProbeGridToObject(this.interactables.group);

    // Register lamp & glass materials AFTER lightmap material upgrade so references match active materials
    this.atmosphere.registerCampusLamps(
      meta.lamps || [],
      gltf.scene,
      meta.rooms || [],
      (x, z) => (this.nav ? this.nav.getZoneAt(x, z, 0.3).isIndoors : false),
    );

    // Build architectural 2D DDA + frustum + vertical slab + instanced culling system
    const culler = new CampusVisibilityCuller(meta, this.nav);
    for (const chunk of optReport.staticChunks) {
      culler.registerStaticChunk(chunk);
    }
    for (const pool of optReport.instancedPools) {
      culler.registerInstancedPool(pool);
    }
    this.interactables.registerWithCuller(culler);
    this.culler = culler;

    this.optInstancedMeshes =
      optReport.instancedMeshCount + this.interactables.getInstancedMeshes().length;
    this.optStaticMeshes = optReport.staticMeshCount;
    this.atmosphere.invalidateShadows();

    this.localPos.set(
      meta.default_spawn[0],
      meta.default_spawn[1],
      meta.default_spawn[2],
    );
    this.localRotY = Math.PI; // Face North toward the Taisho main building across the Courtyard
    if (this.pendingUrlTp) {
      this.localPos.set(this.pendingUrlTp[0], this.pendingUrlTp[1], this.pendingUrlTp[2]);
      if (typeof this.pendingUrlTp[3] === "number") {
        this.localRotY = this.pendingUrlTp[3];
      }
      this.pendingUrlTp = null;
    }
    const localAvatar = this.avatars.get(this.localQq);
    if (localAvatar) {
      localAvatar.root.position.copy(this.localPos);
      localAvatar.root.rotation.y = this.localRotY;
    }
    this.emitCurrentZone();
    this.callbacks.onReady(meta);
    return meta;
  }

  // ==================== Doors & Phase 3 Sync Helpers ====================
  setDoorOpen(doorId: string, open: boolean): void {
    this.nav?.setDoorOpen(doorId, open);
    this.interactables?.setDoorOpen(doorId, open);
    this.atmosphere?.invalidateShadows();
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

  sitAtSpot(spot: CampusInteractSpot): void {
    this.localPos.set(spot.pos.x, spot.pos.y, spot.pos.z);
    if (spot.seatRotY !== undefined) this.localRotY = spot.seatRotY;
    this.verticalVel = 0;
    this.isGrounded = true;
    const act = spot.seatAction || "Act_Sit";
    this.manualPose = act;
    this.seatedChairId = spot.chairId || null;
    this.seatedStandPos = spot.standPos ? spot.standPos.clone() : null;
    this.seatedY = spot.pos.y;
    this.nav?.setSeatedChairId(this.seatedChairId);
    this.setLocalAction(act);
    this.forceEmitState();
  }

  private standUpFromChair(): void {
    if (!this.seatedChairId && !this.seatedStandPos) return;
    if (this.seatedStandPos) {
      this.localPos.copy(this.seatedStandPos);
    }
    this.seatedChairId = null;
    this.seatedStandPos = null;
    this.seatedY = null;
    this.nav?.setSeatedChairId(null);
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
    this.remoteShadowPos.clear();

    this.spawnAvatar(self, true);
    for (const peer of peers) {
      this.spawnAvatar(peer, false);
    }
    this.atmosphere?.invalidateShadows();
    this.emitCurrentZone();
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
      (mat) => this.lightmapSystem.attachProbeGridToMaterial(mat),
    );
    // Pure First-Person: hide local body from main camera (Layer 0) while STILL casting real 3D shadows (Layer 2)!
    if (isLocal && this.photoMode === "off") {
      avatar.setFirstPersonShadowOnly(true);
    }
    this.scene.add(avatar.root);
    this.avatars.set(snapshot.qq, avatar);
    if (!isLocal) {
      this.remoteShadowPos.delete(snapshot.qq);
      this.atmosphere?.invalidateShadows();
    }
  }

  removeAvatar(qq: string): void {
    const av = this.avatars.get(qq);
    if (!av) return;
    this.scene.remove(av.root);
    av.dispose();
    this.avatars.delete(qq);
    this.remoteShadowPos.delete(qq);
    this.atmosphere?.invalidateShadows();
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

  projectWorldToScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(x, y, z);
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
      if (code === "Space" && this.isGrounded && !this.modalOpen && !this.map3DMode) {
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
    if (this.seatedChairId && action === "Act_Lie") {
      this.standUpFromChair();
    }
    this.manualPose = action;
    this.setLocalAction(action);
    this.forceEmitState();

    this.actionRevertTimer = window.setTimeout(() => {
      this.actionRevertTimer = null;
      if (this.manualPose === action) {
        this.manualPose = null;
        this.setLocalAction("Act_Idle");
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
    this.atmosphere?.invalidateShadows();
    const localAv = this.avatars.get(this.localQq);
    if (active) {
      this.releasePointerLock();
      this.keys.clear();
      this.map3DTarget.set(this.localPos.x, this.localPos.y, this.localPos.z);
      this.map3DDist = 68;
      this.map3DPitch = 0.9;
      this.nameplateLayer.style.display = "none";
      if (localAv) localAv.setFirstPersonShadowOnly(false);
    } else {
      this.nameplateLayer.style.display = this.photoMode === "off" ? "block" : "none";
      if (localAv && this.photoMode === "off") localAv.setFirstPersonShadowOnly(true);
    }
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
      if (this.isGrounded) {
        this.standUpFromChair();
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
    this.emitCurrentZone();
    this.atmosphere?.invalidateShadows();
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
      this.camera.fov = 64;
      this.camera.updateProjectionMatrix();
      this.photoHeightOffset = 0;
      this.photoExposureScale = 1.0;
      this.renderer.toneMappingExposure = this.baseExposure;
      this.nameplateLayer.style.display = "block";
      if (localAv) localAv.setFirstPersonShadowOnly(true);
      return;
    }

    this.releasePointerLock();
    this.nameplateLayer.style.display = "none";

    if (mode === "rear") {
      // Rear phone camera: look forward from handheld eye height while still casting own shadow
      if (localAv) localAv.setFirstPersonShadowOnly(true);
      this.photoHeightOffset = 0;
      this.camera.fov = 54;
      this.camera.updateProjectionMatrix();
    } else if (mode === "selfie") {
      // Front selfie camera: flip lens toward self & show character for posing
      if (localAv) localAv.setFirstPersonShadowOnly(false);
      this.photoYaw = this.localRotY;
      this.photoPitch = 0.14;
      this.photoDistance = 1.85;
      this.photoHeightOffset = 0.14;
      this.camera.fov = 44;
      this.camera.updateProjectionMatrix();
    } else if (mode === "tripod") {
      // Tripod camera: place camera slightly in front/back of player & let player walk into frame
      if (localAv) localAv.setFirstPersonShadowOnly(false);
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
    if (this.rendererReady) {
      this.renderer.render(this.scene, this.camera);
    }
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
    this.callbacks.onLocalStateEmit(
      [this.localPos.x, this.localPos.y, this.localPos.z],
      this.localRotY,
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
  }

  private isTypingInInput(): boolean {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName.toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select";
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.isTypingInInput() || this.modalOpen) return;
    const code = e.code;
    this.keys.add(code);
    if (code === "Space" && this.isGrounded) {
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
      const sens = this.cameraSensitivity;
      // Mouse moves left (dx < 0) -> localRotY increases -> view turns left!
      this.localRotY -= dx * 0.0026 * sens;
      this.fpPitch = Math.max(-1.05, Math.min(1.05, this.fpPitch - dy * 0.0024 * sens));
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
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  private bindInputEvents(): void {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("resize", this.onResize);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("mousemove", this.onMouseMove);
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
    this.canvas.addEventListener("mousedown", this.onMouseDown);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: true });
    this.canvas.addEventListener("contextmenu", this.onContextMenu);
    this.canvas.addEventListener("touchstart", this.onTouchStart, { passive: true });
    this.canvas.addEventListener("touchmove", this.onTouchMove, { passive: true });
    this.canvas.addEventListener("touchend", this.onTouchEnd, { passive: true });
    this.canvas.addEventListener("touchcancel", this.onTouchEnd, { passive: true });
  }

  private updateLocalMovement(dt: number): void {
    const localAv = this.avatars.get(this.localQq);
    if (!localAv) return;

    const canMove =
      !this.isTypingInInput() &&
      !this.modalOpen &&
      !this.map3DMode &&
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
        this.localPos.y = groundY;
        this.verticalVel = 0;
        this.isGrounded = true;
      }
    } else {
      this.localPos.y += (groundY - this.localPos.y) * Math.min(1, dt * 15);
    }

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
    localAv.root.rotation.y = this.localRotY;

    // Smooth smartphone pull-out focus ease
    this.phoneFocusLerp += (this.phoneOpenTarget - this.phoneFocusLerp) * Math.min(1, dt * 9);

    // ==================== Camera Placement (3D Map / Photo Modes / First-Person) ====================
    if (this.map3DMode) {
      const cx =
        this.map3DTarget.x +
        Math.sin(this.map3DYaw) * Math.cos(this.map3DPitch) * this.map3DDist;
      const cy = this.map3DTarget.y + Math.sin(this.map3DPitch) * this.map3DDist;
      const cz =
        this.map3DTarget.z +
        Math.cos(this.map3DYaw) * Math.cos(this.map3DPitch) * this.map3DDist;
      this.camera.position.lerp(this.tmpCamTarget.set(cx, cy, cz), 1 - Math.exp(-10 * dt));
      this.camera.lookAt(this.map3DTarget);
    } else if (this.photoMode === "tripod") {
      this.camera.position.lerp(this.tripodPos, 1 - Math.exp(-16 * dt));
      this.camera.lookAt(this.tripodLookAt);
    } else if (this.photoMode === "selfie") {
      const lookTarget = this.tmpLookTarget.set(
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
        this.tmpCamTarget.set(camX, Math.max(groundY + 0.35, camY), camZ),
        1 - Math.exp(-16 * dt),
      );
      this.camera.lookAt(lookTarget);
    } else {
      // Pure First-Person View OR Rear Phone Camera (shoot forward!)
      const baseEye =
        this.currentAction === "Act_Lie"
          ? 0.65
          : this.currentAction === "Act_Sit"
            ? 1.18
            : 1.56;
      const eye = this.tmpEye.set(
        this.localPos.x,
        this.localPos.y +
          baseEye +
          (this.photoMode === "rear" ? this.photoHeightOffset : 0) -
          this.phoneFocusLerp * 0.08,
        this.localPos.z,
      );
      this.camera.position.copy(eye);
      const pitchWithPhone = this.fpPitch - this.phoneFocusLerp * 0.24;
      const cosP = Math.cos(pitchWithPhone);
      const lookAt = this.tmpLookAt.set(
        eye.x + Math.sin(this.localRotY) * cosP * 5,
        eye.y + Math.sin(pitchWithPhone) * 5,
        eye.z + Math.cos(this.localRotY) * cosP * 5,
      );
      this.camera.lookAt(lookAt);
    }

    // Detect nearest 3D interactable spot (doors, front blackboards, rear photo walls, radio, seats)
    if (this.interactables && this.callbacks.onNearbyInteractChange) {
      const spot = this.interactables.findNearestSpot(this.localPos);
      const sid = spot?.id || "";
      const slabel = spot?.label || "";
      if (sid !== this.lastSpotId || slabel !== this.lastSpotLabel) {
        this.lastSpotId = sid;
        this.lastSpotLabel = slabel;
        this.callbacks.onNearbyInteractChange(spot);
      }
    }

    if (this.callbacks.onNearbyPeerChange) {
      let nearPeer: NearbyPeerInfo | null = null;
      let bestDist = 2.8;
      for (const [qq, av] of this.avatars.entries()) {
        if (qq === this.localQq) continue;
        const d = Math.hypot(
          av.root.position.x - this.localPos.x,
          av.root.position.z - this.localPos.z,
        );
        if (d < bestDist) {
          bestDist = d;
          nearPeer = { qq, nickname: av.nickname, charName: av.charName };
        }
      }
      const pKey = nearPeer?.qq || "";
      if (pKey !== this.lastPeerQq) {
        this.lastPeerQq = pKey;
        this.callbacks.onNearbyPeerChange(nearPeer);
      }
    }

    this.syncAccumulator += dt;
    if (this.syncAccumulator >= 1 / 15) {
      this.syncAccumulator = 0;
      this.callbacks.onLocalStateEmit(
        [this.localPos.x, this.localPos.y, this.localPos.z],
        this.localRotY,
        this.currentAction,
        this.currentExpr,
      );
    }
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

  private animate = () => {
    if (this.disposed || !this.rendererReady) return;
    const rawDt = this.clock.getDelta();
    const dt = Math.min(0.05, rawDt);
    this.elapsedSec += dt;
    if (rawDt > 0.0005 && rawDt < 0.5) {
      const instMs = rawDt * 1000;
      this.frameMsSmoothed = this.frameMsSmoothed * 0.9 + instMs * 0.1;
      this.fpsSmoothed = 1000 / Math.max(0.5, this.frameMsSmoothed);
    }

    this.updateLocalMovement(dt);
    this.camera.updateMatrixWorld();

    const doorsMoved = this.interactables?.update(dt, this.elapsedSec) ?? false;

    let remoteAvatarMoved = false;
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const [qq, av] of this.avatars.entries()) {
      av.update(dt, this.camera, w, h);
      if (!av.isLocal) {
        let prev = this.remoteShadowPos.get(qq);
        if (!prev) {
          prev = av.root.position.clone();
          this.remoteShadowPos.set(qq, prev);
          remoteAvatarMoved = true;
        } else if (prev.distanceToSquared(av.root.position) > 0.015 * 0.015) {
          prev.copy(av.root.position);
          remoteAvatarMoved = true;
        }
      }
    }

    // Real-time Tohoku (UTC+9) atmospheric skybox, sun/moon trajectory & baked 600-lamp night lighting
    const sunState = computeTohokuSunState(new Date(), this.timeOverrideHour);
    this.lastNightFactor = sunState.nightFactor;
    this.lastJstHour = sunState.jstHour;
    this.lightmapSystem.setNightFactor(sunState.nightFactor);

    this.baseExposure = this.atmosphere.update({
      dt,
      elapsedSec: this.elapsedSec,
      sunState,
      weather: this.currentWeather,
      cloudCover: this.cloudCover,
      playerPos: this.localPos,
      playerFloor: this.currentFloor,
      isIndoors: this.isIndoors,
      map3DMode: this.map3DMode,
      lightmapsReady: this.lightmapSystem.isReady(),
      forceShadowRefresh: doorsMoved || remoteAvatarMoved,
      cameraPos: this.camera.position,
      sunLight: this.sunLight,
      hemiLight: this.hemiLight,
      ambientLight: this.ambientLight,
      scene: this.scene,
    });
    this.renderer.toneMappingExposure = this.baseExposure * this.photoExposureScale;

    this.updatePrecipitation(dt);

    // Multi-layer culling: Frustum + Floorplan DDA Wall Occlusion + Floor Slab + Distance + Per-Instance Compaction
    this.culler?.update({
      camera: this.camera,
      playerPos: this.localPos,
      playerFloor: this.currentFloor,
      isIndoors: this.isIndoors,
      map3DMode: this.map3DMode,
      shadowPassActive: this.atmosphere.isShadowPassActive(),
      shadowHalfSize: this.atmosphere.getShadowHalfSize(),
    });

    this.renderer.render(this.scene, this.camera);

    if (this.perfHudVisible && this.perfHudEl) {
      const nowMs = performance.now();
      if (nowMs - this.lastPerfHudAt >= 250) {
        this.lastPerfHudAt = nowMs;
        const p = this.getPerfSnapshot();
        this.perfHudEl.textContent =
          `[${p.backend}] FPS ${p.fps} (${p.frameMs}ms) | DC ${p.drawCalls} | ` +
          `Tris ${(p.triangles / 1000).toFixed(0)}k | ` +
          `Inst ${p.instancedMeshes} (${p.instancedVisible}/${p.instancedTotal}) | ` +
          `Chk ${p.staticChunksVisible}/${p.staticChunksTotal} | ` +
          `JST ${p.jstHour.toFixed(1)}h`;
        this.perfHudEl.dataset.campusPerf = JSON.stringify(p);
      }
    }
  };

  dispose(): void {
    this.disposed = true;
    if (this.rendererReady) {
      void this.renderer.setAnimationLoop(null);
    }
    if (this.weatherRefreshTimer !== null) clearInterval(this.weatherRefreshTimer);
    this.atmosphere.dispose();
    this.lightmapSystem.dispose();
    window.removeEventListener("keydown", this.onPerfKeyDown);
    if (this.perfHudEl) {
      this.perfHudEl.remove();
      this.perfHudEl = null;
    }
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    document.removeEventListener("pointerlockchange", this.onPointerLockChange);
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
    this.remoteShadowPos.clear();
    if (this.rendererReady) {
      this.renderer.dispose();
    }
  }
}
