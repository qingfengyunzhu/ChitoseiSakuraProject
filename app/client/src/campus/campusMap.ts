import "./campusMap.css";

import type { CampusMeta } from "../types";
import type { CampusWorld } from "./world";

const OPEN_PLAN_ZONE_NAMES = new Set([
  "阅览室",
  "图书室_1F",
  "资料室_1F东",
  "讨论室",
  "图书室_2F",
  "静音自习室",
  "研讨空间_2F南",
  "研讨空间_3F",
]);

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cleanDisplayName(rawName: string): string {
  let clean = rawName
    .replace(/_\dF.*$/, "")
    .replace(/_音乐$/, "准备")
    .trim();
  if (clean.startsWith("WC")) clean = "WC";
  return clean || rawName;
}

function formatMapRoomLines(rawName: string, roomW: number, roomH: number): string[] {
  const clean = cleanDisplayName(rawName);

  // Short labels always stay on a single line
  if (clean.length <= 3) return [clean];

  // Semantic split points for long Japanese/Chinese room names so narrow rooms never overlap
  const semanticSplits: Record<string, string[]> = {
    教职工更衣室: ["教职工", "更衣室"],
    教职工休息室: ["教职工", "休息室"],
    校友会办公室: ["校友会", "办公室"],
    学生会办公室: ["学生会", "办公室"],
    学生指导室: ["学生", "指导室"],
    第一接待室: ["第一", "接待室"],
    第二接待室: ["第二", "接待室"],
    静音自习室: ["静音", "自习室"],
    魔法研究社: ["魔法", "研究社"],
    计算机教室: ["计算机", "教室"],
    物理实验室: ["物理", "实验室"],
    化学实验室: ["化学", "实验室"],
    生物实验室: ["生物", "实验室"],
    社会科教室: ["社会科", "教室"],
    家庭科教室: ["家庭科", "教室"],
    美术教室: ["美术", "教室"],
    音乐教室: ["音乐", "教室"],
    理科教室: ["理科", "教室"],
    家政教室: ["家政", "教室"],
    阶梯教室: ["阶梯", "教室"],
    研讨空间: ["研讨", "空间"],
    社团教室: ["社团", "教室"],
    专业教室: ["专业", "教室"],
    通用教室: ["通用", "教室"],
  };

  if (semanticSplits[clean]) {
    if (roomW < clean.length * 6.2 || roomH >= roomW * 0.85) {
      return semanticSplits[clean];
    }
    return [clean];
  }

  if (clean.length >= 5 && (roomW < clean.length * 6.0 || roomH > roomW)) {
    const mid = Math.ceil(clean.length / 2);
    return [clean.slice(0, mid), clean.slice(mid)];
  }
  return [clean];
}

