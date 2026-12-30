#!/bin/sh
# Tries out Dockerfile, compose.yaml and update.sh with real containers: first installation, update, broken updates, and back.
# Runs on GitHub at each push, with both image stores of Docker: they differ in what happens to an image without a name. It uses the same names as a real installation, so it refuses to run where one is.
set -eu
cd "$(dirname "$0")/.."
here=$(pwd)
if [ -n "$(docker volume ls -q -f name=topaz_data)" ]; then echo "There is a Topaz on this machine. This test would delete it." >&2; exit 1; fi
work=$(mktemp -d)
cd "$work"
clean() { for d in app app.new; do [ -d $d ] && (cd $d && docker compose down -v) && break; done; rm -rf "$work"; }
trap clean EXIT
url=http://127.0.0.1:18000
fail() { echo "FAILED: $*" >&2; exit 1; }
ok() { echo "ok  $*"; }
next() {
  rm -rf app.new; mkdir app.new
  (cd "$here" && git ls-files -z --cached --others --exclude-standard | tar --null -T - -cf -) | tar xf - -C app.new
  printf 'TOPAZ_BIND=127.0.0.1\nTOPAZ_BACKUP_KEEP=7\n' > app.new/.env
  printf 'services:\n  topaz:\n    environment:\n      FROM_OVERRIDE: "%s"\n' "$1" > app.new/compose.override.yaml
  echo "// $1" >> app.new/server/src/main.ts
}
update() { sh app.new/deploy/update.sh > log.txt 2>&1; }
version() { (cd app && docker compose exec -T topaz tail -1 server/src/main.ts </dev/null); }
runs() { [ "$(version)" = "// $1" ] || fail "version $1 should run, but it is $(version)"; }
post() { curl -s -o answer.txt -w '%{http_code}' -H "Origin: $url" -H 'Content-Type: application/json' -d "$2" "$url$1"; }
login() { [ "$(post /api/login '{"username":"anna","password":"correct horse battery"}')" = 200 ] || fail "login after $1: $(cat answer.txt)"; }

next one
update || { cat log.txt; fail "first installation"; }
runs one
code=$(sed -n 's/.*Setup code: *//p' log.txt | tr -d '\r ')
[ -n "$code" ] || { cat log.txt; fail "no setup code"; }
[ "$(post /api/setup "{\"code\":\"$code\",\"username\":\"anna\",\"password\":\"correct horse battery\"}")" = 200 ] || fail "account: $(cat answer.txt)"
ok "first installation"

next two
update || { cat log.txt; fail "update"; }
runs two; login update
[ "$(cd app && docker compose exec -T topaz printenv FROM_OVERRIDE </dev/null)" = two ] || fail "compose.override.yaml is not used"
ok "update keeps the account"

next broken
sed -i '1i import { rmSync } from "node:fs"; rmSync("/data/topaz.db", { force: true }); throw new Error("made to fail")' app.new/server/src/main.ts
if update; then fail "a version that does not start counts as good"; fi
grep -q 'made to fail' log.txt || { cat log.txt; fail "the reason is not shown"; }
runs two; login "a broken update"
ok "a version that does not start is replaced by the old one, with its data"

(cd app && docker compose down </dev/null) >/dev/null 2>&1
next broken
sed -i '1i throw new Error("made to fail")' app.new/server/src/main.ts
if update; then fail "a broken version counts as good after docker compose down"; fi
runs two; login "a broken update after docker compose down"
ok "there is a way back after docker compose down too"

next empty
sed -i 's/^RUN npm run build$/RUN npm run build \&\& echo > web\/dist\/index.html/' app.new/Dockerfile
if update; then fail "a version without its page counts as good"; fi
runs two; login "an update without a page"
ok "a version that starts but does not show the app is replaced too"

next unbuildable
sed -i 's/^RUN npm run build$/RUN false/' app.new/Dockerfile
if update; then fail "a version that cannot be built counts as good"; fi
runs two; login "a failed build"
ok "a version that cannot be built changes nothing"

next three
update || { cat log.txt; fail "update after failures"; }
runs three
sh app/deploy/update.sh back > log.txt 2>&1 || { cat log.txt; fail "back"; }
runs two; login back
sh app/deploy/update.sh back > log.txt 2>&1 || { cat log.txt; fail "forward again"; }
runs three; login "forward again"
ok "back to the version before, and forward again"

next four
# Someone built by hand: in the newer image store the image of the version that runs is gone then.
docker image rm topaz:running >/dev/null
echo '// by hand' >> app/server/src/update.ts
(cd app && docker compose build </dev/null) > log.txt 2>&1 || { cat log.txt; fail "build by hand"; }
update || { cat log.txt; fail "update after a build by hand"; }
runs four; login "a build by hand"
sh app/deploy/update.sh back > log.txt 2>&1 || { cat log.txt; fail "back after a build by hand"; }
runs three; login "back after a build by hand"
ok "a build by hand does not get in the way"
# Ensure name_in() selects the topaz service even when compose.override.yaml defines a service that sorts earlier (e.g. languagetool).
printf '\n  aaa:\n    image: example.invalid/other\n    profiles: [unused]\n' >> app/compose.override.yaml
[ "$(cd app && docker compose config --images topaz | head -1)" = topaz ] || fail "name_in selected the wrong service"
ok "multi-service override keeps topaz image selection"
echo "All good"
