set -euo pipefail

cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
version="$(target/release/pocketweb --version | cut -d ' ' -f 2)"
install -Dm755 target/release/pocketweb "$staging/usr/bin/pocketweb"
install -Dm644 frontend/public/mark.svg "$staging/usr/share/icons/hicolor/scalable/apps/pocketweb.svg"
install -Dm644 LICENSE "$staging/usr/share/doc/pocketweb/copyright"
install -Dm644 node_modules/@fontsource-variable/manrope/LICENSE "$staging/usr/share/doc/pocketweb/licenses/Manrope-OFL.txt"
install -Dm644 node_modules/@fontsource-variable/newsreader/LICENSE "$staging/usr/share/doc/pocketweb/licenses/Newsreader-OFL.txt"
for copyright in .deps/vendor/usr/share/doc/librust-*/copyright; do
    if [[ -f "$copyright" ]]; then
        crate="$(basename "$(dirname "$copyright")")"
        install -m644 "$copyright" "$staging/usr/share/doc/pocketweb/licenses/$crate.txt"
    fi
done
mkdir -p "$staging/DEBIAN" "$staging/usr/share/applications" release
cat > "$staging/usr/share/applications/pocketweb.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=PocketWeb
Comment=Save and read web pages offline
Exec=pocketweb --open
Icon=pocketweb
Terminal=false
Categories=Network;Utility;
StartupNotify=false
DESKTOP
libc="$(objdump -T target/release/pocketweb | sed -nE 's/.*\(GLIBC_([0-9.]+)\).*/\1/p' | sort -V | tail -1)"
cat > "$staging/DEBIAN/control" <<EOF_CONTROL
Package: pocketweb
Version: $version
Architecture: $(dpkg --print-architecture)
Maintainer: PocketWeb contributors
Depends: libc6 (>= $libc), libgcc-s1, ca-certificates, xdg-utils
Section: web
Priority: optional
Description: Save and read web pages offline
 PocketWeb runs locally and opens a private reading library in your browser.
EOF_CONTROL
dpkg-deb --root-owner-group --build "$staging" "release/pocketweb_${version}_$(dpkg --print-architecture).deb"
