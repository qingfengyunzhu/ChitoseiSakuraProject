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

function formatMapRoomLines(rawName: string, roomW: number, roomH: number): string[] {
  let clean = rawName
    .replace(/_\dF.*$/, "")
    .replace(/_音乐$/, "准备")
    .trim();
  if (clean.startsWith("WC")) clean = "WC";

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
    // Only split when room width is relatively narrow compared to height or label length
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
  // Estimate CJK character width ~= 1.0 * fontSize
  const fitByWidth = (roomW * 0.86) / Math.max(1, longest);
  const fitByHeight = (roomH * 0.82) / (lines.length * 1.18);
  const fontSize = Math.max(minFont, Math.min(maxFont, fitByWidth, fitByHeight));
  const lineH = fontSize * 1.16;
  const startY = cy - ((lines.length - 1) * lineH) * 0.5;

  ctx.font = `700 ${fontSize.toFixed(2)}px "FZPinShangHei", "方正品尚黑简体", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(1.5, fontSize * 0.24);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
  ctx.fillStyle = "#111111";
  for (let i = 0; i < lines.length; i++) {
    const ly = startY + i * lineH;
    ctx.strokeText(lines[i], cx, ly);
    ctx.fillText(lines[i], cx, ly);
  }
}

function drawOpenStandaloneLabels(
  ctx: CanvasRenderingContext2D,
  surface: CampusFloorplanSurface,
  floor: number,
  maxFont: number,
  minFont: number,
): void {
  const ob = surface.meta.open_standalone_bounds;
  if (!ob) return;
  const entries: Array<{ zone?: { minX: number; maxX: number; minZ: number; maxZ: number; maxFloor?: number }; label: string }> = [];
  if (floor === 1) {
    entries.push({ zone: ob.gym_1, label: "第一体育馆" });
    entries.push({ zone: ob.playground, label: "操场" });
    entries.push({ zone: ob.playground_shed, label: "器材仓库" });
  }
  if (ob.museum && floor >= 1 && floor <= (ob.museum.maxFloor ?? 2)) {
    entries.push({ zone: ob.museum, label: "校史馆" });
  }
  if (ob.observatory && floor >= 1 && floor <= (ob.observatory.maxFloor ?? 4)) {
    entries.push({
      zone: ob.observatory,
      label: floor === 4 ? "天文台穹顶" : "天文台",
    });
  }
  for (const item of entries) {
    const z = item.zone;
    if (!z) continue;
    const tl = surface.worldToPixel(z.minX, z.minZ);
    const br = surface.worldToPixel(z.maxX, z.maxZ);
    const rw = Math.abs(br.px - tl.px);
    const rh = Math.abs(br.py - tl.py);
    const cp = surface.worldToPixel(0.5 * (z.minX + z.maxX), 0.5 * (z.minZ + z.maxZ));
    drawFittedRoomLabel(ctx, item.label, cp.px, cp.py, rw, rh, maxFont, minFont);
  }
}

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Pre-renders crisp Mondrian Flat architectural floorplans for 1F–4F
 * onto offscreen canvases so minimap & full map draw smoothly at 60 FPS.
 */
export class CampusFloorplanSurface {
  readonly meta: CampusMeta;
  readonly canvases = new Map<number, HTMLCanvasElement>();
  readonly minimapLabeledCanvases = new Map<number, HTMLCanvasElement>();
  readonly scale = 4; // pixels per grid cell
  readonly worldMaxX: number;
  readonly worldMaxY: number;
  labelVersion = 0;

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

      const lc = document.createElement("canvas");
      lc.width = c.width;
      lc.height = c.height;
      this.minimapLabeledCanvases.set(fnum, lc);
      this.bakeMinimapLabels(fnum, c, lc);
    }

    // Re-bake cached minimap labels once custom web fonts finish loading
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        for (const fnum of [1, 2, 3, 4]) {
          const base = this.canvases.get(fnum);
          const lc = this.minimapLabeledCanvases.get(fnum);
          if (base && lc) this.bakeMinimapLabels(fnum, base, lc);
        }
        this.labelVersion += 1;
      });
    }
  }

  getCanvas(floor: number): HTMLCanvasElement {
    return this.canvases.get(floor) || this.canvases.get(1)!;
  }

  getMinimapLabeledCanvas(floor: number): HTMLCanvasElement {
    return this.minimapLabeledCanvases.get(floor) || this.minimapLabeledCanvases.get(1)!;
  }

  private bakeMinimapLabels(
    fnum: number,
    baseCanvas: HTMLCanvasElement,
    outCanvas: HTMLCanvasElement,
  ): void {
    const ctx = outCanvas.getContext("2d")!;
    ctx.clearRect(0, 0, outCanvas.width, outCanvas.height);
    ctx.drawImage(baseCanvas, 0, 0);
    for (const rm of this.meta.rooms) {
      if ((rm.floor || 1) !== fnum) continue;
      const b = rm.bounds_three;
      const tl = this.worldToPixel(b.minX, b.minZ);
      const br = this.worldToPixel(b.maxX, b.maxZ);
      const rw = Math.abs(br.px - tl.px);
      const rh = Math.abs(br.py - tl.py);
      const rp = this.worldToPixel(rm.center[0], rm.center[2]);
      drawFittedRoomLabel(ctx, rm.name, rp.px, rp.py, rw, rh, 7.6, 4.1);
    }
    drawOpenStandaloneLabels(ctx, this, fnum, 8.4, 4.4);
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
    const hasGrid = Boolean(fg || fnum === 1);
    const grid = hasGrid ? decodeBase64Bytes(fg ? fg.grid_b64 : this.meta.grid_b64) : null;
    const roomGrid = hasGrid
      ? decodeBase64Bytes(fg ? fg.room_id_grid_b64 : this.meta.room_id_grid_b64)
      : null;
    const s = this.scale;

    ctx.fillStyle = fnum === 1 ? "#e6e6e6" : "#dedede";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (grid && roomGrid) {
      for (let r = 0; r < grid_h; r++) {
        for (let c = 0; c < grid_w; c++) {
          const idx = r * grid_w + c;
          const cid = grid[idx];
          const rid = roomGrid[idx];

          let fill = "";
          if (rid > 0) {
            fill = "#ffffff";
          } else if (cid === ct.corridor || (ct.skybridge !== undefined && cid === ct.skybridge)) {
            fill = "#f2f2f2";
          } else if (cid === ct.stair) {
            fill = "#dbeafe";
          } else if (ct.atrium !== undefined && cid === ct.atrium) {
            fill = "#dcdcdc";
          } else if (fnum === 1) {
            if (cid === ct.courtyard) fill = "#ececec";
            else if (cid === ct.road) fill = "#e0e0e0";
            else if (cid === ct.parking) fill = "#d4d4d4";
            else if (cid === ct.orange_l || cid === ct.orange_d) fill = "#d8d8d8";
          }

          if (fill) {
            ctx.fillStyle = fill;
            ctx.fillRect(c * s, r * s, s, s);
          }
        }
      }
    }

    // Highlight open standalone venues across their active floors (Playground, Gym 1, Shed, Museum, Observatory)
    const ob = this.meta.open_standalone_bounds;
    if (ob) {
      const drawZoneRect = (
        z: { minX: number; maxX: number; minZ: number; maxZ: number } | undefined,
        fill: string,
        stroke?: string,
      ) => {
        if (!z) return null;
        const tl = this.worldToPixel(z.minX, z.minZ);
        const br = this.worldToPixel(z.maxX, z.maxZ);
        const x = Math.min(tl.px, br.px);
        const y = Math.min(tl.py, br.py);
        const w = Math.abs(br.px - tl.px);
        const h = Math.abs(br.py - tl.py);
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, w, h);
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1.3;
          ctx.strokeRect(x, y, w, h);
        }
        return { x, y, w, h };
      };

      if (fnum === 1) {
        const pgRect = drawZoneRect(ob.playground, "#ededed", "#262626");
        if (pgRect) {
          // Crisp Vermilion-accented athletic running track ring
          ctx.strokeStyle = "rgba(217, 56, 41, 0.72)";
          ctx.lineWidth = Math.max(4, s * 2.0);
          const padX = pgRect.w * 0.14;
          const padY = pgRect.h * 0.13;
          const rw = Math.max(4, pgRect.w - padX * 2);
          const rh = Math.max(4, pgRect.h - padY * 2);
          const rad = Math.min(rw, rh) * 0.45;
          ctx.beginPath();
          ctx.roundRect(pgRect.x + padX, pgRect.y + padY, rw, rh, rad);
          ctx.stroke();
        }
        drawZoneRect(ob.gym_1_corridor, "#f2f2f2", "#262626");
        drawZoneRect(ob.gym_1, "#ffffff", "#111111");
        drawZoneRect(ob.playground_shed, "#ffffff", "#111111");
      }

      if (ob.museum && fnum >= 1 && fnum <= (ob.museum.maxFloor ?? 2)) {
        drawZoneRect(ob.museum, "#ffffff", "#111111");
      }
      if (ob.observatory && fnum >= 1 && fnum <= (ob.observatory.maxFloor ?? 4)) {
        const obsRect = drawZoneRect(
          ob.observatory,
          fnum === 4 ? "#f4f6ff" : "#ffffff",
          "#111111",
        );
        if (fnum === 4 && obsRect) {
          // Royal Blue dome circle outline on 4F rooftop terrace
          const domeCenter = this.worldToPixel(
            0.5 * (ob.observatory.minX + ob.observatory.maxX) - 0.75,
            0.5 * (ob.observatory.minZ + ob.observatory.maxZ),
          );
          const domeRad = (3.45 / this.meta.cell_m) * s;
          ctx.beginPath();
          ctx.arc(domeCenter.px, domeCenter.py, domeRad, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(29, 78, 216, 0.16)";
          ctx.fill();
          ctx.strokeStyle = "#1d4ed8";
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
    }

    // Crisp wall segments for this floor
    if (this.meta.walls && this.meta.walls.length > 0) {
      ctx.strokeStyle = "#111111";
      ctx.lineWidth = Math.max(1.6, s * 0.3);
      ctx.lineCap = "square";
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

    // Room outlines for this floor (skip phantom internal lines for open-plan Library & Seminar zones!)
    ctx.strokeStyle = "#262626";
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
  private lastDrawKey = "";

  constructor(canvas: HTMLCanvasElement, surface: CampusFloorplanSurface, world: CampusWorld) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.surface = surface;
    this.world = world;
    this.loop();
  }

  private loop = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    if (document.hidden) return;
    this.draw();
  };

  private draw(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 152;
    const h = this.canvas.clientHeight || 152;
    const pose = this.world.getLocalPose();
    const curFloor = pose.floor || 1;

    // Skip expensive 2D canvas redraws when player pose, floor, and size haven't changed
    const drawKey = `${pose.x.toFixed(2)}|${pose.z.toFixed(2)}|${pose.rotY.toFixed(2)}|${curFloor}|${w}x${h}|${dpr}|${this.surface.labelVersion}`;
    if (drawKey === this.lastDrawKey) return;
    this.lastDrawKey = drawKey;

    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = curFloor === 1 ? "#e6e6e6" : "#dedede";
    ctx.fillRect(0, 0, w, h);

    const { px, py } = this.surface.worldToPixel(pose.x, pose.z);
    const zoom = 1.65;

    ctx.save();
    ctx.translate(w / 2 - px * zoom, h / 2 - py * zoom);
    ctx.scale(zoom, zoom);
    ctx.drawImage(this.surface.getMinimapLabeledCanvas(curFloor), 0, 0);
    ctx.restore();

    // Player heading cone (Royal Blue) & directional arrow (Vermilion Red) at center
    const dirX = Math.sin(pose.rotY);
    const dirY = Math.cos(pose.rotY);
    const angle = Math.atan2(dirY, dirX);

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(angle);

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 23, -0.45, 0.45);
    ctx.closePath();
    ctx.fillStyle = "rgba(29, 78, 216, 0.22)";
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(7.5, 0);
    ctx.lineTo(-4.8, -4.8);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4.8, 4.8);
    ctx.closePath();
    ctx.fillStyle = "#d93829";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Mondrian Royal Blue floor badge in top-left corner of minimap
    ctx.fillStyle = "#1d4ed8";
    ctx.fillRect(6, 6, 30, 18);
    ctx.strokeStyle = "#111111";
    ctx.lineWidth = 1;
    ctx.strokeRect(6, 6, 30, 18);
    ctx.fillStyle = "#ffffff";
    ctx.font = '700 11px "FZPinShangHei", ui-monospace, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${curFloor}F`, 21, 15.5);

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

