#!/usr/bin/env bash
# Called from deploy.sh with a private, clean git archive as the working directory.
set -Eeuo pipefail
action=$1
commit=$2
root=/srv/liuxing
host=sbtool.cn
entry=/liuxing
service=liuxing-tox
configs=(/etc/nginx/conf.d/liuxing-limits.conf /etc/nginx/snippets/liuxing-locations.conf /etc/systemd/system/liuxing-tox.service)
dedicated=/etc/nginx/sites-enabled/lxmeng.top.conf
if [[ -f $dedicated || ${LIUXING_SITE:-} == lxmeng.top ]]; then
  host=lxmeng.top
  entry=/
  configs+=("$dedicated" /etc/letsencrypt/renewal-hooks/deploy/liuxing-renew)
fi
site=https://$host/liuxing
homepage=https://$host$entry
resolve="$host:443:127.0.0.1"
preview=0
if [[ $host == lxmeng.top && ${LIUXING_HTTP_PREVIEW:-0} == 1 ]]; then preview=1; fi
old=
if [[ -L $root/current ]]; then
  old=$(readlink -e "$root/current")
  [[ $old == "$root"/releases/* && -x $old/liuxing-tox ]] || { echo '当前站点链接异常' >&2; exit 1; }
elif [[ $action == deploy && ${LIUXING_SITE:-} == lxmeng.top && ! -e $root/current ]]; then
  # A new host must not take ownership of a pre-existing installation.
  for path in "${configs[@]}"; do
    [[ ! -e $path && ! -L $path ]] || { echo "首次安装遇到既有配置 $path" >&2; exit 1; }
  done
  sudo -n test -s /etc/letsencrypt/live/lxmeng.top/fullchain.pem
  sudo -n test -s /etc/letsencrypt/live/lxmeng.top/privkey.pem
  sudo -n install -d -m 0755 "$root/releases"
else
  echo '找不到既有站点' >&2
  exit 1
fi

show_release() {
  printf '%s' "${1##*/}"
  if [[ -f "$1/REVISION" ]]; then printf '  Git %s' "$(<"$1/REVISION")"; fi
  echo
}
check_site() {
  local release=$1 ready=
  for n in {1..12}; do
    ready=$(curl --max-time 2 -fsS http://127.0.0.1:15197/ready 2>/dev/null) || true
    if [[ $ready == meteor-tox-1 ]]; then break; fi
    sleep 1
  done
  [[ $ready == meteor-tox-1 ]] || return 1
  systemctl is-active -q "$service" || return 1
  systemctl is-active -q nginx || return 1
  curl -fsS --max-time 15 --resolve "$resolve" \
    -H 'Accept-Encoding: gzip' "$homepage" -o response.gz || return 1
  cmp -s response.gz "$release/index.html.gz" || return 1
  if [[ $host == lxmeng.top && -f $release/preview.html ]]; then
    curl -fsS --max-time 15 --resolve "$host:80:127.0.0.1" --compressed \
      "http://$host/" -o preview-check.html || return 1
    cmp -s preview-check.html "$release/preview.html" || return 1
  fi
  if grep -Fq 'location = /liuxing/rooms {' "$release/liuxing-locations.conf"; then
    curl -fsS --max-time 8 --resolve "$resolve" "$site/rooms" -o rooms.json || return 1
    node -e 'const {rooms}=require("./rooms.json"); if(!Array.isArray(rooms)||rooms.some(r=>r.toxId||r.ticket))process.exit(1)' || return 1
  fi
  if [[ -e "$release/FILES" ]]; then
    # Test the actual HTTPS route, not just the local index or manifest.
    local script
    script=$(awk '$2 ~ /[.]js$/ {print $2; exit}' "$release/FILES")
    [[ $script =~ ^[0-9a-f]{64}\.js$ ]] || return 1
    curl -fsS --max-time 15 --resolve "$resolve" --compressed \
      "$site/files/$script" -o entry.js || return 1
    cmp -s entry.js "$root/files/$script" || return 1
  fi
}
verify_files() {
  (cd "$1" && sha256sum --quiet -c SHA256SUMS)
  if [[ -e "$1/FILES" ]]; then
    (cd "$root/files" && sha256sum --quiet -c "$1/FILES")
  fi
}
# Only switch links inside the site's dedicated directory.
point() {
  local temp="$root/.$1-$$"
  sudo -n ln -s -- "$2" "$temp"
  sudo -n mv -Tf -- "$temp" "$root/$1"
}
apply_config() {
  local path mode
  for path in "${configs[@]}"; do
    if ! cmp -s "$1/${path##*/}" "$path"; then
      mode=0644
      if [[ $path == */liuxing-renew ]]; then mode=0755; fi
      sudo -n install -m "$mode" "$1/${path##*/}" "$path"
    fi
  done
  if (( nginx_changed )); then
    sudo -n nginx -t
    sudo -n systemctl reload nginx
  fi
  if (( unit_changed )); then sudo -n systemctl daemon-reload; fi
  if (( restart )); then sudo -n systemctl restart "$service"; fi
}
recover() {
  trap - EXIT HUP INT TERM
  if [[ -z $old ]]; then
    echo '首次发布失败，撤销本次新增的链接与配置' >&2
    sudo -n systemctl disable --now "$service" || true
    for path in "${configs[@]}" "$root/current"; do
      if [[ -e $path || -L $path ]]; then sudo -n unlink "$path"; fi
    done
    sudo -n systemctl daemon-reload
    sudo -n nginx -t && sudo -n systemctl reload nginx
    exit 1
  fi
  echo '切换未完成，正在恢复旧版本' >&2
  point current "$old"
  apply_config "$PWD/before"
  check_site "$old" || { echo '旧版本恢复检查未通过，请查看服务日志' >&2; exit 1; }
  echo "已恢复 $old" >&2
  exit 1
}

if [[ -n $old ]]; then printf '当前版本  '; show_release "$old"; fi
if [[ $action == status ]]; then
  if [[ -L $root/previous ]]; then printf '上个版本  '; show_release "$(readlink -e "$root/previous")"; fi
  if [[ -e $old/SHA256SUMS ]]; then verify_files "$old"; fi
  check_site "$old"
  echo "站点及联机服务正常  $homepage"
  exit 0
fi
sudo -n true
if [[ $action == rollback ]]; then
  target=$(readlink -e "$root/previous") || { echo '还没有可回滚的版本' >&2; exit 1; }
  [[ $target == "$root"/releases/* && $target != "$old" && -x $target/liuxing-tox ]]
  verify_files "$target"
else
  echo "发布提交  $commit"
  old_preview=0
  if [[ -n $old && -f $old/preview.html ]]; then old_preview=1; fi
  if [[ -n $old && $action == deploy && -f $old/REVISION && $(<"$old/REVISION") == "$commit" && $old_preview == "$preview" ]]; then
    verify_files "$old"
    check_site "$old"
    echo '线上已经是此提交，跳过构建和重启'
    exit 0
  fi
  node deploy/resource.mjs
  # Scene PAKs are kept outside Git. Extract only the image files referenced
  # by each GMB before the manifest/resource checks and browser build. The
  # source task directory is owned by the resource account, so extraction is
  # staged in the release checkout and installed with the site's permissions.
  texture_stage="$PWD/.story-textures"
  rm -rf "$texture_stage"
  python3 tools/extract-story-textures.py /srv/liuxing/tasks "$texture_stage" "$PWD/assets/tasks.json"
  for task_dir in "$texture_stage"/*; do
    [[ -d $task_dir ]] || continue
    task_id=${task_dir##*/}
    target_dir="$root/tasks/$task_id/textures"
    sudo -n install -d -m 0755 "$target_dir"
    for texture in "$task_dir"/textures/*; do
      [[ -f $texture ]] || continue
      sudo -n install -m 0644 "$texture" "$target_dir/"
    done
  done
  npm ci --include=dev --prefer-offline --ignore-scripts --no-audit --no-fund
  npm run check
  npm run test:story
  npm run test:route
  if [[ ${FULL_TEST:-0} == 1 ]]; then npm test; else npm run test:weapons; fi
  npm run test:hosted
  stage=$PWD/dist/liuxing
  gzip -dc "$stage/index.html.gz" | cmp - "$stage/index.html"
  grep -Fq '<meta name="meteor-tox" content="hosted">' "$stage/index.html"
  # A change under net/ includes dependencies, room handlers and the website build recipe.
  (cd net && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum) | sha256sum | cut -d' ' -f1 > "$stage/BRIDGE_SOURCE"
  if [[ -n $old && $action != rebuild ]] && cmp -s "$old/BRIDGE_SOURCE" "$stage/BRIDGE_SOURCE"; then
    verify_files "$old"
    cp "$old/liuxing-tox" "$stage/"
  else
    echo '构建并测试网站配对及中转服务'
    bash net/build-linux.sh "$stage/liuxing-tox"
  fi
  echo "$commit" > "$stage/REVISION"
  for path in "${configs[@]}"; do cp "deploy/${path##*/}" "$stage/"; done
  # The browser keeps using same-origin /liuxing endpoints. Restrict
  # both nginx and the Go WebSocket upgrader to the selected origin.
  if [[ $host == lxmeng.top ]]; then
    sed -i 's/sbtool[.]cn/lxmeng.top/g' "$stage/liuxing-locations.conf" "$stage/liuxing-tox.service"
  fi
  (cd "$stage/files" && sha256sum * > ../FILES)
  names=()
  for path in "${configs[@]}"; do names+=("${path##*/}"); done
  if (( preview )); then
    npm run build
    node deploy/preview.mjs
    gzip -9 -n -c "$stage/preview.html" > "$stage/preview.html.gz"
    names+=(preview.html preview.html.gz)
  fi
  (cd "$stage" && sha256sum index.html index.html.gz liuxing-tox "${names[@]}" REVISION BRIDGE_SOURCE FILES > SHA256SUMS)
  target="$root/releases/$(date -u +%Y%m%dT%H%M%SZ)-${commit:0:12}-$$"
  sudo -n mkdir -m 0755 "$target"
  sudo -n install -m 0644 "$stage"/{index.html,index.html.gz,REVISION,BRIDGE_SOURCE,FILES,SHA256SUMS} "${names[@]/#/$stage/}" "$target/"
  # Rename complete files on one filesystem before switching the HTML.
  # Clients holding an old manifest can continue using its other hashes.
  sudo -n install -d -m 0755 "$root/files" "$root/tasks" "$target/publish"
  sudo -n install -m 0644 "$stage"/files/* "$target/publish/"
  sudo -n mv -f "$target"/publish/* "$root/files/"
  sudo -n rmdir "$target/publish"
  sudo -n install -m 0755 "$stage/liuxing-tox" "$target/"
  verify_files "$target"
fi

# Snapshot the actual config before changing anything, including on the first migration.
mkdir before
if [[ -n $old ]]; then cp "${configs[@]}" before/; fi
if [[ -n $old && ! -e $old/SHA256SUMS ]]; then
  # The original manual installation has no revision or config in its directory.
  sudo -n install -m 0644 before/* "$old/"
  (cd "$old" && sha256sum index.html index.html.gz liuxing-tox *.conf *.service) > legacy.sums
  sudo -n install -m 0644 legacy.sums "$old/SHA256SUMS"
fi
nginx_changed=0
unit_changed=0
restart=0
for path in "${configs[@]}"; do
  if ! cmp -s "$target/${path##*/}" "$path"; then
    if [[ $path == *.service ]]; then unit_changed=1; else nginx_changed=1; fi
  fi
done
if (( unit_changed )) || ! cmp -s "$old/liuxing-tox" "$target/liuxing-tox"; then restart=1; fi
printf '准备启用  '; show_release "$target"
trap recover EXIT
trap 'exit 1' HUP INT TERM
point current "$target"
apply_config "$target"
# A successful graceful reload can return while old workers still accept
# connections. Allow the new locations to become active before rollback.
if (( nginx_changed )); then
  for attempt in 1 2 3 4 5; do
    if check_site "$target"; then break; fi
    if (( attempt == 5 )); then echo '新站点健康检查失败' >&2; exit 1; fi
    sleep 1
  done
else
  check_site "$target"
fi
if [[ -n $old ]]; then
  point previous "$old"
else
  sudo -n systemctl enable "$service"
fi
trap - EXIT HUP INT TERM
echo "发布完成  $homepage  联机服务重启=$restart"
