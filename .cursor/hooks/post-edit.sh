#!/usr/bin/env bash
# afterFileEdit: 检测 compose 误加 ports
set -euo pipefail

input=$(cat)
file_path=$(echo "$input" | python3 -c "import sys,json; print(json.load(sys.stdin).get('file_path',''))" 2>/dev/null || echo "")

if [[ "$file_path" != *"docker-compose"*".yml" ]]; then
  echo '{}'
  exit 0
fi

violations=$(python3 <<'PY'
import re, sys
path = sys.argv[1] if len(sys.argv) > 1 else ""
try:
    text = open(path.replace("file_path:", ""), encoding="utf-8").read()
except Exception:
    sys.exit(0)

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
if bad:
    print(",".join(bad))
PY
"$file_path" 2>/dev/null || true)

if [[ -n "$violations" ]]; then
  python3 -c "import json,sys; print(json.dumps({'user_message': '警告: docker-compose 中 ' + sys.argv[1] + ' 不应暴露 ports，仅 nginx 允许。编辑后请 make up-build。'}))" "$violations"
else
  echo '{}'
fi
