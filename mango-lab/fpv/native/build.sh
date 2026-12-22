#!/usr/bin/env bash
# Linux packaging. Run npm run build first to refresh the standalone game.
set -euo pipefail
native=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$native/../.." && pwd)
out=${1:-"$root/dist/devices"}
target=${2:-all}
mkdir -p "$out"
out=$(cd "$out" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
html="$root/Mango-FPV.html"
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
  go build -mod=readonly -trimpath -ldflags='-H=windowsgui -s -w -buildid=' -o "$out/Mango-FPV.exe" .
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
  # Single-build test certificate only. Never read or persist a user's signing keys.
  export MANGO_PASS
  MANGO_PASS=$(openssl rand -hex 16)
  keytool -genkeypair -keystore test.p12 -storetype PKCS12 -storepass:env MANGO_PASS \
    -alias local -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=Mango FPV Local Test"
  "$tools/apksigner" sign --ks test.p12 --ks-pass env:MANGO_PASS --v4-signing-enabled false \
    --out "$out/Mango-FPV.apk" aligned.apk
  "$tools/apksigner" verify --verbose "$out/Mango-FPV.apk"
  "$tools/zipalign" -c 4 "$out/Mango-FPV.apk"
)

firmware() (
  arduino-cli compile -j 2 --fqbn esp32:esp32:esp32 --build-path "${MANGO_ARDUINO_BUILD:-$work/arduino}" \
    --output-dir "$work/firmware" "$root/fpv/timer/MangoTelemetry"
  cp "$work/firmware/MangoTelemetry.ino.merged.bin" "$out/MangoTelemetry-DevKit.bin"
)

case "$target" in
  windows) windows ;;
  android) android ;;
  firmware) firmware ;;
  all) windows; android; firmware ;;
  *) echo 'Usage: build.sh [output] [all|windows|android|firmware]' >&2; exit 2 ;;
esac
echo "Mango FPV · $out"
