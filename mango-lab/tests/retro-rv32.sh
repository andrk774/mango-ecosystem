#!/usr/bin/env bash
# Use as RETRO_CC=tests/retro-rv32.sh RETRO_RUNNER=qemu-riscv32
set -euo pipefail
exec riscv32-esp-elf-gcc -mno-relax -march=rv32imc -mabi=ilp32 \
  -ffreestanding -nostdlib -static -O2 "$(dirname "$0")/retro-rv32.c" "$@"
