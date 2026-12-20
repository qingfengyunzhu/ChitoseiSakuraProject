import { listAlbumPhotos, savePhotoToAlbum } from "../bbs/album";
import {
  ACTION_BUTTONS,
  EXPRESSION_BUTTONS,
  type ExpressionName,
} from "../types";
import type { CampusWorld, PhotoModeType } from "./world";

interface FilterPreset {
  id: string;
  label: string;
  css: string;
}

const PHOTO_FILTERS: readonly FilterPreset[] = [
  { id: "none", label: "原图", css: "none" },
  {
    id: "fresh",
    label: "清新",
    css: "brightness(1.06) contrast(0.96) saturate(1.16)",
  },
  {
    id: "film",
    label: "胶片",
    css: "sepia(0.24) contrast(1.06) saturate(1.12) brightness(1.02)",
  },
  {
    id: "sunset",
    label: "暖阳",
    css: "sepia(0.32) hue-rotate(-14deg) saturate(1.32) contrast(1.05)",
  },
  {
    id: "blue",
    label: "冷蓝",
    css: "hue-rotate(12deg) saturate(1.22) contrast(1.12) brightness(0.98)",
  },
  {
    id: "mono",
    label: "黑白",
    css: "grayscale(1) contrast(1.18)",
  },
];

interface ZoomPreset {
  id: string;
  label: string;
  fov: number;
}

const ZOOM_PRESETS: readonly ZoomPreset[] = [
  { id: "0.5", label: "0.5", fov: 72 },
  { id: "1", label: "1", fov: 52 },
  { id: "2", label: "2", fov: 30 },
];

type CameraDrawerTab = "none" | "filter" | "tune" | "pose";

export interface PhotoOverlayOptions {
  rootEl: HTMLElement;
  canvasEl: HTMLCanvasElement;
  world: CampusWorld;
  onExit: () => void;
  onOpenAlbum: () => void;
  onToast: (msg: string) => void;
}

/**
 * Live 3D Campus Camera HUD reskinned with authentic iOS dark + #FFD60A yellow chrome:
 * - Preserves 100% of CampusWorld live 3D camera (rear / selfie / tripod, poses, expressions, FOV, exposure, height, filters, vignette)
 * - Top dark bar: 3x3 grid toggle, 0s/3s/10s timer, filter & lens drawers, pose drawer, tripod relock, close
 * - Interactive 72x72 #FFD60A tap-to-focus yellow reticle on live 3D viewport clicks (non-blocking for orbit drags)
 * - Floating 0.5x / 1x / 2x FOV zoom strip wired to world.setPhotoOptions({ fov })
 * - Bottom iOS shutter deck: yellow mode switcher (后置 / 自拍 / 三脚架), last-photo thumbnail, double-ring shutter, quick flip
 */
export class PhotoCameraOverlay {
  private readonly rootEl: HTMLElement;
  private readonly canvasEl: HTMLCanvasElement;
  private readonly world: CampusWorld;
  private readonly onExit: () => void;
  private readonly onOpenAlbum: () => void;
  private readonly onToast: (msg: string) => void;

  private mode: Exclude<PhotoModeType, "off"> = "rear";
  private showGrid = true;
  private timerSec: 0 | 3 | 10 = 0;
  private activeFilter: FilterPreset = PHOTO_FILTERS[0];
  private softDepth = false;
  private activeExpr: ExpressionName = "Neutral";
  private drawer: CameraDrawerTab = "none";
  private countdownTimer: number | null = null;
  private focusTimer: number | null = null;
  private latestThumbUrl = "";

  private fovVal = 52;
  private expVal = 100;
  private heightVal = 0;

  // Track clean clicks vs drags on the 3D canvas for tap-to-focus reticle
  private downX = 0;
  private downY = 0;

  constructor(opts: PhotoOverlayOptions) {
    this.rootEl = opts.rootEl;
    this.canvasEl = opts.canvasEl;
    this.world = opts.world;
    this.onExit = opts.onExit;
    this.onOpenAlbum = opts.onOpenAlbum;
    this.onToast = opts.onToast;
  }

