import {
  getSavedCredentials,
  getServerBaseUrl,
  loginWithQq,
  setSavedCredentials,
  setSavedToken,
  setServerBaseUrl,
} from "../api";
import type { UserProfile } from "../types";

export interface MinimalLoginOptions {
  container: HTMLElement;
  mode: "client" | "portal";
  initialError?: string;
  onSuccess: (user: UserProfile, token: string) => void | Promise<void>;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const ICON_USER = `<svg class="ml-input-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4.2"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>`;
const ICON_LOCK = `<svg class="ml-input-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/></svg>`;
const ICON_SERVER = `<svg class="ml-input-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><circle cx="7" cy="7" r="0.8" fill="currentColor"/><circle cx="7" cy="17" r="0.8" fill="currentColor"/></svg>`;
const ICON_EYE = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const ICON_EYE_OFF = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 10.6a3 3 0 0 0 4.2 4.2"/><path d="M9.9 5.2A10.6 10.6 0 0 1 12 5.5c6.2 0 10 6.5 10 6.5a18.2 18.2 0 0 1-3.2 4.1"/><path d="M6.2 6.2A18.3 18.3 0 0 0 2 12s3.8 6.5 10 6.5a10.2 10.2 0 0 0 4.1-.8"/></svg>`;
const ICON_ARROW = `<svg class="ml-submit-arrow" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>`;
const ICON_SPINNER = `<svg class="ml-spinner" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.2-8.56"/></svg>`;

/**
 * Editorial Academic Login Screen shared by Web Portal & 3D Game Client:
 * - Warm paper canvas with fixed geometric color blocks & crest watermark
 * - Asymmetric 2-col layout: official wordmark lockup + navy/vermilion auth card
 * - Preserves credential auto-fill & collapsible server URL input in client mode
 */
export function renderMinimalLogin(opts: MinimalLoginOptions): void {
  const savedCreds = getSavedCredentials();
  const savedServer = getServerBaseUrl();

  opts.container.innerHTML = `
    <div id="ml-page" class="min-login-page">
      <!-- Fixed Geometric Academic Color Blocks -->
      <div class="ml-bg" aria-hidden="true">
        <div class="ml-bg-arc anim-block" style="--from-x:-28px; --from-y:-18px; animation-delay:0ms;"></div>
        <div class="ml-bg-band-navy anim-block" style="--from-y:-24px; animation-delay:60ms;"></div>
        <div class="ml-bg-band-vermilion anim-block" style="--from-y:-20px; animation-delay:100ms;"></div>
        <div class="ml-bg-stone-wrap">
          <div class="ml-bg-stone anim-block" style="--from-x:28px; --from-y:24px; animation-delay:50ms;"></div>
        </div>
        <div class="ml-bg-blush anim-block" style="--from-y:18px; animation-delay:110ms;"></div>
        <div class="ml-bg-hairline ml-bg-hairline-top"></div>
        <div class="ml-bg-hairline ml-bg-hairline-bottom"></div>
        <img class="ml-bg-crest" src="/assets/ui/school_crest_navy.png" alt="" draggable="false" />
      </div>

      <!-- Main Centered Asymmetric Composition -->
      <main class="ml-layout">
        <!-- Left: School Name & Architectural Accent Lockup -->
        <section class="ml-brand-col">
          <div class="ml-accent-pills anim-bar-x" style="animation-delay:80ms;" aria-hidden="true">
            <span class="ml-pill-navy"></span>
            <span class="ml-pill-vermilion"></span>
          </div>

          <div class="ml-wordmark-wrap anim-reveal" style="animation-delay:70ms;">
            <img
              class="ml-wordmark jb-wordmark-light"
              src="/assets/ui/school_name_navy.png"
              alt="千歳桜学園高等学校 CHITOSEISAKURA GAKUEN Senior High School"
              draggable="false"
            />
            <img
              class="ml-wordmark jb-wordmark-dark"
              src="/assets/ui/school_name_white.png"
              alt="千歳桜学園高等学校 CHITOSEISAKURA GAKUEN Senior High School"
              draggable="false"
            />
          </div>

          <div class="ml-color-bars anim-reveal" style="animation-delay:140ms;" aria-hidden="true">
            <span class="ml-bar-slate"></span>
            <span class="ml-bar-vermilion"></span>
            <span class="ml-bar-navy"></span>
          </div>
        </section>

        <!-- Right: Clean University Auth Card -->
        <section class="ml-card-col anim-reveal" style="animation-delay:130ms;">
          <div class="ml-card">
            <div class="ml-card-stripe" aria-hidden="true">
              <div class="ml-card-stripe-navy"></div>
              <div class="ml-card-stripe-vermilion"></div>
            </div>

            <div class="ml-card-body">
              <div class="ml-card-header">
                <h1 class="ml-card-title">校园登录</h1>
              </div>

              <form id="ml-form" class="ml-form" autocomplete="on" novalidate>
                <div class="ml-field">
                  <label for="ml-qq">账号</label>
                  <div class="ml-input-box">
                    ${ICON_USER}
                    <input
                      id="ml-qq"
                      name="account"
                      class="ml-input-control"
                      type="text"
                      value="${escapeHtml(savedCreds?.qq || "")}"
                      placeholder="请输入校园账号"
                      autocomplete="username"
                      autofocus
                      required
                    />
                  </div>
                </div>

                <div class="ml-field">
                  <label for="ml-pw">密码</label>
                  <div class="ml-input-box">
                    ${ICON_LOCK}
                    <input
                      id="ml-pw"
                      name="password"
                      class="ml-input-control"
                      type="password"
                      value="${escapeHtml(savedCreds?.password || "")}"
                      placeholder="请输入登录密码"
                      autocomplete="current-password"
                      required
                    />
                    <button
                      id="ml-pw-toggle"
                      type="button"
                      class="ml-eye-btn"
                      aria-label="显示密码"
                      aria-pressed="false"
                    >
                      ${ICON_EYE}
                    </button>
                  </div>
                </div>

                ${
                  opts.mode === "client"
                    ? `
                  <div id="ml-server-row" class="ml-field" hidden>
                    <label for="ml-server">服务器</label>
                    <div class="ml-input-box">
                      ${ICON_SERVER}
                      <input
                        id="ml-server"
                        class="ml-input-control"
                        type="text"
                        placeholder="留空默认本地"
                        value="${escapeHtml(savedServer)}"
                      />
                    </div>
                  </div>
                `
                    : ""
                }

                <div
                  id="ml-error"
                  role="alert"
                  class="ml-error-banner ${opts.initialError ? "show anim-page" : ""}"
                >${escapeHtml(opts.initialError || "")}</div>

                <button id="ml-submit" type="submit" class="ml-submit">
                  <span>登录</span>
                  ${ICON_ARROW}
                </button>
              </form>

              ${
                opts.mode === "client"
                  ? `
                <div class="ml-card-footer">
                  <button id="ml-server-btn" type="button" class="ml-server-toggle" aria-expanded="false" aria-controls="ml-server-row">
                    服务器设置
                  </button>
                </div>
              `
                  : ""
              }
            </div>
          </div>
        </section>
      </main>
    </div>
  `;

  const pageEl = opts.container.querySelector<HTMLElement>("#ml-page")!;
  const form = opts.container.querySelector<HTMLFormElement>("#ml-form")!;
  const qqInput = opts.container.querySelector<HTMLInputElement>("#ml-qq")!;
  const pwInput = opts.container.querySelector<HTMLInputElement>("#ml-pw")!;
  const pwToggle = opts.container.querySelector<HTMLButtonElement>("#ml-pw-toggle")!;
  const errEl = opts.container.querySelector<HTMLElement>("#ml-error")!;
  const submitBtn = opts.container.querySelector<HTMLButtonElement>("#ml-submit")!;
  const serverRow = opts.container.querySelector<HTMLElement>("#ml-server-row");
  const serverInput = opts.container.querySelector<HTMLInputElement>("#ml-server");
  const serverBtn = opts.container.querySelector<HTMLButtonElement>("#ml-server-btn");

  const showError = (message: string) => {
    errEl.textContent = message;
    errEl.classList.add("show", "anim-page");
  };

  const clearError = () => {
    if (errEl.classList.contains("show")) {
      errEl.textContent = "";
      errEl.classList.remove("show", "anim-page");
    }
  };

  qqInput.addEventListener("input", clearError);
  pwInput.addEventListener("input", clearError);

  let passwordVisible = false;
  pwToggle.addEventListener("click", () => {
    passwordVisible = !passwordVisible;
    pwInput.type = passwordVisible ? "text" : "password";
    pwToggle.setAttribute("aria-label", passwordVisible ? "隐藏密码" : "显示密码");
    pwToggle.setAttribute("aria-pressed", String(passwordVisible));
    pwToggle.innerHTML = passwordVisible ? ICON_EYE_OFF : ICON_EYE;
  });

  if (serverBtn && serverRow) {
    serverBtn.addEventListener("click", () => {
      const willShow = serverRow.hidden;
      serverRow.hidden = !willShow;
      serverBtn.setAttribute("aria-expanded", String(willShow));
      if (willShow) {
        serverInput?.focus();
      }
    });
  }

  const setIdleSubmit = () => {
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<span>登录</span>${ICON_ARROW}`;
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError();

    if (serverInput) {
      setServerBaseUrl(serverInput.value);
    }

    const qq = qqInput.value.trim();
    const password = pwInput.value;
    if (!qq || !password) {
      showError("请输入账号与密码");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.innerHTML = `${ICON_SPINNER}<span>${
      opts.mode === "portal" ? "正在进入门户…" : "正在进入校园…"
    }</span>`;

    try {
      const res = await loginWithQq(qq, password);
      setSavedToken(res.token);
      setSavedCredentials(qq, password);

      pageEl.classList.add("anim-login-exit");
      await new Promise<void>((resolve) => window.setTimeout(resolve, 210));
      await opts.onSuccess(res.user, res.token);
    } catch (err: any) {
      pageEl.classList.remove("anim-login-exit");
      showError(err?.message || "登录失败，请稍后重试");
      setIdleSubmit();
    }
  });
}
