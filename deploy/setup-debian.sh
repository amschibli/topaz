#!/bin/sh
# Run once as root in a fresh Debian 12 or 13. "deploy/deploy.sh setup" does that. Installs Docker from its own repository.
# All in one function that reads nothing: the script itself arrives as standard input, and apt could swallow the rest of it.
main() {
set -eu
[ "$(id -u)" = 0 ] || { echo "Run this as root" >&2; exit 1; }
. /etc/os-release
[ "$ID" = debian ] || { echo "This script is for Debian. For others see https://docs.docker.com/engine/install/" >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/debian
Suites: $VERSION_CODENAME
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
docker run --rm hello-world >/dev/null && echo "Docker works."
}
main </dev/null
