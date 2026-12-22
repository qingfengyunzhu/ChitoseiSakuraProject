import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { resolveAuthImageUrl, type PhotoWallEntry } from "../bbs/api";
import type { ActionName, BlackboardData, CampusMeta, DoorMeta, RoomMeta } from "../types";
import { buildDecorAssetMesh, buildPcTowerMesh } from "./decorAssets";

export type InteractKind =
  | "door"
  | "blackboard"
  | "photo_wall"
  | "radio"
  | "weather_terminal"
  | "seat"
  | "pc_bbs"
  | "book_guestbook"
  | "gomoku"
  | "instrument_piano"
  | "instrument_guitar"
  | "instrument_drum";

export interface CampusInteractSpot {
  id: string;
  kind: InteractKind;
  label: string;
  pos: THREE.Vector3;
  radius: number;
  roomId?: string;
  roomKey?: string;
  itemId?: string;
  doorId?: string;
  chairId?: string;
  standPos?: THREE.Vector3;
  seatAction?: ActionName;
  seatRotY?: number;
}

export interface DoorLightingSample {
  id: string;
  x: number;
  y: number;
  z: number;
  axis: "X" | "Z";
  width: number;
  height: number;
  openRatio: number; // 0 = closed, 1 = fully swung open
  isGlass: boolean;
  distSq: number;
}

interface InstancedDoorLeafRef {
  shapeKey: string;
  slotIndex: number;
  hingeX: number;
  hingeY: number;
  hingeZ: number;
  initRotY: number;
  openSign: number;
  width: number;
  height: number;
  floor: number;
  woodPoolId: number;
  glassPoolId: number;
  brassPoolId: number;
}

interface DoorShapePool {
  shapeKey: string;
  isGlass: boolean;
  geos: DoorLeafGeometries;
  leaves: InstancedDoorLeafRef[];
  woodMesh?: THREE.InstancedMesh;
  glassMesh?: THREE.InstancedMesh;
  brassMesh?: THREE.InstancedMesh;
}

interface AnimatedDoorRig {
  meta: DoorMeta;
  isOpen: boolean;
  currentAngle: number;
  targetAngle: number;
  leaves: InstancedDoorLeafRef[];
  spot: CampusInteractSpot;
}

/**
 * Renders live 3D interactive props inside Phase 1–3 open campus rooms:
 * - Animated swinging Taisho wooden doors & glass entrance doors (synced across players!)
 * - Writable green chalkboards mounted on the FRONT wall behind the teacher's podium (+X wall facing -X)
 * - 3D Campus Photo Walls mounted on the REAR wall (-X wall facing +X) displaying BBS featured photos
 * - 2F-linked Broadcast Radio consoles
 * - Sittable chairs & 2F Tatami seat spot
 */
interface DoorLeafGeometries {
  wood: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  brass: THREE.BufferGeometry;
}

const SPOT_CELL_SIZE = 8;

export class CampusInteractables {
  readonly group = new THREE.Group();
  readonly spots: CampusInteractSpot[] = [];

  private dynamicSpotsByRoom = new Map<string, CampusInteractSpot[]>();
  private dynamicBlackboardMeshesByRoom = new Map<string, THREE.Object3D[]>();
  private animatedDoors = new Map<string, AnimatedDoorRig>();
  private activeSwingingDoors = new Set<AnimatedDoorRig>();
  private spotGrid = new Map<string, CampusInteractSpot[]>();
  private doorGeoCache = new Map<string, DoorLeafGeometries>();
  private doorShapePools = new Map<string, DoorShapePool>();
  private culler: CampusVisibilityCuller | null = null;
  private readonly tmpLeafMat = new THREE.Matrix4();
  private readonly tmpLeafPos = new THREE.Vector3();
  private readonly tmpLeafQuat = new THREE.Quaternion();
  private readonly tmpLeafScale = new THREE.Vector3(1, 1, 1);
  private readonly tmpLeafEuler = new THREE.Euler(0, 0, 0, "YXZ");

