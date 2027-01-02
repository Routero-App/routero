#!/usr/bin/env bash
# The signed Android app to install by hand, from a commit that is already on prod.
# Usage: bash herramientas/build-apk.sh COMMIT VERSION BUILD_NUMBER PREVIOUS_APK KEY_FOLDER OUT_FOLDER
#   e.g. bash herramientas/build-apk.sh origin/prod 1.0.8 9 old/Routero-1.0.7.apk keys/ out/
# PREVIOUS_APK gives the production address and its public keys, and is what the new one is compared with: a phone only accepts an update
# signed with the same key and with a higher build number. KEY_FOLDER holds routero-release.jks and KEEP-PRIVATE.txt and is never in this
# repository; the password is not printed. Needs Java 21, Node 22 and Internet; installs the Android SDK in ~/android-sdk if it is missing.
# It works in a temporary clone, so this folder is not touched. About 5 min from nothing. Ends in "APK OK" or stops at the first failure.
set -euo pipefail
[ $# = 6 ] || { sed -n '2,8p' "$0"; exit 1; }
VERSION=$2 BUILD=$3 PREVIOUS=$(realpath "$4") KEYS=$(realpath "$5")
mkdir -p "$6"; OUT=$(realpath "$6")/Routero-$VERSION.apk
[ ! -e "$OUT" ] || { echo "$OUT already exists: give a new version"; exit 1; }
ROOT=$(git rev-parse --show-toplevel)
COMMIT=$(git rev-parse "$1")
git merge-base --is-ancestor "$COMMIT" origin/prod || { echo "$1 is not on prod"; exit 1; }

export ANDROID_HOME=${ANDROID_HOME:-$HOME/android-sdk}
TOOLS=$ANDROID_HOME/cmdline-tools/latest/bin
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
if [ ! -x "$TOOLS/sdkmanager" ]; then
  curl -fsS -o "$W/tools.zip" https://dl.google.com/android/repository/commandlinetools-linux-13114758_latest.zip
  mkdir -p "$ANDROID_HOME/cmdline-tools"
  unzip -q "$W/tools.zip" -d "$W/tools"; mv "$W/tools/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
fi
git clone -q "$ROOT" "$W/r"; git -C "$W/r" checkout -q --detach "$COMMIT"
cd "$W/r/app/native-app"
(npm ci --silent --prefix .. --workspaces=false >"$W/npm-app.log" 2>&1) & a=$!
npm ci --silent >"$W/npm-native.log" 2>&1; wait $a
SDK=$(grep -oE "compileSdk.*: *[0-9]+" node_modules/@capacitor/android/capacitor/build.gradle | grep -oE '[0-9]+$' | head -1)
[ -n "$SDK" ] || { echo "Capacitor's build.gradle does not say which Android SDK it needs"; exit 1; }
(yes || true) | "$TOOLS/sdkmanager" --licenses >/dev/null 2>&1 || true
"$TOOLS/sdkmanager" "platform-tools" "platforms;android-$SDK" "build-tools;$SDK.0.0" >"$W/sdk.log" 2>&1 || { tail -5 "$W/sdk.log"; exit 1; }
BT=$ANDROID_HOME/build-tools/$SDK.0.0

public() { unzip -p "$PREVIOUS" 'assets/public/js/*.js' | grep -aoE "$1" | sort -u; }
ROUTERO_SUPABASE_URL=$(public 'https://[a-z]{20}\.supabase\.co')
ROUTERO_SUPABASE_KEY=$(public 'sb_publishable_[A-Za-z0-9_-]+')
ROUTERO_TURNSTILE_SITEKEY=$(public '0x4[A-Za-z0-9_-]{18,}')
for v in "$ROUTERO_SUPABASE_URL" "$ROUTERO_SUPABASE_KEY" "$ROUTERO_TURNSTILE_SITEKEY"; do
  [ "$(printf '%s\n' "$v" | grep -c .)" = 1 ] || { echo "the previous APK does not carry exactly one address and one of each public key"; exit 1; }
done
export ROUTERO_SUPABASE_URL ROUTERO_SUPABASE_KEY ROUTERO_TURNSTILE_SITEKEY
export ROUTERO_VERSION_NAME=$VERSION ROUTERO_BUILD_NUMBER=$BUILD
step() { echo "→ $*"; "$@" >"$W/step.log" 2>&1 || { tail -30 "$W/step.log"; exit 1; }; }
step node scripts/prepare-web.js --produccion
step npx cap add android
step node scripts/generate-resources.js --nativo
step node scripts/prepare-native.js --android
step npx cap sync android
step node scripts/verify.js --www --nativo

export CM_KEYSTORE_PATH=$KEYS/routero-release.jks
CM_KEYSTORE_PASSWORD=$(sed -n 's/^password: *//p' "$KEYS/KEEP-PRIVATE.txt")
export CM_KEYSTORE_PASSWORD CM_KEY_PASSWORD=$CM_KEYSTORE_PASSWORD CM_KEY_ALIAS=routero
cd android
step ./gradlew assembleRelease --max-workers=2 --no-daemon
NEW=app/build/outputs/apk/release/app-release.apk

signer() { "$BT/apksigner" verify --print-certs "$1" 2>/dev/null | grep -i 'SHA-256 digest' | head -1; }
number() { "$BT/aapt2" dump badging "$1" 2>/dev/null | sed -n "s/^package: name='\([^']*\)' versionCode='\([^']*\)'.*/\1 \2/p"; }
[ -n "$(signer "$NEW")" ] && [ "$(signer "$NEW")" = "$(signer "$PREVIOUS")" ] || { echo "signed with another key: phones would refuse it"; exit 1; }
read -r newId newCode <<<"$(number "$NEW")"; read -r oldId oldCode <<<"$(number "$PREVIOUS")"
[ "$newId" = "$oldId" ] && [ "$newCode" -gt "$oldCode" ] || { echo "not an update: $oldId $oldCode → $newId $newCode"; exit 1; }
cp "$NEW" "$OUT"
echo "APK OK  $OUT  $newId $VERSION ($newCode), from ${COMMIT:0:7}, same key as $(basename "$PREVIOUS")"
