# 「千岁樱学园」生产环境部署指南（德国建站机 + 域名 + Cloudflare R2）

本指南面向 **德国无国内线路优化建站机（Ubuntu / Debian VPS）+ 自有域名 + 熟人小圈子（10–30 人）** 的实际生产场景，涵盖服务器选型、线路与延迟应对策略、完整部署步骤、客户端分发与日常运维备份。

---

## 一、服务器配置与架构选型

### 1. 为什么这个项目极其省服务器配置？
本项目在架构设计上已经专门为 **海外低配小鸡** 做了极致减负：
- **所有 3D 资产离线内置在客户端内**：校园 `campus.glb`、45 个 YSM 角色模型、烘焙光场贴图、字体均直接打包在 Windows `.exe` / Android `.apk` 中，**进入 3D 校园不消耗服务器任何资产带宽**。
- **极简零重依赖后端**：后端为单进程 `Node.js 24 + ws + 内置 node:sqlite（WAL 模式）`，无需 MySQL/Redis/MongoDB，常驻内存 **< 120 MB**。
- **极低联机带宽**：每位在线玩家仅通过 WebSocket 每秒同步约 15 帧轻量 JSON 位置/动作包（单人约 2–3 KB/s）；30 人满员同屏总带宽也仅需 **~1–2 Mbps**。
- **大文件全部旁路到 Cloudflare R2**：客户端安装包（`.exe` / `.apk`）与 2F 放送室专辑音频托管在 **Cloudflare R2（零出站流量费 + 全球边缘节点）**，完全不压榨德国小鸡的窄带宽或高延迟线路。

### 2. 推荐服务器配置（10–30 人熟人圈）

| 项目 | 最低可用（10 人以内） | 推荐稳妥配置（10–30 人） | 说明 |
| :--- | :--- | :--- | :--- |
| **CPU** | 1 vCPU | **1–2 vCPU** | Node.js 单进程 + SQLite，CPU 占用极低（通常 < 5%） |
| **内存 (RAM)** | 512 MB – 1 GB | **1–2 GB** | 后端常驻 ~80–120 MB；在机上跑一次 `vite build` 建议预留 ≥1 GB（或加 1 GB Swap） |
| **硬盘 (SSD)** | 10 GB | **20–40 GB NVMe/SSD** | 代码与依赖约 500 MB，其余全部留给 BBS 私有图床（前端已自动压缩 WebP）和备份 |
| **月流量 / 带宽** | 500 GB / 100 Mbps | **1 TB+ / 100 Mbps+** | 客户端下载和广播走 R2 后，VPS 每月实际流量通常只有几 GB |
| **操作系统** | Ubuntu 22.04 / 24.04 LTS 或 Debian 12 | **Debian 12 / Ubuntu 24.04 LTS** | 推荐官方纯净镜像 |

### 3. 德国无国内优化线路（高延迟/晚高峰丢包）如何保证体验？
德国直连国内电信/联通/移动的典型 RTT 在 **170–260ms**（晚高峰可能出现波动），但因为本游戏是 **轻社交探索 + 客户端本地预测 + 远端平滑插值**（非硬核竞技 FPS），200ms 左右延迟依然非常流畅。推荐采用以下组合策略：

1. **客户端下载 & 放送室专辑 → 必须放 Cloudflare R2**
   - 千万不要让朋友直接从德国 VPS 下载几十 MB 的 `.exe` / `.apk` 或音频文件，否则国内下载速度可能只有几十 KB/s。
   - 放到 Cloudflare R2 并绑定独立二级域名（如 `dl.yourdomain.com`、`music.yourdomain.com`），免流量费且国内通常能跑数 MB/s。
