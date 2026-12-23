#!/usr/bin/env bash
# Linux packaging. Run npm run build first to refresh the standalone Studio app.
set -euo pipefail
native=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$native/../.." && pwd)
out=${1:-"$root/dist/devices"}
target=${2:-all}
mkdir -p "$out"
out=$(cd "$out" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
html="$root/Mango-Studio.html"
licenses="$native/Mango-Devices-LICENSES.txt"
cp "$licenses" "$out/"

icon() {
  if [[ ! -f "$work/icon.png" ]]; then
    XDG_CONFIG_HOME="$work/config" XDG_CACHE_HOME="$work/cache" inkscape "$native/icon.svg" --export-filename="$work/icon.png"
  fi
}

windows() (
  icon
  mkdir "$work/windows"
  cp "$native"/windows/* "$html" "$licenses" "$work/windows/"
  cd "$work/windows"
  magick ../icon.png -define icon:auto-resize=256,64,48,32,16 icon.ico
  export GOFLAGS=-buildvcs=false
  go tool rsrc -manifest app.manifest -ico icon.ico
  export GOOS=windows GOARCH=amd64 CGO_ENABLED=0
  go vet ./...
  go build -mod=readonly -trimpath -ldflags='-H=windowsgui -s -w -buildid=' -o "$out/Mango-Studio.exe" .
)

linux() (
  dest=$(mktemp -d "$work/launcher.XXXXXX")
  cp "$native"/linux/main.go "$html" "$licenses" "$dest/"
  cd "$dest"
  export GOOS=${1:-linux} GOARCH=${2:-amd64} CGO_ENABLED=0
  go vet main.go
  go build -trimpath -ldflags="-s -w -buildid=" -o "$out/Mango-Studio-${3:-linux-x64}" main.go
)

android() (
  icon
  tools=${ANDROID_BUILD_TOOLS:-"${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/35.0.0"}
  jar=${ANDROID_JAR:-"${ANDROID_HOME:?Set ANDROID_HOME}/platforms/android-35/android.jar"}
  mkdir -p "$work/android"/{assets,res/drawable-nodpi,classes}
  cd "$work/android"
  cp ../icon.png res/drawable-nodpi/
  cp "$html" "$licenses" "$native/android/files.js" assets/
  javac -Xlint:-options -encoding UTF-8 --release 8 -classpath "$jar" -d classes "$native/android/FlightActivity.java"
  "$tools/d8" -JXmx512m --lib "$jar" --min-api 26 --release --output . classes/lab/mango/fpv/*.class
  "$tools/aapt2" compile --dir res -o compiled.zip
  "$tools/aapt2" link -I "$jar" --manifest "$native/android/AndroidManifest.xml" -A assets -o game.apk compiled.zip
  touch -t 198001010000 classes.dex
  zip -qX game.apk classes.dex
  "$tools/zipalign" -f 4 game.apk aligned.apk
  if [[ ${1:-test} == release ]]; then
    keystore=${MANGO_KEYSTORE:?Use an absolute path to your publisher PKCS12}
    alias=${MANGO_ALIAS:?Set signing alias}
    : "${MANGO_PASS:?Set signing password in protected environment}"
    expected=${MANGO_CERT_SHA256:?Set expected signing certificate SHA256 without separators}
  else
    keystore=test.p12
    alias=local
    export MANGO_PASS
    MANGO_PASS=$(openssl rand -hex 16)
    keytool -genkeypair -keystore test.p12 -storetype PKCS12 -storepass:env MANGO_PASS \
      -alias local -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=Mango Studio Local Test"
  fi
  "$tools/apksigner" sign --ks "$keystore" --ks-key-alias "$alias" --ks-pass env:MANGO_PASS --v4-signing-enabled false \
    --out signed.apk aligned.apk
  "$tools/apksigner" verify --verbose --print-certs signed.apk > cert.txt
  "$tools/zipalign" -c 4 signed.apk
  if [[ ${1:-test} == release ]]; then
    actual=$(awk '/^Signer #1 certificate SHA-256 digest:/ {print $NF}' cert.txt)
    [[ "$expected" =~ ^[a-fA-F0-9]{64}$ && ${expected,,} == "$actual" ]] || { echo "Publisher certificate mismatch" >&2; exit 1; }
    if [[ -n ${MANGO_PREVIOUS_APK:-} ]]; then
      "$tools/apksigner" verify --print-certs "$MANGO_PREVIOUS_APK" > prev.txt
      grep -Fxq "Signer #1 certificate SHA-256 digest: $actual" prev.txt || { echo "Previous publisher mismatch" >&2; exit 1; }
      for file in "$MANGO_PREVIOUS_APK" signed.apk; do
        "$tools/aapt" dump badging "$file" | awk -F"'" '/^package:/ {print $2, $4}' >> packages
      done
      awk '$1!="lab.mango.fpv" {bad=1} NR==1{old=$2} END{exit bad || NR!=2 || $2+0<=old+0}' packages || { echo "Package or version mismatch" >&2; exit 1; }
    fi
  fi
  cp signed.apk "$out/Mango-Studio.apk"
)

firmware() (
  for sketch in MangoTelemetry MangoGate; do
    arduino-cli compile -j 2 --fqbn esp32:esp32:esp32 --build-path "${MANGO_ARDUINO_BUILD:-$work/arduino}/$sketch" \
      --output-dir "$work/firmware" "$root/fpv/timer/$sketch"
    cp "$work/firmware/$sketch.ino.merged.bin" "$out/$sketch-DevKit.bin"
  done
)

case "$target" in
  windows) windows ;;
  android) android ;;
  firmware) firmware ;;
  linux) linux ;;
  linux-arm64) linux linux arm64 linux-arm64 ;;
  macos-arm64) linux darwin arm64 macos-arm64 ;;
  android-release) android release ;;
  all) windows; linux; linux linux arm64 linux-arm64; linux darwin arm64 macos-arm64; android; firmware ;;
  *) echo 'Usage: build.sh [output] [all|windows|linux|linux-arm64|macos-arm64|android|android-release|firmware]' >&2; exit 2 ;;
esac
echo "Mango Studio · $out"