/**
 * Full-Screen 2D Campus Floorplan Map (opened via M key, clicking Minimap, or Phone Map App)
 * Supports 1F/2F/3F/4F floor switching, pan/zoom, and player heading indicator.
 */
export class CampusFullMapOverlay {
  private readonly opts: FullMapOptions;
  private isOpen = false;
  private viewFloor = 1;

  // 2D pan & zoom state
  private panX = 0;
  private panY = 0;
  private zoom = 1.4;
  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  private rafId = 0;
  private canvas2D: HTMLCanvasElement | null = null;
  private last2DKey = "";

  constructor(opts: FullMapOptions) {
    this.opts = opts;
  }

  get opened(): boolean {
    return this.isOpen;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  open(_mode?: "2d"): void {
    this.isOpen = true;
    this.viewFloor = this.opts.world.getLocalPose().floor || 1;
    this.last2DKey = "";
    this.activePointers.clear();
    this.lastPinchDist = 0;
    this.opts.onVisibilityChange(true);
    this.center2DOnPlayer();
    this.render();
    this.opts.world.setMap3DMode(false);
    this.opts.world.setModalOpen(true);
    this.startLoop();
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.activePointers.clear();
    this.lastPinchDist = 0;
    cancelAnimationFrame(this.rafId);
    this.opts.world.setMap3DMode(false);
    this.opts.world.setModalOpen(false);
    this.opts.rootEl.innerHTML = "";
    this.canvas2D = null;
    this.opts.onVisibilityChange(false);
  }

  private center2DOnPlayer(): void {
    const pose = this.opts.world.getLocalPose();
    const { px, py } = this.opts.surface.worldToPixel(pose.x, pose.z);
    this.panX = -px;
    this.panY = -py;
    this.zoom = 1.55;
  }

  private render(): void {
    this.last2DKey = "";
    this.opts.rootEl.innerHTML = `
      <div class="fullmap-overlay mode-2d">
        <div class="fullmap-topbar">
          <div style="display:flex; gap:8px; align-items:center;">
            <div class="fullmap-seg">
              <button class="fullmap-seg-btn ${this.viewFloor === 1 ? "active" : ""}" data-map-floor="1">1F</button>
              <button class="fullmap-seg-btn ${this.viewFloor === 2 ? "active" : ""}" data-map-floor="2">2F</button>
              <button class="fullmap-seg-btn ${this.viewFloor === 3 ? "active" : ""}" data-map-floor="3">3F</button>
              <button class="fullmap-seg-btn ${this.viewFloor === 4 ? "active" : ""}" data-map-floor="4">4F</button>
            </div>
          </div>
          <div class="fullmap-right-ops">
            <button id="fm-center" class="hud-icon-pill" title="定位当前位置">◎</button>
            <button id="fm-close" class="hud-icon-pill" title="关闭地图 [M / ESC]">✕</button>
          </div>
        </div>

        <div class="fullmap-stage-2d" id="fm-stage-2d">
          <canvas id="fm-canvas-2d" class="fullmap-canvas-2d"></canvas>
        </div>
      </div>
    `;

    this.opts.rootEl.querySelectorAll<HTMLButtonElement>("[data-map-floor]").forEach((btn) => {
      btn.onclick = () => {
        const f = Number(btn.dataset.mapFloor);
        if (f === this.viewFloor) return;
        this.viewFloor = f;
        this.render();
      };
    });

    this.opts.rootEl.querySelector("#fm-close")!.addEventListener("click", () => this.close());
    this.opts.rootEl.querySelector("#fm-center")!.addEventListener("click", () => {
      const p = this.opts.world.getLocalPose();
      this.viewFloor = p.floor || 1;
      this.center2DOnPlayer();
      this.render();
    });

    this.canvas2D = this.opts.rootEl.querySelector<HTMLCanvasElement>("#fm-canvas-2d");
    if (this.canvas2D) this.bind2DEvents(this.canvas2D);
  }

  private bind2DEvents(canvas: HTMLCanvasElement): void {
    canvas.style.touchAction = "none";
    const getPinchDist = (): number => {
      const pts = Array.from(this.activePointers.values());
      if (pts.length < 2) return 0;
      return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    };
    const clearPointer = (pointerId: number): void => {
      this.activePointers.delete(pointerId);
      if (this.activePointers.size < 2) this.lastPinchDist = 0;
    };

    canvas.onpointerdown = (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer cannot be captured
      }
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 2) {
        this.lastPinchDist = getPinchDist();
      }
    };
    canvas.onpointermove = (e) => {
      const prev = this.activePointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      prev.x = e.clientX;
      prev.y = e.clientY;

      if (this.activePointers.size === 1) {
        this.panX += dx / this.zoom;
        this.panY += dy / this.zoom;
      } else if (this.activePointers.size >= 2) {
        const dist = getPinchDist();
        if (this.lastPinchDist > 8 && dist > 8) {
          this.zoom = Math.max(0.55, Math.min(4.2, this.zoom * (dist / this.lastPinchDist)));
        }
        this.lastPinchDist = dist;
      }
    };
    canvas.onpointerup = (e) => clearPointer(e.pointerId);
    canvas.onpointercancel = (e) => clearPointer(e.pointerId);
    canvas.onlostpointercapture = (e) => clearPointer(e.pointerId);