  private readonly doorWoodSolidMat = new THREE.MeshStandardMaterial({
    color: 0x5c361d,
    roughness: 0.45,
  });
  private readonly doorWoodGlassMat = new THREE.MeshStandardMaterial({
    color: 0x3b2618,
    roughness: 0.45,
  });
  private readonly doorGlassMat = new THREE.MeshStandardMaterial({
    color: 0xaad4e6,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private readonly doorBrassMat = new THREE.MeshStandardMaterial({
    color: 0xc29b48,
    roughness: 0.35,
    metalness: 0.8,
  });
  private readonly sharedBeaconGeo = new THREE.OctahedronGeometry(0.11, 0);

  private blackboardCanvases = new Map<
    string,
    { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture }
  >();
  private photoWallCanvases: Array<{
    canvas: HTMLCanvasElement;
    texture: THREE.CanvasTexture;
  }> = [];
  private blackboardsData = new Map<string, BlackboardData>();
  private photoWallEntries: PhotoWallEntry[] = [];
  private beaconMeshes: THREE.Mesh[] = [];
  private doorsAnimating = false;
  private readonly doorLeafGeoCache = new Map<
    string,
    { wood: THREE.BufferGeometry; glass?: THREE.BufferGeometry; brass: THREE.BufferGeometry }
  >();

  // Shared PBR door materials (eliminates 200+ duplicate shaders & shares baked light volume + glass envMap)
  private readonly doorWoodSolidMat = new THREE.MeshStandardMaterial({
    name: "Mat_door_wood_solid",
    color: 0x5c361d,
    roughness: 0.45,
  });
  private readonly doorWoodGlassMat = new THREE.MeshStandardMaterial({
    name: "Mat_door_wood_glass",
    color: 0x3b2618,
    roughness: 0.45,
  });
  private readonly doorGlassMat = new THREE.MeshStandardMaterial({
    name: "Mat_door_glass",
    color: 0xc6dce8,
    roughness: 0.05,
    metalness: 0.02,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private readonly doorBrassMat = new THREE.MeshStandardMaterial({
    name: "Mat_door_brass",
    color: 0xc29b48,
    roughness: 0.35,
    metalness: 0.8,
  });

  constructor(meta: CampusMeta) {
    const roomMap = new Map<string, RoomMeta>();
    for (const rm of meta.rooms) roomMap.set(rm.name, rm);
    const floorY = (f: number) =>
      meta.floors?.[String(f)]?.floor_y ?? meta.floor1_y + (f - 1) * (meta.floor_height ?? 3.6);

    // 1. Animated 3D Doors for ALL openable 1F / 2F / 3F / 4F & standalone doorways (GPU-Instanced!)
    for (const door of meta.doors || []) {
      if (!door.openable) continue;
      this.createAnimatedDoor(door, floorY);
    }
    this.finalizeDoorInstancedPools();

    // 2. Interactive 3D Blackboards ONLY on fixed rooms with built-in chalkboards
    // (Open decoratable classrooms will place their own blackboards dynamically in Phase 2!)
    for (const rName of ["理科教室_1F", "理科教室_2F", "理科教室_3F西", "理科教室_3F南", "家政教室"]) {
      const rm = roomMap.get(rName);
      if (!rm) continue;
      this.createFrontBlackboardProp(rm, floorY(rm.floor || 1));
    }

    // 3. 3D Campus Photo Wall mounted on the prominent 1F Entrance Lobby corridor wall
    // (Removed old hardcoded photo walls from 一年A班 & 影研社)
    this.createLobbyPhotoWallProp(new THREE.Vector3(144.0, floorY(1), -31.34), 0, "1F 教学楼大厅");

    // 4. Campus Broadcast Radio Terminal (attached directly to the 3D PC desk in 2F 放送室)
    const broadcastRm = roomMap.get("放送室");
    if (broadcastRm) {
      const consolePos = meta.broadcast_console_pos
        ? new THREE.Vector3(
            meta.broadcast_console_pos[0],
            meta.broadcast_console_pos[1],
            meta.broadcast_console_pos[2],
          )
        : new THREE.Vector3(
            broadcastRm.center[0],
            floorY(broadcastRm.floor || 2),
            broadcastRm.center[2],
          );
      this.addSpotBeacon(consolePos, 0x8ea9c4);
      this.spots.push({
        id: "radio_2f_broadcast",
        kind: "radio",
        label: "使用「2F 放送室 · 校园广播终端」",
        pos: consolePos,
        radius: 2.2,
      });
    }

    // 4B. Observatory Meteorological & Astronomy Forecast Terminal (1F only, reusing decoration pc_set model)
    for (const term of meta.observatory_terminals || []) {
      if (term.deskPos) {
        const pcMesh = buildDecorAssetMesh("pc_set");
        pcMesh.position.set(term.deskPos[0], term.deskPos[1], term.deskPos[2]);
        pcMesh.rotation.y = term.rotY ?? 0;
        this.group.add(pcMesh);
      }
      if (term.towerPos) {
        const towerMesh = buildPcTowerMesh();
        towerMesh.position.set(term.towerPos[0], term.towerPos[1], term.towerPos[2]);
        towerMesh.rotation.y = term.rotY ?? 0;
        this.group.add(towerMesh);
      }
      const tPos = new THREE.Vector3(term.pos[0], term.pos[1], term.pos[2]);
      this.spots.push({
        id: term.id,
        kind: "weather_terminal",
        label: term.label,
        pos: tPos,
        radius: 2.25,
        roomId: "天文台",
      });
    }

    // 5. Exact Seat & Bed Interactive Spots across 1F / 2F / 3F (chairs, sofas, toilets, curtained beds, tatami)
    for (const ch of meta.chairs || []) {
      const pos = new THREE.Vector3(ch.pos[0], ch.pos[1], ch.pos[2]);
      const standPos = new THREE.Vector3(ch.standPos[0], ch.standPos[1], ch.standPos[2]);
      const isBedOrTatami = ch.seatAction === "Act_Lie";
      const isToilet = ch.id.startsWith("toilet_");
      this.spots.push({
        id: ch.id,
        kind: "seat",
        label: ch.label,
        pos,
        standPos,
        radius: ch.roomName === "操场看台" ? 1.95 : isToilet ? 0.95 : isBedOrTatami ? 1.65 : 1.25,
        roomId: ch.roomName,
        chairId: ch.id,
        seatAction: ch.seatAction || "Act_Sit",
        seatRotY: ch.rotY,
      });
    }

    // Re-render all 3D chalkboards once custom web fonts (FZFengYKSJ / FZPinShangHei) finish loading
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        for (const [roomId] of this.blackboardCanvases) {
          const data = this.blackboardsData.get(roomId);
          if (data) this.drawBlackboardCanvas(roomId, data);
        }
      });
    }
  }

  private getDoorLeafGeometries(
    width: number,
    height: number,
    isGlass: boolean,
    handleOnFarSide: boolean,
    isStall: boolean,
  ): { wood: THREE.BufferGeometry; glass?: THREE.BufferGeometry; brass: THREE.BufferGeometry } {
    const key = `${width.toFixed(3)}|${height.toFixed(3)}|${isGlass ? 1 : 0}|${handleOnFarSide ? 1 : 0}|${isStall ? 1 : 0}`;
    const cached = this.doorLeafGeoCache.get(key);
    if (cached) return cached;

    const makeBox = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(x, y, z);
      return g;
    };

    if (isStall) {
      const panelH = Math.max(1.2, height - 0.12);
      const wood = makeBox(width, panelH, 0.036, width * 0.5, 0.12 + panelH * 0.5, 0);
      const hx = handleOnFarSide ? width - 0.08 : 0.08;
      const brass = makeBox(0.03, 0.12, 0.08, hx, 0.96, 0);
      const entry = { wood, brass };
      this.doorLeafGeoCache.set(key, entry);
      return entry;
    }

    const thick = 0.052;
    const lowerH = isGlass ? height * 0.24 : height * 0.47;
    const stileW = 0.085;
    const upperH = height - lowerH - 0.02;
    const gw = Math.max(0.1, width - stileW * 2);
    const gh = Math.max(0.1, upperH - 0.095);

    const woodParts = [
      makeBox(width, lowerH, thick, width * 0.5, lowerH * 0.5 + 0.01, 0),
      makeBox(stileW, upperH, thick, stileW * 0.5, lowerH + upperH * 0.5, 0),
      makeBox(stileW, upperH, thick, width - stileW * 0.5, lowerH + upperH * 0.5, 0),
      makeBox(width, 0.095, thick, width * 0.5, height - 0.05, 0),
      makeBox(0.028, gh, 0.036, width * 0.5, lowerH + gh * 0.5, 0),
      makeBox(gw, 0.028, 0.036, width * 0.5, lowerH + gh * 0.5, 0),
    ];
    const wood = mergeGeometries(woodParts, false)!;
    for (const part of woodParts) part.dispose();

    const glass = makeBox(gw, gh, 0.018, width * 0.5, lowerH + gh * 0.5, 0);
    const hx = handleOnFarSide ? width - 0.09 : 0.09;
    const brass = makeBox(0.032, 0.16, 0.11, hx, 0.98, 0);

    const entry = { wood, glass, brass };
    this.doorLeafGeoCache.set(key, entry);
    return entry;
  }

