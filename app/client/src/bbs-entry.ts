import "./style.css";
import "./bbs/bbs.css";
import "./portal/portal.css";
import "./portal/clubs/clubs.css";
import "./themes/sakuraCollegium.css";

import {
  fetchMe,
  getSavedToken,
  logoutSession,
  setSavedToken,
} from "./api";
import { fetchBbsNotifications } from "./bbs/api";
import { CampusBbsView } from "./bbs/bbsView";
import { AdminConsoleView } from "./portal/adminView";
import { ClubsHubView } from "./portal/clubs/clubsView";
import { resolveClubRoute } from "./portal/clubs/registry";
import { ContactsView } from "./portal/contactsView";
import { ProfileDossierView } from "./portal/profileView";
import { renderResourcesView } from "./portal/resourcesView";
import type { CharacterCatalogItem, UserProfile } from "./types";
import { renderMinimalLogin } from "./ui/loginView";
import {
  getUiTheme,
  initThemeSystem,
  isDarkMode,
  isMotionReduced,
  isSystemMotionReduced,
  setDarkMode,
  setMotionReduced,
  setUiTheme,
  UI_THEME_PRESETS,
  type UiThemeId,
} from "./ui/themeManager";

type PortalTab = "bbs" | "clubs" | "profile" | "contacts" | "resources" | "admin";

const rootEl = document.getElementById("bbs-app")!;
initThemeSystem();

let currentUser: UserProfile | null = null;
let currentChar: CharacterCatalogItem | null = null;
let currentOnline = false;
let activeTab: PortalTab = "bbs";
let activeClubAppId: string | null = null;
let activeDisposable: { dispose: () => void } | null = null;
let themePopoverOpen = false;
let popoverOutsideCleanup: (() => void) | null = null;
let bbsUnreadCount = 0;
let bbsNotifTimer: number | null = null;

function syncPortalUrl(): void {
  const basePath = window.location.pathname.endsWith(".html")
    ? window.location.pathname
    : "/";
  const sp = new URLSearchParams();
  if (activeTab !== "bbs") {
    sp.set("tab", activeTab);
  }
  if (activeTab === "clubs" && activeClubAppId) {
    sp.set("app", activeClubAppId);
  }
  const qs = sp.toString();
  const nextUrl = qs ? `${basePath}?${qs}` : basePath;
  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.replaceState({}, "", nextUrl);
  }
}

function updatePortalBbsDot(count: number): void {
  bbsUnreadCount = Math.max(0, count);
  const dot = document.getElementById("portal-bbs-dot");
  if (dot) dot.hidden = bbsUnreadCount <= 0;
}

async function pollPortalBbsNotifs(): Promise<void> {
  if (!currentUser) return;
  try {
    const res = await fetchBbsNotifications();
    updatePortalBbsDot(res.unreadCount || 0);
  } catch {
    // ignore
  }
}

function disposeCurrentTab(): void {
  activeDisposable?.dispose();
  activeDisposable = null;
}

function closeThemePopover(): void {
  themePopoverOpen = false;
  popoverOutsideCleanup?.();
  popoverOutsideCleanup = null;
  const pop = document.getElementById("portal-theme-popover");
  if (pop) pop.hidden = true;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showLogin(initialError = ""): void {
  closeThemePopover();
  disposeCurrentTab();
  if (bbsNotifTimer !== null) {
    window.clearInterval(bbsNotifTimer);
    bbsNotifTimer = null;
  }
  bbsUnreadCount = 0;
  renderMinimalLogin({
    container: rootEl,
    mode: "portal",
    initialError,
    onSuccess: async () => {
      const me = await fetchMe();
      currentUser = me.user;
      currentChar = me.character;
      currentOnline = me.online;
      renderPortalShell();
    },
  });
}

function renderThemePopoverContents(): void {
  const pop = document.getElementById("portal-theme-popover");
  if (!pop) return;
  const curTheme = getUiTheme();
  const dark = isDarkMode();
  const reduced = isMotionReduced();
  const sysReduced = isSystemMotionReduced();

  pop.innerHTML = `
    <div class="ptp-head">界面主题</div>
    <div class="ptp-themes">
      ${UI_THEME_PRESETS.map((preset) => {
        const active = preset.id === curTheme;
        const palette = dark ? preset.darkSwatches : preset.swatches;
        return `
          <button
            type="button"
            class="ptp-theme-card ${active ? "active" : ""}"
            data-ptp-theme="${preset.id}"
            aria-pressed="${active}"
          >
            <div class="ptp-theme-row">
              <span class="ptp-theme-name">${escapeHtml(preset.name)}</span>
              ${active ? `<span class="ptp-badge">使用中</span>` : ""}
            </div>
            <div class="ptp-swatches" aria-hidden="true">
              ${palette.map((hex) => `<span style="background:${hex};"></span>`).join("")}
            </div>
          </button>
        `;
      }).join("")}
    </div>

    <div class="ptp-divider"></div>

    <div class="ptp-row">
      <span class="ptp-label">深浅色模式</span>
      <div class="ptp-seg" role="group" aria-label="深浅色模式">
        <button type="button" class="ptp-seg-btn ${!dark ? "active" : ""}" data-ptp-dark="light">浅色</button>
        <button type="button" class="ptp-seg-btn ${dark ? "active" : ""}" data-ptp-dark="dark">深色</button>
      </div>
    </div>

    ${
      curTheme === "sakura"
        ? `
      <div class="ptp-row">
        <span class="ptp-label">动态效果</span>
        <div class="ptp-seg" role="group" aria-label="动态效果">
          <button type="button" class="ptp-seg-btn ${!reduced ? "active" : ""}" data-ptp-motion="normal" ${sysReduced ? "disabled" : ""}>开启</button>
          <button type="button" class="ptp-seg-btn ${reduced ? "active" : ""}" data-ptp-motion="reduced" ${sysReduced ? "disabled" : ""}>减弱</button>
        </div>
      </div>
    `
        : ""
    }
  `;

  pop.querySelectorAll<HTMLButtonElement>("[data-ptp-theme]").forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.ptpTheme as UiThemeId;
      if (!next || next === getUiTheme()) return;
      setUiTheme(next);
      renderThemePopoverContents();
    };
  });

  pop.querySelectorAll<HTMLButtonElement>("[data-ptp-dark]").forEach((btn) => {
    btn.onclick = () => {
      const nextDark = btn.dataset.ptpDark === "dark";
      if (nextDark === isDarkMode()) return;
      setDarkMode(nextDark);
      renderThemePopoverContents();
    };
  });

  pop.querySelectorAll<HTMLButtonElement>("[data-ptp-motion]").forEach((btn) => {
    btn.onclick = () => {
      if (isSystemMotionReduced()) return;
      const nextReduced = btn.dataset.ptpMotion === "reduced";
      if (nextReduced === isMotionReduced()) return;
      setMotionReduced(nextReduced);
      renderThemePopoverContents();
    };
  });
}

