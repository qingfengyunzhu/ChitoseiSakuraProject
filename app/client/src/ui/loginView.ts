import {
  DEFAULT_CAMPUS_SERVER_URL,
  getSavedCredentials,
  getServerBaseUrl,
  loginWithQq,
  setSavedCredentials,
  setSavedToken,
  setServerBaseUrl,
} from "../api";
import type { UserProfile } from "../types";
import { openBootDiagnosticsOverlay } from "./bootDiagnostics";
import { PixelTrail } from "./pixelTrail";
import {
  getUiTheme,
  isDarkMode,
  isMotionReduced,
  isSystemMotionReduced,
  setDarkMode,
  setMotionReduced,
  setUiTheme,
  UI_THEME_PRESETS,
  type UiThemeId,
} from "./themeManager";

export interface MinimalLoginOptions {
  container: HTMLElement;
  mode: "client" | "portal";
  initialError?: string;
  onSuccess: (user: UserProfile, token: string) => void | Promise<void>;
}

type LoginSubView = "login" | "server" | "theme";

const activeCleanups = new WeakMap<HTMLElement, () => void>();

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildLaurelBranchSvg(): string {
  const leaves = Array.from({ length: 12 }, (_, i) => {
    const theta = 81 - i * 11.4;
    const k = (0.89 + 0.14 * Math.sin(i * 0.48) - Math.max(0, i - 8) * 0.057).toFixed(3);
    const berry =
      i % 3 === 0
        ? '<path d="M3 -17 15 -38" fill="none" stroke="currentColor"/><circle cx="16" cy="-40" r="3" />'
        : "";
    return `<g transform="rotate(${theta}) translate(207 0) scale(${k})">
      <path d="M0 2 Q2 -27 46 -50 C42 -33 32 -14 0 2Z"/>
      <path class="sk-vein" d="M3 -2 Q30 -25 43 -46"/>
      <path d="M0 -7 Q-29 -16 -28 -58 Q-4 -39 0 -7Z"/>
      <path class="sk-vein" d="M-1 -10 Q-19 -33 -26 -54"/>
      ${berry}
    </g>`;
  }).join("");

  return `<g id="sk-laurel-branch" fill="currentColor">
    <path d="M-30 214 Q-10 209 0 207 A207 207 0 0 0 134 -158 A205 205 0 0 1 0 211 L-28 218Z"/>
    ${leaves}
    <g transform="rotate(-49) translate(207 -22) rotate(-8)">
      <path d="M0 0Q-16 -18 -4 -52Q11 -24 0 0Z"/>
      <path class="sk-vein" d="M0 -2 -4 -46"/>
    </g>
  </g>`;
}

function buildMedallionHtml(): string {
  const sideStars = [-148, 148]
    .map(
      (x) =>
        `<path transform="translate(${x} 0)" d="M0-9Q1-1 9 0Q1 1 0 9Q-1 1-9 0Q-1-1 0-9"/>`,
    )
    .join("");

  return `
    <div id="sk-mark" class="sk-mark-box">
      <svg class="sk-engraving" viewBox="-278 -278 556 556" aria-hidden="true">
        <defs>
          <path id="sk-top-ring" d="M-141 0A141 141 0 0 1 141 0"/>
          <path id="sk-bottom-ring" d="M-157 0A157 157 0 0 0 157 0"/>
        </defs>
        <g class="sk-wreath">
          ${buildLaurelBranchSvg()}
          <use href="#sk-laurel-branch" transform="scale(-1 1)"/>
        </g>
        <g class="sk-rim" fill="none" stroke="currentColor">
          <circle r="174" stroke-width="1.2"/>
          <circle r="169" stroke-width="2"/>
          <circle r="127" stroke-width="1"/>
          <circle r="123.5" stroke-width=".6"/>
        </g>
        <g class="sk-stamp-text" text-anchor="middle" fill="currentColor">
          <text><textPath href="#sk-top-ring" startOffset="50%">CHITOSEISAKURA GAKUEN</textPath></text>
          <text><textPath href="#sk-bottom-ring" startOffset="50%">SENIOR HIGH SCHOOL</textPath></text>
        </g>
        <g class="sk-stars" fill="currentColor">
          ${sideStars}
          <path d="M-66-202H-21M-58-197H-25M21-202H66M25-197H58" stroke="currentColor" fill="none"/>
          <path d="M0-212Q2-202 12-200Q1-199 0-188Q-2-198-12-200Q-1-202 0-212Z"/>
          <path d="M-7 209 0 202 7 209 0 216Z"/>
        </g>
      </svg>
      <span class="sk-sakura-mask" aria-hidden="true"></span>
    </div>
  `;
}

