/**
 * Persistent iPhone Terminal & Game Settings Store
 * Persisted in localStorage (`chitosei_phone_settings_v1`),
 * keeping `darkMode` synchronized with `chitosei_jb_theme_v1` & `document.documentElement`.
 */

export type PhoneWallpaper = "slate" | "paper" | "blush" | "navy";
export type GraphicsQuality = "low" | "medium" | "high" | "ultra";

export interface PhoneAudioSettings {
  muted: boolean;
  master: number; // 0..100
  bgm: number; // 0..100
  sfx: number; // 0..100
  voice: number; // 0..100
}

export interface PhoneGraphicsSettings {
  quality: GraphicsQuality;
  cameraSensitivity: number; // 0.4..2.0
  clothPhysics: boolean;
  showFps: boolean;
}

export interface PhoneSettings {
  wallpaper: PhoneWallpaper;
  showKeyHints: boolean;
  darkMode: boolean;
  audio: PhoneAudioSettings;
  graphics: PhoneGraphicsSettings;
}

export interface WallpaperPreset {
  id: PhoneWallpaper;
  label: string;
  hex: string;
  darkInk: boolean;
}

export const WALLPAPER_PRESETS: readonly WallpaperPreset[] = [
  { id: "slate", label: "雾灰蓝", hex: "#DCE4EE", darkInk: true },
  { id: "paper", label: "暖米纸", hex: "#EAE9E3", darkInk: true },
  { id: "blush", label: "樱尘粉", hex: "#EFE3DF", darkInk: true },
  { id: "navy", label: "深空绀", hex: "#162B45", darkInk: false },
];

export const PHONE_SETTINGS_STORAGE_KEY = "chitosei_phone_settings_v1";
export const THEME_STORAGE_KEY = "chitosei_jb_theme_v1";

export const DEFAULT_PHONE_SETTINGS: PhoneSettings = {
  wallpaper: "slate",
  showKeyHints: true,
  darkMode: false,
  audio: {
    muted: false,
    master: 80,
    bgm: 65,
    sfx: 85,
    voice: 90,
  },
  graphics: {
    quality: "high",
    cameraSensitivity: 1.0,
    clothPhysics: true,
    showFps: false,
  },
};

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function isValidWallpaper(val: unknown): val is PhoneWallpaper {
  return val === "slate" || val === "paper" || val === "blush" || val === "navy";
}

function isValidQuality(val: unknown): val is GraphicsQuality {
  return val === "low" || val === "medium" || val === "high" || val === "ultra";
}

export function getWallpaperPreset(id: PhoneWallpaper): WallpaperPreset {
  return WALLPAPER_PRESETS.find((w) => w.id === id) || WALLPAPER_PRESETS[0];
}

function syncDarkModeToDom(darkMode: boolean): void {
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", darkMode);
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, darkMode ? "dark" : "light");
  } catch {
    // Ignore storage restriction
  }
}

function normalizeSettings(raw: Partial<PhoneSettings> | null | undefined): PhoneSettings {
  const audioRaw = (raw?.audio ?? {}) as Partial<PhoneAudioSettings>;
  const gfxRaw = (raw?.graphics ?? {}) as Partial<PhoneGraphicsSettings>;
  const sens = clampNum(
    gfxRaw.cameraSensitivity,
    0.4,
    2.0,
    DEFAULT_PHONE_SETTINGS.graphics.cameraSensitivity,
  );

  return {
    wallpaper: isValidWallpaper(raw?.wallpaper)
      ? raw.wallpaper
      : DEFAULT_PHONE_SETTINGS.wallpaper,
    showKeyHints:
      typeof raw?.showKeyHints === "boolean"
        ? raw.showKeyHints
        : DEFAULT_PHONE_SETTINGS.showKeyHints,
    darkMode:
      typeof raw?.darkMode === "boolean"
        ? raw.darkMode
        : DEFAULT_PHONE_SETTINGS.darkMode,
    audio: {
      muted:
        typeof audioRaw.muted === "boolean"
          ? audioRaw.muted
          : DEFAULT_PHONE_SETTINGS.audio.muted,
      master: Math.round(
        clampNum(audioRaw.master, 0, 100, DEFAULT_PHONE_SETTINGS.audio.master),
      ),
      bgm: Math.round(
        clampNum(audioRaw.bgm, 0, 100, DEFAULT_PHONE_SETTINGS.audio.bgm),
      ),
      sfx: Math.round(
        clampNum(audioRaw.sfx, 0, 100, DEFAULT_PHONE_SETTINGS.audio.sfx),
      ),
      voice: Math.round(
        clampNum(audioRaw.voice, 0, 100, DEFAULT_PHONE_SETTINGS.audio.voice),
      ),
    },
    graphics: {
      quality: isValidQuality(gfxRaw.quality)
        ? gfxRaw.quality
        : DEFAULT_PHONE_SETTINGS.graphics.quality,
      cameraSensitivity: Math.round(sens * 10) / 10,
      clothPhysics:
        typeof gfxRaw.clothPhysics === "boolean"
          ? gfxRaw.clothPhysics
          : DEFAULT_PHONE_SETTINGS.graphics.clothPhysics,
      showFps:
        typeof gfxRaw.showFps === "boolean"
          ? gfxRaw.showFps
          : DEFAULT_PHONE_SETTINGS.graphics.showFps,
    },
  };
}

export function loadPhoneSettings(): PhoneSettings {
  let parsed: Partial<PhoneSettings> | null = null;
  try {
    const raw = localStorage.getItem(PHONE_SETTINGS_STORAGE_KEY);
    if (raw) {
      parsed = JSON.parse(raw) as Partial<PhoneSettings>;
    }
  } catch {
    parsed = null;
  }

  const normalized = normalizeSettings(parsed);

  // Respect existing global theme toggle key if present so portal/in-game stay unified
  try {
    const themeKeyVal = localStorage.getItem(THEME_STORAGE_KEY);
    if (themeKeyVal === "dark" || themeKeyVal === "light") {
      normalized.darkMode = themeKeyVal === "dark";
    } else if (typeof document !== "undefined") {
      normalized.darkMode = document.documentElement.classList.contains("dark");
    }
  } catch {
    // ignore
  }

  syncDarkModeToDom(normalized.darkMode);
  return normalized;
}

export function savePhoneSettings(settings: PhoneSettings): PhoneSettings {
  const normalized = normalizeSettings(settings);
  try {
    localStorage.setItem(PHONE_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore quota errors
  }
  syncDarkModeToDom(normalized.darkMode);
  try {
    window.dispatchEvent(
      new CustomEvent("chitose:game-settings", { detail: normalized }),
    );
  } catch {
    // ignore
  }
  return normalized;
}

export function resetPhoneSettings(): PhoneSettings {
  const fresh: PhoneSettings = {
    wallpaper: DEFAULT_PHONE_SETTINGS.wallpaper,
    showKeyHints: DEFAULT_PHONE_SETTINGS.showKeyHints,
    darkMode: DEFAULT_PHONE_SETTINGS.darkMode,
    audio: { ...DEFAULT_PHONE_SETTINGS.audio },
    graphics: { ...DEFAULT_PHONE_SETTINGS.graphics },
  };
  return savePhoneSettings(fresh);
}