  /**
   * Returns all GPU-instanced door meshes so CampusLightmapSystem can upgrade
   * their materials cleanly before Frame 1 renders.
   */
  getInstancedMeshes(): THREE.InstancedMesh[] {
    return this.doorInstancedMeshes;
  }

  /**
   * Registers all GPU-instanced door pools with the multi-layer visibility culler
   * so off-screen & multi-wall-occluded doors are culled cleanly every frame.
   */
  registerWithCuller(culler: CampusVisibilityCuller): void {
    this.culler = culler;
    let regIdx = 0;
    for (const pool of this.doorShapePools.values()) {
      const woodReg = this.doorPoolRegistrations[regIdx++];
      const glassReg = this.doorPoolRegistrations[regIdx++];
      const brassReg = this.doorPoolRegistrations[regIdx++];
      const woodPoolId = culler.registerInstancedPool(woodReg);
      const glassPoolId = culler.registerInstancedPool(glassReg);
      const brassPoolId = culler.registerInstancedPool(brassReg);
      for (const leaf of pool.leaves) {
        leaf.woodPoolId = woodPoolId;
        leaf.glassPoolId = glassPoolId;
        leaf.brassPoolId = brassPoolId;
      }
    }
  }

  private buildSpotSpatialIndex(): void {
    this.spotGrid.clear();
    for (const s of this.spots) {
      const cx = Math.floor(s.pos.x / SPOT_CELL_SIZE);
      const cz = Math.floor(s.pos.z / SPOT_CELL_SIZE);
      const key = `${cx},${cz}`;
      let list = this.spotGrid.get(key);
      if (!list) {
        list = [];
        this.spotGrid.set(key, list);
      }
      list.push(s);
    }
  }

  private getOrCreateDoorLeafGeometries(
    width: number,
    height: number,
    isGlass: boolean,
    handleOnFarSide: boolean,
    isStall = false,
  ): THREE.Group {
    const leaf = new THREE.Group();
    const woodMat = isGlass || isStall ? this.doorWoodGlassMat : this.doorWoodSolidMat;
    const geos = this.getDoorLeafGeometries(width, height, isGlass, handleOnFarSide, isStall);

    const woodMesh = new THREE.Mesh(geos.wood, woodMat);
    woodMesh.castShadow = !isStall;
    woodMesh.receiveShadow = true;
    leaf.add(woodMesh);

    if (geos.glass) {
      const glassMesh = new THREE.Mesh(geos.glass, this.doorGlassMat);
      glassMesh.castShadow = false;
      glassMesh.receiveShadow = false;
      leaf.add(glassMesh);
    }

    const brassMesh = new THREE.Mesh(geos.brass, this.doorBrassMat);
    brassMesh.castShadow = false;
    brassMesh.receiveShadow = false;
    leaf.add(brassMesh);

    const bundle = { wood, glass, brass };
    this.doorGeoCache.set(key, bundle);
    return bundle;
  }

  private composeLeafMatrix(
    hingeX: number,
    hingeY: number,
    hingeZ: number,
    rotY: number,
    outMat: THREE.Matrix4,
  ): void {
    this.tmpLeafPos.set(hingeX, hingeY, hingeZ);
    this.tmpLeafEuler.set(0, rotY, 0);
    this.tmpLeafQuat.setFromEuler(this.tmpLeafEuler);
    outMat.compose(this.tmpLeafPos, this.tmpLeafQuat, this.tmpLeafScale);
  }

