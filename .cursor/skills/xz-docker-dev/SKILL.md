---
name: xz-docker-dev
description: Use when starting or troubleshooting xiaozhidialog2.5 Docker stack via xz-nginx on port 18300.
---

# xz 开发环境

## Overview

**xiaozhidialog2.5 专用** — 唯一宿主机入口 `xz-nginx` → `:18300`。

## When to Use

- 启动/排查 compose
- 确认「仅 nginx 暴露端口」

## When NOT to Use

- 声称任务完成 → 若涉及代码交付才用 `xz-verify`，配置类会话不必

## 当前阶段

Compose 未落地 → 禁止宿主机 npm/node。落地后：

```bash
make up-build && make health
docker compose ps   # 仅 xz-nginx → 18300
```

| 容器 | 内部 | 宿主机 |
|------|------|--------|
| xz-nginx | :80 | **18300** |
| xz-app | :8300 | 无 |
| xz-admin | :8301 | 无 |
