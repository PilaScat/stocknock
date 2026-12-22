#!/bin/sh
set -u
export MSYS_NO_PATHCONV=1

PLATFORM="${PLATFORM:-linux/amd64}"
IMAGE="${IMAGE:-stocknock:smoke}"
NAME="stocknock-smoke"
VOLUME="stocknock-smoke"
VOLUME_UID="stocknock-smoke-uid"
PORT="${SMOKE_PORT:-18791}"
BASE="http://127.0.0.1:$PORT"
MAX_SIZE_MB="${MAX_SIZE_MB:-230}"
MAX_RAM_MB="${MAX_RAM_MB:-100}"
FAILED=0

pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; FAILED=1; }
check() { if [ "$2" = "0" ]; then pass "$1"; else fail "$1"; fi; }

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker volume rm -f "$VOLUME" "$VOLUME_UID" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  docker build -q --platform "$PLATFORM" --build-arg VERSION=v0.0.0-smoke -t "$IMAGE" . >/dev/null || exit 1
fi

run_standard() {
  docker run --platform "$PLATFORM" --read-only --security-opt=no-new-privileges --tmpfs /tmp "$@"
}

run_hardened() {
  docker run --platform "$PLATFORM" --read-only --cap-drop=ALL --security-opt=no-new-privileges --tmpfs /tmp --user 99:100 -v "$VOLUME:/data" "$@"
}

wait_healthy() {
  for _ in $(seq 1 120); do
    curl -sf "$BASE/healthz" >/dev/null 2>&1 && return 0
    sleep 0.5
  done
  return 1
}

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
session_from() { curl -s -o /dev/null -D - -H "Origin: $BASE" "$@" | tr -d '\r' | sed -n 's/^[Ss]et-[Cc]ookie: \(stocknock_session=[^;]*\).*/\1/p'; }

size=$(docker run --rm --platform "$PLATFORM" --entrypoint du "$IMAGE" -sxm / 2>/dev/null | tail -1 | cut -f1)
[ "$size" -lt "$MAX_SIZE_MB" ]; check "image ${size} MB (limit $MAX_SIZE_MB)" $?

docker volume create "$VOLUME" >/dev/null
docker run --rm --platform "$PLATFORM" --entrypoint sh -u 0 -v "$VOLUME:/data" "$IMAGE" -c "touch /data/.root-owned && chown -R 0:0 /data"
run_standard -d --name "$NAME" -e TZ=Europe/Rome -p "$PORT:8791" -v "$VOLUME:/data" "$IMAGE" >/dev/null
wait_healthy; check "answers read-only, from a data folder owned by root" $?
docker exec "$NAME" node -e "fetch('http://127.0.0.1:8791/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"; check "health check inside the container" $?
docker logs "$NAME" 2>&1 | grep -q 'given to 99:100'; check "data folder given to 99:100 at start" $?
uid=$(docker exec "$NAME" sh -c 'stat -c %u:%g /proc/1')
[ "$uid" = "99:100" ]; check "app process as $uid" $?
capeff=$(docker exec "$NAME" sh -c "sed -n 's/^CapEff:[[:space:]]*//p' /proc/1/status")
[ "$capeff" = "0000000000000000" ]; check "app process without capabilities ($capeff)" $?
zone=$(docker exec "$NAME" node -p "Intl.DateTimeFormat().resolvedOptions().timeZone")
[ "$zone" = "Europe/Rome" ]; check "TZ reaches the app ($zone)" $?

cookie=$(session_from --data "password=smoke-password&repeat=smoke-password" "$BASE/setup")
[ -n "$cookie" ]; check "password created, signed in" $?
page=$(curl -s -H "Cookie: $cookie" "$BASE/")
echo "$page" | grep -q '0.0.0-smoke'; check "home with the version of the image" $?
[ "$(code "$BASE/assets/app.css")$(code "$BASE/assets/plex-sans-latin.woff2")$(code "$BASE/sw.js")" = "200200200" ]; check "styles, font and service worker" $?
[ "$(code "$BASE/")" = "303" ]; check "nothing without signing in" $?

docker exec -d "$NAME" node -e 'require("http").createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)); q.on("end", () => { require("fs").writeFileSync("/tmp/received", b); r.end(); }); }).listen(9000)'
curl -s -o /dev/null -H "Cookie: $cookie" -H "Origin: $BASE" --data-urlencode "name=Local" --data-urlencode "url=json://127.0.0.1:9000/x" "$BASE/settings/destinations"
curl -s -o /dev/null -H "Cookie: $cookie" -H "Origin: $BASE" -X POST "$BASE/settings/destinations/1/test"
docker exec "$NAME" cat /tmp/received 2>/dev/null | grep -q 'Stocknock: test message'; check "Apprise sends from the container" $?