2. **主站门户 & WebSocket 联机（`campus.yourdomain.com`）→ 两种接入模式**
   - **方案 A：套 Cloudflare 代理（橙色云朵，推荐默认先试）**
     - 优点：隐藏德国机真实 IP、免费防 CC/扫描、网页静态资源（字体/立绘/CSS/JS，后端已自动下发 30 天 `Cache-Control`）直接从 Cloudflare 边缘缓存返回，网页秒开；Cloudflare 免费版原生支持 WebSocket（`wss://`）。
     - 注意：在 Cloudflare 控制台 → **Network** 确保开启 **WebSockets**；**SSL/TLS** 模式设为 **Full (strict)**（配合 Caddy/Nginx 的 HTTPS 证书）。
   - **方案 B：DNS 仅解析（灰色云朵，直连德国机）**
     - 如果部分朋友的运营商（例如部分联通/移动地区）在晚高峰直连德国反而比绕 Cloudflare 更稳，可改为灰色云朵直连（此时 Caddy/Nginx 自动申请 Let's Encrypt 证书直接提供 HTTPS/WSS）。
   - 两种方案只需在 Cloudflare DNS 面板一键点云朵即可切换，零代码改动。

---

## 二、部署前准备

1. **一台德国 VPS**（获取公网 IP 与 SSH 登录权限）。
2. **一个域名**（建议托管 DNS 到 Cloudflare），规划好子域名：
   - 主门户与联机后端：`campus.yourdomain.com`（A 记录指向德国机 IP）
   - 客户端下载桶（Cloudflare R2）：`dl.yourdomain.com`
   - 广播专辑桶（Cloudflare R2，可与下载桶共用或分桶）：`music.yourdomain.com`
3. **关闭搜索引擎收录**：后端已自动返回 `X-Robots-Tag: noindex, nofollow` 且 `robots.txt` 禁止爬虫，无需额外担心泄露。

---

## 三、服务器端完整部署流程（以 Ubuntu 24.04 / Debian 12 为例）

### 第 1 步：初始化系统与防火墙
SSH 登录德国服务器后执行：

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl ufw ca-certificates gnupg

# 若内存为 1GB，建议顺手加 1GB Swap 防止前端构建 OOM
if [ ! -f /swapfile ]; then
  sudo fallocate -l 1G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

# 仅放行 SSH (22)、HTTP (80)、HTTPS (443)，不要对外暴露 3100 端口
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
```

### 第 2 步：安装 Node.js 24 LTS（必需 `>= 22.13`，推荐 24+）
后端使用 Node.js 内置 `node:sqlite` 与 `process.loadEnvFile`，无需编译原生模块：

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # 确认输出 v24.x.x
```

### 第 3 步：拉取代码并构建网页门户前端
将代码部署到 `/opt/chitosei-campus`：

```bash
sudo mkdir -p /opt/chitosei-campus
sudo chown -R $USER:$USER /opt/chitosei-campus

git clone <你的仓库地址> /opt/chitosei-campus
cd /opt/chitosei-campus/app

# 1. 安装后端与前端依赖
npm run install:all

# 2. 构建网页门户静态产物（输出至 app/client/dist，Node 后端会自动托管 bbs.html）
npm run build:client
```

> **提示**：网页端访问 `https://campus.yourdomain.com/` 时，Node 后端会自动提供 `app/client/dist/bbs.html`（含极简登录墙、BBS、个人档案、通讯录私聊、客户端下载页、管理员控制台）。

### 第 4 步：配置生产环境变量（`.env`）与正式白名单

1. 复制环境变量模板并编辑：
```bash
cd /opt/chitosei-campus/app/server
cp .env.example .env
nano .env
```

