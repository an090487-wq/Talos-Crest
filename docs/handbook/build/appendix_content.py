"""Reference appendices for the Talos Crest Engineering Handbook."""

from __future__ import annotations

APPENDIX_PARTS = [
    {
        "num": "III",
        "title": "Reference and Field Manual",
        "subtitle": (
            "The lookup half of the book: templates, checklists, commands, language "
            "facts, architecture maps, patterns, metrics, and standards."
        ),
        "summary": (
            "Part III is designed to be used with a terminal open and a document due. "
            "Every artifact is short enough to copy, specific enough to act on, and "
            "honest about the toolchain it assumes. Nothing here depends on a Talos "
            "cloud service, a network connection, or an unstated installation."
        ),
        "chapters": [
            {
                "id": "ref-templates",
                "title": "Templates and Forms",
                "deck": (
                    "Copy-ready instruments for decisions, designs, incidents, tests, "
                    "releases, threats, migrations, deprecations, proposals, and reviews. "
                    "Replace the prompts; delete what does not change the outcome."
                ),
                "markup": r"""## How to Use These Templates

A template is a decision aid, not a compliance artifact. Copy the block, answer the
prompts that can change the decision, and delete the rest. A completed template that no
one reads is worse than a short note that someone uses. Each block below starts with the
minimum viable fields; add sections only when a real reader needs them.

| Template | Use when | Durable output |
|---|---|---|
| Architecture decision record | A choice is costly to reverse or likely to be questioned | One page in `docs/adr/` with status and consequences |
| Design document | Multiple people must agree on behavior before code | Approved design with alternatives and risks |
| Runbook | A service or release needs repeatable operation | Steps with verification and rollback |
| Incident timeline | An event needs a shared factual record | Timestamped log with sources and confidence |
| Postmortem | A significant failure needs learning | Causal analysis and owned actions |
| Test plan | Risk is high or coverage is disputed | Scope, cases, environments, exit criteria |
| Release checklist | An artifact will reach users | Evidence that the build, notes, and hashes match |
| Threat model worksheet | New trust boundary, data, or privilege | Assets, adversaries, mitigations, accepted risk |
| Migration plan | Persistent data or interfaces change | Expand/backfill/switch/contract sequence |
| Deprecation notice | A capability will be removed | Audience, date, replacement, migration path |
| RFC | A cross-team change needs comment | Problem, proposal, alternatives, decision |
| Code review checklist | A change needs review | Findings tied to risk, not taste |

> **Rule of thumb.** If a field has no plausible different answer, it is ceremony.
> If two reasonable reviewers could disagree about it, it belongs in the template.

## Architecture Decision Record

Use an ADR for a choice that constrains future work: a storage engine, a process
boundary, a protocol, a security model, a packaging strategy, or a public contract. The
record should be readable in five minutes and should still make sense two years later
without the author present.

```markdown
# ADR-0007: Use the Git CLI instead of a Git library

- Status: accepted
- Date: 2026-11-30
- Owner: source-control maintainers
- Supersedes: none
- Superseded by: none

## Context

Talos needs status, diff, stage, commit, branch, fetch, pull, push, ignore, and history
inside the editor. The product must work offline, must not silently rewrite history, and
must report failures in terms the user can act on. The workspace may be a repository
root or a subdirectory inside a larger repository.

## Forces

- Git behavior must match the user's installed Git, credential helper, hooks, and
  configuration; a library that reimplements object storage will drift.
- The webview must not receive arbitrary process execution.
- Operations must be explicit and cancellable, with bounded output.
- The app must remain installable without a Git development library.
- Errors from Git must be shown verbatim enough to diagnose, with secrets redacted.

## Options considered

1. Shell out to `git` from Rust with validated arguments and a fixed working directory.
2. Link a Git implementation library and expose a Rust API.
3. Call a hosted Git API for common operations.
4. Ask the user to use an external terminal only.

## Decision

Use option 1. The Rust core resolves the repository root, validates refs and paths,
builds a fixed argument vector, disables interactive prompts, bounds time and output,
and runs the installed `git` executable. The webview invokes named commands such as
`git_status` and `git_commit`; it never supplies a command line. Network operations run
only when the user presses Fetch, Pull, or Push. No hosted API is used for source control.

## Consequences

Positive: behavior follows the user's Git; hooks and credential helpers work; no Git
library to patch; failures are legible; the security boundary stays in Rust.

Negative: Git must be installed and on `PATH`; platform path and quoting differences
must be handled; parsing porcelain output needs tests; very old Git versions may lack
flags we rely on; large diffs need explicit limits.

## Follow-up

- Add an integration test for a repository whose root is above the workspace.
- Document that HTTPS remotes require a credential helper because prompts are disabled.
- Revisit if a supported platform cannot ship a Git binary and the product must run
  without one.
```

### ADR Quality Checks

- The title states the choice, not the topic.
- The context names the forces, including the constraint that makes the choice hard.
- At least two real alternatives are compared, including the status quo.
- Consequences include what becomes worse, not only what becomes better.
- Status, date, owner, and supersession links are present.
- The review trigger is concrete: a platform, scale, or requirement change.

## Design Document

A design document is for behavior that is too large for one pull request and too
uncertain for direct implementation. It should let a reviewer who was not in the
discussion predict what will be built, what will not, and how failure will be handled.

```markdown
# Design: Crash-safe editor session restore

- Author: editor team
- Reviewers: workspace, Rust core, accessibility
- Status: draft | review | accepted | superseded
- Target release: 0.2
- Related: ADR-0011, issue #482

## Problem

A window can close with unsaved buffers, a stale PDF pane, and a restored layout. Today
the session file is written on a timer; a crash between writes loses the last edits and
can restore tabs that point at deleted files. Users cannot tell what was restored versus
what was reopened.

## Goals

- Restore open tabs, active tab, cursor and scroll position, and per-window layout.
- Never restore stale text over a file changed on disk.
- Surface a clear notice when a buffer could not be restored.
- Keep the save path off the keystroke path.

## Non-goals

- Cloud sync, multi-device sessions, or account identity.
- Restoring undo history across process restarts.
- Recovering files deleted outside Talos.

## Users and scenarios

1. A writer closes the lid; the OS kills the process; on restart the dirty buffer returns.
2. A developer deletes a file in another tool; on restart the tab reports a missing file.
3. A user opens two windows; each restores its own layout and active file.

## Proposed behavior

- Persist a session snapshot after a debounce and on window close request.
- Store `path`, `dirty`, `cursor`, `scroll`, `languageId`, and `lastKnownRevision`.
- On restore, stat each path. If the revision changed, open the file read-only and keep
  the recovered text in a side buffer labelled "Recovered copy".
- If the path is missing, show a recoverable tab with the last text and a Save As action.
- If the snapshot is corrupt, ignore it and start clean with a single diagnostic event.

## Data and state

| Field | Type | Source | Retention |
|---|---|---|---|
| windowLabel | string | Tauri window | lifetime |
| tabs | array | editor state | latest snapshot |
| activeTabId | string | tab model | latest snapshot |
| layout | object | layout module | latest snapshot |
| revision | string | file snapshot | per save |

## Failure handling

- Write to a temporary file, fsync where supported, then rename.
- Keep the previous snapshot until the new one parses.
- Bound snapshot size and the number of remembered closed tabs.
- If restore takes longer than 150 ms, show the shell first and restore tabs progressively.

## Alternatives

1. Restore only file paths, not text. Cheaper, but loses exactly the work users care about.
2. Write every keystroke to a journal. Safer, but adds I/O and complexity on the typing path.
3. Use a database for session state. More queryable, but a new dependency for one document.

## Risks

- Snapshot writes may race with window close; mitigate with a close watchdog and atomic rename.
- A stale revision may overwrite a changed file; mitigate with read-only recovery.
- Large sessions may exceed a size budget; mitigate with text caps and a visible notice.

## Test plan

- Unit: snapshot encode/decode, corrupt input, revision mismatch, missing path.
- Integration: crash simulation, close during write, two windows, read-only disk.
- Manual: restore with 20 tabs, a 10 MB file, a deleted file, and a 150% UI scale.

## Rollout

Ship behind a local setting for one release, log only local counts, then enable by default.
No telemetry leaves the machine.
```

### Design Review Prompts

1. Which requirement in this document is not observable by a user or a test?
2. What does the system do when the new dependency is missing?
3. Which state is authoritative when two copies disagree?
4. What is the smallest version that can ship and teach us something?
5. Which failure is silent today, and how will it become loud?

## Runbook

A runbook is written for a tired person at an inconvenient hour. Use imperative steps,
explicit paths, expected output, and a rollback. Do not explain the architecture unless
the explanation changes a step.

```markdown
# Runbook: Release Talos Crest Linux AppImage

## Scope

Builds, verifies, and publishes the x86_64 Linux AppImage. Does not cover Windows,
Android, or store distribution.

## Preconditions

- Clean worktree on the release commit; `git status --porcelain` is empty.
- Node, Rust, and Tauri Linux prerequisites installed.
- At least 8 GB free disk and a working Chromium for the handbook, if included.
- Release notes drafted and reviewed.

## Procedure

1. Confirm the version and commit.
   `git rev-parse --short HEAD` and `grep '^version' app/src-tauri/Cargo.toml`.
   Expected: the version in the release note matches both.
2. Install frontend dependencies from the lockfile.
   `cd app && npm ci`
   Expected: exit 0, no peer-dependency error that changes the build.
3. Build the AppImage.
   `npm run tauri build -- --bundles appimage`
   Expected: an artifact under `target/release/bundle/appimage/`.
4. Copy the artifact to the release directory using the canonical name.
   `cp .../TalosCrest*.AppImage release/appimage/TalosCrest-Linux-x86_64.AppImage`
5. Record the checksum.
   `sha256sum release/appimage/TalosCrest-Linux-x86_64.AppImage`
   Expected: a 64-character digest; update `release/README.md`.
6. Verify the published hash.
   `./scripts/verify-release.sh`
   Expected: every file prints OK.
7. Smoke test with networking disabled.
   Launch the AppImage, open a workspace, edit, save, run a Python file if installed.
   Expected: editor works; missing tools are reported honestly.
8. Tag and publish only after steps 1-7 pass.

## Rollback

- If the artifact fails smoke test, delete the copied artifact and restore the previous
  canonical file from the last known-good timestamped copy.
- If the hash is wrong, do not publish; rebuild from the clean commit and repeat.
- If the release note is wrong but the artifact is good, correct the note and re-verify.

## Escalation

- Build failure: release owner.
- Security concern: security owner; stop publication.
- Data-loss report: incident commander; preserve logs and the artifact.
```

> **Runbook test.** Hand it to someone who did not write it, on a machine that is not
> yours, with the network off. Every place they stop is a missing step or an unstated
> assumption.

## Incident Timeline

The timeline is the factual spine of an incident review. Record what was observed, when,
by whom, and from which source. Separate observation from interpretation. Use UTC and
include the clock source when clocks may disagree.

```markdown
# Incident timeline: INC-2026-11-30-01

- Severity: SEV-2
- Commander: name
- Scribe: name
- Start (first symptom): 2026-11-30 09:14 UTC
- Detection: 2026-11-30 09:18 UTC
- Mitigated: 2026-11-30 09:41 UTC
- Resolved: 2026-11-30 10:05 UTC

| Time (UTC) | Actor | Type | Observation or action | Source | Confidence |
|---|---|---|---|---|---|
| 09:14 | user report | symptom | Save appears to hang on a 12 MB file | support ticket | high |
| 09:16 | on-call | check | Reproduced on Linux, not on Windows | local test | high |
| 09:18 | on-call | detection | Error rate alert for save timeouts | local dashboard | high |
| 09:22 | commander | action | Declared SEV-2, opened bridge | incident log | high |
| 09:25 | editor owner | hypothesis | Large-file diff runs on the UI thread | code reading | medium |
| 09:30 | editor owner | action | Disabled live diff above 2 MB | config change | high |
| 09:34 | on-call | verification | Save latency back under 200 ms in reproduction | local test | high |
| 09:41 | commander | action | Mitigation confirmed for affected users | support replies | medium |
| 10:05 | commander | action | Closed incident, scheduled review | incident log | high |

## Open questions

- Did the timeout affect only files above a threshold, or all files on slow disks?
- Which users need a recovery path for a partially written file?
- Was any data lost, or only delayed?

## Evidence preserved

- Application log excerpt with paths redacted.
- Reproduction workspace and file sizes.
- Build hash and OS versions.
- Support ticket identifiers, not user content.
```

### Timeline Discipline

- Write one row per event, not one paragraph per hypothesis.
- Mark confidence honestly: high means directly observed; medium means inferred from a
  single signal; low means remembered after the fact.
- Never edit an earlier row to match a later theory; add a correction row.
- Keep user content out of the timeline; quote lengths, types, and error codes instead.
- Close with actions, not with a mood.

## Postmortem

A postmortem is a learning document, not a tribunal. It should explain how the system
and the process allowed the failure, what made detection slow, and which changes will
reduce recurrence or impact. Blameless does not mean consequence-free; it means the
analysis targets conditions, not personalities.

```markdown
# Postmortem: large-file save timeout

- Incident: INC-2026-11-30-01
- Severity: SEV-2
- Author: editor team
- Review date: 2026-12-04
- Status: reviewed

## Summary

For 51 minutes, saving files above roughly 8 MB could exceed the renderer's response
budget on Linux. The save eventually completed, but the UI appeared frozen and some users
force-quit, risking unsaved adjacent tabs. The trigger was a live diff calculation that
ran synchronously after save. Mitigation disabled the calculation above a size threshold.

## Impact

- About 4% of active sessions during the window had a file above the threshold.
- No confirmed data loss; two users reported force-quitting.
- Support handled 11 tickets; no security or privacy impact.
- Build and release were unaffected.

## Timeline

See INC-2026-11-30-01. Key moments: first report 09:14, detection 09:18, mitigation
09:41, close 10:05.

## Contributing factors

1. The diff path had no file-size budget and ran on the main thread after every save.
2. The save success message appeared only after the diff, so a slow diff looked like a
   slow save.
3. The performance test corpus topped out at 2 MB.
4. The error was not logged because the operation completed, only late.
5. The UI had no "working" state for post-save indexing.

## What went well

- A user report included an exact file size and OS.
- The on-call reproduced quickly and had a config lever.
- Support replies were coordinated from one source of truth.
- The team preserved evidence before changing the build.

## What went poorly

- Detection depended on users, not on a local latency budget.
- The first hypothesis blamed disk speed and delayed the code read by six minutes.
- No one owned the large-file test corpus.

## Actions

| Action | Owner | Due | Verification |
|---|---|---|---|
| Move diff computation off the save path | editor | 2026-12-12 | p95 save under 200 ms at 20 MB |
| Add a 20 MB fixture to the performance suite | quality | 2026-12-08 | CI job fails above budget |
| Show a bounded "indexing" state after save | design | 2026-12-15 | Manual review at 100% and 150% scale |
| Add a local slow-operation log with sizes | core | 2026-12-10 | Log line appears in reproduction |
| Add a force-quit recovery hint | support | 2026-12-06 | Help page reviewed |

## Lessons

Latency that happens after a success is still part of the success path. A file-size
budget belongs in the code, the test corpus, and the UI state machine, not only in a
design document.
```

### Postmortem Tests

- Does the summary let a new engineer understand impact without reading the timeline?
- Are contributing factors conditions that can be changed, or disguised blame?
- Does every action have an owner, date, and verification?
- Are "what went well" items specific enough to repeat?
- Is there a follow-up date to check that actions actually landed?

## Test Plan

A test plan states what risk is being reduced, what will not be tested, and how the team
will know the result is trustworthy. It is not a list of every test case; it is the
argument that the chosen cases are the right ones.

```markdown
# Test plan: workspace move and duplicate

- Feature: Explorer move and duplicate operations
- Owner: workspace team
- Release: 0.2
- Risk level: medium (filesystem writes, path traversal, user data)
- Reviewers: security, core, support

## Scope

In scope: moving files and folders within one workspace, duplicating files and folders,
name collisions, read-only files, symlinks, ignored paths, and cancellation.

Out of scope: cross-device moves, network filesystems, cloud sync, undo of a move after
the window closes, and permission changes.

## Risk-based priorities

| Risk | Likelihood | Impact | Test approach |
|---|---|---|---|
| Path traversal via crafted name | low | critical | Reject `..`, absolute paths, and separators in names; integration test |
| Partial copy on disk full | medium | high | Fault injection; assert no partial destination remains |
| Move across filesystem boundary | medium | medium | Copy-then-delete fallback with verification |
| Symlink escape | low | critical | Do not follow symlinks outside the workspace root |
| Name collision overwrites file | medium | high | Explicit conflict dialog; never overwrite silently |
| Operation blocks UI on large tree | high | medium | Bounded batches and progress; measure 10k files |

## Environments

- Linux x86_64, ext4 and a case-sensitive filesystem.
- Windows 11, NTFS, paths near 260 characters.
- Android/Termux file access through the app's scoped storage.
- Read-only workspace and read-only individual file.
- Workspace that is a subdirectory of a Git repository.

## Cases

1. Move one file to a sibling folder; verify content, mtime policy, and tab path.
2. Move a folder with nested files; verify every child and the watcher update.
3. Duplicate a file into the same folder; verify a non-colliding default name.
4. Duplicate a folder that contains a symlink; verify the link policy.
5. Attempt a name containing `..`, `/`, `\`, or a NUL; verify rejection with a message.
6. Attempt to move the workspace root; verify rejection.
7. Cancel halfway through a large copy; verify cleanup and a clear result.
8. Fill the destination disk during copy; verify no partial destination remains.
9. Move a file open in the editor; verify the tab follows or reports the new path.
10. Move a file ignored by Git; verify Source Control does not show a phantom change.

## Exit criteria

- All critical and high risks have a passing automated or documented manual case.
- No test writes outside a temporary directory created for the test.
- Failure messages name the path and the reason without leaking file contents.
- Performance budget: 1,000 small files moved in under 2 seconds on the reference laptop.
- A reviewer who did not write the feature can run the manual cases from the plan.

## Evidence

- CI run link or local command output with the commit hash.
- Manual checklist with OS, filesystem, and result.
- Any known gap recorded with an owner and a release decision.
```

### Test Plan Anti-Patterns

- A plan that lists only happy paths because those are easy to automate.
- A coverage percentage with no statement of which risks are covered.
- A manual plan with no environment details, so results cannot be reproduced.
- Exit criteria that say "all tests pass" without naming the tests or the budget.
- A plan written after the release to match what was built.

## Release Checklist

The release checklist is evidence, not intention. Each line should produce an artifact,
a command output, or a signed decision. Keep it in the repository so it versions with
the code.

```markdown
# Release checklist: Talos Crest 0.2.0

## Identity

- [ ] Version bumped in `app/package.json`, `app/src-tauri/Cargo.toml`, and `tauri.conf.json`.
- [ ] Version string matches in the release note, tag, and artifact name.
- [ ] Commit is on the intended branch and `git status --porcelain` is empty.
- [ ] Tag is annotated and signed by the release owner.

## Build

- [ ] Frontend build passes: `cd app && npm run build`.
- [ ] Rust tests pass: `cargo test --workspace`.
- [ ] TypeScript tests pass: `cd app && npm test`.
- [ ] Release build is reproducible from the lockfiles.
- [ ] No development URL, debug flag, or test token is present in the artifact.

## Artifacts

- [ ] Linux AppImage built and smoke-tested on a supported glibc host.
- [ ] Windows portable ZIP built and launched on Windows 10/11 with WebView2.
- [ ] Android universal APK built and installed on a physical device.
- [ ] Each artifact has a SHA-256 recorded in `release/README.md`.
- [ ] `./scripts/verify-release.sh` prints OK for every published file.

## Offline

- [ ] Launch with networking disabled; open, edit, save, and search a workspace.
- [ ] Run each bundled language whose toolchain is installed; missing tools report missing.
- [ ] Install an extension from the bundled registry; verify checksum and enable/disable.
- [ ] Open a PDF, an image in Canvas, and an HTML preview without network access.
- [ ] Confirm no startup request to a Talos service appears in a local proxy log.

## Documentation

- [ ] Release note states user-visible changes, fixes, and known limits.
- [ ] Any removed or changed command is documented.
- [ ] Help text and keyboard shortcut dialog match the build.
- [ ] Upgrade notes mention data or settings migrations.
- [ ] Screenshots, if used, match the current shell and theme.

## Security

- [ ] No secret, token, private key, or personal path is committed.
- [ ] Tauri capabilities are unchanged or reviewed.
- [ ] New commands validate paths and inputs in Rust.
- [ ] Dependency audit has no unexplained critical advisory.

## Rollback

- [ ] Previous canonical artifact is preserved and hash-verified.
- [ ] Release note explains how to reinstall the previous version.
- [ ] Data migrations are backward-compatible or have a documented recovery.
- [ ] The person on call during the first 24 hours is named.

## Sign-off

- Release owner: name / date
- Security reviewer: name / date
- Platform reviewer: name / date
- Known exceptions: list, with owner and expiry
```

> **Do not ship with unchecked boxes that are merely "probably fine".** Either check
> them with evidence or record an explicit exception with an owner and a date.

## Threat Model Worksheet

A threat model is a structured conversation about what can go wrong, who could cause it,
and what stops it. It is most useful before a new trust boundary, privilege, parser,
network call, or file-write path exists.

```markdown
# Threat model: extension installation

- System: Talos extension installer
- Version: registry schema 1
- Date: 2026-11-30
- Participants: core, security, extensions, support
- Scope: install, update, rollback, enable, disable, remove

## Assets

| Asset | Why it matters | Sensitivity |
|---|---|---|
| Workspace files | User source and documents | high |
| Extension manifest | Defines executable behavior and permissions | high |
| Registry index | Decides what can be installed | medium |
| Local settings | Preferences and recent workspaces | low-medium |
| Credentials | GitHub token and SSH keys | critical |

## Trust boundaries

1. Webview to Rust core: the webview is untrusted for filesystem and process access.
2. Rust core to registry files: the registry is data, not code.
3. Extension manifest to runtime: declarations are untrusted input.
4. Extension to external executable: an external tool is outside Talos control.
5. Local machine to network: only explicit user actions cross it.

## Adversaries and failure sources

- A malicious registry entry that points at an unexpected path.
- A compromised or malformed manifest with a checksum mismatch.
- A well-meaning extension that declares a destructive external command.
- A user who installs an extension from outside the bundled registry.
- Disk corruption or a partial download.
- A dependency that changes behavior after an update.

## Threats and mitigations

| Threat | Impact | Likelihood | Mitigation | Residual risk |
|---|---|---|---|---|
| Path traversal in install path | Arbitrary file write | medium | Validate id, reject separators, resolve under config dir | low |
| Manifest checksum mismatch | Tampered extension | medium | Verify SHA-256 before install | low |
| Extension runs arbitrary code | Full compromise | high | Talos extensions are declarative; no code execution | medium |
| External tool invoked silently | Surprise side effect | medium | Require explicit user action; show command | low |
| Rollback restores older vulnerable version | Regression | medium | Keep version history and show version | medium |
| Registry index tampered locally | Wrong catalogue | low | Treat as user data; show source path | medium |

## Explicitly accepted risks

- Talos does not sandbox external tools that the user installs and runs. The tool has the
  user's privileges. The product warns and never installs tools automatically.
- A local attacker who can already write the user's config directory can alter extensions.
  Talos does not claim to defend against an attacker with the same OS account.

## Verification

- Unit tests for id validation, path resolution, and checksum mismatch.
- Integration test with a manifest that contains `../` in its id.
- Manual test with a truncated registry file and a missing extension directory.
- Review of every command invoked by an installed extension.

## Follow-up

- Owner: extensions maintainers.
- Review trigger: registry schema change, new permission type, or any install-path bug.
```

## Migration Plan

Use a migration plan when persistent data, a public contract, or an on-disk layout
changes. The plan must keep old and new code working during rollout, bound the backfill,
and make rollback real rather than theoretical.

```markdown
# Migration plan: session file schema v2

- Owner: editor team
- Data: per-window session snapshots
- Reversible: yes, with a compatibility window
- Downtime: none
- Rollout: one release behind a setting, then default

## Current state

Session snapshots are JSON objects with `tabs`, `active`, and `layout`. Version is absent.
Older builds ignore unknown fields. A corrupt file is deleted and a warning is logged.

## Target state

Add `schemaVersion: 2`, a `recovered` array, and per-tab `revision`. Keep `tabs` and
`layout` unchanged so v1 readers can still open the file.

## Sequence

1. Expand: write both v1 fields and the new fields. Old builds continue to read v1.
2. Backfill: no historical data needs rewriting; snapshots are ephemeral.
3. Switch: new builds prefer `schemaVersion` and `recovered` when present.
4. Contract: after two releases, remove the v1-only writer and the compatibility branch.

## Compatibility matrix

| Reader | v1 snapshot | v2 snapshot |
|---|---|---|
| Old build | reads | reads v1 fields, ignores new |
| New build | migrates in memory | reads natively |
| Corrupt file | discard + notice | discard + notice |

## Backfill and bounds

- Maximum snapshot size: 8 MB of text; larger buffers store a path and a truncation flag.
- Maximum tabs: 64; older entries are dropped with a local notice.
- Writes are atomic: temp file, flush, rename.
- Backfill, if later needed, runs in batches of 100 and is resumable by file name.

## Verification

- Unit: v1 parse, v2 parse, unknown field, missing field, corrupt JSON.
- Integration: old build opens a v2 file; new build opens a v1 file.
- Manual: crash during write; read-only config directory; two windows.
- Rollback: install previous build, confirm it opens the same snapshot.

## Rollback

Keep the previous canonical build and the last known-good snapshot. If v2 causes data
loss, disable the v2 writer, restore the snapshot from the timestamped backup, and file
an incident. Do not delete user snapshots as part of rollback.

## Communication

- Release note: "Session restore now reports recovered buffers."
- Support: how to find the snapshot path and how to reset it.
- Developers: the compatibility window and removal release.
```

## Deprecation Notice

A deprecation notice is a contract with the people who depend on you. It names what
changes, when, why, what replaces it, and how to migrate. It should be published where
users already look, not buried in a changelog.

```markdown
# Deprecation: legacy `run.file` argument behavior

- Status: announced
- Announced: 2026-11-30
- Removal: 2027-03-01
- Owner: runtime team
- Replacement: `run.file` with explicit `args` and `cwd`

## What is changing

`run.file` currently accepts a single string that is split on spaces and passed to the
program. On 2027-03-01 it will require an argument array and a working directory. The
old string form will return a validation error instead of being split.

## Who is affected

- Users who run programs with quoted paths or arguments containing spaces.
- Extension authors who call the command from a snippet or task definition.
- Automation that relies on the old implicit working directory.

## Why

Space splitting is not shell parsing. It cannot represent quoted arguments, empty
arguments, or paths with spaces reliably, and it silently changes behavior across
platforms. Explicit arrays remove ambiguity and make the command safe to log.

## Migration

Before:
```json
{ "path": "/work/main.py", "args": "--name Ada Lovelace" }
```

After:
```json
{ "path": "/work/main.py", "args": ["--name", "Ada Lovelace"], "cwd": "/work" }
```

1. Replace the string with an array, one element per argument.
2. Add an explicit `cwd`, or accept the workspace root default.
3. Test with a path containing spaces and an empty argument.
4. Update any stored task or snippet that uses the old form.

## Timeline

| Date | Event |
|---|---|
| 2026-11-30 | Notice published; new form accepted |
| 2026-12-15 | Warning shown for the old form |
| 2027-02-01 | Old form rejected in pre-release builds |
| 2027-03-01 | Old form removed from stable builds |

## Support

- Migration guide: `docs/runtime/args-migration.md`
- Questions: runtime maintainers
- Exceptions: none planned; extensions that cannot migrate should contact the team before
  2027-02-01.
```

## Request for Comments

An RFC is for a change that needs cross-team agreement before implementation. Keep it
short enough to read in one sitting and specific enough that disagreement can be located.

```markdown
# RFC-014: Local diagnostics rule packs

- Author: diagnostics team
- Status: draft
- Comment period: 2026-11-30 to 2026-12-14
- Decision owner: editor guild
- Affected: diagnostics, extensions, settings, support

## Problem

Built-in pattern rules cover common Python, JavaScript, TypeScript, C/C++, Rust, and Java
mistakes. Users cannot add project-specific rules without editing application files, and
shared rules have no version or provenance. A rule pack must work offline, be reviewable,
and never execute code.

## Proposal

Define a `talos.rules` JSON file with a schema version, rule array, and optional metadata.
Rules use the existing regex model and severity levels. The workspace may contain one
`.talos/rules.json`; the UI lists it as a local source, validates it, and shows parse
errors. No rule pack is fetched automatically. Installation is a file copy.

## Schema sketch

```json
{
  "schemaVersion": 1,
  "name": "Project rules",
  "rules": [
    {
      "id": "no-todo-without-owner",
      "title": "TODO must name an owner",
      "languages": ["*"],
      "pattern": "TODO(?!.*@)",
      "severity": "warning",
      "message": "Add an owner, for example TODO(@ada)."
    }
  ]
}
```

## Alternatives

1. Store rules in settings. Simple, but hard to share and review with the repository.
2. Allow JavaScript rule plugins. Powerful, but executes untrusted code; rejected.
3. Ship every rule in the binary. Safe, but cannot serve project-specific conventions.
4. Use an external linter only. Honest, but loses the local always-available baseline.

## Risks

- Catastrophic regular expressions can freeze the linter; require a compile test and a
  time budget per rule.
- Rules may leak secrets in messages; forbid file content interpolation.
- A workspace file may be untrusted; never execute it, only parse it.
- Duplicate rule ids may confuse suppression; reject duplicates at load.

## Open questions

- Should rule packs be signed, or is a checksum enough for local files?
- How are suppressions expressed without a second file format?
- What is the maximum number of rules before the UI needs paging?

## Decision

Accepted with amendments: add `enabled` per rule, cap at 500 rules, and require a
per-rule compile timeout. Implementation may start after the schema is frozen.
```

## Code Review Checklist

Code review is risk management, not a style poll. Review the change against the behavior
it claims, the failure it could cause, and the evidence that it works. Leave style to
formatters unless style obscures meaning.

```markdown
# Code review: <change title>

## Intent

- [ ] The description states the user-visible or system-visible change.
- [ ] The linked issue or design explains why now.
- [ ] The diff is scoped; unrelated refactors are separate.
- [ ] The author named the riskiest part of the change.

## Correctness

- [ ] The happy path is implemented and tested.
- [ ] At least one boundary and one failure path are tested.
- [ ] State transitions are explicit; no impossible state is representable.
- [ ] Concurrency, cancellation, and repeated invocation are considered.
- [ ] Errors are propagated with context, not swallowed.
- [ ] Resource cleanup happens on every exit path.

## Security

- [ ] Inputs from the webview are validated in Rust.
- [ ] Paths are resolved and constrained to the workspace where required.
- [ ] No secret is logged, stored in plaintext, or sent to the renderer.
- [ ] New commands follow the existing capability and validation pattern.
- [ ] Regex and parsers have bounds; no unbounded recursion or backtracking.

## Performance

- [ ] Work is off the keystroke path or explicitly bounded.
- [ ] File-size and item-count budgets exist for new scans.
- [ ] No accidental O(n^2) loop over files or diagnostics.
- [ ] The change does not add a startup network call.
- [ ] Large-output paths stream or cap rather than accumulate.

## Compatibility

- [ ] Persisted data has a migration or a compatibility branch.
- [ ] Public command behavior is unchanged or documented.
- [ ] Platform differences (Windows paths, Android limits) are handled.
- [ ] Existing settings and keybindings still work.

## Tests and evidence

- [ ] Tests fail before the fix and pass after it.
- [ ] The test uses a realistic fixture, not only a mock.
- [ ] Manual verification is described for behavior tests cannot cover.
- [ ] The build and type checks pass locally.
- [ ] Screenshots or recordings show UI states at relevant scales.

## Maintainability

- [ ] Names describe domain meaning, not implementation trivia.
- [ ] The change follows existing module boundaries.
- [ ] Comments explain why, not what the next line does.
- [ ] No dead code, debug print, or commented-out block remains.
- [ ] The reviewer can explain the change back to the author.

## Verdict

- Approve
- Approve with follow-ups (list owner and issue)
- Request changes (list the blocking risk)
- Needs design discussion (stop coding until resolved)
```

### Review Etiquette

- Comment on the code, not the person. "This path can escape the workspace" beats "you
  always forget validation".
- Distinguish blocking from non-blocking: prefix with `blocking:`, `nit:`, or `question:`.
- Ask for the smallest change that removes the risk; do not redesign in a comment thread.
- If a thread exceeds three exchanges, move to a call and write the conclusion down.
- Approve when the change is safe, not when it is perfect.""",
            },
            {
                "id": "ref-checklists",
                "title": "Master Checklists",
                "deck": (
                    "The minimum evidence that a practice actually happened. Each list is "
                    "short enough to finish and specific enough to catch the failure it "
                    "was written for."
                ),
                "markup": r"""## How Checklists Earn Their Keep

A checklist works when it prevents a specific, observed failure. It fails when it
restates what competent people already do, when it has no owner, or when a checked box
can hide an unverified claim. Keep each list short, attach it to a moment in the
workflow, and review it after every miss.

| Checklist | Moment | Primary failure prevented |
|---|---|---|
| Pre-commit | Before the commit leaves the machine | Broken build, secret, debug artifact |
| Pull request | Before review starts | Unreviewable diff, missing evidence |
| Release | Before users receive the artifact | Wrong version, bad hash, offline regression |
| Incident | During and immediately after response | Lost evidence, unsafe mitigation |
| Security review | Before a trust boundary changes | Path escape, privilege leak, secret exposure |
| Accessibility | Before UI acceptance | Keyboard trap, unreadable contrast, scale breakage |
| Performance | Before a latency-sensitive change merges | Keystroke stalls, unbounded scans |
| Offline verification | Before any release claim | Hidden network dependency |
| Backup restore | On a schedule and before risky changes | Untested recovery, silent data loss |
| Dependency upgrade | Before a lockfile change merges | Supply-chain surprise, API drift |
| Sunset | Before removing a capability | Stranded users, orphaned data |
| New language server | Before advertising intelligence | False capability, process leak |

> **Checklist hygiene.** Every item must be falsifiable by evidence. "Code is clean" is
> not an item. "`cargo clippy -- -D warnings` exits 0" is.

## Pre-Commit Checklist

Use before every commit that could reach another person. The goal is not a perfect
commit; it is a commit that does not waste the next person's time.

- [ ] The change is scoped to one logical intent; unrelated edits are stashed or split.
- [ ] `git diff --check` reports no whitespace errors or conflict markers.
- [ ] The formatter has run on changed files, and the diff contains no drive-by reformat.
- [ ] Type checks pass for the touched package.
- [ ] The smallest relevant test suite passes, not only the one test just written.
- [ ] New behavior has a test that would fail without the change.
- [ ] No `console.log`, `dbg!`, `println!`, debugger statement, or temporary sleep remains.
- [ ] No `.env`, token, private key, absolute home path, or machine-specific value is added.
- [ ] Generated files are either intentionally committed or ignored, not both.
- [ ] The commit message states the change and the reason, not the file list.
- [ ] The change works with networking disabled if it touches startup, editor, or workspace.
- [ ] Binary or large assets are deliberate and have a size justification.

### Pre-Commit Command Block

```sh
git diff --check
git status --short
# Frontend
cd app && npm run build
# Rust workspace
cargo test --workspace
# Optional, when configured
cargo clippy --workspace --all-targets -- -D warnings
```

> **If a check cannot run locally**, say so in the pull request. A skipped check is a
> known risk, not a silent pass.

## Pull Request Checklist

The pull request is the unit of review. Make it easy to review before asking for
review; a clean description saves more time than a fast reviewer.

- [ ] Title states the behavior change in one line.
- [ ] Description explains why, what changed, and what did not.
- [ ] The diff is under roughly 400 changed lines, or the description explains why not.
- [ ] Screenshots or recordings show UI changes at 100% and 150% scale.
- [ ] Test evidence includes the command and the result, not only "tests pass".
- [ ] Risk section names the worst plausible failure and how it was tested.
- [ ] Migration or compatibility notes exist for persisted data or commands.
- [ ] Documentation and help text are updated in the same change.
- [ ] Reviewers are chosen for the risk, not for availability.
- [ ] Draft status is used until the author believes the change is reviewable.
- [ ] CI failures are explained or fixed before re-requesting review.
- [ ] Follow-up work is linked rather than smuggled into the same diff.

| PR size | Reviewer behavior | Expected outcome |
|---|---|---|
| 1-50 lines | Full line-by-line review | High defect detection |
| 51-200 lines | Full review with risk focus | Good detection if description is clear |
| 201-400 lines | Summary first, then risk areas | Detection depends on tests |
| 401-800 lines | Ask for a split or a design note | Review quality drops sharply |
| > 800 lines | Do not review as one unit | Split by behavior or layer |

## Release Checklist

This is the short form; the full template appears in the Templates chapter. Use it even
for a small release, because small releases are where version and hash mistakes hide.

- [ ] Version matches across package, Cargo, Tauri config, tag, and artifact name.
- [ ] Worktree is clean and the build is from the tagged commit.
- [ ] Frontend production build succeeds without dev-server assumptions.
- [ ] Rust tests and TypeScript tests pass on the release commit.
- [ ] Linux artifact launches on a supported glibc host.
- [ ] Windows artifact launches with WebView2 present and without a separate DLL.
- [ ] Android artifact installs and opens a local file on a physical device.
- [ ] Every artifact has a recorded SHA-256 and `verify-release.sh` passes.
- [ ] Offline smoke test passes with networking disabled.
- [ ] Release note states changes, fixes, known limits, and upgrade notes.
- [ ] Previous canonical artifact remains available for rollback.
- [ ] On-call owner for the first 24 hours is named.

### Release Evidence Table

| Claim | Evidence | Owner |
|---|---|---|
| Version is consistent | `grep` output and tag hash | release owner |
| Artifact is the built one | SHA-256 matches published value | release owner |
| App works offline | manual smoke log with network off | quality |
| No secret shipped | `git grep` and artifact scan | security |
| Rollback exists | previous artifact hash verified | release owner |

## Incident Checklist

Use during the first minutes of a SEV-1 or SEV-2. The order matters: stabilize first,
understand second, learn third.

- [ ] Declare severity and name one incident commander.
- [ ] Open a single timeline with UTC timestamps and a scribe.
- [ ] State user impact in one sentence: who, what, since when.
- [ ] Stop the bleeding with the smallest reversible action.
- [ ] Preserve evidence before restarting, deleting, or rebuilding.
- [ ] Communicate a holding update within 15 minutes, even if it says "investigating".
- [ ] Assign one person to support replies and one to technical work.
- [ ] Record every hypothesis and mark it as hypothesis, not fact.
- [ ] Check whether the failure is local, workspace-specific, or release-wide.
- [ ] Verify the mitigation with a reproduction, not with a dashboard alone.
- [ ] Decide whether to roll back, patch forward, or disable a feature.
- [ ] Schedule the review within five working days.
- [ ] Convert actions into owned, dated tasks before closing.

### Incident Communication Template

```text
Status: investigating | mitigated | resolved
Impact: <who> cannot <task> since <time>
Scope: <platform/version/workspace>
Current action: <one sentence>
Next update: <time>
Workaround: <if known>
```

## Security Review Checklist

Use when a change adds or modifies a trust boundary, a parser, a file operation, a
network call, a credential, or a privileged command. Review the data flow, not only the
diff.

- [ ] Every new input crossing from webview to Rust is validated against an allowlist.
- [ ] Paths are canonicalized and constrained to the intended root where required.
- [ ] Symlinks are resolved or rejected according to an explicit policy.
- [ ] No command is built by string concatenation from user input.
- [ ] No shell is used when an argument vector is sufficient.
- [ ] Secrets are stored with restrictive permissions and never returned to the renderer.
- [ ] Logs redact tokens, keys, passwords, and sensitive file content.
- [ ] Network calls happen only on explicit user action and name their destination.
- [ ] Parsers have size, depth, and time bounds.
- [ ] Regexes are checked for catastrophic backtracking.
- [ ] Error messages do not reveal absolute paths or secret values to untrusted contexts.
- [ ] New Tauri capabilities are minimal and reviewed.
- [ ] Dependency additions are pinned and have a known source.
- [ ] Threat model updated for the new boundary.

### Data Classification Table

| Class | Examples | Storage rule | Log rule |
|---|---|---|---|
| Public | Product name, version | Anywhere | Fine |
| Internal | Build paths, module names | Local config | Avoid absolute home paths |
| Confidential | Source code, notes | Workspace only | Never paste content; use hash or length |
| Secret | Tokens, keys, passwords | OS keychain or restricted file | Never log; redact on read |

## Accessibility Checklist

Accessibility is a quality attribute, not a post-launch fix. Test with the keyboard,
with scaling, and with the platform's assistive technology where available.

- [ ] Every action is reachable by keyboard without a mouse.
- [ ] Focus order follows visual order, and focus is visible.
- [ ] Dialogs trap focus correctly and return it to the invoking control.
- [ ] Escape closes transient UI; Enter activates the primary action.
- [ ] Icon-only buttons have accessible names and tooltips.
- [ ] Text and essential UI meet contrast targets in every bundled theme.
- [ ] Information is not conveyed by color alone.
- [ ] The layout remains usable at 100%, 125%, and 150% interface scale.
- [ ] The editor font size changes without resizing the shell.
- [ ] Error messages are announced and associated with the field or region.
- [ ] Motion can be reduced or is not required to understand state.
- [ ] Touch targets on Android are large enough and not hover-dependent.
- [ ] The PDF and image viewers expose zoom and pan without a mouse.
- [ ] Screen-reader labels avoid implementation jargon.

### Manual Accessibility Pass

1. Unplug the mouse. Complete the primary task using only Tab, Shift+Tab, Enter, Escape,
   and arrow keys.
2. Set interface scale to 150%. Check header, tabs, dialogs, status bar, and terminal.
3. Switch to each bundled theme. Check disabled text, focus rings, and error color.
4. Trigger a validation error. Confirm it is visible, readable, and not color-only.
5. Open a second window. Confirm focus does not jump between windows unexpectedly.

## Performance Checklist

Use for any change on the keystroke path, the startup path, a file scan, a renderer, or a
large-data view. Measure before and after; do not accept a feeling.

- [ ] The change has a latency or throughput budget with a percentile.
- [ ] The work is measured on a reference machine, not only a fast development laptop.
- [ ] Typing latency is measured at p95, not as an average.
- [ ] File-size and item-count caps exist for scans, diffs, and previews.
- [ ] Large work is chunked, deferred, or moved to a worker.
- [ ] Cancellation exists for user-initiated long operations.
- [ ] Repeated invocation does not leak listeners, timers, processes, or memory.
- [ ] Startup adds no network call and no synchronous disk walk.
- [ ] A large fixture is part of the test corpus, not invented at review time.
- [ ] Caches have a bound and an eviction policy.
- [ ] Regression is detectable in CI or a repeatable local benchmark.
- [ ] The UI shows a working state when an operation exceeds 150 ms.

### Budget Examples

| Interaction | Budget | Measurement |
|---|---|---|
| Keystroke to paint | p95 < 50 ms | Instrumented editor transaction |
| Open 10k-line file | p95 < 300 ms | Time from click to first paint |
| Workspace scan, 10k files | < 2 s bounded | Scan command timing |
| Save 20 MB file | p95 < 200 ms | Save command plus post-save work |
| Command palette open | p95 < 100 ms | Keydown to visible list |
| PDF first page | < 500 ms after parse | Parser load plus render |

## Offline Verification Checklist

Talos claims offline operation. Verify the claim on the artifact, not on the development
server, and verify it with the network actually disabled.

- [ ] Launch with Wi-Fi and Ethernet disabled; the shell reaches a usable state.
- [ ] Open a workspace and edit, save, rename, and search files.
- [ ] Open and edit a file from the recent-workspace list.
- [ ] Run each configured language whose toolchain is installed.
- [ ] Confirm a missing toolchain produces a missing-tool message, not a hang.
- [ ] Install, enable, disable, and remove an extension from the bundled registry.
- [ ] Open a PDF, an image in Canvas, and an HTML preview.
- [ ] Use Calc and confirm no network request.
- [ ] Check the local proxy or firewall log for startup connections.
- [ ] Confirm the GitHub tab is inert until the user supplies a token and acts.
- [ ] Confirm Chronicle indexes and searches locally.
- [ ] Restart and confirm state restores without a network call.
- [ ] Repeat on Windows portable and Android if those artifacts are in scope.

> **A network monitor is evidence; a code review is a hypothesis.** Both are useful, but
> only one proves the artifact behaved.

## Backup and Restore Checklist

A backup is not a backup until a restore has succeeded. Test restores on a schedule and
before any migration that touches persistent state.

- [ ] The backup includes workspace files the user expects, not only application state.
- [ ] Application state paths are known: settings, extensions, Chronicle, session data.
- [ ] Backups are stored on a different physical device or location.
- [ ] Backup encryption is enabled where the medium is portable.
- [ ] A restore has been performed into a clean directory.
- [ ] Restored files open, and repository status matches the pre-backup state.
- [ ] Restored settings do not point at stale absolute paths.
- [ ] Extension state and installed extension files are consistent.
- [ ] Chronicle can open after restore or starts clean with a clear message.
- [ ] Restore time is measured against the recovery target.
- [ ] A failed restore leaves the original data untouched.
- [ ] The restore procedure is written down and someone other than the author has run it.

### Restore Drill Record

| Field | Value |
|---|---|
| Date | 2026-11-30 |
| Backup source | external SSD, encrypted |
| Restore target | clean VM, same OS family |
| Data size | 4.2 GB, 18,400 files |
| Restore duration | 11 minutes |
| Verification | editor opened 12 files; Git status clean |
| Gaps found | two extensions referenced missing external tools |
| Owner | operations |

## Dependency Upgrade Checklist

Dependency changes are code changes with an author you have never met. Review the
lockfile diff, the reason, and the behavior that could change.

- [ ] The upgrade has a stated reason: security, bug fix, compatibility, or removal.
- [ ] The lockfile change is reviewed, not only the manifest range.
- [ ] The new version's license is compatible with the project.
- [ ] The package source is the expected registry and is not a lookalike.
- [ ] Release notes and breaking changes are read for the versions crossed.
- [ ] Transitive additions are inspected for unexpected native code or install scripts.
- [ ] The build passes on every supported platform.
- [ ] Runtime behavior is smoke-tested on the paths that use the dependency.
- [ ] Bundle size and startup time are measured if the dependency ships to users.
- [ ] Security audit has no new critical advisory without a mitigation.
- [ ] The old version can be restored from the lockfile if needed.
- [ ] A rollback plan exists for persisted data written in a new format.

### Upgrade Risk Table

| Signal | Low risk | High risk |
|---|---|---|
| Version change | Patch | Major or prerelease |
| Surface used | Small utility function | Core protocol or storage |
| Native code | None | Build scripts or binaries |
| Platform | One | All, including Android |
| Reversibility | Lockfile revert | Data format change |

## Sunset Checklist

Use when removing a feature, command, file format, integration, or platform. Sunset is a
migration project for other people, not a delete key.

- [ ] The affected users and integrations are named.
- [ ] A deprecation notice has been published for the agreed window.
- [ ] A replacement exists or the loss is explicitly accepted.
- [ ] Data created by the old capability has an export, migration, or retention plan.
- [ ] Stored settings and session state are migrated or ignored safely.
- [ ] Documentation, help text, and keyboard shortcuts are updated.
- [ ] Telemetry-free usage evidence was gathered locally or from support, not guessed.
- [ ] The removal is behind a release note with a date.
- [ ] Old clients receive a clear error, not a crash or silent no-op.
- [ ] Tests for the old path are removed or converted to migration tests.
- [ ] Dependencies used only by the old path are removed.
- [ ] The team can restore the capability for one release if a critical user is stranded.

## New Language Server Checklist

Use before Talos claims semantic intelligence for a language. The claim must match what
the installed server actually advertises.

- [ ] The language config names a real executable and arguments.
- [ ] The executable is resolved without executing it during capability detection.
- [ ] Missing server is reported as missing, with an install hint.
- [ ] The server starts in the workspace root or the intended project directory.
- [ ] Initialization advertises only features Talos implements.
- [ ] Document sync uses the correct version and URI encoding.
- [ ] Diagnostics are merged with local pattern checks without duplicate storms.
- [ ] Completion, hover, definition, and formatting are gated by server capabilities.
- [ ] Server stderr is drained so it cannot block.
- [ ] Server process is stopped when the document or window closes.
- [ ] A crashed server does not take down the editor; local checks continue.
- [ ] Large messages are bounded and malformed frames are rejected.
- [ ] AppImage environment variables do not leak into the server process.
- [ ] The behavior is tested on Linux, Windows, and Android where supported.
- [ ] The UI states which provider supplied a result.

### Capability Honesty Matrix

| Server advertises | Talos may claim | Talos must not claim |
|---|---|---|
| Diagnostics only | Local + server diagnostics | Completion or hover |
| Completion | Completion with server items | Formatting |
| Hover + definition | Hover and go-to-definition | Refactoring |
| Formatting | Document formatting | Range formatting if unsupported |
| Nothing Talos uses | Diagnostics only if published | Any semantic feature |""",
            },
            {
                "id": "ref-commands",
                "title": "Command and Tool Reference",
                "deck": (
                    "The commands Talos uses, the commands used to build it, and the "
                    "diagnostics that recover it, with purpose and safety notes."
                ),
                "markup": r"""@@FILL:ref-commands@@""",
            },
            {
                "id": "ref-languages",
                "title": "Language and Runtime Matrix",
                "deck": (
                    "What is highlighted, what is configured to run, what a language "
                    "server adds, and what changes on Android and Termux."
                ),
                "markup": r"""@@FILL:ref-languages@@""",
            },
            {
                "id": "ref-architecture",
                "title": "Architecture and File Map",
                "deck": (
                    "Process model, frontend modules, Rust modules, IPC surface, bundled "
                    "assets, data directories, configuration, and release layout."
                ),
                "markup": r"""@@FILL:ref-architecture@@""",
            },
            {
                "id": "ref-patterns",
                "title": "Engineering Pattern Catalog",
                "deck": (
                    "A compact field guide to recurring design choices: problem, forces, "
                    "solution, trade-offs, and the conditions under which the pattern is "
                    "the wrong answer."
                ),
                "markup": r"""@@FILL:ref-patterns@@""",
            },
            {
                "id": "ref-metrics",
                "title": "Metrics and SLO Catalog",
                "deck": (
                    "Definitions, formulas, healthy ranges, and pitfalls for latency, "
                    "reliability, quality, delivery, security, support, and local-first "
                    "privacy."
                ),
                "markup": r"""@@FILL:ref-metrics@@""",
            },
            {
                "id": "ref-reading",
                "title": "Further Reading and Standards",
                "deck": (
                    "Offline-friendly books, papers, RFCs, specifications, and standards "
                    "bodies grouped by topic, with one-line notes on why each earns shelf "
                    "space."
                ),
                "markup": r"""@@FILL:ref-reading@@""",
            },
        ],
    },
    {
        "num": "IV",
        "title": "Forms, Checklists, and Terminology",
        "subtitle": (
            "The shared vocabulary and the question bank: terms, review prompts, "
            "failure modes, and the cards to reach for under pressure."
        ),
        "summary": (
            "Part IV closes the loop between language and action. The glossary fixes "
            "meaning, the question bank turns review into evidence, the failure catalog "
            "shortens diagnosis, and the quick-reference cards keep the first ten "
            "minutes of an incident from becoming an improvisation."
        ),
        "chapters": [
            {
                "id": "ref-glossary",
                "title": "Glossary",
                "deck": (
                    "Two hundred and more terms across software engineering, architecture, "
                    "testing, security, delivery, observability, Git, Rust, TypeScript, "
                    "Tauri, language servers, and Talos itself."
                ),
                "markup": r"""@@FILL:ref-glossary@@""",
            },
            {
                "id": "ref-questions",
                "title": "Review Question Bank",
                "deck": (
                    "One hundred and twenty questions that turn a review from opinion "
                    "into inspection: design, code, security, performance, testing, "
                    "operations, delivery, and incident learning."
                ),
                "markup": r"""@@FILL:ref-questions@@""",
            },
            {
                "id": "ref-failure-catalog",
                "title": "Failure Mode Catalog",
                "deck": (
                    "Sixty failure modes with symptom, likely cause, detection, and "
                    "countermeasure across build, runtime, UI, Git, language servers, "
                    "filesystem, packaging, and platform."
                ),
                "markup": r"""@@FILL:ref-failure-catalog@@""",
            },
            {
                "id": "ref-quickref",
                "title": "One-Page Quick References",
                "deck": (
                    "Keybindings, file locations, environment variables, exit codes, log "
                    "locations, recovery procedures, and the first ten minutes of an "
                    "incident on a single card."
                ),
                "markup": r"""@@FILL:ref-quickref@@""",
            },
        ],
    },
]
