---
name: xz-bugfix
description: Use when fixing bugs, test failures, sync errors, or unexpected behavior in xiaozhidialog2.5.
---

# xz Bug 修复

## Overview

先证据、后补丁。必须加载 `systematic-debugging`。

## When to Use

- Jest 测试失败
- Puppeteer 同步/登录失败
- API 500 / 日志 `error-*.log`
- 端口/容器健康异常

## Workflow

1. **Reproduce** — 最小复现步骤（容器化后经 nginx :18300）
2. **Evidence** — 读 `logs/error-*.log`、`logs/warn-*.log`、相关 DAO
3. **Hypothesis** — 单变量验证，禁止同时改多处
4. **Fix** — 最小 diff
5. **Verify** — `make test` + `xz-verify`

## 常见域

| 症状 | 优先检查 |
|------|----------|
| 登录/会话 | `session-manager.js`, `session/` |
| 同步失败 | `sync-service.js`, Puppeteer 依赖 |
| LLM 超时 | `siliconflow.js`, `.env` API Key |
| 管理 auth | `lib/admin-auth.js` |
| 路径/注入 | `security-middleware.js`, `.trae/specs/` |

## 禁止

- 未读日志就猜测改代码
- 宿主机 `node server.js` 调试（容器化后用 `docker compose logs`）
- 声称修复但未跑 fresh 验证