  private enqueueDoorLeaf(
    width: number,
    height: number,
    isGlass: boolean,
    hingeX: number,
    hingeY: number,
    hingeZ: number,
    initRotY: number,
    openSign: number,
    floor: number,
  ): InstancedDoorLeafRef {
    const shapeKey = `${width.toFixed(3)}_${height.toFixed(3)}_${isGlass ? 1 : 0}_1`;
    let pool = this.doorShapePools.get(shapeKey);
    if (!pool) {
      pool = {
        shapeKey,
        isGlass,
        geos: this.getOrCreateDoorLeafGeometries(width, height, isGlass, true),
        leaves: [],
      };
      this.doorShapePools.set(shapeKey, pool);
    }

    const leaf: InstancedDoorLeafRef = {
      shapeKey,
      slotIndex: pool.leaves.length,
      hingeX,
      hingeY,
      hingeZ,
      initRotY,
      openSign,
      width,
      height,
      floor,
      woodPoolId: -1,
      glassPoolId: -1,
      brassPoolId: -1,
    };
    pool.leaves.push(leaf);
    return leaf;
  }

  private finalizeDoorInstancedPools(): void {
    this.doorInstancedMeshes = [];
    this.doorPoolRegistrations = [];
    let totalLeaves = 0;

    for (const pool of this.doorShapePools.values()) {
      const count = pool.leaves.length;
      if (count === 0) continue;
      totalLeaves += count;

      const woodMat = pool.isGlass ? this.doorWoodGlassMat : this.doorWoodSolidMat;
      const woodIm = new THREE.InstancedMesh(pool.geos.wood, woodMat, count);
      woodIm.name = `Inst_DoorWood_${pool.shapeKey}`;
      woodIm.castShadow = true;
      woodIm.receiveShadow = true;
      woodIm.matrixAutoUpdate = false;
      woodIm.updateMatrix();
      woodIm.frustumCulled = false;

      const glassIm = new THREE.InstancedMesh(pool.geos.glass, this.doorGlassMat, count);
      glassIm.name = `Inst_DoorGlass_${pool.shapeKey}`;
      glassIm.castShadow = false;
      glassIm.receiveShadow = false;
      glassIm.matrixAutoUpdate = false;
      glassIm.updateMatrix();
      glassIm.frustumCulled = false;

      const brassIm = new THREE.InstancedMesh(pool.geos.brass, this.doorBrassMat, count);
      brassIm.name = `Inst_DoorBrass_${pool.shapeKey}`;
      brassIm.castShadow = true;
      brassIm.receiveShadow = true;
      brassIm.matrixAutoUpdate = false;
      brassIm.updateMatrix();
      brassIm.frustumCulled = false;

      const woodMatrices = new Float32Array(count * 16);
      const glassMatrices = new Float32Array(count * 16);
      const brassMatrices = new Float32Array(count * 16);
      const cx = new Float32Array(count);
      const cy = new Float32Array(count);
      const cz = new Float32Array(count);
      const radius = new Float32Array(count);
      const floor = new Uint8Array(count);

      for (let i = 0; i < count; i++) {
        const lf = pool.leaves[i];
        this.composeLeafMatrix(lf.hingeX, lf.hingeY, lf.hingeZ, lf.initRotY, this.tmpLeafMat);
        woodIm.setMatrixAt(i, this.tmpLeafMat);
        glassIm.setMatrixAt(i, this.tmpLeafMat);
        brassIm.setMatrixAt(i, this.tmpLeafMat);

        const base = i * 16;
        const me = this.tmpLeafMat.elements;
        for (let k = 0; k < 16; k++) {
          woodMatrices[base + k] = me[k];
          glassMatrices[base + k] = me[k];
          brassMatrices[base + k] = me[k];
        }

        const halfW = lf.width * 0.5;
        const halfH = lf.height * 0.5;
        cx[i] = lf.hingeX + Math.cos(lf.initRotY) * halfW;
        cy[i] = lf.hingeY + halfH;
        cz[i] = lf.hingeZ - Math.sin(lf.initRotY) * halfW;
        radius[i] = Math.hypot(halfW, halfH) + 0.15;
        floor[i] = lf.floor;
      }

      woodIm.instanceMatrix.needsUpdate = true;
      glassIm.instanceMatrix.needsUpdate = true;
      brassIm.instanceMatrix.needsUpdate = true;

      pool.woodMesh = woodIm;
      pool.glassMesh = glassIm;
      pool.brassMesh = brassIm;

      this.group.add(woodIm, glassIm, brassIm);
      this.doorInstancedMeshes.push(woodIm, glassIm, brassIm);

      this.doorPoolRegistrations.push(
        {
          name: woodIm.name,
          mesh: woodIm,
          kind: INST_KIND_DOOR,
          castShadow: true,
          matrices: woodMatrices,
          cx: cx.slice(),
          cy: cy.slice(),
          cz: cz.slice(),
          radius: radius.slice(),
          floor: floor.slice(),
          dynamic: true,
        },
        {
          name: glassIm.name,
          mesh: glassIm,
          kind: INST_KIND_DOOR,
          castShadow: false,
          matrices: glassMatrices,
          cx: cx.slice(),
          cy: cy.slice(),
          cz: cz.slice(),
          radius: radius.slice(),
          floor: floor.slice(),
          dynamic: true,
        },
        {
          name: brassIm.name,
          mesh: brassIm,
          kind: INST_KIND_DOOR,
          castShadow: true,
          matrices: brassMatrices,
          cx: cx.slice(),
          cy: cy.slice(),
          cz: cz.slice(),
          radius: radius.slice(),
          floor: floor.slice(),
          dynamic: true,
        },
      );
    }

    console.info(
      `[CampusPerf] GPU-Instanced ${totalLeaves} door leaves (${totalLeaves * 3} parts) -> ${this.doorInstancedMeshes.length} InstancedMeshes`,
    );
  }

