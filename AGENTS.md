# xiaozhidialog2.5 Agent 指南

> 继承 `~/AGENTS.md`；**本文件仅适用于本仓库**，与 NexusCD、joy-x 等项目无关。

## 项目

青少年心理监护对话查询系统 v2.5 — Express + SQLite + Puppeteer + 硅基流动 LLM。

## 工作流入口

- 编排：`.cursor/skills/xz-workflow/SKILL.md`
- 纪律：`.cursor/rules/xz-project-identity.mdc`、`.cursor/rules/xz-superpowers.mdc`

## 技能路由

| 场景 | Skill |
|------|-------|
| 编排 | `xz-workflow` |
| Docker | `xz-docker-dev` |
| 迁移 | `xz-db-migrate` |
| 功能 | `xz-feature` |
| Bug | `xz-bugfix` |
| 安全 | `xz-security-review` |
| 验证 | `xz-verify` |

## 验证策略（重要）

**不是每轮对话都要验证。**

| 做 xz-verify | 不做 |
|--------------|------|
| 声称实现已完成 | 问答、分析、计划 |
| 用户要求验证 / PR 前 | 仅改 Cursor 配置或文档 |
| 改了 server/public/database/docker | 用户要求言简意赅 |

声称完成时：先跑命令、贴输出，再下结论。平时回复**不要**在结尾加验证说明。

## 容器（目标态）

| 项 | 值 |
|----|-----|
| 对外 | http://localhost:18300（仅 `xz-nginx`） |
| 内部 | app 8300、admin 8301 |
| 前缀 | `xz-*` |

Docker Compose 未落地前：hooks 禁止宿主机 `npm install` / `node server.js`。

## 约束

- DB 变更：`database/migration.js`
- bind mount 开发；勿动其他项目的 Docker 容器
- 镜像源：`registry.linkease.net:5443`

## MCP

UI → cursor-ide-browser `:18300`；文档 → context7。勿用 Prisma/Supabase/shadcn MCP。

## 文档

- [README.md](README.md)
- [doc/系统使用和配置说明.md](doc/系统使用和配置说明.md)
