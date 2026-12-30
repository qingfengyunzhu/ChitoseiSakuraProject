# 「千岁樱学园」参与开发规则与技术交接指南（HANDOFF）

本文档面向参与本项目协作开发的成员（以及接手任务的 AI 助手），明确 **开发规范、架构红线、本地开发流程、源码导览与 3D/光场管线规则**。
- 想了解项目整体构成与功能列表 → 见 [README.md](./README.md)
- 想部署服务端或打包发版 → 见 [DEPLOY.md](./DEPLOY.md)
- 想设计并投稿个性化 UI 主题 → 见 [UI_THEME_GUIDELINES.md](./UI_THEME_GUIDELINES.md)

---

## 一、参与开发的核心规则（必须遵守）

### 1. 极简与零重依赖原则
- **后端（`app/server/`）**：仅依赖 `ws` + Node.js 24 内置 `node:http` / `node:sqlite` / `node:crypto`。**不要随意引入 Express、ORM、Redis、数据库编译型驱动或大体积包**，保持低配 VPS（1c1g/1c2g）常驻内存 < 120 MB。
- **客户端（`app/client/`）**：运行时仅依赖 `three`。通用能力（如 MIDI 解析、Markdown 渲染、Web Audio 乐器合成、图片裁剪）优先使用轻量无依赖 TypeScript 实现，不引入重量级前端框架或外部 CDN。

### 2. 线上数据库向后兼容红线（`campus.db` 已上线）
- 生产环境已有真实用户的 `campus.db` 数据，**严禁破坏或清空现有表结构**。
- 新增数据表必须使用 `CREATE TABLE IF NOT EXISTS ...`；给已有表加字段必须在 `openDatabase()` 中使用 `PRAGMA table_info(...)` 检查后再执行 `ALTER TABLE ... ADD COLUMN ...`（自带 `DEFAULT` 值）。
- 所有来自前端的 REST Body 与 WebSocket 消息必须在服务端做类型校验、长度截断与白名单检查（如 `VALID_DECOR_ASSETS`、`VALID_INSTRUMENTS`、`VALID_CASSETTE_COLORS`）。

### 3. 匿名与安全底线
- **匿名发帖 / 匿名回复**：服务端返回给前端的数据中，`authorName`、`authorCharName`、`authorAvatarUrl` 必须严格脱敏（匿名头像必须为空字符串 `""`），绝不泄露真实 QQ、昵称或角色头像。
- **富文本零 XSS**：所有用户输入的文本展示（BBS、私聊、黑板、留言本、聊天气泡、曲谱/磁带名）必须先 HTML 转义再渲染，Markdown 统一走 `src/ui/richText.ts` 的 `renderSafeMarkdown`。
- **隐私文件禁入库**：`app/server/whitelist.json`、`app/server/.env`、`app/server/data/` 以及含真实服务器 IP/密码的本地笔记绝对不得提交到 Git。

### 4. UI、双主题与多端适配规范
- 所有新增 UI 文案须遵循 [UI_THEME_GUIDELINES.md](./UI_THEME_GUIDELINES.md)（容易识别、按键清晰、减少重复解释、语句简短）。
- 样式必须使用语义 CSS 变量（`--background` / `--card` / `--primary` / `--border` 等），保证在 **蒙德里安扁平 & 千岁樱书院** × **浅色 & 深色** 4 种组合下均可正常阅读；圆角等书院风格覆盖集中写在 `app/client/src/themes/sakuraCollegium.css`。
- 移动端横屏（`@media (orientation: landscape) and (max-height: 540px)`）不得裁切按钮或遮挡核心表单；弹窗内禁止使用会溢出截断的悬浮定位，优先使用流内折叠抽屉（参考 `.emoji-inline-drawer`）。

### 5. 修改后必须通过的验证关卡
每次代码改动完成后，必须至少执行并通过以下检查再提交/交付：
```powershell
# 1. 服务端语法检查
node --check app/server/src/db.mjs
node --check app/server/src/index.mjs
node --check app/server/src/bbs.mjs
node --check app/server/src/clubs/party.mjs

# 2. 客户端 TypeScript 全量类型检查 + Vite 生产构建
npm --prefix app/client run build
```
- 涉及服务端接口、数据库迁移或 WebSocket 协议改动时，**必须使用临时 SQLite 路径（`CAMPUS_DB_PATH`）与临时端口做端到端冒烟验证**，不得污染本地或线上正式库。

---

## 二、3 分钟本地开发环境搭建

**环境要求**：Node.js `>= 22.13`（推荐 **Node.js 24+**）；编译 Windows 桌面端需安装 Rust (`rustup`)；修改 3D 校园模型与烘焙光场需 Blender 5.3。

```powershell
# 1. 在 app/ 目录一键安装前后端依赖
cd app
npm run install:all

# 2. 终端 1：启动后端（监听 3100，首次启动自动按 whitelist.example.json 建测试库）
npm run dev:server

# 3. 终端 2：启动前端开发服（监听 5173）
npm run dev:client
```

