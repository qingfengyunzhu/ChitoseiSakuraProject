import type { DecorAssetId, InstrumentKind } from "../types";

/**
 * Pure Flat Geometric SVG Icon Library (iOS 7 hairline & Windows 8 Metro style).
 * Replaces system emojis across HUD, Phone OS, Decor Editor, Modals, and Portal.
 */

export function flatIcon(name: string, size = 18): string {
  const s = size;
  switch (name) {
    case "book":
      return `<svg width="${s}" height="${s}" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="2.5" width="16" height="17"/><line x1="7" y1="2.5" x2="7" y2="19.5"/><line x1="10" y1="8" x2="15.5" y2="8"/><line x1="10" y1="12" x2="14.5" y2="12"/></svg>`;
    case "gomoku":
      return `<svg width="${s}" height="${s}" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2.5" y="2.5" width="17" height="17"/><line x1="8" y1="2.5" x2="8" y2="19.5" stroke-width="1"/><line x1="14" y1="2.5" x2="14" y2="19.5" stroke-width="1"/><line x1="2.5" y1="8" x2="19.5" y2="8" stroke-width="1"/><line x1="2.5" y1="14" x2="19.5" y2="14" stroke-width="1"/><circle cx="8" cy="8" r="2.6" fill="currentColor" stroke="none"/><circle cx="14" cy="14" r="2.6" fill="#ffffff" stroke="currentColor" stroke-width="1.4"/></svg>`;
    case "telescope":
      return `<svg width="${s}" height="${s}" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.5"><line x1="10.5" y1="13" x2="6.5" y2="20"/><line x1="10.5" y1="13" x2="14.5" y2="20"/><g transform="rotate(-24 11 10)"><rect x="2.5" y="7.5" width="15" height="5"/><rect x="17.5" y="6.5" width="3" height="7" fill="currentColor" stroke="none"/></g></svg>`;
    case "chalkboard":
      return `<svg width="${s}" height="${s}" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="3.5" width="18" height="14"/><line x1="5.5" y1="8.5" x2="12.5" y2="8.5"/><line x1="5.5" y1="12.5" x2="15.5" y2="12.5"/><line x1="1" y1="17.5" x2="21" y2="17.5"/></svg>`;
    case "radio":
      return `<svg width="${s}" height="${s}" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.6"><line x1="15" y1="5.5" x2="19" y2="2"/><rect x="2" y="5.5" width="18" height="13"/><line x1="5" y1="9.5" x2="11" y2="9.5" stroke-width="1.3"/><line x1="5" y1="12.5" x2="11" y2="12.5" stroke-width="1.3"/><line x1="5" y1="15.5" x2="11" y2="15.5" stroke-width="1.3"/><circle cx="15.5" cy="12" r="2.5"/></svg>`;
    case "piano":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.5" y="3" width="17" height="14"/><line x1="5.8" y1="3" x2="5.8" y2="17" stroke-width="1.1"/><line x1="10" y1="3" x2="10" y2="17" stroke-width="1.1"/><line x1="14.2" y1="3" x2="14.2" y2="17" stroke-width="1.1"/><rect x="4.5" y="3" width="2.6" height="8" fill="currentColor" stroke="none"/><rect x="8.7" y="3" width="2.6" height="8" fill="currentColor" stroke="none"/><rect x="12.9" y="3" width="2.6" height="8" fill="currentColor" stroke="none"/></svg>`;
    case "guitar":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="7.5" cy="13" r="4.8"/><circle cx="10.2" cy="9.5" r="3"/><circle cx="7.8" cy="12.6" r="1.4" fill="currentColor" stroke="none"/><line x1="12.2" y1="7.5" x2="17.8" y2="2" stroke-width="1.8"/></svg>`;
    case "drum":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><ellipse cx="10" cy="8.5" rx="7" ry="2.6"/><path d="M3 8.5V15.5C3 17 6.1 18 10 18C13.9 18 17 17 17 15.5V8.5"/><line x1="4" y1="3" x2="10" y2="8.5"/><line x1="16" y1="3" x2="10" y2="8.5"/></svg>`;
    case "bass":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4.5 14.5C3 13 3.5 10.5 5.5 9.8C6.6 9.4 7.4 8.2 8.2 7.5C9.4 6.5 11.4 7.4 11.4 9C11.4 10.2 12.2 10.8 12.5 11.8C13 13.6 10.8 16.2 8.2 16.2C6.4 16.2 5.3 15.3 4.5 14.5Z"/><line x1="11.2" y1="8.2" x2="17.8" y2="1.8" stroke-width="1.8"/><line x1="6.4" y1="12.2" x2="9.2" y2="14.2" stroke-width="1.3"/></svg>`;
    case "trumpet":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><line x1="2.5" y1="11" x2="13.5" y2="11"/><polygon points="13.5,11 18,7.5 18,14.5"/><rect x="6.5" y="11" width="5.5" height="3.2" rx="1.2"/><line x1="8" y1="8.2" x2="8" y2="11"/><line x1="9.6" y1="8.2" x2="9.6" y2="11"/><line x1="11.2" y1="8.2" x2="11.2" y2="11"/></svg>`;
    case "violin":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="7.6" cy="13.4" r="3.8"/><circle cx="10.2" cy="9.6" r="2.4"/><line x1="11.8" y1="7.8" x2="16.8" y2="2.6" stroke-width="1.6"/><line x1="4" y1="16.5" x2="17.5" y2="6.5" stroke-width="1.1"/></svg>`;
    case "volumeOn":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="3,7.5 7.5,7.5 12,4 12,16 7.5,12.5 3,12.5"/><path d="M15 7.2a4 4 0 0 1 0 5.6"/><path d="M17.2 5a7 7 0 0 1 0 10"/></svg>`;
    case "volumeOff":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="3,7.5 7.5,7.5 12,4 12,16 7.5,12.5 3,12.5"/><line x1="14.5" y1="7.5" x2="18.5" y2="12.5"/><line x1="18.5" y1="7.5" x2="14.5" y2="12.5"/></svg>`;
    case "edit":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M13.5 3.5l3 3L6.5 16.5H3.5v-3L13.5 3.5z"/></svg>`;
    case "brush":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M15.5 3.5l1 1-7.5 7.5-2-2 8.5-6.5z"/><path d="M7 12c-1.8 0-3 1.4-3 3.2 0 .6-.4 1.1-1 1.3h3.2c2.1 0 3.3-1.4 3.3-3.2 0-.5-.2-.9-.5-1.3"/></svg>`;
    case "bbs":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.5" y="3" width="15" height="11"/><polyline points="5.5,14 5.5,17.5 9.5,14"/><line x1="5.5" y1="7" x2="14.5" y2="7"/><line x1="5.5" y1="10.2" x2="11.5" y2="10.2"/></svg>`;
    case "smile":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10" cy="10" r="8"/><circle cx="7.2" cy="8.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="12.8" cy="8.2" r="1.1" fill="currentColor" stroke="none"/><path d="M6.5 12.2Q10 15.2 13.5 12.2"/></svg>`;
    case "phone":
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="1.5" width="12" height="17"/><line x1="8" y1="15.5" x2="12" y2="15.5"/></svg>`;
    default:
      return `<svg width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="3" width="14" height="14"/></svg>`;
  }
}

