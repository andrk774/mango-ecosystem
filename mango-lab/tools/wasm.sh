#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
"${ZIG:-zig}" cc -target wasm32-freestanding -Oz -nostdlib -fno-builtin -Wl,--no-entry -Wl,--export-memory -Wl,--export=tick -Wl,--export=pixels -Wl,--export=points -Wl,--export=mode -Wl,--export=health retro/main/orbit.c -o retro/orbit.wasm
