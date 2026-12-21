# 「千岁樱学园」UI — Figma 可编辑导出包（Japan Blues 主题 · Phase 5 最新版）

本目录包含与当前实际项目 1:1 同步的全套 Figma 可编辑 UI 资产（由 `node app/tools/export_figma_ui.mjs` 自动生成）：

## 方式一：直接拖入分层矢量 SVG（最快、零插件）
打开任意 Figma 设计文件，将以下 **8 个 1440×900 分层 SVG** 拖入画布，所有卡片、按钮、输入框与文字都会转为 **Figma 原生可编辑矢量与独立命名图层**：
- `01_login_screen.svg` — 极简几何色块登录页（桌面客户端与网页门户共用）
- `02_campus_hud_and_map.svg` — 第一人称极简游戏 HUD（退出/手机、JST 时钟、1F–4F 小地图、悬浮表情/动作轮盘、聊天栏、交互胶囊及全图 1F–4F 顶栏）
- `03_phone_and_camera.svg` — 仿现实手机终端（6 应用主屏 + 设置页乐器键位自定义）与极简相机取景框
- `04_room_decor_editor.svg` — 室内 90° 俯视 0.5m 网格装修编辑器（含门口禁放区、幽灵预览与底部横向滚轮家具栏）
- `05_interactive_modals.svg` — 室内互动弹窗合集（教室留言涂鸦本、15×15 五子棋、天文台女川町实时气象与星象终端）
- `06_instruments_and_blackboard.svg` — 乐器演奏台（钢琴双八度键盘）+ 4 色粉笔黑板 + 2F 放送室广播点歌台
- `07_portal_bbs_and_contacts.svg` — 网页门户顶栏 + 经典列表 BBS + 通讯录在线状态与实时私聊
- `08_portal_profile_and_resources.svg` — 网页门户个人档案（表格式人设、半身立绘、两步改密）+ VR 校园客户端下载页

## 方式二：导入 Design Tokens（一键同步 Light / Dark / Semantic 变量）
- 文件：`japan-blues-figma-tokens.json`
- 在 Figma 使用 **Tokens Studio for Figma** 或 Variables JSON 导入插件导入，一键生成 `Japan Blues` 浅色、深色以及装修/黑板/棋盘/建筑语义色变量。

## 方式三：1:1 Auto Layout 无损导入真实 CSS 界面
- 文件：`ui-artboards.html`（已内联真实 `style.css` / `bbs.css` / `phone.css` / `portal.css`）
- 在浏览器打开后，配合 Figma 插件 **html.to.design** 即可直接导入为带 Auto Layout 的真实 CSS 组件。
