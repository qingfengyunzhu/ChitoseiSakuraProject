import { fetchClientResources } from "../api";
import type { ClientResourcePlatform, ClientResourcesInfo } from "../types";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const ICON_WINDOWS = `<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 5.5L10.5 4.4V11.5H3V5.5ZM11.5 4.25L21 3V11.5H11.5V4.25ZM3 12.5H10.5V19.6L3 18.5V12.5ZM11.5 12.5H21V21L11.5 19.75V12.5Z"/></svg>`;
const ICON_ANDROID = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11.5a7 7 0 0 1 14 0v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6z"/><path d="M8.5 5.2 7 3"/><path d="M15.5 5.2 17 3"/><circle cx="9.5" cy="9.5" r="0.9" fill="currentColor"/><circle cx="14.5" cy="9.5" r="0.9" fill="currentColor"/><line x1="5" y1="12.5" x2="19" y2="12.5"/></svg>`;
const ICON_DOWNLOAD = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M4 19h16"/></svg>`;
const ICON_SPINNER = `<svg class="ml-spinner" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.2-8.56"/></svg>`;

function isWindowsPlatform(p: ClientResourcePlatform): boolean {
  return p.id.toLowerCase().includes("win") || p.name.toLowerCase().includes("win");
}

/**
 * VR Campus Resources Page:
 * Editorial 2-column platform cards for Windows & Android VR campus clients.
 */
export async function renderResourcesView(container: HTMLElement): Promise<void> {
  container.innerHTML = `
    <div class="res-shell anim-page">
      <div class="res-head">
        <h1 class="res-title">VR 校园资源</h1>
      </div>
      <div class="res-loading-card">
        ${ICON_SPINNER}
        <span>正在获取客户端版本信息…</span>
      </div>
    </div>
  `;

  let info: ClientResourcesInfo;
  try {
    info = await fetchClientResources();
  } catch (err: any) {
    container.innerHTML = `
      <div class="res-shell anim-page">
        <div class="res-head">
          <h1 class="res-title">VR 校园资源</h1>
        </div>
        <div class="ml-error-banner show">${escapeHtml(err?.message || "加载客户端资源信息失败")}</div>
      </div>
    `;
    return;
  }

  const cardsHtml = info.platforms
    .map((p) => {
      const isWin = isWindowsPlatform(p);
      const toneClass = isWin ? "is-windows" : "is-android";

      return `
        <article class="res-card ${toneClass}">
          <div class="res-card-bar" aria-hidden="true"></div>
          <div class="res-card-inner">
            <div class="res-card-top">
              <div class="res-card-identity">
                <div class="res-icon ${toneClass}">
                  ${isWin ? ICON_WINDOWS : ICON_ANDROID}
                </div>
                <div class="res-card-headings">
                  <h2 class="res-name">${escapeHtml(p.name)}</h2>
                </div>
              </div>
              <span class="res-ver-pill">${escapeHtml(info.version)}</span>
            </div>

            <dl class="res-meta-list">
              <div class="res-meta-row">
                <dt>文件名称</dt>
                <dd title="${escapeHtml(p.filename)}">${escapeHtml(p.filename)}</dd>
              </div>
              <div class="res-meta-row">
                <dt>版本</dt>
                <dd>${escapeHtml(info.version)}</dd>
              </div>
              <div class="res-meta-row">
                <dt>更新时间</dt>
                <dd>${escapeHtml(info.updatedAt)}</dd>
              </div>
              <div class="res-meta-row">
                <dt>文件大小 / 架构</dt>
                <dd>${escapeHtml(p.size)}${p.arch ? ` · ${escapeHtml(p.arch)}` : ""}</dd>
              </div>
            </dl>
          </div>

          <div class="res-card-footer">
            ${
              p.url
                ? `
              <a
                class="res-download-btn"
                href="${escapeHtml(p.url)}"
                target="_blank"
                rel="noopener noreferrer"
              >
                ${ICON_DOWNLOAD}
                <span>下载 ${escapeHtml(p.name)}</span>
              </a>
            `
                : `
              <button
                type="button"
                class="res-download-btn is-unavailable"
                data-unavail-name="${escapeHtml(p.name)}"
                data-unavail-file="${escapeHtml(p.filename)}"
              >
                ${ICON_DOWNLOAD}
                <span>暂未配置 ${escapeHtml(p.name)} 外链</span>
              </button>
            `
            }
          </div>
        </article>
      `;
    })
    .join("");

  container.innerHTML = `
    <div class="res-shell anim-page">
      <div class="res-head">
        <h1 class="res-title">VR 校园资源</h1>
      </div>

      <div class="res-grid">
        ${info.platforms
          .map(
            (p) => `
          <div class="res-card">
            <div class="res-card-top">
              <div class="res-icon ${p.id === "windows" ? "windows" : "android"}">${iconSvg(p.id)}</div>
              <div>
                <div class="res-name">${escapeHtml(p.name)}</div>
                <div class="res-arch">${escapeHtml(p.arch)} · ${escapeHtml(p.size)}</div>
              </div>
            </div>
            <div class="res-filename">${escapeHtml(p.filename)}</div>
            <div class="res-actions">
              ${
                p.url
                  ? `<a class="btn btn-primary" href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">下载客户端</a>`
                  : `<button class="btn btn-ghost" disabled>暂未开放</button>`
              }
            </div>
          </div>
        `,
          )
          .join("")}
      </div>
    </div>
  `;

  const noticeEl = container.querySelector<HTMLElement>("#res-notice");
  container.querySelectorAll<HTMLButtonElement>("[data-unavail-name]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!noticeEl) return;
      const name = btn.dataset.unavailName || "客户端";
      const file = btn.dataset.unavailFile || "";
      noticeEl.textContent = `${name}${file ? `（${file}）` : ""}暂未配置外部下载直链；管理员更新资源配置后即可直接下载。`;
      noticeEl.hidden = false;
      noticeEl.classList.add("anim-page");
    });
  });
}