function drawFittedRoomLabel(
  ctx: CanvasRenderingContext2D,
  name: string,
  cx: number,
  cy: number,
  roomW: number,
  roomH: number,
  maxFont: number,
  minFont: number,
): void {
  const lines = formatMapRoomLines(name, roomW, roomH);
  const longest = Math.max(...lines.map((l) => l.length));
  const fitByWidth = (roomW * 0.86) / Math.max(1, longest);
  const fitByHeight = (roomH * 0.82) / (lines.length * 1.18);
  const fontSize = Math.max(minFont, Math.min(maxFont, fitByWidth, fitByHeight));
  const lineH = fontSize * 1.16;
  const startY = cy - ((lines.length - 1) * lineH) * 0.5;

  ctx.font = `600 ${fontSize.toFixed(2)}px system-ui, "Microsoft YaHei", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#263c54";
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], cx, startY + i * lineH);
  }
}

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Pre-renders clean flat Japan Blues architectural floorplans for 1F, 2F, and 3F
 * onto offscreen canvases so minimap & full map draw smoothly at 60 FPS.
 */
export class CampusFloorplanSurface {
  readonly meta: CampusMeta;
  readonly canvases = new Map<number, HTMLCanvasElement>();
  readonly labeledCanvases = new Map<number, HTMLCanvasElement>();
  readonly scale = 4; // pixels per grid cell
  readonly labelSupersample = 2; // 2x crisp offscreen bake for minimap room labels
  readonly worldMaxX: number;
  readonly worldMaxY: number;

  constructor(meta: CampusMeta) {
    this.meta = meta;
    this.worldMaxX = meta.grid_w * meta.cell_m;
    this.worldMaxY = meta.grid_h * meta.cell_m;

    for (const fnum of [1, 2, 3, 4]) {
      const c = document.createElement("canvas");
      c.width = meta.grid_w * this.scale;
      c.height = meta.grid_h * this.scale;
      this.bakeFloor(fnum, c);
      this.canvases.set(fnum, c);

      // Pre-bake room names onto a 2x supersampled minimap surface ONCE so HUD minimap
      // never calls ctx.font / fillText in its rAF loop!
      const lc = document.createElement("canvas");
      lc.width = c.width * this.labelSupersample;
      lc.height = c.height * this.labelSupersample;
      const lctx = lc.getContext("2d")!;
      lctx.scale(this.labelSupersample, this.labelSupersample);
      lctx.drawImage(c, 0, 0);
      this.bakeMinimapLabels(fnum, lctx);
      this.labeledCanvases.set(fnum, lc);
    }
  }

  getCanvas(floor: number): HTMLCanvasElement {
    return this.canvases.get(floor) || this.canvases.get(1)!;
  }

  getLabeledCanvas(floor: number): HTMLCanvasElement {
    return this.labeledCanvases.get(floor) || this.labeledCanvases.get(1)!;
  }

  private bakeMinimapLabels(fnum: number, ctx: CanvasRenderingContext2D): void {
    for (const rm of this.meta.rooms) {
      if ((rm.floor || 1) !== fnum) continue;
      const b = rm.bounds_three;
      const tl = this.worldToPixel(b.minX, b.minZ);
      const br = this.worldToPixel(b.maxX, b.maxZ);
      const rw = Math.abs(br.px - tl.px);
      const rh = Math.abs(br.py - tl.py);
      const rp = this.worldToPixel(rm.center[0], rm.center[2]);
      drawFittedRoomLabel(ctx, rm.name, rp.px, rp.py, rw, rh, 6.8, 3.6);
    }
    if (this.meta.open_standalone_bounds) {
      ctx.font = "600 7.2px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#2f4258";
      const labelMap: Record<string, string> = {
        gym_1: "第一体育馆",
        playground: "操场",
        canteen: "食堂",
        museum: "校史馆",
        observatory: fnum === 4 ? "天文台穹顶" : "天文台",
        rooftop_terrace: "观海天台",
      };
      for (const [key, zone] of Object.entries(this.meta.open_standalone_bounds)) {
        if (!zone) continue;
        const allowed = zone.floors && zone.floors.length > 0 ? zone.floors : [1];
        if (!allowed.includes(fnum)) continue;
        const p = this.worldToPixel(
          0.5 * (zone.minX + zone.maxX),
          0.5 * (zone.minZ + zone.maxZ),
        );
        ctx.fillText(labelMap[key] || zone.label || key, p.px, p.py);
      }
    }
  }

  worldToPixel(x: number, z: number): { px: number; py: number } {
    const blenderY = -z;
    const col = x / this.meta.cell_m;
    const row = this.meta.grid_h - blenderY / this.meta.cell_m;
    return { px: col * this.scale, py: row * this.scale };
  }

  private bakeFloor(fnum: number, canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext("2d")!;
    const { grid_w, grid_h, cell_types: ct } = this.meta;
    const fg = this.meta.floors?.[String(fnum)];
    const grid = decodeBase64Bytes(fg ? fg.grid_b64 : this.meta.grid_b64);
    const roomGrid = decodeBase64Bytes(
      fg ? fg.room_id_grid_b64 : this.meta.room_id_grid_b64,
    );
    const s = this.scale;

    ctx.fillStyle = fnum === 1 ? "#ecebe4" : "#e3e5e8";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (fg || fnum === 1) {
      for (let r = 0; r < grid_h; r++) {
        for (let c = 0; c < grid_w; c++) {
          const idx = r * grid_w + c;
          const cid = grid[idx];
          const rid = roomGrid[idx];

          let fill = "";
          if (rid > 0) {
            fill = "#d3e2ef";
          } else if (
            cid === ct.corridor ||
            (ct.skybridge !== undefined && cid === ct.skybridge)
          ) {
            fill = "#faf9f5";
          } else if (cid === ct.stair) {
            fill = "#b8cbe0";
          } else if (ct.atrium !== undefined && cid === ct.atrium) {
            fill = "#d8dce2";
          } else if (fnum === 1) {
            if (cid === ct.courtyard) fill = "#dfe8df";
            else if (cid === ct.road) fill = "#e3e1d8";
            else if (cid === ct.parking) fill = "#d8d8d2";
            else if (cid === ct.orange_l || cid === ct.orange_d) fill = "#d6d3c9";
          }

          if (fill) {
            ctx.fillStyle = fill;
            ctx.fillRect(c * s, r * s, s, s);
          }
        }
      }
    }

    // Highlight open standalone venues & 4F rooftop terrace cleanly across their active floors
    if (this.meta.open_standalone_bounds) {
      for (const [key, zone] of Object.entries(this.meta.open_standalone_bounds)) {
        if (!zone) continue;
        const allowed = zone.floors && zone.floors.length > 0 ? zone.floors : [1];
        if (!allowed.includes(fnum)) continue;
        const tl = this.worldToPixel(zone.minX, zone.minZ);
        const br = this.worldToPixel(zone.maxX, zone.maxZ);
        const x = Math.min(tl.px, br.px);
        const y = Math.min(tl.py, br.py);
        const w = Math.abs(br.px - tl.px);
        const h = Math.abs(br.py - tl.py);

        if (key === "playground") {
          ctx.fillStyle = "#d5e4cf";
          ctx.fillRect(x, y, w, h);
          ctx.strokeStyle = "#d4a595";
          ctx.lineWidth = Math.max(4, s * 2.2);
          const padX = w * 0.14;
          const padY = h * 0.13;
          const rw = Math.max(4, w - padX * 2);
          const rh = Math.max(4, h - padY * 2);
          const rad = Math.min(rw, rh) * 0.45;
          ctx.beginPath();
          ctx.roundRect(x + padX, y + padY, rw, rh, rad);
          ctx.stroke();
        } else {
          ctx.fillStyle = key === "rooftop_terrace" ? "#dbe7ec" : "#d3e2ef";
          ctx.fillRect(x, y, w, h);
        }
      }
    }

    // Crisp wall segments for this floor
    if (this.meta.walls && this.meta.walls.length > 0) {
      ctx.strokeStyle = "#485a70";
      ctx.lineWidth = Math.max(1.5, s * 0.28);
      ctx.lineCap = "round";
      ctx.beginPath();
      for (const w of this.meta.walls) {
        if ((w.floor || 1) !== fnum) continue;
        const p0 = this.worldToPixel(w.x0, w.z0);
        const p1 = this.worldToPixel(w.x1, w.z1);
        ctx.moveTo(p0.px, p0.py);
        ctx.lineTo(p1.px, p1.py);
      }
      ctx.stroke();
    }

    // Room outlines for this floor (skip phantom internal lines for open-plan zones)
    ctx.strokeStyle = "#5a7496";
    ctx.lineWidth = 1.2;
    for (const rm of this.meta.rooms) {
      if ((rm.floor || 1) !== fnum) continue;
      if (OPEN_PLAN_ZONE_NAMES.has(rm.name)) continue;
      const b = rm.bounds_three;
      const tl = this.worldToPixel(b.minX, b.minZ);
      const br = this.worldToPixel(b.maxX, b.maxZ);
      const x = Math.min(tl.px, br.px);
      const y = Math.min(tl.py, br.py);
      const w = Math.abs(br.px - tl.px);
      const h = Math.abs(br.py - tl.py);
      ctx.strokeRect(x, y, w, h);
    }
  }
}

/**
 * Top-Right Corner Live Minimap (HUD) — automatically follows player's current floor (1F/2F/3F)
 */
export class CampusMinimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly surface: CampusFloorplanSurface;
  private readonly world: CampusWorld;
  private rafId = 0;
  private disposed = false;
  private lastDrawMs = 0;
  private lastX = NaN;
  private lastZ = NaN;
  private lastRotY = NaN;
  private lastFloor = -1;
  private lastW = 0;
  private lastH = 0;

  constructor(
    canvas: HTMLCanvasElement,
    surface: CampusFloorplanSurface,
    world: CampusWorld,
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.surface = surface;
    this.world = world;
    this.loop(0);
  }

  private loop = (now: number) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    if (now - this.lastDrawMs < 32) return;
    this.draw(now);
  };

  private draw(now: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 152;
    const h = this.canvas.clientHeight || 152;
    const pose = this.world.getLocalPose();
    const curFloor = pose.floor || 1;

    if (
      w === this.lastW &&
      h === this.lastH &&
      curFloor === this.lastFloor &&
      Math.abs(pose.x - this.lastX) < 0.04 &&
      Math.abs(pose.z - this.lastZ) < 0.04 &&
      Math.abs(pose.rotY - this.lastRotY) < 0.015
    ) {
      return;
    }

    this.lastDrawMs = now;
    this.lastX = pose.x;
    this.lastZ = pose.z;
    this.lastRotY = pose.rotY;
    this.lastFloor = curFloor;
    this.lastW = w;
    this.lastH = h;

    if (
      this.canvas.width !== Math.round(w * dpr) ||
      this.canvas.height !== Math.round(h * dpr)
    ) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = curFloor === 1 ? "#ecebe4" : "#e3e5e8";
    ctx.fillRect(0, 0, w, h);

    const { px, py } = this.surface.worldToPixel(pose.x, pose.z);
    const zoom = 1.65;
    const labeled = this.surface.getLabeledCanvas(curFloor);
    const invSuper = 1 / this.surface.labelSupersample;

    ctx.save();
    ctx.translate(w / 2 - px * zoom, h / 2 - py * zoom);
    ctx.scale(zoom * invSuper, zoom * invSuper);
    ctx.drawImage(labeled, 0, 0);
    ctx.restore();

    // Player heading cone & dot at center
    const dirX = Math.sin(pose.rotY);
    const dirY = Math.cos(pose.rotY);
    const angle = Math.atan2(dirY, dirX);

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(angle);

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 22, -0.45, 0.45);
    ctx.closePath();
    ctx.fillStyle = "rgba(0, 122, 255, 0.24)";
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-4.5, -4.5);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4.5, 4.5);
    ctx.closePath();
    ctx.fillStyle = "#007AFF";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    // Crisp floor pill in top-left corner of minimap
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.fillRect(6, 6, 26, 16);
    ctx.strokeStyle = "rgba(72,90,112,0.3)";
    ctx.lineWidth = 1;
    ctx.strokeRect(6, 6, 26, 16);
    ctx.fillStyle = "#162b45";
    ctx.font = "700 10px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${curFloor}F`, 19, 14.5);

    ctx.restore();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
  }
}

