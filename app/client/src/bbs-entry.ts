import "./style.css";
import "./bbs/bbs.css";
import "./portal/portal.css";

import {
  fetchContacts,
  fetchMe,
  getSavedToken,
  logoutSession,
  setSavedToken,
} from "./api";
import { CampusBbsView } from "./bbs/bbsView";
import { AdminConsoleView } from "./portal/adminView";
import { ContactsView } from "./portal/contactsView";
import { ProfileDossierView } from "./portal/profileView";
import { renderResourcesView } from "./portal/resourcesView";
import type { CharacterCatalogItem, UserProfile } from "./types";
import { renderMinimalLogin } from "./ui/loginView";

type PortalTab = "bbs" | "profile" | "contacts" | "resources" | "admin";

const rootEl = document.getElementById("bbs-app")!;
const THEME_KEY = "chitosei_jb_theme_v1";
const savedTheme = localStorage.getItem(THEME_KEY);
document.documentElement.classList.toggle("dark", savedTheme === "dark");

let currentUser: UserProfile | null = null;
let currentChar: CharacterCatalogItem | null = null;
let currentOnline = false;
let activeTab: PortalTab = "bbs";
let unreadTotal = 0;
let activeDisposable: { dispose: () => void } | null = null;

const AVATAR_PALETTE = [
  "#345275",
  "#4c6480",
  "#61547a",
  "#3e7063",
  "#8b5a46",
  "#5a6b4e",
  "#7b4e65",
  "#2f5c6e",
];

function getAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

function getInitialChar(name: string): string {
  const trimmed = (name || "").trim();
  return trimmed ? trimmed.slice(0, 1) : "学";
}

