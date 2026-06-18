---
name: xz-db-migrate
description: Use when changing SQLite schema, adding DAO methods, or database migrations in xiaozhidialog2.5.
---

# xz 数据库迁移

## Overview

SQLite 变更**只**通过 [`database/migration.js`](../../database/migration.js) 的 `MIGRATIONS` 数组。禁止 Prisma / Supabase MCP。

## When to Use

- 新增/修改表、列、索引
- Schema 版本 bump
- 对应 DAO 层变更

## Workflow

1. 读 [`database/schema.js`](../../database/schema.js) 当前 `SCHEMA_VERSION`
2. 在 `MIGRATIONS` 追加新版本条目（含 `up` / `down`）
3. 更新相关 `database/*-dao.js`
4. 添加/更新 `tests/` 中 DAO 或 migration 测试
5. 容器化后：`make db-migrate` 验证

## Migration 模板

```javascript
{
  version: N,
  description: '简短说明',
  up: (db) => { db.exec(`...`); },
  down: (db) => { db.exec(`...`); }
}
```

## 禁止

- `docker exec` + `sqlite3` 手工 ALTER/DROP
- 直接编辑 `./data/xiaozhi.db`
- 宿主机运行 migration 写生产数据（容器化后用 `make db-migrate`）

## 多容器注意

SQLite 共享卷 + 单写者（worker）；迁移在**单容器**内执行，其他服务停止或只读。

## 完成后

加载 `xz-verify` 验证 migration exit 0。