  open(initialMode: Exclude<PhotoModeType, "off"> = "rear"): void {
    this.mode = initialMode;
    this.showGrid = true;
    this.timerSec = 0;
    this.activeFilter = PHOTO_FILTERS[0];
    this.softDepth = false;
    this.drawer = "none";
    this.fovVal = initialMode === "selfie" ? 44 : 52;
    this.expVal = 100;
    this.heightVal = initialMode === "selfie" ? 14 : 0;
    this.world.setPhotoMode(initialMode);
    this.applyCanvasPreviewFilter();
    this.render();
    void this.loadLatestThumbnail();
    window.addEventListener("keydown", this.onKeyDown);
    this.canvasEl.addEventListener("pointerdown", this.onCanvasPointerDown);
    this.canvasEl.addEventListener("pointerup", this.onCanvasPointerUp);
  }

  close(): void {
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (this.focusTimer !== null) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    window.removeEventListener("keydown", this.onKeyDown);
    this.canvasEl.removeEventListener("pointerdown", this.onCanvasPointerDown);
    this.canvasEl.removeEventListener("pointerup", this.onCanvasPointerUp);
    this.canvasEl.style.filter = "";
    this.world.setPhotoMode("off");
    this.world.setModalOpen(false);
    this.rootEl.innerHTML = "";
    this.onExit();
  }

  private onCanvasPointerDown = (e: PointerEvent) => {
    this.downX = e.clientX;
    this.downY = e.clientY;
  };

