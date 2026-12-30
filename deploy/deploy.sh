#!/bin/sh
# Installs or updates Topaz on a server over SSH. Run it in a clone of the project, after filling in deploy/deploy.conf.
#   deploy/deploy.sh setup     once, if the server has no Docker yet: installs it (Debian)
#   deploy/deploy.sh           installs or updates Topaz with the last commit of this clone. If that fails, the old version stays.
#   deploy/deploy.sh back      starts the version from before the last update again
# Through another machine, if JUMP in deploy.conf is not right for once: TOPAZ_JUMP=user@address deploy/deploy.sh
# Accounts and settings are kept: they are in a Docker volume, not in the folder this replaces.
set -eu
cd "$(dirname "$0")/.."
fail() { echo "$*" >&2; exit 1; }
case ${1:-update} in setup|update|back) ;; *) sed -n '3,5s/^# *//p' deploy/deploy.sh >&2; exit 1;; esac

[ -f deploy/deploy.conf ] || fail "deploy/deploy.conf is missing. Copy deploy/deploy.conf.example to it and fill in your server."
TARGET='' JUMP='' DIR='' BIND='' PORT='' PROXY='' BACKUP_KEEP=''
. ./deploy/deploy.conf
: "${DIR:=/opt/topaz}" "${BIND:=127.0.0.1}" "${PORT:=18000}" "${BACKUP_KEEP:=7}"
case $TARGET in ''|-*|*[[:space:]]*) fail "TARGET in deploy/deploy.conf must be a server, such as root@192.0.2.10";; esac
case $DIR in /*[!A-Za-z0-9._/-]*|/|[!/]*|*/..|*/../*) fail "DIR in deploy/deploy.conf must be a full path of letters, digits and . _ - /";; esac
case $BIND in *[!0-9a-fA-F.:]*) fail "BIND in deploy/deploy.conf must be an IP address";; esac
case $PORT in *[!0-9]*) fail "PORT in deploy/deploy.conf must be a number";; esac
case $PROXY in *[!0-9a-fA-F.:/,]*) fail "PROXY in deploy/deploy.conf must be an IP address, a range such as 192.0.2.0/24, or several with commas";; esac
case $BACKUP_KEEP in *[!0-9]*) fail "BACKUP_KEEP in deploy/deploy.conf must be a number";; esac
jump=${TOPAZ_JUMP-$JUMP}
case $jump in -*|*[[:space:]]*) fail "JUMP in deploy/deploy.conf must be a server, such as me@192.0.2.1";; esac
remote() { ssh ${jump:+-J "$jump"} "$TARGET" "$@"; }
if [ "${1:-}" = setup ]; then remote 'sh -s' < deploy/setup-debian.sh; exit; fi

# What happens on the server. The update goes on there even if the connection breaks, and two never run at once.
there='
set -eu
umask 077
command -v docker >/dev/null || { echo "Docker is missing on the server. See docs/install.md" >&2; exit 1; }
mkdir -p "$1"
chmod 700 "$1"
cd "$1"
exec 9>update.lock
flock -n 9 || { echo "An update is running already. See $1/update.log" >&2; exit 1; }
if [ "$0" = back ]; then
  script=app/deploy/update.sh
  [ -f $script ] || script=app.old/deploy/update.sh
  [ -f $script ] || { echo "There is no earlier version to go back to." >&2; exit 1; }
else
  rm -rf app.new
  mkdir app.new
  tar xof - -C app.new
  [ ! -f app.new/.env ] || chmod 600 app.new/.env
  [ ! -f app.new/compose.override.yaml ] || chmod 600 app.new/compose.override.yaml
  script=app.new/deploy/update.sh
fi
: > update.log
chmod 600 update.log
setsid sh $script $0 </dev/null >>update.log 2>&1 &
tail -n +1 -f --pid=$! update.log
wait $!
'
there() { remote "sh -c '$there' $1 '$DIR'"; }
if [ "${1:-}" = back ]; then there back </dev/null; exit; fi

[ -z "$(git status --porcelain)" ] || echo "Note: changes that are not committed are not sent." >&2
echo "Sending $(git log -1 --format='%h %s') to $TARGET"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git archive --format=tar HEAD > "$work/app.tar"
# The settings of this server are not part of the project, so they go along separately.
(umask 077; printf 'TOPAZ_BIND=%s\nTOPAZ_PORT=%s\nTOPAZ_TRUST_PROXY=%s\nTOPAZ_BACKUP_KEEP=%s\n' "$BIND" "$PORT" "$PROXY" "$BACKUP_KEEP" > "$work/.env")
tar rf "$work/app.tar" -C "$work" .env
if [ -f compose.override.yaml ]; then
  echo "With your compose.override.yaml"
  tar rf "$work/app.tar" compose.override.yaml
fi
there update < "$work/app.tar"
