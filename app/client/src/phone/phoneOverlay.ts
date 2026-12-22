import {
  deleteAlbumPhoto,
  deleteAlbumPhotos,
  downloadLocalPhoto,
  listAlbumPhotos,
  toggleAlbumPhotoFavorite,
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
import {
  IOS_SETTINGS_ICONS,
  IOS_STATUS_BATTERY_SVG,
  IOS_STATUS_SIGNAL_SVG,
  IOS_STATUS_WIFI_SVG,
  IOS_UI_ICONS,
  renderIosAppIcon,
  type IosIconAppId,
} from "./iosIcons";
import {
  WALLPAPER_PRESETS,
  getWallpaperPreset,
  loadPhoneSettings,
  resetPhoneSettings,
  savePhoneSettings,
  type GraphicsQuality,
  type PhoneSettings,
  type PhoneWallpaper,
} from "./phoneSettingsStore";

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
  onApplyGameSettings?: (settings: PhoneSettings) => void;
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

interface HomeAppEntry {
  key: string;
  id: "camera" | "album" | "map" | "bbs" | "contacts" | "settings";
  icon: IosIconAppId;
  label: string;
}

const HOME_APP_ITEMS: readonly HomeAppEntry[] = [
  { key: "1", id: "camera", icon: "camera", label: "相机" },
  { key: "2", id: "album", icon: "photos", label: "相册" },
  { key: "3", id: "map", icon: "maps", label: "地图" },
  { key: "4", id: "bbs", icon: "bbs", label: "校园 BBS" },
  { key: "5", id: "contacts", icon: "contacts", label: "通讯录" },
  { key: "6", id: "settings", icon: "settings", label: "设置" },
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getInitialChar(name: string): string {
  const trimmed = (name || "").trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : "桜";
}

function formatClockParts(now: Date = new Date()): {
  hh: string;
  mm: string;
  hhmm: string;
  dateLabel: string;
  hudText: string;
} {
  const jst = getJstTimeParts(now);
  const [hh = "00", mm = "00"] = jst.hhmm.split(":");
  const dateLabel = jst.dateLabel.replace(/\s+/, " · ");
  return { hh, mm, hhmm: jst.hhmm, dateLabel, hudText: jst.hudText };
}

/**
 * Authentic iOS Smartphone Terminal Overlay (TAB):
 * - Smooth 3D pull-out perspective open/close animation
 * - Adaptive 44px Status Bar + morphing Dynamic Island toast
 * - Solid-color wallpaper Home Screen with live JST clock & 6 iconic iOS SVG icons
 * - Full iOS Photos App backed by IndexedDB (multi-select, favorites, albums, EXIF, filmstrip, Share to BBS)
 * - Full iOS Grouped Settings App (Profile card, Keybindings drill-down, Audio, Graphics, Wallpapers, Dark Mode)
 * - Embedded real CampusBbsView & ContactsView with live unread DM badges
 */
export class CharacterPhoneOverlay {
  private readonly opts: PhoneOverlayOptions;
  private _isOpen = false;
  private isClosing = false;
  private activeApp: PhoneAppId = "home";
  private bbsView: CampusBbsView | null = null;
  private contactsView: ContactsView | null = null;
  private clockTimer: number | null = null;
  private settingsInstTab: InstrumentKind = "piano";
  private rebindTarget: { instrument: InstrumentKind; actionId: string; label: string } | null = null;
  private rebindKeyHandler: ((e: KeyboardEvent) => void) | null = null;

  private settings: PhoneSettings;
  private unreadDmCount = 0;
  private islandToast: string | null = null;
  private islandTimer: number | null = null;

  // iOS Photos App state
  private photos: LocalPhoto[] = [];
  private photosTab: "library" | "favorites" | "albums" = "library";
  private photosAlbumFilter: string | null = null;
  private photosViewerId: string | null = null;
  private photosShowInfo = false;
  private photosSelecting = false;
  private photosSelectedIds = new Set<string>();

  // iOS Settings App state
  private settingsSubView: "root" | "keybindings" = "root";

  constructor(opts: PhoneOverlayOptions) {
    this.opts = opts;
    this.settings = loadPhoneSettings();
    this.opts.onApplyGameSettings?.(this.settings);
  }

  get opened(): boolean {
    return this._isOpen;
  }

  isOpen(): boolean {
    return this._isOpen;
  }

  getSettings(): PhoneSettings {
    return this.settings;
  }

  toggle(): void {
    if (this._isOpen) this.close();
    else this.open("home");
  }

  open(app: PhoneAppId = "home"): void {
    this.isClosing = false;
    const wasOpen = this._isOpen;
    this._isOpen = true;
    this.activeApp = app;
    // Sync darkMode in case changed outside the phone before opening
    this.settings = loadPhoneSettings();
    if (app === "contacts") {
      this.unreadDmCount = 0;
    }
    if (app === "album") {
      this.photosSelecting = false;
      this.photosSelectedIds.clear();
    }
    if (app === "settings") {
      this.settingsSubView = "root";
    }
    this.opts.onVisibilityChange(true);
    this.render(!wasOpen);
    this.startClock();
  }

  close(): void {
    if (!this._isOpen || this.isClosing) return;
    this.isClosing = true;
    this.stopClock();
    this.clearIslandTimer();
    this.disposeSubViews();

    const backdrop = this.opts.rootEl.querySelector(".phone-backdrop");
    if (backdrop) {
      backdrop.classList.remove("shown");
      backdrop.classList.add("closing");
      window.setTimeout(() => {
        if (!this.isClosing) return;
        this._isOpen = false;
        this.isClosing = false;
        this.opts.rootEl.innerHTML = "";
        this.opts.onVisibilityChange(false);
      }, 240);
    } else {
      this._isOpen = false;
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
    if (!this._isOpen || this.activeApp !== "home") return false;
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
    if (msg.fromQq !== this.opts.user.qq) {
      const viewingContacts = this._isOpen && this.activeApp === "contacts";
      if (!viewingContacts) {
        this.unreadDmCount += 1;
        this.refreshContactsBadgeOnHome();
        if (this._isOpen) {
          const sender = msg.fromNickname || "好友";
          const snippet = msg.content.length > 10 ? `${msg.content.slice(0, 10)}…` : msg.content;
          this.showDynamicToast(`${sender}：${snippet}`);
        }
      }
    }
  }

  showDynamicToast(msg: string): void {
    this.islandToast = msg;
    this.clearIslandTimer();
    this.updateDynamicIslandDom();
    this.islandTimer = window.setTimeout(() => {
      if (this.islandToast === msg) {
        this.islandToast = null;
        this.updateDynamicIslandDom();
      }
    }, 2100);
  }

  private clearIslandTimer(): void {
    if (this.islandTimer !== null) {
      clearTimeout(this.islandTimer);
      this.islandTimer = null;
    }
  }

  private updateDynamicIslandDom(): void {
    const island = this.opts.rootEl.querySelector<HTMLElement>("#phone-dynamic-island");
    if (!island) return;
    if (this.islandToast) {
      island.classList.add("is-toast");
      island.innerHTML = `<span class="phone-island-text">${escapeHtml(this.islandToast)}</span>`;
    } else {
      island.classList.remove("is-toast");
      island.innerHTML = `<span class="phone-island-lens" aria-hidden="true"></span>`;
    }
  }

  private refreshContactsBadgeOnHome(): void {
    if (!this._isOpen || this.activeApp !== "home") return;
    const btn = this.opts.rootEl.querySelector<HTMLElement>('[data-os-app="contacts"]');
    if (!btn) return;
    const shell = btn.querySelector<HTMLElement>(".ios-app-icon-shell");
    if (!shell) return;
    let badge = shell.querySelector<HTMLElement>(".ios-app-badge");
    if (this.unreadDmCount > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "ios-app-badge";
        shell.appendChild(badge);
      }
      badge.textContent = this.unreadDmCount > 99 ? "99+" : String(this.unreadDmCount);
    } else if (badge) {
      badge.remove();
    }
  }

  private getScreenEl(): HTMLElement | null {
    return this.opts.rootEl.querySelector<HTMLElement>("#phone-screen");
  }

  private closeImmediate(): void {
    this.stopClock();
    this.clearIslandTimer();
    this.disposeSubViews();
    this._isOpen = false;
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
      const t = formatClockParts();
      const sb = this.opts.rootEl.querySelector<HTMLElement>("#phone-sb-time");
      if (sb) sb.textContent = t.hhmm;
      const hc = this.opts.rootEl.querySelector<HTMLElement>("#phone-home-time");
      if (hc) {
        hc.innerHTML = `${t.hh}<span class="phone-clock-colon">:</span>${t.mm}`;
      }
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
    if (app === "contacts") {
      this.unreadDmCount = 0;
    }
    if (app === "album") {
      this.photosViewerId = null;
      this.photosShowInfo = false;
      this.photosSelecting = false;
      this.photosSelectedIds.clear();
    }
    if (app === "settings") {
      this.settingsSubView = "root";
    }
    this.render(false);
  }

  private updateSettings(next: PhoneSettings): void {
    this.settings = savePhoneSettings(next);
    this.opts.onApplyGameSettings?.(this.settings);
  }

  private isDarkSurfaceForCurrentApp(): boolean {
    if (this.activeApp === "home") {
      return !getWallpaperPreset(this.settings.wallpaper).darkInk;
    }
    return this.settings.darkMode || document.documentElement.classList.contains("dark");
  }

  private render(animateIn: boolean): void {
    this.disposeSubViews();
    const clock = formatClockParts();
    const isHome = this.activeApp === "home";
    const wp = getWallpaperPreset(this.settings.wallpaper);
    const darkStatus = this.isDarkSurfaceForCurrentApp();
    const needsEmbeddedNav = this.activeApp === "bbs" || this.activeApp === "contacts";

    const homeBgStyle = isHome ? `style="background-color:${wp.hex};"` : "";
    const embeddedTitle =
      this.activeApp === "bbs" ? "千歳桜 · 校内 BBS" : "千歳桜 · 通讯录";

    this.opts.rootEl.innerHTML = `
      <div class="phone-backdrop ${animateIn ? "" : "shown"}" id="phone-backdrop" role="dialog" aria-modal="true" aria-label="千歳桜学園手机终端">
        <div class="phone-device app-${this.activeApp} ${darkStatus ? "surface-dark" : "surface-light"}" ${homeBgStyle}>
          <!-- Adaptive 44px iOS Status Bar + Morphing Dynamic Island -->
          <header class="phone-status-bar ${darkStatus ? "ink-light" : "ink-dark"}" ${homeBgStyle}>
            <span id="phone-sb-time" class="phone-sb-time">${clock.hhmm}</span>

            <div id="phone-dynamic-island" class="phone-dynamic-island ${this.islandToast ? "is-toast" : ""}" aria-live="polite">
              ${
                this.islandToast
                  ? `<span class="phone-island-text">${escapeHtml(this.islandToast)}</span>`
                  : `<span class="phone-island-lens" aria-hidden="true"></span>`
              }
            </div>

            <div class="phone-sb-icons">
              ${IOS_STATUS_SIGNAL_SVG}
              ${IOS_STATUS_WIFI_SVG}
              ${IOS_STATUS_BATTERY_SVG}
            </div>
          </header>

          ${
            needsEmbeddedNav
              ? `
            <div class="ios-sub-nav">
              <button id="phone-back-home" class="ios-nav-back-btn" type="button">
                ${IOS_UI_ICONS.caretLeft}
                <span>桌面</span>
              </button>
              <span class="ios-nav-title">${embeddedTitle}</span>
              <span class="ios-nav-spacer" aria-hidden="true"></span>
            </div>
          `
              : ""
          }

          <main class="phone-screen" id="phone-screen" ${homeBgStyle}></main>

          <footer class="phone-bottom-bar ${darkStatus ? "ink-light" : "ink-dark"}" ${homeBgStyle}>
            <button id="phone-home-pill" class="phone-home-pill-hit" type="button" aria-label="返回桌面" title="${isHome ? "点击收起手机 (Esc)" : "点击返回桌面 (Esc)"}">
              <span class="phone-home-pill"></span>
            </button>
          </footer>
        </div>
      </div>
    `;

    if (animateIn) {
      requestAnimationFrame(() => {
        this.opts.rootEl.querySelector(".phone-backdrop")?.classList.add("shown");
      });
    }

    const backdrop = this.opts.rootEl.querySelector<HTMLElement>("#phone-backdrop");
    if (backdrop) {
      backdrop.onclick = (e) => {
        if ((e.target as HTMLElement).id === "phone-backdrop") this.close();
      };
    }

    this.opts.rootEl
      .querySelector<HTMLButtonElement>("#phone-back-home")
      ?.addEventListener("click", () => this.switchApp("home"));

    const homePill = this.opts.rootEl.querySelector<HTMLButtonElement>("#phone-home-pill");
    if (homePill) {
      homePill.onclick = () => {
        if (this.activeApp === "home") this.close();
        else this.switchApp("home");
      };
    }

    const screen = this.getScreenEl();
    if (!screen) return;

    if (this.activeApp === "home") {
      this.renderHome(screen);
    } else if (this.activeApp === "album") {
      void this.loadAndRenderAlbum(screen);
    } else if (this.activeApp === "bbs") {
      screen.classList.add("phone-screen-embed");
      this.bbsView = new CampusBbsView({
        container: screen,
        compact: true,
        hideHeaderBrand: true,
        onToast: (msg) => {
          this.showDynamicToast(msg);
          this.opts.onToast(msg);
        },
      });
    } else if (this.activeApp === "contacts") {
      screen.classList.add("phone-screen-embed");
      this.contactsView = new ContactsView({
        container: screen,
        myQq: this.opts.user.qq,
        compact: true,
        onToast: (msg) => {
          this.showDynamicToast(msg);
          this.opts.onToast(msg);
        },
      });
    } else if (this.activeApp === "settings") {
      this.renderSettings(screen);
    }
  }

  /* ==========================================================================
   * 1. iOS HOME SCREEN (Solid Wallpaper, Clock, 3x2 Iconic SVG Grid, No Dock)
   * ========================================================================== */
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

  /* ==========================================================================
   * 2. iOS PHOTOS APP (IndexedDB, Multi-Select, Favorites, Albums, EXIF, BBS)
   * ========================================================================== */
  private async loadAndRenderAlbum(screen: HTMLElement): Promise<void> {
    screen.innerHTML = `<div class="ios-photos-loading">正在读取相册…</div>`;
    try {
      this.photos = await listAlbumPhotos();
    } catch {
      this.photos = [];
    }
    if (!this._isOpen || this.activeApp !== "album") return;
    this.renderAlbumView(screen);
  }

  private getVisiblePhotos(): LocalPhoto[] {
    if (this.photosTab === "favorites") {
      return this.photos.filter((p) => Boolean(p.favorite));
    }
    if (this.photosAlbumFilter === "__favorites__") {
      return this.photos.filter((p) => Boolean(p.favorite));
    }
    if (this.photosAlbumFilter) {
      return this.photos.filter(
        (p) => (p.filterName || "原图") === this.photosAlbumFilter,
      );
    }
    return this.photos;
  }

  private renderAlbumView(screen: HTMLElement): void {
    const visible = this.getVisiblePhotos();
    if (this.photosViewerId) {
      const idx = visible.findIndex((p) => p.id === this.photosViewerId);
      if (idx >= 0) {
        this.renderPhotoViewer(screen, visible, idx);
        return;
      }
      this.photosViewerId = null;
      this.photosShowInfo = false;
    }

    const titleText =
      this.photosTab === "favorites"
        ? "个人收藏"
        : this.photosTab === "albums"
          ? "相簿"
          : this.photosAlbumFilter
            ? this.photosAlbumFilter
            : "相册";

    // Build dynamic albums (All, Favorites, + grouped by filterName)
    const filterGroups = new Map<string, LocalPhoto[]>();
    for (const p of this.photos) {
      const fname = p.filterName || "原图";
      const arr = filterGroups.get(fname) || [];
      arr.push(p);
      filterGroups.set(fname, arr);
    }
    const albumCards: Array<{ key: string | null; name: string; list: LocalPhoto[] }> = [
      { key: null, name: "全部照片", list: this.photos },
      {
        key: "__favorites__",
        name: "我的收藏",
        list: this.photos.filter((p) => Boolean(p.favorite)),
      },
      ...Array.from(filterGroups.entries()).map(([fname, list]) => ({
        key: fname,
        name: `滤镜 · ${fname}`,
        list,
      })),
    ];

    screen.innerHTML = `
      <div class="ios-photos-root anim-page">
        <div class="ios-photos-header">
          <div class="ios-photos-header-top">
            <button type="button" id="ph-back-home" class="ios-nav-back-btn">
              ${IOS_UI_ICONS.caretLeft}
              <span>${this.photosAlbumFilter && this.photosTab === "library" ? "相簿" : "桌面"}</span>
            </button>

            ${
              this.photosTab !== "albums" && visible.length > 0
                ? `
              <button type="button" id="ph-select-toggle" class="ios-photos-select-btn">
                ${this.photosSelecting ? "取消" : "选择"}
              </button>
            `
                : `<span class="ios-photos-subbrand">千歳桜学園相册</span>`
            }
          </div>

          <div class="ios-photos-title-row">
            <h1 class="ios-photos-title">${escapeHtml(titleText)}</h1>
            <span class="ios-photos-count">${visible.length} 张照片</span>
          </div>
        </div>

        <div class="ios-photos-body" id="ph-scroll-body">
          ${
            this.photosTab === "albums"
              ? `
            <div class="ios-albums-grid">
              ${albumCards
                .map(
                  (alb) => `
                <button type="button" class="ios-album-card" data-album-key="${alb.key === null ? "__all__" : escapeHtml(alb.key)}">
                  <div class="ios-album-cover">
                    ${
                      alb.list[0]
                        ? `<img src="${alb.list[0].thumbUrl || alb.list[0].dataUrl}" alt="${escapeHtml(alb.name)}" loading="lazy"/>`
                        : `<div class="ios-album-empty-ico">${IOS_UI_ICONS.images}</div>`
                    }
                  </div>
                  <div class="ios-album-name">${escapeHtml(alb.name)}</div>
                  <div class="ios-album-meta">${alb.list.length}</div>
                </button>
              `,
                )
                .join("")}
            </div>
          `
              : visible.length === 0
                ? `
            <div class="ios-photos-empty">
              <div class="ios-photos-empty-ico">${IOS_UI_ICONS.images}</div>
              <p class="ios-photos-empty-title">${this.photosTab === "favorites" ? "暂无收藏照片" : "暂无照片"}</p>
              <p class="ios-photos-empty-sub">打开相机拍摄千歳桜学園的瞬间</p>
              <button type="button" id="ph-open-camera" class="ios-photos-cta">打开相机</button>
            </div>
          `
                : `
            <div class="ios-photos-grid">
              ${visible
                .map((p) => {
                  const selected = this.photosSelectedIds.has(p.id);
                  return `
                  <button type="button" class="ios-photo-tile ${selected ? "is-selected" : ""}" data-photo-id="${escapeHtml(p.id)}" aria-label="查看照片">
                    <img src="${p.thumbUrl || p.dataUrl}" alt="${escapeHtml(p.locationLabel || p.filterName || "校园照片")}" loading="lazy"/>
                    ${
                      p.favorite && !this.photosSelecting
                        ? `<span class="ios-tile-fav" aria-hidden="true">${IOS_UI_ICONS.heartMini}</span>`
                        : ""
                    }
                    ${
                      this.photosSelecting
                        ? `
                      <span class="ios-tile-check" aria-hidden="true">
                        ${selected ? IOS_UI_ICONS.checkCircle : `<span class="ios-tile-uncheck"></span>`}
                      </span>
                    `
                        : ""
                    }
                  </button>
                `;
                })
                .join("")}
            </div>
          `
          }
        </div>

        ${
          this.photosSelecting
            ? `
          <div class="ios-photos-select-bar">
            <span class="ios-select-count">已选择 ${this.photosSelectedIds.size} 项</span>
            <button type="button" id="ph-bulk-delete" class="ios-select-del-btn" ${this.photosSelectedIds.size === 0 ? "disabled" : ""}>
              ${IOS_UI_ICONS.trash}
              <span>删除所选</span>
            </button>
          </div>
        `
            : `
          <nav class="ios-photos-tabbar" aria-label="相册视图切换">
            <button type="button" class="ios-photos-tab ${this.photosTab === "library" ? "active" : ""}" data-ph-tab="library">
              ${IOS_UI_ICONS.images}
              <span>图库</span>
            </button>
            <button type="button" class="ios-photos-tab ${this.photosTab === "favorites" ? "active" : ""}" data-ph-tab="favorites">
              ${this.photosTab === "favorites" ? IOS_UI_ICONS.heartFill : IOS_UI_ICONS.heartOutline}
              <span>收藏</span>
            </button>
            <button type="button" class="ios-photos-tab ${this.photosTab === "albums" ? "active" : ""}" data-ph-tab="albums">
              ${IOS_UI_ICONS.albums}
              <span>相簿</span>
            </button>
          </nav>
        `
        }
      </div>
    `;

    screen.querySelector<HTMLButtonElement>("#ph-back-home")?.addEventListener("click", () => {
      if (this.photosAlbumFilter && this.photosTab === "library") {
        this.photosAlbumFilter = null;
        this.photosTab = "albums";
        this.renderAlbumView(screen);
      } else {
        this.switchApp("home");
      }
    });

    screen
      .querySelector<HTMLButtonElement>("#ph-select-toggle")
      ?.addEventListener("click", () => {
        this.photosSelecting = !this.photosSelecting;
        this.photosSelectedIds.clear();
        this.renderAlbumView(screen);
      });

    screen
      .querySelector<HTMLButtonElement>("#ph-open-camera")
      ?.addEventListener("click", () => {
        this.closeImmediate();
        this.opts.onOpenCamera();
      });

    screen
      .querySelector<HTMLButtonElement>("#ph-bulk-delete")
      ?.addEventListener("click", async () => {
        const ids = Array.from(this.photosSelectedIds);
        if (ids.length === 0) return;
        await deleteAlbumPhotos(ids);
        this.photos = this.photos.filter((p) => !this.photosSelectedIds.has(p.id));
        this.photosSelectedIds.clear();
        this.photosSelecting = false;
        this.showDynamicToast(`已删除 ${ids.length} 张照片`);
        this.renderAlbumView(screen);
      });

    screen.querySelectorAll<HTMLButtonElement>("[data-ph-tab]").forEach((btn) => {
      btn.onclick = () => {
        const nextTab = btn.dataset.phTab as "library" | "favorites" | "albums";
        this.photosTab = nextTab;
        this.photosAlbumFilter = null;
        this.photosSelecting = false;
        this.photosSelectedIds.clear();
        this.renderAlbumView(screen);
      };
    });

    screen.querySelectorAll<HTMLButtonElement>("[data-album-key]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.albumKey!;
        if (key === "__favorites__") {
          this.photosTab = "favorites";
          this.photosAlbumFilter = null;
        } else if (key === "__all__") {
          this.photosTab = "library";
          this.photosAlbumFilter = null;
        } else {
          this.photosTab = "library";
          this.photosAlbumFilter = key;
        }
        this.renderAlbumView(screen);
      };
    });

    screen.querySelectorAll<HTMLButtonElement>("[data-photo-id]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.photoId!;
        if (this.photosSelecting) {
          if (this.photosSelectedIds.has(id)) this.photosSelectedIds.delete(id);
          else this.photosSelectedIds.add(id);
          this.renderAlbumView(screen);
        } else {
          this.photosViewerId = id;
          this.photosShowInfo = false;
          this.renderAlbumView(screen);
        }
      };
    });
  }

  private renderPhotoViewer(
    screen: HTMLElement,
    list: LocalPhoto[],
    idx: number,
  ): void {
    const photo = list[idx];
    const hasPrev = idx > 0;
    const hasNext = idx < list.length - 1;
    const jst = formatClockParts(new Date(photo.createdAt));
    const locLabel = photo.locationLabel || "千歳桜学園";

    screen.innerHTML = `
      <div class="ios-viewer-root">
        <div class="ios-viewer-top">
          <button type="button" id="pv-back" class="ios-nav-back-btn">
            ${IOS_UI_ICONS.caretLeft}
            <span>返回</span>
          </button>

          <div class="ios-viewer-meta">
            <div class="ios-viewer-ts">${jst.hudText}</div>
            <div class="ios-viewer-idx">${idx + 1} / ${list.length}</div>
          </div>

          <button type="button" id="pv-info-toggle" class="ios-viewer-info-btn ${this.photosShowInfo ? "active" : ""}" aria-label="照片信息" title="拍摄信息 (EXIF)">
            ${IOS_UI_ICONS.info}
          </button>
        </div>

        <div class="ios-viewer-stage" id="pv-stage">
          <img src="${photo.dataUrl}" alt="${escapeHtml(locLabel)}" draggable="false"/>

          ${
            hasPrev
              ? `<button type="button" id="pv-prev" class="ios-viewer-arrow prev" aria-label="上一张">${IOS_UI_ICONS.caretLeft}</button>`
              : ""
          }
          ${
            hasNext
              ? `<button type="button" id="pv-next" class="ios-viewer-arrow next" aria-label="下一张">${IOS_UI_ICONS.caretRight}</button>`
              : ""
          }
        </div>

        ${
          this.photosShowInfo
            ? `
          <div class="ios-viewer-exif">
            <div class="ios-exif-row">
              <span>拍摄时间</span>
              <strong class="mono">${jst.dateLabel} · ${jst.hhmm} (JST)</strong>
            </div>
            <div class="ios-exif-row">
              <span>分辨率</span>
              <strong class="mono">${photo.width} × ${photo.height}</strong>
            </div>
            <div class="ios-exif-row">
              <span>摄影滤镜</span>
              <strong>${escapeHtml(photo.filterName || "原图")}</strong>
            </div>
            <div class="ios-exif-row">
              <span>地点记录</span>
              <strong>${escapeHtml(locLabel)}</strong>
            </div>
          </div>
        `
            : ""
        }

        <div class="ios-viewer-filmstrip" id="pv-filmstrip">
          ${list
            .map(
              (item) => `
            <button type="button" class="ios-film-item ${item.id === photo.id ? "active" : ""}" data-film-id="${escapeHtml(item.id)}" aria-label="切换照片">
              <img src="${item.thumbUrl || item.dataUrl}" alt="" loading="lazy"/>
            </button>
          `,
            )
            .join("")}
        </div>

        <div class="ios-viewer-bar">
          <button type="button" id="pv-download" class="ios-viewer-act" aria-label="保存本地" title="导出至本地">
            ${IOS_UI_ICONS.download}
            <span>导出</span>
          </button>

          <button type="button" id="pv-fav" class="ios-viewer-act ${photo.favorite ? "is-fav" : ""}" aria-label="${photo.favorite ? "取消收藏" : "收藏"}" title="${photo.favorite ? "取消收藏" : "收藏"}">
            ${photo.favorite ? IOS_UI_ICONS.heartFill : IOS_UI_ICONS.heartOutline}
            <span>${photo.favorite ? "已收藏" : "收藏"}</span>
          </button>

          <button type="button" id="pv-share-bbs" class="ios-viewer-act is-primary" aria-label="发帖到 BBS" title="发帖到校园 BBS">
            ${IOS_UI_ICONS.share}
            <span>发帖到 BBS</span>
          </button>

          <button type="button" id="pv-delete" class="ios-viewer-act is-danger" aria-label="删除照片" title="删除">
            ${IOS_UI_ICONS.trash}
            <span>删除</span>
          </button>
        </div>
      </div>
    `;

    // Scroll active filmstrip thumbnail cleanly into center
    const activeThumb = screen.querySelector<HTMLElement>(".ios-film-item.active");
    activeThumb?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });

    screen.querySelector<HTMLButtonElement>("#pv-back")?.addEventListener("click", () => {
      this.photosViewerId = null;
      this.photosShowInfo = false;
      this.renderAlbumView(screen);
    });

    screen
      .querySelector<HTMLButtonElement>("#pv-info-toggle")
      ?.addEventListener("click", () => {
        this.photosShowInfo = !this.photosShowInfo;
        this.renderPhotoViewer(screen, list, idx);
      });

    screen.querySelector<HTMLButtonElement>("#pv-prev")?.addEventListener("click", () => {
      if (hasPrev) {
        this.photosViewerId = list[idx - 1].id;
        this.renderPhotoViewer(screen, list, idx - 1);
      }
    });

    screen.querySelector<HTMLButtonElement>("#pv-next")?.addEventListener("click", () => {
      if (hasNext) {
        this.photosViewerId = list[idx + 1].id;
        this.renderPhotoViewer(screen, list, idx + 1);
      }
    });

    // Horizontal swipe navigation on photo stage
    const stage = screen.querySelector<HTMLElement>("#pv-stage");
    if (stage) {
      let startX = 0;
      let swiping = false;
      stage.addEventListener("pointerdown", (e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        startX = e.clientX;
        swiping = true;
      });
      stage.addEventListener("pointerup", (e) => {
        if (!swiping) return;
        swiping = false;
        const dx = e.clientX - startX;
        if (dx > 44 && hasPrev) {
          this.photosViewerId = list[idx - 1].id;
          this.renderPhotoViewer(screen, list, idx - 1);
        } else if (dx < -44 && hasNext) {
          this.photosViewerId = list[idx + 1].id;
          this.renderPhotoViewer(screen, list, idx + 1);
        }
      });
      stage.addEventListener("pointercancel", () => {
        swiping = false;
      });
    }

    screen.querySelectorAll<HTMLButtonElement>("[data-film-id]").forEach((btn) => {
      btn.onclick = () => {
        const fid = btn.dataset.filmId!;
        const nextIdx = list.findIndex((x) => x.id === fid);
        if (nextIdx >= 0) {
          this.photosViewerId = fid;
          this.renderPhotoViewer(screen, list, nextIdx);
        }
      };
    });

    screen
      .querySelector<HTMLButtonElement>("#pv-download")
      ?.addEventListener("click", () => {
        downloadLocalPhoto(photo);
        this.showDynamicToast("已导出至本地");
        this.opts.onToast("已保存本地照片");
      });

    screen
      .querySelector<HTMLButtonElement>("#pv-fav")
      ?.addEventListener("click", async () => {
        const nextFav = await toggleAlbumPhotoFavorite(photo.id);
        photo.favorite = nextFav;
        const orig = this.photos.find((p) => p.id === photo.id);
        if (orig) orig.favorite = nextFav;
        this.showDynamicToast(nextFav ? "已加入收藏" : "已取消收藏");
        const nextVisible = this.getVisiblePhotos();
        const nextIdx = nextVisible.findIndex((p) => p.id === photo.id);
        if (nextIdx >= 0) {
          this.renderPhotoViewer(screen, nextVisible, nextIdx);
        } else {
          this.photosViewerId = nextVisible[0]?.id ?? null;
          this.renderAlbumView(screen);
        }
      });

    screen
      .querySelector<HTMLButtonElement>("#pv-share-bbs")
      ?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget as HTMLButtonElement;
        btn.disabled = true;
        this.showDynamicToast("正在上传照片…");
        try {
          const up = await uploadImageToHost(photo.dataUrl);
          this.activeApp = "bbs";
          this.render(false);
          this.bbsView?.openComposeWithImages([up.url], "photo");
          this.showDynamicToast("已载入 BBS 发帖");
        } catch (err: any) {
          const msg = err?.message || "上传失败";
          this.showDynamicToast(msg);
          this.opts.onToast(msg);
          btn.disabled = false;
        }
      });

    screen
      .querySelector<HTMLButtonElement>("#pv-delete")
      ?.addEventListener("click", async () => {
        await deleteAlbumPhoto(photo.id);
        this.photos = this.photos.filter((p) => p.id !== photo.id);
        const nextVisible = this.getVisiblePhotos();
        const fallback = nextVisible[idx] || nextVisible[idx - 1] || null;
        this.photosViewerId = fallback ? fallback.id : null;
        this.photosShowInfo = false;
        this.showDynamicToast("已删除照片");
        this.renderAlbumView(screen);
      });
  }

  /* ==========================================================================
   * 3. iOS GROUPED SETTINGS APP (Profile, Keybinds, Audio, Graphics, Theme)
   * ========================================================================== */
  private renderSettings(screen: HTMLElement): void {
    if (this.settingsSubView === "keybindings") {
      this.renderSettingsKeybindings(screen);
      return;
    }

    const s = this.settings;
    const roleLabel = this.opts.user.role === "admin" ? "风纪管理 · 管理员" : "千歳桜学園 · 学生";
    const qualities: ReadonlyArray<[GraphicsQuality, string]> = [
      ["low", "低"],
      ["medium", "中"],
      ["high", "高"],
      ["ultra", "极高"],
    ];

    const audioSliders: ReadonlyArray<
      [keyof Omit<PhoneSettings["audio"], "muted">, string]
    > = [
      ["master", "主音量"],
      ["bgm", "背景音乐 (BGM)"],
      ["sfx", "环境与音效 (SFX)"],
      ["voice", "语音音量"],
    ];

    screen.innerHTML = `
      <div class="ios-settings-root anim-page">
        <div class="ios-settings-header">
          <button type="button" id="set-back-home" class="ios-nav-back-btn">
            ${IOS_UI_ICONS.caretLeft}
            <span>桌面</span>
          </button>
          <h1 class="ios-settings-title">设置</h1>
        </div>

        <div class="ios-settings-scroll">
          <!-- Apple-ID Style Student Profile Card -->
          <div class="ios-set-card ios-profile-card">
            <span class="ios-profile-avatar">${escapeHtml(getInitialChar(this.opts.user.nickname))}</span>
            <div class="ios-profile-info">
              <div class="ios-profile-name">${escapeHtml(this.opts.user.nickname)}</div>
              <div class="ios-profile-sub">${roleLabel} · QQ ${escapeHtml(this.opts.user.qq)}</div>
            </div>
          </div>

          <!-- Group 1: Keybindings Drill-down -->
          <section class="ios-set-section">
            <div class="ios-set-card">
              <button type="button" id="set-open-keybinds" class="ios-set-row is-clickable">
                <div class="ios-set-row-left">
                  ${IOS_SETTINGS_ICONS.keyboard}
                  <span class="ios-set-label">键位对照表</span>
                </div>
                <div class="ios-set-row-right">
                  <span class="ios-set-hint">1–6 / Esc</span>
                  ${IOS_UI_ICONS.caretRight}
                </div>
              </button>
            </div>
          </section>

          <!-- Group 2: Game Audio -->
          <section class="ios-set-section">
            <h2 class="ios-set-heading">游戏音频</h2>
            <div class="ios-set-card">
              <div class="ios-set-row">
                <div class="ios-set-row-left">
                  ${s.audio.muted ? IOS_SETTINGS_ICONS.speakerOff : IOS_SETTINGS_ICONS.speakerOn}
                  <span class="ios-set-label">全部静音</span>
                </div>
                <button type="button" id="set-audio-mute" role="switch" aria-checked="${s.audio.muted}" aria-label="全部静音" class="ios-switch ${s.audio.muted ? "on" : ""}">
                  <span class="ios-switch-thumb"></span>
                </button>
              </div>

              ${audioSliders
                .map(
                  ([key, label]) => `
                <div class="ios-set-slider-row ${s.audio.muted ? "is-muted" : ""}">
                  <div class="ios-slider-head">
                    <span>${label}</span>
                    <span class="ios-slider-val" data-audio-val="${key}">${s.audio.muted ? "0%" : `${s.audio[key]}%`}</span>
                  </div>
                  <input type="range" class="ios-range" min="0" max="100" step="1" value="${s.audio[key]}" data-audio-slider="${key}" ${s.audio.muted ? "disabled" : ""}/>
                </div>
              `,
                )
                .join("")}
            </div>
          </section>

          <!-- Group 3: Graphics & Controls -->
          <section class="ios-set-section">
            <h2 class="ios-set-heading">画面与操控</h2>
            <div class="ios-set-card">
              <div class="ios-set-block">
                <div class="ios-set-row-left" style="margin-bottom:8px;">
                  ${IOS_SETTINGS_ICONS.graphics}
                  <span class="ios-set-label">渲染画质预设</span>
                </div>
                <div class="ios-seg-control" role="radiogroup" aria-label="渲染画质预设">
                  ${qualities
                    .map(
                      ([q, label]) => `
                    <button type="button" class="ios-seg-btn ${s.graphics.quality === q ? "active" : ""}" data-gfx-quality="${q}" role="radio" aria-checked="${s.graphics.quality === q}">
                      ${label}
                    </button>
                  `,
                    )
                    .join("")}
                </div>
              </div>

              <div class="ios-set-slider-row">
                <div class="ios-slider-head">
                  <span>视角灵敏度</span>
                  <span class="ios-slider-val" id="set-sens-val">${s.graphics.cameraSensitivity.toFixed(1)}×</span>
                </div>
                <input type="range" id="set-sens-range" class="ios-range" min="0.4" max="2.0" step="0.1" value="${s.graphics.cameraSensitivity.toFixed(1)}"/>
              </div>

              <div class="ios-set-row">
                <span class="ios-set-label">角色发丝与衣摆物理</span>
                <button type="button" id="set-cloth-toggle" role="switch" aria-checked="${s.graphics.clothPhysics}" aria-label="角色发丝与衣摆物理" class="ios-switch ${s.graphics.clothPhysics ? "on" : ""}">
                  <span class="ios-switch-thumb"></span>
                </button>
              </div>

              <div class="ios-set-row">
                <span class="ios-set-label">FPS 性能显示</span>
                <button type="button" id="set-fps-toggle" role="switch" aria-checked="${s.graphics.showFps}" aria-label="FPS 性能显示" class="ios-switch ${s.graphics.showFps ? "on" : ""}">
                  <span class="ios-switch-thumb"></span>
                </button>
              </div>
            </div>
          </section>

          <!-- Group 4: Appearance & Interaction -->
          <section class="ios-set-section">
            <h2 class="ios-set-heading">外观与交互</h2>
            <div class="ios-set-card">
              <div class="ios-set-block">
                <div class="ios-set-row-left" style="margin-bottom:10px;">
                  ${IOS_SETTINGS_ICONS.palette}
                  <span class="ios-set-label">桌面纯色壁纸</span>
                </div>
                <div class="ios-wp-grid">
                  ${WALLPAPER_PRESETS.map(
                    (wp) => `
                    <button type="button" class="ios-wp-swatch ${s.wallpaper === wp.id ? "active" : ""}" data-wp-id="${wp.id}">
                      <span class="ios-wp-dot" style="background-color:${wp.hex};"></span>
                      <span class="ios-wp-label">${wp.label}</span>
                    </button>
                  `,
                  ).join("")}
                </div>
              </div>

              <div class="ios-set-row">
                <div class="ios-set-row-left">
                  ${IOS_SETTINGS_ICONS.sliders}
                  <span class="ios-set-label">显示 1–6 快捷键角标</span>
                </div>
                <button type="button" id="set-keyhints-toggle" role="switch" aria-checked="${s.showKeyHints}" aria-label="显示 1-6 快捷键角标" class="ios-switch ${s.showKeyHints ? "on" : ""}">
                  <span class="ios-switch-thumb"></span>
                </button>
              </div>

              <div class="ios-set-row">
                <div class="ios-set-row-left">
                  ${IOS_SETTINGS_ICONS.moon}
                  <span class="ios-set-label">深色模式</span>
                </div>
                <button type="button" id="set-dark-toggle" role="switch" aria-checked="${s.darkMode}" aria-label="深色模式" class="ios-switch ${s.darkMode ? "on" : ""}">
                  <span class="ios-switch-thumb"></span>
                </button>
              </div>
            </div>
          </section>

          <!-- Reset Action -->
          <section class="ios-set-section ios-set-footer">
            <button type="button" id="set-reset-all" class="ios-set-reset-btn">
              ${IOS_UI_ICONS.reset}
              <span>恢复默认设置</span>
            </button>
            <p class="ios-set-footnote">ChitoseOS · 设置项实时保存并同步至校园终端</p>
          </section>
        </div>
      </div>
    `;

    // Navigation
    screen.querySelector<HTMLButtonElement>("#set-back-home")?.addEventListener("click", () => {
      this.switchApp("home");
    });

    screen
      .querySelector<HTMLButtonElement>("#set-open-keybinds")
      ?.addEventListener("click", () => {
        this.settingsSubView = "keybindings";
        this.renderSettings(screen);
      });

    // Audio Mute
    screen
      .querySelector<HTMLButtonElement>("#set-audio-mute")
      ?.addEventListener("click", () => {
        this.updateSettings({
          ...this.settings,
          audio: { ...this.settings.audio, muted: !this.settings.audio.muted },
        });
        this.renderSettings(screen);
      });

    // Audio Sliders (update live in-place so drag stays fluid!)
    screen
      .querySelectorAll<HTMLInputElement>("[data-audio-slider]")
      .forEach((input) => {
        const key = input.dataset.audioSlider as keyof Omit<
          PhoneSettings["audio"],
          "muted"
        >;
        input.oninput = () => {
          const val = Number(input.value);
          this.updateSettings({
            ...this.settings,
            audio: { ...this.settings.audio, [key]: val },
          });
          const readout = screen.querySelector<HTMLElement>(`[data-audio-val="${key}"]`);
          if (readout) readout.textContent = `${val}%`;
        };
      });

    // Graphics Quality Segmented Control
    screen
      .querySelectorAll<HTMLButtonElement>("[data-gfx-quality]")
      .forEach((btn) => {
        btn.onclick = () => {
          const quality = btn.dataset.gfxQuality as GraphicsQuality;
          this.updateSettings({
            ...this.settings,
            graphics: { ...this.settings.graphics, quality },
          });
          this.renderSettings(screen);
        };
      });

    // Camera Sensitivity Slider
    const sensRange = screen.querySelector<HTMLInputElement>("#set-sens-range");
    if (sensRange) {
      sensRange.oninput = () => {
        const val = Math.round(Number(sensRange.value) * 10) / 10;
        this.updateSettings({
          ...this.settings,
          graphics: { ...this.settings.graphics, cameraSensitivity: val },
        });
        const readout = screen.querySelector<HTMLElement>("#set-sens-val");
        if (readout) readout.textContent = `${val.toFixed(1)}×`;
      };
    }

    // Cloth Physics Switch
    screen
      .querySelector<HTMLButtonElement>("#set-cloth-toggle")
      ?.addEventListener("click", () => {
        this.updateSettings({
          ...this.settings,
          graphics: {
            ...this.settings.graphics,
            clothPhysics: !this.settings.graphics.clothPhysics,
          },
        });
        this.renderSettings(screen);
      });

    // FPS Switch
    screen
      .querySelector<HTMLButtonElement>("#set-fps-toggle")
      ?.addEventListener("click", () => {
        this.updateSettings({
          ...this.settings,
          graphics: {
            ...this.settings.graphics,
            showFps: !this.settings.graphics.showFps,
          },
        });
        this.renderSettings(screen);
      });

    // Wallpapers
    screen.querySelectorAll<HTMLButtonElement>("[data-wp-id]").forEach((btn) => {
      btn.onclick = () => {
        const wpId = btn.dataset.wpId as PhoneWallpaper;
        this.updateSettings({ ...this.settings, wallpaper: wpId });
        const preset = getWallpaperPreset(wpId);
        this.showDynamicToast(`壁纸：${preset.label}`);
        this.renderSettings(screen);
      };
    });

    // Key Hints Switch
    screen
      .querySelector<HTMLButtonElement>("#set-keyhints-toggle")
      ?.addEventListener("click", () => {
        this.updateSettings({
          ...this.settings,
          showKeyHints: !this.settings.showKeyHints,
        });
        this.renderSettings(screen);
      });

    // Dark Mode Switch
    screen
      .querySelector<HTMLButtonElement>("#set-dark-toggle")
      ?.addEventListener("click", () => {
        const nextDark = !this.settings.darkMode;
        this.updateSettings({ ...this.settings, darkMode: nextDark });
        this.render(false);
      });

    // Reset All
    screen
      .querySelector<HTMLButtonElement>("#set-reset-all")
      ?.addEventListener("click", () => {
        this.settings = resetPhoneSettings();
        this.opts.onApplyGameSettings?.(this.settings);
        this.render(false);
        this.showDynamicToast("已恢复默认设置");
      });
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
            )
            .join("")}
        </div>
      </section>
    `;

    screen.innerHTML = `
      <div class="ios-settings-root anim-page">
        <div class="ios-sub-nav ios-sub-nav-settings">
          <button type="button" id="kb-back-settings" class="ios-nav-back-btn">
            ${IOS_UI_ICONS.caretLeft}
            <span>设置</span>
          </button>
          <span class="ios-nav-title">键位对照表</span>
          <span class="ios-nav-spacer" aria-hidden="true"></span>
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
