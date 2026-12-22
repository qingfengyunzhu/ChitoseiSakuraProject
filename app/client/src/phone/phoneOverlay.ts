import {
  deleteAlbumPhoto,
  downloadLocalPhoto,
  listAlbumPhotos,
} from "../bbs/album";
import { uploadImageToHost } from "../bbs/api";
import { CampusBbsView } from "../bbs/bbsView";
import type { LocalPhoto } from "../bbs/types";
import {
  formatKeyCodeLabel,
  getInstrumentBindingLabel,
  getInstrumentKeybindItems,
  resetInstrumentBindings,
  setInstrumentBinding,
} from "../campus/instrumentModal";
import { getCachedOnagawaWeather } from "../campus/skyAndLighting";
import type { GraphicsQuality, PerfDiagnostics, TargetFps } from "../campus/world";
import { ContactsView } from "../portal/contactsView";
import type { DirectMessage, InstrumentKind, UserProfile } from "../types";
import { instrumentFlatIcon, weatherFlatIcon } from "../ui/flatIcons";
import { getJstTimeParts } from "../ui/jstClock";

export type PhoneAppId = "home" | "album" | "bbs" | "contacts" | "settings";

export interface PhoneOverlayOptions {
  rootEl: HTMLElement;
  user: UserProfile;
  getHudTelemetry?: () => { floor: number; onlineCount: number };
  getPerfDiagnostics?: () => PerfDiagnostics | null;
  onChangeQuality?: (quality: GraphicsQuality) => void;
  onChangeTargetFps?: (fps: TargetFps) => void;
  onChangeFov?: (fov: number) => void;
  onChangeHeadBob?: (enabled: boolean) => void;
  onChangeSfxMuted?: (muted: boolean) => void;
  onChangeSfxVolume?: (vol: number) => void;
  onOpenCamera: () => void;
  onOpenMap: () => void;
  onVisibilityChange: (open: boolean) => void;
  onToast: (msg: string) => void;
}

const KEYBIND_LIST: Array<[string, string]> = [
  ["W A S D", "移动"],
  ["Shift", "奔跑 / 切换轮盘"],
  ["Space", "跳跃"],
  ["E", "场景与物品交互"],
  ["R", "就座 / 起身"],
  ["F", "室内装修"],
  ["G", "双人互动"],
  ["C", "表情 / 动作轮盘"],
  ["T / Enter", "聊天"],
  ["Ctrl + T", "完整聊天频道"],
  ["Tab", "手机"],
  ["1 – 6", "手机应用快捷"],
  ["M", "校园地图"],
  ["Esc", "返回 / 退出"],
];

const THEME_KEY = "chitosei_jb_theme_v1";

/**
 * Realistic Flat OS Smartphone UI (TAB):
 * - Smooth pull-out & screen-focus transition animation
 * - Solid-color minimalist desktop with real-time JST clock
 * - 6 Apps: 1.相机 / 2.相册 / 3.地图 / 4.BBS / 5.通讯录 / 6.设置 (number keys 1-6 supported)
 */
export class CharacterPhoneOverlay {
  private readonly opts: PhoneOverlayOptions;
  private isOpen = false;
  private isClosing = false;
  private activeApp: PhoneAppId = "home";
  private bbsView: CampusBbsView | null = null;
  private contactsView: ContactsView | null = null;
  private clockTimer: number | null = null;
  private settingsInstTab: InstrumentKind = "piano";
  private rebindTarget: { instrument: InstrumentKind; actionId: string; label: string } | null = null;
  private rebindKeyHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(opts: PhoneOverlayOptions) {
    this.opts = opts;
  }

  get opened(): boolean {
    return this.isOpen;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open("home");
  }

  open(app: PhoneAppId = "home"): void {
    this.isClosing = false;
    const wasOpen = this.isOpen;
    this.isOpen = true;
    this.activeApp = app;
    this.opts.onVisibilityChange(true);
    this.render(!wasOpen);
    this.startClock();
  }

