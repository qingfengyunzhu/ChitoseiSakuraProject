# 「千岁樱学园」熟人联机 3D 校园互动项目

面向熟人小圈子（10–30 人）的 **第一人称 3D 校园轻社交沙盒 + 校内 BBS 社区**。
使用 **Tauri v2 + Three.js + Node.js (SQLite + WebSocket)** 构建，角色采用 **YSM 方块人二次元风格**，UI 当前基于 **Japan Blues**（tweakcn）极简主题。

> 👋 **如果你是接手继续开发的朋友，请先阅读 [开发者交接指南（docs/HANDOFF.md）](./docs/HANDOFF.md)！**

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

---

## 仓库目录总览

| 目录 / 文件 | 用途说明 | 分享开发是否必需 |
| :--- | :--- | :---: |
| **`app/`** | **核心可运行游戏客户端、联机/BBS 后端、Figma UI 导出包与工具脚本**（100% 自包含，含已导出的 3D 校园与 44 名 YSM 角色 `.glb`） | ✅ **核心必需** |
| **`docs/HANDOFF.md`** | 面向协作开发者的完整交接文档（架构、接口、代码导览、下一步重构需求） | ✅ **核心必需** |
| **`游戏策划案_完善版.md`** | 项目整体策划案（含 Phase 1–4 规划与已完成状态） | ✅ **推荐阅读** |
| **`app/figma-export/`** | Figma 可编辑 UI 套件（分层 SVG、Design Tokens JSON、HTML 画板）及新一轮 UI 需求 **`opinion.txt`** | ✅ **前端/UI 必看** |
| **`素材/`** | 官方原始视觉素材（校徽、白/绀校名、学生证正/背面及 PSD/AI 源文件） | 🔶 修改美术时需 |
| **`blender_campus/`** | Blender 5.3 校园建筑程序化建模工程（含 1F–3F 建筑与家具脚本） | 🔶 改建筑模型时需 |
| **`ysm_characters/`** | Blender 5.3 YSM 44 角色建模与动画导出工程 | 🔶 改角色模型时需 |
| `地图_1F/2F/3F.png` | 校园三层平面图原图（供 `blender_campus` 解析） | 🔶 改建筑模型时需 |
| `立绘/`、`参考模型/` | 角色立绘与建模参考图 | ⚪ 仅美术参考 |
| `blender_characters/`、`ysm_prototype/`、`YSM-Wiki-Issues/` | 早期精细 3D 模型管线与 YSM 参考资料（当前游戏已切换至 `ysm_characters`） | ⚪ 历史归档 |

---

## 3 分钟本地跑起来

**环境要求**：Node.js `>= 22.13`（推荐 Node.js `24+`，使用内置 `node:sqlite` 零编译依赖）；如需打包 Windows `.exe` 桌面端则额外安装 [Rust (`rustup`)](https://rustup.rs/)。

```powershell
# 1. 安装前后端依赖（在 app/ 目录一键安装）
cd app
npm run install:all

# 2. 终端 1：启动联机 & BBS 后端（端口 3100）
npm run dev:server

# 3. 终端 2：启动 3D 校园客户端 & 网页版 BBS（端口 5173）
npm run dev:client
```

* **3D 校园客户端**：`http://localhost:5173`
* **独立网页版 BBS**：`http://localhost:5173/bbs.html`（生产环境由后端直接托管于 `/` 或 `/bbs`）
* **测试白名单账号**（首次启动自动初始化，可开普通窗口 + 无痕窗口测双人联机）：
  * 管理员：`10001` / `chitosei10001`
  * 测试好友 A：`10002` / `chitosei10002`
  * 测试好友 B：`10003` / `chitosei10003`

---

## 打包发给朋友（生成干净的轻量源码压缩包）

在仓库根目录运行：
```powershell
# 仅打包 app/ + 文档（剔除 node_modules、1.4GB Rust target 与本地测试库，仅 ~25MB！）
powershell -ExecutionPolicy Bypass -File app/tools/package_for_share.ps1

# 如朋友还需要改 3D 模型或校徽素材，可加参数一并打包源工程：
powershell -ExecutionPolicy Bypass -File app/tools/package_for_share.ps1 -IncludeSources
```
生成的压缩包位于 `dist_share/` 目录。
