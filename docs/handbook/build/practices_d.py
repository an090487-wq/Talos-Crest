"""Part II practices: delivery, operations, and evolution.

These chapters were promised by the Part II introduction but were missing from
the generated book. They focus on the last mile: turning a working tree into a
verifiable artifact, operating it when something fails, and changing it without
making the next change harder.
"""

from __future__ import annotations

from practice_model import practice

CHAPTERS = [
    {
        "id": "delivery",
        "title": "Delivery",
        "deck": (
            "Delivery is the path from a commit to an artifact someone can install, "
            "verify, and roll back. Automate the boring parts, make the artifact "
            "identifiable, and never ship a build you cannot reproduce or explain."
        ),
        "practices": [
            practice(
                id="del-ci",
                title="Continuous Integration",
                deck="Make every change prove itself on a clean machine before it reaches users.",
                purpose=(
                    "Catch integration defects early, keep the main branch installable, and "
                    "give reviewers evidence instead of a promise that it works locally."
                ),
                use=[
                    "More than one person or machine contributes to the repository.",
                    "A release artifact depends on a build step, tests, or generated files.",
                    "A change can break another platform or toolchain.",
                ],
                avoid=[
                    "A throwaway experiment that will never merge.",
                    "A repository whose only consumer is the author and whose build is a single command.",
                ],
                inputs=[
                    "A pinned toolchain and dependency lockfiles",
                    "Build, type-check, test, and packaging commands",
                    "A clean checkout in a disposable environment",
                    "Artifact retention and access rules",
                ],
                outputs=[
                    "A pass or fail result tied to a commit",
                    "Logs and test reports for failures",
                    "A build artifact with a stable name",
                    "A recorded duration and cache policy",
                ],
                steps=[
                    ("Pin the toolchain", "Record the language, package manager, and native compiler versions. An unpinned CI image turns a green build into a moving target."),
                    ("Install from the lockfile", "Use the committed lockfile and a clean cache namespace. A global developer cache can hide a missing dependency."),
                    ("Run checks in cost order", "Start with formatting and type checks, then unit tests, then integration and packaging. Fail fast without hiding later results."),
                    ("Build the real artifact", "Compile the same target users install. A test-only build does not prove the packaging script works."),
                    ("Publish evidence", "Attach logs, test reports, and the artifact hash to the commit or release record. Store only what is needed to reproduce the result."),
                    ("Protect the branch", "Require the checks that have actually caught defects. A red check that everyone ignores is worse than no check."),
                ],
                checklist=[
                    "Toolchain versions are pinned in the repository.",
                    "Dependencies install from the lockfile.",
                    "Type checks and tests run on a clean checkout.",
                    "The packaged artifact is built, not just the test binary.",
                    "Failures show the failing command and log excerpt.",
                    "Caches cannot mask missing dependencies.",
                    "Required checks are limited to meaningful gates.",
                    "Secrets are unavailable to untrusted pull requests.",
                    "Artifacts are retained long enough to investigate a release.",
                    "Build duration has an owner and a budget.",
                ],
                metrics=[
                    ("Main-branch pass rate", "> 95%", "Whether the gate is stable enough to trust."),
                    ("Time to first failure", "< 10 min", "Whether developers get feedback while context is fresh."),
                    ("Full pipeline duration", "< 30 min", "Whether the gate is runnable on every change."),
                    ("Flaky job rate", "< 1%", "Whether a red result means a real defect."),
                    ("Artifact reproducibility", "Bit-for-bit or documented variance", "Whether a build can be recreated."),
                ],
                failures=[
                    ("Snowflake runner", "Works only on one machine", "Pin the image and install from the repository."),
                    ("Partial matrix", "Only the developer OS is tested", "Add the platforms users install."),
                    ("Ignored red", "Failures are normal", "Fix or remove the check; do not rerun blindly."),
                    ("Secret leak", "Untrusted code reads tokens", "Separate untrusted jobs from release credentials."),
                    ("Cache poisoning", "Old outputs hide a missing input", "Key caches by lockfile and toolchain, and test cold builds."),
                ],
                example=(
                    "A desktop editor runs formatting, type checks, unit tests, a production "
                    "bundle, and a Rust check in one pipeline. The packaged bundle is uploaded "
                    "with its commit hash even when tests fail, so a maintainer can inspect the "
                    "artifact that produced the failure."
                ),
                talos=(
                    "Talos currently ships release scripts rather than a committed CI workflow: "
                    "the local gate is `npx tsc --noEmit`, `npm test`, `cargo check`, and "
                    "`npm run build`, while `scripts/verify-release.sh` checks published artifact "
                    "hashes. A CI workflow should run exactly those commands on Linux and Windows "
                    "before adopting a stricter release policy."
                ),
                questions=[
                    "Could a new contributor reproduce this build from a clean machine?",
                    "Which check has actually prevented a shipped defect?",
                    "What does a red result mean, and who fixes it?",
                ],
                flow_steps=["Pin toolchain", "Install locked deps", "Run checks", "Build artifact", "Publish evidence"],
            ),
            practice(
                id="del-reproducible",
                title="Reproducible Builds",
                deck="The same source, toolchain, and locks must produce the same artifact or a documented difference.",
                purpose=(
                    "Make release artifacts verifiable, debuggable, and safe to rebuild after "
                    "the original build machine is gone."
                ),
                use=[
                    "Users install a binary, package, container, or archive.",
                    "A release must be audited or rebuilt by a third party.",
                    "Build output changes without a source change.",
                ],
                avoid=[
                    "A purely local script whose output is never distributed.",
                    "A hosted service where the provider owns the entire build contract and exposes no artifact.",
                ],
                inputs=[
                    "Source revision and submodule state",
                    "Pinned compiler, SDK, and package-manager versions",
                    "Dependency lockfiles and vendored sources",
                    "Build flags, environment variables, and timestamps",
                ],
                outputs=[
                    "A content hash for each artifact",
                    "A build recipe and environment description",
                    "A list of known nondeterministic inputs",
                    "A verification command",
                ],
                steps=[
                    ("Record the inputs", "Capture the commit, submodules, compiler, SDK, lockfiles, and build flags. A version number alone does not identify a build."),
                    ("Remove ambient state", "Clear home-directory caches, use a fresh output directory, and set locale and timezone explicitly."),
                    ("Normalize timestamps", "Strip or clamp file mtimes and archive metadata. Embedded build dates make every artifact unique."),
                    ("Sort and normalize inputs", "Sort file lists, normalize line endings, and avoid absolute paths in generated metadata."),
                    ("Hash the output", "Publish a SHA-256 for each artifact and compare a clean rebuild against it."),
                    ("Document unavoidable variance", "If code signing, notarization, or a platform SDK injects entropy, state exactly which bytes change and why."),
                ],
                checklist=[
                    "The source revision is recorded, including submodules.",
                    "All toolchain versions are pinned.",
                    "Builds use a clean output directory.",
                    "Locale, timezone, and user paths are controlled.",
                    "Timestamps and archive metadata are normalized.",
                    "Artifact hashes are published next to the artifact.",
                    "A clean rebuild is compared before release.",
                    "Known variance is documented and bounded.",
                    "The build recipe is versioned with the source.",
                    "Old artifacts can still be verified.",
                ],
                metrics=[
                    ("Byte-identical rebuild rate", "100% or documented variance", "Whether the recipe is complete."),
                    ("Missing input incidents", "Zero", "Whether the environment is captured."),
                    ("Artifact hash coverage", "100% of published files", "Whether users can verify downloads."),
                    ("Rebuild time", "Within the release budget", "Whether verification is practical."),
                ],
                failures=[
                    ("Build date in binary", "Every build differs", "Use a fixed timestamp or a reproducible-date setting."),
                    ("Floating dependency", "Lockfile absent or ignored", "Commit and enforce the lockfile."),
                    ("Developer cache", "Build succeeds only locally", "Use a clean environment and cold-cache run."),
                    ("Unsigned claim", "Hash is published but never checked", "Add a verification script and run it in release."),
                    ("Opaque variance", "Signing differences are hand-waved", "Document the exact changing fields."),
                ],
                example=(
                    "A release job rebuilds the package from the tagged commit in a fresh "
                    "container, compares the unpacked file list and payload hashes, and then "
                    "signs the result. The signing step is documented as the only permitted "
                    "byte-level difference."
                ),
                talos=(
                    "Talos keeps `release/README.md` with SHA-256 values and "
                    "`scripts/verify-release.sh` verifies the AppImage, Windows portable zip, "
                    "Android APK, and the newest timestamped copy. The next step is to run the "
                    "same verification from a clean rebuild, not only against stored artifacts."
                ),
                questions=[
                    "Which input is not written down anywhere?",
                    "Would a rebuild on another machine produce the same hash?",
                    "Can a user verify the file they downloaded?",
                ],
                flow_steps=["Record inputs", "Clean environment", "Normalize output", "Hash artifact", "Compare rebuild"],
            ),
            practice(
                id="del-release",
                title="Release and Versioning",
                deck="Give every artifact an identity, a changelog, and a rollback story before users see it.",
                purpose=(
                    "Make it obvious what changed, who should upgrade, and how to return to a "
                    "known-good build when the new one is wrong."
                ),
                use=[
                    "A build is distributed outside the development team.",
                    "Users depend on file formats, settings, or command-line behavior.",
                    "Multiple platforms or channels ship from the same source.",
                ],
                avoid=[
                    "A continuous internal build that is never announced or supported.",
                    "A patch that changes only private code and has no user-visible contract.",
                ],
                inputs=[
                    "A reviewed, tested source revision",
                    "A versioning policy and compatibility promise",
                    "A user-facing changelog",
                    "Artifact hashes and signing keys",
                    "A rollback or downgrade plan",
                ],
                outputs=[
                    "A tagged release with a unique version",
                    "Platform artifacts and checksums",
                    "Release notes with upgrade and rollback steps",
                    "A known-issues list",
                    "A retained previous version",
                ],
                steps=[
                    ("Choose the version deliberately", "Apply semantic versioning to the public contract, not to the number of commits. A breaking data or CLI change needs a major or an explicit migration."),
                    ("Freeze the source", "Tag the exact commit that was tested. Building from a moving branch makes the release record fiction."),
                    ("Build every supported target", "Produce Linux, Windows, and Android artifacts from the same source and record toolchain versions."),
                    ("Write the notes for users", "Separate user-visible changes from internal work. State known issues, required migrations, and the minimum supported OS."),
                    ("Verify and sign", "Check hashes, run the packaged smoke test, and sign with the release key. Never publish an artifact that failed verification."),
                    ("Publish and retain", "Publish the notes and hashes together, keep the previous release available, and document how to downgrade."),
                ],
                checklist=[
                    "The release version follows the documented policy.",
                    "The tag points at the tested commit.",
                    "All supported platforms were built from that tag.",
                    "Artifact hashes are published and verified.",
                    "Release notes describe user-visible changes and migrations.",
                    "Known issues and unsupported platforms are stated.",
                    "Signing keys are available and protected.",
                    "The previous release is retained.",
                    "Downgrade or rollback steps are written.",
                    "A post-release smoke check is scheduled.",
                ],
                metrics=[
                    ("Release artifact coverage", "100% of promised platforms", "Whether the promise matches the output."),
                    ("Notes completeness", "100% of user-visible changes", "Whether users can decide to upgrade."),
                    ("Verification failures caught before publish", "100%", "Whether the release gate works."),
                    ("Rollback time", "Within the stated window", "Whether recovery is real."),
                ],
                failures=[
                    ("Version drift", "Tag and binary disagree", "Build from the tag and embed the revision."),
                    ("Notes as commit log", "Users cannot tell what matters", "Write user-facing notes separately."),
                    ("Missing platform", "Only the developer OS ships", "Build the full promised matrix."),
                    ("No rollback", "Users are trapped on a bad build", "Retain and document the previous version."),
                    ("Unsigned artifact", "Hashes exist but trust does not", "Sign and verify before publish."),
                ],
                example=(
                    "A desktop release ships a Linux AppImage, a Windows portable zip, and an "
                    "Android APK from one tag. The notes list the new editor behavior, the "
                    "migration for a renamed setting, and the known lack of a native Windows "
                    "installer. The previous version stays downloadable."
                ),
                talos=(
                    "Talos declares version 0.1.0 in `app/src-tauri/tauri.conf.json` and produces "
                    "timestamped AppImage, Windows portable, and Android artifacts. Because the "
                    "product is pre-1.0, the release notes must be explicit about experimental "
                    "tools and any settings or session formats that may still change."
                ),
                questions=[
                    "What contract does this version number promise?",
                    "Can a user return to the previous build in one step?",
                    "Which artifact was actually tested and signed?",
                ],
                flow_steps=["Choose version", "Freeze tag", "Build targets", "Write notes", "Verify and publish"],
            ),
            practice(
                id="del-migration",
                title="Schema and Data Migration Rollout",
                deck="Change stored data in reversible, observable steps that old and new code can survive.",
                purpose=(
                    "Move user data, settings, or on-disk formats forward without losing work or "
                    "trapping users on a failed upgrade."
                ),
                use=[
                    "A persistent format, setting key, database schema, or session file changes.",
                    "A release may be installed over an older one with real user data.",
                    "A rollback must still read the old format.",
                ],
                avoid=[
                    "A cache whose contents can be discarded and rebuilt.",
                    "A brand-new product with no installed base and no persisted data.",
                ],
                inputs=[
                    "Old and new format definitions",
                    "Realistic sample data, including malformed and partial records",
                    "A backup and restore path",
                    "Compatibility window and rollback policy",
                ],
                outputs=[
                    "A versioned migration with a clear trigger",
                    "Backup and restore instructions",
                    "Old-format read support or a documented break",
                    "Verification queries and a rollback path",
                ],
                steps=[
                    ("Version the format", "Store an explicit schema or settings version. Detecting shape by guessing fails on empty and partially written data."),
                    ("Write the migration as a pure step", "Read the old value, transform it, and write the new value. Keep it idempotent so a retry after a crash is safe."),
                    ("Back up before writing", "Copy the old file or record to a recoverable location and verify the copy before replacing anything."),
                    ("Test on real fixtures", "Include empty, huge, malformed, partially migrated, and permission-denied samples. Synthetic happy paths miss the cases users hit."),
                    ("Keep a compatibility window", "Either read both formats for one release or provide a one-way upgrade with a clear warning and a retained backup."),
                    ("Verify and report", "Count migrated, skipped, and failed records. Surface a visible status instead of silently continuing."),
                    ("Document rollback", "State whether the old build can read the new data. If not, the backup is the rollback."),
                ],
                checklist=[
                    "The persisted format has an explicit version.",
                    "The migration is idempotent and safe to retry.",
                    "A verified backup exists before mutation.",
                    "Fixtures cover empty, large, malformed, and partial data.",
                    "The migration reports per-record failures.",
                    "Old and new code agree during the compatibility window.",
                    "A failed migration leaves the old data readable.",
                    "Rollback or restore steps are written.",
                    "The migration has a timeout and a size bound.",
                    "A post-migration read check runs before success is reported.",
                ],
                metrics=[
                    ("Migration success rate", "100% on supported fixtures", "Whether the transform is correct."),
                    ("Data loss incidents", "Zero", "Whether backup and retry work."),
                    ("Retry safety", "Idempotent", "Whether a crash is recoverable."),
                    ("Time on large data", "Within the startup budget", "Whether the app appears hung."),
                    ("Rollback success", "Restores the previous format", "Whether the escape hatch works."),
                ],
                failures=[
                    ("Guess the shape", "Empty data is misread", "Store an explicit version."),
                    ("Destructive in-place write", "Crash loses the only copy", "Back up and write atomically."),
                    ("Non-idempotent retry", "Duplicate records appear", "Make the transform deterministic and keyed."),
                    ("Silent skip", "Some records vanish", "Report counts and failures."),
                    ("No rollback", "New data is unreadable by the old build", "Retain the backup or support both formats."),
                ],
                example=(
                    "A settings migration reads a legacy key, writes the new key, and leaves the "
                    "old key in place for one release. If the write fails, the old key is still "
                    "valid and the user sees a status message instead of a silent reset."
                ),
                talos=(
                    "Talos already versions editor sessions with `version: 1` and carries an "
                    "explicit theme-migration marker. New persisted state should follow that "
                    "pattern: version it, keep the old value readable for a release, and test "
                    "restoring a session that contains dirty, unsaved tabs."
                ),
                questions=[
                    "What happens if the app crashes halfway through?",
                    "Can the previous release still open this data?",
                    "How will the user know a record was skipped?",
                ],
                flow_steps=["Version format", "Back up data", "Transform idempotently", "Verify counts", "Document rollback"],
            ),
        ],
    },
    {
        "id": "operations",
        "title": "Operations",
        "deck": (
            "Operations is what happens after install: keeping the tool usable, recovering "
            "from failure, and learning from incidents without blaming the person who was "
            "awake at the time."
        ),
        "practices": [
            practice(
                id="ops-runbook",
                title="Operational Runbooks",
                deck="Write the steps someone can follow at 2 a.m. without reconstructing the system from memory.",
                purpose=(
                    "Turn recurring operational work into a checked procedure that is fast, "
                    "safe, and independent of the author's presence."
                ),
                use=[
                    "A task is repeated during release, recovery, or support.",
                    "A mistake would be expensive or hard to undo.",
                    "More than one person may need to perform the task.",
                ],
                avoid=[
                    "A one-off investigation with no expected repetition.",
                    "A task that is already a single guarded command with its own help text.",
                ],
                inputs=[
                    "The trigger and expected outcome",
                    "Required access and prerequisites",
                    "Exact commands and file locations",
                    "Verification and rollback steps",
                ],
                outputs=[
                    "A versioned runbook linked from the failure point",
                    "Copy-pasteable commands with placeholders marked",
                    "A verification check",
                    "An escalation contact",
                ],
                steps=[
                    ("Name the trigger", "Start with the symptom or event that tells the operator to open this runbook. 'Maintenance' is not a trigger."),
                    ("List prerequisites", "State access, tools, backups, and permissions. A runbook that assumes an unavailable credential is a trap."),
                    ("Write exact commands", "Use real paths and safe defaults. Quote placeholders and warn before destructive steps."),
                    ("Add a verification step", "After each risky action, check the expected state before continuing."),
                    ("Define rollback", "Say how to stop and restore the previous state, including the case where only half the steps ran."),
                    ("Keep it current", "Link it from the error message or release checklist and review it after every use."),
                ],
                checklist=[
                    "The trigger is a concrete symptom or event.",
                    "Prerequisites and access are explicit.",
                    "Commands are exact and placeholders are obvious.",
                    "Destructive steps require confirmation.",
                    "Each risky step has a verification check.",
                    "Rollback is documented for partial completion.",
                    "An escalation path is included.",
                    "The runbook has an owner and a review date.",
                    "It is reachable from the failure point.",
                    "It was exercised on a real or staging system.",
                ],
                metrics=[
                    ("Runbook coverage", "Every recurring task", "Whether operators have a path."),
                    ("Time to recover", "Within the target window", "Whether the runbook is usable."),
                    ("Steps that required improvisation", "Zero", "Whether the runbook is complete."),
                    ("Stale runbooks", "Zero past review date", "Whether it stays true."),
                ],
                failures=[
                    ("Narrative prose", "No usable commands", "Write imperative steps and exact commands."),
                    ("Hidden prerequisite", "Operator lacks access", "List access and tools up front."),
                    ("No verification", "Half-applied change goes unnoticed", "Check state after each risky step."),
                    ("No rollback", "Recovery makes it worse", "Document the escape hatch."),
                    ("Unlinked", "Nobody finds it during an incident", "Link from the error and the release checklist."),
                ],
                example=(
                    "A release runbook starts with the failing artifact hash, lists the signing "
                    "key and checksum command, verifies the rebuilt artifact, and ends with the "
                    "exact command to restore the previous download. Each destructive step asks "
                    "the operator to confirm the artifact name."
                ),
                talos=(
                    "Talos operations are local-first, so its runbooks cover the desktop machine: "
                    "recovering an unsaved editor session, clearing a corrupt settings key, "
                    "rebuilding an AppImage, verifying a release hash, and restoring a workspace "
                    "from backup. Each should name the real script or settings key."
                ),
                questions=[
                    "Could someone else run this without asking me?",
                    "What check proves the step worked?",
                    "Where will the operator find this at 2 a.m.?",
                ],
                flow_steps=["Name trigger", "List prerequisites", "Run exact steps", "Verify state", "Record outcome"],
            ),
            practice(
                id="ops-backup",
                title="Backup and Restore",
                deck="A backup is only real when a restore has been tested and timed.",
                purpose=(
                    "Protect user work, settings, and release artifacts from corruption, "
                    "mistakes, and failed migrations."
                ),
                use=[
                    "The product stores data the user cannot recreate.",
                    "A migration or upgrade mutates persistent state.",
                    "A release or signing key is needed to recover a distribution.",
                ],
                avoid=[
                    "Purely derived caches that rebuild automatically.",
                    "Data that is already stored in a versioned, replicated system with its own recovery.",
                ],
                inputs=[
                    "Inventory of data and where it lives",
                    "Recovery point objective and recovery time objective",
                    "Storage location and access control",
                    "Restore test plan",
                ],
                outputs=[
                    "An automated backup with a known schedule",
                    "A restore procedure with a measured duration",
                    "A retention policy",
                    "A verification record",
                ],
                steps=[
                    ("Inventory the data", "List files, settings, keys, and generated artifacts. Include hidden directories and per-user state."),
                    ("Set the objectives", "Decide how much data may be lost and how long restore may take. A backup with no objective is a hope."),
                    ("Automate the copy", "Run the backup on a schedule, write to a separate location, and fail loudly when it does not complete."),
                    ("Encrypt and restrict", "Protect backups at least as strongly as the source. A backup of secrets is still a secret."),
                    ("Restore into a clean place", "Never test restore over the live data. Measure the time and compare the result with the source."),
                    ("Record and review", "Keep the last successful run, the last verified restore, and the next review date."),
                ],
                checklist=[
                    "All user-visible data is in the inventory.",
                    "Backups run on a schedule and report failure.",
                    "Backups are stored separately from the source.",
                    "Access is restricted and encryption is used where needed.",
                    "Retention matches the recovery objective.",
                    "A restore was performed into a clean location.",
                    "Restore duration was measured.",
                    "The restored data was compared with the source.",
                    "The procedure is documented and owned.",
                    "A failed backup has an alert or visible status.",
                ],
                metrics=[
                    ("Last successful backup", "Within the schedule", "Whether the job runs."),
                    ("Last verified restore", "Within the review window", "Whether the backup is usable."),
                    ("Restore duration", "Within the objective", "Whether recovery is practical."),
                    ("Restore completeness", "100% of inventoried data", "Whether anything is missing."),
                ],
                failures=[
                    ("Untested backup", "Restore fails when needed", "Test restore on a schedule."),
                    ("Same disk", "Source and backup fail together", "Use a separate location."),
                    ("Silent failure", "Nobody knows the job stopped", "Report failures visibly."),
                    ("Overwrite restore", "Testing destroys live data", "Restore to a clean directory first."),
                    ("Secret exposure", "Backup leaks credentials", "Encrypt and restrict access."),
                ],
                example=(
                    "A desktop app backs up its session and settings files before a migration, "
                    "restores them into a temporary profile, opens the restored profile, and "
                    "checks that the dirty tabs and window state reappear. Only then does it "
                    "touch the live profile."
                ),
                talos=(
                    "Talos keeps workspace files on disk and window state in local storage, so a "
                    "user backup is mostly file-system work. The app should still write a "
                    "recoverable copy before session or settings migrations, and the handbook "
                    "should name the exact paths instead of saying 'back up your data'."
                ),
                questions=[
                    "When did we last restore this backup?",
                    "How much work would a user lose?",
                    "Is the backup protected like the original?",
                ],
                flow_steps=["Inventory data", "Set objectives", "Run backup", "Restore cleanly", "Verify and record"],
            ),
            practice(
                id="ops-incident",
                title="Incident Response",
                deck="Stabilize first, communicate plainly, and keep a timeline while the facts are fresh.",
                purpose=(
                    "Reduce harm during a failure, prevent conflicting fixes, and create the "
                    "record needed for a useful postmortem."
                ),
                use=[
                    "Users cannot start, save, open, or recover their work.",
                    "A release is corrupt, unsafe, or silently losing data.",
                    "A security or privacy boundary may have been crossed.",
                ],
                avoid=[
                    "A cosmetic defect with a known workaround and no data risk.",
                    "A question that belongs in normal support, not an incident.",
                ],
                inputs=[
                    "A severity definition and paging rule",
                    "An incident lead and communication channel",
                    "Current build, platform, and affected user scope",
                    "Recent changes and known workarounds",
                ],
                outputs=[
                    "A single owner and a shared timeline",
                    "A user-facing status update",
                    "A mitigation or rollback",
                    "A postmortem trigger and action list",
                ],
                steps=[
                    ("Declare and classify", "Name the incident, choose a severity, and assign one lead. Parallel heroes without a lead duplicate work."),
                    ("Protect the data", "Stop writes, preserve logs, and keep a copy of the failing state before trying a fix. Recovery comes before root cause."),
                    ("Communicate a plain status", "State what users can and cannot do, the workaround, and when the next update will come."),
                    ("Mitigate with the smallest change", "Roll back, disable the new path, or restore from backup. Avoid mixing diagnosis with a broad refactor."),
                    ("Record a timeline", "Write timestamps, observations, decisions, and commands as they happen. Memory decays quickly."),
                    ("Close and hand off", "Confirm the user-visible state, publish the final status, and schedule the postmortem with owners."),
                ],
                checklist=[
                    "One incident lead is named.",
                    "Severity and user impact are stated.",
                    "Failing state and logs are preserved.",
                    "A workaround or rollback is communicated.",
                    "Updates have a timestamp and next-update time.",
                    "Only one mitigation path is active.",
                    "The timeline is recorded during the incident.",
                    "Recovery is verified from the user's perspective.",
                    "The final status is published.",
                    "A postmortem and actions are scheduled.",
                ],
                metrics=[
                    ("Time to declare", "Minutes", "Whether the signal is noticed."),
                    ("Time to mitigate", "Within the severity target", "Whether recovery is fast."),
                    ("Status update cadence", "As promised", "Whether communication is trustworthy."),
                    ("Repeat incidents", "Decreasing", "Whether actions fix the cause."),
                ],
                failures=[
                    ("No lead", "Conflicting fixes", "Assign one owner and one channel."),
                    ("Diagnose before preserve", "Evidence is lost", "Snapshot the failing state first."),
                    ("Silent incident", "Users invent workarounds", "Publish status early and often."),
                    ("Heroic rewrite", "Mitigation introduces a second failure", "Use the smallest reversible change."),
                    ("No timeline", "Postmortem becomes guesswork", "Record as the incident unfolds."),
                ],
                example=(
                    "A save regression is reported after a release. The lead disables the new save "
                    "path, tells users to export a copy before editing, preserves a failing "
                    "workspace, and rolls back to the previous build. The timeline records the "
                    "first report, the rollback command, and the verification that saving works."
                ),
                talos=(
                    "For a local-first desktop app, an incident may be a bad release rather than a "
                    "server outage. The response is still the same: stop the distribution, tell "
                    "users which build is affected, preserve a failing workspace, and restore the "
                    "previous artifact verified by `scripts/verify-release.sh`."
                ),
                questions=[
                    "Who is deciding right now?",
                    "What can users do while we fix this?",
                    "What are we preserving before we change anything?",
                ],
                flow_steps=["Declare incident", "Preserve state", "Communicate", "Mitigate", "Verify and close"],
            ),
            practice(
                id="ops-postmortem",
                title="Postmortems and Learning",
                deck="Explain the system that allowed the failure, then change that system.",
                purpose=(
                    "Turn an incident into durable improvements without punishing the person who "
                    "reported or triggered it."
                ),
                use=[
                    "An incident affected users, data, security, or a release.",
                    "The same class of failure has happened before.",
                    "A near miss revealed a dangerous gap.",
                ],
                avoid=[
                    "A trivial defect with an obvious local fix and no broader lesson.",
                    "A blame exercise disguised as a meeting.",
                ],
                inputs=[
                    "Incident timeline and preserved evidence",
                    "User impact and recovery duration",
                    "Contributing technical and process factors",
                    "Owners for follow-up work",
                ],
                outputs=[
                    "A blameless narrative with contributing factors",
                    "A small set of owned, dated actions",
                    "A decision about what not to change",
                    "A shared learning artifact",
                ],
                steps=[
                    ("Reconstruct the timeline", "Use recorded events, logs, and commands. Separate what was known at the time from what is known now."),
                    ("Describe the system", "Name the missing guard, unclear signal, unsafe default, or process gap that let the failure reach users."),
                    ("List contributing factors", "Include technical, organizational, and communication factors. A single 'human error' root cause hides every fixable condition."),
                    ("Choose a few actions", "Prefer guards, tests, alerts, and simpler defaults over reminders to be careful. Assign an owner and a date to each."),
                    ("State what stays the same", "Not every incident requires a new process. Say explicitly what was already sufficient."),
                    ("Share and revisit", "Store the postmortem where the team works, review the actions at the next checkpoint, and close them honestly."),
                ],
                checklist=[
                    "The narrative is blameless and specific.",
                    "The timeline distinguishes observation from hindsight.",
                    "Contributing factors include process and design, not only people.",
                    "Actions are few, owned, and dated.",
                    "At least one action removes a class of failure.",
                    "The postmortem says what not to change.",
                    "User impact and recovery are stated.",
                    "Evidence and artifacts are linked.",
                    "Actions are reviewed after the due date.",
                    "The learning is shared beyond the immediate team.",
                ],
                metrics=[
                    ("Actions completed on time", "> 90%", "Whether learning changes the system."),
                    ("Repeat cause rate", "Decreasing", "Whether the fixes target the class."),
                    ("Time to publish", "< 5 working days", "Whether the record is still accurate."),
                    ("Postmortems with a design action", "100%", "Whether the system, not just the person, changes."),
                ],
                failures=[
                    ("Blame", "People hide future incidents", "Focus on conditions and guards."),
                    ("Single root cause", "No systemic fix", "List contributing factors."),
                    ("Action avalanche", "Nothing gets done", "Choose a few owned changes."),
                    ("No follow-up", "Same incident returns", "Review actions on a schedule."),
                    ("Unpublished", "Only the responders learn", "Share the artifact widely."),
                ],
                example=(
                    "A release shipped without a packaged smoke test. The postmortem lists the "
                    "missing gate, the unclear release checklist, and the time pressure. Actions: "
                    "add a packaged launch check, link it from the release script, and remove a "
                    "redundant manual step that made the checklist easy to skim."
                ),
                talos=(
                    "Talos postmortems should distinguish code defects from environment limits: a "
                    "missing LSP binary, a platform-only packaging failure, or an Android runtime "
                    "restriction is not the same kind of incident as a save-path bug. Name the "
                    "condition, then decide whether the product, the docs, or the release process "
                    "must change."
                ),
                questions=[
                    "What made this failure possible, not just unfortunate?",
                    "Which guard would have caught it earlier?",
                    "What are we deliberately not changing?",
                ],
                flow_steps=["Reconstruct timeline", "Describe system", "Choose actions", "Assign owners", "Review outcomes"],
            ),
        ],
    },
    {
        "id": "evolution",
        "title": "Evolution",
        "deck": (
            "Software that lasts is changed on purpose: features are deprecated, dependencies "
            "move, old code is retired, and documentation stays true. The goal is not to avoid "
            "change but to make the next change cheaper and safer."
        ),
        "practices": [
            practice(
                id="evo-deprecation",
                title="Deprecation and Sunsetting",
                deck="Remove a feature on a schedule users can see, migrate, and trust.",
                purpose=(
                    "Retire complexity without surprising users or leaving two paths alive forever."
                ),
                use=[
                    "A feature, command, setting, or file format has a replacement.",
                    "Maintenance cost or security risk outweighs remaining value.",
                    "Two implementations of the same behavior create confusion.",
                ],
                avoid=[
                    "A feature with active users and no migration path.",
                    "An internal detail that can change without a user-visible contract.",
                ],
                inputs=[
                    "Usage evidence and affected users",
                    "Replacement and migration steps",
                    "Announcement channels and timeline",
                    "Compatibility and data-retention policy",
                ],
                outputs=[
                    "A deprecation notice with dates",
                    "A migration path and examples",
                    "Warnings in the product and logs",
                    "A removal release and verification",
                ],
                steps=[
                    ("Measure use", "Count real invocations, files, or settings. Anecdotes overstate and understate usage in equal measure."),
                    ("Name the replacement", "State what users should do instead, with a concrete example and a path for persisted data."),
                    ("Announce with dates", "Give a deprecation date and a removal date. Put the notice where users encounter the feature, not only in a changelog."),
                    ("Warn at runtime", "Emit a clear, non-blocking warning that names the replacement and the removal release."),
                    ("Migrate data", "Provide an automatic or documented conversion. Keep the old data readable until the removal is complete."),
                    ("Remove and verify", "Delete the old path, the warnings, and the dead tests in one release, then verify the replacement covers the documented cases."),
                ],
                checklist=[
                    "Usage evidence is recorded.",
                    "A replacement exists and is documented.",
                    "Deprecation and removal dates are announced.",
                    "The warning appears where the feature is used.",
                    "Persisted data has a migration or retention plan.",
                    "The old path remains until the announced date.",
                    "Removal is a single, reviewed change.",
                    "Tests and docs for the replacement cover the old cases.",
                    "Users have a support path during migration.",
                    "The removal is recorded in release notes.",
                ],
                metrics=[
                    ("Active users before removal", "Below the agreed threshold or migrated", "Whether removal is safe."),
                    ("Migration completion", "> 95% before removal", "Whether users moved."),
                    ("Warning lead time", "As announced", "Whether notice was real."),
                    ("Dead code removed", "100% of the retired path", "Whether complexity actually fell."),
                ],
                failures=[
                    ("Permanent deprecation", "Warning lives forever", "Set a removal date."),
                    ("No replacement", "Users are stranded", "Ship the migration first."),
                    ("Hidden notice", "Only changelog readers know", "Warn in the product."),
                    ("Data trap", "Old files become unreadable", "Migrate or retain a reader."),
                    ("Half removal", "Two paths remain", "Delete the old path and its tests."),
                ],
                example=(
                    "A legacy settings key is deprecated in favor of a per-workspace value. The "
                    "app reads the old key for one release, warns once with the migration action, "
                    "copies the value on save, and removes the old reader in the next major "
                    "release."
                ),
                talos=(
                    "Talos has already migrated theme preferences and versions editor sessions. "
                    "Any future removal of a tool, shortcut, or setting should follow that "
                    "pattern: keep reading old state for one release, surface the replacement in "
                    "the UI, and remove the compatibility code with a test that proves the new "
                    "path covers the old behavior."
                ),
                questions=[
                    "Who still uses this, and what will they do instead?",
                    "Where will they see the warning before it disappears?",
                    "What old data must remain readable, and for how long?",
                ],
                flow_steps=["Measure use", "Name replacement", "Announce dates", "Warn and migrate", "Remove path"],
            ),
            practice(
                id="evo-dependencies",
                title="Dependency Upgrades",
                deck="Upgrade deliberately, prove the seam, and keep the lockfile honest.",
                purpose=(
                    "Keep security patches and platform support current without turning a "
                    "routine bump into an unreviewable rewrite."
                ),
                use=[
                    "A dependency has a security fix, a platform requirement, or an end-of-life date.",
                    "A major version changes behavior the product relies on.",
                    "The lockfile has drifted from the declared ranges.",
                ],
                avoid=[
                    "A dormant internal project with no users and no security exposure.",
                    "A dependency that is already vendored and pinned by a platform you do not control.",
                ],
                inputs=[
                    "Current and target versions with release notes",
                    "Lockfile and transitive dependency graph",
                    "Affected call sites and compatibility shims",
                    "Build, test, and packaging commands",
                ],
                outputs=[
                    "A reviewed upgrade with a rollback point",
                    "Updated lockfile and generated code",
                    "A compatibility test or migration note",
                    "A record of the reason for the upgrade",
                ],
                steps=[
                    ("Read the actual changes", "Check breaking changes, deprecations, minimum runtime versions, and security notes. A version number is not a summary."),
                    ("Upgrade one layer at a time", "Move the direct dependency, regenerate the lockfile, and inspect transitive changes before adding another upgrade."),
                    ("Fix the seam", "Adapt the code at the boundary instead of scattering conditionals. If the API changed, isolate the adapter."),
                    ("Run the real gate", "Type checks, unit and integration tests, the production bundle, and the native build. A compile-only check misses runtime behavior."),
                    ("Exercise the risky path", "Open the feature that uses the dependency, including failure and recovery. Automated tests may not cover the UI seam."),
                    ("Record and roll back", "Commit the lockfile with the source, note why the upgrade happened, and keep the previous revision easy to restore."),
                ],
                checklist=[
                    "Release notes and breaking changes were read.",
                    "The lockfile is committed with the source change.",
                    "Transitive dependency changes were inspected.",
                    "Minimum runtime and platform versions still match the product.",
                    "The adapter or compatibility layer is tested.",
                    "Type checks, tests, and the production build pass.",
                    "The affected feature was exercised manually or end to end.",
                    "Security advisories are resolved or documented.",
                    "A rollback revision is recorded.",
                    "Generated code and vendored files were regenerated.",
                ],
                metrics=[
                    ("Known vulnerable dependencies", "Zero or documented", "Whether security debt is visible."),
                    ("Upgrade lead time after a security advisory", "Within the policy window", "Whether response is timely."),
                    ("Lockfile drift", "Zero", "Whether builds are deterministic."),
                    ("Rollback success", "Restores the previous build", "Whether the change is reversible."),
                ],
                failures=[
                    ("Big-bang upgrade", "Nothing is reviewable", "Upgrade one layer at a time."),
                    ("Ignored lockfile", "Builds resolve differently", "Commit and enforce it."),
                    ("Compile-only proof", "Runtime seam breaks", "Run the real feature and bundle."),
                    ("Silent advisory", "Known risk ships", "Track advisories and document exceptions."),
                    ("No rollback", "A bad upgrade traps users", "Keep the previous revision."),
                ],
                example=(
                    "A CodeMirror update changes a transaction effect. The upgrade is isolated in "
                    "one commit, the editor state helper is updated, the tab and scroll tests run, "
                    "and the production bundle is opened to confirm the editor still accepts "
                    "input before the lockfile is merged."
                ),
                talos=(
                    "Talos depends on CodeMirror, Tauri, Rust crates, and platform SDKs. A safe "
                    "upgrade runs `npx tsc --noEmit`, `npm test`, `cargo check`, `npm run build`, "
                    "and at least one packaged launch. An upgrade that changes the Tauri runtime "
                    "or Android SDK must also be checked on the affected platform, not inferred "
                    "from the web preview."
                ),
                questions=[
                    "What behavior does this dependency own at our seam?",
                    "Which test would fail if the new version changed it?",
                    "Can we return to the previous lockfile in one step?",
                ],
                flow_steps=["Read release notes", "Bump one layer", "Adapt seam", "Run real gate", "Record rollback"],
            ),
            practice(
                id="evo-refactor",
                title="Legacy Refactoring",
                deck="Make the change smaller than the code you are afraid to touch.",
                purpose=(
                    "Improve structure and readability while preserving behavior, using tests and "
                    "small seams instead of a speculative rewrite."
                ),
                use=[
                    "A module is hard to test, change, or reason about.",
                    "A defect keeps recurring in the same area.",
                    "A new feature requires understanding hidden coupling.",
                ],
                avoid=[
                    "A rewrite with no behavior baseline and no incremental delivery.",
                    "A module that is already clear and stable; churn adds risk without value.",
                ],
                inputs=[
                    "Behavior baseline and current tests",
                    "The specific pain and its cost",
                    "A reversible sequence of small changes",
                    "A review and verification budget",
                ],
                outputs=[
                    "Smaller functions or modules with clear seams",
                    "Characterization tests for preserved behavior",
                    "A migration path for callers",
                    "A measured improvement or a documented stop",
                ],
                steps=[
                    ("Pin the behavior", "Add characterization tests around the current outputs, including errors and edge cases. If the behavior is wrong, record it before changing it."),
                    ("Choose one seam", "Extract a pure function, move a dependency behind an interface, or separate I/O from logic. Do not rewrite the whole module."),
                    ("Keep changes reviewable", "One refactor per commit, with no feature change mixed in. A diff that changes structure and behavior is hard to trust."),
                    ("Run the gate after each step", "Type checks, tests, and the real UI path. A passing suite after a large step is weaker evidence than after a small one."),
                    ("Remove the old path", "Delete dead code, shims, and duplicated tests when the new path is proven. Leaving both alive is how refactors rot."),
                    ("Stop or continue on evidence", "Measure the pain that motivated the work. If the seam did not improve it, stop instead of expanding the rewrite."),
                ],
                checklist=[
                    "The behavior baseline exists before the refactor.",
                    "The pain and expected benefit are stated.",
                    "Each step is small and reversible.",
                    "Feature changes are separate from structure changes.",
                    "New pure seams have direct tests.",
                    "The real UI path was exercised.",
                    "Dead code and shims are removed at the end.",
                    "Callers were migrated, not left on a duplicate path.",
                    "The change was reviewed for readability, not just tests.",
                    "The result is measured against the original pain.",
                ],
                metrics=[
                    ("Tests added around the seam", "Proportional to risk", "Whether behavior is pinned."),
                    ("Diff size per step", "Reviewable", "Whether the change is understandable."),
                    ("Duplicate paths after completion", "Zero", "Whether the refactor finished."),
                    ("Recurring defects in the area", "Decreasing", "Whether the pain was addressed."),
                ],
                failures=[
                    ("Rewrite in place", "No behavior baseline", "Characterize first."),
                    ("Mixed change", "Feature and structure move together", "Separate the commits."),
                    ("Abstraction for its own sake", "More layers, same coupling", "Extract at a real seam."),
                    ("Both paths forever", "New code and old code diverge", "Remove the old path."),
                    ("No stop condition", "Refactor expands without benefit", "Measure the original pain."),
                ],
                example=(
                    "A keypad visibility rule is buried in DOM code and keeps regressing. The "
                    "behavior is extracted into a pure function with tests for each mode and "
                    "number base, the UI calls the function, and the DOM-specific branching is "
                    "removed. The feature itself does not change."
                ),
                talos=(
                    "Talos has used this pattern for LSP offset conversion, severity mapping, "
                    "Calc keypad visibility, and editor scroll restoration. The useful refactor "
                    "is the one that makes a real defect impossible or a real seam testable, not "
                    "the one that only renames files."
                ),
                questions=[
                    "What behavior must not change?",
                    "What is the smallest seam that makes this testable?",
                    "Will we remove the old path, or are we adding a second one?",
                ],
                flow_steps=["Pin behavior", "Extract one seam", "Verify step", "Migrate callers", "Delete old path"],
            ),
            practice(
                id="evo-docs",
                title="Documentation That Stays True",
                deck="Document the decisions and limits a future maintainer cannot recover from the code.",
                purpose=(
                    "Keep the handbook, README, and runbooks aligned with the shipped product so "
                    "readers can trust them under pressure."
                ),
                use=[
                    "A setup, release, or recovery step is not obvious from the code.",
                    "A product claim, limit, or platform caveat affects user decisions.",
                    "A decision will outlive the discussion that produced it.",
                ],
                avoid=[
                    "A generated reference that is already derived from source.",
                    "A temporary note that belongs in the issue tracker.",
                ],
                inputs=[
                    "The shipped behavior and its verification",
                    "Known limits and unsupported platforms",
                    "Audience and task the document supports",
                    "An owner and a review trigger",
                ],
                outputs=[
                    "A short document tied to a real task",
                    "Commands that were actually run",
                    "Limits stated as plainly as capabilities",
                    "A review date or trigger",
                ],
                steps=[
                    ("Name the reader and task", "Write for the person who must install, recover, review, or operate the product. A document without a task becomes trivia."),
                    ("Verify every command", "Run the command in the documented environment. Copy-paste errors are worse than missing prose."),
                    ("State limits honestly", "Record unsupported platforms, missing toolchains, experimental features, and known failure modes next to the capability claim."),
                    ("Link from the product", "Put the runbook or troubleshooting section where the failure appears. Documentation nobody can find does not exist."),
                    ("Review on a trigger", "Review after a release, an incident, or a dependency upgrade. A calendar date alone does not tell you when the content went stale."),
                    ("Delete or mark stale content", "Remove duplicated sources of truth. If a section is obsolete, say so or remove it instead of leaving a trap."),
                ],
                checklist=[
                    "The reader and task are named.",
                    "Every command was executed as written.",
                    "The document states the supported environment.",
                    "Limits and experimental features are explicit.",
                    "Product claims match the repository and installed components.",
                    "The document is linked from the relevant code or UI.",
                    "There is an owner and a review trigger.",
                    "Duplicated sources of truth are removed.",
                    "Generated artifacts are excluded from version control.",
                    "The review date reflects a real check, not a promise.",
                ],
                metrics=[
                    ("Broken setup commands", "Zero", "Whether the document is executable."),
                    ("Claims contradicted by the repository", "Zero", "Whether the document is true."),
                    ("Docs reviewed after release", "100% of affected pages", "Whether it stays current."),
                    ("Time to find a runbook", "Seconds", "Whether it is linked where needed."),
                ],
                failures=[
                    ("Aspirational claim", "Docs describe a feature that does not exist", "Tie claims to repository evidence."),
                    ("Untested command", "Setup fails for every reader", "Run the command before publishing."),
                    ("Hidden limit", "Users discover it after data loss", "State limits next to capabilities."),
                    ("Orphan page", "Nobody can find the answer", "Link from the failure point."),
                    ("Generated files committed", "Diffs are noisy and stale", "Keep artifacts out of version control."),
                ],
                example=(
                    "A handbook says the draft PDF builds with `python3 build_handbook.py --draft` "
                    "and that it needs Chromium, `pdfinfo`, and `pdftotext`. The build is run "
                    "before the claim is committed, and the generated HTML and PDF stay out of "
                    "version control."
                ),
                talos=(
                    "This handbook follows its own rule: product claims point at repository paths "
                    "and installed components, generated artifacts are not committed, and the "
                    "build is expected to run offline. When the build broke on an orphaned "
                    "chapter, the fix included a duplicate-anchor check so the failure cannot "
                    "silently return."
                ),
                questions=[
                    "Who will read this, and what are they trying to do?",
                    "Which command have we not actually run?",
                    "What limit would change a user's decision?",
                ],
                flow_steps=["Name reader", "Verify commands", "State limits", "Link from product", "Review on trigger"],
            ),
        ],
    },
]
