#!/usr/bin/env bash
# Run as the unprivileged deployment user on the target server. Build only snapshots fetched by this server.
set -Eeuo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
action=${1:-deploy}
case "$action" in
  deploy|rebuild|status|rollback) ;;
  *) echo "用法  ./deploy.sh [deploy|status|rollback|rebuild]" >&2; exit 2 ;;
esac
mkdir -p "$HOME/.cache/liuxing"
exec 9>"$HOME/.cache/liuxing/deploy.lock"
flock -n 9 || { echo '另一次发布尚未结束' >&2; exit 1; }

if [[ $action == deploy || $action == rebuild ]]; then
  [[ $(git remote get-url origin) == https://github.com/zhangxu5613/liuxing_web.git ]] ||
    { echo '请使用项目的 GitHub HTTPS 仓库作为 origin' >&2; exit 1; }
  [[ $(git branch --show-current) == main && -z $(git status --porcelain --untracked-files=no) ]] ||
    { echo '当前分支不是 main 或存在未提交的修改，已保留现场并停止' >&2; exit 1; }
  echo '正在从 GitHub 同步 main'
  export GIT_TERMINAL_PROMPT=0
  git fetch --no-tags origin refs/heads/main:refs/remotes/origin/main
  commit=$(git rev-parse refs/remotes/origin/main)
  git merge-base --is-ancestor HEAD "$commit" ||
    { echo '服务器本地有额外提交，无法快进，已停止' >&2; exit 1; }
  git merge --ff-only --quiet "$commit"
else
  # Rollback and status must work even when GitHub is offline.
  commit=$(git rev-parse HEAD)
fi

# Load the just-fetched release script, including updates to the script itself.
work=$(mktemp -d "$HOME/.cache/liuxing/job.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
git archive "$commit" | tar -xf - -C "$work"
cd "$work"
bash deploy/release.sh "$action" "$commit"
