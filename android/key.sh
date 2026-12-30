#!/bin/bash
# Makes the key that signs the app for Android, once and for ever. It stays outside of the repo (docs/android.md).
set -euo pipefail
folder="${1:-$HOME/topaz-android-key}"
if [ -e "$folder" ]; then echo "There is already something at $folder. Nothing was changed."; exit 1; fi
umask 077
mkdir -p "$folder"
trap 'rm -f "$folder/private.pem" "$folder/public.pem"' EXIT
password=$(openssl rand -hex 24)
openssl req -x509 -newkey rsa:4096 -sha256 -days 18250 -nodes -subj '/CN=Topaz' -keyout "$folder/private.pem" -out "$folder/public.pem" 2>/dev/null
PASSWORD="$password" openssl pkcs12 -export -name topaz -inkey "$folder/private.pem" -in "$folder/public.pem" -out "$folder/topaz.p12" -passout env:PASSWORD
rm -f "$folder/private.pem" "$folder/public.pem"
openssl base64 -A -in "$folder/topaz.p12" > "$folder/ANDROID_KEY.txt"
printf %s "$password" > "$folder/ANDROID_KEY_PASSWORD.txt"
cat <<END
The key is in $folder
1. Keep a copy of this folder somewhere safe, for example in your password manager. Without it, no update of the app is possible.
2. On GitHub, in the settings of the repo, under "Secrets and variables" > "Actions", add two secrets with "New repository secret":
   ANDROID_KEY            the content of $folder/ANDROID_KEY.txt
   ANDROID_KEY_PASSWORD   the content of $folder/ANDROID_KEY_PASSWORD.txt
END
