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
  | "archive_shelf"
  | "gomoku"
  | "instrument_piano"
  | "instrument_guitar"
  | "instrument_drum"
  | "instrument_bass"
  | "instrument_trumpet"
  | "instrument_violin"
  | "cassette_recorder";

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

interface AnimatedDoorRig {
  meta: DoorMeta;
  isOpen: boolean;
  currentAngle: number;
  targetAngle: number;
  pivots: Array<{ pivot: THREE.Group; openSign: number }>;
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
export class CampusInteractables {
  readonly group = new THREE.Group();
  readonly spots: CampusInteractSpot[] = [];

  private dynamicSpotsByRoom = new Map<string, CampusInteractSpot[]>();
  private dynamicBlackboardMeshesByRoom = new Map<string, THREE.Object3D[]>();
  private animatedDoors = new Map<string, AnimatedDoorRig>();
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
    roughness: 0.62,
  });
  private readonly doorWoodGlassMat = new THREE.MeshStandardMaterial({
    name: "Mat_door_wood_glass",
    color: 0x3b2618,
    roughness: 0.62,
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
  private readonly doorFrostedGlassTex: THREE.CanvasTexture | null;
  private readonly doorFrostedGlassMat: THREE.MeshStandardMaterial;
  private readonly doorBrassMat = new THREE.MeshStandardMaterial({
    name: "Mat_door_brass",
    color: 0xc29b48,
    roughness: 0.35,
    metalness: 0.8,
  });

  constructor(meta: CampusMeta) {
    // Procedural frosted glass texture (milky etched privacy glass so interior is hidden from outside)
    if (typeof document !== "undefined") {
      const fCanvas = document.createElement("canvas");
      fCanvas.width = 128;
      fCanvas.height = 128;
      const fCtx = fCanvas.getContext("2d");
      if (fCtx) {
        const imgData = fCtx.createImageData(128, 128);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const grain = 212 + ((i * 29 + (i >> 2) * 17) % 26);
          d[i] = Math.min(255, grain - 4);
          d[i + 1] = Math.min(255, grain + 2);
          d[i + 2] = Math.min(255, grain + 8);
          d[i + 3] = 255;
        }
        fCtx.putImageData(imgData, 0, 0);
      }
      const tex = new THREE.CanvasTexture(fCanvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(3, 4);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.doorFrostedGlassTex = tex;
    } else {
      this.doorFrostedGlassTex = null;
    }
    this.doorFrostedGlassMat = new THREE.MeshStandardMaterial({
      name: "Mat_door_frosted_panel",
      color: 0xdbe7ee,
      map: this.doorFrostedGlassTex,
      roughness: 0.88,
      metalness: 0.04,
      transparent: false,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    const roomMap = new Map<string, RoomMeta>();
    for (const rm of meta.rooms) roomMap.set(rm.name, rm);
    const floorY = (f: number) =>
      meta.floors?.[String(f)]?.floor_y ?? meta.floor1_y + (f - 1) * (meta.floor_height ?? 3.6);

    // 1. Animated 3D Doors for ALL openable 1F / 2F / 3F doorways
    for (const door of meta.doors || []) {
      if (!door.openable) continue;
      this.createAnimatedDoor(door);
    }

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

    // 4C. School History Museum: 1F Archive Bookshelves + 2F Center Office Desk/Chair/Guestbook
    if (meta.open_standalone_bounds?.museum) {
      const mBounds = meta.open_standalone_bounds.museum;
      const f1Y = mBounds.floorYs?.[0] ?? mBounds.groundY;
      const f2Y = mBounds.floorYs?.[1] ?? f1Y + 3.6;
      this.createMuseumArchiveAndDesk(f1Y, f2Y);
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

  private isDoorFrosted(door: DoorMeta): boolean {
    if (door.isFrosted) return true;
    const label = `${door.roomName || ""} ${door.id || ""}`;
    return /操场器材仓库|入口大门|正门|通道门|_shed_|_museum_|_gym1_|_obs_/.test(label);
  }

  private buildDoorLeafMesh(
    width: number,
    height: number,
    isGlass: boolean,
    handleOnFarSide: boolean,
    isStall = false,
    isFrosted = false,
  ): THREE.Group {
    const leaf = new THREE.Group();
    const woodMat = isGlass || isStall ? this.doorWoodGlassMat : this.doorWoodSolidMat;
    const geos = this.getDoorLeafGeometries(width, height, isGlass, handleOnFarSide, isStall);

    const woodMesh = new THREE.Mesh(geos.wood, woodMat);
    woodMesh.castShadow = !isStall;
    woodMesh.receiveShadow = true;
    leaf.add(woodMesh);

    if (geos.glass) {
      const glassMesh = new THREE.Mesh(
        geos.glass,
        isFrosted ? this.doorFrostedGlassMat : this.doorGlassMat,
      );
      glassMesh.castShadow = false;
      glassMesh.receiveShadow = isFrosted;
      leaf.add(glassMesh);
    }

    const brassMesh = new THREE.Mesh(geos.brass, this.doorBrassMat);
    brassMesh.castShadow = false;
    brassMesh.receiveShadow = false;
    leaf.add(brassMesh);

    return leaf;
  }

  private createAnimatedDoor(door: DoorMeta): void {
    const baseRotY = door.axis === "X" ? 0 : -Math.PI / 2;
    const pivots: Array<{ pivot: THREE.Group; openSign: number }> = [];
    const frosted = this.isDoorFrosted(door);

    if (door.isDouble) {
      const halfW = Math.max(0.32, door.width * 0.5 - 0.008);

      // Left leaf hinged at p0
      const pivotL = new THREE.Group();
      pivotL.position.set(door.p0[0], door.p0[1], door.p0[2]);
      pivotL.rotation.y = baseRotY;
      pivotL.add(this.buildDoorLeafMesh(halfW, door.height, door.isGlass, true, false, frosted));
      this.group.add(pivotL);
      pivots.push({ pivot: pivotL, openSign: 1 });

      // Right leaf hinged at p1, rotated 180 deg in wall plane so leaf extends back toward center
      const pivotR = new THREE.Group();
      pivotR.position.set(door.p1[0], door.p1[1], door.p1[2]);
      pivotR.rotation.y = baseRotY + Math.PI;
      pivotR.add(this.buildDoorLeafMesh(halfW, door.height, door.isGlass, true, false, frosted));
      this.group.add(pivotR);
      pivots.push({ pivot: pivotR, openSign: -1 });
    } else {
      const isStall = door.kind === "door_stall";
      const pivot = new THREE.Group();
      pivot.position.set(door.p0[0], door.p0[1], door.p0[2]);
      pivot.rotation.y = baseRotY;
      pivot.add(this.buildDoorLeafMesh(door.width - 0.01, door.height, door.isGlass, true, isStall, frosted));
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
      pivots,
      spot,
    });
  }

  setDoorOpen(doorId: string, open: boolean): void {
    const rig = this.animatedDoors.get(doorId);
    if (!rig) return;
    rig.isOpen = open;
    rig.targetAngle = open ? Math.PI * 0.49 : 0; // Smooth 88° swing
    rig.spot.label = `${open ? "关闭" : "打开"}「${rig.meta.roomName}」门`;
  }

  isDoorOpen(doorId: string): boolean {
    return this.animatedDoors.get(doorId)?.isOpen ?? false;
  }

  /**
   * 1F 校史馆: registers interactive spots on the 4 Taisho Archive Bookshelves (archived guestbooks & future tapes).
   * 2F 校史馆: builds a Taisho-era single office desk + properly-facing office chair + open guestbook
   * in the center of 2F (replacing the old miniature diorama table).
   */
  private createMuseumArchiveAndDesk(floor1Y: number, floor2Y: number): void {
    // 1F Archive Bookshelf interactive spots ([E] opens the Museum Archive Shelf viewer)
    const shelfCoords: Array<[number, number, string]> = [
      [23.2, -55.2, "西南区档案书架"],
      [23.2, -61.8, "西北区档案书架"],
      [29.6, -55.2, "东南区档案书架"],
      [29.6, -61.8, "东北区档案书架"],
    ];
    shelfCoords.forEach(([sx, sz, label], idx) => {
      this.spots.push({
        id: `museum_archive_shelf_${idx + 1}`,
        kind: "archive_shelf",
        label: `翻阅「校史馆 · ${label}」`,
        pos: new THREE.Vector3(sx, floor1Y, sz),
        radius: 2.35,
        roomId: "校史馆",
        roomKey: "1F_校史馆",
      });
    });

    // 2F Center Curatorial Single Office Desk + Chair + Guestbook (facing South +Z toward 2F hall)
    const deskX = 25.8;
    const deskZ = -58.5;
    const chairX = 25.8;
    const chairZ = -59.22;

    const woodDark = new THREE.MeshStandardMaterial({ color: 0x4b2e1b, roughness: 0.58 });
    const woodTop = new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.48 });
    const blotterMat = new THREE.MeshStandardMaterial({ color: 0x264c3d, roughness: 0.85 });

    const deskGroup = new THREE.Group();
    deskGroup.position.set(deskX, floor2Y, deskZ);

    const addPart = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
    ) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      deskGroup.add(mesh);
    };

    // Desktop surface (1.28m wide along X, 0.68m deep along Z, top at Y = 0.75m)
    addPart(1.28, 0.05, 0.68, 0, 0.725, 0, woodTop);
    // Green felt desk blotter pad
    addPart(0.70, 0.008, 0.46, -0.10, 0.754, 0.02, blotterMat);
    // Modesty panel on visitor (+Z South) front side
    addPart(1.18, 0.54, 0.035, 0, 0.43, 0.29, woodDark);
    // Right-hand (+X East) 3-drawer cabinet pedestal (drawers face North -Z toward seated person)
    addPart(0.40, 0.68, 0.58, 0.40, 0.34, 0.0, woodDark);
    for (const dy of [0.16, 0.36, 0.56]) {
      addPart(0.34, 0.14, 0.02, 0.40, dy, -0.295, woodTop);
      addPart(0.10, 0.02, 0.025, 0.40, dy, -0.312, this.doorBrassMat);
    }
    // Left-hand (-X West) sturdy desk legs & stretcher
    addPart(0.055, 0.70, 0.055, -0.58, 0.35, -0.27, woodDark);
    addPart(0.055, 0.70, 0.055, -0.58, 0.35, 0.27, woodDark);
    addPart(0.04, 0.04, 0.54, -0.58, 0.14, 0, woodDark);
    this.group.add(deskGroup);

    // Matching single wooden chair behind desk on North (-Z) side, facing South (+Z) toward desk!
    // (buildDecorAssetMesh("chair") has backrest at -Z and faces +Z at rotY = 0)
    const chairMesh = buildDecorAssetMesh("chair");
    chairMesh.position.set(chairX, floor2Y, chairZ);
    chairMesh.rotation.y = 0;
    this.group.add(chairMesh);

    // Open leather-bound Museum Guestbook on desk top
    const bookMesh = buildDecorAssetMesh("book_set");
    bookMesh.position.set(deskX - 0.10, floor2Y + 0.754, deskZ + 0.02);
    bookMesh.rotation.y = 0;
    this.group.add(bookMesh);

    // [R] Sittable Office Chair Spot (facing South +Z toward desk)
    this.spots.push({
      id: "chair_2f_museum_desk",
      kind: "seat",
      label: "坐在「校史馆2F」单人办公椅上",
      pos: new THREE.Vector3(chairX, floor2Y, chairZ),
      standPos: new THREE.Vector3(chairX - 0.95, floor2Y, chairZ),
      radius: 1.35,
      roomId: "校史馆",
      chairId: "chair_2f_museum_desk",
      seatAction: "Act_Sit",
      seatRotY: 0,
    });

    // [E] Persistent Interactive Guestbook Spot (uses existing /api/guestbooks/:bookKey)
    this.spots.push({
      id: "spot_museum_guestbook",
      kind: "book_guestbook",
      label: "翻阅 / 书写「校史馆留言簿」",
      pos: new THREE.Vector3(deskX, floor2Y, deskZ + 0.55),
      radius: 2.15,
      roomId: "校史馆",
      roomKey: "2F_校史馆",
      itemId: "museum_guestbook",
    });
  }

  private addSpotBeacon(pos: THREE.Vector3, colorHex: number): void {
    const geo = new THREE.OctahedronGeometry(0.11, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.78,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos.x, pos.y + 1.95, pos.z);
    m.userData.baseY = pos.y + 1.95;
    this.group.add(m);
    this.beaconMeshes.push(m);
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

    for (let i = 0; i < this.beaconMeshes.length; i++) {
      const m = this.beaconMeshes[i];
      const baseY = typeof m.userData.baseY === "number" ? m.userData.baseY : 2.1;
      m.rotation.y = elapsedSec * 1.4 + i;
      m.position.y = baseY + Math.sin(elapsedSec * 2.2 + i) * 0.08;
    }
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
    this.doorFrostedGlassMat.dispose();
    this.doorFrostedGlassTex?.dispose();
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
