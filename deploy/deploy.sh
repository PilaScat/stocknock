#!/bin/sh
set -eu

HOST="${UNRAID_HOST:?give the server, for example UNRAID_HOST=root@tower}"
TEMPLATE_URL="https://raw.githubusercontent.com/PilaScat/unraid-templates/main/stocknock/stocknock.xml"
TEMPLATE="/boot/config/plugins/dockerMan/templates-user/my-stocknock.xml"
SERVICE="svc:stocknock"
PORT=8791

if ssh "$HOST" "test -e '$TEMPLATE'"; then
  echo "Template already there: left as it is, it holds the values set in Unraid"
else
  ssh "$HOST" "curl -fsSL '$TEMPLATE_URL' -o '$TEMPLATE'"
  echo "Template saved in $TEMPLATE"
fi

if ssh "$HOST" "tailscale serve status 2>/dev/null | grep -q '($SERVICE)'"; then
  echo "$SERVICE already published"
else
  ssh "$HOST" "tailscale serve --service=$SERVICE --https=443 --bg http://localhost:$PORT"
  echo "$SERVICE published towards http://localhost:$PORT"
fi