填入你的生产配置（后端启动时会自动加载 `app/server/.env`）：
```env
# 仅监听本机回环，由 Caddy/Nginx 反向代理提供 HTTPS/WSS
HOST=127.0.0.1
PORT=3100

# 生产环境走 HTTPS，务必设为 1 以开启 Secure Cookie
COOKIE_SECURE=1

# 数据目录（可保持默认 app/server/data，也可指定独立挂载盘路径）
# CAMPUS_DB_PATH=/var/lib/chitosei/campus.db
# CAMPUS_UPLOADS_DIR=/var/lib/chitosei/uploads

# 2F 放送室 · Cloudflare R2 专辑配置（详见 README.md）
RADIO_R2_PUBLIC_URL=https://music.yourdomain.com
RADIO_MANIFEST_URL=https://music.yourdomain.com/tracks.json

# 网页门户「客户端下载」页外链（指向 Cloudflare R2 或 GitHub Release）
CLIENT_VERSION=v0.3.0
CLIENT_UPDATED_AT=2026-12-23
CLIENT_DOWNLOAD_WIN_URL=https://dl.yourdomain.com/chitosei-campus-v0.3.0-win-x64.exe
CLIENT_DOWNLOAD_ANDROID_URL=https://dl.yourdomain.com/chitosei-campus-v0.3.0-android.apk
```

2. 创建正式白名单 `whitelist.json`（**切勿使用默认的测试账号 `10001/10002/10003` 上线！**）：
```bash
cp whitelist.example.json whitelist.json
nano whitelist.json
```
把里面的测试账号替换成你自己的管理员账号和朋友们的真实 QQ 号/昵称/初始密码（也可先只填管理员账号，上线后直接在网页门户的「管理员控制台」可视化添加好友与分配角色）。

> 首次启动前确认 `app/server/data/` 下没有旧测试库，首次启动会自动根据 `whitelist.json` 初始化全新的 `campus.db`。

3. 测试启动一次确认无报错：
```bash
node src/index.mjs
# 看到服务正常监听 127.0.0.1:3100 后按 Ctrl+C 停止
```

### 第 5 步：配置 systemd 后台守护进程（开机自启 + 崩溃自动重启）

```bash
sudo tee /etc/systemd/system/chitosei-campus.service > /dev/null <<EOF
[Unit]
Description=Chitosei Campus 3D Multiplayer & Portal Server
After=network.target

[Service]
Type=simple
User=$USER
WorkingDirectory=/opt/chitosei-campus/app/server
ExecStart=/usr/bin/node /opt/chitosei-campus/app/server/src/index.mjs
Restart=always
RestartSec=3
Environment=NODE_ENV=production
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now chitosei-campus
sudo systemctl status chitosei-campus
```

查看实时日志：
```bash
journalctl -u chitosei-campus -f
```

### 第 6 步：配置反向代理与自动 HTTPS（推荐 Caddy，5 行搞定）

