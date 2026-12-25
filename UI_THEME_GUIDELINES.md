# 「千岁樱学园」个性化 UI 主题设计与投稿准则

欢迎为「千岁樱学园」设计并投稿专属 UI 主题！本项目的界面同时运行在 **3D 校园客户端（桌面端 & Android 横屏）** 与 **网页门户（BBS / 档案 / 通讯录 / 客户端下载 / 控制台）**，支持在登录页、网页顶栏和游戏内手机设置中实时切换，且所有主题均须同时提供 **浅色 / 深色** 两套配色。

为了保证个性化风格既百花齐放、又不影响日常游玩的顺手度，所有投稿主题请遵循以下准则。

---

## 一、四大核心设计准则

### 1. 容易识别（Legibility First）
- **明暗对比充足**：正文文字与背景对比度建议 **≥ 4.5:1**，按钮文字、图标、选中态与边框对比度 **≥ 3:1**。
- **语义色彼此区分**：主操作（`--primary`）、警示/删除（`--destructive`）、重点提示（`--accent-yellow`）与中性背景必须一眼区分，不能用相近低饱和色混作一团。
- **游戏 HUD 压得住 3D 画面**：3D 校园涵盖白天强光、黄昏暖色与夜晚深蓝场景，HUD、聊天气泡、交互提示与弹窗必须有清晰的底色或描边，**避免大面积高透明导致字看不清**。
- **浅色与深色独立调色**：深色模式不是简单反色；需适当降低大面积纯黑/纯白刺眼度，并提升边框与强调色的可见度。

### 2. 按键功能清晰（Clear Affordance）
- **一看就知道能点**：可点击按钮、页签、输入框与纯展示信息卡片在边框、底色或悬停反馈（`:hover` / `:active` / `:focus-visible`）上必须有明确差异。
- **主次分明**：同一操作栏内最多只保留 **1 个主按钮（`.btn-primary`）**，其余使用次级按钮（`.btn-ghost`）或危险按钮（`.btn-destructive`）。
- **动词明确、图标辅助**：按钮优先采用「图标 + 2–4 字动词」或清晰短词（如 `保存`、`退出`、`开始合奏`、`放入录音机`），避免仅用生僻抽象符号代替文字。
- **快捷键徽标醒目**：`[E]`、`[R]`、`[F]`、`[G]`、`[TAB]`、`[M]`、`[ESC]` 及手机主屏 `1–7` 编号须保持固定可读的高对比小徽标。
- **触控友好**：所有高频点击控件尺寸不小于 **36 × 36 px**（移动端横屏尤其注意按钮间距，避免误触）。

### 3. 尽量减少重复的解释 / 说明语句（Zero Redundant Copy）
- **用界面本身说话**：能通过分区标题、输入框 `placeholder`、按钮文字、状态徽章或图标传达的信息，**不再额外写一段解释说明**。
- **拒绝重复啰嗦**：同一弹窗或页面内，不要在副标题、正文、空状态和按钮提示里反复强调同一件事。
- **去掉客套引导词**：避免出现「欢迎来到……」「你可以在这里进行以下操作……」「温馨提示：点击下方按钮即可……」等无效长句。

### 4. 语句尽量简短（Concise Microcopy）

| 界面元素 | 建议字数 | 推荐写法 | 避免写法 |
| :--- | :--- | :--- | :--- |
| 页面 / 弹窗标题 | **2–8 字** | `复古卡带录音机` / `要离开校园吗？` | `欢迎使用教室桌面复古卡带录音机管理面板` |
| 按钮文案 | **2–4 字** | `保存` / `退出` / `选谱跟弹` / `开始合奏` | `点击这里保存当前全部修改内容` |
| 状态标签 / 徽章 | **2–5 字** | `馆藏归档` / `已准备 ✓` / `3 人在线` | `当前该物品已经成功归档保存在校史馆中` |
| 轻提示（Toast） | **≤ 18 字** | `已保存黑板留言` / `仅管理员可调整顺序` | `操作已成功完成，系统已将你的黑板内容同步给所有人` |
| 报错提示 | **直说原因** | `密码错误` / `该声部已被认领` | `抱歉，请求未能正常处理，请检查后再试一次` |

---

## 二、主题必须覆盖的 6 个关键界面