  private createAnimatedDoor(door: DoorMeta, floorY: (f: number) => number): void {
    const baseRotY = door.axis === "X" ? 0 : -Math.PI / 2;
    const fl =
      door.floor !== undefined && Number.isFinite(door.floor)
        ? door.floor
        : inferFloorFromNameAndY(door.id, door.center[1]);
    const fallbackY = floorY(fl > 0 ? fl : 1);
    const hingeY0 = Number.isFinite(door.p0[1])
      ? door.p0[1]
      : Number.isFinite(door.center[1])
        ? door.center[1]
        : fallbackY;
    const hingeY1 = Number.isFinite(door.p1[1]) ? door.p1[1] : hingeY0;
    const spotY = Number.isFinite(door.center[1]) ? door.center[1] : hingeY0;
    const leaves: InstancedDoorLeafRef[] = [];

    if (door.isDouble) {
      const halfW = Math.max(0.32, door.width * 0.5 - 0.008);
      // Left leaf hinged at p0
      leaves.push(
        this.enqueueDoorLeaf(
          halfW,
          door.height,
          door.isGlass,
          door.p0[0],
          hingeY0,
          door.p0[2],
          baseRotY,
          1,
          fl,
        ),
      );
      // Right leaf hinged at p1, rotated 180 deg in wall plane so leaf extends back toward center
      leaves.push(
        this.enqueueDoorLeaf(
          halfW,
          door.height,
          door.isGlass,
          door.p1[0],
          hingeY1,
          door.p1[2],
          baseRotY + Math.PI,
          -1,
          fl,
        ),
      );
    } else {
      const isStall = door.kind === "door_stall";
      const pivot = new THREE.Group();
      pivot.position.set(door.p0[0], door.p0[1], door.p0[2]);
      pivot.rotation.y = baseRotY;
      pivot.add(this.buildDoorLeafMesh(door.width - 0.01, door.height, door.isGlass, true, isStall));
      this.group.add(pivot);
      pivots.push({ pivot, openSign: 1 });
    }

    const spot: CampusInteractSpot = {
      id: door.id,
      kind: "door",
      label: `打开「${door.roomName}」门`,
      pos: new THREE.Vector3(door.center[0], door.center[1], door.center[2]),
      radius: door.kind === "door_stall" ? 1.25 : 2.25,
      doorId: door.id,
      roomId: door.roomName,
    };
    this.spots.push(spot);

    this.animatedDoors.set(door.id, {
      meta: door,
      isOpen: false,
      currentAngle: 0,
      targetAngle: 0,
      leaves,
      spot,
    });
  }

  setDoorOpen(doorId: string, open: boolean): void {
    const rig = this.animatedDoors.get(doorId);
    if (!rig) return;
    rig.isOpen = open;
    rig.targetAngle = open ? Math.PI * 0.49 : 0; // Smooth 88° swing
    rig.spot.label = `${open ? "关闭" : "打开"}「${rig.meta.roomName}」门`;
    this.activeSwingingDoors.add(rig);
  }

  isDoorOpen(doorId: string): boolean {
    return this.animatedDoors.get(doorId)?.isOpen ?? false;
  }

  private addSpotBeacon(pos: THREE.Vector3, colorHex: number): void {
    this.beaconSpecs.push({
      x: pos.x,
      baseY: pos.y + 1.95,
      z: pos.z,
      colorHex,
    });
  }

