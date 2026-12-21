import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { resolveAuthImageUrl, type PhotoWallEntry } from "../bbs/api";
import type { ActionName, BlackboardData, CampusMeta, DoorMeta, RoomMeta } from "../types";
import {
  INST_KIND_DOOR,
  inferFloorFromNameAndY,
  type CampusVisibilityCuller,
  type InstancedPoolRegistration,
} from "./culling";

export type InteractKind = "door" | "blackboard" | "photo_wall" | "radio" | "seat";

export interface CampusInteractSpot {
  id: string;
  kind: InteractKind;
  label: string;
  pos: THREE.Vector3;
  radius: number;
  roomId?: string;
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
 * - Sittable chairs & Infirmary rest bed spots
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
  private beaconSpecs: Array<{ x: number; baseY: number; z: number; colorHex: number }> = [];
  private beaconInstMesh: THREE.InstancedMesh | null = null;
  private doorInstancedMeshes: THREE.InstancedMesh[] = [];
  private doorPoolRegistrations: InstancedPoolRegistration[] = [];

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

    // 2. Interactive 3D Blackboards on FRONT wall across 1F & 2F signature rooms
    for (const rName of ["一年A班", "一年B班", "影研社", "轻音部", "二年A班", "三年A班"]) {
      const rm = roomMap.get(rName);
      if (!rm) continue;
      this.createFrontBlackboardProp(rm, floorY(rm.floor || 1));
    }

    // 3. 3D Campus Photo Walls on REAR wall
    for (const rName of ["影研社", "一年A班"]) {
      const rm = roomMap.get(rName);
      if (!rm) continue;
      this.createRearPhotoWallProp(rm, floorY(rm.floor || 1));
    }

    // 4. Campus Broadcast Radio Console (2F 放送室 ONLY)
    const broadcastRm = roomMap.get("放送室");
    if (broadcastRm) {
      this.createRadioProp(
        "radio_2f_broadcast",
        "2F 放送室 · 校园广播站",
        new THREE.Vector3(
          broadcastRm.center[0],
          floorY(broadcastRm.floor || 2),
          broadcastRm.center[2],
        ),
        0,
      );
    }

    // 5. Exact Chair Interactive Spots across 1F / 2F / 3F / 4F & standalone venues (sitting is strictly chair-only!)
    for (const ch of meta.chairs || []) {
      const pos = new THREE.Vector3(ch.pos[0], ch.pos[1], ch.pos[2]);
      const standPos = new THREE.Vector3(ch.standPos[0], ch.standPos[1], ch.standPos[2]);
      this.spots.push({
        id: ch.id,
        kind: "seat",
        label: ch.label,
        pos,
        standPos,
        radius: ch.roomName === "操场看台" ? 1.95 : 1.25,
        roomId: ch.roomName,
        chairId: ch.id,
        seatAction: "Act_Sit",
        seatRotY: ch.rotY,
      });
    }

    // Infirmary rest bed spot (1F) & Tatami rest spot (2F 和室)
    const infirmary = roomMap.get("保健室");
    if (infirmary) {
      const pos = new THREE.Vector3(infirmary.center[0], floorY(1), infirmary.center[2]);
      this.addSpotBeacon(pos, 0x6ba8c9);
      this.spots.push({
        id: "bed_保健室",
        kind: "seat",
        label: "在保健室躺平休息",
        pos,
        radius: 1.8,
        roomId: "保健室",
        seatAction: "Act_Lie",
        seatRotY: Math.PI / 2,
      });
    }
    const tatami = roomMap.get("和室");
    if (tatami) {
      const pos = new THREE.Vector3(tatami.center[0], floorY(2), tatami.center[2]);
      this.addSpotBeacon(pos, 0x8bb082);
      this.spots.push({
        id: "seat_和室",
        kind: "seat",
        label: "在 2F 和室榻榻米坐下",
        pos,
        radius: 1.9,
        roomId: "和室",
        seatAction: "Act_Sit",
        seatRotY: 0,
      });
    }

