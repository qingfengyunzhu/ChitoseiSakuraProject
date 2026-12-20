# 「千岁樱学园」UI — Figma 可编辑导出包（Japan Blues 主题）

本目录包含可直接导入 **Figma** 进行二次排版、改色与精修的全套可编辑资产：

## 方式一：直接拖入分层矢量 SVG（最快、零插件）
打开任意 Figma 设计文件，直接将以下 5 个 1440×900 分层 SVG 拖入画布即可。每个面板、按钮、输入框与文字都会自动转为 **Figma 原生可编辑矢量与独立文字图层**：
- `01_login_screen.svg` — 登录墙页面
- `02_character_claim.svg` — YSM 44 角色认领页面
- `03_campus_hud.svg` — 第一人称校园完整 HUD
- `04_phone_and_camera.svg` — 角色手机主屏 + 前后置/三脚架相机界面
- `05_campus_bbs.svg` — 校内 BBS 论坛页面

## 方式二：导入 Design Tokens（一键同步 Light / Dark 变量）
- 文件：`japan-blues-figma-tokens.json`
- 在 Figma 安装免费插件 **Tokens Studio for Figma**（或使用 Variables JSON 导入工具），导入该 JSON 即可一键生成 `Japan Blues` 的全部浅色（和纸白/淡鸦青蓝）与深色（深炭灰/清透冰蓝）色彩及圆角变量。

## 方式三：1:1 Auto Layout 无损导入真实 CSS 界面
- 文件：`ui-artboards.html`
- 在浏览器打开该静态 HTML，配合 Figma 插件 **html.to.design** 导入即可获得带有完整真实 CSS 布局的 Auto Layout Figma 组件。
