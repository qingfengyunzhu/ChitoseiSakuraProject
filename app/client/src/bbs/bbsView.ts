import { listAlbumPhotos } from "./album";
import {
  createBbsPost,
  createBbsReply,
  deleteBbsPost,
  deleteBbsReply,
  fetchBbsPostDetail,
  fetchBbsPosts,
  moderateBbsPost,
  resolveAuthImageUrl,
  toggleLikeBbsPost,
  uploadImageToHost,
} from "./api";
import { BOARD_LABELS, type BbsBoard, type BbsPost, type BbsReply } from "./types";
import {
  bindMdToolbar,
  buildEmojiDrawerHtml,
  buildMdToolbarHtml,
  renderSafeMarkdown,
} from "../ui/richText";

export interface BbsViewOptions {
  container: HTMLElement;
  compact?: boolean;
  hideHeaderBrand?: boolean;
  initialComposeImages?: string[];
  initialComposeImage?: string;
  onLogout?: () => void;
  onToast?: (msg: string) => void;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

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
  const t = (name || "").trim();
  return t ? t.slice(0, 1) : "匿";
}

function resolveAuthorAvatar(raw?: string): string {
  if (!raw) return "";
  return raw.startsWith("/api/images/") ? resolveAuthImageUrl(raw) : raw;
}

function renderFloorBodyHtml(rawText: string): string {
  return renderSafeMarkdown(rawText);
}

/** Light-dismiss helper for `<dialog>` on browsers without native `closedby="any"` */
function attachDialogLightDismiss(dialog: HTMLDialogElement): void {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  const isOutside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener("pointerdown", (e) => {
    pressedOutside = isOutside(e);
  });
  dialog.addEventListener("pointerup", (e) => {
    if (pressedOutside && isOutside(e)) {
      dialog.close();
    }
  });
}

