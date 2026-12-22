# 「千岁樱学园」熟人联机 3D 校园互动项目

面向熟人小圈子（10–30 人）的 **第一人称 3D 校园轻社交沙盒 + 校内门户/BBS 社区**。
使用 **Tauri v2 + Vite 6 + TypeScript + Three.js + Node.js 24 (`node:sqlite` + `ws`) + Blender 5.3 (Cycles)** 构建，角色采用 **YSM 方块人二次元风格（44 名专属角色）**，UI 采用 **Japan Blues**（tweakcn）极简浅/深双主题。

> 👋 **接手或协作开发请同时参阅 [开发者交接指南（HANDOFF.md）](./HANDOFF.md) 与 [生产环境部署指南（DEPLOY.md）](./DEPLOY.md)。**

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

---

## 当前工作进度总览

### ✅ 已完成核心内容（Phase 1 – Phase 5）

#### 1. 3D 校园建筑、开放场馆与烘焙光场
* **全三层主教学楼（1F–3F 全开放）**：包含 1F–3F 教室与社团室、独立 2 层图书馆、3F 空中连廊、中庭挑高天井与全部可推开旋转木门/玻璃门、楼梯平滑升降与精密碰撞系统。
* **已开放独立场馆与校园户外**：
  * **第一体育馆**：整体东移 3.0m 与教学楼脱开，并通过 **3.0m 大正风砖木玻璃封闭连廊（渡り廊下）** 与教学楼 1F 贯通；内含篮球场、礼堂舞台、高棚吊灯与可坐观赛长椅。
  * **校史馆（1F–2F）**：完整双层红砖展厅、楼梯间、玻璃展柜、微缩校园模型台与长椅。
  * **天文台（1F–4F）**：1F 女川町气象观测终端桌、2F 星图室、3F 观测准备室，以及**可登顶的 4F 露台观星层**（统一熟铁护栏、水密闭合铜绿穹顶、东北向观星天窗与德式赤道仪折射望远镜）。
  * **操场与西北角器材仓库**：塑胶跑道、足球场、看台/替补席可坐位、照明灯塔与可进入的器材仓库。
  * **中庭与校园景观**：中庭石砌花坛与 8 处可坐长椅、沿岸地形/女川湾海景与全校绿植避让排布。
* **未开放建筑夜间氛围与预留**：剧场（大讲堂，已预留南侧 3 组大门位置）、第二体育馆、食堂均已布置室内与门廊暖光照明。
* **全校离线 Cycles GPU 体积光照贴图**：全校 **678 盏光源**烘焙为 `1F / 2F / 3F` 双向体积光照贴图（`lm_vol_1f/2f/3f.webp`），夜间零动态点光源开销呈现自然室内外漫反射光影。

#### 2. 真实女川町天空盒、星空与实时气象
* **真实天文与太阳光照**：基于日本宫城县石卷市女川町（`38.5°N, 141.5°E, UTC+9 JST`）实时计算太阳/月亮高度方位角与地方恒星时（LST），渲染 J2000 真实亮星与银河星图。
* **实时气象联动**：接入 Open-Meteo 实时天气 API，自动映射 **晴 / 多云 / 阴 / 雨 / 雪** 云量与 3D 雨雪粒子效果。
* **天文台气象与星象观测终端**：位于天文台 1F（复用 `pc_set` 桌面电脑与主机模型），按 `E` 查看实时气象、恒星时/可见星座以及**昨天至未来五天（共 7 日）天气预报**。

#### 3. 室内自由装修与联机互动玩法
* **室内 90° 俯视网格装修系统（`F` 键）**：开放 46 间教室与社团室的自由装修，支持 `0.5m` 地板网格与桌面工位吸附、门口禁放红格校验、绿色/红色幽灵预览、旋转（`R`）、选删（`X` / `Backspace`）、横向滚轮浏览家具栏、保存（`S`）与全服实时同步持久化。
* **教室黑板与照片墙**：固定理科/家政教室及装修放置的黑板均支持 4 色粉笔文字/涂鸦并同步渲染到 3D 黑板；1F 大厅照片墙实时展示 BBS 精选带图帖。
* **教室书本留言本（`book_set`）**：左页格线文字 + 右页自由涂鸦画板 + 历史翻页，SQLite 持久化并实时广播。
* **15×15 桌面五子棋（`gomoku_board`）**：支持单人人机 AI 对战与多人实时联机落座对弈。
* **Web Audio 乐器合奏系统**：钢琴、吉他、架子鼓三大乐器支持纯前端物理合成发声、落座琴凳/角色手持吉他、多人实时音画同步，以及在手机「设置」中自定义任意按键（自动冲突互换）。
* **校园广播与社交**：2F 放送室支持通过 **Cloudflare R2** 托管专辑音频并全服进度同步点歌（零流量费、随时动态加歌）；好友近距离按 `G` 发起双人动作互动；座椅与床位独立按 `R` 坐/躺。

