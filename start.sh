#!/bin/bash

# ========================================
# 青少年心理监护对话查询系统 - Linux 启动脚本
# ========================================

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo "========================================"
echo "青少年心理监护对话查询系统"
echo "========================================"
echo ""

# 检查 .env 文件
if [ ! -f .env ]; then
    echo -e "${RED}✗ 未找到 .env 配置文件${NC}"
    echo ""
    echo "请先创建并配置 .env 文件:"
    echo "  cp .env.example .env"
    echo "  nano .env"
    echo ""
    exit 1
fi

# 检查 node_modules
if [ ! -d node_modules ]; then
    echo -e "${YELLOW}⚠️ 未检测到 node_modules，正在安装依赖...${NC}"
    npm install
    echo ""
fi

# 创建必要目录
mkdir -p session data/analysis

# 获取端口配置
PORT=$(grep SERVER_PORT .env | grep -v "^#" | cut -d '=' -f2 | tr -d '[:space:]')
if [ -z "$PORT" ]; then
    PORT=3000
fi

echo "启动模式选择:"
echo "  1. 前台运行 (调试用，Ctrl+C 停止)"
echo "  2. 后台运行 (nohup)"
echo "  3. 使用 PM2 管理 (推荐)"
echo ""
read -p "请输入选项 (1/2/3，直接回车选 1): " RUN_MODE

case "$RUN_MODE" in
    2)
        echo ""
        echo "正在后台启动..."
        nohup npm start > system.log 2>&1 &
        PID=$!
        echo "✓ 系统已在后台启动"
        echo "  PID: $PID"
        echo "  访问: http://localhost:$PORT"
        echo "  日志: tail -f system.log"
        echo "  停止: kill $PID"
        ;;
    3)
        if ! command -v pm2 &> /dev/null; then
            echo -e "${YELLOW}PM2 未安装，正在安装...${NC}"
            npm install -g pm2
        fi
        
        echo ""
        echo "正在使用 PM2 启动..."
        pm2 start server.js --name xiaozhi-dialog
        pm2 save
        echo "✓ 系统已启动"
        echo "  访问: http://localhost:$PORT"
        echo "  查看状态: pm2 status"
        echo "  查看日志: pm2 logs xiaozhi-dialog"
        echo "  停止: pm2 stop xiaozhi-dialog"
        echo "  重启: pm2 restart xiaozhi-dialog"
        ;;
    *)
        echo ""
        echo "正在前台启动..."
        echo "按 Ctrl+C 可停止服务"
        echo ""
        npm start
        ;;
esac