  close(): void {
    if (!this.isOpen || this.isClosing) return;
    this.isClosing = true;
    this.stopClock();
    this.disposeSubViews();

    const backdrop = this.opts.rootEl.querySelector(".phone-backdrop");
    if (backdrop) {
      backdrop.classList.remove("shown");
      backdrop.classList.add("closing");
      window.setTimeout(() => {
        if (!this.isClosing) return;
        this.isOpen = false;
        this.isClosing = false;
        this.opts.rootEl.innerHTML = "";
        this.opts.onVisibilityChange(false);
      }, 240);
    } else {
      this.isOpen = false;
      this.isClosing = false;
      this.opts.rootEl.innerHTML = "";
      this.opts.onVisibilityChange(false);
    }
  }

  handleEscape(): void {
    if (!this.isOpen) return;
    if (this.rebindTarget) {
      this.stopRebindCapture();
      const screen = document.getElementById("phone-screen");
      if (screen && this.activeApp === "settings") this.renderSettings(screen);
      return;
    }
    if (this.activeApp !== "home") {
      this.switchApp("home");
    } else {
      this.close();
    }
  }

  /** Number keys 1-6 launch corresponding apps when on Phone Home Screen */
  handleNumberKey(num: number): boolean {
    if (!this.isOpen || this.activeApp !== "home") return false;
    if (num === 1) {
      this.closeImmediate();
      this.opts.onOpenCamera();
      return true;
    }
    if (num === 2) {
      this.switchApp("album");
      return true;
    }
    if (num === 3) {
      this.closeImmediate();
      this.opts.onOpenMap();
      return true;
    }
    if (num === 4) {
      this.switchApp("bbs");
      return true;
    }
    if (num === 5) {
      this.switchApp("contacts");
      return true;
    }
    if (num === 6) {
      this.switchApp("settings");
      return true;
    }
    return false;
  }

  notifyIncomingDm(msg: DirectMessage): void {
    this.contactsView?.notifyIncomingDm(msg);
  }

  private closeImmediate(): void {
    this.stopClock();
    this.disposeSubViews();
    this.isOpen = false;
    this.isClosing = false;
    this.opts.rootEl.innerHTML = "";
    this.opts.onVisibilityChange(false);
  }

  private disposeSubViews(): void {
    this.stopRebindCapture();
    this.bbsView = null;
    this.contactsView?.dispose();
    this.contactsView = null;
  }

  private stopRebindCapture(): void {
    this.rebindTarget = null;
    if (this.rebindKeyHandler) {
      window.removeEventListener("keydown", this.rebindKeyHandler, true);
      this.rebindKeyHandler = null;
    }
  }

  private startClock(): void {
    this.stopClock();
    this.clockTimer = window.setInterval(() => {
      const t = getJstTimeParts();
      const sb = this.opts.rootEl.querySelector<HTMLElement>("#phone-sb-time");
      if (sb) sb.textContent = t.hhmm;
      const hc = this.opts.rootEl.querySelector<HTMLElement>("#phone-home-time");
      if (hc) hc.textContent = t.hhmm;
      const hd = this.opts.rootEl.querySelector<HTMLElement>("#phone-home-date");
      if (hd) hd.textContent = t.dateLabel;
    }, 1000);
  }

  private stopClock(): void {
    if (this.clockTimer !== null) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
  }

  private switchApp(app: PhoneAppId): void {
    this.disposeSubViews();
    this.activeApp = app;
    this.render(false);
  }

