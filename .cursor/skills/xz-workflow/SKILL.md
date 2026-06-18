---
name: xz-workflow
description: Use when starting xiaozhidialog2.5 work, executing plans, or unsure which xz skill applies. Not for simple Q&A.
---

# xz 工作流（xiaozhidialog2.5 专用）

## Overview

本仓库**独立**编排入口。勿混用 NexusCD、joy-x 或其他项目的 skills/rules。

## When to Use

- 新会话要做**实现类**工作
- 执行 plan、多文件改动
- 不确定用哪个 xz 子技能

## When NOT to Use

- 用户「只回答 / 只分析 / 检查一下」
- 纯概念或与本仓库无关的问题 → **直接回答，不加载本技能**

## Bootstrap

1. [AGENTS.md](../../AGENTS.md)
2. 容器化后：`make up-build` → `make health`（`:18300`）
3. 当前无 compose：禁止宿主机 npm/node

## 路由

| 意图 | Skill |
|------|-------|
| 环境 | `xz-docker-dev` |
| 迁移 | `xz-db-migrate` |
| 功能 | `xz-feature` |
| Bug | `xz-bugfix` |
| 安全 | `xz-security-review` |
| **验证** | `xz-verify`（**仅完成声称或用户要求**） |

## 交付（有代码改动且声称完成时）

Implement → `xz-verify`（贴 fresh 输出）→ 可选 `finishing-a-development-branch`

**不要在每轮对话结尾自动加验证段落。**
