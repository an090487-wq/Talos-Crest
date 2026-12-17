# Talos Crest — Linux store submission

Developer / publisher: **Arman Babu Nadaf** (`github.com/an090487-wq`)
App ID: `com.talos.editor` · License: MIT · Homepage: https://github.com/an090487-wq/Talos-Crest

## Already prepared in this repo

- **AppStream metadata** — `app/src-tauri/metainfo/com.talos.editor.metainfo.xml`
  - Developer set to Arman Babu Nadaf, homepage/bugtracker, categories, keywords,
    content rating (OARS).
  - Validates clean: `appstreamcli validate --no-net <file>`
  - Installed into the `.deb` at `/usr/share/metainfo/com.talos.editor.metainfo.xml`
    via `tauri.linux.conf.json`.
- **Screenshots (store photos)** — `docs/screenshots/`
  - `talos-crest-editor.png` (default), `talos-crest-run-output.png`,
    `talos-crest-extensions.png`
  - Captured from the real app at 1280×688. The URLs in the metainfo point at
    `raw.githubusercontent.com/an090487-wq/Talos-Crest/main/...`, so they only
    resolve **after these files are committed and pushed to GitHub `main`**.
- **Flatpak manifest** — `packaging/flatpak/com.talos.editor.yaml` (+ `.desktop`)
  - Builds and installs locally (see below), GNOME 51 runtime (ships
    `libwebkit2gtk-4.1`, which Tauri needs; the Freedesktop runtime does not).
    Verified 2026-12-17: GNOME 51 provides `libwebkit2gtk-4.1.so.0.24.7`
    (GNOME 48 went end-of-life 2026-03-24 and must not be used for Flathub).

## 1. .deb → GNOME Software / KDE Discover / Ubuntu App Center

```sh
cd app && npm install && npm run tauri build -- --bundles deb
```

The `.deb` bundles the AppStream metadata, icon, publisher
(Arman Babu Nadaf, from `tauri.linux.conf.json`) and description, so software
centers show Talos Crest with photos when a user installs the package or adds
a repository that serves it. There is no central "submit a .deb" form for
GNOME Software — distribution is via the package itself / a repo, or Flathub
(below). Ubuntu App Center additionally accepts Snap/.deb submissions through
the publisher dashboard if you want a store listing there.

## 2. Flatpak → Flathub (the main Linux store listing)

Local build & test (uses the prebuilt `target/release/talos-gui` binary):

```sh
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install -y --user flathub org.gnome.Platform/x86_64/51 org.gnome.Sdk/x86_64/51
flatpak-builder --user --install --force-clean /tmp/flatpak-build packaging/flatpak/com.talos.editor.yaml
flatpak run com.talos.editor
```

Before submitting to Flathub, convert the manifest to a **source build**
(Flathub does not accept prebuilt binaries):

1. Tag a release in `an090487-wq/Talos-Crest` (e.g. `v0.1.0`).
2. In the submission repo (`flathub/com.talos.editor`), replace the `file`
   source with a `git` source at that tag, and add:
   - a Rust module built offline from vendored crates
     (`cargo vendor` → generated `cargo-sources.json`),
   - a Node module to build the frontend offline
     (vendored `node_modules` from `app/`).
3. Keep the runtime on the latest GNOME Platform that still ships
   `libwebkit2gtk-4.1` (currently 51; check with
   `flatpak run --command=sh com.talos.editor -c 'find /usr -name "*webkit2gtk*"'`).
4. Open a PR on https://github.com/flathub/flathub with the manifest at
   `com.talos.editor.yaml`; reviewers check the build, AppStream metadata,
   icon (512×512, installed as `com.talos.editor.png`), and screenshots.

## 3. After pushing screenshots

The AppStream screenshot URLs must return HTTP 200 — verify with:

```sh
appstreamcli validate app/src-tauri/metainfo/com.talos.editor.metainfo.xml
```

(no `screenshot-image-not-found` warnings). Until the files are pushed, run
with `--no-net` for offline validation.