function disposeCurrentTab(): void {
  activeDisposable?.dispose();
  activeDisposable = null;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const NAV_ICONS: Record<PortalTab, string> = {
  bbs: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5c-1.4 0-2.7-.3-3.9-.9L3 20.5l1.4-4.9A8.4 8.4 0 0 1 3.5 11.5 8.5 8.5 0 0 1 12 3a8.5 8.5 0 0 1 9 8.5z"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="13.5" x2="13.5" y2="13.5"/></svg>`,
  profile: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10.5" r="2.2"/><path d="M5.8 16.5a3.5 3.5 0 0 1 6.4 0"/><line x1="14.5" y1="9.5" x2="18.5" y2="9.5"/><line x1="14.5" y1="13.5" x2="18.5" y2="13.5"/></svg>`,
  contacts: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="9.5" r="2.5"/><path d="M7.5 16.5a4.8 4.8 0 0 1 9 0"/><line x1="2" y1="7" x2="4" y2="7"/><line x1="2" y1="12" x2="4" y2="12"/><line x1="2" y1="17" x2="4" y2="17"/></svg>`,
  resources: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.8 4 7.3v9.4l8 4.5 8-4.5V7.3z"/><path d="M4 7.3 12 12l8-4.7"/><path d="M12 12v9.2"/></svg>`,
  admin: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.6-2.9 8.4-7 10-4.1-1.6-7-5.4-7-10V6l7-3z"/><path d="M9.5 12l1.8 1.8 3.6-3.8"/></svg>`,
};

const ICON_CAMPUS = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13.4 13.4 8.5 15.5 10.6 10.6 15.5 8.5"/></svg>`;
const ICON_LOGOUT = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`;

function getNavItems(role: UserProfile["role"]): Array<{ id: PortalTab; label: string }> {
  const items: Array<{ id: PortalTab; label: string }> = [
    { id: "bbs", label: "BBS" },
    { id: "profile", label: "个人档案" },
    { id: "contacts", label: "通讯录" },
    { id: "resources", label: "VR校园资源" },
  ];
  if (role === "admin") {
    items.push({ id: "admin", label: "控制台" });
  }
  return items;
}

function updateUnreadBadges(total: number): void {
  unreadTotal = Math.max(0, total);
  const label = unreadTotal > 99 ? "99+" : String(unreadTotal);
  rootEl.querySelectorAll<HTMLElement>("[data-portal-unread]").forEach((el) => {
    if (unreadTotal > 0) {
      el.textContent = label;
      el.hidden = false;
    } else {
      el.textContent = "";
      el.hidden = true;
    }
  });
}

async function syncUnreadCount(): Promise<void> {
  try {
    const res = await fetchContacts();
    const total = res.contacts.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
    updateUnreadBadges(total);
  } catch {
    // ignore transient poll failure
  }
}

function updateActiveTabButtons(): void {
  rootEl.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
    const isActive = btn.dataset.tab === activeTab;
    btn.classList.toggle("active", isActive);
    if (isActive) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  });
}

function switchTab(next: PortalTab): void {
  if (next === activeTab) return;
  activeTab = next;
  updateActiveTabButtons();
  mountActiveTab();
}

function showLogin(initialError = ""): void {
  disposeCurrentTab();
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
      syncUnreadCount();
    },
  });
}

function renderPortalShell(): void {
  if (!currentUser) {
    showLogin();
    return;
  }

  if (activeTab === "admin" && currentUser.role !== "admin") {
    activeTab = "bbs";
  }

  const navItems = getNavItems(currentUser.role);
  const displayName = currentChar?.name || currentUser.nickname;
  const subLabel = currentChar?.className
    ? `${currentChar.className} · ${currentUser.qq}`
    : `ID ${currentUser.qq}`;
  const avatarBg = getAvatarColor(currentUser.qq || displayName);

  const renderUnreadSpan = (id: PortalTab) =>
    id === "contacts"
      ? `<span class="portal-unread-badge" data-portal-unread ${unreadTotal > 0 ? "" : "hidden"}>${
          unreadTotal > 99 ? "99+" : unreadTotal > 0 ? unreadTotal : ""
        }</span>`
      : "";

  rootEl.innerHTML = `
    <div class="portal-shell">
      <header class="portal-nav">
        <div class="portal-nav-left">
          <div class="portal-logo">
            <img class="portal-logo-crest" src="/assets/ui/school_crest_blue.png" alt="千岁樱学园校徽" />
            <img class="portal-logo-name jb-wordmark-light" src="/assets/ui/school_name_blue.png" alt="千岁樱学园" />
            <img class="portal-logo-name jb-wordmark-dark" src="/assets/ui/school_name_white.png" alt="千岁樱学园" />
          </div>
          <nav class="portal-tabs">
            <button class="portal-tab ${activeTab === "bbs" ? "active" : ""}" data-tab="bbs">BBS</button>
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

        <div class="portal-header-inner">
          <!-- Left: Official School Logo -->
          <button
            id="portal-brand-btn"
            type="button"
            class="portal-logo-btn"
            aria-label="返回校园门户首页"
          >
            <span class="portal-logo-desktop">
              <img class="jb-wordmark-light" src="/assets/ui/school_name_navy.png" alt="千歳桜学園高等学校" draggable="false" />
              <img class="jb-wordmark-dark" src="/assets/ui/school_name_white.png" alt="千歳桜学園高等学校" draggable="false" />
            </span>
            <span class="portal-logo-mobile">
              <img class="portal-crest-sm" src="/assets/ui/school_crest_navy.png" alt="" draggable="false" />
              <span class="portal-logo-mobile-title">千歳桜学園</span>
            </span>
          </button>

          <!-- Center: Desktop Main Tabs -->
          <nav class="portal-tabs" aria-label="主导航">
            ${navItems
              .map(
                (item) => `
              <button
                type="button"
                class="portal-tab ${activeTab === item.id ? "active" : ""}"
                data-tab="${item.id}"
                ${activeTab === item.id ? 'aria-current="page"' : ""}
              >
                <span class="portal-tab-icon">${NAV_ICONS[item.id]}</span>
                <span>${item.label}</span>
                ${renderUnreadSpan(item.id)}
              </button>
            `,
              )
              .join("")}
          </nav>

          <!-- Right: Campus Link + Student Chip + Theme + Logout -->
          <div class="portal-nav-right">
            <a
              href="/"
              class="portal-action-btn portal-campus-link"
              title="进入 3D 校园"
              aria-label="进入校园"
            >
              ${ICON_CAMPUS}
              <span class="portal-campus-label">进入校园</span>
            </a>

            <button
              id="portal-student-chip"
              type="button"
              class="portal-student-chip"
              title="查看个人档案"
            >
              <span class="portal-student-avatar" style="background:${avatarBg};">${escapeHtml(
                getInitialChar(displayName),
              )}</span>
              <span class="portal-student-meta">
                <span class="portal-user-tag">${escapeHtml(currentUser.nickname)}</span>
                <span class="portal-user-sub">${escapeHtml(subLabel)}</span>
              </span>
            </button>

            <button
              id="portal-theme-btn"
              type="button"
              class="portal-icon-btn"
              title="切换浅色 / 深色主题"
              aria-label="切换主题"
            >◐</button>

            <button
              id="portal-logout"
              type="button"
              class="portal-action-btn portal-logout-btn"
              title="退出登录"
              aria-label="退出登录"
            >
              ${ICON_LOGOUT}
              <span class="portal-logout-label">退出</span>
            </button>
          </div>
        </div>

        <!-- Mobile Sub-Nav (< 820px) -->
        <nav class="portal-mobile-nav no-scrollbar" aria-label="移动端主导航">
          ${navItems
            .map(
              (item) => `
            <button
              type="button"
              class="portal-mobile-tab ${activeTab === item.id ? "active" : ""}"
              data-tab="${item.id}"
              ${activeTab === item.id ? 'aria-current="page"' : ""}
            >
              <span class="portal-tab-icon">${NAV_ICONS[item.id]}</span>
              <span>${item.label}</span>
              ${renderUnreadSpan(item.id)}
            </button>
          `,
            )
            .join("")}
        </nav>
      </header>

      <main class="portal-content" id="portal-content"></main>
    </div>
  `;

  rootEl.querySelector("#portal-brand-btn")?.addEventListener("click", () => {
    switchTab("bbs");
  });

  rootEl.querySelector("#portal-student-chip")?.addEventListener("click", () => {
    switchTab("profile");
  });

  rootEl.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.tab as PortalTab;
      switchTab(next);
    });
  });

  document.getElementById("portal-theme-btn")!.addEventListener("click", () => {
    const isDark = document.documentElement.classList.toggle("dark");
    localStorage.setItem(THEME_KEY, isDark ? "dark" : "light");
  });

  document.getElementById("portal-logout")!.addEventListener("click", async () => {
    await logoutSession();
    currentUser = null;
    currentChar = null;
    unreadTotal = 0;
    showLogin();
  });

  mountActiveTab();
}

async function mountActiveTab(): Promise<void> {
  disposeCurrentTab();
  const contentEl = document.getElementById("portal-content");
  if (!contentEl || !currentUser) return;
  contentEl.innerHTML = "";
  contentEl.classList.toggle("portal-content--flush", activeTab === "admin");

  if (activeTab === "bbs") {
    const inner = document.createElement("div");
    inner.className = "portal-page-wrap";
    contentEl.appendChild(inner);
    new CampusBbsView({
      container: inner,
      compact: false,
      hideHeaderBrand: true,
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
    const inner = document.createElement("div");
    inner.className = "portal-page-wrap";
    contentEl.appendChild(inner);
    activeDisposable = new ProfileDossierView({
      container: inner,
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
    });
  } else if (activeTab === "contacts") {
    const inner = document.createElement("div");
    inner.className = "portal-page-wrap";
    contentEl.appendChild(inner);
    activeDisposable = new ContactsView({
      container: inner,
      myQq: currentUser.qq,
      compact: false,
      onUnreadChange: (total) => updateUnreadBadges(total),
    });
  } else if (activeTab === "resources") {
    const inner = document.createElement("div");
    inner.className = "portal-page-wrap";
    contentEl.appendChild(inner);
    await renderResourcesView(inner);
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
  const queryToken = sp.get("token");
  if (queryToken) {
    setSavedToken(queryToken);
    window.history.replaceState({}, "", window.location.pathname);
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
    syncUnreadCount();
  } catch {
    setSavedToken("");
    showLogin();
  }
}

boot();
