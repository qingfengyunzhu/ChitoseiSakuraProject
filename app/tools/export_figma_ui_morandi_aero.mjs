/**
 * Generates Morandi × Frutiger Aero redesigned Figma-editable UI assets for 千岁樱学园:
 * - Output directory: app/figma-export-morandi-aero/ (does NOT overwrite app/figma-export/)
 * - Design language: Morandi low-saturation palette + frosted glass (Aero Glass) +
 *   multi-layered tactile shadows + bespoke skeuomorphic vector icons.
 * - Zero system emojis; drastically trimmed explanatory text.
 *
 * Outputs:
 * 1. morandi-aero-figma-tokens.json
 * 2. 01_login_screen.svg .. 08_portal_profile_and_resources.svg (8 Layered 1440x900 SVGs)
 * 3. ui-artboards.html (Interactive self-contained showcase + real CSS frosted glass components)
 * 4. README_FIGMA.md
 *
 * Run:
 *   node app/tools/export_figma_ui_morandi_aero.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.resolve(__dirname, "..", "..");
const OUT_DIR = path.join(WORKSPACE, "app", "figma-export-morandi-aero");

fs.mkdirSync(OUT_DIR, { recursive: true });

for (const f of fs.readdirSync(OUT_DIR)) {
  if (/^\d{2}_.*\.svg$/i.test(f)) {
    fs.unlinkSync(path.join(OUT_DIR, f));
  }
}

// ============================================================================
// 1. Morandi Aero Design Tokens JSON
// ============================================================================
const tokens = {
  $metadata: {
    tokenSetOrder: ["morandiLight", "morandiSmoked", "global"],
    designLanguage: "Morandi Frutiger Aero (Frosted Glass + Multi-Layer Shadow + Skeuomorphic Icons)",
    updatedAt: "2026-12-22",
  },
  global: {
    radius: {
      xs: { value: "6px", type: "borderRadius" },
      sm: { value: "10px", type: "borderRadius" },
      md: { value: "14px", type: "borderRadius" },
      lg: { value: "20px", type: "borderRadius" },
      xl: { value: "28px", type: "borderRadius" },
      pill: { value: "999px", type: "borderRadius" },
    },
    blur: {
      glass: { value: "18px", type: "other" },
      glassStrong: { value: "26px", type: "other" },
      backdropOrb: { value: "72px", type: "other" },
    },
    fontFamilies: {
      sans: { value: "Segoe UI, PingFang SC, Microsoft YaHei, sans-serif", type: "fontFamilies" },
      serif: { value: "Georgia, Songti SC, serif", type: "fontFamilies" },
      mono: { value: "Consolas, ui-monospace, monospace", type: "fontFamilies" },
    },
    semantic: {
      fogBlue: { value: "#6E8090", type: "color" },
      fogBlueHighlight: { value: "#8FA3B3", type: "color" },
      fogBlueDeep: { value: "#526373", type: "color" },
      sageMist: { value: "#7C8F83", type: "color" },
      ashRose: { value: "#A48689", type: "color" },
      mutedTerracotta: { value: "#A66A66", type: "color" },
      warmTaupe: { value: "#9E8F7E", type: "color" },
      clayGold: { value: "#B89E7A", type: "color" },
      chalkboardSlate: { value: "#2E443B", type: "color" },
      gomokuWalnut: { value: "#C8B394", type: "color" },
    },
  },
  morandiLight: {
    canvas: { value: "#E2DDD6", type: "color" },
    canvasFogA: { value: "#CBD3DA", type: "color" },
    canvasFogB: { value: "#D8CDCA", type: "color" },
    canvasFogC: { value: "#CBD3CD", type: "color" },
    glassSurface: { value: "rgba(246, 243, 238, 0.72)", type: "color" },
    glassElevated: { value: "rgba(252, 250, 247, 0.84)", type: "color" },
    glassInnerRim: { value: "rgba(255, 255, 255, 0.78)", type: "color" },
    glassBorder: { value: "rgba(116, 124, 134, 0.34)", type: "color" },
    recessedBg: { value: "#E9E5DE", type: "color" },
    inkPrimary: { value: "#2C3138", type: "color" },
    inkSecondary: { value: "#5C636B", type: "color" },
    inkMuted: { value: "#848A92", type: "color" },
  },
  morandiSmoked: {
    glassSurface: { value: "rgba(48, 54, 62, 0.72)", type: "color" },
    glassElevated: { value: "rgba(62, 70, 80, 0.80)", type: "color" },
    glassInnerRim: { value: "rgba(236, 241, 245, 0.24)", type: "color" },
    glassBorder: { value: "rgba(25, 29, 34, 0.56)", type: "color" },
    inkPrimary: { value: "#F1EFEA", type: "color" },
    inkSecondary: { value: "#C4C9CE", type: "color" },
    inkMuted: { value: "#949BA3", type: "color" },
  },
};

fs.writeFileSync(
  path.join(OUT_DIR, "morandi-aero-figma-tokens.json"),
  JSON.stringify(tokens, null, 2),
  "utf-8",
);

// ============================================================================
// Shared Palette & SVG Defs (Morandi Aero Glass, Bevels, Multi-Layer Shadows)
// ============================================================================
const FONT = "Segoe UI, PingFang SC, Microsoft YaHei, sans-serif";
const SERIF = "Georgia, Songti SC, serif";
const MONO = "Consolas, ui-monospace, monospace";

const M = {
  canvas: "#E1DCD5",
  fogBlue: "#6E8090",
  fogBlueHi: "#92A5B5",
  fogBlueLo: "#506170",
  sage: "#7B8E82",
  sageHi: "#99ACA0",
  sageLo: "#5E7065",
  rose: "#A38588",
  roseHi: "#BEA2A5",
  roseLo: "#826669",
  terra: "#A66A66",
  terraHi: "#BF8480",
  terraLo: "#834F4C",
  taupe: "#9A8C7C",
  taupeHi: "#B5A797",
  taupeLo: "#796C5E",
  clay: "#BAA07C",
  ink: "#2C3138",
  inkSub: "#5A616A",
  inkMute: "#828890",
  inkLight: "#F2F0EC",
  inkLightSub: "#C6CBD0",
  borderGlass: "#89919A",
  borderDark: "#242A32",
  walnut: "#C7B293",
  chalkboard: "#2E433B",
};

const SHARED_DEFS = `
    <!-- Multi-layer ambient + contact glass shadow -->
    <filter id="glassShadow" x="-14%" y="-14%" width="128%" height="136%">
      <feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#1E242C" flood-opacity="0.16" />
      <feDropShadow dx="0" dy="3" stdDeviation="3.5" flood-color="#1A2028" flood-opacity="0.13" />
    </filter>
    <filter id="softShadow" x="-14%" y="-14%" width="128%" height="134%">
      <feDropShadow dx="0" dy="6" stdDeviation="7" flood-color="#1E242C" flood-opacity="0.14" />
      <feDropShadow dx="0" dy="1.5" stdDeviation="1.5" flood-color="#1A2028" flood-opacity="0.12" />
    </filter>
    <filter id="iconShadow" x="-20%" y="-20%" width="140%" height="148%">
      <feDropShadow dx="0" dy="4" stdDeviation="3.5" flood-color="#1A2028" flood-opacity="0.24" />
    </filter>
    <filter id="btnShadow" x="-12%" y="-18%" width="124%" height="148%">
      <feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#1E242C" flood-opacity="0.18" />
    </filter>
    <filter id="heavyBlur" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="52" />
    </filter>
    <filter id="medBlur" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="20" />
    </filter>

    <!-- Morandi Studio Backdrop Gradients -->
    <linearGradient id="studioBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#D9DFE4" />
      <stop offset="48%" stop-color="#E4DFD8" />
      <stop offset="100%" stop-color="#D6CFCB" />
    </linearGradient>
    <linearGradient id="studioDarkBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#2D353E" />
      <stop offset="52%" stop-color="#3A424B" />
      <stop offset="100%" stop-color="#32373C" />
    </linearGradient>

    <!-- Frosted Glass Pane Fills -->
    <linearGradient id="glassLightFill" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FAF8F5" stop-opacity="0.86" />
      <stop offset="45%" stop-color="#EFECE7" stop-opacity="0.72" />
      <stop offset="100%" stop-color="#E2DDD6" stop-opacity="0.78" />
    </linearGradient>
    <linearGradient id="glassHeaderFill" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.82" />
      <stop offset="48%" stop-color="#ECE9E3" stop-opacity="0.74" />
      <stop offset="52%" stop-color="#E2DED7" stop-opacity="0.76" />
      <stop offset="100%" stop-color="#DAD5CD" stop-opacity="0.80" />
    </linearGradient>
    <linearGradient id="glassCardFill" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FCFAF7" stop-opacity="0.88" />
      <stop offset="100%" stop-color="#EAE5DE" stop-opacity="0.76" />
    </linearGradient>
    <linearGradient id="glassDarkFill" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#4A535E" stop-opacity="0.78" />
      <stop offset="50%" stop-color="#363E47" stop-opacity="0.74" />
      <stop offset="100%" stop-color="#2A3038" stop-opacity="0.84" />
    </linearGradient>

    <!-- Classic Vista Aero Diagonal Glass Sheen (Toned down for Morandi elegance) -->
    <linearGradient id="aeroSheenLight" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.44" />
      <stop offset="32%" stop-color="#FFFFFF" stop-opacity="0.10" />
      <stop offset="50%" stop-color="#FFFFFF" stop-opacity="0.0" />
      <stop offset="68%" stop-color="#FFFFFF" stop-opacity="0.14" />
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.02" />
    </linearGradient>
    <linearGradient id="aeroSheenDark" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.18" />
      <stop offset="38%" stop-color="#FFFFFF" stop-opacity="0.03" />
      <stop offset="65%" stop-color="#FFFFFF" stop-opacity="0.08" />
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.0" />
    </linearGradient>

    <!-- Glossy Tactile Button Gradients (Morandi Ceramic/Glass) -->
    <linearGradient id="btnFogBlue" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#8FA2B2" />
      <stop offset="48%" stop-color="#708292" />
      <stop offset="52%" stop-color="#647686" />
      <stop offset="100%" stop-color="#536474" />
    </linearGradient>
    <linearGradient id="btnSage" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#98ABA0" />
      <stop offset="48%" stop-color="#7C8F83" />
      <stop offset="52%" stop-color="#6F8276" />
      <stop offset="100%" stop-color="#5E7065" />
    </linearGradient>
    <linearGradient id="btnRose" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#BDA0A3" />
      <stop offset="48%" stop-color="#A38588" />
      <stop offset="52%" stop-color="#96777A" />
      <stop offset="100%" stop-color="#806366" />
    </linearGradient>
    <linearGradient id="btnTerra" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#BE837F" />
      <stop offset="48%" stop-color="#A66A66" />
      <stop offset="52%" stop-color="#995E5A" />
      <stop offset="100%" stop-color="#824E4B" />
    </linearGradient>
    <linearGradient id="btnPorcelain" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FDFCFA" />
      <stop offset="48%" stop-color="#F0ECE6" />
      <stop offset="52%" stop-color="#E7E2DA" />
      <stop offset="100%" stop-color="#DDD7CE" />
    </linearGradient>
    <linearGradient id="btnDarkGlass" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#5A636E" />
      <stop offset="48%" stop-color="#444C56" />
      <stop offset="52%" stop-color="#3B424B" />
      <stop offset="100%" stop-color="#30363E" />
    </linearGradient>
    <linearGradient id="glossCap" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.46" />
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.04" />
    </linearGradient>

    <!-- Recessed Input Fill -->
    <linearGradient id="recessedFill" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#D8D3CB" />
      <stop offset="18%" stop-color="#EBE7E0" />
      <stop offset="100%" stop-color="#F6F3EE" />
    </linearGradient>
    <linearGradient id="recessedDarkFill" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#20252C" />
      <stop offset="24%" stop-color="#2B3139" />
      <stop offset="100%" stop-color="#343B44" />
    </linearGradient>

    <!-- Metallic & Material Gradients for Skeuomorphic Icons -->
    <linearGradient id="metalPewter" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#D4D8DC" />
      <stop offset="45%" stop-color="#A8B0B8" />
      <stop offset="100%" stop-color="#7A838C" />
    </linearGradient>
    <linearGradient id="metalDark" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#606973" />
      <stop offset="50%" stop-color="#3E464F" />
      <stop offset="100%" stop-color="#272C33" />
    </linearGradient>
    <linearGradient id="woodWalnut" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#D3C0A4" />
      <stop offset="50%" stop-color="#C1AA8A" />
      <stop offset="100%" stop-color="#A78E6E" />
    </linearGradient>
    <linearGradient id="ivoryKey" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FAF8F4" />
      <stop offset="86%" stop-color="#ECE8E0" />
      <stop offset="100%" stop-color="#D4CEC4" />
    </linearGradient>
    <linearGradient id="ivoryKeyPressed" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#D6DFE6" />
      <stop offset="82%" stop-color="#C2CFD9" />
      <stop offset="100%" stop-color="#A6B7C5" />
    </linearGradient>
    <linearGradient id="ebonyKey" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#4A515A" />
      <stop offset="14%" stop-color="#2E343B" />
      <stop offset="88%" stop-color="#23282E" />
      <stop offset="100%" stop-color="#3E454E" />
    </linearGradient>
    <radialGradient id="stoneBlack" cx="34%" cy="30%" r="68%">
      <stop offset="0%" stop-color="#6D747D" />
      <stop offset="32%" stop-color="#32373E" />
      <stop offset="100%" stop-color="#181B20" />
    </radialGradient>
    <radialGradient id="stoneWhite" cx="34%" cy="28%" r="70%">
      <stop offset="0%" stop-color="#FFFFFF" />
      <stop offset="65%" stop-color="#E7E3DC" />
      <stop offset="100%" stop-color="#C3BDB4" />
    </radialGradient>
    <radialGradient id="sunClay" cx="35%" cy="32%" r="68%">
      <stop offset="0%" stop-color="#E8D3B0" />
      <stop offset="55%" stop-color="#C7A981" />
      <stop offset="100%" stop-color="#9E825E" />
    </radialGradient>
    <linearGradient id="cloudFrost" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.95" />
      <stop offset="55%" stop-color="#E3E6EA" stop-opacity="0.90" />
      <stop offset="100%" stop-color="#C2C8CE" stop-opacity="0.92" />
    </linearGradient>
`;

function wrapSvg(id, body, w = 1440, h = 900) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">
  <defs>
${SHARED_DEFS}
  </defs>
  <g id="${id}">
${body}
  </g>
</svg>
`;
}

// ============================================================================
// Reusable Frosted Glass & Tactile UI Primitive Builders
// ============================================================================
function morandiBackdrop(variant = "light") {
  if (variant === "dark") {
    return `
    <rect width="1440" height="900" fill="url(#studioDarkBg)" />
    <g opacity="0.55" filter="url(#heavyBlur)">
      <ellipse cx="260" cy="180" rx="340" ry="240" fill="#5A6B7A" />
      <ellipse cx="1180" cy="740" rx="380" ry="260" fill="#635B5D" />
      <ellipse cx="760" cy="420" rx="300" ry="220" fill="#4D5C55" />
    </g>
    <!-- Architectural refractive glass rib accents (subtle, non-nature) -->
    <polygon points="0,0 440,0 260,900 0,900" fill="#FFFFFF" fill-opacity="0.025" />
    <polygon points="1080,0 1440,0 1440,900 920,900" fill="#FFFFFF" fill-opacity="0.02" />`;
  }
  return `
    <rect width="1440" height="900" fill="url(#studioBg)" />
    <g opacity="0.62" filter="url(#heavyBlur)">
      <ellipse cx="210" cy="170" rx="340" ry="250" fill="#B9C5CF" />
      <ellipse cx="1220" cy="730" rx="360" ry="260" fill="#C9B7B5" />
      <ellipse cx="1120" cy="160" rx="280" ry="200" fill="#BCC6BE" />
      <ellipse cx="320" cy="780" rx="300" ry="210" fill="#CCC2B5" />
    </g>
    <!-- Subtle architectural glass refraction planes -->
    <polygon points="0,0 480,0 260,900 0,900" fill="#FFFFFF" fill-opacity="0.16" />
    <polygon points="1160,0 1440,0 1440,900 980,900" fill="#FFFFFF" fill-opacity="0.10" />`;
}

function glassPanel(x, y, w, h, r = 16, opts = {}) {
  const dark = Boolean(opts.dark);
  const shadow = opts.shadow === false ? "" : `filter="url(#${opts.soft ? "softShadow" : "glassShadow"})"`;
  const fill = dark ? "url(#glassDarkFill)" : opts.elevated ? "url(#glassCardFill)" : "url(#glassLightFill)";
  const sheen = dark ? "url(#aeroSheenDark)" : "url(#aeroSheenLight)";
  const outerStroke = dark ? "rgba(22,26,32,0.65)" : "rgba(116,124,134,0.34)";
  const innerStroke = dark ? "rgba(235,240,245,0.22)" : "rgba(255,255,255,0.78)";
  return `
    <g ${shadow}>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${outerStroke}" stroke-width="1" />
      <rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="${Math.max(r - 1, 2)}" fill="${sheen}" stroke="${innerStroke}" stroke-width="1" />
    </g>`;
}

function glossyButton(x, y, w, h, label, variant = "porcelain", opts = {}) {
  const r = opts.r ?? 10;
  const gradMap = {
    primary: "url(#btnFogBlue)",
    sage: "url(#btnSage)",
    rose: "url(#btnRose)",
    danger: "url(#btnTerra)",
    porcelain: "url(#btnPorcelain)",
    dark: "url(#btnDarkGlass)",
  };
  const strokeMap = {
    primary: "#4C5D6C",
    sage: "#56685D",
    rose: "#7A5E61",
    danger: "#7B4A47",
    porcelain: "#B8B2A9",
    dark: "#252B32",
  };
  const textMap = {
    primary: "#FAF9F6",
    sage: "#FAF9F6",
    rose: "#FAF9F6",
    danger: "#FAF9F6",
    porcelain: M.ink,
    dark: "#ECEAE5",
  };
  const fontSize = opts.fontSize ?? 13;
  const weight = opts.weight ?? 600;
  const textX = opts.textX ?? x + w / 2;
  const anchor = opts.anchor ?? "middle";
  const textY = y + h / 2 + fontSize * 0.36;
  const capH = Math.max(Math.round(h * 0.46), 8);
  const innerStroke = variant === "porcelain" ? "rgba(255,255,255,0.88)" : "rgba(255,255,255,0.34)";

  return `
    <g filter="url(#btnShadow)">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${gradMap[variant]}" stroke="${strokeMap[variant]}" stroke-width="1" />
      <rect x="${x + 1.5}" y="${y + 1.5}" width="${w - 3}" height="${capH}" rx="${Math.max(r - 2, 3)}" fill="url(#glossCap)" />
      <rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="${Math.max(r - 1, 2)}" stroke="${innerStroke}" stroke-width="1" />
      ${opts.iconSvg ? opts.iconSvg : ""}
      ${label ? `<text x="${textX}" y="${textY}" text-anchor="${anchor}" fill="${opts.textColor || textMap[variant]}" font-family="${FONT}" font-size="${fontSize}" font-weight="${weight}">${label}</text>` : ""}
    </g>`;
}

function recessedInput(x, y, w, h, text, opts = {}) {
  const r = opts.r ?? 9;
  const dark = Boolean(opts.dark);
  const fill = dark ? "url(#recessedDarkFill)" : "url(#recessedFill)";
  const stroke = dark ? "#1C2128" : "#B9B3AA";
  const lip = dark ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.86)";
  const txtCol = opts.muted ? (dark ? "#8E96A0" : M.inkMute) : dark ? "#EEECE8" : M.ink;
  const font = opts.mono ? MONO : FONT;
  const fs = opts.fontSize ?? 13.5;
  return `
    <g>
      <rect x="${x}" y="${y + 1}" width="${w}" height="${h}" rx="${r}" stroke="${lip}" stroke-width="1" />
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1" />
      <text x="${x + 14}" y="${y + h / 2 + fs * 0.36}" fill="${txtCol}" font-family="${font}" font-size="${fs}">${text}</text>
    </g>`;
}

function tactileKeycap(x, y, w, h, label, dark = false) {
  const fill = dark ? "url(#btnDarkGlass)" : "url(#btnPorcelain)";
  const stroke = dark ? "#22272E" : "#B5AFA6";
  const txt = dark ? "#E8E6E1" : M.inkSub;
  return `
    <g>
      <rect x="${x}" y="${y + 1.5}" width="${w}" height="${h}" rx="5" fill="${dark ? "#1B2026" : "#A6A097"}" />
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="0.9" />
      <rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${Math.round(h * 0.45)}" rx="3.5" fill="url(#glossCap)" />
      <text x="${x + w / 2}" y="${y + h / 2 + 3.6}" text-anchor="middle" fill="${txt}" font-family="${MONO}" font-size="10" font-weight="700">${label}</text>
    </g>`;
}

// ============================================================================
// Bespoke Skeuomorphic Vector Icon Library (ZERO Emojis!)
// ============================================================================
const ICONS = {
  // School Crest Medallion (Brushed pewter & ash-rose emblem)
  crest(x, y, s = 44) {
    const cx = x + s / 2;
    const cy = y + s / 2;
    const r = s / 2;
    return `
      <g filter="url(#iconShadow)">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#btnPorcelain)" stroke="#9DA4AC" stroke-width="1.2" />
        <circle cx="${cx}" cy="${cy}" r="${r - 4}" fill="url(#btnFogBlue)" stroke="#4C5D6C" stroke-width="0.8" />
        <path d="M${cx - r + 5} ${cy - 2} A${r - 4} ${r - 4} 0 0 1 ${cx + r - 5} ${cy - 2} Q${cx} ${cy + 4} ${cx - r + 5} ${cy - 2} Z" fill="url(#glossCap)" />
        <!-- Geometric 5-petal sakura geometric emblem (abstract architectural) -->
        <g transform="translate(${cx},${cy}) scale(${s / 44})">
          <polygon points="0,-11 3.2,-3.6 11,-3.6 4.8,1.2 7,9 0,4.5 -7,9 -4.8,1.2 -11,-3.6 -3.2,-3.6" fill="#F2E6E6" stroke="#A38588" stroke-width="0.9" />
          <circle cx="0" cy="0" r="2.6" fill="#A38588" />
        </g>
      </g>`;
  },

  // Exit Door
  exit(x, y, s = 20) {
    return `
      <g transform="translate(${x},${y}) scale(${s / 20})">
        <rect x="2" y="2" width="10" height="16" rx="2" fill="url(#metalPewter)" stroke="#687079" stroke-width="0.9" />
        <rect x="4" y="4" width="6" height="12" rx="1" fill="#E6E2DC" />
        <path d="M10 10 H17 M14 6.5 L17.5 10 L14 13.5" stroke="#506170" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      </g>`;
  },

  // Mini Skeuomorphic Smartphone (for HUD Top-Left)
  phoneMini(x, y, s = 24) {
    return `
      <g transform="translate(${x},${y}) scale(${s / 24})" filter="url(#iconShadow)">
        <rect x="4" y="1" width="16" height="22" rx="3.8" fill="url(#metalDark)" stroke="#1E2329" stroke-width="0.9" />
        <rect x="5.8" y="3.2" width="12.4" height="16.2" rx="1.6" fill="url(#btnFogBlue)" />
        <polygon points="5.8,3.2 14.5,3.2 5.8,15" fill="#FFFFFF" fill-opacity="0.22" />
        <rect x="9.5" y="20.6" width="5" height="1.3" rx="0.65" fill="#B8C0C8" />
      </g>`;
  },

  // 6 iOS 6-Inspired Morandi Glossy App Icons (size = 64x64)
  appTile(x, y, s, gradId, strokeCol, innerSvg) {
    const r = Math.round(s * 0.24);
    return `
      <g filter="url(#iconShadow)">
        <rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${r}" fill="url(#${gradId})" stroke="${strokeCol}" stroke-width="1.1" />
        <rect x="${x + 1.2}" y="${y + 1.2}" width="${s - 2.4}" height="${s - 2.4}" rx="${r - 1}" stroke="rgba(255,255,255,0.42)" stroke-width="1" />
        ${innerSvg}
        <!-- Curved top glass dome reflection -->
        <path d="M${x + 2} ${y + r} Q${x + 2} ${y + 2} ${x + r} ${y + 2} H${x + s - r} Q${x + s - 2} ${y + 2} ${x + s - 2} ${y + r} V${y + s * 0.44} Q${x + s / 2} ${y + s * 0.56} ${x + 2} ${y + s * 0.44} Z" fill="url(#glossCap)" />
      </g>`;
  },

  appCamera(x, y, s = 64) {
    const cx = x + s / 2;
    const cy = y + s / 2;
    return ICONS.appTile(
      x,
      y,
      s,
      "metalPewter",
      "#6D757E",
      `
        <rect x="${x + 6}" y="${y + 14}" width="${s - 12}" height="${s - 28}" rx="6" fill="url(#metalDark)" stroke="#384049" stroke-width="0.9" />
        <circle cx="${cx}" cy="${cy}" r="16" fill="url(#metalPewter)" stroke="#49515A" stroke-width="1.2" />
        <circle cx="${cx}" cy="${cy}" r="12" fill="#232930" stroke="#7E8892" stroke-width="1" />
        <circle cx="${cx}" cy="${cy}" r="7.5" fill="url(#btnFogBlue)" />
        <circle cx="${cx}" cy="${cy}" r="4" fill="#1E2630" />
        <circle cx="${cx - 3.5}" cy="${cy - 3.5}" r="2.2" fill="#FFFFFF" fill-opacity="0.72" />
        <circle cx="${cx + 3}" cy="${cy + 3}" r="1.2" fill="#B5C6D4" fill-opacity="0.55" />
        <circle cx="${x + s - 13}" cy="${y + 19}" r="2.2" fill="#A66A66" />
      `,
    );
  },

  appGallery(x, y, s = 64) {
    return ICONS.appTile(
      x,
      y,
      s,
      "btnPorcelain",
      "#A7A198",
      `
        <rect x="${x + 11}" y="${y + 12}" width="${s - 22}" height="${s - 24}" rx="5" fill="#FFFFFF" stroke="#B6B0A6" stroke-width="1" />
        <rect x="${x + 15}" y="${y + 16}" width="${s - 30}" height="${s - 36}" rx="3" fill="#CBD4DC" />
        <!-- Minimal architectural silhouette inside photo print -->
        <polygon points="${x + 15},${y + 44} ${x + 30},${y + 28} ${x + 41},${y + 39} ${x + 49},${y + 33} ${x + 49},${y + 44}" fill="#7C8F83" />
        <polygon points="${x + 25},${y + 44} ${x + 39},${y + 31} ${x + 49},${y + 44}" fill="#647686" fill-opacity="0.82" />
        <circle cx="${x + 23}" cy="${y + 23}" r="3.5" fill="#C7A981" />
      `,
    );
  },

  appMap(x, y, s = 64) {
    return ICONS.appTile(
      x,
      y,
      s,
      "btnSage",
      "#55675C",
      `
        <rect x="${x + 10}" y="${y + 12}" width="${s - 20}" height="${s - 24}" rx="6" fill="#ECE8E0" stroke="#6E7F74" stroke-width="1" />
        <path d="M${x + 10} ${y + 30} L${x + 54} ${y + 24} M${x + 26} ${y + 12} L${x + 32} ${y + 52}" stroke="#9BA8B4" stroke-width="4" />
        <path d="M${x + 10} ${y + 44} L${x + 54} ${y + 38}" stroke="#C7B293" stroke-width="2.6" />
        <!-- Glossy Ash-Rose Location Pin -->
        <circle cx="${x + 36}" cy="${y + 28}" r="7.5" fill="url(#btnRose)" stroke="#FFFFFF" stroke-width="1.6" />
        <circle cx="${x + 36}" cy="${y + 28}" r="2.5" fill="#FFFFFF" />
      `,
    );
  },

  appBbs(x, y, s = 64) {
    return ICONS.appTile(
      x,
      y,
      s,
      "btnFogBlue",
      "#4B5C6B",
      `
        <rect x="${x + 12}" y="${y + 15}" width="32" height="22" rx="6" fill="#E9E5DE" stroke="#607180" stroke-width="0.9" />
        <rect x="${x + 20}" y="${y + 27}" width="32" height="22" rx="6" fill="#FAF8F5" stroke="#586978" stroke-width="1" />
        <line x1="${x + 26}" y1="${y + 35}" x2="${x + 45}" y2="${y + 35}" stroke="#6E8090" stroke-width="2.2" stroke-linecap="round" />
        <line x1="${x + 26}" y1="${y + 41}" x2="${x + 39}" y2="${y + 41}" stroke="#A38588" stroke-width="2.2" stroke-linecap="round" />
      `,
    );
  },

  appContacts(x, y, s = 64) {
    return ICONS.appTile(
      x,
      y,
      s,
      "btnRose",
      "#795E61",
      `
        <rect x="${x + 13}" y="${y + 11}" width="38" height="42" rx="5" fill="#F4F0EB" stroke="#856A6D" stroke-width="1" />
        <rect x="${x + 13}" y="${y + 11}" width="7" height="42" rx="3" fill="#8C6E71" />
        <circle cx="${x + 34}" cy="${y + 26}" r="6" fill="#7D8A96" />
        <path d="M${x + 24} ${y + 43} C${x + 24} ${y + 36} ${x + 44} ${y + 36} ${x + 44} ${y + 43} Z" fill="#7D8A96" />
      `,
    );
  },

  appSettings(x, y, s = 64) {
    const cx = x + s / 2;
    const cy = y + s / 2;
    const teeth = Array.from({ length: 8 }, (_, i) => {
      const ang = (i * 45 * Math.PI) / 180;
      const tx = cx + Math.cos(ang) * 16;
      const ty = cy + Math.sin(ang) * 16;
      return `<rect x="${tx - 3.2}" y="${ty - 3.2}" width="6.4" height="6.4" rx="1.4" transform="rotate(${i * 45} ${tx} ${ty})" fill="url(#btnPorcelain)" stroke="#555E68" stroke-width="0.8" />`;
    }).join("");
    return ICONS.appTile(
      x,
      y,
      s,
      "btnDarkGlass",
      "#2D333B",
      `
        ${teeth}
        <circle cx="${cx}" cy="${cy}" r="13.5" fill="url(#metalPewter)" stroke="#485059" stroke-width="1.2" />
        <circle cx="${cx}" cy="${cy}" r="6.5" fill="#3B424B" stroke="#E4E8EC" stroke-width="1" />
      `,
    );
  },

  // Miniature Instrument Icons
  piano(x, y, s = 22) {
    return `
      <g transform="translate(${x},${y}) scale(${s / 22})">
        <rect x="1" y="3" width="20" height="16" rx="3" fill="url(#metalDark)" stroke="#23282E" stroke-width="0.9" />
        <rect x="3" y="6" width="3.8" height="11" rx="0.8" fill="#FAF8F4" />
        <rect x="7.2" y="6" width="3.8" height="11" rx="0.8" fill="#FAF8F4" />
        <rect x="11.4" y="6" width="3.8" height="11" rx="0.8" fill="#FAF8F4" />
        <rect x="15.6" y="6" width="3.4" height="11" rx="0.8" fill="#FAF8F4" />
        <rect x="5.7" y="6" width="2.4" height="6.5" rx="0.6" fill="#2A3037" />
        <rect x="10.0" y="6" width="2.4" height="6.5" rx="0.6" fill="#2A3037" />
        <rect x="14.2" y="6" width="2.4" height="6.5" rx="0.6" fill="#2A3037" />
      </g>`;
  },

  guitar(x, y, s = 22) {
    return `
      <g transform="translate(${x},${y}) scale(${s / 22})">
        <circle cx="8.5" cy="14" r="5.5" fill="url(#woodWalnut)" stroke="#75614B" stroke-width="0.9" />
        <circle cx="11" cy="10.5" r="3.6" fill="url(#woodWalnut)" stroke="#75614B" stroke-width="0.9" />
        <circle cx="9.2" cy="13.2" r="2" fill="#3D342C" />
        <line x1="12.5" y1="9" x2="19" y2="2.5" stroke="#5A4B3C" stroke-width="2.4" stroke-linecap="round" />
        <circle cx="19.2" cy="2.5" r="1.4" fill="#9A8C7C" />
      </g>`;
  },

  drum(x, y, s = 22) {
    return `
      <g transform="translate(${x},${y}) scale(${s / 22})">
        <rect x="3" y="8" width="16" height="9" rx="2.5" fill="url(#btnRose)" stroke="#705659" stroke-width="0.9" />
        <ellipse cx="11" cy="8.5" rx="8" ry="3.2" fill="#F4F1EC" stroke="#8C939C" stroke-width="1" />
        <line x1="4" y1="3" x2="11" y2="8.5" stroke="#9A8C7C" stroke-width="1.5" stroke-linecap="round" />
        <line x1="18" y1="3" x2="11" y2="8.5" stroke="#9A8C7C" stroke-width="1.5" stroke-linecap="round" />
      </g>`;
  },

  // Modal Header Skeuomorphic Badges (26x26)
  book(x, y, s = 26) {
    return `
      <g transform="translate(${x},${y}) scale(${s / 26})" filter="url(#iconShadow)">
        <rect x="3" y="2" width="19" height="22" rx="3" fill="url(#btnFogBlue)" stroke="#4C5D6C" stroke-width="1" />
        <rect x="3" y="2" width="4.5" height="22" rx="2" fill="#4C5D6C" />
        <rect x="19" y="4" width="3" height="18" rx="1" fill="#F5F2EC" stroke="#BEB8AE" stroke-width="0.7" />
        <polygon points="13,2 16.5,2 16.5,11 14.75,9.2 13,11" fill="#A38588" />
        <line x1="9.5" y1="15" x2="17" y2="15" stroke="#E4EAF0" stroke-width="1.3" stroke-linecap="round" />
        <line x1="9.5" y1="18.5" x2="15" y2="18.5" stroke="#E4EAF0" stroke-width="1.3" stroke-linecap="round" />
      </g>`;
  },

  gomoku(x, y, s = 26) {
    return `
      <g transform="translate(${x},${y}) scale(${s / 26})" filter="url(#iconShadow)">
        <rect x="2" y="2" width="22" height="22" rx="4.5" fill="url(#woodWalnut)" stroke="#857054" stroke-width="1" />
        <line x1="8" y1="5" x2="8" y2="21" stroke="#6E5A3E" stroke-width="0.8" />
        <line x1="18" y1="5" x2="18" y2="21" stroke="#6E5A3E" stroke-width="0.8" />
        <line x1="5" y1="8" x2="21" y2="8" stroke="#6E5A3E" stroke-width="0.8" />
        <line x1="5" y1="18" x2="21" y2="18" stroke="#6E5A3E" stroke-width="0.8" />
        <circle cx="9.5" cy="9.5" r="4.2" fill="url(#stoneBlack)" />
        <circle cx="16.5" cy="16.5" r="4.2" fill="url(#stoneWhite)" stroke="#A7A096" stroke-width="0.6" />
      </g>`;
  },

  telescope(x, y, s = 28) {
    return `
      <g transform="translate(${x},${y}) scale(${s / 28})" filter="url(#iconShadow)">
        <line x1="13" y1="16" x2="8" y2="25" stroke="#6D7680" stroke-width="2" stroke-linecap="round" />
        <line x1="13" y1="16" x2="18" y2="25" stroke="#6D7680" stroke-width="2" stroke-linecap="round" />
        <line x1="13" y1="16" x2="13" y2="26" stroke="#8C959E" stroke-width="1.6" stroke-linecap="round" />
        <g transform="rotate(-24 14 13)">
          <rect x="3" y="9" width="19" height="7" rx="3" fill="url(#metalPewter)" stroke="#5A636D" stroke-width="1" />
          <rect x="19" y="8" width="5" height="9" rx="1.8" fill="url(#btnFogBlue)" stroke="#495A69" stroke-width="0.9" />
          <line x1="5" y1="11" x2="18" y2="11" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="1.2" />
        </g>
        <circle cx="13" cy="15.5" r="2.2" fill="#4A525B" />
      </g>`;
  },

  chalkboard(x, y, s = 26) {
    return `
      <g transform="translate(${x},${y}) scale(${s / 26})" filter="url(#iconShadow)">
        <rect x="2" y="4" width="22" height="17" rx="3" fill="url(#woodWalnut)" stroke="#7F6A4F" stroke-width="1" />
        <rect x="4.5" y="6.5" width="17" height="12" rx="1.2" fill="${M.chalkboard}" />
        <line x1="7" y1="11" x2="14" y2="11" stroke="#E5E9E6" stroke-width="1.3" stroke-linecap="round" />
        <line x1="7" y1="14.5" x2="18" y2="14.5" stroke="#DFC9A4" stroke-width="1.2" stroke-linecap="round" />
      </g>`;
  },

  radio(x, y, s = 26) {
    return `
      <g transform="translate(${x},${y}) scale(${s / 26})" filter="url(#iconShadow)">
        <line x1="18" y1="6" x2="22" y2="1.5" stroke="#7A838C" stroke-width="1.5" stroke-linecap="round" />
        <rect x="2" y="6" width="22" height="16" rx="3.5" fill="url(#metalPewter)" stroke="#5E6670" stroke-width="1" />
        <rect x="4.5" y="9" width="11" height="10" rx="2" fill="#3B424B" />
        <line x1="6.5" y1="11.5" x2="13.5" y2="11.5" stroke="#8C959E" stroke-width="1" />
        <line x1="6.5" y1="14" x2="13.5" y2="14" stroke="#8C959E" stroke-width="1" />
        <line x1="6.5" y1="16.5" x2="13.5" y2="16.5" stroke="#8C959E" stroke-width="1" />
        <circle cx="19.5" cy="12" r="2.6" fill="url(#btnSage)" stroke="#FFFFFF" stroke-width="0.7" />
        <circle cx="19.5" cy="17.2" r="1.8" fill="#525A64" />
      </g>`;
  },

  // Volumetric Morandi Frosted-Glass Weather Icons (Zero Emojis)
  weather(type, x, y, s = 44) {
    const sc = s / 44;
    if (type === "sun") {
      return `
        <g transform="translate(${x},${y}) scale(${sc})" filter="url(#iconShadow)">
          <circle cx="22" cy="22" r="16" fill="#C7A981" fill-opacity="0.22" />
          <circle cx="22" cy="22" r="11.5" fill="url(#sunClay)" stroke="#9A7E5B" stroke-width="0.9" />
          <ellipse cx="18.5" cy="17.5" rx="4.5" ry="2.8" transform="rotate(-24 18.5 17.5)" fill="#FFFFFF" fill-opacity="0.45" />
        </g>`;
    }
    if (type === "partly") {
      return `
        <g transform="translate(${x},${y}) scale(${sc})" filter="url(#iconShadow)">
          <circle cx="28" cy="16" r="9.5" fill="url(#sunClay)" stroke="#9A7E5B" stroke-width="0.8" />
          <ellipse cx="25.5" cy="12.5" rx="3.2" ry="1.8" transform="rotate(-24 25.5 12.5)" fill="#FFFFFF" fill-opacity="0.45" />
          <path d="M12 34 H31 A7 7 0 0 0 31.5 20.5 A9.5 9.5 0 0 0 13.5 19.5 A6.5 6.5 0 0 0 12 34 Z" fill="url(#cloudFrost)" stroke="#A7B0B8" stroke-width="1" />
          <path d="M14 23 A7 7 0 0 1 28 21" stroke="#FFFFFF" stroke-opacity="0.8" stroke-width="1.4" stroke-linecap="round" />
        </g>`;
    }
    if (type === "cloud") {
      return `
        <g transform="translate(${x},${y}) scale(${sc})" filter="url(#iconShadow)">
          <path d="M10 32 H33 A7.5 7.5 0 0 0 33.5 18 A10 10 0 0 0 14.5 17 A7 7 0 0 0 10 32 Z" fill="url(#cloudFrost)" stroke="#9EA7B0" stroke-width="1" />
          <path d="M14 21 A7.5 7.5 0 0 1 29 19" stroke="#FFFFFF" stroke-opacity="0.8" stroke-width="1.5" stroke-linecap="round" />
        </g>`;
    }
    // snow
    return `
      <g transform="translate(${x},${y}) scale(${sc})" filter="url(#iconShadow)">
        <path d="M10 27 H33 A6.5 6.5 0 0 0 33.5 15 A9 9 0 0 0 15 14 A6 6 0 0 0 10 27 Z" fill="url(#cloudFrost)" stroke="#9EA7B0" stroke-width="1" />
        <circle cx="15" cy="33" r="2.2" fill="#8FA3B3" />
        <circle cx="22" cy="36" r="2.2" fill="#A6B7C5" />
        <circle cx="29" cy="33" r="2.2" fill="#8FA3B3" />
      </g>`;
  },

  // Ceramic Glass Emote Medallions (Replaces HUD emojis)
  emote(type, x, y, s = 22) {
    const cx = x + s / 2;
    const cy = y + s / 2;
    const r = s / 2;
    const fillMap = {
      smile: "url(#btnSage)",
      surprise: "url(#btnFogBlue)",
      think: "url(#btnPorcelain)",
      upset: "url(#btnRose)",
    };
    const strokeCol = type === "think" ? "#9A9690" : "rgba(45,52,60,0.45)";
    let glyph = "";
    if (type === "smile") {
      glyph = `<circle cx="${cx - 3.5}" cy="${cy - 2}" r="1.3" fill="#FAF9F5" /><circle cx="${cx + 3.5}" cy="${cy - 2}" r="1.3" fill="#FAF9F5" /><path d="M${cx - 4.2} ${cy + 2.2} Q${cx} ${cy + 6} ${cx + 4.2} ${cy + 2.2}" stroke="#FAF9F5" stroke-width="1.5" stroke-linecap="round" />`;
    } else if (type === "surprise") {
      glyph = `<rect x="${cx - 1.2}" y="${cy - 5.2}" width="2.4" height="6.8" rx="1.2" fill="#FAF9F5" /><circle cx="${cx}" cy="${cy + 4.4}" r="1.5" fill="#FAF9F5" />`;
    } else if (type === "think") {
      glyph = `<circle cx="${cx - 4}" cy="${cy + 0.5}" r="1.5" fill="#5C636B" /><circle cx="${cx}" cy="${cy + 0.5}" r="1.5" fill="#5C636B" /><circle cx="${cx + 4}" cy="${cy + 0.5}" r="1.5" fill="#5C636B" />`;
    } else {
      glyph = `<path d="M${cx - 3.5} ${cy - 3.5} L${cx + 3.5} ${cy + 3.5} M${cx + 3.5} ${cy - 3.5} L${cx - 3.5} ${cy + 3.5}" stroke="#FAF9F5" stroke-width="1.7" stroke-linecap="round" />`;
    }
    return `
      <g>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="${fillMap[type]}" stroke="${strokeCol}" stroke-width="0.9" />
        <ellipse cx="${cx}" cy="${cy - r * 0.38}" rx="${r * 0.62}" ry="${r * 0.3}" fill="#FFFFFF" fill-opacity="0.34" />
        ${glyph}
      </g>`;
  },

  // 10 Tactile Miniature Furniture Renders (Replaces Decor Editor emojis)
  furniture(type, x, y) {
    switch (type) {
      case "desk":
        return `<g transform="translate(${x},${y})" filter="url(#iconShadow)">
          <rect x="6" y="4" width="28" height="16" rx="2.5" fill="url(#woodWalnut)" stroke="#7F6A4F" stroke-width="1" />
          <rect x="11" y="23" width="18" height="10" rx="2" fill="url(#btnFogBlue)" stroke="#4C5D6C" stroke-width="0.9" />
        </g>`;
      case "table4":
        return `<g transform="translate(${x},${y})" filter="url(#iconShadow)">
          <rect x="7" y="7" width="26" height="22" rx="3" fill="url(#woodWalnut)" stroke="#7F6A4F" stroke-width="1" />
          <rect x="11" y="2" width="7" height="4" rx="1.2" fill="#89949F" />
          <rect x="22" y="2" width="7" height="4" rx="1.2" fill="#89949F" />
          <rect x="11" y="30" width="7" height="4" rx="1.2" fill="#89949F" />
          <rect x="22" y="30" width="7" height="4" rx="1.2" fill="#89949F" />
        </g>`;
      case "shelf":
        return `<g transform="translate(${x},${y})" filter="url(#iconShadow)">
          <rect x="6" y="3" width="28" height="30" rx="3" fill="url(#woodWalnut)" stroke="#7F6A4F" stroke-width="1" />
          <rect x="9" y="7" width="22" height="10" rx="1" fill="#5A4A3A" />
          <rect x="11" y="9" width="4" height="8" fill="#7C8F83" /><rect x="16" y="8" width="4" height="9" fill="#A38588" /><rect x="21" y="10" width="5" height="7" fill="#6E8090" />
          <rect x="9" y="20" width="22" height="10" rx="1" fill="#5A4A3A" />
          <rect x="12" y="22" width="5" height="8" fill="#C7A981" /><rect x="18" y="21" width="4" height="9" fill="#8FA3B3" />
        </g>`;
      case "board":
        return ICONS.chalkboard(x + 5, y + 4, 30);
      case "pc":
        return `<g transform="translate(${x},${y})" filter="url(#iconShadow)">
          <rect x="5" y="4" width="30" height="20" rx="3" fill="url(#metalDark)" stroke="#23282E" stroke-width="1" />
          <rect x="7.5" y="6.5" width="25" height="15" rx="1.5" fill="url(#btnFogBlue)" />
          <polygon points="7.5,6.5 22,6.5 7.5,19" fill="#FFFFFF" fill-opacity="0.22" />
          <rect x="16" y="24" width="8" height="4" fill="#88919B" />
          <rect x="11" y="28" width="18" height="3.5" rx="1.5" fill="url(#metalPewter)" stroke="#68707A" stroke-width="0.7" />
        </g>`;
      case "books":
        return ICONS.book(x + 6, y + 4, 28);
      case "gomoku":
        return ICONS.gomoku(x + 6, y + 4, 28);
      case "piano":
        return ICONS.piano(x + 6, y + 5, 28);
      case "guitar":
        return ICONS.guitar(x + 6, y + 5, 28);
      default:
        return ICONS.drum(x + 6, y + 5, 28);
    }
  },

  // Hardware Platform Icons for Page 08
  windowsTile(x, y, s = 44) {
    return ICONS.appTile(
      x,
      y,
      s,
      "btnFogBlue",
      "#4B5C6B",
      `
        <rect x="${x + 11}" y="${y + 11}" width="10" height="10" rx="2" fill="#F4F2EE" fill-opacity="0.92" />
        <rect x="${x + 23}" y="${y + 11}" width="10" height="10" rx="2" fill="#F4F2EE" fill-opacity="0.82" />
        <rect x="${x + 11}" y="${y + 23}" width="10" height="10" rx="2" fill="#F4F2EE" fill-opacity="0.82" />
        <rect x="${x + 23}" y="${y + 23}" width="10" height="10" rx="2" fill="#F4F2EE" fill-opacity="0.92" />
      `,
    );
  },

  androidTile(x, y, s = 44) {
    return ICONS.appTile(
      x,
      y,
      s,
      "btnSage",
      "#55675C",
      `
        <rect x="${x + 14}" y="${y + 8}" width="16" height="28" rx="4" fill="#323840" stroke="#DCE2DE" stroke-width="1.2" />
        <rect x="${x + 16.5}" y="${y + 11.5}" width="11" height="19.5" rx="1.5" fill="#DCE4E0" />
        <circle cx="${x + 22}" cy="${y + 33.4}" r="1.2" fill="#C4CCC8" />
      `,
    );
  },

  // Micro UI Icons
  reply(x, y) {
    return `<g transform="translate(${x},${y})">
      <rect x="0" y="1" width="14" height="10" rx="3" fill="url(#btnPorcelain)" stroke="#9DA4AC" stroke-width="0.9" />
      <polygon points="3,11 6,11 3,14" fill="#DDD7CE" stroke="#9DA4AC" stroke-width="0.7" />
      <line x1="3.2" y1="4.8" x2="10.8" y2="4.8" stroke="#6E8090" stroke-width="1.2" stroke-linecap="round" />
      <line x1="3.2" y1="7.6" x2="8.5" y2="7.6" stroke="#8C939C" stroke-width="1.2" stroke-linecap="round" />
    </g>`;
  },

  star(x, y, col = "#A38588") {
    return `<polygon transform="translate(${x},${y})" points="6,0 7.7,4.1 12,4.4 8.7,7.2 9.7,11.5 6,9.2 2.3,11.5 3.3,7.2 0,4.4 4.3,4.1" fill="${col}" />`;
  },

  cameraMicro(type, x, y) {
    if (type === "timer") {
      return `<g transform="translate(${x},${y})">
        <circle cx="7" cy="8" r="5.5" stroke="#D8DDE2" stroke-width="1.3" />
        <line x1="7" y1="8" x2="7" y2="4.8" stroke="#D8DDE2" stroke-width="1.3" stroke-linecap="round" />
        <line x1="7" y1="8" x2="9.6" y2="9.4" stroke="#A38588" stroke-width="1.3" stroke-linecap="round" />
        <line x1="5" y1="1.2" x2="9" y2="1.2" stroke="#D8DDE2" stroke-width="1.4" stroke-linecap="round" />
      </g>`;
    }
    if (type === "filter") {
      return `<g transform="translate(${x},${y})">
        <circle cx="5.2" cy="8.5" r="4" fill="#8FA3B3" fill-opacity="0.65" stroke="#E4E8EC" stroke-width="0.9" />
        <circle cx="9.2" cy="8.5" r="4" fill="#BEA2A5" fill-opacity="0.65" stroke="#E4E8EC" stroke-width="0.9" />
        <circle cx="7.2" cy="5.2" r="4" fill="#98ABA0" fill-opacity="0.65" stroke="#E4E8EC" stroke-width="0.9" />
      </g>`;
    }
    if (type === "lens") {
      return `<g transform="translate(${x},${y})">
        <circle cx="7" cy="7.5" r="5.5" stroke="#D8DDE2" stroke-width="1.3" />
        <circle cx="7" cy="7.5" r="2.6" fill="#8FA3B3" stroke="#FFFFFF" stroke-width="0.8" />
      </g>`;
    }
    // pose / expression
    return `<g transform="translate(${x},${y})">
      <circle cx="7" cy="7.5" r="5.5" stroke="#D8DDE2" stroke-width="1.3" />
      <circle cx="5.2" cy="6.4" r="0.9" fill="#E4E8EC" />
      <circle cx="8.8" cy="6.4" r="0.9" fill="#E4E8EC" />
      <path d="M5 9.2 Q7 11 9 9.2" stroke="#E4E8EC" stroke-width="1.2" stroke-linecap="round" />
    </g>`;
  },
};

// ============================================================================
// 01 / Morandi Aero Frosted-Glass Login Screen
// ============================================================================
const svg01Login = wrapSvg(
  "01_Morandi_Aero_Login",
  `
    ${morandiBackdrop("light")}

    <!-- Subtle Floating Frosted Glass Architectural Planes -->
    <g opacity="0.58">
      <rect x="-40" y="96" width="320" height="440" rx="28" fill="url(#glassLightFill)" stroke="#FFFFFF" stroke-opacity="0.65" />
      <rect x="1150" y="340" width="340" height="470" rx="28" fill="url(#glassLightFill)" stroke="#FFFFFF" stroke-opacity="0.60" />
    </g>

    <!-- Centered Brand & Frosted Aero Glass Login Frame -->
    <g id="Login_Container">
      <g id="School_Brand">
        ${ICONS.crest(472, 168, 54)}
        <text x="544" y="196" fill="${M.ink}" font-family="${SERIF}" font-size="36" font-weight="700" letter-spacing="1">千歳桜学園高等学校</text>
        <text x="545" y="218" fill="${M.inkSub}" font-family="${SERIF}" font-size="11.5" letter-spacing="2.4">CHITOSEISAKURA GAKUEN</text>
      </g>

      <g id="Login_Glass_Card">
        ${glassPanel(470, 260, 500, 396, 22)}

        <!-- Subtle Header Groove -->
        <line x1="510" y1="306" x2="930" y2="306" stroke="#9AA2AB" stroke-opacity="0.28" />
        <line x1="510" y1="307" x2="930" y2="307" stroke="#FFFFFF" stroke-opacity="0.72" />
        <text x="510" y="294" fill="${M.inkSub}" font-family="${FONT}" font-size="12" font-weight="600" letter-spacing="1">校园身份验证</text>
        <circle cx="924" cy="290" r="4.5" fill="url(#btnSage)" />

        <g id="Field_Account">
          <text x="510" y="344" fill="${M.inkSub}" font-family="${FONT}" font-size="12.5" font-weight="600">账号</text>
          ${recessedInput(510, 356, 420, 46, "10001", { mono: true })}
        </g>

        <g id="Field_Password">
          <text x="510" y="432" fill="${M.inkSub}" font-family="${FONT}" font-size="12.5" font-weight="600">密码</text>
          ${recessedInput(510, 444, 420, 46, "••••••••••••", { muted: true })}
        </g>

        <g id="Submit_Button">
          ${glossyButton(510, 524, 420, 48, "登录", "primary", { r: 12, fontSize: 15 })}
        </g>

        <!-- Quiet bottom-right server button -->
        ${glossyButton(856, 600, 74, 30, "服务器", "porcelain", { r: 8, fontSize: 11.5, weight: 500 })}
      </g>
    </g>
`,
);

// ============================================================================
// 02 / Morandi Aero First-Person Campus HUD + Full Map Bar
// ============================================================================
const svg02HudMap = wrapSvg(
  "02_Morandi_Aero_HUD",
  `
    <!-- Atmospheric Morandi Twilight 3D Campus Architectural Backdrop (no placeholder text!) -->
    <defs>
      <linearGradient id="campusSky" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#303B48" />
        <stop offset="48%" stop-color="#4A5764" />
        <stop offset="76%" stop-color="#7A8187" />
        <stop offset="100%" stop-color="#9A948D" />
      </linearGradient>
      <linearGradient id="courtyardFloor" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#696E73" />
        <stop offset="100%" stop-color="#40464D" />
      </linearGradient>
    </defs>
    <rect id="Viewport_3D" width="1440" height="900" fill="url(#campusSky)" />
    <!-- Subtle architectural perspective silhouettes (school building + observatory dome + courtyard) -->
    <g opacity="0.58">
      <rect x="0" y="486" width="1440" height="414" fill="url(#courtyardFloor)" />
      <!-- Distant Main Building & Glass Bridge -->
      <rect x="110" y="290" width="440" height="200" fill="#3B4550" />
      <rect x="550" y="348" width="210" height="62" fill="#5D6B78" fill-opacity="0.72" />
      <rect x="760" y="310" width="380" height="180" fill="#353E48" />
      <!-- Observatory Dome Silhouette -->
      <path d="M975 310 A65 65 0 0 1 1105 310 Z" fill="#46515D" />
      <!-- Warm frosted classroom window glows -->
      ${[145, 215, 285, 355, 425, 800, 870, 940].map((wx) => `<rect x="${wx}" y="334" width="44" height="32" rx="2" fill="#D4C7B4" fill-opacity="0.45" />`).join("")}
      ${[145, 215, 285, 355, 425, 800, 870].map((wx) => `<rect x="${wx}" y="392" width="44" height="32" rx="2" fill="#C9C0B5" fill-opacity="0.28" />`).join("")}
      <!-- Courtyard perspective grid lines -->
      <line x1="720" y1="486" x2="120" y2="900" stroke="#FFFFFF" stroke-opacity="0.08" />
      <line x1="720" y1="486" x2="1320" y2="900" stroke="#FFFFFF" stroke-opacity="0.08" />
      <line x1="720" y1="486" x2="480" y2="900" stroke="#FFFFFF" stroke-opacity="0.06" />
      <line x1="720" y1="486" x2="960" y2="900" stroke="#FFFFFF" stroke-opacity="0.06" />
    </g>

    <!-- Subtle Center Reticle -->
    <circle cx="720" cy="450" r="3.2" fill="#FAF9F5" fill-opacity="0.86" stroke="#252B33" stroke-width="1" />

    <!-- Top-Left: Frosted Glass Exit + Skeuomorphic Phone -->
    <g id="HUD_TopLeft">
      ${glassPanel(20, 20, 88, 44, 13, { soft: true })}
      ${ICONS.exit(30, 32, 20)}
      ${tactileKeycap(58, 31, 38, 20, "ESC")}

      ${glassPanel(118, 20, 92, 44, 13, { soft: true })}
      ${ICONS.phoneMini(129, 30, 24)}
      ${tactileKeycap(160, 31, 38, 20, "TAB")}
    </g>

    <!-- Top-Center: Smoked Frosted Glass JST Clock -->
    <g id="HUD_TopCenter_Clock">
      ${glassPanel(636, 20, 168, 40, 20, { dark: true, soft: true })}
      <circle cx="656" cy="40" r="3.8" fill="url(#btnSage)" />
      <text x="726" y="45" text-anchor="middle" fill="${M.inkLight}" font-family="${MONO}" font-size="14" font-weight="700" letter-spacing="0.5">12/21  23:50</text>
    </g>

    <!-- Top-Center Sub-bar: Full Map Switcher (Clean, no redundant label) -->
    <g id="HUD_FullMap_Bar">
      ${glassPanel(504, 82, 432, 48, 15, { soft: true })}
      ${glossyButton(514, 91, 52, 30, "平面", "primary", { r: 9, fontSize: 12 })}
      ${glossyButton(572, 91, 46, 30, "3D", "porcelain", { r: 9, fontSize: 12 })}
      <line x1="628" y1="94" x2="628" y2="118" stroke="#9AA2AB" stroke-opacity="0.35" />
      ${["1F", "2F", "3F", "4F"]
        .map((fl, i) => glossyButton(638 + i * 48, 91, 42, 30, fl, i === 3 ? "primary" : "porcelain", { r: 9, fontSize: 11.5 }))
        .join("")}
      <line x1="836" y1="94" x2="836" y2="118" stroke="#9AA2AB" stroke-opacity="0.35" />
      ${glossyButton(846, 91, 36, 30, "◎", "porcelain", { r: 9, fontSize: 13 })}
      ${glossyButton(888, 91, 36, 30, "✕", "porcelain", { r: 9, fontSize: 12 })}
    </g>

    <!-- Top-Right: Glass-Bezel Minimap (1F-4F) -->
    <g id="HUD_TopRight_Minimap">
      ${glassPanel(1248, 20, 172, 172, 18)}
      <rect x="1257" y="29" width="154" height="154" rx="12" fill="#E4E0D8" stroke="#9EA5AE" stroke-width="1" />
      <!-- Schematic floorplan in Morandi Slate & Sage -->
      <rect x="1272" y="64" width="84" height="50" rx="3" fill="#CBD5DD" stroke="#6E8090" stroke-width="1.2" />
      <rect x="1366" y="70" width="34" height="40" rx="3" fill="#CBD5DD" stroke="#6E8090" stroke-width="1.2" />
      <rect x="1356" y="86" width="10" height="8" fill="#F2EFEA" stroke="#6E8090" stroke-width="1" />
      <rect x="1286" y="124" width="58" height="30" rx="3" fill="#CED6CF" stroke="#7C8F83" stroke-width="0.9" />
      <text x="1314" y="93" text-anchor="middle" fill="#3A4754" font-family="${FONT}" font-size="9.5" font-weight="700">一年A班</text>
      <text x="1383" y="93" text-anchor="middle" fill="#3A4754" font-family="${FONT}" font-size="8.5" font-weight="700">体育馆</text>
      <!-- Player heading beacon -->
      <circle cx="1334" cy="112" r="13" fill="#6E8090" fill-opacity="0.24" />
      <polygon points="1334,104 1340,116 1334,113 1328,116" fill="#506170" stroke="#FFFFFF" stroke-width="1.2" />
      <!-- Floor pill & M keycap -->
      ${glossyButton(1264, 35, 32, 20, "1F", "primary", { r: 6, fontSize: 10 })}
      ${tactileKeycap(1382, 158, 22, 19, "M")}
    </g>

    <!-- Right-Center: Tactile Glass Emote Wheel (Custom Ceramic Icons, Zero Emojis) -->
    <g id="HUD_Emote_Wheel">
      ${glassPanel(1214, 338, 136, 32, 16, { soft: true })}
      ${glossyButton(1219, 342, 46, 24, "表情", "primary", { r: 12, fontSize: 11 })}
      <text x="1286" y="358" text-anchor="middle" fill="${M.inkSub}" font-family="${FONT}" font-size="11" font-weight="600">动作</text>
      ${tactileKeycap(1312, 345, 32, 18, "SHF")}

      ${[
        [1238, 386, "1", "smile", "微笑", true],
        [1220, 430, "2", "surprise", "惊讶", false],
        [1220, 474, "3", "think", "思索", false],
        [1238, 518, "4", "upset", "生气", false],
      ]
        .map(
          ([x, y, num, kind, lbl, active]) => `<g>
            ${glassPanel(x, y, 114, 36, 18, { soft: true, elevated: active })}
            ${active ? `<rect x="${x + 1}" y="${y + 1}" width="112" height="34" rx="17" fill="url(#btnFogBlue)" fill-opacity="0.90" />` : ""}
            ${ICONS.emote(kind, x + 9, y + 7, 22)}
            <text x="${x + 40}" y="${y + 22.5}" fill="${active ? "#FAF9F6" : M.ink}" font-family="${FONT}" font-size="12" font-weight="600">${lbl}</text>
            <text x="${x + 95}" y="${y + 22}" text-anchor="middle" fill="${active ? "#DCE5EC" : M.inkMute}" font-family="${MONO}" font-size="10.5" font-weight="700">${num}</text>
          </g>`,
        )
        .join("")}

      <!-- Floating Glossy Glass Orb -->
      <g filter="url(#glassShadow)">
        <circle cx="1392" cy="458" r="28" fill="url(#glassLightFill)" stroke="#FFFFFF" stroke-width="1.5" />
        <ellipse cx="1392" cy="445" rx="18" ry="9" fill="#FFFFFF" fill-opacity="0.45" />
        ${ICONS.emote("smile", 1380, 446, 24)}
        <circle cx="1413" cy="479" r="11" fill="url(#btnFogBlue)" stroke="#FFFFFF" stroke-width="1.4" />
        <text x="1413" y="483" text-anchor="middle" fill="#FFFFFF" font-family="${MONO}" font-size="10" font-weight="700">C</text>
      </g>
    </g>

    <!-- Bottom-Center: Concise Stacked Interaction Glass Pills -->
    <g id="HUD_Interact_Prompts">
      ${glassPanel(628, 756, 184, 40, 20, { soft: true })}
      ${glossyButton(636, 763, 26, 26, "E", "primary", { r: 8, fontSize: 12 })}
      <text x="676" y="781" fill="${M.ink}" font-family="${FONT}" font-size="13" font-weight="600">气象观测终端</text>

      ${glassPanel(634, 804, 172, 36, 18, { soft: true })}
      ${tactileKeycap(643, 811, 24, 21, "F")}
      <text x="678" y="827" fill="${M.inkSub}" font-family="${FONT}" font-size="12.5" font-weight="600">一年A班 · 装修</text>
    </g>

    <!-- Bottom-Left: Smoked Frosted Glass Chat Input -->
    <g id="HUD_BottomLeft_Chat">
      ${glassPanel(20, 834, 326, 46, 14, { dark: true, soft: true })}
      ${tactileKeycap(32, 847, 22, 20, "T", true)}
      <text x="66" y="862" fill="${M.inkLightSub}" font-family="${FONT}" font-size="13">输入消息...</text>
      ${glossyButton(304, 842, 32, 30, "⌃", "dark", { r: 8, fontSize: 14 })}
    </g>
`,
);

// ============================================================================
// 03 / Morandi Skeuomorphic Phone OS & Camera Viewfinder
// ============================================================================
const svg03PhoneCamera = wrapSvg(
  "03_Morandi_Phone_Camera",
  `
    ${morandiBackdrop("light")}
    <text x="48" y="46" fill="${M.inkMute}" font-family="${MONO}" font-size="11.5" font-weight="700" letter-spacing="2">03  TERMINAL  &amp;  VIEWFINDER</text>

    <!-- Left: Morandi Skeuomorphic Phone Home Screen -->
    <g id="Phone_Home" filter="url(#glassShadow)">
      <!-- Brushed Titanium Hardware Chassis -->
      <rect x="44" y="76" width="344" height="744" rx="44" fill="url(#metalDark)" stroke="#1E2329" stroke-width="1.5" />
      <rect x="48" y="80" width="336" height="736" rx="41" stroke="#9AA4AE" stroke-opacity="0.45" stroke-width="1.2" />
      <!-- Side Metallic Hardware Buttons -->
      <rect x="40" y="204" width="4" height="44" rx="2" fill="url(#metalPewter)" />
      <rect x="40" y="262" width="4" height="44" rx="2" fill="url(#metalPewter)" />
      <rect x="388" y="230" width="4" height="68" rx="2" fill="url(#metalPewter)" />

      <!-- Inner Display with Abstract Morandi Frosted Wallpaper -->
      <defs>
        <linearGradient id="phoneWall" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#6B7B8A" />
          <stop offset="48%" stop-color="#8A8E92" />
          <stop offset="100%" stop-color="#9A8988" />
        </linearGradient>
        <clipPath id="phoneScreenClip">
          <rect x="58" y="90" width="316" height="716" rx="34" />
        </clipPath>
      </defs>
      <g clip-path="url(#phoneScreenClip)">
        <rect x="58" y="90" width="316" height="716" fill="url(#phoneWall)" />
        <!-- Soft geometric frosted wallpaper layers (architectural, non-nature) -->
        <ellipse cx="120" cy="240" rx="140" ry="110" fill="#B8C6D1" fill-opacity="0.38" filter="url(#medBlur)" />
        <ellipse cx="320" cy="610" rx="150" ry="130" fill="#C7B2B1" fill-opacity="0.34" filter="url(#medBlur)" />
        <polygon points="58,90 270,90 120,806 58,806" fill="#FFFFFF" fill-opacity="0.09" />
      </g>

      <!-- Top Speaker Pill & Status Bar -->
      <rect x="166" y="102" width="100" height="18" rx="9" fill="#1C2127" />
      <circle cx="246" cy="111" r="3.2" fill="#3D4C5B" />
      <text x="82" y="116" fill="#F2F0EC" font-family="${MONO}" font-size="11" font-weight="600">23:50</text>
      <text x="318" y="116" fill="#F2F0EC" font-family="${MONO}" font-size="10">5G  94%</text>

      <!-- Subtle Frosted Clock Plaque -->
      <text x="216" y="226" text-anchor="middle" fill="#FAF8F5" font-family="${FONT}" font-size="60" font-weight="300" letter-spacing="1">23:50</text>
      <text x="216" y="254" text-anchor="middle" fill="#E5E1DC" font-family="${FONT}" font-size="13" letter-spacing="1.2">12月21日  星期一</text>

      <!-- 6 Bespoke iOS 6-Inspired Morandi Glossy App Icons -->
      ${[
        ["1", "相机", ICONS.appCamera],
        ["2", "相册", ICONS.appGallery],
        ["3", "地图", ICONS.appMap],
        ["4", "BBS", ICONS.appBbs],
        ["5", "通讯录", ICONS.appContacts],
        ["6", "设置", ICONS.appSettings],
      ]
        .map(([k, name, fn], i) => {
          const col = i % 3;
          const row = Math.floor(i / 3);
          const ax = 86 + col * 98;
          const ay = 342 + row * 124;
          return `<g id="Phone_App_${k}">
            ${fn(ax, ay, 64)}
            <circle cx="${ax + 58}" cy="${ay + 6}" r="10" fill="url(#btnDarkGlass)" stroke="#FFFFFF" stroke-width="1.2" />
            <text x="${ax + 58}" y="${ay + 10}" text-anchor="middle" fill="#FAF9F5" font-family="${MONO}" font-size="10" font-weight="700">${k}</text>
            <text x="${ax + 32}" y="${ay + 84}" text-anchor="middle" fill="#F6F4F0" font-family="${FONT}" font-size="12" font-weight="600">${name}</text>
          </g>`;
        })
        .join("")}

      <!-- Classic Aero Frosted Glass Bottom Status Dock -->
      <rect x="74" y="718" width="284" height="60" rx="22" fill="#FFFFFF" fill-opacity="0.22" stroke="#FFFFFF" stroke-opacity="0.44" />
      ${ICONS.weather("partly", 92, 728, 38)}
      <text x="142" y="745" fill="#FAF8F5" font-family="${FONT}" font-size="13" font-weight="700">女川町 · 4.8°C</text>
      <text x="142" y="764" fill="#E3E0DB" font-family="${FONT}" font-size="11">多云  ·  2 人在线</text>
      <circle cx="332" cy="748" r="5" fill="url(#btnSage)" stroke="#FFFFFF" stroke-width="1.2" />
      <rect x="166" y="792" width="100" height="4.5" rx="2.25" fill="#ECEAE5" fill-opacity="0.65" />
    </g>

    <!-- Middle: Phone Settings Screen (Tactile Controls & Custom Keybinds) -->
    <g id="Phone_Settings" filter="url(#glassShadow)">
      <rect x="422" y="76" width="344" height="744" rx="44" fill="url(#metalDark)" stroke="#1E2329" stroke-width="1.5" />
      <rect x="436" y="90" width="316" height="716" rx="34" fill="#E8E4DD" />

      <!-- Frosted Navigation Header -->
      <rect x="436" y="90" width="316" height="78" rx="34" fill="url(#glassHeaderFill)" />
      <rect x="436" y="132" width="316" height="36" fill="url(#glassHeaderFill)" />
      <line x1="436" y1="168" x2="752" y2="168" stroke="#B6B0A7" />
      <rect x="544" y="102" width="100" height="18" rx="9" fill="#1C2127" />
      ${glossyButton(452, 131, 44, 28, "◂", "porcelain", { r: 8, fontSize: 13 })}
      <text x="594" y="150" text-anchor="middle" fill="${M.ink}" font-family="${FONT}" font-size="15" font-weight="700">设置</text>

      <!-- Appearance Section -->
      <text x="456" y="196" fill="${M.inkMute}" font-family="${FONT}" font-size="11" font-weight="700" letter-spacing="0.8">外观</text>
      ${glassPanel(452, 206, 284, 46, 12, { soft: true, elevated: true })}
      <text x="468" y="234" fill="${M.ink}" font-family="${FONT}" font-size="13" font-weight="600">深色模式</text>
      <!-- Skeuomorphic Recessed Track + Metallic Thumb Toggle -->
      <rect x="676" y="217" width="44" height="24" rx="12" fill="url(#btnSage)" stroke="#55675C" stroke-width="0.9" />
      <circle cx="708" cy="229" r="10" fill="url(#btnPorcelain)" stroke="#8A929A" stroke-width="0.9" filter="url(#iconShadow)" />

      <!-- Instrument Keybind Section -->
      <text x="456" y="282" fill="${M.inkMute}" font-family="${FONT}" font-size="11" font-weight="700" letter-spacing="0.8">乐器键位</text>
      <text x="734" y="282" text-anchor="end" fill="${M.fogBlue}" font-family="${FONT}" font-size="11.5" font-weight="600">重置</text>

      <!-- Glossy 3-Tab Instrument Selector (Bespoke Icons, Zero Emojis) -->
      ${glossyButton(452, 294, 90, 34, "钢琴", "primary", { r: 9, fontSize: 12, textX: 510, iconSvg: ICONS.piano(464, 301, 20) })}
      ${glossyButton(549, 294, 90, 34, "吉他", "porcelain", { r: 9, fontSize: 12, textX: 607, iconSvg: ICONS.guitar(561, 301, 20) })}
      ${glossyButton(646, 294, 90, 34, "鼓组", "porcelain", { r: 9, fontSize: 12, textX: 704, iconSvg: ICONS.drum(658, 301, 20) })}

      ${[
        ["C4  Do", "Z"],
        ["D4  Re", "X"],
        ["E4  Mi", "C"],
        ["F4  Fa", "V"],
        ["C5  Do", "Q"],
      ]
        .map(([lbl, key], i) => {
          const ry = 340 + i * 40;
          return `<g>
            ${glassPanel(452, ry, 284, 34, 9, { shadow: false, elevated: true })}
            <text x="468" y="${ry + 21.5}" fill="${M.ink}" font-family="${FONT}" font-size="12.5" font-weight="500">${lbl}</text>
            ${tactileKeycap(684, ry + 6, 40, 21, key)}
          </g>`;
        })
        .join("")}

      <!-- General Keybinds (Concise labels) -->
      <text x="456" y="566" fill="${M.inkMute}" font-family="${FONT}" font-size="11" font-weight="700" letter-spacing="0.8">操作键位</text>
      ${[
        ["交互", "E"],
        ["就座", "R"],
        ["装修", "F"],
        ["地图", "M"],
      ]
        .map(([desc, k], i) => {
          const ry = 578 + i * 38;
          return `<g>
            ${glassPanel(452, ry, 284, 32, 9, { shadow: false, elevated: true })}
            <text x="468" y="${ry + 20.5}" fill="${M.ink}" font-family="${FONT}" font-size="12.5">${desc}</text>
            ${tactileKeycap(694, ry + 5, 30, 20, k)}
          </g>`;
        })
        .join("")}

      <rect x="544" y="792" width="100" height="4.5" rx="2.25" fill="#B2ABA2" />
    </g>

    <!-- Right: Morandi Smoked-Glass Camera Viewfinder -->
    <g id="Camera_Viewfinder" filter="url(#glassShadow)">
      <rect x="802" y="106" width="592" height="684" rx="26" fill="url(#metalDark)" stroke="#1E2329" stroke-width="1.5" />
      <defs>
        <clipPath id="camClip">
          <rect x="810" y="114" width="576" height="668" rx="20" />
        </clipPath>
      </defs>
      <g clip-path="url(#camClip)">
        <!-- Calm Morandi Campus Scene inside Viewfinder -->
        <rect x="810" y="114" width="576" height="668" fill="#3B4550" />
        <ellipse cx="1040" cy="310" rx="220" ry="150" fill="#7D8C99" fill-opacity="0.34" filter="url(#medBlur)" />
        <rect x="810" y="450" width="576" height="190" fill="#4B525A" fill-opacity="0.6" />
        <rect x="930" y="255" width="320" height="195" fill="#2F3740" fill-opacity="0.72" />
        <rect x="965" y="285" width="60" height="86" rx="2" fill="#C9BFA9" fill-opacity="0.36" />
        <rect x="1055" y="285" width="60" height="86" rx="2" fill="#C9BFA9" fill-opacity="0.36" />
        <rect x="1145" y="285" width="60" height="86" rx="2" fill="#C9BFA9" fill-opacity="0.22" />

        <!-- Rule of thirds subtle glass grid -->
        <line x1="1002" y1="176" x2="1002" y2="636" stroke="#FFFFFF" stroke-opacity="0.14" />
        <line x1="1194" y1="176" x2="1194" y2="636" stroke="#FFFFFF" stroke-opacity="0.14" />
        <line x1="810" y1="330" x2="1386" y2="330" stroke="#FFFFFF" stroke-opacity="0.14" />
        <line x1="810" y1="484" x2="1386" y2="484" stroke="#FFFFFF" stroke-opacity="0.14" />
        <!-- Focus Bracket -->
        <path d="M1076 384 H1064 V396 M1120 384 H1132 V396 M1076 440 H1064 V428 M1120 440 H1132 V428" stroke="#D8C9B0" stroke-width="1.6" stroke-linecap="round" />

        <!-- Top Smoked Frosted Bar -->
        <rect x="810" y="114" width="576" height="60" fill="url(#glassDarkFill)" />
        <line x1="810" y1="174" x2="1386" y2="174" stroke="#FFFFFF" stroke-opacity="0.16" />
        ${glossyButton(828, 129, 34, 30, "✕", "dark", { r: 9, fontSize: 13 })}

        ${[
          ["timer", "3s", 1020, false],
          ["filter", "滤镜", 1106, true],
          ["lens", "镜头", 1196, false],
          ["pose", "表情", 1286, false],
        ]
          .map(
            ([ic, lbl, bx, on]) => `<g>
              <rect x="${bx}" y="129" width="80" height="30" rx="15" fill="${on ? "url(#btnFogBlue)" : "#333A43"}" stroke="${on ? "#9BB0C0" : "#56606B"}" stroke-width="0.9" />
              ${ICONS.cameraMicro(ic, bx + 13, 136)}
              <text x="${bx + 53}" y="148" text-anchor="middle" fill="#F2F0EC" font-family="${FONT}" font-size="11.5" font-weight="600">${lbl}</text>
            </g>`,
          )
          .join("")}

        <!-- Floating Frosted Filter Drawer -->
        <g>
          ${glassPanel(836, 574, 524, 46, 15, { dark: true, soft: true })}
          ${["原图", "清新", "胶片", "暖阳", "冷蓝", "黑白"]
            .map((f, idx) => glossyButton(848 + idx * 84, 583, 76, 28, f, idx === 1 ? "primary" : "dark", { r: 14, fontSize: 11.5 }))
            .join("")}
        </g>

        <!-- Bottom Machined Shutter Deck -->
        <rect x="810" y="636" width="576" height="146" fill="url(#glassDarkFill)" />
        <line x1="810" y1="636" x2="1386" y2="636" stroke="#FFFFFF" stroke-opacity="0.20" />
        <text x="1028" y="666" text-anchor="middle" fill="#9AA2AC" font-family="${FONT}" font-size="12">拍照</text>
        <text x="1098" y="666" text-anchor="middle" fill="#FAF8F5" font-family="${FONT}" font-size="13" font-weight="700">自拍</text>
        <circle cx="1098" cy="674" r="2.2" fill="#BDA0A3" />
        <text x="1168" y="666" text-anchor="middle" fill="#9AA2AC" font-family="${FONT}" font-size="12">合影</text>

        <!-- Photo Print Thumbnail -->
        <g filter="url(#iconShadow)">
          <rect x="862" y="694" width="54" height="54" rx="12" fill="url(#btnPorcelain)" stroke="#A8A29A" stroke-width="1.2" />
          <rect x="868" y="700" width="42" height="42" rx="7" fill="#6D7D8C" />
          <polygon points="868,742 886,722 900,736 910,726 910,742" fill="#4C5A66" />
        </g>

        <!-- Tactile Multi-Ring Shutter Button -->
        <g filter="url(#glassShadow)">
          <circle cx="1098" cy="721" r="35" fill="url(#metalPewter)" stroke="#23282E" stroke-width="1.2" />
          <circle cx="1098" cy="721" r="29" fill="#2A3038" />
          <circle cx="1098" cy="721" r="25" fill="url(#btnPorcelain)" stroke="#FFFFFF" stroke-width="1.2" />
          <ellipse cx="1098" cy="710" rx="16" ry="7.5" fill="#FFFFFF" fill-opacity="0.58" />
        </g>

        <!-- Flip Camera Button -->
        ${glossyButton(1284, 697, 48, 48, "⇄", "dark", { r: 24, fontSize: 18 })}
      </g>
    </g>
`,
);

// ============================================================================
// 04 / Morandi Aero 90° Room Decoration Grid Editor
// ============================================================================
const svg04DecorEditor = wrapSvg(
  "04_Morandi_Decor_Editor",
  `
    ${morandiBackdrop("dark")}

    <!-- 90° Top-Down Architectural Floorplan Room -->
    <g id="Room_Grid_90deg" filter="url(#glassShadow)">
      <!-- Thick Architectural Wall Bezel -->
      <rect x="268" y="122" width="904" height="564" rx="14" fill="#5A5652" stroke="#85817C" stroke-width="2" />
      <!-- Muted Warm Walnut Wood Floor -->
      <rect x="282" y="136" width="876" height="536" rx="6" fill="#6F6051" />
      <!-- Subtle 0.5m Slate Grid -->
      ${Array.from({ length: 15 }, (_, i) => `<line x1="${337 + i * 55}" y1="136" x2="${337 + i * 55}" y2="672" stroke="#D2DCE4" stroke-opacity="0.22" />`).join("")}
      ${Array.from({ length: 9 }, (_, i) => `<line x1="282" y1="${190 + i * 54}" x2="1158" y2="${190 + i * 54}" stroke="#D2DCE4" stroke-opacity="0.22" />`).join("")}

      <!-- Muted Terracotta Doorway No-Build Zone -->
      <rect x="284" y="564" width="108" height="106" fill="#A66A66" fill-opacity="0.34" stroke="#C48985" stroke-width="1.5" stroke-dasharray="5 4" />
      <text x="338" y="621" text-anchor="middle" fill="#F0D8D6" font-family="${FONT}" font-size="11.5" font-weight="600">禁放区</text>

      <!-- Placed Chalkboard & Podium (Top-down tactile render) -->
      <g filter="url(#softShadow)">
        <rect x="447" y="190" width="220" height="108" rx="6" fill="#3B5047" stroke="#B7A387" stroke-width="3.5" />
        <rect x="462" y="210" width="190" height="68" rx="3" fill="#2E433B" />
        <text x="557" y="249" text-anchor="middle" fill="#DCE4E0" font-family="${FONT}" font-size="12" font-weight="600">黑板与讲台</text>
      </g>

      <!-- Sage-Mist Translucent Valid Ghost Preview -->
      <g>
        <rect x="722" y="352" width="165" height="108" rx="9" fill="#7C8F83" fill-opacity="0.36" stroke="#B2C7BA" stroke-width="2" stroke-dasharray="6 4" />
        <rect x="734" y="364" width="141" height="84" rx="6" fill="#FAF8F5" fill-opacity="0.14" />
        <text x="804" y="410" text-anchor="middle" fill="#EDF3EF" font-family="${FONT}" font-size="12.5" font-weight="700">四人桌</text>
      </g>
    </g>

    <!-- Top Floating Aero Glass Toolbar (Concise, zero emojis) -->
    <g id="Decor_TopBar">
      ${glassPanel(24, 18, 1392, 62, 16)}
      <rect x="40" y="30" width="38" height="38" rx="10" fill="url(#btnPorcelain)" stroke="#BAB4AB" />
      <g transform="translate(44, 34) scale(0.75)">${ICONS.furniture("table4", 0, 0)}</g>
      <text x="90" y="55" fill="${M.ink}" font-family="${FONT}" font-size="16" font-weight="700">1F 一年A班</text>
      <circle cx="198" cy="49" r="4.5" fill="#B89E7A" />
      <text x="210" y="54" fill="${M.inkSub}" font-family="${FONT}" font-size="12" font-weight="600">未保存</text>
      <rect x="266" y="36" width="68" height="26" rx="13" fill="#E3E6EA" stroke="#B7BFC8" />
      <text x="300" y="53" text-anchor="middle" fill="${M.inkSub}" font-family="${MONO}" font-size="11.5" font-weight="700">14 件</text>

      <!-- Action Buttons -->
      ${glossyButton(898, 31, 96, 36, "旋转", "porcelain", { r: 10, fontSize: 12.5, textX: 932 })}
      ${tactileKeycap(964, 39, 22, 19, "R")}

      ${glossyButton(1004, 31, 96, 36, "删除", "porcelain", { r: 10, fontSize: 12.5, textX: 1038, textColor: M.terraLo })}
      ${tactileKeycap(1070, 39, 22, 19, "X")}

      ${glossyButton(1110, 31, 78, 36, "清空", "porcelain", { r: 10, fontSize: 12.5 })}

      ${glossyButton(1198, 31, 102, 36, "保存", "primary", { r: 10, fontSize: 12.5, textX: 1236 })}
      ${tactileKeycap(1268, 39, 22, 19, "S")}

      ${glossyButton(1310, 31, 88, 36, "退出", "porcelain", { r: 10, fontSize: 12.5 })}
    </g>

    <!-- Bottom Floating Aero Glass Furniture Dock (Bespoke Vector Previews, Zero Tutorial Clutter) -->
    <g id="Decor_Bottom_Dock">
      ${glassPanel(24, 718, 1392, 162, 18)}
      ${["全部", "桌椅", "柜架", "教学", "桌面", "乐器"]
        .map((cat, i) => glossyButton(44 + i * 76, 732, 66, 28, cat, i === 0 ? "primary" : "porcelain", { r: 14, fontSize: 11.5 }))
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
          return `<g id="Decor_Card_${idx + 1}">
            <rect x="${x}" y="772" width="124" height="94" rx="13" fill="${sel ? "url(#btnFogBlue)" : "url(#glassCardFill)"}" stroke="${sel ? "#4B5C6B" : "#BAB4AB"}" stroke-width="${sel ? 1.5 : 1}" filter="url(#btnShadow)" />
            <rect x="${x + 1.5}" y="773.5" width="121" height="40" rx="11" fill="url(#glossCap)" />
            ${sel ? `<circle cx="${x + 62}" cy="800" r="22" fill="#FFFFFF" fill-opacity="0.22" />` : ""}
            ${ICONS.furniture(key, x + 42, 782)}
            <text x="${x + 62}" y="838" text-anchor="middle" fill="${sel ? "#FAF9F6" : M.ink}" font-family="${FONT}" font-size="12" font-weight="600">${name}</text>
            <text x="${x + 62}" y="855" text-anchor="middle" fill="${sel ? "#D6E0E8" : M.inkMute}" font-family="${MONO}" font-size="10">${dim}</text>
          </g>`;
        })
        .join("")}
    </g>
`,
);

// ============================================================================
// 05 / Interactive Modals: Guestbook + Gomoku + Observatory Weather Terminal
// ============================================================================
const svg05InteractiveModals = wrapSvg(
  "05_Morandi_Interactive_Modals",
  `
    ${morandiBackdrop("light")}
    <text x="42" y="42" fill="${M.inkMute}" font-family="${MONO}" font-size="11.5" font-weight="700" letter-spacing="2">05  CLASSROOM  &amp;  OBSERVATORY  MODALS</text>

    <!-- Panel A: Guestbook (Top-Left) -->
    <g id="Modal_Guestbook">
      ${glassPanel(42, 62, 666, 396, 18)}
      <path d="M42 80 Q42 62 60 62 H690 Q708 62 708 80 V118 H42 Z" fill="url(#glassHeaderFill)" />
      <line x1="42" y1="118" x2="708" y2="118" stroke="#B6B0A7" stroke-opacity="0.7" />
      ${ICONS.book(60, 77, 26)}
      <text x="96" y="96" fill="${M.ink}" font-family="${FONT}" font-size="15" font-weight="700">一年A班 · 留言本</text>
      ${glossyButton(432, 76, 76, 30, "新留言", "primary", { r: 9, fontSize: 11.5 })}
      ${glossyButton(516, 76, 68, 30, "历史", "porcelain", { r: 9, fontSize: 11.5 })}
      ${glossyButton(592, 76, 96, 30, "保存", "sage", { r: 9, fontSize: 11.5, textX: 628 })}
      ${tactileKeycap(660, 81, 20, 19, "S")}

      <!-- Open Bound Notebook Spread (Self-explanatory, no redundant page captions) -->
      <g filter="url(#softShadow)">
        <rect x="64" y="134" width="622" height="304" rx="10" fill="#F8F5EE" stroke="#BEB7AC" stroke-width="1" />
        <!-- Center Spine Shading -->
        <defs>
          <linearGradient id="spineShade" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#000000" stop-opacity="0.0" />
            <stop offset="48%" stop-color="#302B26" stop-opacity="0.14" />
            <stop offset="52%" stop-color="#302B26" stop-opacity="0.14" />
            <stop offset="100%" stop-color="#000000" stop-opacity="0.0" />
          </linearGradient>
        </defs>
        <rect x="357" y="134" width="36" height="304" fill="url(#spineShade)" />
        <line x1="375" y1="134" x2="375" y2="438" stroke="#B9B2A7" />

        <!-- Left Ruled Writing Page -->
        ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<line x1="88" y1="${178 + i * 34}" x2="348" y2="${178 + i * 34}" stroke="#E3DDD2" />`).join("")}
        <text x="92" y="170" fill="${M.ink}" font-family="${FONT}" font-size="13.5">放学后在教室下了两盘五子棋，</text>
        <text x="92" y="204" fill="${M.ink}" font-family="${FONT}" font-size="13.5">晚上去天文台穹顶看到了猎户座。</text>
        <text x="92" y="416" fill="${M.inkMute}" font-family="${MONO}" font-size="11">12/21 · 小林 美园</text>

        <!-- Right Sketch Page -->
        <path d="M424 270 Q494 192 544 260 T644 238" stroke="#6E8090" stroke-width="3.2" fill="none" stroke-linecap="round" />
        <circle cx="534" cy="306" r="34" stroke="#A38588" stroke-width="2.4" fill="none" />
        <path d="M466 344 Q520 320 578 352" stroke="#7C8F83" stroke-width="2.2" fill="none" stroke-linecap="round" />
        <!-- Glossy Morandi Ink Beads -->
        ${["#363C44", "#A66A66", "#6E8090", "#7C8F83"]
          .map(
            (col, idx) => `<g>
              <circle cx="${412 + idx * 26}" cy="414" r="8.5" fill="${col}" stroke="#FFFFFF" stroke-width="1.5" />
              <ellipse cx="${410 + idx * 26}" cy="411" rx="3" ry="1.6" fill="#FFFFFF" fill-opacity="0.45" />
            </g>`,
          )
          .join("")}
        ${glossyButton(576, 400, 44, 24, "撤销", "porcelain", { r: 7, fontSize: 10.5 })}
        ${glossyButton(626, 400, 44, 24, "清空", "porcelain", { r: 7, fontSize: 10.5 })}
      </g>
    </g>

    <!-- Panel B: 15x15 Gomoku (Top-Right) -->
    <g id="Modal_Gomoku">
      ${glassPanel(732, 62, 666, 396, 18)}
      <path d="M732 80 Q732 62 750 62 H1380 Q1398 62 1398 80 V118 H732 Z" fill="url(#glassHeaderFill)" />
      <line x1="732" y1="118" x2="1398" y2="118" stroke="#B6B0A7" stroke-opacity="0.7" />
      ${ICONS.gomoku(750, 77, 26)}
      <text x="786" y="96" fill="${M.ink}" font-family="${FONT}" font-size="15" font-weight="700">五子棋</text>
      ${glossyButton(1166, 76, 72, 30, "人机", "primary", { r: 9, fontSize: 11.5 })}
      ${glossyButton(1246, 76, 72, 30, "联机", "porcelain", { r: 9, fontSize: 11.5 })}
      ${glossyButton(1344, 76, 34, 30, "✕", "porcelain", { r: 9, fontSize: 12 })}

      <!-- Muted Walnut Board + Volumetric 3D Stones -->
      <g filter="url(#softShadow)">
        <rect x="758" y="136" width="304" height="304" rx="10" fill="url(#woodWalnut)" stroke="#8F7A5E" stroke-width="1.6" />
        ${Array.from({ length: 11 }, (_, i) => `<line x1="${778 + i * 26.4}" y1="156" x2="${778 + i * 26.4}" y2="420" stroke="#6B583E" stroke-opacity="0.58" />`).join("")}
        ${Array.from({ length: 11 }, (_, i) => `<line x1="778" y1="${156 + i * 26.4}" x2="1042" y2="${156 + i * 26.4}" stroke="#6B583E" stroke-opacity="0.58" />`).join("")}
        <circle cx="910" cy="288" r="10.5" fill="url(#stoneBlack)" filter="url(#iconShadow)" />
        <circle cx="936.4" cy="288" r="10.5" fill="url(#stoneWhite)" stroke="#B8B2A7" stroke-width="0.7" filter="url(#iconShadow)" />
        <circle cx="910" cy="261.6" r="10.5" fill="url(#stoneBlack)" filter="url(#iconShadow)" />
        <circle cx="883.6" cy="261.6" r="10.5" fill="url(#stoneWhite)" stroke="#B8B2A7" stroke-width="0.7" filter="url(#iconShadow)" />
        <circle cx="910" cy="314.4" r="10.5" fill="url(#stoneBlack)" stroke="#C6918D" stroke-width="2" filter="url(#iconShadow)" />
      </g>

      <!-- Right Frosted Controls -->
      ${glassPanel(1088, 136, 286, 304, 14, { shadow: false, elevated: true })}
      <circle cx="1122" cy="172" r="9.5" fill="url(#stoneBlack)" filter="url(#iconShadow)" />
      <text x="1142" y="177" fill="${M.ink}" font-family="${FONT}" font-size="14" font-weight="700">黑方回合</text>
      <line x1="1108" y1="196" x2="1354" y2="196" stroke="#C8C2B9" />
      ${glossyButton(1108, 214, 118, 38, "执黑先手", "primary", { r: 10, fontSize: 12.5 })}
      ${glossyButton(1236, 214, 118, 38, "执白后手", "porcelain", { r: 10, fontSize: 12.5 })}
      ${glossyButton(1108, 268, 246, 38, "悔棋", "porcelain", { r: 10, fontSize: 12.5 })}
      ${glossyButton(1108, 318, 246, 38, "重新开局", "porcelain", { r: 10, fontSize: 12.5 })}
    </g>

    <!-- Panel C: Observatory Weather & Astronomy Terminal (Bottom Full Width) -->
    <g id="Modal_Observatory">
      ${glassPanel(42, 480, 1356, 396, 20)}
      <path d="M42 500 Q42 480 62 480 H1378 Q1398 480 1398 500 V542 H42 Z" fill="url(#glassHeaderFill)" />
      <line x1="42" y1="542" x2="1398" y2="542" stroke="#B6B0A7" stroke-opacity="0.7" />
      ${ICONS.telescope(64, 496, 30)}
      <text x="104" y="514" fill="${M.ink}" font-family="${FONT}" font-size="16" font-weight="700">女川町观测终端</text>
      <text x="236" y="514" fill="${M.inkMute}" font-family="${MONO}" font-size="11.5">38.5°N · 141.5°E · JST</text>
      ${glossyButton(1196, 496, 82, 32, "刷新", "porcelain", { r: 9, fontSize: 12 })}
      ${glossyButton(1288, 496, 86, 32, "退出", "porcelain", { r: 9, fontSize: 12 })}

      <!-- Live Weather + Astro Telemetry Row (Compact numeric design) -->
      ${glassPanel(66, 560, 646, 108, 14, { soft: true, elevated: true })}
      ${ICONS.weather("partly", 86, 582, 64)}
      <text x="166" y="608" fill="${M.ink}" font-family="${FONT}" font-size="28" font-weight="700">4.8°C</text>
      <text x="254" y="608" fill="${M.inkSub}" font-family="${FONT}" font-size="15" font-weight="600">多云</text>
      ${[
        ["云量", "52%", 114],
        ["湿度", "64%", 114],
        ["风速", "14.2 km/h", 142],
        ["降水", "0 mm", 116],
      ]
        .map(([k, v, w], i) => {
          const offsets = [0, 124, 248, 400];
          const cx = 166 + offsets[i];
          return `<g>
            <rect x="${cx}" y="624" width="${w}" height="28" rx="8" fill="#EAE6DF" stroke="#CBC5BC" />
            <text x="${cx + 10}" y="642" fill="${M.inkMute}" font-family="${FONT}" font-size="11">${k}</text>
            <text x="${cx + w - 10}" y="642" text-anchor="end" fill="${M.ink}" font-family="${MONO}" font-size="11.5" font-weight="700">${v}</text>
          </g>`;
        })
        .join("")}

      ${glassPanel(730, 560, 644, 108, 14, { soft: true, elevated: true })}
      <!-- Subtle Circular Astrolabe Medallion -->
      <circle cx="776" cy="614" r="28" fill="url(#btnFogBlue)" stroke="#4C5D6C" stroke-width="1" />
      <circle cx="776" cy="614" r="20" stroke="#DCE5EC" stroke-opacity="0.55" stroke-dasharray="3 3" />
      <circle cx="770" cy="606" r="2.2" fill="#FAF8F5" /><circle cx="786" cy="612" r="1.8" fill="#FAF8F5" /><circle cx="778" cy="624" r="1.6" fill="#E8D3B0" />
      <line x1="770" y1="606" x2="786" y2="612" stroke="#FFFFFF" stroke-opacity="0.45" />
      <line x1="786" y1="612" x2="778" y2="624" stroke="#FFFFFF" stroke-opacity="0.45" />

      <text x="822" y="594" fill="${M.inkMute}" font-family="${MONO}" font-size="11.5">LST <tspan fill="${M.ink}" font-weight="700">06:14</tspan>    太阳高度 <tspan fill="${M.ink}" font-weight="700">-72.4°</tspan>    北极星 <tspan fill="${M.ink}" font-weight="700">38.5°</tspan></text>
      ${["猎户座", "金牛座", "御夫座", "双子座", "仙后座"]
        .map(
          (c, i) => `<g>
            <rect x="${822 + i * 102}" y="616" width="92" height="30" rx="15" fill="${i === 0 ? "url(#btnFogBlue)" : "#EAE6DF"}" stroke="${i === 0 ? "#4C5D6C" : "#C6C0B7"}" />
            <text x="${868 + i * 102}" y="635" text-anchor="middle" fill="${i === 0 ? "#FAF9F6" : M.inkSub}" font-family="${FONT}" font-size="12" font-weight="600">${c}</text>
          </g>`,
        )
        .join("")}

      <!-- 7-Day Forecast Frosted Cards -->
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
            ${glassPanel(x, 686, 175, 168, 15, { soft: true, elevated: true })}
            ${isToday ? `<rect x="${x + 1}" y="687" width="173" height="166" rx="14" fill="url(#btnFogBlue)" fill-opacity="0.16" stroke="#6E8090" stroke-width="1.6" />` : ""}
            <text x="${x + 87.5}" y="712" text-anchor="middle" fill="${isToday ? M.fogBlueLo : M.inkSub}" font-family="${FONT}" font-size="12" font-weight="700">${day}  <tspan font-family="${MONO}" font-weight="500">${dt}</tspan></text>
            ${ICONS.weather(wt, x + 65, 724, 46)}
            <text x="${x + 87.5}" y="794" text-anchor="middle" fill="${M.ink}" font-family="${FONT}" font-size="13" font-weight="600">${cond}</text>
            <text x="${x + 87.5}" y="818" text-anchor="middle" fill="${M.ink}" font-family="${MONO}" font-size="13.5" font-weight="700">${tmp}</text>
            <text x="${x + 87.5}" y="840" text-anchor="middle" fill="${M.inkMute}" font-family="${MONO}" font-size="10">06:44 — 16:22</text>
          </g>`;
        })
        .join("")}
    </g>
`,
);

// ============================================================================
// 06 / Morandi Aero Blackboard + 2F Broadcast Radio + 3D Upright Piano Stage
// ============================================================================
const svg06InstrumentsBlackboard = wrapSvg(
  "06_Morandi_Instruments_Blackboard",
  `
    ${morandiBackdrop("dark")}
    <text x="48" y="42" fill="#A5ADB6" font-family="${MONO}" font-size="11.5" font-weight="700" letter-spacing="2">06  BLACKBOARD  ·  BROADCAST  ·  PIANO</text>

    <!-- Top-Left: Classroom Blackboard -->
    <g id="Modal_Blackboard">
      ${glassPanel(48, 62, 660, 376, 18)}
      <path d="M48 80 Q48 62 66 62 H690 Q708 62 708 80 V116 H48 Z" fill="url(#glassHeaderFill)" />
      <line x1="48" y1="116" x2="708" y2="116" stroke="#B6B0A7" stroke-opacity="0.7" />
      ${ICONS.chalkboard(66, 76, 26)}
      <text x="102" y="95" fill="${M.ink}" font-family="${FONT}" font-size="15" font-weight="700">一年A班 · 黑板</text>
      ${glossyButton(516, 75, 86, 30, "保存上墙", "primary", { r: 9, fontSize: 12 })}
      ${glossyButton(612, 75, 76, 30, "关闭", "porcelain", { r: 9, fontSize: 12 })}

      <!-- Beveled Wooden Chalkboard Frame -->
      <g filter="url(#softShadow)">
        <rect x="70" y="132" width="616" height="248" rx="10" fill="url(#woodWalnut)" stroke="#7F6A4F" stroke-width="1.5" />
        <rect x="82" y="144" width="592" height="224" rx="4" fill="${M.chalkboard}" />
        <text x="114" y="196" fill="#ECEFE9" font-family="${FONT}" font-size="18" letter-spacing="0.5">值日生：小林 美园 · 上条 依瀬</text>
        <text x="114" y="234" fill="#E3D2AF" font-family="${FONT}" font-size="15">放学后轻音部排练</text>
        <path d="M454 226 Q506 176 558 232 T634 216" stroke="#D3B1B3" stroke-width="2.8" fill="none" stroke-linecap="round" />
      </g>

      <!-- Physical Chalk Tray & 4 Morandi Chalk Sticks + Eraser -->
      <rect x="70" y="394" width="224" height="26" rx="8" fill="#E8E4DC" stroke="#BEB8AE" />
      ${["#F2F0EB", "#DFC9A4", "#C9A6A8", "#A5B7C5"]
        .map(
          (col, idx) => `<g>
            <rect x="${86 + idx * 46}" y="401" width="34" height="12" rx="6" fill="${col}" stroke="#8E8A84" stroke-width="0.8" />
            <line x1="${92 + idx * 46}" y1="404.5" x2="${114 + idx * 46}" y2="404.5" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="1.2" />
          </g>`,
        )
        .join("")}
      <!-- Tactile Felt Blackboard Eraser -->
      <g filter="url(#iconShadow)">
        <rect x="614" y="393" width="72" height="28" rx="6" fill="url(#woodWalnut)" stroke="#7F6A4F" stroke-width="1" />
        <rect x="614" y="411" width="72" height="10" rx="3" fill="#4C5258" />
      </g>
    </g>

    <!-- Top-Right: 2F Broadcast Room Radio -->
    <g id="Modal_Radio">
      ${glassPanel(734, 62, 658, 376, 18)}
      <path d="M734 80 Q734 62 752 62 H1374 Q1392 62 1392 80 V116 H734 Z" fill="url(#glassHeaderFill)" />
      <line x1="734" y1="116" x2="1392" y2="116" stroke="#B6B0A7" stroke-opacity="0.7" />
      ${ICONS.radio(754, 76, 26)}
      <text x="790" y="95" fill="${M.ink}" font-family="${FONT}" font-size="15" font-weight="700">2F 放送室</text>
      <!-- Subtle Sage Live Indicator -->
      <rect x="1282" y="77" width="88" height="26" rx="13" fill="#E3EAE5" stroke="#9CB0A3" />
      <circle cx="1298" cy="90" r="4" fill="url(#btnSage)" />
      <text x="1310" y="94" fill="#4C6054" font-family="${FONT}" font-size="11.5" font-weight="600">放送中</text>

      ${[
        ["01", "Chime &amp; Sakura Breeze", "清晨钟声", true],
        ["02", "Washi Sunlight Waltz", "午后教室", false],
        ["03", "Onagawa Harbor Sunset", "放学夕阳", false],
        ["04", "Nocturne Under Polaris", "星夜天文台", false],
        ["05", "Lo-Fi Campus Beats", "轻音部排练", false],
      ]
        .map(([num, title, sub, playing], i) => {
          const ry = 136 + i * 56;
          return `<g>
            ${glassPanel(756, ry, 614, 46, 12, { shadow: false, elevated: true })}
            ${playing ? `<rect x="757" y="${ry + 1}" width="612" height="44" rx="11" fill="url(#btnFogBlue)" fill-opacity="0.16" stroke="#6E8090" stroke-width="1.3" />` : ""}
            <rect x="770" y="${ry + 10}" width="32" height="26" rx="7" fill="${playing ? "url(#btnFogBlue)" : "#E6E2DA"}" />
            <text x="786" y="${ry + 27}" text-anchor="middle" fill="${playing ? "#FAF9F6" : M.inkSub}" font-family="${MONO}" font-size="11.5" font-weight="700">${num}</text>
            <text x="818" y="${ry + 28}" fill="${M.ink}" font-family="${FONT}" font-size="13.5" font-weight="${playing ? 700 : 600}">${sub}</text>
            <text x="924" y="${ry + 28}" fill="${M.inkMute}" font-family="${FONT}" font-size="12">${title}</text>
            ${playing ? `<rect x="1318" y="${ry + 16}" width="3.5" height="14" rx="1.5" fill="#6E8090" /><rect x="1325" y="${ry + 11}" width="3.5" height="19" rx="1.5" fill="#6E8090" /><rect x="1332" y="${ry + 18}" width="3.5" height="12" rx="1.5" fill="#6E8090" />` : `<polygon points="1324,${ry + 16} 1324,${ry + 30} 1335,${ry + 23}" fill="#9AA2AB" />`}
          </g>`;
        })
        .join("")}
    </g>

    <!-- Bottom Full-Width: Skeuomorphic Upright Piano Stage -->
    <g id="Piano_Stage">
      ${glassPanel(48, 462, 1344, 404, 20, { dark: true })}
      <!-- Top Smoked Control Strip -->
      <path d="M48 482 Q48 462 68 462 H1372 Q1392 462 1392 482 V524 H48 Z" fill="#2A3038" fill-opacity="0.65" />
      <line x1="48" y1="524" x2="1392" y2="524" stroke="#FFFFFF" stroke-opacity="0.14" />
      ${ICONS.piano(72, 480, 26)}
      <text x="108" y="499" fill="${M.inkLight}" font-family="${FONT}" font-size="15.5" font-weight="700">立式钢琴</text>

      <!-- Tactile Metallic Volume Slider -->
      <text x="1006" y="498" fill="${M.inkLightSub}" font-family="${MONO}" font-size="12">72%</text>
      <rect x="1048" y="490" width="140" height="8" rx="4" fill="#20252C" stroke="#535C66" stroke-width="0.8" />
      <rect x="1048" y="490" width="100" height="8" rx="4" fill="url(#btnFogBlue)" />
      <circle cx="1148" cy="494" r="9.5" fill="url(#btnPorcelain)" stroke="#5A636D" stroke-width="1" filter="url(#iconShadow)" />

      ${glossyButton(1234, 478, 134, 32, "退出", "dark", { r: 9, fontSize: 12, textX: 1274 })}
      ${tactileKeycap(1312, 484, 38, 19, "ESC", true)}

      <!-- Piano Chassis Felt Strip (Ash-Rose Felt Trim) -->
      <rect x="82" y="544" width="1276" height="10" rx="3" fill="#7D5C60" />

      <!-- 15 Ivory White Keys with Realistic Bevel & Pressed Glow -->
      <g id="Piano_White_Keys">
        ${["C4/Z", "D4/X", "E4/C", "F4/V", "G4/B", "A4/N", "B4/M", "C5/Q", "D5/W", "E5/E", "F5/R", "G5/T", "A5/Y", "B5/U", "C6/I"]
          .map((lbl, idx) => {
            const [note, key] = lbl.split("/");
            const x = 84 + idx * 85;
            const pressed = idx === 4 || idx === 7;
            return `<g>
              <rect x="${x}" y="554" width="81" height="284" rx="7" fill="${pressed ? "url(#ivoryKeyPressed)" : "url(#ivoryKey)"}" stroke="${pressed ? "#586B7C" : "#9FA4AA"}" stroke-width="${pressed ? 1.6 : 1}" filter="url(#softShadow)" />
              <line x1="${x + 2}" y1="556" x2="${x + 2}" y2="834" stroke="#FFFFFF" stroke-opacity="0.7" />
              <text x="${x + 40.5}" y="778" text-anchor="middle" fill="${pressed ? "#3D5060" : M.inkMute}" font-family="${MONO}" font-size="11.5" font-weight="600">${note}</text>
              ${tactileKeycap(x + 24, 794, 33, 24, key)}
            </g>`;
          })
          .join("")}
      </g>

      <!-- 10 Volumetric 3D Ebony Black Keys -->
      <g id="Piano_Black_Keys">
        ${[0, 1, 3, 4, 5, 7, 8, 10, 11, 12]
          .map((afterWhiteIdx) => {
            const bx = 84 + afterWhiteIdx * 85 + 56;
            return `<g filter="url(#iconShadow)">
              <rect x="${bx}" y="554" width="52" height="170" rx="6" fill="url(#ebonyKey)" stroke="#181C21" stroke-width="1.2" />
              <rect x="${bx + 6}" y="558" width="40" height="152" rx="3" fill="#323840" />
              <rect x="${bx + 8}" y="560" width="36" height="32" rx="2" fill="url(#glossCap)" fill-opacity="0.45" />
            </g>`;
          })
          .join("")}
      </g>
    </g>
`,
);

// ============================================================================
// 07 / Web Portal: Frosted Navbar + BBS + Contacts & DM
// ============================================================================
const svg07PortalBbsContacts = wrapSvg(
  "07_Morandi_Portal_BBS",
  `
    ${morandiBackdrop("light")}

    <!-- Shared Frosted Aero Glass Top Navigation Bar -->
    <g id="Portal_Navbar">
      <rect x="0" y="0" width="1440" height="66" fill="url(#glassHeaderFill)" />
      <line x1="0" y1="66" x2="1440" y2="66" stroke="#A7ACB3" stroke-opacity="0.65" />
      <line x1="0" y1="67" x2="1440" y2="67" stroke="#FFFFFF" stroke-opacity="0.75" />

      ${ICONS.crest(28, 15, 36)}
      <text x="76" y="40" fill="${M.ink}" font-family="${SERIF}" font-size="20" font-weight="700">千歳桜学園</text>

      ${[
        ["BBS", true],
        ["个人档案", false],
        ["通讯录", false],
        ["VR资源", false],
        ["控制台", false],
      ]
        .map(([lbl, active], i) => {
          const x = 224 + i * 102;
          return active
            ? glossyButton(x, 16, 90, 34, lbl, "primary", { r: 10, fontSize: 13 })
            : `<text x="${x + 45}" y="38" text-anchor="middle" fill="${M.inkSub}" font-family="${FONT}" font-size="13" font-weight="600">${lbl}</text>`;
        })
        .join("")}

      <text x="1238" y="38" text-anchor="end" fill="${M.inkSub}" font-family="${FONT}" font-size="13" font-weight="600">管理员</text>
      ${glossyButton(1258, 18, 36, 30, "◐", "porcelain", { r: 9, fontSize: 13 })}
      ${glossyButton(1304, 18, 86, 30, "退出", "porcelain", { r: 9, fontSize: 12 })}
    </g>

    <!-- Left Half: Frosted Glass Campus BBS -->
    <g id="Portal_BBS">
      ${glassPanel(36, 92, 764, 774, 18)}
      <path d="M36 110 Q36 92 54 92 H782 Q800 92 800 110 V150 H36 Z" fill="url(#glassHeaderFill)" />
      <line x1="36" y1="150" x2="800" y2="150" stroke="#BDB8AF" stroke-opacity="0.65" />

      ${["全部", "日常", "相册", "公告", "精选"]
        .map((t, i) =>
          glossyButton(54 + i * 86, 106, 76, 30, t, i === 0 ? "primary" : "porcelain", {
            r: 15,
            fontSize: 12,
            textX: i === 4 ? 54 + i * 86 + 46 : undefined,
            iconSvg: i === 4 ? ICONS.star(54 + i * 86 + 12, 115, "#A38588") : "",
          }),
        )
        .join("")}
      ${glossyButton(694, 105, 86, 32, "+ 发帖", "primary", { r: 10, fontSize: 12.5 })}

      <!-- Glass-Layered Forum Rows -->
      ${[
        ["置顶", "rose", "欢迎来到「千岁樱学园」校内 BBS", "管理员 · 12/21", "14", true],
        ["相册", "sage", "天文台 4F 穹顶观星夜景实拍", "匿名同学 · 23:20", "8", false],
        ["日常", "primary", "第一体育馆新建玻璃连廊打卡", "好友A · 22:45", "6", false],
        ["日常", "primary", "轻音部新摆了钢琴与架子鼓", "好友B · 21:10", "11", false],
        ["相册", "sage", "中庭花坛长椅合影留念", "管理员 · 19:30", "5", false],
        ["日常", "primary", "天文社周末观星记录整理", "好友C · 18:05", "9", false],
        ["公告", "rose", "二楼图书馆自习室开放时段更新", "管理员 · 12/20", "4", false],
      ]
        .map(([tag, variant, title, meta, rep, pinned], idx) => {
          const y = 166 + idx * 78;
          return `<g>
            ${glassPanel(54, y, 728, 66, 13, { shadow: false, elevated: true })}
            ${pinned ? `<rect x="55" y="${y + 1}" width="726" height="64" rx="12" fill="#A38588" fill-opacity="0.08" stroke="#A38588" stroke-opacity="0.45" />` : ""}
            ${glossyButton(70, y + 20, 48, 24, tag, variant, { r: 12, fontSize: 10.5 })}
            <text x="132" y="${y + 30}" fill="${M.ink}" font-family="${FONT}" font-size="14" font-weight="600">${title}</text>
            <text x="132" y="${y + 50}" fill="${M.inkMute}" font-family="${FONT}" font-size="11.5">${meta}</text>
            ${ICONS.reply(720, y + 26)}
            <text x="742" y="${y + 38}" fill="${M.inkSub}" font-family="${MONO}" font-size="12" font-weight="700">${rep}</text>
          </g>`;
        })
        .join("")}

      <!-- Subtle Pagination Bar -->
      ${glossyButton(338, 816, 34, 28, "‹", "porcelain", { r: 8, fontSize: 14 })}
      <text x="418" y="834" text-anchor="middle" fill="${M.inkSub}" font-family="${MONO}" font-size="12" font-weight="700">1 / 3</text>
      ${glossyButton(464, 816, 34, 28, "›", "porcelain", { r: 8, fontSize: 14 })}
    </g>

    <!-- Right Half: Contacts & Real-Time Private Chat -->
    <g id="Portal_Contacts">
      ${glassPanel(824, 92, 580, 774, 18)}
      <!-- Left Roster Column -->
      <path d="M824 110 Q824 92 842 92 H1038 V866 H842 Q824 866 824 848 Z" fill="#E6E1D9" fill-opacity="0.58" />
      <line x1="1038" y1="92" x2="1038" y2="866" stroke="#B6B0A7" stroke-opacity="0.7" />
      <text x="844" y="128" fill="${M.ink}" font-family="${FONT}" font-size="14" font-weight="700">通讯录</text>
      <circle cx="988" cy="123" r="4" fill="url(#btnSage)" />
      <text x="998" y="127" fill="${M.inkMute}" font-family="${MONO}" font-size="11">2 在线</text>

      ${[
        ["好友A", "上条 依瀬", true, true],
        ["好友B", "樱羽 星希", true, false],
        ["好友C", "神谷 缘津", false, false],
      ]
        .map(([nick, ch, on, sel], idx) => {
          const y = 148 + idx * 70;
          return `<g>
            <rect x="838" y="${y}" width="186" height="58" rx="12" fill="${sel ? "url(#btnFogBlue)" : "url(#glassCardFill)"}" fill-opacity="${sel ? 0.16 : 0.85}" stroke="${sel ? "#6E8090" : "#C5BFB6"}" stroke-width="${sel ? 1.4 : 1}" />
            <circle cx="862" cy="${y + 29}" r="14" fill="url(#btnPorcelain)" stroke="#9DA4AC" />
            <text x="862" y="${y + 33}" text-anchor="middle" fill="${M.inkSub}" font-family="${FONT}" font-size="11" font-weight="700">${nick.slice(-1)}</text>
            <circle cx="873" cy="${y + 39}" r="4.2" fill="${on ? "url(#btnSage)" : "#A8A29B"}" stroke="#FFFFFF" stroke-width="1.2" />
            <text x="886" y="${y + 26}" fill="${M.ink}" font-family="${FONT}" font-size="13" font-weight="600">${nick}</text>
            <text x="886" y="${y + 44}" fill="${M.inkMute}" font-family="${FONT}" font-size="11">${ch}</text>
          </g>`;
        })
        .join("")}

      <!-- Right DM Thread -->
      <text x="1060" y="128" fill="${M.ink}" font-family="${FONT}" font-size="15" font-weight="700">好友A</text>
      <text x="1110" y="128" fill="${M.inkMute}" font-family="${FONT}" font-size="12.5">上条 依瀬</text>
      ${glossyButton(1312, 108, 74, 28, "档案", "porcelain", { r: 8, fontSize: 11.5 })}
      <line x1="1038" y1="150" x2="1404" y2="150" stroke="#BDB8AF" stroke-opacity="0.65" />

      <!-- Glossy Frosted Incoming & Outgoing Chat Bubbles -->
      <text x="1221" y="176" text-anchor="middle" fill="${M.inkMute}" font-family="${MONO}" font-size="10.5">23:46</text>
      <g filter="url(#btnShadow)">
        <rect x="1058" y="192" width="234" height="44" rx="14" fill="url(#glassCardFill)" stroke="#C4BEB5" />
        <text x="1074" y="219" fill="${M.ink}" font-family="${FONT}" font-size="12.5">来天文台顶楼看星星吗？</text>
      </g>
      <g filter="url(#btnShadow)">
        <rect x="1144" y="252" width="242" height="44" rx="14" fill="url(#btnFogBlue)" stroke="#4C5D6C" />
        <rect x="1146" y="254" width="238" height="20" rx="11" fill="url(#glossCap)" />
        <text x="1162" y="279" fill="#FAF9F6" font-family="${FONT}" font-size="12.5">马上到，刚从体育馆连廊出来</text>
      </g>
      <g filter="url(#btnShadow)">
        <rect x="1058" y="312" width="214" height="44" rx="14" fill="url(#glassCardFill)" stroke="#C4BEB5" />
        <text x="1074" y="339" fill="${M.ink}" font-family="${FONT}" font-size="12.5">带件外套，楼顶风有点大</text>
      </g>
      <g filter="url(#btnShadow)">
        <rect x="1250" y="372" width="136" height="44" rx="14" fill="url(#btnFogBlue)" stroke="#4C5D6C" />
        <rect x="1252" y="374" width="132" height="20" rx="11" fill="url(#glossCap)" />
        <text x="1268" y="399" fill="#FAF9F6" font-family="${FONT}" font-size="12.5">好，五分钟后见</text>
      </g>

      <!-- Bottom Input Bar -->
      ${recessedInput(1056, 804, 260, 42, "输入消息...", { muted: true, r: 11, fontSize: 12.5 })}
      ${glossyButton(1326, 804, 62, 42, "发送", "primary", { r: 11, fontSize: 12.5 })}
    </g>
`,
);

// ============================================================================
// 08 / Web Portal: Student Dossier Profile + VR Client Resources
// ============================================================================
const svg08PortalProfileResources = wrapSvg(
  "08_Morandi_Portal_Profile",
  `
    ${morandiBackdrop("light")}
    <text x="48" y="42" fill="${M.inkMute}" font-family="${MONO}" font-size="11.5" font-weight="700" letter-spacing="2">08  DOSSIER  &amp;  CLIENT  RESOURCES</text>

    <!-- Left: Student Dossier Glass Card -->
    <g id="Portal_Profile">
      ${glassPanel(48, 66, 842, 792, 20)}
      <text x="82" y="120" fill="${M.ink}" font-family="${SERIF}" font-size="26" font-weight="700">小林 美园</text>
      <text x="82" y="146" fill="${M.inkMute}" font-family="${MONO}" font-size="12">ID 10001  ·  管理员</text>

      <!-- Glossy Online Sage Pill -->
      <rect x="772" y="100" width="84" height="28" rx="14" fill="#E1E9E3" stroke="#9BB0A2" />
      <circle cx="790" cy="114" r="4.2" fill="url(#btnSage)" />
      <text x="802" y="118.5" fill="#495D51" font-family="${FONT}" font-size="12" font-weight="600">在线</text>

      <!-- Portrait Frame (Editorial Morandi Silhouette Card) -->
      <g filter="url(#softShadow)">
        <rect x="630" y="176" width="226" height="328" rx="14" fill="url(#glassCardFill)" stroke="#BAB4AB" stroke-width="1.2" />
        <rect x="640" y="186" width="206" height="308" rx="9" fill="#D5DADF" />
        <ellipse cx="743" cy="276" rx="34" ry="38" fill="#8C99A4" fill-opacity="0.55" />
        <path d="M680 434 C682 356 710 326 743 326 C776 326 804 356 806 434 Z" fill="#6E8090" fill-opacity="0.52" />
        <polygon points="640,186 790,186 640,360" fill="#FFFFFF" fill-opacity="0.20" />
        <text x="743" y="472" text-anchor="middle" fill="#5A6672" font-family="${FONT}" font-size="11.5" font-weight="600">角色立绘</text>
      </g>

      <!-- Structured Frosted Dossier Table -->
      <rect x="82" y="176" width="524" height="224" rx="14" fill="#EFECE6" fill-opacity="0.72" stroke="#C5BFB6" />
      ${[
        ["姓名", "小林 美园", "别称", "爱洛伊丝"],
        ["班级", "一年A班", "社团", "天文社 / 轻音部"],
        ["身高", "172 cm", "生日", "04月12日"],
        ["发瞳", "深栗 / 琥珀", "表情", "平静"],
      ]
        .map(([k1, v1, k2, v2], i) => {
          const y = 176 + i * 56;
          return `${i < 3 ? `<line x1="82" y1="${y + 56}" x2="606" y2="${y + 56}" stroke="#CFC9C0" />` : ""}
            <text x="102" y="${y + 33}" fill="${M.inkMute}" font-family="${FONT}" font-size="12" font-weight="600">${k1}</text>
            <text x="166" y="${y + 33}" fill="${M.ink}" font-family="${FONT}" font-size="13.5" font-weight="600">${v1}</text>
            <text x="352" y="${y + 33}" fill="${M.inkMute}" font-family="${FONT}" font-size="12" font-weight="600">${k2}</text>
            <text x="416" y="${y + 33}" fill="${M.ink}" font-family="${FONT}" font-size="13.5" font-weight="600">${v2}</text>`;
        })
        .join("")}

      <!-- Concise Bio -->
      <text x="82" y="436" fill="${M.inkMute}" font-family="${FONT}" font-size="12" font-weight="700" letter-spacing="0.6">简介</text>
      <rect x="82" y="448" width="524" height="96" rx="14" fill="#EFECE6" fill-opacity="0.72" stroke="#C5BFB6" />
      <text x="102" y="482" fill="${M.ink}" font-family="${FONT}" font-size="13.5">一年A班成员，常在放学后前往天文台记录星空。</text>

      <!-- Campus Activity Metric Glass Cards -->
      <text x="82" y="584" fill="${M.inkMute}" font-family="${FONT}" font-size="12" font-weight="700" letter-spacing="0.6">校园记录</text>
      ${[
        ["在籍天数", "128", "btnFogBlue"],
        ["相册照片", "24", "btnSage"],
        ["论坛发帖", "16", "btnRose"],
      ]
        .map(([lbl, num, gr], i) => {
          const mx = 82 + i * 264;
          return `<g>
            ${glassPanel(mx, 598, 246, 102, 15, { soft: true, elevated: true })}
            <rect x="${mx + 18}" y="618" width="8" height="62" rx="4" fill="url(#${gr})" />
            <text x="${mx + 42}" y="642" fill="${M.inkMute}" font-family="${FONT}" font-size="12" font-weight="600">${lbl}</text>
            <text x="${mx + 42}" y="678" fill="${M.ink}" font-family="${MONO}" font-size="28" font-weight="700">${num}</text>
          </g>`;
        })
        .join("")}

      <!-- Password Action -->
      ${glossyButton(82, 774, 146, 40, "修改密码", "porcelain", { r: 10, fontSize: 13 })}
    </g>

    <!-- Right: VR Campus Client Download Cards -->
    <g id="Portal_Resources">
      ${glassPanel(916, 66, 476, 792, 20)}
      <text x="950" y="120" fill="${M.ink}" font-family="${FONT}" font-size="20" font-weight="700">客户端下载</text>
      <rect x="1302" y="100" width="56" height="24" rx="12" fill="#E3E6EA" stroke="#B6BFC8" />
      <text x="1330" y="116" text-anchor="middle" fill="${M.inkSub}" font-family="${MONO}" font-size="11" font-weight="700">v0.5.0</text>

      <!-- Windows Card -->
      ${glassPanel(950, 166, 408, 204, 16, { soft: true, elevated: true })}
      ${ICONS.windowsTile(976, 192, 48)}
      <text x="1040" y="213" fill="${M.ink}" font-family="${FONT}" font-size="16" font-weight="700">Windows 桌面端</text>
      <text x="1040" y="235" fill="${M.inkMute}" font-family="${MONO}" font-size="11.5">x86_64  ·  36 MB</text>
      ${recessedInput(976, 258, 356, 36, "chitosei-campus.exe", { mono: true, muted: true, r: 9, fontSize: 12 })}
      ${glossyButton(976, 310, 148, 38, "下载客户端", "primary", { r: 10, fontSize: 13 })}

      <!-- Android Card -->
      ${glassPanel(950, 396, 408, 204, 16, { soft: true, elevated: true })}
      ${ICONS.androidTile(976, 422, 48)}
      <text x="1040" y="443" fill="${M.ink}" font-family="${FONT}" font-size="16" font-weight="700">Android 移动端</text>
      <text x="1040" y="465" fill="${M.inkMute}" font-family="${MONO}" font-size="11.5">ARM64  ·  APK</text>
      ${recessedInput(976, 488, 356, 36, "chitosei-campus.apk", { mono: true, muted: true, r: 9, fontSize: 12 })}
      ${glossyButton(976, 540, 148, 38, "暂未开放", "porcelain", { r: 10, fontSize: 13, textColor: M.inkMute })}

      <!-- Compact Release Metadata Strip -->
      ${glassPanel(950, 626, 408, 82, 14, { shadow: false, elevated: true })}
      <text x="972" y="654" fill="${M.inkMute}" font-family="${FONT}" font-size="11.5" font-weight="600">最近更新</text>
      <text x="1336" y="654" text-anchor="end" fill="${M.ink}" font-family="${MONO}" font-size="11.5" font-weight="700">2026-12-21</text>
      <line x1="972" y1="668" x2="1336" y2="668" stroke="#D1CBC2" />
      <text x="972" y="690" fill="${M.inkMute}" font-family="${FONT}" font-size="11.5" font-weight="600">校验</text>
      <text x="1336" y="690" text-anchor="end" fill="${M.inkSub}" font-family="${MONO}" font-size="11">SHA256 · 8F3A…9C1E</text>
    </g>
`,
);

const svgFiles = [
  ["01_login_screen.svg", "01 · 登录页", svg01Login],
  ["02_campus_hud_and_map.svg", "02 · 游戏 HUD 与地图", svg02HudMap],
  ["03_phone_and_camera.svg", "03 · 手机终端与相机", svg03PhoneCamera],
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
// 3. Self-Contained Interactive Showcase HTML (Real CSS Glass + Embedded SVGs)
// ============================================================================
const artboardsHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>千岁樱学园 UI — Morandi Aero 重绘预览</title>
  <style>
    :root {
      --canvas: #e1dcd5;
      --fog-blue: #6e8090;
      --fog-blue-hi: #8fa3b3;
      --fog-blue-lo: #506170;
      --sage: #7c8f83;
      --rose: #a38588;
      --terra: #a66a66;
      --ink: #2c3138;
      --ink-sub: #5c636b;
      --ink-mute: #828890;
      --glass-bg: linear-gradient(180deg, rgba(250,248,245,0.84) 0%, rgba(236,232,225,0.70) 100%);
      --glass-border: rgba(116,124,134,0.34);
      --glass-rim: inset 0 1px 0 rgba(255,255,255,0.82), inset 0 -1px 0 rgba(120,126,134,0.14);
      --glass-shadow: 0 18px 36px rgba(26,32,40,0.14), 0 3px 8px rgba(26,32,40,0.10);
      --font-sans: "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      --font-serif: Georgia, "Songti SC", serif;
      --font-mono: Consolas, ui-monospace, monospace;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: var(--font-sans);
      color: var(--ink);
      background:
        radial-gradient(circle at 12% 10%, rgba(185,197,207,0.65), transparent 44%),
        radial-gradient(circle at 88% 18%, rgba(188,198,190,0.52), transparent 40%),
        radial-gradient(circle at 82% 88%, rgba(201,183,181,0.58), transparent 44%),
        linear-gradient(135deg, #d9dfe4 0%, #e4dfd8 50%, #d7d0cc 100%);
      padding: 28px 24px 64px;
    }
    .shell {
      max-width: 1320px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
    .glass-bar {
      position: sticky;
      top: 16px;
      z-index: 20;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 14px 20px;
      border-radius: 18px;
      background: var(--glass-bg);
      backdrop-filter: blur(20px) saturate(110%);
      -webkit-backdrop-filter: blur(20px) saturate(110%);
      border: 1px solid var(--glass-border);
      box-shadow: var(--glass-shadow), var(--glass-rim);
    }
    .brand-title {
      font-family: var(--font-serif);
      font-size: 18px;
      font-weight: 700;
      color: var(--ink);
    }
    .palette-dots {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .swatch {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 1.5px solid rgba(255,255,255,0.85);
      box-shadow: 0 2px 5px rgba(26,32,40,0.22), inset 0 2px 3px rgba(255,255,255,0.45);
    }
    .tab-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .aero-btn {
      position: relative;
      overflow: hidden;
      padding: 7px 13px;
      border-radius: 10px;
      border: 1px solid #b8b2a9;
      background: linear-gradient(180deg, #fdfcfa 0%, #efeae4 48%, #e5dfd7 52%, #dcd6cd 100%);
      color: var(--ink);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(26,32,40,0.12), inset 0 1px 0 rgba(255,255,255,0.9);
      transition: transform 0.12s ease, filter 0.15s ease;
    }
    .aero-btn:hover { filter: brightness(1.03); }
    .aero-btn:active { transform: translateY(1px); }
    .aero-btn.active {
      border-color: #4c5d6c;
      color: #faf9f6;
      background: linear-gradient(180deg, #8fa2b2 0%, #708292 48%, #647686 52%, #536474 100%);
      box-shadow: 0 3px 8px rgba(45,60,74,0.28), inset 0 1px 0 rgba(255,255,255,0.42);
    }
    .board-grid {
      display: flex;
      flex-direction: column;
      gap: 28px;
    }
    .board-card {
      border-radius: 22px;
      padding: 16px;
      background: var(--glass-bg);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border: 1px solid var(--glass-border);
      box-shadow: var(--glass-shadow), var(--glass-rim);
    }
    .board-card.hidden { display: none; }
    .board-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 2px 6px 12px;
    }
    .board-label {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink);
    }
    .board-file {
      font-family: var(--font-mono);
      font-size: 11.5px;
      color: var(--ink-mute);
    }
    .svg-frame {
      width: 100%;
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid rgba(116,124,134,0.28);
      box-shadow: 0 10px 26px rgba(24,30,38,0.14);
      background: #e1dcd5;
    }
    .svg-frame svg {
      display: block;
      width: 100%;
      height: auto;
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="glass-bar">
      <div style="display:flex;align-items:center;gap:14px;">
        <div class="brand-title">千歳桜学園 · Morandi Aero</div>
        <div class="palette-dots" title="Morandi Palette">
          <span class="swatch" style="background:#6E8090"></span>
          <span class="swatch" style="background:#7C8F83"></span>
          <span class="swatch" style="background:#A38588"></span>
          <span class="swatch" style="background:#B89E7A"></span>
          <span class="swatch" style="background:#A66A66"></span>
        </div>
      </div>
      <div class="tab-row" id="tabs">
        <button class="aero-btn active" data-target="all">全部 8 页</button>
        ${svgFiles.map(([fname, label]) => `<button class="aero-btn" data-target="${fname}">${label}</button>`).join("")}
      </div>
    </header>

    <main class="board-grid" id="boards">
      ${svgFiles
        .map(
          ([fname, label, content], i) => `
      <section class="board-card" data-board="${fname}">
        <div class="board-head">
          <span class="board-label">${label}</span>
          <span class="board-file">${fname}</span>
        </div>
        <div class="svg-frame">${scopeSvgIds(content.replace(/^<\?xml[^>]*>\s*/i, ""), `b${i + 1}`)}</div>
      </section>`,
        )
        .join("")}
    </main>
  </div>
  <script>
    const tabs = document.querySelectorAll('#tabs .aero-btn');
    const boards = document.querySelectorAll('#boards .board-card');
    tabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        tabs.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const target = btn.dataset.target;
        boards.forEach((card) => {
          card.classList.toggle('hidden', target !== 'all' && card.dataset.board !== target);
        });
      });
    });
  </script>
</body>
</html>
`;