export interface FullMapOptions {
  rootEl: HTMLElement;
  surface: CampusFloorplanSurface;
  world: CampusWorld;
  onTeleport: (pos: [number, number, number], label: string) => void;
  onVisibilityChange: (open: boolean) => void;
}

interface MapPlaceItem {
  key: string;
  name: string;
  shortName: string;
  floor: number;
  category: string;
  kind: "landmark" | "room";
  x: number;
  y: number;
  z: number;
  teleportPos: [number, number, number];
  canTeleport: boolean;
}

const LOCATE_ARROW_SVG = `<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
  <path d="M21 3L3 10.53l7.32 2.44L12.76 20.3L21 3z"/>
</svg>`;

const SEARCH_ICON_SVG = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="11" cy="11" r="7.5"/>
  <line x1="20.5" y1="20.5" x2="16.4" y2="16.4"/>
</svg>`;

const MAP_PIN_MINI_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
  <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/>
</svg>`;

/**
 * Full-Screen Campus Map (opened via M key, clicking Minimap, or Phone Map App)
 * Apple Maps-inspired frosted chrome over live 3-floor (1F/2F/3F) floorplans & real 3D bird's-eye mode.
 */
export class CampusFullMapOverlay {
  private readonly opts: FullMapOptions;
  private readonly places: MapPlaceItem[];

