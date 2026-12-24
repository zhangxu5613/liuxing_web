#!/usr/bin/env bash
# Hosted signaling, fallback and the native room directory need only Go.
set -Eeuo pipefail
cd "$(dirname "$0")"
out=${1:?provide an absolute output path}
if [[ -x /usr/lib/go-1.25/bin/go ]]; then export PATH="/usr/lib/go-1.25/bin:$PATH"; fi
export CGO_ENABLED=0 GOMAXPROCS=2
go mod download
go mod verify
go test -tags website -mod=readonly -count=1 ./...
go build -tags website -mod=readonly -trimpath -buildvcs=false -ldflags='-s -w' -o "$out" .
