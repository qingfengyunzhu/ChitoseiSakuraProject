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

export interface BbsViewOptions {
  container: HTMLElement;
  compact?: boolean;
  hideHeaderBrand?: boolean;
  initialComposeImages?: string[];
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

/**
 * Classic NGA-inspired Traditional Forum UI:
 * - Dense alternating-row thread table (Reply Count | Board/Tags + Title | Author | Time/Likes)
 * - Numbered floor-based thread reader (0L / 1L / 2L...)
 * - Works seamlessly in both Web Portal and In-Game Phone (compact responsive mode)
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
  private viewMode: "list" | "detail" | "compose" = "list";
  private currentPost: BbsPost | null = null;
  private currentReplies: BbsReply[] = [];

  private draftBoard: BbsBoard = "daily";
  private draftTitle = "";
  private draftContent = "";
  private draftAnonymous = false;
  private draftImages: string[] = [];

  constructor(opts: BbsViewOptions) {
    this.container = opts.container;
    this.compact = Boolean(opts.compact);
    this.hideHeaderBrand = Boolean(opts.hideHeaderBrand);
    this.onLogout = opts.onLogout;
    this.onToast = opts.onToast;

    if (opts.initialComposeImages && opts.initialComposeImages.length > 0) {
      this.draftBoard = "photo";
      this.draftImages = [...opts.initialComposeImages];
      this.viewMode = "compose";
      this.render();
    } else {
      this.loadList();
    }
  }

  openComposeWithImages(imageUrls: string[], board: BbsBoard = "photo"): void {
    this.draftBoard = board;
    this.draftImages = [...imageUrls];
    this.viewMode = "compose";
    this.render();
  }

  private notify(msg: string): void {
    if (this.onToast) {
      this.onToast(msg);
    } else {
      console.info("[BBS]", msg);
    }
  }

  private openLightbox(imgUrl: string): void {
    const box = document.createElement("div");
    box.className = "bbs-lightbox";
    box.innerHTML = `<img src="${escapeHtml(resolveAuthImageUrl(imgUrl))}" alt="大图预览" />`;
    box.onclick = () => box.remove();
    document.body.appendChild(box);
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
      this.notify(err.message || "加载帖子列表失败");
      this.render(false, err.message || "加载失败");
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
      this.notify(err.message || "加载帖子详情失败");
      await this.loadList();
    }
  }

  private render(loading = false, errorMsg = ""): void {
    this.container.innerHTML = `
      <div class="nga-shell ${this.compact ? "compact" : ""}">
        <div class="nga-bar">
          <div class="nga-bar-left">
            ${
              !this.hideHeaderBrand
                ? `<span class="nga-title">BBS</span>`
                : ""
            }
            ${
              this.viewMode === "list"
                ? `
              <div class="nga-tabs">
                <button class="nga-tab ${this.activeBoard === "all" ? "active" : ""}" data-board="all">全部</button>
                <button class="nga-tab ${this.activeBoard === "daily" ? "active" : ""}" data-board="daily">校园日常</button>
                <button class="nga-tab ${this.activeBoard === "photo" ? "active" : ""}" data-board="photo">摄影相册</button>
                <button class="nga-tab ${this.activeBoard === "notice" ? "active" : ""}" data-board="notice">公告建议</button>
                <button class="nga-tab ${this.activeBoard === "featured" ? "active" : ""}" data-board="featured">精华</button>
              </div>
            `
                : `<button id="bbs-back" class="btn btn-ghost btn-sm">◂ 返回版面</button>`
            }
          </div>

          <div class="nga-bar-right">
            ${
              this.viewMode === "list"
                ? `
              <form id="bbs-search-form" class="nga-search">
                <input id="bbs-search-input" class="input" type="text" placeholder="搜索主题..." value="${escapeHtml(this.searchQuery)}" />
              </form>
              <button id="bbs-refresh" class="btn btn-ghost btn-sm">刷新</button>
            `
                : ""
            }
            ${
              this.viewMode !== "compose"
                ? `<button id="bbs-new-post" class="btn btn-primary btn-sm" style="width:auto;">发新帖</button>`
                : ""
            }
            ${
              !this.compact && !this.hideHeaderBrand && this.onLogout
                ? `<button id="bbs-logout" class="btn btn-ghost btn-sm">退出</button>`
                : ""
            }
          </div>
        </div>

        <div class="nga-main">
          <div class="nga-wrap" id="bbs-body">
            ${loading ? `<div class="nga-empty">加载中...</div>` : ""}
            ${errorMsg ? `<div class="error-box show">${escapeHtml(errorMsg)}</div>` : ""}
          </div>
        </div>
      </div>
    `;

    this.container.querySelector("#bbs-back")?.addEventListener("click", () => this.loadList());
    this.container.querySelector("#bbs-refresh")?.addEventListener("click", () => this.loadList());
    this.container.querySelector("#bbs-new-post")?.addEventListener("click", () => {
      this.viewMode = "compose";
      this.render();
    });
    this.container.querySelector("#bbs-logout")?.addEventListener("click", () => this.onLogout?.());

    this.container.querySelectorAll<HTMLButtonElement>(".nga-tab").forEach((btn) => {
      btn.onclick = () => {
        this.activeBoard = btn.dataset.board as any;
        this.loadList();
      };
    });

    const searchForm = this.container.querySelector<HTMLFormElement>("#bbs-search-form");
    if (searchForm) {
      searchForm.onsubmit = (e) => {
        e.preventDefault();
        this.searchQuery = (
          this.container.querySelector("#bbs-search-input") as HTMLInputElement
        ).value.trim();
        this.loadList();
      };
    }

    if (loading) return;
    const bodyEl = this.container.querySelector<HTMLElement>("#bbs-body")!;
    if (this.viewMode === "list") {
      this.renderThreadTable(bodyEl);
    } else if (this.viewMode === "detail" && this.currentPost) {
      this.renderThreadDetail(bodyEl, this.currentPost, this.currentReplies);
    } else if (this.viewMode === "compose") {
      this.renderComposer(bodyEl);
    }
  }

  private renderThreadTable(bodyEl: HTMLElement): void {
    if (this.posts.length === 0) {
      bodyEl.innerHTML = `<div class="nga-empty">暂无主题</div>`;
      return;
    }

    const table = document.createElement("div");
    table.className = "nga-table";

    if (!this.compact) {
      const head = document.createElement("div");
      head.className = "nga-row nga-thead";
      head.innerHTML = `
        <div class="nga-col-rep">回复</div>
        <div class="nga-col-title">主题</div>
        <div class="nga-col-author">作者</div>
        <div class="nga-col-time">时间 / 赞</div>
      `;
      table.appendChild(head);
    }

    this.posts.forEach((post, idx) => {
      const row = document.createElement("div");
      row.className = `nga-row ${idx % 2 === 1 ? "alt" : ""} ${post.isPinned ? "pinned" : ""}`;

      const tags: string[] = [];
      if (post.isPinned) tags.push(`<span class="nga-tag pin">置顶</span>`);
      if (post.isFeatured) tags.push(`<span class="nga-tag feat">精</span>`);
      tags.push(
        `<span class="nga-tag board">[${escapeHtml(BOARD_LABELS[post.board] || post.board)}]</span>`,
      );
      const imgMark =
        post.images.length > 0
          ? `<span class="nga-img-mark">[图${post.images.length > 1 ? `×${post.images.length}` : ""}]</span>`
          : "";
      const authorLabel = post.isAnonymous
        ? "匿名同学"
        : post.authorCharName
          ? `${post.authorName} · ${post.authorCharName}`
          : post.authorName;

      if (this.compact) {
        row.innerHTML = `
          <div class="nga-col-rep"><span class="nga-rep-num">${post.replyCount}</span></div>
          <div class="nga-col-title">
            <div class="nga-title-line">${tags.join("")}<span class="nga-subject">${escapeHtml(post.title)}</span>${imgMark}</div>
            <div class="nga-compact-meta">
              <span>${escapeHtml(authorLabel)}</span>
              <span>${formatTime(post.createdAt)} · ♥ ${post.likeCount}</span>
            </div>
          </div>
        `;
      } else {
        row.innerHTML = `
          <div class="nga-col-rep"><span class="nga-rep-num">${post.replyCount}</span></div>
          <div class="nga-col-title">
            <div class="nga-title-line">${tags.join("")}<span class="nga-subject">${escapeHtml(post.title)}</span>${imgMark}</div>
          </div>
          <div class="nga-col-author">
            <div class="nga-author-name">${escapeHtml(post.isAnonymous ? "千岁樱匿名同学" : post.authorName)}</div>
            ${
              !post.isAnonymous && post.authorCharName
                ? `<div class="nga-author-sub">${escapeHtml(post.authorCharName)}</div>`
                : ""
            }
          </div>
          <div class="nga-col-time">
            <div>${formatTime(post.createdAt)}</div>
            <div class="nga-like-cell ${post.likedByMe ? "liked" : ""}" data-like-id="${post.id}">
              ${post.likedByMe ? "♥" : "♡"} ${post.likeCount}
            </div>
          </div>
        `;
      }

      row.onclick = (e) => {
        const likeTarget = (e.target as HTMLElement).closest("[data-like-id]");
        if (likeTarget) {
          e.stopPropagation();
          this.handleToggleLike(post);
          return;
        }
        this.openDetail(post.id);
      };
      table.appendChild(row);
    });

    bodyEl.innerHTML = "";
    bodyEl.appendChild(table);
  }

  private async handleToggleLike(post: BbsPost): Promise<void> {
    try {
      const res = await toggleLikeBbsPost(post.id);
      post.likedByMe = res.liked;
      post.likeCount = res.likeCount;
      this.render(false);
    } catch (err: any) {
      this.notify(err.message || "操作失败");
    }
  }

  private renderThreadDetail(
    bodyEl: HTMLElement,
    post: BbsPost,
    replies: BbsReply[],
  ): void {
    const imagesHtml =
      post.images.length > 0
        ? `<div class="bbs-detail-images">${post.images
            .map(
              (u) =>
                `<img src="${escapeHtml(resolveAuthImageUrl(u))}" data-zoom-url="${escapeHtml(u)}" alt="附件" />`,
            )
            .join("")}</div>`
        : "";

    const floorsHtml = replies
      .map(
        (rep, i) => `
      <div class="nga-floor ${i % 2 === 0 ? "alt" : ""}">
        <div class="nga-floor-author">
          <div class="nga-floor-name">${escapeHtml(rep.authorName)}</div>
          ${
            !rep.isAnonymous && rep.authorCharName
              ? `<div class="nga-floor-char">${escapeHtml(rep.authorCharName)}</div>`
              : rep.isAnonymous
                ? `<div class="nga-floor-char">匿名</div>`
                : ""
          }
        </div>
        <div class="nga-floor-content">
          <div class="nga-floor-meta">
            <span>#${i + 1} · ${formatTime(rep.createdAt)}</span>
            ${
              rep.canDelete
                ? `<button data-del-reply="${rep.id}" class="nga-mini-link">删除</button>`
                : ""
            }
          </div>
          <div class="nga-floor-text">${escapeHtml(rep.content)}</div>
        </div>
      </div>
    `,
      )
      .join("");

    bodyEl.innerHTML = `
      <div class="nga-thread-header">
        <span class="nga-tag board">[${escapeHtml(BOARD_LABELS[post.board] || post.board)}]</span>
        ${post.isPinned ? `<span class="nga-tag pin">置顶</span>` : ""}
        ${post.isFeatured ? `<span class="nga-tag feat">精</span>` : ""}
        <h2 class="nga-thread-title">${escapeHtml(post.title)}</h2>
      </div>

      <div class="nga-floors">
        <!-- 0L Main Post -->
        <div class="nga-floor main-floor">
          <div class="nga-floor-author">
            <div class="nga-floor-name">${escapeHtml(post.authorName)}</div>
            ${
              !post.isAnonymous && post.authorCharName
                ? `<div class="nga-floor-char">${escapeHtml(post.authorCharName)}</div>`
                : post.isAnonymous
                  ? `<div class="nga-floor-char">匿名</div>`
                  : ""
            }
          </div>
          <div class="nga-floor-content">
            <div class="nga-floor-meta">
              <span>#0 楼主 · ${formatTime(post.createdAt)}</span>
              <div class="nga-floor-ops">
                <button id="detail-like" class="nga-mini-link ${post.likedByMe ? "active" : ""}">
                  ${post.likedByMe ? "♥" : "♡"} ${post.likeCount}
                </button>
                ${
                  post.canModerate
                    ? `
                  <button id="detail-pin" class="nga-mini-link">${post.isPinned ? "取消置顶" : "置顶"}</button>
                  <button id="detail-feature" class="nga-mini-link">${post.isFeatured ? "取消加精" : "加精"}</button>
                `
                    : ""
                }
                ${
                  post.canDelete
                    ? `<button id="detail-del" class="nga-mini-link danger">删除</button>`
                    : ""
                }
              </div>
            </div>
            <div class="nga-floor-text">${escapeHtml(post.content)}</div>
            ${imagesHtml}
          </div>
        </div>

        ${floorsHtml}
      </div>

      <form id="reply-form" class="nga-reply-box">
        <textarea id="reply-content" class="bbs-textarea" style="min-height:72px;" maxlength="2000" placeholder="回复主题..." required></textarea>
        <div class="bbs-check-row">
          <label class="bbs-check-label">
            <input id="reply-anon" type="checkbox" />
            <span>匿名回复</span>
          </label>
          <button type="submit" id="reply-submit" class="btn btn-primary btn-sm" style="width:auto;">回复</button>
        </div>
      </form>
    `;

    bodyEl.querySelectorAll<HTMLImageElement>("[data-zoom-url]").forEach((img) => {
      img.onclick = () => this.openLightbox(img.dataset.zoomUrl!);
    });

    bodyEl.querySelector("#detail-like")!.addEventListener("click", () => this.handleToggleLike(post));
    bodyEl.querySelector("#detail-pin")?.addEventListener("click", async () => {
      const res = await moderateBbsPost(post.id, { isPinned: !post.isPinned });
      post.isPinned = res.isPinned;
      this.render(false);
    });
    bodyEl.querySelector("#detail-feature")?.addEventListener("click", async () => {
      const res = await moderateBbsPost(post.id, { isFeatured: !post.isFeatured });
      post.isFeatured = res.isFeatured;
      this.notify(post.isFeatured ? "已加精" : "已取消加精");
      this.render(false);
    });
    bodyEl.querySelector("#detail-del")?.addEventListener("click", async () => {
      if (!confirm("确定删除这篇主题吗？")) return;
      await deleteBbsPost(post.id);
      this.notify("已删除");
      await this.loadList();
    });

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-del-reply]").forEach((btn) => {
      btn.onclick = async () => {
        await deleteBbsReply(Number(btn.dataset.delReply));
        await this.openDetail(post.id);
      };
    });

    const replyForm = bodyEl.querySelector<HTMLFormElement>("#reply-form")!;
    replyForm.onsubmit = async (e) => {
      e.preventDefault();
      const ta = bodyEl.querySelector<HTMLTextAreaElement>("#reply-content")!;
      const anon = (bodyEl.querySelector<HTMLInputElement>("#reply-anon")!).checked;
      const submitBtn = bodyEl.querySelector<HTMLButtonElement>("#reply-submit")!;
      const text = ta.value.trim();
      if (!text) return;
      submitBtn.disabled = true;
      try {
        await createBbsReply(post.id, { content: text, isAnonymous: anon });
        await this.openDetail(post.id);
      } catch (err: any) {
        this.notify(err.message || "回复失败");
        submitBtn.disabled = false;
      }
    };
  }

  private renderComposer(bodyEl: HTMLElement): void {
    bodyEl.innerHTML = `
      <form id="post-form" class="bbs-composer">
        <div id="compose-error" class="error-box"></div>

        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <select id="compose-board" class="select-compact" style="max-width:140px;">
            <option value="daily" ${this.draftBoard === "daily" ? "selected" : ""}>校园日常</option>
            <option value="photo" ${this.draftBoard === "photo" ? "selected" : ""}>摄影相册</option>
            <option value="notice" ${this.draftBoard === "notice" ? "selected" : ""}>公告建议</option>
          </select>
          <input id="compose-title" class="input" style="flex:1; min-width:160px;" maxlength="80" placeholder="标题" value="${escapeHtml(this.draftTitle)}" required />
        </div>

        <textarea id="compose-content" class="bbs-textarea" style="min-height:140px;" maxlength="5000" placeholder="正文（支持粘贴图片）" required>${escapeHtml(this.draftContent)}</textarea>

        <div class="bbs-upload-grid" id="compose-images"></div>

        <div class="bbs-check-row">
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <label class="btn btn-ghost btn-sm" style="cursor:pointer;">
              <span>上传图片</span>
              <input id="compose-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple style="display:none;" />
            </label>
            <button type="button" id="compose-from-album" class="btn btn-ghost btn-sm">相册选图</button>
            <span id="upload-status" style="font-size:11px; color:var(--primary);"></span>
          </div>

          <label class="bbs-check-label">
            <input id="compose-anon" type="checkbox" ${this.draftAnonymous ? "checked" : ""} />
            <span>匿名</span>
          </label>
        </div>

        <div id="album-picker-drawer" style="display:none; padding:10px; background:var(--sidebar); border:1px solid var(--border); border-radius:4px;"></div>

        <div style="display:flex; gap:8px; justify-content:flex-end;">
          <button type="button" id="compose-cancel" class="btn btn-ghost btn-sm">取消</button>
          <button type="submit" id="compose-submit" class="btn btn-primary btn-sm" style="width:auto; min-width:92px;">发布</button>
        </div>
      </form>
    `;

    const boardEl = bodyEl.querySelector<HTMLSelectElement>("#compose-board")!;
    const titleEl = bodyEl.querySelector<HTMLInputElement>("#compose-title")!;
    const contentEl = bodyEl.querySelector<HTMLTextAreaElement>("#compose-content")!;
    const anonEl = bodyEl.querySelector<HTMLInputElement>("#compose-anon")!;
    const fileEl = bodyEl.querySelector<HTMLInputElement>("#compose-file")!;
    const statusEl = bodyEl.querySelector<HTMLElement>("#upload-status")!;
    const imagesEl = bodyEl.querySelector<HTMLElement>("#compose-images")!;
    const errEl = bodyEl.querySelector<HTMLElement>("#compose-error")!;
    const albumDrawer = bodyEl.querySelector<HTMLElement>("#album-picker-drawer")!;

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
          <img src="${escapeHtml(resolveAuthImageUrl(url))}" alt="已上传" />
          <button type="button" class="bbs-upload-remove" title="移除">×</button>
        `;
        tile.querySelector("button")!.onclick = () => {
          this.draftImages.splice(idx, 1);
          renderUploadedTiles();
        };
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
          errEl.textContent = err.message || "图片上传失败";
          errEl.classList.add("show");
        }
      }
      statusEl.textContent = done > 0 ? `已上传 ${done} 张` : "";
    };

    fileEl.onchange = () => {
      if (fileEl.files && fileEl.files.length > 0) {
        uploadSources(Array.from(fileEl.files));
        fileEl.value = "";
      }
    };

    contentEl.onpaste = (e) => {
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
    };

    bodyEl.querySelector("#compose-from-album")!.addEventListener("click", async () => {
      if (albumDrawer.style.display === "block") {
        albumDrawer.style.display = "none";
        return;
      }
      albumDrawer.style.display = "block";
      albumDrawer.innerHTML = `<div style="font-size:12px; color:var(--muted-foreground);">读取相册...</div>`;
      const photos = await listAlbumPhotos();
      if (photos.length === 0) {
        albumDrawer.innerHTML = `<div style="font-size:12px; color:var(--muted-foreground);">相册为空</div>`;
        return;
      }
      albumDrawer.innerHTML = `<div class="bbs-upload-grid" id="album-pick-grid"></div>`;
      const pickGrid = albumDrawer.querySelector<HTMLElement>("#album-pick-grid")!;
      for (const p of photos.slice(0, 18)) {
        const tile = document.createElement("div");
        tile.className = "bbs-upload-tile";
        tile.style.cursor = "pointer";
        tile.innerHTML = `<img src="${p.thumbUrl}" alt="相册" />`;
        tile.onclick = async () => {
          await uploadSources([p.dataUrl]);
          albumDrawer.style.display = "none";
        };
        pickGrid.appendChild(tile);
      }
    });

    bodyEl.querySelector("#compose-cancel")!.addEventListener("click", () => this.loadList());

    const postForm = bodyEl.querySelector<HTMLFormElement>("#post-form")!;
    postForm.onsubmit = async (e) => {
      e.preventDefault();
      syncDraft();
      errEl.classList.remove("show");
      const submitBtn = bodyEl.querySelector<HTMLButtonElement>("#compose-submit")!;
      submitBtn.disabled = true;
      try {
        const res = await createBbsPost({
          board: this.draftBoard,
          title: this.draftTitle.trim(),
          content: this.draftContent.trim(),
          images: this.draftImages,
          isAnonymous: this.draftAnonymous,
        });
        this.draftTitle = "";
        this.draftContent = "";
        this.draftImages = [];
        this.draftAnonymous = false;
        this.notify("发布成功");
        await this.openDetail(res.post.id);
      } catch (err: any) {
        errEl.textContent = err.message || "发布失败";
        errEl.classList.add("show");
        submitBtn.disabled = false;
      }
    };
  }
}
