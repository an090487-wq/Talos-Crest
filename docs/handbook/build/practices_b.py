"""Part II practices, domains 4-6: security, quality, testing."""

from __future__ import annotations

from practice_model import practice

CHAPTERS = [
    {
        "id": "security",
        "title": "Security and Privacy",
        "deck": (
            "Security is a property of decisions, not a scanner result. These practices "
            "model threats, contain privilege, validate data at trust boundaries, and keep "
            "user data local and intentional in an offline desktop product."
        ),
        "practices": [
            practice(
                id="sec-threat-model",
                title="Threat Modeling",
                deck="Find the trust boundaries and the attacks that cross them before attackers do.",
                purpose=(
                    "Identify assets, actors, and abuse paths early enough that mitigations can "
                    "shape the design instead of being bolted on after release."
                ),
                use=[
                    "A feature crosses a trust boundary or handles sensitive data.",
                    "A new integration, file format, or child process is introduced.",
                    "The system has users with different privileges or roles.",
                    "A release changes the attack surface, such as an updater or plugin path.",
                ],
                avoid=[
                    "A purely local, read-only calculation with no untrusted input and no persisted data.",
                    "A throwaway prototype that handles only synthetic public data and is clearly labeled disposable.",
                ],
                inputs=[
                    "Architecture and data-flow diagram",
                    "Asset inventory and sensitivity classification",
                    "Actors, roles, and privilege levels",
                    "Known incidents, bug reports, and abuse cases",
                    "Dependency and update-channel map",
                ],
                outputs=[
                    "Trust boundaries and entry points",
                    "Threat list with likelihood and impact",
                    "Mitigations, owners, and verification tests",
                    "Residual risks with explicit acceptance",
                    "Review trigger for architecture changes",
                ],
                steps=[
                    (
                        "Draw the real flow",
                        "Map where data enters, leaves, is stored, and changes privilege. Include local files, environment variables, child processes, IPC bridges, and update channels.",
                    ),
                    (
                        "Name the assets",
                        "List what an attacker wants: credentials, source code, user files, execution, reputation, or availability. Rank by sensitivity and replaceability.",
                    ),
                    (
                        "Mark trust boundaries",
                        "Every place data crosses from less trusted to more trusted is a boundary. A webview-to-backend bridge is a boundary even on one machine.",
                    ),
                    (
                        "Enumerate threats",
                        "Use STRIDE or an attack tree: spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege. Cover each boundary.",
                    ),
                    (
                        "Choose mitigations",
                        "Prefer elimination and least privilege over detection. For each threat, state the control, its owner, and how it will be verified.",
                    ),
                    (
                        "Attack the design",
                        "Walk concrete abuse cases: a malicious workspace, a crafted file, a stolen token, a compromised dependency, a hostile language server process.",
                    ),
                    (
                        "Record residual risk",
                        "Document threats that remain, why they remain, who accepted them, and when the decision expires. Unrecorded risk is invisible risk.",
                    ),
                    (
                        "Revisit on change",
                        "Rerun the model when a boundary, dependency, data class, or deployment path changes. Keep the model with the architecture record.",
                    ),
                ],
                checklist=[
                    "Data flow includes local processes, files, IPC, and updates.",
                    "Assets are classified by sensitivity and impact.",
                    "Every trust boundary is marked.",
                    "Threats cover each STRIDE category or a documented equivalent.",
                    "Mitigations prefer elimination and least privilege.",
                    "Each critical mitigation has an owner and verification test.",
                    "Abuse cases include malicious input and compromised dependencies.",
                    "Residual risk is accepted explicitly with a review date.",
                    "The model is stored with architecture decisions.",
                    "A change trigger is defined for rerunning the model.",
                ],
                metrics=[
                    ("Threats with verified mitigations", "100% of critical", "Whether the model changes the build."),
                    ("Security defects found pre-release", "Increasing then stable", "Whether review happens early."),
                    ("Time to remediate critical findings", "< 7 days", "Whether response is real."),
                    ("Trust boundaries documented", "100%", "Whether the model is complete."),
                    ("Residual risks past review date", "Zero", "Whether acceptance is being renewed."),
                ],
                failures=[
                    ("Diagram without threats", "The team drew boxes and stopped", "Require a threat per boundary and a concrete abuse case."),
                    ("Scanner-only security", "Tool output replaces design review", "Model abuse paths that scanners cannot see."),
                    ("Ignored local threats", "Only network attacks considered", "Include files, extensions, child processes, and updates."),
                    ("Unverified mitigation", "A control is assumed to work", "Add a test or drill for each critical control."),
                    ("Stale model", "Architecture changed, model did not", "Rerun on boundary and dependency changes."),
                ],
                example=(
                    "A desktop editor marks the webview as untrusted. A malicious workspace can "
                    "contain a path that tries to escape the root, a file that claims to be text, "
                    "and an extension that requests process execution. Each path gets a backend "
                    "validation, a permission decision, and a test that proves the denial."
                ),
                talos=(
                    "Talos validates workspace, Git, extension, and temporary paths in Rust even "
                    "when the webview already checked them. The webview receives named commands "
                    "with validated inputs, not ambient filesystem or process access."
                ),
                questions=[
                    "Where does untrusted data become trusted?",
                    "Which asset would an attacker target first?",
                    "Which mitigation is currently assumed rather than tested?",
                ],
                flow_steps=["Map assets and flows", "Mark boundaries", "Enumerate threats", "Choose mitigations", "Verify controls"],
            ),
            practice(
                id="sec-secrets",
                title="Secrets and Credential Handling",
                deck="Keep credentials out of source, logs, bundles, and crash reports.",
                purpose=(
                    "Give automated systems the credentials they need with the smallest possible "
                    "scope, lifetime, and exposure surface."
                ),
                use=[
                    "The system authenticates to a service, registry, or signing endpoint.",
                    "Build, release, or support tooling needs credentials.",
                    "User tokens are stored, forwarded, or cached locally.",
                    "A diagnostic report might include environment or configuration data.",
                ],
                avoid=[
                    "A completely offline tool with no credentials of any kind.",
                    "A local test using publicly known throwaway values that are clearly marked as non-secret.",
                ],
                inputs=[
                    "Credential inventory and owners",
                    "Systems, scopes, and environments required",
                    "Rotation and revocation capabilities",
                    "Logging, backup, artifact, and crash-report paths",
                    "OS keychain or secret-store options",
                ],
                outputs=[
                    "Secret inventory and classification",
                    "Storage and runtime injection method",
                    "Least-privilege scopes per environment",
                    "Rotation, revocation, and expiry plan",
                    "Leak detection and incident response path",
                ],
                steps=[
                    (
                        "Inventory the secrets",
                        "List every token, key, certificate, password, and signing material, with owner, purpose, scope, expiry, and allowed storage location.",
                    ),
                    (
                        "Remove them from source",
                        "Keep secrets out of repositories, build context, frontend bundles, fixtures, and documentation examples. Assume anything shipped can be read.",
                    ),
                    (
                        "Use a trusted store",
                        "Store secrets in an OS keychain, CI secret store, or dedicated vault. Inject at runtime, not build time, where possible.",
                    ),
                    (
                        "Minimize scope and lifetime",
                        "Use per-environment, per-service credentials with the smallest permissions and a short expiry. Avoid shared long-lived administrator tokens.",
                    ),
                    (
                        "Rotate and revoke",
                        "Define who can rotate, how consumers pick up the new value, and how revocation is verified. Test the process before an incident.",
                    ),
                    (
                        "Detect leaks",
                        "Scan commits, build artifacts, logs, and crash output for secret patterns. Treat a detected live secret as an incident, not a lint warning.",
                    ),
                    (
                        "Redact diagnostics",
                        "Scrub environment variables, config dumps, and error payloads before they enter logs or bug reports. Test redaction with known fake secrets.",
                    ),
                    (
                        "Respond and learn",
                        "Revoke first, rotate second, then investigate exposure. Record the leak path and add a control that would have caught it earlier.",
                    ),
                ],
                checklist=[
                    "Every secret has an owner, purpose, and expiry.",
                    "No secret exists in source or shipped bundles.",
                    "Runtime injection is preferred over build-time embedding.",
                    "Scopes are least-privilege and per environment.",
                    "Rotation and revocation are tested.",
                    "Logs and crash reports are scanned or redacted.",
                    "CI masks secret values and restricts access.",
                    "Leak detection runs on commits and artifacts.",
                    "An incident path exists for exposed credentials.",
                    "User-visible diagnostics do not contain raw credentials.",
                ],
                metrics=[
                    ("Secrets in source or bundles", "Zero", "Whether the basic control holds."),
                    ("Secrets past rotation date", "Zero", "Whether lifecycle is managed."),
                    ("Average credential age", "Within policy", "Whether long-lived risk is accumulating."),
                    ("Leak detection coverage", "100% of repos and artifacts", "Whether exposure is visible."),
                    ("Time to revoke", "< 1 hour", "Whether incident response is credible."),
                ],
                failures=[
                    ("Secret in frontend bundle", "Build-time embedding", "Inject at runtime from a trusted store."),
                    ("Shared admin token", "Convenience across services", "Issue per-service scoped credentials."),
                    ("Rotation never tested", "The process exists on paper", "Run a rotation drill and verify consumers."),
                    ("Secret in logs", "Request or error dump", "Redact at the logging boundary and scan output."),
                    ("Leak treated as lint", "Warning dismissed", "Revoke immediately and open an incident."),
                ],
                example=(
                    "A release pipeline signs desktop artifacts. The signing key lives in a "
                    "hardware-backed store, is available only to the release job, and is revoked "
                    "immediately if a build log contains key material. Developers cannot read it, "
                    "and rotation is rehearsed before the certificate expires."
                ),
                talos=(
                    "Talos is offline-first, so it has fewer secrets than a cloud IDE. Where a "
                    "credential is needed, it belongs in the OS store or an explicit user action, "
                    "never in the repository, bundled assets, or Chronicle observations."
                ),
                questions=[
                    "Which secret would be most damaging if it appeared in a public log?",
                    "Can this credential be scoped smaller or expire sooner?",
                    "How quickly could we revoke it tonight?",
                ],
                flow_steps=["Inventory secrets", "Remove from source", "Store and inject safely", "Rotate and revoke", "Detect and respond"],
            ),
            practice(
                id="sec-input",
                title="Input Validation and Trust Boundaries",
                deck="Validate at the boundary, canonicalize once, and encode for the sink you are writing into.",
                purpose=(
                    "Prevent injection, path escape, data corruption, and confusing failures by "
                    "treating all external input as untrusted and all output as context-specific."
                ),
                use=[
                    "Data crosses a process, network, file, or privilege boundary.",
                    "Input is used in a query, command, path, template, or log.",
                    "Files, URLs, identifiers, or structured documents are accepted.",
                    "A local process is spawned with arguments derived from user content.",
                ],
                avoid=[
                    "Values that are compile-time constants with no external influence.",
                    "Duplicating a type-system invariant inside the same trust domain with no boundary crossing.",
                ],
                inputs=[
                    "Input sources, formats, and owners",
                    "Trust boundaries and privilege changes",
                    "Output contexts and required encoders",
                    "Size, rate, and nesting limits",
                    "Canonical forms and accepted character sets",
                ],
                outputs=[
                    "Allowlist validation rules and error behavior",
                    "Canonicalization and normalization rules",
                    "Context-specific encoding and parameterization",
                    "Size and rate limits",
                    "Abuse-case tests",
                ],
                steps=[
                    (
                        "Inventory input",
                        "List every field, file, path, header, environment value, and message. Mark which are attacker-controlled and which cross a trust boundary.",
                    ),
                    (
                        "Define the accepted form",
                        "Use an allowlist: length, characters, structure, range, and encoding. Reject early with a message that does not leak internals.",
                    ),
                    (
                        "Canonicalize once",
                        "Normalize Unicode, separators, and path segments before validation. Validate the canonical form you will actually use.",
                    ),
                    (
                        "Prevent structural injection",
                        "Use parameterized queries, argument arrays instead of shell strings, and safe parsers. Never concatenate untrusted text into commands or queries.",
                    ),
                    (
                        "Encode at output",
                        "Encode for HTML, attribute, URL, JSON, SQL, shell, or log context. The same string needs different treatment in different sinks.",
                    ),
                    (
                        "Bound size and rate",
                        "Set maximum file, request, line, and nesting sizes. Add timeouts so malformed input cannot exhaust the process.",
                    ),
                    (
                        "Test abuse cases",
                        "Include traversal, null bytes, Unicode confusables, huge inputs, malformed encodings, partial writes, and hostile file names.",
                    ),
                    (
                        "Log safely",
                        "Record rejected input with enough context to debug but without secrets, raw payload dumps, or terminal-control characters.",
                    ),
                ],
                checklist=[
                    "Every attacker-controlled input is identified.",
                    "Validation is allowlist-based.",
                    "Canonicalization happens before validation and use.",
                    "Commands and queries are parameterized.",
                    "Output is encoded per sink.",
                    "Path checks reject absolute and traversal forms.",
                    "Size, depth, and rate limits exist.",
                    "Errors do not expose secrets or internal paths.",
                    "File type is verified by content, not only extension.",
                    "Abuse cases are automated.",
                ],
                metrics=[
                    ("Injection or escape defects", "Zero critical", "Whether boundaries are enforced."),
                    ("Validation bypass findings", "Zero", "Whether canonicalization is correct."),
                    ("Oversized-input failures", "Zero crashes", "Whether limits protect the process."),
                    ("Path escape attempts blocked", "100%", "Whether containment works."),
                    ("Error leakage findings", "Zero", "Whether failures are safe."),
                ],
                failures=[
                    ("Blocklist validation", "Only known bad strings rejected", "Allowlist the accepted form."),
                    ("Validate before decode", "Canonical form differs", "Canonicalize first, then validate."),
                    ("String-built shell", "User text concatenated into a command", "Use argument arrays and no shell."),
                    ("Extension trust", "File type inferred from name", "Inspect content and enforce parser limits."),
                    ("Unbounded input", "Huge file or nesting exhausts memory", "Set hard limits and stream where possible."),
                ],
                example=(
                    "A workspace path is decoded, normalized, made absolute, and checked against "
                    "the canonical workspace root with a separator-aware prefix test. Then it is "
                    "passed to the backend as structured data, never as a shell fragment. A "
                    "crafted name with '..' or a Unicode separator is rejected before any I/O."
                ),
                talos=(
                    "Talos rejects absolute paths, parent traversal, and paths that escape the "
                    "workspace root in the Rust backend. Extension identifiers match a strict "
                    "pattern, and compiled language output uses a managed temporary path."
                ),
                questions=[
                    "Which input reaches the most privileged operation?",
                    "Is validation happening on the canonical form?",
                    "What is the maximum size this parser accepts?",
                ],
                flow_steps=["Identify inputs", "Allowlist and canonicalize", "Parameterize use", "Encode output", "Test abuse cases"],
            ),
            practice(
                id="sec-privilege",
                title="Least Privilege and Sandboxing",
                deck="Give every component only the capabilities it needs, for only as long as it needs them.",
                purpose=(
                    "Limit blast radius so a bug, malicious file, or compromised dependency cannot "
                    "turn one feature into full system access."
                ),
                use=[
                    "A component executes code, reads files, or spawns processes.",
                    "An untrusted renderer or plugin calls privileged APIs.",
                    "A local tool can access more data than the user requested.",
                    "A child process is optional and may be compromised or buggy.",
                ],
                avoid=[
                    "A pure computation with no I/O; capability scoping adds no value.",
                    "Applying blanket denial that breaks core workflows without a safe alternative.",
                ],
                inputs=[
                    "Component responsibilities and data needs",
                    "Capability map: files, network, process, IPC",
                    "User consent points and defaults",
                    "Platform sandbox and permission mechanisms",
                    "Threat model and abuse cases",
                ],
                outputs=[
                    "Capability matrix per component",
                    "Permission boundaries and defaults",
                    "Sandbox or process isolation design",
                    "Audit log for privileged actions",
                    "Tests for denied access paths",
                ],
                steps=[
                    (
                        "Map capabilities",
                        "List which files, directories, commands, network endpoints, and IPC calls each component needs. Separate read, write, and execute.",
                    ),
                    (
                        "Default to deny",
                        "Start with no access and grant only named capabilities. Avoid ambient authority such as a global filesystem handle or shell access.",
                    ),
                    (
                        "Split privileged work",
                        "Move privileged operations behind a narrow interface. The untrusted side requests an action; the trusted side validates and performs it.",
                    ),
                    (
                        "Scope tokens and paths",
                        "Limit credentials, file handles, and process environments to the smallest scope and shortest lifetime. Do not pass full environment by default.",
                    ),
                    (
                        "Isolate risky processes",
                        "Run language servers, formatters, and other optional tools as child processes with explicit arguments, working directory, and resource limits.",
                    ),
                    (
                        "Expose user intent",
                        "When access is sensitive, make the user action visible: which folder was opened, which command will run, which file will be written.",
                    ),
                    (
                        "Audit privileged actions",
                        "Log who requested an action, what was requested, and whether it was allowed. Keep the log local and free of sensitive content.",
                    ),
                    (
                        "Test denial paths",
                        "Verify that a component without permission cannot read, write, spawn, or escape its allowed scope. Denials are security features, not bugs.",
                    ),
                ],
                checklist=[
                    "Each component has an explicit capability matrix.",
                    "Default access is deny.",
                    "Privileged operations go through a narrow validated interface.",
                    "Child processes receive only needed arguments and environment.",
                    "User-opened paths are the root of filesystem access.",
                    "Sensitive actions are tied to visible user intent.",
                    "Denied access paths are tested.",
                    "Optional tools fail without taking down the core product.",
                    "Audit records exist for privileged actions.",
                    "Capabilities are reviewed when features change.",
                ],
                metrics=[
                    ("Components with explicit capability matrix", "100%", "Whether privilege is intentional."),
                    ("Ambient-authority findings", "Zero", "Whether access is narrowly scoped."),
                    ("Denied-path tests", "All critical capabilities", "Whether sandboxing is real."),
                    ("Privileged API surface", "Decreasing or stable", "Whether authority is creeping."),
                    ("Optional-tool failure blast radius", "Single feature only", "Whether isolation holds."),
                ],
                failures=[
                    ("Ambient filesystem access", "Renderer can read any path", "Expose named commands scoped to user-opened roots."),
                    ("Full environment leak", "Child inherits secrets and tokens", "Pass a minimal explicit environment."),
                    ("God command", "One API does many privileged things", "Split into narrow, auditable operations."),
                    ("Plugin overtrust", "Extension gets process execution by default", "Require explicit capability grants."),
                    ("Untested denial", "Sandbox assumed but not verified", "Add tests that attempt forbidden access."),
                ],
                example=(
                    "A language server needs to read project files and speak LSP over stdio. It "
                    "does not need network access, shell execution, or the user's home directory "
                    "outside the workspace. The IDE spawns it with an explicit command, working "
                    "directory, and no inherited secret environment variables."
                ),
                talos=(
                    "Talos keeps the webview unprivileged and routes filesystem, Git, and process "
                    "actions through Rust commands. A renderer reload or UI bug cannot silently "
                    "gain shell access because the capability is not present in that layer."
                ),
                questions=[
                    "What is the smallest capability this component needs to do its job?",
                    "What damage can a compromised optional tool cause today?",
                    "Which privileged action is easiest to misuse by accident?",
                ],
                flow_steps=["Map capabilities", "Default deny", "Narrow privileged API", "Isolate processes", "Test denials"],
            ),

            practice(
                id="sec-supply-chain",
                title="Dependency and Supply-Chain Integrity",
                deck="Treat third-party code, binaries, and updates as part of your attack surface.",
                purpose=(
                    "Reduce the risk of compromised dependencies, malicious updates, and untracked "
                    "transitive code while keeping builds reproducible enough to investigate."
                ),
                use=[
                    "The product depends on packages, binaries, plugins, or update feeds.",
                    "Builds must be reproducible or auditable.",
                    "A dependency has access to filesystem, process, or build-time execution.",
                    "An optional tool is downloaded or discovered from the local machine.",
                ],
                avoid=[
                    "Copying a tiny, stable algorithm with clear license and no maintenance need; vendoring may be simpler but still record provenance.",
                    "Blindly pinning without review, which freezes known-vulnerable code.",
                ],
                inputs=[
                    "Dependency inventory including transitive packages",
                    "License and provenance records",
                    "Build and release pipeline definition",
                    "Vulnerability and advisory feeds",
                    "Update and plugin trust model",
                ],
                outputs=[
                    "Version-pinned dependency set",
                    "Provenance and license record",
                    "Update and review cadence",
                    "Vulnerability triage process",
                    "Signed or verified artifact path",
                ],
                steps=[
                    (
                        "Inventory dependencies",
                        "List direct and transitive packages, system tools, bundled binaries, and plugins. Include build-time dependencies, not only runtime ones.",
                    ),
                    (
                        "Pin and lock",
                        "Use lockfiles and explicit versions so builds are explainable. Record when and why a pin was loosened.",
                    ),
                    (
                        "Assess trust",
                        "For high-risk dependencies, review maintenance health, install scripts, required permissions, and provenance. Prefer boring, well-understood libraries.",
                    ),
                    (
                        "Scan and triage",
                        "Run vulnerability and license checks in CI. Triage by reachability and exploitability, not by raw count.",
                    ),
                    (
                        "Verify artifacts",
                        "Use checksums, signatures, or trusted registries for downloaded tools and updates. Never execute a fetched artifact before verification.",
                    ),
                    (
                        "Control updates",
                        "Update regularly in small batches. Large, rare dependency jumps make regressions and security fixes harder to isolate.",
                    ),
                    (
                        "Plan rollback",
                        "Keep the previous known-good version and build inputs available. A bad update path must be reversible.",
                    ),
                    (
                        "Record provenance",
                        "Store source, version, license, and hash for shipped artifacts. Future incident response depends on knowing exactly what was built.",
                    ),
                ],
                checklist=[
                    "Direct and transitive dependencies are inventoried.",
                    "Lockfiles are committed and used in CI.",
                    "High-risk dependencies have an explicit trust review.",
                    "Vulnerability reports are triaged by reachability.",
                    "Downloaded artifacts are verified before use.",
                    "Update cadence is regular and batched.",
                    "License obligations are recorded.",
                    "Build inputs are reproducible enough to rebuild.",
                    "Rollback to a known-good version is possible.",
                    "Plugins or external tools have a clear trust boundary.",
                ],
                metrics=[
                    ("Pinned dependency coverage", "100% of shipped deps", "Whether builds are explainable."),
                    ("Critical reachable vulnerabilities", "Zero untriaged", "Whether exposure is known."),
                    ("Mean time to patch critical advisory", "< 7 days", "Whether updates are actionable."),
                    ("Unreviewed high-risk deps", "Zero", "Whether trust decisions are explicit."),
                    ("Artifact verification coverage", "100% of downloads", "Whether binaries are authentic."),
                ],
                failures=[
                    ("Floating versions", "Builds change silently", "Pin versions and commit lockfiles."),
                    ("Alert flood", "Thousands of low-value findings ignored", "Triage by reachability and severity."),
                    ("Unverified download", "Tool fetched and executed by URL", "Verify checksum or signature first."),
                    ("Stale dependencies", "Updates deferred for years", "Batch small regular updates."),
                    ("Hidden build script risk", "Install hooks run arbitrary code", "Review high-risk packages and restrict CI permissions."),
                ],
                example=(
                    "A desktop app bundles a language server binary. The build records the exact "
                    "version, source, checksum, and license. CI verifies the checksum before "
                    "packaging, and the previous binary remains available so a bad release can be "
                    "rolled back without rebuilding history."
                ),
                talos=(
                    "Talos favors Git CLI and optional local language servers over bundling cloud "
                    "services. That reduces runtime supply-chain surface, but shipped binaries and "
                    "npm/cargo dependencies still need pinning, provenance, and reachability-based "
                    "vulnerability triage."
                ),
                questions=[
                    "Which dependency can execute code during install or build?",
                    "Do we know the exact version and hash of every shipped artifact?",
                    "If a dependency is compromised tomorrow, can we identify affected builds?",
                ],
                flow_steps=["Inventory dependencies", "Pin and verify", "Scan and triage", "Update in batches", "Record provenance"],
            ),
            practice(
                id="sec-privacy",
                title="Privacy and Data Minimization",
                deck="Collect the least data needed, keep it local by default, and make deletion real.",
                purpose=(
                    "Protect user trust by limiting what data exists, where it goes, how long it "
                    "stays, and who can observe it."
                ),
                use=[
                    "The product stores user content, telemetry, diagnostics, or identifiers.",
                    "A feature could accidentally transmit local data off device.",
                    "Logs, crash reports, or analytics are being designed.",
                    "Retention, export, or deletion behavior is unclear.",
                ],
                avoid=[
                    "Collecting data 'just in case' with no decision or owner.",
                    "Adding telemetry to an offline product without an explicit user-visible purpose and control.",
                ],
                inputs=[
                    "Data inventory and classifications",
                    "User journeys and product purpose",
                    "Storage locations and backups",
                    "Legal, contractual, and platform expectations",
                    "Diagnostic and support needs",
                ],
                outputs=[
                    "Data minimization decisions",
                    "Retention and deletion rules",
                    "Local-only or consent boundaries",
                    "Redaction rules for logs and reports",
                    "User-facing privacy behavior",
                ],
                steps=[
                    (
                        "Inventory data",
                        "List the data elements the product creates, stores, logs, or exports. Include file contents, paths, identifiers, timestamps, and diagnostics.",
                    ),
                    (
                        "Classify sensitivity",
                        "Mark which data is personal, secret, user-owned content, or operational metadata. Treat source code and file paths as sensitive by default.",
                    ),
                    (
                        "Minimize collection",
                        "For each element, state the purpose. If there is no purpose, do not collect it. Prefer derived aggregates over raw content.",
                    ),
                    (
                        "Keep locality explicit",
                        "Decide what stays on device, what crosses a process boundary, and what leaves the machine. Local-first products should default to no network egress.",
                    ),
                    (
                        "Set retention and deletion",
                        "Define how long data lives, where copies exist, and how deletion works. Include caches, logs, backups, and temporary files.",
                    ),
                    (
                        "Redact diagnostics",
                        "Design logs and bug reports to exclude raw secrets and unnecessary content. Provide a preview when users export diagnostics.",
                    ),
                    (
                        "Test the promise",
                        "Verify no unexpected network calls occur, temporary files are cleaned up, and deletion removes the intended data.",
                    ),
                    (
                        "Review changes",
                        "Revisit privacy decisions when adding analytics, sync, crash reporting, or plugins. New data flows need a new decision.",
                    ),
                ],
                checklist=[
                    "Every collected data element has a purpose.",
                    "Sensitive data is classified.",
                    "Local-only boundaries are explicit.",
                    "No unexpected network egress occurs.",
                    "Retention periods are defined.",
                    "Deletion covers caches, temps, and logs.",
                    "Diagnostics are redacted and previewable.",
                    "User-owned content is not used as hidden telemetry.",
                    "Access to stored data is least-privilege.",
                    "Privacy decisions are revisited on new data flows.",
                ],
                metrics=[
                    ("Data elements without purpose", "Zero", "Whether minimization is real."),
                    ("Unexpected network requests", "Zero", "Whether local-first claims hold."),
                    ("Deletion success rate", "100% of supported paths", "Whether removal works."),
                    ("Sensitive fields in logs", "Zero", "Whether redaction is effective."),
                    ("Retention exceptions past expiry", "Zero", "Whether lifecycle is controlled."),
                ],
                failures=[
                    ("Collect everything", "Future analytics wish", "Require a purpose and owner for each field."),
                    ("Hidden egress", "Dependency phones home", "Audit network calls and block by default."),
                    ("Deletion theatre", "UI hides data but files remain", "Delete or document every copy."),
                    ("Path leakage", "Logs expose full user paths", "Redact or hash paths when not needed."),
                    ("Diagnostics overshare", "Bug report includes source content", "Preview and minimize exported data."),
                ],
                example=(
                    "A crash report includes app version, OS, stack trace, and a user-approved "
                    "summary. It excludes source files, workspace names, and environment secrets. "
                    "The user can preview the report before export, and no data is sent unless the "
                    "user explicitly performs the export action."
                ),
                talos=(
                    "Talos is local-first: project files, Chronicle observations, and diagnostics "
                    "stay on the machine. Any future sync or telemetry feature must be opt-in, "
                    "minimal, and visible, because silent egress would break the product's core "
                    "promise."
                ),
                questions=[
                    "What data would embarrass us if it left the machine?",
                    "Which stored field has no clear product purpose?",
                    "Can a user understand and delete what the product remembers?",
                ],
                flow_steps=["Inventory data", "Classify and minimize", "Set locality boundary", "Define retention", "Verify deletion and egress"],
            ),
        ],
    },
]
    {
        "id": "testing",
        "title": "Testing",
        "deck": (
            "Tests are a feedback system, not a coverage score. These practices choose "
            "the right level, prove behavior, exercise real seams, and keep test data and "
            "suites trustworthy over time."
        ),
        "practices": [
            practice(
                id="test-strategy",
                title="Test Strategy and Pyramid",
                deck="Spend test effort where failure would hurt, and get feedback fast enough to use it.",
                purpose=(
                    "Define which risks are covered at which level, who owns them, and what "
                    "evidence is required before release."
                ),
                use=[
                    "A product has multiple components, integrations, or critical user journeys.",
                    "Test suites are slow, flaky, or disconnected from risk.",
                    "A release needs an explicit quality argument.",
                    "The team is deciding where to add the next test.",
                ],
                avoid=[
                    "A tiny library with one deterministic function; unit tests may be the whole strategy.",
                    "A disposable prototype where learning speed matters more than failure cost.",
                ],
                inputs=[
                    "Risk assessment and critical journeys",
                    "Architecture and dependency map",
                    "Current suite speed, flakiness, and gaps",
                    "Release and compliance requirements",
                    "Team ownership and CI capacity",
                ],
                outputs=[
                    "Risk-to-test-level mapping",
                    "Ownership per suite level",
                    "Feedback-time budgets",
                    "Test data and environment plan",
                    "Release evidence expectations",
                ],
                steps=[
                    (
                        "Rank the risks",
                        "List what would hurt: data loss, security, wrong output, inaccessible UI, failed recovery, silent corruption. Rank by impact and likelihood.",
                    ),
                    (
                        "Choose the cheapest level",
                        "Use unit tests for logic, integration tests for contracts and storage, end-to-end tests for a few critical journeys, and exploratory testing for unknowns.",
                    ),
                    (
                        "Set feedback budgets",
                        "Define how fast each suite must run. Fast suites run on every change; slower suites run before merge or release with clear scope.",
                    ),
                    (
                        "Assign ownership",
                        "Every suite has an owner, trigger, and failure response. A suite nobody owns becomes noisy and ignored.",
                    ),
                    (
                        "Design test data",
                        "Create deterministic fixtures and realistic edge cases. Include empty, huge, malformed, denied, and stale-state cases.",
                    ),
                    (
                        "Cover failure paths",
                        "Test timeouts, cancellation, partial writes, dependency failure, and recovery. Happy paths are only half the risk.",
                    ),
                    (
                        "Control flakiness",
                        "Quarantine unstable tests, fix root causes, and track flake rate. A rerun-until-green culture hides real defects.",
                    ),
                    (
                        "Report evidence",
                        "State what was tested, at which level, on which build, and what remains unverified. Evidence beats a coverage percentage.",
                    ),
                ],
                checklist=[
                    "Critical journeys and failure modes are listed.",
                    "Each risk maps to a test level or manual check.",
                    "Every suite level has an owner.",
                    "Unit tests dominate in count; end-to-end tests are few and critical.",
                    "Test data covers empty, large, malformed, and denied cases.",
                    "Failure, cancellation, and recovery are tested.",
                    "Flaky tests are quarantined and tracked.",
                    "Feedback budgets are defined.",
                    "Release evidence names build and scope.",
                    "Unverified areas are stated honestly.",
                ],
                metrics=[
                    ("Feedback time", "Unit < 2 min; full < 30 min", "Whether tests are run during development."),
                    ("Flake rate", "< 1%", "Whether results are trustworthy."),
                    ("Critical-risk coverage", "100%", "Whether important paths are tested."),
                    ("Escaped defects", "Decreasing", "Whether the strategy targets real failures."),
                    ("Unowned failing tests", "Zero", "Whether failures lead to action."),
                ],
                failures=[
                    ("Ice-cream cone", "Many end-to-end tests, few unit tests", "Rebalance toward fast, focused tests."),
                    ("Coverage theatre", "High line coverage, weak assertions", "Use behavior-focused tests and mutation where useful."),
                    ("No failure tests", "Only happy paths covered", "Add timeouts, partial failure, and recovery."),
                    ("Flaky suite", "Reruns become normal", "Quarantine, fix, and track flake rate."),
                    ("No release evidence", "Nobody can say what was tested", "Publish scope and build record."),
                ],
                example=(
                    "A desktop editor tests parsing and path validation with unit tests, backend "
                    "commands with integration tests, and five critical journeys end to end: open, "
                    "edit, save, recover, and run. Optional language-server behavior uses a fake "
                    "server plus a real smoke test when installed."
                ),
                talos=(
                    "Talos reports JavaScript and Rust test counts as evidence, not as a quality "
                    "score. The strategy also names what was not verified, such as packaged GUI "
                    "runs and Windows-specific runtime behavior, so the release argument stays "
                    "honest."
                ),
                questions=[
                    "Which failure would be most expensive to miss?",
                    "At which level is that failure cheapest to test?",
                    "What evidence will the release actually carry?",
                ],
                flow_steps=["Rank risks", "Map to test levels", "Set budgets", "Build suites", "Report evidence"],
            ),
            practice(
                id="test-unit",
                title="Unit Testing",
                deck="Test one behavior at a time with deterministic inputs and meaningful assertions.",
                purpose=(
                    "Provide fast, precise feedback on logic and boundaries so defects are "
                    "located before they travel into integration or production."
                ),
                use=[
                    "A function, module, or state transition has logic worth preserving.",
                    "A boundary or error case is easy to miss manually.",
                    "A refactor needs a safety net.",
                    "A bug fix needs a regression test.",
                ],
                avoid=[
                    "A thin wrapper around a framework with no real logic; test it at integration level.",
                    "Tests that only assert mock interactions with no observable outcome.",
                ],
                inputs=[
                    "Behavior specification and examples",
                    "Boundary and error cases",
                    "Deterministic clock, randomness, and I/O seams",
                    "Test framework and naming conventions",
                    "Existing fixtures or builders",
                ],
                outputs=[
                    "Fast isolated tests",
                    "Clear failure messages",
                    "Boundary and error coverage",
                    "Regression tests for fixed defects",
                    "A maintainable test structure",
                ],
                steps=[
                    (
                        "Name the behavior",
                        "Write a test name that states the expected outcome and condition. If the name needs 'and', split the test.",
                    ),
                    (
                        "Arrange the smallest world",
                        "Create only the state the behavior needs. Prefer real value objects and simple fakes over deep mock hierarchies.",
                    ),
                    (
                        "Act once",
                        "Invoke the behavior once per test. Multiple actions make failures ambiguous.",
                    ),
                    (
                        "Assert the outcome",
                        "Assert observable results, not internal calls. Check returned values, state changes, errors, or emitted events that callers depend on.",
                    ),
                    (
                        "Cover boundaries",
                        "Test empty, one, many, maximum, malformed, and denied cases. Most defects live at transitions.",
                    ),
                    (
                        "Control nondeterminism",
                        "Control time, randomness, locale, filesystem, and network. A test that passes sometimes is not a useful unit test.",
                    ),
                    (
                        "Keep tests fast",
                        "A unit test should run in milliseconds. Slow setup is a signal to extract a seam, not to add sleeps.",
                    ),
                    (
                        "Add regressions",
                        "When a defect is fixed, add a test that fails on the old behavior and names the case clearly.",
                    ),
                ],
                checklist=[
                    "The test name states behavior and condition.",
                    "Only needed state is arranged.",
                    "One action is performed.",
                    "Assertions target observable outcomes.",
                    "Boundary and error cases are covered.",
                    "Time, randomness, locale, and I/O are controlled.",
                    "The test fails for the right reason.",
                    "No shared mutable state leaks between tests.",
                    "Tests run in milliseconds.",
                    "Fixed defects have regression tests.",
                ],
                metrics=[
                    ("Unit suite runtime", "< 2 minutes", "Whether tests are run frequently."),
                    ("Flake rate", "Zero", "Whether tests are deterministic."),
                    ("Boundary coverage", "All declared boundaries", "Whether edge cases are protected."),
                    ("Regression tests for fixes", "100% of logic defects", "Whether fixes stay fixed."),
                    ("Failure localization time", "Minutes", "Whether tests pinpoint the problem."),
                ],
                failures=[
                    ("Mock-heavy test", "Asserts implementation calls", "Assert observable behavior instead."),
                    ("Giant arrange", "Too much setup", "Extract builders and test one behavior."),
                    ("Sleep-based test", "Waits for time", "Inject a clock or await a deterministic signal."),
                    ("Shared state", "Tests depend on order", "Isolate state and reset between tests."),
                    ("Coverage without assertions", "Code executes but nothing is checked", "Require meaningful assertions."),
                ],
                example=(
                    "A path validation test checks an empty string, a normal relative file, a dot "
                    "segment, a parent traversal, an absolute path, and a Unicode separator. It "
                    "asserts the accepted canonical form or a specific rejection, not internal "
                    "helper calls."
                ),
                talos=(
                    "Talos unit-tests pure helpers such as LSP offset conversion, severity "
                    "mapping, hover formatting, and snippet cleanup. These tests run quickly and "
                    "catch protocol edge cases without requiring a running editor GUI."
                ),
                questions=[
                    "What exact behavior does this test preserve?",
                    "Which boundary is most likely to regress?",
                    "Would this test still fail if the implementation were wrong in a plausible way?",
                ],
                flow_steps=["Name behavior", "Arrange minimal state", "Act once", "Assert outcome", "Add boundary cases"],
            ),
