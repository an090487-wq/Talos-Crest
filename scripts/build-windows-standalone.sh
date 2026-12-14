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
# Extracted (dpkg -x) toolchains lack alternatives symlinks; restore them
# when a -posix driver is present but the plain name is missing.
for pair in "${MINGW_BIN:-}:x86_64-w64-mingw32-gcc:x86_64-w64-mingw32-gcc-posix" \
            "${MINGW_BIN:-}:x86_64-w64-mingw32-g++:x86_64-w64-mingw32-g++-posix"; do
  IFS=: read -r bindir link target <<< "$pair"
  if [[ -n "$bindir" && -e "$bindir/$target" && ! -e "$bindir/$link" ]]; then
    ln -sf "$target" "$bindir/$link"
  fi
done
# C dependencies (sqlite3 via cc-rs) need an explicit cross compiler on
# clean target dirs; the linker var alone is not enough.
export CC_x86_64_pc_windows_gnu="${CC_x86_64_pc_windows_gnu:-x86_64-w64-mingw32-gcc}"
export AR_x86_64_pc_windows_gnu="${AR_x86_64_pc_windows_gnu:-x86_64-w64-mingw32-ar}"
export CXX_x86_64_pc_windows_gnu="${CXX_x86_64_pc_windows_gnu:-x86_64-w64-mingw32-g++}"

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
