# 青少年心理监护对话查询系统

## 项目简介

本系统是一个基于 Node.js 的青少年心理监护对话查询平台，主要用于从小智平台自动获取智能体（Agent）的聊天记录，并通过 LLM（大语言模型）进行心理危机分析，识别是否存在心理危机迹象。

### 核心功能

- **自动登录**：使用 Puppeteer 自动登录小智平台，保存会话信息
- **聊天记录提取**：批量获取所有智能体的聊天记录，支持单个智能体提取
- **LLM 心理分析**：调用硅基流动 API，对聊天记录进行心理危机评估
- **Web 管理界面**：提供友好的网页操作界面
- **数据持久化**：使用 SQLite 数据库存储聊天记录和分析结果

---

## 技术栈

| 类别 | 技术 |
|------|------|
| **后端框架** | Node.js + Express |
| **浏览器自动化** | Puppeteer |
| **数据库** | SQLite (better-sqlite3) |
| **LLM API** | 硅基流动 (SiliconFlow) |
| **HTTP 客户端** | Axios |
| **配置管理** | dotenv |
| **前端** | 原生 HTML/CSS/JavaScript |

---

## 环境要求

| 依赖 | 最低版本 |
|------|----------|
| Node.js | v14 或更高版本 |
| npm | 随 Node.js 一起安装 |
| 操作系统 | Windows / macOS / Linux |

> **注意**：Puppeteer 需要下载 Chromium 浏览器，请确保网络通畅。

---

## 快速开始（通用）

### 步骤 1：安装依赖

```bash
npm install
```

> **国内用户加速提示**：
> ```bash
> # Windows (PowerShell)
> $env:PUPPETEER_DOWNLOAD_HOST="https://npmmirror.com/mirrors"
> npm install
>
> # macOS/Linux
> export PUPPETEER_DOWNLOAD_HOST=https://npmmirror.com/mirrors
> npm install
> ```

### 步骤 2：配置环境变量

```bash
# 复制模板
cp .env.example .env

# 编辑文件，填入你的配置
# SILICONFLOW_API_KEY=你的硅基流动API密钥
# XIAOZHI_USERNAME=你的小智平台用户名
# XIAOZHI_PASSWORD=你的小智平台密码
```

#### 配置说明

