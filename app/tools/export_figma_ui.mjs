/**
 * Generates Figma-editable UI assets for 千岁樱学园 (Japan Blues theme):
 * 1. japan-blues-figma-tokens.json  (Tokens Studio / W3C Design Tokens for Figma Variables)
 * 2. 01_login_screen.svg .. 05_campus_bbs.svg (Layered 1440x900 editable vector SVGs)
 * 3. ui-artboards.html              (Real CSS artboards for html.to.design Figma plugin)
 * 4. README_FIGMA.md                (Step-by-step import guide)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.resolve(__dirname, "..", "..");
const OUT_DIR = path.join(WORKSPACE, "app", "figma-export");

fs.mkdirSync(OUT_DIR, { recursive: true });

// ============================================================================
// 1. Figma Design Tokens JSON (Japan Blues Light + Dark exact hex equivalents)
// ============================================================================
const tokens = {
  $metadata: {
    tokenSetOrder: ["light", "dark", "global"],
    sourceTheme: "https://tweakcn.com/themes/cmmhql9yf000404jshrdebgfj (Japan Blues)",
  },
  global: {
    radius: {
      sm: { value: "6px", type: "borderRadius" },
      md: { value: "8px", type: "borderRadius" },
      lg: { value: "12px", type: "borderRadius" },
      pill: { value: "999px", type: "borderRadius" },
    },
    fontFamilies: {
      sans: { value: "Segoe UI, PingFang SC, Microsoft YaHei", type: "fontFamilies" },
      serif: { value: "Georgia, Songti SC, serif", type: "fontFamilies" },
      mono: { value: "Consolas, monospace", type: "fontFamilies" },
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

// Helper for crisp Figma-compatible SVG frames (each <g id="..."> becomes a named Figma group!)
const FONT = "Segoe UI, PingFang SC, Microsoft YaHei, sans-serif";
const C = {
  bg: "#FAF9F5",
  card: "#FFFFFF",
  sidebar: "#F5F4EE",
  fg: "#1E1E1E",
  muted: "#78716C",
  border: "#D6D3D1",
  primary: "#64768E",
  primaryText: "#FFFFFF",
  secondary: "#CFD7E2",
  secondaryText: "#334155",
  accent: "#E9E6DC",
  scene: "#DCE7F2",
};

function wrapSvg(id, body, w = 1440, h = 900) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">
  <defs>
    <filter id="cardShadow" x="-10%" y="-10%" width="120%" height="125%">
      <feDropShadow dx="0" dy="6" stdDeviation="10" flood-color="#181E2A" flood-opacity="0.09" />
    </filter>
  </defs>
  <g id="${id}">
${body}
  </g>
</svg>
`;
}

// ============================================================================
// 2. Layered Editable SVGs (drag & drop straight into Figma!)
// ============================================================================
const svgLogin = wrapSvg(
  "01_Login_Screen_JapanBlues",
  `
    <rect id="Background" width="1440" height="900" fill="${C.bg}" />
    <circle id="Glow_TopLeft" cx="220" cy="180" r="360" fill="${C.secondary}" fill-opacity="0.45" />
    <circle id="Glow_BottomRight" cx="1220" cy="760" r="320" fill="${C.primary}" fill-opacity="0.14" />

    <!-- Left Brand Hero -->
    <g id="Hero_Left">
      <rect id="Crest_Box" x="180" y="250" width="68" height="68" rx="8" fill="${C.card}" stroke="${C.border}" />
      <circle cx="214" cy="284" r="20" fill="#C94A38" fill-opacity="0.88" />
      <rect id="Kicker_Pill" x="264" y="270" width="196" height="28" rx="14" fill="${C.secondary}" />
      <text x="282" y="289" fill="${C.secondaryText}" font-family="${FONT}" font-size="12" font-weight="600">CHITOSEISAKURA CAMPUS</text>

      <text id="School_Title_CN" x="180" y="382" fill="#1E293B" font-family="Georgia, Songti SC, serif" font-size="44" font-weight="700">千歳桜学園高等学校</text>
      <text id="School_Title_EN" x="180" y="412" fill="${C.primary}" font-family="Georgia, serif" font-size="16" letter-spacing="2">CHITOSEISAKURA GAKUEN Senior High School</text>

      <text id="Hero_Desc_1" x="180" y="462" fill="${C.muted}" font-family="${FONT}" font-size="15">面向熟人好友圈的 3D 校园轻社交空间与共享回忆社区。</text>
      <text id="Hero_Desc_2" x="180" y="488" fill="${C.muted}" font-family="${FONT}" font-size="15">第一人称漫步千岁樱学园，推开教室木门、书写黑板与浏览 BBS。</text>

      <g id="Feature_Chips">
        <rect x="180" y="520" width="104" height="30" rx="15" fill="${C.sidebar}" stroke="${C.border}" />
        <text x="200" y="540" fill="${C.fg}" font-family="${FONT}" font-size="12">YSM 44 角色</text>
        <rect x="294" y="520" width="128" height="30" rx="15" fill="${C.sidebar}" stroke="${C.border}" />
        <text x="312" y="540" fill="${C.fg}" font-family="${FONT}" font-size="12">一人一角专属绑定</text>
        <rect x="432" y="520" width="114" height="30" rx="15" fill="${C.sidebar}" stroke="${C.border}" />
        <text x="450" y="540" fill="${C.fg}" font-family="${FONT}" font-size="12">白名单私密校园</text>
      </g>
    </g>

    <!-- Right Login Card -->
    <g id="Login_Card" filter="url(#cardShadow)">
      <rect x="810" y="210" width="440" height="470" rx="12" fill="${C.card}" stroke="${C.border}" />
      <text x="842" y="260" fill="${C.fg}" font-family="${FONT}" font-size="22" font-weight="700">校园登录</text>
      <rect x="1144" y="238" width="74" height="28" rx="6" fill="${C.bg}" stroke="${C.border}" />
      <text x="1156" y="257" fill="${C.fg}" font-family="${FONT}" font-size="12">深浅主题</text>
      <text x="842" y="286" fill="${C.muted}" font-family="${FONT}" font-size="13">无公开注册通道，请输入管理员分配的白名单 QQ 号与密码。</text>

      <g id="Field_QQ">
        <text x="842" y="330" fill="${C.fg}" font-family="${FONT}" font-size="12" font-weight="600">白名单 QQ 号</text>
        <rect x="842" y="340" width="376" height="42" rx="8" fill="${C.bg}" stroke="${C.border}" />
        <text x="856" y="366" fill="${C.muted}" font-family="${FONT}" font-size="14">例如 10001</text>
      </g>

      <g id="Field_Password">
        <text x="842" y="410" fill="${C.fg}" font-family="${FONT}" font-size="12" font-weight="600">访问密码</text>
        <rect x="842" y="420" width="376" height="42" rx="8" fill="${C.bg}" stroke="${C.border}" />
        <text x="856" y="446" fill="${C.muted}" font-family="${FONT}" font-size="14">••••••••••••</text>
      </g>

      <g id="Button_Submit">
        <rect x="842" y="490" width="376" height="44" rx="8" fill="${C.primary}" />
        <text x="974" y="517" fill="${C.primaryText}" font-family="${FONT}" font-size="14" font-weight="600">进入千岁樱学园</text>
      </g>

      <text x="842" y="562" fill="${C.primary}" font-family="${FONT}" font-size="12" text-decoration="underline">配置远程服务器地址</text>

      <rect x="842" y="582" width="376" height="66" rx="8" fill="${C.sidebar}" stroke="${C.border}" />
      <text x="856" y="608" fill="${C.muted}" font-family="${FONT}" font-size="12">本地测试账号：10001 / chitosei10001</text>
      <text x="856" y="630" fill="${C.muted}" font-family="${FONT}" font-size="12">双人联机可另开窗口登录 10002 / chitosei10002</text>
    </g>
`,
);

const svgClaim = wrapSvg(
  "02_Character_Claim_JapanBlues",
  `
    <rect id="Background" width="1440" height="900" fill="${C.bg}" />
    <g id="Roster_Dialog" filter="url(#cardShadow)">
      <rect x="190" y="70" width="1060" height="760" rx="12" fill="${C.card}" stroke="${C.border}" />
      <rect x="224" y="102" width="46" height="46" rx="8" fill="${C.bg}" stroke="${C.border}" />
      <circle cx="247" cy="125" r="14" fill="#C94A38" />
      <rect x="284" y="102" width="156" height="22" rx="11" fill="${C.secondary}" />
      <text x="296" y="117" fill="${C.secondaryText}" font-family="${FONT}" font-size="11" font-weight="600">YSM 角色名册 · 一人一角</text>
      <text x="284" y="148" fill="${C.fg}" font-family="${FONT}" font-size="21" font-weight="700">认领你的专属常驻角色</text>

      <!-- Filter Bar -->
      <rect x="224" y="174" width="240" height="36" rx="8" fill="${C.bg}" stroke="${C.border}" />
      <text x="238" y="197" fill="${C.muted}" font-family="${FONT}" font-size="13">搜索角色姓名 / 昵称 / 特点...</text>
      <rect x="478" y="178" width="60" height="28" rx="14" fill="${C.primary}" />
      <text x="496" y="196" fill="#FFFFFF" font-family="${FONT}" font-size="12">全部</text>
      <rect x="546" y="178" width="52" height="28" rx="14" fill="${C.bg}" stroke="${C.border}" />
      <text x="564" y="196" fill="${C.muted}" font-family="${FONT}" font-size="12">1A</text>
      <rect x="606" y="178" width="52" height="28" rx="14" fill="${C.bg}" stroke="${C.border}" />
      <text x="624" y="196" fill="${C.muted}" font-family="${FONT}" font-size="12">1B</text>
      <rect x="666" y="178" width="52" height="28" rx="14" fill="${C.bg}" stroke="${C.border}" />
      <text x="684" y="196" fill="${C.muted}" font-family="${FONT}" font-size="12">2A</text>

      <!-- Character Cards Sample Grid -->
      ${[
        ["小林 美园", "1A", "172cm · 爱洛伊丝", "✓ 可认领", true, false],
        ["上条 依瀬", "1A", "155cm · 金色双马尾", "已被「好友A」认领", false, true],
        ["樱羽 星希", "1A", "157cm · 青琉璃瞳", "✓ 可认领", false, false],
        ["小岛 白白", "1A", "160cm · 银发少女", "✓ 可认领", false, false],
        ["神谷 缘津", "1B", "164cm · 文静长发", "✓ 可认领", false, false],
        ["雨宫 泣歌", "1B", "158cm · 文学社", "✓ 可认领", false, false],
        ["柳生 绫濑", "2A", "168cm · 剑道少女", "✓ 可认领", false, false],
        ["林 夕夜", "2A", "162cm · 轻音部", "✓ 可认领", false, false],
      ]
        .map(([name, grp, desc, st, sel, claimed], i) => {
          const col = i % 4;
          const row = Math.floor(i / 4);
          const x = 224 + col * 252;
          const y = 232 + row * 150;
          const fill = sel ? "#EBF0F6" : C.bg;
          const stroke = sel ? C.primary : C.border;
          const op = claimed ? 0.5 : 1;
          return `<g id="CharCard_${i + 1}" opacity="${op}">
            <rect x="${x}" y="${y}" width="238" height="134" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="${sel ? 2 : 1}" />
            <text x="${x + 14}" y="${y + 30}" fill="${C.fg}" font-family="${FONT}" font-size="15" font-weight="700">${name}</text>
            <rect x="${x + 184}" y="${y + 14}" width="40" height="20" rx="10" fill="${C.secondary}" />
            <text x="${x + 196}" y="${y + 28}" fill="${C.secondaryText}" font-family="${FONT}" font-size="11" font-weight="600">${grp}</text>
            <text x="${x + 14}" y="${y + 58}" fill="${C.muted}" font-family="${FONT}" font-size="12">${desc}</text>
            <text x="${x + 14}" y="${y + 114}" fill="${claimed ? "#C43B49" : C.primary}" font-family="${FONT}" font-size="12" font-weight="600">${st}</text>
          </g>`;
        })
        .join("\n")}

      <!-- Footer -->
      <line x1="224" y1="744" x2="1216" y2="744" stroke="${C.border}" />
      <text x="224" y="786" fill="${C.fg}" font-family="${FONT}" font-size="13" font-weight="600">已选择：小林 美园（1A）</text>
      <rect x="942" y="762" width="96" height="38" rx="8" fill="${C.bg}" stroke="${C.border}" />
      <text x="962" y="786" fill="${C.fg}" font-family="${FONT}" font-size="13">切换账号</text>
      <rect x="1050" y="762" width="166" height="38" rx="8" fill="${C.primary}" />
      <text x="1078" y="786" fill="#FFFFFF" font-family="${FONT}" font-size="13" font-weight="600">确认绑定并入学</text>
    </g>
`,
);

const svgHud = wrapSvg(
  "03_FirstPerson_Campus_HUD",
  `
    <!-- 3D Viewport Placeholder -->
    <rect id="Viewport_3D_Background" width="1440" height="900" fill="${C.scene}" />
    <text x="580" y="420" fill="${C.primary}" fill-opacity="0.4" font-family="${FONT}" font-size="22" font-weight="600">3D 第一人称校园画面（Three.js）</text>
    <circle id="FP_Crosshair" cx="720" cy="450" r="3" fill="#FFFFFF" stroke="#1E293B" />

    <!-- Top Left HUD -->
    <g id="HUD_TopLeft_Roster" filter="url(#cardShadow)">
      <rect x="18" y="18" width="290" height="198" rx="10" fill="${C.bg}" fill-opacity="0.92" stroke="${C.border}" />
      <rect x="32" y="32" width="34" height="34" rx="6" fill="#FFFFFF" stroke="${C.border}" />
      <circle cx="49" cy="49" r="10" fill="#C94A38" />
      <text x="76" y="44" fill="${C.muted}" font-family="${FONT}" font-size="10" font-weight="600">千岁樱学园高等学校</text>
      <circle cx="80" cy="58" r="4" fill="#38A169" />
      <text x="90" y="63" fill="${C.fg}" font-family="${FONT}" font-size="14" font-weight="700">在线 2 人</text>
      <rect x="264" y="34" width="30" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="273" y="53" fill="${C.fg}" font-family="${FONT}" font-size="13">◐</text>

      <rect x="32" y="80" width="262" height="28" rx="6" fill="#E3EAF2" />
      <text x="42" y="99" fill="${C.fg}" font-family="${FONT}" font-size="12">管理员 (我)</text>
      <text x="234" y="99" fill="${C.muted}" font-family="${FONT}" font-size="11">小林 美园</text>

      <rect x="32" y="114" width="262" height="28" rx="6" fill="${C.sidebar}" />
      <text x="42" y="133" fill="${C.fg}" font-family="${FONT}" font-size="12">好友A</text>
      <text x="234" y="133" fill="${C.muted}" font-family="${FONT}" font-size="11">上条 依瀬</text>

      <rect x="32" y="156" width="90" height="28" rx="6" fill="${C.primary}" />
      <text x="40" y="175" fill="#FFFFFF" font-family="${FONT}" font-size="11" font-weight="600">📱 手机 [Tab]</text>
      <rect x="128" y="156" width="54" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="137" y="175" fill="${C.fg}" font-family="${FONT}" font-size="11">📷 拍照</text>
      <rect x="188" y="156" width="52" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="197" y="175" fill="${C.fg}" font-family="${FONT}" font-size="11">💬 BBS</text>
      <rect x="246" y="156" width="48" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="252" y="175" fill="${C.fg}" font-family="${FONT}" font-size="11">📻 广播</text>
    </g>

    <!-- Top Right HUD -->
    <g id="HUD_TopRight_Location" filter="url(#cardShadow)">
      <rect x="1174" y="18" width="248" height="104" rx="10" fill="${C.bg}" fill-opacity="0.92" stroke="${C.border}" />
      <text x="1190" y="48" fill="${C.fg}" font-family="${FONT}" font-size="19" font-weight="700">12/19</text>
      <rect x="1364" y="30" width="44" height="22" rx="11" fill="${C.secondary}" />
      <text x="1375" y="45" fill="${C.secondaryText}" font-family="${FONT}" font-size="11" font-weight="600">SAT</text>
      <text x="1190" y="68" fill="${C.muted}" font-family="${FONT}" font-size="11">午后 · Afternoon</text>
      <line x1="1190" y1="80" x2="1406" y2="80" stroke="${C.border}" />
      <text x="1190" y="106" fill="${C.primary}" font-family="${FONT}" font-size="14" font-weight="700">📍 1F · 一年A班</text>

      <rect x="1174" y="132" width="248" height="114" rx="10" fill="${C.bg}" fill-opacity="0.92" stroke="${C.border}" />
      <rect x="1186" y="144" width="224" height="28" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1196" y="162" fill="${C.fg}" font-family="${FONT}" font-size="12">快捷传送至 1F 开放地点... ▾</text>
      <rect x="1186" y="180" width="52" height="24" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1200" y="196" fill="${C.muted}" font-family="${FONT}" font-size="11">清晨</text>
      <rect x="1243" y="180" width="52" height="24" rx="6" fill="${C.primary}" />
      <text x="1257" y="196" fill="#FFFFFF" font-family="${FONT}" font-size="11">午后</text>
      <rect x="1300" y="180" width="52" height="24" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1314" y="196" fill="${C.muted}" font-family="${FONT}" font-size="11">黄昏</text>
      <rect x="1357" y="180" width="53" height="24" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1371" y="196" fill="${C.muted}" font-family="${FONT}" font-size="11">夜晚</text>
      <rect x="1186" y="212" width="224" height="24" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1234" y="228" fill="${C.muted}" font-family="${FONT}" font-size="11">☀ 天气：晴朗（切换细雨）</text>
    </g>

    <!-- Interact Prompt Pill -->
    <g id="HUD_Interact_Prompt" filter="url(#cardShadow)">
      <rect x="590" y="730" width="260" height="38" rx="19" fill="${C.card}" stroke="${C.border}" />
      <rect x="604" y="738" width="22" height="22" rx="5" fill="${C.primary}" />
      <text x="611" y="754" fill="#FFFFFF" font-family="${FONT}" font-size="12" font-weight="700">E</text>
      <text x="636" y="754" fill="${C.fg}" font-family="${FONT}" font-size="13" font-weight="600">打开「一年A班」门</text>
    </g>

    <!-- Bottom Left Chat -->
    <g id="HUD_BottomLeft_Chat" filter="url(#cardShadow)">
      <rect x="18" y="716" width="320" height="166" rx="10" fill="${C.bg}" fill-opacity="0.92" stroke="${C.border}" />
      <text x="32" y="744" fill="${C.muted}" font-family="${FONT}" font-size="12">欢迎来到千岁樱学园！靠近门按 E 推门进入。</text>
      <text x="32" y="768" fill="${C.primary}" font-family="${FONT}" font-size="12" font-weight="700">好友A:</text>
      <text x="74" y="768" fill="${C.fg}" font-family="${FONT}" font-size="12">我在一年A班讲台黑板画了画！</text>
      <rect x="32" y="836" width="228" height="32" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="42" y="857" fill="${C.muted}" font-family="${FONT}" font-size="12">按 Enter 输入气泡聊天...</text>
      <rect x="266" y="836" width="58" height="32" rx="6" fill="${C.primary}" />
      <text x="282" y="857" fill="#FFFFFF" font-family="${FONT}" font-size="12" font-weight="600">发送</text>
    </g>

    <!-- Bottom Center Action & Face Dock -->
    <g id="HUD_BottomCenter_Dock" filter="url(#cardShadow)">
      <rect x="520" y="796" width="400" height="86" rx="10" fill="${C.bg}" fill-opacity="0.92" stroke="${C.border}" />
      <text x="542" y="828" fill="${C.muted}" font-family="${FONT}" font-size="11" font-weight="700">动作</text>
      ${["[1] 挥手", "[2] 躺平", "[3] 思考", "[4] 跳跃"]
        .map(
          (lbl, i) => `<rect x="${582 + i * 82}" y="810" width="74" height="26" rx="6" fill="${C.card}" stroke="${C.border}" />
          <text x="${594 + i * 82}" y="828" fill="${C.fg}" font-family="${FONT}" font-size="12">${lbl}</text>`,
        )
        .join("")}
      <text x="542" y="864" fill="${C.muted}" font-family="${FONT}" font-size="11" font-weight="700">表情</text>
      ${["平静", "微笑", "惊讶", "思索", "生气", "委屈"]
        .map(
          (lbl, i) => `<rect x="${582 + i * 54}" y="846" width="48" height="26" rx="6" fill="${i === 1 ? C.primary : C.card}" stroke="${i === 1 ? C.primary : C.border}" />
          <text x="${594 + i * 54}" y="864" fill="${i === 1 ? "#FFFFFF" : C.fg}" font-family="${FONT}" font-size="12">${lbl}</text>`,
        )
        .join("")}
    </g>

    <!-- Bottom Right Controls Tip -->
    <g id="HUD_BottomRight_Controls" filter="url(#cardShadow)">
      <rect x="1080" y="824" width="342" height="58" rx="10" fill="${C.bg}" fill-opacity="0.92" stroke="${C.border}" />
      <text x="1096" y="848" fill="${C.fg}" font-family="${FONT}" font-size="11">WASD / 方向键 相对移动 · 点击画面鼠标自由转头</text>
      <text x="1114" y="868" fill="${C.muted}" font-family="${FONT}" font-size="11">E 开关门/坐椅子/黑板 · F 双人互动 · TAB 手机</text>
    </g>
`,
);

const svgPhoneCamera = wrapSvg(
  "04_Phone_And_Camera_UI",
  `
    <rect id="Background" width="1440" height="900" fill="${C.bg}" />
    <text x="72" y="64" fill="${C.fg}" font-family="${FONT}" font-size="22" font-weight="700">角色手机终端 &amp; 相机前后置取景界面</text>

    <!-- Left: Character Smartphone -->
    <g id="Character_Phone" filter="url(#cardShadow)">
      <rect x="80" y="100" width="420" height="720" rx="24" fill="${C.bg}" stroke="${C.border}" stroke-width="1.5" />
      <rect x="80" y="100" width="420" height="44" rx="24" fill="${C.sidebar}" />
      <text x="104" y="128" fill="${C.muted}" font-family="${FONT}" font-size="11" font-weight="600">16:08 · CHITOSEI-NET 5G</text>
      <rect x="394" y="112" width="84" height="22" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="404" y="127" fill="${C.fg}" font-family="${FONT}" font-size="11">✕ 收起 [Tab]</text>

      <!-- Profile Header -->
      <rect x="102" y="164" width="376" height="80" rx="8" fill="${C.card}" stroke="${C.border}" />
      <rect x="116" y="178" width="52" height="52" rx="6" fill="#FFFFFF" stroke="${C.border}" />
      <circle cx="142" cy="204" r="16" fill="#C94A38" />
      <text x="182" y="194" fill="${C.primary}" font-family="${FONT}" font-size="10" font-weight="700">STUDENT TERMINAL</text>
      <text x="182" y="216" fill="${C.fg}" font-family="${FONT}" font-size="17" font-weight="700">管理员</text>
      <text x="182" y="234" fill="${C.muted}" font-family="${FONT}" font-size="11">小林 美园 · 千岁樱学园</text>

      <!-- 6 App Grid -->
      ${[
        ["📷 相机", "前后置翻转 / 三脚架", true],
        ["💬 校园 BBS", "与网页版实时互通", true],
        ["🖼️ 本地相册", "管理照片 / 发帖选图", false],
        ["🪪 电子学生证", "正反面 3D 翻转", false],
        ["🗺️ 校园导航", "1F 开放教室直达", false],
        ["⚙️ 终端设置", "时段 / 改密 / 网页入口", false],
      ]
        .map(([title, sub, acc], i) => {
          const col = i % 2;
          const row = Math.floor(i / 2);
          const x = 102 + col * 194;
          const y = 264 + row * 106;
          return `<g id="Phone_App_${i + 1}">
            <rect x="${x}" y="${y}" width="182" height="92" rx="8" fill="${acc ? "#EBF0F6" : C.card}" stroke="${acc ? C.primary : C.border}" />
            <text x="${x + 14}" y="${y + 42}" fill="${C.fg}" font-family="${FONT}" font-size="15" font-weight="700">${title}</text>
            <text x="${x + 14}" y="${y + 68}" fill="${C.muted}" font-family="${FONT}" font-size="11">${sub}</text>
          </g>`;
        })
        .join("\n")}

      <rect x="240" y="798" width="100" height="5" rx="2.5" fill="${C.border}" />
    </g>

    <!-- Right: Camera Viewfinder Overlay -->
    <g id="Camera_Viewfinder_Preview" filter="url(#cardShadow)">
      <rect x="560" y="120" width="810" height="540" rx="12" fill="${C.scene}" stroke="${C.border}" />
      <!-- Top Controls -->
      <rect x="580" y="140" width="188" height="32" rx="8" fill="${C.primary}" />
      <text x="594" y="161" fill="#FFFFFF" font-family="${FONT}" font-size="12" font-weight="600">🔄 翻转至前置自拍</text>
      <rect x="778" y="140" width="90" height="32" rx="8" fill="${C.primary}" />
      <text x="790" y="161" fill="#FFFFFF" font-family="${FONT}" font-size="12">📷 后置前拍</text>
      <rect x="876" y="140" width="90" height="32" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="888" y="161" fill="${C.fg}" font-family="${FONT}" font-size="12">🤳 前置自拍</text>
      <rect x="974" y="140" width="102" height="32" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="986" y="161" fill="${C.fg}" font-family="${FONT}" font-size="12">🎥 三脚架合影</text>

      <!-- Side Parameters Panel -->
      <rect x="1110" y="190" width="240" height="400" rx="10" fill="${C.bg}" fill-opacity="0.92" stroke="${C.border}" />
      <text x="1126" y="218" fill="${C.primary}" font-family="${FONT}" font-size="11" font-weight="700">LENS // 镜头与曝光</text>
      <text x="1126" y="242" fill="${C.muted}" font-family="${FONT}" font-size="11">焦距 (FOV) 54°</text>
      <rect x="1126" y="252" width="206" height="6" rx="3" fill="${C.border}" />
      <rect x="1126" y="252" width="120" height="6" rx="3" fill="${C.primary}" />
      <text x="1126" y="284" fill="${C.muted}" font-family="${FONT}" font-size="11">曝光补偿 1.00</text>
      <rect x="1126" y="294" width="206" height="6" rx="3" fill="${C.border}" />
      <rect x="1126" y="294" width="100" height="6" rx="3" fill="${C.primary}" />

      <text x="1126" y="334" fill="${C.primary}" font-family="${FONT}" font-size="11" font-weight="700">FILTER // 6 款滤镜</text>
      <rect x="1126" y="346" width="56" height="24" rx="6" fill="${C.primary}" />
      <text x="1142" y="362" fill="#FFFFFF" font-family="${FONT}" font-size="11">原图</text>
      <rect x="1188" y="346" width="66" height="24" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1198" y="362" fill="${C.fg}" font-family="${FONT}" font-size="11">日系清新</text>
      <rect x="1260" y="346" width="66" height="24" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1270" y="362" fill="${C.fg}" font-family="${FONT}" font-size="11">胶片暖色</text>

      <text x="1126" y="408" fill="${C.primary}" font-family="${FONT}" font-size="11" font-weight="700">TIMER // 定时合影</text>
      <rect x="1126" y="420" width="46" height="24" rx="6" fill="${C.primary}" />
      <text x="1138" y="436" fill="#FFFFFF" font-family="${FONT}" font-size="11">立即</text>
      <rect x="1178" y="420" width="46" height="24" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1191" y="436" fill="${C.fg}" font-family="${FONT}" font-size="11">3秒</text>
      <rect x="1230" y="420" width="46" height="24" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1243" y="436" fill="${C.fg}" font-family="${FONT}" font-size="11">5秒</text>
      <rect x="1282" y="420" width="48" height="24" rx="6" fill="${C.card}" stroke="${C.border}" />
      <text x="1292" y="436" fill="${C.fg}" font-family="${FONT}" font-size="11">10秒</text>

      <!-- Shutter Button -->
      <circle cx="920" cy="614" r="30" fill="${C.card}" stroke="${C.primary}" stroke-width="3" />
      <circle cx="920" cy="614" r="21" fill="${C.primary}" />
    </g>
`,
);

const svgBbs = wrapSvg(
  "05_Campus_BBS_Web",
  `
    <rect id="Background" width="1440" height="900" fill="${C.bg}" />

    <!-- Topbar -->
    <g id="BBS_Topbar">
      <rect width="1440" height="62" fill="${C.sidebar}" />
      <line x1="0" y1="62" x2="1440" y2="62" stroke="${C.border}" />
      <rect x="28" y="14" width="34" height="34" rx="6" fill="#FFFFFF" stroke="${C.border}" />
      <circle cx="45" cy="31" r="10" fill="#C94A38" />
      <text x="74" y="30" fill="${C.fg}" font-family="${FONT}" font-size="16" font-weight="700">千岁樱校内 BBS</text>
      <text x="74" y="46" fill="${C.muted}" font-family="${FONT}" font-size="10">CHITOSEIBLOG.QINGFENGYUNZHU.DATE</text>

      <rect x="1240" y="16" width="84" height="30" rx="8" fill="${C.primary}" />
      <text x="1260" y="36" fill="#FFFFFF" font-family="${FONT}" font-size="12" font-weight="600">＋ 发帖</text>
      <rect x="1334" y="16" width="76" height="30" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="1358" y="36" fill="${C.fg}" font-family="${FONT}" font-size="12">退出</text>
    </g>

    <!-- Board Tabs -->
    <g id="BBS_Tabs">
      <rect y="63" width="1440" height="50" fill="${C.bg}" />
      <line x1="0" y1="113" x2="1440" y2="113" stroke="${C.border}" />
      ${["全部", "校园日常", "摄影相册", "公告与建议", "★ 精选上墙"]
        .map(
          (t, i) => `<rect x="${300 + i * 102}" y="74" width="92" height="28" rx="14" fill="${i === 0 ? C.primary : C.card}" stroke="${i === 0 ? C.primary : C.border}" />
          <text x="${318 + i * 102}" y="92" fill="${i === 0 ? "#FFFFFF" : C.muted}" font-family="${FONT}" font-size="12">${t}</text>`,
        )
        .join("")}
      <rect x="940" y="74" width="200" height="28" rx="8" fill="${C.card}" stroke="${C.border}" />
      <text x="954" y="92" fill="${C.muted}" font-family="${FONT}" font-size="12">搜索帖子...</text>
    </g>

    <!-- Post Cards -->
    <g id="BBS_Post_1" filter="url(#cardShadow)">
      <rect x="300" y="140" width="840" height="162" rx="8" fill="#F2F5F8" stroke="${C.border}" />
      <rect x="300" y="140" width="4" height="162" fill="${C.primary}" />
      <rect x="322" y="158" width="76" height="22" rx="11" fill="${C.secondary}" />
      <text x="334" y="173" fill="${C.secondaryText}" font-family="${FONT}" font-size="11" font-weight="600">公告与建议</text>
      <rect x="406" y="158" width="46" height="22" rx="11" fill="${C.primary}" />
      <text x="417" y="173" fill="#FFFFFF" font-family="${FONT}" font-size="11" font-weight="600">置顶</text>
      <rect x="460" y="158" width="60" height="22" rx="11" fill="#E9DFBE" />
      <text x="470" y="173" fill="#4A3A10" font-family="${FONT}" font-size="11" font-weight="600">★ 精选</text>
      <text x="322" y="210" fill="${C.fg}" font-family="${FONT}" font-size="17" font-weight="700">欢迎来到「千岁樱学园」校内 BBS！</text>
      <text x="322" y="238" fill="${C.muted}" font-family="${FONT}" font-size="13">与游戏内角色手机实时互通，支持匿名发帖、私有图床上传与精选上校园照片墙。</text>
      <text x="322" y="282" fill="${C.muted}" font-family="${FONT}" font-size="12">管理员 · 学生会公告 · 12/19 16:00</text>
      <text x="1040" y="282" fill="${C.primary}" font-family="${FONT}" font-size="12" font-weight="600">♥ 12   💬 5</text>
    </g>

    <g id="BBS_Post_2" filter="url(#cardShadow)">
      <rect x="300" y="320" width="840" height="218" rx="8" fill="${C.card}" stroke="${C.border}" />
      <rect x="322" y="338" width="66" height="22" rx="11" fill="${C.secondary}" />
      <text x="334" y="353" fill="${C.secondaryText}" font-family="${FONT}" font-size="11" font-weight="600">摄影相册</text>
      <rect x="396" y="338" width="46" height="22" rx="11" fill="${C.accent}" />
      <text x="407" y="353" fill="${C.muted}" font-family="${FONT}" font-size="11">匿名</text>
      <text x="322" y="390" fill="${C.fg}" font-family="${FONT}" font-size="17" font-weight="700">黄昏一年A班窗边合影！三脚架倒计时太好用了</text>
      <text x="322" y="416" fill="${C.muted}" font-family="${FONT}" font-size="13">放学后在一年A班拍的几张，已经传到图床了~</text>
      <rect x="322" y="432" width="110" height="72" rx="6" fill="${C.scene}" stroke="${C.border}" />
      <rect x="442" y="432" width="110" height="72" rx="6" fill="#E8DFD3" stroke="${C.border}" />
      <text x="322" y="524" fill="${C.muted}" font-family="${FONT}" font-size="12">千岁樱匿名同学 · 12/19 15:42</text>
      <text x="1040" y="524" fill="${C.muted}" font-family="${FONT}" font-size="12" font-weight="600">♡ 8   💬 3</text>
    </g>
`,
);

fs.writeFileSync(path.join(OUT_DIR, "01_login_screen.svg"), svgLogin, "utf-8");
fs.writeFileSync(path.join(OUT_DIR, "02_character_claim.svg"), svgClaim, "utf-8");
fs.writeFileSync(path.join(OUT_DIR, "03_campus_hud.svg"), svgHud, "utf-8");
fs.writeFileSync(path.join(OUT_DIR, "04_phone_and_camera.svg"), svgPhoneCamera, "utf-8");
fs.writeFileSync(path.join(OUT_DIR, "05_campus_bbs.svg"), svgBbs, "utf-8");

// ============================================================================
// 3. Static Multi-Artboard HTML (for Figma html.to.design plugin 1:1 Auto-Layout import)
// ============================================================================
const styleCss = fs.readFileSync(path.join(WORKSPACE, "app", "client", "src", "style.css"), "utf-8");
const bbsCss = fs.readFileSync(path.join(WORKSPACE, "app", "client", "src", "bbs", "bbs.css"), "utf-8");
const phoneCss = fs.readFileSync(path.join(WORKSPACE, "app", "client", "src", "phone", "phone.css"), "utf-8");

const artboardsHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>千岁樱学园 UI Artboards (Japan Blues · Figma Export)</title>
  <style>
${styleCss}
${bbsCss}
${phoneCss}
html, body { height: auto !important; overflow: auto !important; padding: 32px; background: #e8e6df; }
.artboard-list { display: flex; flex-direction: column; gap: 40px; align-items: center; }
.artboard-title { font-size: 16px; font-weight: 700; color: #334155; margin-bottom: 10px; }
.artboard-frame { width: 1280px; height: 760px; position: relative; overflow: hidden; border-radius: 12px; border: 1px solid #cbd5e1; background: var(--background); box-shadow: 0 12px 32px rgba(0,0,0,0.12); }
.artboard-frame .jb-backdrop, .artboard-frame .world-root, .artboard-frame .phone-backdrop { position: absolute !important; }
  </style>
</head>
<body>
  <div class="artboard-list">
    <div>
      <div class="artboard-title">01 / 登录墙 (Japan Blues Light)</div>
      <div class="artboard-frame">
        <div class="jb-backdrop">
          <div class="jb-login-layout">
            <div class="jb-hero-pane">
              <div class="jb-hero-crest-row">
                <img class="jb-hero-crest" src="../client/public/assets/ui/school_crest_red.png" />
                <div class="jb-kicker">Chitoseisakura Campus</div>
              </div>
              <img class="jb-wordmark" src="../client/public/assets/ui/school_name_navy.png" />
              <p class="jb-hero-desc">面向熟人好友圈的 3D 校园轻社交空间与共享回忆社区。第一人称漫步千岁樱学园，推开教室木门、书写黑板与浏览 BBS。</p>
              <div class="jb-hero-meta">
                <span class="jb-chip">YSM 44 角色</span>
                <span class="jb-chip">一人一角专属绑定</span>
                <span class="jb-chip">白名单私密校园</span>
              </div>
            </div>
            <div class="jb-card">
              <div class="jb-card-title">校园登录</div>
              <p class="jb-card-sub">无公开注册通道，请输入管理员分配的白名单 QQ 号与密码。</p>
              <div class="field"><label>白名单 QQ 号</label><input class="input" value="10001" readonly /></div>
              <div class="field"><label>访问密码</label><input class="input" type="password" value="chitosei10001" readonly /></div>
              <button class="btn btn-primary">进入千岁樱学园</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div>
      <div class="artboard-title">02 / 独立网页版 BBS (Japan Blues Light)</div>
      <div class="artboard-frame">
        <div class="bbs-shell">
          <div class="bbs-topbar">
            <div class="bbs-brand">
              <img class="crest" src="../client/public/assets/ui/school_crest_red.png" />
              <div class="bbs-brand-text">
                <span class="bbs-brand-title">千岁樱校内 BBS</span>
                <span class="bbs-brand-sub">CHITOSEIBLOG.QINGFENGYUNZHU.DATE</span>
              </div>
            </div>
            <div class="bbs-top-actions">
              <button class="btn btn-primary btn-sm" style="width:auto;">＋ 发帖</button>
              <button class="btn btn-ghost btn-sm">退出</button>
            </div>
          </div>
          <div class="bbs-tabs">
            <button class="bbs-tab active">全部</button>
            <button class="bbs-tab">校园日常</button>
            <button class="bbs-tab">摄影相册</button>
            <button class="bbs-tab">公告与建议</button>
            <button class="bbs-tab">★ 精选上墙</button>
          </div>
          <div class="bbs-main">
            <div class="bbs-container">
              <div class="bbs-post-card pinned">
                <div class="bbs-badges">
                  <span class="bbs-badge board">公告与建议</span>
                  <span class="bbs-badge pin">置顶</span>
                  <span class="bbs-badge featured">★ 精选</span>
                </div>
                <div class="bbs-post-title">欢迎来到「千岁樱学园」校内 BBS！</div>
                <div class="bbs-post-excerpt">与游戏内角色手机实时互通，支持匿名发帖、私有图床上传与精选上校园照片墙。</div>
                <div class="bbs-post-meta"><span>管理员 · 学生会公告 · 12/19 16:00</span><div class="bbs-meta-stats"><span>♥ 12</span><span>💬 5</span></div></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>
`;
fs.writeFileSync(path.join(OUT_DIR, "ui-artboards.html"), artboardsHtml, "utf-8");

// ============================================================================
// 4. Figma Import Guide
// ============================================================================
const readme = `# 「千岁樱学园」UI — Figma 可编辑导出包（Japan Blues 主题）

本目录包含可直接导入 **Figma** 进行二次排版、改色与精修的全套可编辑资产：

## 方式一：直接拖入分层矢量 SVG（最快、零插件）
打开任意 Figma 设计文件，直接将以下 5 个 1440×900 分层 SVG 拖入画布即可。每个面板、按钮、输入框与文字都会自动转为 **Figma 原生可编辑矢量与独立文字图层**：
- \`01_login_screen.svg\` — 登录墙页面
- \`02_character_claim.svg\` — YSM 44 角色认领页面
- \`03_campus_hud.svg\` — 第一人称校园完整 HUD
- \`04_phone_and_camera.svg\` — 角色手机主屏 + 前后置/三脚架相机界面
- \`05_campus_bbs.svg\` — 校内 BBS 论坛页面

## 方式二：导入 Design Tokens（一键同步 Light / Dark 变量）
- 文件：\`japan-blues-figma-tokens.json\`
- 在 Figma 安装免费插件 **Tokens Studio for Figma**（或使用 Variables JSON 导入工具），导入该 JSON 即可一键生成 \`Japan Blues\` 的全部浅色（和纸白/淡鸦青蓝）与深色（深炭灰/清透冰蓝）色彩及圆角变量。

## 方式三：1:1 Auto Layout 无损导入真实 CSS 界面
- 文件：\`ui-artboards.html\`
- 在浏览器打开该静态 HTML，配合 Figma 插件 **html.to.design** 导入即可获得带有完整真实 CSS 布局的 Auto Layout Figma 组件。
`;
fs.writeFileSync(path.join(OUT_DIR, "README_FIGMA.md"), readme, "utf-8");

console.log("[Figma Export] Generated all editable Figma UI assets in:", OUT_DIR);