  private onCanvasPointerUp = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const dist = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
    if (dist > 6) return; // Ignore camera orbit drags
    this.showFocusReticle(e.clientX, e.clientY);
  };

  private showFocusReticle(x: number, y: number): void {
    const overlay = this.rootEl.querySelector<HTMLElement>(".cam-overlay");
    if (!overlay) return;
    overlay.querySelector(".cam-focus-reticle")?.remove();
    if (this.focusTimer !== null) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    const reticle = document.createElement("div");
    reticle.className = "cam-focus-reticle";
    reticle.style.left = `${x}px`;
    reticle.style.top = `${y}px`;
    reticle.innerHTML = `
      <span class="cam-focus-tick t"></span>
      <span class="cam-focus-tick b"></span>
      <span class="cam-focus-tick l"></span>
      <span class="cam-focus-tick r"></span>
    `;
    overlay.appendChild(reticle);
    this.focusTimer = window.setTimeout(() => {
      reticle.remove();
      this.focusTimer = null;
    }, 1450);
  }

  private async loadLatestThumbnail(): Promise<void> {
    try {
      const photos = await listAlbumPhotos();
      this.latestThumbUrl = photos[0]?.thumbUrl || "";
      const img = this.rootEl.querySelector<HTMLImageElement>("#cam-album-thumb");
      const fallback = this.rootEl.querySelector<HTMLElement>("#cam-album-fallback");
      if (img && this.latestThumbUrl) {
        img.src = this.latestThumbUrl;
        img.style.display = "block";
        if (fallback) fallback.style.display = "none";
      }
    } catch {
      // ignore
    }
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === "Escape") {
      e.preventDefault();
      this.close();
    } else if (e.code === "Space" && !e.repeat) {
      e.preventDefault();
      this.triggerShutter();
    }
  };

  private applyCanvasPreviewFilter(): void {
    this.canvasEl.style.filter =
      this.activeFilter.css === "none" ? "" : this.activeFilter.css;
  }

  private cycleTimer(): void {
    const seq: Array<0 | 3 | 10> = [0, 3, 10];
    const nextIdx = (seq.indexOf(this.timerSec) + 1) % seq.length;
    this.timerSec = seq[nextIdx];
    this.render();
  }

  private getActiveZoomId(): string {
    let best = ZOOM_PRESETS[1];
    let bestDiff = Infinity;
    for (const z of ZOOM_PRESETS) {
      const diff = Math.abs(this.fovVal - z.fov);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = z;
      }
    }
    return best.id;
  }

  private formatEvLabel(): string {
    const ev = (this.expVal - 100) / 25;
    return `${ev >= 0 ? "+" : ""}${ev.toFixed(1)}`;
  }

  private render(): void {
    const activeZoomId = this.getActiveZoomId();
    const filterActive = this.drawer === "filter" || this.activeFilter.id !== "none" || this.softDepth;

    this.rootEl.innerHTML = `
      <div class="cam-overlay">
        <div class="cam-grid ${this.softDepth ? "soft-vignette" : ""} ${this.showGrid ? "" : "grid-hidden"}" aria-hidden="true">
          <span class="cg-v1"></span><span class="cg-v2"></span>
          <span class="cg-h1"></span><span class="cg-h2"></span>
        </div>

        <div id="photo-countdown" class="photo-countdown hidden">3</div>
        <div id="photo-flash" class="photo-flash"></div>

        <!-- iOS Dark Top Control Bar -->
        <div class="cam-topbar">
          <div class="cam-top-group">
            <button id="cam-grid-btn" class="cam-icon-btn ${this.showGrid ? "active" : ""}" type="button" title="构图网格 (3×3)" aria-label="切换构图网格">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="3" y="3" width="18" height="18" rx="2"/>
                <line x1="9" y1="3" x2="9" y2="21"/>
                <line x1="15" y1="3" x2="15" y2="21"/>
                <line x1="3" y1="9" x2="21" y2="9"/>
                <line x1="3" y1="15" x2="21" y2="15"/>
              </svg>
            </button>

            <button id="cam-timer" class="cam-icon-btn ${this.timerSec > 0 ? "active" : ""}" type="button" title="定时拍摄 (0s / 3s / 10s)" aria-label="定时拍摄">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="13" r="8"/>
                <polyline points="12 9 12 13 15 15"/>
                <line x1="9" y1="2" x2="15" y2="2"/>
              </svg>
              ${this.timerSec > 0 ? `<span class="cam-timer-val">${this.timerSec}s</span>` : ""}
            </button>

            <button id="cam-filter-btn" class="cam-icon-btn ${this.drawer === "filter" ? "solid-active" : filterActive ? "active" : ""}" type="button" title="摄影滤镜与暗角" aria-label="摄影滤镜">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="9" r="5"/>
                <circle cx="8.5" cy="15" r="5"/>
                <circle cx="15.5" cy="15" r="5"/>
              </svg>
            </button>

            <button id="cam-tune-btn" class="cam-icon-btn ${this.drawer === "tune" ? "solid-active" : ""}" type="button" title="焦距、曝光与机位高度" aria-label="参数调节">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="4" y1="21" x2="4" y2="14"/>
                <line x1="4" y1="10" x2="4" y2="3"/>
                <line x1="12" y1="21" x2="12" y2="12"/>
                <line x1="12" y1="8" x2="12" y2="3"/>
                <line x1="20" y1="21" x2="20" y2="16"/>
                <line x1="20" y1="12" x2="20" y2="3"/>
                <line x1="1" y1="14" x2="7" y2="14"/>
                <line x1="9" y1="8" x2="15" y2="8"/>
                <line x1="17" y1="16" x2="23" y2="16"/>
              </svg>
            </button>

            ${
              this.mode !== "rear"
                ? `
              <button id="cam-pose-btn" class="cam-icon-btn ${this.drawer === "pose" ? "solid-active" : ""}" type="button" title="角色动作与表情" aria-label="动作与表情">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="12" cy="12" r="9"/>
                  <path d="M8 14s1.5 2 4 2 4-2 4-2"/>
                  <line x1="9" y1="9" x2="9.01" y2="9"/>
                  <line x1="15" y1="9" x2="15.01" y2="9"/>
                </svg>
              </button>
            `
                : ""
            }

            ${
              this.mode === "tripod"
                ? `
              <button id="cam-relock" class="cam-icon-btn" type="button" title="重设三脚架机位" aria-label="重设机位">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/>
                  <circle cx="12" cy="10" r="3"/>
                </svg>
              </button>
            `
                : ""
            }
          </div>

          <button id="cam-exit" class="cam-close-btn" type="button" title="退出相机 (Esc)" aria-label="关闭相机">✕</button>
        </div>

        <!-- Optional Collapsible Drawer -->
        ${this.renderDrawerHtml()}

        <!-- Floating 0.5x / 1x / 2x FOV Zoom Pill Strip -->
        <div class="cam-zoom-strip" role="group" aria-label="焦段切换">
          ${ZOOM_PRESETS.map((z) => {
            const active = z.id === activeZoomId;
            return `
              <button type="button" class="cam-zoom-btn ${active ? "active" : ""}" data-zoom-fov="${z.fov}" aria-pressed="${active}">
                ${active ? `${z.label}×` : z.label}
              </button>
            `;
          }).join("")}
        </div>

        <!-- Bottom iOS Shutter Deck -->
        <div class="cam-bottom">
          <div class="cam-modes">
            <button type="button" class="cam-mode-pill ${this.mode === "rear" ? "active" : ""}" data-cam-mode="rear">后置</button>
            <button type="button" class="cam-mode-pill ${this.mode === "selfie" ? "active" : ""}" data-cam-mode="selfie">自拍</button>
            <button type="button" class="cam-mode-pill ${this.mode === "tripod" ? "active" : ""}" data-cam-mode="tripod">三脚架</button>
          </div>

          <div class="cam-shutter-row">
            <button id="cam-open-album" class="cam-album-btn" type="button" title="打开相册" aria-label="打开相册查看最近照片">
              <img id="cam-album-thumb" src="${this.latestThumbUrl}" style="${this.latestThumbUrl ? "display:block;" : "display:none;"}" alt="" />
              <span id="cam-album-fallback" style="${this.latestThumbUrl ? "display:none;" : "display:inline-flex;"}">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                  <rect x="3" y="3" width="18" height="18" rx="2"/>
                  <circle cx="8.5" cy="8.5" r="1.5"/>
                  <path d="M21 15l-5-5L5 21"/>
                </svg>
              </span>
            </button>

            <button id="photo-shutter" class="cam-shutter-btn" type="button" title="拍摄照片 (Space)" aria-label="拍摄照片">
              <span class="cam-shutter-core"></span>
            </button>

            <button id="cam-flip" class="cam-round-btn" type="button" title="快速切换前后镜头" aria-label="切换前后镜头">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="23 4 23 10 17 10"/>
                <polyline points="1 20 1 14 7 14"/>
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
              </svg>
            </button>
          </div>
        </div>
      </div>
    `;

    this.bindEvents();
  }

  private renderDrawerHtml(): string {
    if (this.drawer === "none") return "";

    if (this.drawer === "filter") {
      return `
        <div class="cam-drawer">
          <div class="cam-chip-row">
            ${PHOTO_FILTERS.map(
              (f) =>
                `<button type="button" class="cam-chip ${this.activeFilter.id === f.id ? "active" : ""}" data-filter-id="${f.id}">${f.label}</button>`,
            ).join("")}
            <button type="button" id="cam-vignette" class="cam-chip ${this.softDepth ? "active" : ""}">柔焦暗角</button>
          </div>
        </div>
      `;
    }

    if (this.drawer === "tune") {
      return `
        <div class="cam-drawer cam-tune-drawer">
          <label class="cam-slider">
            <span>焦距</span>
            <input id="photo-fov" type="range" min="25" max="75" value="${this.fovVal}" />
            <span id="photo-fov-val" class="cam-slider-val">${this.fovVal}°</span>
          </label>
          <label class="cam-slider">
            <span>曝光</span>
            <input id="photo-exp" type="range" min="70" max="140" value="${this.expVal}" />
            <span id="photo-exp-val" class="cam-slider-val">${this.formatEvLabel()}</span>
          </label>
          <label class="cam-slider">
            <span>高度</span>
            <input id="photo-height" type="range" min="-50" max="100" value="${this.heightVal}" />
            <span id="photo-height-val" class="cam-slider-val">${(this.heightVal / 100).toFixed(2)}m</span>
          </label>
        </div>
      `;
    }

    return `
      <div class="cam-drawer">
        <div class="cam-chip-row">
          ${ACTION_BUTTONS.map(
            (a) =>
              `<button type="button" class="cam-chip" data-pose-id="${a.id}">${a.label}</button>`,
          ).join("")}
        </div>
        <div class="cam-chip-row" style="margin-top:7px;">
          ${EXPRESSION_BUTTONS.map(
            (ex) =>
              `<button type="button" class="cam-chip ${this.activeExpr === ex.id ? "active" : ""}" data-expr-id="${ex.id}">${ex.label}</button>`,
          ).join("")}
        </div>
      </div>
    `;
  }

  private bindEvents(): void {
    this.rootEl.querySelector<HTMLButtonElement>("#cam-exit")!.onclick = () => this.close();
    this.rootEl.querySelector<HTMLButtonElement>("#cam-grid-btn")!.onclick = () => {
      this.showGrid = !this.showGrid;
      this.render();
    };
    this.rootEl.querySelector<HTMLButtonElement>("#cam-timer")!.onclick = () =>
      this.cycleTimer();
    this.rootEl.querySelector<HTMLButtonElement>("#cam-open-album")!.onclick = () => {
      this.close();
      this.onOpenAlbum();
    };
    this.rootEl.querySelector<HTMLButtonElement>("#cam-flip")!.onclick = () => {
      this.mode = this.mode === "selfie" ? "rear" : "selfie";
      this.fovVal = this.mode === "selfie" ? 44 : 52;
      if (this.mode === "rear" && this.drawer === "pose") this.drawer = "none";
      this.world.setPhotoMode(this.mode);
      this.render();
    };
    this.rootEl.querySelector<HTMLButtonElement>("#photo-shutter")!.onclick = () =>
      this.triggerShutter();

    this.rootEl.querySelector<HTMLButtonElement>("#cam-filter-btn")!.onclick = () => {
      this.drawer = this.drawer === "filter" ? "none" : "filter";
      this.render();
    };
    this.rootEl.querySelector<HTMLButtonElement>("#cam-tune-btn")!.onclick = () => {
      this.drawer = this.drawer === "tune" ? "none" : "tune";
      this.render();
    };
    this.rootEl
      .querySelector<HTMLButtonElement>("#cam-pose-btn")
      ?.addEventListener("click", () => {
        this.drawer = this.drawer === "pose" ? "none" : "pose";
        this.render();
      });
    this.rootEl
      .querySelector<HTMLButtonElement>("#cam-relock")
      ?.addEventListener("click", () => {
        this.world.setPhotoMode("rear");
        this.world.setPhotoMode("tripod");
        this.onToast("已重新锁定三脚架机位");
      });

    this.rootEl.querySelectorAll<HTMLButtonElement>("[data-zoom-fov]").forEach((btn) => {
      btn.onclick = () => {
        const nextFov = Number(btn.dataset.zoomFov);
        if (!Number.isFinite(nextFov)) return;
        this.fovVal = nextFov;
        this.world.setPhotoOptions({ fov: this.fovVal });
        this.render();
      };
    });

    this.rootEl.querySelectorAll<HTMLButtonElement>("[data-cam-mode]").forEach((btn) => {
      btn.onclick = () => {
        const next = btn.dataset.camMode as Exclude<PhotoModeType, "off">;
        this.mode = next;
        this.fovVal = next === "selfie" ? 44 : 52;
        if (next === "rear" && this.drawer === "pose") this.drawer = "none";
        this.world.setPhotoMode(next);
        this.render();
      };
    });

    this.rootEl.querySelectorAll<HTMLButtonElement>("[data-filter-id]").forEach((btn) => {
      btn.onclick = () => {
        const f = PHOTO_FILTERS.find((x) => x.id === btn.dataset.filterId);
        if (!f) return;
        this.activeFilter = f;
        this.applyCanvasPreviewFilter();
        this.render();
      };
    });

    this.rootEl
      .querySelector<HTMLButtonElement>("#cam-vignette")
      ?.addEventListener("click", () => {
        this.softDepth = !this.softDepth;
        this.render();
      });

    const fovEl = this.rootEl.querySelector<HTMLInputElement>("#photo-fov");
    if (fovEl) {
      fovEl.oninput = () => {
        this.fovVal = Number(fovEl.value);
        this.world.setPhotoOptions({ fov: this.fovVal });
        const lbl = this.rootEl.querySelector<HTMLElement>("#photo-fov-val");
        if (lbl) lbl.textContent = `${this.fovVal}°`;
      };
    }
    const expEl = this.rootEl.querySelector<HTMLInputElement>("#photo-exp");
    if (expEl) {
      expEl.oninput = () => {
        this.expVal = Number(expEl.value);
        this.world.setPhotoOptions({ exposureScale: this.expVal / 100 });
        const lbl = this.rootEl.querySelector<HTMLElement>("#photo-exp-val");
        if (lbl) lbl.textContent = this.formatEvLabel();
      };
    }
    const hEl = this.rootEl.querySelector<HTMLInputElement>("#photo-height");
    if (hEl) {
      hEl.oninput = () => {
        this.heightVal = Number(hEl.value);
        this.world.setPhotoOptions({ heightOffset: this.heightVal / 100 });
        const lbl = this.rootEl.querySelector<HTMLElement>("#photo-height-val");
        if (lbl) lbl.textContent = `${(this.heightVal / 100).toFixed(2)}m`;
      };
    }

    this.rootEl.querySelectorAll<HTMLButtonElement>("[data-pose-id]").forEach((btn) => {
      btn.onclick = () => this.world.triggerLocalAction(btn.dataset.poseId as any);
    });
    this.rootEl.querySelectorAll<HTMLButtonElement>("[data-expr-id]").forEach((btn) => {
      btn.onclick = () => {
        this.activeExpr = btn.dataset.exprId as ExpressionName;
        this.world.setLocalExpression(this.activeExpr);
        this.render();
      };
    });
  }

  private triggerShutter(): void {
    if (this.countdownTimer !== null) return;
    if (this.timerSec === 0) {
      void this.executeCapture();
      return;
    }

    const cdEl = this.rootEl.querySelector<HTMLElement>("#photo-countdown");
    if (!cdEl) return;
    let remain = this.timerSec;
    cdEl.textContent = String(remain);
    cdEl.classList.remove("hidden");

    this.countdownTimer = window.setInterval(() => {
      remain -= 1;
      if (remain <= 0) {
        clearInterval(this.countdownTimer!);
        this.countdownTimer = null;
        cdEl.classList.add("hidden");
        void this.executeCapture();
      } else {
        cdEl.textContent = String(remain);
      }
    }, 1000);
  }

  private async executeCapture(): Promise<void> {
    const flashEl = this.rootEl.querySelector<HTMLElement>("#photo-flash");
    flashEl?.classList.add("flash");
    window.setTimeout(() => flashEl?.classList.remove("flash"), 160);

    try {
      const shot = this.world.capturePhoto(this.activeFilter.css, this.softDepth);
      const saved = await savePhotoToAlbum(
        shot.dataUrl,
        shot.width,
        shot.height,
        this.activeFilter.label,
      );
      this.latestThumbUrl = saved.thumbUrl;
      const thumbImg = this.rootEl.querySelector<HTMLImageElement>("#cam-album-thumb");
      const fallback = this.rootEl.querySelector<HTMLElement>("#cam-album-fallback");
      if (thumbImg) {
        thumbImg.src = saved.thumbUrl;
        thumbImg.style.display = "block";
      }
      if (fallback) fallback.style.display = "none";
      this.onToast("已保存至相册");
    } catch (err: any) {
      this.onToast(`保存失败：${err?.message || "未知错误"}`);
    }
  }
}
