/**
 * Generates Mondrian × Flat (Windows 8 Metro / iOS 7) redesigned Figma-editable UI assets
 * for 千岁樱学园 based on 细调修改/ui改进意见.md:
 *
 * 1. Primary neutral palette: Black / White / Greys; high-recognition accents:
 *    Royal Blue (#1D4ED8), Bright Yellow (#FACC15), Vermilion Red (#D93829).
 * 2. Authentic Chinese font family: 方正品尚黑简体 (Regular / Medium / DemiBold / Bold)
 *    copied from 素材/字体/ into app/figma-export-mondrian-flat/assets/fonts/.
 * 3. Zero emojis — replaced with crisp iOS 7 hairline & Windows 8 Metro flat geometric icons.
 * 4. Minimal, stripped-down copy — zero verbose explanatory text.
 * 5. Pure flat design — zero drop shadows, zero blur/glass gloss, clean structural lines.
 * 6. Uses authentic school crest & wordmark PNGs from 素材/校徽校名/ (never hand-drawn).
 * 7. Authentic Piet Mondrian grid composition for Login Screen & Virtual Phone Wallpaper.
 *
 * Output directory: app/figma-export-mondrian-flat/ (current project UI sync)
 * Run:
 *   node app/tools/export_figma_ui_mondrian_flat.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.resolve(__dirname, "..", "..");
const OUT_DIR = path.join(WORKSPACE, "app", "figma-export-mondrian-flat");
const FONTS_OUT = path.join(OUT_DIR, "assets", "fonts");
const SCHOOL_OUT = path.join(OUT_DIR, "assets", "school");

fs.mkdirSync(FONTS_OUT, { recursive: true });
fs.mkdirSync(SCHOOL_OUT, { recursive: true });

for (const f of fs.readdirSync(OUT_DIR)) {
  if (/^\d{2}_.*\.svg$/i.test(f)) {
    fs.unlinkSync(path.join(OUT_DIR, f));
  }
}

// ============================================================================
// Copy authentic 方正品尚黑 fonts & school crest/wordmark PNGs into export package
// (mirrors app/client/public/assets/fonts & /assets/ui)
// ============================================================================
for (const f of fs.readdirSync(FONTS_OUT)) {
  fs.unlinkSync(path.join(FONTS_OUT, f));
}
const fontCopies = [
  ["方正品尚黑简体.OTF", "FZPinShangHei-Regular.otf"],
  ["方正品尚黑简体 Medium.OTF", "FZPinShangHei-Medium.otf"],
  ["方正品尚黑简体 DemiBold.OTF", "FZPinShangHei-DemiBold.otf"],
  ["方正品尚黑简体 Bold.OTF", "FZPinShangHei-Bold.otf"],
  ["FZFengYKSJ.TTF", "FZFengYKSJ.ttf"],
];
for (const [srcName, dstName] of fontCopies) {
  const src = path.join(WORKSPACE, "素材", "字体", srcName);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(FONTS_OUT, dstName));
  }
}

// Clean old school asset files before syncing freshly re-exported assets
for (const f of fs.readdirSync(SCHOOL_OUT)) {
  fs.unlinkSync(path.join(SCHOOL_OUT, f));
}

const schoolCopies = [
  ["学校校名_朱红色.png", "school_lockup_vermilion.png"],
  ["学校校名_宝蓝色.png", "school_lockup_blue.png"],
  ["宝蓝校名.png", "school_name_blue.png"],
  ["朱红校名.png", "school_name_vermilion.png"],
  ["白校名.png", "school_name_white.png"],
  ["朱红校徽.png", "school_crest_vermilion.png"],
  ["宝蓝校徽.png", "school_crest_blue.png"],
];
const schoolDataUri = {};
for (const [srcName, dstName] of schoolCopies) {
  const src = path.join(WORKSPACE, "素材", "校徽校名", srcName);
  if (fs.existsSync(src)) {
    const buf = fs.readFileSync(src);
    fs.writeFileSync(path.join(SCHOOL_OUT, dstName), buf);
    schoolDataUri[dstName] = `data:image/png;base64,${buf.toString("base64")}`;
  }
}

// ============================================================================
// 1. Mondrian Flat Design Tokens JSON
// ============================================================================
const tokens = {
  $metadata: {
    tokenSetOrder: ["light", "dark", "global"],
    designLanguage: "Mondrian Flat (Black/White/Grey + Royal Blue / Bright Yellow / Vermilion Red · 方正品尚黑 · Metro/iOS7 Flat Icons)",
    updatedAt: "2026-12-23",
  },
  global: {
    radius: {
      none: { value: "0px", type: "borderRadius" },
      xs: { value: "2px", type: "borderRadius" },
      sm: { value: "4px", type: "borderRadius" },
      pill: { value: "999px", type: "borderRadius" },
    },
    fontFamilies: {
      sans: { value: "FZPinShangHei, 方正品尚黑简体, PingFang SC, Microsoft YaHei, sans-serif", type: "fontFamilies" },
      handwriting: { value: "FZFengYKSJ, KaiTi, STKaiti, serif", type: "fontFamilies" },
      mono: { value: "Consolas, FZPinShangHei, monospace", type: "fontFamilies" },
    },
    accents: {
      royalBlue: { value: "#1D4ED8", type: "color" },
      royalBlueDark: { value: "#1438A3", type: "color" },
      brightYellow: { value: "#FACC15", type: "color" },
      brightYellowInk: { value: "#111111", type: "color" },
      vermilionRed: { value: "#D93829", type: "color" },
      vermilionDark: { value: "#A82419", type: "color" },
    },
  },
  light: {
    canvas: { value: "#F3F3F3", type: "color" },
    surface: { value: "#FFFFFF", type: "color" },
    surfaceAlt: { value: "#EBEBEB", type: "color" },
    border: { value: "#D4D4D4", type: "color" },
    borderStrong: { value: "#111111", type: "color" },
    ink: { value: "#111111", type: "color" },
    inkSecondary: { value: "#525252", type: "color" },
    inkMuted: { value: "#858585", type: "color" },
  },
  dark: {
    canvas: { value: "#141414", type: "color" },
    surface: { value: "#1F1F1F", type: "color" },
    surfaceAlt: { value: "#2A2A2A", type: "color" },
    border: { value: "#3A3A3A", type: "color" },
    ink: { value: "#FFFFFF", type: "color" },
    inkSecondary: { value: "#C4C4C4", type: "color" },
    inkMuted: { value: "#8A8A8A", type: "color" },
  },
};

fs.writeFileSync(
  path.join(OUT_DIR, "mondrian-flat-figma-tokens.json"),
  JSON.stringify(tokens, null, 2),
  "utf-8",
);

// ============================================================================
// Palette, Font Stack & Pure Flat Helpers
// ============================================================================
const FONT = "'FZPinShangHei', '方正品尚黑简体', 'PingFang SC', 'Microsoft YaHei', sans-serif";
const HAND_FONT = "'FZFengYKSJ', 'KaiTi', 'STKaiti', serif";
const MONO = "Consolas, 'FZPinShangHei', ui-monospace, monospace";
const FONT_DIR = path.join(WORKSPACE, "app", "client", "public", "assets", "portraits");
const PORTRAIT_DATA = {};
const PORTRAIT_FILES = ["01_kobayashi_misono.webp", "04_uejou_ise.webp", "05_sakuraba_hoshiki.webp"];
for (const pf of PORTRAIT_FILES) {
  const src = path.join(FONT_DIR, pf);
  if (fs.existsSync(src)) {
    PORTRAIT_DATA[pf] = `data:image/webp;base64,${fs.readFileSync(src).toString("base64")}`;
  }
}

const P = {
  black: "#111111",
  charcoal: "#222222",
  darkSurface: "#1B1B1B",
  darkBorder: "#3A3A3A",
  greyDark: "#525252",
  greyMid: "#858585",
  greyLine: "#D4D4D4",
  greySoft: "#EBEBEB",
  canvas: "#F4F4F4",
  white: "#FFFFFF",
  blue: "#1D4ED8",     // 宝蓝色
  blueTint: "#EBF1FF",
  yellow: "#FACC15",   // 明黄色
  yellowTint: "#FEF9DB",
  red: "#D93829",      // 朱红色（与真实校徽校名一致）
  redTint: "#FCECEB",
  chalkboard: "#1D362B",
  woodFlat: "#D8BA84",
};

const FONT_FACE_CSS = `
    @font-face {
      font-family: 'FZPinShangHei';
      src: url('./assets/fonts/FZPinShangHei-Regular.otf') format('opentype');
      font-weight: 400;
      font-style: normal;
    }
    @font-face {
      font-family: 'FZPinShangHei';
      src: url('./assets/fonts/FZPinShangHei-Medium.otf') format('opentype');
      font-weight: 500;
      font-style: normal;
    }
    @font-face {
      font-family: 'FZPinShangHei';
      src: url('./assets/fonts/FZPinShangHei-DemiBold.otf') format('opentype');
      font-weight: 600;
      font-style: normal;
    }
    @font-face {
      font-family: 'FZPinShangHei';
      src: url('./assets/fonts/FZPinShangHei-Bold.otf') format('opentype');
      font-weight: 700 800;
      font-style: normal;
    }
    @font-face {
      font-family: 'FZFengYKSJ';
      src: url('./assets/fonts/FZFengYKSJ.ttf') format('truetype');
      font-weight: 400;
      font-style: normal;
    }
`;

function wrapSvg(id, body, w = 1440, h = 900) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">
  <defs>
    <style>${FONT_FACE_CSS}</style>
  </defs>
  <g id="${id}">
${body}
  </g>
</svg>
`;
}

// Pure flat UI primitives (NO shadows, NO gradients, NO blur)
function flatBtn(x, y, w, h, label, variant = "white", opts = {}) {
  const r = opts.r ?? 2;
  const styles = {
    blue: { bg: P.blue, stroke: P.blue, text: P.white },
    red: { bg: P.red, stroke: P.red, text: P.white },
    yellow: { bg: P.yellow, stroke: P.yellow, text: P.black },
    black: { bg: P.black, stroke: P.black, text: P.white },
    dark: { bg: "#2A2A2A", stroke: "#4A4A4A", text: P.white },
    grey: { bg: P.greySoft, stroke: P.greyLine, text: P.black },
    white: { bg: P.white, stroke: P.greyLine, text: P.black },
  };
  const s = styles[variant] || styles.white;
  const fs = opts.fontSize ?? 13;
  const fw = opts.weight ?? 600;
  const tx = opts.textX ?? x + w / 2;
  const anchor = opts.anchor ?? "middle";
  const ty = y + h / 2 + fs * 0.36;
  return `
    <g>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${s.bg}" stroke="${s.stroke}" stroke-width="${opts.strokeWidth ?? 1.2}" />
      ${opts.iconSvg || ""}
      ${label ? `<text x="${tx}" y="${ty}" text-anchor="${anchor}" fill="${opts.textColor || s.text}" font-family="${FONT}" font-size="${fs}" font-weight="${fw}">${label}</text>` : ""}
    </g>`;
}

function flatInput(x, y, w, h, text, opts = {}) {
  const dark = Boolean(opts.dark);
  const bg = dark ? "#242424" : P.canvas;
  const stroke = dark ? "#4A4A4A" : "#BDBDBD";
  const col = opts.muted ? (dark ? "#9A9A9A" : P.greyMid) : dark ? P.white : P.black;
  const fs = opts.fontSize ?? 13.5;
  const font = opts.mono ? MONO : FONT;
  return `
    <g>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${opts.r ?? 2}" fill="${bg}" stroke="${stroke}" stroke-width="1.2" />
      <text x="${x + 14}" y="${y + h / 2 + fs * 0.36}" fill="${col}" font-family="${font}" font-size="${fs}" font-weight="400">${text}</text>
    </g>`;
}

function flatKey(x, y, w, h, label, dark = false) {
  return `
    <g>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${dark ? "#2E2E2E" : P.greySoft}" stroke="${dark ? "#555555" : "#BDBDBD"}" stroke-width="1" />
      <text x="${x + w / 2}" y="${y + h / 2 + 3.6}" text-anchor="middle" fill="${dark ? P.white : P.charcoal}" font-family="${MONO}" font-size="10" font-weight="700">${label}</text>
    </g>`;
}

// ============================================================================
// Pure Flat iOS 7 Hairline & Windows 8 Metro Geometric Icon Library (ZERO Emojis)
// ============================================================================
const FLAT_ICONS = {
  // iOS 7 clean hairline exit icon
  exit(x, y, s = 18, col = P.black) {
    return `<g transform="translate(${x},${y}) scale(${s / 18})">
      <path d="M10 2H3V16H10" stroke="${col}" stroke-width="1.6" stroke-linecap="square" />
      <path d="M7 9H16M12.5 5.5L16 9L12.5 12.5" stroke="${col}" stroke-width="1.6" stroke-linecap="square" />
    </g>`;
  },

  // iOS 7 flat smartphone icon
  phone(x, y, s = 20, col = P.black) {
    return `<g transform="translate(${x},${y}) scale(${s / 20})">
      <rect x="4" y="1.5" width="12" height="17" rx="1.5" stroke="${col}" stroke-width="1.6" />
      <line x1="8" y1="15.5" x2="12" y2="15.5" stroke="${col}" stroke-width="1.5" />
    </g>`;
  },

  // Windows 8 Metro pure flat geometric app tile (white monochrome glyph on flat solid block)
  metroTile(x, y, s, bg, glyphSvg, border = "none") {
    return `<g>
      <rect x="${x}" y="${y}" width="${s}" height="${s}" rx="0" fill="${bg}" stroke="${border}" stroke-width="${border === "none" ? 0 : 1.5}" />
      ${glyphSvg}
    </g>`;
  },

  appCamera(x, y, s = 74) {
    const cx = x + s / 2;
    const cy = y + s / 2 - 4;
    return FLAT_ICONS.metroTile(
      x, y, s, P.black,
      `<rect x="${cx - 17}" y="${cy - 10}" width="34" height="22" stroke="${P.white}" stroke-width="2" />
       <path d="M${cx - 8} ${cy - 10} L${cx - 5} ${cy - 15} H${cx + 5} L${cx + 8} ${cy - 10}" stroke="${P.white}" stroke-width="2" />
       <circle cx="${cx}" cy="${cy + 1}" r="6.5" stroke="${P.white}" stroke-width="2" />
       <circle cx="${cx + 11}" cy="${cy - 5}" r="1.6" fill="${P.yellow}" />`
    );
  },

  appGallery(x, y, s = 74) {
    const cx = x + s / 2;
    const cy = y + s / 2 - 4;
    return FLAT_ICONS.metroTile(
      x, y, s, P.yellow,
      `<rect x="${cx - 16}" y="${cy - 12}" width="32" height="24" stroke="${P.black}" stroke-width="2" />
       <polyline points="${cx - 16},${cy + 7} ${cx - 5},${cy - 3} ${cx + 3},${cy + 4} ${cx + 9},${cy - 1} ${cx + 16},${cy + 7}" stroke="${P.black}" stroke-width="2" />
       <circle cx="${cx - 7}" cy="${cy - 6}" r="2.2" fill="${P.black}" />`
    );
  },

  appMap(x, y, s = 74) {
    const cx = x + s / 2;
    const cy = y + s / 2 - 4;
    return FLAT_ICONS.metroTile(
      x, y, s, P.blue,
      `<path d="M${cx} ${cy - 14} C${cx + 7.5} ${cy - 14} ${cx + 12} ${cy - 8.5} ${cx + 12} ${cy - 2} C${cx + 12} ${cy + 6} ${cx} ${cy + 15} ${cx} ${cy + 15} C${cx} ${cy + 15} ${cx - 12} ${cy + 6} ${cx - 12} ${cy - 2} C${cx - 12} ${cy - 8.5} ${cx - 7.5} ${cy - 14} ${cx} ${cy - 14} Z" stroke="${P.white}" stroke-width="2" />
       <circle cx="${cx}" cy="${cy - 2}" r="3.6" fill="${P.yellow}" />`
    );
  },

  appBbs(x, y, s = 74) {
    const cx = x + s / 2;
    const cy = y + s / 2 - 4;
    return FLAT_ICONS.metroTile(
      x, y, s, P.white,
      `<rect x="${cx - 16}" y="${cy - 12}" width="32" height="20" stroke="${P.black}" stroke-width="2" />
       <polyline points="${cx - 9},${cy + 8} ${cx - 9},${cy + 15} ${cx - 1},${cy + 8}" stroke="${P.black}" stroke-width="2" fill="${P.white}" />
       <line x1="${cx - 10}" y1="${cy - 5}" x2="${cx + 10}" y2="${cy - 5}" stroke="${P.blue}" stroke-width="2" />
       <line x1="${cx - 10}" y1="${cy + 1}" x2="${cx + 4}" y2="${cy + 1}" stroke="${P.black}" stroke-width="2" />`,
      P.black
    );
  },

  appContacts(x, y, s = 74) {
    const cx = x + s / 2;
    const cy = y + s / 2 - 4;
    return FLAT_ICONS.metroTile(
      x, y, s, P.red,
      `<circle cx="${cx}" cy="${cy - 6}" r="6" stroke="${P.white}" stroke-width="2" />
       <path d="M${cx - 13} ${cy + 13} C${cx - 13} ${cy + 5} ${cx + 13} ${cy + 5} ${cx + 13} ${cy + 13}" stroke="${P.white}" stroke-width="2" />`
    );
  },

  appSettings(x, y, s = 74) {
    const cx = x + s / 2;
    const cy = y + s / 2 - 4;
    const spokes = [0, 45, 90, 135]
      .map((deg) => `<line x1="${cx - 15}" y1="${cy}" x2="${cx + 15}" y2="${cy}" stroke="${P.white}" stroke-width="2.6" transform="rotate(${deg} ${cx} ${cy})" />`)
      .join("");
    return FLAT_ICONS.metroTile(
      x, y, s, "#3A3A3A",
      `${spokes}
       <circle cx="${cx}" cy="${cy}" r="10.5" fill="#3A3A3A" stroke="${P.white}" stroke-width="2.2" />
       <circle cx="${cx}" cy="${cy}" r="4" fill="#3A3A3A" stroke="${P.white}" stroke-width="2" />`
    );
  },

  // Clean iOS 7 flat hairline icons for tools / modals / instruments
  piano(x, y, s = 20, col = P.black) {
    return `<g transform="translate(${x},${y}) scale(${s / 20})">
      <rect x="1.5" y="3" width="17" height="14" stroke="${col}" stroke-width="1.5" />
      <line x1="5.8" y1="3" x2="5.8" y2="17" stroke="${col}" stroke-width="1.1" />
      <line x1="10" y1="3" x2="10" y2="17" stroke="${col}" stroke-width="1.1" />
      <line x1="14.2" y1="3" x2="14.2" y2="17" stroke="${col}" stroke-width="1.1" />
      <rect x="4.5" y="3" width="2.6" height="8" fill="${col}" />
      <rect x="8.7" y="3" width="2.6" height="8" fill="${col}" />
      <rect x="12.9" y="3" width="2.6" height="8" fill="${col}" />
    </g>`;
  },

  guitar(x, y, s = 20, col = P.black) {
    return `<g transform="translate(${x},${y}) scale(${s / 20})">
      <circle cx="7.5" cy="13" r="4.8" stroke="${col}" stroke-width="1.5" />
      <circle cx="10.2" cy="9.5" r="3" stroke="${col}" stroke-width="1.4" />
      <circle cx="7.8" cy="12.6" r="1.4" fill="${col}" />
      <line x1="12.2" y1="7.5" x2="17.8" y2="2" stroke="${col}" stroke-width="1.8" />
    </g>`;
  },

  drum(x, y, s = 20, col = P.black) {
    return `<g transform="translate(${x},${y}) scale(${s / 20})">
      <ellipse cx="10" cy="8.5" rx="7" ry="2.6" stroke="${col}" stroke-width="1.5" />
      <path d="M3 8.5V15.5C3 17 6.1 18 10 18C13.9 18 17 17 17 15.5V8.5" stroke="${col}" stroke-width="1.5" />
      <line x1="4" y1="3" x2="10" y2="8.5" stroke="${col}" stroke-width="1.4" />
      <line x1="16" y1="3" x2="10" y2="8.5" stroke="${col}" stroke-width="1.4" />
    </g>`;
  },

  book(x, y, s = 22, col = P.black) {
    return `<g transform="translate(${x},${y}) scale(${s / 22})">
      <rect x="3" y="2.5" width="16" height="17" stroke="${col}" stroke-width="1.6" />
      <line x1="7" y1="2.5" x2="7" y2="19.5" stroke="${col}" stroke-width="1.4" />
      <line x1="10" y1="8" x2="15.5" y2="8" stroke="${col}" stroke-width="1.4" />
      <line x1="10" y1="12" x2="14.5" y2="12" stroke="${col}" stroke-width="1.4" />
    </g>`;
  },

  gomoku(x, y, s = 22, col = P.black) {
    return `<g transform="translate(${x},${y}) scale(${s / 22})">
      <rect x="2.5" y="2.5" width="17" height="17" stroke="${col}" stroke-width="1.5" />
      <line x1="8" y1="2.5" x2="8" y2="19.5" stroke="${col}" stroke-width="1" />
      <line x1="14" y1="2.5" x2="14" y2="19.5" stroke="${col}" stroke-width="1" />
      <line x1="2.5" y1="8" x2="19.5" y2="8" stroke="${col}" stroke-width="1" />
      <line x1="2.5" y1="14" x2="19.5" y2="14" stroke="${col}" stroke-width="1" />
      <circle cx="8" cy="8" r="2.6" fill="${col}" />
      <circle cx="14" cy="14" r="2.6" fill="${P.white}" stroke="${col}" stroke-width="1.3" />
    </g>`;
  },

  telescope(x, y, s = 22, col = P.black) {
    return `<g transform="translate(${x},${y}) scale(${s / 22})">
      <line x1="10.5" y1="13" x2="6.5" y2="20" stroke="${col}" stroke-width="1.5" />
      <line x1="10.5" y1="13" x2="14.5" y2="20" stroke="${col}" stroke-width="1.5" />
      <g transform="rotate(-24 11 10)">
        <rect x="2.5" y="7.5" width="15" height="5" stroke="${col}" stroke-width="1.5" />
        <rect x="17.5" y="6.5" width="3" height="7" fill="${col}" />
      </g>
    </g>`;
  },

  chalkboard(x, y, s = 22, col = P.black) {
    return `<g transform="translate(${x},${y}) scale(${s / 22})">
      <rect x="2" y="3.5" width="18" height="14" stroke="${col}" stroke-width="1.6" />
      <line x1="5.5" y1="8.5" x2="12.5" y2="8.5" stroke="${col}" stroke-width="1.4" />
      <line x1="5.5" y1="12.5" x2="15.5" y2="12.5" stroke="${col}" stroke-width="1.4" />
      <line x1="1" y1="17.5" x2="21" y2="17.5" stroke="${col}" stroke-width="1.6" />
    </g>`;
  },

  radio(x, y, s = 22, col = P.black) {
    return `<g transform="translate(${x},${y}) scale(${s / 22})">
      <line x1="15" y1="5.5" x2="19" y2="2" stroke="${col}" stroke-width="1.5" />
      <rect x="2" y="5.5" width="18" height="13" stroke="${col}" stroke-width="1.6" />
      <line x1="5" y1="9.5" x2="11" y2="9.5" stroke="${col}" stroke-width="1.3" />
      <line x1="5" y1="12.5" x2="11" y2="12.5" stroke="${col}" stroke-width="1.3" />
      <line x1="5" y1="15.5" x2="11" y2="15.5" stroke="${col}" stroke-width="1.3" />
      <circle cx="15.5" cy="12" r="2.5" stroke="${col}" stroke-width="1.5" />
    </g>`;
  },

  // iOS 7 clean hairline weather glyphs (with crisp flat yellow/blue/grey accents)
  weather(type, x, y, s = 36) {
    const sc = s / 36;
    if (type === "sun") {
      const rays = Array.from({ length: 8 }, (_, i) => {
        const a = (i * 45 * Math.PI) / 180;
        const x1 = 18 + Math.cos(a) * 10.5;
        const y1 = 18 + Math.sin(a) * 10.5;
        const x2 = 18 + Math.cos(a) * 14.2;
        const y2 = 18 + Math.sin(a) * 14.2;
        return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${P.black}" stroke-width="1.8" />`;
      }).join("");
      return `<g transform="translate(${x},${y}) scale(${sc})">
        <circle cx="18" cy="18" r="7.5" fill="${P.yellow}" stroke="${P.black}" stroke-width="1.8" />
        ${rays}
      </g>`;
    }
    if (type === "partly") {
      return `<g transform="translate(${x},${y}) scale(${sc})">
        <circle cx="24" cy="13" r="6.5" fill="${P.yellow}" stroke="${P.black}" stroke-width="1.7" />
        <path d="M9 28 H26 A5.5 5.5 0 0 0 26.4 17.4 A7.5 7.5 0 0 0 11.4 16.6 A5.5 5.5 0 0 0 9 28 Z" fill="${P.white}" stroke="${P.black}" stroke-width="1.8" />
      </g>`;
    }
    if (type === "cloud") {
      return `<g transform="translate(${x},${y}) scale(${sc})">
        <path d="M8 26 H27 A6 6 0 0 0 27.4 14.6 A8 8 0 0 0 11.6 13.8 A6 6 0 0 0 8 26 Z" fill="${P.greySoft}" stroke="${P.black}" stroke-width="1.8" />
      </g>`;
    }
    return `<g transform="translate(${x},${y}) scale(${sc})">
      <path d="M8 22 H27 A5.5 5.5 0 0 0 27.4 11.6 A7.5 7.5 0 0 0 12 10.8 A5.5 5.5 0 0 0 8 22 Z" fill="${P.white}" stroke="${P.black}" stroke-width="1.8" />
      <rect x="12" y="26" width="3" height="3" fill="${P.blue}" />
      <rect x="17.5" y="29" width="3" height="3" fill="${P.blue}" />
      <rect x="23" y="26" width="3" height="3" fill="${P.blue}" />
    </g>`;
  },

  // Crisp flat geometric emote icons (iOS 7 line / solid color accent)
  emote(type, x, y, s = 18, invert = false) {
    const col = invert ? P.white : P.black;
    const sc = s / 18;
    if (type === "smile") {
      return `<g transform="translate(${x},${y}) scale(${sc})">
        <circle cx="9" cy="9" r="7.5" stroke="${col}" stroke-width="1.5" />
        <circle cx="6.5" cy="7.5" r="1" fill="${col}" />
        <circle cx="11.5" cy="7.5" r="1" fill="${col}" />
        <path d="M5.8 11 Q9 13.8 12.2 11" stroke="${col}" stroke-width="1.5" />
      </g>`;
    }
    if (type === "surprise") {
      return `<g transform="translate(${x},${y}) scale(${sc})">
        <circle cx="9" cy="9" r="7.5" stroke="${P.yellow}" fill="${P.yellow}" stroke-width="1" />
        <rect x="8.1" y="4.2" width="1.8" height="5.6" fill="${P.black}" />
        <rect x="8.1" y="11.4" width="1.8" height="2" fill="${P.black}" />
      </g>`;
    }
    if (type === "think") {
      return `<g transform="translate(${x},${y}) scale(${sc})">
        <rect x="1.5" y="2.5" width="15" height="11" stroke="${col}" stroke-width="1.5" />
        <rect x="5" y="7" width="1.8" height="1.8" fill="${col}" />
        <rect x="8.2" y="7" width="1.8" height="1.8" fill="${col}" />
        <rect x="11.4" y="7" width="1.8" height="1.8" fill="${col}" />
      </g>`;
    }
    return `<g transform="translate(${x},${y}) scale(${sc})">
      <rect x="2" y="2" width="14" height="14" fill="${P.red}" />
      <path d="M6 6L12 12M12 6L6 12" stroke="${P.white}" stroke-width="1.8" />
    </g>`;
  },

  // Crisp flat Metro/iOS7 geometric furniture icons (32x32 centered)
  furniture(type, x, y, col = P.black) {
    switch (type) {
      case "desk":
        return `<g transform="translate(${x},${y})">
          <rect x="5" y="4" width="26" height="13" stroke="${col}" stroke-width="1.8" />
          <rect x="10" y="21" width="16" height="9" stroke="${col}" stroke-width="1.8" />
        </g>`;
      case "table4":
        return `<g transform="translate(${x},${y})">
          <rect x="7" y="7" width="22" height="18" stroke="${col}" stroke-width="1.8" />
          <rect x="10" y="2" width="6" height="3" fill="${col}" />
          <rect x="20" y="2" width="6" height="3" fill="${col}" />
          <rect x="10" y="27" width="6" height="3" fill="${col}" />
          <rect x="20" y="27" width="6" height="3" fill="${col}" />
        </g>`;
      case "shelf":
        return `<g transform="translate(${x},${y})">
          <rect x="6" y="3" width="24" height="26" stroke="${col}" stroke-width="1.8" />
          <line x1="6" y1="12" x2="30" y2="12" stroke="${col}" stroke-width="1.5" />
          <line x1="6" y1="21" x2="30" y2="21" stroke="${col}" stroke-width="1.5" />
          <rect x="10" y="6" width="3" height="6" fill="${col}" />
          <rect x="15" y="5" width="3" height="7" fill="${col}" />
          <rect x="20" y="14" width="4" height="7" fill="${col}" />
        </g>`;
      case "board":
        return FLAT_ICONS.chalkboard(x + 6, y + 5, 24, col);
      case "pc":
        return `<g transform="translate(${x},${y})">
          <rect x="5" y="4" width="26" height="17" stroke="${col}" stroke-width="1.8" />
          <line x1="18" y1="21" x2="18" y2="27" stroke="${col}" stroke-width="1.8" />
          <line x1="11" y1="27" x2="25" y2="27" stroke="${col}" stroke-width="1.8" />
        </g>`;
      case "books":
        return FLAT_ICONS.book(x + 7, y + 5, 22, col);
      case "gomoku":
        return FLAT_ICONS.gomoku(x + 7, y + 5, 22, col);
      case "piano":
        return FLAT_ICONS.piano(x + 7, y + 6, 22, col);
      case "guitar":
        return FLAT_ICONS.guitar(x + 7, y + 6, 22, col);
      default:
        return FLAT_ICONS.drum(x + 7, y + 6, 22, col);
    }
  },

  // Windows 8 Metro flat 4-pane logo & Android flat geometric handset
  win8(x, y, s = 40) {
    return `<g transform="translate(${x},${y})">
      <rect width="${s}" height="${s}" fill="${P.blue}" />
      <rect x="9" y="9" width="10" height="10" fill="${P.white}" />
      <rect x="21" y="9" width="10" height="10" fill="${P.white}" />
      <rect x="9" y="21" width="10" height="10" fill="${P.white}" />
      <rect x="21" y="21" width="10" height="10" fill="${P.white}" />
    </g>`;
  },

  androidFlat(x, y, s = 40) {
    return `<g transform="translate(${x},${y})">
      <rect width="${s}" height="${s}" fill="${P.black}" />
      <rect x="13" y="8" width="14" height="24" stroke="${P.white}" stroke-width="2" />
      <line x1="17" y1="28" x2="23" y2="28" stroke="${P.yellow}" stroke-width="2" />
    </g>`;
  },

  reply(x, y, col = P.greyDark) {
    return `<g transform="translate(${x},${y})">
      <rect x="0" y="1" width="13" height="9" stroke="${col}" stroke-width="1.4" />
      <polyline points="3,10 3,13.5 6.5,10" stroke="${col}" stroke-width="1.4" fill="${P.white}" />
    </g>`;
  },

  star(x, y, col = P.black) {
    return `<polygon transform="translate(${x},${y})" points="5.5,0 7.1,3.7 11,4 8,6.6 8.9,10.5 5.5,8.4 2.1,10.5 3,6.6 0,4 3.9,3.7" fill="${col}" stroke="${P.black}" stroke-width="0.8" />`;
  },

  camMicro(type, x, y, col = P.white) {
    if (type === "timer") {
      return `<g transform="translate(${x},${y})">
        <circle cx="7" cy="8" r="5" stroke="${col}" stroke-width="1.4" />
        <line x1="7" y1="8" x2="7" y2="5" stroke="${col}" stroke-width="1.4" />
        <line x1="7" y1="8" x2="9.5" y2="9.5" stroke="${P.yellow}" stroke-width="1.4" />
      </g>`;
    }
    if (type === "filter") {
      return `<g transform="translate(${x},${y})">
        <rect x="2" y="4" width="6" height="6" stroke="${col}" stroke-width="1.3" />
        <rect x="6" y="7" width="6" height="6" stroke="${col}" stroke-width="1.3" />
      </g>`;
    }
    if (type === "lens") {
      return `<g transform="translate(${x},${y})">
        <circle cx="7" cy="7.5" r="5" stroke="${col}" stroke-width="1.4" />
        <circle cx="7" cy="7.5" r="2" fill="${col}" />
      </g>`;
    }
    return `<g transform="translate(${x},${y})">
      <circle cx="7" cy="7.5" r="5" stroke="${col}" stroke-width="1.4" />
      <circle cx="5.2" cy="6.6" r="0.8" fill="${col}" />
      <circle cx="8.8" cy="6.6" r="0.8" fill="${col}" />
      <path d="M5 9.2 Q7 10.8 9 9.2" stroke="${col}" stroke-width="1.2" />
    </g>`;
  },
};

// ============================================================================
// 01 / Asymmetric Split-Cell Piet Mondrian Flat Login Screen
//      (Brand & Login separated into staggered white cells, surrounded by varied color blocks)
// ============================================================================
function computeGridRects(w, h, frCols, frRows, gap) {
  const sumC = frCols.reduce((a, b) => a + b, 0);
  const sumR = frRows.reduce((a, b) => a + b, 0);
  const availW = w - gap * (frCols.length - 1);
  const availH = h - gap * (frRows.length - 1);
  const cw = frCols.map((f) => (f / sumC) * availW);
  const rh = frRows.map((f) => (f / sumR) * availH);
  const cx = [0];
  for (let i = 0; i < cw.length; i++) cx.push(cx[i] + cw[i] + (i < cw.length - 1 ? gap : 0));
  const cy = [0];
  for (let i = 0; i < rh.length; i++) cy.push(cy[i] + rh[i] + (i < rh.length - 1 ? gap : 0));
  const cend = cw.map((w, i) => cx[i] + w);
  const rend = rh.map((h, i) => cy[i] + h);
  return { cx, cy, cw, rh, cend, rend };
}
const loginGrid = computeGridRects(
  1440,
  900,
  [7.8, 15.8, 15.8, 10.8, 7.1, 18.3, 16.4, 8],
  [12.2, 6, 11.6, 16.9, 16.2, 14, 23.1],
  6,
);
function loginCell(cs, ce, rs, re, color, attrs = "") {
  const x = loginGrid.cx[cs - 1];
  const y = loginGrid.cy[rs - 1];
  const w = loginGrid.cend[ce - 1] - x;
  const h = loginGrid.rend[re - 1] - y;
  return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${color}" ${attrs} />`;
}
const loginBrandCell = { x: loginGrid.cx[1], y: loginGrid.cy[2], w: loginGrid.cend[3] - loginGrid.cx[1], h: loginGrid.rend[3] - loginGrid.cy[2] };
const loginFormCell = { x: loginGrid.cx[5], y: loginGrid.cy[3], w: loginGrid.cend[6] - loginGrid.cx[5], h: loginGrid.rend[5] - loginGrid.cy[3] };
const loginPadX = 48;
const loginFormX = loginFormCell.x + loginPadX;
const loginFormW = loginFormCell.w - loginPadX * 2;
const loginFieldH = 46;
const loginLabelH = 17;
const loginFieldGap = 6;
const loginFlexGap = 16;
const loginSubmitH = 46;
const loginTotalH = (loginLabelH + loginFieldGap + loginFieldH) * 2 + loginFlexGap + 8 + loginFlexGap + loginSubmitH;
const loginFormTop = loginFormCell.y + (loginFormCell.h - loginTotalH) / 2;
const loginInput1Y = loginFormTop + loginLabelH + loginFieldGap;
const loginField2Top = loginInput1Y + loginFieldH + loginFlexGap;
const loginInput2Y = loginField2Top + loginLabelH + loginFieldGap;
const loginSubmitY = loginInput2Y + loginFieldH + loginFlexGap + 8;
const brandImgW = Math.min(490, loginBrandCell.w - 88);
const brandImgH = brandImgW * (834 / 4467);
const brandImgX = loginBrandCell.x + (loginBrandCell.w - brandImgW) / 2;
const brandImgY = loginBrandCell.y + (loginBrandCell.h - brandImgH) / 2;

const svg01Login = wrapSvg(
  "01_Mondrian_Flat_Login",
  `
    <!-- Asymmetric Split-Cell Piet Mondrian Login (mirrors app/client/src/ui/loginView.ts + portal.css) -->
    <rect width="1440" height="900" fill="${P.black}" />

    <g id="Login_Mondrian_Cells">
      ${loginCell(1, 1, 1, 2, P.white)}
      ${loginCell(1, 1, 3, 4, P.yellow)}
      ${loginCell(1, 1, 5, 6, "#F0F0F0")}
      ${loginCell(1, 1, 7, 7, P.blue)}

      ${loginCell(2, 2, 1, 2, P.red)}
      ${loginCell(3, 3, 1, 2, P.white)}
      ${loginCell(4, 4, 1, 1, P.black)}
      ${loginCell(4, 4, 2, 2, "#F0F0F0")}

      ${loginCell(2, 4, 3, 4, P.white)}
      ${loginCell(2, 2, 5, 6, P.white)}
      ${loginCell(3, 4, 5, 5, P.blue)}
      ${loginCell(3, 3, 6, 6, "#F0F0F0")}
      ${loginCell(4, 4, 6, 6, P.yellow)}
      ${loginCell(2, 2, 7, 7, "#F0F0F0")}
      ${loginCell(3, 3, 7, 7, P.red)}
      ${loginCell(4, 4, 7, 7, P.white)}

      ${loginCell(5, 5, 1, 2, P.white)}
      ${loginCell(5, 5, 3, 3, P.yellow)}
      ${loginCell(5, 5, 4, 5, P.white)}
      ${loginCell(5, 5, 6, 6, P.black)}
      ${loginCell(5, 5, 7, 7, "#F0F0F0")}

      ${loginCell(6, 6, 1, 1, "#F0F0F0")}
      ${loginCell(6, 6, 2, 3, P.white)}
      ${loginCell(7, 7, 1, 3, P.blue)}

      ${loginCell(6, 7, 4, 6, P.white)}
      ${loginCell(6, 6, 7, 7, P.red)}
      ${loginCell(7, 7, 7, 7, P.white)}

      ${loginCell(8, 8, 1, 1, P.red)}
      ${loginCell(8, 8, 2, 3, P.white)}
      ${loginCell(8, 8, 4, 4, "#F0F0F0")}
      ${loginCell(8, 8, 5, 6, P.yellow)}
      ${loginCell(8, 8, 7, 7, P.black)}
    </g>

    <!-- Authentic School Lockup centered inside LEFT PURE-WHITE BRAND CELL (max-width 490 / max-height 112) -->
    <g id="Brand_Cell_Content">
      <image href="${schoolDataUri["school_lockup_vermilion.png"] || ""}" x="${brandImgX.toFixed(1)}" y="${brandImgY.toFixed(1)}" width="${brandImgW.toFixed(1)}" height="${brandImgH.toFixed(1)}" preserveAspectRatio="xMidYMid meet" />
    </g>

    <!-- Pure Flat Login Form inside RIGHT PURE-WHITE LOGIN CELL (padding 44 / 48, vertical center) -->
    <g id="Login_Form">
      <text x="${loginFormX.toFixed(1)}" y="${(loginFormTop + 13).toFixed(1)}" fill="${P.black}" font-family="${FONT}" font-size="14" font-weight="600" letter-spacing="0.5">账号</text>
      ${flatInput(loginFormX, loginInput1Y, loginFormW, loginFieldH, "10001", { mono: true, r: 0, fontSize: 15 })}

      <text x="${loginFormX.toFixed(1)}" y="${(loginField2Top + 13).toFixed(1)}" fill="${P.black}" font-family="${FONT}" font-size="14" font-weight="600" letter-spacing="0.5">密码</text>
      ${flatInput(loginFormX, loginInput2Y, loginFormW, loginFieldH, "••••••••••••", { muted: true, r: 0, fontSize: 15 })}

      ${flatBtn(loginFormX, loginSubmitY, loginFormW, loginSubmitH, "登录", "blue", { r: 0, fontSize: 16, weight: 700 })}

      <text x="${(loginFormCell.x + loginFormCell.w - 28).toFixed(1)}" y="${(loginFormCell.y + loginFormCell.h - 24).toFixed(1)}" text-anchor="end" fill="#404040" font-family="${FONT}" font-size="13.5" font-weight="600">服务器</text>
      <line x1="${(loginFormCell.x + loginFormCell.w - 28 - 42).toFixed(1)}" y1="${(loginFormCell.y + loginFormCell.h - 19).toFixed(1)}" x2="${(loginFormCell.x + loginFormCell.w - 28).toFixed(1)}" y2="${(loginFormCell.y + loginFormCell.h - 19).toFixed(1)}" stroke="${P.blue}" stroke-width="2" />
    </g>
`,
);

// ============================================================================
// 02 / Flat Minimalist First-Person HUD + Map Bar (B&W/Grey + Primary Accents)
// ============================================================================
const svg02HudMap = wrapSvg(
  "02_Mondrian_Flat_HUD",
  `
    <!-- Clean Neutral Flat Architectural 3D Viewport Backdrop -->
    <rect width="1440" height="900" fill="#2A2A2A" />
    <rect x="0" y="486" width="1440" height="414" fill="#3B3B3B" />
    <rect x="110" y="290" width="440" height="196" fill="#1F1F1F" />
    <rect x="550" y="348" width="210" height="58" fill="#464646" />
    <rect x="760" y="310" width="380" height="176" fill="#1B1B1B" />
    <path d="M975 310 A65 65 0 0 1 1105 310 Z" fill="#242424" />
    ${[145, 215, 285, 355, 425, 800, 870, 940].map((wx) => `<rect x="${wx}" y="334" width="44" height="30" fill="#525252" />`).join("")}
    <line x1="720" y1="486" x2="120" y2="900" stroke="#FFFFFF" stroke-opacity="0.06" />
    <line x1="720" y1="486" x2="1320" y2="900" stroke="#FFFFFF" stroke-opacity="0.06" />

    <!-- Flat 5px Yellow Crosshair -->
    <rect x="718" y="448" width="5" height="5" fill="${P.yellow}" stroke="${P.black}" stroke-width="1" />

    <!-- Top-Left: Exit (ESC) + Flat-Skeuomorphic Phone (TAB) -->
    <g id="HUD_TopLeft">
      <rect x="16" y="16" width="84" height="44" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      ${FLAT_ICONS.exit(27, 27, 18, P.black)}
      ${flatKey(53, 27, 36, 22, "ESC")}

      <rect x="108" y="16" width="92" height="44" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <g transform="translate(119,23)">
        <rect width="20" height="30" rx="0" fill="#232A34" stroke="#48566A" stroke-width="1.5" />
        <line x1="7" y1="4" x2="13" y2="4" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="1.5" />
        <rect x="4" y="8" width="12" height="15" fill="#CFDDEB" />
        <rect x="7" y="12" width="2.5" height="2.5" fill="#466384" />
        <rect x="10.5" y="12" width="2.5" height="2.5" fill="#466384" />
        <rect x="7" y="15.5" width="2.5" height="2.5" fill="#466384" />
        <rect x="10.5" y="15.5" width="2.5" height="2.5" fill="#466384" />
        <line x1="6.5" y1="26" x2="13.5" y2="26" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="1.5" />
      </g>
      ${flatKey(147, 27, 40, 22, "TAB")}
    </g>

    <!-- Top-Center: High-Contrast Black JST Clock Strip (yellow left bar) -->
    <g id="HUD_Clock">
      <rect x="628" y="16" width="184" height="36" fill="${P.black}" stroke="#333333" stroke-width="1.5" />
      <rect x="628" y="16" width="5" height="36" fill="${P.yellow}" />
      <text x="723" y="40" text-anchor="middle" fill="${P.white}" font-family="${MONO}" font-size="15" font-weight="700" letter-spacing="1">12/21  23:50</text>
    </g>

    <!-- Full Map Topbar (2D/3D + 1F–4F + Locate/Close) -->
    <g id="HUD_MapTopbar">
      <rect x="498" y="72" width="444" height="48" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="504" y="78" width="64" height="36" fill="${P.blue}" />
      <text x="536" y="102" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="14.5" font-weight="700">平面</text>
      <text x="586" y="102" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="14.5" font-weight="700">3D</text>
      <line x1="614" y1="78" x2="614" y2="114" stroke="${P.greyLine}" stroke-width="1.5" />
      ${["1F", "2F", "3F", "4F"]
        .map((fl, i) => flatBtn(624 + i * 50, 80, 44, 32, fl, i === 0 ? "blue" : "white", { r: 0, fontSize: 12 }))
        .join("")}
      <line x1="836" y1="78" x2="836" y2="114" stroke="${P.greyLine}" stroke-width="1.5" />
      ${flatBtn(848, 78, 40, 36, "◎", "white", { r: 0, fontSize: 17 })}
      ${flatBtn(892, 78, 40, 36, "✕", "white", { r: 0, fontSize: 15 })}
    </g>

    <!-- Top-Right: Live 152x152 Minimap (yellow M key cap) -->
    <g id="HUD_Minimap">
      <rect x="1272" y="16" width="152" height="152" fill="#E6E6E6" stroke="${P.black}" stroke-width="2" />
      <rect x="1272" y="16" width="152" height="4" fill="${P.blue}" />
      <rect x="1290" y="58" width="76" height="46" fill="${P.greySoft}" stroke="${P.black}" stroke-width="1.2" />
      <rect x="1372" y="64" width="36" height="36" fill="${P.greySoft}" stroke="${P.black}" stroke-width="1.2" />
      <rect x="1302" y="116" width="52" height="28" fill="${P.canvas}" stroke="${P.greyMid}" stroke-width="1" />
      <text x="1328" y="85" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="9" font-weight="600">一年A班</text>
      <text x="1390" y="85" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="8" font-weight="600">体育馆</text>
      <path d="M1348 92 L1358 114 L1348 109 L1338 114 Z" fill="${P.red}" stroke="${P.white}" stroke-width="1.5" />
      <text x="1284" y="34" fill="${P.blue}" font-family="${MONO}" font-size="11" font-weight="700">1F</text>
      <rect x="1390" y="140" width="26" height="20" fill="${P.yellow}" stroke="${P.black}" stroke-width="1" />
      <text x="1403" y="154" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="11.5" font-weight="700">M</text>
    </g>

    <!-- Right-Center: Floating Emote/Action Orb (expanded fan, selected item blue) -->
    <g id="HUD_EmoteWheel">
      <rect x="1250" y="250" width="172" height="30" fill="${P.white}" stroke="${P.black}" stroke-width="1.5" />
      <rect x="1253" y="253" width="46" height="24" fill="${P.blue}" />
      <text x="1276" y="270" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="12.5" font-weight="600">表情</text>
      <text x="1324" y="270" text-anchor="middle" fill="${P.greyDark}" font-family="${FONT}" font-size="12.5" font-weight="600">动作</text>
      <rect x="1352" y="255" width="62" height="20" fill="${P.canvas}" stroke="${P.black}" stroke-width="1" />
      <text x="1383" y="269" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="10" font-weight="700">SHIFT</text>
      ${[
        [1398 - 47, 450 - 101, "1", "smile", "微笑", true],
        [1398 - 94, 450 - 60, "2", "surprise", "惊讶", false],
        [1398 - 112, 450, "3", "think", "思索", false],
        [1398 - 94, 450 + 60, "4", "upset", "生气", false],
        [1398 - 47, 450 + 101, "5", "smile", "委屈", false],
      ]
        .map(
          ([cx, cy, num, kind, lbl, sel]) => `<g>
            <rect x="${cx - 26}" y="${cy - 26}" width="52" height="52" fill="${sel ? P.blue : P.white}" stroke="${sel ? P.blue : P.black}" stroke-width="1.5" />
            ${FLAT_ICONS.emote(kind, cx - 9, cy - 20, 16, sel)}
            <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="${sel ? P.white : P.black}" font-family="${FONT}" font-size="11" font-weight="600">${lbl}</text>
            <rect x="${cx - 25}" y="${cy - 25}" width="18" height="18" fill="${sel ? P.blue : P.blue}" />
            <text x="${cx - 16}" y="${cy - 11}" text-anchor="middle" fill="${sel ? P.yellow : P.white}" font-family="${MONO}" font-size="10.5" font-weight="700">${num}</text>
          </g>`,
        )
        .join("")}
      <rect x="1374" y="426" width="48" height="48" fill="${P.white}" stroke="${P.blue}" stroke-width="2" />
      ${FLAT_ICONS.emote("smile", 1388, 440, 20, false)}
      <rect x="1403" y="455" width="19" height="19" fill="${P.yellow}" stroke="${P.black}" stroke-width="1" />
      <text x="1412.5" y="469" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="11" font-weight="700">C</text>
    </g>

    <!-- Bottom-Center: Interaction Prompt Pills (E / F) -->
    <g id="HUD_Interact">
      <rect x="574" y="796" width="292" height="40" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="582" y="804" width="24" height="24" fill="${P.yellow}" stroke="${P.black}" stroke-width="1" />
      <text x="594" y="821" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="13" font-weight="700">E</text>
      <text x="618" y="822" fill="${P.black}" font-family="${FONT}" font-size="14.5" font-weight="600">书写 / 涂鸦「一年A班 黑板」</text>

      <rect x="606" y="846" width="228" height="38" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="614" y="853" width="24" height="24" fill="${P.yellow}" stroke="${P.black}" stroke-width="1" />
      <text x="626" y="870" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="13" font-weight="700">F</text>
      <text x="650" y="871" fill="${P.black}" font-family="${FONT}" font-size="14" font-weight="600">装修「一年A班」</text>
    </g>

    <!-- Bottom-Left: Chat Channel + Input Bar (318px wide) -->
    <g id="HUD_Chat">
      <rect x="16" y="790" width="318" height="46" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <text x="28" y="808" fill="${P.primary || P.blue}" font-family="${FONT}" font-size="12.5" font-weight="700">好友A</text>
      <text x="66" y="808" fill="${P.black}" font-family="${FONT}" font-size="12.5">晚上去天文台吗？</text>
      <text x="28" y="825" fill="${P.greyDark}" font-family="${FONT}" font-size="12" font-style="italic">已进入校园</text>

      <rect x="16" y="842" width="318" height="42" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="24" y="850" width="240" height="26" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1.2" />
      <text x="34" y="868" fill="${P.greyMid}" font-family="${FONT}" font-size="13" font-weight="500">按 T 输入消息...</text>
      <rect x="270" y="849" width="28" height="28" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1.2" />
      <text x="284" y="868" text-anchor="middle" fill="${P.greyDark}" font-family="${MONO}" font-size="14" font-weight="700">⌃</text>
      <rect x="302" y="849" width="28" height="28" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.2" />
      <text x="316" y="868" text-anchor="middle" fill="${P.greyDark}" font-family="${MONO}" font-size="14" font-weight="700">⌃</text>
    </g>
`,
);

// ============================================================================
// 03 / Mondrian Wallpaper Virtual Phone + Flat Settings + Flat Camera
// ============================================================================
const svg03PhoneCamera = wrapSvg(
  "03_Mondrian_Phone_Camera",
  `
    <rect width="1440" height="900" fill="${P.canvas}" />
    <rect x="48" y="34" width="18" height="4" fill="${P.blue}" />
    <text x="74" y="41" fill="${P.greyDark}" font-family="${MONO}" font-size="11.5" font-weight="700" letter-spacing="2">03  TERMINAL  &amp;  CAMERA</text>

    <!-- Left: Virtual Phone Home (368x748 device, Mondrian wallpaper + colored Metro tiles) -->
    <g id="Phone_Home">
      <rect x="40" y="70" width="368" height="748" rx="18" fill="${P.black}" />
      <rect x="50" y="80" width="348" height="728" fill="${P.black}" />
      <defs><clipPath id="phoneHomeClip"><rect x="50" y="80" width="348" height="728" /></clipPath></defs>
      <g clip-path="url(#phoneHomeClip)">
        <!-- Top Strip: red 42 + WHITE weather cell 232 + yellow 66 (gaps 4) -->
        <rect x="50" y="80" width="42" height="68" fill="${P.red}" />
        <rect x="96" y="80" width="232" height="68" fill="${P.white}" />
        <rect x="332" y="80" width="66" height="68" fill="${P.yellow}" />
        ${FLAT_ICONS.weather("partly", 108, 91, 20)}
        <text x="134" y="106" fill="${P.black}" font-family="${FONT}" font-size="14.5" font-weight="700">女川町 4.8°C</text>
        <text x="316" y="105" text-anchor="end" fill="${P.greyMid}" font-family="${MONO}" font-size="12" font-weight="700">5G</text>
        <rect x="110" y="121" width="7" height="7" fill="${P.blue}" />
        <text x="123" y="129" fill="#404040" font-family="${FONT}" font-size="12.5" font-weight="600">多云 · 2 人在线</text>
        <text x="316" y="129" text-anchor="end" fill="${P.black}" font-family="${MONO}" font-size="12" font-weight="700">1F</text>

        <!-- Clock & Date Band 146px high (left 1.85fr / right 1fr) -->
        <rect x="50" y="152" width="223" height="98" fill="${P.white}" />
        <text x="64" y="222" fill="${P.black}" font-family="${FONT}" font-size="54" font-weight="400" letter-spacing="1">23:50</text>
        <rect x="50" y="254" width="42" height="44" fill="${P.yellow}" />
        <rect x="96" y="254" width="177" height="44" fill="${P.white}" />
        <text x="108" y="281" fill="${P.black}" font-family="${FONT}" font-size="14.5" font-weight="600">12月21日</text>
        <text x="261" y="281" text-anchor="end" fill="${P.greyDark}" font-family="${FONT}" font-size="12">星期一</text>
        <rect x="277" y="152" width="121" height="68" fill="${P.blue}" />
        <rect x="277" y="224" width="70" height="74" fill="#EFEFEF" />
        <rect x="351" y="224" width="47" height="74" fill="${P.black}" />

        <!-- Apps Band 370px high: 22px accent column + PURE-WHITE 6-app panel -->
        <rect x="50" y="302" width="22" height="142" fill="#EFEFEF" />
        <rect x="50" y="448" width="22" height="118" fill="${P.blue}" />
        <rect x="50" y="570" width="22" height="102" fill="${P.white}" />
        <rect x="76" y="302" width="322" height="370" fill="${P.white}" />
        ${[
          ["1", "相机", (x, y) => FLAT_ICONS.appCamera(x, y, 68)],
          ["2", "相册", (x, y) => FLAT_ICONS.appGallery(x, y, 68)],
          ["3", "地图", (x, y) => FLAT_ICONS.appMap(x, y, 68)],
          ["4", "BBS", (x, y) => FLAT_ICONS.appBbs(x, y, 68)],
          ["5", "通讯录", (x, y) => FLAT_ICONS.appContacts(x, y, 68)],
          ["6", "设置", (x, y) => FLAT_ICONS.appSettings(x, y, 68)],
        ]
          .map(([k, name, fn], i) => {
            const ax = 103 + (i % 3) * 100;
            const ay = 389 + Math.floor(i / 3) * 108;
            return `<g>
              ${fn(ax, ay)}
              <rect x="${ax + 48}" y="${ay}" width="20" height="20" fill="${P.black}" />
              <text x="${ax + 58}" y="${ay + 14}" text-anchor="middle" fill="${P.white}" font-family="${MONO}" font-size="11" font-weight="700">${k}</text>
              <text x="${ax + 34}" y="${ay + 87}" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="13.5" font-weight="600">${name}</text>
            </g>`;
          })
          .join("")}

        <!-- Bottom Pure Abstract Mondrian Composition 132px -->
        <rect x="50" y="672" width="128" height="132" fill="${P.red}" />
        <rect x="182" y="672" width="128" height="72" fill="${P.white}" />
        <rect x="182" y="748" width="128" height="56" fill="${P.yellow}" />
        <rect x="314" y="672" width="84" height="72" fill="${P.black}" />
        <rect x="314" y="748" width="84" height="56" fill="#EFEFEF" />
        <rect x="50" y="808" width="348" height="0" fill="${P.black}" />
        <rect x="58" y="672" width="0" height="0" fill="${P.black}" />
        <!-- 4px black grid seams -->
        <g fill="${P.black}">
          <rect x="92" y="80" width="4" height="68" /><rect x="328" y="80" width="4" height="68" />
          <rect x="50" y="148" width="348" height="4" />
          <rect x="273" y="152" width="4" height="146" />
          <rect x="96" y="254" width="4" height="44" /><rect x="273" y="250" width="4" height="4" />
          <rect x="50" y="250" width="348" height="4" />
          <rect x="347" y="224" width="4" height="74" /><rect x="277" y="220" width="121" height="4" />
          <rect x="50" y="298" width="348" height="4" />
          <rect x="72" y="302" width="4" height="370" />
          <rect x="50" y="444" width="22" height="4" /><rect x="50" y="566" width="22" height="4" />
          <rect x="50" y="668" width="348" height="4" />
          <rect x="178" y="672" width="4" height="132" /><rect x="310" y="672" width="4" height="132" /><rect x="50" y="744" width="348" height="4" />
        </g>
      </g>
    </g>

    <!-- Middle: Current Phone Settings (appearance + graphics/FPS/FOV + instrument keybinds) -->
    <g id="Phone_Settings">
      <rect x="424" y="70" width="368" height="748" rx="18" fill="${P.black}" />
      <rect x="434" y="80" width="348" height="728" fill="${P.white}" />
      <rect x="434" y="80" width="348" height="44" fill="${P.black}" />
      <text x="450" y="108" fill="${P.white}" font-family="${FONT}" font-size="16">◂</text>
      <text x="608" y="109" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="15.5" font-weight="700">设置</text>

      <text x="452" y="149" fill="${P.greyDark}" font-family="${FONT}" font-size="12.5" font-weight="700" letter-spacing="0.6">外观</text>
      <rect x="448" y="158" width="320" height="44" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.5" />
      <text x="460" y="185" fill="${P.black}" font-family="${FONT}" font-size="14" font-weight="500">深色模式</text>
      <rect x="716" y="169" width="40" height="22" rx="11" fill="${P.blue}" />
      <circle cx="745" cy="180" r="8" fill="${P.white}" />

      <text x="452" y="230" fill="${P.greyDark}" font-family="${FONT}" font-size="12.5" font-weight="700" letter-spacing="0.6">画质与帧率</text>
      ${[
        ["流畅", false],
        ["均衡", false],
        ["高画质", true],
      ]
        .map(([lbl, on], i) => flatBtn(448 + i * 108, 238, 104, 28, lbl, on ? "blue" : "white", { r: 0, fontSize: 12 }))
        .join("")}

      <rect x="448" y="272" width="320" height="60" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.5" />
      <text x="460" y="292" fill="${P.black}" font-family="${FONT}" font-size="13" font-weight="500">默认帧率上限 (FPS)</text>
      ${["30", "60", "120", "不限"]
        .map((lbl, i) => flatBtn(460 + i * 76, 300, 70, 24, lbl, lbl === "60" ? "blue" : "white", { r: 0, fontSize: 11.5 }))
        .join("")}

      <rect x="448" y="336" width="320" height="60" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.5" />
      <text x="460" y="356" fill="${P.black}" font-family="${FONT}" font-size="13" font-weight="500">第一人称视场角 (FOV)</text>
      ${["55°", "64°", "75°"]
        .map((lbl, i) => flatBtn(460 + i * 102, 364, 96, 24, lbl, lbl === "64°" ? "blue" : "white", { r: 0, fontSize: 11.5 }))
        .join("")}

      ${[
        ["步行视角起伏", true],
        ["环境与脚步音效", true],
        ["音效音量 (80%)", false],
      ]
        .map(([lbl, sw], i) => {
          const ry = 400 + i * 42;
          return `<g>
            <rect x="448" y="${ry}" width="320" height="42" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.5" />
            <text x="460" y="${ry + 26}" fill="${P.black}" font-family="${FONT}" font-size="13.5" font-weight="500">${lbl}</text>
            ${
              sw
                ? `<rect x="716" y="${ry + 10}" width="40" height="22" rx="11" fill="${P.blue}" /><circle cx="745" cy="${ry + 21}" r="8" fill="${P.white}" />`
                : `<rect x="648" y="${ry + 17}" width="115" height="6" fill="${P.greyLine}" /><rect x="648" y="${ry + 17}" width="92" height="6" fill="${P.blue}" /><circle cx="742" cy="${ry + 20}" r="7" fill="${P.blue}" />`
            }
          </g>`;
        })
        .join("")}

      <text x="452" y="557" fill="${P.greyDark}" font-family="${FONT}" font-size="12.5" font-weight="700" letter-spacing="0.6">乐器键位</text>
      <text x="760" y="557" text-anchor="end" fill="${P.blue}" font-family="${FONT}" font-size="11.5" font-weight="600">重置</text>
      ${[
        ["钢琴", (x, y) => FLAT_ICONS.piano(x, y, 15, P.white), true],
        ["吉他", (x, y) => FLAT_ICONS.guitar(x, y, 15, P.greyDark), false],
        ["鼓组", (x, y) => FLAT_ICONS.drum(x, y, 15, P.greyDark), false],
      ]
        .map(([lbl, icon, on], i) => {
          const x = 448 + i * 108;
          return `<g>
            <rect x="${x}" y="566" width="104" height="30" fill="${on ? P.blue : P.white}" stroke="${on ? P.blue : P.greyLine}" stroke-width="1.2" />
            ${icon(x + 22, 573)}
            <text x="${x + 62}" y="586" text-anchor="middle" fill="${on ? P.white : P.greyDark}" font-family="${FONT}" font-size="12" font-weight="600">${lbl}</text>
          </g>`;
        })
        .join("")}

      ${[
        ["低八度 C (Do)", "Z"],
        ["低八度 C#", "S"],
        ["低八度 D (Re)", "X"],
        ["低八度 D#", "D"],
        ["低八度 E (Mi)", "C"],
        ["低八度 F (Fa)", "V"],
      ]
        .map(([lbl, key], i) => {
          const ry = 602 + i * 33;
          return `<g>
            <rect x="448" y="${ry}" width="320" height="33" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1" />
            <text x="460" y="${ry + 21}" fill="${P.black}" font-family="${FONT}" font-size="12.5">${lbl}</text>
            <rect x="714" y="${ry + 6}" width="48" height="21" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1" />
            <text x="738" y="${ry + 20}" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="11" font-weight="700">${key}</text>
          </g>`;
        })
        .join("")}
    </g>

    <!-- Right: Current iOS-dark Full-Screen Camera Overlay -->
    <g id="Camera_Viewfinder">
      <rect x="816" y="70" width="584" height="748" fill="#222222" stroke="${P.black}" stroke-width="2" />
      <rect x="816" y="160" width="584" height="430" fill="#2A2A2A" />
      <rect x="948" y="240" width="320" height="196" fill="#1F1F1F" />
      <rect x="986" y="272" width="60" height="84" fill="#444444" />
      <rect x="1078" y="272" width="60" height="84" fill="#444444" />
      <rect x="1168" y="272" width="60" height="84" fill="#383838" />

      <!-- Rule-of-thirds hairlines -->
      <line x1="1010.6" y1="70" x2="1010.6" y2="818" stroke="#FFFFFF" stroke-opacity="0.16" />
      <line x1="1205.3" y1="70" x2="1205.3" y2="818" stroke="#FFFFFF" stroke-opacity="0.16" />
      <line x1="816" y1="319.3" x2="1400" y2="319.3" stroke="#FFFFFF" stroke-opacity="0.16" />
      <line x1="816" y1="568.6" x2="1400" y2="568.6" stroke="#FFFFFF" stroke-opacity="0.16" />
      <!-- Yellow tap-to-focus reticle -->
      <rect x="1074" y="388" width="72" height="72" stroke="${P.yellow}" stroke-width="2" />
      <line x1="1110" y1="388" x2="1110" y2="396" stroke="${P.yellow}" stroke-width="2" />
      <line x1="1110" y1="452" x2="1110" y2="460" stroke="${P.yellow}" stroke-width="2" />
      <line x1="1074" y1="424" x2="1082" y2="424" stroke="${P.yellow}" stroke-width="2" />
      <line x1="1138" y1="424" x2="1146" y2="424" stroke="${P.yellow}" stroke-width="2" />

      <!-- Top control bar: grid, timer, filter, tune, close -->
      ${[
        ["grid", false],
        ["timer", false],
        ["filter", true],
        ["tune", false],
      ]
        .map(([ic, active], i) => {
          const bx = 836 + i * 48;
          return `<g>
            <rect x="${bx}" y="88" width="40" height="40" fill="${active ? P.yellow : P.black}" stroke="${active ? P.yellow : "#444444"}" stroke-width="1" />
            ${FLAT_ICONS.camMicro(ic, bx + 11, 99, active ? P.black : P.white)}
          </g>`;
        })
        .join("")}
      ${flatBtn(1352, 88, 40, 40, "✕", "dark", { r: 0, fontSize: 15 })}

      <!-- Filter drawer chips -->
      <rect x="1048" y="574" width="248" height="92" fill="${P.black}" stroke="#3A3A3A" stroke-width="1.5" />
      ${["原图", "清新", "胶片", "暖阳", "冷蓝", "黑白", "柔焦暗角"]
        .map((f, idx) => flatBtn(1058 + (idx % 4) * 59, 582 + Math.floor(idx / 4) * 38, 53, 30, f, idx === 1 ? "blue" : "dark", { r: 0, fontSize: 10.5 }))
        .join("")}

      <!-- Zoom pill strip -->
      <rect x="1046" y="516" width="124" height="34" fill="${P.black}" stroke="#333333" stroke-width="1" />
      ${["0.5", "1×", "2"]
        .map((z, i) => `<g>
          <rect x="${1052 + i * 38}" y="522" width="34" height="22" fill="${i === 1 ? P.yellow : "#1A1A1A"}" />
          <text x="${1069 + i * 38}" y="538" text-anchor="middle" fill="${i === 1 ? P.black : "#CCCCCC"}" font-family="${MONO}" font-size="11" font-weight="700">${z}</text>
        </g>`)
        .join("")}

      <!-- Bottom iOS deck: 后置 / 自拍 / 三脚架 + album / shutter / flip -->
      <rect x="1032" y="690" width="152" height="34" fill="${P.black}" stroke="#333333" stroke-width="1" />
      ${[
        ["后置", true],
        ["自拍", false],
        ["三脚架", false],
      ]
        .map(([lbl, on], i) => `<g>
          <rect x="${1036 + i * 48}" y="694" width="44" height="26" fill="${on ? P.yellow : "transparent"}" />
          <text x="${1058 + i * 48}" y="712" text-anchor="middle" fill="${on ? P.black : "#9A9A9A"}" font-family="${FONT}" font-size="11.5" font-weight="600">${lbl}</text>
        </g>`)
        .join("")}

      <rect x="982" y="744" width="48" height="48" fill="#2C323A" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="1.5" />
      <circle cx="1108" cy="768" r="34" stroke="${P.white}" stroke-width="3" />
      <circle cx="1108" cy="768" r="26" fill="${P.white}" />
      <rect x="1186" y="744" width="48" height="48" fill="#2C323A" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="1.5" />
      <text x="1210" y="775" text-anchor="middle" fill="${P.white}" font-family="${MONO}" font-size="20" font-weight="700">⇄</text>
    </g>
`,
);

// ============================================================================
// 04 / Pure Flat 90° Room Decoration Grid Editor
// ============================================================================
const svg04DecorEditor = wrapSvg(
  "04_Mondrian_Decor_Editor",
  `
    <rect width="1440" height="900" fill="#1E1E1E" />

    <!-- Architectural 90° Room Floorplan -->
    <g id="Room_Grid">
      <rect x="274" y="126" width="892" height="552" fill="#333333" stroke="${P.white}" stroke-width="2" />
      <rect x="284" y="136" width="872" height="532" fill="#464646" />
      ${Array.from({ length: 15 }, (_, i) => `<line x1="${339 + i * 54.5}" y1="136" x2="${339 + i * 54.5}" y2="668" stroke="#FFFFFF" stroke-opacity="0.14" />`).join("")}
      ${Array.from({ length: 9 }, (_, i) => `<line x1="284" y1="${189 + i * 53.2}" x2="1156" y2="${189 + i * 53.2}" stroke="#FFFFFF" stroke-opacity="0.14" />`).join("")}

      <!-- Vermilion Red No-Build Zone -->
      <rect x="284" y="562" width="109" height="106" fill="${P.red}" fill-opacity="0.34" stroke="${P.red}" stroke-width="2" stroke-dasharray="6 4" />
      <text x="338" y="620" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="12" font-weight="600">禁放区</text>

      <!-- Placed Chalkboard & Podium -->
      <rect x="448" y="189" width="218" height="106" fill="${P.chalkboard}" stroke="${P.yellow}" stroke-width="2.5" />
      <text x="557" y="247" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="12.5" font-weight="600">黑板与讲台</text>

      <!-- Royal Blue Valid Ghost Preview -->
      <rect x="720" y="349" width="164" height="106" fill="${P.blue}" fill-opacity="0.35" stroke="#60A5FA" stroke-width="2" stroke-dasharray="6 4" />
      <text x="802" y="407" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="13" font-weight="600">四人桌</text>
    </g>

    <!-- Top Flat Toolbar (room title + 14 件家具 + 未保存 + place/delete/rotate/clear/save/exit) -->
    <g id="Decor_TopBar">
      <rect x="24" y="18" width="1392" height="58" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="24" y="18" width="6" height="58" fill="${P.blue}" />
      <text x="48" y="53" fill="${P.black}" font-family="${FONT}" font-size="16" font-weight="700">1F 一年A班</text>
      <rect x="166" y="34" width="94" height="24" fill="${P.greySoft}" />
      <text x="213" y="50" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="11.5" font-weight="600">14 件家具</text>
      <rect x="270" y="34" width="66" height="24" fill="${P.yellow}" />
      <text x="303" y="50" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="11.5" font-weight="700">未保存</text>

      ${flatBtn(884, 29, 64, 36, "放置", "blue", { r: 0, fontSize: 12.5 })}
      ${flatBtn(954, 29, 94, 36, "删除 [X]", "white", { r: 0, fontSize: 12.5 })}
      ${flatBtn(1054, 29, 94, 36, "旋转 [R]", "white", { r: 0, fontSize: 12.5 })}
      ${flatBtn(1154, 29, 64, 36, "清空", "grey", { r: 0, fontSize: 12.5 })}
      ${flatBtn(1224, 29, 94, 36, "保存 [S]", "blue", { r: 0, fontSize: 12.5 })}
      ${flatBtn(1324, 29, 74, 36, "退出 [ESC]", "white", { r: 0, fontSize: 11.5 })}
    </g>

    <!-- Bottom Flat Furniture Dock -->
    <g id="Decor_Bottom_Dock">
      <rect x="24" y="718" width="1392" height="162" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      ${["全部", "桌椅", "柜架", "教学", "桌面", "乐器"]
        .map((cat, i) => flatBtn(44 + i * 74, 732, 66, 28, cat, i === 0 ? "blue" : "white", { r: 0, fontSize: 11.5 }))
        .join("")}
      <text x="1400" y="751" text-anchor="end" fill="${P.greyMid}" font-family="${FONT}" font-size="11.5">请在下方点击选择要摆放的家具资产（右键可随时取消选择）</text>

      ${[
        ["desk", "课桌椅（套装）", "2×2 靠墙", false],
        ["table4", "四人桌", "3×3", true],
        ["shelf", "书架", "4×1 靠墙", false],
        ["board", "黑板与讲台", "8×4 靠墙", false],
        ["pc", "一套计算机", "桌面", false],
        ["books", "一套书本", "桌面", false],
        ["gomoku", "五子棋棋盘", "桌面", false],
        ["piano", "钢琴", "3×3", false],
        ["guitar", "吉他", "1×1", false],
        ["drum", "架子鼓", "4×3", false],
      ]
        .map(([key, name, dim, sel], idx) => {
          const x = 44 + idx * 135;
          return `<g>
            <rect x="${x}" y="772" width="124" height="94" fill="${sel ? P.blue : P.canvas}" stroke="${sel ? P.blue : P.greyLine}" stroke-width="1.5" />
            ${sel ? `<rect x="${x}" y="772" width="124" height="4" fill="${P.yellow}" />` : ""}
            ${FLAT_ICONS.furniture(key, x + 44, 784, sel ? P.white : P.black)}
            <text x="${x + 62}" y="838" text-anchor="middle" fill="${sel ? P.white : P.black}" font-family="${FONT}" font-size="12.5" font-weight="600">${name}</text>
            <text x="${x + 62}" y="855" text-anchor="middle" fill="${sel ? "#DBEAFE" : P.greyMid}" font-family="${MONO}" font-size="10.5">${dim}</text>
          </g>`;
        })
        .join("")}
    </g>
`,
);

// ============================================================================
// 05 / Pure Flat Interactive Modals: Guestbook + Gomoku + Observatory
// ============================================================================
const svg05InteractiveModals = wrapSvg(
  "05_Mondrian_Interactive_Modals",
  `
    <rect width="1440" height="900" fill="${P.canvas}" />
    <rect x="42" y="30" width="18" height="4" fill="${P.red}" />
    <text x="68" y="37" fill="${P.greyDark}" font-family="${MONO}" font-size="11.5" font-weight="700" letter-spacing="2">05  CLASSROOM  &amp;  OBSERVATORY</text>

    <!-- Panel A: Guestbook Compose Modal (spread notebook + color dots + doodle canvas) -->
    <g id="Modal_Guestbook">
      <rect x="40" y="56" width="670" height="410" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="40" y="56" width="670" height="56" fill="${P.black}" />
      ${FLAT_ICONS.book(58, 72, 22, P.white)}
      <text x="90" y="78" fill="${P.yellow}" font-family="${FONT}" font-size="11" font-weight="600">一年A班</text>
      <text x="90" y="98" fill="${P.white}" font-family="${FONT}" font-size="15" font-weight="700">教室留言本 (2)</text>
      <rect x="376" y="69" width="78" height="30" fill="#2A2A2A" stroke="#444444" stroke-width="1" />
      <text x="415" y="89" text-anchor="middle" fill="#C4C4C4" font-family="${FONT}" font-size="12" font-weight="600">历史 (2)</text>
      <rect x="458" y="69" width="86" height="30" fill="${P.blue}" />
      <text x="501" y="89" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="12" font-weight="700">写新留言</text>
      ${flatBtn(552, 68, 84, 32, "退出 [ESC]", "dark", { r: 0, fontSize: 11.5 })}

      <!-- Book spread -->
      <rect x="58" y="126" width="634" height="258" fill="#6C4C34" />
      <rect x="68" y="136" width="300" height="238" fill="#FAF6EE" stroke="#D9CBB6" stroke-width="1" />
      <rect x="382" y="136" width="300" height="238" fill="#FAF6EE" stroke="#D9CBB6" stroke-width="1" />
      <rect x="374" y="136" width="6" height="238" fill="#4B3322" />
      <text x="82" y="156" fill="#4A3A2A" font-family="${FONT}" font-size="12" font-weight="700">✎ 文字</text>
      <text x="304" y="156" text-anchor="end" fill="#847463" font-family="${FONT}" font-size="11">62 / 1000</text>
      <line x1="82" y1="166" x2="354" y2="166" stroke="#D9CBB6" stroke-dasharray="4 3" />
      ${[0, 1, 2, 3, 4, 5].map((i) => `<line x1="82" y1="${190 + i * 28}" x2="354" y2="${190 + i * 28}" stroke="#D9E2EA" stroke-width="1" />`).join("")}
      <text x="86" y="196" fill="#26221D" font-family="${HAND_FONT}" font-size="17" font-weight="400">放学后在教室下了两盘五子棋，</text>
      <text x="86" y="224" fill="#26221D" font-family="${HAND_FONT}" font-size="17" font-weight="400">晚上去天文台看到了猎户座。</text>
      <text x="82" y="354" fill="#847463" font-family="${FONT}" font-size="11">新页面</text>

      <!-- Right doodle page tools -->
      ${["#24292F", "#1D4ED8", "#E11D48", "#EC4899", "#15803D", "#D97706", "#FFFFFF"]
        .map((col, idx) => `<circle cx="${404 + idx * 17}" cy="150" r="6" fill="${col}" stroke="${idx === 0 ? P.blue : "#BDBDBD"}" stroke-width="${idx === 0 ? 2 : 1}" />`)
        .join("")}
      ${[
        ["细", false],
        ["中", true],
        ["粗", false],
      ]
        .map(([lbl, on], i) => flatBtn(522 + i * 26, 138, 24, 22, lbl, on ? "blue" : "white", { r: 4, fontSize: 10.5 }))
        .join("")}
      ${flatBtn(608, 138, 34, 22, "撤销", "white", { r: 4, fontSize: 10 })}
      ${flatBtn(646, 138, 34, 22, "清空", "white", { r: 4, fontSize: 10 })}
      <rect x="394" y="170" width="278" height="186" fill="${P.white}" stroke="#D9CBB6" stroke-width="1" />
      <path d="M446 280 Q516 200 566 270 T676 246" stroke="${P.blue}" stroke-width="3" fill="none" />
      <circle cx="566" cy="316" r="28" stroke="${P.red}" stroke-width="2.4" fill="none" />
      <path d="M482 338 Q540 312 602 340" stroke="${P.black}" stroke-width="2.2" fill="none" />
      <text x="396" y="372" fill="#847463" font-family="${FONT}" font-size="11">新页面 · 右侧白纸涂鸦</text>

      <!-- Footer -->
      <text x="58" y="432" fill="${P.greyDark}" font-family="${FONT}" font-size="12" font-weight="500">提示：按 Ctrl+S（或非输入状态按 S）保存 · 按 ESC 退出</text>
      ${flatBtn(566, 412, 122, 32, "保存留言 [S]", "blue", { r: 0, fontSize: 12.5 })}
    </g>

    <!-- Panel B: Current 15x15 Gomoku (ai tab active, status card, seat/action blocks) -->
    <g id="Modal_Gomoku">
      <rect x="726" y="56" width="674" height="410" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="726" y="56" width="674" height="56" fill="${P.black}" />
      ${FLAT_ICONS.gomoku(744, 72, 22, P.white)}
      <text x="776" y="78" fill="${P.yellow}" font-family="${FONT}" font-size="11" font-weight="600">一年A班</text>
      <text x="776" y="98" fill="${P.white}" font-family="${FONT}" font-size="15" font-weight="700">五子棋</text>
      <rect x="1068" y="69" width="62" height="30" fill="${P.blue}" />
      <text x="1099" y="89" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="12" font-weight="700">人机</text>
      <rect x="1138" y="69" width="62" height="30" fill="#2A2A2A" stroke="#444444" />
      <text x="1169" y="89" text-anchor="middle" fill="#C4C4C4" font-family="${FONT}" font-size="12" font-weight="600">联机</text>
      ${flatBtn(1272, 68, 84, 32, "退出 [ESC]", "dark", { r: 0, fontSize: 11.5 })}

      <!-- 15x15 Flat Board -->
      <rect x="752" y="128" width="314" height="314" fill="${P.woodFlat}" stroke="${P.black}" stroke-width="2" />
      ${Array.from({ length: 15 }, (_, i) => `<line x1="${774 + i * 19.2}" y1="150" x2="${774 + i * 19.2}" y2="418" stroke="${P.black}" stroke-opacity="0.55" />`).join("")}
      ${Array.from({ length: 15 }, (_, i) => `<line x1="774" y1="${150 + i * 19.2}" x2="1042" y2="${150 + i * 19.2}" stroke="${P.black}" stroke-opacity="0.55" />`).join("")}
      <circle cx="908" cy="284" r="8.5" fill="${P.black}" />
      <circle cx="927" cy="284" r="8.5" fill="${P.white}" stroke="${P.black}" stroke-width="1.3" />
      <circle cx="908" cy="265" r="8.5" fill="${P.black}" />
      <circle cx="889" cy="265" r="8.5" fill="${P.white}" stroke="${P.black}" stroke-width="1.3" />
      <circle cx="908" cy="303" r="8.5" fill="${P.black}" stroke="${P.red}" stroke-width="2.5" />

      <!-- Side blocks -->
      <rect x="1090" y="128" width="286" height="48" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1.2" />
      <circle cx="1112" cy="152" r="8" fill="${P.black}" />
      <text x="1130" y="158" fill="${P.black}" font-family="${FONT}" font-size="14" font-weight="700">黑方回合</text>

      <rect x="1090" y="186" width="286" height="92" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.2" />
      <text x="1106" y="210" fill="${P.greyDark}" font-family="${FONT}" font-size="11" font-weight="700">执子</text>
      ${flatBtn(1106, 222, 124, 36, "执黑先手", "blue", { r: 0, fontSize: 12.5 })}
      ${flatBtn(1238, 222, 124, 36, "执白后手", "white", { r: 0, fontSize: 12.5 })}

      <rect x="1090" y="288" width="286" height="92" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.2" />
      <text x="1106" y="312" fill="${P.greyDark}" font-family="${FONT}" font-size="11" font-weight="700">操作</text>
      ${flatBtn(1106, 324, 124, 36, "悔棋", "white", { r: 0, fontSize: 12.5 })}
      ${flatBtn(1238, 324, 124, 36, "重新开局", "blue", { r: 0, fontSize: 12.5 })}
    </g>

    <!-- Panel C: Observatory Weather & Astronomy Terminal -->
    <g id="Modal_Observatory">
      <rect x="40" y="482" width="1360" height="388" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="40" y="482" width="1360" height="56" fill="${P.black}" />
      ${FLAT_ICONS.telescope(60, 499, 22, P.white)}
      <text x="92" y="503" fill="${P.yellow}" font-family="${FONT}" font-size="11" font-weight="600">38.5°N · 141.5°E · JST</text>
      <text x="92" y="524" fill="${P.white}" font-family="${FONT}" font-size="15.5" font-weight="700">女川町观测终端</text>
      ${flatBtn(1220, 494, 74, 32, "刷新", "dark", { r: 0, fontSize: 12 })}
      ${flatBtn(1302, 494, 84, 32, "退出 [ESC]", "dark", { r: 0, fontSize: 11.5 })}

      <!-- Summary Grid: Now card + Astro card -->
      <rect x="62" y="552" width="720" height="106" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.5" />
      <rect x="62" y="552" width="5" height="106" fill="${P.yellow}" />
      ${FLAT_ICONS.weather("partly", 86, 578, 44)}
      <text x="146" y="600" fill="${P.black}" font-family="${FONT}" font-size="24" font-weight="800">4.8°C · 多云</text>
      <text x="146" y="622" fill="${P.greyDark}" font-family="${FONT}" font-size="12">云量 52% · 湿度 64% · 风速 14.2 km/h · 降水 0 mm</text>
      <text x="146" y="646" fill="${P.blue}" font-family="${FONT}" font-size="11.5" font-weight="600">实时 · 12-21 23:50</text>

      <rect x="794" y="552" width="584" height="106" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.5" />
      <rect x="794" y="552" width="5" height="106" fill="${P.blue}" />
      <text x="816" y="578" fill="${P.black}" font-family="${FONT}" font-size="13" font-weight="700">实时天象</text>
      <text x="816" y="604" fill="${P.greyDark}" font-family="${FONT}" font-size="12">LST <tspan fill="${P.black}" font-weight="700">06:14</tspan>    太阳高度 <tspan fill="${P.black}" font-weight="700">-72.4°</tspan>    北极星 <tspan fill="${P.black}" font-weight="700">38.5°</tspan></text>
      <text x="816" y="636" fill="${P.black}" font-family="${FONT}" font-size="12" font-weight="700">猎户座 · 金牛座 · 御夫座 · 双子座 · 仙后座</text>

      <!-- 7-Day Flat Forecast Strip (badge + icon + cond + hi/lo + precip + sunrise/sunset) -->
      ${[
        ["昨日", "12-20", "sun", "晴", "8°", "1°", "10%", "06:43 — 16:21"],
        ["今日", "12-21", "partly", "多云", "7°", "0°", "20%", "06:44 — 16:22"],
        ["周二", "12-22", "cloud", "阴", "6°", "1°", "35%", "06:44 — 16:22"],
        ["周三", "12-23", "snow", "小雪", "3°", "-2°", "70%", "06:45 — 16:23"],
        ["周四", "12-24", "partly", "多云", "6°", "0°", "30%", "06:45 — 16:24"],
        ["周五", "12-25", "sun", "晴", "9°", "2°", "10%", "06:46 — 16:24"],
        ["周六", "12-26", "sun", "晴", "8°", "1°", "10%", "06:46 — 16:25"],
      ]
        .map(([day, dt, wt, cond, hi, lo, precip, sun], idx) => {
          const x = 62 + idx * 190;
          const isToday = day === "今日";
          return `<g>
            <rect x="${x}" y="674" width="182" height="176" fill="${isToday ? P.blueTint : P.white}" stroke="${isToday ? P.blue : P.greyLine}" stroke-width="${isToday ? 2 : 1.2}" />
            ${isToday ? `<rect x="${x}" y="674" width="182" height="4" fill="${P.blue}" />` : ""}
            <text x="${x + 91}" y="700" text-anchor="middle" fill="${isToday ? P.blue : P.greyDark}" font-family="${FONT}" font-size="12" font-weight="700">${day}  <tspan font-family="${MONO}" font-weight="500">${dt}</tspan></text>
            ${FLAT_ICONS.weather(wt, x + 72, 714, 38)}
            <text x="${x + 91}" y="782" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="13.5" font-weight="700">${cond}</text>
            <text x="${x + 91}" y="804" text-anchor="middle" font-family="${MONO}" font-size="13" font-weight="700"><tspan fill="#D97706">${hi}</tspan><tspan fill="${P.greyMid}"> / </tspan><tspan fill="#3B82F6">${lo}</tspan></text>
            <text x="${x + 91}" y="824" text-anchor="middle" fill="${P.greyDark}" font-family="${FONT}" font-size="11">降水 ${precip}</text>
            <text x="${x + 91}" y="842" text-anchor="middle" fill="${P.greyMid}" font-family="${MONO}" font-size="10">${sun}</text>
          </g>`;
        })
        .join("")}
    </g>
`,
);

// ============================================================================
// 06 / Pure Flat Blackboard + 2F Broadcast Radio + Flat Piano Stage
// ============================================================================
const svg06InstrumentsBlackboard = wrapSvg(
  "06_Mondrian_Instruments_Blackboard",
  `
    <rect width="1440" height="900" fill="#181818" />
    <rect x="48" y="30" width="18" height="4" fill="${P.yellow}" />
    <text x="74" y="37" fill="#A3A3A3" font-family="${MONO}" font-size="11.5" font-weight="700" letter-spacing="2">06  BLACKBOARD  ·  BROADCAST  ·  PIANO</text>

    <!-- Top-Left: Current Blackboard Editor Modal (draw left / text right) -->
    <g id="Modal_Blackboard">
      <rect x="40" y="56" width="760" height="392" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="60" y="70" width="22" height="22" fill="${P.chalkboard}" />
      ${FLAT_ICONS.chalkboard(63, 73, 16, P.white)}
      <text x="92" y="88" fill="${P.black}" font-family="${FONT}" font-size="19" font-weight="700">黑板留言</text>
      ${flatBtn(694, 66, 86, 32, "关闭", "white", { r: 0, fontSize: 12.5 })}

      <!-- Left draw column -->
      ${["#FFFFFF", P.yellow, "#FF6B6B", "#7DD3FC"]
        .map((col, idx) => `<rect x="${60 + idx * 32}" y="116" width="24" height="24" fill="${col}" stroke="${idx === 0 ? P.blue : P.black}" stroke-width="${idx === 0 ? 3 : 2}" />`)
        .join("")}
      ${flatBtn(586, 112, 76, 30, "撤销", "white", { r: 0, fontSize: 12 })}
      ${flatBtn(670, 112, 76, 30, "擦除", "white", { r: 0, fontSize: 12 })}

      <rect x="60" y="152" width="460" height="270" fill="${P.chalkboard}" stroke="${P.black}" stroke-width="3" />
      <text x="88" y="204" fill="${P.white}" font-family="${HAND_FONT}" font-size="23">值日生：小林 美园 · 上条 依瀬</text>
      <text x="88" y="246" fill="${P.yellow}" font-family="${HAND_FONT}" font-size="20">放学后轻音部排练</text>
      <text x="88" y="372" fill="#93C5FD" font-family="${HAND_FONT}" font-size="17">12月21日 · 多云</text>
      <path d="M360 232 Q410 184 462 238 T560 222" stroke="#FF6B6B" stroke-width="2.6" fill="none" />

      <!-- Right text column -->
      <rect x="536" y="116" width="244" height="240" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.5" />
      <text x="552" y="146" fill="${P.black}" font-family="${HAND_FONT}" font-size="17">值日生：小林 美园</text>
      <text x="552" y="176" fill="${P.black}" font-family="${HAND_FONT}" font-size="17">放学后轻音部排练</text>
      <text x="552" y="206" fill="${P.black}" font-family="${HAND_FONT}" font-size="17">上条 依瀬</text>
      <text x="552" y="334" fill="${P.greyDark}" font-family="${FONT}" font-size="12">小林 美园</text>
      ${flatBtn(536, 366, 244, 36, "保存上墙", "blue", { r: 0, fontSize: 13 })}
    </g>

    <!-- Top-Right: Current 2F Broadcast Radio Console -->
    <g id="Modal_Radio">
      <rect x="832" y="56" width="568" height="392" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      ${FLAT_ICONS.radio(854, 74, 20, P.black)}
      <text x="884" y="90" fill="${P.black}" font-family="${FONT}" font-size="17" font-weight="700">2F 放送室</text>
      ${flatBtn(1322, 66, 58, 32, "✕", "white", { r: 0, fontSize: 13 })}

      <!-- Now Playing Card -->
      <rect x="854" y="116" width="524" height="116" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1" />
      <text x="872" y="148" fill="${P.black}" font-family="${FONT}" font-size="15" font-weight="700">01. Chime &amp; Sakura Breeze</text>
      <text x="1360" y="148" text-anchor="end" fill="${P.blue}" font-family="${FONT}" font-size="11.5" font-weight="700">放送中</text>
      <text x="872" y="168" fill="${P.greyDark}" font-family="${FONT}" font-size="11.5">清晨钟声 · 千岁樱学园 · 校园广播专辑</text>
      ${flatBtn(872, 184, 72, 30, "暂停", "blue", { r: 0, fontSize: 12 })}
      <rect x="954" y="184" width="30" height="30" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1" />
      <text x="969" y="203" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="12">♪</text>
      <rect x="996" y="197" width="366" height="5" fill="${P.greyLine}" />
      <rect x="996" y="197" width="180" height="5" fill="${P.blue}" />
      <circle cx="1176" cy="199.5" r="7" fill="${P.blue}" />

      <!-- Album Track List -->
      <text x="856" y="266" fill="${P.black}" font-family="${FONT}" font-size="12" font-weight="700">广播专辑曲库 (4)</text>
      ${flatBtn(1186, 248, 88, 26, "同步 R2 歌单", "white", { r: 0, fontSize: 10.5 })}
      ${flatBtn(1282, 248, 96, 26, "+ 添加曲目", "white", { r: 0, fontSize: 10.5 })}
      ${[
        ["01. Chime &amp; Sakura Breeze", "清晨钟声 · 校园广播专辑", true],
        ["02. Washi Sunlight Waltz", "午后教室 · 校园广播专辑", false],
        ["03. Onagawa Harbor Sunset", "放学夕阳 · 校园广播专辑", false],
        ["04. Nocturne Under Polaris", "星夜天文台 · 校园广播专辑", false],
      ]
        .map(([title, sub, active], i) => {
          const ry = 280 + i * 40;
          return `<g>
            <rect x="854" y="${ry}" width="524" height="34" fill="${active ? P.white : P.canvas}" stroke="${active ? P.blue : P.greyLine}" stroke-width="${active ? 1.8 : 1}" />
            <text x="870" y="${ry + 14}" fill="${P.black}" font-family="${FONT}" font-size="12" font-weight="600">${title}</text>
            <text x="870" y="${ry + 28}" fill="${P.greyMid}" font-family="${FONT}" font-size="10.5">${sub}</text>
            <text x="1360" y="${ry + 22}" text-anchor="end" fill="${P.blue}" font-family="${FONT}" font-size="11" font-weight="700">${active ? "●" : "▸"}</text>
          </g>`;
        })
        .join("")}
    </g>

    <!-- Bottom: Current Instrument Console Dock (980px card + 15-white-key piano, 152px high) -->
    <g id="Piano_Stage">
      <rect x="230" y="528" width="980" height="348" fill="${P.black}" stroke="#3A3A3A" stroke-width="1.5" />
      ${FLAT_ICONS.piano(254, 550, 22, P.white)}
      <text x="286" y="562" fill="${P.white}" font-family="${FONT}" font-size="14" font-weight="700">音乐教室 · 立式钢琴</text>
      <text x="286" y="580" fill="#9A9A9A" font-family="${FONT}" font-size="11">[-/+] 调八度 · ESC 退出</text>

      <rect x="698" y="546" width="150" height="30" fill="#1D4ED8" />
      <text x="773" y="566" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="12" font-weight="700">按键开始演奏...</text>
      ${flatBtn(860, 546, 30, 30, "-", "dark", { r: 0, fontSize: 14 })}
      <text x="924" y="566" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="11.5" font-weight="600">标准</text>
      ${flatBtn(956, 546, 30, 30, "+", "dark", { r: 0, fontSize: 14 })}
      <text x="1010" y="566" fill="${P.white}" font-family="${FONT}" font-size="13">♪</text>
      <rect x="1030" y="559" width="76" height="5" fill="#333333" />
      <rect x="1030" y="559" width="55" height="5" fill="${P.blue}" />
      <circle cx="1085" cy="561.5" r="6" fill="${P.white}" />
      ${flatBtn(1132, 544, 62, 34, "退出 [ESC]", "blue", { r: 0, fontSize: 9.5 })}

      <!-- Piano Wrap: 15 white keys + 10 black keys -->
      <rect x="246" y="612" width="948" height="152" fill="#221C18" stroke="#352B24" stroke-width="1" />
      ${[
        ["C", "Z", 0], ["D", "X", 1], ["E", "C", 2], ["F", "V", 3], ["G", "B", 4],
        ["A", "N", 5], ["B", "M", 6], ["C", "Q", 7], ["D", "W", 8], ["E", "E", 9],
        ["F", "R", 10], ["G", "T", 11], ["A", "Y", 12], ["B", "U", 13], ["C", "I", 14],
      ]
        .map(([note, key, idx]) => {
          const x = 249 + idx * 62.93;
          const pressed = idx === 4 || idx === 7;
          return `<g>
            <rect x="${x}" y="615" width="60.93" height="144" fill="${pressed ? P.blue : P.white}" stroke="${P.black}" stroke-width="1.5" />
            <text x="${x + 30.5}" y="735" text-anchor="middle" fill="${pressed ? P.white : "#7D746A"}" font-family="${MONO}" font-size="10" font-weight="700">${note}</text>
            <rect x="${x + 14}" y="742" width="32" height="16" fill="${pressed ? "#1438A3" : P.canvas}" stroke="${pressed ? "#1438A3" : P.greyLine}" stroke-width="1" />
            <text x="${x + 30}" y="754" text-anchor="middle" fill="${pressed ? P.white : P.black}" font-family="${MONO}" font-size="9.5" font-weight="700">${key}</text>
          </g>`;
        })
        .join("")}
      ${[
        [0, "S"], [1, "D"], [3, "G"], [4, "H"], [5, "J"],
        [7, "2"], [8, "3"], [10, "5"], [11, "6"], [12, "7"],
      ]
        .map(([whiteIdx, key], idx) => {
          const bw = 60.93 * 0.66;
          const left = 249 + (whiteIdx + 1) * 62.93 - 2 - bw / 2;
          const pressed = idx === 5;
          return `<g>
            <rect x="${left.toFixed(1)}" y="615" width="${bw.toFixed(1)}" height="88" fill="${pressed ? P.red : P.black}" stroke="#333333" stroke-width="1" />
            <text x="${(left + bw / 2).toFixed(1)}" y="692" text-anchor="middle" fill="${P.white}" font-family="${MONO}" font-size="9.5" font-weight="700">${key}</text>
          </g>`;
        })
        .join("")}
    </g>
`,
);

// ============================================================================
// 07 / Pure Flat Web Portal: Real Crest+Name Navbar + BBS + Contacts
// ============================================================================
const svg07PortalBbsContacts = wrapSvg(
  "07_Mondrian_Portal_BBS",
  `
    <rect width="1440" height="900" fill="${P.canvas}" />

    <!-- Top Flat Portal Navigation Bar (58px, matches bbs-entry.ts + portal.css) -->
    <g id="Portal_Navbar">
      <rect width="1440" height="58" fill="${P.white}" />
      <line x1="0" y1="58" x2="1440" y2="58" stroke="${P.black}" stroke-width="2" />
      <image href="${schoolDataUri["school_crest_blue.png"] || ""}" x="22" y="13" width="32" height="32" preserveAspectRatio="xMidYMid meet" />
      <image href="${schoolDataUri["school_name_blue.png"] || ""}" x="64" y="17" width="155" height="24" preserveAspectRatio="xMidYMid meet" />
      ${[
        ["BBS", 243, true],
        ["个人档案", 312, false],
        ["通讯录", 404, false],
        ["VR校园资源", 480, false],
        ["控制台", 600, false],
      ]
        .map(
          ([lbl, x, active]) => `<g>
            <rect x="${x}" y="0" width="${lbl.length * 15 + 24}" height="56" fill="${active ? P.blueTint : "transparent"}" />
            ${active ? `<rect x="${x}" y="54" width="${lbl.length * 15 + 24}" height="4" fill="${P.blue}" />` : ""}
            <text x="${x + (lbl.length * 15 + 24) / 2}" y="35" text-anchor="middle" fill="${active ? P.blue : P.greyDark}" font-family="${FONT}" font-size="15" font-weight="${active ? 700 : 600}">${lbl}</text>
          </g>`,
        )
        .join("")}
      <text x="1296" y="34" text-anchor="end" fill="${P.greyDark}" font-family="${FONT}" font-size="13.5" font-weight="600">管理员</text>
      ${flatBtn(1308, 12, 46, 34, "◐", "white", { r: 0, fontSize: 13 })}
      ${flatBtn(1364, 12, 54, 34, "退出", "white", { r: 0, fontSize: 13 })}
    </g>

    <!-- Left Half: Current NGA-style BBS Thread Table -->
    <g id="Portal_BBS">
      <rect x="36" y="80" width="764" height="790" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <!-- Header strip -->
      <rect x="36" y="80" width="764" height="52" fill="${P.white}" />
      <line x1="36" y1="132" x2="800" y2="132" stroke="${P.greyLine}" stroke-width="1.5" />
      <rect x="58" y="96" width="6" height="19" fill="${P.blue}" />
      <text x="74" y="113" fill="${P.black}" font-family="${FONT}" font-size="19" font-weight="700">校内 BBS</text>
      ${flatBtn(614, 88, 36, 36, "⟳", "white", { r: 0, fontSize: 16 })}
      ${flatBtn(658, 88, 122, 36, "发表新主题", "blue", { r: 0, fontSize: 13.5 })}

      <!-- Toolbar: board tabs + search -->
      <rect x="36" y="132" width="764" height="52" fill="${P.canvas}" />
      <line x1="36" y1="184" x2="800" y2="184" stroke="${P.greyLine}" stroke-width="1.5" />
      ${[
        ["全部", true, 54],
        ["校园日常", false, 78],
        ["摄影相册", false, 78],
        ["公告与建议", false, 92],
        ["精华", false, 54],
      ]
        .map(([lbl, active, w], i) => {
          const prev = [0, 60, 144, 228, 326][i];
          const x = 56 + prev;
          return `<g>
            <rect x="${x}" y="145" width="${w}" height="30" fill="${active ? P.blue : P.white}" stroke="${active ? P.blue : P.greyLine}" stroke-width="1.5" />
            <text x="${x + w / 2}" y="165" text-anchor="middle" fill="${active ? P.white : P.black}" font-family="${FONT}" font-size="13.5" font-weight="600">${lbl}</text>
          </g>`;
        })
        .join("")}
      <rect x="552" y="143" width="224" height="34" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.5" />
      <text x="566" y="165" fill="${P.greyMid}" font-family="${FONT}" font-size="12.5">⌕  检索主题或作者…</text>

      <!-- Thread table card (border-top 5px blue) -->
      <rect x="60" y="204" width="716" height="602" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="60" y="204" width="716" height="5" fill="${P.blue}" />
      <rect x="62" y="211" width="712" height="34" fill="${P.canvas}" />
      <line x1="62" y1="245" x2="774" y2="245" stroke="${P.black}" stroke-width="1.5" />
      <text x="86" y="233" text-anchor="middle" fill="${P.greyDark}" font-family="${FONT}" font-size="12" font-weight="700">回复</text>
      <text x="140" y="233" fill="${P.greyDark}" font-family="${FONT}" font-size="12" font-weight="700">主题</text>
      <text x="570" y="233" fill="${P.greyDark}" font-family="${FONT}" font-size="12" font-weight="700">作者</text>
      <text x="762" y="233" text-anchor="end" fill="${P.greyDark}" font-family="${FONT}" font-size="12" font-weight="700">时间 / 赞</text>

      ${[
        ["14", "置顶", "公告与建议", "欢迎来到「千岁樱学园」校内 BBS", "管理员", "小林 美园", "12-21 23:50", "6", true, false],
        ["8", "", "摄影相册", "天文台 4F 穹顶观星夜景实拍", "匿名同学", "", "12-21 23:20", "5", false, true],
        ["6", "", "校园日常", "第一体育馆新建玻璃连廊打卡", "好友A", "上条 依瀬", "12-21 22:45", "3", false, false],
        ["11", "", "校园日常", "轻音部新摆了钢琴与架子鼓", "好友B", "樱羽 星希", "12-21 21:10", "7", false, false],
        ["5", "", "摄影相册", "中庭花坛长椅合影留念", "管理员", "小林 美园", "12-21 19:30", "4", false, false],
        ["9", "", "校园日常", "天文社周末观星记录整理 [图×2]", "好友C", "神谷 缘津", "12-21 18:05", "2", false, false],
        ["4", "", "公告与建议", "二楼图书馆自习室开放时段更新", "管理员", "小林 美园", "12-20 16:00", "8", false, false],
      ]
        .map(([reps, pin, board, title, author, char, time, likes, pinned, feat], idx) => {
          const y = 245 + idx * 74;
          return `<g>
            <rect x="62" y="${y}" width="712" height="74" fill="${pinned ? "#EBF1FF" : idx % 2 === 1 ? "#FAFAFA" : P.white}" />
            <line x1="62" y1="${y + 74}" x2="774" y2="${y + 74}" stroke="${P.greyLine}" stroke-width="1" />
            <rect x="66" y="${y + 25}" width="34" height="24" fill="${pinned ? P.yellow : P.canvas}" stroke="${pinned ? P.black : P.greyLine}" stroke-width="1.2" />
            <text x="83" y="${y + 42}" text-anchor="middle" fill="${pinned ? P.black : P.blue}" font-family="${MONO}" font-size="12.5" font-weight="700">${reps}</text>
            <line x1="124" y1="${y}" x2="124" y2="${y + 74}" stroke="${P.greyLine}" />
            ${pin ? `<rect x="136" y="${y + 22}" width="34" height="19" fill="${P.red}" /><text x="153" y="${y + 36}" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="10.5" font-weight="700">置顶</text>` : ""}
            ${feat ? `<rect x="136" y="${y + 22}" width="34" height="19" fill="${P.yellow}" stroke="${P.black}" /><text x="153" y="${y + 36}" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="10.5" font-weight="700">精华</text>` : ""}
            <text x="${pin || feat ? 178 : 136}" y="${y + 37}" fill="${P.blue}" font-family="${FONT}" font-size="13" font-weight="700">[${board}]</text>
            <text x="${pin || feat ? 256 : 216}" y="${y + 37}" fill="${P.black}" font-family="${FONT}" font-size="14.5" font-weight="600">${title}</text>
            <line x1="550" y1="${y}" x2="550" y2="${y + 74}" stroke="${P.greyLine}" />
            <text x="566" y="${y + 31}" fill="${P.black}" font-family="${FONT}" font-size="13" font-weight="600">${author}</text>
            ${char ? `<text x="566" y="${y + 50}" fill="${P.greyMid}" font-family="${FONT}" font-size="11.5">${char}</text>` : ""}
            <line x1="650" y1="${y}" x2="650" y2="${y + 74}" stroke="${P.greyLine}" />
            <text x="762" y="${y + 30}" text-anchor="end" fill="${P.greyMid}" font-family="${MONO}" font-size="11.5">${time}</text>
            <rect x="714" y="${y + 40}" width="48" height="20" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1" />
            <text x="738" y="${y + 54}" text-anchor="middle" fill="${P.greyDark}" font-family="${MONO}" font-size="11" font-weight="600">♡ ${likes}</text>
          </g>`;
        })
        .join("")}
      <rect x="62" y="763" width="712" height="41" fill="${P.canvas}" />
      <text x="76" y="788" fill="${P.greyDark}" font-family="${FONT}" font-size="12" font-weight="500">共 7 条主题</text>
    </g>

    <!-- Right Half: Current Contacts Directory + Real-time DM -->
    <g id="Portal_Contacts">
      <rect x="824" y="80" width="580" height="790" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <!-- Page head -->
      <rect x="824" y="80" width="580" height="54" fill="${P.white}" />
      <line x1="824" y1="134" x2="1404" y2="134" stroke="${P.greyLine}" stroke-width="1.5" />
      <rect x="846" y="98" width="6" height="19" fill="${P.blue}" />
      <text x="862" y="115" fill="${P.black}" font-family="${FONT}" font-size="19" font-weight="700">校园通讯录</text>
      <rect x="1248" y="98" width="138" height="26" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1.2" />
      <rect x="1258" y="108" width="8" height="8" fill="#16A34A" />
      <text x="1272" y="116" fill="${P.black}" font-family="${FONT}" font-size="12.5" font-weight="600">游戏中在线：2 人</text>

      <!-- Left directory pane (250 wide) -->
      <rect x="824" y="134" width="250" height="736" fill="${P.white}" />
      <line x1="1074" y1="134" x2="1074" y2="870" stroke="${P.black}" stroke-width="2" />
      <rect x="826" y="136" width="247" height="624" fill="${P.white}" />
      <rect x="826" y="136" width="247" height="116" fill="${P.canvas}" />
      <line x1="826" y1="252" x2="1073" y2="252" stroke="${P.greyLine}" stroke-width="1.5" />
      <rect x="840" y="148" width="219" height="34" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.5" />
      <text x="854" y="169" fill="${P.greyMid}" font-family="${FONT}" font-size="12">⌕  搜索昵称、角色名、班级或社团…</text>
      ${flatBtn(840, 192, 108, 28, "全部成员 (3)", "blue", { r: 0, fontSize: 11.5 })}
      ${flatBtn(954, 192, 108, 28, "游戏中在线 (2)", "white", { r: 0, fontSize: 11.5 })}

      ${[
        ["上", "#345275", "好友A", "上条 依瀬", "高一A班", "马上到，刚从体育馆连廊出来", true, "23:46", true, false],
        ["樱", "#3E7063", "好友B", "樱羽 星希", "高一A班", "图书馆自习室开放时段更新", true, "22:45", false, true],
        ["神", "#61547A", "好友C", "神谷 缘津", "高一A班", "天文社周末观星记录整理", false, "18:05", false, false],
      ]
        .map(([ini, col, nick, ch, cls, prev, on, tm, sel, unread], idx) => {
          const y = 252 + idx * 94;
          return `<g>
            <rect x="${sel ? 828 : 826}" y="${y}" width="${sel ? 245 : 247}" height="94" fill="${sel ? "#EEF3FF" : P.white}" />
            ${sel ? `<rect x="828" y="${y}" width="4" height="94" fill="${P.blue}" />` : ""}
            <line x1="826" y1="${y + 94}" x2="1073" y2="${y + 94}" stroke="${P.greyLine}" stroke-width="1" />
            <rect x="${sel ? 848 : 842}" y="${y + 14}" width="42" height="42" fill="${col}" stroke="${P.black}" stroke-width="1.5" />
            <text x="${sel ? 869 : 863}" y="${y + 41}" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="16" font-weight="700">${ini}</text>
            <rect x="${sel ? 878 : 872}" y="${y + 48}" width="11" height="11" fill="${on ? "#16A34A" : "#9CA3AF"}" stroke="${P.white}" stroke-width="2" />
            <text x="${sel ? 902 : 896}" y="${y + 32}" fill="${P.black}" font-family="${FONT}" font-size="14.5" font-weight="700">${nick}</text>
            <rect x="${sel ? 956 : 950}" y="${y + 19}" width="42" height="18" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1" />
            <text x="${sel ? 977 : 971}" y="${y + 32}" text-anchor="middle" fill="${P.greyDark}" font-family="${FONT}" font-size="10.5" font-weight="600">${cls}</text>
            ${unread ? `<rect x="1038" y="${y + 18}" width="22" height="20" fill="${P.red}" /><text x="1049" y="${y + 33}" text-anchor="middle" fill="${P.white}" font-family="${MONO}" font-size="10.5" font-weight="700">2</text>` : `<text x="1060" y="${y + 31}" text-anchor="end" fill="${P.greyMid}" font-family="${MONO}" font-size="11">${tm}</text>`}
            <text x="${sel ? 902 : 896}" y="${y + 54}" fill="${P.greyDark}" font-family="${FONT}" font-size="12.5">${prev}</text>
            <text x="${sel ? 902 : 896}" y="${y + 76}" fill="${on ? "#15803D" : P.greyMid}" font-family="${FONT}" font-size="11.5" font-weight="${on ? 700 : 500}">${on ? "▣ 游戏中在线" : "游戏离线"}</text>
            ${sel ? `<text x="1060" y="${y + 77}" text-anchor="end" fill="${P.greyMid}" font-family="${MONO}" font-size="11">${tm}</text>` : ""}
          </g>`;
        })
        .join("")}

      <!-- Detail pane header -->
      <rect x="1076" y="136" width="326" height="86" fill="${P.white}" />
      <line x1="1076" y1="222" x2="1402" y2="222" stroke="${P.greyLine}" stroke-width="1.5" />
      <rect x="1098" y="154" width="40" height="40" fill="#345275" stroke="${P.black}" stroke-width="1.5" />
      <text x="1118" y="180" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="16" font-weight="700">上</text>
      <text x="1150" y="170" fill="${P.black}" font-family="${FONT}" font-size="16" font-weight="700">好友A</text>
      <text x="1200" y="170" fill="${P.greyDark}" font-family="${FONT}" font-size="12.5">上条 依瀬</text>
      <rect x="1150" y="178" width="42" height="18" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1" />
      <text x="1171" y="191" text-anchor="middle" fill="${P.greyDark}" font-family="${FONT}" font-size="10.5" font-weight="600">高一A班</text>
      <rect x="1150" y="200" width="74" height="18" fill="${P.yellow}" stroke="${P.black}" stroke-width="1" />
      <text x="1187" y="213" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="10.5" font-weight="700">游戏中在线</text>
      <text x="1232" y="213" fill="${P.greyMid}" font-family="${MONO}" font-size="11">ID 10002</text>
      <rect x="1256" y="154" width="126" height="34" fill="${P.canvas}" stroke="${P.black}" stroke-width="1.5" />
      <rect x="1258" y="156" width="60" height="30" fill="${P.blue}" />
      <text x="1288" y="176" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="12.5" font-weight="600">私聊</text>
      <text x="1350" y="176" text-anchor="middle" fill="${P.greyDark}" font-family="${FONT}" font-size="12.5" font-weight="600">个人档案</text>

      <!-- DM workspace -->
      <rect x="1094" y="234" width="288" height="612" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="1094" y="234" width="288" height="4" fill="${P.blue}" />
      <rect x="1096" y="240" width="284" height="32" fill="${P.canvas}" />
      <line x1="1096" y1="272" x2="1380" y2="272" stroke="${P.greyLine}" />
      <text x="1110" y="261" fill="${P.greyDark}" font-family="${FONT}" font-size="12">与 <tspan fill="${P.black}" font-weight="700">好友A</tspan> 的私聊记录</text>

      <rect x="1096" y="274" width="284" height="476" fill="${P.canvas}" />
      <rect x="1112" y="294" width="150" height="38" fill="${P.white}" stroke="${P.black}" stroke-width="1.5" />
      <text x="1124" y="318" fill="${P.black}" font-family="${FONT}" font-size="12">来天文台看星星吗？</text>
      <text x="1114" y="346" fill="${P.greyMid}" font-family="${MONO}" font-size="10">23:44</text>

      <rect x="1140" y="358" width="228" height="38" fill="${P.blue}" />
      <text x="1152" y="382" fill="${P.white}" font-family="${FONT}" font-size="12">马上到，刚从体育馆连廊出来</text>
      <text x="1358" y="410" text-anchor="end" fill="${P.greyMid}" font-family="${MONO}" font-size="10">23:45</text>

      <rect x="1112" y="422" width="160" height="38" fill="${P.white}" stroke="${P.black}" stroke-width="1.5" />
      <text x="1124" y="446" fill="${P.black}" font-family="${FONT}" font-size="12">带件外套，楼顶风有点大</text>

      <rect x="1240" y="486" width="126" height="38" fill="${P.blue}" />
      <text x="1252" y="510" fill="${P.white}" font-family="${FONT}" font-size="12">好，五分钟后见</text>

      <!-- DM form -->
      <rect x="1096" y="750" width="284" height="96" fill="${P.white}" />
      <line x1="1096" y1="750" x2="1380" y2="750" stroke="${P.greyLine}" stroke-width="1.5" />
      <rect x="1108" y="766" width="180" height="56" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1.5" />
      <text x="1120" y="790" fill="${P.greyMid}" font-family="${FONT}" font-size="12">输入私聊消息（Enter 发送，</text>
      <text x="1120" y="808" fill="${P.greyMid}" font-family="${FONT}" font-size="12">Shift + Enter 换行）…</text>
      ${flatBtn(1296, 766, 72, 46, "发送", "blue", { r: 0, fontSize: 13.5 })}
    </g>
`,
);

// ============================================================================
// 08 / Pure Flat Student Dossier + Real School Crest Seal + Client Resources
// ============================================================================
const svg08PortalProfileResources = wrapSvg(
  "08_Mondrian_Portal_Profile",
  `
    <rect width="1440" height="900" fill="${P.canvas}" />
    <rect x="48" y="30" width="18" height="4" fill="${P.blue}" />
    <text x="74" y="37" fill="${P.greyDark}" font-family="${MONO}" font-size="11.5" font-weight="700" letter-spacing="2">08  DOSSIER  &amp;  CLIENT  RESOURCES</text>

    <!-- Left: Current Student Dossier (structured 4-col table + real portrait photo) -->
    <g id="Portal_Profile">
      <rect x="40" y="58" width="820" height="798" fill="${P.white}" stroke="${P.black}" stroke-width="2" />

      <!-- Main dossier card (border-top 5px vermilion) -->
      <rect x="64" y="90" width="460" height="620" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="64" y="90" width="460" height="5" fill="${P.red}" />
      <image href="${schoolDataUri["school_crest_vermilion.png"] || ""}" x="82" y="112" width="42" height="42" preserveAspectRatio="xMidYMid meet" />
      <text x="136" y="132" fill="${P.black}" font-family="${FONT}" font-size="18" font-weight="700">小林 美园</text>
      <text x="136" y="151" fill="${P.greyDark}" font-family="${FONT}" font-size="12">管理员 · ID 10001</text>
      <rect x="428" y="116" width="76" height="28" fill="${P.yellow}" stroke="${P.black}" stroke-width="1" />
      <text x="466" y="135" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="12" font-weight="700">在线</text>
      <line x1="66" y1="172" x2="522" y2="172" stroke="${P.greyLine}" stroke-width="1.5" />

      <!-- Table rows -->
      ${[
        ["角色姓名", "小林 美园", "群友别称", "爱洛伊丝"],
        ["学年班级", "高一A班", "活动团体", "文学杂志社"],
        ["身高", "172 cm", "生日", "（未明确）"],
        ["发色", "褐发", "瞳色", "棕瞳"],
      ]
        .map(([k1, v1, k2, v2], i) => {
          const y = 172 + i * 42;
          return `<g>
            <rect x="66" y="${y}" width="94" height="42" fill="${P.canvas}" />
            <line x1="160" y1="${y}" x2="160" y2="${y + 42}" stroke="${P.greyLine}" />
            <line x1="330" y1="${y}" x2="330" y2="${y + 42}" stroke="${P.greyLine}" />
            <text x="78" y="${y + 26}" fill="${P.greyDark}" font-family="${FONT}" font-size="13" font-weight="600">${k1}</text>
            <text x="172" y="${y + 26}" fill="${P.black}" font-family="${FONT}" font-size="13.5" font-weight="600">${v1}</text>
            <rect x="330" y="${y}" width="90" height="42" fill="${P.canvas}" />
            <text x="342" y="${y + 26}" fill="${P.greyDark}" font-family="${FONT}" font-size="13" font-weight="600">${k2}</text>
            <text x="432" y="${y + 26}" fill="${P.black}" font-family="${FONT}" font-size="13.5" font-weight="600">${v2}</text>
            <line x1="66" y1="${y + 42}" x2="522" y2="${y + 42}" stroke="${P.greyLine}" />
          </g>`;
        })
        .join("")}

      <!-- Traits row -->
      <rect x="66" y="340" width="94" height="84" fill="${P.canvas}" />
      <line x1="160" y1="340" x2="160" y2="424" stroke="${P.greyLine}" />
      <text x="78" y="366" fill="${P.greyDark}" font-family="${FONT}" font-size="13" font-weight="600">特征标签</text>
      ${["美少女", "文学少女", "辣妹", "阳角", "高挑", "齐肩短发", "甜品控", "文学创作"]
        .map((tag, i) => {
          const tx = 172 + (i % 4) * 88;
          const ty = 350 + Math.floor(i / 4) * 28;
          return `<g>
            <rect x="${tx}" y="${ty}" width="${tag.length * 11.5 + 16}" height="22" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1" />
            <text x="${tx + (tag.length * 11.5 + 16) / 2}" y="${ty + 15}" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="11.5">${tag}</text>
          </g>`;
        })
        .join("")}
      <line x1="66" y1="424" x2="522" y2="424" stroke="${P.greyLine}" />

      <!-- Bio row -->
      <rect x="66" y="424" width="94" height="218" fill="${P.canvas}" />
      <text x="78" y="450" fill="${P.greyDark}" font-family="${FONT}" font-size="13" font-weight="600">人物简介</text>
      <text x="172" y="452" fill="${P.black}" font-family="${FONT}" font-size="13.5">千岁樱女高一年级学生，文学部部员。开朗外向、善于交际的</text>
      <text x="172" y="478" fill="${P.black}" font-family="${FONT}" font-size="13.5">辣妹，在班级中颇具人气；擅长厨艺，常把自制料理带到</text>
      <text x="172" y="504" fill="${P.black}" font-family="${FONT}" font-size="13.5">学校分享，家庭餐厅也是伙伴们的固定聚会据点。</text>
      <line x1="66" y1="642" x2="522" y2="642" stroke="${P.greyLine}" />

      <!-- Password trigger -->
      ${flatBtn(64, 730, 126, 40, "修改密码", "white", { r: 0, fontSize: 13 })}

      <!-- Side portrait card (border-top 5px royal blue, real portrait webp) -->
      <rect x="542" y="90" width="294" height="420" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="542" y="90" width="294" height="5" fill="${P.blue}" />
      <rect x="544" y="97" width="290" height="34" fill="${P.canvas}" />
      <line x1="544" y1="131" x2="834" y2="131" stroke="${P.greyLine}" stroke-width="1" />
      <text x="558" y="119" fill="${P.black}" font-family="${FONT}" font-size="14.5" font-weight="700">档案照片</text>
      <image href="${PORTRAIT_DATA["01_kobayashi_misono.webp"] || ""}" x="558" y="145" width="262" height="336" preserveAspectRatio="xMidYMid meet" />
    </g>

    <!-- Right: Current VR Campus Client Resources Page -->
    <g id="Portal_Resources">
      <rect x="884" y="58" width="516" height="798" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <text x="916" y="106" fill="${P.black}" font-family="${FONT}" font-size="20" font-weight="700">VR 校园客户端</text>
      <text x="916" y="128" fill="${P.greyDark}" font-family="${FONT}" font-size="12">版本 v0.3.0 · 更新于 2026-12-20</text>
      <line x1="916" y1="146" x2="1368" y2="146" stroke="${P.greyLine}" stroke-width="1.5" />

      <!-- Windows Card -->
      <rect x="916" y="170" width="452" height="216" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="916" y="170" width="452" height="5" fill="${P.blue}" />
      ${FLAT_ICONS.win8(942, 198, 40)}
      <text x="1000" y="214" fill="${P.black}" font-family="${FONT}" font-size="16" font-weight="700">Windows 客户端</text>
      <text x="1000" y="234" fill="${P.greyDark}" font-family="${FONT}" font-size="12">x64 · 桌面端 (.exe) · 约 23 MB</text>
      <rect x="938" y="262" width="408" height="34" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1" />
      <text x="952" y="284" fill="${P.greyDark}" font-family="${MONO}" font-size="12">chitosei-campus-v0.3.0-win-x64.exe</text>
      ${flatBtn(938, 318, 132, 38, "下载客户端", "blue", { r: 0, fontSize: 13 })}

      <!-- Android Card -->
      <rect x="916" y="406" width="452" height="216" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="916" y="406" width="452" height="5" fill="${P.blue}" />
      ${FLAT_ICONS.androidFlat(942, 434, 40)}
      <text x="1000" y="450" fill="${P.black}" font-family="${FONT}" font-size="16" font-weight="700">Android 客户端</text>
      <text x="1000" y="470" fill="${P.greyDark}" font-family="${FONT}" font-size="12">ARM64 · 移动端 (.apk) · 约 32 MB</text>
      <rect x="938" y="498" width="408" height="34" fill="${P.canvas}" stroke="${P.greyLine}" stroke-width="1" />
      <text x="952" y="520" fill="${P.greyDark}" font-family="${MONO}" font-size="12">chitosei-campus-v0.3.0-android.apk</text>
      ${flatBtn(938, 554, 132, 38, "暂未开放", "white", { r: 0, fontSize: 13, textColor: P.greyMid })}
    </g>
`,
);

const svgFiles = [
  ["01_login_screen.svg", "01 · 蒙德里安登录页（当前网格）", svg01Login],
  ["02_campus_hud_and_map.svg", "02 · 游戏 HUD 与地图", svg02HudMap],
  ["03_phone_and_camera.svg", "03 · 蒙德里安手机、设置与相机", svg03PhoneCamera],
  ["04_room_decor_editor.svg", "04 · 室内装修编辑器", svg04DecorEditor],
  ["05_interactive_modals.svg", "05 · 留言本 / 五子棋 / 观测终端", svg05InteractiveModals],
  ["06_instruments_and_blackboard.svg", "06 · 黑板 / 放送室 / 立式钢琴", svg06InstrumentsBlackboard],
  ["07_portal_bbs_and_contacts.svg", "07 · 网页门户 BBS 与通讯录私聊", svg07PortalBbsContacts],
  ["08_portal_profile_and_resources.svg", "08 · 个人档案与客户端下载", svg08PortalProfileResources],
];

for (const [fname, , content] of svgFiles) {
  fs.writeFileSync(path.join(OUT_DIR, fname), content, "utf-8");
}

function scopeSvgIds(svg, prefix) {
  const ids = new Set();
  svg.replace(/<(?:filter|linearGradient|radialGradient|clipPath)\s+[^>]*id="([^"]+)"/g, (_, id) => {
    ids.add(id);
    return "";
  });
  let out = svg;
  for (const id of ids) {
    out = out
      .replaceAll(`id="${id}"`, `id="${prefix}_${id}"`)
      .replaceAll(`url(#${id})`, `url(#${prefix}_${id})`);
  }
  return out;
}

// ============================================================================
// 3. Self-Contained Interactive Showcase HTML (Loads Real 方正俊黑 OTF Fonts)
// ============================================================================
const artboardsHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>千岁樱学园 UI — Mondrian Flat 扁平化设计版</title>
  <style>
${FONT_FACE_CSS}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: ${FONT};
      color: #111111;
      background: #f4f4f4;
      padding: 24px 20px 56px;
    }
    .shell { max-width: 1320px; margin: 0 auto; display: flex; flex-direction: column; gap: 22px; }
    .topbar {
      position: sticky; top: 12px; z-index: 20;
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px;
      padding: 14px 18px; background: #ffffff; border: 2px solid #111111;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand img { height: 28px; width: auto; display: block; }
    .swatches { display: flex; gap: 6px; }
    .sw { width: 16px; height: 16px; border: 1.5px solid #111111; }
    .tabs { display: flex; flex-wrap: wrap; gap: 6px; }
    .tab-btn {
      padding: 6px 12px; border: 1.5px solid #111111; background: #ffffff; color: #111111;
      font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .tab-btn.active { background: #1d4ed8; border-color: #1d4ed8; color: #ffffff; }
    .boards { display: flex; flex-direction: column; gap: 26px; }
    .board { background: #ffffff; border: 2px solid #111111; padding: 14px; }
    .board.hidden { display: none; }
    .board-head { display: flex; justify-content: space-between; align-items: center; padding: 0 2px 10px; }
    .board-title { font-size: 13.5px; font-weight: 700; }
    .board-file { font-family: Consolas, monospace; font-size: 11.5px; color: #737373; }
    .svg-box { border: 1px solid #d4d4d4; background: #ffffff; }
    .svg-box svg { display: block; width: 100%; height: auto; }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <img src="${schoolDataUri["school_lockup_vermilion.png"] || "./assets/school/school_lockup_vermilion.png"}" alt="千岁樱学园" />
        <div class="swatches">
          <span class="sw" style="background:#111111"></span>
          <span class="sw" style="background:#FFFFFF"></span>
          <span class="sw" style="background:#1D4ED8"></span>
          <span class="sw" style="background:#FACC15"></span>
          <span class="sw" style="background:#D93829"></span>
        </div>
      </div>
      <div class="tabs" id="tabs">
        <button class="tab-btn active" data-target="all">全部 8 页</button>
        ${svgFiles.map(([fname, label]) => `<button class="tab-btn" data-target="${fname}">${label}</button>`).join("")}
      </div>
    </header>
    <main class="boards" id="boards">
      ${svgFiles
        .map(
          ([fname, label, content], i) => `
      <section class="board" data-board="${fname}">
        <div class="board-head">
          <span class="board-title">${label}</span>
          <span class="board-file">${fname}</span>
        </div>
        <div class="svg-box">${scopeSvgIds(content.replace(/^<\?xml[^>]*>\s*/i, ""), `m${i + 1}`)}</div>
      </section>`,
        )
        .join("")}
    </main>
  </div>
  <script>
    const tabs = document.querySelectorAll('#tabs .tab-btn');
    const boards = document.querySelectorAll('#boards .board');
    tabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        tabs.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const t = btn.dataset.target;
        boards.forEach((c) => c.classList.toggle('hidden', t !== 'all' && c.dataset.board !== t));
      });
    });
  </script>
</body>
</html>
`;

