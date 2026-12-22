import "./style.css";
import "./bbs/bbs.css";
import "./portal/portal.css";

import {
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
let activeDisposable: { dispose: () => void } | null = null;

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

        <div class="portal-nav-right">
          <span class="portal-user-tag">${escapeHtml(currentUser.nickname)}</span>
          <button id="portal-theme-btn" class="btn btn-ghost btn-sm" title="切换主题">◐</button>
          <button id="portal-logout" class="btn btn-ghost btn-sm">退出</button>
        </div>
      </header>

      <main class="portal-content" id="portal-content"></main>
    </div>
  `;

  rootEl.querySelectorAll<HTMLButtonElement>(".portal-tab").forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.tab as PortalTab;
      if (next === activeTab) return;
      activeTab = next;
      rootEl
        .querySelectorAll(".portal-tab")
        .forEach((b) => b.classList.toggle("active", (b as HTMLElement).dataset.tab === activeTab));
      mountActiveTab();
    };
  });

  document.getElementById("portal-theme-btn")!.onclick = () => {
    const isDark = document.documentElement.classList.toggle("dark");
    localStorage.setItem(THEME_KEY, isDark ? "dark" : "light");
  };

  document.getElementById("portal-logout")!.onclick = async () => {
    await logoutSession();
    currentUser = null;
    currentChar = null;
    showLogin();
  };

  mountActiveTab();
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
  } catch {
    setSavedToken("");
    showLogin();
  }
}

boot();
