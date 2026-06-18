---
name: xz-feature
description: Use when implementing new APIs, frontend pages, sync logic, or psychology/LLM features in xiaozhidialog2.5.
---

# xz 功能交付

## Overview

功能开发标准路径：理解需求 → 最小改动 → 容器内验证。

## When to Use

- 新 REST API 或路由
- `public/*.html` 前端页
- Puppeteer 同步 / 心理分析 / 心理咨询对话
- scheduler 定时任务

## Workflow

1. **Scope** — 确认影响模块（server / admin / sync / psychology）
2. **Plan** — 多文件改动先 `writing-plans` 或 `ce-plan`
3. **Implement**
   - API → `server.js` / `lib/admin-routes.js` / 对应 service
   - UI → `public/` + 遵循现有原生 HTML/JS 风格
   - 配置 → `.env.example` 同步（不提交 `.env`）
4. **Test** — 容器内 `make test`（容器化后）
5. **Verify** — `xz-verify`

## 模块索引

| 模块 | 文件 |
|------|------|
| 主 API | `server.js` |
| 后台 | `admin-server.js`, `lib/admin-routes.js` |
| 同步 | `sync-service.js`, `get-chats-service.js` |
| 心理分析 | `psychology-analyze.js` |
| 心理咨询 | `psychology-chat.js` |
| LLM | `siliconflow.js` |
| 调度 | `scheduler/index.js` |

## UI 改动

加载 `ce-frontend-design`；若有项目 `DESIGN.md` 以其为准。

## 禁止

- 宿主机 `npm install` / 长期运行 node
- 给非 nginx 服务暴露 `ports`
- 跳过 migration 直接改 SQLite