  private render(animateIn: boolean): void {
    this.disposeSubViews();
    const jst = getJstTimeParts();
    const isHome = this.activeApp === "home";
    const appTitles: Record<PhoneAppId, string> = {
      home: "",
      album: "相册",
      bbs: "BBS",
      contacts: "通讯录",
      settings: "设置",
    };

    this.opts.rootEl.innerHTML = `
      <div class="phone-backdrop ${animateIn ? "" : "shown"}" id="phone-backdrop">
        <div class="phone-device ${isHome ? "home-wall" : ""}">
          <!-- Minimal Realistic OS Status Bar -->
          <div class="phone-status-bar">
            <span id="phone-sb-time" class="phone-sb-time">${jst.hhmm}</span>
            <div class="phone-sb-notch"></div>
            <div class="phone-sb-icons">
              <svg width="14" height="12" viewBox="0 0 16 12" fill="currentColor" opacity="0.8">
                <rect x="0" y="8" width="2.5" height="4" rx="0.6"/>
                <rect x="4" y="5.5" width="2.5" height="6.5" rx="0.6"/>
                <rect x="8" y="3" width="2.5" height="9" rx="0.6"/>
                <rect x="12" y="0.5" width="2.5" height="11.5" rx="0.6"/>
              </svg>
              <svg width="20" height="11" viewBox="0 0 22 12" fill="none">
                <rect x="0.7" y="1" width="18" height="10" rx="2.2" stroke="currentColor" stroke-width="1.3" opacity="0.8"/>
                <rect x="2.6" y="2.8" width="13.5" height="6.4" rx="1" fill="currentColor" opacity="0.85"/>
                <rect x="19.6" y="3.8" width="1.6" height="4.4" rx="0.6" fill="currentColor" opacity="0.65"/>
              </svg>
            </div>
          </div>

          ${
            !isHome
              ? `
            <div class="phone-app-nav">
              <button id="phone-back-home" class="phone-nav-back" type="button">◂</button>
              <span class="phone-nav-title">${appTitles[this.activeApp]}</span>
              <span style="width:28px;"></span>
            </div>
          `
              : ""
          }

          <div class="phone-screen" id="phone-screen"></div>

          <div class="phone-bottom-bar">
            <button id="phone-home-pill" class="phone-home-pill" type="button" title="返回桌面"></button>
          </div>
        </div>
      </div>
    `;

    if (animateIn) {
      requestAnimationFrame(() => {
        this.opts.rootEl.querySelector(".phone-backdrop")?.classList.add("shown");
      });
    }

    document.getElementById("phone-backdrop")!.onclick = (e) => {
      if ((e.target as HTMLElement).id === "phone-backdrop") this.close();
    };
    document.getElementById("phone-back-home")?.addEventListener("click", () => {
      this.switchApp("home");
    });
    document.getElementById("phone-home-pill")!.onclick = () => {
      if (this.activeApp === "home") this.close();
      else this.switchApp("home");
    };

    const screen = document.getElementById("phone-screen")!;
    if (this.activeApp === "home") {
      this.renderHome(screen);
    } else if (this.activeApp === "album") {
      this.renderAlbum(screen);
    } else if (this.activeApp === "bbs") {
      this.bbsView = new CampusBbsView({
        container: screen,
        compact: true,
        hideHeaderBrand: true,
        onToast: this.opts.onToast,
      });
    } else if (this.activeApp === "contacts") {
      this.contactsView = new ContactsView({
        container: screen,
        myQq: this.opts.user.qq,
        compact: true,
        onToast: this.opts.onToast,
      });
    } else if (this.activeApp === "settings") {
      this.renderSettings(screen);
    }
  }

