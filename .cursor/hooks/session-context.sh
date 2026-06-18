#!/usr/bin/env bash
# sessionStart: xiaozhidialog2.5 项目上下文（独立项目，非 NexusCD/joy-x）
python3 <<'PY'
import json
print(json.dumps({
    "additional_context": (
        "项目：xiaozhidialog2.5（青少年心理监护系统），独立仓库，勿套用 NexusCD/joy-x 的路径、容器名或流程。\n"
        "入口：AGENTS.md + xz-workflow。容器化后唯一 URL http://localhost:18300（xz-nginx）。\n"
        "约束：禁止宿主机 npm install / node server.js；DB 只走 database/migration.js。\n"
        "验证：仅在本轮声称「实现已完成」或用户明确要求时加载 xz-verify；问答/检查/计划结尾勿附验证说明。"
    )
}))
PY