  private finalizeBeaconInstancedMesh(): void {
    const count = this.beaconSpecs.length;
    if (count === 0) return;
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
    });
    const im = new THREE.InstancedMesh(this.sharedBeaconGeo, mat, count);
    im.name = "Inst_InteractBeacons";
    im.frustumCulled = false;
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const b = this.beaconSpecs[i];
      this.composeLeafMatrix(b.x, b.baseY, b.z, 0, this.tmpLeafMat);
      im.setMatrixAt(i, this.tmpLeafMat);
      col.setHex(b.colorHex);
      im.setColorAt(i, col);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    this.beaconInstMesh = im;
    this.group.add(im);
  }

  /**
   * Mount interactive chalkboard flush on the FRONT wall (East wall = maxX) right behind the walkthrough rostrum.
   */
  private createFrontBlackboardProp(rm: RoomMeta, floorY: number): void {
    const b = rm.bounds_three;
    // Matches updated Asset_TaishoTeacherPodium: board flush on East wall (x1 - 0.20), 0.98m walkway behind lectern
    const x = b.maxX - 0.205;
    const z = (b.minZ + b.maxZ) * 0.5;

    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 512;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.blackboardCanvases.set(rm.name, { canvas, texture });

    const frame = new THREE.Group();
    frame.position.set(x, floorY + 1.63, z);
    frame.rotation.y = -Math.PI / 2; // Front faces -X (toward class desks)

    const boardMat = new THREE.MeshStandardMaterial({
      map: texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: texture,
      emissiveIntensity: 0.65,
      roughness: 0.85,
    });
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(3.74, 1.32), boardMat);
    frame.add(surface);
    this.group.add(frame);

    const interactPos = new THREE.Vector3(b.maxX - 0.72, floorY, z);
    this.addSpotBeacon(interactPos, 0x7aa3c4);
    this.spots.push({
      id: `bb_${rm.name}`,
      kind: "blackboard",
      label: `书写 / 涂鸦「${rm.name} 黑板」`,
      pos: interactPos,
      radius: 2.5,
      roomId: rm.name,
    });

    this.drawBlackboardCanvas(rm.name, {
      roomId: rm.name,
      roomName: `${rm.name} 黑板`,
      text: `千岁樱学园 · ${rm.name}\n按 E 键书写粉笔留言或涂鸦`,
      strokes: [],
      updatedBy: "值日生",
      updatedAt: Date.now(),
    });
  }

  /**
   * Mount Campus Photo Wall on a public teaching building lobby / corridor wall.
   */
  private createLobbyPhotoWallProp(basePos: THREE.Vector3, rotY: number, labelPrefix: string): void {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 512;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.photoWallCanvases.push({ canvas, texture });

    const wallGroup = new THREE.Group();
    wallGroup.position.set(basePos.x, basePos.y + 1.72, basePos.z);
    wallGroup.rotation.y = rotY;

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x3b2a20, roughness: 0.55 });
    const backing = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.82, 0.08), frameMat);
    const surfMat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 });
    const surf = new THREE.Mesh(new THREE.PlaneGeometry(3.42, 1.66), surfMat);
    surf.position.z = 0.045;

    wallGroup.add(backing, surf);
    this.group.add(wallGroup);

    const forward = new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY));
    const interactPos = basePos.clone().addScaledVector(forward, 1.15);
    this.addSpotBeacon(interactPos, 0xd4a96a);
    this.spots.push({
      id: `photowall_${labelPrefix}`,
      kind: "photo_wall",
      label: `浏览「${labelPrefix} · 校园精选照片墙」`,
      pos: interactPos,
      radius: 2.9,
      roomId: labelPrefix,
    });

    this.redrawPhotoWalls();
  }

  updateBlackboard(data: BlackboardData): void {
    this.blackboardsData.set(data.roomId, data);
    this.drawBlackboardCanvas(data.roomId, data);
  }

  getBlackboard(roomId: string): BlackboardData {
    return (
      this.blackboardsData.get(roomId) || {
        roomId,
        roomName: "教室黑板",
        text: "",
        strokes: [],
        updatedBy: "值日生",
        updatedAt: Date.now(),
      }
    );
  }

  private drawBlackboardCanvas(roomId: string, data: BlackboardData): void {
    const entry = this.blackboardCanvases.get(roomId);
    if (!entry) return;
    if (!this.blackboardsData.has(roomId)) {
      this.blackboardsData.set(roomId, data);
    }
    const { canvas, texture } = entry;
    const ctx = canvas.getContext("2d")!;

    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, "#275442");
    grad.addColorStop(1, "#1e4335");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = "rgba(255,255,255,0.42)";
    ctx.lineWidth = 3;
    ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

    const hasCleanRoomName = Boolean(data.roomName && !/^decor_bb_/i.test(data.roomName));
    if (hasCleanRoomName) {
      ctx.fillStyle = "#e6fff2";
      ctx.font = "700 30px 'FZPinShangHei', 'Microsoft YaHei', sans-serif";
      ctx.fillText(data.roomName, 44, 68);
    }

    ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
    ctx.font = "600 22px 'FZPinShangHei', 'Microsoft YaHei', sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(data.updatedBy || "", canvas.width - 44, 66);
    ctx.textAlign = "left";

    ctx.save();
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(255, 255, 255, 0.32)";
    ctx.shadowBlur = 2;
    ctx.font = "bold 42px 'FZFengYKSJ', 'KaiTi', 'STKaiti', serif";
    const lines = (data.text || "").split(/\r?\n/);
    let y = 132;
    for (const rawLine of lines) {
      for (let i = 0; i < Math.max(1, rawLine.length); i += 24) {
        if (y > canvas.height - 40) break;
        ctx.fillText(rawLine.slice(i, i + 24), 46, y);
        y += 50;
      }
    }
    ctx.restore();

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const stroke of data.strokes || []) {
      if (stroke.points.length < 2) continue;
      ctx.strokeStyle = stroke.color || "#ffffff";
      ctx.lineWidth = Math.max(5, stroke.width || 5);
      ctx.beginPath();
      ctx.moveTo(stroke.points[0][0] * canvas.width, stroke.points[0][1] * canvas.height);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i][0] * canvas.width, stroke.points[i][1] * canvas.height);
      }
      ctx.stroke();
    }

    texture.needsUpdate = true;
  }

  async setPhotoWallEntries(entries: PhotoWallEntry[]): Promise<void> {
    this.photoWallEntries = entries;
    await this.redrawPhotoWalls();
  }

  getPhotoWallEntries(): PhotoWallEntry[] {
    return this.photoWallEntries;
  }

  private async redrawPhotoWalls(): Promise<void> {
    const loadedImgs: Array<{ entry: PhotoWallEntry; img: HTMLImageElement }> = [];
    for (const entry of this.photoWallEntries.slice(0, 6)) {
      try {
        const img = await loadCrossOriginImg(resolveAuthImageUrl(entry.imageUrl));
        loadedImgs.push({ entry, img });
      } catch {
        // skip
      }
    }

    for (const { canvas, texture } of this.photoWallCanvases) {
      const ctx = canvas.getContext("2d")!;
      // Japan Blues warm washi paper corkboard style
      ctx.fillStyle = "#f2efe6";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = "#5c7694";
      ctx.fillRect(0, 0, canvas.width, 12);
      ctx.fillStyle = "#2b394a";
      ctx.font = "bold 28px 'Microsoft YaHei', sans-serif";
      ctx.fillText("CHITOSEI PHOTO WALL · 校园精选照片墙", 34, 58);

      if (loadedImgs.length === 0) {
        ctx.fillStyle = "#6c6a61";
        ctx.font = "25px 'Microsoft YaHei', sans-serif";
        ctx.fillText("暂无带图帖子 · 用手机相机拍照并上传到 BBS 后即可展示在此", 34, 260);
      } else {
        const cols = 3;
        const padX = 34;
        const gap = 22;
        const cardW = (canvas.width - padX * 2 - gap * (cols - 1)) / cols;
        const cardH = 188;

        loadedImgs.forEach(({ entry, img }, idx) => {
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const x = padX + col * (cardW + gap);
          const y = 84 + row * (cardH + 22);

          ctx.fillStyle = "#ffffff";
          ctx.fillRect(x, y, cardW, cardH);
          ctx.strokeStyle = "#d4d0c5";
          ctx.lineWidth = 2;
          ctx.strokeRect(x, y, cardW, cardH);

          const iw = cardW - 14;
          const ih = cardH - 42;
          const scale = Math.max(iw / img.width, ih / img.height);
          const sw = iw / scale;
          const sh = ih / scale;
          const sx = (img.width - sw) / 2;
          const sy = (img.height - sh) / 2;
          ctx.drawImage(img, sx, sy, sw, sh, x + 7, y + 7, iw, ih);

          ctx.fillStyle = "#262624";
          ctx.font = "bold 16px 'Microsoft YaHei', sans-serif";
          ctx.fillText(entry.title.slice(0, 14), x + 10, y + cardH - 12);
        });
      }

      texture.needsUpdate = true;
    }
  }

  findNearestSpot(pos: THREE.Vector3): CampusInteractSpot | null {
    const { actionSpot, seatSpot } = this.findNearestSpots(pos);
    return actionSpot || seatSpot;
  }

  /**
   * Splits nearby interactables into:
   * - actionSpot ([E] key): doors, broadcast console, blackboards, photo walls
   * - seatSpot   ([R] key): chairs, sofas, beds, tatami
   * so seated players can still press [E] to interact with desktop items (e.g. 2F broadcast PC)
   * OR press [R] to stand up!
   */
  /**
   * Hot-swaps dynamic interactable spots & writable chalkboards for a player-decorated room.
   */
  setDynamicRoomInteractables(
    roomKey: string,
    spots: CampusInteractSpot[],
    dynamicBlackboards: Array<{
      boardKey: string;
      boardLabel: string;
      worldPos: THREE.Vector3;
      rotY: number;
    }>,
  ): void {
    // Clean up old dynamic blackboard canvas planes for this room
    const oldMeshes = this.dynamicBlackboardMeshesByRoom.get(roomKey);
    if (oldMeshes) {
      for (const obj of oldMeshes) {
        this.group.remove(obj);
        const bKey = obj.userData.boardKey as string | undefined;
        if (bKey) {
          const entry = this.blackboardCanvases.get(bKey);
          entry?.texture.dispose();
          this.blackboardCanvases.delete(bKey);
        }
      }
      this.dynamicBlackboardMeshesByRoom.delete(roomKey);
    }

    if (spots.length === 0) {
      this.dynamicSpotsByRoom.delete(roomKey);
    } else {
      this.dynamicSpotsByRoom.set(roomKey, spots);
    }

    // Mount live 3D writable chalkboard canvas surfaces on any placed blackboard_podiums
    if (dynamicBlackboards.length > 0) {
      const added: THREE.Object3D[] = [];
      for (const bb of dynamicBlackboards) {
        const canvas = document.createElement("canvas");
        canvas.width = 1024;
        canvas.height = 512;
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        this.blackboardCanvases.set(bb.boardKey, { canvas, texture });

        const frame = new THREE.Group();
        frame.position.copy(bb.worldPos);
        frame.rotation.y = bb.rotY;
        frame.userData.boardKey = bb.boardKey;

        const boardMat = new THREE.MeshStandardMaterial({
          map: texture,
          emissive: new THREE.Color(0xffffff),
          emissiveMap: texture,
          emissiveIntensity: 0.65,
          roughness: 0.85,
        });
        const surface = new THREE.Mesh(new THREE.PlaneGeometry(3.62, 1.28), boardMat);
        frame.add(surface);
        this.group.add(frame);
        added.push(frame);

        const existing = this.blackboardsData.get(bb.boardKey);
        this.drawBlackboardCanvas(
          bb.boardKey,
          existing || {
            roomId: bb.boardKey,
            roomName: bb.boardLabel,
            text: `千岁樱学园 · ${bb.boardLabel}\n按 E 键书写粉笔留言或涂鸦`,
            strokes: [],
            updatedBy: "值日生",
            updatedAt: Date.now(),
          },
        );
      }
      this.dynamicBlackboardMeshesByRoom.set(roomKey, added);
    }
  }

  findNearestSpots(pos: THREE.Vector3): {
    actionSpot: CampusInteractSpot | null;
    seatSpot: CampusInteractSpot | null;
  } {
    let bestAction: CampusInteractSpot | null = null;
    let bestActionScore = Infinity;
    let bestSeat: CampusInteractSpot | null = null;
    let bestSeatScore = Infinity;

    const considerList = (list: CampusInteractSpot[]) => {
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        // Strictly check vertical floor separation so 1F/2F/3F spots never bleed across floors!
        if (Math.abs(pos.y - s.pos.y) > 1.75) continue;
        const dx = pos.x - s.pos.x;
        const dz = pos.z - s.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > s.radius * s.radius) continue;
        const d = Math.sqrt(dSq);

        if (s.kind === "seat") {
          if (d < bestSeatScore) {
            bestSeat = s;
            bestSeatScore = d;
          }
        } else {
          const weight = s.kind === "door" ? 0.78 : 0.85;
          const score = d * weight;
          if (score < bestActionScore) {
            bestAction = s;
            bestActionScore = score;
          }
        }
      }
    };

    considerList(this.spots);
    for (const dynList of this.dynamicSpotsByRoom.values()) {
      considerList(dynList);
    }
    return { actionSpot: bestAction, seatSpot: bestSeat };
  }

  findSeatSpotForItem(roomKey: string, itemId: string): CampusInteractSpot | null {
    const dynList = this.dynamicSpotsByRoom.get(roomKey);
    if (!dynList) return null;
    return dynList.find((s) => s.kind === "seat" && s.itemId === itemId) || null;
  }

  hasActiveDoorMotion(): boolean {
    return this.doorsAnimating;
  }

  update(dt: number, elapsedSec: number): void {
    // Animate swinging doors smoothly
    const alpha = 1 - Math.exp(-9 * dt);
    let anyDoorMoved = false;
    for (const rig of this.animatedDoors.values()) {
      if (Math.abs(rig.targetAngle - rig.currentAngle) > 0.002) {
        anyDoorMoved = true;
        rig.currentAngle += (rig.targetAngle - rig.currentAngle) * alpha;
        const baseRotY = rig.meta.axis === "X" ? 0 : -Math.PI / 2;
        for (let i = 0; i < rig.pivots.length; i++) {
          const item = rig.pivots[i];
          const initRot = i === 1 ? baseRotY + Math.PI : baseRotY;
          item.pivot.rotation.y = initRot + item.openSign * rig.currentAngle;
        }
      }
    }
    this.doorsAnimating = anyDoorMoved;

    out.sort((a, b) => a.distSq - b.distSq);
    if (out.length > maxCount) out.length = maxCount;
    return out;
  }

  update(dt: number, elapsedSec: number): boolean {
    let doorsMoved = false;

    // Animate ONLY actively swinging doors (zero CPU cost for closed idle doors)
    if (this.activeSwingingDoors.size > 0) {
      doorsMoved = true;
      const alpha = 1 - Math.exp(-9 * dt);
      for (const rig of this.activeSwingingDoors) {
        const diff = rig.targetAngle - rig.currentAngle;
        if (Math.abs(diff) <= 0.0015) {
          rig.currentAngle = rig.targetAngle;
          this.activeSwingingDoors.delete(rig);
        } else {
          rig.currentAngle += diff * alpha;
        }
        for (let i = 0; i < rig.leaves.length; i++) {
          const lf = rig.leaves[i];
          const rotY = lf.initRotY + lf.openSign * rig.currentAngle;
          this.composeLeafMatrix(lf.hingeX, lf.hingeY, lf.hingeZ, rotY, this.tmpLeafMat);

          if (this.culler && lf.woodPoolId >= 0) {
            const halfW = lf.width * 0.5;
            const halfH = lf.height * 0.5;
            const cx = lf.hingeX + Math.cos(rotY) * halfW;
            const cy = lf.hingeY + halfH;
            const cz = lf.hingeZ - Math.sin(rotY) * halfW;
            this.culler.updateInstanceMatrix(lf.woodPoolId, lf.slotIndex, this.tmpLeafMat, cx, cy, cz);
            this.culler.updateInstanceMatrix(lf.glassPoolId, lf.slotIndex, this.tmpLeafMat, cx, cy, cz);
            this.culler.updateInstanceMatrix(lf.brassPoolId, lf.slotIndex, this.tmpLeafMat, cx, cy, cz);
          } else {
            const pool = this.doorShapePools.get(lf.shapeKey);
            if (pool?.woodMesh && pool.glassMesh && pool.brassMesh) {
              pool.woodMesh.setMatrixAt(lf.slotIndex, this.tmpLeafMat);
              pool.glassMesh.setMatrixAt(lf.slotIndex, this.tmpLeafMat);
              pool.brassMesh.setMatrixAt(lf.slotIndex, this.tmpLeafMat);
              pool.woodMesh.instanceMatrix.needsUpdate = true;
              pool.glassMesh.instanceMatrix.needsUpdate = true;
              pool.brassMesh.instanceMatrix.needsUpdate = true;
            }
          }
        }
      }
    }

    if (this.beaconInstMesh && this.beaconSpecs.length > 0) {
      for (let i = 0; i < this.beaconSpecs.length; i++) {
        const b = this.beaconSpecs[i];
        const y = b.baseY + Math.sin(elapsedSec * 2.2 + i) * 0.08;
        this.composeLeafMatrix(b.x, y, b.z, elapsedSec * 1.4 + i, this.tmpLeafMat);
        this.beaconInstMesh.setMatrixAt(i, this.tmpLeafMat);
      }
      this.beaconInstMesh.instanceMatrix.needsUpdate = true;
    }

    return doorsMoved;
  }

  dispose(): void {
    for (const entry of this.doorLeafGeoCache.values()) {
      entry.wood.dispose();
      entry.glass?.dispose();
      entry.brass.dispose();
    }
    this.doorLeafGeoCache.clear();
    this.doorWoodSolidMat.dispose();
    this.doorWoodGlassMat.dispose();
    this.doorGlassMat.dispose();
    this.doorBrassMat.dispose();

    for (const bb of this.blackboardCanvases.values()) {
      bb.texture.dispose();
    }
    this.blackboardCanvases.clear();

    for (const pw of this.photoWallCanvases) {
      pw.texture.dispose();
    }
    this.photoWallCanvases.length = 0;

    for (const m of this.beaconMeshes) {
      m.geometry.dispose();
      if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
      else m.material.dispose();
    }
    this.beaconMeshes.length = 0;
  }
}

function loadCrossOriginImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}
