"""Part II practices, domains 7-10: observability, delivery, operations, evolution."""

from __future__ import annotations

from practice_model import practice

CHAPTERS = [
    {
        "id": "observability",
        "title": "Observability",
        "deck": (
            "Signals exist to shorten the distance between a symptom and its cause. "
            "These practices define what to record, how to correlate it locally, when "
            "a signal deserves attention, and how to keep telemetry inside the machine "
            "that produced it."
        ),
        "practices": [
            practice(
                id="obs-logs",
                title="Structured Logging",
                deck="Emit events that answer a question later, not prose that only makes sense in the moment.",
                purpose=(
                    "Make runtime behavior reconstructable from local logs by giving every "
                    "component one event shape, stable field names, and enough context to answer "
                    "a support question without a remote backend."
                ),
                use=[
                    "A new subsystem, Tauri command, or child process starts writing logs.",
                    "An intermittent defect needs evidence from a user's machine.",
                    "Logs contain paths, tokens, or file contents that must not leave the device.",
                    "Support cannot map a reported message to a code path.",
                ],
                avoid=[
                    "A throwaway prototype whose logs are never read or retained.",
                    "A tight rendering or parsing loop where per-iteration logging would distort the measurement; use counters or sampled events instead.",
                ],
                inputs=[
                    "Questions engineering and support need answered",
                    "Event sources across Rust, TypeScript, Git, and language servers",
                    "Sensitive-field and redaction rules",
                    "Disk, rotation, and retention budget",
                    "Correlation identifiers available at each boundary",
                ],
                outputs=[
                    "Event schema and naming convention",
                    "Level and sampling policy",
                    "Redaction and retention configuration",
                    "Saved queries for common support cases",
                    "Log contract tests",
                ],
                steps=[
                    (
                        "List the questions",
                        "Write the concrete questions a future debugger will ask: which file failed to open, which language server exited, which update step stalled. Logs that do not shorten those answers are noise.",
                    ),
                    (
                        "Fix the event shape",
                        "Use one record per event with stable fields such as timestamp, level, component, event, operation_id, duration_ms, result, and error_code. Keep the message readable but never make it the only data.",
                    ),
                    (
                        "Set level rules",
                        "Reserve error for failures that need action, warn for degraded behavior, info for state transitions, and debug for development detail. Level inflation destroys the ability to filter.",
                    ),
                    (
                        "Attach local context",
                        "Include the app version, platform, workspace identity hash, active feature flags, and operation id. Use relative paths and omit the user's home directory unless the exact path is essential.",
                    ),
                    (
                        "Redact at the source",
                        "Do not log file contents, environment variables, credentials, clipboard data, or full Git remotes. Redact in the emitter so no later handler can accidentally persist a secret.",
                    ),
                    (
                        "Correlate across boundaries",
                        "Propagate one operation id through the webview, Tauri commands, Git invocations, and language-server requests. Without it, concurrent activity in one workspace becomes unreadable.",
                    ),
                    (
                        "Rotate and test",
                        "Bound log size and age, rotate on startup, and add a test that asserts sensitive fixtures are redacted. A log format that is not tested drifts with the first refactor.",
                    ),
                ],
                checklist=[
                    "Every event has a timestamp, level, component, and event name.",
                    "Field names follow one documented convention.",
                    "Correlation ids cross IPC and process boundaries.",
                    "Sensitive values are redacted in the emitter.",
                    "Paths are relative or hashed where possible.",
                    "Level assignment follows a written policy.",
                    "Log rotation and retention are configured.",
                    "Common support questions have saved queries.",
                    "A redaction test runs in CI.",
                    "Logs never require a network call to read.",
                ],
                metrics=[
                    ("Events with a correlation id", "> 95%", "Whether a user action can be followed end to end."),
                    ("Log volume per session", "< 5 MB", "Whether verbosity is bounded."),
                    ("Redaction test coverage", "100% of sensitive fields", "Whether secrets can leak into local logs."),
                    ("Support cases closed from logs", "Increasing", "Whether the events answer real questions."),
                    ("Log write latency", "< 2 ms p95", "Whether logging distorts the product."),
                ],
                failures=[
                    ("String-only logging", "Messages built by concatenation", "Use structured fields and stable event names."),
                    ("Secret leakage", "Environment or file contents logged", "Redact at the emitter and test fixtures."),
                    ("Missing correlation", "Each layer invents its own id", "Propagate one operation id explicitly."),
                    ("Unbounded growth", "No rotation or retention", "Set size and age caps with startup rotation."),
                    ("Level inflation", "Everything logged as error", "Publish a level policy and review in code review."),
                ],
                example=(
                    "Opening a file emits one event with the operation id, relative path hash, byte "
                    "size, detected language, and duration. If the language server fails to start, a "
                    "second event records the server name, exit code, and a sanitized stderr tail. "
                    "Support can reconstruct the sequence from two records without asking the user to "
                    "reproduce the crash."
                ),
                talos=(
                    "Talos writes structured logs to its local app-data directory and never uploads "
                    "them. Paths are workspace-relative, environment values are dropped, and the "
                    "diagnostic export shows the user the exact files before sharing."
                ),
                questions=[
                    "What question should this event answer six months from now?",
                    "Which field could expose a secret or a user's private path?",
                    "Can one operation be followed across IPC and child processes?",
                ],
                flow_steps=[
                    "Name the questions",
                    "Fix event shape",
                    "Set levels",
                    "Attach context",
                    "Redact and correlate",
                    "Rotate and test",
                ],
            ),
            practice(
                id="obs-metrics",
                title="Metrics and Dashboards",
                deck="Instrument the few quantities that change a decision, then keep the dashboard small enough to read.",
                purpose=(
                    "Define counters, gauges, and histograms that expose health, latency, and "
                    "resource pressure of local workflows without requiring a remote metrics service."
                ),
                use=[
                    "A performance budget or reliability target exists.",
                    "A release decision needs trend evidence rather than a single anecdote.",
                    "Local diagnostics need an aggregate view of many sessions.",
                    "A capacity limit is approaching and needs a forecast.",
                ],
                avoid=[
                    "No decision or owner is attached to the metric.",
                    "A single question is better answered by one log query or a targeted test.",
                ],
                inputs=[
                    "Decisions the metrics must support",
                    "Instrumentation points and units",
                    "Baseline measurements and expected ranges",
                    "Local storage and aggregation budget",
                    "Cardinality constraints for dimensions",
                ],
                outputs=[
                    "Metric catalog with type, unit, and owner",
                    "Cardinality budget and naming rules",
                    "Local dashboard or health panel",
                    "Thresholds tied to budgets",
                    "Retention and aggregation policy",
                ],
                steps=[
                    (
                        "Start from decisions",
                        "For each metric, name the decision it changes: ship or hold, investigate or ignore, add capacity or reduce scope. A metric with no decision is a souvenir.",
                    ),
                    (
                        "Choose the instrument",
                        "Use counters for events, gauges for current pressure, and histograms for latency or size. Do not average a distribution that has a meaningful tail.",
                    ),
                    (
                        "Bound the dimensions",
                        "Keep labels to low-cardinality, known values such as component, operation, and coarse size bucket. Never use file paths, repository names, or error text as labels.",
                    ),
                    (
                        "Measure the tail",
                        "Record p50, p95, and p99 with explicit buckets. A fast mean can hide a save path that occasionally blocks for seconds.",
                    ),
                    (
                        "Aggregate locally",
                        "Roll up in memory or on disk at a fixed interval. Keep raw samples only as long as needed to diagnose the current session.",
                    ),
                    (
                        "Publish where work happens",
                        "Put the dashboard in the developer build and the diagnostic panel, not in a forgotten tool. Include the current version and sampling window.",
                    ),
                    (
                        "Review and prune",
                        "At each release, check which panels were used and delete the rest. Dashboards accumulate faster than they get read.",
                    ),
                ],
                checklist=[
                    "Every metric has an owner and a decision.",
                    "Types and units are consistent across components.",
                    "Labels are bounded and free of user data.",
                    "Latency is captured as a distribution.",
                    "The dashboard refreshes within its stated interval.",
                    "Thresholds tie to budgets or service objectives.",
                    "Local storage is capped.",
                    "Missing data is visible rather than rendered as zero.",
                    "Obsolete metrics are removed.",
                ],
                metrics=[
                    ("Metrics with a named decision", "100%", "Whether the catalog is purposeful."),
                    ("Active series", "< 500", "Whether cardinality is controlled."),
                    ("Dashboard freshness", "< 60 s", "Whether the view is current enough to act on."),
                    ("Panels viewed per review", "Tracked", "Whether the dashboard is used or decorative."),
                    ("Metric write cost", "< 1% CPU", "Whether instrumentation is affordable."),
                ],
                failures=[
                    ("Vanity metric", "Numbers that only go up", "Tie every metric to a decision and threshold."),
                    ("Cardinality explosion", "File paths or error strings as labels", "Use fixed dimensions and buckets."),
                    ("Average hides tail", "Only mean latency reported", "Store histograms and review p95 and p99."),
                    ("Orphan dashboard", "No owner after launch", "Assign an owner and a review cadence."),
                    ("Silent zero", "Missing samples rendered as zero", "Expose gaps and sample counts."),
                ],
                example=(
                    "A startup histogram splits cold start into process launch, webview creation, "
                    "and first paint. A local dashboard shows p95 by platform. When Linux p95 rises "
                    "after a WebKitGTK change, the team has evidence before users file reports."
                ),
                talos=(
                    "Talos keeps a developer health panel and writes aggregate counters beside its "
                    "logs. The product does not ship fleet metrics, so every dashboard is local to "
                    "one machine and one session."
                ),
                questions=[
                    "Which decision changes when this metric moves?",
                    "Is the tail visible, or only the average?",
                    "What happens to this panel when the data stops arriving?",
                ],
                flow_steps=[
                    "Name decisions",
                    "Choose instruments",
                    "Bound dimensions",
                    "Measure tails",
                    "Aggregate locally",
                    "Review and prune",
                ],
            ),
            practice(
                id="obs-tracing",
                title="Distributed and Local Tracing",
                deck="Follow one user action across processes until the slow or failing hop is obvious.",
                purpose=(
                    "Represent an operation as a tree of timed spans so latency and errors can be "
                    "attributed across the webview, Rust commands, filesystem, Git, and language servers."
                ),
                use=[
                    "Latency spans an IPC or process boundary.",
                    "An intermittent failure could originate in any layer.",
                    "A performance budget is breached without an obvious cause.",
                    "A multi-step workflow needs an end-to-end view.",
                ],
                avoid=[
                    "A single-function bug with a clear stack trace.",
                    "A tight loop where tracing overhead changes behavior and counters suffice.",
                ],
                inputs=[
                    "Operation definitions and boundaries",
                    "Trace and span id propagation mechanism",
                    "Clock source and duration units",
                    "Sampling policy",
                    "Attribute and redaction rules",
                ],
                outputs=[
                    "Span schema and naming",
                    "Propagation map across IPC and processes",
                    "Local trace capture and viewer",
                    "Latency breakdown by hop",
                    "Sampling and retention rules",
                ],
                steps=[
                    (
                        "Pick the operation",
                        "Choose a bounded user action such as open workspace, save file, or run task. Tracing everything produces data nobody can read.",
                    ),
                    (
                        "Define spans",
                        "Give each meaningful hop a name, start, end, status, and a small set of attributes. Span names should describe work, not implementation classes.",
                    ),
                    (
                        "Propagate context",
                        "Pass the trace id and parent span id explicitly through Tauri payloads, child-process arguments, and LSP requests. There is no ambient HTTP header in a desktop app.",
                    ),
                    (
                        "Record status and events",
                        "Mark success, error, or cancellation, and attach key events such as retry or fallback. An unfinished span should be visibly incomplete.",
                    ),
                    (
                        "Sample deliberately",
                        "Trace every occurrence in development, sample low-risk paths in diagnostic mode, and always trace failures. Keep the overhead measurable.",
                    ),
                    (
                        "Inspect the critical path",
                        "Sort spans by duration and look for gaps, not only slow leaves. Waiting on a lock or a queue often dominates the tree.",
                    ),
                    (
                        "Bound and export",
                        "Cap trace file size and age, and let the user export a sanitized trace with a bug report. Traces contain paths and timings and deserve the same review as logs.",
                    ),
                ],
                checklist=[
                    "One operation id is used per user action.",
                    "Span names are stable and descriptive.",
                    "Parent and child links are complete.",
                    "Async and child-process hops are included.",
                    "Status distinguishes error from cancellation.",
                    "Sampling rules are documented.",
                    "Tracing overhead is measured.",
                    "Traces are stored locally and bounded.",
                    "Export redacts sensitive attributes.",
                ],
                metrics=[
                    ("Critical operations with complete traces", "> 90%", "Whether the tree is usable."),
                    ("Orphan spans", "< 1%", "Whether context propagation works."),
                    ("Trace overhead", "< 3% latency", "Whether tracing changes the result."),
                    ("Time to locate a slow hop", "Decreasing", "Whether traces shorten diagnosis."),
                    ("Trace storage per session", "< 20 MB", "Whether capture is bounded."),
                ],
                failures=[
                    ("Orphan spans", "Context lost across async or process boundary", "Propagate ids explicitly and test nesting."),
                    ("Clock mismatch", "Different clocks across processes", "Use a monotonic local clock and record offsets."),
                    ("Trace everything", "No sampling or retention", "Trace targeted operations and cap storage."),
                    ("Missing wait time", "Only leaf work measured", "Include queue, lock, and scheduler spans."),
                    ("Unsafe export", "Paths and tokens in attributes", "Apply redaction before writing the trace."),
                ],
                example=(
                    "A save feels slow. The trace shows the Rust write span at 40 ms, the Git "
                    "status span at 1.2 s waiting on index.lock, and an unrelated language-server "
                    "span. The fix is Git contention, not the editor save path."
                ),
                talos=(
                    "Talos passes a trace id in each Tauri request and through Git and "
                    "language-server child processes. Tracing is available in diagnostic mode and "
                    "writes to a local file the user can inspect."
                ),
                questions=[
                    "Which hop owns the time users are waiting on?",
                    "Where does the trace context get lost?",
                    "What sensitive data would this trace export?",
                ],
                flow_steps=[
                    "Choose operation",
                    "Define spans",
                    "Propagate context",
                    "Record status",
                    "Sample and inspect",
                    "Bound exports",
                ],
            ),
            practice(
                id="obs-errors",
                title="Error Taxonomy and Correlation",
                deck="Give every failure one stable identity across the UI, logs, metrics, and support.",
                purpose=(
                    "Build a shared taxonomy of error codes, severity, ownership, and user guidance "
                    "so the same failure is described consistently everywhere."
                ),
                use=[
                    "Multiple layers report the same failure differently.",
                    "Support cannot map a reported message to a cause.",
                    "Error metrics or dashboards use inconsistent categories.",
                    "A new error surface is introduced.",
                ],
                avoid=[
                    "A purely internal invariant with no user or operator action.",
                    "A one-off development assertion that never ships.",
                ],
                inputs=[
                    "Error inventory from logs and support",
                    "User journeys and recovery options",
                    "Retry and fallback behavior",
                    "Ownership and escalation map",
                    "Existing message vocabulary",
                ],
                outputs=[
                    "Taxonomy with stable codes",
                    "Severity and action matrix",
                    "User-facing message templates",
                    "Correlation and logging fields",
                    "Tests for code mapping",
                ],
                steps=[
                    (
                        "Inventory the failures",
                        "Collect messages, exit codes, and support reports. Group them by cause and by the action a user or maintainer can take.",
                    ),
                    (
                        "Separate cause from symptom",
                        "A timeout and a rejected connection may share a symptom but need different fixes. Code the cause and describe the symptom.",
                    ),
                    (
                        "Assign stable codes",
                        "Use a short prefix and number, such as E-GIT-LOCK or E-LSP-EXIT, and never reuse a retired code. Stable codes survive wording changes.",
                    ),
                    (
                        "Split audiences",
                        "Give users a short impact and next step; give maintainers the code, detail, and log reference. Do not expose a stack trace as the only user message.",
                    ),
                    (
                        "Set severity by consequence",
                        "Define severity from data loss, blocked work, and breadth, not from how angry the report sounds. Record who must act for each level.",
                    ),
                    (
                        "Correlate occurrences",
                        "Include the code in logs, metrics, and traces for the same operation. Count by code, not by free-text message.",
                    ),
                    (
                        "Review new failures",
                        "Require a code and owner when a new error path is added. A taxonomy that only covers old errors decays immediately.",
                    ),
                ],
                checklist=[
                    "Every shipped failure has a stable code.",
                    "Codes map to one cause and one owner.",
                    "User and operator messages are separated.",
                    "Severity follows written consequences.",
                    "Messages state impact and next action.",
                    "Errors include correlation fields.",
                    "Metrics aggregate by code.",
                    "Retired codes are not reused.",
                    "New error paths require review.",
                ],
                metrics=[
                    ("Errors with stable codes", "100% of shipped paths", "Whether the taxonomy is complete."),
                    ("Unclassified errors", "< 1% of reports", "Whether triage can route failures."),
                    ("Time to classify a new error", "< 1 day", "Whether the process keeps up."),
                    ("Support escalations with a code", "> 90%", "Whether support and engineering share language."),
                    ("Codes with an owner", "100%", "Whether every failure has a route."),
                ],
                failures=[
                    ("Message matching", "Support greps exact prose", "Use stable codes and structured fields."),
                    ("Internal leakage", "Stack traces shown to users", "Map to guidance and keep detail local."),
                    ("Cause collapse", "Different failures share one code", "Split by remediation, not by wording."),
                    ("Orphan code", "No owner or documentation", "Require an owner and description on creation."),
                    ("Severity inflation", "Everything is critical", "Define severity from impact and breadth."),
                ],
                example=(
                    "A language server that cannot start returns E-LSP-START with the server name "
                    "and exit code, while a slow request returns E-LSP-TIMEOUT. The UI suggests "
                    "restarting the server for the first and waiting or reducing the file size for "
                    "the second. Support routes each code to a different runbook."
                ),
                talos=(
                    "Rust commands return typed errors with a code and a safe detail payload. The "
                    "webview maps codes to short messages, while the full detail stays in the local "
                    "log rather than in a toast."
                ),
                questions=[
                    "Which two failures are being conflated today?",
                    "What action should each severity level trigger?",
                    "Where will a new error code be registered and owned?",
                ],
                flow_steps=[
                    "Inventory failures",
                    "Separate cause",
                    "Assign codes",
                    "Split audiences",
                    "Set severity",
                    "Correlate and review",
                ],
            ),
            practice(
                id="obs-alerting",
                title="Alerting and On-Call Signal Quality",
                deck="An alert is a promise that a person should stop what they are doing; keep that promise rare and precise.",
                purpose=(
                    "Route only actionable, owned, and timely signals to responders, with enough "
                    "context to decide and a clear way to silence or repair."
                ),
                use=[
                    "Automated detection exists and someone can respond.",
                    "A responder or support rotation exists.",
                    "Alerts are noisy, ignored, or frequently acknowledged late.",
                    "A new service level objective is introduced.",
                ],
                avoid=[
                    "No one is responsible for acting on the signal.",
                    "The signal is useful only for retrospective analysis; use a dashboard or report.",
                ],
                inputs=[
                    "User impact and service objectives",
                    "Candidate signals and their histories",
                    "Responder rota and escalation policy",
                    "Maintenance and release windows",
                    "Runbook links",
                ],
                outputs=[
                    "Alert catalog with owners",
                    "Thresholds, windows, and deduplication",
                    "Routing and escalation rules",
                    "Context payload and runbook links",
                    "Review and retirement cadence",
                ],
                steps=[
                    (
                        "Start from impact",
                        "Alert on a symptom users feel, such as repeated failed saves or a crash loop, not on every internal cause. Cause alerts multiply during an incident.",
                    ),
                    (
                        "Require an action",
                        "For each candidate, write the first three actions a responder should take. If the list is empty, the signal belongs on a dashboard.",
                    ),
                    (
                        "Choose threshold and window",
                        "Use a duration that avoids flapping and a threshold tied to a budget. A single transient error is not an incident.",
                    ),
                    (
                        "Attach context",
                        "Include version, platform, affected operation, recent change, and a runbook link. The responder should not need to search first.",
                    ),
                    (
                        "Route and escalate",
                        "Send to the smallest group that can act, with a named fallback and a quiet-hours policy. A channel everyone watches is a channel nobody owns.",
                    ),
                    (
                        "Test the path",
                        "Fire a synthetic alert through the real route and confirm it arrives with context. An untested alert is a rumor.",
                    ),
                    (
                        "Review the noise",
                        "Track which alerts led to action and delete or retune the rest. Alert fatigue is a reliability defect.",
                    ),
                ],
                checklist=[
                    "Every alert has an owner and a runbook.",
                    "Alerts describe user impact.",
                    "Threshold and duration are documented.",
                    "Deduplication and grouping exist.",
                    "Routing and escalation are tested.",
                    "Quiet hours and maintenance windows are defined.",
                    "Alerts include version and environment.",
                    "Noisy alerts are retired.",
                    "Resolution requires evidence.",
                ],
                metrics=[
                    ("Actionable alert rate", "> 90%", "Whether alerts deserve attention."),
                    ("Alerts per responder shift", "0-2", "Whether the rotation is sustainable."),
                    ("Median acknowledge time", "< 15 min", "Whether routing works."),
                    ("False positive rate", "< 10%", "Whether thresholds are tuned."),
                    ("Alerts without a runbook", "0", "Whether responders have a path."),
                ],
                failures=[
                    ("Cause-based paging", "Every exception pages", "Page on user-visible symptoms."),
                    ("Flapping", "Threshold too tight or no window", "Add duration, hysteresis, and deduplication."),
                    ("Alert fatigue", "Too many low-value pages", "Review action rate and retire noise."),
                    ("Missing owner", "No one knows who responds", "Assign an owner and fallback per alert."),
                    ("Untested route", "Alert fires into a dead channel", "Send synthetic alerts on a schedule."),
                ],
                example=(
                    "A desktop app cannot page a central team for one user's crash. The release "
                    "pipeline alerts on a startup regression, the update service alerts on a failed "
                    "manifest, and support escalates repeated crash reports. Each path has a named "
                    "owner and a different response."
                ),
                talos=(
                    "Talos has no fleet-wide pager. Its alerts are CI and release regressions plus a "
                    "human support queue; local health banners tell the user what failed without "
                    "pretending someone is watching."
                ),
                questions=[
                    "What should the responder do in the first five minutes?",
                    "Which alert most recently caused an unnecessary interruption?",
                    "Who is the fallback when the owner is unavailable?",
                ],
                flow_steps=[
                    "Start from impact",
                    "Require an action",
                    "Set threshold",
                    "Attach context",
                    "Route and test",
                    "Review noise",
                ],
            ),
            practice(
                id="obs-local",
                title="Local-First Telemetry and User Privacy",
                deck="Observability that respects the machine it runs on, and the person who owns it.",
                purpose=(
                    "Collect only the telemetry needed for support and product decisions, keep it "
                    "local by default, and give users explicit control over what leaves the device."
                ),
                use=[
                    "Crash, usage, or performance data is proposed.",
                    "A diagnostic export is being designed.",
                    "Privacy or regulatory review is required.",
                    "The product promises offline or local-first operation.",
                ],
                avoid=[
                    "Regulated data without a lawful basis and explicit consent.",
                    "A tool with no maintenance or support channel.",
                ],
                inputs=[
                    "Data inventory and purpose",
                    "User expectations and legal constraints",
                    "Local storage and retention limits",
                    "Support evidence requirements",
                    "Threat model and redaction rules",
                ],
                outputs=[
                    "Data map with purpose and location",
                    "Consent and export user experience",
                    "Redaction and retention pipeline",
                    "Offline diagnostic bundle format",
                    "Deletion and verification procedure",
                ],
                steps=[
                    (
                        "Minimize before collecting",
                        "Name the decision each field supports. If removing a field does not change a support answer or product choice, do not collect it.",
                    ),
                    (
                        "Default to local",
                        "Keep logs, metrics, and traces on the device unless the user takes an explicit export action. A network call at idle is a product decision, not a default.",
                    ),
                    (
                        "Separate purposes",
                        "Do not mix operational diagnostics, product analytics, and crash reporting in one consent. Each has a different retention and sharing rule.",
                    ),
                    (
                        "Redact and aggregate",
                        "Strip paths, tokens, repository names, and file contents. Prefer counts and coarse buckets over raw identifiers.",
                    ),
                    (
                        "Design the export",
                        "Show the user the file list, size, and contents summary before sharing. Make the bundle readable and reproducible, not an opaque archive.",
                    ),
                    (
                        "Retain and delete",
                        "Set a local retention window, delete on request, and verify deletion. Backups and caches are part of the data surface.",
                    ),
                    (
                        "Publish the policy",
                        "Document what is collected, where it stays, and how to remove it. A policy that contradicts the code is worse than no policy.",
                    ),
                ],
                checklist=[
                    "Every field has a stated purpose.",
                    "Local storage is the default.",
                    "There is no network call at idle for telemetry.",
                    "Consent is explicit and revocable.",
                    "Sensitive fields are redacted.",
                    "Export contents are inspectable.",
                    "Retention and deletion are implemented.",
                    "Backups and caches are covered.",
                    "The policy matches the behavior.",
                ],
                metrics=[
                    ("Network calls at idle", "0", "Whether local-first is real."),
                    ("Diagnostic fields with a purpose", "100%", "Whether collection is justified."),
                    ("Redaction coverage", "100% of sensitive fields", "Whether exports are safe."),
                    ("Data retained past policy", "0", "Whether deletion works."),
                    ("User-initiated exports", "Tracked", "Whether diagnostics are usable without a backend."),
                ],
                failures=[
                    ("Hidden analytics", "Telemetry enabled by default", "Make collection explicit and local by default."),
                    ("Export leak", "Paths, tokens, or source in bundle", "Redact and preview before sharing."),
                    ("Purpose creep", "Diagnostics reused as analytics", "Separate consent and storage per purpose."),
                    ("Deletion on paper", "No verification", "Test deletion across caches and backups."),
                    ("Consent dark pattern", "Hard to find or revoke", "Expose controls in settings and document them."),
                ],
                example=(
                    "A user clicks Export diagnostics after a crash. Talos assembles logs, recent "
                    "crash metadata, settings with secrets removed, and a version manifest into a "
                    "local zip. The dialog lists each file and lets the user remove any item before "
                    "sending it to support."
                ),
                talos=(
                    "Talos keeps all telemetry local, ships no analytics SDK, and makes update checks "
                    "optional. The diagnostic bundle is user-initiated and inspectable because the "
                    "product cannot see a machine it does not own."
                ),
                questions=[
                    "Which field would we remove if we had to justify it to the user?",
                    "Does any telemetry leave the device without a direct action?",
                    "How would a user verify that deletion actually happened?",
                ],
                flow_steps=[
                    "Minimize data",
                    "Keep local",
                    "Redact and aggregate",
                    "Design export",
                    "Retain and delete",
                    "Publish policy",
                ],
            ),
        ],
    },
]
