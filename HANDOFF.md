# 「千岁樱学园」开发者交接指南（Handoff Guide）

欢迎接手/一起完善「千岁樱学园」熟人联机校园项目！本文档帮你快速理解当前架构、已完成内容、代码入口以及下一阶段的重点改造方向。

---

## 1. 技术栈与核心架构

```text
┌──────────────────────────────────────────────────────────────────────┐
│  客户端 (app/client/)                                                 │
│  • Vite 6 + TypeScript + Three.js 0.172 (3D 校园、YSM 骨骼/表情动画)  │
│  • Tauri v2 (app/client/src-tauri/) 打包离线 Windows .exe（约 13MB）  │
│  • 双页面入口：index.html (3D 校园) + bbs.html (独立网页版 BBS)       │
└──────────────────┬─────────────────────────────┬─────────────────────┘
                   │ WebSocket (/ws?token=...)   │ HTTPS REST API
                   ▼                             ▼
┌──────────────────────────────────────────────────────────────────────┐
│  统一轻量后端 (app/server/)                                           │
│  • Node.js 24+ 原生 http + ws + 内置 node:sqlite（WAL 模式，单进程）  │
│  • 数据持久化：app/server/data/campus.db + data/uploads/ (私有图床)   │
│  • 低内存占用（< 150MB），适配 1c2g/2c4g 海外免备案建站机             │
└──────────────────────────────────────────────────────────────────────┘
```

### 为什么这么选型？
1. **零重型依赖**：后端只装了 1 个 npm 包（`ws`），数据库用 Node.js 内置 `node:sqlite`，免去 MySQL/PostgreSQL 运维与原生编译坑。
2. **资产离线本地化**：校园 Draco GLB 仅 **1.76 MB**，全部 44 名 YSM 角色 GLB 共 **~20 MB**，全部内置在桌面端里，极大降低服务器带宽压力。
3. **音频零带宽**：校园广播点歌只同步几十字节的 `{ trackId, playing, startedAt }` 信令，音频由客户端本地合成/播放。

---

## 2. 当前已完成功能清单（基线状态）

### ✅ Phase 1：基础联机与 1F 校园
* **白名单登录墙**：仅支持管理员预设的 `QQ 号 + 密码`（`scrypt` 加盐哈希、单 IP 防爆破限流、无注册入口、`robots.txt` 防爬虫）。
* **一人一角专属绑定**：数据库 `UNIQUE` 约束确保 44 名 YSM 角色不会撞脸。
* **纯第一人称 FPS 操控**：点击画面 Pointer Lock 鼠标自由转头（ESC 释放），`WASD` 与方向键均以自身朝向为参考前后左右移动。
* **完整 1F 物理碰撞与开关门**：
  * 194 段精确墙体碰撞线段 + 44 扇真实门洞（16 扇开放教室与入口大门支持按 `E` 88° 平滑开关动画并全服同步，其余 28 扇空教室锁门提示）。
  * 438 个 1F 教室家具碰撞盒（讲台、课桌、椅子、钢琴、书架、办公桌、鞋柜），禁止穿模。
  * 198 把真实椅子专属交互：坐下动作只能靠近椅子按 `E` 触发，按移动键自动起身到椅侧过道。
* **高清 PBR 校园着色**：45 个建筑/家具材质均已烘焙打包真实 WebP 纹理贴图，解决 glTF 程序化材质发灰问题。
* **YSM 骨骼动画与表情叠加**：自动将 YSM 16 根表情骨骼从身体动画轨道拆离，实现边走边做 6 种表情 + 自然眨眼，零骨骼冲突。

### ✅ Phase 2：角色手机、相机与 BBS/图床互通
* **校园 BBS & 私有图床**：`校园日常 / 摄影相册 / 公告与建议` 分区、多图上传（前端 WebP 压缩 + 服务端真实图片魔数校验 + 随机 UUID 鉴权访问）、点赞、楼层回复、**匿名发帖与匿名回复**（严格脱敏不泄露真实 QQ/昵称）、管理员置顶与加精上墙。
* **角色手机终端（`Tab` / `P` 唤出）**：集成相机、内嵌 BBS（与 `bbs.html` 免二次登录互通）、本地 IndexedDB 相册（拍完存本地，手动选图传图床发帖）、可翻转官方电子学生证、1F 快捷传送、设置。
* **手机相机**：支持 **后置前拍 ⇄ 前置自拍一键翻转** + **三脚架定时合影（0/3/5/10 秒）** + FOV/曝光/6 款滤镜/柔和暗角 + 实时切换 YSM 动作表情。