export function instrumentFlatIcon(kind: InstrumentKind, size = 18): string {
  return flatIcon(kind, size);
}

export function weatherFlatIcon(weather: string, size = 28): string {
  const s = size;
  if (weather === "clear" || weather === "sun") {
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none"><circle cx="18" cy="18" r="7.5" fill="#FACC15" stroke="#111111" stroke-width="1.8"/><line x1="18" y1="3.8" x2="18" y2="7.5" stroke="#111111" stroke-width="1.8"/><line x1="18" y1="28.5" x2="18" y2="32.2" stroke="#111111" stroke-width="1.8"/><line x1="3.8" y1="18" x2="7.5" y2="18" stroke="#111111" stroke-width="1.8"/><line x1="28.5" y1="18" x2="32.2" y2="18" stroke="#111111" stroke-width="1.8"/><line x1="8" y1="8" x2="10.6" y2="10.6" stroke="#111111" stroke-width="1.8"/><line x1="25.4" y1="25.4" x2="28" y2="28" stroke="#111111" stroke-width="1.8"/><line x1="28" y1="8" x2="25.4" y2="10.6" stroke="#111111" stroke-width="1.8"/><line x1="10.6" y1="25.4" x2="8" y2="28" stroke="#111111" stroke-width="1.8"/></svg>`;
  }
  if (weather === "cloudy" || weather === "partly") {
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none"><circle cx="24" cy="13" r="6.5" fill="#FACC15" stroke="#111111" stroke-width="1.7"/><path d="M9 28 H26 A5.5 5.5 0 0 0 26.4 17.4 A7.5 7.5 0 0 0 11.4 16.6 A5.5 5.5 0 0 0 9 28 Z" fill="#FFFFFF" stroke="#111111" stroke-width="1.8"/></svg>`;
  }
  if (weather === "rain") {
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none"><path d="M8 22 H27 A5.5 5.5 0 0 0 27.4 11.6 A7.5 7.5 0 0 0 12 10.8 A5.5 5.5 0 0 0 8 22 Z" fill="#EBEBEB" stroke="#111111" stroke-width="1.8"/><line x1="13" y1="25.5" x2="11" y2="30.5" stroke="#1D4ED8" stroke-width="2"/><line x1="19" y1="25.5" x2="17" y2="31.5" stroke="#1D4ED8" stroke-width="2"/><line x1="25" y1="25.5" x2="23" y2="30.5" stroke="#1D4ED8" stroke-width="2"/></svg>`;
  }
  if (weather === "snow") {
    return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none"><path d="M8 22 H27 A5.5 5.5 0 0 0 27.4 11.6 A7.5 7.5 0 0 0 12 10.8 A5.5 5.5 0 0 0 8 22 Z" fill="#FFFFFF" stroke="#111111" stroke-width="1.8"/><rect x="12" y="26" width="3" height="3" fill="#1D4ED8"/><rect x="17.5" y="29" width="3" height="3" fill="#1D4ED8"/><rect x="23" y="26" width="3" height="3" fill="#1D4ED8"/></svg>`;
  }
  return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" fill="none"><path d="M8 26 H27 A6 6 0 0 0 27.4 14.6 A8 8 0 0 0 11.6 13.8 A6 6 0 0 0 8 26 Z" fill="#EBEBEB" stroke="#111111" stroke-width="1.8"/></svg>`;
}

