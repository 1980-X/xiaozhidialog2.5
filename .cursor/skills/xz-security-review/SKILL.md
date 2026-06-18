---
name: xz-security-review
description: Use when changing auth, admin routes, security middleware, exec/spawn, or file path handling in xiaozhidialog2.5.
---

# xz 安全审查

## Overview

auth、命令注入、路径遍历、凭据泄露等高风险改动必须走本技能 + 全局 `review-security`。

## When to Use

- `lib/admin-auth.js` / `lib/admin-routes.js`
- `security-middleware.js` / `session-manager.js`
- 任何 `exec`/`spawn`/文件路径拼接
- 环境变量/密钥相关改动

## Checklist

参考 [`.trae/specs/fix-all-evaluation-issues/`](../../.trae/specs/fix-all-evaluation-issues/spec.md)：

- [ ] 用户输入未直接进入 shell 命令
- [ ] 文件路径经白名单/规范化，无 `../`
- [ ] 无硬编码 API Key / 密码
- [ ] 管理员 Token 有效期与 CORS 配置合理
- [ ] 日志不输出敏感字段
- [ ] 新增 API 有 auth 或 rate limit（如适用）

## Workflow

1. 加载 `review-security` skill 执行审查
2. 跑相关 Jest 测试：`tests/admin-auth.test.js`, `tests/validate-filename.test.js`
3. 大 diff → `ce-security-reviewer` 或 `security-review` subagent
4. 完成后 `xz-verify`

## 禁止

- 跳过审查合并 auth/安全 PR
- 在代码或日志中提交 `.env` 内容