- 3D 校园客户端：`http://localhost:5173`
- 网页门户（BBS / 档案 / 通讯录 / 下载 / 控制台）：`http://localhost:5173/bbs.html`
- 本地测试账号（仅由 `whitelist.example.json` 初始化）：管理员 `10001` / `chitosei10001`，成员 `10002` / `chitosei10002`、`10003` / `chitosei10003`（可开普通窗口 + 无痕窗口测多人联机）。

---

## 三、核心代码导览

### 服务端（`app/server/src/`）
| 文件 | 职责 |
| :--- | :--- |
| [db.mjs](./app/server/src/db.mjs) | SQLite 表结构（`users`, `sessions`, `bbs_*`, `uploads`, `blackboards`, `world_kv`, `direct_messages`, `character_overrides`, `room_decorations`, `guestbook_entries`, `guestbook_archives`, `campus_npcs`, `band_charts`, `cassette_tapes`）与安全迁移 |
| [index.mjs](./app/server/src/index.mjs) | HTTP REST API（登录鉴权、个人资料、通讯录私聊、管理员/NPC、广播歌单、归档留言本、MIDI 曲谱、录音磁带）+ WebSocket 实时房间同步（移动、门、黑板、广播排期、装修锁/保存、五子棋、乐器、乐队大厅、卡带机播放同步） |
| [bbs.mjs](./app/server/src/bbs.mjs) | BBS 发帖/回复/点赞/置顶加精、私有图床魔数校验与鉴权读取、照片墙接口 |
| [admin.mjs](./app/server/src/admin.mjs) | 命令行白名单运维 CLI（`npm --prefix app/server run admin -- list`） |

### 客户端（`app/client/src/`）
| 模块 | 核心文件与职责 |
| :--- | :--- |
| **入口与网络** | [main.ts](./app/client/src/main.ts)（3D 主流程、快捷键、弹窗与 WS 编排）、[bbs-entry.ts](./app/client/src/bbs-entry.ts)（网页门户入口）、[api.ts](./app/client/src/api.ts)、[socket.ts](./app/client/src/net/socket.ts)、[types.ts](./app/client/src/types.ts) |
| **3D 校园核心** | [world.ts](./app/client/src/campus/world.ts)（渲染循环、第一人称移动/步频晃动、NPC 交互与合影）、[collision.ts](./app/client/src/campus/collision.ts)、[avatar.ts](./app/client/src/campus/avatar.ts)（YSM 骨骼/表情拆分）、[lightmapSystem.ts](./app/client/src/campus/lightmapSystem.ts)、[skyAndLighting.ts](./app/client/src/campus/skyAndLighting.ts)（女川町天文气象）、[starfield.ts](./app/client/src/campus/starfield.ts) |
| **场景交互与装修** | [interactables.ts](./app/client/src/campus/interactables.ts)（门/黑板/照片墙/座椅/档案架热区）、[decorAssets.ts](./app/client/src/campus/decorAssets.ts)（家具与卡带机 3D 目录）、[decorManager.ts](./app/client/src/campus/decorManager.ts)、[decorEditor.ts](./app/client/src/campus/decorEditor.ts)、[decorModals.ts](./app/client/src/campus/decorModals.ts)（留言本/五子棋/气象终端/卡带机/校史馆档案书架）、[phase3Modals.ts](./app/client/src/campus/phase3Modals.ts)（黑板/照片墙/2F 放送室排期台）、[radio.ts](./app/client/src/campus/radio.ts) |
| **乐器与乐队** | [instrumentModal.ts](./app/client/src/campus/instrumentModal.ts)（Web Audio 合成、可视化改键、下落音游跟弹/等待模式、事件流录音）、[midiChart.ts](./app/client/src/campus/midiChart.ts)（纯 TS SMF MIDI 解析器） |
| **手机、地图与拍照** | [phoneOverlay.ts](./app/client/src/phone/phoneOverlay.ts)（7 应用手机含「组乐队吧！」）、[campusMap.ts](./app/client/src/campus/campusMap.ts)、[photoOverlay.ts](./app/client/src/campus/photoOverlay.ts) |
| **门户与通用 UI** | [bbsView.ts](./app/client/src/bbs/bbsView.ts)、[contactsView.ts](./app/client/src/portal/contactsView.ts)、[profileView.ts](./app/client/src/portal/profileView.ts)、[adminView.ts](./app/client/src/portal/adminView.ts)、[loginView.ts](./app/client/src/ui/loginView.ts)、[richText.ts](./app/client/src/ui/richText.ts)、[themeManager.ts](./app/client/src/ui/themeManager.ts)、[flatIcons.ts](./app/client/src/ui/flatIcons.ts) |
| **主题与样式** | [style.css](./app/client/src/style.css)、[phone.css](./app/client/src/phone/phone.css)、[bbs.css](./app/client/src/bbs/bbs.css)、[portal.css](./app/client/src/portal/portal.css)、[sakuraCollegium.css](./app/client/src/themes/sakuraCollegium.css) |

