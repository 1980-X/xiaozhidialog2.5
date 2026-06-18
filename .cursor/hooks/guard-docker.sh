#!/usr/bin/env bash
# beforeShellExecution: 保护 Docker 与数据库
set -euo pipefail

input=$(cat)
command=$(echo "$input" | python3 -c "import sys,json; print(json.load(sys.stdin).get('command',''))" 2>/dev/null || echo "")

allow() { echo '{"permission":"allow"}'; exit 0; }
deny() {
  local msg="$1"
  python3 -c "import json,sys; print(json.dumps({'permission':'deny','user_message':sys.argv[1],'agent_message':sys.argv[1]}))" "$msg"
  exit 2
}

[[ -z "$command" ]] && allow

if echo "$command" | grep -qE 'docker (rm|stop|kill)'; then
  if echo "$command" | grep -qv 'xz-' && echo "$command" | grep -qE 'docker (rm|stop|kill) [a-zA-Z0-9_-]+'; then
    deny "禁止 stop/rm 非 xz-* 容器。请在本项目使用 make down。"
  fi
fi

if echo "$command" | grep -qE 'docker exec.*sqlite3'; then
  if echo "$command" | grep -qiE 'ALTER|DROP|CREATE|TRUNCATE|INSERT|UPDATE|DELETE'; then
    deny "禁止通过 docker exec sqlite3 修改 schema/数据。请使用 make db-migrate。"
  fi
fi

if [[ -f docker-compose.yml ]] && echo "$command" | grep -qE 'docker compose up|docker-compose up'; then
  bad=$(python3 <<'PY'
import re
text = open("docker-compose.yml", encoding="utf-8").read()
blocks = re.split(r"\n  (?=[a-z][a-z0-9_-]*:)", text)
bad = []
for block in blocks:
    m = re.match(r"([a-z][a-z0-9_-]*):", block)
    if not m:
        continue
    name = m.group(1)
    if name in ("networks", "volumes", "version"):
        continue
    if "ports:" in block and name != "nginx":
        bad.append(name)
print(",".join(bad))
PY
)
  if [[ -n "$bad" ]]; then
    deny "docker-compose.yml 中 ${bad} 不应暴露 ports，仅 nginx 允许。"
  fi
fi

allow
