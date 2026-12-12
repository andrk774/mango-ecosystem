#!/usr/bin/env bash
# Source from the checkout to select user-owned tools and caches.
export MANGO_CLOUD_ROOT="${MANGO_CLOUD_ROOT:-/workspace/.mango-cloud}"
export JAVA_HOME="$MANGO_CLOUD_ROOT/tools/jdk21"
export CARGO_HOME="$MANGO_CLOUD_ROOT/cargo"
export RUSTUP_HOME="$MANGO_CLOUD_ROOT/rustup"
export GRADLE_USER_HOME="$MANGO_CLOUD_ROOT/gradle"
export GOPATH="$MANGO_CLOUD_ROOT/gopath"
export GOCACHE="$MANGO_CLOUD_ROOT/gocache"
export PIP_CACHE_DIR="$MANGO_CLOUD_ROOT/pip-cache"
export npm_config_cache="$MANGO_CLOUD_ROOT/npm-cache"
export NODE_PATH="$MANGO_CLOUD_ROOT/tools/node_modules${NODE_PATH:+:$NODE_PATH}"
export PATH="$MANGO_CLOUD_ROOT/python/bin:$MANGO_CLOUD_ROOT/tools/go/bin:$MANGO_CLOUD_ROOT/tools/postgres/usr/lib/postgresql/17/bin:$JAVA_HOME/bin:$CARGO_HOME/bin:$MANGO_CLOUD_ROOT/tools/wasm-bindgen-0.2.130-x86_64-unknown-linux-musl:$MANGO_CLOUD_ROOT/tools/node_modules/.bin:$PATH"
export CHROME_PATH="${CHROME_PATH:-/usr/bin/chromium}"
