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
import { ContactsView } from "../portal/contactsView";
import type { DirectMessage, InstrumentKind, UserProfile } from "../types";
import { getJstTimeParts } from "../ui/jstClock";

export type PhoneAppId = "home" | "album" | "bbs" | "contacts" | "settings";

export interface PhoneOverlayOptions {
  rootEl: HTMLElement;
  user: UserProfile;
  onOpenCamera: () => void;
  onOpenMap: () => void;
  onVisibilityChange: (open: boolean) => void;
  onToast: (msg: string) => void;
}

const KEYBIND_LIST: Array<[string, string]> = [
  ["W A S D / 方向键", "移动"],
  ["Shift", "奔跑 / 轮盘切换表情动作"],
  ["Space", "跳跃"],
  ["鼠标 / 滑屏", "转动视角"],
  ["E", "场景 / 物品交互（开关门 / 广播终端 / 黑板等）"],
  ["R", "座椅与床位交互（坐下 / 躺下 / 起身）"],
  ["F", "室内装修（开放装修房间内）"],
  ["G", "好友双人互动"],
  ["C", "表情 / 动作轮盘（滚轮+Enter / 1–5）"],
  ["T / Enter", "聊天输入"],
  ["Ctrl + T", "完整聊天频道"],
  ["Tab", "打开 / 收起手机"],
  ["1 – 6", "手机快捷进入应用"],
  ["M", "完整地图（平面 / 3D）"],
  ["Esc", "释放鼠标 / 返回 / 退出"],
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
    const apps = [
      {
        key: "1",
        id: "camera",
        name: "相机",
        bg: "#3b4c63",
        svg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`,
      },
      {
        key: "2",
        id: "album",
        name: "相册",
        bg: "#57738f",
        svg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>`,
      },
      {
        key: "3",
        id: "map",
        name: "地图",
        bg: "#4a7268",
        svg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>`,
      },
      {
        key: "4",
        id: "bbs",
        name: "BBS",
        bg: "#466384",
        svg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
      },
      {
        key: "5",
        id: "contacts",
        name: "通讯录",
        bg: "#5d6c7e",
        svg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
      },
      {
        key: "6",
        id: "settings",
        name: "设置",
        bg: "#535861",
        svg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
      },
    ];

    screen.innerHTML = `
      <div class="phone-home-os">
        <div class="phone-home-clock">
          <div id="phone-home-time" class="phone-clock-big">${jst.hhmm}</div>
          <div id="phone-home-date" class="phone-clock-date">${jst.dateLabel}</div>
        </div>

        <div class="phone-os-grid">
          ${apps
            .map(
              (a) => `
            <button type="button" class="phone-os-app" data-os-app="${a.id}">
              <span class="phone-os-icon" style="background:${a.bg};">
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
    const instTabs: Array<{ id: InstrumentKind; label: string }> = [
      { id: "piano", label: "🎹 钢琴" },
      { id: "guitar", label: "🎸 吉他" },
      { id: "drum", label: "🥁 架子鼓" },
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

        <div class="ps-section-head" style="margin-top:16px;">
          <div class="ps-section-title" style="margin:0;">乐器键位自定义</div>
          <button id="ps-inst-reset" class="ps-mini-link" type="button">恢复默认</button>
        </div>
        <div class="ps-inst-tabs">
          ${instTabs
            .map(
              (t) =>
                `<button class="ps-inst-tab ${this.settingsInstTab === t.id ? "active" : ""}" data-inst-tab="${t.id}" type="button">${t.label}</button>`,
            )
            .join("")}
        </div>
        <div class="ps-inst-tip">
          ${
            this.rebindTarget
              ? `请按下键盘任意键以绑定「${this.rebindTarget.label}」（按 ESC 取消）`
              : "点击右侧键帽后按下新按键即可改键，同乐器冲突键会自动互换"
          }
        </div>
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