  private isOpen = false;
  private viewMode: "2d" | "3d" = "2d";
  private viewFloor = 1;

  // 2D pan & zoom state (+ smooth pan target glide)
  private panX = 0;
  private panY = 0;
  private zoom = 1.55;
  private targetPanX: number | null = null;
  private targetPanY: number | null = null;
  private targetZoom: number | null = null;
  private dragging2D = false;
  private lastX = 0;
  private lastY = 0;

  // Apple Maps bottom sheet state
  private searchQuery = "";
  private selectedPlace: MapPlaceItem | null = null;
  private sheetCollapsed = false;

  private rafId = 0;
  private canvas2D: HTMLCanvasElement | null = null;
  private pinsLayer3D: HTMLElement | null = null;

  private readonly onWindowPointerUp = () => {
    this.dragging2D = false;
  };

  constructor(opts: FullMapOptions) {
    this.opts = opts;
    this.places = this.buildPlaceIndex();
  }

  get opened(): boolean {
    return this.isOpen;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open("2d");
  }

  open(mode: "2d" | "3d" = "2d"): void {
    this.isOpen = true;
    this.viewMode = mode;
    this.viewFloor = this.opts.world.getLocalPose().floor || 1;
    this.searchQuery = "";
    this.selectedPlace = null;
    this.sheetCollapsed = false;
    this.opts.onVisibilityChange(true);
    this.center2DOnPlayer(false);
    this.render();
    this.applyWorldMode();
    this.startLoop();
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("pointerup", this.onWindowPointerUp);
    this.opts.world.setMap3DMode(false);
    this.opts.world.setModalOpen(false);
    this.opts.rootEl.innerHTML = "";
    this.canvas2D = null;
    this.pinsLayer3D = null;
    this.opts.onVisibilityChange(false);
  }

  private buildPlaceIndex(): MapPlaceItem[] {
    const meta = this.opts.surface.meta;
    const items: MapPlaceItem[] = [];
    const seen = new Set<string>();

    for (const lm of meta.landmarks || []) {
      const floor = lm.floor || 1;
      const dedup = `${floor}:${lm.label}`;
      seen.add(dedup);
      items.push({
        key: `lm:${lm.id}`,
        name: lm.label,
        shortName: lm.label,
        floor,
        category: "校园地标",
        kind: "landmark",
        x: lm.pos[0],
        y: lm.pos[1],
        z: lm.pos[2],
        teleportPos: [lm.pos[0], lm.pos[1], lm.pos[2]],
        canTeleport: true,
      });
    }

    // Add standalone 1F gym & playground if not already listed
    if (meta.open_standalone_bounds) {
      const addStandalone = (
        id: string,
        label: string,
        zone?: {
          minX: number;
          maxX: number;
          minZ: number;
          maxZ: number;
          groundY: number;
        },
      ) => {
        if (!zone) return;
        const dedup = `1:${label}`;
        if (seen.has(dedup)) return;
        seen.add(dedup);
        const cx = 0.5 * (zone.minX + zone.maxX);
        const cz = 0.5 * (zone.minZ + zone.maxZ);
        items.push({
          key: `zone:${id}`,
          name: label,
          shortName: label,
          floor: 1,
          category: "开放区域",
          kind: "landmark",
          x: cx,
          y: zone.groundY,
          z: cz,
          teleportPos: [cx, zone.groundY, cz],
          canTeleport: true,
        });
      };
      addStandalone("gym_1", "第一体育馆", meta.open_standalone_bounds.gym_1);
      addStandalone("playground", "操场", meta.open_standalone_bounds.playground);
    }

    for (const rm of meta.rooms || []) {
      const floor = rm.floor || 1;
      const clean = cleanDisplayName(rm.name);
      if (clean === "WC") continue;
      const dedup = `${floor}:${clean}`;
      if (seen.has(dedup)) continue;
      seen.add(dedup);
      items.push({
        key: `rm:${rm.id}`,
        name: clean,
        shortName: clean,
        floor,
        category: rm.category || (rm.open ? "开放教室" : "校园房间"),
        kind: "room",
        x: rm.center[0],
        y: rm.center[1],
        z: rm.center[2],
        teleportPos: rm.door_anchor || rm.center,
        canTeleport: Boolean(rm.open),
      });
    }

    return items;
  }