perms=$(docker exec "$NAME" stat -c '%a %u:%g' /data/stocknock.db)
[ "$perms" = "600 99:100" ]; check "stocknock.db $perms" $?
password=$(docker exec "$NAME" node dist/reset-password.js | sed 's/.*: //')
status=$(code -H "Cookie: $cookie" "$BASE/")
cookie=$(session_from --data-urlencode "password=$password" "$BASE/login")
status="$status $(code -H "Cookie: $cookie" "$BASE/")"
[ "$status" = "303 200" ]; check "lost password replaced from outside, old session closed ($status)" $?
others=$(docker exec "$NAME" sh -c 'find /data ! -user 99 | wc -l')
[ "$others" = "0" ]; check "no file of root left in the data folder ($others)" $?

ram=$(docker stats --no-stream --format '{{.MemUsage}}' "$NAME" | sed 's/MiB.*//' | cut -d. -f1)
host=$(docker info --format '{{.Architecture}}' | sed 's/x86_64/amd64/; s/aarch64/arm64/')
if [ "linux/$host" = "$PLATFORM" ]; then
  [ "$ram" -lt "$MAX_RAM_MB" ]; check "RAM ${ram} MiB (limit $MAX_RAM_MB)" $?
else
  echo "--   RAM ${ram} MiB not measured: $PLATFORM emulated on $host"
fi

docker stop -t 20 "$NAME" >/dev/null
docker logs "$NAME" 2>&1 | grep -q '"msg":"stopped"'; check "clean stop on SIGTERM" $?
errors=$(docker logs "$NAME" 2>&1 | grep -c '"level":"error"' || true)
[ "$errors" = "0" ]; check "no errors in the log ($errors)" $?
docker rm -f "$NAME" >/dev/null

run_hardened -d --name "$NAME" -p "$PORT:8791" "$IMAGE" >/dev/null
wait_healthy && [ "$(code "$BASE/login")" = "200" ]; check "restart on the same data with --user 99:100 and cap-drop=ALL" $?
docker rm -f "$NAME" >/dev/null

docker run --rm --platform "$PLATFORM" --entrypoint sh -u 0 -v "$VOLUME:/data" "$IMAGE" -c "touch /data/restored-as-root && ln -s /etc/passwd /data/link-out"
fixed=$(run_standard --rm -v "$VOLUME:/data" "$IMAGE" sh -c 'stat -c "%u:%g" /data/restored-as-root; stat -c "%u:%g" /etc/passwd' 2>/dev/null | grep -v '^{' | tr '\n' ' ')
[ "$fixed" = "99:100 0:0 " ]; check "a file of root is given to 99:100, a link to the outside is not followed ($fixed)" $?

docker volume create "$VOLUME_UID" >/dev/null
moved=$(run_standard --rm -e PUID=1000 -e PGID=1000 -v "$VOLUME_UID:/data" "$IMAGE" sh -c 'stat -c %u:%g /data; echo $(id -u):$(id -g)' 2>/dev/null | grep -v '^{' | tr '\n' ' ')
[ "$moved" = "1000:1000 1000:1000 " ]; check "PUID and PGID 1000: folder and process $moved" $?
bad=$(run_standard --rm -e PUID=abc -v "$VOLUME_UID:/data" "$IMAGE" 2>&1); exit_code=$?
[ "$exit_code" != "0" ] && echo "$bad" | grep -q 'PUID and PGID must be numbers'; check "a PUID that is not a number stops with a clear error" $?
asroot=$(run_standard --rm -e PUID=0 -e PGID=0 -v "$VOLUME_UID:/data" "$IMAGE" true 2>&1)
echo "$asroot" | grep -q 'PUID=0'; check "PUID 0 starts and warns" $?
dropped=$(run_standard --rm --cap-drop=ALL -v "$VOLUME_UID:/data" "$IMAGE" 2>&1); exit_code=$?
[ "$exit_code" != "0" ] && echo "$dropped" | grep -q 'add --user'; check "cap-drop=ALL without --user stops and says how to fix it" $?

if [ "$FAILED" = "0" ]; then echo "smoke $PLATFORM: all good"; else echo "smoke $PLATFORM: something is wrong"; fi
exit "$FAILED"