#### 4. 极简拟现实 UI、手机终端与网页门户
* **共享极简登录页**：桌面客户端与网页门户统一采用几何色块极简登录墙（支持账密记忆与远程服务器配置）。
* **游戏内极简 HUD**：左上退出（`ESC`）与拟物手机（`TAB`）、顶中实时 JST 时钟、右上 `1F–4F` 自动跟随小地图（按 `M` 开启 2D/3D 完整地图，完整标注教学楼各室与体育馆/校史馆/天文台/器材仓库/操场）、右中悬浮球表情/动作轮盘（`C`）、左下自动隐藏聊天栏（`T` / `Ctrl+T`）、底中上下文交互提示，并预留移动端右下角虚拟操控键。
* **仿现实手机终端（`TAB`）**：支持数字键 `1–6` 快捷打开 **相机（拍照/自拍/合影 + 6 滤镜 + 定时） / 本地相册 / 地图 / 内嵌 BBS / 通讯录私聊 / 设置（深浅主题 + 乐器自定义键位 + 键位表）**。
* **网页门户（`bbs.html`）**：顶部 5 大分区导航——**BBS（经典列表、匿名发帖、私有图床、置顶加精） / 个人档案（表格式人设、立绘、两步改密） / 通讯录（游戏中在线状态 + 实时私聊） / VR 校园客户端下载 / 管理员控制台**。
* **Figma UI 设计导出套件**：[app/figma-export/](./app/figma-export/) 已完整同步最新 Phase 5 的 **8 张 1440×900 分层可编辑 SVG**、Design Tokens JSON 与 1:1 真实 CSS 画板 `ui-artboards.html`。

### 🔜 下一阶段规划
* 逐步开放 **剧场（大讲堂）、第二体育馆、食堂** 内部建模与专属互动玩法。
* 完善 **体育馆 / 操场球类轻量竞技** 与校园打卡收集系统。
* 打包并分发 **Android 移动端**客户端与线上正式部署。

---

## 仓库目录总览

| 目录 / 文件 | 用途说明 | 分享开发是否必需 |
| :--- | :--- | :---: |
| **`app/`** | **核心游戏客户端（Vite + Three.js + Tauri v2）、联机/BBS 后端、工具脚本与已导出 3D/光场资产** | ✅ **核心必需** |
| **`app/figma-export/`** | **最新版 Figma 可编辑 UI 套件**（8 张分层 SVG、Design Tokens JSON、`ui-artboards.html`、导入说明） | ✅ **UI 设计必看** |
| **`HANDOFF.md`** | 面向协作开发者的技术架构、接口与代码导览文档 | ✅ **核心必需** |
| **`素材/`** | 官方原始视觉素材（校徽、校名、学生证、1F–3F 原始平面图与立绘参考） | 🔶 修改美术时需 |
| **`模型制作/blender_campus/`** | Blender 5.3 校园建筑、场馆与地形程序化建模工程 | 🔶 改校园模型时需 |
| **`模型制作/ysm_characters/`** | Blender 5.3 YSM 44 角色建模与动画导出工程 | 🔶 改角色模型时需 |
| **`模型制作/blender_characters/`、`ysm_prototype/`、`YSM-Wiki-Issues/`** | 早期模型管线与 YSM 参考资料 | ⚪ 历史归档 |

---

## 3 分钟本地跑起来