---

## 四、3D 建模、导出与光场烘焙规则（重要避坑）

修改 `模型制作/blender_campus/` 下的校园建筑、门窗或固定家具后，**必须按顺序完整跑完 3 步管线**，否则会出现碰撞错位或旧阴影残留：

```powershell
# 1. 重建校园 Blender 场景（.blend）
D:\Blender5.3\blender.exe --background --python-exit-code 1 --python 模型制作\blender_campus\run_in_blender.py

# 2. 导出校园 Draco GLB 与碰撞/交互元数据（campus.glb + campus_meta.json）
D:\Blender5.3\blender.exe --background --python-exit-code 1 --python app\tools\export_campus_phase1.py

# 3. 使用 Cycles GPU 重新烘焙全校 1F/2F/3F 体积光照贴图（lm_vol_1f/2f/3f.webp + manifest.json）
D:\Blender5.3\blender.exe --background --python-exit-code 1 --python app\tools\bake_campus_lightmaps.py
```

### 必知技术约定与踩坑记录
1. **磨砂玻璃与透明玻璃命名隔离**：`lightmapSystem.ts` 与 `skyAndLighting.ts` 会将名称包含 `"door_glass"` 或 `"glass_window"` 的材质覆盖为高透 Fresnel 玻璃。制作不透明磨砂隐私玻璃时，**严禁在材质名中包含这两个子串**（应使用 `Mat_door_frosted_panel` 等带 `frosted` 的命名）。
2. **椅子朝向与坐姿一致**：`buildDecorAssetMesh("chair")` 椅背在 `-Z`、坐面朝 `+Z`（`rotY = 0`），与角色 `seatRotY` 的前向向量 `(sin(rotY), cos(rotY))` 保持统一。
3. **动态黑板 ID 长度**：室内装修放置的动态黑板 ID 格式为 `decor_bb_<roomKey>_<itemId>`，服务端 `blackboard_update` 上限为 128 字符，不可再截断回 32 字符。
4. **新增装修家具清单**：添加新 `DecorAssetId` 时，须同步更新 5 处：`types.ts`（类型）→ `decorAssets.ts`（目录与 3D 网格）→ `flatIcons.ts`（`decorFlatIcon` 穷举图标）→ `interactables.ts`（若有新交互类型）→ `app/server/src/index.mjs`（`VALID_DECOR_ASSETS` 白名单）。
5. **缓存版本号**：替换 `campus.glb` 后如需强刷浏览器缓存，同步递增 `world.ts` 中的 `?v=pXX` 查询参数。

---

## 五、接入新 UI 主题的开发步骤

收到朋友按 [UI_THEME_GUIDELINES.md](./UI_THEME_GUIDELINES.md) 投稿的主题后，按以下 4 步合入：
1. 在 `app/client/src/themes/` 新增 `<themeName>.css`，所有样式严格限定在 `:root[data-ui-theme="<themeId>"]` 与 `.dark` 下。
2. 在 [main.ts](./app/client/src/main.ts) 与 [bbs-entry.ts](./app/client/src/bbs-entry.ts) 顶部导入该 CSS 文件。
3. 在 [themeManager.ts](./app/client/src/ui/themeManager.ts) 扩展 `UiThemeId`、`normalizeUiTheme()` 与 `UI_THEME_PRESETS`（填写中英文名、简介与浅/深 4 色色卡）。
4. 运行 `npm --prefix app/client run build` 并在登录页、门户顶栏主题浮层、手机设置及横屏视口下核对浅/深模式显示效果。

---

## 六、接入新的「社团网站」小应用

网页门户（`bbs.html`）的 **「社团网站」** 页签采用卡片式插件大厅设计，面向无需下载 3D 客户端即可游玩的纯网页互动项目（共享 QQ 白名单登录态、图床与双主题变量）：

1. **前端模块**：在 `app/client/src/portal/clubs/<appId>/` 下编写独立组件（实现 `dispose()` 清理定时器与 WS 连接），并在 [registry.ts](./app/client/src/portal/clubs/registry.ts) 的 `CLUB_APPS` 中登记卡片元数据、社团标签、直达别名与按需动态 `import()` 挂载函数。
2. **后端路由（如需）**：在 `app/server/src/clubs/<appId>.mjs` 中实现独立路由与 `/ws?channel=<appId>` 通道，并在 [index.mjs](./app/server/src/index.mjs) 中挂载；如在大厅卡片上展示实时人数/状态，可在 `/api/clubs/summary` 中补充概览字段。
3. **直达路径与校验**：如新增顶层短链接（如 `/party`），同步加入 `index.mjs` 的 `tryServeBuiltBbsStatic` 与 `app/client/vite.config.ts` 的 `rewritePortalRoutes`，完成后运行服务端 `node --check` 与客户端 `npm --prefix app/client run build`。
