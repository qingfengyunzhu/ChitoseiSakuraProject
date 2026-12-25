# 「千岁樱学园」生产环境部署与运维指南（DEPLOY）

本文档专门介绍 **如何从零部署服务端、配置 Cloudflare R2（广播专辑 + 安装包分发）、打包 Windows/Android 客户端以及日常升级与备份运维**。
- 项目功能与技术构成 → 见 [README.md](./README.md)
- 参与代码开发与 3D 管线 → 见 [HANDOFF.md](./HANDOFF.md)

---

## 一、服务器选型与网络架构建议

### 1. 推荐 VPS 配置（10–30 人熟人圈）
所有 3D 校园模型、45 名角色 GLB 与烘焙光场贴图均离线内置在客户端中；后端为单进程 `Node.js 24 + ws + node:sqlite（WAL）`，常驻内存 **< 120 MB**，单人实时联机仅消耗 ~2–3 KB/s。

| 资源项 | 最低可用（≤ 10 人） | 推荐配置（10–30 人） | 说明 |
| :--- | :--- | :--- | :--- |
| **CPU** | 1 vCPU | **1–2 vCPU** | 单进程 Node + SQLite，日常 CPU < 5% |
| **内存** | 1 GB（建议加 1G Swap） | **2 GB** | 在服务器执行 `vite build` 需预留 ≥ 1 GB 可用内存 |
| **磁盘** | 10 GB SSD | **20–40 GB NVMe/SSD** | 留足 BBS 私有图床（WebP）与每日备份空间 |
| **系统** | Debian 12 / Ubuntu 22.04 | **Debian 12 / Ubuntu 24.04 LTS** | 官方纯净镜像 |

### 2. 域名规划与海外线路优化
建议将域名 DNS 托管至 Cloudflare，按职责拆分：
- **主站与联机后端**：`https://chitoseicampus.qingfengyunzhu.date`（替换为你的自有域名，A 记录指向 VPS 公网 IP）。
  - **橙色云朵（Cloudflare 代理，推荐默认）**：隐藏源站 IP、边缘缓存门户静态文件；务必在 Cloudflare 控制台开启 **SSL/TLS → Full (strict)** 与 **Network → WebSockets**。
  - **灰色云朵（直连源站）**：如部分地区晚高峰直连更稳，可直接在 DNS 面板切为灰云，零代码改动。
- **客户端安装包下载桶（Cloudflare R2）**：如 `https://dl.yourdomain.com`，免流量费且避免国内直连海外小鸡下载几十 MB 安装包过慢。
- **2F 放送室专辑音频桶（Cloudflare R2）**：如 `https://music.yourdomain.com`，支持随时增删专辑/曲目而无需重打包客户端。

---

## 二、服务端部署步骤（Debian 12 / Ubuntu 24.04）

> 下方命令默认以 `root` 执行（纯净 VPS 通常直接为 root 登录）；如使用普通账号，请先 `sudo -i` 或按需加 `sudo`。

### 1. 系统初始化与防火墙
```bash
apt update && apt upgrade -y
apt install -y git curl nano ufw ca-certificates gnupg

# 若内存 ≤ 1GB，添加 1GB Swap 防止前端构建 OOM
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile
  mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# 仅开放 22 / 80 / 443，禁止直接对外暴露 3100
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
```

### 2. 安装 Node.js 24 LTS（必需 `>= 22.13`）
```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt install -y nodejs
node -v   # 确认 v24.x.x
```

### 3. 拉取代码并构建门户静态产物
```bash
mkdir -p /opt/chitosei-campus
git clone <你的仓库地址> /opt/chitosei-campus
cd /opt/chitosei-campus/app

npm run install:all
npm run build:client
```
构建产物位于 `app/client/dist/`，Node 后端访问 `/` 时会自动托管门户入口 `bbs.html` 并附带 `X-Robots-Tag: noindex, nofollow` 防爬虫头。

### 4. 配置生产 `.env` 与正式白名单
```bash
cd /opt/chitosei-campus/app/server
cp .env.example .env
nano .env
```