  private getFilteredPlaces(): MapPlaceItem[] {
    const q = this.searchQuery.trim().toLowerCase();
    if (!q) return this.places;
    return this.places.filter((p) =>
      `${p.name} ${p.category} ${p.floor}f`.toLowerCase().includes(q),
    );
  }

  private center2DOnPlayer(smooth: boolean): void {
    const pose = this.opts.world.getLocalPose();
    const { px, py } = this.opts.surface.worldToPixel(pose.x, pose.z);
    if (smooth) {
      this.targetPanX = -px;
      this.targetPanY = -py;
      this.targetZoom = 1.65;
    } else {
      this.panX = -px;
      this.panY = -py;
      this.zoom = 1.55;
      this.targetPanX = null;
      this.targetPanY = null;
      this.targetZoom = null;
    }
  }

  private focusPlace(place: MapPlaceItem): void {
    this.selectedPlace = place;
    this.sheetCollapsed = false;

    if (this.viewMode === "3d") {
      this.opts.world.focusMap3D(place.x, place.z);
      this.updateSelected3DPinClass();
      this.updateBottomSheetDom();
      return;
    }

    const floorChanged = this.viewFloor !== place.floor;
    this.viewFloor = place.floor;
    const { px, py } = this.opts.surface.worldToPixel(place.x, place.z);
    this.targetPanX = -px;
    this.targetPanY = -py;
    this.targetZoom = Math.max(this.zoom, 2.05);

    if (floorChanged) {
      this.render();
    } else {
      this.updateBottomSheetDom();
    }
  }

  private applyWorldMode(): void {
    this.opts.world.setMap3DMode(this.viewMode === "3d");
    this.opts.world.setModalOpen(this.viewMode === "2d");
  }