**方案 1：使用 Caddy（最省心，全自动申请/续期 HTTPS 证书 + 原生支持 WebSocket）**

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```

编辑 `/etc/caddy/Caddyfile`：
```caddy
campus.yourdomain.com {
    encode zstd gzip

    # 限制单次上传体积上限（防滥用，兼顾 BBS 多图上传）
    request_body {
        max_size 25MB
    }

    reverse_proxy 127.0.0.1:3100
}
```
重载生效：
```bash
sudo systemctl reload caddy
```

**方案 2：如果服务器已安装 Nginx（参考配置）**
```nginx
server {
    listen 443 ssl http2;
    server_name campus.yourdomain.com;

    ssl_certificate     /etc/letsencrypt/live/campus.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/campus.yourdomain.com/privkey.pem;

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

> **重要**：如果使用 Cloudflare 橙色云朵，记得在 Cloudflare 控制台开启 **SSL/TLS → Full (strict)**、**Network → WebSockets**。

---

## 四、打包并分发 Windows / Android 客户端给朋友

### 1. 打包默认指向你德国域名的客户端（朋友打开即连，无需手填地址）
客户端已支持通过构建环境变量 `VITE_DEFAULT_SERVER_URL` 固化默认服务器地址：

- **方式 A：使用 GitHub Actions 云端一键打包（推荐，同时产出 Windows `.exe` + Android `.apk`）**
  1. 在 GitHub 仓库 **Settings → Secrets and variables → Actions → Variables** 新增变量：
     - Name: `VITE_DEFAULT_SERVER_URL`
     - Value: `https://campus.yourdomain.com`
  2. 进入仓库 **Actions → Build Desktop & Android Clients → Run workflow**，选择 `all`（也可直接覆盖填 `server_url`），等待运行完成下载 `chitosei-campus-windows` 与 `chitosei-campus-android-apk`。
  3. 或者本地打 tag 推送自动发 Release：
     ```bash
     git tag v0.3.0 && git push origin v0.3.0
     ```

- **方式 B：在本地 Windows 打包 `.exe`**
  ```powershell
  cd app/client
  $env:VITE_DEFAULT_SERVER_URL = "https://campus.yourdomain.com"
  npm run tauri:build:exe
  ```
  产物位于 `app/client/src-tauri/target/release/chitosei-campus.exe`。

### 2. 上传安装包到 Cloudflare R2 并配置网页下载链接
1. 将打包好的 `chitosei-campus-v0.3.0-win-x64.exe` 和 `chitosei-campus-v0.3.0-android.apk` 上传到你的 Cloudflare R2 下载桶（如 `https://dl.yourdomain.com/...`）。
2. 将直链填入德国服务器 `app/server/.env` 中的 `CLIENT_DOWNLOAD_WIN_URL` 与 `CLIENT_DOWNLOAD_ANDROID_URL`，重启服务：
   ```bash
   sudo systemctl restart chitosei-campus
   ```
3. 朋友们访问 `https://campus.yourdomain.com` 登录后，即可在顶部 **「VR 校园」** 页面直接高速下载 Windows / Android 客户端并登录联机！

---

## 五、日常运维、更新与数据备份

### 1. 版本更新流程
```bash
cd /opt/chitosei-campus
git pull
cd app
npm run install:all
npm run build:client
sudo systemctl restart chitosei-campus
```

### 2. 定期备份数据库与图床（强烈建议加进 crontab）
因为数据库使用 SQLite WAL 模式，建议每日做一致性备份（避免直接拷贝时损坏 WAL）：

```bash
# 创建每日凌晨 4 点备份任务（保留最近 14 天）
mkdir -p /opt/chitosei-backups
cat << 'EOF' > /opt/chitosei-backups/backup.sh
#!/usr/bin/env bash
set -e
STAMP=$(date +%Y%m%d_%H%M)
DEST="/opt/chitosei-backups/$STAMP"
mkdir -p "$DEST"

# 使用 Node 内置 sqlite 做安全检查点后拷贝数据库与图床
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

# 清理 14 天前的旧备份
find /opt/chitosei-backups -maxdepth 1 -mindepth 1 -type d -mtime +14 -exec rm -rf {} +
EOF
chmod +x /opt/chitosei-backups/backup.sh

# 加入每天 04:00 定时任务
(crontab -l 2>/dev/null; echo "0 4 * * * /opt/chitosei-backups/backup.sh") | crontab -
```

### 3. 常见问题排查
- **客户端提示登录成功但进不去校园 / 实时同步断开**：检查反向代理是否放行了 `/ws` 的 `Upgrade` / `Connection` 头，以及 Cloudflare 是否开启了 **WebSockets**。
- **网页端刷新后掉登录**：确认已走 HTTPS 访问且 `.env` 中 `COOKIE_SECURE=1`；若临时用 HTTP 测试请设为 `COOKIE_SECURE=0`。
- **广播音频无法播放**：检查 R2 存储桶是否开启公开访问并配置了允许 `GET / HEAD` 的 CORS 策略（见 `README.md`）。
- **白名单命令行管理**（在 `app/server/` 下执行）：
  ```bash
  npm run admin -- list
  npm run admin -- add <QQ号> <昵称> <初始密码> [admin|member]
  npm run admin -- reset-password <QQ号> <新密码>
  npm run admin -- unbind <QQ号>
  ```
