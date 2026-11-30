#!/usr/bin/env bash
# Build the single-file Windows Talos Crest executable.
#
# Set MINGW_BIN/MINGW_USR_BIN when the cross toolchain is not already on PATH,
# for example:
#   MINGW_BIN=/tmp/opencode/mingw-bin \
#   MINGW_USR_BIN=/tmp/opencode/mingw-local/usr/bin \
#   ./scripts/build-windows-standalone.sh
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
linker="${WINDOWS_LINKER:-x86_64-w64-mingw32-gcc}"

if [[ -n "${MINGW_BIN:-}" ]]; then
  export PATH="$MINGW_BIN:$PATH"
fi
if [[ -n "${MINGW_USR_BIN:-}" ]]; then
  export PATH="$MINGW_USR_BIN:$PATH"
fi

cd "$root/app"
CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER="$linker" \
  npm run tauri build -- --target x86_64-pc-windows-gnu --no-bundle

core="$root/target/x86_64-pc-windows-gnu/release/talos-gui.exe"
loader="$root/app/src-tauri/resources/WebView2Loader.dll"
staging="$root/release/windows/TalosCrest-Windows-x64"

rm -rf "$staging"
mkdir -p "$staging"
cp "$root/release/windows/README.txt" "$staging/README.txt"

TALOS_CORE_EXE="$core" TALOS_LOADER_DLL="$loader" \
  rustc --edition 2021 --target x86_64-pc-windows-gnu \
  -C linker="$linker" -C strip=symbols -O \
  "$root/app/src-tauri/launcher/main.rs" \
  -o "$staging/TalosCrest.exe"

cd "$root/release/windows"
rm -f TalosCrest-Windows-x64-portable.zip
zip -qr TalosCrest-Windows-x64-portable.zip TalosCrest-Windows-x64
timestamp="$(date +%Y%m%d-%H%M%S)"
cp TalosCrest-Windows-x64-portable.zip "TalosCrest-Windows-x64-portable-$timestamp.zip"
sha256sum TalosCrest-Windows-x64-portable.zip
