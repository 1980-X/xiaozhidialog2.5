#!/bin/bash

# ========================================
# 青少年心理监护对话查询系统 - Linux 一键安装脚本
# ========================================

set -e

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo "========================================"
echo "青少年心理监护对话查询系统 - Linux 安装"
echo "========================================"
echo ""

# 检测操作系统类型
if [ -f /etc/os-release ]; then
    . /etc/os-release
    OS=$NAME
    VERSION=$VERSION_ID
elif type lsb_release >/dev/null 2>&1; then
    OS=$(lsb_release -si)
    VERSION=$(lsb_release -sr)
else
    OS=$(uname -s)
    VERSION=$(uname -r)
fi

echo "检测到系统: $OS $VERSION"
echo ""

# 步骤 1: 检查并安装系统依赖
echo "[1/5] 检查系统依赖..."

install_system_deps() {
    echo "正在安装 Puppeteer 所需的系统依赖..."
    
    if command -v apt-get &> /dev/null; then
        # Debian/Ubuntu
        echo "使用 apt-get 安装依赖 (Debian/Ubuntu)..."
        sudo apt-get update
        sudo apt-get install -y \
            wget \
            gnupg \
            ca-certificates \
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
            libxshmfence1 \
            || echo "⚠️ 部分依赖安装失败，但可能不影响使用"
            
    elif command -v yum &> /dev/null; then
        # CentOS/RHEL
        echo "使用 yum 安装依赖 (CentOS/RHEL)..."
        sudo yum install -y \
            atk \
            cups-libs \
            gtk3 \
            libXcomposite \
            libXcursor \
            libXdamage \
            libXext \
            libXi \
            libXrandr \
            libXScrnSaver \
            libXtst \
            pango \
            nspr \
            nss \
            libdrm \
            libgbm \
            libxshmfence \
            || echo "⚠️ 部分依赖安装失败，但可能不影响使用"
            
    elif command -v dnf &> /dev/null; then
        # Fedora
        echo "使用 dnf 安装依赖 (Fedora)..."
        sudo dnf install -y \
            atk \
            cups-libs \
            gtk3 \
            libXcomposite \
            libXcursor \
            libXdamage \
            libXext \
            libXi \
            libXrandr \
            libXScrnSaver \
            libXtst \
            pango \
            nspr \
            nss \
            libdrm \
            libgbm \
            libxshmfence \
            || echo "⚠️ 部分依赖安装失败，但可能不影响使用"
    else
        echo -e "${YELLOW}⚠️ 未识别的包管理器，请手动安装 Puppeteer 系统依赖${NC}"
    fi
}

# 检查是否已有基本工具
if command -v node &> /dev/null; then
    echo "✓ node 已安装: $(node -v)"
else
    echo -e "${RED}✗ 未检测到 Node.js${NC}"
    echo ""
    echo "请先安装 Node.js v14 或更高版本:"
    echo ""
    echo "  # 使用 nvm 安装 (推荐)"
    echo "  curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.0/install.sh | bash"
    echo "  source ~/.bashrc"
    echo "  nvm install 18"
    echo ""
    echo "  # 或使用系统包管理器"
    echo "  # Ubuntu/Debian:"
    echo "  curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -"
    echo "  sudo apt-get install -y nodejs"
    echo ""
    echo "  # CentOS/RHEL:"
    echo "  curl -fsSL https://rpm.nodesource.com/setup_18.x | sudo bash -"
    echo "  sudo yum install -y nodejs"
    echo ""
    exit 1
fi

if command -v npm &> /dev/null; then
    echo "✓ npm 已安装: $(npm -v)"
else
    echo -e "${RED}✗ 未检测到 npm${NC}"
    exit 1
fi

echo ""

# 步骤 2: 选择下载源
echo "[2/5] 选择 npm 下载源:"
echo "  1. 官方源 (默认)"
echo "  2. 淘宝镜像 (国内推荐)"
echo ""
read -p "请输入选项 (1 或 2，直接回车选 1): " MIRROR_CHOICE

if [ "$MIRROR_CHOICE" = "2" ]; then
    echo "✓ 已选择淘宝镜像加速"
    export PUPPETEER_DOWNLOAD_HOST=https://npmmirror.com/mirrors
    npm config set registry https://registry.npmmirror.com
else
    echo "✓ 使用官方源"
fi
echo ""

# 步骤 3: 安装系统依赖
echo "[3/5] 检查并安装系统依赖..."
install_system_deps
echo "✓ 系统依赖检查完成"
echo ""

# 步骤 4: 安装项目依赖
echo "[4/5] 安装项目依赖..."
echo "正在执行 npm install，请稍候..."
echo ""
npm install
echo ""
echo "✓ 项目依赖安装完成"
echo ""

# 步骤 5: 配置环境变量
echo "[5/5] 检查环境变量配置..."
if [ ! -f .env ]; then
    if [ -f .env.example ]; then
        cp .env.example .env
        echo "✓ 已从 .env.example 创建 .env 文件"
        echo -e "${YELLOW}⚠️ 请编辑 .env 文件，填入你的实际配置${NC}"
        echo ""
        echo "  nano .env   # 或使用 vim .env"
        echo ""
    else
        echo -e "${RED}✗ 未找到 .env.example 文件${NC}"
    fi
else
    echo "✓ .env 文件已存在"
fi
echo ""

# 创建必要目录
echo "创建必要目录..."
mkdir -p session data/analysis
echo "✓ 目录创建完成"
echo ""

# 安装完成
echo "========================================"
echo -e "${GREEN}✓ 安装完成！${NC}"
echo "========================================"
echo ""
echo "下一步操作:"
echo "  1. 编辑 .env 文件，填入你的配置"
echo "     nano .env"
echo ""
echo "  2. 启动系统"
echo "     npm start"
echo ""
echo "  3. 访问系统"
echo "     http://localhost:3000"
echo ""
echo "  后台运行 (可选):"
echo "     nohup npm start > system.log 2>&1 &"
echo ""
echo "  使用 PM2 管理 (推荐生产环境):"
echo "     npm install -g pm2"
echo "     pm2 start server.js --name xiaozhi-dialog"
echo "     pm2 save"
echo "     pm2 startup"
echo ""
