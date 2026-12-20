import type { CampusMeta } from "../types";
import type { CampusWorld } from "./world";

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Pre-renders a clean flat Japan Blues 1F architectural floorplan from campus_meta.json
 * onto an offscreen canvas so minimap & full map draw smoothly at 60 FPS.
 */
export class CampusFloorplanSurface {
  readonly meta: CampusMeta;
  readonly canvas: HTMLCanvasElement;
  readonly scale = 4; // pixels per grid cell
  readonly worldMaxX: number;
  readonly worldMaxY: number;

  constructor(meta: CampusMeta) {
    this.meta = meta;
    this.worldMaxX = meta.grid_w * meta.cell_m;
    this.worldMaxY = meta.grid_h * meta.cell_m;

    this.canvas = document.createElement("canvas");
    this.canvas.width = meta.grid_w * this.scale;
    this.canvas.height = meta.grid_h * this.scale;
    this.bake();
  }

  worldToPixel(x: number, z: number): { px: number; py: number } {
    const blenderY = -z;
    const col = x / this.meta.cell_m;
    const row = this.meta.grid_h - blenderY / this.meta.cell_m;
    return { px: col * this.scale, py: row * this.scale };
  }

  private bake(): void {
    const ctx = this.canvas.getContext("2d")!;
    const { grid_w, grid_h, cell_types: ct } = this.meta;
    const grid = decodeBase64Bytes(this.meta.grid_b64);
    const roomGrid = decodeBase64Bytes(this.meta.room_id_grid_b64);
    const openSet = new Set(this.meta.open_room_ids);
    const s = this.scale;

    // Ground base
    ctx.fillStyle = "#ecebe4";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    for (let r = 0; r < grid_h; r++) {
      for (let c = 0; c < grid_w; c++) {
        const idx = r * grid_w + c;
        const cid = grid[idx];
        const rid = roomGrid[idx];

        let fill = "";
        if (rid > 0) {
          fill = openSet.has(rid) ? "#d3e2ef" : "#dfddd4";
        } else if (cid === ct.corridor) {
          fill = "#faf9f5";
        } else if (cid === ct.stair) {
          fill = "#cfd4dc";
        } else if (cid === ct.courtyard) {
          fill = "#dfe8df";
        } else if (cid === ct.road) {
          fill = "#e3e1d8";
        } else if (cid === ct.parking) {
          fill = "#d8d8d2";
        } else if (cid === ct.orange_l || cid === ct.orange_d) {
          fill = "#d6d3c9";
        }

        if (fill) {
          ctx.fillStyle = fill;
          ctx.fillRect(c * s, r * s, s, s);
        }
      }
    }

    // Crisp wall segments
    if (this.meta.walls && this.meta.walls.length > 0) {
      ctx.strokeStyle = "#485a70";
      ctx.lineWidth = Math.max(1.5, s * 0.28);
      ctx.lineCap = "round";
      ctx.beginPath();
      for (const w of this.meta.walls) {
        const p0 = this.worldToPixel(w.x0, w.z0);
        const p1 = this.worldToPixel(w.x1, w.z1);
        ctx.moveTo(p0.px, p0.py);
        ctx.lineTo(p1.px, p1.py);
      }
      ctx.stroke();
    }

    // Highlight open rooms outline
    ctx.strokeStyle = "#5a7496";
    ctx.lineWidth = 1.4;
    for (const rm of this.meta.rooms) {
      if (!rm.open) continue;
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
 * Top-Right Corner Live Minimap (HUD)
 */
export class CampusMinimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly surface: CampusFloorplanSurface;
  private readonly world: CampusWorld;
  private rafId = 0;
  private disposed = false;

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
    this.draw();
  };

  private draw(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 152;
    const h = this.canvas.clientHeight || 152;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = "#ecebe4";
    ctx.fillRect(0, 0, w, h);

    const pose = this.world.getLocalPose();
    const { px, py } = this.surface.worldToPixel(pose.x, pose.z);
    const zoom = 1.65;

    ctx.save();
    ctx.translate(w / 2 - px * zoom, h / 2 - py * zoom);
    ctx.scale(zoom, zoom);
    ctx.drawImage(this.surface.canvas, 0, 0);

    // Subtle open room labels nearby
    ctx.font = "600 7.5px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#2f4258";
    for (const rm of this.surface.meta.rooms) {
      if (!rm.open) continue;
      const rp = this.surface.worldToPixel(rm.center[0], rm.center[2]);
      ctx.fillText(rm.name, rp.px, rp.py);
    }
    ctx.restore();

    // Player heading cone & dot at center
    // In Three.js: forward = (sin(rotY), cos(rotY)) -> in pixel space: dx = sin(rotY), dy = cos(rotY) (since blenderY=-z => row = H + z/cell)
    const dirX = Math.sin(pose.rotY);
    const dirY = Math.cos(pose.rotY);
    const angle = Math.atan2(dirY, dirX);

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(angle);

    // FOV wedge
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 22, -0.45, 0.45);
    ctx.closePath();
    ctx.fillStyle = "rgba(74, 107, 142, 0.28)";
    ctx.fill();

    // Player arrow dot
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-4.5, -4.5);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4.5, 4.5);
    ctx.closePath();
    ctx.fillStyle = "#35557a";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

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
 * Full-Screen Campus Map (opened via M key, clicking Minimap, or Phone Map App)
 * Supports seamless toggle between 平面 (2D interactive floorplan) and 3D (live 3D bird's-eye overview).
 */
export class CampusFullMapOverlay {
  private readonly opts: FullMapOptions;
  private isOpen = false;
  private viewMode: "2d" | "3d" = "2d";

  // 2D pan & zoom state
  private panX = 0;
  private panY = 0;
  private zoom = 1.4;
  private dragging2D = false;
  private lastX = 0;
  private lastY = 0;

  private rafId = 0;
  private canvas2D: HTMLCanvasElement | null = null;
  private pinsLayer3D: HTMLElement | null = null;

  constructor(opts: FullMapOptions) {
    this.opts = opts;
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
    this.opts.onVisibilityChange(true);
    this.center2DOnPlayer();
    this.render();
    this.applyWorldMode();
    this.startLoop();
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    cancelAnimationFrame(this.rafId);
    this.opts.world.setMap3DMode(false);
    this.opts.world.setModalOpen(false);
    this.opts.rootEl.innerHTML = "";
    this.canvas2D = null;
    this.pinsLayer3D = null;
    this.opts.onVisibilityChange(false);
  }

  private center2DOnPlayer(): void {
    const pose = this.opts.world.getLocalPose();
    const { px, py } = this.opts.surface.worldToPixel(pose.x, pose.z);
    this.panX = -px;
    this.panY = -py;
    this.zoom = 1.55;
  }

  private applyWorldMode(): void {
    this.opts.world.setMap3DMode(this.viewMode === "3d");
    this.opts.world.setModalOpen(this.viewMode === "2d");
  }

  private render(): void {
    const is3D = this.viewMode === "3d";
    this.opts.rootEl.innerHTML = `
      <div class="fullmap-overlay ${is3D ? "mode-3d" : "mode-2d"}">
        <div class="fullmap-topbar">
          <div class="fullmap-seg">
            <button class="fullmap-seg-btn ${!is3D ? "active" : ""}" data-map-mode="2d">平面</button>
            <button class="fullmap-seg-btn ${is3D ? "active" : ""}" data-map-mode="3d">3D</button>
          </div>
          <div class="fullmap-right-ops">
            <button id="fm-center" class="hud-icon-pill" title="定位当前位置">◎</button>
            <button id="fm-close" class="hud-icon-pill" title="关闭地图 [M / ESC]">✕</button>
          </div>
        </div>

        ${
          !is3D
            ? `
          <div class="fullmap-stage-2d" id="fm-stage-2d">
            <canvas id="fm-canvas-2d" class="fullmap-canvas-2d"></canvas>
          </div>
        `
            : `<div class="fullmap-pins-3d" id="fm-pins-3d"></div>`
        }

        <div class="fullmap-dock">
          ${this.opts.surface.meta.landmarks
            .map(
              (lm) =>
                `<button class="fullmap-lm-chip" data-lm-id="${lm.id}">${lm.label}</button>`,
            )
            .join("")}
        </div>
      </div>
    `;

    this.opts.rootEl.querySelectorAll<HTMLButtonElement>("[data-map-mode]").forEach((btn) => {
      btn.onclick = () => {
        const next = btn.dataset.mapMode as "2d" | "3d";
        if (next === this.viewMode) return;
        this.viewMode = next;
        this.render();
        this.applyWorldMode();
      };
    });

    this.opts.rootEl.querySelector("#fm-close")!.addEventListener("click", () => this.close());
    this.opts.rootEl.querySelector("#fm-center")!.addEventListener("click", () => {
      const p = this.opts.world.getLocalPose();
      if (this.viewMode === "3d") {
        this.opts.world.focusMap3D(p.x, p.z);
      } else {
        this.center2DOnPlayer();
      }
    });

    this.opts.rootEl.querySelectorAll<HTMLButtonElement>("[data-lm-id]").forEach((btn) => {
      btn.onclick = () => {
        const lm = this.opts.surface.meta.landmarks.find((x) => x.id === btn.dataset.lmId);
        if (!lm) return;
        this.opts.onTeleport(lm.pos, lm.label);
        this.close();
      };
    });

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

  private bind2DEvents(canvas: HTMLCanvasElement): void {
    canvas.onmousedown = (e) => {
      this.dragging2D = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    };
    window.addEventListener("mouseup", () => {
      this.dragging2D = false;
    });
    canvas.onmousemove = (e) => {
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
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      this.zoom = Math.max(0.55, Math.min(4.2, this.zoom * factor));
    };

    // Click an open room on 2D map to teleport
    let downX = 0;
    let downY = 0;
    canvas.addEventListener("mousedown", (e) => {
      downX = e.clientX;
      downY = e.clientY;
    });
    canvas.addEventListener("click", (e) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const mapPx = (cx - rect.width / 2) / this.zoom - this.panX;
      const mapPy = (cy - rect.height / 2) / this.zoom - this.panY;

      for (const rm of this.opts.surface.meta.rooms) {
        if (!rm.open) continue;
        const rp = this.opts.surface.worldToPixel(rm.center[0], rm.center[2]);
        if (Math.hypot(mapPx - rp.px, mapPy - rp.py) < 26) {
          this.opts.onTeleport(rm.door_anchor || rm.center, rm.name);
          this.close();
          return;
        }
      }
    });
  }

  private build3DPins(): void {
    if (!this.pinsLayer3D) return;
    this.pinsLayer3D.innerHTML = "";
    for (const lm of this.opts.surface.meta.landmarks) {
      const btn = document.createElement("button");
      btn.className = "map3d-pin";
      btn.dataset.x = String(lm.pos[0]);
      btn.dataset.y = String(lm.pos[1] + 3.2);
      btn.dataset.z = String(lm.pos[2]);
      btn.textContent = lm.label;
      btn.onclick = () => {
        this.opts.onTeleport(lm.pos, lm.label);
        this.close();
      };
      this.pinsLayer3D.appendChild(btn);
    }
  }

  private startLoop(): void {
    cancelAnimationFrame(this.rafId);
    const tick = () => {
      if (!this.isOpen) return;
      this.rafId = requestAnimationFrame(tick);
      if (this.viewMode === "2d" && this.canvas2D) {
        this.draw2D(this.canvas2D);
      } else if (this.viewMode === "3d" && this.pinsLayer3D) {
        this.update3DPins();
      }
    };
    tick();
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
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext("2d")!;
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = "#e6e4dc";
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2 + this.panX * this.zoom, h / 2 + this.panY * this.zoom);
    ctx.scale(this.zoom, this.zoom);
    ctx.drawImage(this.opts.surface.canvas, 0, 0);

    // Room labels
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const rm of this.opts.surface.meta.rooms) {
      const rp = this.opts.surface.worldToPixel(rm.center[0], rm.center[2]);
      if (rm.open) {
        ctx.font = `700 ${Math.max(8, 11 / Math.sqrt(this.zoom))}px system-ui, sans-serif`;
        ctx.fillStyle = "#263c54";
        ctx.fillText(rm.name, rp.px, rp.py);
      } else if (this.zoom >= 1.5) {
        ctx.font = `500 ${Math.max(6.5, 8.5 / Math.sqrt(this.zoom))}px system-ui, sans-serif`;
        ctx.fillStyle = "rgba(90, 96, 108, 0.65)";
        ctx.fillText(rm.name, rp.px, rp.py);
      }
    }

    // Player marker
    const pose = this.opts.world.getLocalPose();
    const { px, py } = this.opts.surface.worldToPixel(pose.x, pose.z);
    const angle = Math.atan2(Math.cos(pose.rotY), Math.sin(pose.rotY));
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(9 / this.zoom + 3, 0);
    ctx.lineTo(-6 / this.zoom - 2, -6 / this.zoom - 2);
    ctx.lineTo(-3 / this.zoom - 1, 0);
    ctx.lineTo(-6 / this.zoom - 2, 6 / this.zoom + 2);
    ctx.closePath();
    ctx.fillStyle = "#2b4d73";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2 / this.zoom;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    ctx.restore();
  }
}
