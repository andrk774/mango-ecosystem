#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
target=$1
case "$target" in
    gate) fqbn=esp32:esp32:esp32; folder=fpv/timer/MangoGate;;
    telemetry) fqbn=esp32:esp32:esp32; folder=fpv/timer/MangoTelemetry;;
    robot) fqbn=esp32:esp32:esp32; folder=robot/Robot;;
    lamp) fqbn=esp32:esp32:esp32; folder=mqtt/examples/MangoLamp;;
    rc) fqbn=esp32:esp32:esp32cam; folder=rc/RC;;
    kvm) fqbn=esp32:esp32:XIAO_ESP32S3:USBMode=default,CDCOnBoot=cdc,PSRAM=opi; folder=kvm/KVM;;
    flow) fqbn=esp32:esp32:esp32; folder=flow/Light;;
    flow-s3) fqbn=esp32:esp32:esp32s3; folder=flow/LightS3;;
    *) echo "gate | telemetry | robot | lamp | rc | kvm | flow | flow-s3"; exit 1;;
esac
out="${OUT:-$PWD/out}/$target"
mkdir -p "$out"
arduino-cli compile -j 2 --fqbn "$fqbn" --output-dir "$out" --build-path "$out/build" "$folder"
