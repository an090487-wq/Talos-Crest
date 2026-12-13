# Writing Talos extensions

Talos extensions are plain JSON manifests (`.talosext.json`). No build
step, no account, no server: author one file, validate it, install it,
share it.

## Quick start

1. In Talos: **Extensions** (rail icon ⧉) → **Create…** → pick a kind.
   A starter manifest opens in the editor.
2. Edit it (keep `id` lowercase letters/digits/hyphens, `version`
   semantic like `0.1.0`).
3. **Ctrl+K → "Validate Extension Manifest"** for instant feedback.
4. Save the file, then in the market: **Install from file…** — or host
   the file anywhere and share the link for **Import from URL…**.

Installed extensions live in your Talos data directory and survive
restarts. Uninstalling, enabling/disabling, and rollback are handled by
the market UI.

## Kinds

| Kind       | Purpose                                  | Required section        |
| ---------- | ---------------------------------------- | ----------------------- |
| `snippets` | Editor snippet packs                     | `snippets: [{prefix, body, label?, description?, languages?}]` (1–200) |
| `language` | New language: run/build/LSP definition   | `language: {id, name, extensions, run?, build?, lsp?, paths}` |
| `theme`    | UI + editor + syntax colors              | `theme: {dark, ui, editor, syntax}` |
| `icon-pack`| File-type icon mappings                  | `iconPack: {default, mappings}` (1–500) |
| `template` | Starter files from the Templates tab     | `templates: [{label, filename, content}]` |

Common fields: `id`, `name`, `kind`, `version` (required), plus
`author`, `publisher`, `description`, `license`, `free`, `homepage`,
`dependencies` (ids of extensions that must be installed first).

## Permissions

Language extensions that can run code declare
`"permissions": ["process.execution"]`. Talos asks the user to approve
that exact command at install time; nothing executes during install or
activation. No other permissions exist — an extension cannot request
capabilities outside this list.

## Sharing

- **File**: send the `.talosext.json` — friends use Install from file.
- **URL**: host it anywhere (GitHub raw, gist, your site) — friends use
  Import from URL (https only; http allowed on localhost).
- **Registry**: to join the bundled offline market, add the manifest to
  `registry/extensions/` in the Talos repo and register its checksum in
  `registry/index.json` (see existing entries for the format).
