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
- **Flatpak manifest (local)** — `packaging/flatpak/com.talos.editor.yaml` (+ `.desktop`)
  - Packages the prebuilt `target/release/talos-gui` binary for local testing.
  - GNOME 51 runtime (ships `libwebkit2gtk-4.1`, which Tauri needs; the
    Freedesktop runtime does not). Verified 2026-12-17: GNOME 51 provides
    `libwebkit2gtk-4.1.so.0.24.7` (GNOME 48 went end-of-life 2026-03-24 and
    must not be used for Flathub).
- **Flathub submission manifest (source build)** — `packaging/flathub/`
  - `com.talos.editor.yaml` — builds from git tag `v0.1.0` with vendored
    Rust crates (`cargo-sources.json`, offline) and an offline npm cache
    (`node-sources.json`). Rust 1.99.1 and Node 22.23.4 toolchains are
    bundled as pinned archives, installed to staging, and stripped before
    the app is finished (the GNOME SDK ships neither).
  - Validated 2026-12-17: full source build succeeds locally
    (`flatpak-builder --user --install`), installed app is 20.5 MB on
    GNOME 51 with no toolchain remnants, and `flatpak-builder-lint`
    reports no errors.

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
the publisher dashboard if you want a store listing there. Note: Ubuntu App
Center shows sideloaded .debs as "potentially unsafe / unknown publisher"
regardless of metadata; the publisher name and licence appear properly in
GNOME Software/KDE Discover (AppStream) and on Flathub.

## 2. Flatpak → Flathub (the main Linux store listing)

Local test build (prebuilt binary):

```sh
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install -y --user flathub org.gnome.Platform/x86_64/51 org.gnome.Sdk/x86_64/51
flatpak-builder --user --install --force-clean /tmp/flatpak-build packaging/flatpak/com.talos.editor.yaml
flatpak run com.talos.editor
```

Submit the source-build manifest in `packaging/flathub/` (per
https://docs.flathub.org/docs/for-app-authors/submission):

1. Fork https://github.com/flathub/flathub with *"Copy the master branch
   only"* **unchecked**.
2. Clone your fork's `new-pr` branch and create a submission branch from it.
3. Copy `com.talos.editor.yaml`, `cargo-sources.json` and
   `node-sources.json` from `packaging/flathub/` into the fork root,
   commit and push.
4. Open a pull request against the **`new-pr`** base branch (not `master`),
   title: **"Add com.talos.editor"**. Explain the permissions in the PR:
   `--filesystem=home` because an editor must open, save and watch files in
   place; the app itself needs no network and has no telemetry.
5. When reviewers are ready, comment `bot, build` for a test build.

Before submitting, re-run locally (docs recommend building with
`org.flatpak.Builder`):

```sh
flatpak run --command=flathub-build org.flatpak.Builder --install \
  packaging/flathub/com.talos.editor.yaml
flatpak run --command=flatpak-builder-lint org.flatpak.Builder \
  manifest packaging/flathub/com.talos.editor.yaml
```

Regenerating after dependency changes:

- Bump the `tag`/`commit` in the manifest's git source to a new release tag.
- `flatpak-cargo-generator Cargo.lock -o packaging/flathub/cargo-sources.json`
- Node sources **must** be generated from a clean copy of `package.json` +
  `package-lock.json` with no `node_modules/` directory present — otherwise
  the generator misclassifies installed packages as local sources and omits
  them: `flatpak-node-generator npm <clean-copy>/package-lock.json --no-xdg-layout -o packaging/flathub/node-sources.json`
- Build from a path without spaces (the generated node patch script breaks
  otherwise).

Known limitations: x86_64 only for now (pinned x86_64 toolchain archives);
aarch64 support means adding arm64 Rust/Node archives and arch-conditional
sources to the manifest.

## 3. After pushing screenshots

The AppStream screenshot URLs must return HTTP 200 — verify with:

```sh
appstreamcli validate app/src-tauri/metainfo/com.talos.editor.metainfo.xml
```

(no `screenshot-image-not-found` warnings). Until the files are pushed, run
with `--no-net` for offline validation.
