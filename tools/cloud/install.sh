#!/usr/bin/env bash
# Debian 13 x86_64 Cloud workspace, with the four repositories as siblings.
set -euo pipefail
script_directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
bootstrap_python=$(python3 -c 'import sys; print(sys._base_executable)')
source "$script_directory/environment.sh"
repositories_directory="${MANGO_REPOSITORIES_ROOT:-/workspace}"
mkdir -p "$MANGO_CLOUD_ROOT/downloads" "$MANGO_CLOUD_ROOT/tools" "$MANGO_CLOUD_ROOT/logs"
for command_name in curl tar dpkg-deb node npm python3 ffmpeg chromium; do
    command -v "$command_name" >/dev/null || { echo "Missing prerequisite $command_name" >&2; exit 1; }
done
download_cloud_archive() {
    local archive_name="$1" archive_url="$2" archive_sha="$3"
    local archive_path="$MANGO_CLOUD_ROOT/downloads/$archive_name"
    if [[ ! -f "$archive_path" ]]; then
        curl --fail --location --retry 2 "$archive_url" --output "$archive_path.part"
        printf '%s  %s\n' "$archive_sha" "$archive_path.part" | sha256sum --check -
        mv "$archive_path.part" "$archive_path"
    fi
    printf '%s  %s\n' "$archive_sha" "$archive_path" | sha256sum --check -
}
download_cloud_archive go.tar.gz https://go.dev/dl/go1.27.5.linux-amd64.tar.gz 174b28eaedab04ef98bf14ee72d24122d14f66fcde618c76028b61d9f88fff91
[[ -x "$MANGO_CLOUD_ROOT/tools/go/bin/go" ]] || tar -xzf "$MANGO_CLOUD_ROOT/downloads/go.tar.gz" -C "$MANGO_CLOUD_ROOT/tools"
download_cloud_archive jdk21.tar.gz 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2.tar.gz' bb8a93f9ae6e7a693b2b721e85dbeff26ae1a77447985a8d7afcdd9c7cf6222e
if [[ ! -x "$JAVA_HOME/bin/javac" ]]; then
    mkdir -p "$JAVA_HOME"
    tar -xzf "$MANGO_CLOUD_ROOT/downloads/jdk21.tar.gz" --strip-components=1 -C "$JAVA_HOME"
fi
download_cloud_archive postgresql-17.deb https://deb.debian.org/debian/pool/main/p/postgresql-17/postgresql-17_17.12-0+deb13u1_amd64.deb 72443dcedfa0bdfa79dafdf414c18498b89929eeee1555e987c87154f3082fea
download_cloud_archive postgresql-client-17.deb https://deb.debian.org/debian/pool/main/p/postgresql-17/postgresql-client-17_17.12-0+deb13u1_amd64.deb 53466b127f3f6e95c7a30352db7fcdd7b83d2143a03efbdcd005032b5047aa83
if [[ ! -x "$MANGO_CLOUD_ROOT/tools/postgres/usr/lib/postgresql/17/bin/postgres" ]]; then
    dpkg-deb -x "$MANGO_CLOUD_ROOT/downloads/postgresql-17.deb" "$MANGO_CLOUD_ROOT/tools/postgres"
    dpkg-deb -x "$MANGO_CLOUD_ROOT/downloads/postgresql-client-17.deb" "$MANGO_CLOUD_ROOT/tools/postgres"
fi
download_cloud_archive rustup-init https://static.rust-lang.org/rustup/archive/1.29.3/x86_64-unknown-linux-gnu/rustup-init b1c8cb14e30889e7e2999e6b69e62d9e9b9ffc0f4df8180564d306d9680e6c55
if [[ ! -x "$CARGO_HOME/bin/rustup" ]]; then
    chmod +x "$MANGO_CLOUD_ROOT/downloads/rustup-init"
    "$MANGO_CLOUD_ROOT/downloads/rustup-init" -y --no-modify-path --profile minimal --default-toolchain 1.91.0 --target wasm32-unknown-unknown
fi
download_cloud_archive wasm-bindgen.tar.gz https://github.com/wasm-bindgen/wasm-bindgen/releases/download/0.2.130/wasm-bindgen-0.2.130-x86_64-unknown-linux-musl.tar.gz 9687f3bb551b9f66f37ed32a40d7913a00f7962db653054e56857bc306c3227f
[[ -x "$MANGO_CLOUD_ROOT/tools/wasm-bindgen-0.2.130-x86_64-unknown-linux-musl/wasm-bindgen" ]] || tar -xzf "$MANGO_CLOUD_ROOT/downloads/wasm-bindgen.tar.gz" -C "$MANGO_CLOUD_ROOT/tools"
if [[ ! -x "$MANGO_CLOUD_ROOT/python/bin/python" ]]; then
    "$bootstrap_python" -m venv "$MANGO_CLOUD_ROOT/python"
fi
"$MANGO_CLOUD_ROOT/python/bin/python" -m pip install -r "$script_directory/requirements.txt"
cp "$script_directory/package.json" "$script_directory/package-lock.json" "$MANGO_CLOUD_ROOT/tools/"
npm ci --prefix "$MANGO_CLOUD_ROOT/tools" --no-audit --no-fund
for repository_name in socialnet cloudbox mango-ecosystem/mango-docs mango-ecosystem/mango-identity-sync; do
    (cd "$repositories_directory/$repository_name" && go mod download)
done
for repository_name in mango-ecosystem/mango-portal mango-messenger/backend/landing; do
    (cd "$repositories_directory/$repository_name" && npm ci --ignore-scripts --no-audit --no-fund)
done
(cd "$repositories_directory/mango-messenger/crypto/mango-e2ee" && bash scripts/build.sh web)
go version
javac -version
postgres --version