fs.writeFileSync(path.join(OUT_DIR, "ui-artboards.html"), artboardsHtml, "utf-8");

// ============================================================================
// 4. README
// ============================================================================
const readme = `# 「千岁樱学园」UI — Morandi Aero 重绘版

本目录为 \`app/figma-export\` 的独立重绘版本（**未修改原始文件**），由 \`node app/tools/export_figma_ui_morandi_aero.mjs\` 生成。

## 设计语言要点
- **莫兰迪低饱和配色**：以雾霾蓝（\`#6E8090\`）、灰豆绿（\`#7C8F83\`）、烟灰樱粉（\`#A38588\`）、暖灰亚麻（\`#E1DCD5\`）、陶土金（\`#B89E7A\`）和灰砖红（\`#A66A66\`）构建柔和克制的视觉体系，去除传统 Frutiger Aero 的高饱和生态/自然意象。
- **毛玻璃 + 多层立体阴影**：采用半透明磨砂面板、内边缘白色玻璃高光描边、微弱的 Aero 斜向反光与环境+接触双层投影。
- **全矢量拟物图标（零 Emoji）**：所有系统图标、手机应用、天气图标、家具缩略图与表情徽章均重绘为带高光和质感的矢量拟物图形。
- **信息克制**：精简冗余标题、操作教学文案和装饰性解释文字。

## 包含文件
- \`01_login_screen.svg\` — 莫兰迪毛玻璃登录页
- \`02_campus_hud_and_map.svg\` — 第一人称 HUD、小地图与表情轮盘
- \`03_phone_and_camera.svg\` — 拟物手机主屏、设置与烟熏毛玻璃相机取景框
- \`04_room_decor_editor.svg\` — 90° 俯视室内装修编辑器与拟物家具栏
- \`05_interactive_modals.svg\` — 教室留言本、15×15 五子棋与女川町观测终端
- \`06_instruments_and_blackboard.svg\` — 黑板、2F 放送室与 3D 立体立式钢琴
- \`07_portal_bbs_and_contacts.svg\` — 网页门户毛玻璃顶栏、BBS 与私聊
- \`08_portal_profile_and_resources.svg\` — 个人档案与客户端下载页
- \`morandi-aero-figma-tokens.json\` — Figma Design Tokens
- \`ui-artboards.html\` — 独立可交互预览页（浏览器直接打开即可查看全套 8 页）
`;

fs.writeFileSync(path.join(OUT_DIR, "README_FIGMA.md"), readme, "utf-8");

console.log(`[Morandi Aero Export] Generated ${svgFiles.length} SVGs + tokens + ui-artboards.html + README_FIGMA.md in:`, OUT_DIR);
