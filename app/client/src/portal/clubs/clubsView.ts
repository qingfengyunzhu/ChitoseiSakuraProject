import { getSavedToken, getServerBaseUrl } from "../../api";
import type { UserProfile } from "../../types";
import {
  CLUB_APPS,
  findClubAppById,
  type ClubSummaryMap,
  type DisposableView,
} from "./registry";

export interface ClubsHubViewOptions {
  container: HTMLElement;
  currentUser: UserProfile;
  initialAppId?: string | null;
  onAppRouteChange?: (appId: string | null) => void;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function fetchClubSummaries(): Promise<ClubSummaryMap> {
  const token = getSavedToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${getServerBaseUrl()}/api/clubs/summary`, {
    headers,
    credentials: "include",
  });
  if (!res.ok) return {};
  const data = (await res.json().catch(() => ({}))) as { clubs?: ClubSummaryMap };
  return data.clubs || {};
}

export class ClubsHubView implements DisposableView {
  private readonly opts: ClubsHubViewOptions;
  private activeAppId: string | null = null;
  private activeAppView: DisposableView | null = null;
  private summaries: ClubSummaryMap = {};
  private summaryTimer: number | null = null;
  private disposed = false;

  constructor(opts: ClubsHubViewOptions) {
    this.opts = opts;
    const initial = findClubAppById(opts.initialAppId);
    if (initial) {
      void this.openApp(initial.id, false);
    } else {
      this.renderHub();
      void this.refreshSummaries();
      this.startSummaryPolling();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stopSummaryPolling();
    this.activeAppView?.dispose();
    this.activeAppView = null;
  }

  private startSummaryPolling(): void {
    this.stopSummaryPolling();
    this.summaryTimer = window.setInterval(() => {
      if (!this.activeAppId && !this.disposed) {
        void this.refreshSummaries();
      }
    }, 20_000);
  }

  private stopSummaryPolling(): void {
    if (this.summaryTimer !== null) {
      window.clearInterval(this.summaryTimer);
      this.summaryTimer = null;
    }
  }

  private async refreshSummaries(): Promise<void> {
    try {
      const next = await fetchClubSummaries();
      if (this.disposed || this.activeAppId) return;
      this.summaries = next;
      this.renderHub();
    } catch {
      // ignore transient network errors
    }
  }

  private async openApp(appId: string, notifyRoute = true): Promise<void> {
    const manifest = findClubAppById(appId);
    if (!manifest) {
      this.backToHub();
      return;
    }
    this.stopSummaryPolling();
    this.activeAppView?.dispose();
    this.activeAppView = null;
    this.activeAppId = manifest.id;
    if (notifyRoute) {
      this.opts.onAppRouteChange?.(manifest.id);
    }

    this.opts.container.innerHTML = `<div class="clubs-loading">正在进入「${escapeHtml(manifest.title)}」…</div>`;

    try {
      const view = await manifest.mount({
        container: this.opts.container,
        currentUser: this.opts.currentUser,
        onBackToHub: () => this.backToHub(),
      });
      if (this.disposed || this.activeAppId !== manifest.id) {
        view.dispose();
        return;
      }
      this.activeAppView = view;
    } catch (err: unknown) {
      if (this.disposed) return;
      const msg = err instanceof Error ? err.message : "加载失败";
      this.opts.container.innerHTML = `
        <div class="clubs-shell anim-page">
          <div class="clubs-error-card">
            <strong>无法打开「${escapeHtml(manifest.title)}」</strong>
            <p>${escapeHtml(msg)}</p>
            <button type="button" class="nga-ghost-btn" id="clubs-err-back">返回社团网站</button>
          </div>
        </div>
      `;
      this.opts.container
        .querySelector("#clubs-err-back")
        ?.addEventListener("click", () => this.backToHub());
    }
  }

  private backToHub(): void {
    this.activeAppView?.dispose();
    this.activeAppView = null;
    this.activeAppId = null;
    this.opts.onAppRouteChange?.(null);
    this.renderHub();
    void this.refreshSummaries();
    this.startSummaryPolling();
  }

  private renderHub(): void {
    if (this.disposed) return;
    this.opts.container.innerHTML = `
      <div class="clubs-shell anim-page">
        <div class="nga-page-head clubs-page-head">
          <div class="nga-page-head-left">
            <h1 class="nga-page-title">社团网站</h1>
            <span class="clubs-head-count">${CLUB_APPS.length} 个站点</span>
          </div>
        </div>

        <div class="clubs-body">
          <div class="clubs-grid">
            ${CLUB_APPS.map((app) => {
              const info = this.summaries[app.id];
              const onlineCount = info?.onlineCount || 0;
              const liveText = info?.activeGame
                ? `${onlineCount} 人在线 · ${info.activeGame}`
                : onlineCount > 0
                  ? `${onlineCount} 人在线`
                  : "空闲";
              return `
                <article class="clubs-card" data-club-open="${escapeHtml(app.id)}" tabindex="0" role="button" aria-label="进入 ${escapeHtml(app.title)}">
                  <div class="clubs-card-top">
                    <div class="clubs-card-icon">${app.iconSvg}</div>
                    <div class="clubs-card-meta">
                      <div class="clubs-card-badges">
                        <span class="clubs-tag">${escapeHtml(app.clubTag)}</span>
                        <span class="clubs-live-pill ${onlineCount > 0 ? "online" : ""}">
                          <span class="clubs-live-dot"></span>
                          <span>${escapeHtml(liveText)}</span>
                        </span>
                      </div>
                      <h2 class="clubs-card-title">${escapeHtml(app.title)}</h2>
                    </div>
                  </div>

                  <p class="clubs-card-desc">${escapeHtml(app.summary)}</p>

                  <div class="clubs-card-features">
                    ${app.features
                      .map((f) => `<span class="clubs-feat-chip">${escapeHtml(f)}</span>`)
                      .join("")}
                  </div>

                  <div class="clubs-card-foot">
                    <span class="clubs-card-route">${escapeHtml(app.pathAliases[0] || `/clubs/${app.id}`)}</span>
                    <button type="button" class="nga-primary-btn clubs-enter-btn" data-club-btn="${escapeHtml(app.id)}">进入</button>
                  </div>
                </article>
              `;
            }).join("")}
          </div>
        </div>
      </div>
    `;

    this.opts.container.querySelectorAll<HTMLElement>("[data-club-open]").forEach((card) => {
      const id = card.dataset.clubOpen;
      if (!id) return;
      card.addEventListener("click", () => {
        void this.openApp(id, true);
      });
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          void this.openApp(id, true);
        }
      });
    });

    this.opts.container.querySelectorAll<HTMLButtonElement>("[data-club-btn]").forEach((btn) => {
      const id = btn.dataset.clubBtn;
      if (!id) return;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        void this.openApp(id, true);
      });
    });
  }
}
