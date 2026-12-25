# 「千岁樱学园」应用模块 (`app/`) 快速指南

本目录为 **100% 自包含可运行应用工程**（已内置导出的 `campus.glb`、45 名 YSM 角色 `.glb`、官方校徽/校名/学生证图片及 Figma UI 导出包），完整开发协作规则请参阅 [../HANDOFF.md](../HANDOFF.md)，生产部署请参阅 [../DEPLOY.md](../DEPLOY.md)。

## 快速启动
```powershell
# 1. 一键安装前后端依赖
npm run install:all

# 2. 启动后端（端口 3100）
npm run dev:server

# 3. 另开终端启动前端（端口 5173）
npm run dev:client
```

* 3D 校园客户端：`http://localhost:5173`
* 独立网页版 BBS：`http://localhost:5173/bbs.html`
* 测试白名单：`10001` / `chitosei10001`（管理员），`10002` / `chitosei10002`（成员），`10003` / `chitosei10003`（成员）。

## 常用脚本
* `npm run build:client`：前端 TypeScript 检查与生产构建
* `npm run build:desktop`：编译 Tauri v2 Windows 桌面安装包（需 Rust）
* `npm run build:desktop:exe`：快速编译免打包便携 `.exe`
* `npm run export:figma`：重新生成 `app/figma-export/` 中的 Figma 可编辑 UI 套件