推荐生产配置如下（后端启动自动读取 `app/server/.env`）：
```env
HOST=127.0.0.1
PORT=3100

# 走 HTTPS 生产域名时务必设为 1，启用 Secure Cookie
COOKIE_SECURE=1

# 可选：自定义持久化目录（默认在 app/server/data/）
# CAMPUS_DB_PATH=/var/lib/chitosei/campus.db
# CAMPUS_UPLOADS_DIR=/var/lib/chitosei/uploads

# 2F 放送室 · Cloudflare R2 专辑音频地址
RADIO_R2_PUBLIC_URL=https://music.yourdomain.com
RADIO_MANIFEST_URL=https://music.yourdomain.com/tracks.json

# 门户「VR 校园」页客户端高速下载链接（指向 R2 或 GitHub Release）
CLIENT_VERSION=v0.4.0
CLIENT_UPDATED_AT=2026-12-26
CLIENT_DOWNLOAD_WIN_URL=https://dl.yourdomain.com/chitosei-campus-win-x64.exe
CLIENT_DOWNLOAD_ANDROID_URL=https://dl.yourdomain.com/chitosei-campus-android.apk
```

创建正式白名单（**切勿使用示例里的 `10001/10002/10003` 上线**）：
```bash
cp whitelist.example.json whitelist.json
nano whitelist.json
```
> 建议先在 `whitelist.json` 里配置你自己的管理员账号，上线后直接在网页门户 **「控制台」** 中可视化新增成员、绑定角色与配置定时校友 NPC。

快速自检一次：
```bash
node src/index.mjs
# 看到 Listening on http://127.0.0.1:3100 后按 Ctrl+C 结束
```

### 5. 配置 systemd 守护进程
```bash
cat <<'EOF' > /etc/systemd/system/chitosei-campus.service
[Unit]
Description=Chitosei Campus 3D Multiplayer & Portal Server
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/chitosei-campus/app/server
ExecStart=/usr/bin/node /opt/chitosei-campus/app/server/src/index.mjs
Restart=always
RestartSec=3
Environment=NODE_ENV=production
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now chitosei-campus
systemctl status chitosei-campus
```

### 6. 配置反向代理与自动 HTTPS

**方案 A：Caddy（推荐，自动申请与续期证书、原生支持 WebSocket）**
```bash
apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy
```
写入 `/etc/caddy/Caddyfile`：
```caddy
chitoseicampus.qingfengyunzhu.date {
    encode zstd gzip
    request_body {
        max_size 25MB
    }
    reverse_proxy 127.0.0.1:3100
}
```
```bash
systemctl reload caddy
```

**方案 B：Nginx（若服务器已安装 Nginx）**
```nginx
server {
    listen 443 ssl http2;
    server_name chitoseicampus.qingfengyunzhu.date;

    ssl_certificate     /etc/letsencrypt/live/chitoseicampus.qingfengyunzhu.date/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/chitoseicampus.qingfengyunzhu.date/privkey.pem;
    client_max_body_size 25M;

    location /ws {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

    location / {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 三、Cloudflare R2 配置（2F 放送室专辑 & 安装包下载）

### 1. 创建存储桶与 CORS 策略
1. 登录 Cloudflare → **R2 Object Storage** → 创建存储桶（例如 `chitosei-radio` 与 `chitosei-dl`，也可共用单桶）。
2. 在 **Settings → Public Access** 绑定自定义域名（推荐）或开启 `r2.dev` 公开地址。
3. 在广播音频桶 **Settings → CORS Policy** 中配置以下规则，确保桌面端、Android 与网页端均可跨域流式播放：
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

### 2. 批量导入专辑或游戏内单首加歌
- **批量导入（推荐）**：上传 `.mp3/.m4a/.ogg/.opus` 文件到 R2，参考 [app/server/radio-tracks.example.json](./app/server/radio-tracks.example.json) 在桶根目录放置 `tracks.json`：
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
  > `audioUrl` 支持相对路径（自动拼接 `RADIO_R2_PUBLIC_URL`）或完整 `https://...` 直链。更新 `tracks.json` 后，管理员在游戏内 **2F 放送室** 按 `E` 点击 **「同步 R2」** 即可全服刷新专辑书架。
- **单首加歌 / 删歌**：管理员直接在 2F 放送室点 **「+ 曲目」** 即可实时持久化并广播至全服，无需重启服务或重打包客户端。

---

