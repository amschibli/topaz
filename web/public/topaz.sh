#!/bin/sh
# Adds lines to your notes in Topaz from a terminal or a script, and reads notes. Needs only sh and curl.
# https://NAME/topaz.sh is always the version that fits your server.
set -eu

usage() {
  cat <<'EOF'
topaz login https://NAME          connects this account to Topaz; asks for an access token
topaz add TEXT...                 adds a line to today's note
COMMAND | topaz add               adds what a command prints
COMMAND | topaz add -c [TITLE...] the same as a code block, with a title above it
topaz task [-d YYYY-MM-DD] TEXT...  adds a task, with a due date if you like
topaz ls [WORDS...]               lists the notes the token may read
topaz cat NOTE                    prints a note
topaz status                      tells what the token may do

Make access tokens in Topaz under Settings, Account.
Nothing is printed if adding worked, so it fits into cron jobs. If it fails, the exit code is not 0.
The connection is in ~/.config/topaz (or $TOPAZ_CONFIG), readable only by you.
EOF
}
fail() { printf 'topaz: %s\n' "$1" >&2; exit 1; }

config=${TOPAZ_CONFIG:-${XDG_CONFIG_HOME:-${HOME:-/root}/.config}/topaz}
# The command was called samidian before. Its connection is still good.
before=${XDG_CONFIG_HOME:-${HOME:-/root}/.config}/samidian

# call METHOD PATH [curl options...]: the answer goes to stdout, an error to stderr.
# The token is in the file, because command lines can be seen by everyone on the machine.
call() {
  method=$1 path=$2
  shift 2
  [ -r "$config" ] || [ -n "${TOPAZ_CONFIG:-}" ] || [ ! -r "$before" ] || config=$before
  [ -r "$config" ] || fail "not connected yet. Run: topaz login https://NAME"
  url=$(sed -n 's/^# server: //p' "$config")
  out=$(mktemp) || exit 1
  trap 'rm -f "$out"' EXIT
  trap 'exit 1' HUP INT TERM
  code=$(curl -q -sS --max-time 60 -K "$config" -X "$method" -o "$out" -w '%{http_code} %{content_type}' "$@" "$url/api/v1$path") || exit 1
  case $code in
    "200 text/plain"*) cat "$out";;
    [45]*" text/plain"*) fail "$(cat "$out")";;
    *) fail "$url did not answer as Topaz does ($code). Is the address right, and may this machine reach it?";;
  esac
}

# Text from the command line, or from a pipe if there is none.
send() {
  query=$1
  shift
  if [ $# -gt 0 ]; then printf '%s' "$*"; elif [ -t 0 ]; then fail "nothing to add. See: topaz help"; else cat; fi |
    call POST "/add$query" -H 'Content-Type: text/plain; charset=utf-8' --data-binary @- >/dev/null
}
# For use in an address.
encode() { printf '%s' "$1" | od -An -v -tx1 | tr -d ' \n' | sed 's/../%&/g'; }

command=${1:-help}
[ $# -eq 0 ] || shift
case $command in
  login)
    [ $# -eq 1 ] || fail "usage: topaz login https://NAME"
    url=${1%/}
    case $url in
      *[!A-Za-z0-9.:/_-]*) fail "this is not an address";;
      https://*|http://localhost:*|http://127.0.0.1:*) ;;
      *) fail "the address must start with https://";;
    esac
    if [ -t 0 ]; then
      printf 'Access token: ' >&2
      trap 'stty echo' EXIT
      trap 'exit 1' HUP INT TERM
      stty -echo
      read -r token || :
      stty echo
      trap - EXIT
      echo >&2
    else read -r token || :; fi
    case $token in *[!A-Za-z0-9_-]*) fail "this is not an access token";; tpz_*|sam_*) ;; *) fail "this is not an access token";; esac
    mkdir -p "$(dirname "$config")"
    old=$config
    config=$config.new
    rm -f "$config"
    (umask 077; printf '# server: %s\nheader = "Authorization: Bearer %s"\n' "$url" "$token" > "$config")
    if (call GET /); then mv "$config" "$old"; else rm -f "$config"; exit 1; fi;;
  status) call GET /;;
  add)
    if [ "${1:-}" = -c ]; then shift; title=$*; set --; send "?as=code&title=$(encode "$title")"
    else send '' "$@"; fi;;
  task)
    due=
    if [ "${1:-}" = -d ]; then [ $# -ge 2 ] || fail "which date?"; due=$2; shift 2; fi
    send "?as=task&due=$(encode "$due")" "$@";;
  ls) call GET "/notes?q=$(encode "$*")";;
  cat) [ $# -gt 0 ] || fail "which note?"; call GET "/note?name=$(encode "$*")";;
  help|-h|--help) usage;;
  *) usage >&2; exit 1;;
esac
