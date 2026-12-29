import {
  deleteBandChart,
  fetchBandCharts,
  uploadBandChart,
} from "../api";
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
  renderInstrumentKeybindBoardHtml,
  resetInstrumentBindings,
  setInstrumentBinding,
} from "../campus/instrumentModal";
import { parseMidiArrayBuffer, remapChartTrackInstrument } from "../campus/midiChart";
import { getCachedOnagawaWeather } from "../campus/skyAndLighting";
import type { GraphicsQuality, PerfDiagnostics, TargetFps } from "../campus/world";
import { ContactsView } from "../portal/contactsView";
import type {
  BandChartSummary,
  BandChartTrack,
  BandLobbyState,
  DirectMessage,
  InstrumentKind,
  UserProfile,
} from "../types";
import { instrumentFlatIcon, weatherFlatIcon } from "../ui/flatIcons";
import { getJstTimeParts } from "../ui/jstClock";
import {
  getUiTheme,
  getUiThemePreset,
  isDarkMode,
  isMotionReduced,
  isSystemMotionReduced,
  setDarkMode,
  setMotionReduced,
  setUiTheme,
  UI_THEME_EVENT,
  UI_THEME_PRESETS,
  type UiThemeId,
} from "../ui/themeManager";

export type PhoneAppId = "home" | "album" | "bbs" | "contacts" | "settings" | "band";
type SettingsSubPage = "menu" | "system" | "instrument" | "controls" | "personalize";