无论采用「设计稿投稿」还是「CSS 代码投稿」，请至少确认以下 6 处效果协调可用：

1. **共享登录页 & 子页**：主登录页、服务器配置子页、外观主题切换子页（客户端与网页门户共用）。
2. **网页门户（`bbs.html`）**：顶部 5 分区导航（BBS / 档案 / 通讯录 / VR 校园 / 控制台）、顶栏右上角主题切换浮层、BBS 帖子列表与回复框、私聊窗口。
3. **3D 游戏内 HUD**：左上退出/手机图标、顶中 JST 时钟、右上小地图、右中表情/动作悬浮轮盘、左下聊天栏、底中 `[E]/[R]/[F]/[G]` 交互提示条。
4. **游戏内拟物手机（`TAB`）**：7 应用主屏（`1 相机` / `2 相册` / `3 地图` / `4 BBS` / `5 通讯录` / `6 设置` / `7 组乐队吧！`）及二级页面顶栏。
5. **互动弹窗**：教室黑板、书本留言本、五子棋、2F 放送室双栏排期台、校史馆档案书架、复古卡带录音机、乐器演奏台（含下落音游条与录音条）。
6. **移动端横屏（`max-height: 540px`）**：确保登录页、手机机身、弹窗在横屏小高宽比下不截断、无需缩放即可点击全部关键按钮。

> 💡 可参考项目内现有两套官方风格实现作为对照：
> - **蒙德里安扁平（`mondrian`，默认）**：零圆角、硬黑边框、纯色块高对比（见 [style.css](./app/client/src/style.css)）。
> - **千岁樱书院（`sakura`）**：纸白/松墨/黄铜、温润圆角、衬线标题（见 [sakuraCollegium.css](./app/client/src/themes/sakuraCollegium.css)）。
> - 也可打开 [app/figma-export-mondrian-flat/ui-artboards.html](./app/figma-export-mondrian-flat/ui-artboards.html) 或其中的 8 张分层 SVG 快速浏览全量界面结构。

---

## 三、技术实现规范（面向前端 / 进阶投稿者）

### 1. 作用域严格隔离
- 所有自定义主题样式必须写在 `:root[data-ui-theme="<themeId>"]` 与 `:root[data-ui-theme="<themeId>"].dark` 下，**严禁直接修改无前缀的全局样式**，确保不影响其他主题。
- 主题 ID 仅使用小写字母与短横线（如 `midnight-arcade`、`matcha-paper`）。

### 2. 核心语义 Design Tokens（必配清单）

新建 `app/client/src/themes/<yourTheme>.css`，按以下最小模板定义全套变量即可自动覆盖绝大部分界面：

```css
/* 浅色模式 */
:root[data-ui-theme="your-theme"] {
  /* 基础背景与文字 */
  --background: #f6f7f9;
  --foreground: #1a1f29;
  --card: #ffffff;
  --card-foreground: #1a1f29;
  --popover: #ffffff;
  --popover-foreground: #1a1f29;
  --sidebar: #edf0f5;
  --sidebar-foreground: #1a1f29;

  /* 主强调色与功能色 */
  --primary: #2563eb;
  --primary-soft: #3b82f6;
  --primary-foreground: #ffffff;
  --secondary: #e2e8f0;
  --secondary-foreground: #1e293b;
  --muted: #eef2f6;
  --muted-foreground: #5c6678;
  --accent: #dbeafe;
  --accent-foreground: #1d4ed8;
  --accent-yellow: #eab308;
  --accent-yellow-foreground: #1a1f29;
  --accent-red: #dc2626;
  --destructive: #dc2626;
  --destructive-foreground: #ffffff;

  /* 线条、圆角、阴影与 HUD 玻璃底 */
  --border: rgba(26, 31, 41, 0.14);
  --border-strong: rgba(26, 31, 41, 0.28);
  --input: rgba(26, 31, 41, 0.18);
  --ring: #2563eb;
  --radius: 8px;
  --shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.08);
  --shadow-md: 0 6px 18px rgba(0, 0, 0, 0.10);
  --shadow-lg: 0 16px 40px rgba(0, 0, 0, 0.16);
  --glass: rgba(18, 24, 38, 0.84);
  --glass-strong: rgba(18, 24, 38, 0.92);
}

/* 深色模式 */
:root[data-ui-theme="your-theme"].dark {
  color-scheme: dark;
  --background: #11151d;
  --foreground: #edf2f7;
  --card: #181e29;
  --card-foreground: #edf2f7;
  --popover: #181e29;
  --popover-foreground: #edf2f7;
  --sidebar: #141923;
  --sidebar-foreground: #edf2f7;

  --primary: #60a5fa;
  --primary-soft: #93c5fd;
  --primary-foreground: #0f172a;
  --secondary: #242d3d;
  --secondary-foreground: #e2e8f0;
  --muted: #1d2432;
  --muted-foreground: #9aa6bc;
  --accent: #1e3a5f;
  --accent-foreground: #bfdbfe;
  --accent-yellow: #facc15;
  --accent-yellow-foreground: #11151d;
  --accent-red: #f87171;
  --destructive: #f87171;
  --destructive-foreground: #11151d;

  --border: rgba(237, 242, 247, 0.14);
  --border-strong: rgba(237, 242, 247, 0.28);
  --input: rgba(237, 242, 247, 0.18);
  --ring: #60a5fa;
  --glass: rgba(12, 16, 24, 0.88);
  --glass-strong: rgba(12, 16, 24, 0.95);
}
```

