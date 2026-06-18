#!/usr/bin/env bash
# stop: 仅在 agent 声称实现完成 + 涉及运行时代码变更 + 未见验证证据时提醒一次
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
input=$(cat)
transcript=$(echo "$input" | python3 -c "import sys,json; print(json.load(sys.stdin).get('transcript','')[:20000])" 2>/dev/null || echo "")

python3 - "$ROOT" "$transcript" <<'PY'
import json, re, subprocess, sys

root, transcript = sys.argv[1], sys.argv[2]

def silent():
    print("{}")
    sys.exit(0)

try:
    status = subprocess.check_output(
        ["git", "-C", root, "status", "--porcelain"],
        stderr=subprocess.DEVNULL,
        text=True,
    )
except Exception:
    silent()

if not status.strip():
    silent()

CONFIG_PREFIXES = (".cursor/", "doc/", ".trae/")
CONFIG_FILES = {"AGENTS.md", ".gitignore", "README.md", ".env.example"}

def is_config_only(path: str) -> bool:
    p = path.strip()
    if p in CONFIG_FILES:
        return True
    if any(p.startswith(prefix) for prefix in CONFIG_PREFIXES):
        return True
    if p.endswith(".md") and "/" not in p:
        return True
    return False

changed = []
for line in status.splitlines():
    if len(line) < 4:
        continue
    path = line[3:].strip().strip('"')
    if " -> " in path:
        path = path.split(" -> ", 1)[1]
    changed.append(path)

if changed and all(is_config_only(p) for p in changed):
    silent()

# 声称完成的内容仅为 Cursor/文档/工作流配置 → 不提醒
if re.search(
    r"(cursor|gitignore|AGENTS|工作流|hook|规则|skill|mcp|\.mdc|ignore)",
    transcript,
    re.I,
) and not re.search(
    r"(server\.js|admin-server|database/|public/|docker-compose|nginx/|migration|同步|API 路由|改表)",
    transcript,
    re.I,
):
    silent()

if not re.search(
    r"(已完成|已通过|搞定|可以交付|任务完成|验证通过|全部完成|implementation complete|all todos completed|可视为完成)",
    transcript,
    re.I,
):
    silent()

if re.search(
    r"(make health|xz-verify|curl localhost:18300|make test|jest|验证通过|无运行时验证)",
    transcript,
    re.I,
):
    silent()

if re.search(r"xz-verify.*fresh|若尚未验证", transcript[-2500:], re.I):
    silent()

print(json.dumps({
    "followup_message": (
        "本轮声称实现完成但未见验证输出。若改动涉及 server/public/database/docker，"
        "请加载 xz-verify 并贴 fresh 命令结果；若仅为配置/文档，一句说明即可，勿重复验证。"
    )
}))
PY