function eyeIconSvg(visible: boolean): string {
  if (visible) {
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>`;
  }
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>`;
}

function backArrowSvg(): string {
  return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>`;
}

/**
 * Dual-theme login screen shared by Web Portal & Game Client:
 * - `mondrian`: Asymmetric 8x7 Piet Mondrian flat grid
 * - `sakura`: Sakura Collegium engraved laurel medallion, warm paper ticket & interactive grid trail
 * Supports in-place same-size subpages for Server URL configuration & Theme / Color Mode selection.
 */
export function renderMinimalLogin(opts: MinimalLoginOptions): () => void {
  activeCleanups.get(opts.container)?.();

  const savedCreds = getSavedCredentials();
  const state = {
    qq: savedCreds?.qq || "",
    password: savedCreds?.password || "",
    server: getServerBaseUrl(),
    subView: "login" as LoginSubView,
    error: opts.initialError || "",
  };

  let inkTrail: PixelTrail | null = null;
  let trailAbort: AbortController | null = null;
  let disposed = false;

  const unmountTrail = () => {
    trailAbort?.abort();
    trailAbort = null;
    inkTrail?.destroy();
    inkTrail = null;
  };

  const cleanup = () => {
    disposed = true;
    unmountTrail();
  };
  activeCleanups.set(opts.container, cleanup);

  const installSakuraTrail = () => {
    unmountTrail();
    if (disposed || getUiTheme() !== "sakura" || isMotionReduced()) return;

    const paper = opts.container.querySelector<HTMLElement>("#sk-paper-grid");
    const loginEl = opts.container.querySelector<HTMLElement>(".sk-login-page");
    const markEl = opts.container.querySelector<HTMLElement>("#sk-mark");
    if (!paper || !loginEl || !markEl) return;

    const dark = isDarkMode();
    const colors = dark
      ? ["#aad3bc9c", "#92b8aa96", "#94b7be9e", "#e0c590a8", "#e8c4bd88", "#c6cbac82"]
      : ["#48786499", "#53887cab", "#91b0a4b5", "#b69556af", "#c28a828e", "#68889a94", "#7fa18b97"];
    const pitch = window.innerWidth <= 580 ? 10 : 12;

    let cx = 0;
    let cy = 0;
    let radius = 1;
    const measureSeal = () => {
      const r = markEl.getBoundingClientRect();
      const origin = paper.getBoundingClientRect();
      cx = r.left + r.width / 2 - origin.left;
      cy = r.top + r.height / 2 - origin.top;
      radius = markEl.offsetWidth || 1;
    };
    measureSeal();

    const colorAt = (x: number, y: number): string => {
      const radiusRatio = Math.hypot(x - cx, y - cy) / radius;
      const chance = Math.random();
      if (radiusRatio < 0.31) return colors[Math.floor(chance * 3)];
      if (radiusRatio < 0.49 && chance < 0.49) return colors[chance < 0.36 ? 3 : 4];
      if (radiusRatio > 0.54 && chance < 0.32) return colors[chance < 0.2 ? 1 : 5];
      return colors[Math.floor(Math.random() * colors.length)];
    };

    inkTrail = new PixelTrail(paper, {
      size: pitch,
      duration: 500,
      colorAt,
      colors,
      grid: dark ? "rgba(186,212,191,.062)" : "rgba(42,91,72,.061)",
    });

    trailAbort = new AbortController();
    const listenerOpts: AddEventListenerOptions = { passive: true, signal: trailAbort.signal };
    window.addEventListener("resize", measureSeal, listenerOpts);

    const bounds = new ResizeObserver(measureSeal);
    bounds.observe(paper);
    bounds.observe(markEl);
    trailAbort.signal.addEventListener("abort", () => bounds.disconnect(), { once: true });

    const stop = () => inkTrail?.stop();
    const sample = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!e.isPrimary || target?.closest(".sk-form-shell, .sk-login-header, button, input")) {
        stop();
        return;
      }
      const r = paper.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (x < 0 || y < 0 || x > r.width || y > r.height) {
        stop();
        return;
      }
      inkTrail?.moveTo(x, y);
    };

    loginEl.addEventListener("pointerdown", sample, listenerOpts);
    loginEl.addEventListener("pointermove", sample, listenerOpts);
    for (const ev of ["pointercancel", "pointerleave", "pointerup"] as const) {
      loginEl.addEventListener(ev, stop, listenerOpts);
    }
  };

  const captureInputs = () => {
    const qqEl = opts.container.querySelector<HTMLInputElement>("#ml-qq");
    const pwEl = opts.container.querySelector<HTMLInputElement>("#ml-pw");
    const srvEl = opts.container.querySelector<HTMLInputElement>("#ml-server");
    if (qqEl) state.qq = qqEl.value;
    if (pwEl) state.password = pwEl.value;
    if (srvEl) state.server = srvEl.value;
  };

  const buildServerSubpageHtml = (isSakura: boolean): string => {
    const currentUrl = state.server || DEFAULT_CAMPUS_SERVER_URL;
    return `
      <div class="ml-subpage ${isSakura ? "is-sakura" : ""}">
        <div class="ml-subpage-head">
          <button id="ml-sub-back" type="button" class="ml-sub-back">
            ${backArrowSvg()}
            <span>返回</span>
          </button>
          <span class="ml-subpage-title">服务器地址</span>
        </div>

        <form id="ml-server-form" class="ml-subpage-body">
          <div class="ml-field">
            <label for="ml-server">校园服务端网址</label>
            <input
              id="ml-server"
              class="ml-input"
              type="url"
              placeholder="${escapeHtml(DEFAULT_CAMPUS_SERVER_URL)}"
              value="${escapeHtml(currentUrl)}"
            />
          </div>
          <div class="ml-sub-hint">
            默认地址：<code>${escapeHtml(DEFAULT_CAMPUS_SERVER_URL)}</code>
          </div>
          <div class="ml-sub-actions">
            <button id="ml-server-reset" type="button" class="ml-sub-btn-ghost">恢复默认</button>
            <button type="submit" class="ml-sub-btn-primary">保存并返回</button>
          </div>
        </form>
      </div>
    `;
  };

  const buildThemeSubpageHtml = (isSakura: boolean): string => {
    const curTheme = getUiTheme();
    const dark = isDarkMode();
    const reduced = isMotionReduced();
    const sysReduced = isSystemMotionReduced();

    return `
      <div class="ml-subpage ${isSakura ? "is-sakura" : ""}">
        <div class="ml-subpage-head">
          <button id="ml-sub-back" type="button" class="ml-sub-back">
            ${backArrowSvg()}
            <span>返回</span>
          </button>
          <span class="ml-subpage-title">主题与外观</span>
        </div>

        <div class="ml-subpage-body">
          <div class="ml-theme-list">
            ${UI_THEME_PRESETS.map((preset) => {
              const active = preset.id === curTheme;
              const palette = dark ? preset.darkSwatches : preset.swatches;
              return `
                <button
                  type="button"
                  class="ml-theme-option ${active ? "active" : ""}"
                  data-ml-theme="${preset.id}"
                  aria-pressed="${active}"
                >
                  <div class="ml-theme-opt-top">
                    <span class="ml-theme-opt-name">${escapeHtml(preset.name)}</span>
                    ${active ? `<span class="ml-theme-opt-badge">当前</span>` : ""}
                  </div>
                  <div class="ml-theme-opt-swatches" aria-hidden="true">
                    ${palette.map((hex) => `<span style="background:${hex};"></span>`).join("")}
                  </div>
                </button>
              `;
            }).join("")}
          </div>

          <div class="ml-mode-row">
            <span class="ml-mode-label">深浅色模式</span>
            <div class="ml-mode-seg" role="group" aria-label="深浅色模式">
              <button type="button" class="ml-mode-btn ${!dark ? "active" : ""}" data-ml-dark="light">浅色</button>
              <button type="button" class="ml-mode-btn ${dark ? "active" : ""}" data-ml-dark="dark">深色</button>
            </div>
          </div>

          ${
            curTheme === "sakura"
              ? `
            <div class="ml-mode-row">
              <span class="ml-mode-label">界面动态效果${sysReduced ? "（系统已减弱）" : ""}</span>
              <div class="ml-mode-seg" role="group" aria-label="界面动态效果">
                <button type="button" class="ml-mode-btn ${!reduced ? "active" : ""}" data-ml-motion="normal" ${sysReduced ? "disabled" : ""}>开启</button>
                <button type="button" class="ml-mode-btn ${reduced ? "active" : ""}" data-ml-motion="reduced" ${sysReduced ? "disabled" : ""}>减弱</button>
              </div>
            </div>
          `
              : ""
          }
        </div>
      </div>
    `;
  };

  const bindSubpageHandlers = () => {
    const backBtn = opts.container.querySelector<HTMLButtonElement>("#ml-sub-back");
    if (backBtn) {
      backBtn.onclick = () => {
        if (state.subView === "server") {
          const srvInput = opts.container.querySelector<HTMLInputElement>("#ml-server");
          if (srvInput) {
            state.server = srvInput.value.trim();
            setServerBaseUrl(state.server);
          }
        }
        state.subView = "login";
        renderView();
      };
    }

    const serverForm = opts.container.querySelector<HTMLFormElement>("#ml-server-form");
    if (serverForm) {
      const srvInput = opts.container.querySelector<HTMLInputElement>("#ml-server")!;
      srvInput.focus();
      opts.container.querySelector<HTMLButtonElement>("#ml-server-reset")?.addEventListener("click", () => {
        srvInput.value = DEFAULT_CAMPUS_SERVER_URL;
        state.server = DEFAULT_CAMPUS_SERVER_URL;
        setServerBaseUrl(DEFAULT_CAMPUS_SERVER_URL);
      });
      serverForm.onsubmit = (e) => {
        e.preventDefault();
        state.server = srvInput.value.trim();
        setServerBaseUrl(state.server);
        state.subView = "login";
        renderView();
      };
    }

    opts.container.querySelectorAll<HTMLButtonElement>("[data-ml-theme]").forEach((btn) => {
      btn.onclick = () => {
        const next = btn.dataset.mlTheme as UiThemeId;
        if (!next || next === getUiTheme()) return;
        setUiTheme(next);
        renderView();
      };
    });

    opts.container.querySelectorAll<HTMLButtonElement>("[data-ml-dark]").forEach((btn) => {
      btn.onclick = () => {
        const nextDark = btn.dataset.mlDark === "dark";
        if (nextDark === isDarkMode()) return;
        setDarkMode(nextDark);
        renderView();
      };
    });

    opts.container.querySelectorAll<HTMLButtonElement>("[data-ml-motion]").forEach((btn) => {
      btn.onclick = () => {
        if (isSystemMotionReduced()) return;
        const nextReduced = btn.dataset.mlMotion === "reduced";
        if (nextReduced === isMotionReduced()) return;
        setMotionReduced(nextReduced);
        renderView();
      };
    });
  };

  const bindLoginFormHandlers = () => {
    const form = opts.container.querySelector<HTMLFormElement>("#ml-form");
    const qqInput = opts.container.querySelector<HTMLInputElement>("#ml-qq");
    const pwInput = opts.container.querySelector<HTMLInputElement>("#ml-pw");
    const errEl = opts.container.querySelector<HTMLElement>("#ml-error");
    const submitBtn = opts.container.querySelector<HTMLButtonElement>("#ml-submit");

    opts.container.querySelector<HTMLButtonElement>("#ml-server-btn")?.addEventListener("click", () => {
      captureInputs();
      state.subView = "server";
      renderView();
    });

    opts.container.querySelector<HTMLButtonElement>("#ml-theme-btn")?.addEventListener("click", () => {
      captureInputs();
      state.subView = "theme";
      renderView();
    });

    opts.container.querySelector<HTMLButtonElement>("#ml-diag-btn")?.addEventListener("click", () => {
      void openBootDiagnosticsOverlay("客户端启动与运行诊断日志", "如遇闪退或异常，请点击上方「复制全部日志」或「导出 .log」发给管理员。");
    });

    const eyeBtn = opts.container.querySelector<HTMLButtonElement>("#sk-eye-btn");
    if (eyeBtn && pwInput) {
      eyeBtn.onclick = () => {
        const showing = pwInput.type === "password";
        pwInput.type = showing ? "text" : "password";
        eyeBtn.innerHTML = eyeIconSvg(showing);
      };
    }

    if (!form || !qqInput || !pwInput || !errEl || !submitBtn) return;

    form.onsubmit = async (e) => {
      e.preventDefault();
      errEl.classList.remove("show");
      state.error = "";

      const qq = qqInput.value.trim();
      const password = pwInput.value;
      if (!qq || !password) return;

      state.qq = qq;
      state.password = password;

      const prevHtml = submitBtn.innerHTML;
      submitBtn.disabled = true;
      submitBtn.textContent = "验证中...";

      try {
        const res = await loginWithQq(qq, password);
        setSavedToken(res.token);
        setSavedCredentials(qq, password);
        cleanup();
        await opts.onSuccess(res.user, res.token);
      } catch (err: any) {
        state.error = err.message || "登录失败";
        errEl.textContent = state.error;
        errEl.classList.add("show");
        submitBtn.disabled = false;
        submitBtn.innerHTML = prevHtml;
      }
    };
  };

  const renderView = () => {
    if (disposed) return;
    unmountTrail();

    const isSakura = getUiTheme() === "sakura";
    const displayHost = (state.server || DEFAULT_CAMPUS_SERVER_URL).replace(/^https?:\/\//, "");

    if (isSakura) {
      let ticketInner = "";
      if (state.subView === "server") {
        ticketInner = buildServerSubpageHtml(true);
      } else if (state.subView === "theme") {
        ticketInner = buildThemeSubpageHtml(true);
      } else {
        ticketInner = `
          <div class="sk-serial">${opts.mode === "client" ? "CAMPUS CLIENT" : "CAMPUS PORTAL"}<span></span></div>
          <h1>学园登录</h1>
          <div id="ml-error" class="error-box ${state.error ? "show" : ""}">${escapeHtml(state.error)}</div>

          <form id="ml-form" autocomplete="on">
            <label class="sk-field">
              账号
              <div class="sk-entry">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/></svg>
                <input
                  id="ml-qq"
                  type="text"
                  value="${escapeHtml(state.qq)}"
                  autocomplete="username"
                  required
                />
              </div>
            </label>

            <label class="sk-field">
              密码
              <div class="sk-entry">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="16" r="1"/><rect x="3" y="10" width="18" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/></svg>
                <input
                  id="ml-pw"
                  type="password"
                  value="${escapeHtml(state.password)}"
                  autocomplete="current-password"
                  placeholder="••••••••••••"
                  required
                />
                <button id="sk-eye-btn" class="sk-eye-btn" type="button" title="显示或隐藏密码">
                  ${eyeIconSvg(false)}
                </button>
              </div>
            </label>

            <button id="ml-submit" type="submit" class="sk-admit-btn">
              登录
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
            </button>
          </form>

          <div class="sk-footer-actions">
            <button id="ml-theme-btn" type="button" class="sk-footer-btn">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>
              <span>主题</span>
            </button>
            ${
              opts.mode === "client"
                ? `
              <button id="ml-server-btn" type="button" class="sk-footer-btn sk-footer-server" title="${escapeHtml(displayHost)}">
                <i class="sk-server-dot"></i>
                <span>服务器</span>
              </button>
              <button id="ml-diag-btn" type="button" class="sk-footer-btn" title="查看并导出启动诊断日志">
                <span>日志</span>
              </button>
            `
                : ""
            }
          </div>
        `;
      }

      opts.container.innerHTML = `
        <div class="sk-login-page">
          <div id="sk-paper-grid" class="sk-paper-grid" aria-hidden="true"></div>
          <header class="sk-login-header">
            <div class="sk-lockup">
              <span class="sk-sakura-mask" aria-hidden="true"></span>
              <span class="sk-wordmark-mask" role="img" aria-label="千岁樱学园高等学校"></span>
            </div>
            <div class="sk-head-tools">
              <span class="sk-version">${opts.mode === "client" ? "CAMPUS / CLIENT" : "CAMPUS / PORTAL"}</span>
            </div>
          </header>

          <div class="sk-login-grid">
            <div class="sk-hero-mark">
              ${buildMedallionHtml()}
              <div class="sk-coordinates">
                <i></i><span>38°30′ N</span><em>·</em><span>141°30′ E</span><i></i>
              </div>
            </div>

            <div class="sk-form-shell">
              <div class="sk-ticket">
                ${ticketInner}
              </div>
            </div>
          </div>
        </div>
      `;

      if (state.subView === "login") bindLoginFormHandlers();
      else bindSubpageHandlers();
      requestAnimationFrame(() => installSakuraTrail());
      return;
    }

    // Default: Mondrian Flat 8x7 Asymmetric Grid Login
    let mondrianLoginInner = "";
    if (state.subView === "server") {
      mondrianLoginInner = buildServerSubpageHtml(false);
    } else if (state.subView === "theme") {
      mondrianLoginInner = buildThemeSubpageHtml(false);
    } else {
      mondrianLoginInner = `
        <div id="ml-error" class="error-box ${state.error ? "show" : ""}">${escapeHtml(state.error)}</div>

        <form id="ml-form" class="ml-form" autocomplete="on">
          <div class="ml-field">
            <label for="ml-qq">账号</label>
            <input
              id="ml-qq"
              class="ml-input"
              type="text"
              value="${escapeHtml(state.qq)}"
              autocomplete="username"
              required
            />
          </div>

          <div class="ml-field">
            <label for="ml-pw">密码</label>
            <input
              id="ml-pw"
              class="ml-input"
              type="password"
              value="${escapeHtml(state.password)}"
              autocomplete="current-password"
              required
            />
          </div>

          <button id="ml-submit" type="submit" class="ml-submit">登录</button>
        </form>

        <div class="ml-corner-links">
          <button id="ml-theme-btn" type="button" class="ml-corner-link">主题</button>
          ${
            opts.mode === "client"
              ? `<button id="ml-server-btn" type="button" class="ml-corner-link" title="${escapeHtml(displayHost)}">服务器</button>
                 <button id="ml-diag-btn" type="button" class="ml-corner-link" title="查看并导出启动诊断日志">日志</button>`
              : ""
          }
        </div>
      `;
    }

    opts.container.innerHTML = `
      <div class="min-login-page">
        <div class="mondrian-login-grid">
          <!-- Far-left slender column -->
          <div class="mg-cell mg-deco mg-white" style="grid-column:1/2;grid-row:1/3;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-yellow" style="grid-column:1/2;grid-row:3/5;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-grey" style="grid-column:1/2;grid-row:5/7;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-blue" style="grid-column:1/2;grid-row:7/8;" aria-hidden="true"></div>

          <!-- Upper-left above Brand -->
          <div class="mg-cell mg-deco mg-red" style="grid-column:2/3;grid-row:1/3;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-white" style="grid-column:3/4;grid-row:1/3;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-black" style="grid-column:4/5;grid-row:1/2;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-grey" style="grid-column:4/5;grid-row:2/3;" aria-hidden="true"></div>

          <!-- LEFT PURE-WHITE BRAND CELL (Asymmetric higher) -->
          <div class="mg-cell mg-brand-cell" style="grid-column:2/5;grid-row:3/5;">
            <img class="ml-wordmark" src="/assets/ui/school_lockup_vermilion.png" alt="千岁樱学园高等学校" />
          </div>

          <!-- Lower-left varied composition -->
          <div class="mg-cell mg-deco mg-white" style="grid-column:2/3;grid-row:5/7;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-blue" style="grid-column:3/5;grid-row:5/6;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-grey" style="grid-column:3/4;grid-row:6/7;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-yellow" style="grid-column:4/5;grid-row:6/7;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-grey" style="grid-column:2/3;grid-row:7/8;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-red" style="grid-column:3/4;grid-row:7/8;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-white" style="grid-column:4/5;grid-row:7/8;" aria-hidden="true"></div>

          <!-- Central interlocking narrow spine -->
          <div class="mg-cell mg-deco mg-white" style="grid-column:5/6;grid-row:1/3;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-yellow" style="grid-column:5/6;grid-row:3/4;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-white" style="grid-column:5/6;grid-row:4/6;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-black" style="grid-column:5/6;grid-row:6/7;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-grey" style="grid-column:5/6;grid-row:7/8;" aria-hidden="true"></div>

          <!-- Upper-right above Login -->
          <div class="mg-cell mg-deco mg-grey" style="grid-column:6/7;grid-row:1/2;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-white" style="grid-column:6/7;grid-row:2/4;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-blue" style="grid-column:7/8;grid-row:1/4;" aria-hidden="true"></div>

          <!-- RIGHT PURE-WHITE LOGIN CELL (Asymmetric lower) -->
          <div class="mg-cell mg-login-cell" style="grid-column:6/8;grid-row:4/7;">
            ${mondrianLoginInner}
          </div>

          <!-- Bottom-right below Login -->
          <div class="mg-cell mg-deco mg-red" style="grid-column:6/7;grid-row:7/8;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-white" style="grid-column:7/8;grid-row:7/8;" aria-hidden="true"></div>

          <!-- Far-right slender edge -->
          <div class="mg-cell mg-deco mg-red" style="grid-column:8/9;grid-row:1/2;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-white" style="grid-column:8/9;grid-row:2/4;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-grey" style="grid-column:8/9;grid-row:4/5;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-yellow" style="grid-column:8/9;grid-row:5/7;" aria-hidden="true"></div>
          <div class="mg-cell mg-deco mg-black" style="grid-column:8/9;grid-row:7/8;" aria-hidden="true"></div>
        </div>
      </div>
    `;

    if (state.subView === "login") bindLoginFormHandlers();
    else bindSubpageHandlers();
  };

  renderView();
  return cleanup;
}