function renderPortalShell(): void {
  closeThemePopover();
  if (!currentUser) {
    showLogin();
    return;
  }

  if (activeTab === "admin" && currentUser.role !== "admin") {
    activeTab = "bbs";
  }

  rootEl.innerHTML = `
    <div class="portal-shell">
      <header class="portal-nav">
        <div class="portal-nav-left">
          <div class="portal-logo">
            <div class="portal-logo-mondrian">
              <img class="portal-logo-crest" src="/assets/ui/school_crest_blue.png" alt="千岁樱学园校徽" />
              <img class="portal-logo-name jb-wordmark-light" src="/assets/ui/school_name_blue.png" alt="千岁樱学园" />
              <img class="portal-logo-name jb-wordmark-dark" src="/assets/ui/school_name_white.png" alt="千岁樱学园" />
            </div>
            <div class="portal-logo-sakura">
              <span class="sk-sakura-mask" aria-hidden="true"></span>
              <span class="sk-wordmark-mask" role="img" aria-label="千岁樱学园"></span>
            </div>
          </div>
          <nav class="portal-tabs">
            <button class="portal-tab ${activeTab === "bbs" ? "active" : ""}" data-tab="bbs">BBS<span id="portal-bbs-dot" class="portal-red-dot" ${bbsUnreadCount > 0 ? "" : "hidden"}></span></button>
            <button class="portal-tab ${activeTab === "clubs" ? "active" : ""}" data-tab="clubs">社团网站</button>
            <button class="portal-tab ${activeTab === "profile" ? "active" : ""}" data-tab="profile">个人档案</button>
            <button class="portal-tab ${activeTab === "contacts" ? "active" : ""}" data-tab="contacts">通讯录</button>
            <button class="portal-tab ${activeTab === "resources" ? "active" : ""}" data-tab="resources">VR校园资源</button>
            ${
              currentUser.role === "admin"
                ? `<button class="portal-tab ${activeTab === "admin" ? "active" : ""}" data-tab="admin">控制台</button>`
                : ""
            }
          </nav>
        </div>

        <div class="portal-nav-right">
          <span class="portal-user-tag">${escapeHtml(currentUser.nickname)}</span>
          <div class="portal-theme-anchor">
            <button id="portal-theme-btn" class="btn btn-ghost btn-sm" type="button" title="切换主题与深浅色">主题</button>
            <div id="portal-theme-popover" class="portal-theme-popover" hidden></div>
          </div>
          <button id="portal-logout" class="btn btn-ghost btn-sm" type="button">退出</button>
        </div>
      </header>

      <main class="portal-content" id="portal-content"></main>
    </div>
  `;

  rootEl.querySelectorAll<HTMLButtonElement>(".portal-tab").forEach((btn) => {
    btn.onclick = () => {
      closeThemePopover();
      const next = btn.dataset.tab as PortalTab;
      if (next === activeTab) {
        // Clicking 「社团网站」 while inside a club app returns to the hub
        if (next === "clubs" && activeClubAppId) {
          activeClubAppId = null;
          syncPortalUrl();
          mountActiveTab();
        }
        return;
      }
      activeTab = next;
      if (next !== "clubs") {
        activeClubAppId = null;
      }
      rootEl
        .querySelectorAll(".portal-tab")
        .forEach((b) => b.classList.toggle("active", (b as HTMLElement).dataset.tab === activeTab));
      syncPortalUrl();
      mountActiveTab();
    };
  });

  const themeBtn = document.getElementById("portal-theme-btn")!;
  const themePop = document.getElementById("portal-theme-popover")!;
  themeBtn.onclick = (e) => {
    e.stopPropagation();
    if (themePopoverOpen) {
      closeThemePopover();
      return;
    }
    themePopoverOpen = true;
    renderThemePopoverContents();
    themePop.hidden = false;

    const onOutside = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target?.closest(".portal-theme-anchor")) {
        closeThemePopover();
      }
    };
    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") closeThemePopover();
    };
    window.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onEsc);
    popoverOutsideCleanup = () => {
      window.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onEsc);
    };
  };

  document.getElementById("portal-logout")!.onclick = async () => {
    closeThemePopover();
    await logoutSession();
    currentUser = null;
    currentChar = null;
    showLogin();
  };

  mountActiveTab();
  void pollPortalBbsNotifs();
  if (bbsNotifTimer !== null) window.clearInterval(bbsNotifTimer);
  bbsNotifTimer = window.setInterval(() => void pollPortalBbsNotifs(), 45_000);
}

