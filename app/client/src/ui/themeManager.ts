/**
 * Unified UI Theme & Appearance Manager
 * Manages:
 *   1. UI Theme Style (`mondrian` = 蒙德里安扁平 | `sakura` = 千岁樱书院)
 *   2. Color Mode (`light` | `dark`)
 *   3. Motion Preference (`normal` | `reduced`, for Sakura Collegium trail & transitions)
 *
 * Synchronizes across Web Portal (`bbs.html`), 3D Client (`index.html`), and browser tabs.
 */

export type UiThemeId = "mondrian" | "sakura";

export interface UiThemePreset {
  id: UiThemeId;
  name: string;
  englishName: string;
  summary: string;
  swatches: readonly [string, string, string, string];
  darkSwatches: readonly [string, string, string, string];
}

export const UI_THEME_STORAGE_KEY = "chitosei_ui_theme_v1";
export const COLOR_MODE_STORAGE_KEY = "chitosei_jb_theme_v1";
export const MOTION_STORAGE_KEY = "chitosei_ui_motion_v1";

export const UI_THEME_EVENT = "chitose:ui-theme";
export const COLOR_MODE_EVENT = "chitose:color-mode";
export const MOTION_EVENT = "chitose:ui-motion";

export const UI_THEME_PRESETS: readonly UiThemePreset[] = [
  {
    id: "mondrian",
    name: "蒙德里安扁平",
    englishName: "Mondrian Flat",
    summary: "黑白灰架构线配宝蓝、明黄、朱红，零圆角零阴影的高辨识度几何扁平风格。",
    swatches: ["#FFFFFF", "#111111", "#1D4ED8", "#FACC15"],
    darkSwatches: ["#141414", "#F4F4F4", "#2563EB", "#FACC15"],
  },
  {
    id: "sakura",
    name: "千岁樱书院",
    englishName: "Sakura Collegium",
    summary: "纸白、松墨与黄铜配色，衬线标题、月桂校徽与温润圆角纸质层次。",
    swatches: ["#FFFEFA", "#235749", "#AD9058", "#AA6866"],
    darkSwatches: ["#14241F", "#336C5B", "#CBAD76", "#E0ACA4"],
  },
];

let storageListenerInstalled = false;

export function normalizeUiTheme(raw: unknown): UiThemeId {
  return raw === "sakura" ? "sakura" : "mondrian";
}

export function getUiTheme(): UiThemeId {
  if (typeof document !== "undefined") {
    const attr = document.documentElement.dataset.uiTheme;
    if (attr === "sakura" || attr === "mondrian") return attr;
  }
  try {
    return normalizeUiTheme(localStorage.getItem(UI_THEME_STORAGE_KEY));
  } catch {
    return "mondrian";
  }
}

export function getUiThemePreset(id: UiThemeId = getUiTheme()): UiThemePreset {
  return UI_THEME_PRESETS.find((t) => t.id === id) ?? UI_THEME_PRESETS[0];
}

export function isDarkMode(): boolean {
  if (typeof document !== "undefined") {
    return document.documentElement.classList.contains("dark");
  }
  try {
    return localStorage.getItem(COLOR_MODE_STORAGE_KEY) === "dark";
  } catch {
    return false;
  }
}

export function isMotionReduced(): boolean {
  if (typeof window !== "undefined") {
    try {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return true;
      }
    } catch {
      // ignore
    }
  }
  if (typeof document !== "undefined") {
    return document.documentElement.classList.contains("sakura-still");
  }
  try {
    return localStorage.getItem(MOTION_STORAGE_KEY) === "reduced";
  } catch {
    return false;
  }
}

export function isSystemMotionReduced(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function applyUiThemeToDom(theme: UiThemeId): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.uiTheme = theme;
}

function applyDarkModeToDom(dark: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", dark);
}

function applyReducedMotionToDom(reduced: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("sakura-still", reduced);
}

export function setUiTheme(theme: UiThemeId): UiThemeId {
  const next = normalizeUiTheme(theme);
  const prev =
    typeof document !== "undefined" ? document.documentElement.dataset.uiTheme : undefined;
  applyUiThemeToDom(next);
  try {
    localStorage.setItem(UI_THEME_STORAGE_KEY, next);
  } catch {
    // ignore storage restrictions
  }
  if (prev !== next && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<UiThemeId>(UI_THEME_EVENT, { detail: next }));
  }
  return next;
}

export function toggleUiTheme(): UiThemeId {
  return setUiTheme(getUiTheme() === "sakura" ? "mondrian" : "sakura");
}

export function setDarkMode(dark: boolean): boolean {
  const prev = isDarkMode();
  applyDarkModeToDom(dark);
  try {
    localStorage.setItem(COLOR_MODE_STORAGE_KEY, dark ? "dark" : "light");
  } catch {
    // ignore storage restrictions
  }
  if (prev !== dark && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<boolean>(COLOR_MODE_EVENT, { detail: dark }));
  }
  return dark;
}

export function toggleDarkMode(): boolean {
  return setDarkMode(!isDarkMode());
}

export function setMotionReduced(reduced: boolean): boolean {
  const prev =
    typeof document !== "undefined"
      ? document.documentElement.classList.contains("sakura-still")
      : false;
  applyReducedMotionToDom(reduced);
  try {
    localStorage.setItem(MOTION_STORAGE_KEY, reduced ? "reduced" : "normal");
  } catch {
    // ignore storage restrictions
  }
  if (prev !== reduced && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<boolean>(MOTION_EVENT, { detail: reduced }));
  }
  return reduced;
}

export function initThemeSystem(): void {
  let savedTheme: UiThemeId = "mondrian";
  let savedDark = false;
  let savedReduced = false;

  try {
    savedTheme = normalizeUiTheme(localStorage.getItem(UI_THEME_STORAGE_KEY));
    savedDark = localStorage.getItem(COLOR_MODE_STORAGE_KEY) === "dark";
    savedReduced = localStorage.getItem(MOTION_STORAGE_KEY) === "reduced";
  } catch {
    // ignore
  }

  applyUiThemeToDom(savedTheme);
  applyDarkModeToDom(savedDark);
  applyReducedMotionToDom(savedReduced);

  if (!storageListenerInstalled && typeof window !== "undefined") {
    storageListenerInstalled = true;
    window.addEventListener("storage", (e) => {
      if (e.key === UI_THEME_STORAGE_KEY) {
        const next = normalizeUiTheme(e.newValue);
        applyUiThemeToDom(next);
        window.dispatchEvent(new CustomEvent<UiThemeId>(UI_THEME_EVENT, { detail: next }));
      } else if (e.key === COLOR_MODE_STORAGE_KEY) {
        const nextDark = e.newValue === "dark";
        applyDarkModeToDom(nextDark);
        window.dispatchEvent(new CustomEvent<boolean>(COLOR_MODE_EVENT, { detail: nextDark }));
      } else if (e.key === MOTION_STORAGE_KEY) {
        const nextReduced = e.newValue === "reduced";
        applyReducedMotionToDom(nextReduced);
        window.dispatchEvent(new CustomEvent<boolean>(MOTION_EVENT, { detail: nextReduced }));
      }
    });
  }
}