### ✅ Phase 3：校园空间联动与氛围
* **3D 讲台前墙可写黑板**：一年 A/B 班、影研社、轻音部讲台正前方黑板支持按 `E` 书写文字与 4 色粉笔涂鸦，SQLite 持久化 + 全服实时刷新 3D 黑板贴图。
* **3D 后墙校园照片墙**：影研社与一年 A 班后墙自动拉取 BBS 精选/带图帖子渲染到 3D 画布，按 `E` 放大浏览。
* **2F 放送室连线校园广播**：内置 5 首零带宽 Web Audio 合成校园 BGM，全服同步切歌/暂停。
* **全服同步昼夜与天气**：清晨/午后/黄昏/夜晚（自动亮起教室暖光灯）+ 3D 细雨粒子系统。
* **好友双人互动**：靠近好友按 `F` 发起击掌邀约，对方按 `Y` 接受后面对面同步动作表情。

---

## 3. 核心源码导览（改哪里看这里）

### 后端 (`app/server/`)
| 文件 | 职责 |
| :--- | :--- |
| `src/index.mjs` | HTTP 路由、鉴权登录墙、Cookie/Token 管理、WebSocket 实时房间同步（位置/动作/聊天气泡/门/黑板/广播/天气/双人互动）与静态托管 `bbs.html` |
| `src/db.mjs` | SQLite 表结构（`users`, `sessions`, `bbs_posts`, `bbs_replies`, `bbs_likes`, `uploads`, `blackboards`, `world_kv`）与初始化种子数据 |
| `src/bbs.mjs` | BBS 帖/回复/点赞/置顶加精、私有图床上传与鉴权读取、照片墙接口 |
| `src/admin.mjs` | 命令行白名单管理工具（增删改密、解绑角色） |
| `whitelist.example.json` | 测试白名单模板（正式部署复制为 `whitelist.json` 并修改，已被 `.gitignore` 忽略） |

### 客户端 (`app/client/`)
| 文件 | 职责 |
| :--- | :--- |
| `src/main.ts` | 主流程编排（登录墙 → 选角认领 → 3D 校园主 HUD、快捷键与 WebSocket 事件绑定） |
| `src/bbs-entry.ts` | 独立网页版 BBS 入口（`bbs.html`，部署到 `chitoseiblog.qingfengyunzhu.date`） |
| `src/campus/world.ts` | Three.js 场景、光照/夜晚灯/细雨、第一人称 Pointer Lock 操控、手机相机机位 |
| `src/campus/collision.ts` | 精确墙体线段 + 关闭门板 + 438 家具 AABB 碰撞推离 + 椅子豁免 |
| `src/campus/avatar.ts` | YSM `.glb` 加载、16 根表情骨骼轨道拆分、自然眨眼、头顶 2D 铭牌与气泡 |
| `src/campus/interactables.ts` | 16 扇可旋转 3D 木门/玻璃大门、前墙黑板、后墙照片墙、广播台、198 把真实椅子热区 |
| `src/campus/photoOverlay.ts` | 手机相机取景框 UI（前后置翻转、三脚架倒计时、滤镜与参数调节） |
| `src/campus/phase3Modals.ts` | 黑板粉笔涂鸦编辑器、照片墙画廊、广播点歌台弹窗 |
| `src/campus/radio.ts` | 零带宽 Web Audio 校园广播合成播放引擎 |
| `src/phone/phoneOverlay.ts` | 角色手机终端 UI（6 App 主屏、IndexedDB 相册、内嵌 BBS、翻转学生证） |
| `src/bbs/bbsView.ts` | 网页版与手机内嵌共用的 BBS 视图组件 |
| `src/style.css` / `bbs.css` / `phone.css` | Japan Blues 浅/深双主题样式 |

### 工具与资产导出 (`app/tools/` & `app/figma-export/`)
* `app/tools/export_campus_phase1.py`：Blender 5.3 导出脚本（当你修改了 `blender_campus/` 里的模型后重新运行即可刷新 `campus.glb` 与 `campus_meta.json`）。
* `app/tools/export_figma_ui.mjs`：重新生成 `app/figma-export/` 下的分层 SVG 与 Design Tokens JSON。

