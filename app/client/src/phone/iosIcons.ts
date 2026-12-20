/**
 * Authentic iOS Home Screen app icons (ported verbatim from qfyz's game IosAppIcon.tsx),
 * plus crisp inline SVGs for the iOS status bar, Photos app, Camera HUD, and Settings rows.
 */

export type IosIconAppId =
  | "camera"
  | "photos"
  | "maps"
  | "bbs"
  | "contacts"
  | "settings";

const PHOTO_PETALS: ReadonlyArray<{ rot: number; fill: string }> = [
  { rot: 0, fill: "#FF9500" },
  { rot: 45, fill: "#FFCC00" },
  { rot: 90, fill: "#34C759" },
  { rot: 135, fill: "#30B0C7" },
  { rot: 180, fill: "#007AFF" },
  { rot: 225, fill: "#5856D6" },
  { rot: 270, fill: "#AF52DE" },
  { rot: 315, fill: "#FF3B30" },
];

const PHOTOS_PETALS_SVG = PHOTO_PETALS.map(
  (p) =>
    `<rect x="25.5" y="8.5" width="9" height="18" rx="4.5" fill="${p.fill}" fill-opacity="0.82" transform="rotate(${p.rot} 30 30)"/>`,
).join("");

export const IOS_APP_ICON_SVGS: Record<IosIconAppId, string> = {
  camera: `<svg viewBox="0 0 60 60" width="58" height="58" aria-hidden="true">
    <rect width="60" height="60" fill="#D8DCE2"/>
    <rect x="8" y="18" width="44" height="29" rx="5" fill="#2A2D34"/>
    <path d="M21 18L24.5 13H35.5L39 18H21Z" fill="#2A2D34"/>
    <circle cx="30" cy="32.5" r="10.5" fill="#14161A" stroke="#7A818E" stroke-width="2.2"/>
    <circle cx="30" cy="32.5" r="6" fill="#2B3D54"/>
    <circle cx="28" cy="30.5" r="2" fill="#8BB8E8" fill-opacity="0.65"/>
    <circle cx="44" cy="24" r="2" fill="#FFCC00"/>
  </svg>`,

  photos: `<svg viewBox="0 0 60 60" width="58" height="58" aria-hidden="true">
    <rect width="60" height="60" fill="#FFFFFF"/>
    ${PHOTOS_PETALS_SVG}
  </svg>`,

  maps: `<svg viewBox="0 0 60 60" width="58" height="58" aria-hidden="true">
    <rect width="60" height="60" fill="#F2EFE7"/>
    <rect x="0" y="0" width="26" height="26" fill="#BBE0AD"/>
    <rect x="34" y="34" width="26" height="26" fill="#B5D9F2"/>
    <path d="M0 30H60" stroke="#FFFFFF" stroke-width="7"/>
    <path d="M30 0V60" stroke="#FFD60A" stroke-width="6"/>
    <path d="M0 30H60" stroke="#E8E4DA" stroke-width="1"/>
    <circle cx="19" cy="41" r="10.5" fill="#007AFF" stroke="#FFFFFF" stroke-width="2.5"/>
    <path d="M19 35.5L23.2 44.8L19 42.6L14.8 44.8L19 35.5Z" fill="#FFFFFF"/>
  </svg>`,

  bbs: `<svg viewBox="0 0 60 60" width="58" height="58" aria-hidden="true">
    <rect width="60" height="60" fill="#1E3A5C"/>
    <rect x="1.5" y="1.5" width="57" height="57" rx="12.5" fill="none" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="1.5"/>
    <rect x="11" y="13" width="38" height="34" rx="7" fill="#FFFFFF" fill-opacity="0.14"/>
    <rect x="16" y="19" width="11" height="5" rx="2.5" fill="#E36E57"/>
    <rect x="30" y="19" width="14" height="5" rx="2.5" fill="#FFFFFF" fill-opacity="0.92"/>
    <rect x="16" y="28" width="28" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.86"/>
    <rect x="16" y="36" width="20" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.62"/>
  </svg>`,

  contacts: `<svg viewBox="0 0 60 60" width="58" height="58" aria-hidden="true">
    <rect width="60" height="60" fill="#34C759"/>
    <path d="M30 14C20.6 14 13 20.5 13 28.5C13 33.1 15.5 37.2 19.4 39.8L17.4 46.5L24.7 42.9C26.4 43.3 28.2 43.5 30 43.5C39.4 43.5 47 37 47 28.5C47 20.5 39.4 14 30 14Z" fill="#FFFFFF"/>
    <circle cx="24" cy="28.8" r="2.2" fill="#34C759"/>
    <circle cx="30" cy="28.8" r="2.2" fill="#34C759"/>
    <circle cx="36" cy="28.8" r="2.2" fill="#34C759"/>
  </svg>`,

  settings: `<svg viewBox="0 0 60 60" width="58" height="58" aria-hidden="true">
    <rect width="60" height="60" fill="#8E8E93"/>
    <circle cx="30" cy="30" r="18" fill="none" stroke="#3A3A3C" stroke-width="6" stroke-dasharray="4 4"/>
    <circle cx="30" cy="30" r="14" fill="#D1D1D6" stroke="#48484A" stroke-width="2.5"/>
    <circle cx="30" cy="30" r="6" fill="#58585D"/>
  </svg>`,
};