export interface PhoneOverlayOptions {
  rootEl: HTMLElement;
  user: UserProfile;
  getHudTelemetry?: () => { floor: number; onlineCount: number };
  getPerfDiagnostics?: () => PerfDiagnostics | null;
  getCurrentRoom?: () => { roomKey: string; roomName: string } | null;
  getBandLobby?: () => BandLobbyState | null;
  onBandAction?: (payload: Record<string, unknown>) => void;
  onChangeQuality?: (quality: GraphicsQuality) => void;
  onChangeTargetFps?: (fps: TargetFps) => void;
  onChangeFov?: (fov: number) => void;
  onChangeHeadBob?: (enabled: boolean) => void;
  onChangeSfxMuted?: (muted: boolean) => void;
  onChangeSfxVolume?: (vol: number) => void;
  getRadioAudioState?: () => { volume: number; muted: boolean };
  onChangeRadioMuted?: (muted: boolean) => void;
  onChangeRadioVolume?: (vol: number) => void;
  onOpenCamera: () => void;
  onOpenMap: () => void;
  onVisibilityChange: (open: boolean) => void;
  onToast: (msg: string) => void;
  onBbsUnreadChange?: (count: number) => void;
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
  ["1 – 7", "手机应用快捷"],
  ["M", "校园地图"],
  ["Esc", "返回 / 退出"],
];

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
  private settingsSubPage: SettingsSubPage = "menu";
  private editingInstrument: InstrumentKind | null = null;
  private rebindTarget: { instrument: InstrumentKind; actionId: string; label: string } | null = null;
  private rebindKeyHandler: ((e: KeyboardEvent) => void) | null = null;
  private bandTab: "lobby" | "library" = "lobby";
  private bandCharts: BandChartSummary[] = [];
  private bandChartsLoaded = false;
  private bandDraftMidi: {
    title: string;
    bpm: number;
    durationMs: number;
    tracks: BandChartTrack[];
  } | null = null;
  private bandUploading = false;
  private bandLastJoinedRoom = "";
  private bbsUnreadCount = 0;
  private readonly onExternalThemeChange = (): void => {
    if (!this.isOpen || this.isClosing) return;
    if (this.activeApp === "home") {
      this.render(false);
    } else if (this.activeApp === "settings") {
      const screen = document.getElementById("phone-screen");
      if (screen) this.renderSettings(screen);
    }
  };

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
    window.addEventListener(UI_THEME_EVENT, this.onExternalThemeChange);
    this.opts.onVisibilityChange(true);
    this.render(!wasOpen);
    this.startClock();
  }

  close(): void {
    if (!this.isOpen || this.isClosing) return;
    this.isClosing = true;
    window.removeEventListener(UI_THEME_EVENT, this.onExternalThemeChange);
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
      this.renderVisualInstrumentEditor();
      return;
    }
    if (this.activeApp === "settings" && this.editingInstrument) {
      this.editingInstrument = null;
      this.removeVisualInstrumentEditor();
      return;
    }
    if (this.activeApp === "settings" && this.settingsSubPage !== "menu") {
      this.settingsSubPage = "menu";
      this.render(false);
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
    if (num === 7) {
      this.switchApp("band");
      return true;
    }
    return false;
  }

  notifyIncomingDm(msg: DirectMessage): void {
    this.contactsView?.notifyIncomingDm(msg);
  }

  notifyBandState(_lobby: BandLobbyState | null): void {
    if (!this.isOpen || this.isClosing || this.activeApp !== "band") return;
    const screen = document.getElementById("phone-screen");
    if (screen) this.renderBandApp(screen);
  }

  setBbsUnreadCount(count: number): void {
    this.bbsUnreadCount = Math.max(0, count);
    if (!this.isOpen || this.isClosing) return;
    if (this.activeApp === "home") {
      const dot = this.opts.rootEl.querySelector<HTMLElement>("#phone-bbs-home-dot");
      if (dot) dot.hidden = this.bbsUnreadCount <= 0;
    } else if (this.activeApp === "bbs") {
      void this.bbsView?.refreshNotifications();
    }
  }

  private closeImmediate(): void {
    window.removeEventListener(UI_THEME_EVENT, this.onExternalThemeChange);
    this.stopClock();
    this.disposeSubViews();
    this.isOpen = false;
    this.isClosing = false;
    this.opts.rootEl.innerHTML = "";
    this.opts.onVisibilityChange(false);
  }

  private disposeSubViews(): void {
    this.stopRebindCapture();
    this.editingInstrument = null;
    this.removeVisualInstrumentEditor();
    this.bandLastJoinedRoom = "";
    this.bbsView = null;
    this.contactsView?.dispose();
    this.contactsView = null;
  }

  private removeVisualInstrumentEditor(): void {
    this.opts.rootEl.querySelector("#phone-inst-rebind-layer")?.remove();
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
    if (app === "settings") {
      this.settingsSubPage = "menu";
    }
    this.render(false);
  }

  private getAppNavTitle(): string {
    if (this.activeApp === "settings") {
      const subTitles: Record<SettingsSubPage, string> = {
        menu: "设置",
        system: "系统",
        instrument: "演奏",
        controls: "键位",
        personalize: "个性化",
      };
      return subTitles[this.settingsSubPage];
    }
    const appTitles: Record<PhoneAppId, string> = {
      home: "",
      album: "相册",
      bbs: "BBS",
      contacts: "通讯录",
      settings: "设置",
      band: "组乐队吧！",
    };
    return appTitles[this.activeApp];
  }

  private render(animateIn: boolean): void {
    this.disposeSubViews();
    const jst = getJstTimeParts();
    const isHome = this.activeApp === "home";
    const navTitle = this.getAppNavTitle();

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
              <span class="phone-nav-title">${navTitle}</span>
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
      if (this.activeApp === "settings" && this.settingsSubPage !== "menu") {
        this.settingsSubPage = "menu";
        this.render(false);
        return;
      }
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
        onUnreadCountChange: (cnt) => {
          this.bbsUnreadCount = cnt;
          this.opts.onBbsUnreadChange?.(cnt);
        },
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
    } else if (this.activeApp === "band") {
      this.renderBandApp(screen);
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
        skSvg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3.2"/></svg>`,
      },
      {
        key: "2",
        id: "album",
        name: "相册",
        bg: "#FACC15",
        light: true,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="16"/><circle cx="8.5" cy="9" r="1.5" fill="currentColor" stroke="none"/><polyline points="3,17 9,11 14,15 17,12 21,17"/></svg>`,
        skSvg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>`,
      },
      {
        key: "3",
        id: "map",
        name: "地图",
        bg: "#1D4ED8",
        light: false,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7z"/><circle cx="12" cy="9" r="2.6" fill="#FACC15" stroke="none"/></svg>`,
        skSvg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" x2="9" y1="3" y2="18"/><line x1="15" x2="15" y1="6" y2="21"/></svg>`,
      },
      {
        key: "4",
        id: "bbs",
        name: "BBS",
        bg: "#FFFFFF",
        light: true,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="13"/><polyline points="7,17 7,21 12,17"/><line x1="7" y1="8.5" x2="17" y2="8.5" stroke="#1D4ED8"/><line x1="7" y1="12.5" x2="14" y2="12.5"/></svg>`,
        skSvg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8"/><path d="M8 13h5"/></svg>`,
      },
      {
        key: "5",
        id: "contacts",
        name: "通讯录",
        bg: "#D93829",
        light: false,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>`,
        skSvg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
      },
      {
        key: "6",
        id: "settings",
        name: "设置",
        bg: "#3A3A3A",
        light: false,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="7.5" stroke-dasharray="3.5 3.5"/></svg>`,
        skSvg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>`,
      },
      {
        key: "7",
        id: "band",
        name: "组乐队吧！",
        bg: "#7C3AED",
        light: false,
        svg: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
        skSvg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
      },
    ];

    if (getUiTheme() === "sakura") {
      screen.innerHTML = `
        <div class="sk-phone-home">
          <div class="sk-phone-clock-block">
            <div class="sk-phone-clock-mark" aria-hidden="true">
              <span class="sk-sakura-mask"></span>
            </div>
            <div class="sk-phone-clock-top">
              <span>女川町 · ${condText} ${tempText}</span>
              <span>${telemetry.floor}F</span>
            </div>
            <div id="phone-home-time" class="sk-phone-clock-time">${jst.hhmm}</div>
            <div class="sk-phone-clock-date">
              <span id="phone-home-date">${jst.dateLabel}</span>
              <span>JST</span>
            </div>
            <div class="sk-phone-telemetry">
              <span class="sk-phone-telemetry-left">
                <i style="width:7px;height:7px;border-radius:50%;background:#8de0b0;display:inline-block;"></i>
                <span>${telemetry.onlineCount} 人在校</span>
              </span>
              <span>千岁樱终端</span>
            </div>
          </div>

          <div class="sk-phone-apps">
            ${apps
              .map(
                (a) => `
              <button type="button" class="sk-phone-app-btn" data-os-app="${a.id}">
                ${a.id === "bbs" ? `<span id="phone-bbs-home-dot" class="phone-app-red-dot" ${this.bbsUnreadCount > 0 ? "" : "hidden"}></span>` : ""}
                <span class="sk-phone-app-key">${a.key}</span>
                ${a.skSvg}
                <span>${a.name}</span>
              </button>
            `,
              )
              .join("")}
          </div>

          <div class="sk-phone-footer-card">
            <div class="sk-phone-footer-meta">
              <strong>学园随身终端</strong>
              <small>按数字键 1–7 快速打开应用</small>
            </div>
            <div class="sk-phone-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
          </div>
        </div>
      `;
    } else {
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
                      ${a.id === "bbs" ? `<span id="phone-bbs-home-dot" class="phone-app-red-dot" ${this.bbsUnreadCount > 0 ? "" : "hidden"}></span>` : ""}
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
    }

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

  /** Categorized Settings App: Menu -> 系统 / 演奏 / 键位 / 个性化 */
  private renderSettings(screen: HTMLElement): void {
    const prevScreenScroll = screen.scrollTop;
    const prevSettingsScroll = screen.querySelector<HTMLElement>(".phone-settings")?.scrollTop ?? 0;

    if (this.settingsSubPage === "menu") {
      const curThemePreset = getUiThemePreset(getUiTheme());
      const menuItems: Array<{ id: SettingsSubPage; title: string; sub: string; icon: string }> = [
        {
          id: "system",
          title: "系统",
          sub: "画质、帧率、视场角与音量",
          icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/></svg>`,
        },
        {
          id: "personalize",
          title: "个性化",
          sub: `${curThemePreset.name} · ${isDarkMode() ? "深色" : "浅色"}`,
          icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>`,
        },
        {
          id: "instrument",
          title: "演奏",
          sub: "乐器可视化键位",
          icon: instrumentFlatIcon("piano", 18),
        },
        {
          id: "controls",
          title: "键位",
          sub: "常规移动与校园交互键位",
          icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/></svg>`,
        },
      ];

      screen.innerHTML = `
        <div class="phone-settings">
          <div class="ps-menu-list">
            ${menuItems
              .map(
                (item) => `
              <button class="ps-menu-row" data-ps-sub="${item.id}" type="button">
                <span class="ps-menu-icon">${item.icon}</span>
                <span class="ps-menu-text">
                  <span class="ps-menu-title">${item.title}</span>
                  <span class="ps-menu-sub">${item.sub}</span>
                </span>
                <span class="ps-menu-arrow">▸</span>
              </button>
            `,
              )
              .join("")}
          </div>
        </div>
      `;

      screen.querySelectorAll<HTMLButtonElement>("[data-ps-sub]").forEach((btn) => {
        btn.onclick = () => {
          this.settingsSubPage = btn.dataset.psSub as SettingsSubPage;
          this.render(false);
        };
      });
      return;
    }

    if (this.settingsSubPage === "personalize") {
      const isDark = isDarkMode();
      const curUiTheme = getUiTheme();
      const motionOn = !isMotionReduced();
      const systemReduced = isSystemMotionReduced();

      screen.innerHTML = `
        <div class="phone-settings">
          <div class="ps-section-title">界面主题风格</div>
          <div class="ps-theme-cards">
            ${UI_THEME_PRESETS.map((t) => {
              const active = curUiTheme === t.id;
              const swatches = isDark ? t.darkSwatches : t.swatches;
              return `
                <button class="ps-theme-card ${active ? "active" : ""}" data-ui-theme="${t.id}" type="button">
                  <div class="ps-theme-card-top">
                    <span class="ps-theme-card-name">${t.name}</span>
                    ${active ? `<span class="ps-theme-card-badge">当前</span>` : ""}
                  </div>
                  <div class="ps-theme-card-swatches">
                    ${swatches.map((hex) => `<span style="background:${hex};"></span>`).join("")}
                  </div>
                </button>
              `;
            }).join("")}
          </div>

          <div class="ps-section-title" style="margin-top:16px;">外观模式</div>
          <div class="ps-key-list">
            <div class="ps-key-row">
              <span class="ps-key-desc">深色模式</span>
              <button id="ps-theme-toggle" class="ps-switch ${isDark ? "on" : ""}" type="button"></button>
            </div>
            ${
              curUiTheme === "sakura"
                ? `
            <div class="ps-key-row">
              <span class="ps-key-desc">界面动态效果${systemReduced ? "（系统已减弱）" : ""}</span>
              <button id="ps-motion-toggle" class="ps-switch ${motionOn ? "on" : ""}" type="button" ${systemReduced ? "disabled" : ""}></button>
            </div>
            `
                : ""
            }
          </div>
        </div>
      `;

      screen.querySelectorAll<HTMLButtonElement>("[data-ui-theme]").forEach((btn) => {
        btn.onclick = () => {
          const next = btn.dataset.uiTheme as UiThemeId;
          if (!next || next === getUiTheme()) return;
          setUiTheme(next);
          this.opts.onToast(`界面主题已切换为「${getUiThemePreset(next).name}」`);
        };
      });

      const sw = document.getElementById("ps-theme-toggle")!;
      sw.onclick = () => {
        const dark = setDarkMode(!isDarkMode());
        sw.classList.toggle("on", dark);
        this.renderSettings(screen);
      };

      const motionSw = document.getElementById("ps-motion-toggle") as HTMLButtonElement | null;
      if (motionSw && !systemReduced) {
        motionSw.onclick = () => {
          const nextOn = !motionSw.classList.contains("on");
          motionSw.classList.toggle("on", nextOn);
          setMotionReduced(!nextOn);
          this.opts.onToast(nextOn ? "已开启界面动态效果" : "已关闭界面动态效果");
        };
      }
      return;
    }

    if (this.settingsSubPage === "system") {
      const perf = this.opts.getPerfDiagnostics?.() ?? null;
      const curQuality: GraphicsQuality = perf?.quality ?? "balanced";
      const curFps: TargetFps = perf?.targetFps ?? 60;
      const curFov: number = perf?.baseFov ?? 64;
      const curHeadBob: boolean = perf?.headBobEnabled ?? true;
      const curSfxOn: boolean = !(perf?.sfxMuted ?? false);
      const curSfxVolPct: number = Math.round((perf?.sfxVolume ?? 0.8) * 100);
      const radioAudio = this.opts.getRadioAudioState?.() ?? { volume: 0.45, muted: false };
      const curRadioOn: boolean = !radioAudio.muted;
      const curRadioVolPct: number = Math.round(radioAudio.volume * 100);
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

      screen.innerHTML = `
        <div class="phone-settings">
          <div class="ps-section-title">画质与帧率</div>
          <div class="ps-inst-tabs" style="margin-bottom:8px;">
            ${qualityOptions
              .map(
                (q) =>
                  `<button class="ps-inst-tab ${curQuality === q.id ? "active" : ""}" data-gfx-quality="${q.id}" type="button">${q.label}</button>`,
              )
              .join("")}
          </div>
          <div class="ps-key-list" style="margin-bottom:14px;">
            <div class="ps-key-row" style="flex-direction:column;align-items:stretch;gap:6px;">
              <span class="ps-key-desc">默认帧率上限 (FPS)</span>
              <div class="ps-inst-tabs" style="margin:0;grid-template-columns:repeat(4,1fr);">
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
          </div>

          <div class="ps-section-title">音量与音效</div>
          <div class="ps-key-list" style="margin-bottom:14px;">
            <div class="ps-key-row">
              <span class="ps-key-desc">环境与脚步音效</span>
              <button id="ps-sfx-toggle" class="ps-switch ${curSfxOn ? "on" : ""}" type="button"></button>
            </div>
            <div class="ps-key-row" style="gap:10px;">
              <span class="ps-key-desc">音效音量 (<span id="ps-sfx-vol-label">${curSfxVolPct}%</span>)</span>
              <input id="ps-sfx-vol" type="range" min="0" max="100" value="${curSfxVolPct}" style="width:115px; accent-color:var(--primary);" />
            </div>
            <div class="ps-key-row">
              <span class="ps-key-desc">校园广播</span>
              <button id="ps-radio-toggle" class="ps-switch ${curRadioOn ? "on" : ""}" type="button"></button>
            </div>
            <div class="ps-key-row" style="gap:10px;">
              <span class="ps-key-desc">广播音量 (<span id="ps-radio-vol-label">${curRadioVolPct}%</span>)</span>
              <input id="ps-radio-vol" type="range" min="0" max="100" value="${curRadioVolPct}" style="width:115px; accent-color:var(--primary);" />
            </div>
          </div>

          ${
            perf
              ? `
          <div class="ps-section-title">性能信息</div>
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
        </div>
      `;

      screen.scrollTop = prevScreenScroll;
      const settingsEl = screen.querySelector<HTMLElement>(".phone-settings");
      if (settingsEl) settingsEl.scrollTop = prevSettingsScroll;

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

      const radioSw = document.getElementById("ps-radio-toggle");
      if (radioSw) {
        radioSw.onclick = () => {
          const nextOn = !radioSw.classList.contains("on");
          radioSw.classList.toggle("on", nextOn);
          this.opts.onChangeRadioMuted?.(!nextOn);
          this.opts.onToast(nextOn ? "已开启校园广播" : "已静音校园广播");
        };
      }

      const radioVolEl = document.getElementById("ps-radio-vol") as HTMLInputElement | null;
      if (radioVolEl) {
        radioVolEl.oninput = () => {
          const pct = Number(radioVolEl.value);
          const lbl = document.getElementById("ps-radio-vol-label");
          if (lbl) lbl.textContent = `${pct}%`;
          this.opts.onChangeRadioVolume?.(pct / 100);
        };
      }
      return;
    }

    if (this.settingsSubPage === "instrument") {
      const instruments: Array<{ id: InstrumentKind; name: string; desc: string }> = [
        { id: "piano", name: "立式钢琴", desc: "25 键双八度黑白琴键" },
        { id: "guitar", name: "木吉他", desc: "7 种常用和弦、扫弦与 15 单音" },
        { id: "drum", name: "架子鼓", desc: "9 键镲片、军鼓、通鼓与底鼓" },
        { id: "bass", name: "电贝斯", desc: "15 键低音单音与 4 弦拨奏" },
        { id: "trumpet", name: "小号", desc: "25 键双八度铜管旋律" },
        { id: "violin", name: "小提琴", desc: "25 键双八度揉弦弓音" },
      ];

      screen.innerHTML = `
        <div class="phone-settings">
          <div class="ps-section-title">选择要自定义键位的乐器</div>
          <div class="ps-menu-list">
            ${instruments
              .map(
                (inst) => `
              <button class="ps-menu-row" data-pick-inst="${inst.id}" type="button">
                <span class="ps-menu-icon">${instrumentFlatIcon(inst.id, 20)}</span>
                <span class="ps-menu-text">
                  <span class="ps-menu-title">${inst.name}</span>
                  <span class="ps-menu-sub">${inst.desc}</span>
                </span>
                <span class="ps-menu-arrow">▸</span>
              </button>
            `,
              )
              .join("")}
          </div>
          <div class="ps-inst-tip" style="margin-top:12px;">
            点选乐器后将打开可视化键位面板：点击任意按键再按键盘新键即可完成绑定，若与同乐器其他按键冲突会自动互换。
          </div>
        </div>
      `;

      screen.querySelectorAll<HTMLButtonElement>("[data-pick-inst]").forEach((btn) => {
        btn.onclick = () => {
          this.editingInstrument = (btn.dataset.pickInst as InstrumentKind) || "piano";
          this.stopRebindCapture();
          this.renderVisualInstrumentEditor();
        };
      });
      return;
    }

    // "controls" subpage: regular gameplay keybinds
    screen.innerHTML = `
      <div class="phone-settings">
        <div class="ps-section-title">常规操作键位</div>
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
  }

  /** Opens a full-width visual instrument keybind overlay identical to the performance console */
  private renderVisualInstrumentEditor(): void {
    this.removeVisualInstrumentEditor();
    if (!this.editingInstrument || !this.isOpen) return;

    const inst = this.editingInstrument;
    const titleNameMap: Record<InstrumentKind, string> = {
      piano: "立式钢琴",
      guitar: "木吉他",
      drum: "架子鼓",
      bass: "电贝斯",
      trumpet: "小号",
      violin: "小提琴",
    };
    const titleName = titleNameMap[inst];

    const layer = document.createElement("div");
    layer.id = "phone-inst-rebind-layer";
    layer.className = "inst-rebind-overlay";
    layer.innerHTML = `
      <div class="inst-console-card inst-rebind-card">
        <div class="inst-console-head">
          <div class="inst-head-left">
            <button id="inst-rebind-back" class="decor-btn" type="button">◂ 返回</button>
            <span class="inst-head-icon">${instrumentFlatIcon(inst, 20)}</span>
            <div>
              <div class="inst-head-title">${titleName} · 键位设置</div>
              <div class="inst-head-tip">${
                this.rebindTarget
                  ? `请按下新的键盘按键以绑定「${this.rebindTarget.label}」（ESC 取消）`
                  : "点击下方任意乐器按键，再按键盘新键即可重新绑定"
              }</div>
            </div>
          </div>
          <div class="inst-head-right">
            <button id="inst-rebind-reset" class="decor-btn" type="button">重置</button>
          </div>
        </div>
        ${renderInstrumentKeybindBoardHtml(inst, this.rebindTarget?.actionId ?? null)}
      </div>
    `;

    layer.onclick = (e) => {
      if (e.target === layer) {
        this.stopRebindCapture();
        this.editingInstrument = null;
        this.removeVisualInstrumentEditor();
      }
    };

    layer.querySelector("#inst-rebind-back")?.addEventListener("click", () => {
      this.stopRebindCapture();
      this.editingInstrument = null;
      this.removeVisualInstrumentEditor();
    });

    layer.querySelector("#inst-rebind-reset")?.addEventListener("click", () => {
      this.stopRebindCapture();
      resetInstrumentBindings(inst);
      this.opts.onToast(`已恢复${titleName}默认键位`);
      this.renderVisualInstrumentEditor();
    });

    layer.querySelectorAll<HTMLButtonElement>("[data-rebind-id]").forEach((btn) => {
      btn.onclick = () => {
        const actionId = btn.dataset.rebindId!;
        const label = btn.dataset.rebindLabel || actionId;
        this.stopRebindCapture();
        this.rebindTarget = { instrument: inst, actionId, label };
        this.renderVisualInstrumentEditor();

        this.rebindKeyHandler = (e: KeyboardEvent) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape") {
            this.stopRebindCapture();
            this.renderVisualInstrumentEditor();
            return;
          }
          if (
            ["ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight", "Tab"].includes(
              e.code,
            )
          ) {
            this.opts.onToast("该系统按键不可作为乐器演奏键");
            return;
          }
          setInstrumentBinding(inst, actionId, e.code);
          this.stopRebindCapture();
          this.opts.onToast(`「${label}」已绑定为 ${formatKeyCodeLabel(e.code)}`);
          this.renderVisualInstrumentEditor();
        };
        window.addEventListener("keydown", this.rebindKeyHandler, true);
      };
    });

    this.opts.rootEl.appendChild(layer);
  }

  /** App #7: 「组乐队吧！」— Room Band Ensemble Lobby & Shared MIDI Chart Library */
  private renderBandApp(screen: HTMLElement): void {
    const room = this.opts.getCurrentRoom?.() ?? null;
    const lobby = this.opts.getBandLobby?.() ?? null;
    const myQq = this.opts.user.qq;

    if (!this.bandChartsLoaded) {
      this.bandChartsLoaded = true;
      fetchBandCharts()
        .then((res) => {
          this.bandCharts = res.charts || [];
          if (this.isOpen && this.activeApp === "band") {
            const sc = document.getElementById("phone-screen");
            if (sc) this.renderBandApp(sc);
          }
        })
        .catch(() => {});
    }

    if (room && this.bandLastJoinedRoom !== room.roomKey) {
      this.bandLastJoinedRoom = room.roomKey;
      this.opts.onBandAction?.({
        action: "join",
        roomKey: room.roomKey,
        roomName: room.roomName,
      });
    }

    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const instZh: Record<InstrumentKind, string> = {
      piano: "钢琴",
      guitar: "吉他",
      drum: "架子鼓",
      bass: "贝斯",
      trumpet: "小号",
      violin: "小提琴",
    };

    const mySlot = lobby?.slots.find((s) => s.playerQq === myQq) || null;
    const claimedCount = lobby?.slots.filter((s) => s.playerQq).length ?? 0;

    screen.innerHTML = `
      <div class="band-app">
        <div class="band-tabs">
          <button type="button" class="band-tab-btn ${this.bandTab === "lobby" ? "active" : ""}" data-band-tab="lobby">组队演出</button>
          <button type="button" class="band-tab-btn ${this.bandTab === "library" ? "active" : ""}" data-band-tab="library">MIDI 曲谱库 (${this.bandCharts.length})</button>
        </div>

        ${
          this.bandTab === "lobby"
            ? !room
              ? `
                <div class="band-empty-box">
                  <div style="font-weight:700; font-size:14px; margin-bottom:6px;">请先走进教室或社团活动室</div>
                  <div style="font-size:12px; color:var(--muted-foreground); line-height:1.6;">
                    走入音乐教室、轻音部或任意可装修教室后，即可在这里与同房间同学认领声部并同步合奏！<br/>
                    你也可以先切换到「MIDI 曲谱库」上传自定义 .mid 乐谱。
                  </div>
                </div>
              `
              : `
                <div class="band-room-card">
                  <div class="band-room-head">
                    <div>
                      <div class="band-room-title">${esc(room.roomName)} · 乐队大厅</div>
                      <div class="band-room-sub">已认领 ${claimedCount} / ${lobby?.slots.length ?? 0} 席（最多 10 人）</div>
                    </div>
                    <button id="band-refresh-join" type="button" class="btn btn-ghost btn-sm" style="width:auto;">刷新</button>
                  </div>

                  <div class="band-field-row">
                    <label class="band-field-lbl">演出曲谱</label>
                    <select id="band-chart-select" class="band-select">
                      ${
                        this.bandCharts.length === 0
                          ? `<option value="${esc(lobby?.chartId || "")}">${esc(lobby?.chartTitle || "加载中...")}</option>`
                          : this.bandCharts
                              .map(
                                (c) =>
                                  `<option value="${esc(c.id)}" ${c.id === lobby?.chartId ? "selected" : ""}>${esc(c.title)} (${c.bpm} BPM)</option>`,
                              )
                              .join("")
                      }
                    </select>
                  </div>

                  <div class="band-options-row">
                    <label class="band-opt-item">
                      <span>速度</span>
                      <select id="band-speed-select" class="band-select-sm">
                        ${[0.5, 0.75, 1.0, 1.25]
                          .map(
                            (sp) =>
                              `<option value="${sp}" ${(lobby?.speed ?? 1) === sp ? "selected" : ""}>${sp}x</option>`,
                          )
                          .join("")}
                      </select>
                    </label>
                    <label class="band-opt-check">
                      <input id="band-backing-chk" type="checkbox" ${lobby?.backingAutoPlay !== false ? "checked" : ""} />
                      <span>空缺声部自动伴奏</span>
                    </label>
                  </div>
                </div>

                <div class="band-slots-list">
                  ${
                    !lobby || lobby.slots.length === 0
                      ? `<div class="band-empty-box">正在同步房间声部列表…</div>`
                      : lobby.slots
                          .map((slot) => {
                            const isMine = slot.playerQq === myQq;
                            const takenByOther = Boolean(slot.playerQq && !isMine);
                            const sameTrackCount = lobby.slots.filter((x) => x.trackIndex === slot.trackIndex).length;
                            const canRemoveExtra = !slot.playerQq && sameTrackCount > 1;
                            const canAddMore = lobby.slots.length < 10;
                            return `
                              <div class="band-slot-card ${isMine ? "mine" : ""}">
                                <div class="band-slot-info">
                                  <div class="band-slot-name">
                                    <span>${instrumentFlatIcon(slot.instrument, 16)}</span>
                                    <strong>${esc(slot.trackName)}</strong>
                                    <span class="band-inst-tag">${instZh[slot.instrument]}</span>
                                  </div>
                                  <div class="band-slot-player">
                                    ${
                                      slot.playerQq
                                        ? `${esc(slot.playerNickname)} ${slot.ready ? "· 已准备 ✓" : "· 待命"}`
                                        : "空缺（可认领，开演时可自动伴奏）"
                                    }
                                  </div>
                                </div>
                                <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
                                  ${
                                    canAddMore
                                      ? `<button type="button" class="btn btn-sm btn-ghost" data-add-slot="${slot.slotIndex}" title="增加一个同声部齐奏席位（最多10人）" style="width:auto; padding:4px 6px;">＋</button>`
                                      : ""
                                  }
                                  ${
                                    canRemoveExtra
                                      ? `<button type="button" class="btn btn-sm btn-ghost" data-rem-slot="${slot.slotIndex}" title="移除多余空席" style="width:auto; padding:4px 6px; color:var(--destructive);">✕</button>`
                                      : ""
                                  }
                                  <button
                                    type="button"
                                    class="btn btn-sm ${isMine ? "btn-ghost" : "btn-primary"}"
                                    data-claim-slot="${slot.slotIndex}"
                                    ${takenByOther ? "disabled" : ""}
                                    style="width:auto;"
                                  >
                                    ${isMine ? "退出" : takenByOther ? "已占" : "加入"}
                                  </button>
                                </div>
                              </div>
                            `;
                          })
                          .join("")
                  }
                </div>

                <div class="band-action-bar">
                  <button id="band-btn-ready" type="button" class="btn btn-sm ${mySlot?.ready ? "btn-primary" : "btn-ghost"}" ${!mySlot ? "disabled" : ""}>
                    ${mySlot?.ready ? "取消准备" : "准备就绪"}
                  </button>
                  <button id="band-btn-start" type="button" class="btn btn-sm btn-primary" ${claimedCount === 0 ? "disabled" : ""}>
                    开始合奏（3秒倒计时）
                  </button>
                </div>
              `
            : `
              <div class="band-upload-box">
                <label class="btn btn-primary btn-sm" style="cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:6px;">
                  <span>＋ 选择 MIDI 文件 (.mid)</span>
                  <input id="band-midi-file" type="file" accept=".mid,.midi,audio/midi,audio/x-midi" style="display:none;" />
                </label>
                <div style="font-size:11px; color:var(--muted-foreground); margin-top:4px;">
                  本地解析多轨 MIDI，可自由分配各声部乐器后上传至全校共享曲谱库
                </div>
              </div>

              ${
                this.bandDraftMidi
                  ? `
                    <div class="band-upload-preview">
                      <div style="font-size:12px; font-weight:700; margin-bottom:6px;">待上传曲谱预览（${this.bandDraftMidi.bpm} BPM）</div>
                      <input id="band-draft-title" class="input" type="text" maxlength="64" value="${esc(this.bandDraftMidi.title)}" placeholder="输入曲谱名称" style="margin-bottom:8px; padding:6px 8px; font-size:12.5px;" />
                      <div style="display:flex; flex-direction:column; gap:6px; margin-bottom:8px;">
                        ${this.bandDraftMidi.tracks
                          .map(
                            (tr, idx) => `
                          <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; font-size:12px;">
                            <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(tr.name)} (${tr.notes.length}音)</span>
                            <select class="band-select-sm" data-draft-inst="${idx}">
                              <option value="piano" ${tr.instrument === "piano" ? "selected" : ""}>钢琴</option>
                              <option value="guitar" ${tr.instrument === "guitar" ? "selected" : ""}>吉他</option>
                              <option value="drum" ${tr.instrument === "drum" ? "selected" : ""}>架子鼓</option>
                              <option value="bass" ${tr.instrument === "bass" ? "selected" : ""}>贝斯</option>
                              <option value="trumpet" ${tr.instrument === "trumpet" ? "selected" : ""}>小号</option>
                              <option value="violin" ${tr.instrument === "violin" ? "selected" : ""}>小提琴</option>
                            </select>
                          </div>
                        `,
                          )
                          .join("")}
                      </div>
                      <div style="display:flex; gap:6px;">
                        <button id="band-draft-upload" type="button" class="btn btn-primary btn-sm" ${this.bandUploading ? "disabled" : ""}>${this.bandUploading ? "上传中..." : "上传到共享曲库"}</button>
                        <button id="band-draft-cancel" type="button" class="btn btn-ghost btn-sm" style="width:auto;">取消</button>
                      </div>
                    </div>
                  `
                  : ""
              }

              <div class="band-charts-list">
                ${
                  this.bandCharts.length === 0
                    ? `<div class="band-empty-box">曲谱库暂无曲目，点击上方上传第一首 MIDI 吧！</div>`
                    : this.bandCharts
                        .map(
                          (c) => `
                        <div class="band-chart-card">
                          <div style="min-width:0; flex:1;">
                            <div style="font-weight:700; font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(c.title)}</div>
                            <div style="font-size:11px; color:var(--muted-foreground); margin-top:2px;">
                              ${c.bpm} BPM · ${c.trackSummary.map((t) => `${instZh[t.instrument]}(${t.noteCount})`).join(" / ")}
                            </div>
                            <div style="font-size:10.5px; opacity:0.68;">上传：${esc(c.uploaderNickname)}</div>
                          </div>
                          <div style="display:flex; flex-direction:column; gap:4px; flex-shrink:0;">
                            ${
                              room
                                ? `<button type="button" class="btn btn-primary btn-sm" data-use-chart="${esc(c.id)}" style="width:auto; padding:4px 8px; font-size:11px;">设为演出</button>`
                                : ""
                            }
                            ${
                              c.canDelete
                                ? `<button type="button" class="btn btn-ghost btn-sm" data-del-chart="${esc(c.id)}" style="width:auto; padding:3px 8px; font-size:11px; color:var(--destructive);">删除</button>`
                                : ""
                            }
                          </div>
                        </div>
                      `,
                        )
                        .join("")
                }
              </div>
            `
        }
      </div>
    `;

    screen.querySelectorAll<HTMLButtonElement>("[data-band-tab]").forEach((btn) => {
      btn.onclick = () => {
        this.bandTab = (btn.dataset.bandTab as "lobby" | "library") || "lobby";
        this.renderBandApp(screen);
      };
    });

    if (this.bandTab === "lobby" && room) {
      document.getElementById("band-refresh-join")?.addEventListener("click", () => {
        this.opts.onBandAction?.({ action: "join", roomKey: room.roomKey, roomName: room.roomName });
      });
      const chartSel = document.getElementById("band-chart-select") as HTMLSelectElement | null;
      if (chartSel) {
        chartSel.onchange = () => {
          this.opts.onBandAction?.({
            action: "select_chart",
            roomKey: room.roomKey,
            chartId: chartSel.value,
          });
        };
      }
      const speedSel = document.getElementById("band-speed-select") as HTMLSelectElement | null;
      const backChk = document.getElementById("band-backing-chk") as HTMLInputElement | null;
      const pushOpts = () => {
        this.opts.onBandAction?.({
          action: "set_options",
          roomKey: room.roomKey,
          speed: Number(speedSel?.value || 1),
          backingAutoPlay: Boolean(backChk?.checked ?? true),
        });
      };
      if (speedSel) speedSel.onchange = pushOpts;
      if (backChk) backChk.onchange = pushOpts;

      screen.querySelectorAll<HTMLButtonElement>("[data-claim-slot]").forEach((btn) => {
        btn.onclick = () => {
          this.opts.onBandAction?.({
            action: "claim_slot",
            roomKey: room.roomKey,
            slotIndex: Number(btn.dataset.claimSlot),
          });
        };
      });
      screen.querySelectorAll<HTMLButtonElement>("[data-add-slot]").forEach((btn) => {
        btn.onclick = () => {
          this.opts.onBandAction?.({
            action: "add_slot",
            roomKey: room.roomKey,
            slotIndex: Number(btn.dataset.addSlot),
          });
        };
      });
      screen.querySelectorAll<HTMLButtonElement>("[data-rem-slot]").forEach((btn) => {
        btn.onclick = () => {
          this.opts.onBandAction?.({
            action: "remove_slot",
            roomKey: room.roomKey,
            slotIndex: Number(btn.dataset.remSlot),
          });
        };
      });
      document.getElementById("band-btn-ready")?.addEventListener("click", () => {
        this.opts.onBandAction?.({ action: "toggle_ready", roomKey: room.roomKey });
      });
      document.getElementById("band-btn-start")?.addEventListener("click", () => {
        this.opts.onBandAction?.({ action: "start", roomKey: room.roomKey });
      });
    } else if (this.bandTab === "library") {
      const fileInput = document.getElementById("band-midi-file") as HTMLInputElement | null;
      if (fileInput) {
        fileInput.onchange = async () => {
          const f = fileInput.files?.[0];
          if (!f) return;
          try {
            const buf = await f.arrayBuffer();
            const parsed = parseMidiArrayBuffer(buf, f.name.replace(/\.(mid|midi)$/i, ""));
            this.bandDraftMidi = parsed;
            this.renderBandApp(screen);
          } catch (err: any) {
            this.opts.onToast(err?.message || "解析 MIDI 文件失败");
          }
        };
      }
      const draftTitle = document.getElementById("band-draft-title") as HTMLInputElement | null;
      if (draftTitle && this.bandDraftMidi) {
        draftTitle.oninput = () => {
          if (this.bandDraftMidi) this.bandDraftMidi.title = draftTitle.value;
        };
      }
      screen.querySelectorAll<HTMLSelectElement>("[data-draft-inst]").forEach((sel) => {
        sel.onchange = () => {
          if (!this.bandDraftMidi) return;
          const idx = Number(sel.dataset.draftInst);
          const nextInst = sel.value as InstrumentKind;
          const prev = this.bandDraftMidi.tracks[idx];
          if (prev) {
            this.bandDraftMidi.tracks[idx] = remapChartTrackInstrument(prev, nextInst);
          }
        };
      });
      document.getElementById("band-draft-cancel")?.addEventListener("click", () => {
        this.bandDraftMidi = null;
        this.renderBandApp(screen);
      });
      document.getElementById("band-draft-upload")?.addEventListener("click", async () => {
        if (!this.bandDraftMidi || this.bandUploading) return;
        const title = this.bandDraftMidi.title.trim() || "未命名 MIDI 曲谱";
        this.bandUploading = true;
        this.renderBandApp(screen);
        try {
          await uploadBandChart({
            title,
            bpm: this.bandDraftMidi.bpm,
            durationMs: this.bandDraftMidi.durationMs,
            tracks: this.bandDraftMidi.tracks,
          });
          this.bandDraftMidi = null;
          const refreshed = await fetchBandCharts();
          this.bandCharts = refreshed.charts || [];
          this.opts.onToast(`曲谱「${title}」已上传至全校共享曲库！`);
        } catch (err: any) {
          this.opts.onToast(err?.message || "上传曲谱失败");
        } finally {
          this.bandUploading = false;
          if (this.isOpen && this.activeApp === "band") {
            const sc = document.getElementById("phone-screen");
            if (sc) this.renderBandApp(sc);
          }
        }
      });
      screen.querySelectorAll<HTMLButtonElement>("[data-use-chart]").forEach((btn) => {
        btn.onclick = () => {
          if (!room) return;
          this.opts.onBandAction?.({
            action: "select_chart",
            roomKey: room.roomKey,
            chartId: btn.dataset.useChart!,
          });
          this.bandTab = "lobby";
          this.renderBandApp(screen);
        };
      });
      screen.querySelectorAll<HTMLButtonElement>("[data-del-chart]").forEach((btn) => {
        btn.onclick = async () => {
          const cid = btn.dataset.delChart!;
          if (!window.confirm("确定从共享曲库删除这首曲谱吗？")) return;
          try {
            await deleteBandChart(cid);
            this.bandCharts = this.bandCharts.filter((c) => c.id !== cid);
            this.opts.onToast("曲谱已删除");
            this.renderBandApp(screen);
          } catch (err: any) {
            this.opts.onToast(err?.message || "删除失败");
          }
        };
      });
    }
  }
}