async function mountActiveTab(): Promise<void> {
  disposeCurrentTab();
  const contentEl = document.getElementById("portal-content");
  if (!contentEl || !currentUser) return;
  contentEl.innerHTML = "";

  if (activeTab === "bbs") {
    new CampusBbsView({
      container: contentEl,
      compact: false,
      hideHeaderBrand: true,
      onUnreadCountChange: (cnt) => updatePortalBbsDot(cnt),
    });
  } else if (activeTab === "clubs") {
    activeDisposable = new ClubsHubView({
      container: contentEl,
      currentUser,
      initialAppId: activeClubAppId,
      onAppRouteChange: (appId) => {
        activeClubAppId = appId;
        syncPortalUrl();
      },
    });
  } else if (activeTab === "profile") {
    try {
      const me = await fetchMe();
      currentUser = me.user;
      currentChar = me.character;
      currentOnline = me.online;
    } catch {
      // fallback to cached
    }
    if (activeTab !== "profile") return;
    activeDisposable = new ProfileDossierView({
      container: contentEl,
      profile: {
        qq: currentUser.qq,
        nickname: currentUser.nickname,
        role: currentUser.role,
        boundCharId: currentUser.boundCharId,
        isMe: true,
        online: currentOnline,
        character: currentChar,
      },
      compact: false,
      onProfileUpdated: async () => {
        try {
          const me = await fetchMe();
          currentUser = me.user;
          currentChar = me.character;
          currentOnline = me.online;
          const tag = rootEl.querySelector(".portal-user-tag");
          if (tag && currentUser) tag.textContent = currentUser.nickname;
        } catch {
          // ignore
        }
      },
    });
  } else if (activeTab === "contacts") {
    activeDisposable = new ContactsView({
      container: contentEl,
      myQq: currentUser.qq,
      compact: false,
    });
  } else if (activeTab === "resources") {
    await renderResourcesView(contentEl);
  } else if (activeTab === "admin" && currentUser.role === "admin") {
    activeDisposable = new AdminConsoleView({
      container: contentEl,
      onSelfUpdated: async () => {
        try {
          const me = await fetchMe();
          currentUser = me.user;
          currentChar = me.character;
          const tag = rootEl.querySelector(".portal-user-tag");
          if (tag && currentUser) tag.textContent = currentUser.nickname;
        } catch {
          // ignore
        }
      },
    });
  }
}

async function boot(): Promise<void> {
  const sp = new URLSearchParams(window.location.search);
  const clubRoute = resolveClubRoute(window.location.pathname, sp);
  if (clubRoute.isClubs) {
    activeTab = "clubs";
    activeClubAppId = clubRoute.appId;
  } else {
    const tabParam = (sp.get("tab") || "").toLowerCase();
    if (
      tabParam === "bbs" ||
      tabParam === "profile" ||
      tabParam === "contacts" ||
      tabParam === "resources" ||
      tabParam === "admin"
    ) {
      activeTab = tabParam;
    }
  }

  const queryToken = sp.get("token");
  if (queryToken) {
    setSavedToken(queryToken);
    sp.delete("token");
    const qs = sp.toString();
    window.history.replaceState({}, "", qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  }

  const token = getSavedToken();
  if (!token) {
    showLogin();
    return;
  }
  try {
    const me = await fetchMe();
    currentUser = me.user;
    currentChar = me.character;
    currentOnline = me.online;
    renderPortalShell();
    syncPortalUrl();
  } catch {
    setSavedToken("");
    showLogin();
  }
}

boot();