const ICON_PEN = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
const ICON_SEARCH = `<svg class="nga-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.8-3.8"/></svg>`;
const ICON_BACK = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>`;
const ICON_QUOTE = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 11H10v6H4v-5.2C4 8.2 6.2 5.6 9.6 5l.6 1.9C8 7.5 7 9.1 7.5 11zm9 0H19v6h-6v-5.2c0-3.6 2.2-6.2 5.6-6.8l.6 1.9c-2.2.6-3.2 2.2-2.7 4.1z"/></svg>`;
const ICON_TRASH = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>`;
const ICON_REFRESH = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>`;
const ICON_CLOSE = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
const ICON_IMAGE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/></svg>`;

/**
 * Editorial NGA-Inspired Traditional Campus BBS:
 * - CSS @container responsive layout (4-col NGA table on >=640px, clean mobile cards below)
 * - 2-col NGA floor reader with #0 主楼 / #N badges, floor quoting (`引用`), likes & moderation
 * - Native <dialog> composer modal (with overscroll-behavior: contain, image upload & album picker)
 *   and native <dialog> image lightbox
 */
export class CampusBbsView {
  private readonly container: HTMLElement;
  private readonly compact: boolean;
  private readonly hideHeaderBrand: boolean;
  private readonly onLogout?: () => void;
  private readonly onToast?: (msg: string) => void;

  private activeBoard: "all" | BbsBoard | "featured" = "all";
  private searchQuery = "";
  private posts: BbsPost[] = [];
  private viewMode: "list" | "detail" = "list";
  private currentPost: BbsPost | null = null;
  private currentReplies: BbsReply[] = [];

  private draftBoard: BbsBoard = "daily";
  private draftTitle = "";
  private draftContent = "";
  private draftAnonymous = false;
  private draftImages: string[] = [];

  private activeComposeDialog: HTMLDialogElement | null = null;
  private activeLightboxDialog: HTMLDialogElement | null = null;

  constructor(opts: BbsViewOptions) {
    this.container = opts.container;
    this.compact = Boolean(opts.compact);
    this.hideHeaderBrand = Boolean(opts.hideHeaderBrand);
    this.onLogout = opts.onLogout;
    this.onToast = opts.onToast;

    const initialImgs =
      opts.initialComposeImages && opts.initialComposeImages.length > 0
        ? [...opts.initialComposeImages]
        : opts.initialComposeImage
          ? [opts.initialComposeImage]
          : [];

    if (initialImgs.length > 0) {
      this.draftBoard = "photo";
      this.draftImages = initialImgs;
      this.loadList().then(() => {
        this.openComposeModal();
      });
    } else {
      this.loadList();
    }
  }

  openComposeWithImages(imageUrls: string[], board: BbsBoard = "photo"): void {
    this.draftBoard = board;
    this.draftImages = [...imageUrls];
    this.openComposeModal();
  }

  private closeDialogs(): void {
    if (this.activeComposeDialog) {
      if (this.activeComposeDialog.open) this.activeComposeDialog.close();
      this.activeComposeDialog.remove();
      this.activeComposeDialog = null;
    }
    if (this.activeLightboxDialog) {
      if (this.activeLightboxDialog.open) this.activeLightboxDialog.close();
      this.activeLightboxDialog.remove();
      this.activeLightboxDialog = null;
    }
  }

  private notify(msg: string): void {
    if (this.onToast) {
      this.onToast(msg);
    } else {
      console.info("[BBS]", msg);
    }
  }

  private openLightbox(imgUrl: string): void {
    if (this.activeLightboxDialog) {
      if (this.activeLightboxDialog.open) this.activeLightboxDialog.close();
      this.activeLightboxDialog.remove();
    }

    const dialog = document.createElement("dialog");
    dialog.className = "bbs-lightbox-dialog";
    dialog.setAttribute("closedby", "any");
    dialog.setAttribute("aria-label", "图片大图预览");
    dialog.innerHTML = `
      <div class="bbs-lightbox-inner">
        <button type="button" class="bbs-lightbox-close" aria-label="关闭大图">${ICON_CLOSE}</button>
        <img src="${escapeHtml(resolveAuthImageUrl(imgUrl))}" alt="大图预览" />
      </div>
    `;

    attachDialogLightDismiss(dialog);
    dialog.querySelector(".bbs-lightbox-close")?.addEventListener("click", () => dialog.close());
    dialog.querySelector("img")?.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
      dialog.remove();
      if (this.activeLightboxDialog === dialog) {
        this.activeLightboxDialog = null;
      }
    });

    this.container.appendChild(dialog);
    this.activeLightboxDialog = dialog;
    dialog.showModal();
  }

  async loadList(): Promise<void> {
    this.viewMode = "list";
    this.render(true);
    try {
      const res = await fetchBbsPosts({
        board:
          this.activeBoard === "all" || this.activeBoard === "featured"
            ? "all"
            : this.activeBoard,
        featured: this.activeBoard === "featured",
        q: this.searchQuery,
      });
      this.posts = res.posts;
      this.render(false);
    } catch (err: any) {
      this.notify(err?.message || "加载帖子列表失败");
      this.render(false, err?.message || "加载失败");
    }
  }

  async openDetail(postId: number): Promise<void> {
    this.viewMode = "detail";
    this.render(true);
    try {
      const res = await fetchBbsPostDetail(postId);
      this.currentPost = res.post;
      this.currentReplies = res.replies;
      this.render(false);
    } catch (err: any) {
      this.notify(err?.message || "加载帖子详情失败");
      await this.loadList();
    }
  }

  private render(loading = false, errorMsg = ""): void {
    this.closeDialogs();

    if (this.viewMode === "detail") {
      this.renderDetailShell(loading, errorMsg);
      return;
    }

    const boardTabs: Array<{ id: "all" | BbsBoard | "featured"; label: string }> = [
      { id: "all", label: "全部" },
      { id: "daily", label: "校园日常" },
      { id: "photo", label: "摄影相册" },
      { id: "notice", label: "公告与建议" },
      { id: "featured", label: "精华" },
    ];

    this.container.innerHTML = `
      <div class="nga-shell anim-page ${this.compact ? "compact" : ""}">
        <!-- Header Strip -->
        <div class="nga-page-head">
          <div class="nga-page-head-left">
            <h1 class="nga-page-title">校内 BBS</h1>
          </div>

          <div class="nga-page-head-actions">
            <button id="bbs-refresh" type="button" class="nga-icon-btn" title="刷新列表" aria-label="刷新列表">
              ${ICON_REFRESH}
            </button>
            <button id="bbs-new-post" type="button" class="nga-primary-btn">
              ${ICON_PEN}
              <span>发表新主题</span>
            </button>
            ${
              !this.compact && !this.hideHeaderBrand && this.onLogout
                ? `<button id="bbs-logout" type="button" class="nga-ghost-btn">退出</button>`
                : ""
            }
          </div>
        </div>

        <!-- Board Filter Tabs + Search Strip -->
        <div class="nga-toolbar">
          <div class="nga-tabs no-scrollbar" role="tablist" aria-label="版块切换">
            ${boardTabs
              .map(
                (t) => `
              <button
                type="button"
                role="tab"
                aria-selected="${this.activeBoard === t.id}"
                class="nga-tab ${this.activeBoard === t.id ? "active" : ""}"
                data-board="${t.id}"
              >${t.label}</button>
            `,
              )
              .join("")}
          </div>

          <form id="bbs-search-form" class="nga-search-form">
            <div class="nga-search-box">
              ${ICON_SEARCH}
              <input
                id="bbs-search-input"
                type="search"
                class="nga-search-input"
                placeholder="检索主题或作者…"
                value="${escapeHtml(this.searchQuery)}"
              />
            </div>
            ${
              this.searchQuery
                ? `<button id="bbs-search-clear" type="button" class="nga-clear-btn">清空</button>`
                : ""
            }
          </form>
        </div>

        <!-- Thread Table Surface -->
        <div class="nga-main">
          <div id="bbs-body" class="nga-body">
            ${loading ? `<div class="nga-empty-card">正在载入主题列表…</div>` : ""}
            ${errorMsg ? `<div class="ml-error-banner show">${escapeHtml(errorMsg)}</div>` : ""}
          </div>
        </div>
      </div>
    `;

    this.container.querySelector("#bbs-refresh")?.addEventListener("click", () => this.loadList());
    this.container.querySelector("#bbs-new-post")?.addEventListener("click", () => {
      if (this.activeBoard !== "all" && this.activeBoard !== "featured") {
        this.draftBoard = this.activeBoard;
      }
      this.openComposeModal();
    });
    this.container.querySelector("#bbs-logout")?.addEventListener("click", () => this.onLogout?.());

    this.container.querySelectorAll<HTMLButtonElement>(".nga-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeBoard = btn.dataset.board as "all" | BbsBoard | "featured";
        this.loadList();
      });
    });

    const searchForm = this.container.querySelector<HTMLFormElement>("#bbs-search-form");
    searchForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      this.searchQuery =
        this.container.querySelector<HTMLInputElement>("#bbs-search-input")?.value.trim() || "";
      this.loadList();
    });

    this.container.querySelector("#bbs-search-clear")?.addEventListener("click", () => {
      this.searchQuery = "";
      this.loadList();
    });

    if (loading || errorMsg) return;
    const bodyEl = this.container.querySelector<HTMLElement>("#bbs-body")!;
    this.renderThreadTable(bodyEl);
  }

  private renderThreadTable(bodyEl: HTMLElement): void {
    if (this.posts.length === 0) {
      bodyEl.innerHTML = `<div class="nga-empty-card">当前版块暂无符合条件的主题</div>`;
      return;
    }

    const card = document.createElement("div");
    card.className = "nga-table-card";

    const head = document.createElement("div");
    head.className = "nga-thead";
    head.innerHTML = `
      <div class="nga-col-rep">回复</div>
      <div class="nga-col-title">主题</div>
      <div class="nga-col-author">作者</div>
      <div class="nga-col-time">时间 / 赞</div>
    `;
    card.appendChild(head);

    const list = document.createElement("ul");
    list.className = "nga-thread-list";

    this.posts.forEach((post, idx) => {
      const row = document.createElement("li");
      row.className = `nga-row ${idx % 2 === 1 ? "alt" : ""} ${post.isPinned ? "pinned" : ""}`;

      const boardLabel = BOARD_LABELS[post.board] || post.board;
      const authorMain = post.isAnonymous ? "匿名同学" : post.authorName;
      const authorSub = !post.isAnonymous && post.authorCharName ? post.authorCharName : "";

      const imgMark =
        post.images.length > 0
          ? `<span class="nga-img-mark">[图${post.images.length > 1 ? `×${post.images.length}` : ""}]</span>`
          : "";

      row.innerHTML = `
        <div class="nga-col-rep">
          <span class="nga-rep-pill ${post.isPinned ? "is-pinned" : ""}">${post.replyCount}</span>
        </div>

        <div class="nga-col-title">
          <div class="nga-title-line">
            ${post.isPinned ? `<span class="nga-tag pin">置顶</span>` : ""}
            ${post.isFeatured ? `<span class="nga-tag feat">精华</span>` : ""}
            <button type="button" class="nga-board-link" data-filter-board="${escapeHtml(post.board)}">[${escapeHtml(boardLabel)}]</button>
            <button type="button" class="nga-subject-btn" data-open-id="${post.id}">${escapeHtml(post.title)}</button>
            ${imgMark}
          </div>

          <div class="nga-mobile-meta">
            <span class="nga-mobile-author">${escapeHtml(authorMain)}${
              authorSub ? ` · ${escapeHtml(authorSub)}` : ""
            } · ${formatTime(post.createdAt)}</span>
            <div class="nga-mobile-stats">
              <button type="button" class="nga-like-btn ${post.likedByMe ? "liked" : ""}" data-like-id="${post.id}">
                ${post.likedByMe ? "♥" : "♡"} ${post.likeCount}
              </button>
              <span class="nga-mobile-rep-pill ${post.isPinned ? "is-pinned" : ""}">${post.replyCount} 回复</span>
            </div>
          </div>
        </div>

        <div class="nga-col-author">
          <div class="nga-author-name">${escapeHtml(authorMain)}</div>
          ${authorSub ? `<div class="nga-author-sub">${escapeHtml(authorSub)}</div>` : ""}
        </div>

        <div class="nga-col-time">
          <div class="nga-time-val">${formatTime(post.createdAt)}</div>
          <button type="button" class="nga-like-btn ${post.likedByMe ? "liked" : ""}" data-like-id="${post.id}">
            ${post.likedByMe ? "♥" : "♡"} ${post.likeCount}
          </button>
        </div>
      `;

      row.addEventListener("click", (e) => {
        const target = e.target as HTMLElement;
        if (target.closest("[data-like-id]")) {
          e.stopPropagation();
          this.handleToggleLike(post);
          return;
        }
        const boardBtn = target.closest<HTMLElement>("[data-filter-board]");
        if (boardBtn) {
          e.stopPropagation();
          this.activeBoard = boardBtn.dataset.filterBoard as BbsBoard;
          this.loadList();
          return;
        }
        this.openDetail(post.id);
      });

      list.appendChild(row);
    });

    card.appendChild(list);

    const footer = document.createElement("div");
    footer.className = "nga-table-footer";
    footer.innerHTML = `<span>共 ${this.posts.length} 条主题</span>`;
    card.appendChild(footer);

    bodyEl.innerHTML = "";
    bodyEl.appendChild(card);
  }

  private async handleToggleLike(post: BbsPost): Promise<void> {
    try {
      const res = await toggleLikeBbsPost(post.id);
      post.likedByMe = res.liked;
      post.likeCount = res.likeCount;
      this.render(false);
    } catch (err: any) {
      this.notify(err?.message || "操作失败");
    }
  }

  private renderDetailShell(loading: boolean, errorMsg: string): void {
    const post = this.currentPost;
    this.container.innerHTML = `
      <div class="nga-shell anim-page ${this.compact ? "compact" : ""}">
        <!-- Top Breadcrumb Bar -->
        <div class="nga-detail-breadcrumb">
          <div class="nga-detail-crumb-left">
            <button id="bbs-back" type="button" class="nga-back-btn">
              ${ICON_BACK}
              <span>返回</span>
            </button>
            ${
              post
                ? `
              <div class="nga-detail-heading-wrap">
                <span class="nga-tag board-pill">[${escapeHtml(BOARD_LABELS[post.board] || post.board)}]</span>
                ${post.isPinned ? `<span class="nga-tag pin">置顶</span>` : ""}
                ${post.isFeatured ? `<span class="nga-tag feat">精华</span>` : ""}
                <h1 class="nga-detail-title">${escapeHtml(post.title)}</h1>
              </div>
            `
                : `<span class="nga-detail-loading-title">正在读取主题…</span>`
            }
          </div>

          ${
            post
              ? `
            <div class="nga-detail-crumb-right">
              <span class="nga-detail-count">${this.currentReplies.length} 回复</span>
              ${
                post.canModerate
                  ? `
                <button id="detail-pin" type="button" class="nga-mod-btn ${post.isPinned ? "active" : ""}">
                  ${post.isPinned ? "取消置顶" : "置顶"}
                </button>
                <button id="detail-feature" type="button" class="nga-mod-btn ${post.isFeatured ? "active" : ""}">
                  ${post.isFeatured ? "取消加精" : "加精"}
                </button>
              `
                  : ""
              }
              ${
                post.canDelete
                  ? `
                <button id="detail-del" type="button" class="nga-danger-btn">
                  ${ICON_TRASH}
                  <span>删除主题</span>
                </button>
              `
                  : ""
              }
            </div>
          `
              : ""
          }
        </div>

        <div class="nga-main">
          <div id="bbs-body" class="nga-body">
            ${loading ? `<div class="nga-empty-card">正在读取主题楼层…</div>` : ""}
            ${errorMsg ? `<div class="ml-error-banner show">${escapeHtml(errorMsg)}</div>` : ""}
          </div>
        </div>
      </div>
    `;

    this.container.querySelector("#bbs-back")?.addEventListener("click", () => this.loadList());

    if (post) {
      this.container.querySelector("#detail-pin")?.addEventListener("click", async () => {
        try {
          const res = await moderateBbsPost(post.id, { isPinned: !post.isPinned });
          post.isPinned = res.isPinned;
          this.render(false);
        } catch (err: any) {
          this.notify(err?.message || "操作失败");
        }
      });

      this.container.querySelector("#detail-feature")?.addEventListener("click", async () => {
        try {
          const res = await moderateBbsPost(post.id, { isFeatured: !post.isFeatured });
          post.isFeatured = res.isFeatured;
          this.notify(post.isFeatured ? "已加精" : "已取消加精");
          this.render(false);
        } catch (err: any) {
          this.notify(err?.message || "操作失败");
        }
      });

      this.container.querySelector("#detail-del")?.addEventListener("click", async () => {
        if (!window.confirm("确认删除该主题及全部楼层回复吗？此操作不可撤销。")) return;
        try {
          await deleteBbsPost(post.id);
          this.notify("已删除主题");
          await this.loadList();
        } catch (err: any) {
          this.notify(err?.message || "删除失败");
        }
      });
    }

    if (loading || errorMsg || !post) return;
    const bodyEl = this.container.querySelector<HTMLElement>("#bbs-body")!;
    this.renderThreadDetail(bodyEl, post, this.currentReplies);
  }

  private renderThreadDetail(bodyEl: HTMLElement, post: BbsPost, replies: BbsReply[]): void {
    const imagesHtml =
      post.images.length > 0
        ? `<div class="bbs-detail-images">${post.images
            .map(
              (u) =>
                `<img src="${escapeHtml(resolveAuthImageUrl(u))}" data-zoom-url="${escapeHtml(u)}" alt="主题附图" loading="lazy" />`,
            )
            .join("")}</div>`
        : "";

    const renderFloorArticle = (opts: {
      floorNum: number;
      authorName: string;
      authorCharName: string;
      authorAvatarUrl?: string;
      isAnonymous: boolean;
      isOp: boolean;
      createdAt: number;
      content: string;
      extraBodyHtml?: string;
      extraActionsHtml?: string;
      zebraAlt: boolean;
    }) => {
      const displayName = opts.isAnonymous ? "匿名同学" : opts.authorName;
      const roleSub = opts.isAnonymous
        ? "匿名发帖"
        : opts.authorCharName || "千歳桜学園成员";
      const avatarBg = opts.isAnonymous ? "#5c6878" : getAvatarColor(displayName);
      const avatarSrc = opts.isAnonymous ? "" : resolveAuthorAvatar(opts.authorAvatarUrl);
      const quoteExcerpt = opts.content
        .replace(/^>.*$/gm, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 72);

      return `
        <article class="nga-floor ${opts.zebraAlt ? "alt" : ""}" id="bbs-floor-${opts.floorNum}">
          <aside class="nga-floor-author">
            <div class="nga-floor-author-head">
              <span class="nga-floor-avatar" style="background:${avatarBg};">
                ${
                  avatarSrc
                    ? `<img class="avatar-photo-img" src="${escapeHtml(avatarSrc)}" alt="${escapeHtml(displayName)}" onerror="this.remove()" />`
                    : ""
                }
                <span class="avatar-letter-fallback">${escapeHtml(getInitialChar(displayName))}</span>
              </span>
              <div class="nga-floor-author-info">
                <div class="nga-floor-name-row">
                  <span class="nga-floor-name">${escapeHtml(displayName)}</span>
                  ${opts.isOp ? `<span class="nga-op-badge">楼主</span>` : ""}
                </div>
                <div class="nga-floor-char">${escapeHtml(roleSub)}</div>
              </div>
            </div>

            <span class="nga-floor-badge-sm">${opts.floorNum === 0 ? "#0" : `#${opts.floorNum}`}</span>

            <dl class="nga-floor-author-dl">
              <dt>楼层</dt>
              <dd>${opts.floorNum === 0 ? "主楼" : `第 ${opts.floorNum} 楼`}</dd>
              <dt>身份</dt>
              <dd>${opts.isAnonymous ? "匿名" : opts.isOp ? "楼主" : "成员"}</dd>
            </dl>
          </aside>

          <div class="nga-floor-content">
            <div class="nga-floor-meta">
              <div class="nga-floor-meta-left">
                <span class="nga-floor-badge">${opts.floorNum === 0 ? "#0 主楼" : `#${opts.floorNum}`}</span>
                <time class="nga-floor-time">${formatTime(opts.createdAt)}</time>
              </div>
              <div class="nga-floor-ops">
                <button
                  type="button"
                  class="nga-mini-link"
                  data-quote-floor="${opts.floorNum}"
                  data-quote-author="${escapeHtml(displayName)}"
                  data-quote-excerpt="${escapeHtml(quoteExcerpt || opts.content.slice(0, 72))}"
                >
                  ${ICON_QUOTE}
                  <span>引用</span>
                </button>
                ${opts.extraActionsHtml || ""}
              </div>
            </div>

            <div class="nga-floor-text">${renderFloorBodyHtml(opts.content)}</div>
            ${opts.extraBodyHtml || ""}
          </div>
        </article>
      `;
    };

    const opHtml = renderFloorArticle({
      floorNum: 0,
      authorName: post.authorName,
      authorCharName: post.authorCharName,
      authorAvatarUrl: post.authorAvatarUrl,
      isAnonymous: post.isAnonymous,
      isOp: true,
      createdAt: post.createdAt,
      content: post.content,
      extraBodyHtml: imagesHtml,
      extraActionsHtml: `
        <button id="detail-like" type="button" class="nga-mini-link ${post.likedByMe ? "active" : ""}">
          <span>${post.likedByMe ? "♥" : "♡"} ${post.likeCount}</span>
        </button>
      `,
      zebraAlt: false,
    });

    const repliesHtml = replies
      .map((rep, idx) => {
        const isOpReply =
          !post.isAnonymous &&
          !rep.isAnonymous &&
          rep.authorName === post.authorName;
        const repImgs =
          rep.images && rep.images.length > 0
            ? `<div class="bbs-detail-images">${rep.images
                .map(
                  (u) =>
                    `<img src="${escapeHtml(resolveAuthImageUrl(u))}" data-zoom-url="${escapeHtml(u)}" alt="回复附图" loading="lazy" />`,
                )
                .join("")}</div>`
            : "";

        return renderFloorArticle({
          floorNum: idx + 1,
          authorName: rep.authorName,
          authorCharName: rep.authorCharName,
          authorAvatarUrl: rep.authorAvatarUrl,
          isAnonymous: rep.isAnonymous,
          isOp: isOpReply,
          createdAt: rep.createdAt,
          content: rep.content,
          extraBodyHtml: repImgs,
          extraActionsHtml: rep.canDelete
            ? `<button type="button" data-del-reply="${rep.id}" class="nga-mini-link danger">${ICON_TRASH}<span>删除</span></button>`
            : "",
          zebraAlt: idx % 2 === 0,
        });
      })
      .join("");

    bodyEl.innerHTML = `
      <div class="nga-floors-card">
        ${opHtml}
        ${repliesHtml}
      </div>

      <!-- Quick Reply Card (Markdown + Emoji + Images) -->
      <section class="nga-reply-card">
        <div class="nga-reply-head">
          <h2 class="nga-reply-title">发表回复</h2>
          ${buildMdToolbarHtml("bbs-reply", true)}
        </div>

        <form id="reply-form" class="nga-reply-form">
          <textarea
            id="reply-content"
            class="bbs-textarea"
            rows="4"
            maxlength="2000"
            placeholder="输入你的回复内容（支持 Markdown 语法、Emoji 与粘贴图片）…"
            required
          ></textarea>

          ${buildEmojiDrawerHtml("bbs-reply")}

          <div class="bbs-upload-grid" id="reply-images"></div>

          <div class="bbs-compose-tools">
            <div class="bbs-compose-tool-btns">
              <label class="nga-ghost-btn bbs-file-label">
                ${ICON_IMAGE}
                <span>插入图片</span>
                <input
                  id="reply-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  hidden
                />
              </label>
              <button type="button" id="reply-from-album" class="nga-ghost-btn">相册选图</button>
              <span id="reply-upload-status" class="bbs-upload-status"></span>
            </div>

            <label class="bbs-check-label">
              <input id="reply-anon" type="checkbox" />
              <span>匿名回复</span>
            </label>
          </div>

          <div id="reply-album-drawer" class="bbs-album-drawer" hidden></div>
          <div id="reply-error" class="ml-error-banner"></div>

          <div class="nga-reply-footer">
            <span></span>
            <button type="submit" id="reply-submit" class="nga-primary-btn">发表回复</button>
          </div>
        </form>
      </section>
    `;

    bodyEl.querySelectorAll<HTMLImageElement>("[data-zoom-url]").forEach((img) => {
      img.addEventListener("click", () => this.openLightbox(img.dataset.zoomUrl!));
    });

    bodyEl
      .querySelector("#detail-like")
      ?.addEventListener("click", () => this.handleToggleLike(post));

    const replyTa = bodyEl.querySelector<HTMLTextAreaElement>("#reply-content")!;
    bindMdToolbar(bodyEl, "bbs-reply", replyTa);

    const replyImages: string[] = [];
    const replyImagesEl = bodyEl.querySelector<HTMLElement>("#reply-images")!;
    const replyFileEl = bodyEl.querySelector<HTMLInputElement>("#reply-file")!;
    const replyStatusEl = bodyEl.querySelector<HTMLElement>("#reply-upload-status")!;
    const replyAlbumDrawer = bodyEl.querySelector<HTMLElement>("#reply-album-drawer")!;
    const replyErr = bodyEl.querySelector<HTMLElement>("#reply-error")!;

    const renderReplyUploadedTiles = () => {
      replyImagesEl.innerHTML = "";
      replyImages.forEach((url, idx) => {
        const tile = document.createElement("div");
        tile.className = "bbs-upload-tile";
        tile.innerHTML = `
          <img src="${escapeHtml(resolveAuthImageUrl(url))}" alt="回复附图" />
          <button type="button" class="bbs-upload-remove" title="移除" aria-label="移除图片">×</button>
        `;
        tile.querySelector("button")!.addEventListener("click", () => {
          replyImages.splice(idx, 1);
          renderReplyUploadedTiles();
        });
        replyImagesEl.appendChild(tile);
      });
    };

    const uploadReplySources = async (sources: Array<File | string>) => {
      const remain = 4 - replyImages.length;
      if (remain <= 0) {
        this.notify("单条回复最多上传 4 张图片");
        return;
      }
      const batch = sources.slice(0, remain);
      replyStatusEl.textContent = `上传中 (0/${batch.length})`;
      let done = 0;
      for (const src of batch) {
        try {
          const uploaded = await uploadImageToHost(src);
          replyImages.push(uploaded.url);
          done += 1;
          replyStatusEl.textContent = `已上传 (${done}/${batch.length})`;
          renderReplyUploadedTiles();
        } catch (err: any) {
          replyErr.textContent = err?.message || "图片上传失败";
          replyErr.classList.add("show");
        }
      }
      replyStatusEl.textContent = done > 0 ? `已上传 ${done} 张` : "";
    };

    replyFileEl.addEventListener("change", () => {
      if (replyFileEl.files && replyFileEl.files.length > 0) {
        void uploadReplySources(Array.from(replyFileEl.files));
        replyFileEl.value = "";
      }
    });

    replyTa.addEventListener("paste", (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void uploadReplySources(files);
      }
    });

    bodyEl.querySelector("#reply-from-album")!.addEventListener("click", async () => {
      if (!replyAlbumDrawer.hidden) {
        replyAlbumDrawer.hidden = true;
        return;
      }
      replyAlbumDrawer.hidden = false;
      replyAlbumDrawer.innerHTML = `<div class="bbs-album-msg">读取本地相册中…</div>`;
      const photos = await listAlbumPhotos();
      if (photos.length === 0) {
        replyAlbumDrawer.innerHTML = `<div class="bbs-album-msg">相册为空</div>`;
        return;
      }
      replyAlbumDrawer.innerHTML = `<div class="bbs-upload-grid" id="reply-album-pick-grid"></div>`;
      const pickGrid = replyAlbumDrawer.querySelector<HTMLElement>("#reply-album-pick-grid")!;
      for (const p of photos.slice(0, 18)) {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "bbs-upload-tile bbs-album-pick-tile";
        tile.innerHTML = `<img src="${p.thumbUrl}" alt="选择相册照片" />`;
        tile.addEventListener("click", async () => {
          await uploadReplySources([p.dataUrl]);
          replyAlbumDrawer.hidden = true;
        });
        pickGrid.appendChild(tile);
      }
    });

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-quote-floor]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const floor = btn.dataset.quoteFloor || "0";
        const author = btn.dataset.quoteAuthor || "同学";
        const excerpt = (btn.dataset.quoteExcerpt || "").trim();
        const quotePrefix = `> 引用 #${floor} ${author}：${excerpt}\n\n`;
        const current = replyTa.value;
        replyTa.value = current ? `${quotePrefix}${current}` : quotePrefix;
        replyTa.focus();
        replyTa.setSelectionRange(replyTa.value.length, replyTa.value.length);
        replyTa.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-del-reply]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!window.confirm("确认删除该楼层回复吗？")) return;
        try {
          await deleteBbsReply(Number(btn.dataset.delReply));
          await this.openDetail(post.id);
        } catch (err: any) {
          this.notify(err?.message || "删除回复失败");
        }
      });
    });

    const replyForm = bodyEl.querySelector<HTMLFormElement>("#reply-form")!;
    replyForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      replyErr.classList.remove("show");
      const anon = bodyEl.querySelector<HTMLInputElement>("#reply-anon")!.checked;
      const submitBtn = bodyEl.querySelector<HTMLButtonElement>("#reply-submit")!;
      const text = replyTa.value.trim();
      if (!text) {
        replyErr.textContent = "请输入回复内容";
        replyErr.classList.add("show");
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = "发送中…";
      try {
        await createBbsReply(post.id, {
          content: text,
          isAnonymous: anon,
          images: [...replyImages],
        });
        await this.openDetail(post.id);
      } catch (err: any) {
        replyErr.textContent = err?.message || "回复失败";
        replyErr.classList.add("show");
        submitBtn.disabled = false;
        submitBtn.textContent = "发表回复";
      }
    });
  }

  private openComposeModal(): void {
    if (this.activeComposeDialog) {
      if (this.activeComposeDialog.open) this.activeComposeDialog.close();
      this.activeComposeDialog.remove();
    }

    const dialog = document.createElement("dialog");
    dialog.className = "bbs-compose-dialog";
    dialog.setAttribute("closedby", "any");
    dialog.setAttribute("aria-labelledby", "bbs-compose-heading");
    dialog.innerHTML = `
      <div class="bbs-modal-panel anim-page">
        <div class="bbs-modal-head">
          <h1 id="bbs-compose-heading" class="bbs-modal-title">发表新主题</h1>
          <button type="button" id="compose-close-x" class="bbs-modal-close" aria-label="关闭发帖窗口">
            ${ICON_CLOSE}
          </button>
        </div>

        <form id="post-form" class="bbs-modal-body">
          <div class="bbs-modal-row-top">
            <div class="bbs-field">
              <label for="compose-board">所属版块</label>
              <select id="compose-board" class="bbs-select">
                <option value="daily" ${this.draftBoard === "daily" ? "selected" : ""}>校园日常</option>
                <option value="photo" ${this.draftBoard === "photo" ? "selected" : ""}>摄影相册</option>
                <option value="notice" ${this.draftBoard === "notice" ? "selected" : ""}>公告与建议</option>
              </select>
            </div>

            <div class="bbs-field">
              <label for="compose-title">主题标题</label>
              <input
                id="compose-title"
                class="bbs-input"
                type="text"
                maxlength="80"
                placeholder="简明扼要地写出主题标题"
                value="${escapeHtml(this.draftTitle)}"
                autofocus
                required
              />
            </div>
          </div>

          <div class="bbs-field">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
              <label for="compose-content" style="margin:0;">正文内容</label>
              ${buildMdToolbarHtml("bbs-compose", true)}
            </div>
            <textarea
              id="compose-content"
              class="bbs-textarea bbs-compose-textarea"
              rows="6"
              maxlength="5000"
              placeholder="支持 Markdown 语法、Emoji 与直接粘贴剪贴板图片…"
              required
            >${escapeHtml(this.draftContent)}</textarea>
          </div>

          ${buildEmojiDrawerHtml("bbs-compose")}

          <div class="bbs-upload-grid" id="compose-images"></div>

          <div class="bbs-compose-tools">
            <div class="bbs-compose-tool-btns">
              <label class="nga-ghost-btn bbs-file-label">
                ${ICON_IMAGE}
                <span>上传图片</span>
                <input
                  id="compose-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  hidden
                />
              </label>
              <button type="button" id="compose-from-album" class="nga-ghost-btn">相册选图</button>
              <span id="upload-status" class="bbs-upload-status"></span>
            </div>

            <label class="bbs-check-label">
              <input id="compose-anon" type="checkbox" ${this.draftAnonymous ? "checked" : ""} />
              <span>匿名发帖</span>
            </label>
          </div>

          <div id="album-picker-drawer" class="bbs-album-drawer" hidden></div>
          <div id="compose-error" role="alert" class="ml-error-banner"></div>

          <div class="bbs-modal-footer">
            <button type="button" id="compose-cancel" class="nga-ghost-btn">取消</button>
            <button type="submit" id="compose-submit" class="nga-primary-btn">发布主题</button>
          </div>
        </form>
      </div>
    `;

    attachDialogLightDismiss(dialog);

    const boardEl = dialog.querySelector<HTMLSelectElement>("#compose-board")!;
    const titleEl = dialog.querySelector<HTMLInputElement>("#compose-title")!;
    const contentEl = dialog.querySelector<HTMLTextAreaElement>("#compose-content")!;
    const anonEl = dialog.querySelector<HTMLInputElement>("#compose-anon")!;
    const fileEl = dialog.querySelector<HTMLInputElement>("#compose-file")!;
    const statusEl = dialog.querySelector<HTMLElement>("#upload-status")!;
    const imagesEl = dialog.querySelector<HTMLElement>("#compose-images")!;
    const errEl = dialog.querySelector<HTMLElement>("#compose-error")!;
    const albumDrawer = dialog.querySelector<HTMLElement>("#album-picker-drawer")!;

    bindMdToolbar(dialog, "bbs-compose", contentEl);

    const syncDraft = () => {
      this.draftBoard = boardEl.value as BbsBoard;
      this.draftTitle = titleEl.value;
      this.draftContent = contentEl.value;
      this.draftAnonymous = anonEl.checked;
    };

    const renderUploadedTiles = () => {
      imagesEl.innerHTML = "";
      this.draftImages.forEach((url, idx) => {
        const tile = document.createElement("div");
        tile.className = "bbs-upload-tile";
        tile.innerHTML = `
          <img src="${escapeHtml(resolveAuthImageUrl(url))}" alt="已上传附件" />
          <button type="button" class="bbs-upload-remove" title="移除" aria-label="移除图片">×</button>
        `;
        tile.querySelector("button")!.addEventListener("click", () => {
          this.draftImages.splice(idx, 1);
          renderUploadedTiles();
        });
        imagesEl.appendChild(tile);
      });
    };
    renderUploadedTiles();

    const uploadSources = async (sources: Array<File | string>) => {
      const remain = 9 - this.draftImages.length;
      if (remain <= 0) {
        this.notify("最多上传 9 张图片");
        return;
      }
      const batch = sources.slice(0, remain);
      statusEl.textContent = `上传中 (0/${batch.length})`;
      let done = 0;
      for (const src of batch) {
        try {
          const uploaded = await uploadImageToHost(src);
          this.draftImages.push(uploaded.url);
          done += 1;
          statusEl.textContent = `已上传 (${done}/${batch.length})`;
          renderUploadedTiles();
        } catch (err: any) {
          errEl.textContent = err?.message || "图片上传失败";
          errEl.classList.add("show");
        }
      }
      statusEl.textContent = done > 0 ? `已上传 ${done} 张` : "";
    };

    fileEl.addEventListener("change", () => {
      if (fileEl.files && fileEl.files.length > 0) {
        uploadSources(Array.from(fileEl.files));
        fileEl.value = "";
      }
    });

    contentEl.addEventListener("paste", (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        uploadSources(files);
      }
    });

    dialog.querySelector("#compose-from-album")!.addEventListener("click", async () => {
      if (!albumDrawer.hidden) {
        albumDrawer.hidden = true;
        return;
      }
      albumDrawer.hidden = false;
      albumDrawer.innerHTML = `<div class="bbs-album-msg">读取本地相册中…</div>`;
      const photos = await listAlbumPhotos();
      if (photos.length === 0) {
        albumDrawer.innerHTML = `<div class="bbs-album-msg">相册为空</div>`;
        return;
      }
      albumDrawer.innerHTML = `<div class="bbs-upload-grid" id="album-pick-grid"></div>`;
      const pickGrid = albumDrawer.querySelector<HTMLElement>("#album-pick-grid")!;
      for (const p of photos.slice(0, 18)) {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "bbs-upload-tile bbs-album-pick-tile";
        tile.innerHTML = `<img src="${p.thumbUrl}" alt="选择相册照片" />`;
        tile.addEventListener("click", async () => {
          await uploadSources([p.dataUrl]);
          albumDrawer.hidden = true;
        });
        pickGrid.appendChild(tile);
      }
    });

    const closeModal = () => {
      syncDraft();
      if (dialog.open) dialog.close();
    };

    dialog.querySelector("#compose-close-x")!.addEventListener("click", closeModal);
    dialog.querySelector("#compose-cancel")!.addEventListener("click", closeModal);
    dialog.addEventListener("close", () => {
      syncDraft();
      dialog.remove();
      if (this.activeComposeDialog === dialog) {
        this.activeComposeDialog = null;
      }
    });

    const postForm = dialog.querySelector<HTMLFormElement>("#post-form")!;
    postForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      syncDraft();
      errEl.classList.remove("show");
      const title = this.draftTitle.trim();
      const content = this.draftContent.trim();
      if (title.length < 2) {
        errEl.textContent = "标题至少需要 2 个字符";
        errEl.classList.add("show");
        return;
      }
      if (content.length < 2) {
        errEl.textContent = "正文至少需要 2 个字符";
        errEl.classList.add("show");
        return;
      }
      const submitBtn = dialog.querySelector<HTMLButtonElement>("#compose-submit")!;
      submitBtn.disabled = true;
      submitBtn.textContent = "发布中…";
      try {
        const res = await createBbsPost({
          board: this.draftBoard,
          title,
          content,
          images: this.draftImages,
          isAnonymous: this.draftAnonymous,
        });
        this.draftTitle = "";
        this.draftContent = "";
        this.draftImages = [];
        this.draftAnonymous = false;
        if (dialog.open) dialog.close();
        this.notify("发布成功");
        await this.openDetail(res.post.id);
      } catch (err: any) {
        errEl.textContent = err?.message || "发布失败";
        errEl.classList.add("show");
        submitBtn.disabled = false;
        submitBtn.textContent = "发布主题";
      }
    });

    this.container.appendChild(dialog);
    this.activeComposeDialog = dialog;
    dialog.showModal();
  }
}
