import * as THREE from "three";

import { resolveAuthImageUrl, type PhotoWallEntry } from "../bbs/api";
import type { ActionName, BlackboardData, CampusMeta, DoorMeta, RoomMeta } from "../types";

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
 * - Sittable chairs & Infirmary rest bed spots
 */
export class CampusInteractables {
  readonly group = new THREE.Group();
  readonly spots: CampusInteractSpot[] = [];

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

  constructor(meta: CampusMeta) {
    const roomMap = new Map<string, RoomMeta>();
    for (const rm of meta.rooms) roomMap.set(rm.name, rm);
    const floorY = (f: number) =>
      meta.floors?.[String(f)]?.floor_y ?? meta.floor1_y + (f - 1) * (meta.floor_height ?? 3.6);

    // 1. Animated 3D Doors for ALL openable 1F / 2F / 3F doorways
    for (const door of meta.doors || []) {
      if (!door.openable) continue;
      this.createAnimatedDoor(door);
    }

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

    // 5. Exact Chair Interactive Spots across 1F / 2F / 3F (sitting is strictly chair-only!)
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
  }

  private buildDoorLeafMesh(
    width: number,
    height: number,
    isGlass: boolean,
    handleOnFarSide: boolean,
  ): THREE.Group {
    const leaf = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({
      color: isGlass ? 0x3b2618 : 0x5c361d,
      roughness: 0.45,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xaad4e6,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xc29b48,
      roughness: 0.35,
      metalness: 0.8,
    });

    const thick = 0.052;
    const lowerH = isGlass ? height * 0.24 : height * 0.47;

    // Lower solid panel
    const lower = new THREE.Mesh(new THREE.BoxGeometry(width, lowerH, thick), woodMat);
    lower.position.set(width * 0.5, lowerH * 0.5 + 0.01, 0);
    lower.castShadow = true;
    lower.receiveShadow = true;
    leaf.add(lower);

    // Side stiles & top rail
    const stileW = 0.085;
    const upperH = height - lowerH - 0.02;
    const leftStile = new THREE.Mesh(new THREE.BoxGeometry(stileW, upperH, thick), woodMat);
    leftStile.position.set(stileW * 0.5, lowerH + upperH * 0.5, 0);
    const rightStile = new THREE.Mesh(new THREE.BoxGeometry(stileW, upperH, thick), woodMat);
    rightStile.position.set(width - stileW * 0.5, lowerH + upperH * 0.5, 0);
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.095, thick), woodMat);
    topRail.position.set(width * 0.5, height - 0.05, 0);
    leaf.add(leftStile, rightStile, topRail);

    // Upper glazed vision panel + cross muntins
    const gw = Math.max(0.1, width - stileW * 2);
    const gh = Math.max(0.1, upperH - 0.095);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(gw, gh, 0.018), glassMat);
    glass.position.set(width * 0.5, lowerH + gh * 0.5, 0);
    const vMuntin = new THREE.Mesh(new THREE.BoxGeometry(0.028, gh, 0.036), woodMat);
    vMuntin.position.set(width * 0.5, lowerH + gh * 0.5, 0);
    const hMuntin = new THREE.Mesh(new THREE.BoxGeometry(gw, 0.028, 0.036), woodMat);
    hMuntin.position.set(width * 0.5, lowerH + gh * 0.5, 0);
    leaf.add(glass, vMuntin, hMuntin);

    // Brass handle on both sides
    const hx = handleOnFarSide ? width - 0.09 : 0.09;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.16, 0.11), brassMat);
    handle.position.set(hx, 0.98, 0);
    leaf.add(handle);

    return leaf;
  }

  private createAnimatedDoor(door: DoorMeta): void {
    const baseRotY = door.axis === "X" ? 0 : -Math.PI / 2;
    const pivots: Array<{ pivot: THREE.Group; openSign: number }> = [];

    if (door.isDouble) {
      const halfW = Math.max(0.32, door.width * 0.5 - 0.008);

      // Left leaf hinged at p0
      const pivotL = new THREE.Group();
      pivotL.position.set(door.p0[0], door.p0[1], door.p0[2]);
      pivotL.rotation.y = baseRotY;
      pivotL.add(this.buildDoorLeafMesh(halfW, door.height, door.isGlass, true));
      this.group.add(pivotL);
      pivots.push({ pivot: pivotL, openSign: 1 });

      // Right leaf hinged at p1, rotated 180 deg in wall plane so leaf extends back toward center
      const pivotR = new THREE.Group();
      pivotR.position.set(door.p1[0], door.p1[1], door.p1[2]);
      pivotR.rotation.y = baseRotY + Math.PI;
      pivotR.add(this.buildDoorLeafMesh(halfW, door.height, door.isGlass, true));
      this.group.add(pivotR);
      pivots.push({ pivot: pivotR, openSign: -1 });
    } else {
      const pivot = new THREE.Group();
      pivot.position.set(door.p0[0], door.p0[1], door.p0[2]);
      pivot.rotation.y = baseRotY;
      pivot.add(this.buildDoorLeafMesh(door.width - 0.01, door.height, door.isGlass, true));
      this.group.add(pivot);
      pivots.push({ pivot, openSign: 1 });
    }

    const spot: CampusInteractSpot = {
      id: door.id,
      kind: "door",
      label: `打开「${door.roomName}」门`,
      pos: new THREE.Vector3(door.center[0], door.center[1], door.center[2]),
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
    for (const s of this.spots) {
      // Strictly check vertical floor separation so 1F/2F/3F spots never bleed across floors!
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
    return best;
  }

  update(dt: number, elapsedSec: number): void {
    // Animate swinging doors smoothly
    const alpha = 1 - Math.exp(-9 * dt);
    for (const rig of this.animatedDoors.values()) {
      if (Math.abs(rig.targetAngle - rig.currentAngle) > 0.002) {
        rig.currentAngle += (rig.targetAngle - rig.currentAngle) * alpha;
        const baseRotY = rig.meta.axis === "X" ? 0 : -Math.PI / 2;
        for (let i = 0; i < rig.pivots.length; i++) {
          const item = rig.pivots[i];
          const initRot = i === 1 ? baseRotY + Math.PI : baseRotY;
          item.pivot.rotation.y = initRot + item.openSign * rig.currentAngle;
        }
      }
    }

    for (let i = 0; i < this.beaconMeshes.length; i++) {
      const m = this.beaconMeshes[i];
      const baseY = typeof m.userData.baseY === "number" ? m.userData.baseY : 2.1;
      m.rotation.y = elapsedSec * 1.4 + i;
      m.position.y = baseY + Math.sin(elapsedSec * 2.2 + i) * 0.08;
    }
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
