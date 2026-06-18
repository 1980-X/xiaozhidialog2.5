@echo off
chcp 65001 >nul
echo ========================================
echo 青少年心理监护对话查询系统 - 一键安装
echo ========================================
echo.

REM 检查 Node.js 是否已安装
echo [1/4] 检查 Node.js 环境...
node -v >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ 未检测到 Node.js，请先安装 Node.js v14 或更高版本
    echo 下载地址：https://nodejs.org/
    pause
    exit /b 1
)

for /f "tokens=*" %%i in ('node -v') do set NODE_VERSION=%%i
echo ✓ Node.js 已安装：%NODE_VERSION%
echo.

REM 检查 npm 是否已安装
echo [2/4] 检查 npm...
npm -v >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ 未检测到 npm
    pause
    exit /b 1
)

for /f "tokens=*" %%i in ('npm -v') do set NPM_VERSION=%%i
echo ✓ npm 版本：%NPM_VERSION%
echo.

REM 提供镜像选项
echo [3/4] 选择下载源：
echo   1. 官方源（默认）
echo   2. 淘宝镜像（国内推荐）
echo.
set /p MIRROR_CHOICE=请输入选项 (1 或 2，直接回车选 1): 

if "%MIRROR_CHOICE%"=="2" (
    echo ✓ 已选择淘宝镜像加速
    set PUPPETEER_DOWNLOAD_HOST=https://npmmirror.com/mirrors
    npm config set registry https://registry.npmmirror.com
) else (
    echo ✓ 使用官方源
)
echo.

REM 安装依赖
echo [4/4] 安装项目依赖...
echo 正在执行 npm install，请稍候...
echo.

npm install

if %errorlevel% neq 0 (
    echo.
    echo ❌ 依赖安装失败，请检查网络连接或尝试使用淘宝镜像
    pause
    exit /b 1
)

echo.
echo ========================================
echo ✓ 依赖安装完成！
echo ========================================
echo.
echo 下一步：
echo   1. 复制 .env.example 为 .env 并配置
echo   2. 运行 npm start 启动系统
echo   3. 访问 http://localhost:3001
echo.
pause