  private renderHome(screen: HTMLElement): void {
    const jst = getJstTimeParts();
    const weather = getCachedOnagawaWeather();
    const telemetry = this.opts.getHudTelemetry?.() ?? { floor: 1, onlineCount: 1 };
    const tempText = weather ? `${weather.temperatureC.toFixed(1)}°C` : "--°C";
    const condText = weather ? weather.weatherLabel : "多云";
    const weatherKind = weather ? weather.weather : "cloudy";

    const apps = [
      {
        key: "1",
        id: "camera",
        name: "相机",
        bg: "#111111",
        light: false,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="2" y="6" width="20" height="14"/><path d="M8 6L10 3H14L16 6"/><circle cx="12" cy="13" r="4"/><circle cx="18" cy="9.5" r="1.2" fill="#FACC15" stroke="none"/></svg>`,
      },
      {
        key: "2",
        id: "album",
        name: "相册",
        bg: "#FACC15",
        light: true,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="16"/><circle cx="8.5" cy="9" r="1.5" fill="currentColor" stroke="none"/><polyline points="3,17 9,11 14,15 17,12 21,17"/></svg>`,
      },
      {
        key: "3",
        id: "map",
        name: "地图",
        bg: "#1D4ED8",
        light: false,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7z"/><circle cx="12" cy="9" r="2.6" fill="#FACC15" stroke="none"/></svg>`,
      },
      {
        key: "4",
        id: "bbs",
        name: "BBS",
        bg: "#FFFFFF",
        light: true,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="13"/><polyline points="7,17 7,21 12,17"/><line x1="7" y1="8.5" x2="17" y2="8.5" stroke="#1D4ED8"/><line x1="7" y1="12.5" x2="14" y2="12.5"/></svg>`,
      },
      {
        key: "5",
        id: "contacts",
        name: "通讯录",
        bg: "#D93829",
        light: false,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>`,
      },
      {
        key: "6",
        id: "settings",
        name: "设置",
        bg: "#3A3A3A",
        light: false,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="7.5" stroke-dasharray="3.5 3.5"/></svg>`,
      },
    ];

    screen.innerHTML = `
      <div class="phone-mondrian">
        <!-- Top Strip: Red Block + PURE-WHITE Weather/Online/Floor Cell + Yellow Block -->
        <div class="pm-row pm-top-band">
          <div class="pm-red" style="width:42px;flex-shrink:0;"></div>
          <div class="pm-white pm-weather-cell">
            <div class="pm-weather-line">
              <span class="pm-weather-left">
                ${weatherFlatIcon(weatherKind, 20)}
                <span>女川町 ${tempText}</span>
              </span>
              <span class="pm-mono-tag" style="color:#858585;">5G</span>
            </div>
            <div class="pm-weather-line">
              <span class="pm-weather-sub">
                <span class="pm-online-sq"></span>
                <span>${condText} · ${telemetry.onlineCount} 人在线</span>
              </span>
              <span class="pm-mono-tag">${telemetry.floor}F</span>
            </div>
          </div>
          <div class="pm-yellow" style="width:66px;flex-shrink:0;"></div>
        </div>

        <!-- Clock & Date Band: Pure-White Clock & Date Cells + Mondrian Color Blocks -->
        <div class="pm-row pm-clock-band">
          <div class="pm-col" style="flex:1.85;">
            <div class="pm-white pm-clock-cell">
              <div id="phone-home-time" class="phone-clock-big">${jst.hhmm}</div>
            </div>
            <div class="pm-row" style="height:44px;flex-shrink:0;">
              <div class="pm-yellow" style="width:42px;flex-shrink:0;"></div>
              <div class="pm-white pm-date-cell">
                <span id="phone-home-date" class="phone-clock-date">${jst.dateLabel}</span>
              </div>
            </div>
          </div>
          <div class="pm-col" style="flex:1;">
            <div class="pm-blue" style="height:68px;flex-shrink:0;"></div>
            <div class="pm-row" style="flex:1;">
              <div class="pm-grey" style="flex:1.5;"></div>
              <div class="pm-black" style="flex:1;"></div>
            </div>
          </div>
        </div>

        <!-- App List Band: Slender Left Accent + Spacious PURE-WHITE 6-App Metro Panel -->
        <div class="pm-row pm-apps-band">
          <div class="pm-col" style="width:22px;flex-shrink:0;">
            <div class="pm-grey" style="flex:1.5;"></div>
            <div class="pm-blue" style="flex:1.2;"></div>
            <div class="pm-white" style="flex:1;"></div>
          </div>
          <div class="pm-white pm-apps-panel">
            <div class="phone-os-grid">
              ${apps
                .map(
                  (a) => `
                <button type="button" class="phone-os-app" data-os-app="${a.id}">
                  <span class="phone-os-icon ${a.light ? "light-tile" : ""}" style="background:${a.bg};">
                    ${a.svg}
                    <span class="phone-os-key">${a.key}</span>
                  </span>
                  <span class="phone-os-label">${a.name}</span>
                </button>
              `,
                )
                .join("")}
            </div>
          </div>
        </div>

        <!-- Bottom Pure Abstract Mondrian Composition (Zero Information Below Apps) -->
        <div class="pm-row pm-bottom-art" aria-hidden="true">
          <div class="pm-red" style="flex:1.15;"></div>
          <div class="pm-col" style="flex:1.15;">
            <div class="pm-white" style="flex:1.2;"></div>
            <div class="pm-yellow" style="flex:1;"></div>
          </div>
          <div class="pm-col" style="flex:0.75;">
            <div class="pm-black" style="flex:1.2;"></div>
            <div class="pm-grey" style="flex:1;"></div>
          </div>
          <div class="pm-col" style="flex:1.35;">
            <div class="pm-blue" style="flex:2;"></div>
            <div class="pm-white" style="flex:1;"></div>
          </div>
        </div>
      </div>
    `;

    screen.querySelectorAll<HTMLButtonElement>("[data-os-app]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.osApp!;
        if (id === "camera") {
          this.closeImmediate();
          this.opts.onOpenCamera();
          return;
        }
        if (id === "map") {
          this.closeImmediate();
          this.opts.onOpenMap();
          return;
        }
        this.switchApp(id as PhoneAppId);
      };
    });
  }

  /** Realistic minimal smartphone Gallery App (3-column square grid, zero verbose prose) */
  private async renderAlbum(screen: HTMLElement): Promise<void> {
    screen.innerHTML = `<div class="gallery-empty">...</div>`;
    const photos = await listAlbumPhotos();

    if (photos.length === 0) {
      screen.innerHTML = `
        <div class="gallery-empty">
          <div style="opacity:0.45; margin-bottom:14px;">暂无照片</div>
          <button id="album-go-cam" class="btn btn-primary btn-sm" style="width:auto;">相机</button>
        </div>
      `;
      document.getElementById("album-go-cam")!.onclick = () => {
        this.closeImmediate();
        this.opts.onOpenCamera();
      };
      return;
    }

    screen.innerHTML = `<div class="gallery-grid" id="album-grid"></div>`;
    const grid = document.getElementById("album-grid")!;
    for (const photo of photos) {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "gallery-cell";
      tile.innerHTML = `<img src="${photo.thumbUrl}" alt="" />`;
      tile.onclick = () => this.openAlbumDetail(screen, photo);
      grid.appendChild(tile);
    }
  }

  private openAlbumDetail(screen: HTMLElement, photo: LocalPhoto): void {
    const dt = getJstTimeParts(new Date(photo.createdAt)).hudText;
    screen.innerHTML = `
      <div class="gallery-viewer">
        <div class="gallery-viewer-top">
          <button id="gv-back" class="phone-nav-back" type="button">◂</button>
          <span class="gallery-viewer-date">${dt}</span>
          <span style="width:28px;"></span>
        </div>
        <div class="gallery-viewer-stage">
          <img src="${photo.dataUrl}" alt="" />
        </div>
        <div class="gallery-viewer-bar">
          <button id="gv-share" class="gv-icon-btn" type="button" title="发帖到 BBS">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>
          </button>
          <button id="gv-save" class="gv-icon-btn" type="button" title="保存本地">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          </button>
          <button id="gv-del" class="gv-icon-btn danger" type="button" title="删除">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
          </button>
        </div>
      </div>
    `;

    document.getElementById("gv-back")!.onclick = () => this.renderAlbum(screen);
    document.getElementById("gv-save")!.onclick = () => {
      downloadLocalPhoto(photo);
      this.opts.onToast("已保存");
    };
    document.getElementById("gv-del")!.onclick = async () => {
      await deleteAlbumPhoto(photo.id);
      await this.renderAlbum(screen);
    };
    document.getElementById("gv-share")!.onclick = async () => {
      const btn = document.getElementById("gv-share") as HTMLButtonElement;
      btn.disabled = true;
      try {
        const up = await uploadImageToHost(photo.dataUrl);
        this.activeApp = "bbs";
        this.render(false);
        this.bbsView?.openComposeWithImages([up.url], "photo");
      } catch (err: any) {
        this.opts.onToast(err.message || "上传失败");
        btn.disabled = false;
      }
    };
  }

  /** Clean Settings App: Keybindings Reference + Custom Instrument Keybinds + Theme Switch */
  private renderSettings(screen: HTMLElement, resetInstScroll = false): void {
    const prevScreenScroll = screen.scrollTop;
    const prevSettingsScroll = screen.querySelector<HTMLElement>(".phone-settings")?.scrollTop ?? 0;
    const prevInstScroll = resetInstScroll
      ? 0
      : (screen.querySelector<HTMLElement>(".ps-inst-key-list")?.scrollTop ?? 0);

    const isDark = document.documentElement.classList.contains("dark");
    const perf = this.opts.getPerfDiagnostics?.() ?? null;
    const curQuality: GraphicsQuality = perf?.quality ?? "balanced";
    const curFps: TargetFps = perf?.targetFps ?? 60;
    const curFov: number = perf?.baseFov ?? 64;
    const curHeadBob: boolean = perf?.headBobEnabled ?? true;
    const curSfxOn: boolean = !(perf?.sfxMuted ?? false);
    const curSfxVolPct: number = Math.round((perf?.sfxVolume ?? 0.8) * 100);
    const qualityOptions: Array<{ id: GraphicsQuality; label: string }> = [
      { id: "low", label: "流畅" },
      { id: "balanced", label: "均衡" },
      { id: "high", label: "高画质" },
    ];
    const fpsOptions: Array<{ val: TargetFps; label: string }> = [
      { val: 30, label: "30" },
      { val: 60, label: "60" },
      { val: 120, label: "120" },
      { val: 0, label: "不限" },
    ];
    const fovOptions: Array<{ val: number; label: string }> = [
      { val: 55, label: "55°" },
      { val: 64, label: "64°" },
      { val: 75, label: "75°" },
    ];
    const shortGpu = perf
      ? perf.gpuRenderer
          .replace(/^ANGLE\s*\(([^,]+),\s*/i, "")
          .replace(/\s*\(0x[0-9a-f]+\).*$/i, "")
          .replace(/Direct3D11.*$/i, "")
          .trim() || perf.gpuRenderer
      : "";
    const instTabs: Array<{ id: InstrumentKind; label: string }> = [
      { id: "piano", label: `${instrumentFlatIcon("piano", 15)}<span>钢琴</span>` },
      { id: "guitar", label: `${instrumentFlatIcon("guitar", 15)}<span>吉他</span>` },
      { id: "drum", label: `${instrumentFlatIcon("drum", 15)}<span>鼓组</span>` },
    ];
    const items = getInstrumentKeybindItems(this.settingsInstTab);

    screen.innerHTML = `
      <div class="phone-settings">
        <div class="ps-section-title">外观</div>
        <div class="ps-key-list">
          <div class="ps-key-row">
            <span class="ps-key-desc">深色模式</span>
            <button id="ps-theme-toggle" class="ps-switch ${isDark ? "on" : ""}" type="button"></button>
          </div>
        </div>

        ${
          perf
            ? `
        <div class="ps-section-title" style="margin-top:16px;">画质与帧率</div>
        <div class="ps-inst-tabs" style="margin-bottom:8px;">
          ${qualityOptions
            .map(
              (q) =>
                `<button class="ps-inst-tab ${curQuality === q.id ? "active" : ""}" data-gfx-quality="${q.id}" type="button">${q.label}</button>`,
            )
            .join("")}
        </div>
        <div class="ps-key-list" style="margin-bottom:8px;">
          <div class="ps-key-row" style="flex-direction:column;align-items:stretch;gap:6px;">
            <span class="ps-key-desc">默认帧率上限 (FPS)</span>
            <div class="ps-inst-tabs" style="margin:0;">
              ${fpsOptions
                .map(
                  (f) =>
                    `<button class="ps-inst-tab ${curFps === f.val ? "active" : ""}" data-target-fps="${f.val}" type="button">${f.label}</button>`,
                )
                .join("")}
            </div>
          </div>
          <div class="ps-key-row" style="flex-direction:column;align-items:stretch;gap:6px;">
            <span class="ps-key-desc">第一人称视场角 (FOV)</span>
            <div class="ps-inst-tabs" style="margin:0;">
              ${fovOptions
                .map(
                  (v) =>
                    `<button class="ps-inst-tab ${curFov === v.val ? "active" : ""}" data-base-fov="${v.val}" type="button">${v.label}</button>`,
                )
                .join("")}
            </div>
          </div>
          <div class="ps-key-row">
            <span class="ps-key-desc">步行视角起伏</span>
            <button id="ps-headbob-toggle" class="ps-switch ${curHeadBob ? "on" : ""}" type="button"></button>
          </div>
          <div class="ps-key-row">
            <span class="ps-key-desc">环境与脚步音效</span>
            <button id="ps-sfx-toggle" class="ps-switch ${curSfxOn ? "on" : ""}" type="button"></button>
          </div>
          <div class="ps-key-row" style="gap:10px;">
            <span class="ps-key-desc">音效音量 (<span id="ps-sfx-vol-label">${curSfxVolPct}%</span>)</span>
            <input id="ps-sfx-vol" type="range" min="0" max="100" value="${curSfxVolPct}" style="width:115px; accent-color:var(--primary);" />
          </div>
        </div>
        <div class="ps-key-list">
          <div class="ps-key-row">
            <span class="ps-key-desc">渲染显卡</span>
            <span class="ps-key-cap" style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${perf.gpuRenderer.replace(/"/g, "&quot;")}">${shortGpu}</span>
          </div>
          <div class="ps-key-row">
            <span class="ps-key-desc">帧率 / 耗时 / 调用</span>
            <kbd class="ps-key-cap">${perf.fps} FPS · ${perf.frameTimeMs}ms · ${perf.drawCalls}DC</kbd>
          </div>
          ${
            perf.isIntegratedGpu
              ? `<div class="ps-key-row" style="font-size:11px;line-height:1.45;opacity:0.82;">当前为核显渲染；若用浏览器运行，请在 Windows「设置 → 系统 → 屏幕 → 显示卡」中将浏览器设为高性能独显。</div>`
              : ""
          }
        </div>
        `
            : ""
        }

        <div class="ps-section-head" style="margin-top:16px;">
          <div class="ps-section-title" style="margin:0;">乐器键位</div>
          <button id="ps-inst-reset" class="ps-mini-link" type="button">重置</button>
        </div>
        <div class="ps-inst-tabs">
          ${instTabs
            .map(
              (t) =>
                `<button class="ps-inst-tab ${this.settingsInstTab === t.id ? "active" : ""}" data-inst-tab="${t.id}" type="button">${t.label}</button>`,
            )
            .join("")}
        </div>
        ${
          this.rebindTarget
            ? `<div class="ps-inst-tip">按下新按键绑定「${this.rebindTarget.label}」（ESC 取消）</div>`
            : ""
        }
        <div class="ps-key-list ps-inst-key-list">
          ${items
            .map((it) => {
              const listening =
                this.rebindTarget?.instrument === this.settingsInstTab &&
                this.rebindTarget?.actionId === it.id;
              const capText = listening
                ? "请按键..."
                : getInstrumentBindingLabel(this.settingsInstTab, it.id);
              return `
                <div class="ps-key-row">
                  <span class="ps-key-desc">${it.label}</span>
                  <button class="ps-key-cap-btn ${listening ? "listening" : ""}" data-rebind-id="${it.id}" data-rebind-label="${it.label}" type="button">${capText}</button>
                </div>
              `;
            })
            .join("")}
        </div>

        <div class="ps-section-title" style="margin-top:16px;">常规操作键位</div>
        <div class="ps-key-list">
          ${KEYBIND_LIST.map(
            ([k, desc]) => `
            <div class="ps-key-row">
              <span class="ps-key-desc">${desc}</span>
              <kbd class="ps-key-cap">${k}</kbd>
            </div>
          `,
          ).join("")}
        </div>
      </div>
    `;

    // Restore scroll offsets so clicking/rebinding lower rows never jumps back to top
    screen.scrollTop = prevScreenScroll;
    const settingsEl = screen.querySelector<HTMLElement>(".phone-settings");
    if (settingsEl) settingsEl.scrollTop = prevSettingsScroll;
    const instListEl = screen.querySelector<HTMLElement>(".ps-inst-key-list");
    if (instListEl) instListEl.scrollTop = prevInstScroll;

    const sw = document.getElementById("ps-theme-toggle")!;
    sw.onclick = () => {
      const dark = document.documentElement.classList.toggle("dark");
      localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
      sw.classList.toggle("on", dark);
    };

    screen.querySelectorAll<HTMLButtonElement>("[data-gfx-quality]").forEach((btn) => {
      btn.onclick = () => {
        const q = btn.dataset.gfxQuality as GraphicsQuality;
        if (!q || !this.opts.onChangeQuality) return;
        this.opts.onChangeQuality(q);
        const label = q === "low" ? "流畅" : q === "high" ? "高画质" : "均衡";
        this.opts.onToast(`画质已切换为「${label}」`);
        this.renderSettings(screen);
      };
    });

    screen.querySelectorAll<HTMLButtonElement>("[data-target-fps]").forEach((btn) => {
      btn.onclick = () => {
        const val = Number(btn.dataset.targetFps) as TargetFps;
        if (!this.opts.onChangeTargetFps) return;
        this.opts.onChangeTargetFps(val);
        this.opts.onToast(val === 0 ? "帧率上限已设为不限制" : `默认帧率上限已设为 ${val} FPS`);
        this.renderSettings(screen);
      };
    });

    screen.querySelectorAll<HTMLButtonElement>("[data-base-fov]").forEach((btn) => {
      btn.onclick = () => {
        const val = Number(btn.dataset.baseFov);
        if (!val || !this.opts.onChangeFov) return;
        this.opts.onChangeFov(val);
        this.opts.onToast(`视场角已设为 ${val}°`);
        this.renderSettings(screen);
      };
    });

    const hbSw = document.getElementById("ps-headbob-toggle");
    if (hbSw) {
      hbSw.onclick = () => {
        const next = !hbSw.classList.contains("on");
        hbSw.classList.toggle("on", next);
        this.opts.onChangeHeadBob?.(next);
        this.opts.onToast(next ? "已开启步行视角起伏" : "已关闭步行视角起伏");
      };
    }

    const sfxSw = document.getElementById("ps-sfx-toggle");
    if (sfxSw) {
      sfxSw.onclick = () => {
        const nextOn = !sfxSw.classList.contains("on");
        sfxSw.classList.toggle("on", nextOn);
        this.opts.onChangeSfxMuted?.(!nextOn);
        this.opts.onToast(nextOn ? "已开启环境与交互音效" : "已静音环境与交互音效");
      };
    }

    const sfxVolEl = document.getElementById("ps-sfx-vol") as HTMLInputElement | null;
    if (sfxVolEl) {
      sfxVolEl.oninput = () => {
        const pct = Number(sfxVolEl.value);
        const lbl = document.getElementById("ps-sfx-vol-label");
        if (lbl) lbl.textContent = `${pct}%`;
        this.opts.onChangeSfxVolume?.(pct / 100);
      };
    }

    screen.querySelectorAll<HTMLButtonElement>("[data-inst-tab]").forEach((btn) => {
      btn.onclick = () => {
        this.stopRebindCapture();
        this.settingsInstTab = (btn.dataset.instTab as InstrumentKind) || "piano";
        this.renderSettings(screen, true);
      };
    });

    document.getElementById("ps-inst-reset")!.onclick = () => {
      this.stopRebindCapture();
      resetInstrumentBindings(this.settingsInstTab);
      this.opts.onToast("已恢复当前乐器默认键位");
      this.renderSettings(screen);
    };

    screen.querySelectorAll<HTMLButtonElement>("[data-rebind-id]").forEach((btn) => {
      btn.onclick = () => {
        const actionId = btn.dataset.rebindId!;
        const label = btn.dataset.rebindLabel || actionId;
        this.stopRebindCapture();
        this.rebindTarget = { instrument: this.settingsInstTab, actionId, label };
        this.renderSettings(screen);

        this.rebindKeyHandler = (e: KeyboardEvent) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape") {
            this.stopRebindCapture();
            this.renderSettings(screen);
            return;
          }
          // Ignore lone modifier presses like Control/Alt/Meta
          if (["ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight", "Tab"].includes(e.code)) {
            this.opts.onToast("该系统按键不可作为乐器演奏键");
            return;
          }
          setInstrumentBinding(this.settingsInstTab, actionId, e.code);
          this.stopRebindCapture();
          this.opts.onToast(`「${label}」已绑定为 ${formatKeyCodeLabel(e.code)}`);
          this.renderSettings(screen);
        };
        window.addEventListener("keydown", this.rebindKeyHandler, true);
      };
    });
  }
}