  private render(): void {
    window.removeEventListener("pointerup", this.onWindowPointerUp);
    const is3D = this.viewMode === "3d";
    const modeTitle = is3D
      ? "千歳桜学園 · 3D 立体地图"
      : `千歳桜学園 · 2D 平面视图 · ${this.viewFloor === 4 ? "RF 屋上" : `${this.viewFloor}F`}`;

    this.opts.rootEl.innerHTML = `
      <div class="fullmap-overlay ${is3D ? "mode-3d" : "mode-2d"}" role="dialog" aria-label="千歳桜学園地图">
        <!-- Map Viewport (Live 2D Canvas or Live 3D Pin Layer) -->
        ${
          !is3D
            ? `
          <div class="fullmap-stage-2d" id="fm-stage-2d">
            <canvas id="fm-canvas-2d" class="fullmap-canvas-2d"></canvas>
          </div>
        `
            : `<div class="fullmap-pins-3d" id="fm-pins-3d"></div>`
        }

        <!-- Top-Left Frosted Mode Pill -->
        <div class="cmap-title-pill">
          <span class="cmap-live-dot" aria-hidden="true"></span>
          <span id="cmap-mode-label">${modeTitle}</span>
        </div>

        <!-- Floating Right-Side Frosted Apple Maps Control Capsule -->
        <div class="cmap-right-rail">
          <div class="cmap-capsule">
            <button type="button" id="fm-toggle-dim" class="cmap-cap-btn accent" title="${is3D ? "切换至 2D 平面图" : "切换至 3D 立体俯瞰"}" aria-label="${is3D ? "切换至2D视图" : "切换至3D视图"}">
              ${is3D ? "2D" : "3D"}
            </button>
            <button type="button" id="fm-center" class="cmap-cap-btn accent" title="定位当前位置" aria-label="定位当前位置">
              ${LOCATE_ARROW_SVG}
            </button>
            <div class="cmap-cap-divider" aria-hidden="true"></div>
            <button type="button" class="cmap-cap-btn ${!is3D && this.viewFloor === 4 ? "active" : ""}" data-map-floor="4" title="屋上天台 / 4F">RF</button>
            <button type="button" class="cmap-cap-btn ${!is3D && this.viewFloor === 3 ? "active" : ""}" data-map-floor="3" title="三层 3F">3F</button>
            <button type="button" class="cmap-cap-btn ${!is3D && this.viewFloor === 2 ? "active" : ""}" data-map-floor="2" title="二层 2F">2F</button>
            <button type="button" class="cmap-cap-btn ${!is3D && this.viewFloor === 1 ? "active" : ""}" data-map-floor="1" title="一层 1F">1F</button>
            <div class="cmap-cap-divider" aria-hidden="true"></div>
            <button type="button" id="fm-close" class="cmap-cap-btn close-btn" title="关闭地图 (Esc / M)" aria-label="关闭地图">✕</button>
          </div>
        </div>

        <!-- Floating Frosted Apple Maps Bottom Sheet -->
        <div class="cmap-sheet-wrap">
          <div class="cmap-sheet ${this.sheetCollapsed ? "is-collapsed" : ""}" id="cmap-sheet">
            <button type="button" id="cmap-handle" class="cmap-sheet-handle-btn" title="${this.sheetCollapsed ? "展开地图面板" : "收起地图面板"}" aria-label="展开或收起底部面板">
              <span class="cmap-sheet-handle"></span>
            </button>

            <div class="cmap-sheet-body">
              <div id="cmap-selected-slot"></div>

              <div class="cmap-search-row">
                <div class="cmap-search-box">
                  <span class="cmap-search-ico">${SEARCH_ICON_SVG}</span>
                  <input
                    id="cmap-search"
                    class="cmap-search-input"
                    type="text"
                    value="${escapeHtml(this.searchQuery)}"
                    placeholder="搜索教室、设施或校园地标…"
                    autocomplete="off"
                  />
                  <button type="button" id="cmap-search-clear" class="cmap-search-clear ${this.searchQuery ? "" : "hidden"}" aria-label="清除搜索">✕</button>
                </div>
              </div>

              <div class="cmap-sheet-collapsible">
                <div class="cmap-chip-strip" id="cmap-chip-strip"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    // Bind right vertical capsule
    this.opts.rootEl
      .querySelector<HTMLButtonElement>("#fm-toggle-dim")
      ?.addEventListener("click", () => {
        this.viewMode = this.viewMode === "3d" ? "2d" : "3d";
        this.render();
        this.applyWorldMode();
        if (this.viewMode === "3d" && this.selectedPlace) {
          this.opts.world.focusMap3D(this.selectedPlace.x, this.selectedPlace.z);
        }
      });

    this.opts.rootEl
      .querySelector<HTMLButtonElement>("#fm-center")
      ?.addEventListener("click", () => {
        const p = this.opts.world.getLocalPose();
        if (this.viewMode === "3d") {
          this.opts.world.focusMap3D(p.x, p.z);
        } else {
          const playerFloor = p.floor || 1;
          const floorChanged = this.viewFloor !== playerFloor;
          this.viewFloor = playerFloor;
          this.center2DOnPlayer(true);
          if (floorChanged) this.render();
        }
      });

    this.opts.rootEl
      .querySelectorAll<HTMLButtonElement>("[data-map-floor]")
      .forEach((btn) => {
        btn.onclick = () => {
          const f = Number(btn.dataset.mapFloor);
          if (this.viewMode === "3d") {
            this.viewMode = "2d";
            this.viewFloor = f;
            this.render();
            this.applyWorldMode();
            return;
          }
          if (f === this.viewFloor) return;
          this.viewFloor = f;
          this.render();
        };
      });

    this.opts.rootEl
      .querySelector<HTMLButtonElement>("#fm-close")
      ?.addEventListener("click", () => this.close());

    // Bottom sheet collapse toggle
    this.opts.rootEl
      .querySelector<HTMLButtonElement>("#cmap-handle")
      ?.addEventListener("click", () => {
        this.sheetCollapsed = !this.sheetCollapsed;
        this.opts.rootEl
          .querySelector<HTMLElement>("#cmap-sheet")
          ?.classList.toggle("is-collapsed", this.sheetCollapsed);
      });

    // Live search input (updates chip strip in place so focus & IME never break)
    const searchInput = this.opts.rootEl.querySelector<HTMLInputElement>("#cmap-search");
    const clearBtn = this.opts.rootEl.querySelector<HTMLButtonElement>("#cmap-search-clear");
    if (searchInput) {
      searchInput.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") {
          e.stopPropagation();
        }
      });
      searchInput.addEventListener("focus", () => {
        if (this.sheetCollapsed) {
          this.sheetCollapsed = false;
          this.opts.rootEl
            .querySelector<HTMLElement>("#cmap-sheet")
            ?.classList.remove("is-collapsed");
        }
      });
      searchInput.addEventListener("input", () => {
        this.searchQuery = searchInput.value;
        clearBtn?.classList.toggle("hidden", !this.searchQuery);
        this.renderChipStripOnly();
      });
    }
    if (clearBtn && searchInput) {
      clearBtn.onclick = () => {
        this.searchQuery = "";
        searchInput.value = "";
        clearBtn.classList.add("hidden");
        this.renderChipStripOnly();
        searchInput.focus();
      };
    }

    this.updateBottomSheetDom();

    if (!is3D) {
      this.canvas2D = this.opts.rootEl.querySelector<HTMLCanvasElement>("#fm-canvas-2d");
      this.pinsLayer3D = null;
      if (this.canvas2D) this.bind2DEvents(this.canvas2D);
    } else {
      this.canvas2D = null;
      this.pinsLayer3D = this.opts.rootEl.querySelector<HTMLElement>("#fm-pins-3d");
      this.build3DPins();
    }
  }

  private updateBottomSheetDom(): void {
    const slot = this.opts.rootEl.querySelector<HTMLElement>("#cmap-selected-slot");
    if (slot) {
      const p = this.selectedPlace;
      if (!p) {
        slot.innerHTML = "";
      } else {
        slot.innerHTML = `
          <div class="cmap-place-card">
            <div class="cmap-place-top">
              <div class="cmap-place-info">
                <div class="cmap-place-title-row">
                  <span class="cmap-floor-pill">${p.floor}F</span>
                  <span class="cmap-place-name">${escapeHtml(p.name)}</span>
                </div>
                <div class="cmap-place-sub">${escapeHtml(p.category)} · 千歳桜学園</div>
              </div>
              <button type="button" id="cmap-place-dismiss" class="cmap-place-dismiss" aria-label="取消选中">✕</button>
            </div>
            <div class="cmap-place-actions">
              <button type="button" id="cmap-place-focus" class="cmap-place-btn primary">居中定位</button>
              ${
                p.canTeleport
                  ? `<button type="button" id="cmap-place-tp" class="cmap-place-btn secondary">前往此处</button>`
                  : ""
              }
            </div>
          </div>
        `;
        slot
          .querySelector<HTMLButtonElement>("#cmap-place-dismiss")
          ?.addEventListener("click", () => {
            this.selectedPlace = null;
            this.updateSelected3DPinClass();
            this.updateBottomSheetDom();
          });
        slot
          .querySelector<HTMLButtonElement>("#cmap-place-focus")
          ?.addEventListener("click", () => {
            if (this.selectedPlace) this.focusPlace(this.selectedPlace);
          });
        slot
          .querySelector<HTMLButtonElement>("#cmap-place-tp")
          ?.addEventListener("click", () => {
            if (!this.selectedPlace) return;
            const target = this.selectedPlace;
            this.close();
            this.opts.onTeleport(target.teleportPos, `已前往 ${target.floor}F · ${target.name}`);
          });
      }
    }
    this.renderChipStripOnly();
  }

  private renderChipStripOnly(): void {
    const strip = this.opts.rootEl.querySelector<HTMLElement>("#cmap-chip-strip");
    if (!strip) return;
    const filtered = this.getFilteredPlaces().slice(0, 36);
    if (filtered.length === 0) {
      strip.innerHTML = `<span class="cmap-chip-empty">未找到匹配的教室或校园地标</span>`;
      return;
    }

    strip.innerHTML = filtered
      .map((item) => {
        const active = this.selectedPlace?.key === item.key;
        return `
          <button type="button" class="cmap-chip ${active ? "active" : ""}" data-place-key="${escapeHtml(item.key)}">
            <span>${escapeHtml(item.shortName)}</span>
            <span class="cmap-chip-floor">${item.floor}F</span>
          </button>
        `;
      })
      .join("");

    strip.querySelectorAll<HTMLButtonElement>("[data-place-key]").forEach((btn) => {
      btn.onclick = () => {
        const found = this.places.find((p) => p.key === btn.dataset.placeKey);
        if (found) this.focusPlace(found);
      };
    });
  }

  private bind2DEvents(canvas: HTMLCanvasElement): void {
    canvas.onpointerdown = (e) => {
      this.dragging2D = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      // Cancel smooth pan glide on manual drag
      this.targetPanX = null;
      this.targetPanY = null;
      this.targetZoom = null;
    };
    window.addEventListener("pointerup", this.onWindowPointerUp);
    canvas.onpointermove = (e) => {
      if (!this.dragging2D) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.panX += dx / this.zoom;
      this.panY += dy / this.zoom;
    };
    canvas.onwheel = (e) => {
      e.preventDefault();
      this.targetZoom = null;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      this.zoom = Math.max(0.55, Math.min(4.2, this.zoom * factor));
    };
  }

  private build3DPins(): void {
    if (!this.pinsLayer3D) return;
    this.pinsLayer3D.innerHTML = "";
    for (const lm of this.opts.surface.meta.landmarks) {
      const key = `lm:${lm.id}`;
      const el = document.createElement("button");
      el.type = "button";
      el.className = `map3d-pin ${this.selectedPlace?.key === key ? "is-selected" : ""}`;
      el.dataset.placeKey = key;
      el.dataset.x = String(lm.pos[0]);
      el.dataset.y = String(lm.pos[1] + 3.2);
      el.dataset.z = String(lm.pos[2]);
      el.innerHTML = `<span class="pin-dot">${MAP_PIN_MINI_SVG}</span><span>${escapeHtml(lm.label)}</span>`;
      el.onclick = () => {
        const found = this.places.find((p) => p.key === key);
        if (found) this.focusPlace(found);
      };
      this.pinsLayer3D.appendChild(el);
    }
  }

  private updateSelected3DPinClass(): void {
    if (!this.pinsLayer3D) return;
    this.pinsLayer3D.querySelectorAll<HTMLElement>(".map3d-pin").forEach((el) => {
      el.classList.toggle(
        "is-selected",
        Boolean(this.selectedPlace && el.dataset.placeKey === this.selectedPlace.key),
      );
    });
  }

  private startLoop(): void {
    cancelAnimationFrame(this.rafId);
    const tick = () => {
      if (!this.isOpen) return;
      this.rafId = requestAnimationFrame(tick);
      if (this.viewMode === "2d" && this.canvas2D) {
        this.stepSmoothPan();
        this.draw2D(this.canvas2D);
      } else if (this.viewMode === "3d" && this.pinsLayer3D) {
        this.update3DPins();
      }
    };
    tick();
  }

  private stepSmoothPan(): void {
    if (this.targetPanX !== null && this.targetPanY !== null) {
      this.panX += (this.targetPanX - this.panX) * 0.16;
      this.panY += (this.targetPanY - this.panY) * 0.16;
      if (
        Math.abs(this.targetPanX - this.panX) < 0.4 &&
        Math.abs(this.targetPanY - this.panY) < 0.4
      ) {
        this.panX = this.targetPanX;
        this.panY = this.targetPanY;
        this.targetPanX = null;
        this.targetPanY = null;
      }
    }
    if (this.targetZoom !== null) {
      this.zoom += (this.targetZoom - this.zoom) * 0.14;
      if (Math.abs(this.targetZoom - this.zoom) < 0.01) {
        this.zoom = this.targetZoom;
        this.targetZoom = null;
      }
    }
  }

  private update3DPins(): void {
    if (!this.pinsLayer3D) return;
    const pins = this.pinsLayer3D.querySelectorAll<HTMLElement>(".map3d-pin");
    pins.forEach((el) => {
      const p = this.opts.world.projectWorldToScreen(
        Number(el.dataset.x),
        Number(el.dataset.y),
        Number(el.dataset.z),
      );
      if (!p.visible) {
        el.style.display = "none";
      } else {
        el.style.display = "inline-flex";
        el.style.left = `${p.x.toFixed(1)}px`;
        el.style.top = `${p.y.toFixed(1)}px`;
      }
    });
  }

  private draw2D(canvas: HTMLCanvasElement): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    if (
      canvas.width !== Math.round(w * dpr) ||
      canvas.height !== Math.round(h * dpr)
    ) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext("2d")!;
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = this.viewFloor === 1 ? "#e6e4dc" : "#dde0e5";
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2 + this.panX * this.zoom, h / 2 + this.panY * this.zoom);
    ctx.scale(this.zoom, this.zoom);
    ctx.drawImage(this.opts.surface.getCanvas(this.viewFloor), 0, 0);

    // Room labels for active floor
    const maxFont = Math.max(6.4, 9.2 / Math.sqrt(this.zoom));
    for (const rm of this.opts.surface.meta.rooms) {
      if ((rm.floor || 1) !== this.viewFloor) continue;
      const b = rm.bounds_three;
      const tl = this.opts.surface.worldToPixel(b.minX, b.minZ);
      const br = this.opts.surface.worldToPixel(b.maxX, b.maxZ);
      const rw = Math.abs(br.px - tl.px);
      const rh = Math.abs(br.py - tl.py);
      const rp = this.opts.surface.worldToPixel(rm.center[0], rm.center[2]);
      drawFittedRoomLabel(ctx, rm.name, rp.px, rp.py, rw, rh, maxFont, 3.2);
    }
    if (this.viewFloor === 1 && this.opts.surface.meta.open_standalone_bounds) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `700 ${Math.max(9.0, 12.0 / Math.sqrt(this.zoom))}px system-ui, sans-serif`;
      ctx.fillStyle = "#263c54";
      const g1 = this.opts.surface.meta.open_standalone_bounds.gym_1;
      if (g1) {
        const gp = this.opts.surface.worldToPixel(
          0.5 * (g1.minX + g1.maxX),
          0.5 * (g1.minZ + g1.maxZ),
        );
        ctx.fillText("第一体育馆", gp.px, gp.py);
      }
      const pg = this.opts.surface.meta.open_standalone_bounds.playground;
      if (pg) {
        const pp = this.opts.surface.worldToPixel(
          0.5 * (pg.minX + pg.maxX),
          0.5 * (pg.minZ + pg.maxZ),
        );
        ctx.fillText("操场", pp.px, pp.py);
      }
    }

    // Selected room/landmark pin highlight on 2D floorplan
    if (this.selectedPlace && this.selectedPlace.floor === this.viewFloor) {
      const sp = this.opts.surface.worldToPixel(
        this.selectedPlace.x,
        this.selectedPlace.z,
      );
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.006);
      const invZ = 1 / this.zoom;

      ctx.save();
      ctx.translate(sp.px, sp.py);

      // Soft pulsing Apple Maps blue halo
      ctx.beginPath();
      ctx.arc(0, 0, (12 + pulse * 8) * invZ, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(0, 122, 255, ${(0.28 - pulse * 0.14).toFixed(3)})`;
      ctx.fill();

      // Solid vermilion/blue pin dot
      ctx.beginPath();
      ctx.arc(0, 0, 6.5 * invZ, 0, Math.PI * 2);
      ctx.fillStyle = "#007AFF";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.2 * invZ;
      ctx.stroke();

      ctx.restore();
    }

    // Player marker (Apple Maps blue GPS arrow on current floor, translucent on other floors)
    const pose = this.opts.world.getLocalPose();
    const { px, py } = this.opts.surface.worldToPixel(pose.x, pose.z);
    const angle = Math.atan2(Math.cos(pose.rotY), Math.sin(pose.rotY));
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.globalAlpha = (pose.floor || 1) === this.viewFloor ? 1.0 : 0.35;

    ctx.beginPath();
    ctx.arc(0, 0, 14 / this.zoom, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 122, 255, 0.2)";
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(9 / this.zoom + 3, 0);
    ctx.lineTo(-6 / this.zoom - 2, -6 / this.zoom - 2);
    ctx.lineTo(-3 / this.zoom - 1, 0);
    ctx.lineTo(-6 / this.zoom - 2, 6 / this.zoom + 2);
    ctx.closePath();
    ctx.fillStyle = "#007AFF";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2 / this.zoom;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    ctx.restore();
  }
}
