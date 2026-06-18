#!/usr/bin/env bash
# beforeShellExecution: 禁止宿主机安装依赖或运行服务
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

# 禁止宿主机 npm/pnpm/yarn install 或长期运行 node 服务
if echo "$command" | grep -qE '(^| )(npm|pnpm|yarn) (install|ci)'; then
  if echo "$command" | grep -qv 'docker exec'; then
    deny "xiaozhidialog2.5 禁止在宿主机 npm install。请使用 make up-build 或 docker exec xz-* 容器。"
  fi
fi

if echo "$command" | grep -qE '(^| )(npm|pnpm|yarn) (start|run (start|dev|login|get-chats|process-chats))'; then
  if echo "$command" | grep -qv 'docker exec'; then
    deny "xiaozhidialog2.5 禁止在宿主机运行 npm start/dev。请使用 docker compose 或 make up-build。"
  fi
fi

if echo "$command" | grep -qE '(^| )node (server\.js|admin-server\.js|manual-login\.js|get-chats\.js)'; then
  if echo "$command" | grep -qv 'docker exec'; then
    deny "xiaozhidialog2.5 禁止在宿主机 node server.js。请使用容器内运行。"
  fi
fi

if echo "$command" | grep -qE '(^| )pm2 '; then
  deny "xiaozhidialog2.5 禁止宿主机 PM2。请使用 docker compose。"
fi

allow
