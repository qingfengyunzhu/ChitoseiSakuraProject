/**
 * Generates Mondrian × Flat (Windows 8 Metro / iOS 7) redesigned Figma-editable UI assets
 * for 千岁樱学园 based on 细调修改/ui改进意见.md:
 *
 * 1. Primary neutral palette: Black / White / Greys; high-recognition accents:
 *    Royal Blue (#1D4ED8), Bright Yellow (#FACC15), Vermilion Red (#D93829).
 * 2. Authentic Chinese font family: 方正俊黑简体 (Light / Regular / Medium / DemiBold)
 *    copied from 素材/字体/ into app/figma-export-mondrian-flat/assets/fonts/.
 * 3. Zero emojis — replaced with crisp iOS 7 hairline & Windows 8 Metro flat geometric icons.
 * 4. Minimal, stripped-down copy — zero verbose explanatory text.
 * 5. Pure flat design — zero drop shadows, zero blur/glass gloss, clean structural lines.
 * 6. Uses authentic school crest & wordmark PNGs from 素材/校徽校名/ (never hand-drawn).
 * 7. Authentic Piet Mondrian grid composition for Login Screen & Virtual Phone Wallpaper.
 *
 * Output directory: app/figma-export-mondrian-flat/ (never overwrites existing exports)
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
// Copy authentic 方正俊黑 fonts & school crest/wordmark PNGs into export package
// ============================================================================
const fontCopies = [
  ["方正俊黑简体 Light.OTF", "FZJunHei-Light.otf"],
  ["方正俊黑简体.OTF", "FZJunHei-Regular.otf"],
  ["方正俊黑简体 Medium.OTF", "FZJunHei-Medium.otf"],
  ["方正俊黑简体 DemiBold.OTF", "FZJunHei-DemiBold.otf"],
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
    designLanguage: "Mondrian Flat (Black/White/Grey + Royal Blue / Bright Yellow / Vermilion Red · 方正俊黑 · Metro/iOS7 Flat Icons)",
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
      sans: { value: "FZJunHei, 方正俊黑简体, PingFang SC, Microsoft YaHei, sans-serif", type: "fontFamilies" },
      handwriting: { value: "FZFengYKSJ, KaiTi, STKaiti, serif", type: "fontFamilies" },
      mono: { value: "Consolas, FZJunHei, monospace", type: "fontFamilies" },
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
const FONT = "'FZJunHei', '方正俊黑简体', 'PingFang SC', 'Microsoft YaHei', sans-serif";
const HAND_FONT = "'FZFengYKSJ', 'KaiTi', 'STKaiti', serif";
const MONO = "Consolas, 'FZJunHei', ui-monospace, monospace";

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
      font-family: 'FZJunHei';
      src: url('./assets/fonts/FZJunHei-Light.otf') format('opentype');
      font-weight: 300;
      font-style: normal;
    }
    @font-face {
      font-family: 'FZJunHei';
      src: url('./assets/fonts/FZJunHei-Regular.otf') format('opentype');
      font-weight: 400;
      font-style: normal;
    }
    @font-face {
      font-family: 'FZJunHei';
      src: url('./assets/fonts/FZJunHei-Medium.otf') format('opentype');
      font-weight: 500;
      font-style: normal;
    }
    @font-face {
      font-family: 'FZJunHei';
      src: url('./assets/fonts/FZJunHei-DemiBold.otf') format('opentype');
      font-weight: 600 700;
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
const svg01Login = wrapSvg(
  "01_Mondrian_Flat_Login",
  `
    <!-- Base Pure White Canvas -->
    <rect width="1440" height="900" fill="${P.white}" />

    <!-- Far-Left Slender Vertical Edge (x: 0..112) -->
    <rect x="0" y="0" width="112" height="164" fill="${P.white}" />
    <rect x="0" y="164" width="112" height="256" fill="${P.yellow}" />
    <rect x="0" y="420" width="112" height="272" fill="${P.canvas}" />
    <rect x="0" y="692" width="112" height="208" fill="${P.blue}" />

    <!-- Upper-Left Band above Brand Cell (x: 112..724, y: 0..164) -->
    <rect x="112" y="0" width="228" height="164" fill="${P.red}" />
    <rect x="340" y="0" width="228" height="164" fill="${P.white}" />
    <rect x="568" y="0" width="156" height="76" fill="${P.black}" />
    <rect x="568" y="76" width="156" height="88" fill="${P.canvas}" />

    <!-- LEFT PURE-WHITE BRAND CELL (Asymmetric higher position: x: 112..724, y: 164..420) -->
    <rect x="112" y="164" width="612" height="256" fill="${P.white}" />

    <!-- Lower-Left Composition below Brand Cell (x: 112..724, y: 420..900) -->
    <rect x="112" y="420" width="348" height="272" fill="${P.white}" />
    <rect x="460" y="420" width="264" height="146" fill="${P.blue}" />
    <rect x="460" y="566" width="156" height="126" fill="${P.canvas}" />
    <rect x="616" y="566" width="108" height="126" fill="${P.yellow}" />
    <rect x="112" y="692" width="182" height="208" fill="${P.canvas}" />
    <rect x="294" y="692" width="322" height="132" fill="${P.white}" />
    <rect x="294" y="824" width="322" height="76" fill="${P.red}" />
    <rect x="616" y="692" width="108" height="208" fill="${P.white}" />

    <!-- Interlocking Central Vertical Spine between Brand & Login (x: 724..826) -->
    <rect x="724" y="0" width="102" height="164" fill="${P.white}" />
    <rect x="724" y="164" width="102" height="104" fill="${P.yellow}" />
    <rect x="724" y="268" width="102" height="298" fill="${P.white}" />
    <rect x="724" y="566" width="102" height="126" fill="${P.black}" />
    <rect x="724" y="692" width="102" height="208" fill="${P.canvas}" />

    <!-- Upper-Right Band above Login Cell (x: 826..1440, y: 0..268) -->
    <rect x="826" y="0" width="264" height="110" fill="${P.canvas}" />
    <rect x="826" y="110" width="264" height="158" fill="${P.white}" />
    <rect x="1090" y="0" width="236" height="268" fill="${P.blue}" />
    <rect x="1326" y="0" width="114" height="110" fill="${P.red}" />
    <rect x="1326" y="110" width="114" height="158" fill="${P.white}" />

    <!-- RIGHT PURE-WHITE LOGIN CELL (Asymmetric lower position: x: 826..1326, y: 268..756) -->
    <rect x="826" y="268" width="500" height="488" fill="${P.white}" />

    <!-- Far-Right Slender Edge beside Login Cell (x: 1326..1440, y: 268..900) -->
    <rect x="1326" y="268" width="114" height="222" fill="${P.canvas}" />
    <rect x="1326" y="490" width="114" height="266" fill="${P.yellow}" />
    <rect x="1326" y="756" width="114" height="144" fill="${P.black}" />

    <!-- Bottom Band below Login Cell (x: 826..1326, y: 756..900) -->
    <rect x="826" y="756" width="200" height="144" fill="${P.red}" />
    <rect x="1026" y="756" width="300" height="144" fill="${P.white}" />

    <!-- Bold 7px Piet Mondrian Black Structural Lines (Strict T-Junctions) -->
    <g stroke="${P.black}" stroke-width="7">
      <!-- Vertical lines -->
      <line x1="112" y1="0" x2="112" y2="900" />
      <line x1="340" y1="0" x2="340" y2="164" />
      <line x1="568" y1="0" x2="568" y2="164" />
      <line x1="460" y1="420" x2="460" y2="692" />
      <line x1="294" y1="692" x2="294" y2="900" />
      <line x1="616" y1="566" x2="616" y2="900" />
      <line x1="724" y1="0" x2="724" y2="900" />
      <line x1="826" y1="0" x2="826" y2="900" />
      <line x1="1090" y1="0" x2="1090" y2="268" />
      <line x1="1026" y1="756" x2="1026" y2="900" />
      <line x1="1326" y1="0" x2="1326" y2="900" />

      <!-- Horizontal lines -->
      <line x1="568" y1="76" x2="724" y2="76" />
      <line x1="0" y1="164" x2="826" y2="164" />
      <line x1="0" y1="420" x2="724" y2="420" />
      <line x1="460" y1="566" x2="826" y2="566" />
      <line x1="0" y1="692" x2="826" y2="692" />
      <line x1="294" y1="824" x2="616" y2="824" />

      <line x1="826" y1="110" x2="1090" y2="110" />
      <line x1="1326" y1="110" x2="1440" y2="110" />
      <line x1="724" y1="268" x2="1440" y2="268" />
      <line x1="1326" y1="490" x2="1440" y2="490" />
      <line x1="826" y1="756" x2="1440" y2="756" />
    </g>

    <!-- Authentic School Lockup inside Left Pure-White Brand Cell (学校校名_朱红色.png) -->
    <g id="Brand_Cell_Content">
      <image href="${schoolDataUri["school_lockup_vermilion.png"] || ""}" x="160" y="244" width="516" height="96" preserveAspectRatio="xMidYMid meet" />
    </g>

    <!-- Pure Flat Login Form inside Right Pure-White Login Cell -->
    <g id="Login_Form">
      <text x="872" y="348" fill="${P.black}" font-family="${FONT}" font-size="13" font-weight="600">账号</text>
      ${flatInput(872, 360, 408, 48, "10001", { mono: true, r: 0 })}

      <text x="872" y="446" fill="${P.black}" font-family="${FONT}" font-size="13" font-weight="600">密码</text>
      ${flatInput(872, 458, 408, 48, "••••••••••••", { muted: true, r: 0 })}

      ${flatBtn(872, 544, 408, 52, "登录", "blue", { r: 0, fontSize: 15.5 })}

      <text x="1280" y="698" text-anchor="end" fill="${P.greyDark}" font-family="${FONT}" font-size="12.5" font-weight="500">服务器</text>
      <line x1="1242" y1="704" x2="1280" y2="704" stroke="${P.blue}" stroke-width="2" />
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

    <!-- Minimal Reticle -->
    <rect x="718" y="448" width="4" height="4" fill="${P.yellow}" />

    <!-- Top-Left: Pure Flat Exit & Phone Controls -->
    <g id="HUD_TopLeft">
      <rect x="20" y="20" width="84" height="42" fill="${P.white}" stroke="${P.black}" stroke-width="1.5" />
      ${FLAT_ICONS.exit(30, 32, 18, P.black)}
      ${flatKey(58, 31, 36, 20, "ESC")}

      <rect x="112" y="20" width="86" height="42" fill="${P.white}" stroke="${P.black}" stroke-width="1.5" />
      ${FLAT_ICONS.phone(122, 31, 20, P.black)}
      ${flatKey(152, 31, 36, 20, "TAB")}
    </g>

    <!-- Top-Center: High-Contrast Black JST Clock Strip -->
    <g id="HUD_Clock">
      <rect x="634" y="20" width="172" height="40" fill="${P.black}" stroke="${P.white}" stroke-opacity="0.18" />
      <rect x="634" y="20" width="5" height="40" fill="${P.yellow}" />
      <text x="723" y="45" text-anchor="middle" fill="${P.white}" font-family="${MONO}" font-size="14" font-weight="700">12/21  23:50</text>
    </g>

    <!-- Top-Center Full Map Bar -->
    <g id="HUD_MapBar">
      <rect x="502" y="76" width="436" height="44" fill="${P.white}" stroke="${P.black}" stroke-width="1.5" />
      ${flatBtn(510, 83, 52, 30, "平面", "blue", { r: 0, fontSize: 12 })}
      ${flatBtn(566, 83, 46, 30, "3D", "grey", { r: 0, fontSize: 12 })}
      <line x1="622" y1="83" x2="622" y2="113" stroke="${P.greyLine}" stroke-width="1.2" />
      ${["1F", "2F", "3F", "4F"]
        .map((fl, i) => flatBtn(632 + i * 48, 83, 42, 30, fl, i === 3 ? "blue" : "white", { r: 0, fontSize: 11.5 }))
        .join("")}
      <line x1="830" y1="83" x2="830" y2="113" stroke="${P.greyLine}" stroke-width="1.2" />
      ${flatBtn(840, 83, 42, 30, "定位", "white", { r: 0, fontSize: 11 })}
      ${flatBtn(888, 83, 40, 30, "✕", "black", { r: 0, fontSize: 12 })}
    </g>

    <!-- Top-Right: Crisp Flat Architectural Minimap -->
    <g id="HUD_Minimap">
      <rect x="1250" y="20" width="170" height="170" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="1250" y="20" width="170" height="4" fill="${P.blue}" />
      <rect x="1266" y="64" width="84" height="50" fill="${P.greySoft}" stroke="${P.black}" stroke-width="1.2" />
      <rect x="1360" y="70" width="40" height="40" fill="${P.greySoft}" stroke="${P.black}" stroke-width="1.2" />
      <rect x="1350" y="86" width="10" height="8" fill="${P.white}" stroke="${P.black}" stroke-width="1" />
      <rect x="1280" y="124" width="58" height="30" fill="${P.canvas}" stroke="${P.greyMid}" stroke-width="1" />
      <text x="1308" y="93" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="9.5" font-weight="600">一年A班</text>
      <text x="1380" y="93" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="8.5" font-weight="600">体育馆</text>
      <!-- Player heading beacon in Vermilion Red -->
      <polygon points="1332,102 1339,116 1332,112 1325,116" fill="${P.red}" />
      ${flatBtn(1258, 32, 34, 20, "1F", "blue", { r: 0, fontSize: 10 })}
      ${flatKey(1388, 160, 22, 20, "M")}
    </g>

    <!-- Right-Center: Flat Emote Panel (Zero Emojis) -->
    <g id="HUD_Emote">
      <rect x="1216" y="340" width="136" height="32" fill="${P.white}" stroke="${P.black}" stroke-width="1.5" />
      ${flatBtn(1216, 340, 50, 32, "表情", "blue", { r: 0, fontSize: 11.5 })}
      <text x="1290" y="360" text-anchor="middle" fill="${P.greyDark}" font-family="${FONT}" font-size="11.5" font-weight="600">动作</text>
      ${flatKey(1316, 346, 30, 19, "SHF")}

      ${[
        [1238, 386, "1", "smile", "微笑", true],
        [1224, 428, "2", "surprise", "惊讶", false],
        [1224, 470, "3", "think", "思索", false],
        [1238, 512, "4", "upset", "生气", false],
      ]
        .map(
          ([x, y, num, kind, lbl, active]) => `<g>
            <rect x="${x}" y="${y}" width="114" height="34" fill="${active ? P.blue : P.white}" stroke="${P.black}" stroke-width="1.4" />
            ${FLAT_ICONS.emote(kind, x + 9, y + 8, 18, active)}
            <text x="${x + 36}" y="${y + 22}" fill="${active ? P.white : P.black}" font-family="${FONT}" font-size="12" font-weight="600">${lbl}</text>
            <text x="${x + 98}" y="${y + 21}" text-anchor="middle" fill="${active ? P.yellow : P.greyMid}" font-family="${MONO}" font-size="10.5" font-weight="700">${num}</text>
          </g>`,
        )
        .join("")}

      <!-- Flat Square Trigger Tile -->
      <rect x="1368" y="432" width="48" height="48" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      ${FLAT_ICONS.emote("smile", 1383, 447, 18, false)}
      <rect x="1400" y="466" width="20" height="20" fill="${P.yellow}" stroke="${P.black}" stroke-width="1.2" />
      <text x="1410" y="480" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="10.5" font-weight="700">C</text>
    </g>

    <!-- Bottom-Center: Flat Interaction Strips -->
    <g id="HUD_Interact">
      <rect x="632" y="758" width="176" height="38" fill="${P.white}" stroke="${P.black}" stroke-width="1.6" />
      <rect x="632" y="758" width="38" height="38" fill="${P.yellow}" />
      <text x="651" y="782" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="14" font-weight="700">E</text>
      <text x="684" y="782" fill="${P.black}" font-family="${FONT}" font-size="13" font-weight="600">气象观测终端</text>

      <rect x="638" y="804" width="164" height="34" fill="${P.black}" />
      <rect x="638" y="804" width="34" height="34" fill="${P.blue}" />
      <text x="655" y="826" text-anchor="middle" fill="${P.white}" font-family="${MONO}" font-size="13" font-weight="700">F</text>
      <text x="684" y="826" fill="${P.white}" font-family="${FONT}" font-size="12.5" font-weight="500">一年A班 · 装修</text>
    </g>

    <!-- Bottom-Left: Minimal Flat Chat Bar -->
    <g id="HUD_Chat">
      <rect x="20" y="838" width="322" height="42" fill="${P.black}" stroke="#444444" stroke-width="1.2" />
      ${flatKey(30, 849, 22, 20, "T", true)}
      <text x="64" y="864" fill="#AAAAAA" font-family="${FONT}" font-size="13">输入消息...</text>
      ${flatBtn(306, 844, 30, 30, "⌃", "dark", { r: 0, fontSize: 13 })}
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

    <!-- Left: Virtual Phone with Authentic Mondrian Wallpaper + Metro Flat Tiles -->
    <g id="Phone_Home">
      <rect x="46" y="72" width="340" height="752" rx="18" fill="${P.black}" />
      <defs>
        <clipPath id="mondrianPhoneClip">
          <rect x="58" y="84" width="316" height="728" rx="10" />
        </clipPath>
      </defs>
      <g clip-path="url(#mondrianPhoneClip)">
        <!-- Mondrian Phone Layout: Pure White Cells for ALL Information (Weather/Online + Time + Date + App Grid); Pure Abstract Color Blocks Around & Below -->
        <rect x="58" y="84" width="316" height="728" fill="${P.white}" />

        <!-- Top Strip (y: 84..152): Red Block + WHITE Weather/Online Cell + Yellow Block -->
        <rect x="58" y="84" width="42" height="68" fill="${P.red}" />
        <rect x="100" y="84" width="200" height="68" fill="${P.white}" />
        <rect x="300" y="84" width="74" height="68" fill="${P.yellow}" />

        <!-- Time & Date Band (y: 152..304): WHITE Clock & Date Cells + Blue / Grey / Black / Yellow Accents -->
        <rect x="58" y="152" width="206" height="104" fill="${P.white}" />
        <rect x="264" y="152" width="110" height="72" fill="${P.blue}" />
        <rect x="264" y="224" width="68" height="80" fill="${P.canvas}" />
        <rect x="332" y="224" width="42" height="80" fill="${P.black}" />
        <rect x="58" y="256" width="42" height="48" fill="${P.yellow}" />
        <rect x="100" y="256" width="164" height="48" fill="${P.white}" />

        <!-- App Grid Band (y: 304..668): Slender Left Accent Column + Spacious PURE WHITE App Container -->
        <rect x="58" y="304" width="24" height="162" fill="${P.canvas}" />
        <rect x="58" y="466" width="24" height="114" fill="${P.blue}" />
        <rect x="58" y="580" width="24" height="88" fill="${P.white}" />
        <rect x="82" y="304" width="292" height="364" fill="${P.white}" />

        <!-- Bottom Pure Abstract Mondrian Composition (y: 668..812, ZERO Information/Text) -->
        <rect x="58" y="668" width="84" height="144" fill="${P.red}" />
        <rect x="142" y="668" width="84" height="78" fill="${P.white}" />
        <rect x="142" y="746" width="84" height="66" fill="${P.yellow}" />
        <rect x="226" y="668" width="52" height="78" fill="${P.black}" />
        <rect x="226" y="746" width="52" height="66" fill="${P.canvas}" />
        <rect x="278" y="668" width="96" height="98" fill="${P.blue}" />
        <rect x="278" y="766" width="96" height="46" fill="${P.white}" />

        <!-- Sharp 4.5px Black Mondrian Grid Lines -->
        <g stroke="${P.black}" stroke-width="4.5">
          <!-- Top & Clock/Date grid lines -->
          <line x1="100" y1="84" x2="100" y2="152" />
          <line x1="300" y1="84" x2="300" y2="152" />
          <line x1="58" y1="152" x2="374" y2="152" />
          <line x1="264" y1="152" x2="264" y2="304" />
          <line x1="332" y1="224" x2="332" y2="304" />
          <line x1="264" y1="224" x2="374" y2="224" />
          <line x1="100" y1="256" x2="100" y2="304" />
          <line x1="58" y1="256" x2="264" y2="256" />
          <line x1="58" y1="304" x2="374" y2="304" />

          <!-- Left slender decorative column beside Pure White App Cell -->
          <line x1="82" y1="304" x2="82" y2="668" />
          <line x1="58" y1="466" x2="82" y2="466" />
          <line x1="58" y1="580" x2="82" y2="580" />

          <!-- Bottom abstract Mondrian grid -->
          <line x1="58" y1="668" x2="374" y2="668" />
          <line x1="142" y1="668" x2="142" y2="812" />
          <line x1="226" y1="668" x2="226" y2="812" />
          <line x1="278" y1="668" x2="278" y2="812" />
          <line x1="142" y1="746" x2="278" y2="746" />
          <line x1="278" y1="766" x2="374" y2="766" />
        </g>

        <!-- Top Pure-White Cell Content: Weather + Online Status + Floor + 5G -->
        ${FLAT_ICONS.weather("partly", 110, 96, 26)}
        <text x="142" y="114" fill="${P.black}" font-family="${FONT}" font-size="13" font-weight="700">女川町 4.8°C</text>
        <text x="288" y="114" text-anchor="end" fill="${P.greyMid}" font-family="${MONO}" font-size="10" font-weight="700">5G</text>
        <rect x="112" y="128" width="7" height="7" fill="${P.blue}" />
        <text x="125" y="136" fill="${P.greyDark}" font-family="${FONT}" font-size="11.5" font-weight="600">多云 · 2 人在线</text>
        <text x="288" y="136" text-anchor="end" fill="${P.black}" font-family="${MONO}" font-size="11" font-weight="700">1F</text>

        <!-- Pure-White Clock Cell Content -->
        <text x="72" y="224" fill="${P.black}" font-family="${FONT}" font-size="56" font-weight="300" letter-spacing="1">23:50</text>

        <!-- Pure-White Date Cell Content -->
        <text x="114" y="286" fill="${P.black}" font-family="${FONT}" font-size="13.5" font-weight="600">12月21日</text>
        <text x="252" y="286" text-anchor="end" fill="${P.greyDark}" font-family="${FONT}" font-size="12">星期一</text>

        <!-- 6 Windows 8 Metro / iOS 7 Flat App Tiles on Spacious Pure-White Panel -->
        ${[
          ["1", "相机", FLAT_ICONS.appCamera],
          ["2", "相册", FLAT_ICONS.appGallery],
          ["3", "地图", FLAT_ICONS.appMap],
          ["4", "BBS", FLAT_ICONS.appBbs],
          ["5", "通讯录", FLAT_ICONS.appContacts],
          ["6", "设置", FLAT_ICONS.appSettings],
        ]
          .map(([k, name, fn], i) => {
            const col = i % 3;
            const row = Math.floor(i / 3);
            const ax = 104 + col * 88;
            const ay = 368 + row * 124;
            return `<g>
              ${fn(ax, ay, 72)}
              <rect x="${ax + 54}" y="${ay}" width="18" height="18" fill="${P.black}" />
              <text x="${ax + 63}" y="${ay + 13}" text-anchor="middle" fill="${P.white}" font-family="${MONO}" font-size="9.5" font-weight="700">${k}</text>
              <text x="${ax + 36}" y="${ay + 92}" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="12" font-weight="600">${name}</text>
            </g>`;
          })
          .join("")}
      </g>
    </g>

    <!-- Middle: Pure Flat Settings Screen -->
    <g id="Phone_Settings">
      <rect x="424" y="72" width="340" height="752" rx="18" fill="${P.black}" />
      <rect x="436" y="84" width="316" height="728" rx="10" fill="${P.white}" />

      <!-- Flat Header -->
      <rect x="436" y="84" width="316" height="58" fill="${P.black}" />
      <text x="456" y="120" fill="${P.white}" font-family="${FONT}" font-size="16">◂</text>
      <text x="594" y="120" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="15.5" font-weight="600">设置</text>

      <!-- Appearance -->
      <text x="456" y="176" fill="${P.greyMid}" font-family="${FONT}" font-size="11.5" font-weight="600">外观</text>
      <rect x="456" y="186" width="276" height="44" fill="${P.canvas}" stroke="${P.greyLine}" />
      <text x="472" y="213" fill="${P.black}" font-family="${FONT}" font-size="13.5" font-weight="500">深色模式</text>
      <!-- iOS 7 Flat Toggle -->
      <rect x="676" y="196" width="42" height="24" rx="12" fill="${P.blue}" />
      <circle cx="706" cy="208" r="9.5" fill="${P.white}" />

      <!-- Instrument Keybinds -->
      <text x="456" y="264" fill="${P.greyMid}" font-family="${FONT}" font-size="11.5" font-weight="600">乐器键位</text>
      <text x="732" y="264" text-anchor="end" fill="${P.red}" font-family="${FONT}" font-size="11.5" font-weight="600">重置</text>

      ${flatBtn(456, 276, 88, 34, "钢琴", "blue", { r: 0, fontSize: 12, textX: 512, iconSvg: FLAT_ICONS.piano(466, 283, 20, P.white) })}
      ${flatBtn(550, 276, 88, 34, "吉他", "grey", { r: 0, fontSize: 12, textX: 606, iconSvg: FLAT_ICONS.guitar(560, 283, 20, P.black) })}
      ${flatBtn(644, 276, 88, 34, "鼓组", "grey", { r: 0, fontSize: 12, textX: 700, iconSvg: FLAT_ICONS.drum(654, 283, 20, P.black) })}

      ${[
        ["C4  Do", "Z"],
        ["D4  Re", "X"],
        ["E4  Mi", "C"],
        ["F4  Fa", "V"],
        ["C5  Do", "Q"],
      ]
        .map(([lbl, key], i) => {
          const ry = 324 + i * 40;
          return `<g>
            <rect x="456" y="${ry}" width="276" height="34" fill="${P.white}" stroke="${P.greyLine}" />
            <text x="472" y="${ry + 21.5}" fill="${P.black}" font-family="${FONT}" font-size="12.5">${lbl}</text>
            ${flatKey(682, ry + 6, 38, 22, key)}
          </g>`;
        })
        .join("")}

      <text x="456" y="556" fill="${P.greyMid}" font-family="${FONT}" font-size="11.5" font-weight="600">操作键位</text>
      ${[
        ["交互", "E"],
        ["就座", "R"],
        ["装修", "F"],
        ["地图", "M"],
      ]
        .map(([desc, k], i) => {
          const ry = 568 + i * 38;
          return `<g>
            <rect x="456" y="${ry}" width="276" height="32" fill="${P.white}" stroke="${P.greyLine}" />
            <text x="472" y="${ry + 20.5}" fill="${P.black}" font-family="${FONT}" font-size="12.5">${desc}</text>
            ${flatKey(692, ry + 5, 28, 22, k)}
          </g>`;
        })
        .join("")}
    </g>

    <!-- Right: Pure Flat Camera Viewfinder (Black/White/Yellow Focus) -->
    <g id="Camera_Viewfinder">
      <rect x="802" y="106" width="592" height="684" fill="${P.black}" stroke="${P.black}" stroke-width="2" />
      <!-- Neutral monochrome viewfinder scene -->
      <rect x="810" y="170" width="576" height="466" fill="#2A2A2A" />
      <rect x="932" y="256" width="320" height="195" fill="#1F1F1F" />
      <rect x="968" y="286" width="60" height="84" fill="#444444" />
      <rect x="1058" y="286" width="60" height="84" fill="#444444" />
      <rect x="1148" y="286" width="60" height="84" fill="#383838" />

      <!-- Rule-of-thirds flat hairlines -->
      <line x1="1002" y1="170" x2="1002" y2="636" stroke="#FFFFFF" stroke-opacity="0.14" />
      <line x1="1194" y1="170" x2="1194" y2="636" stroke="#FFFFFF" stroke-opacity="0.14" />
      <line x1="810" y1="325" x2="1386" y2="325" stroke="#FFFFFF" stroke-opacity="0.14" />
      <line x1="810" y1="480" x2="1386" y2="480" stroke="#FFFFFF" stroke-opacity="0.14" />
      <!-- Bright Yellow iOS 7 Focus Box -->
      <rect x="1064" y="378" width="68" height="68" stroke="${P.yellow}" stroke-width="1.8" />

      <!-- Top Flat Control Strip -->
      <rect x="810" y="114" width="576" height="56" fill="${P.black}" />
      ${flatBtn(826, 127, 32, 30, "✕", "dark", { r: 0, fontSize: 13 })}
      ${[
        ["timer", "3s", 1020, false],
        ["filter", "滤镜", 1106, true],
        ["lens", "镜头", 1196, false],
        ["pose", "表情", 1286, false],
      ]
        .map(
          ([ic, lbl, bx, on]) => `<g>
            <rect x="${bx}" y="127" width="80" height="30" fill="${on ? P.yellow : "#222222"}" stroke="${on ? P.yellow : "#444444"}" />
            ${FLAT_ICONS.camMicro(ic, bx + 12, 134, on ? P.black : P.white)}
            <text x="${bx + 52}" y="147" text-anchor="middle" fill="${on ? P.black : P.white}" font-family="${FONT}" font-size="11.5" font-weight="600">${lbl}</text>
          </g>`,
        )
        .join("")}

      <!-- Flat Filter Strip -->
      <rect x="836" y="576" width="524" height="44" fill="${P.black}" />
      ${["原图", "清新", "胶片", "暖阳", "冷蓝", "黑白"]
        .map((f, idx) => flatBtn(848 + idx * 84, 584, 76, 28, f, idx === 1 ? "blue" : "dark", { r: 0, fontSize: 11.5 }))
        .join("")}

      <!-- Bottom Flat Shutter Deck -->
      <rect x="810" y="636" width="576" height="146" fill="${P.black}" />
      <text x="1028" y="666" text-anchor="middle" fill="#8A8A8A" font-family="${FONT}" font-size="12">拍照</text>
      <text x="1098" y="666" text-anchor="middle" fill="${P.yellow}" font-family="${FONT}" font-size="13" font-weight="700">自拍</text>
      <rect x="1084" y="672" width="28" height="2.5" fill="${P.yellow}" />
      <text x="1168" y="666" text-anchor="middle" fill="#8A8A8A" font-family="${FONT}" font-size="12">合影</text>

      <!-- Flat Gallery Square + Pure iOS 7 Flat Ring Shutter + Flip -->
      <rect x="862" y="696" width="52" height="52" fill="#3A3A3A" stroke="${P.white}" stroke-width="1.5" />
      <circle cx="1098" cy="722" r="32" stroke="${P.white}" stroke-width="3" />
      <circle cx="1098" cy="722" r="25" fill="${P.white}" />
      ${flatBtn(1286, 700, 44, 44, "⇄", "dark", { r: 0, fontSize: 18 })}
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

    <!-- Top Flat Toolbar -->
    <g id="Decor_TopBar">
      <rect x="24" y="18" width="1392" height="58" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="24" y="18" width="6" height="58" fill="${P.blue}" />
      <text x="48" y="53" fill="${P.black}" font-family="${FONT}" font-size="16" font-weight="700">1F 一年A班</text>
      <rect x="156" y="34" width="62" height="24" fill="${P.yellow}" />
      <text x="187" y="50" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="11.5" font-weight="700">未保存</text>
      <rect x="228" y="34" width="62" height="24" fill="${P.greySoft}" />
      <text x="259" y="50" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="11.5" font-weight="700">14 件</text>

      ${flatBtn(896, 29, 96, 36, "旋转", "white", { r: 0, fontSize: 12.5, textX: 930 })}
      ${flatKey(962, 37, 22, 20, "R")}

      ${flatBtn(1002, 29, 96, 36, "删除", "white", { r: 0, fontSize: 12.5, textX: 1036, textColor: P.red })}
      ${flatKey(1068, 37, 22, 20, "X")}

      ${flatBtn(1108, 29, 78, 36, "清空", "grey", { r: 0, fontSize: 12.5 })}

      ${flatBtn(1196, 29, 104, 36, "保存", "blue", { r: 0, fontSize: 12.5, textX: 1236 })}
      ${flatKey(1268, 37, 22, 20, "S")}

      ${flatBtn(1310, 29, 88, 36, "退出", "black", { r: 0, fontSize: 12.5 })}
    </g>

    <!-- Bottom Flat Furniture Dock -->
    <g id="Decor_Bottom_Dock">
      <rect x="24" y="718" width="1392" height="162" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      ${["全部", "桌椅", "柜架", "教学", "桌面", "乐器"]
        .map((cat, i) => flatBtn(44 + i * 74, 732, 66, 28, cat, i === 0 ? "blue" : "grey", { r: 0, fontSize: 11.5 }))
        .join("")}

      ${[
        ["desk", "课桌椅", "2×2", false],
        ["table4", "四人桌", "3×3", true],
        ["shelf", "书架", "4×1", false],
        ["board", "黑板讲台", "8×4", false],
        ["pc", "计算机", "桌面", false],
        ["books", "书本", "桌面", false],
        ["gomoku", "五子棋", "桌面", false],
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

    <!-- Panel A: Guestbook -->
    <g id="Modal_Guestbook">
      <rect x="42" y="58" width="666" height="400" fill="${P.white}" stroke="${P.black}" stroke-width="1.8" />
      <rect x="42" y="58" width="666" height="54" fill="${P.black}" />
      ${FLAT_ICONS.book(60, 74, 22, P.white)}
      <text x="92" y="90" fill="${P.white}" font-family="${FONT}" font-size="15" font-weight="600">一年A班 · 留言本</text>
      ${flatBtn(438, 70, 72, 30, "新留言", "blue", { r: 0, fontSize: 11.5 })}
      ${flatBtn(518, 70, 64, 30, "历史", "dark", { r: 0, fontSize: 11.5 })}
      ${flatBtn(590, 70, 98, 30, "保存", "yellow", { r: 0, fontSize: 11.5, textX: 626 })}
      ${flatKey(658, 75, 20, 20, "S")}

      <!-- Clean Open Spread (Handwritten Font: FZFengYKSJ) -->
      <rect x="64" y="130" width="622" height="308" fill="${P.white}" stroke="${P.greyLine}" stroke-width="1.2" />
      <line x1="375" y1="130" x2="375" y2="438" stroke="${P.black}" stroke-width="1.5" />
      ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<line x1="88" y1="${176 + i * 34}" x2="348" y2="${176 + i * 34}" stroke="${P.greySoft}" stroke-width="1.2" />`).join("")}
      <text x="90" y="168" fill="${P.black}" font-family="${HAND_FONT}" font-size="16.5">放学后在教室下了两盘五子棋，</text>
      <text x="90" y="202" fill="${P.black}" font-family="${HAND_FONT}" font-size="16.5">晚上去天文台穹顶看到了猎户座。</text>
      <text x="90" y="236" fill="${P.greyDark}" font-family="${HAND_FONT}" font-size="16">明天轻音部继续排练！</text>
      <text x="90" y="416" fill="${P.greyMid}" font-family="${HAND_FONT}" font-size="14">12/21 · 小林 美园</text>

      <!-- Right Flat Drawing Canvas -->
      <path d="M424 268 Q494 190 544 258 T644 236" stroke="${P.blue}" stroke-width="3.2" fill="none" />
      <circle cx="534" cy="304" r="34" stroke="${P.red}" stroke-width="2.4" fill="none" />
      <path d="M466 342 Q520 318 578 350" stroke="${P.black}" stroke-width="2.2" fill="none" />
      ${[P.black, P.red, P.blue, P.yellow]
        .map((col, idx) => `<rect x="${404 + idx * 24}" y="406" width="16" height="16" fill="${col}" stroke="${P.black}" stroke-width="1" />`)
        .join("")}
      ${flatBtn(576, 400, 44, 24, "撤销", "grey", { r: 0, fontSize: 10.5 })}
      ${flatBtn(626, 400, 44, 24, "清空", "grey", { r: 0, fontSize: 10.5 })}
    </g>

    <!-- Panel B: 15x15 Gomoku -->
    <g id="Modal_Gomoku">
      <rect x="732" y="58" width="666" height="400" fill="${P.white}" stroke="${P.black}" stroke-width="1.8" />
      <rect x="732" y="58" width="666" height="54" fill="${P.black}" />
      ${FLAT_ICONS.gomoku(750, 74, 22, P.white)}
      <text x="782" y="90" fill="${P.white}" font-family="${FONT}" font-size="15" font-weight="600">五子棋</text>
      ${flatBtn(1166, 70, 70, 30, "人机", "blue", { r: 0, fontSize: 11.5 })}
      ${flatBtn(1244, 70, 70, 30, "联机", "dark", { r: 0, fontSize: 11.5 })}
      ${flatBtn(1344, 70, 34, 30, "✕", "red", { r: 0, fontSize: 12 })}

      <!-- Flat 15x15 Board -->
      <rect x="758" y="132" width="306" height="306" fill="${P.woodFlat}" stroke="${P.black}" stroke-width="1.5" />
      ${Array.from({ length: 11 }, (_, i) => `<line x1="${778 + i * 26.6}" y1="152" x2="${778 + i * 26.6}" y2="418" stroke="${P.black}" stroke-opacity="0.55" />`).join("")}
      ${Array.from({ length: 11 }, (_, i) => `<line x1="778" y1="${152 + i * 26.6}" x2="1044" y2="${152 + i * 26.6}" stroke="${P.black}" stroke-opacity="0.55" />`).join("")}
      <circle cx="911" cy="285" r="10" fill="${P.black}" />
      <circle cx="937.6" cy="285" r="10" fill="${P.white}" stroke="${P.black}" stroke-width="1.3" />
      <circle cx="911" cy="258.4" r="10" fill="${P.black}" />
      <circle cx="884.4" cy="258.4" r="10" fill="${P.white}" stroke="${P.black}" stroke-width="1.3" />
      <circle cx="911" cy="311.6" r="10" fill="${P.black}" stroke="${P.red}" stroke-width="2.5" />

      <rect x="1090" y="132" width="284" height="306" fill="${P.canvas}" stroke="${P.greyLine}" />
      <circle cx="1122" cy="168" r="9" fill="${P.black}" />
      <text x="1142" y="173" fill="${P.black}" font-family="${FONT}" font-size="14.5" font-weight="700">黑方回合</text>
      <line x1="1110" y1="194" x2="1354" y2="194" stroke="${P.greyLine}" />
      ${flatBtn(1110, 212, 118, 38, "执黑先手", "blue", { r: 0, fontSize: 12.5 })}
      ${flatBtn(1236, 212, 118, 38, "执白后手", "white", { r: 0, fontSize: 12.5 })}
      ${flatBtn(1110, 266, 244, 38, "悔棋", "white", { r: 0, fontSize: 12.5 })}
      ${flatBtn(1110, 316, 244, 38, "重新开局", "white", { r: 0, fontSize: 12.5 })}
    </g>

    <!-- Panel C: Observatory Weather & Astronomy Terminal -->
    <g id="Modal_Observatory">
      <rect x="42" y="480" width="1356" height="394" fill="${P.white}" stroke="${P.black}" stroke-width="1.8" />
      <rect x="42" y="480" width="1356" height="54" fill="${P.black}" />
      ${FLAT_ICONS.telescope(64, 496, 22, P.white)}
      <text x="98" y="512" fill="${P.white}" font-family="${FONT}" font-size="15.5" font-weight="600">女川町观测终端</text>
      <text x="228" y="512" fill="${P.yellow}" font-family="${MONO}" font-size="11.5" font-weight="700">38.5°N · 141.5°E · JST</text>
      ${flatBtn(1204, 492, 76, 30, "刷新", "dark", { r: 0, fontSize: 12 })}
      ${flatBtn(1290, 492, 84, 30, "退出", "red", { r: 0, fontSize: 12 })}

      <!-- Live Telemetry Row -->
      <rect x="66" y="554" width="646" height="106" fill="${P.canvas}" stroke="${P.greyLine}" />
      <rect x="66" y="554" width="5" height="106" fill="${P.yellow}" />
      ${FLAT_ICONS.weather("partly", 90, 582, 50)}
      <text x="158" y="604" fill="${P.black}" font-family="${FONT}" font-size="28" font-weight="700">4.8°C</text>
      <text x="246" y="604" fill="${P.blue}" font-family="${FONT}" font-size="15" font-weight="700">多云</text>
      ${[
        ["云量", "52%", 116],
        ["湿度", "64%", 116],
        ["风速", "14.2 km/h", 142],
        ["降水", "0 mm", 116],
      ]
        .map(([k, v, w], i) => {
          const offsets = [0, 124, 248, 398];
          const cx = 158 + offsets[i];
          return `<g>
            <rect x="${cx}" y="620" width="${w}" height="28" fill="${P.white}" stroke="${P.greyLine}" />
            <text x="${cx + 10}" y="638" fill="${P.greyMid}" font-family="${FONT}" font-size="11">${k}</text>
            <text x="${cx + w - 10}" y="638" text-anchor="end" fill="${P.black}" font-family="${MONO}" font-size="11.5" font-weight="700">${v}</text>
          </g>`;
        })
        .join("")}

      <rect x="730" y="554" width="644" height="106" fill="${P.canvas}" stroke="${P.greyLine}" />
      <rect x="730" y="554" width="5" height="106" fill="${P.blue}" />
      <text x="756" y="590" fill="${P.greyDark}" font-family="${MONO}" font-size="12">LST <tspan fill="${P.black}" font-weight="700">06:14</tspan>    太阳高度 <tspan fill="${P.black}" font-weight="700">-72.4°</tspan>    北极星 <tspan fill="${P.black}" font-weight="700">38.5°</tspan></text>
      ${["猎户座", "金牛座", "御夫座", "双子座", "仙后座"]
        .map((c, i) => flatBtn(756 + i * 116, 612, 106, 30, c, i === 0 ? "blue" : "white", { r: 0, fontSize: 12 }))
        .join("")}

      <!-- 7-Day Flat Forecast Strip -->
      ${[
        ["12/20", "昨日", "sun", "晴", "8° / 1°", false],
        ["12/21", "今日", "partly", "多云", "7° / 0°", true],
        ["12/22", "周二", "cloud", "阴", "6° / 1°", false],
        ["12/23", "周三", "snow", "小雪", "3° / -2°", false],
        ["12/24", "周四", "partly", "多云", "6° / 0°", false],
        ["12/25", "周五", "sun", "晴", "9° / 2°", false],
        ["12/26", "周六", "sun", "晴", "8° / 1°", false],
      ]
        .map(([dt, day, wt, cond, tmp, isToday], idx) => {
          const x = 66 + idx * 189;
          return `<g>
            <rect x="${x}" y="682" width="175" height="170" fill="${isToday ? P.blueTint : P.white}" stroke="${isToday ? P.blue : P.greyLine}" stroke-width="${isToday ? 2 : 1.2}" />
            ${isToday ? `<rect x="${x}" y="682" width="175" height="4" fill="${P.blue}" />` : ""}
            <text x="${x + 87.5}" y="708" text-anchor="middle" fill="${isToday ? P.blue : P.greyDark}" font-family="${FONT}" font-size="12" font-weight="700">${day}  <tspan font-family="${MONO}" font-weight="500">${dt}</tspan></text>
            ${FLAT_ICONS.weather(wt, x + 68, 724, 38)}
            <text x="${x + 87.5}" y="792" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="13.5" font-weight="600">${cond}</text>
            <text x="${x + 87.5}" y="816" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="13.5" font-weight="700">${tmp}</text>
            <text x="${x + 87.5}" y="838" text-anchor="middle" fill="${P.greyMid}" font-family="${MONO}" font-size="10">06:44 — 16:22</text>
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

    <!-- Top-Left: Flat Classroom Blackboard -->
    <g id="Modal_Blackboard">
      <rect x="48" y="58" width="660" height="380" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="48" y="58" width="660" height="52" fill="${P.black}" />
      ${FLAT_ICONS.chalkboard(66, 73, 22, P.white)}
      <text x="98" y="89" fill="${P.white}" font-family="${FONT}" font-size="15" font-weight="600">一年A班 · 黑板</text>
      ${flatBtn(516, 69, 86, 30, "保存上墙", "blue", { r: 0, fontSize: 12 })}
      ${flatBtn(612, 69, 76, 30, "关闭", "dark", { r: 0, fontSize: 12 })}

      <rect x="70" y="128" width="616" height="250" fill="${P.chalkboard}" stroke="${P.black}" stroke-width="3" />
      <text x="104" y="186" fill="${P.white}" font-family="${HAND_FONT}" font-size="24">值日生：小林 美园 · 上条 依瀬</text>
      <text x="104" y="230" fill="${P.yellow}" font-family="${HAND_FONT}" font-size="21">放学后轻音部排练</text>
      <text x="104" y="346" fill="#93C5FD" font-family="${HAND_FONT}" font-size="17">12月21日 · 多云</text>
      <path d="M454 220 Q506 172 558 226 T634 210" stroke="#F87171" stroke-width="2.6" fill="none" />

      <!-- Flat 4 Chalk Color Blocks + Eraser -->
      ${[P.white, P.yellow, P.red, "#60A5FA"]
        .map((col, idx) => `<rect x="${70 + idx * 42}" y="394" width="32" height="16" fill="${col}" stroke="${P.black}" stroke-width="1.2" />`)
        .join("")}
      ${flatBtn(614, 390, 72, 26, "黑板擦", "grey", { r: 0, fontSize: 11.5 })}
    </g>

    <!-- Top-Right: Flat 2F Broadcast Radio -->
    <g id="Modal_Radio">
      <rect x="734" y="58" width="658" height="380" fill="${P.white}" stroke="${P.black}" stroke-width="2" />
      <rect x="734" y="58" width="658" height="52" fill="${P.black}" />
      ${FLAT_ICONS.radio(754, 73, 22, P.white)}
      <text x="786" y="89" fill="${P.white}" font-family="${FONT}" font-size="15" font-weight="600">2F 放送室</text>
      <rect x="1286" y="71" width="84" height="26" fill="${P.yellow}" />
      <text x="1328" y="88.5" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="11.5" font-weight="700">放送中</text>

      ${[
        ["01", "Chime &amp; Sakura Breeze", "清晨钟声", true],
        ["02", "Washi Sunlight Waltz", "午后教室", false],
        ["03", "Onagawa Harbor Sunset", "放学夕阳", false],
        ["04", "Nocturne Under Polaris", "星夜天文台", false],
        ["05", "Lo-Fi Campus Beats", "轻音部排练", false],
      ]
        .map(([num, title, sub, playing], i) => {
          const ry = 130 + i * 58;
          return `<g>
            <rect x="756" y="${ry}" width="614" height="48" fill="${playing ? P.blueTint : P.canvas}" stroke="${playing ? P.blue : P.greyLine}" stroke-width="${playing ? 1.8 : 1}" />
            <rect x="756" y="${ry}" width="44" height="48" fill="${playing ? P.blue : P.black}" />
            <text x="778" y="${ry + 29}" text-anchor="middle" fill="${P.white}" font-family="${MONO}" font-size="12" font-weight="700">${num}</text>
            <text x="816" y="${ry + 29}" fill="${P.black}" font-family="${FONT}" font-size="13.5" font-weight="700">${sub}</text>
            <text x="926" y="${ry + 29}" fill="${P.greyMid}" font-family="${FONT}" font-size="12">${title}</text>
            ${playing ? `<rect x="1322" y="${ry + 17}" width="4" height="14" fill="${P.blue}" /><rect x="1330" y="${ry + 12}" width="4" height="19" fill="${P.blue}" /><rect x="1338" y="${ry + 19}" width="4" height="12" fill="${P.blue}" />` : `<polygon points="1328,${ry + 17} 1328,${ry + 31} 1339,${ry + 24}" fill="${P.greyMid}" />`}
          </g>`;
        })
        .join("")}
    </g>

    <!-- Bottom Full-Width: Crisp Flat Piano Stage -->
    <g id="Piano_Stage">
      <rect x="48" y="462" width="1344" height="404" fill="${P.black}" stroke="#3A3A3A" stroke-width="1.5" />
      <line x1="48" y1="520" x2="1392" y2="520" stroke="#333333" stroke-width="1.5" />
      ${FLAT_ICONS.piano(72, 480, 22, P.white)}
      <text x="104" y="497" fill="${P.white}" font-family="${FONT}" font-size="15.5" font-weight="600">立式钢琴</text>

      <!-- Flat Volume Slider -->
      <text x="1008" y="496" fill="${P.yellow}" font-family="${MONO}" font-size="12" font-weight="700">72%</text>
      <rect x="1050" y="489" width="140" height="6" fill="#333333" />
      <rect x="1050" y="489" width="100" height="6" fill="${P.blue}" />
      <rect x="1144" y="483" width="12" height="18" fill="${P.white}" />

      ${flatBtn(1234, 476, 134, 32, "退出", "dark", { r: 0, fontSize: 12, textX: 1274 })}
      ${flatKey(1312, 482, 38, 20, "ESC", true)}

      <!-- Vermilion Red Felt Accent Line -->
      <rect x="82" y="544" width="1276" height="6" fill="${P.red}" />

      <!-- 15 Crisp Flat White Keys -->
      ${["C4/Z", "D4/X", "E4/C", "F4/V", "G4/B", "A4/N", "B4/M", "C5/Q", "D5/W", "E5/E", "F5/R", "G5/T", "A5/Y", "B5/U", "C6/I"]
        .map((lbl, idx) => {
          const [note, key] = lbl.split("/");
          const x = 84 + idx * 85;
          const pressed = idx === 4 || idx === 7;
          return `<g>
            <rect x="${x}" y="550" width="81" height="288" fill="${pressed ? P.blue : P.white}" stroke="${P.black}" stroke-width="1.5" />
            <text x="${x + 40.5}" y="776" text-anchor="middle" fill="${pressed ? P.yellow : P.greyMid}" font-family="${MONO}" font-size="11.5" font-weight="700">${note}</text>
            ${flatKey(x + 24, 792, 33, 24, key, pressed)}
          </g>`;
        })
        .join("")}

      <!-- 10 Sharp Flat Black Keys -->
      ${[0, 1, 3, 4, 5, 7, 8, 10, 11, 12]
        .map((afterWhiteIdx) => {
          const bx = 84 + afterWhiteIdx * 85 + 56;
          return `<rect x="${bx}" y="550" width="52" height="168" fill="${P.black}" stroke="#333333" stroke-width="1" />`;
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

    <!-- Top Flat Portal Navigation Bar with Authentic School Crest + Wordmark PNGs -->
    <g id="Portal_Navbar">
      <rect width="1440" height="66" fill="${P.white}" />
      <line x1="0" y1="66" x2="1440" y2="66" stroke="${P.black}" stroke-width="2" />

      <!-- Real Re-Exported 宝蓝校徽.png + 宝蓝校名.png (Matched to Royal Blue #1D4ED8) -->
      <image href="${schoolDataUri["school_crest_blue.png"] || ""}" x="24" y="13" width="40" height="40" preserveAspectRatio="xMidYMid meet" />
      <image href="${schoolDataUri["school_name_blue.png"] || ""}" x="74" y="19" width="182" height="28" preserveAspectRatio="xMidYMid meet" />

      ${[
        ["BBS", true],
        ["个人档案", false],
        ["通讯录", false],
        ["VR资源", false],
        ["控制台", false],
      ]
        .map(([lbl, active], i) => {
          const x = 290 + i * 102;
          return `<g>
            <rect x="${x}" y="0" width="92" height="64" fill="${active ? P.blueTint : "transparent"}" />
            ${active ? `<rect x="${x}" y="60" width="92" height="6" fill="${P.blue}" />` : ""}
            <text x="${x + 46}" y="38" text-anchor="middle" fill="${active ? P.blue : P.black}" font-family="${FONT}" font-size="13.5" font-weight="${active ? 700 : 500}">${lbl}</text>
          </g>`;
        })
        .join("")}

      <text x="1238" y="38" text-anchor="end" fill="${P.greyDark}" font-family="${FONT}" font-size="13" font-weight="600">管理员</text>
      ${flatBtn(1258, 18, 36, 30, "◐", "grey", { r: 0, fontSize: 13 })}
      ${flatBtn(1304, 18, 86, 30, "退出", "black", { r: 0, fontSize: 12 })}
    </g>

    <!-- Left Half: Pure Flat Campus BBS -->
    <g id="Portal_BBS">
      <rect x="36" y="92" width="764" height="774" fill="${P.white}" stroke="${P.black}" stroke-width="1.6" />
      <rect x="36" y="92" width="764" height="56" fill="${P.canvas}" />
      <line x1="36" y1="148" x2="800" y2="148" stroke="${P.greyLine}" stroke-width="1.2" />

      ${["全部", "日常", "相册", "公告", "精选"]
        .map((t, i) =>
          flatBtn(54 + i * 86, 105, 76, 30, t, i === 0 ? "blue" : "white", {
            r: 0,
            fontSize: 12,
            textX: i === 4 ? 54 + i * 86 + 46 : undefined,
            iconSvg: i === 4 ? FLAT_ICONS.star(54 + i * 86 + 12, 115, P.yellow) : "",
          }),
        )
        .join("")}
      ${flatBtn(694, 105, 86, 30, "+ 发帖", "red", { r: 0, fontSize: 12.5 })}

      ${[
        ["置顶", "red", "欢迎来到「千岁樱学园」校内 BBS", "管理员 · 12/21", "14", true],
        ["相册", "yellow", "天文台 4F 穹顶观星夜景实拍", "匿名同学 · 23:20", "8", false],
        ["日常", "blue", "第一体育馆新建玻璃连廊打卡", "好友A · 22:45", "6", false],
        ["日常", "blue", "轻音部新摆了钢琴与架子鼓", "好友B · 21:10", "11", false],
        ["相册", "yellow", "中庭花坛长椅合影留念", "管理员 · 19:30", "5", false],
        ["日常", "blue", "天文社周末观星记录整理", "好友C · 18:05", "9", false],
        ["公告", "black", "二楼图书馆自习室开放时段更新", "管理员 · 12/20", "4", false],
      ]
        .map(([tag, variant, title, meta, rep, pinned], idx) => {
          const y = 164 + idx * 78;
          return `<g>
            <rect x="54" y="${y}" width="728" height="66" fill="${pinned ? P.redTint : P.white}" stroke="${pinned ? P.red : P.greyLine}" stroke-width="${pinned ? 1.5 : 1}" />
            ${flatBtn(70, y + 21, 48, 24, tag, variant, { r: 0, fontSize: 10.5 })}
            <text x="132" y="${y + 30}" fill="${P.black}" font-family="${FONT}" font-size="14" font-weight="600">${title}</text>
            <text x="132" y="${y + 50}" fill="${P.greyMid}" font-family="${FONT}" font-size="11.5">${meta}</text>
            ${FLAT_ICONS.reply(720, y + 26)}
            <text x="742" y="${y + 37}" fill="${P.black}" font-family="${MONO}" font-size="12" font-weight="700">${rep}</text>
          </g>`;
        })
        .join("")}

      ${flatBtn(338, 816, 34, 28, "‹", "grey", { r: 0, fontSize: 14 })}
      <text x="418" y="834" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="12" font-weight="700">1 / 3</text>
      ${flatBtn(464, 816, 34, 28, "›", "grey", { r: 0, fontSize: 14 })}
    </g>

    <!-- Right Half: Contacts & Real-Time DM -->
    <g id="Portal_Contacts">
      <rect x="824" y="92" width="580" height="774" fill="${P.white}" stroke="${P.black}" stroke-width="1.6" />
      <rect x="824" y="92" width="214" height="774" fill="${P.canvas}" />
      <line x1="1038" y1="92" x2="1038" y2="866" stroke="${P.black}" stroke-width="1.5" />

      <text x="844" y="128" fill="${P.black}" font-family="${FONT}" font-size="14.5" font-weight="700">通讯录</text>
      <rect x="976" y="114" width="46" height="20" fill="${P.yellow}" />
      <text x="999" y="128" text-anchor="middle" fill="${P.black}" font-family="${MONO}" font-size="10.5" font-weight="700">2 在线</text>

      ${[
        ["好友A", "上条 依瀬", true, true],
        ["好友B", "樱羽 星希", true, false],
        ["好友C", "神谷 缘津", false, false],
      ]
        .map(([nick, ch, on, sel], idx) => {
          const y = 148 + idx * 68;
          return `<g>
            <rect x="838" y="${y}" width="186" height="58" fill="${sel ? P.white : P.canvas}" stroke="${sel ? P.blue : P.greyLine}" stroke-width="${sel ? 1.8 : 1}" />
            ${sel ? `<rect x="838" y="${y}" width="4" height="58" fill="${P.blue}" />` : ""}
            <rect x="852" y="${y + 15}" width="28" height="28" fill="${sel ? P.blue : P.black}" />
            <text x="866" y="${y + 33}" text-anchor="middle" fill="${P.white}" font-family="${FONT}" font-size="11.5" font-weight="700">${nick.slice(-1)}</text>
            <rect x="875" y="${y + 38}" width="7" height="7" fill="${on ? P.yellow : P.greyMid}" stroke="${P.black}" stroke-width="0.8" />
            <text x="892" y="${y + 26}" fill="${P.black}" font-family="${FONT}" font-size="13" font-weight="700">${nick}</text>
            <text x="892" y="${y + 44}" fill="${P.greyMid}" font-family="${FONT}" font-size="11">${ch}</text>
          </g>`;
        })
        .join("")}

      <!-- DM Thread -->
      <text x="1060" y="128" fill="${P.black}" font-family="${FONT}" font-size="15.5" font-weight="700">好友A</text>
      <text x="1110" y="128" fill="${P.greyMid}" font-family="${FONT}" font-size="12.5">上条 依瀬</text>
      ${flatBtn(1312, 108, 74, 28, "档案", "grey", { r: 0, fontSize: 11.5 })}
      <line x1="1038" y1="148" x2="1404" y2="148" stroke="${P.greyLine}" stroke-width="1.2" />

      <text x="1221" y="176" text-anchor="middle" fill="${P.greyMid}" font-family="${MONO}" font-size="10.5">23:46</text>
      <rect x="1058" y="192" width="234" height="44" fill="${P.canvas}" stroke="${P.greyLine}" />
      <text x="1074" y="219" fill="${P.black}" font-family="${FONT}" font-size="12.5">来天文台顶楼看星星吗？</text>

      <rect x="1144" y="252" width="242" height="44" fill="${P.blue}" />
      <text x="1162" y="279" fill="${P.white}" font-family="${FONT}" font-size="12.5">马上到，刚从体育馆连廊出来</text>

      <rect x="1058" y="312" width="214" height="44" fill="${P.canvas}" stroke="${P.greyLine}" />
      <text x="1074" y="339" fill="${P.black}" font-family="${FONT}" font-size="12.5">带件外套，楼顶风有点大</text>

      <rect x="1250" y="372" width="136" height="44" fill="${P.blue}" />
      <text x="1268" y="399" fill="${P.white}" font-family="${FONT}" font-size="12.5">好，五分钟后见</text>

      ${flatInput(1056, 804, 260, 42, "输入消息...", { muted: true, r: 0, fontSize: 12.5 })}
      ${flatBtn(1324, 804, 64, 42, "发送", "blue", { r: 0, fontSize: 12.5 })}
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

    <!-- Left: Flat Student Dossier -->
    <g id="Portal_Profile">
      <rect x="48" y="62" width="842" height="796" fill="${P.white}" stroke="${P.black}" stroke-width="1.8" />
      <rect x="48" y="62" width="842" height="6" fill="${P.red}" />

      <!-- Authentic Re-Exported Square School Crest (朱红校徽.png, 834x834) -->
      <image href="${schoolDataUri["school_crest_vermilion.png"] || ""}" x="82" y="94" width="52" height="52" preserveAspectRatio="xMidYMid meet" />
      <text x="150" y="122" fill="${P.black}" font-family="${FONT}" font-size="26" font-weight="700">小林 美园</text>
      <text x="150" y="146" fill="${P.greyDark}" font-family="${MONO}" font-size="12">ID 10001  ·  管理员</text>

      <rect x="782" y="102" width="74" height="28" fill="${P.yellow}" />
      <text x="819" y="120.5" text-anchor="middle" fill="${P.black}" font-family="${FONT}" font-size="12" font-weight="700">在线</text>

      <!-- Portrait Frame -->
      <rect x="630" y="176" width="226" height="328" fill="${P.canvas}" stroke="${P.black}" stroke-width="1.5" />
      <circle cx="743" cy="276" r="34" fill="#C4C4C4" />
      <path d="M680 434 C682 356 710 326 743 326 C776 326 804 356 806 434 Z" fill="#8C8C8C" />
      <text x="743" y="476" text-anchor="middle" fill="${P.greyDark}" font-family="${FONT}" font-size="12" font-weight="600">角色立绘</text>

      <!-- Crisp Flat Table -->
      <rect x="82" y="176" width="524" height="224" fill="${P.white}" stroke="${P.black}" stroke-width="1.4" />
      ${[
        ["姓名", "小林 美园", "别称", "爱洛伊丝"],
        ["班级", "一年A班", "社团", "天文社 / 轻音部"],
        ["身高", "172 cm", "生日", "04月12日"],
        ["发瞳", "深栗 / 琥珀", "表情", "平静"],
      ]
        .map(([k1, v1, k2, v2], i) => {
          const y = 176 + i * 56;
          return `${i < 3 ? `<line x1="82" y1="${y + 56}" x2="606" y2="${y + 56}" stroke="${P.greyLine}" />` : ""}
            <text x="102" y="${y + 33}" fill="${P.greyMid}" font-family="${FONT}" font-size="12" font-weight="600">${k1}</text>
            <text x="166" y="${y + 33}" fill="${P.black}" font-family="${FONT}" font-size="13.5" font-weight="600">${v1}</text>
            <text x="352" y="${y + 33}" fill="${P.greyMid}" font-family="${FONT}" font-size="12" font-weight="600">${k2}</text>
            <text x="416" y="${y + 33}" fill="${P.black}" font-family="${FONT}" font-size="13.5" font-weight="600">${v2}</text>`;
        })
        .join("")}

      <text x="82" y="436" fill="${P.greyDark}" font-family="${FONT}" font-size="12" font-weight="700">简介</text>
      <rect x="82" y="448" width="524" height="96" fill="${P.canvas}" stroke="${P.greyLine}" />
      <text x="102" y="482" fill="${P.black}" font-family="${FONT}" font-size="13.5">一年A班成员，常在放学后前往天文台记录星空。</text>

      <!-- Three Flat Primary-Color Accent Metric Tiles -->
      <text x="82" y="584" fill="${P.greyDark}" font-family="${FONT}" font-size="12" font-weight="700">校园记录</text>
      ${[
        ["在籍天数", "128", P.blue],
        ["相册照片", "24", P.yellow],
        ["论坛发帖", "16", P.red],
      ]
        .map(([lbl, num, barCol], i) => {
          const mx = 82 + i * 264;
          return `<g>
            <rect x="${mx}" y="598" width="246" height="102" fill="${P.canvas}" stroke="${P.greyLine}" />
            <rect x="${mx}" y="598" width="8" height="102" fill="${barCol}" />
            <text x="${mx + 28}" y="636" fill="${P.greyDark}" font-family="${FONT}" font-size="12" font-weight="600">${lbl}</text>
            <text x="${mx + 28}" y="676" fill="${P.black}" font-family="${MONO}" font-size="28" font-weight="700">${num}</text>
          </g>`;
        })
        .join("")}

      ${flatBtn(82, 774, 146, 40, "修改密码", "black", { r: 0, fontSize: 13 })}
    </g>

    <!-- Right: Flat Client Download Cards -->
    <g id="Portal_Resources">
      <rect x="916" y="62" width="476" height="796" fill="${P.white}" stroke="${P.black}" stroke-width="1.8" />
      <rect x="916" y="62" width="476" height="6" fill="${P.blue}" />
      <text x="950" y="120" fill="${P.black}" font-family="${FONT}" font-size="20" font-weight="700">客户端下载</text>
      <rect x="1302" y="100" width="56" height="24" fill="${P.black}" />
      <text x="1330" y="116" text-anchor="middle" fill="${P.yellow}" font-family="${MONO}" font-size="11" font-weight="700">v0.5.0</text>

      <!-- Windows Card -->
      <rect x="950" y="166" width="408" height="204" fill="${P.canvas}" stroke="${P.greyLine}" />
      ${FLAT_ICONS.win8(976, 192, 44)}
      <text x="1036" y="212" fill="${P.black}" font-family="${FONT}" font-size="16" font-weight="700">Windows 桌面端</text>
      <text x="1036" y="234" fill="${P.blue}" font-family="${MONO}" font-size="11.5" font-weight="700">x86_64  ·  36 MB</text>
      ${flatInput(976, 258, 356, 36, "chitosei-campus.exe", { mono: true, muted: true, r: 0, fontSize: 12 })}
      ${flatBtn(976, 310, 148, 38, "下载客户端", "blue", { r: 0, fontSize: 13 })}

      <!-- Android Card -->
      <rect x="950" y="396" width="408" height="204" fill="${P.canvas}" stroke="${P.greyLine}" />
      ${FLAT_ICONS.androidFlat(976, 422, 44)}
      <text x="1036" y="442" fill="${P.black}" font-family="${FONT}" font-size="16" font-weight="700">Android 移动端</text>
      <text x="1036" y="464" fill="${P.greyDark}" font-family="${MONO}" font-size="11.5" font-weight="700">ARM64  ·  APK</text>
      ${flatInput(976, 488, 356, 36, "chitosei-campus.apk", { mono: true, muted: true, r: 0, fontSize: 12 })}
      ${flatBtn(976, 540, 148, 38, "暂未开放", "white", { r: 0, fontSize: 13, textColor: P.greyMid })}

      <!-- Release Metadata -->
      <rect x="950" y="626" width="408" height="82" fill="${P.white}" stroke="${P.black}" stroke-width="1.2" />
      <text x="972" y="654" fill="${P.greyMid}" font-family="${FONT}" font-size="11.5" font-weight="600">最近更新</text>
      <text x="1336" y="654" text-anchor="end" fill="${P.black}" font-family="${MONO}" font-size="11.5" font-weight="700">2026-12-21</text>
      <line x1="972" y1="668" x2="1336" y2="668" stroke="${P.greyLine}" />
      <text x="972" y="690" fill="${P.greyMid}" font-family="${FONT}" font-size="11.5" font-weight="600">校验</text>
      <text x="1336" y="690" text-anchor="end" fill="${P.greyDark}" font-family="${MONO}" font-size="11">SHA256 · 8F3A…9C1E</text>
    </g>
`,
);

const svgFiles = [
  ["01_login_screen.svg", "01 · 蒙德里安登录页", svg01Login],
  ["02_campus_hud_and_map.svg", "02 · 游戏 HUD 与地图", svg02HudMap],
  ["03_phone_and_camera.svg", "03 · 蒙德里安手机与相机", svg03PhoneCamera],
  ["04_room_decor_editor.svg", "04 · 室内装修编辑器", svg04DecorEditor],
  ["05_interactive_modals.svg", "05 · 留言本 / 五子棋 / 观测终端", svg05InteractiveModals],
  ["06_instruments_and_blackboard.svg", "06 · 黑板 / 放送室 / 立式钢琴", svg06InstrumentsBlackboard],
  ["07_portal_bbs_and_contacts.svg", "07 · 网页门户 BBS 与私聊", svg07PortalBbsContacts],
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

const readme = `# 「千岁樱学园」UI — 蒙德里安 × 极简扁平版（按 ui改进意见.md 定制）

本目录依据 \`细调修改/ui改进意见.md\` 与最新反馈重绘（未覆盖此前任意版本），由 \`node app/tools/export_figma_ui_mondrian_flat.mjs\` 生成。

## 逐条落实说明
1. **黑白灰主色 + 宝蓝/明黄/朱红重点强调**：主体严格采用纯白 \`#FFFFFF\`、浅灰 \`#F4F4F4\`、纯黑 \`#111111\`，重点状态与交互采用宝蓝 \`#1D4ED8\`、明黄 \`#FACC15\`、朱红 \`#D93829\`。
2. **方正俊黑 + 手写体 FZFengYKSJ**：常规界面引入 \`方正俊黑简体\` 4 个字重，教室黑板与留言本手写区域引入 \`素材/字体/FZFengYKSJ.TTF\`（均已复制至 \`assets/fonts/\`）。
3. **零 Emoji · iOS 7 & Windows 8 Metro 扁平图标**：所有图标均以纯几何单色磁贴（Metro）与等粗极简线条（iOS 7）重绘。
4. **精简信息**：去除冗余说明与教学文字。
5. **纯扁平无装饰风格**：取消所有投影、毛玻璃、渐变与立体高光，改以清晰网格、纯色色块与锐利边线构建层级。
6. **使用最新调色校徽/校名素材**：已同步使用重新导出的 \`学校校名_朱红色.png\`、\`宝蓝校徽.png\`、\`宝蓝校名.png\`、\`朱红校徽.png\`。
7. **激进不规则蒙德里安构图**：\`01_login_screen.svg\` 登录页与 \`03_phone_and_camera.svg\` 虚拟手机背景采用非对称偏心主格、错位 T 字交汇与宽窄强烈对比色块划分。
`;

fs.writeFileSync(path.join(OUT_DIR, "README_FIGMA.md"), readme, "utf-8");

console.log(`[Mondrian Flat Export] Generated ${svgFiles.length} SVGs + tokens + ui-artboards.html + copied fonts & school assets in:`, OUT_DIR);