### 3. 主题元数据（用于外观切换卡片展示）
每套主题需提供以下配置信息（维护者将其登记至 [themeManager.ts](./app/client/src/ui/themeManager.ts) 的 `UI_THEME_PRESETS`）：
- `id`：主题唯一英文 ID
- `name` / `englishName`：中文名（≤ 8 字）与英文名
- `summary`：一句话简介（≤ 28 字）
- `swatches`：浅色 4 色代表色卡 `[底色, 文字/结构色, 主色, 点缀色]`
- `darkSwatches`：深色 4 色代表色卡 `[底色, 文字/结构色, 主色, 点缀色]`

### 4. 素材、性能与动效红线
- **禁止外部 CDN 链接**：不得引用 Google Fonts、外部图床或外部 CSS，所有图片/图标/纹理须随主题包一起本地提交（单图建议 WebP/SVG 且 **≤ 200 KB**）。
- **尊重减弱动效**：如包含自定义 CSS 动画，必须同时兼容 `.sakura-still`（系统/用户开启减弱动画时停用非必要动效）。
- **禁止破坏功能定位**：不要隐藏交互按钮、快捷键提示、滚动条功能区或覆盖 `<canvas>` 的点击事件穿透（`pointer-events`）。

---

## 四、投稿方式与自检清单

### 两种投稿形式任选其一
- **方案 A · 设计稿投稿（不会写代码也可以！）**：
  1. 提供浅色 + 深色各 4 色主色板（Hex 值）及圆角/边框/字体偏好说明；
  2. 提供关键页面参考图（至少包含：登录页、网页门户 BBS、游戏内 HUD、手机主屏 4 张，可用 Figma / PS / 手绘线框标注）；
  3. 附带需要用到的自定义纹理/校徽底纹素材（可无）。
- **方案 B · 代码包投稿（直接合入）**：
  1. 提供独立的 `<yourTheme>.css`（严格限定在 `:root[data-ui-theme="..."]` 下）与静态资源文件；
  2. 提供 `UI_THEME_PRESETS` 元数据片段与 2–4 张浅/深模式实机截图。

### 投稿前自检清单（打勾即达标）
- [ ] 浅色模式与深色模式均已配置，无黑底黑字或白底白字
- [ ] 主按钮、次按钮、危险按钮、禁用态、聚焦态一眼可区分
- [ ] 手机主屏全部 7 个应用（含「组乐队吧！」）与 `1–7` 键标清晰无遮挡
- [ ] 3D 游戏内 HUD（时钟、聊天、交互提示、退出/手机按钮）在白天与夜晚场景均清晰可读
- [ ] 移动端横屏（约 `844×390` 视口）下登录页与手机不裁切、不重叠
- [ ] 新增文案均符合「简短、无重复解释」原则
- [ ] 未引入外部网络字体/图片链接，单张素材体积合理
- [ ] 开启「减弱动效」后无闪烁或持续高频动画
