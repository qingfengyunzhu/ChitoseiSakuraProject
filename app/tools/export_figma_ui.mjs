/**
 * Generates up-to-date Figma-editable UI assets for 千岁樱学园 (Japan Blues theme, Phase 1–5):
 * 1. japan-blues-figma-tokens.json          (Tokens Studio / W3C Design Tokens for Figma Variables)
 * 2. 01_login_screen.svg .. 08_portal_profile_and_resources.svg (8 Layered 1440x900 editable SVGs)
 * 3. ui-artboards.html                      (Real CSS artboards for html.to.design Figma plugin)
 * 4. README_FIGMA.md                        (Import guide & artboard index)
 *
 * Run:
 *   node app/tools/export_figma_ui.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.resolve(__dirname, "..", "..");
const OUT_DIR = path.join(WORKSPACE, "app", "figma-export");

fs.mkdirSync(OUT_DIR, { recursive: true });

// Remove legacy/stale SVGs before regenerating so the folder stays clean
for (const f of fs.readdirSync(OUT_DIR)) {
  if (/^\d{2}_.*\.svg$/i.test(f)) {
    fs.unlinkSync(path.join(OUT_DIR, f));
  }
}

// ============================================================================
// 1. Figma Design Tokens JSON (Japan Blues Light + Dark + Functional Accents)
// ============================================================================
const tokens = {
  $metadata: {
    tokenSetOrder: ["light", "dark", "global"],
    sourceTheme: "https://tweakcn.com/themes/cmmhql9yf000404jshrdebgfj (Japan Blues)",
    updatedAt: "2026-12-21",
  },
  global: {
    radius: {
      sm: { value: "6px", type: "borderRadius" },
      md: { value: "8px", type: "borderRadius" },
      lg: { value: "12px", type: "borderRadius" },
      xl: { value: "20px", type: "borderRadius" },
      pill: { value: "999px", type: "borderRadius" },
    },
    fontFamilies: {
      sans: { value: "Segoe UI, PingFang SC, Microsoft YaHei", type: "fontFamilies" },
      serif: { value: "Georgia, Songti SC, serif", type: "fontFamilies" },
      mono: { value: "Consolas, monospace", type: "fontFamilies" },
    },
    semantic: {
      onlineGreen: { value: "#38A169", type: "color" },
      decorValid: { value: "#34D399", type: "color" },
      decorInvalid: { value: "#F87171", type: "color" },
      chalkboardGreen: { value: "#1E3F31", type: "color" },
      gomokuWood: { value: "#DEB878", type: "color" },
      verdigrisCopper: { value: "#4F7A6E", type: "color" },
      taishoBrick: { value: "#9E4636", type: "color" },
    },
  },
  light: {
    background: { value: "#FAF9F5", type: "color" },
    foreground: { value: "#1E1E1E", type: "color" },
    card: { value: "#FAF9F5", type: "color" },
    popover: { value: "#FFFFFF", type: "color" },
    sidebar: { value: "#F5F4EE", type: "color" },
    primary: { value: "#64768E", type: "color", description: "oklch(0.554 0.046 257.417)" },
    primarySoft: { value: "#94A3B8", type: "color", description: "oklch(0.704 0.04 256.788)" },
    primaryForeground: { value: "#FFFFFF", type: "color" },
    secondary: { value: "#CFD7E2", type: "color", description: "oklch(0.869 0.022 252.894)" },
    secondaryForeground: { value: "#334155", type: "color" },
    muted: { value: "#E7E5E4", type: "color" },
    mutedForeground: { value: "#78716C", type: "color" },
    accent: { value: "#E9E6DC", type: "color" },
    accentForeground: { value: "#1B1D27", type: "color" },
    border: { value: "#D6D3D1", type: "color" },
    destructive: { value: "#C43B49", type: "color" },
  },
  dark: {
    background: { value: "#262624", type: "color" },
    foreground: { value: "#C3C0B6", type: "color" },
    card: { value: "#262624", type: "color" },
    cardForeground: { value: "#FAF9F5", type: "color" },
    popover: { value: "#30302E", type: "color" },
    sidebar: { value: "#1F1E1D", type: "color" },
    primary: { value: "#BAE6FD", type: "color", description: "oklch(0.901 0.058 230.902)" },
    primaryForeground: { value: "#1E1E1E", type: "color" },
    secondary: { value: "#373733", type: "color" },
    secondaryForeground: { value: "#FAF9F5", type: "color" },
    muted: { value: "#1B1B19", type: "color" },
    mutedForeground: { value: "#B7B5A9", type: "color" },
    accent: { value: "#32312C", type: "color" },
    border: { value: "#3E3E38", type: "color" },
    destructive: { value: "#EF4444", type: "color" },
  },
};

fs.writeFileSync(
  path.join(OUT_DIR, "japan-blues-figma-tokens.json"),
  JSON.stringify(tokens, null, 2),
  "utf-8",
);

const FONT = "Segoe UI, PingFang SC, Microsoft YaHei, sans-serif";
const MONO = "Consolas, ui-monospace, monospace";
const C = {
  bg: "#FAF9F5",
  card: "#FFFFFF",
  sidebar: "#F5F4EE",
  fg: "#1E1E1E",
  muted: "#78716C",
  border: "#D6D3D1",
  primary: "#64768E",
  primaryDark: "#35557A",
  primaryText: "#FFFFFF",
  secondary: "#CFD7E2",
  secondaryText: "#334155",
  accent: "#E9E6DC",
  scene: "#DCE7F2",
  nightScene: "#162032",
  danger: "#C43B49",
  green: "#38A169",
};

function wrapSvg(id, body, w = 1440, h = 900) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">
  <defs>
    <filter id="cardShadow" x="-10%" y="-10%" width="120%" height="125%">
      <feDropShadow dx="0" dy="6" stdDeviation="10" flood-color="#181E2A" flood-opacity="0.10" />
    </filter>
  </defs>
  <g id="${id}">
${body}
  </g>
</svg>
`;
}

// ============================================================================
// 01 / Minimalist Geometric Login Screen (Shared by Client & Web Portal)
// ============================================================================
const svg01Login = wrapSvg(
  "01_Minimal_Login_Screen",
  `
    <rect id="Background" width="1440" height="900" fill="${C.bg}" />

    <!-- Flat Architectural Color-Block Decorations -->
    <g id="Geometric_Color_Blocks">
      <rect x="0" y="0" width="240" height="320" fill="${C.secondary}" fill-opacity="0.45" />
      <rect x="1220" y="540" width="220" height="360" fill="${C.primary}" fill-opacity="0.16" />
      <rect x="1120" y="0" width="320" height="86" fill="${C.accent}" fill-opacity="0.85" />
      <rect x="0" y="790" width="420" height="110" fill="${C.accent}" fill-opacity="0.7" />
    </g>

    <!-- Centered Brand + Login Frame -->
    <g id="Login_Frame">
      <g id="Brand_Header">
        <rect x="470" y="186" width="54" height="5" rx="2.5" fill="${C.primary}" />
        <text x="470" y="246" fill="#1E293B" font-family="Georgia, Songti SC, serif" font-size="42" font-weight="700">千歳桜学園高等学校</text>
        <text x="472" y="274" fill="${C.primary}" font-family="Georgia, serif" font-size="13" letter-spacing="2.2">CHITOSEISAKURA GAKUEN SENIOR HIGH SCHOOL</text>
      </g>

      <g id="Login_Panel" filter="url(#cardShadow)">
        <rect x="470" y="310" width="500" height="364" rx="12" fill="${C.card}" stroke="${C.border}" />

        <g id="Field_Account">
          <text x="510" y="362" fill="${C.fg}" font-family="${FONT}" font-size="13" font-weight="600">账号</text>
          <rect x="510" y="374" width="420" height="44" rx="8" fill="${C.bg}" stroke="${C.border}" />
          <text x="526" y="401" fill="${C.fg}" font-family="${MONO}" font-size="14">10001</text>
        </g>

        <g id="Field_Password">
          <text x="510" y="446" fill="${C.fg}" font-family="${FONT}" font-size="13" font-weight="600">密码</text>
          <rect x="510" y="458" width="420" height="44" rx="8" fill="${C.bg}" stroke="${C.border}" />
          <text x="526" y="485" fill="${C.muted}" font-family="${FONT}" font-size="15">••••••••••••</text>
        </g>

        <g id="Button_Submit">
          <rect x="510" y="534" width="420" height="46" rx="8" fill="${C.primary}" />
          <text x="704" y="562" fill="#FFFFFF" font-family="${FONT}" font-size="15" font-weight="600">确定</text>
        </g>

        <text x="892" y="646" fill="${C.muted}" font-family="${FONT}" font-size="12">服务器</text>
      </g>
    </g>
`,
);

// ============================================================================
// 02 / Minimal Realistic In-Game HUD + Full Campus Map Overlay (1F-4F)
// ============================================================================
const svg02HudMap = wrapSvg(
  "02_Campus_HUD_And_Map",
  `
    <!-- 3D Campus Viewport Placeholder -->
    <rect id="Viewport_3D" width="1440" height="900" fill="#2A394E" />
    <text x="515" y="438" fill="#FFFFFF" fill-opacity="0.22" font-family="${FONT}" font-size="22" font-weight="600">3D 第一人称校园画面（Three.js + 女川町实时星空/气象）</text>
    <circle id="FP_Crosshair" cx="720" cy="450" r="3" fill="#FFFFFF" stroke="#0F172A" />

    <!-- Top-Left: Exit (ESC) + Skeuomorphic Phone (TAB) -->
    <g id="HUD_TopLeft" filter="url(#cardShadow)">
      <rect x="18" y="18" width="82" height="40" rx="10" fill="${C.bg}" fill-opacity="0.94" stroke="${C.border}" />
      <text x="32" y="43" fill="${C.fg}" font-family="${FONT}" font-size="15">⇥</text>
      <rect x="56" y="28" width="34" height="20" rx="5" fill="${C.sidebar}" stroke="${C.border}" />
      <text x="63" y="42" fill="${C.muted}" font-family="${MONO}" font-size="10" font-weight="700">ESC</text>

      <rect x="110" y="18" width="88" height="40" rx="10" fill="${C.bg}" fill-opacity="0.94" stroke="${C.border}" />
      <rect x="124" y="25" width="18" height="26" rx="4" fill="#334155" />
      <rect x="127" y="29" width="12" height="16" rx="1.5" fill="#DCE7F2" />
      <rect x="152" y="28" width="36" height="20" rx="5" fill="${C.sidebar}" stroke="${C.border}" />
      <text x="159" y="42" fill="${C.muted}" font-family="${MONO}" font-size="10" font-weight="700">TAB</text>
    </g>

    <!-- Top-Center: Real-Time JST (UTC+9) Clock -->
    <g id="HUD_TopCenter_JST_Clock" filter="url(#cardShadow)">
      <rect x="640" y="18" width="160" height="36" rx="10" fill="${C.bg}" fill-opacity="0.92" stroke="${C.border}" />
      <text x="664" y="41" fill="${C.fg}" font-family="${MONO}" font-size="14" font-weight="700">26/12/21 23:50</text>
    </g>

    <!-- Top-Right: Live Minimap (1F-4F Auto Follow) -->
    <g id="HUD_TopRight_Minimap" filter="url(#cardShadow)">
      <rect x="1256" y="18" width="166" height="166" rx="12" fill="#ECEBE4" stroke="${C.border}" stroke-width="1.5" />
      <!-- Schematic campus floorplan preview -->
      <rect x="1276" y="46" width="88" height="58" fill="#D3E2EF" stroke="#5A7496" />
      <rect x="1374" y="54" width="36" height="44" fill="#D3E2EF" stroke="#5A7496" />
      <rect x="1364" y="72" width="10" height="8" fill="#FAF9F5" stroke="#5A7496" />
      <rect x="1290" y="114" width="60" height="34" fill="#DFE8DF" />
      <text x="1308" y="80" fill="#263C54" font-family="${FONT}" font-size="9" font-weight="700">一年A班</text>
      <text x="1377" y="79" fill="#263C54" font-family="${FONT}" font-size="8" font-weight="700">体育馆</text>
      <!-- Player heading cone -->
      <circle cx="1339" cy="101" r="14" fill="#4A6B8E" fill-opacity="0.24" />
      <polygon points="1339,94 1344,106 1339,103 1334,106" fill="${C.primaryDark}" stroke="#FFFFFF" />
      <!-- Floor pill & M shortcut -->
      <rect x="1264" y="26" width="28" height="18" rx="4" fill="#FFFFFF" stroke="${C.border}" />
      <text x="1271" y="39" fill="#263C54" font-family="${MONO}" font-size="10" font-weight="700">1F</text>
      <rect x="1394" y="158" width="20" height="18" rx="4" fill="#FFFFFF" stroke="${C.border}" />
      <text x="1400" y="171" fill="${C.fg}" font-family="${MONO}" font-size="10" font-weight="700">M</text>
    </g>

    <!-- Right-Center: Floating Orb Emote/Action Wheel (Expanded State) -->
    <g id="HUD_Emote_Wheel_Expanded" filter="url(#cardShadow)">
      <!-- Mode switcher -->
      <rect x="1220" y="346" width="132" height="28" rx="14" fill="${C.bg}" stroke="${C.border}" />
      <rect x="1224" y="350" width="44" height="20" rx="10" fill="${C.primary}" />
      <text x="1234" y="364" fill="#FFFFFF" font-family="${FONT}" font-size="11" font-weight="600">表情</text>
      <text x="1278" y="364" fill="${C.muted}" font-family="${FONT}" font-size="11">动作</text>
      <text x="1315" y="364" fill="${C.muted}" font-family="${MONO}" font-size="9">Shift</text>

      <!-- Fan items -->
      ${[
        [1248, 392, "1 😊 微笑", true],
        [1230, 434, "2 ❗ 惊讶", false],
        [1230, 476, "3 💭 思索", false],
        [1248, 518, "4 💢 生气", false],
      ]
        .map(
          ([x, y, lbl, active], idx) => `<g id="Emote_Item_${idx + 1}">
            <rect x="${x}" y="${y}" width="102" height="32" rx="16" fill="${active ? C.primary : C.card}" stroke="${active ? C.primary : C.border}" />
            <text x="${x + 14}" y="${y + 20}" fill="${active ? "#FFFFFF" : C.fg}" font-family="${FONT}" font-size="12" font-weight="600">${lbl}</text>
          </g>`,
        )
        .join("")}

      <!-- Floating Orb -->
      <circle cx="1394" cy="456" r="26" fill="${C.card}" stroke="${C.primary}" stroke-width="2.5" />
      <text x="1385" y="463" fill="${C.fg}" font-family="${FONT}" font-size="20">☺</text>
      <circle cx="1414" cy="476" r="10" fill="${C.primary}" />
      <text x="1410" y="480" fill="#FFFFFF" font-family="${MONO}" font-size="10" font-weight="700">C</text>
    </g>

    <!-- Bottom-Center: Stacked Interact Prompts (E / R / F) -->
    <g id="HUD_Interact_Prompts" filter="url(#cardShadow)">
      <rect x="576" y="758" width="288" height="36" rx="18" fill="${C.card}" fill-opacity="0.96" stroke="${C.border}" />
      <rect x="590" y="765" width="22" height="22" rx="5" fill="${C.primary}" />
      <text x="597" y="781" fill="#FFFFFF" font-family="${MONO}" font-size="12" font-weight="700">E</text>
      <text x="622" y="781" fill="${C.fg}" font-family="${FONT}" font-size="13" font-weight="600">查看「天文台 1F · 气象观测终端」</text>

      <rect x="612" y="802" width="216" height="34" rx="17" fill="${C.card}" fill-opacity="0.92" stroke="${C.border}" />
      <rect x="624" y="809" width="20" height="20" rx="5" fill="${C.secondary}" />
      <text x="630" y="823" fill="${C.secondaryText}" font-family="${MONO}" font-size="11" font-weight="700">F</text>
      <text x="652" y="823" fill="${C.fg}" font-family="${FONT}" font-size="12" font-weight="600">进入「一年A班」室内装修</text>
    </g>

    <!-- Bottom-Left: Minimal Chat Bar + Expand Toggle -->
    <g id="HUD_BottomLeft_Chat" filter="url(#cardShadow)">
      <rect x="18" y="838" width="318" height="44" rx="10" fill="${C.bg}" fill-opacity="0.92" stroke="${C.border}" />
      <text x="34" y="865" fill="${C.muted}" font-family="${FONT}" font-size="13">按 T 输入消息...</text>
      <rect x="296" y="846" width="32" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="307" y="865" fill="${C.fg}" font-family="${FONT}" font-size="13">⌃</text>
    </g>

    <!-- Center Inset Preview: Full Map Bar (1F / 2F / 3F / 4F + 2D / 3D) -->
    <g id="FullMap_Topbar_Preview" filter="url(#cardShadow)">
      <rect x="460" y="94" width="520" height="52" rx="12" fill="${C.bg}" fill-opacity="0.96" stroke="${C.border}" />
      <text x="478" y="124" fill="${C.muted}" font-family="${FONT}" font-size="11" font-weight="700">全图顶栏 [M]</text>
      <rect x="556" y="106" width="46" height="28" rx="6" fill="${C.primary}" />
      <text x="567" y="124" fill="#FFFFFF" font-family="${FONT}" font-size="12">平面</text>
      <rect x="606" y="106" width="42" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="619" y="124" fill="${C.fg}" font-family="${FONT}" font-size="12">3D</text>
      ${["1F", "2F", "3F", "4F"]
        .map(
          (fl, idx) => `<rect x="${666 + idx * 46}" y="106" width="40" height="28" rx="6" fill="${idx === 3 ? C.primary : C.card}" stroke="${idx === 3 ? C.primary : C.border}" />
            <text x="${678 + idx * 46}" y="124" fill="${idx === 3 ? "#FFFFFF" : C.fg}" font-family="${MONO}" font-size="12" font-weight="700">${fl}</text>`,
        )
        .join("")}
      <rect x="888" y="106" width="34" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="900" y="125" fill="${C.fg}" font-family="${FONT}" font-size="13">◎</text>
      <rect x="930" y="106" width="34" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="942" y="125" fill="${C.fg}" font-family="${FONT}" font-size="13">✕</text>
    </g>
`,
);

// ============================================================================
// 03 / Realistic Phone OS (Home + Settings Instrument Rebind) & Minimal Camera
// ============================================================================
const svg03PhoneCamera = wrapSvg(
  "03_Phone_OS_And_Camera",
  `
    <rect id="Background" width="1440" height="900" fill="${C.bg}" />
    <text x="48" y="54" fill="${C.fg}" font-family="${FONT}" font-size="20" font-weight="700">仿现实角色手机终端（主屏 / 乐器改键设置）&amp; 极简相机取景框</text>

    <!-- Left: Phone OS Home Screen -->
    <g id="Phone_Home_Screen" filter="url(#cardShadow)">
      <rect x="48" y="84" width="336" height="720" rx="34" fill="#2A3342" stroke="#1E293B" stroke-width="6" />
      <rect x="164" y="96" width="104" height="18" rx="9" fill="#0F172A" />
      <text x="72" y="110" fill="#E2E8F0" font-family="${MONO}" font-size="11" font-weight="600">23:50</text>
      <text x="322" y="110" fill="#E2E8F0" font-family="${MONO}" font-size="10">5G ▮▮▮</text>

      <!-- Big JST Clock -->
      <text x="136" y="220" fill="#FFFFFF" font-family="${FONT}" font-size="56" font-weight="300">23:50</text>
      <text x="150" y="248" fill="#CBD5E1" font-family="${FONT}" font-size="13">12月21日 星期一 JST</text>

      <!-- 6 Minimal OS App Icons (1-6 shortcuts) -->
      ${[
        ["1", "相机", "#3B4C63"],
        ["2", "相册", "#57738F"],
        ["3", "地图", "#4A7268"],
        ["4", "BBS", "#466384"],
        ["5", "通讯录", "#5D6C7E"],
        ["6", "设置", "#535861"],
      ]
        .map(([k, name, bg], i) => {
          const col = i % 3;
          const row = Math.floor(i / 3);
          const x = 86 + col * 96;
          const y = 344 + row * 116;
          return `<g id="Phone_OS_App_${k}">
            <rect x="${x}" y="${y}" width="66" height="66" rx="16" fill="${bg}" />
            <circle cx="${x + 56}" cy="${y + 10}" r="10" fill="#0F172A" fill-opacity="0.72" />
            <text x="${x + 52}" y="${y + 14}" fill="#FFFFFF" font-family="${MONO}" font-size="10" font-weight="700">${k}</text>
            <text x="${x + 33}" y="${y + 88}" text-anchor="middle" fill="#F1F5F9" font-family="${FONT}" font-size="12">${name}</text>
          </g>`;
        })
        .join("\n")}

      <rect x="166" y="782" width="100" height="5" rx="2.5" fill="#94A3B8" />
    </g>

    <!-- Middle: Phone Settings App (Theme + Instrument Keybinds) -->
    <g id="Phone_Settings_Screen" filter="url(#cardShadow)">
      <rect x="420" y="84" width="336" height="720" rx="34" fill="${C.bg}" stroke="#1E293B" stroke-width="6" />
      <rect x="424" y="122" width="328" height="42" fill="${C.sidebar}" />
      <text x="444" y="148" fill="${C.fg}" font-family="${FONT}" font-size="15">◂</text>
      <text x="570" y="148" fill="${C.fg}" font-family="${FONT}" font-size="15" font-weight="700">设置</text>

      <text x="444" y="192" fill="${C.muted}" font-family="${FONT}" font-size="11" font-weight="700">外观</text>
      <rect x="444" y="202" width="288" height="42" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="458" y="228" fill="${C.fg}" font-family="${FONT}" font-size="13">深色模式</text>
      <rect x="682" y="212" width="38" height="22" rx="11" fill="${C.border}" />
      <circle cx="693" cy="223" r="8" fill="#FFFFFF" />

      <text x="444" y="274" fill="${C.muted}" font-family="${FONT}" font-size="11" font-weight="700">乐器键位自定义</text>
      <text x="684" y="274" fill="${C.primary}" font-family="${FONT}" font-size="11">恢复默认</text>
      <rect x="444" y="284" width="90" height="30" rx="6" fill="${C.primary}" />
      <text x="466" y="304" fill="#FFFFFF" font-family="${FONT}" font-size="12">🎹 钢琴</text>
      <rect x="542" y="284" width="90" height="30" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="564" y="304" fill="${C.fg}" font-family="${FONT}" font-size="12">🎸 吉他</text>
      <rect x="640" y="284" width="92" height="30" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="656" y="304" fill="${C.fg}" font-family="${FONT}" font-size="12">🥁 架子鼓</text>

      ${[
        ["中音 Do (C4)", "Z"],
        ["中音 Re (D4)", "X"],
        ["中音 Mi (E4)", "C"],
        ["中音 Fa (F4)", "V"],
        ["高音 Do (C5)", "Q"],
      ]
        .map(
          ([lbl, key], i) => `<rect x="444" y="${328 + i * 40}" width="288" height="34" rx="6" fill="${C.card}" stroke="${C.border}" />
            <text x="458" y="${350 + i * 40}" fill="${C.fg}" font-family="${FONT}" font-size="12">${lbl}</text>
            <rect x="676" y="${334 + i * 40}" width="46" height="22" rx="5" fill="${C.sidebar}" stroke="${C.border}" />
            <text x="694" y="${349 + i * 40}" fill="${C.primaryDark}" font-family="${MONO}" font-size="11" font-weight="700">${key}</text>`,
        )
        .join("")}

      <text x="444" y="556" fill="${C.muted}" font-family="${FONT}" font-size="11" font-weight="700">常规操作键位</text>
      ${[
        ["场景 / 物品交互", "E"],
        ["座椅 / 床位交互", "R"],
        ["室内装修模式", "F"],
        ["完整地图（平面/3D）", "M"],
      ]
        .map(
          ([desc, k], i) => `<rect x="444" y="${568 + i * 38}" width="288" height="32" rx="6" fill="${C.card}" stroke="${C.border}" />
            <text x="458" y="${589 + i * 38}" fill="${C.fg}" font-family="${FONT}" font-size="12">${desc}</text>
            <text x="708" y="${589 + i * 38}" fill="${C.muted}" font-family="${MONO}" font-size="11" font-weight="700">${k}</text>`,
        )
        .join("")}

      <rect x="538" y="782" width="100" height="5" rx="2.5" fill="${C.border}" />
    </g>

    <!-- Right: Minimalist Smartphone Camera Viewfinder -->
    <g id="Camera_Viewfinder" filter="url(#cardShadow)">
      <rect x="794" y="120" width="600" height="650" rx="18" fill="#1C2736" stroke="${C.border}" />
      <!-- Top bar -->
      <rect x="794" y="120" width="600" height="54" rx="18" fill="#0F172A" fill-opacity="0.72" />
      <text x="822" y="153" fill="#FFFFFF" font-family="${FONT}" font-size="14">✕</text>
      <text x="1030" y="152" fill="#CBD5E1" font-family="${FONT}" font-size="12">⏱ 3秒</text>
      <text x="1102" y="152" fill="#FFFFFF" font-family="${FONT}" font-size="12">✦ 滤镜</text>
      <text x="1174" y="152" fill="#CBD5E1" font-family="${FONT}" font-size="12">⚙ 镜头</text>
      <text x="1246" y="152" fill="#CBD5E1" font-family="${FONT}" font-size="12">☺ 表情</text>

      <!-- Rule of thirds grid -->
      <line x1="994" y1="174" x2="994" y2="620" stroke="#FFFFFF" stroke-opacity="0.14" />
      <line x1="1194" y1="174" x2="1194" y2="620" stroke="#FFFFFF" stroke-opacity="0.14" />
      <line x1="794" y1="322" x2="1394" y2="322" stroke="#FFFFFF" stroke-opacity="0.14" />
      <line x1="794" y1="472" x2="1394" y2="472" stroke="#FFFFFF" stroke-opacity="0.14" />

      <!-- Collapsible Filter Drawer -->
      <rect x="824" y="566" width="540" height="44" rx="10" fill="#0F172A" fill-opacity="0.78" />
      ${["原图", "清新", "胶片", "暖阳", "冷蓝", "黑白"]
        .map(
          (f, idx) => `<rect x="${838 + idx * 86}" y="575" width="76" height="26" rx="13" fill="${idx === 1 ? C.primary : "#334155"}" />
            <text x="${862 + idx * 86}" y="592" fill="#FFFFFF" font-family="${FONT}" font-size="11">${f}</text>`,
        )
        .join("")}

      <!-- Bottom Camera Bar -->
      <rect x="794" y="622" width="600" height="148" rx="18" fill="#0F172A" fill-opacity="0.88" />
      <text x="1026" y="652" fill="#94A3B8" font-family="${FONT}" font-size="12">拍照</text>
      <text x="1082" y="652" fill="#FFFFFF" font-family="${FONT}" font-size="13" font-weight="700">自拍</text>
      <text x="1142" y="652" fill="#94A3B8" font-family="${FONT}" font-size="12">合影</text>

      <!-- Album Thumb + Shutter + Flip -->
      <rect x="846" y="684" width="50" height="50" rx="10" fill="#475569" stroke="#CBD5E1" />
      <circle cx="1094" cy="709" r="32" fill="#FFFFFF" fill-opacity="0.22" stroke="#FFFFFF" stroke-width="3" />
      <circle cx="1094" cy="709" r="24" fill="#FFFFFF" />
      <circle cx="1316" cy="709" r="24" fill="#334155" />
      <text x="1307" y="715" fill="#FFFFFF" font-family="${FONT}" font-size="18">⇄</text>
    </g>
`,
);

// ============================================================================
// 04 / 90° Top-Down Room Decoration Grid Editor (F Key)
// ============================================================================
const svg04DecorEditor = wrapSvg(
  "04_Room_Decor_Editor",
  `
    <!-- Top-down 3D room cutaway backdrop -->
    <rect id="Decor_Viewport" width="1440" height="900" fill="#2B323D" />

    <!-- Room Floor 0.5m Grid Representation -->
    <g id="Room_Grid_90deg">
      <rect x="280" y="130" width="880" height="540" fill="#5A3E28" stroke="#D6D3D1" stroke-width="4" />
      <!-- Grid lines -->
      ${Array.from({ length: 15 }, (_, i) => `<line x1="${335 + i * 55}" y1="130" x2="${335 + i * 55}" y2="670" stroke="#7FA8D4" stroke-opacity="0.38" />`).join("")}
      ${Array.from({ length: 9 }, (_, i) => `<line x1="280" y1="${184 + i * 54}" x2="1160" y2="${184 + i * 54}" stroke="#7FA8D4" stroke-opacity="0.38" />`).join("")}
      <!-- Doorway no-build red tiles -->
      <rect x="282" y="562" width="108" height="106" fill="#D94B4B" fill-opacity="0.36" />
      <text x="298" y="620" fill="#FECACA" font-family="${FONT}" font-size="11" font-weight="700">门口禁放区</text>
      <!-- Placed furniture examples -->
      <rect x="445" y="184" width="220" height="108" rx="4" fill="#234B3A" stroke="#C59B6D" stroke-width="3" />
      <text x="515" y="242" fill="#E2E8F0" font-family="${FONT}" font-size="12">黑板与讲台</text>
      <!-- Green valid ghost preview -->
      <rect x="720" y="346" width="165" height="108" rx="6" fill="#34D399" fill-opacity="0.35" stroke="#34D399" stroke-width="2.5" stroke-dasharray="6 4" />
      <text x="758" y="404" fill="#ECFDF5" font-family="${FONT}" font-size="12" font-weight="700">四人桌 · 可放置</text>
    </g>

    <!-- Top Editor Toolbar -->
    <g id="Decor_TopBar" filter="url(#cardShadow)">
      <rect x="24" y="18" width="1392" height="58" rx="12" fill="${C.bg}" fill-opacity="0.95" stroke="${C.border}" />
      <text x="44" y="53" fill="${C.fg}" font-family="${FONT}" font-size="16" font-weight="700">🏠 1F 一年A班 · 室内装修</text>
      <rect x="254" y="34" width="66" height="24" rx="12" fill="#FEF3C7" stroke="#F59E0B" />
      <text x="266" y="50" fill="#92400E" font-family="${FONT}" font-size="11" font-weight="700">未保存</text>
      <rect x="330" y="34" width="84" height="24" rx="12" fill="${C.secondary}" />
      <text x="342" y="50" fill="${C.secondaryText}" font-family="${FONT}" font-size="11" font-weight="600">已放 14 件</text>

      <!-- Action buttons -->
      <rect x="860" y="30" width="96" height="34" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="878" y="52" fill="${C.fg}" font-family="${FONT}" font-size="12" font-weight="600">↻ 旋转 [R]</text>
      <rect x="966" y="30" width="112" height="34" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="980" y="52" fill="${C.danger}" font-family="${FONT}" font-size="12" font-weight="600">✕ 选删 [X/⌫]</text>
      <rect x="1088" y="30" width="98" height="34" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="1104" y="52" fill="${C.fg}" font-family="${FONT}" font-size="12">清空房间</text>
      <rect x="1196" y="30" width="102" height="34" rx="8" fill="${C.primary}" />
      <text x="1214" y="52" fill="#FFFFFF" font-family="${FONT}" font-size="12" font-weight="600">💾 保存 [S]</text>
      <rect x="1308" y="30" width="92" height="34" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="1322" y="52" fill="${C.fg}" font-family="${FONT}" font-size="12">退出 [ESC]</text>
    </g>

    <!-- Bottom Asset Dock (Horizontal Wheel Scrollable) -->
    <g id="Decor_Bottom_Dock" filter="url(#cardShadow)">
      <rect x="24" y="724" width="1392" height="156" rx="14" fill="${C.bg}" fill-opacity="0.96" stroke="${C.border}" />
      <!-- Category Pills -->
      ${["全部", "桌椅", "柜架", "教学", "桌面", "乐器"]
        .map(
          (cat, i) => `<rect x="${44 + i * 74}" y="738" width="64" height="26" rx="13" fill="${i === 0 ? C.primary : C.card}" stroke="${i === 0 ? C.primary : C.border}" />
            <text x="${62 + i * 74}" y="755" fill="${i === 0 ? "#FFFFFF" : C.muted}" font-family="${FONT}" font-size="11" font-weight="600">${cat}</text>`,
        )
        .join("")}
      <text x="1050" y="755" fill="${C.muted}" font-family="${FONT}" font-size="11">左键放置 · 右键/ESC取消选择 · 滚轮横向滚动家具栏</text>

      <!-- Asset Cards -->
      ${[
        ["🪑", "课桌椅", "2×2", false],
        ["━", "四人桌", "3×3", true],
        ["📚", "书架", "4×1", false],
        ["🟩", "黑板与讲台", "8×4", false],
        ["🖥️", "一套计算机", "桌面", false],
        ["📖", "一套书本", "桌面", false],
        ["⚫", "五子棋棋盘", "桌面", false],
        ["🎹", "钢琴", "3×3", false],
        ["🎸", "吉他", "1×1", false],
        ["🥁", "架子鼓", "4×3", false],
      ]
        .map(([ico, name, dim, sel], idx) => {
          const x = 44 + idx * 135;
          return `<g id="Decor_Asset_${idx + 1}">
            <rect x="${x}" y="776" width="124" height="88" rx="10" fill="${sel ? "#EBF0F6" : C.card}" stroke="${sel ? C.primary : C.border}" stroke-width="${sel ? 2 : 1}" />
            <text x="${x + 50}" y="810" font-size="22">${ico}</text>
            <text x="${x + 62}" y="838" text-anchor="middle" fill="${C.fg}" font-family="${FONT}" font-size="12" font-weight="600">${name}</text>
            <text x="${x + 62}" y="854" text-anchor="middle" fill="${C.muted}" font-family="${MONO}" font-size="10">${dim}</text>
          </g>`;
        })
        .join("")}
    </g>
`,
);

// ============================================================================
// 05 / Interactive Modals: Book Guestbook + Gomoku + Observatory Weather Terminal
// ============================================================================
const svg05InteractiveModals = wrapSvg(
  "05_Book_Gomoku_Weather_Modals",
  `
    <rect id="Background" width="1440" height="900" fill="#ECEAE2" />
    <text x="42" y="46" fill="${C.fg}" font-family="${FONT}" font-size="20" font-weight="700">校园室内互动弹窗合集：教室留言本 / 五子棋 / 天文台女川町气象终端</text>

    <!-- Panel A: Book Guestbook (Top-Left) -->
    <g id="Modal_Book_Guestbook" filter="url(#cardShadow)">
      <rect x="42" y="72" width="664" height="390" rx="14" fill="${C.bg}" stroke="${C.border}" />
      <rect x="42" y="72" width="664" height="52" rx="14" fill="${C.sidebar}" />
      <text x="64" y="103" fill="${C.fg}" font-family="${FONT}" font-size="15" font-weight="700">📖 1F 一年A班 · 教室留言本</text>
      <rect x="420" y="84" width="76" height="28" rx="6" fill="${C.primary}" />
      <text x="434" y="102" fill="#FFFFFF" font-family="${FONT}" font-size="11">写新留言</text>
      <rect x="504" y="84" width="76" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="518" y="102" fill="${C.fg}" font-family="${FONT}" font-size="11">翻看历史</text>
      <rect x="590" y="84" width="96" height="28" rx="6" fill="${C.primary}" />
      <text x="602" y="102" fill="#FFFFFF" font-family="${FONT}" font-size="11">保存留言 [S]</text>

      <!-- Left lined text page -->
      <rect x="64" y="140" width="300" height="302" rx="8" fill="#FFFDF7" stroke="${C.border}" />
      <text x="80" y="168" fill="${C.muted}" font-family="${FONT}" font-size="11">左页 · 文字留言</text>
      ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<line x1="80" y1="${194 + i * 32}" x2="348" y2="${194 + i * 32}" stroke="#E5E0D5" />`).join("")}
      <text x="82" y="188" fill="${C.fg}" font-family="${FONT}" font-size="13">放学后和大家在教室下五子棋，</text>
      <text x="82" y="220" fill="${C.fg}" font-family="${FONT}" font-size="13">还在天文台4F看到了猎户座！</text>

      <!-- Right white doodle canvas -->
      <rect x="380" y="140" width="304" height="302" rx="8" fill="#FFFFFF" stroke="${C.border}" />
      <text x="396" y="168" fill="${C.muted}" font-family="${FONT}" font-size="11">右页 · 自由涂鸦画板</text>
      <path d="M430 280 Q490 200 540 270 T640 250" stroke="#64768E" stroke-width="3.5" fill="none" stroke-linecap="round" />
      <circle cx="534" cy="316" r="32" stroke="#C94A38" stroke-width="2.5" fill="none" />
      ${["#24292F", "#C94A38", "#3B6EA5", "#2E7D32"].map((col, idx) => `<circle cx="${404 + idx * 24}" cy="420" r="8" fill="${col}" />`).join("")}
      <text x="630" y="424" fill="${C.muted}" font-family="${FONT}" font-size="11">撤销 / 清空</text>
    </g>

    <!-- Panel B: 15x15 Gomoku (Top-Right) -->
    <g id="Modal_Gomoku" filter="url(#cardShadow)">
      <rect x="734" y="72" width="664" height="390" rx="14" fill="${C.bg}" stroke="${C.border}" />
      <rect x="734" y="72" width="664" height="52" rx="14" fill="${C.sidebar}" />
      <text x="756" y="103" fill="${C.fg}" font-family="${FONT}" font-size="15" font-weight="700">⚫ 桌面五子棋（15×15）</text>
      <rect x="1156" y="84" width="76" height="28" rx="6" fill="${C.primary}" />
      <text x="1170" y="102" fill="#FFFFFF" font-family="${FONT}" font-size="11">人机对战</text>
      <rect x="1240" y="84" width="76" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1254" y="102" fill="${C.fg}" font-family="${FONT}" font-size="11">联机对弈</text>
      <text x="1352" y="103" fill="${C.muted}" font-family="${FONT}" font-size="13">✕</text>

      <!-- Wooden 15x15 board -->
      <rect x="762" y="140" width="302" height="302" rx="8" fill="#DEB878" stroke="#A67C42" stroke-width="2" />
      ${Array.from({ length: 11 }, (_, i) => `<line x1="${782 + i * 26}" y1="160" x2="${782 + i * 26}" y2="420" stroke="#6E4E24" stroke-opacity="0.65" />`).join("")}
      ${Array.from({ length: 11 }, (_, i) => `<line x1="782" y1="${160 + i * 26}" x2="1042" y2="${160 + i * 26}" stroke="#6E4E24" stroke-opacity="0.65" />`).join("")}
      <circle cx="912" cy="290" r="10" fill="#1E1E1E" />
      <circle cx="938" cy="290" r="10" fill="#FFFFFF" stroke="#94A3B8" />
      <circle cx="912" cy="264" r="10" fill="#1E1E1E" />
      <circle cx="886" cy="264" r="10" fill="#FFFFFF" stroke="#94A3B8" />
      <circle cx="912" cy="316" r="10" fill="#1E1E1E" stroke="#EF4444" stroke-width="2" />

      <!-- Right Controls -->
      <rect x="1090" y="140" width="284" height="302" rx="10" fill="${C.card}" stroke="${C.border}" />
      <text x="1110" y="172" fill="${C.primary}" font-family="${FONT}" font-size="12" font-weight="700">当前回合：黑棋（你）</text>
      <rect x="1110" y="196" width="116" height="34" rx="8" fill="${C.primary}" />
      <text x="1142" y="217" fill="#FFFFFF" font-family="${FONT}" font-size="12">执黑先手</text>
      <rect x="1238" y="196" width="116" height="34" rx="8" fill="${C.bg}" stroke="${C.border}" />
      <text x="1270" y="217" fill="${C.fg}" font-family="${FONT}" font-size="12">执白后手</text>
      <rect x="1110" y="246" width="244" height="34" rx="8" fill="${C.bg}" stroke="${C.border}" />
      <text x="1216" y="267" fill="${C.fg}" font-family="${FONT}" font-size="12">悔棋</text>
      <rect x="1110" y="292" width="244" height="34" rx="8" fill="${C.bg}" stroke="${C.border}" />
      <text x="1202" y="313" fill="${C.fg}" font-family="${FONT}" font-size="12">重新开局</text>
    </g>

    <!-- Panel C: Observatory Weather & Astronomy Terminal (Bottom Full Width) -->
    <g id="Modal_Observatory_Weather_Terminal" filter="url(#cardShadow)">
      <rect x="42" y="486" width="1356" height="388" rx="14" fill="${C.bg}" stroke="${C.border}" />
      <rect x="42" y="486" width="1356" height="58" rx="14" fill="${C.sidebar}" />
      <text x="68" y="510" fill="${C.muted}" font-family="${MONO}" font-size="10">宫城县石卷市女川町 · 38.5°N, 141.5°E (JST UTC+9)</text>
      <text x="68" y="532" fill="${C.fg}" font-family="${FONT}" font-size="16" font-weight="700">🔭 千岁樱天文台 · 气象与星象观测终端</text>
      <rect x="1160" y="500" width="98" height="30" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="1178" y="520" fill="${C.fg}" font-family="${FONT}" font-size="12">↻ 刷新实况</text>
      <rect x="1268" y="500" width="108" height="30" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="1282" y="520" fill="${C.fg}" font-family="${FONT}" font-size="12">✕ 退出 [ESC]</text>

      <!-- Live Summary Row -->
      <rect x="68" y="560" width="640" height="96" rx="10" fill="${C.card}" stroke="${C.border}" />
      <text x="90" y="608" font-size="36">⛅</text>
      <text x="148" y="596" fill="${C.fg}" font-family="${FONT}" font-size="20" font-weight="700">4.8°C · 多云</text>
      <text x="148" y="620" fill="${C.muted}" font-family="${FONT}" font-size="12">云量 52% · 湿度 64% · 风速 14.2 km/h · 降水 0 mm</text>
      <text x="148" y="642" fill="${C.green}" font-family="${FONT}" font-size="11">● 实时气象 API（Open-Meteo）</text>

      <rect x="728" y="560" width="644" height="96" rx="10" fill="${C.card}" stroke="${C.border}" />
      <text x="750" y="586" fill="${C.primary}" font-family="${FONT}" font-size="13" font-weight="700">🌌 当前女川町实时天象</text>
      <text x="750" y="612" fill="${C.fg}" font-family="${FONT}" font-size="12">地方恒星时 (LST)：06h 14m   ·   太阳高度角：-72.4°   ·   北极星仰角：38.5°（正北）</text>
      <text x="750" y="638" fill="${C.muted}" font-family="${FONT}" font-size="12">当前天顶/高空主要星座：猎户座 · 金牛座 · 御夫座 · 双子座 · 仙后座</text>

      <!-- 7-Day Forecast Strip (Yesterday -> +5 Days) -->
      <text x="68" y="684" fill="${C.muted}" font-family="${FONT}" font-size="12" font-weight="700">昨天至未来五天天气预报（共 7 日）</text>
      ${[
        ["昨天 (12-20)", "☀️", "晴", "8° / 1°", false],
        ["今天 (12-21)", "⛅", "多云", "7° / 0°", true],
        ["明天 (12-22)", "☁️", "阴", "6° / 1°", false],
        ["后天 (12-23)", "❄️", "雪", "3° / -2°", false],
        ["周四 (12-24)", "⛅", "多云", "6° / 0°", false],
        ["周五 (12-25)", "☀️", "晴", "9° / 2°", false],
        ["周六 (12-26)", "☀️", "晴", "8° / 1°", false],
      ]
        .map(([dt, ic, cond, tmp, isToday], idx) => {
          const x = 68 + idx * 188;
          return `<g id="Forecast_Day_${idx + 1}">
            <rect x="${x}" y="698" width="176" height="156" rx="10" fill="${isToday ? "#EBF0F6" : C.card}" stroke="${isToday ? C.primary : C.border}" stroke-width="${isToday ? 2 : 1}" />
            <text x="${x + 88}" y="724" text-anchor="middle" fill="${isToday ? C.primaryDark : C.muted}" font-family="${FONT}" font-size="12" font-weight="700">${dt}</text>
            <text x="${x + 74}" y="766" font-size="26">${ic}</text>
            <text x="${x + 88}" y="794" text-anchor="middle" fill="${C.fg}" font-family="${FONT}" font-size="13" font-weight="600">${cond}</text>
            <text x="${x + 88}" y="818" text-anchor="middle" fill="${C.fg}" font-family="${MONO}" font-size="13" font-weight="700">${tmp}</text>
            <text x="${x + 88}" y="840" text-anchor="middle" fill="${C.muted}" font-family="${FONT}" font-size="10">🌅 06:44 · 🌇 16:22</text>
          </g>`;
        })
        .join("")}
    </g>
`,
);

// ============================================================================
// 06 / Musical Instruments (Piano / Guitar / Drum) + Blackboard + Radio
// ============================================================================
const svg06InstrumentsBlackboard = wrapSvg(
  "06_Instruments_Blackboard_Radio",
  `
    <rect id="Background" width="1440" height="900" fill="#232B38" />
    <text x="48" y="48" fill="#F1F5F9" font-family="${FONT}" font-size="20" font-weight="700">乐器演奏舞台 HUD（钢琴 / 吉他 / 架子鼓）&amp; 黑板涂鸦 / 校园广播</text>

    <!-- Left Top: Blackboard Chalk Modal -->
    <g id="Modal_Blackboard" filter="url(#cardShadow)">
      <rect x="48" y="76" width="664" height="360" rx="14" fill="${C.bg}" stroke="${C.border}" />
      <text x="70" y="110" fill="${C.fg}" font-family="${FONT}" font-size="15" font-weight="700">🟩 1F 一年A班 · 教室黑板</text>
      <rect x="520" y="90" width="84" height="28" rx="6" fill="${C.primary}" />
      <text x="536" y="108" fill="#FFFFFF" font-family="${FONT}" font-size="12">保存上墙</text>
      <rect x="614" y="90" width="76" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="636" y="108" fill="${C.fg}" font-family="${FONT}" font-size="12">关闭</text>

      <rect x="70" y="132" width="620" height="240" rx="8" fill="#1E3F31" stroke="#6B4423" stroke-width="6" />
      <text x="104" y="182" fill="#F8FAFC" font-family="${FONT}" font-size="18">值日生：小林 美园 · 上条 依瀬</text>
      <text x="104" y="218" fill="#FDE68A" font-family="${FONT}" font-size="15">放学后轻音部集合合奏 ♪</text>
      <path d="M460 210 Q510 160 560 220 T630 205" stroke="#FCA5A5" stroke-width="3" fill="none" />
      ${["#FFFFFF", "#FDE68A", "#FCA5A5", "#93C5FD"].map((col, idx) => `<circle cx="${88 + idx * 28}" cy="404" r="9" fill="${col}" stroke="${C.border}" />`).join("")}
      <text x="210" y="408" fill="${C.muted}" font-family="${FONT}" font-size="12">4 色粉笔 · 全服实时同步至 3D 教室黑板</text>
    </g>

    <!-- Right Top: 2F Broadcast Room Radio Modal -->
    <g id="Modal_Campus_Radio" filter="url(#cardShadow)">
      <rect x="740" y="76" width="652" height="360" rx="14" fill="${C.bg}" stroke="${C.border}" />
      <text x="764" y="110" fill="${C.fg}" font-family="${FONT}" font-size="15" font-weight="700">📻 2F 放送室 · 校园广播点歌台</text>
      <text x="764" y="134" fill="${C.muted}" font-family="${FONT}" font-size="12">零带宽 Web Audio 合成 · 全校同步播放校园背景音乐</text>
      ${[
        ["01", "清晨钟声 · Chime &amp; Sakura Breeze", "正在播放", true],
        ["02", "午后教室 · Washi Sunlight Waltz", "点击切换", false],
        ["03", "放学夕阳 · Onagawa Harbor Sunset", "点击切换", false],
        ["04", "星夜天文台 · Nocturne Under Polaris", "点击切换", false],
        ["05", "轻音部排练 · Lo-Fi Campus Beats", "点击切换", false],
      ]
        .map(
          ([num, title, st, playing], i) => `<rect x="764" y="${156 + i * 50}" width="604" height="42" rx="8" fill="${playing ? "#EBF0F6" : C.card}" stroke="${playing ? C.primary : C.border}" />
            <text x="780" y="${182 + i * 50}" fill="${C.primary}" font-family="${MONO}" font-size="12" font-weight="700">${num}</text>
            <text x="814" y="${182 + i * 50}" fill="${C.fg}" font-family="${FONT}" font-size="13" font-weight="${playing ? "700" : "400"}">${title}</text>
            <text x="1296" y="${182 + i * 50}" fill="${playing ? C.primaryDark : C.muted}" font-family="${FONT}" font-size="11" font-weight="600">${st}</text>`,
        )
        .join("")}
    </g>

    <!-- Bottom Full-Width: Live Piano / Instrument Stage Overlay -->
    <g id="Instrument_Stage_Overlay" filter="url(#cardShadow)">
      <rect x="48" y="468" width="1344" height="396" rx="16" fill="${C.bg}" fill-opacity="0.96" stroke="${C.border}" />
      <rect x="48" y="468" width="1344" height="58" rx="16" fill="${C.sidebar}" />
      <text x="74" y="503" fill="${C.fg}" font-family="${FONT}" font-size="16" font-weight="700">🎹 立式钢琴演奏模式（多人实时音频同步 · 支持手机设置自定义键位）</text>
      <text x="1030" y="502" fill="${C.muted}" font-family="${FONT}" font-size="12">音量 72%</text>
      <rect x="1096" y="494" width="110" height="6" rx="3" fill="${C.border}" />
      <rect x="1096" y="494" width="78" height="6" rx="3" fill="${C.primary}" />
      <rect x="1238" y="482" width="128" height="30" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="1254" y="502" fill="${C.fg}" font-family="${FONT}" font-size="12">退出演奏 [ESC]</text>

      <!-- Dual-Octave Interactive Piano Keyboard -->
      <g id="Piano_Keyboard">
        ${["C4/Z", "D4/X", "E4/C", "F4/V", "G4/B", "A4/N", "B4/M", "C5/Q", "D5/W", "E5/E", "F5/R", "G5/T", "A5/Y", "B5/U", "C6/I"]
          .map((lbl, idx) => {
            const [note, key] = lbl.split("/");
            const x = 84 + idx * 84;
            const pressed = idx === 4 || idx === 7;
            return `<rect x="${x}" y="556" width="80" height="270" rx="6" fill="${pressed ? "#DBEAFE" : "#FFFFFF"}" stroke="${pressed ? C.primary : "#CBD5E1"}" stroke-width="${pressed ? 2 : 1}" />
              <text x="${x + 40}" y="772" text-anchor="middle" fill="${C.muted}" font-family="${MONO}" font-size="11">${note}</text>
              <rect x="${x + 24}" y="786" width="32" height="24" rx="5" fill="${pressed ? C.primary : C.sidebar}" stroke="${C.border}" />
              <text x="${x + 40}" y="802" text-anchor="middle" fill="${pressed ? "#FFFFFF" : C.fg}" font-family="${MONO}" font-size="12" font-weight="700">${key}</text>`;
          })
          .join("")}
        <!-- Black sharps -->
        ${[0, 1, 3, 4, 5, 7, 8, 10, 11, 12]
          .map((slot) => {
            const x = 84 + slot * 84 + 56;
            return `<rect x="${x}" y="556" width="52" height="160" rx="5" fill="#1E293B" />`;
          })
          .join("")}
      </g>
    </g>
`,
);

// ============================================================================
// 07 / Web Portal: Top Nav + Classic Forum BBS + Contacts & Live DM
// ============================================================================
const svg07PortalBbsContacts = wrapSvg(
  "07_Portal_BBS_And_Contacts",
  `
    <rect id="Background" width="1440" height="900" fill="${C.bg}" />

    <!-- Shared Web Portal Top Navigation Bar -->
    <g id="Portal_Navbar">
      <rect width="1440" height="62" fill="${C.sidebar}" />
      <line x1="0" y1="62" x2="1440" y2="62" stroke="${C.border}" />
      <text x="32" y="38" fill="#1E293B" font-family="Georgia, Songti SC, serif" font-size="20" font-weight="700">千歳桜学園</text>

      ${[
        ["BBS", true],
        ["个人档案", false],
        ["通讯录", false],
        ["VR校园资源", false],
        ["控制台", false],
      ]
        .map(([lbl, active], i) => {
          const x = 196 + i * 104;
          return `<rect x="${x}" y="15" width="92" height="32" rx="8" fill="${active ? C.primary : "transparent"}" />
            <text x="${x + 46}" y="36" text-anchor="middle" fill="${active ? "#FFFFFF" : C.fg}" font-family="${FONT}" font-size="13" font-weight="${active ? "700" : "500"}">${lbl}</text>`;
        })
        .join("")}

      <text x="1220" y="36" fill="${C.muted}" font-family="${FONT}" font-size="13">管理员</text>
      <rect x="1280" y="17" width="34" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1291" y="36" fill="${C.fg}" font-family="${FONT}" font-size="13">◐</text>
      <rect x="1324" y="17" width="76" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1348" y="36" fill="${C.fg}" font-family="${FONT}" font-size="12">退出</text>
    </g>

    <!-- Left Half: Classic NGA-style Campus BBS -->
    <g id="Portal_BBS_List" filter="url(#cardShadow)">
      <rect x="36" y="88" width="760" height="780" rx="12" fill="${C.card}" stroke="${C.border}" />
      <rect x="36" y="88" width="760" height="54" rx="12" fill="${C.sidebar}" />
      ${["全部", "校园日常", "摄影相册", "公告与建议", "★ 精选"]
        .map(
          (t, i) => `<rect x="${56 + i * 94}" y="102" width="84" height="28" rx="14" fill="${i === 0 ? C.primary : C.card}" stroke="${i === 0 ? C.primary : C.border}" />
            <text x="${98 + i * 94}" y="120" text-anchor="middle" fill="${i === 0 ? "#FFFFFF" : C.muted}" font-family="${FONT}" font-size="11">${t}</text>`,
        )
        .join("")}
      <rect x="692" y="101" width="84" height="30" rx="8" fill="${C.primary}" />
      <text x="712" y="121" fill="#FFFFFF" font-family="${FONT}" font-size="12" font-weight="600">＋ 发帖</text>

      <!-- Forum table rows -->
      ${[
        ["置顶", "欢迎来到「千岁樱学园」校内 BBS！", "管理员 · 12/21", "💬 14"],
        ["相册", "天文台 4F 穹顶观星夜景实拍！", "千岁樱匿名同学 · 23:20", "💬 8"],
        ["日常", "第一体育馆新建玻璃连廊打卡", "好友A · 22:45", "💬 6"],
        ["日常", "轻音部新摆了钢琴架子鼓，来合奏~", "好友B · 21:10", "💬 11"],
        ["相册", "中庭花坛长椅三脚架合影", "管理员 · 19:30", "💬 5"],
      ]
        .map(([tag, title, meta, rep], idx) => {
          const y = 158 + idx * 72;
          return `<rect x="54" y="${y}" width="724" height="60" rx="8" fill="${idx === 0 ? "#F2F5F8" : C.bg}" stroke="${C.border}" />
            <rect x="68" y="${y + 18}" width="46" height="22" rx="11" fill="${idx === 0 ? C.primary : C.secondary}" />
            <text x="91" y="${y + 33}" text-anchor="middle" fill="${idx === 0 ? "#FFFFFF" : C.secondaryText}" font-family="${FONT}" font-size="10" font-weight="600">${tag}</text>
            <text x="128" y="${y + 28}" fill="${C.fg}" font-family="${FONT}" font-size="14" font-weight="600">${title}</text>
            <text x="128" y="${y + 48}" fill="${C.muted}" font-family="${FONT}" font-size="11">${meta}</text>
            <text x="718" y="${y + 35}" fill="${C.primary}" font-family="${FONT}" font-size="12" font-weight="600">${rep}</text>`;
        })
        .join("")}
    </g>

    <!-- Right Half: Contacts Directory + Real-time Private Chat (DM) -->
    <g id="Portal_Contacts_DM" filter="url(#cardShadow)">
      <rect x="822" y="88" width="582" height="780" rx="12" fill="${C.card}" stroke="${C.border}" />
      <!-- Left member list -->
      <rect x="822" y="88" width="212" height="780" rx="12" fill="${C.sidebar}" />
      <text x="842" y="120" fill="${C.fg}" font-family="${FONT}" font-size="14" font-weight="700">通讯录 · 2人在线</text>
      ${[
        ["好友A", "上条 依瀬", true, true],
        ["好友B", "樱羽 星希", true, false],
        ["好友C", "神谷 缘津", false, false],
      ]
        .map(([nick, ch, on, sel], idx) => {
          const y = 140 + idx * 66;
          return `<rect x="836" y="${y}" width="184" height="56" rx="8" fill="${sel ? "#E3EAF2" : C.card}" stroke="${sel ? C.primary : C.border}" />
            <circle cx="854" cy="${y + 24}" r="5" fill="${on ? C.green : "#A8A29E"}" />
            <text x="866" y="${y + 27}" fill="${C.fg}" font-family="${FONT}" font-size="13" font-weight="600">${nick}</text>
            <text x="866" y="${y + 44}" fill="${C.muted}" font-family="${FONT}" font-size="11">${ch}</text>`;
        })
        .join("")}

      <!-- Right DM thread -->
      <line x1="1034" y1="88" x2="1034" y2="868" stroke="${C.border}" />
      <text x="1054" y="122" fill="${C.fg}" font-family="${FONT}" font-size="15" font-weight="700">好友A（上条 依瀬）</text>
      <rect x="1310" y="102" width="76" height="28" rx="6" fill="${C.bg}" stroke="${C.border}" />
      <text x="1322" y="120" fill="${C.fg}" font-family="${FONT}" font-size="11">查看档案</text>
      <line x1="1034" y1="142" x2="1404" y2="142" stroke="${C.border}" />

      <rect x="1054" y="168" width="236" height="44" rx="10" fill="${C.sidebar}" stroke="${C.border}" />
      <text x="1068" y="195" fill="${C.fg}" font-family="${FONT}" font-size="12">来天文台顶楼看星星吗？</text>
      <rect x="1146" y="230" width="236" height="44" rx="10" fill="${C.primary}" />
      <text x="1162" y="257" fill="#FFFFFF" font-family="${FONT}" font-size="12">马上到！刚从体育馆连廊出来</text>

      <rect x="1054" y="808" width="268" height="40" rx="8" fill="${C.bg}" stroke="${C.border}" />
      <text x="1068" y="833" fill="${C.muted}" font-family="${FONT}" font-size="12">输入私聊消息...</text>
      <rect x="1330" y="808" width="58" height="40" rx="8" fill="${C.primary}" />
      <text x="1346" y="833" fill="#FFFFFF" font-family="${FONT}" font-size="12" font-weight="600">发送</text>
    </g>
`,
);

// ============================================================================
// 08 / Web Portal: Character Dossier Profile + VR Campus Resources
// ============================================================================
const svg08PortalProfileResources = wrapSvg(
  "08_Portal_Profile_And_Resources",
  `
    <rect id="Background" width="1440" height="900" fill="${C.bg}" />
    <text x="48" y="54" fill="${C.fg}" font-family="${FONT}" font-size="20" font-weight="700">网页门户：个人档案（表格式人设 + 立绘 + 两步改密）&amp; VR 校园客户端下载</text>

    <!-- Left: Profile Dossier Card -->
    <g id="Portal_Profile_Dossier" filter="url(#cardShadow)">
      <rect x="48" y="84" width="840" height="760" rx="14" fill="${C.card}" stroke="${C.border}" />
      <text x="80" y="132" fill="${C.fg}" font-family="${FONT}" font-size="22" font-weight="700">小林 美园</text>
      <text x="80" y="156" fill="${C.muted}" font-family="${FONT}" font-size="12">管理员 · ID 10001</text>
      <rect x="748" y="110" width="108" height="28" rx="14" fill="#E6F4EA" />
      <circle cx="766" cy="124" r="4" fill="${C.green}" />
      <text x="778" y="128" fill="#1E6B3A" font-family="${FONT}" font-size="11" font-weight="600">游戏中在线</text>

      <!-- Portrait Preview Box -->
      <rect x="630" y="182" width="226" height="320" rx="10" fill="${C.sidebar}" stroke="${C.border}" />
      <text x="698" y="346" fill="${C.muted}" font-family="${FONT}" font-size="13">角色半身立绘</text>

      <!-- Structured Dossier Table -->
      <rect x="80" y="182" width="526" height="220" rx="8" fill="${C.bg}" stroke="${C.border}" />
      ${[
        ["角色姓名", "小林 美园", "群友别称", "爱洛伊丝"],
        ["班级分组", "一年A班", "所属社团", "天文社 / 轻音部"],
        ["身高", "172 cm", "生日", "04月12日"],
        ["发色 / 瞳色", "深栗 / 琥珀", "默认表情", "平静 Neutral"],
      ]
        .map(([k1, v1, k2, v2], i) => {
          const y = 182 + i * 55;
          return `<line x1="80" y1="${y + 55}" x2="606" y2="${y + 55}" stroke="${C.border}" />
            <text x="96" y="${y + 32}" fill="${C.muted}" font-family="${FONT}" font-size="12" font-weight="600">${k1}</text>
            <text x="184" y="${y + 32}" fill="${C.fg}" font-family="${FONT}" font-size="13">${v1}</text>
            <text x="352" y="${y + 32}" fill="${C.muted}" font-family="${FONT}" font-size="12" font-weight="600">${k2}</text>
            <text x="444" y="${y + 32}" fill="${C.fg}" font-family="${FONT}" font-size="13">${v2}</text>`;
        })
        .join("")}

      <!-- Character Traits & Bio -->
      <text x="80" y="440" fill="${C.muted}" font-family="${FONT}" font-size="12" font-weight="700">人物简介</text>
      <rect x="80" y="454" width="526" height="120" rx="8" fill="${C.bg}" stroke="${C.border}" />
      <text x="98" y="484" fill="${C.fg}" font-family="${FONT}" font-size="13">千岁樱学园一年A班成员，喜欢在放学后前往天文台记录女川町星空。</text>

      <!-- Password Change Entry -->
      <rect x="80" y="756" width="160" height="40" rx="8" fill="${C.sidebar}" stroke="${C.border}" />
      <text x="114" y="781" fill="${C.fg}" font-family="${FONT}" font-size="13" font-weight="600">修改登录密码</text>
    </g>

    <!-- Right: VR Campus Resources Download Cards -->
    <g id="Portal_VR_Resources" filter="url(#cardShadow)">
      <rect x="916" y="84" width="476" height="760" rx="14" fill="${C.card}" stroke="${C.border}" />
      <text x="948" y="132" fill="${C.fg}" font-family="${FONT}" font-size="20" font-weight="700">VR 校园客户端</text>
      <text x="948" y="156" fill="${C.muted}" font-family="${FONT}" font-size="12">版本 v0.5.0 · 外链高速分发</text>

      <rect x="948" y="190" width="412" height="176" rx="12" fill="${C.bg}" stroke="${C.border}" />
      <text x="974" y="232" fill="${C.fg}" font-family="${FONT}" font-size="16" font-weight="700">🪟 Windows 桌面端 (Tauri)</text>
      <text x="974" y="258" fill="${C.muted}" font-family="${FONT}" font-size="12">x86_64 · 约 36 MB（内置校园 GLB、光场贴图与 44 角色）</text>
      <text x="974" y="284" fill="${C.muted}" font-family="${MONO}" font-size="11">chitosei-campus.exe</text>
      <rect x="974" y="306" width="144" height="38" rx="8" fill="${C.primary}" />
      <text x="1010" y="330" fill="#FFFFFF" font-family="${FONT}" font-size="13" font-weight="600">下载客户端</text>

      <rect x="948" y="390" width="412" height="176" rx="12" fill="${C.bg}" stroke="${C.border}" />
      <text x="974" y="432" fill="${C.fg}" font-family="${FONT}" font-size="16" font-weight="700">📱 Android 移动端</text>
      <text x="974" y="458" fill="${C.muted}" font-family="${FONT}" font-size="12">ARM64 · 支持右下角虚拟摇杆与滑屏视角</text>
      <text x="974" y="484" fill="${C.muted}" font-family="${MONO}" font-size="11">chitosei-campus.apk</text>
      <rect x="974" y="506" width="144" height="38" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="1004" y="530" fill="${C.muted}" font-family="${FONT}" font-size="13">暂未配置外链</text>
    </g>
`,
);

const svgFiles = [
  ["01_login_screen.svg", svg01Login],
  ["02_campus_hud_and_map.svg", svg02HudMap],
  ["03_phone_and_camera.svg", svg03PhoneCamera],
  ["04_room_decor_editor.svg", svg04DecorEditor],
  ["05_interactive_modals.svg", svg05InteractiveModals],
  ["06_instruments_and_blackboard.svg", svg06InstrumentsBlackboard],
  ["07_portal_bbs_and_contacts.svg", svg07PortalBbsContacts],
  ["08_portal_profile_and_resources.svg", svg08PortalProfileResources],
];

for (const [fname, content] of svgFiles) {
  fs.writeFileSync(path.join(OUT_DIR, fname), content, "utf-8");
}

// ============================================================================
// 3. Static Multi-Artboard HTML (1:1 Real CSS for html.to.design Figma Plugin)
// ============================================================================
const styleCss = fs.readFileSync(path.join(WORKSPACE, "app", "client", "src", "style.css"), "utf-8");
const bbsCss = fs.readFileSync(path.join(WORKSPACE, "app", "client", "src", "bbs", "bbs.css"), "utf-8");
const phoneCss = fs.readFileSync(path.join(WORKSPACE, "app", "client", "src", "phone", "phone.css"), "utf-8");
const portalCss = fs.readFileSync(path.join(WORKSPACE, "app", "client", "src", "portal", "portal.css"), "utf-8");

const artboardsHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>千岁樱学园 UI Artboards (Japan Blues · Phase 5 Figma Export)</title>
  <style>
${styleCss}
${bbsCss}
${phoneCss}
${portalCss}
html, body { height: auto !important; overflow: auto !important; padding: 32px; background: #e8e6df; }
.artboard-list { display: flex; flex-direction: column; gap: 44px; align-items: center; }
.artboard-title { font-size: 16px; font-weight: 700; color: #334155; margin-bottom: 10px; }
.artboard-frame { width: 1280px; height: 760px; position: relative; overflow: hidden; border-radius: 12px; border: 1px solid #cbd5e1; background: var(--background); box-shadow: 0 12px 32px rgba(0,0,0,0.12); }
.artboard-frame .min-login-page,
.artboard-frame .world-root,
.artboard-frame .phone-backdrop,
.artboard-frame .modal-backdrop,
.artboard-frame .portal-shell { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; }
  </style>
</head>
<body>
  <div class="artboard-list">
    <div>
      <div class="artboard-title">01 / 极简几何登录页 (Client &amp; Portal 共享)</div>
      <div class="artboard-frame">
        <div class="min-login-page">
          <div class="ml-block ml-block-a"></div>
          <div class="ml-block ml-block-b"></div>
          <div class="ml-block ml-block-c"></div>
          <div class="ml-block ml-block-d"></div>
          <div class="ml-frame">
            <div class="ml-brand">
              <div class="ml-stripe"></div>
              <img class="ml-wordmark jb-wordmark-light" src="../client/public/assets/ui/school_name_navy.png" alt="千岁樱学园高等学校" />
            </div>
            <div class="ml-panel">
              <form class="ml-form">
                <div class="ml-field"><label>账号</label><input class="ml-input" value="10001" readonly /></div>
                <div class="ml-field"><label>密码</label><input class="ml-input" type="password" value="chitosei10001" readonly /></div>
                <button type="button" class="ml-submit">确定</button>
              </form>
              <button type="button" class="ml-corner-link">服务器</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div>
      <div class="artboard-title">02 / 第一人称极简游戏 HUD（实时 JST 时钟 / 小地图 / 表情轮盘 / 聊天 / 交互提示）</div>
      <div class="artboard-frame">
        <div class="world-root" style="background: linear-gradient(180deg, #1b283b 0%, #3a4f69 100%);">
          <div class="fp-crosshair"></div>
          <div class="hud">
            <div class="hud-tl-group">
              <button class="hud-tl-btn" type="button">⇥ <span class="hud-key-cap">ESC</span></button>
              <button class="hud-phone-icon-btn" type="button">
                <span class="phone-skeuo"><span class="phone-skeuo-notch"></span><span class="phone-skeuo-screen"><span class="phone-skeuo-dot"></span><span class="phone-skeuo-dot"></span><span class="phone-skeuo-dot"></span><span class="phone-skeuo-dot"></span></span><span class="phone-skeuo-bar"></span></span>
                <span class="hud-key-cap">TAB</span>
              </button>
            </div>
            <div class="hud-jst-clock">26/12/21 23:50</div>
            <div class="hud-minimap-wrap" style="background:#ecebe4; display:flex; align-items:center; justify-content:center; color:#263c54; font-size:12px; font-weight:700;">
              1F–4F 小地图
              <span class="hud-minimap-key">M</span>
            </div>
            <div class="interact-prompt-stack" style="bottom:68px;">
              <div class="interact-prompt"><span class="interact-key">E</span><span>查看「天文台 1F · 女川町气象观测终端」</span></div>
            </div>
            <div class="hud-chat-wrap">
              <form class="hud-panel chat-input-bar">
                <input class="input" value="" placeholder="按 T 输入消息..." readonly />
                <button class="chat-expand-btn" type="button">⌃</button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div>
      <div class="artboard-title">03 / 天文台女川町实时气象与星象观测终端弹窗</div>
      <div class="artboard-frame">
        <div class="modal-backdrop" style="background: rgba(20,26,36,0.35);">
          <div class="obs-term-shell">
            <div class="obs-term-header">
              <div class="gb-book-title-wrap">
                <span class="gb-book-icon">🔭</span>
                <div>
                  <div class="gb-book-kicker">宫城县石卷市女川町 · 38.5°N, 141.5°E (JST UTC+9)</div>
                  <div class="gb-book-title">千岁樱天文台 · 气象与星象观测终端</div>
                </div>
              </div>
              <div class="gb-book-header-actions">
                <button class="decor-btn" type="button">↻ 刷新实况</button>
                <button class="btn btn-ghost btn-sm" type="button">✕ 退出 [ESC]</button>
              </div>
            </div>
            <div class="obs-summary-grid">
              <div class="obs-now-card">
                <div class="obs-now-main">
                  <span class="obs-now-icon">⛅</span>
                  <div>
                    <div class="obs-now-temp">4.8°C · 多云</div>
                    <div class="obs-now-sub">云量 52% · 湿度 64% · 风速 14.2 km/h · 降水 0 mm</div>
                  </div>
                </div>
                <div class="obs-source-tag">● 实时气象 API（Open-Meteo）</div>
              </div>
              <div class="obs-astro-card">
                <div class="obs-astro-title">🌌 当前女川町实时天象</div>
                <div class="obs-astro-row"><span>地方恒星时 (LST)：<strong>06h 14m</strong></span><span>太阳高度角：<strong>-72.4°</strong></span></div>
                <div class="obs-astro-const">主要星座：<strong>猎户座 · 金牛座 · 御夫座 · 仙后座</strong></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div>
      <div class="artboard-title">04 / 网页门户（顶栏 5 分区导航 + 经典校内 BBS）</div>
      <div class="artboard-frame">
        <div class="portal-shell">
          <header class="portal-nav">
            <div class="portal-nav-left">
              <div class="portal-logo"><img class="jb-wordmark-light" src="../client/public/assets/ui/school_name_navy.png" alt="千岁樱学园" /></div>
              <nav class="portal-tabs">
                <button class="portal-tab active">BBS</button>
                <button class="portal-tab">个人档案</button>
                <button class="portal-tab">通讯录</button>
                <button class="portal-tab">VR校园资源</button>
                <button class="portal-tab">控制台</button>
              </nav>
            </div>
            <div class="portal-nav-right">
              <span class="portal-user-tag">管理员</span>
              <button class="btn btn-ghost btn-sm">◐</button>
              <button class="btn btn-ghost btn-sm">退出</button>
            </div>
          </header>
          <main class="portal-content" style="padding: 20px;">
            <div class="bbs-post-card pinned" style="max-width: 960px; margin: 0 auto 14px;">
              <div class="bbs-badges">
                <span class="bbs-badge board">公告与建议</span>
                <span class="bbs-badge pin">置顶</span>
                <span class="bbs-badge featured">★ 精选</span>
              </div>
              <div class="bbs-post-title">欢迎来到「千岁樱学园」校内 BBS！</div>
              <div class="bbs-post-excerpt">与游戏内角色手机实时互通，支持匿名发帖、私有图床上传与精选上校园照片墙。</div>
              <div class="bbs-post-meta"><span>管理员 · 12/21 23:00</span><div class="bbs-meta-stats"><span>♥ 12</span><span>💬 5</span></div></div>
            </div>
          </main>
        </div>
      </div>
    </div>
  </div>
</body>
</html>
`;
fs.writeFileSync(path.join(OUT_DIR, "ui-artboards.html"), artboardsHtml, "utf-8");

// ============================================================================
// 4. Updated Figma Import Guide
// ============================================================================
const readme = `# 「千岁樱学园」UI — Figma 可编辑导出包（Japan Blues 主题 · Phase 5 最新版）

本目录包含与当前实际项目 1:1 同步的全套 Figma 可编辑 UI 资产（由 \`node app/tools/export_figma_ui.mjs\` 自动生成）：

## 方式一：直接拖入分层矢量 SVG（最快、零插件）
打开任意 Figma 设计文件，将以下 **8 个 1440×900 分层 SVG** 拖入画布，所有卡片、按钮、输入框与文字都会转为 **Figma 原生可编辑矢量与独立命名图层**：
- \`01_login_screen.svg\` — 极简几何色块登录页（桌面客户端与网页门户共用）
- \`02_campus_hud_and_map.svg\` — 第一人称极简游戏 HUD（退出/手机、JST 时钟、1F–4F 小地图、悬浮表情/动作轮盘、聊天栏、交互胶囊及全图 1F–4F 顶栏）
- \`03_phone_and_camera.svg\` — 仿现实手机终端（6 应用主屏 + 设置页乐器键位自定义）与极简相机取景框
- \`04_room_decor_editor.svg\` — 室内 90° 俯视 0.5m 网格装修编辑器（含门口禁放区、幽灵预览与底部横向滚轮家具栏）
- \`05_interactive_modals.svg\` — 室内互动弹窗合集（教室留言涂鸦本、15×15 五子棋、天文台女川町实时气象与星象终端）
- \`06_instruments_and_blackboard.svg\` — 乐器演奏台（钢琴双八度键盘）+ 4 色粉笔黑板 + 2F 放送室广播点歌台
- \`07_portal_bbs_and_contacts.svg\` — 网页门户顶栏 + 经典列表 BBS + 通讯录在线状态与实时私聊
- \`08_portal_profile_and_resources.svg\` — 网页门户个人档案（表格式人设、半身立绘、两步改密）+ VR 校园客户端下载页

## 方式二：导入 Design Tokens（一键同步 Light / Dark / Semantic 变量）
- 文件：\`japan-blues-figma-tokens.json\`
- 在 Figma 使用 **Tokens Studio for Figma** 或 Variables JSON 导入插件导入，一键生成 \`Japan Blues\` 浅色、深色以及装修/黑板/棋盘/建筑语义色变量。

## 方式三：1:1 Auto Layout 无损导入真实 CSS 界面
- 文件：\`ui-artboards.html\`（已内联真实 \`style.css\` / \`bbs.css\` / \`phone.css\` / \`portal.css\`）
- 在浏览器打开后，配合 Figma 插件 **html.to.design** 即可直接导入为带 Auto Layout 的真实 CSS 组件。
`;
fs.writeFileSync(path.join(OUT_DIR, "README_FIGMA.md"), readme, "utf-8");

console.log(`[Figma Export] Generated ${svgFiles.length} SVGs + tokens + ui-artboards.html + README_FIGMA.md in:`, OUT_DIR);
