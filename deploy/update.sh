#!/bin/sh
# Puts a new version of Topaz in the place of the old one. deploy.sh sends it along and starts it on the server, in the folder with
# "app" (the version that runs) and "app.new" (the next one).
#   update.sh         copies the database, starts the new version, and goes back to the old one if the new one does not answer
#   update.sh back    starts the version from before the last update again. What was written since stays.
set -eu
tool='node --disable-warning=ExperimentalWarning server/src/update.ts'
# Compose finds the containers by the name of the project in compose.yaml, not by the folder.
at() { ( cd "$1"; shift; docker compose "$@" </dev/null ); }
image_of() { docker image inspect -f '{{.Id}}' "$1" 2>/dev/null || true; }
name_in() { at "$1" config --images topaz | head -1; }
# Starts the version in "app" and waits until it answers.
start() { at app up -d --no-build --wait --wait-timeout 120 && at app exec -T topaz $tool check; }
running=$(at "$([ -d app.new ] && echo app.new || echo app)" ps -aq topaz | head -1)
[ -z "$running" ] || running=$(docker inspect -f '{{.Image}}' "$running")
# After "docker compose down" there is no container any more. Then it is the version that would start now, so that there is a way back.
if [ -z "$running" ] && [ -d app ]; then
  running=$(image_of "$(name_in app)")
  [ -n "$running" ] || running=$(image_of topaz:running)
  # Its image was removed as well. Below, it is built again.
  [ -n "$running" ] || running=topaz:gone
fi
# The version that runs gets a name of its own before anything else happens: topaz:running. In the image store of newer Docker
# installations an image cannot be found any more once a build has taken its last name, even while its container goes on.
if [ -n "$running" ] && ! docker tag "$running" topaz:running 2>/dev/null; then
  echo "The image of the version that runs is gone. It is built again first, so that there is a way back."
  at app build && docker tag "$(name_in app)" topaz:running || { echo "That did not work. Nothing was changed." >&2; exit 1; }
fi

if [ "${1:-}" = back ]; then
  [ -d app.old ] && [ -n "$(image_of topaz:before)" ] || { echo "There is no earlier version to go back to." >&2; exit 1; }
  # Each image keeps a name at every moment.
  swap() {
    mv app app.swap; mv app.old app; mv app.swap app.old
    docker tag topaz:before "$(name_in app)"
    docker tag topaz:running topaz:before
    docker tag "$(name_in app)" topaz:running
  }
  swap
  # The version from before may not know "check".
  if at app up -d --no-build --wait --wait-timeout 120; then
    echo "The version from before the last update runs again. The same command takes you forward again."
    exit
  fi
  echo "The earlier version does not start:" >&2
  at app logs --tail 30 topaz >&2 || true
  swap
  if start; then echo "So the newer one runs again." >&2; else echo "The newer one does not start either." >&2; fi
  exit 1
fi

[ -d app.new ] || { echo "There is no new version in $(pwd)/app.new" >&2; exit 1; }
at app.new build || { echo "The new version could not be built. Nothing was changed." >&2; exit 1; }
new=$(name_in app.new)

# From here on something can be half done, so whatever goes wrong ends in here.
stage=built
end() {
  code=$?
  trap - EXIT
  set +e
  [ "$stage" != done ] || exit "$code"
  [ "$code" != 0 ] || code=1
  if [ "$stage" = started ]; then
    echo "The new version does not work:" >&2
    at app logs --tail 30 topaz >&2
  fi
  if [ -z "$running" ] || [ ! -d app.old ]; then echo "THE UPDATE FAILED, and there is no version from before to go back to." >&2; exit "$code"; fi
  at app stop
  rm -rf app.new
  mv app app.new
  mv app.old app
  # Restore the previous image before running database restore so a broken new image cannot break rollback.
  if ! docker tag topaz:running "$(name_in app)"; then
    echo "THE UPDATE FAILED, and the image from before could not be tagged back." >&2
    exit "$code"
  fi
  if [ "$stage" = started ] && ! at app run --rm --no-deps -T topaz $tool restore; then
    echo "THE UPDATE FAILED, and the database could not be restored automatically. Check /data/before-update/topaz.db before starting Topaz." >&2
    exit "$code"
  fi
  if at app up -d --no-build --wait --wait-timeout 120; then echo "THE UPDATE FAILED. The version from before runs again, with all its data." >&2
  else echo "THE UPDATE FAILED, and the version from before does not start either. See: docker compose logs topaz" >&2; fi
  exit "$code"
}
trap end EXIT
trap 'exit 1' HUP INT TERM

rm -rf app.old
[ ! -d app ] || mv app app.old
mv app.new app
if [ -n "$running" ] && [ "$(image_of topaz:running)" != "$(image_of "$new")" ]; then docker tag topaz:running topaz:before; fi
# Stopped first, so that nothing is written after the copy. Topaz is away for a few seconds.
at app stop
at app run --rm --no-deps -T topaz $tool save
stage=started
start
stage=done
docker tag "$new" topaz:running
docker image prune -f --filter "label=org.opencontainers.image.title=Topaz" >/dev/null
at app logs topaz 2>&1 | grep 'Setup code' | tail -1 || true
at app ps