export function renderIosAppIcon(
  app: IosIconAppId,
  options?: {
    badgeCount?: number;
    keyHint?: string;
    showKeyHint?: boolean;
    darkInkWallpaper?: boolean;
  },
): string {
  const badgeCount = options?.badgeCount ?? 0;
  const badgeHtml =
    badgeCount > 0
      ? `<span class="ios-app-badge" aria-label="${badgeCount} 条未读">${badgeCount > 99 ? "99+" : badgeCount}</span>`
      : "";
  const keyHtml =
    options?.showKeyHint && options?.keyHint
      ? `<kbd class="ios-app-key ${options.darkInkWallpaper ? "on-light" : "on-dark"}">${options.keyHint}</kbd>`
      : "";

  return `
    <div class="ios-app-icon-shell">
      <div class="ios-app-icon-frame">${IOS_APP_ICON_SVGS[app]}</div>
      ${badgeHtml}
      ${keyHtml}
    </div>
  `;
}

/* ==================== iOS Status Bar SVGs ==================== */

export const IOS_STATUS_SIGNAL_SVG = `<svg width="15" height="11" viewBox="0 0 16 12" fill="currentColor" aria-hidden="true">
  <rect x="0.5" y="8" width="2.6" height="4" rx="0.7"/>
  <rect x="4.5" y="5.5" width="2.6" height="6.5" rx="0.7"/>
  <rect x="8.5" y="3" width="2.6" height="9" rx="0.7"/>
  <rect x="12.5" y="0.5" width="2.6" height="11.5" rx="0.7"/>
</svg>`;

export const IOS_STATUS_WIFI_SVG = `<svg width="14" height="11" viewBox="0 0 16 12" fill="none" aria-hidden="true">
  <path d="M1.4 4.1C5.1 0.8 10.9 0.8 14.6 4.1" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/>
  <path d="M4.1 6.9C6.3 4.9 9.7 4.9 11.9 6.9" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/>
  <circle cx="8" cy="10" r="1.45" fill="currentColor"/>
</svg>`;

export const IOS_STATUS_BATTERY_SVG = `<svg width="22" height="12" viewBox="0 0 25 13" fill="none" aria-hidden="true">
  <rect x="0.75" y="1.25" width="20.5" height="10.5" rx="2.8" stroke="currentColor" stroke-opacity="0.72" stroke-width="1.35"/>
  <rect x="2.75" y="3.25" width="15.5" height="6.5" rx="1.3" fill="currentColor"/>
  <path d="M22.6 4.5C23.4 4.8 23.9 5.55 23.9 6.5C23.9 7.45 23.4 8.2 22.6 8.5V4.5Z" fill="currentColor" fill-opacity="0.65"/>
</svg>`;

