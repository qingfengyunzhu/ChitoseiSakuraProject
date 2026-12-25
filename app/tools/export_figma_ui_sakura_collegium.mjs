/**
 * Generates normalized Sakura Collegium (千岁樱书院 · 纸白 / 松墨 / 黄铜) Figma-editable UI assets
 * mirroring the structure of `细调修改/UI修改意见/figma-export-current`:
 *
 * - Design tokens JSON (`sakura-collegium-figma-tokens.json`) with Light & Dark palettes,
 *   typography (Baskerville/Serif display + 方正品尚黑 UI + FZFengYKSJ handwriting),
 *   radius, shadow, and motion tokens.
 * - 8 Figma-editable 1440×900 SVG artboards synchronized with the real project screens
 *   (including the new Web Portal & Client Settings theme switcher!).
 * - Self-contained showcase `ui-artboards.html` + `README_FIGMA.md` + local fonts & school PNGs.
 *
 * Output directory: 细调修改/UI修改意见/figma-export-sakura-collegium/
 * Run:
 *   node app/tools/export_figma_ui_sakura_collegium.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.resolve(__dirname, "..", "..");
const OUT_DIR = path.join(WORKSPACE, "细调修改", "UI修改意见", "figma-export-sakura-collegium");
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
// Copy authentic fonts & school assets (mirrors figma-export-current)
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

const PORTRAIT_DIR = path.join(WORKSPACE, "app", "client", "public", "assets", "portraits");
let portraitUri = "";
for (const pf of ["01_kobayashi_misono.webp", "04_uejou_ise.webp"]) {
  const p = path.join(PORTRAIT_DIR, pf);
  if (fs.existsSync(p)) {
    portraitUri = `data:image/webp;base64,${fs.readFileSync(p).toString("base64")}`;
    break;
  }
}

// ============================================================================
// 1. Normalized Sakura Collegium Design Tokens JSON
// ============================================================================
const tokens = {
  $metadata: {
    tokenSetOrder: ["light", "dark", "global"],
    themeId: "sakura",
    designLanguage:
      "Sakura Collegium (纸白 / 松墨 / 森绿 / 黄铜 / 绯樱 · Baskerville Serif Display + 方正品尚黑 · Soft Rounded Paper & Pine-Glass HUD)",
    sourceReference: "细调修改/UI修改意见/sakura-collegium",
    integratedStylesheet: "app/client/src/themes/sakuraCollegium.css",
    updatedAt: "2026-12-24",
  },
  global: {
    radius: {
      xs: { value: "6px", type: "borderRadius" },
      sm: { value: "8px", type: "borderRadius" },
      md: { value: "12px", type: "borderRadius" },
      lg: { value: "15px", type: "borderRadius" },
      xl: { value: "17px", type: "borderRadius" },
      device: { value: "36px", type: "borderRadius" },
      pill: { value: "999px", type: "borderRadius" },
    },
    fontFamilies: {
      sans: {
        value: "FZPinShangHei, 方正品尚黑简体, PingFang SC, Microsoft YaHei, sans-serif",
        type: "fontFamilies",
      },
      display: {
        value: "Baskerville, Georgia, Times New Roman, Noto Serif SC, Songti SC, serif",
        type: "fontFamilies",
      },
      handwriting: {
        value: "FZFengYKSJ, KaiTi, STKaiti, serif",
        type: "fontFamilies",
      },
      mono: {
        value: "SFMono-Regular, Consolas, FZPinShangHei, monospace",
        type: "fontFamilies",
      },
    },
    accents: {
      forest: { value: "#235749", type: "color" },
      forestHover: { value: "#2F6B58", type: "color" },
      pine: { value: "#153F36", type: "color" },
      brass: { value: "#AD9058", type: "color" },
      gold: { value: "#9E7B3E", type: "color" },
      blush: { value: "#AA6866", type: "color" },
      tint: { value: "#E3EDE5", type: "color" },
    },
  },
  light: {
    canvas: { value: "#F3F4EF", type: "color" },
    surface: { value: "#FFFEFA", type: "color" },
    surfaceAlt: { value: "#ECEEE7", type: "color" },
    border: { value: "rgba(32, 63, 51, 0.14)", type: "color" },
    rule: { value: "#C8CFC3", type: "color" },
    ink: { value: "#233B35", type: "color" },
    inkSecondary: { value: "#63716A", type: "color" },
    hudGlass: { value: "rgba(17, 42, 39, 0.82)", type: "color" },
    hudBrass: { value: "#D2BD8E", type: "color" },
  },
  dark: {
    canvas: { value: "#14241F", type: "color" },
    surface: { value: "#1C302A", type: "color" },
    surfaceAlt: { value: "#162822", type: "color" },
    border: { value: "rgba(212, 234, 222, 0.16)", type: "color" },
    rule: { value: "#42584D", type: "color" },
    ink: { value: "#E5EBE3", type: "color" },
    inkSecondary: { value: "#A9B9B1", type: "color" },
    forest: { value: "#336C5B", type: "color" },
    accent: { value: "#9BCDB7", type: "color" },
    brass: { value: "#CBAD76", type: "color" },
    blush: { value: "#E0ACA4", type: "color" },
  },
};

fs.writeFileSync(
  path.join(OUT_DIR, "sakura-collegium-figma-tokens.json"),
  JSON.stringify(tokens, null, 2),
  "utf-8",
);

// ============================================================================
// 2. Shared SVG Helpers
// ============================================================================
const FONT = "'FZPinShangHei', '方正品尚黑简体', 'PingFang SC', 'Microsoft YaHei', sans-serif";
const DISPLAY = "Baskerville, Georgia, 'Songti SC', 'FZPinShangHei', serif";
const HAND = "'FZFengYKSJ', 'KaiTi', 'STKaiti', serif";
const MONO = "Consolas, 'FZPinShangHei', monospace";

const C = {
  mist: "#F3F4EF",
  paper: "#FFFEFA",
  ink: "#233B35",
  muted: "#63716A",
  line: "#D7DFD7",
  rule: "#C8CFC3",
  forest: "#235749",
  pine: "#153F36",
  accent: "#245D4C",
  gold: "#9E7B3E",
  brass: "#AD9058",
  brassLight: "#D2BD8E",
  blush: "#AA6866",
  tint: "#E3EDE5",
  hud: "#15302C",
  hudBorder: "#4B6A62",
  hudInk: "#F8F8ED",
  wood: "#997F5E",
  goban: "#E5C796",
};

const FONT_FACE_CSS = `
  @font-face { font-family: 'FZPinShangHei'; src: url('./assets/fonts/FZPinShangHei-Regular.otf') format('opentype'); font-weight: 400; }
  @font-face { font-family: 'FZPinShangHei'; src: url('./assets/fonts/FZPinShangHei-Medium.otf') format('opentype'); font-weight: 500; }
  @font-face { font-family: 'FZPinShangHei'; src: url('./assets/fonts/FZPinShangHei-DemiBold.otf') format('opentype'); font-weight: 600; }
  @font-face { font-family: 'FZPinShangHei'; src: url('./assets/fonts/FZPinShangHei-Bold.otf') format('opentype'); font-weight: 700 800; }
  @font-face { font-family: 'FZFengYKSJ'; src: url('./assets/fonts/FZFengYKSJ.ttf') format('truetype'); font-weight: 400; }
`;

function wrapSvg(id, body, w = 1440, h = 900) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">
  <defs>
    <style>${FONT_FACE_CSS}</style>
    <filter id="softGlow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="8" stdDeviation="12" flood-color="#153F36" flood-opacity="0.08"/>
    </filter>
  </defs>
  <g id="${id}">
${body}
  </g>
</svg>
`;
}

function card(x, y, w, h, opts = {}) {
  const rx = opts.rx ?? 15;
  const fill = opts.fill ?? C.paper;
  const stroke = opts.stroke ?? C.line;
  const filter = opts.shadow === false ? "" : ` filter="url(#softGlow)"`;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${opts.sw ?? 1.2}"${filter}/>`;
}

function btn(x, y, w, h, label, variant = "primary", fs = 13.5) {
  const map = {
    primary: { bg: C.forest, stroke: C.forest, ink: C.paper },
    soft: { bg: C.mist, stroke: C.line, ink: C.ink },
    tint: { bg: C.tint, stroke: "#B8CFC0", ink: C.accent },
    brass: { bg: C.brassLight, stroke: C.brass, ink: "#193A34" },
    hud: { bg: C.hud, stroke: C.hudBorder, ink: C.hudInk },
  };
  const s = map[variant] || map.soft;
  return `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${s.bg}" stroke="${s.stroke}" stroke-width="1.1"/>
    <text x="${x + w / 2}" y="${y + h / 2 + fs * 0.36}" text-anchor="middle" fill="${s.ink}" font-family="${FONT}" font-size="${fs}" font-weight="600">${label}</text>
  </g>`;
}

function portalHeader(activeIdx = 0) {
  const tabs = ["BBS", "个人档案", "通讯录", "VR校园资源", "设置"];
  const crestHref = schoolDataUri["school_crest_blue.png"] || "./assets/school/school_crest_blue.png";
  const nameHref = schoolDataUri["school_name_blue.png"] || "./assets/school/school_name_blue.png";
  return `
    <rect x="0" y="0" width="1440" height="62" fill="${C.paper}"/>
    <line x1="0" y1="62" x2="1440" y2="62" stroke="${C.line}" stroke-width="1.2"/>
    <image href="${crestHref}" x="28" y="15" width="32" height="32"/>
    <image href="${nameHref}" x="68" y="19" width="136" height="24"/>
    ${tabs
      .map((t, i) => {
        const tx = 246 + i * 102;
        const on = i === activeIdx;
        return `<g>
          <text x="${tx + 44}" y="36" text-anchor="middle" fill="${on ? C.accent : C.muted}" font-family="${FONT}" font-size="14.5" font-weight="${on ? 700 : 500}">${t}</text>
          ${on ? `<rect x="${tx + 12}" y="59" width="64" height="3" rx="1.5" fill="${C.brass}"/>` : ""}
        </g>`;
      })
      .join("")}
    <text x="1248" y="36" text-anchor="end" fill="${C.muted}" font-family="${FONT}" font-size="13">小林美园</text>
    ${btn(1264, 15, 36, 32, "◐", "soft", 14)}
    ${btn(1310, 15, 62, 32, "退出", "soft", 13)}
  `;
}

// ============================================================================
// 3. Generate All 8 Artboards
// ============================================================================
const crestHref = schoolDataUri["school_crest_blue.png"] || "./assets/school/school_crest_blue.png";
const nameHref = schoolDataUri["school_name_blue.png"] || "./assets/school/school_name_blue.png";

// 01 Login Screen
const svg01 = wrapSvg(
  "01_login_screen",
  `
  <rect width="1440" height="900" fill="${C.mist}"/>
  <!-- Subtle Paper Grid -->
  <g stroke="#2A5B48" stroke-opacity="0.06" stroke-width="1">
    ${Array.from({ length: 36 }, (_, i) => `<line x1="${i * 40}" y1="0" x2="${i * 40}" y2="900"/>`).join("")}
    ${Array.from({ length: 23 }, (_, i) => `<line x1="0" y1="${i * 40}" x2="1440" y2="${i * 40}"/>`).join("")}
  </g>
  <!-- Interactive Pixel Trail Preview Dots -->
  <rect x="300" y="200" width="12" height="12" fill="#487864" opacity="0.45"/>
  <rect x="314" y="214" width="12" height="12" fill="#B69556" opacity="0.5"/>
  <rect x="328" y="228" width="12" height="12" fill="#C28A82" opacity="0.42"/>
  <rect x="342" y="214" width="12" height="12" fill="#68889A" opacity="0.4"/>
  <!-- Top Header -->
  <image href="${crestHref}" x="76" y="38" width="44" height="44"/>
  <image href="${nameHref}" x="132" y="45" width="198" height="32"/>
  <text x="1084" y="65" text-anchor="end" fill="${C.muted}" font-family="${MONO}" font-size="12" letter-spacing="1.4">CAMPUS / CLIENT</text>
  <line x1="1102" y1="50" x2="1102" y2="70" stroke="${C.rule}" stroke-width="1.2"/>
  ${btn(1118, 42, 118, 36, "蒙德里安主题", "soft", 12.5)}
  <circle cx="1264" cy="60" r="18" fill="${C.paper}" stroke="${C.line}"/>
  <text x="1264" y="65" text-anchor="middle" fill="${C.pine}" font-family="${FONT}" font-size="14">◐</text>
  <circle cx="1310" cy="60" r="18" fill="${C.paper}" stroke="${C.line}"/>
  <text x="1310" y="65" text-anchor="middle" fill="${C.pine}" font-family="${FONT}" font-size="13">∿</text>
  <!-- Left Medallion Seal -->
  <g transform="translate(450, 470)">
    <circle r="218" stroke="${C.brass}" stroke-width="2" stroke-dasharray="10 6" opacity="0.72"/>
    <circle r="190" stroke="${C.pine}" stroke-width="1.4"/>
    <circle r="183" stroke="${C.pine}" stroke-width="2.2"/>
    <circle r="136" stroke="${C.pine}" stroke-width="1.1"/>
    <text x="0" y="-154" text-anchor="middle" fill="${C.pine}" font-family="${DISPLAY}" font-size="17" letter-spacing="3.5">CHITOSEISAKURA GAKUEN</text>
    <text x="0" y="168" text-anchor="middle" fill="${C.pine}" font-family="${DISPLAY}" font-size="16" letter-spacing="3.2">SENIOR HIGH SCHOOL</text>
    <image href="${crestHref}" x="-92" y="-92" width="184" height="184"/>
    <line x1="-124" y1="248" x2="-78" y2="248" stroke="${C.brass}" stroke-width="1.2"/>
    <text x="0" y="253" text-anchor="middle" fill="${C.muted}" font-family="${MONO}" font-size="12.5" letter-spacing="1.4">38°30′ N  ·  141°30′ E</text>
    <line x1="78" y1="248" x2="124" y2="248" stroke="${C.brass}" stroke-width="1.2"/>
  </g>
  <!-- Right Paper Login Ticket -->
  ${card(856, 224, 428, 476, { rx: 17, stroke: "#DFD5BE" })}
  <text x="898" y="274" fill="${C.gold}" font-family="${FONT}" font-size="11.5" font-weight="600" letter-spacing="2.6">CAMPUS CLIENT</text>
  <line x1="1028" y1="270" x2="1068" y2="270" stroke="${C.brass}" stroke-width="1.4"/>
  <text x="898" y="324" fill="${C.pine}" font-family="${DISPLAY}" font-size="34" font-weight="600" letter-spacing="3">学园登录</text>
  <text x="898" y="366" fill="${C.ink}" font-family="${FONT}" font-size="13.5" font-weight="500">账号</text>
  <rect x="898" y="376" width="344" height="46" rx="8" fill="#F7F7F2" stroke="${C.line}"/>
  <text x="916" y="405" fill="${C.ink}" font-family="${FONT}" font-size="15">10001</text>
  <text x="898" y="454" fill="${C.ink}" font-family="${FONT}" font-size="13.5" font-weight="500">密码</text>
  <rect x="898" y="464" width="344" height="46" rx="8" fill="#F7F7F2" stroke="${C.line}"/>
  <text x="916" y="493" fill="${C.muted}" font-family="${FONT}" font-size="15" letter-spacing="3">••••••••••••</text>
  ${btn(898, 536, 344, 48, "登 录  →", "primary", 15.5)}
  <line x1="898" y1="622" x2="1242" y2="622" stroke="${C.line}"/>
  <text x="898" y="654" fill="${C.muted}" font-family="${FONT}" font-size="13">服务器</text>
  <circle cx="1126" cy="649" r="4" fill="#52946E"/>
  <text x="1242" y="654" text-anchor="end" fill="${C.muted}" font-family="${FONT}" font-size="13">默认校园服务器 ›</text>
`,
);

// 02 Campus HUD & Map
const svg02 = wrapSvg(
  "02_campus_hud_and_map",
  `
  <rect width="1440" height="900" fill="#1F3E36"/>
  <rect x="0" y="0" width="1440" height="900" fill="url(#softGlow)" opacity="0.2"/>
  <!-- Crosshair -->
  <line x1="713" y1="450" x2="727" y2="450" stroke="#FFFFFF" stroke-width="2"/>
  <line x1="720" y1="443" x2="720" y2="457" stroke="#FFFFFF" stroke-width="2"/>
  <!-- Top-Left ESC & TAB -->
  ${btn(26, 24, 92, 44, "退出 ESC", "hud", 13)}
  ${btn(128, 24, 92, 44, "手机 TAB", "hud", 13)}
  <!-- Top-Center Brass-Accented JST Clock -->
  <rect x="614" y="24" width="212" height="46" rx="10" fill="${C.hud}" stroke="${C.hudBorder}"/>
  <rect x="614" y="24" width="4" height="46" rx="2" fill="${C.brassLight}"/>
  <text x="720" y="53" text-anchor="middle" fill="${C.hudInk}" font-family="${DISPLAY}" font-size="18" font-weight="600">15:42  JST</text>
  <!-- Top-Right Rounded Minimap -->
  <rect x="1258" y="24" width="156" height="156" rx="11" fill="${C.hud}" stroke="${C.hudBorder}"/>
  <rect x="1266" y="32" width="140" height="140" rx="7" fill="#DCE5D6"/>
  <rect x="1278" y="46" width="54" height="44" rx="4" fill="#F3E5C7" stroke="${C.brass}"/>
  <rect x="1344" y="42" width="48" height="58" rx="4" fill="${C.paper}" stroke="#99AC9D"/>
  <circle cx="1334" cy="112" r="7" fill="${C.gold}" stroke="#FFFFFF" stroke-width="2"/>
  <rect x="1380" y="148" width="24" height="22" rx="5" fill="${C.brassLight}"/>
  <text x="1392" y="163" text-anchor="middle" fill="#1A342E" font-family="${MONO}" font-size="12" font-weight="700">M</text>
  <!-- Right-Center Emote Wheel -->
  ${btn(1366, 424, 50, 50, "C", "brass", 15)}
  ${btn(1254, 344, 96, 38, "1 微笑", "brass", 13)}
  ${btn(1224, 396, 96, 38, "2 惊讶", "hud", 13)}
  ${btn(1214, 448, 96, 38, "3 思索", "hud", 13)}
  ${btn(1224, 500, 96, 38, "4 生气", "hud", 13)}
  <!-- Bottom-Left Pine-Glass Chat -->
  <rect x="26" y="704" width="372" height="114" rx="11" fill="${C.hud}" stroke="${C.hudBorder}"/>
  <text x="42" y="734" fill="${C.brassLight}" font-family="${FONT}" font-size="13.5" font-weight="600">小林美园：</text>
  <text x="116" y="734" fill="${C.hudInk}" font-family="${FONT}" font-size="13.5">放学后去天台看日落吗？</text>
  <text x="42" y="762" fill="${C.brassLight}" font-family="${FONT}" font-size="13.5" font-weight="600">上条伊势：</text>
  <text x="116" y="762" fill="${C.hudInk}" font-family="${FONT}" font-size="13.5">好呀，我先去音乐室拿乐谱。</text>
  <rect x="26" y="828" width="372" height="44" rx="10" fill="${C.hud}" stroke="${C.hudBorder}"/>
  <text x="44" y="855" fill="#B9C9C0" font-family="${FONT}" font-size="13">按 T 输入消息...</text>
  <!-- Bottom-Center Interact Pill -->
  <rect x="598" y="822" width="244" height="44" rx="10" fill="${C.hud}" stroke="${C.hudBorder}"/>
  <rect x="614" y="832" width="26" height="24" rx="5" fill="${C.brassLight}"/>
  <text x="627" y="849" text-anchor="middle" fill="#1A342E" font-family="${MONO}" font-size="12.5" font-weight="700">E</text>
  <text x="654" y="849" fill="${C.hudInk}" font-family="${FONT}" font-size="14" font-weight="600">打开教室黑板留言</text>
`,
);

// 03 Phone & Camera (Includes Theme Switcher in Settings!)
const svg03 = wrapSvg(
  "03_phone_and_camera",
  `
  <rect width="1440" height="900" fill="${C.mist}"/>
  <text x="64" y="64" fill="${C.pine}" font-family="${DISPLAY}" font-size="26" font-weight="600">03 · 随身终端 / 外观主题设置 / 全屏相机</text>
  <!-- Left: Sakura Collegium Phone Home -->
  <rect x="70" y="106" width="348" height="726" rx="38" fill="${C.paper}" stroke="#283532" stroke-width="7" filter="url(#softGlow)"/>
  <text x="98" y="138" fill="${C.ink}" font-family="${MONO}" font-size="12.5" font-weight="700">15:42</text>
  <circle cx="244" cy="133" r="6" fill="#17241F"/>
  <rect x="92" y="156" width="304" height="172" rx="15" fill="${C.forest}"/>
  <image href="${crestHref}" x="292" y="144" width="120" height="120" opacity="0.16"/>
  <text x="112" y="184" fill="#E6D8B8" font-family="${FONT}" font-size="12">女川町 · 晴 18.5°C</text>
  <text x="376" y="184" text-anchor="end" fill="#E6D8B8" font-family="${MONO}" font-size="12">1F</text>
  <text x="112" y="252" fill="${C.paper}" font-family="${DISPLAY}" font-size="52" font-weight="500">15:42</text>
  <text x="112" y="282" fill="#EAF0EA" font-family="${FONT}" font-size="13.5">12月24日 周四</text>
  <line x1="112" y1="296" x2="376" y2="296" stroke="#FFFFFF" stroke-opacity="0.18"/>
  <text x="112" y="316" fill="#E6D8B8" font-family="${FONT}" font-size="12">● 12 人在校</text>
  <text x="376" y="316" text-anchor="end" fill="#E6D8B8" font-family="${FONT}" font-size="12">千岁樱终端</text>
  <!-- 3x2 App Grid -->
  ${["1 相机", "2 相册", "3 地图", "4 BBS", "5 通讯录", "6 设置"]
    .map((label, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const ax = 92 + col * 104;
      const ay = 348 + row * 106;
      const active = idx === 5;
      return `<g>
        <rect x="${ax}" y="${ay}" width="96" height="94" rx="13" fill="${active ? C.tint : C.mist}" stroke="${active ? "#88AC99" : "transparent"}"/>
        <text x="${ax + 10}" y="${ay + 20}" fill="${C.muted}" font-family="${MONO}" font-size="11">${label[0]}</text>
        <text x="${ax + 48}" y="${ay + 72}" text-anchor="middle" fill="${active ? C.accent : C.ink}" font-family="${FONT}" font-size="13.5" font-weight="600">${label.slice(2)}</text>
      </g>`;
    })
    .join("")}
  <rect x="92" y="726" width="304" height="62" rx="13" fill="${C.forest}"/>
  <text x="110" y="754" fill="${C.paper}" font-family="${FONT}" font-size="13" font-weight="600">学园随身终端</text>
  <text x="110" y="774" fill="#DFD2B2" font-family="${MONO}" font-size="11">按数字键 1–6 快速打开应用</text>
  <!-- Middle: Phone Settings with Theme Switch -->
  <rect x="470" y="106" width="348" height="726" rx="38" fill="${C.paper}" stroke="#283532" stroke-width="7" filter="url(#softGlow)"/>
  <text x="644" y="164" text-anchor="middle" fill="${C.pine}" font-family="${DISPLAY}" font-size="17" font-weight="600">设置</text>
  <line x1="484" y1="180" x2="804" y2="180" stroke="${C.line}"/>
  <text x="498" y="212" fill="${C.muted}" font-family="${FONT}" font-size="12.5" font-weight="600">外观与主题</text>
  ${card(494, 224, 300, 178, { rx: 12, shadow: false })}
  <text x="510" y="252" fill="${C.ink}" font-family="${FONT}" font-size="14" font-weight="600">界面主题风格</text>
  <rect x="510" y="264" width="268" height="36" rx="9" fill="${C.mist}"/>
  <text x="577" y="287" text-anchor="middle" fill="${C.muted}" font-family="${FONT}" font-size="12.5" font-weight="600">蒙德里安扁平</text>
  <rect x="646" y="267" width="129" height="30" rx="7" fill="${C.paper}"/>
  <text x="710" y="287" text-anchor="middle" fill="${C.accent}" font-family="${FONT}" font-size="12.5" font-weight="700">千岁樱书院</text>
  <line x1="510" y1="316" x2="778" y2="316" stroke="${C.line}"/>
  <text x="510" y="344" fill="${C.ink}" font-family="${FONT}" font-size="14">深色模式</text>
  <rect x="734" y="328" width="44" height="24" rx="12" fill="${C.mist}" stroke="${C.line}"/>
  <circle cx="746" cy="340" r="8" fill="${C.paper}"/>
  <line x1="510" y1="362" x2="778" y2="362" stroke="${C.line}"/>
  <text x="510" y="388" fill="${C.ink}" font-family="${FONT}" font-size="14">界面动态效果</text>
  <rect x="734" y="372" width="44" height="24" rx="12" fill="${C.forest}"/>
  <circle cx="766" cy="384" r="8" fill="${C.paper}"/>
  <text x="498" y="434" fill="${C.muted}" font-family="${FONT}" font-size="12.5" font-weight="600">画质与帧率</text>
  ${card(494, 446, 300, 146, { rx: 12, shadow: false })}
  <text x="510" y="478" fill="${C.ink}" font-family="${FONT}" font-size="13.5">画质：流畅 / 均衡 / 高画质</text>
  <text x="510" y="514" fill="${C.ink}" font-family="${FONT}" font-size="13.5">帧率上限：30 / 60 / 120 / 不限</text>
  <text x="510" y="550" fill="${C.ink}" font-family="${FONT}" font-size="13.5">第一人称视场角：55° / 64° / 75°</text>
  <!-- Right: Camera Viewfinder -->
  <rect x="874" y="140" width="500" height="656" rx="18" fill="#172D2B"/>
  <line x1="1040" y1="140" x2="1040" y2="796" stroke="#FFFFFF" stroke-opacity="0.18"/>
  <line x1="1208" y1="140" x2="1208" y2="796" stroke="#FFFFFF" stroke-opacity="0.18"/>
  <line x1="874" y1="358" x2="1374" y2="358" stroke="#FFFFFF" stroke-opacity="0.18"/>
  <line x1="874" y1="576" x2="1374" y2="576" stroke="#FFFFFF" stroke-opacity="0.18"/>
  ${btn(898, 166, 46, 40, "✕", "hud", 14)}
  ${btn(1254, 166, 96, 40, "胶片滤镜", "brass", 12.5)}
  <rect x="1084" y="424" width="80" height="80" rx="8" stroke="#E4D3A7" stroke-width="2"/>
  <circle cx="1124" cy="726" r="30" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="3"/>
`,
);

// 04 Room Decor Editor
const svg04 = wrapSvg(
  "04_room_decor_editor",
  `
  <rect width="1440" height="900" fill="${C.mist}"/>
  ${card(28, 22, 1384, 66, { rx: 14 })}
  <rect x="28" y="22" width="4" height="66" rx="2" fill="${C.brass}"/>
  <text x="54" y="61" fill="${C.pine}" font-family="${DISPLAY}" font-size="20" font-weight="600">一年A班 · 室内装修模式</text>
  ${btn(310, 39, 86, 32, "已保存", "tint", 12.5)}
  ${btn(944, 37, 84, 36, "放置", "primary", 13)}
  ${btn(1038, 37, 84, 36, "删除 X", "soft", 13)}
  ${btn(1132, 37, 84, 36, "旋转 R", "soft", 13)}
  ${btn(1226, 37, 84, 36, "保存 S", "primary", 13)}
  ${btn(1320, 37, 74, 36, "退出", "soft", 13)}
  <!-- 24x14 Studio Grid -->
  <rect x="170" y="122" width="1100" height="552" rx="6" fill="#294740" stroke="#6F8C7B" stroke-width="3"/>
  <g stroke="#FFFFFF" stroke-opacity="0.14">
    ${Array.from({ length: 24 }, (_, i) => `<line x1="${170 + i * 45.8}" y1="122" x2="${170 + i * 45.8}" y2="674"/>`).join("")}
    ${Array.from({ length: 14 }, (_, i) => `<line x1="170" y1="${122 + i * 39.4}" x2="1270" y2="${122 + i * 39.4}"/>`).join("")}
  </g>
  <rect x="262" y="201" width="138" height="78" rx="5" fill="#506E62" stroke="#93A798"/>
  <text x="331" y="246" text-anchor="middle" fill="#FFFFFF" font-family="${FONT}" font-size="14">课桌 ×2</text>
  <rect x="536" y="240" width="182" height="118" rx="5" fill="#B99F69" stroke="#F9EFCA" stroke-width="2"/>
  <text x="627" y="305" text-anchor="middle" fill="#14281E" font-family="${FONT}" font-size="15" font-weight="700">立式钢琴（选中）</text>
  <!-- Bottom Asset Shelf -->
  ${card(28, 710, 1384, 166, { rx: 14 })}
  ${["全部", "桌椅", "乐器", "文具", "绿植", "互动"].map((t, i) => btn(48 + i * 86, 728, 76, 32, t, i === 0 ? "primary" : "soft", 13)).join("")}
  ${["单人课桌", "教师讲台", "立式钢琴", "原木书架", "黑板报", "五子棋盘", "留言本", "盆栽绿植"]
    .map((name, i) => {
      const ax = 48 + i * 168;
      const sel = i === 2;
      return `<g>
        <rect x="${ax}" y="774" width="156" height="84" rx="10" fill="${sel ? C.tint : C.mist}" stroke="${sel ? C.accent : C.line}"/>
        ${sel ? `<rect x="${ax + 12}" y="854" width="132" height="3" rx="1.5" fill="${C.brass}"/>` : ""}
        <text x="${ax + 78}" y="822" text-anchor="middle" fill="${sel ? C.accent : C.ink}" font-family="${FONT}" font-size="13.5" font-weight="600">${name}</text>
      </g>`;
    })
    .join("")}
`,
);

// 05 Interactive Modals
const svg05 = wrapSvg(
  "05_interactive_modals",
  `
  <rect width="1440" height="900" fill="${C.mist}"/>
  <!-- Guestbook -->
  ${card(42, 42, 668, 412, { rx: 16 })}
  <rect x="42" y="42" width="668" height="54" rx="14" fill="#193A34"/>
  <text x="68" y="75" fill="${C.paper}" font-family="${DISPLAY}" font-size="18" font-weight="600">课桌留言本 · 一年A班</text>
  <rect x="64" y="114" width="624" height="318" rx="12" fill="#426556"/>
  <rect x="74" y="124" width="298" height="298" rx="6" fill="#FFFDF7"/>
  <rect x="380" y="124" width="298" height="298" rx="6" fill="#FFFFFF"/>
  <text x="94" y="168" fill="#263E33" font-family="${HAND}" font-size="22">今日放学后樱花坡道风很暖。</text>
  <text x="94" y="206" fill="#263E33" font-family="${HAND}" font-size="22">记得来社团活动室集合！</text>
  <!-- Gomoku -->
  ${card(734, 42, 664, 412, { rx: 16 })}
  <rect x="734" y="42" width="664" height="54" rx="14" fill="#193A34"/>
  <text x="760" y="75" fill="${C.paper}" font-family="${DISPLAY}" font-size="18" font-weight="600">五子棋 · 15×15</text>
  <rect x="766" y="118" width="310" height="310" rx="8" fill="${C.goban}" stroke="#BBA173" stroke-width="6"/>
  <circle cx="892" cy="244" r="10" fill="#17171B"/>
  <circle cx="922" cy="244" r="10" fill="#FFFFFF" stroke="#999"/>
  <circle cx="922" cy="274" r="10" fill="#17171B"/>
  <text x="1116" y="182" fill="${C.pine}" font-family="${DISPLAY}" font-size="24" font-weight="600">黑棋落子</text>
  ${btn(1116, 212, 236, 40, "人机对弈 / 同屏双人", "tint", 13.5)}
  ${btn(1116, 268, 236, 40, "重新开局", "soft", 13.5)}
  <!-- Observatory Weather Terminal -->
  ${card(42, 480, 1356, 382, { rx: 16 })}
  <rect x="42" y="480" width="1356" height="54" rx="14" fill="#193A34"/>
  <text x="68" y="513" fill="${C.paper}" font-family="${DISPLAY}" font-size="18" font-weight="600">女川町气象与天象观测终端 · 38°26′N 141°26′E</text>
  <rect x="68" y="554" width="1304" height="148" rx="13" fill="#183B36"/>
  <text x="104" y="638" fill="${C.paper}" font-family="${DISPLAY}" font-size="64" font-weight="500">18.5°C</text>
  <text x="348" y="614" fill="#DFC793" font-family="${DISPLAY}" font-size="22" font-weight="600">晴朗微风 · 东南风 3.2 m/s</text>
  <text x="348" y="648" fill="#BFD2C6" font-family="${MONO}" font-size="13.5">日出 06:44  ·  日落 16:28  ·  月相 上弦月 54%</text>
  ${["今日", "周五", "周六", "周日", "周一", "周二", "周三"]
    .map((d, i) => {
      const dx = 68 + i * 188;
      const today = i === 0;
      return `<g>
        <rect x="${dx}" y="720" width="176" height="118" rx="11" fill="${today ? C.forest : C.paper}" stroke="${today ? C.forest : C.line}"/>
        <text x="${dx + 88}" y="756" text-anchor="middle" fill="${today ? C.paper : C.ink}" font-family="${FONT}" font-size="14" font-weight="600">${d}</text>
        <text x="${dx + 88}" y="808" text-anchor="middle" fill="${today ? "#F0DBAF" : C.muted}" font-family="${MONO}" font-size="14">19° / 10°</text>
      </g>`;
    })
    .join("")}
`,
);

// 06 Instruments & Blackboard
const svg06 = wrapSvg(
  "06_instruments_and_blackboard",
  `
  <rect width="1440" height="900" fill="${C.mist}"/>
  <!-- Blackboard -->
  ${card(42, 38, 672, 410, { rx: 16 })}
  <text x="68" y="76" fill="${C.pine}" font-family="${DISPLAY}" font-size="20" font-weight="600">教室黑板留言</text>
  <rect x="68" y="98" width="620" height="320" rx="8" fill="#234439" stroke="${C.wood}" stroke-width="7"/>
  <text x="102" y="160" fill="#FFFFFF" font-family="${HAND}" font-size="30">距离学园祭还有 14 天！</text>
  <text x="102" y="210" fill="#F0DBAF" font-family="${HAND}" font-size="24">值日生：小林美园 · 神谷圆珠</text>
  <!-- Radio Console -->
  ${card(738, 38, 660, 410, { rx: 16 })}
  <rect x="762" y="62" width="290" height="362" rx="14" fill="#1D3E36"/>
  <circle cx="907" cy="206" r="94" fill="#202825" stroke="#141C19" stroke-width="5"/>
  <circle cx="907" cy="206" r="34" fill="#D6BD8F"/>
  <text x="907" y="346" text-anchor="middle" fill="${C.paper}" font-family="${DISPLAY}" font-size="18">午后樱花坂 · 校内放送</text>
  ${["01 樱花大道午休铃", "02 女川海风协奏曲", "03 放学后的夕阳", "04 音乐室练习曲"]
    .map((t, i) => {
      const ty = 72 + i * 86;
      const on = i === 0;
      return `<g>
        <rect x="1074" y="${ty}" width="300" height="72" rx="10" fill="${on ? C.tint : C.mist}" stroke="${C.line}"/>
        ${on ? `<rect x="1074" y="${ty}" width="4" height="72" rx="2" fill="${C.brass}"/>` : ""}
        <text x="1096" y="${ty + 42}" fill="${on ? C.accent : C.ink}" font-family="${FONT}" font-size="14.5" font-weight="600">${t}</text>
      </g>`;
    })
    .join("")}
  <!-- Piano Stage Dock -->
  <rect x="42" y="476" width="1356" height="386" rx="16" fill="#1E4138" stroke="#4D6A5E"/>
  <rect x="42" y="858" width="1356" height="4" rx="2" fill="${C.brass}"/>
  <text x="76" y="520" fill="${C.paper}" font-family="${DISPLAY}" font-size="20" font-weight="600">音乐室立式钢琴 · C4 – C6</text>
  <rect x="76" y="544" width="1288" height="66" rx="8" fill="#112D28"/>
  <text x="720" y="584" text-anchor="middle" fill="#E4C483" font-family="${MONO}" font-size="18">♪ C4 · E4 · G4</text>
  ${Array.from({ length: 15 }, (_, i) => {
    const kx = 76 + i * 85.8;
    const pressed = i === 2;
    return `<rect x="${kx}" y="630" width="83" height="202" rx="4" fill="${pressed ? "#E6D0A0" : "#FFFEFA"}" stroke="#C8CFC3"/>`;
  }).join("")}
  ${[0, 1, 3, 4, 5, 7, 8, 10, 11, 12]
    .map((pos) => `<rect x="${132 + pos * 85.8}" y="630" width="48" height="122" rx="4" fill="#17241F"/>`)
    .join("")}
`,
);

// 07 Portal BBS & Contacts
const svg07 = wrapSvg(
  "07_portal_bbs_and_contacts",
  `
  <rect width="1440" height="900" fill="${C.mist}"/>
  ${portalHeader(0)}
  <!-- Left: Archival BBS Table -->
  ${card(36, 94, 796, 770, { rx: 14 })}
  <rect x="36" y="94" width="796" height="3" rx="1.5" fill="${C.brass}"/>
  <text x="64" y="138" fill="${C.pine}" font-family="${DISPLAY}" font-size="21" font-weight="600">千岁樱学园 BBS</text>
  ${btn(718, 114, 92, 36, "发布主题", "primary", 13)}
  <rect x="36" y="164" width="796" height="38" fill="${C.mist}"/>
  <text x="64" y="188" fill="${C.muted}" font-family="${FONT}" font-size="12.5">回复</text>
  <text x="140" y="188" fill="${C.muted}" font-family="${FONT}" font-size="12.5">主题</text>
  <text x="646" y="188" fill="${C.muted}" font-family="${FONT}" font-size="12.5">作者</text>
  ${[
    ["置顶", "【公告】千岁樱学园主题系统上线（蒙德里安 / 千岁樱书院）", "学生会", "42"],
    ["精华", "天台观测终端的冬日星空拍摄心得分享", "小林美园", "28"],
    ["摄影", "一年A班全新木质钢琴室装修打卡", "樱庭星纪", "19"],
    ["日常", "今天放送室循环播放的曲目名字是什么呀？", "上条伊势", "15"],
    ["社团", "音乐社午休排练招募鼓手与吉他手", "神谷圆珠", "11"],
  ]
    .map(([tag, title, author, rep], i) => {
      const ry = 216 + i * 74;
      return `<g>
        <rect x="62" y="${ry + 12}" width="40" height="26" rx="6" fill="${i === 0 ? "#F5ECDA" : C.mist}"/>
        <text x="82" y="${ry + 30}" text-anchor="middle" fill="${i === 0 ? "#765729" : C.accent}" font-family="${MONO}" font-size="12.5" font-weight="700">${rep}</text>
        <rect x="136" y="${ry + 14}" width="42" height="22" rx="5" fill="${i === 0 ? C.tint : "#F5ECDA"}"/>
        <text x="157" y="${ry + 29}" text-anchor="middle" fill="${i === 0 ? C.accent : "#765729"}" font-family="${FONT}" font-size="11" font-weight="600">${tag}</text>
        <text x="190" y="${ry + 30}" fill="${C.ink}" font-family="${FONT}" font-size="14.5" font-weight="600">${title}</text>
        <text x="646" y="${ry + 30}" fill="${C.muted}" font-family="${FONT}" font-size="13">${author}</text>
        <line x1="56" y1="${ry + 62}" x2="812" y2="${ry + 62}" stroke="${C.line}"/>
      </g>`;
    })
    .join("")}
  <!-- Right: Contacts & DM -->
  ${card(856, 94, 548, 770, { rx: 14 })}
  <rect x="856" y="94" width="548" height="3" rx="1.5" fill="${C.brass}"/>
  <text x="884" y="138" fill="${C.pine}" font-family="${DISPLAY}" font-size="21" font-weight="600">通讯录与私聊</text>
  <rect x="856" y="160" width="206" height="704" fill="${C.paper}"/>
  <line x1="1062" y1="160" x2="1062" y2="864" stroke="${C.line}"/>
  <rect x="866" y="182" width="186" height="64" rx="10" fill="${C.tint}"/>
  <rect x="866" y="182" width="3" height="64" rx="1.5" fill="${C.brass}"/>
  <circle cx="896" cy="214" r="18" fill="#EFDFDC"/>
  <text x="924" y="210" fill="${C.ink}" font-family="${FONT}" font-size="14" font-weight="600">上条伊势</text>
  <text x="924" y="230" fill="${C.accent}" font-family="${FONT}" font-size="11.5">● 游戏中在线</text>
  <!-- Bubbles -->
  <rect x="1086" y="206" width="218" height="44" rx="12" fill="${C.paper}" stroke="${C.line}"/>
  <text x="1102" y="233" fill="${C.ink}" font-family="${FONT}" font-size="13.5">新书院主题的配色好舒服！</text>
  <rect x="1142" y="270" width="236" height="44" rx="12" fill="${C.forest}"/>
  <text x="1160" y="297" fill="${C.paper}" font-family="${FONT}" font-size="13.5">设置里可以随时切换两套主题~</text>
`,
);

// 08 Portal Profile, Resources & New Settings Theme Switcher
const svg08 = wrapSvg(
  "08_portal_profile_and_resources",
  `
  <rect width="1440" height="900" fill="${C.mist}"/>
  ${portalHeader(4)}
  <!-- Top: Profile Dossier + Brass Filigree Portrait -->
  ${card(42, 90, 740, 384, { rx: 15 })}
  <rect x="42" y="90" width="740" height="3" rx="1.5" fill="${C.brass}"/>
  <image href="${crestHref}" x="68" y="114" width="44" height="44"/>
  <text x="126" y="138" fill="${C.pine}" font-family="${DISPLAY}" font-size="24" font-weight="600">小林美园</text>
  <text x="126" y="158" fill="${C.muted}" font-family="${MONO}" font-size="12">一年A班 · ID 10001</text>
  <rect x="664" y="122" width="90" height="28" rx="14" fill="${C.tint}"/>
  <text x="709" y="140" text-anchor="middle" fill="${C.accent}" font-family="${FONT}" font-size="12" font-weight="600">● 在线</text>
  <text x="68" y="206" fill="${C.muted}" font-family="${FONT}" font-size="13">角色姓名：小林美园　　活动团体：轻音部　　身高：161 cm</text>
  <line x1="68" y1="224" x2="454" y2="224" stroke="${C.line}"/>
  <text x="68" y="262" fill="${C.ink}" font-family="${FONT}" font-size="13.5">温柔细致的一年级学生，课余常在音乐室练琴或在天台观星。</text>
  <!-- Filigree Portrait Box -->
  <rect x="494" y="110" width="264" height="342" rx="12" fill="#E6E5D8"/>
  <rect x="508" y="124" width="236" height="314" rx="8" stroke="#9C8147" stroke-opacity="0.48"/>
  ${
    portraitUri
      ? `<image href="${portraitUri}" x="536" y="148" width="180" height="236" preserveAspectRatio="xMidYMin slice"/>`
      : `<rect x="536" y="148" width="180" height="236" fill="#FFFDF6" stroke="#AD9D71"/>`
  }
  <!-- Top-Right: VR Campus Resources -->
  ${card(808, 90, 590, 384, { rx: 15 })}
  <rect x="808" y="90" width="590" height="3" rx="1.5" fill="${C.forest}"/>
  <text x="836" y="134" fill="${C.pine}" font-family="${DISPLAY}" font-size="22" font-weight="600">VR 校园客户端资源</text>
  <rect x="836" y="158" width="256" height="196" rx="13" fill="${C.forest}"/>
  <text x="860" y="220" fill="#E2CD9E" font-family="${DISPLAY}" font-size="38" font-weight="500">WIN</text>
  <text x="860" y="256" fill="${C.paper}" font-family="${FONT}" font-size="14">Windows 桌面客户端</text>
  ${btn(860, 294, 140, 38, "下载客户端", "brass", 13)}
  <rect x="1114" y="158" width="256" height="196" rx="13" fill="#465D56"/>
  <text x="1138" y="220" fill="#CEDDCF" font-family="${DISPLAY}" font-size="38" font-weight="500">APK</text>
  <text x="1138" y="256" fill="${C.paper}" font-family="${FONT}" font-size="14">Android 移动客户端</text>
  ${btn(1138, 294, 140, 38, "下载客户端", "soft", 13)}
  <!-- Bottom Full-Width: Web Portal Settings Theme Switcher -->
  ${card(42, 498, 1356, 366, { rx: 15 })}
  <text x="74" y="544" fill="${C.pine}" font-family="${DISPLAY}" font-size="22" font-weight="600">网页门户设置 · 界面主题切换</text>
  <text x="74" y="568" fill="${C.muted}" font-family="${FONT}" font-size="13">网页端与 3D 客户端共享 localStorage 偏好，切换后立即同步生效</text>
  <!-- Mondrian Option -->
  ${card(74, 594, 628, 174, { rx: 13, fill: C.mist, shadow: false })}
  <text x="102" y="632" fill="${C.ink}" font-family="${FONT}" font-size="17" font-weight="700">蒙德里安扁平</text>
  <text x="102" y="654" fill="${C.muted}" font-family="${MONO}" font-size="12">Mondrian Flat</text>
  <text x="102" y="688" fill="${C.muted}" font-family="${FONT}" font-size="13">黑白灰架构线配宝蓝、明黄、朱红，零圆角零阴影的高辨识度几何扁平风格。</text>
  ${["#FFFFFF", "#111111", "#1D4ED8", "#FACC15"]
    .map((hex, i) => `<circle cx="${114 + i * 32}" cy="734" r="11" fill="${hex}" stroke="${C.rule}"/>`)
    .join("")}
  <!-- Sakura Option (Selected) -->
  ${card(734, 594, 632, 174, { rx: 13, fill: C.paper, stroke: C.forest, sw: 2 })}
  <text x="762" y="632" fill="${C.pine}" font-family="${DISPLAY}" font-size="19" font-weight="700">千岁樱书院</text>
  <text x="762" y="654" fill="${C.muted}" font-family="${MONO}" font-size="12">Sakura Collegium</text>
  <rect x="1256" y="614" width="84" height="28" rx="14" fill="${C.tint}"/>
  <text x="1298" y="632" text-anchor="middle" fill="${C.accent}" font-family="${FONT}" font-size="12" font-weight="700">当前使用</text>
  <text x="762" y="688" fill="${C.muted}" font-family="${FONT}" font-size="13">纸白、松墨与黄铜配色，衬线标题、月桂校徽与温润圆角纸质层次。</text>
  ${["#FFFEFA", "#235749", "#AD9058", "#AA6866"]
    .map((hex, i) => `<circle cx="${774 + i * 32}" cy="734" r="11" fill="${hex}" stroke="${C.rule}"/>`)
    .join("")}
  <text x="74" y="822" fill="${C.ink}" font-family="${FONT}" font-size="14" font-weight="600">明暗外观：浅色 / 深色　　　　动态效果：开启 / 减弱</text>
`,
);

const svgFiles = [
  ["01_login_screen.svg", "01 登录页（月桂校徽与纸纹拖尾）", svg01],
  ["02_campus_hud_and_map.svg", "02 校园 HUD 与地图", svg02],
  ["03_phone_and_camera.svg", "03 随身终端、主题设置与相机", svg03],
  ["04_room_decor_editor.svg", "04 室内装修编辑器", svg04],
  ["05_interactive_modals.svg", "05 留言本、五子棋与观测终端", svg05],
  ["06_instruments_and_blackboard.svg", "06 黑板、放送室与立式钢琴", svg06],
  ["07_portal_bbs_and_contacts.svg", "07 门户 BBS 与通讯录私聊", svg07],
  ["08_portal_profile_and_resources.svg", "08 个人档案、资源下载与门户设置", svg08],
];

for (const [fname, , content] of svgFiles) {
  fs.writeFileSync(path.join(OUT_DIR, fname), content, "utf-8");
}

function scopeSvgIds(svg, prefix) {
  const ids = new Set();
  svg.replace(/\bid="([^"]+)"/g, (_, id) => {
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
// 4. Showcase HTML & README_FIGMA.md
// ============================================================================
const artboardsHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>千岁樱学园 UI — Sakura Collegium 千岁樱书院规范版</title>
  <style>
${FONT_FACE_CSS}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: ${FONT};
      color: ${C.ink};
      background: ${C.mist};
      padding: 24px 20px 56px;
    }
    .shell { max-width: 1320px; margin: 0 auto; display: flex; flex-direction: column; gap: 22px; }
    .topbar {
      position: sticky; top: 12px; z-index: 20;
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px;
      padding: 14px 18px; background: ${C.paper}; border: 1px solid ${C.line}; border-radius: 15px;
      box-shadow: 0 8px 24px rgba(21, 63, 54, 0.08);
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand img { height: 28px; width: auto; display: block; }
    .swatches { display: flex; gap: 6px; }
    .sw { width: 16px; height: 16px; border-radius: 50%; border: 1px solid ${C.rule}; }
    .tabs { display: flex; flex-wrap: wrap; gap: 6px; }
    .tab-btn {
      padding: 6px 12px; border: 1px solid ${C.line}; border-radius: 8px;
      background: ${C.paper}; color: ${C.muted};
      font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .tab-btn.active { background: ${C.tint}; border-color: #9BBBA8; color: ${C.accent}; }
    .boards { display: flex; flex-direction: column; gap: 26px; }
    .board {
      background: ${C.paper}; border: 1px solid ${C.line}; border-radius: 15px;
      padding: 16px; box-shadow: 0 6px 20px rgba(21, 63, 54, 0.06);
    }
    .board.hidden { display: none; }
    .board-head { display: flex; justify-content: space-between; align-items: center; padding: 0 2px 10px; }
    .board-title { font-size: 14px; font-weight: 700; color: ${C.pine}; }
    .board-file { font-family: Consolas, monospace; font-size: 11.5px; color: ${C.muted}; }
    .svg-box { border: 1px solid ${C.line}; border-radius: 10px; overflow: hidden; background: ${C.paper}; }
    .svg-box svg { display: block; width: 100%; height: auto; }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <img src="${crestHref}" alt="校徽" />
        <img src="${nameHref}" alt="千岁樱学园" />
        <div class="swatches">
          <span class="sw" style="background:${C.paper}"></span>
          <span class="sw" style="background:${C.forest}"></span>
          <span class="sw" style="background:${C.brass}"></span>
          <span class="sw" style="background:${C.blush}"></span>
          <span class="sw" style="background:${C.ink}"></span>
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
        <div class="svg-box">${scopeSvgIds(content.replace(/^<\?xml[^>]*>\s*/i, ""), `sk${i + 1}`)}</div>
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