export function emoteFlatIcon(id: string, size = 18): string {
  const s = size;
  switch (id) {
    case "Smile":
      return flatIcon("smile", s);
    case "Surprised":
      return `<svg width="${s}" height="${s}" viewBox="0 0 18 18" fill="none"><circle cx="9" cy="9" r="7.5" fill="#FACC15" stroke="#111111" stroke-width="1.2"/><rect x="8.1" y="4.2" width="1.8" height="5.6" fill="#111111"/><rect x="8.1" y="11.4" width="1.8" height="2" fill="#111111"/></svg>`;
    case "Thinking":
      return `<svg width="${s}" height="${s}" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.5" y="2.5" width="15" height="11"/><rect x="4.8" y="7" width="1.8" height="1.8" fill="currentColor" stroke="none"/><rect x="8.1" y="7" width="1.8" height="1.8" fill="currentColor" stroke="none"/><rect x="11.4" y="7" width="1.8" height="1.8" fill="currentColor" stroke="none"/></svg>`;
    case "Angry":
      return `<svg width="${s}" height="${s}" viewBox="0 0 18 18" fill="none"><rect x="2" y="2" width="14" height="14" fill="#D93829"/><path d="M6 6L12 12M12 6L6 12" stroke="#FFFFFF" stroke-width="1.8"/></svg>`;
    case "Cry":
      return `<svg width="${s}" height="${s}" viewBox="0 0 18 18" fill="none"><path d="M9 2.5C9 2.5 4 8.2 4 11.4A5 5 0 0 0 14 11.4C14 8.2 9 2.5 9 2.5Z" fill="#1D4ED8"/></svg>`;
    case "Act_Wave":
      return `<svg width="${s}" height="${s}" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 11V5.5M7 10V3.5M10 10V4M13 11V6"/><path d="M4 11C4 14 6.2 15.5 9 15.5C11.8 15.5 13.5 13.8 13.5 11"/></svg>`;
    case "Act_Think":
      return `<svg width="${s}" height="${s}" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="9" cy="9" r="7"/><path d="M7.2 7.2a2 2 0 0 1 3.8.8c0 1.4-2 1.6-2 3"/><rect x="8.2" y="13" width="1.6" height="1.6" fill="currentColor" stroke="none"/></svg>`;
    case "Act_Lie":
      return `<svg width="${s}" height="${s}" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5"><line x1="2" y1="13" x2="16" y2="13"/><rect x="2" y="9" width="14" height="4"/><circle cx="5.2" cy="7.2" r="1.5"/></svg>`;
    case "Act_Jump":
      return `<svg width="${s}" height="${s}" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7"><line x1="9" y1="15" x2="9" y2="4"/><polyline points="4.5,8.5 9,4 13.5,8.5"/></svg>`;
    default:
      return flatIcon("smile", s);
  }
}

