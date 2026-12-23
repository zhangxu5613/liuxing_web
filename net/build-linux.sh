#!/usr/bin/env bash
# Ubuntu release build. Install libraries in the user's cache, outside /usr.
set -Eeuo pipefail
cd "$(dirname "$0")"
out=${1:?provide an absolute output path}
if [[ -x /usr/lib/go-1.25/bin/go ]]; then export PATH="/usr/lib/go-1.25/bin:$PATH"; fi
version=0.2.25
digest=38022f6d334835799179e85a5fee1411164273820c653242e2ac8078963f7035
prefix="$HOME/.cache/liuxing/toxcore-$version-$(uname -m)-$(pkg-config --modversion libsodium)"
export PKG_CONFIG_PATH="$prefix/lib/pkgconfig"
if [[ ! -f $prefix/.ready || ! -f $prefix/lib/libtoxcore.a ]]; then
  tmp=$(mktemp -d)
  trap 'rm -rf -- "$tmp"' EXIT
  curl -fsSL --retry 3 --connect-timeout 12 --max-time 120 \
    "https://github.com/TokTok/c-toxcore/releases/download/v$version/c-toxcore-v$version.tar.xz" -o "$tmp/source.tar.xz"
  echo "$digest  $tmp/source.tar.xz" | sha256sum -c -
  mkdir "$tmp/source"
  tar -xf "$tmp/source.tar.xz" -C "$tmp/source"
  cmake -S "$tmp/source" -B "$tmp/build" -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_INSTALL_PREFIX="$prefix" -DCMAKE_INSTALL_LIBDIR=lib \
    -DENABLE_STATIC=ON -DENABLE_SHARED=OFF -DBUILD_TOXAV=OFF -DUNITTEST=OFF \
    -DDHT_BOOTSTRAP=OFF -DBOOTSTRAP_DAEMON=OFF
  cmake --build "$tmp/build" --parallel 2
  cmake --install "$tmp/build"
  [[ $(pkg-config --modversion toxcore) == "$version" ]]
  touch "$prefix/.ready"
fi
[[ $(pkg-config --modversion toxcore) == "$version" ]]
export CGO_ENABLED=1 GOMAXPROCS=2
export CGO_LDFLAGS="-L$prefix/lib -lsodium -lm"
go mod download
go mod verify
go test -mod=readonly -count=1 ./...
go build -mod=readonly -trimpath -buildvcs=false -ldflags='-s -w' -o "$out" .
