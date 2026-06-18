---
name: xz-verify
description: Use only when claiming xiaozhidialog2.5 implementation is complete, before PR/commit, or when the user explicitly asks for verification. Not for Q&A or config-only changes.
---

# xz 验证

## When to Use

- 本轮改了可运行代码且声称「完成 / 通过 / 搞定」
- 用户明确要求验证或 PR 前
- 改了 `docker-compose` / nginx / migration 且要交付

## When NOT to Use

- 纯问答、文档、计划、`.gitignore` 检查
- 仅改 `.cursor/`、`AGENTS.md`、`.md` 文档
- 用户要求言简意赅 — **不要**在回复末尾附验证块

## 流程（仅触发时执行）

1. 识别命令 → 2. 运行 → 3. 读输出 → 4. 再陈述结论

### 容器化后

```bash
make health && docker compose ps
make test          # 若改逻辑
make db-migrate    # 若改 migration
curl -sf http://localhost:18300/
```

### 仅 Cursor/文档改动

一句说明「无运行时验证项」即可，**勿**展开 hook 测试清单。

## 禁止

- 每轮对话结尾 habitually 贴「xz-verify 结论」
- 宿主机 `npm test` / `node server.js` 代替容器验证
