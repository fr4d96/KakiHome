#!/usr/bin/env bash
# Build KakiHome on this Mac and upload it to KakiHub-Server, ready to install.
#   ./deploy/deploy.sh "what changed"        stage it: the KakiHub panel shows Update, Install makes it live
#   ./deploy/deploy.sh --now "what changed"  stage it and install it right away
# The box never compiles anything (it runs hot); it only builds a FROM-scratch image of copied files.
# Needs: zig, cargo-zigbuild, rustup target aarch64-unknown-linux-musl, Tailscale up.
set -euo pipefail
NOW=0; [ "${1:-}" = "--now" ] && { NOW=1; shift; }
SUBJ=$(printf '%s' "${1:-Mac build}" | tr -d "\t\n'" | cut -c1-80)
BOX=${BOX:-root@100.97.27.126}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TAG=$(date +%Y%m%d-%H%M%S)
SHORT=$(date +%m%d-%H%M)
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

echo "==> building server (static arm64)"
(cd "$ROOT/server" && cargo zigbuild --release --target aarch64-unknown-linux-musl)
echo "==> building web"
npm --prefix "$ROOT/web" run build

mkdir -p "$STAGE/build"
cp "$ROOT/server/target/aarch64-unknown-linux-musl/release/mizu-server" "$STAGE/build/"
cp -R "$ROOT/web/dist" "$STAGE/build/web"
cp "$ROOT/deploy/Dockerfile.box" "$STAGE/build/Dockerfile"
cp "$ROOT/deploy/compose.yaml" "$STAGE/"
# The container runs as uid 1000, not as the files' owner: everything shipped must be world-readable
# (and folders/the binary executable), whatever modes the files have on this Mac. Without this, files
# saved as 600 are unreadable on the box and the server answers index.html instead (the 2026-12-10 icon bug).
chmod -R a+rX "$STAGE/build"

echo "==> uploading $SHORT"
ssh "$BOX" 'mkdir -p /opt/mizu/data && chown 1000:1000 /opt/mizu/data && chmod 700 /opt/mizu/data && rm -rf /opt/mizu/build'
scp -q -r "$STAGE/build" "$STAGE/compose.yaml" "$BOX:/opt/mizu/"

echo "==> staging $SHORT on the box"
ssh "$BOX" "set -e
cd /opt/mizu
cp /etc/ssl/certs/ca-certificates.crt build/
chmod -R a+rX build
bad=\$(find build ! -perm -o+r | head -n 5)
[ -z \"\$bad\" ] || { echo \"unreadable files, not staging: \$bad\" >&2; exit 1; }
docker build -q -t kakimizu:$TAG build >/dev/null
rm -rf build
printf '%s\t%s\t%s\t%s\n' $TAG $SHORT '$SUBJ' \$(date +%s) | tee -a builds.tsv > staged.tmp && mv staged.tmp staged"

if [ $NOW = 1 ]; then
  echo "==> installing"
  ssh "$BOX" 'systemctl start mizu-update.service; journalctl -u mizu-update.service -n 15 -o cat --no-pager | grep -E "^(published|failed)" | tail -n 1 | grep . || echo "already live"'
else
  echo "Staged $SHORT. Press Install under KakiHome in the KakiHub Server panel to make it live."
fi