const readme = `# 「千岁樱学园」UI — 千岁樱书院（Sakura Collegium）规范化版

本目录仿照 \`细调修改/UI修改意见/figma-export-current\` 的工程化规范，基于朋友提交的原稿 \`细调修改/UI修改意见/sakura-collegium\` 提炼并规范化生成（由 \`node app/tools/export_figma_ui_sakura_collegium.mjs\` 导出），并与项目中实际落地的 \`app/client/src/themes/sakuraCollegium.css\` 及主题系统保持同步。

## 规范化设计语言
1. **纸白 · 松墨 · 森绿 · 黄铜 · 绯樱色板**：
   - 浅色模式：底纸 \`#F3F4EF\`、卡片纸白 \`#FFFEFA\`、松墨文字 \`#233B35\`、森绿主强调 \`#235749\`、黄铜细线 \`#AD9058\` / \`#9E7B3E\`、绯樱警示 \`#AA6866\`。
   - 深色模式：松墨夜底 \`#14241F\`、深绿纸面 \`#1C302A\`、浅纸文字 \`#E5EBE3\`、松针青强调 \`#9BCDB7\`、亮黄铜 \`#CBAD76\`。
2. **字阶与字体体系**：常规正文沿用项目 \`方正品尚黑简体\`，主标题与时钟数字引入衬线显示字体（Baskerville / Georgia / Noto Serif SC），黑板与留言本继续使用手写体 \`FZFengYKSJ\`。
3. **圆角与纸质层次**：统一使用 \`8px\`（控件）至 \`15–17px\`（卡片与弹窗）的温润圆角、1px 低对比度松绿细线边框与柔和阴影，3D 校园 HUD 采用松墨半透磨砂（\`backdrop-filter: blur(10px)\`）搭配黄铜高亮。
4. **真实校徽与动态登录页**：使用 \`/assets/ui/school_crest_blue.png\` 与 \`school_name_blue.png\` 蒙版着色适配深浅模式，保留月桂枝校徽徽章、女川町坐标与可开关的交互式纸格墨迹拖尾（\`PixelTrail\`）。
5. **双主题无缝切换（与蒙德里安扁平并存）**：
   - 网页门户：顶栏新增「设置」标签页，可一键在「蒙德里安扁平」与「千岁樱书院」间切换，并管理浅色/深色与动效偏好。
   - 3D 客户端：手机「设置」（\`Tab → 6\` 或 \`Esc → 设置\`）及登录页均支持实时切换两套主题，且通过 \`localStorage\` 与网页端自动同步。
`;

fs.writeFileSync(path.join(OUT_DIR, "README_FIGMA.md"), readme, "utf-8");

console.log(`[Sakura Collegium Export] Generated ${svgFiles.length} SVGs + tokens + ui-artboards.html + README in:`, OUT_DIR);
