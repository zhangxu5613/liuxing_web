#!/bin/sh
# Build a standalone Apple Silicon or Intel executable for the build host.
# Requires Go with cgo, macOS command-line tools, cmake, pkg-config, libsodium.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sodium=$(pkg-config --variable=libdir libsodium)/libsodium.a
test -f "$sodium"
url=https://github.com/TokTok/c-toxcore/releases/download/v0.2.25/c-toxcore-v0.2.25.tar.xz
curl -fLSs "$url" -o "$tmp/source.tar.xz"
echo "38022f6d334835799179e85a5fee1411164273820c653242e2ac8078963f7035  $tmp/source.tar.xz" | shasum -a 256 -c -
tar -xf "$tmp/source.tar.xz" -C "$tmp"
cmake -S "$tmp" -B "$tmp/build" -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$tmp/prefix" \
 -DENABLE_STATIC=ON -DENABLE_SHARED=OFF -DBUILD_TOXAV=OFF -DUNITTEST=OFF \
 -DDHT_BOOTSTRAP=OFF -DBOOTSTRAP_DAEMON=OFF
cmake --build "$tmp/build" --parallel 4
cmake --install "$tmp/build"
export PKG_CONFIG_PATH="$tmp/prefix/lib/pkgconfig:${PKG_CONFIG_PATH:-}"
cp "$sodium" "$tmp/prefix/lib/"
export CGO_ENABLED=1
export CGO_LDFLAGS="-L$tmp/prefix/lib -lsodium"
go build -trimpath -ldflags='-s -w' -o ../meteor-tox .