## 四、打包并分发 Windows / Android 客户端

客户端默认通过构建变量 `VITE_DEFAULT_SERVER_URL` 固化线上服务器地址（默认 `https://chitoseicampus.qingfengyunzhu.date`），朋友安装后打开即可登录，无需手动填写服务器地址。

### 方式 A：GitHub Actions 云端一键打包（推荐，同时产出 Windows + Android）
1. 在仓库 **Settings → Secrets and variables → Actions → Variables** 配置 `VITE_DEFAULT_SERVER_URL`（如需覆盖默认域名）。
2. 进入 **Actions → Build Desktop & Android Clients → Run workflow**，选择 `platform = all`（Android 架构推荐真机 `aarch64`），工作流会自动执行 `scripts/patch-android-manifest.mjs` 锁定 Android 横屏并完成 APK 签名。
3. 推送 `v*` 标签（如 `git tag v0.4.0 && git push origin v0.4.0`）将自动构建并创建 GitHub Release。

### 方式 B：本地 Windows 打包便携 `.exe`
```powershell
cd app/client
$env:VITE_DEFAULT_SERVER_URL = "https://chitoseicampus.qingfengyunzhu.date"
npm run tauri:build:exe
# 产物：app/client/src-tauri/target/release/chitosei-campus.exe
```

将 `.exe` 与 `.apk` 上传到 Cloudflare R2 下载桶，并把直链更新到服务器 `app/server/.env` 的 `CLIENT_DOWNLOAD_WIN_URL` / `CLIENT_DOWNLOAD_ANDROID_URL`，重启服务后朋友即可在门户 **「VR 校园」** 页面直接下载。

---

## 五、版本升级、每日备份与故障排查

### 1. 日常版本升级（零停机式平滑迁移）
所有新增 SQLite 表/列均做了向后兼容自动迁移，**升级时切勿删除 `campus.db`**：
```bash
cd /opt/chitosei-campus
git pull
cd app
npm run install:all
npm run build:client
systemctl restart chitosei-campus
journalctl -u chitosei-campus -n 40 --no-pager
```

### 2. SQLite WAL 一致性每日自动备份（保留 14 天）
```bash
mkdir -p /opt/chitosei-backups
cat << 'EOF' > /opt/chitosei-backups/backup.sh
#!/usr/bin/env bash
set -e
STAMP=$(date +%Y%m%d_%H%M)
DEST="/opt/chitosei-backups/$STAMP"
mkdir -p "$DEST"

node -e '
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync("/opt/chitosei-campus/app/server/data/campus.db");
db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
db.close();
'
cp /opt/chitosei-campus/app/server/data/campus.db "$DEST/campus.db"
if [ -d /opt/chitosei-campus/app/server/data/uploads ]; then
  tar -czf "$DEST/uploads.tar.gz" -C /opt/chitosei-campus/app/server/data uploads
fi

find /opt/chitosei-backups -maxdepth 1 -mindepth 1 -type d -mtime +14 -exec rm -rf {} +
EOF
chmod +x /opt/chitosei-backups/backup.sh
(crontab -l 2>/dev/null; echo "0 4 * * * /opt/chitosei-backups/backup.sh") | crontab -
```

### 3. 命令行白名单应急管理与常见问题
```bash
cd /opt/chitosei-campus/app/server
npm run admin -- list
npm run admin -- add <QQ号> <昵称> <初始密码> [admin|member]
npm run admin -- reset-password <QQ号> <新密码>
npm run admin -- unbind <QQ号>
```

| 现象 | 排查重点 |
| :--- | :--- |
| 登录成功但进不了 3D 校园或实时同步断开 | 检查反代是否放行 `/ws` 的 `Upgrade`/`Connection` 头，以及 Cloudflare **Network → WebSockets** 是否开启 |
| 网页门户刷新后掉登录 | 确认使用 HTTPS 访问且 `.env` 中 `COOKIE_SECURE=1`（本地 HTTP 测试才设为 `0`） |
| 2F 放送室音频无法播放 | 检查 R2 桶是否开启公开访问并配置了允许 `GET / HEAD` 的 CORS 策略 |
| 客户端静态资源未更新 | 确认已重新执行 `npm run build:client` 并重启 `chitosei-campus` 服务 |
