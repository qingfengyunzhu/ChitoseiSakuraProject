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

const PHOTO_FILTERS: FilterPreset[] = [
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
 * Realistic Minimal Smartphone Camera App UI:
 * - Clean icon-driven top & bottom bars (no verbose instructional text)
 * - Mode switch: 拍照 (rear) / 自拍 (selfie) / 合影 (tripod)
 * - Bottom-left live thumbnail button opens Album directly
 * - Bottom-center circular shutter button; bottom-right flip lens icon
 * - Collapsible bottom drawers for Filters, Lens Tune (FOV/Exposure/Height), and Pose/Expr
 */
export class PhotoCameraOverlay {
  private readonly rootEl: HTMLElement;
  private readonly canvasEl: HTMLCanvasElement;
  private readonly world: CampusWorld;
  private readonly onExit: () => void;
  private readonly onOpenAlbum: () => void;
  private readonly onToast: (msg: string) => void;

  private mode: Exclude<PhotoModeType, "off"> = "rear";
  private timerSec: 0 | 3 | 5 | 10 = 0;
  private activeFilter: FilterPreset = PHOTO_FILTERS[0];
  private softDepth = false;
  private activeExpr: ExpressionName = "Neutral";
  private drawer: CameraDrawerTab = "none";
  private countdownTimer: number | null = null;
  private latestThumbUrl = "";

  private fovVal = 52;
  private expVal = 100;
  private heightVal = 0;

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
    this.activeFilter = PHOTO_FILTERS[0];
    this.softDepth = false;
    this.drawer = "none";
    this.fovVal = initialMode === "selfie" ? 44 : 52;
    this.expVal = 100;
    this.heightVal = initialMode === "selfie" ? 14 : 0;
    this.world.setPhotoMode(initialMode);
    this.applyCanvasPreviewFilter();
    this.render();
    this.loadLatestThumbnail();
    window.addEventListener("keydown", this.onKeyDown);
  }

  close(): void {
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    window.removeEventListener("keydown", this.onKeyDown);
    this.canvasEl.style.filter = "";
    this.world.setPhotoMode("off");
    this.world.setModalOpen(false);
    this.rootEl.innerHTML = "";
    this.onExit();
  }

  private async loadLatestThumbnail(): Promise<void> {
    try {
      const photos = await listAlbumPhotos();
      this.latestThumbUrl = photos[0]?.thumbUrl || "";
      const img = this.rootEl.querySelector<HTMLImageElement>("#cam-album-thumb");
      if (img && this.latestThumbUrl) {
        img.src = this.latestThumbUrl;
        img.style.display = "block";
      }
    } catch {
      // ignore
    }
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      this.close();
    } else if (e.code === "Space") {
      e.preventDefault();
      this.triggerShutter();
    }
  };

  private applyCanvasPreviewFilter(): void {
    this.canvasEl.style.filter =
      this.activeFilter.css === "none" ? "" : this.activeFilter.css;
  }

  private cycleTimer(): void {
    const seq: Array<0 | 3 | 5 | 10> = [0, 3, 5, 10];
    const nextIdx = (seq.indexOf(this.timerSec) + 1) % seq.length;
    this.timerSec = seq[nextIdx];
    this.render();
  }

  private render(): void {
    this.rootEl.innerHTML = `
      <div class="cam-overlay">
        <div class="cam-grid ${this.softDepth ? "soft-vignette" : ""}">
          <span class="cg-v1"></span><span class="cg-v2"></span>
          <span class="cg-h1"></span><span class="cg-h2"></span>
        </div>

        <div id="photo-countdown" class="photo-countdown hidden">3</div>
        <div id="photo-flash" class="photo-flash"></div>

        <!-- Minimal Top Icon Bar -->
        <div class="cam-topbar">
          <div class="cam-top-group">
            <button id="cam-timer" class="cam-icon-btn ${this.timerSec > 0 ? "active" : ""}" type="button" title="定时">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="13" r="8"/><polyline points="12 9 12 13 15 15"/><line x1="9" y1="2" x2="15" y2="2"/></svg>
              ${this.timerSec > 0 ? `<span class="cam-badge">${this.timerSec}s</span>` : ""}
            </button>

            <button id="cam-filter-btn" class="cam-icon-btn ${this.drawer === "filter" || this.activeFilter.id !== "none" ? "active" : ""}" type="button" title="滤镜">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="9" r="5"/><circle cx="8.5" cy="15" r="5"/><circle cx="15.5" cy="15" r="5"/></svg>
            </button>

            <button id="cam-tune-btn" class="cam-icon-btn ${this.drawer === "tune" ? "active" : ""}" type="button" title="调节">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>
            </button>

            ${
              this.mode !== "rear"
                ? `
              <button id="cam-pose-btn" class="cam-icon-btn ${this.drawer === "pose" ? "active" : ""}" type="button" title="动作与表情">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>
              </button>
            `
                : ""
            }

            ${
              this.mode === "tripod"
                ? `
              <button id="cam-relock" class="cam-icon-btn" type="button" title="重设机位">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
              </button>
            `
                : ""
            }
          </div>

          <button id="cam-exit" class="cam-icon-btn" type="button" title="关闭">✕</button>
        </div>

        <!-- Optional Compact Drawer (above bottom bar) -->
        ${this.renderDrawerHtml()}

        <!-- Realistic Bottom Camera Controls -->
        <div class="cam-bottom">
          <div class="cam-modes">
            <button type="button" class="cam-mode-pill ${this.mode === "rear" ? "active" : ""}" data-cam-mode="rear">拍照</button>
            <button type="button" class="cam-mode-pill ${this.mode === "selfie" ? "active" : ""}" data-cam-mode="selfie">自拍</button>
            <button type="button" class="cam-mode-pill ${this.mode === "tripod" ? "active" : ""}" data-cam-mode="tripod">合影</button>
          </div>

          <div class="cam-shutter-row">
            <button id="cam-open-album" class="cam-album-btn" type="button" title="相册">
              <img id="cam-album-thumb" src="${this.latestThumbUrl}" style="${this.latestThumbUrl ? "display:block;" : "display:none;"}" alt="" />
              ${
                !this.latestThumbUrl
                  ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>`
                  : ""
              }
            </button>

            <button id="photo-shutter" class="cam-shutter-btn" type="button" title="快门">
              <span class="cam-shutter-core"></span>
            </button>

            <button id="cam-flip" class="cam-round-btn" type="button" title="翻转镜头">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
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
            <button type="button" id="cam-vignette" class="cam-chip ${this.softDepth ? "active" : ""}">暗角</button>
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
          </label>
          <label class="cam-slider">
            <span>曝光</span>
            <input id="photo-exp" type="range" min="70" max="140" value="${this.expVal}" />
          </label>
          <label class="cam-slider">
            <span>高度</span>
            <input id="photo-height" type="range" min="-50" max="100" value="${this.heightVal}" />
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
        <div class="cam-chip-row" style="margin-top:6px;">
          ${EXPRESSION_BUTTONS.map(
            (ex) =>
              `<button type="button" class="cam-chip ${this.activeExpr === ex.id ? "active" : ""}" data-expr-id="${ex.id}">${ex.label}</button>`,
          ).join("")}
        </div>
      </div>
    `;
  }

  private bindEvents(): void {
    document.getElementById("cam-exit")!.onclick = () => this.close();
    document.getElementById("cam-timer")!.onclick = () => this.cycleTimer();
    document.getElementById("cam-open-album")!.onclick = () => {
      this.close();
      this.onOpenAlbum();
    };
    document.getElementById("cam-flip")!.onclick = () => {
      this.mode = this.mode === "selfie" ? "rear" : "selfie";
      if (this.mode === "rear" && this.drawer === "pose") this.drawer = "none";
      this.world.setPhotoMode(this.mode);
      this.render();
    };
    document.getElementById("photo-shutter")!.onclick = () => this.triggerShutter();

    document.getElementById("cam-filter-btn")!.onclick = () => {
      this.drawer = this.drawer === "filter" ? "none" : "filter";
      this.render();
    };
    document.getElementById("cam-tune-btn")!.onclick = () => {
      this.drawer = this.drawer === "tune" ? "none" : "tune";
      this.render();
    };
    document.getElementById("cam-pose-btn")?.addEventListener("click", () => {
      this.drawer = this.drawer === "pose" ? "none" : "pose";
      this.render();
    });
    document.getElementById("cam-relock")?.addEventListener("click", () => {
      this.world.setPhotoMode("rear");
      this.world.setPhotoMode("tripod");
    });

    this.rootEl.querySelectorAll<HTMLButtonElement>("[data-cam-mode]").forEach((btn) => {
      btn.onclick = () => {
        const next = btn.dataset.camMode as Exclude<PhotoModeType, "off">;
        this.mode = next;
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

    document.getElementById("cam-vignette")?.addEventListener("click", () => {
      this.softDepth = !this.softDepth;
      this.render();
    });

    const fovEl = document.getElementById("photo-fov") as HTMLInputElement | null;
    if (fovEl) {
      fovEl.oninput = () => {
        this.fovVal = Number(fovEl.value);
        this.world.setPhotoOptions({ fov: this.fovVal });
      };
    }
    const expEl = document.getElementById("photo-exp") as HTMLInputElement | null;
    if (expEl) {
      expEl.oninput = () => {
        this.expVal = Number(expEl.value);
        this.world.setPhotoOptions({ exposureScale: this.expVal / 100 });
      };
    }
    const hEl = document.getElementById("photo-height") as HTMLInputElement | null;
    if (hEl) {
      hEl.oninput = () => {
        this.heightVal = Number(hEl.value);
        this.world.setPhotoOptions({ heightOffset: this.heightVal / 100 });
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
      this.executeCapture();
      return;
    }

    const cdEl = document.getElementById("photo-countdown")!;
    let remain = this.timerSec;
    cdEl.textContent = String(remain);
    cdEl.classList.remove("hidden");

    this.countdownTimer = window.setInterval(() => {
      remain -= 1;
      if (remain <= 0) {
        clearInterval(this.countdownTimer!);
        this.countdownTimer = null;
        cdEl.classList.add("hidden");
        this.executeCapture();
      } else {
        cdEl.textContent = String(remain);
      }
    }, 1000);
  }

  private async executeCapture(): Promise<void> {
    const flashEl = document.getElementById("photo-flash");
    flashEl?.classList.add("flash");
    setTimeout(() => flashEl?.classList.remove("flash"), 180);

    try {
      const shot = this.world.capturePhoto(this.activeFilter.css, this.softDepth);
      const saved = await savePhotoToAlbum(
        shot.dataUrl,
        shot.width,
        shot.height,
        this.activeFilter.label,
      );
      this.latestThumbUrl = saved.thumbUrl;
      const thumbImg = document.getElementById("cam-album-thumb") as HTMLImageElement | null;
      if (thumbImg) {
        thumbImg.src = saved.thumbUrl;
        thumbImg.style.display = "block";
      }
      this.onToast("已保存至相册");
    } catch (err: any) {
      this.onToast(`保存失败：${err.message || "未知错误"}`);
    }
  }
}
