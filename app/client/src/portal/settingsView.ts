import {
  COLOR_MODE_EVENT,
  getUiTheme,
  isDarkMode,
  isMotionReduced,
  isSystemMotionReduced,
  MOTION_EVENT,
  setDarkMode,
  setMotionReduced,
  setUiTheme,
  UI_THEME_EVENT,
  UI_THEME_PRESETS,
  type UiThemeId,
} from "../ui/themeManager";

export interface PortalSettingsViewOptions {
  container: HTMLElement;
}

/**
 * Web Portal Settings View:
 * - UI Theme Style switcher (Mondrian Flat vs Sakura Collegium)
 * - Light / Dark color mode switcher
 * - Motion preference toggle (for Sakura Collegium login trail & transitions)
 */
export class PortalSettingsView {
  private readonly container: HTMLElement;
  private disposed = false;

  private readonly onExternalSync = (): void => {
    if (!this.disposed) this.render();
  };

  constructor(opts: PortalSettingsViewOptions) {
    this.container = opts.container;
    window.addEventListener(UI_THEME_EVENT, this.onExternalSync);
    window.addEventListener(COLOR_MODE_EVENT, this.onExternalSync);
    window.addEventListener(MOTION_EVENT, this.onExternalSync);
    this.render();
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener(UI_THEME_EVENT, this.onExternalSync);
    window.removeEventListener(COLOR_MODE_EVENT, this.onExternalSync);
    window.removeEventListener(MOTION_EVENT, this.onExternalSync);
  }

  private render(): void {
    const curTheme = getUiTheme();
    const dark = isDarkMode();
    const reduced = isMotionReduced();
    const sysReduced = isSystemMotionReduced();

    this.container.innerHTML = `
      <div class="pset-shell">
        <div class="pset-container">
          <div class="pset-head">
            <div class="pset-title">设置</div>
            <div class="pset-sub">切换网页门户与 3D 校园客户端共享的界面主题与外观偏好，设置将自动保存并同步。</div>
          </div>

          <section class="pset-card">
            <div class="pset-card-head">
              <div class="pset-card-title">界面主题</div>
              <div class="pset-card-hint">切换后立即生效，覆盖登录页、门户与校园内终端</div>
            </div>

            <div class="pset-theme-grid">
              ${UI_THEME_PRESETS.map((preset) => {
                const active = preset.id === curTheme;
                const palette = dark ? preset.darkSwatches : preset.swatches;
                return `
                  <button
                    type="button"
                    class="pset-theme-card ${active ? "active" : ""}"
                    data-pset-theme="${preset.id}"
                    aria-pressed="${active}"
                  >
                    <div class="pset-theme-top">
                      <div>
                        <div class="pset-theme-name">${preset.name}</div>
                        <div class="pset-theme-en">${preset.englishName}</div>
                      </div>
                      ${active ? `<span class="pset-badge">当前使用</span>` : ""}
                    </div>
                    <div class="pset-theme-desc">${preset.summary}</div>
                    <div class="pset-swatches" aria-hidden="true">
                      ${palette
                        .map(
                          (hex) =>
                            `<span class="pset-swatch" style="background:${hex};" title="${hex}"></span>`,
                        )
                        .join("")}
                    </div>
                  </button>
                `;
              }).join("")}
            </div>
          </section>

          <section class="pset-card">
            <div class="pset-card-head">
              <div class="pset-card-title">显示与交互</div>
            </div>

            <div class="pset-row">
              <div>
                <div class="pset-row-label">明暗外观</div>
                <div class="pset-row-desc">两套界面主题均已完整适配浅色与深色模式</div>
              </div>
              <div class="pset-seg" role="group" aria-label="明暗外观">
                <button
                  type="button"
                  class="pset-seg-btn ${!dark ? "active" : ""}"
                  data-pset-dark="light"
                >浅色</button>
                <button
                  type="button"
                  class="pset-seg-btn ${dark ? "active" : ""}"
                  data-pset-dark="dark"
                >深色</button>
              </div>
            </div>

            <div class="pset-row">
              <div>
                <div class="pset-row-label">动态效果</div>
                <div class="pset-row-desc">${
                  sysReduced
                    ? "当前已跟随系统“减少动态效果”设置自动关闭"
                    : "控制千岁樱书院登录页网格拖尾与界面微动效"
                }</div>
              </div>
              <div class="pset-seg" role="group" aria-label="动态效果">
                <button
                  type="button"
                  class="pset-seg-btn ${!reduced ? "active" : ""}"
                  data-pset-motion="normal"
                  ${sysReduced ? "disabled" : ""}
                >开启</button>
                <button
                  type="button"
                  class="pset-seg-btn ${reduced ? "active" : ""}"
                  data-pset-motion="reduced"
                  ${sysReduced ? "disabled" : ""}
                >减弱</button>
              </div>
            </div>
          </section>
        </div>
      </div>
    `;

    this.container
      .querySelectorAll<HTMLButtonElement>("[data-pset-theme]")
      .forEach((btn) => {
        btn.onclick = () => {
          const next = btn.dataset.psetTheme as UiThemeId;
          if (!next || next === getUiTheme()) return;
          setUiTheme(next);
          this.render();
        };
      });

    this.container
      .querySelectorAll<HTMLButtonElement>("[data-pset-dark]")
      .forEach((btn) => {
        btn.onclick = () => {
          const nextDark = btn.dataset.psetDark === "dark";
          if (nextDark === isDarkMode()) return;
          setDarkMode(nextDark);
          this.render();
        };
      });

    this.container
      .querySelectorAll<HTMLButtonElement>("[data-pset-motion]")
      .forEach((btn) => {
        btn.onclick = () => {
          if (isSystemMotionReduced()) return;
          const nextReduced = btn.dataset.psetMotion === "reduced";
          if (nextReduced === isMotionReduced()) return;
          setMotionReduced(nextReduced);
          this.render();
        };
      });
  }
}