    canvas.onwheel = (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      this.zoom = Math.max(0.55, Math.min(4.2, this.zoom * factor));
    };
  }

  private startLoop(): void {
    cancelAnimationFrame(this.rafId);
    const tick = () => {
      if (!this.isOpen) return;
      this.rafId = requestAnimationFrame(tick);
      if (this.canvas2D) {
        this.draw2D(this.canvas2D);
      }
    };
    tick();
  }

  private draw2D(canvas: HTMLCanvasElement): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const pose = this.opts.world.getLocalPose();
    const key2D = `${this.viewFloor}|${this.panX.toFixed(1)}|${this.panY.toFixed(1)}|${this.zoom.toFixed(3)}|${pose.x.toFixed(2)}|${pose.z.toFixed(2)}|${pose.rotY.toFixed(2)}|${pose.floor}|${w}x${h}`;
    if (key2D === this.last2DKey) return;
    this.last2DKey = key2D;

    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext("2d")!;
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = this.viewFloor === 1 ? "#e5e5e5" : "#dcdcdc";
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2 + this.panX * this.zoom, h / 2 + this.panY * this.zoom);
    ctx.scale(this.zoom, this.zoom);
    ctx.drawImage(this.opts.surface.getCanvas(this.viewFloor), 0, 0);

    // Room labels for active floor (dynamically sized & wrapped to fit strictly inside each room!)
    const maxFont = Math.max(7.2, 10.6 / Math.sqrt(this.zoom));
    for (const rm of this.opts.surface.meta.rooms) {
      if ((rm.floor || 1) !== this.viewFloor) continue;
      const b = rm.bounds_three;
      const tl = this.opts.surface.worldToPixel(b.minX, b.minZ);
      const br = this.opts.surface.worldToPixel(b.maxX, b.maxZ);
      const rw = Math.abs(br.px - tl.px);
      const rh = Math.abs(br.py - tl.py);
      const rp = this.opts.surface.worldToPixel(rm.center[0], rm.center[2]);
      drawFittedRoomLabel(ctx, rm.name, rp.px, rp.py, rw, rh, maxFont, 3.8);
    }
    drawOpenStandaloneLabels(
      ctx,
      this.opts.surface,
      this.viewFloor,
      Math.max(9.6, 13.0 / Math.sqrt(this.zoom)),
      4.4,
    );

    // Player marker (Vermilion Red arrow + Royal Blue heading cone on player's current floor)
    const { px, py } = this.opts.surface.worldToPixel(pose.x, pose.z);
    const angle = Math.atan2(Math.cos(pose.rotY), Math.sin(pose.rotY));
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.globalAlpha = (pose.floor || 1) === this.viewFloor ? 1.0 : 0.35;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 22 / this.zoom + 6, -0.45, 0.45);
    ctx.closePath();
    ctx.fillStyle = "rgba(29, 78, 216, 0.22)";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(9 / this.zoom + 3.5, 0);
    ctx.lineTo(-6 / this.zoom - 2.2, -6 / this.zoom - 2.2);
    ctx.lineTo(-3 / this.zoom - 1, 0);
    ctx.lineTo(-6 / this.zoom - 2.2, 6 / this.zoom + 2.2);
    ctx.closePath();
    ctx.fillStyle = "#d93829";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2 / this.zoom;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    ctx.restore();
  }
}