    this.finalizeBeaconInstancedMesh();
    this.buildSpotSpatialIndex();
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
  ): DoorLeafGeometries {
    const key = `${width.toFixed(3)}_${height.toFixed(3)}_${isGlass ? 1 : 0}_${handleOnFarSide ? 1 : 0}`;
    const cached = this.doorGeoCache.get(key);
    if (cached) return cached;

    const thick = 0.052;
    const lowerH = isGlass ? height * 0.24 : height * 0.47;
    const stileW = 0.085;
    const upperH = height - lowerH - 0.02;
    const gw = Math.max(0.1, width - stileW * 2);
    const gh = Math.max(0.1, upperH - 0.095);

    const makeBox = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(x, y, z);
      return g;
    };

    const woodParts = [
      makeBox(width, lowerH, thick, width * 0.5, lowerH * 0.5 + 0.01, 0),
      makeBox(stileW, upperH, thick, stileW * 0.5, lowerH + upperH * 0.5, 0),
      makeBox(stileW, upperH, thick, width - stileW * 0.5, lowerH + upperH * 0.5, 0),
      makeBox(width, 0.095, thick, width * 0.5, height - 0.05, 0),
      makeBox(0.028, gh, 0.036, width * 0.5, lowerH + gh * 0.5, 0),
      makeBox(gw, 0.028, 0.036, width * 0.5, lowerH + gh * 0.5, 0),
    ];
    const wood = mergeGeometries(woodParts, false);
    for (const p of woodParts) p.dispose();
    if (!wood) {
      throw new Error("Failed to merge door wood geometry");
    }

    const glass = makeBox(gw, gh, 0.018, width * 0.5, lowerH + gh * 0.5, 0);
    const hx = handleOnFarSide ? width - 0.09 : 0.09;
    const brass = makeBox(0.032, 0.16, 0.11, hx, 0.98, 0);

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
      leaves.push(
        this.enqueueDoorLeaf(
          door.width - 0.01,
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
    }

    const spot: CampusInteractSpot = {
      id: door.id,
      kind: "door",
      label: `打开「${door.roomName}」门`,
      pos: new THREE.Vector3(door.center[0], spotY, door.center[2]),
      radius: 2.25,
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
   * Mount interactive chalkboard on the FRONT wall (East wall = maxX) right behind the teacher podium,
   * facing West (-X) toward the student desks!
   */
  private createFrontBlackboardProp(rm: RoomMeta, floorY: number): void {
    const b = rm.bounds_three;
    // Matches build_furniture.py: teacher_podium sits at (x1 - 0.55), static board surface at x1 - 0.45 facing -X
    const x = b.maxX - 0.465;
    const z = (b.minZ + b.maxZ) * 0.5;

    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 512;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.blackboardCanvases.set(rm.name, { canvas, texture });

    const frame = new THREE.Group();
    frame.position.set(x, floorY + 1.625, z);
    frame.rotation.y = -Math.PI / 2; // Front faces -X (toward class desks)

    const boardMat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85 });
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(3.74, 1.32), boardMat);
    frame.add(surface);
    this.group.add(frame);

    const interactPos = new THREE.Vector3(b.maxX - 1.65, floorY, z);
    this.addSpotBeacon(interactPos, 0x7aa3c4);
    this.spots.push({
      id: `bb_${rm.name}`,
      kind: "blackboard",
      label: `书写 / 涂鸦「${rm.name} 黑板」`,
      pos: interactPos,
      radius: 2.8,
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
   * Mount Campus Photo Wall on the REAR wall (West wall = minX), facing East (+X) into the classroom.
   */
  private createRearPhotoWallProp(rm: RoomMeta, floorY: number): void {
    const b = rm.bounds_three;
    const x = b.minX + 0.16;
    const z = (b.minZ + b.maxZ) * 0.5;

    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 512;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.photoWallCanvases.push({ canvas, texture });

    const wallGroup = new THREE.Group();
    wallGroup.position.set(x, floorY + 1.72, z);
    wallGroup.rotation.y = Math.PI / 2; // Faces +X into room

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x3b2a20, roughness: 0.55 });
    const backing = new THREE.Mesh(new THREE.BoxGeometry(3.45, 1.78, 0.08), frameMat);
    const surfMat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 });
    const surf = new THREE.Mesh(new THREE.PlaneGeometry(3.28, 1.62), surfMat);
    surf.position.z = 0.045;

    wallGroup.add(backing, surf);
    this.group.add(wallGroup);

    const interactPos = new THREE.Vector3(x + 1.15, floorY, z);
    this.addSpotBeacon(interactPos, 0xd4a96a);
    this.spots.push({
      id: `photowall_${rm.name}`,
      kind: "photo_wall",
      label: `浏览「${rm.name} · 校园精选照片墙」`,
      pos: interactPos,
      radius: 2.8,
      roomId: rm.name,
    });

    this.redrawPhotoWalls();
  }

  private createRadioProp(
    id: string,
    label: string,
    pos: THREE.Vector3,
    rotY: number,
  ): void {
    const g = new THREE.Group();
    g.position.copy(pos);
    g.rotation.y = rotY;

    const standMat = new THREE.MeshStandardMaterial({ color: 0x3d2a1d, roughness: 0.55 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.02, 0.42), standMat);
    body.position.y = 0.51;

    const screenMat = new THREE.MeshBasicMaterial({ color: 0x8ea9c4 });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.22), screenMat);
    screen.position.set(0, 0.84, 0.215);

    const speakerMat = new THREE.MeshStandardMaterial({ color: 0x22201d, roughness: 0.8 });
    const spk = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.04), speakerMat);
    spk.position.set(0, 0.42, 0.21);

    g.add(body, screen, spk);
    this.group.add(g);

    this.addSpotBeacon(pos, 0x8ea9c4);
    this.spots.push({
      id,
      kind: "radio",
      label,
      pos: pos.clone(),
      radius: 2.5,
    });
  }

  updateBlackboard(data: BlackboardData): void {
    this.blackboardsData.set(data.roomId, data);
    this.drawBlackboardCanvas(data.roomId, data);
  }

  getBlackboard(roomId: string): BlackboardData {
    return (
      this.blackboardsData.get(roomId) || {
        roomId,
        roomName: `${roomId} 黑板`,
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
    const { canvas, texture } = entry;
    const ctx = canvas.getContext("2d")!;

    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, "#1d3d2f");
    grad.addColorStop(1, "#142c22");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

    ctx.fillStyle = "rgba(205, 240, 224, 0.88)";
    ctx.font = "bold 28px 'Microsoft YaHei', sans-serif";
    ctx.fillText(`✦ ${data.roomName}`, 42, 66);

    ctx.fillStyle = "rgba(255, 255, 255, 0.58)";
    ctx.font = "20px 'Microsoft YaHei', sans-serif";
    ctx.fillText(`最后更新：${data.updatedBy}`, canvas.width - 310, 64);

    ctx.fillStyle = "#f4fff8";
    ctx.font = "30px 'Microsoft YaHei', sans-serif";
    const lines = (data.text || "").split(/\r?\n/);
    let y = 124;
    for (const rawLine of lines) {
      for (let i = 0; i < Math.max(1, rawLine.length); i += 28) {
        if (y > canvas.height - 44) break;
        ctx.fillText(rawLine.slice(i, i + 28), 46, y);
        y += 42;
      }
    }

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const stroke of data.strokes || []) {
      if (stroke.points.length < 2) continue;
      ctx.strokeStyle = stroke.color || "#ffffff";
      ctx.lineWidth = stroke.width || 4;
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
    let best: CampusInteractSpot | null = null;
    let bestScore = Infinity;
    const baseCx = Math.floor(pos.x / SPOT_CELL_SIZE);
    const baseCz = Math.floor(pos.z / SPOT_CELL_SIZE);

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = this.spotGrid.get(`${baseCx + dx},${baseCz + dz}`);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const s = bucket[i];
          // Strictly check vertical floor separation so 1F/2F/3F/4F spots never bleed across floors!
          if (Math.abs(pos.y - s.pos.y) > 1.75) continue;
          const d = Math.hypot(pos.x - s.pos.x, pos.z - s.pos.z);
          if (d <= s.radius) {
            const weight =
              s.kind === "door"
                ? 0.72
                : s.kind === "blackboard" || s.kind === "photo_wall" || s.kind === "radio"
                  ? 0.85
                  : 1.0;
            const score = d * weight;
            if (score < bestScore) {
              best = s;
              bestScore = score;
            }
          }
        }
      }
    }
    return best;
  }

  /**
   * Returns up to `maxCount` nearest openable doors on the player's floor for live
   * doorway shadow casting & baked-volume threshold light modulation.
   */
  getNearestDoorsForLighting(
    pos: THREE.Vector3,
    maxDist = 14,
    maxCount = 4,
  ): DoorLightingSample[] {
    const out: DoorLightingSample[] = [];
    const maxDistSq = maxDist * maxDist;
    const baseCx = Math.floor(pos.x / SPOT_CELL_SIZE);
    const baseCz = Math.floor(pos.z / SPOT_CELL_SIZE);
    const cellRadius = Math.ceil(maxDist / SPOT_CELL_SIZE);

    for (let dx = -cellRadius; dx <= cellRadius; dx++) {
      for (let dz = -cellRadius; dz <= cellRadius; dz++) {
        const bucket = this.spotGrid.get(`${baseCx + dx},${baseCz + dz}`);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const s = bucket[i];
          if (s.kind !== "door" || !s.doorId) continue;
          const rig = this.animatedDoors.get(s.doorId);
          if (!rig) continue;
          if (Math.abs(pos.y - rig.meta.center[1]) > 2.2) continue;
          const ox = rig.meta.center[0] - pos.x;
          const oz = rig.meta.center[2] - pos.z;
          const dSq = ox * ox + oz * oz;
          if (dSq > maxDistSq) continue;
          const openRatio = Math.max(
            0,
            Math.min(1, Math.abs(rig.currentAngle) / (Math.PI * 0.5)),
          );
          out.push({
            id: rig.meta.id,
            x: rig.meta.center[0],
            y: rig.meta.center[1],
            z: rig.meta.center[2],
            axis: rig.meta.axis,
            width: rig.meta.width,
            height: rig.meta.height,
            openRatio,
            isGlass: rig.meta.isGlass,
            distSq: dSq,
          });
        }
      }
    }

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