/* ==================== iOS Settings Section Square Icons ==================== */

export const IOS_SETTINGS_ICONS = {
  keyboard: `<span class="ios-set-badge" style="background:#5856D6;" aria-hidden="true">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="2.5"/>
      <line x1="6" y1="9" x2="6.01" y2="9"/>
      <line x1="10" y1="9" x2="10.01" y2="9"/>
      <line x1="14" y1="9" x2="14.01" y2="9"/>
      <line x1="18" y1="9" x2="18.01" y2="9"/>
      <line x1="6" y1="13" x2="6.01" y2="13"/>
      <line x1="18" y1="13" x2="18.01" y2="13"/>
      <line x1="9" y1="15" x2="15" y2="15"/>
    </svg>
  </span>`,

  speakerOn: `<span class="ios-set-badge" style="background:#FF3B30;" aria-hidden="true">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="#FFFFFF"/>
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
    </svg>
  </span>`,

  speakerOff: `<span class="ios-set-badge" style="background:#FF3B30;" aria-hidden="true">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="#FFFFFF"/>
      <line x1="22" y1="9" x2="16" y2="15"/>
      <line x1="16" y1="9" x2="22" y2="15"/>
    </svg>
  </span>`,

  graphics: `<span class="ios-set-badge" style="background:#007AFF;" aria-hidden="true">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="2" y="6" width="20" height="12" rx="4"/>
      <line x1="6" y1="12" x2="10" y2="12"/>
      <line x1="8" y1="10" x2="8" y2="14"/>
      <circle cx="15.5" cy="11" r="1" fill="#FFFFFF"/>
      <circle cx="18" cy="13" r="1" fill="#FFFFFF"/>
    </svg>
  </span>`,

  palette: `<span class="ios-set-badge" style="background:#FF9500;" aria-hidden="true">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="13.5" cy="6.5" r="0.8" fill="#FFFFFF"/>
      <circle cx="17.5" cy="10.5" r="0.8" fill="#FFFFFF"/>
      <circle cx="8.5" cy="7.5" r="0.8" fill="#FFFFFF"/>
      <circle cx="6.5" cy="12.5" r="0.8" fill="#FFFFFF"/>
      <path d="M12 2a10 10 0 0 0 0 20c1.3 0 2-.7 2-1.8 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.4 0-1.1.9-2 2-2h2.4A4.6 4.6 0 0 0 22 11c0-5-4.5-9-10-9z"/>
    </svg>
  </span>`,

  sliders: `<span class="ios-set-badge" style="background:#8E8E93;" aria-hidden="true">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round">
      <line x1="4" y1="7" x2="20" y2="7"/>
      <circle cx="9" cy="7" r="2.2" fill="#FFFFFF"/>
      <line x1="4" y1="17" x2="20" y2="17"/>
      <circle cx="15" cy="17" r="2.2" fill="#FFFFFF"/>
    </svg>
  </span>`,

  moon: `<span class="ios-set-badge" style="background:#3A3A3C;" aria-hidden="true">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="#FFFFFF" stroke="none">
      <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/>
    </svg>
  </span>`,
};

/* ==================== Shared iOS UI Micro Icons ==================== */

export const IOS_UI_ICONS = {
  caretLeft: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>`,
  caretRight: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>`,
  heartOutline: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`,
  heartFill: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`,
  heartMini: `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`,
  download: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  share: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>`,
  info: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8.2" x2="12.01" y2="8.2"/></svg>`,
  trash: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`,
  images: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5L5 20"/></svg>`,
  albums: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/></svg>`,
  checkCircle: `<svg width="20" height="20" viewBox="0 0 24 24" fill="#007AFF" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="8 12.2 10.8 15 16.2 9.4" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  reset: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`,
};
