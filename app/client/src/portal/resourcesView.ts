import { fetchClientResources } from "../api";
import type { ClientResourcesInfo } from "../types";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * VR Campus Resources Page:
 * Provides external download links for Windows & Android clients to save server bandwidth.
 */
export async function renderResourcesView(container: HTMLElement): Promise<void> {
  container.innerHTML = `<div class="res-shell"><div class="contacts-empty">加载资源列表中...</div></div>`;

  let info: ClientResourcesInfo;
  try {
    info = await fetchClientResources();
  } catch (err: any) {
    container.innerHTML = `<div class="res-shell"><div class="error-box show">${escapeHtml(err.message || "加载失败")}</div></div>`;
    return;
  }

  const iconSvg = (id: string) => {
    if (id === "windows") {
      return `<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M3 5.5L10.5 4.4V11.5H3V5.5ZM11.5 4.25L21 3V11.5H11.5V4.25ZM3 12.5H10.5V19.6L3 18.5V12.5ZM11.5 12.5H21V21L11.5 19.75V12.5Z"/></svg>`;
    }
    return `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2.5"/><line x1="11" y1="18" x2="13" y2="18"/></svg>`;
  };

  container.innerHTML = `
    <div class="res-shell">
      <div class="res-head">
        <div>
          <div class="res-title">VR 校园客户端</div>
          <div class="res-sub">版本 ${escapeHtml(info.version)} · 更新于 ${escapeHtml(info.updatedAt)}</div>
        </div>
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
}