| 环境变量 | 说明 | 获取方式 |
|----------|------|----------|
| `SILICONFLOW_API_KEY` | 硅基流动 API 密钥 | 访问 [cloud.siliconflow.cn](https://cloud.siliconflow.cn/) 注册获取 |
| `XIAOZHI_USERNAME` | 小智平台登录用户名 | 小智平台账号 |
| `XIAOZHI_PASSWORD` | 小智平台登录密码 | 小智平台密码 |
| `SERVER_PORT` | 服务器端口（默认 3000） | 可选修改 |
| `PSYCHOLOGY_MODEL` | 心理分析模型（默认 Qwen/Qwen3.5-9B） | 可选修改 |

### 步骤 3：启动系统

```bash
npm start
```

启动成功后访问：**http://localhost:3000**

---

## Linux 部署指南

### 一键部署（推荐）

将项目文件上传到 Linux 服务器后，在项目根目录执行：

```bash
# 1. 赋予脚本执行权限
chmod +x install.sh start.sh

# 2. 运行一键安装脚本
bash install.sh

# 3. 编辑配置文件
nano .env

# 4. 启动系统
bash start.sh
```

### 手动部署

#### 步骤 1：安装 Node.js

**方式一：使用 nvm（推荐）**

```bash
# 安装 nvm
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
source ~/.bashrc   # 或 source ~/.zshrc

# 安装 Node.js LTS 版本
nvm install 18
nvm use 18

# 验证安装
node -v
npm -v
```

**方式二：使用系统包管理器**

```bash
# Ubuntu/Debian
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# CentOS/RHEL
curl -fsSL https://rpm.nodesource.com/setup_18.x | sudo bash -
sudo yum install -y nodejs

# Fedora
sudo dnf install -y nodejs
```

#### 步骤 2：安装系统依赖（Puppeteer 必需）

Puppeteer 需要在 Linux 上安装 Chromium 运行所需的系统库：

```bash
# Ubuntu/Debian
sudo apt-get update
sudo apt-get install -y \
    wget gnupg ca-certificates \
    fonts-liberation \
    libappindicator3-1 \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libgbm1 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libx11-xcb1 \
    libxcomposite1 \
    libxdamage1 \
    libxrandr2 \
    xdg-utils \
    libu2f-udev \
    libvulkan1 \
    libxshmfence1

# CentOS/RHEL
sudo yum install -y \
    atk cups-libs gtk3 \
    libXcomposite libXcursor libXdamage \
    libXext libXi libXrandr \
    libXScrnSaver libXtst \
    pango nspr nss \
    libdrm libgbm libxshmfence

# Fedora
sudo dnf install -y \
    atk cups-libs gtk3 \
    libXcomposite libXcursor libXdamage \
    libXext libXi libXrandr \
    libXScrnSaver libXtst \
    pango nspr nss \
    libdrm libgbm libxshmfence
```

#### 步骤 3：安装项目依赖

```bash
# 国内服务器推荐使用淘宝镜像
export PUPPETEER_DOWNLOAD_HOST=https://npmmirror.com/mirrors
npm config set registry https://registry.npmmirror.com

# 安装依赖
npm install
```

#### 步骤 4：配置环境变量

```bash
cp .env.example .env
nano .env

# 填入以下必要配置：
# SILICONFLOW_API_KEY=你的硅基流动API密钥
# XIAOZHI_USERNAME=你的小智平台用户名
# XIAOZHI_PASSWORD=你的小智平台密码
```

#### 步骤 5：创建必要目录

```bash
mkdir -p session data/analysis
```

#### 步骤 6：启动系统

**方式一：前台运行（调试用）**

```bash
npm start
# 按 Ctrl+C 停止
```

**方式二：后台运行（简单）**

```bash
nohup npm start > system.log 2>&1 &

# 查看进程
ps aux | grep server.js

# 查看日志
tail -f system.log

# 停止服务
kill $(ps aux | grep 'server.js' | grep -v grep | awk '{print $2}')
```

**方式三：使用 PM2 管理（推荐生产环境）**

```bash
# 安装 PM2
npm install -g pm2

# 启动服务
pm2 start server.js --name xiaozhi-dialog

# 保存进程列表（开机自启）
pm2 save
pm2 startup

# 常用命令
pm2 status              # 查看状态
pm2 logs xiaozhi-dialog # 查看日志
pm2 stop xiaozhi-dialog # 停止
pm2 restart xiaozhi-dialog # 重启
pm2 delete xiaozhi-dialog  # 删除进程
```

#### 步骤 7：配置防火墙（如需要）

```bash
# 开放端口（以 3000 为例）

# Ubuntu/Debian (ufw)
sudo ufw allow 3000/tcp

# CentOS/RHEL (firewalld)
sudo firewall-cmd --zone=public --add-port=3000/tcp --permanent
sudo firewall-cmd --reload

# 或直接使用 iptables
sudo iptables -A INPUT -p tcp --dport 3000 -j ACCEPT
```

#### 步骤 8：配置 Nginx 反向代理（可选）

如果需要通过域名访问，可以使用 Nginx 做反向代理：

```bash
# 安装 Nginx
sudo apt-get install -y nginx   # Ubuntu/Debian
sudo yum install -y nginx       # CentOS/RHEL

# 配置反向代理
sudo nano /etc/nginx/sites-available/xiaozhi-dialog
```

写入以下配置：

```nginx
server {
    listen 80;
    server_name your-domain.com;  # 替换为你的域名或 IP

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

```bash
# 启用配置
sudo ln -s /etc/nginx/sites-available/xiaozhi-dialog /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

---

## 使用流程

系统提供以下 5 个核心步骤，按顺序操作即可完成心理监护对话分析：

### 第一步：手动登录（保存会话）

点击「1. 手动登录（保存会话）」按钮，系统会：

1. 自动打开 Chromium 浏览器
2. 访问小智平台登录页面
3. 使用 `.env` 中的凭据自动填写用户名和密码
4. 等待用户手动输入验证码并点击登录
5. 登录成功后，自动保存 cookies 和 localStorage 到 `session/session.json`

> **注意**：首次使用或会话过期时需要重新登录。

### 第二步：获取聊天记录

点击「2. 获取聊天记录」按钮，系统会：

1. 自动打开浏览器，恢复已保存的会话
2. 访问智能体列表页面
3. 遍历所有智能体，逐个获取聊天记录
4. 将聊天记录保存到 `data/` 目录下的 `agent*_latest.json` 文件中
5. 同时将数据存入 SQLite 数据库（`data/xiaozhi.db`）

> **提示**：智能体数量较多时可能需要几分钟，请耐心等待。

### 第三步：选择并分析聊天记录

在「选择聊天记录文件」下拉菜单中选择要分析的文件，然后点击「3. 分析聊天记录」按钮，系统会：

1. 读取选中的聊天记录文件
2. 逐条调用 LLM API 进行心理危机分析
3. 将分析结果保存到 `data/analysis/` 目录

> **注意**：此功能需要正确配置 `SILICONFLOW_API_KEY`，否则会分析失败。

### 第四步：查看聊天数据

在「选择聊天记录文件」下拉菜单中选择文件，然后点击「4. 查看聊天数据」按钮，可以在网页上查看原始聊天内容。

### 第五步：查看分析结果

在「选择分析结果文件」下拉菜单中选择文件，然后点击「5. 查看分析结果」按钮，可以查看 LLM 的心理危机分析报告。

---

## 命令行使用（高级）

除了 Web 界面，也可以通过命令行直接操作：

```bash
# 手动登录
npm run login

# 获取聊天记录
npm run get-chats

# 分析聊天记录（使用最新文件）
npm run process-chats

# 分析指定的聊天记录文件
node process-chats.js "agent1_latest.json"
```

---

## 目录结构

```
xiaozhidialog2.0/
├── app.js                      # Express Web 服务器（主入口）
├── manual-login.js             # 手动登录脚本
├── get-chats.js                # 聊天记录获取脚本
├── process-chats.js            # LLM 分析脚本
├── package.json                # 项目配置和依赖
├── .env                        # 环境变量配置
├── .env.example                # 配置模板
├── install.sh                  # Linux 一键安装脚本
├── start.sh                    # Linux 启动脚本
├── session/                    # 会话数据目录
│   └── session.json            # 登录会话信息（cookies + localStorage）
├── data/                       # 数据目录
│   ├── xiaozhi.db              # SQLite 数据库
│   ├── agent*_latest.json      # 各智能体的聊天记录
│   └── analysis/               # 分析结果目录
│       └── analysis-*.json     # 分析报告文件
├── database/                   # 数据库相关模块
│   ├── init.js                 # 数据库初始化
│   ├── chat-dao.js             # 聊天记录数据访问层
│   └── agent-dao.js            # 智能体数据访问层
└── public/                     # 前端静态资源
    └── index.html              # 前端页面
```

---

## API 接口

| 接口 | 方法 | 说明 |
|------|------|------|
| `/` | GET | 主页面 |
| `/api/login` | POST | 执行手动登录 |
| `/api/get-chats` | POST | 获取聊天记录 |
| `/api/process-chats` | POST | 分析聊天记录 |
| `/api/get-data-files` | GET | 获取聊天记录文件列表 |
| `/api/get-analysis-files` | GET | 获取分析结果文件列表 |
| `/api/view-data` | GET | 查看指定聊天记录 |
| `/api/view-analysis` | GET | 查看指定分析结果 |
| `/api/status` | GET | 检查系统状态 |

---

## 常见问题

### Linux 特有

#### 1. Puppeteer 无法启动 Chromium

**错误信息**：`error while loading shared libraries: libX11-xcb.so.1`

**解决方法**：安装缺失的系统依赖库（见「手动部署 - 步骤 2」）。

#### 2. 以 root 用户运行 Puppeteer 报错

**错误信息**：`Running as root without --no-sandbox is not supported`

**解决方法**：确保代码中已配置 `--no-sandbox` 参数（本项目已默认配置）。

#### 3. 服务器没有图形界面

Puppeteer 在无头模式下运行，不需要图形界面。但如果需要调试，可以安装 Xvfb：

```bash
sudo apt-get install -y xvfb
Xvfb :99 -screen 0 1024x768x24 &
export DISPLAY=:99
```

### 通用问题

#### 4. Puppeteer 安装失败

**原因**：网络问题导致 Chromium 下载失败

**解决方法**：使用国内镜像（见「步骤 1」中的加速提示）或手动下载 Chromium 后配置路径。

#### 5. 登录失败或会话过期

**原因**：小智平台更新了登录机制或会话超时

**解决方法**：重新点击「手动登录」按钮，重新保存会话。

#### 6. LLM 分析失败

**原因**：API Key 无效或额度不足

**解决方法**：检查 `.env` 中的 `SILICONFLOW_API_KEY` 是否正确，并前往 [硅基流动控制台](https://cloud.siliconflow.cn/) 查看额度。

#### 7. 端口被占用

**原因**：端口已被其他程序占用

**解决方法**：修改 `.env` 中的 `SERVER_PORT` 为其他端口（如 3001），并修改 `app.js` 中的 `port` 变量。

---

## 安全注意事项

1. **妥善保管 `.env` 文件**：不要将其提交到版本控制系统
2. **定期更新会话**：会话信息包含 cookies，建议定期重新登录
3. **保护分析数据**：聊天记录包含敏感心理信息，请注意数据安全

---

## License

ISC