---

## 4. 下一阶段待开发需求（重要！）

以下需求综合了原策划案 Phase 4 与产品最新评审意见（原文见 [app/figma-export/opinion.txt](../app/figma-export/opinion.txt)），建议按优先级迭代：

### 🔥 高优：门户网页与极简拟现实 UI 重构（来自 `opinion.txt`）
1. **极简登录页 & 门户网页（4 大子页面）**：
   * 登录页保持极简（校名 + 色块装饰 + 账号密码框），客户端记住账密自动填充但保留停留确认页 + 黑屏过渡加载。
   * 登录后进入 **门户网页**，分为 4 个子页面：
     1. **BBS**：调整为更经典的传统论坛版式（参考 NGA 列表风格）。
     2. **个人档案**：表格式展示每个人设设定、3D 预览自己预分配的模型、修改登录密码（**由管理员按账号预先分配角色，取消自由选角界面**）。
     3. **通讯录**：查看好友列表、点进查看对方个人档案、**私聊功能**、查看对方当前是否在游戏内在线。
     4. **VR 校园资源**：提供 Windows / Android 客户端下载链接（走外链/网盘/R2 节省服务器带宽）。
2. **游戏内极简 HUD 重构（少文字说明、模拟现实逻辑）**：
   * 移除固定文字说明与游戏内在线人数显示（在线状态移至网页/手机通讯录）。
   * **左上角**：仅放退出（`ESC`）与手机拟物图标（`TAB`）。
   * **顶部居中**：同步现实 **东九区（UTC+9 / JST）时间**（如 `26/12/20 12:00`）。
   * **右上角**：校园小地图（按 `M` 打开完整地图，支持 3D/平面切换）。
   * **左下角**：聊天框；**底端居中**：当前可执行交互提示。
   * **右侧居中**：悬浮球式动作/表情轮盘（执行一遍后回默认、带冷却时间、切换表情时头顶弹出对应表情包）。
   * **移动端适配预留**：手机端右下角方向+跳跃虚拟按键、滑屏转视角、点击图标交互。
3. **仿现实手机界面升级**：
   * 按 `TAB` 加入「角色拿出手机 → 画面聚焦屏幕」过渡动画。
   * 纯色桌面 + 当前时间 + 6 个 App（相机 / 相册 / 地图 / BBS / 通讯录 / 设置），支持按数字键 `1–6` 快捷进入；相机与相册去掉文字说明，仿真实手机 App 交互；设置提供键位一览。

### 🌟 后续玩法扩展（Phase 4+）
* **校园打卡点与资产解锁**（解锁滤镜、动作、学生证皮肤与配饰）。
* **音乐社团深度乐器互动 + 音游街机**（1F 轻音部 / 音乐教室）。
* **体育馆 / 操场球类轻量竞技**（篮球、羽毛球、棒球）。
* **2F / 3F 房间逐步解封**（含真实 2F 放送室、和室、魔法研究社等）。
* **部署上线**：迁移至德国免备案建站机 + 配置 Cloudflare R2 图床 + 域名 `chitoseiblog.qingfengyunzhu.date` HTTPS 反向代理。

---

## 5. 常用开发与运维命令

```powershell
# 在 app/ 目录下执行：
npm run install:all      # 安装 server + client 全部依赖
npm run dev:server       # 启动后端 (http://127.0.0.1:3100)
npm run dev:client       # 启动前端开发服 (http://localhost:5173)
npm run build:client     # TypeScript 检查 + 生产构建 (产出 dist/index.html + dist/bbs.html)
npm run build:desktop    # 编译 Tauri Windows 桌面端 .exe (需安装 Rust)
npm run export:figma     # 重新生成 Figma UI 导出资产

# 白名单管理（在 app/server/ 目录下执行）：
npm run admin -- list
npm run admin -- add <QQ号> <昵称> <初始密码> [admin|member]
npm run admin -- reset-password <QQ号> <新密码>
npm run admin -- unbind <QQ号>
```

> ⚠️ **安全提醒**：分享代码或推送到任何 Git 仓库前，请勿提交 `app/server/whitelist.json`、`app/server/data/` 以及包含个人服务器真实 IP 的笔记文件（原稿 `游戏策划案.txt` 中含个人测试机 IP，打包分享脚本已自动排除该文件）。
