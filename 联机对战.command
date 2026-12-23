#!/bin/zsh
set -eu
cd "${0:A:h}"
if [[ ! -s 流星蝴蝶剑.html || ! -x meteor-tox ]]; then
  echo '缺少游戏页面或联机程序。请先按照 README.md 的“从源码构建”生成这两个文件。'
  exit 1
fi
base=http://127.0.0.1:5197
running() {
  [[ "$(curl --max-time 1 --noproxy '*' -fsS "$base/ready" 2>/dev/null)" == meteor-tox-1 ]]
}
if running; then
  open "$base/?online=1"
  exit 0
fi
./meteor-tox &
bridge=$!
trap 'kill "$bridge" 2>/dev/null || true' EXIT
for i in {1..50}; do
  if running; then
    echo '联机服务已启动。游戏结束后可在此窗口按 Ctrl+C 停止。'
    open "$base/?online=1"
    wait "$bridge"
    exit 0
  fi
  sleep 0.1
done
echo '本机联机服务未能启动，请检查端口 5197 是否被占用。'
exit 1