fs.writeFileSync(path.join(OUT_DIR, "ui-artboards.html"), artboardsHtml, "utf-8");

const readme = `# 「千岁樱学园」UI — 蒙德里安 × 极简扁平版（当前项目同步导出）

本目录依据当前项目源码（\`app/client/src/style.css\`、\`portal/portal.css\`、\`bbs/bbs.css\`、\`phone/phone.css\` 及各视图 TS）与 \`细调修改/ui改进意见.md\` 同步重绘，由 \`node app/tools/export_figma_ui_mondrian_flat.mjs\` 生成。

## 当前项目 UI 落实说明
1. **黑白灰主色 + 宝蓝/明黄/朱红强调**：纯白 \`#FFFFFF\`、浅灰 \`#F4F4F4\`、纯黑 \`#111111\`，强调色 \`#1D4ED8\` / \`#FACC15\` / \`#D93829\`，无圆角、无阴影、无毛玻璃。
2. **方正品尚黑 + 手写体 FZFengYKSJ**：与 \`app/client/public/assets/fonts/\` 及 \`style.css\` 一致，常规界面引入 \`方正品尚黑简体\` 4 个字重（Regular/Medium/DemiBold/Bold），手写区域引入 \`FZFengYKSJ\`。
3. **零 Emoji · iOS 7 & Windows 8 Metro 扁平图标**：所有图标均以几何磁贴与细线图标重绘。
4. **真实校徽/校名素材**：登录页、门户顶栏、个人档案均内嵌 \`素材/校徽校名\` 的正式 PNG。
5. **当前架构逐屏同步**：
   - 登录页：8 列 × 7 行 6px 间隙蒙德里安网格 + 居中白色登录单元格；
   - HUD：ESC/TAB 按钮、黄边黑底 JST 时钟、152×152 小地图、展开式表情轮盘、聊天栏与交互胶囊；
   - 手机：彩色 Metro 应用磁贴主屏、含画质/FPS/FOV 的设置页、iOS 深色全屏相机；
   - 装修编辑器：放置/删除/旋转/清空/保存/退出工具栏 + 10 类家具资产栏；
   - 互动弹窗：留言本双页编辑器、15×15 五子棋、女川町观测终端 7 日预报；
   - 黑板/放送室/乐器：黑板涂鸦编辑、R2 广播曲库、15 白键立式钢琴控制台；
   - 门户：58px 顶栏、表格型 BBS、340px 通讯录主从私聊、档案表格 + 实际立绘、客户端下载卡片。
`;

fs.writeFileSync(path.join(OUT_DIR, "README_FIGMA.md"), readme, "utf-8");

console.log(`[Mondrian Flat Export] Generated ${svgFiles.length} SVGs + tokens + ui-artboards.html + copied fonts & school assets in:`, OUT_DIR);