**环境要求**：Node.js `>= 22.13`（推荐 **Node.js 24+**，内置 `node:sqlite` 零编译依赖）；打包 Windows `.exe` 桌面端需安装 [Rust (`rustup`)](https://rustup.rs/)；修改 3D 场景与重烘焙光照贴图需 Blender 5.3。

```powershell
# 1. 安装前后端依赖（在 app/ 目录一键安装）
cd app
npm run install:all

# 2. 终端 1：启动联机 & 门户/BBS 后端（端口 3100）
npm run dev:server

# 3. 终端 2：启动 3D 校园客户端 & 网页门户（端口 5173）
npm run dev:client
```

* **3D 校园客户端**：`http://localhost:5173`
* **网页门户（BBS / 档案 / 通讯录 / 资源 / 控制台）**：`http://localhost:5173/bbs.html`
* **测试白名单账号**（首次启动自动初始化，可开普通窗口 + 无痕窗口测双人联机）：
  * 管理员：`10001` / `chitosei10001`
  * 测试好友 A：`10002` / `chitosei10002`
  * 测试好友 B：`10003` / `chitosei10003`

---

## 常用构建与工具命令

```powershell
# 打包 Windows 离线桌面客户端（生成 app/client/src-tauri/target/release/chitosei-campus.exe）
cd app
npm run build:desktop:exe

# 重新导出最新 Figma UI 设计套件（输出至 app/figma-export/）
node app/tools/export_figma_ui.mjs

# 修改 Blender 校园模型后：重建 .blend -> 导出 campus.glb/meta -> Cycles GPU 烘焙光场
D:\Blender5.3\blender.exe --background --python-exit-code 1 --python 模型制作\blender_campus\run_in_blender.py
D:\Blender5.3\blender.exe --background --python-exit-code 1 --python app\tools\export_campus_phase1.py
D:\Blender5.3\blender.exe --background --python-exit-code 1 --python app\tools\bake_campus_lightmaps.py

# 打包发给朋友的轻量源码压缩包（输出至 dist_share/）
powershell -ExecutionPolicy Bypass -File app/tools/package_for_share.ps1
```

---

## 2F 放送室 · Cloudflare R2 广播专辑导入指南

2F 放送室已移除早期测试用的内置合成曲，改为直接流式播放托管在 **Cloudflare R2** 的真实音频专辑（`.mp3` / `.m4a` / `.ogg` / `.opus`），具备 **零出站流量费、全服播放进度同步、后续新增曲目无需重打包客户端** 等优点。

### 第一步：准备 Cloudflare R2 存储桶与公开访问
1. 登录 Cloudflare 控制台 → **R2 Object Storage** → 新建存储桶（例如 `chitosei-radio`）。
2. 在存储桶 **Settings → Public Access** 中绑定自定义域名（推荐，如 `https://music.qingfengyunzhu.date`）或开启 `r2.dev` 公开地址。
3. 在存储桶 **Settings → CORS Policy** 中添加以下规则（确保桌面端与网页端均可跨域播放）：
   ```json
   [
     {
       "AllowedOrigins": ["*"],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["Content-Length", "Content-Range", "Accept-Ranges"],
       "MaxAgeSeconds": 86400
     }
   ]
   ```
4. 将专辑音频文件上传到存储桶（例如 `album01/01_track.mp3`、`album01/02_track.mp3` ...）。

### 第二步：在服务端配置环境变量
在 `app/server/.env` 中配置 R2 公开域名（参考 `app/server/.env.example`）：
```env
RADIO_R2_PUBLIC_URL=https://music.qingfengyunzhu.date
# 可选：若使用歌单 JSON 批量导入（默认自动读取 ${RADIO_R2_PUBLIC_URL}/tracks.json）
RADIO_MANIFEST_URL=https://music.qingfengyunzhu.date/tracks.json
```

### 第三步：导入整张专辑或随时新增单曲（两种方式可混用）

* **方式 A：整张专辑批量导入（推荐首次上传十几首歌时使用）**
  1. 参考模板 `app/server/radio-tracks.example.json` 编写 `tracks.json` 并上传到 R2 根目录：
     ```json
     {
       "album": "千岁樱学园精选辑",
       "tracks": [
         {
           "id": "alb01_01",
           "title": "01. 曲目名称",
           "artist": "艺术家",
           "album": "千岁樱学园精选辑",
           "audioUrl": "album01/01_track.mp3",
           "durationSec": 215
         }
       ]
     }
     ```
     > `audioUrl` 可写相对路径（自动拼接 `RADIO_R2_PUBLIC_URL`）或完整 `https://...` 直链。
  2. 重启服务端会自动拉取；后续更新 R2 中的 `tracks.json` 后，管理员只需在游戏内走到 **2F 放送室** 按 `E`，点击右上角 **「同步 R2 歌单」** 即可全服即时刷新。

* **方式 B：游戏内随时单首加歌 / 删歌**
  * 使用管理员账号进入 **2F 放送室** 按 `E`，点击 **「+ 添加曲目」**，填写曲名、艺术家、专辑名与该曲目的 R2 公开直链（或相对路径）保存即可；新歌会立即持久化到服务端 SQLite 并实时广播给全服在线好友。
