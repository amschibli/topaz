#!/bin/sh
# Checks through your reverse proxy that forged headers do not get around the login limit.
#   deploy/check-login-limit.sh https://topaz.example.com
# Sends 12 wrong logins for a made-up user. Logging in from this machine is blocked for 5 minutes afterwards.
set -eu
[ $# = 1 ] || { sed -n '3s/^# *//p' "$0" >&2; exit 1; }
url=${1%/}
curl -sS --max-time 10 "$url/api/session" | grep -q '"state"' || { echo "Topaz does not answer at $url (address, certificate or access list?)" >&2; exit 2; }
i=1
while [ $i -le 12 ]; do
  code=$(curl -s --max-time 10 -o /dev/null -w '%{http_code}' -H "X-Real-IP: 192.0.2.$i" -H "X-Forwarded-For: 198.51.100.$i" -H "Forwarded: for=203.0.113.$i" \
    -H 'Content-Type: application/json' -d '{"username":"limit-check","password":"wrong"}' "$url/api/login") || true
  case $code in
    429)
      echo "OK: blocked at attempt $i, although every attempt claimed another address."
      echo "Note: also verify in Settings -> Account -> Devices that your real client IP is shown (not the proxy IP), confirming TOPAZ_TRUST_PROXY is active."
      exit 0;;
    403) ;;
    *) echo "Unexpected answer $code" >&2; exit 2;;
  esac
  i=$((i + 1))
done
echo "NOT SAFE: 12 attempts got through. Compare the settings of your proxy with the examples in deploy/proxy." >&2
exit 1