export function decorFlatIcon(id: DecorAssetId, size = 24): string {
  const s = size;
  switch (id) {
    case "student_desk_set":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="24" height="12"/><rect x="9" y="20" width="14" height="8"/></svg>`;
    case "student_desk":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="8" width="24" height="16"/><line x1="8" y1="12" x2="24" y2="12" stroke-width="1.2"/></svg>`;
    case "chair":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="8" y="8" width="16" height="16"/><line x1="8" y1="12" x2="24" y2="12" stroke-width="2.4"/></svg>`;
    case "table_2":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="10" width="24" height="12"/><rect x="8" y="5" width="5" height="3" fill="currentColor" stroke="none"/><rect x="19" y="5" width="5" height="3" fill="currentColor" stroke="none"/></svg>`;
    case "table_4":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="8" width="20" height="16"/><rect x="9" y="3" width="5" height="3" fill="currentColor" stroke="none"/><rect x="18" y="3" width="5" height="3" fill="currentColor" stroke="none"/><rect x="9" y="26" width="5" height="3" fill="currentColor" stroke="none"/><rect x="18" y="26" width="5" height="3" fill="currentColor" stroke="none"/></svg>`;
    case "table_6":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="9" width="26" height="14"/><rect x="6" y="4" width="4" height="3" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="3" fill="currentColor" stroke="none"/><rect x="22" y="4" width="4" height="3" fill="currentColor" stroke="none"/><rect x="6" y="25" width="4" height="3" fill="currentColor" stroke="none"/><rect x="14" y="25" width="4" height="3" fill="currentColor" stroke="none"/><rect x="22" y="25" width="4" height="3" fill="currentColor" stroke="none"/></svg>`;
    case "single_sofa":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="7" width="22" height="18"/><line x1="9" y1="7" x2="9" y2="21"/><line x1="23" y1="7" x2="23" y2="21"/><line x1="9" y1="13" x2="23" y2="13"/></svg>`;
    case "bookshelf":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="3" width="22" height="26"/><line x1="5" y1="12" x2="27" y2="12"/><line x1="5" y1="21" x2="27" y2="21"/><rect x="9" y="6" width="3" height="6" fill="currentColor" stroke="none"/><rect x="14" y="5" width="3" height="7" fill="currentColor" stroke="none"/><rect x="19" y="14" width="4" height="7" fill="currentColor" stroke="none"/></svg>`;
    case "utility_rack":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="4" width="22" height="24"/><line x1="5" y1="12" x2="27" y2="12"/><line x1="5" y1="20" x2="27" y2="20"/><rect x="9" y="15" width="6" height="5"/><rect x="17" y="7" width="6" height="5"/></svg>`;
    case "metal_locker":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="3" width="20" height="26"/><line x1="16" y1="3" x2="16" y2="29"/><line x1="9" y1="8" x2="13" y2="8"/><line x1="19" y1="8" x2="23" y2="8"/></svg>`;
    case "blackboard_podium":
      return flatIcon("chalkboard", s);
    case "pc_set":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="5" width="24" height="16"/><line x1="16" y1="21" x2="16" y2="27"/><line x1="10" y1="27" x2="22" y2="27"/></svg>`;
    case "book_set":
      return flatIcon("book", s);
    case "gomoku_board":
      return flatIcon("gomoku", s);
    case "piano":
      return flatIcon("piano", s);
    case "guitar_stand":
      return flatIcon("guitar", s);
    case "drum_kit":
      return flatIcon("drum", s);
    case "bass_stand":
      return flatIcon("bass", s);
    case "trumpet_stand":
      return flatIcon("trumpet", s);
    case "violin_case":
      return flatIcon("violin", s);
    case "cassette_recorder":
      return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="9" width="26" height="16"/><line x1="9" y1="9" x2="9" y2="5"/><line x1="23" y1="9" x2="23" y2="5"/><line x1="9" y1="5" x2="23" y2="5"/><circle cx="8" cy="17" r="3"/><circle cx="24" cy="17" r="3"/><rect x="12.5" y="13.5" width="7" height="7"/><circle cx="14.6" cy="17" r="1" fill="currentColor" stroke="none"/><circle cx="17.4" cy="17" r="1" fill="currentColor" stroke="none"/></svg>`;
  }
}
