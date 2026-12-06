"""Part II practices: code quality and testing."""

from __future__ import annotations

from practice_model import practice

CHAPTERS = [
    {
        "id": "quality",
        "title": "Code Quality and Review",
        "deck": (
            "Quality is cheapest when it is continuous. Keep changes reviewable, "
            "refactoring behavior-preserving, and automated checks useful instead of noisy."
        ),
        "practices": [
            practice(
                id="qual-review",
                title="Code Review",
                deck="Review for correctness, clarity, and risk - not personal style.",
                purpose=(
                    "Catch defects and design problems while they are cheap, spread context, and "
                    "keep the codebase understandable without making review a bottleneck."
                ),
                use=[
                    "A change will be merged into a shared branch.",
                    "A change affects behavior, data, security, or operations.",
                    "Knowledge needs to transfer to another maintainer.",
                ],
                avoid=[
                    "A mechanical generated change verified by a deterministic tool; a spot check is enough.",
                    "An emergency mitigation that must ship now; review immediately afterward.",
                ],
                inputs=[
                    "Small, self-contained change",
                    "Problem statement and acceptance evidence",
                    "Tests and failure-path coverage",
                    "Risk classification",
                ],
                outputs=[
                    "Approval, request for changes, or rejection",
                    "Specific, prioritized comments",
                    "Recorded risks and follow-ups",
                    "Shared understanding of the change",
                ],
                steps=[
                    ("Read intent first", "Read the description and tests before the diff. If purpose is unclear, ask for a description instead of reverse-engineering it."),
                    ("Check the design", "Does the change belong here? Does it preserve boundaries, error behavior, and data ownership? Design problems are cheaper before line-level review."),
                    ("Verify correctness", "Walk the main path, boundaries, failure paths, concurrency, and cleanup. Look for silent partial success and unhandled cancellation."),
                    ("Check tests", "Confirm tests fail without the change and cover behavior that matters. A test that only asserts a mock was called proves little."),
                    ("Review risk", "Check input trust, permissions, secrets, logging, resource limits, and rollback. Include migrations and configuration."),
                    ("Keep comments specific", "Explain the risk or expected behavior. Distinguish blocking defects from suggestions and style preferences."),
                    ("Close the loop", "Confirm the fix, record deferred work, and merge promptly. Reviews that sit for days teach people to batch changes."),
                ],
                checklist=[
                    "The description states problem and approach.",
                    "The diff is small enough to review carefully.",
                    "Tests cover success, boundary, and failure.",
                    "Error handling and cleanup are correct.",
                    "Security and data trust are considered.",
                    "Public behavior and compatibility are checked.",
                    "Migrations and configuration are reversible.",
                    "Comments are specific and prioritized.",
                    "Deferred work has an owner and issue.",
                    "Approval means the reviewer would maintain the change.",
                ],
                metrics=[
                    ("Review turnaround", "Median < 1 day", "Whether review blocks delivery."),
                    ("Change size", "Median < 400 lines", "Whether review can be thorough."),
                    ("Defects found in review", "Tracked", "Whether review catches real risk."),
                    ("Rework rounds", "< 2", "Whether intent and standards are shared."),
                    ("Escaped defects", "Decreasing", "Whether review quality improves."),
                ],
                failures=[
                    ("Rubber stamp", "Approval without reading", "Require a risk and test summary."),
                    ("Style-only review", "Formatting dominates", "Automate style and focus on behavior."),
                    ("Giant diff", "Weeks of work in one review", "Split by behavior or stack changes."),
                    ("Late design review", "Architecture debated at the end", "Review approach before risky work."),
                    ("Review bottleneck", "One person reviews everything", "Distribute ownership and document standards."),
                ],
                example=(
                    "A change adds LSP diagnostics merging. Review checks that stale server ranges "
                    "are cleared, local diagnostics still run without a server, pending requests "
                    "are rejected on exit, and the Problems list stays bounded. Style is handled "
                    "by the formatter."
                ),
                talos=(
                    "Talos reviews treat honesty as a functional requirement. A change that "
                    "advertises completion or formatting must prove the provider is present and "
                    "must leave local checks working when it is not."
                ),
                questions=[
                    "What behavior would break if this change were wrong?",
                    "Which test would fail without the fix?",
                    "Would I be comfortable maintaining this in six months?",
                ],
            ),
            practice(
                id="qual-refactor",
                title="Safe Refactoring",
                deck="Change structure in small, verified steps while behavior stays fixed.",
                purpose=(
                    "Improve design and reduce future change cost without mixing behavior changes "
                    "into structural work or relying on manual retesting."
                ),
                use=[
                    "Code is hard to change, test, or understand.",
                    "A new feature needs a seam that does not exist.",
                    "Duplication or coupling is causing defects.",
                ],
                avoid=[
                    "Behavior is not understood or covered; characterize it first.",
                    "A rewrite is genuinely cheaper and the old system can be retired incrementally.",
                ],
                inputs=[
                    "Characterization tests or production evidence",
                    "Current behavior and constraints",
                    "Target structure and boundaries",
                    "Rollback and compatibility plan",
                ],
                outputs=[
                    "Small, behavior-preserving commits",
                    "Improved seams and tests",
                    "Migration or strangler plan",
                    "Measured change cost",
                ],
                steps=[
                    ("Pin behavior", "Add characterization tests around current behavior, including quirks callers depend on. Do not fix bugs silently during a refactor."),
                    ("Choose one seam", "Identify the smallest boundary that unlocks the change: function, module, interface, or adapter. Avoid refactoring the whole system at once."),
                    ("Separate structure from behavior", "Use commits that only move or rename, then commits that only change behavior, so reviewers can see what actually changed."),
                    ("Work in small steps", "After each step, run tests and keep the system deployable. If a step cannot be verified, it is too large."),
                    ("Use strangler", "Route callers through a new path gradually, keep the old path until parity is proven, then remove it."),
                    ("Measure the result", "Check the metric that motivated the refactor: change lead time, test time, defect rate, or complexity. If nothing improved, stop."),
                    ("Remove scaffolding", "Delete dead code, temporary flags, and compatibility layers when migration completes. Otherwise the refactor becomes permanent debt."),
                ],
                checklist=[
                    "Current behavior is covered by tests or evidence.",
                    "One seam is the focus.",
                    "Structural and behavioral changes are separate commits.",
                    "Each step keeps the system deployable.",
                    "Old and new paths can coexist.",
                    "Parity is verified before removal.",
                    "The motivating metric is measured.",
                    "Dead code and flags are removed.",
                    "Rollback is possible at each step.",
                    "Reviewers can follow the sequence.",
                ],
                metrics=[
                    ("Change lead time", "Decreasing", "Whether structure helps delivery."),
                    ("Test runtime", "Within budget", "Whether the safety net stays usable."),
                    ("Defect rate during refactor", "No increase", "Whether behavior was preserved."),
                    ("Dead code removed", "100% of replaced paths", "Whether the refactor completed."),
                    ("Reverted refactors", "Tracked", "Whether steps were small enough."),
                ],
                failures=[
                    ("Hidden behavior change", "A bug fix slipped in", "Separate commits and tests."),
                    ("Big-bang rewrite", "No parity path", "Use strangler and incremental cutover."),
                    ("No characterization", "Tests encode only new behavior", "Pin current behavior first."),
                    ("Permanent scaffolding", "Flags and adapters remain", "Schedule removal."),
                    ("Refactor without goal", "Nothing improves", "State the metric and stop if it does not move."),
                ],
                example=(
                    "A monolithic editor file is split into diagnostics, LSP, workspace, and shell "
                    "modules. Each extraction moves code with tests unchanged, then adds a seam. "
                    "Behavior stays identical until a separate change improves it."
                ),
                talos=(
                    "Talos's LSP work was added behind a new module and an optional provider. Local "
                    "diagnostics continued to work throughout, so the change could ship even when "
                    "no language server was installed."
                ),
                questions=[
                    "What behavior must remain exactly the same?",
                    "What is the smallest seam that unlocks this change?",
                    "How will we know the refactor actually helped?",
                ],
            ),
            practice(
                id="qual-static",
                title="Static Analysis and Linting",
                deck="Automate checks machines do well, then keep the signal trustworthy.",
                purpose=(
                    "Catch type, style, security, and complexity problems before review while "
                    "keeping warnings actionable and consistent across environments."
                ),
                use=[
                    "A language has a type checker, linter, formatter, or security analyzer.",
                    "Multiple people or environments contribute code.",
                    "A class of defect keeps recurring.",
                ],
                avoid=[
                    "A throwaway prototype where tooling cost exceeds value.",
                    "Rules known to be wrong for the codebase; fix or remove them instead of normalizing noise.",
                ],
                inputs=[
                    "Language and framework versions",
                    "Team conventions and risk areas",
                    "Existing warning baseline",
                    "CI runtime budget",
                ],
                outputs=[
                    "Formatter and linter configuration",
                    "Type-check and security gates",
                    "Baseline and suppression policy",
                    "Fast local and CI commands",
                    "Trend metrics",
                ],
                steps=[
                    ("Start with formatting", "Use one formatter so style stops consuming review attention. Format on save or in a hook, and check in CI."),
                    ("Enable correctness rules", "Prioritize type checking, nullability, resource cleanup, and known security rules. Add style rules only when they prevent real defects."),
                    ("Establish a baseline", "Record existing warnings, fix cheap high-value ones, and prevent new ones. Do not hide the baseline by disabling a rule globally."),
                    ("Make it fast", "Run fast checks locally and in a hook; run heavier analysis in CI. A check that takes too long will be bypassed."),
                    ("Gate the build", "Fail on errors and new warnings in changed code. Allow explicit, dated suppressions with a reason and owner."),
                    ("Review the rules", "Remove rules that produce noise. Add rules when a real defect class appears, with a test or example."),
                    ("Track trends", "Watch warning count, suppression age, and escaped defects. The goal is trustworthy signal, not a zero that hides problems."),
                ],
                checklist=[
                    "One formatter is enforced everywhere.",
                    "Type checking runs in CI.",
                    "Correctness and security rules are enabled.",
                    "Existing warnings have a baseline.",
                    "New warnings fail or are flagged.",
                    "Suppressions require reason, owner, and expiry.",
                    "Local and CI commands are documented.",
                    "Runtime fits the feedback budget.",
                    "Rules are reviewed for false positives.",
                    "Metrics track signal quality.",
                ],
                metrics=[
                    ("New warnings per change", "Zero", "Whether the gate protects the baseline."),
                    ("Suppression age", "< 90 days", "Whether debt is being retired."),
                    ("CI check duration", "Within budget", "Whether checks are actually run."),
                    ("Escaped defect classes", "Decreasing", "Whether rules target real risk."),
                    ("False-positive rate", "Low", "Whether developers trust the signal."),
                ],
                failures=[
                    ("Warning blindness", "Thousands of old warnings", "Baseline, fix high-value, gate new ones."),
                    ("Suppression culture", "Warnings disabled locally", "Require reason, owner, and expiry."),
                    ("Style wars", "Rules encode preference", "Use one formatter and focus on defects."),
                    ("Slow gate", "Checks run only nightly", "Split fast and deep analysis."),
                    ("Tool drift", "Local and CI versions differ", "Pin versions and share configuration."),
                ],
                example=(
                    "TypeScript `tsc --noEmit` and Rust tests run on every change. A new warning "
                    "fails the change; an existing warning can be suppressed only with an issue "
                    "link and expiry. The formatter runs separately so review stays about behavior."
                ),
                talos=(
                    "Talos validates with `npx tsc --noEmit`, `npm test`, and `cargo test "
                    "--workspace`. Clippy warnings in unrelated pre-existing code are recorded "
                    "rather than silenced, so the gate stays honest."
                ),
                questions=[
                    "Which warning class has actually prevented a defect?",
                    "Are suppressions retiring or accumulating?",
                    "Does the check finish fast enough that people run it?",
                ],
            ),
        ],
    },
    {
        "id": "testing",
        "title": "Testing",
        "deck": (
            "Tests are a feedback system, not a coverage score. Choose the right level, "
            "prove behavior, use real contracts where they matter, and keep end-to-end "
            "suites trustworthy."
        ),
        "practices": [
            practice(
                id="test-strategy",
                title="Test Strategy",
                deck="Spend test effort where failure would hurt, and get feedback fast enough to use it.",
                purpose=(
                    "Define which risks are covered at which level, who owns them, and what "
                    "evidence is required before release."
                ),
                use=[
                    "A product has multiple components, integrations, or user journeys.",
                    "Test suites are slow, flaky, or disconnected from risk.",
                    "A release needs an explicit quality argument.",
                ],
                avoid=[
                    "A tiny library with one deterministic function; unit tests may be the whole strategy.",
                    "A prototype where the cost of failure is negligible.",
                ],
                inputs=[
                    "Risk assessment and critical journeys",
                    "Architecture and failure modes",
                    "Current suite speed and flakiness",
                    "Release and compliance requirements",
                ],
                outputs=[
                    "Test levels and ownership",
                    "Risk-to-test mapping",
                    "Environment and data plan",
                    "Coverage and mutation targets",
                    "Release evidence",
                ],
                steps=[
                    ("Rank the risks", "List what would hurt: data loss, security, wrong money, inaccessible UI, failed recovery, silent corruption. Rank by impact and likelihood."),
                    ("Choose the cheapest level", "Use unit tests for logic, integration tests for contracts and storage, end-to-end tests for a few critical journeys, and exploratory testing for the unknown."),
                    ("Assign ownership", "Each level has an owner and a feedback budget. A suite nobody owns becomes slow and ignored."),
                    ("Design test data", "Create deterministic fixtures and realistic edge cases: empty, huge, malformed, and permission-denied."),
                    ("Cover failure paths", "Test timeouts, cancellation, partial writes, dependency failure, and recovery. Happy-path coverage is the easy half."),
                    ("Control flakiness", "Quarantine unstable tests, fix the root cause, and track flake rate. Rerun-until-green hides real defects."),
                    ("Report release evidence", "State what was tested, at which level, on which build, and what remains unverified. Evidence beats a coverage percentage."),
                ],
                checklist=[
                    "Critical journeys and failure modes are listed.",
                    "Each risk maps to a test level or manual check.",
                    "Every level has an owner.",
                    "Unit tests dominate in count; end-to-end tests are few and critical.",
                    "Test data covers empty, large, malformed, and denied cases.",
                    "Failure, cancellation, and recovery are tested.",
                    "Flaky tests are quarantined and tracked.",
                    "Environment differences are documented.",
                    "Release evidence names the build and scope.",
                    "Unverified areas are stated honestly.",
                ],
                metrics=[
                    ("Feedback time", "Unit < 2 min; full < 30 min", "Whether tests are run during development."),
                    ("Flake rate", "< 1%", "Whether results are trustworthy."),
                    ("Critical-risk coverage", "100%", "Whether important paths are tested."),
                    ("Escaped defects", "Decreasing", "Whether the strategy targets real failures."),
                    ("Mutation score on core logic", "Target per module", "Whether assertions are meaningful."),
                ],
                failures=[
                    ("Ice-cream cone", "Many e2e tests, few unit tests", "Rebalance toward fast, focused tests."),
                    ("Coverage theatre", "High coverage, weak assertions", "Use mutation and behavior tests."),
                    ("No failure tests", "Only happy paths covered", "Add timeouts, partial failure, and recovery."),
                    ("Flaky suite", "Reruns become normal", "Quarantine, fix, and track."),
                    ("No release evidence", "Nobody can say what was tested", "Publish scope and build record."),
                ],
                example=(
                    "A desktop editor tests parsing and path validation with unit tests, backend "
                    "commands with integration tests, and five critical journeys end to end: open, "
                    "edit, save, recover, and run. Language-server behavior uses a fake server plus "
                    "one real rust-analyzer smoke test where installed."
                ),
                talos=(
                    "Talos reports 222 JavaScript tests and 86 Rust tests at a recent checkpoint, "
                    "plus type checks. The handbook does not turn those counts into a quality "
                    "claim; it states what is covered and what still requires packaged GUI and "
                    "Windows runtime verification."
                ),
                questions=[
                    "Which failure would be most expensive to miss?",
                    "At which level is that failure cheapest to test?",
                    "What evidence will the release actually carry?",
                ],
            ),
            practice(
                id="test-unit",
                title="Unit Testing",
                deck="Test one behavior at a time with deterministic inputs and meaningful assertions.",
                purpose=(
                    "Provide fast, precise feedback on logic and boundaries so defects are located "
                    "before they travel into integration or production."
                ),
                use=[
                    "A function, module, or state transition has logic worth preserving.",
                    "A boundary or error case is easy to miss manually.",
                    "A refactor needs a safety net.",
                ],
                avoid=[
                    "A thin wrapper around a framework or generated mapping; test at integration level.",
                    "A test that only asserts a mock was called with no observable outcome.",
                ],
                inputs=[
                    "Behavior specification and examples",
                    "Boundary and error cases",
                    "Deterministic clock, randomness, and I/O substitutes",
                    "Naming and structure conventions",
                ],
                outputs=[
                    "Fast, isolated tests",
                    "Clear failure messages",
                    "Boundary and error coverage",
                    "Regression tests for fixed defects",
                ],
                steps=[
                    ("Name the behavior", "Write a test name that states expected outcome and condition. If the name needs 'and', the test does too much."),
                    ("Arrange the smallest world", "Create only the state the behavior needs. Prefer real value objects and simple fakes over deep mock hierarchies."),
                    ("Act once", "Invoke the behavior once per test. Multiple actions make failures ambiguous."),
                    ("Assert the outcome", "Assert observable results, not internal calls. Include the error type, message, or state callers depend on."),
                    ("Cover boundaries", "Test empty, one, many, maximum, malformed, and denied cases. Most defects live at transitions."),
                    ("Remove nondeterminism", "Control time, randomness, locale, filesystem, and network. A test that passes sometimes is not a unit test."),
                    ("Keep it fast", "A unit test should run in milliseconds. Slow setup signals a missing seam, not a reason for a timeout."),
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
                    "The test runs in milliseconds.",
                    "A fixed defect gets a regression test.",
                ],
                metrics=[
                    ("Unit suite runtime", "< 2 minutes", "Whether tests are run frequently."),
                    ("Flake rate", "Zero", "Whether tests are deterministic."),
                    ("Assertion density", "One behavior per test", "Whether failures are precise."),
                    ("Boundary coverage", "All declared boundaries", "Whether edge cases are protected."),
                    ("Regression tests for fixes", "100% of defects", "Whether fixes stay fixed."),
                ],
                failures=[
                    ("Mock-heavy test", "Asserts implementation calls", "Assert observable behavior."),
                    ("Giant arrange", "Hundreds of lines of setup", "Extract builders and test one behavior."),
                    ("Sleep-based test", "Waits for time", "Inject a clock or await a deterministic signal."),
                    ("Shared state", "Tests depend on order", "Isolate and reset state."),
                    ("Coverage without assertions", "Lines execute but nothing is checked", "Require meaningful assertions."),
                ],
                example=(
                    "A position conversion test checks line 0 character 0, the last character of a "
                    "line, an out-of-range line, and a UTF-16 boundary. It asserts offsets, not that "
                    "a helper was called, so internals can change safely."
                ),
                talos=(
                    "Talos's LSP mapping helpers are unit-tested for offset conversion, severity "
                    "mapping, URI handling, hover formatting, and snippet stripping. Those tests "
                    "protect protocol edge cases without a running language server."
                ),
                questions=[
                    "What exact behavior does this test preserve?",
                    "Which boundary is most likely to regress?",
                    "Would this test pass if the implementation were plausibly wrong?",
                ],
            ),
            practice(
                id="test-integration",
                title="Integration and Contract Testing",
                deck="Verify the seams where real components, schemas, and protocols meet.",
                purpose=(
                    "Catch mismatches unit tests cannot see: serialization, database behavior, "
                    "process boundaries, timeouts, and version drift between producers and consumers."
                ),
                use=[
                    "Two components exchange data or share a schema.",
                    "A database, filesystem, process, or network is involved.",
                    "Producers and consumers deploy independently.",
                ],
                avoid=[
                    "A pure in-process calculation with no external contract.",
                    "A third-party service that cannot be exercised representatively; use a contract or fake plus a smoke test.",
                ],
                inputs=[
                    "Interface contracts and schemas",
                    "Realistic dependency versions",
                    "Test data and migration state",
                    "Failure and timeout scenarios",
                ],
                outputs=[
                    "Integration tests against real or faithful dependencies",
                    "Consumer-driven contract tests",
                    "Migration tests",
                    "Failure-path coverage",
                ],
                steps=[
                    ("Identify the seam", "List serialization formats, schemas, protocols, and process boundaries. The seam is where assumptions become visible."),
                    ("Use a faithful dependency", "Prefer the real database, filesystem, or process with isolated state. Document behavior a substitute does not reproduce."),
                    ("Test the contract", "Verify producer and consumer against the same schema. Include optional and unknown fields."),
                    ("Exercise migrations", "Run old schema plus new code and new schema plus old code. Test a partially migrated state and rollback."),
                    ("Test failure", "Cover timeout, unavailable dependency, malformed response, partial write, and retry. Integration failures are rarely clean."),
                    ("Isolate and clean", "Each test owns its data and cleans up. Shared fixtures cause order-dependent failures."),
                    ("Keep the suite bounded", "Run integration tests on every change if fast enough, otherwise on a schedule and before release. Report duration."),
                ],
                checklist=[
                    "Every external seam has at least one integration test.",
                    "Real dependency versions are pinned.",
                    "Contracts are tested from both sides.",
                    "Unknown and optional fields are covered.",
                    "Migrations run forward and backward.",
                    "Timeouts and dependency failure are tested.",
                    "Each test owns and cleans its data.",
                    "Order dependence is prevented.",
                    "Runtime is measured and bounded.",
                    "Unsupported substitute behavior is documented.",
                ],
                metrics=[
                    ("Seam coverage", "100% of external contracts", "Whether integration risk is visible."),
                    ("Contract drift incidents", "Zero", "Whether producers and consumers agree."),
                    ("Migration failures", "Zero data loss", "Whether schema change is safe."),
                    ("Integration suite time", "Within release budget", "Whether it is run often enough."),
                    ("Failure-path coverage", "All declared modes", "Whether recovery is tested."),
                ],
                failures=[
                    ("Mock-only integration", "Real serialization never runs", "Use a real or faithful dependency."),
                    ("Happy-path contract", "Optional fields untested", "Add unknown and missing field cases."),
                    ("Shared database", "Tests interfere", "Isolate schema or data per test."),
                    ("Migration untested", "Old code meets new schema", "Run both directions and partial states."),
                    ("Flaky external service", "Network and rate limits", "Control the dependency or quarantine the test."),
                ],
                example=(
                    "A Tauri command test invokes the real Rust handler with a temporary workspace, "
                    "checks path rejection and revision conflict, and verifies cleanup. A contract "
                    "test asserts the TypeScript payload matches the Rust deserializer."
                ),
                talos=(
                    "Talos tests the Tauri command boundary, workspace path validation, and Git "
                    "path handling with real temporary directories. That catches separator, "
                    "permission, and cleanup defects a pure mock would miss."
                ),
                questions=[
                    "Which assumption is only visible at this seam?",
                    "Does the test use the same version and format as production?",
                    "What happens halfway through this operation?",
                ],
            ),
            practice(
                id="test-e2e",
                title="End-to-End and Exploratory Testing",
                deck="Prove a few critical journeys in the packaged product, then explore what automation cannot anticipate.",
                purpose=(
                    "Verify that real users can complete critical work in the shipped artifact, and "
                    "discover interaction defects that scripted checks miss."
                ),
                use=[
                    "A release candidate exists and critical journeys must be proven.",
                    "A change affects layout, focus, startup, or platform integration.",
                    "Automated tests pass but the product still feels wrong.",
                ],
                avoid=[
                    "Every small change; end-to-end tests are slow and costly.",
                    "A prototype with no packaged artifact or stable journey.",
                ],
                inputs=[
                    "Packaged build and representative environment",
                    "Critical journey list",
                    "Realistic data and window sizes",
                    "Exploratory charters and risk areas",
                ],
                outputs=[
                    "Journey pass/fail evidence",
                    "Screenshots or recordings where useful",
                    "Exploratory findings",
                    "Release recommendation and open risks",
                ],
                steps=[
                    ("Choose few journeys", "Cover install, launch, open, edit, save, recover, run, and exit. Add only journeys whose failure would block release."),
                    ("Use the packaged artifact", "Test the bundle or executable users receive, not only the dev server. Packaging changes paths, permissions, and assets."),
                    ("Control the environment", "Record OS, scale, window size, locale, and installed toolchains. A pass on one configuration is not universal."),
                    ("Automate stable paths", "Use role- or label-based selectors and deterministic data. Avoid brittle pixel or timing assertions for behavior."),
                    ("Explore by charter", "Time-box sessions around a risk: resize, keyboard-only use, crash recovery, slow disk, missing toolchain, hostile file."),
                    ("Record evidence", "Capture exact steps, expected versus actual, and the build hash. A finding without reproduction steps is a rumor."),
                    ("Decide honestly", "State what passed, what failed, and what was not tested. Do not turn a partial matrix into a universal claim."),
                ],
                checklist=[
                    "The packaged artifact is under test.",
                    "Critical journeys are listed and covered.",
                    "OS, scale, locale, and window sizes are recorded.",
                    "Automation uses stable selectors.",
                    "Exploratory charters target real risks.",
                    "Keyboard and accessibility paths are exercised.",
                    "Failure and recovery are included.",
                    "Findings have reproduction steps and build identity.",
                    "Open risks are stated before release.",
                    "Evidence is stored with the release record.",
                ],
                metrics=[
                    ("Critical journey pass rate", "100%", "Whether the product can be used."),
                    ("Flake rate", "< 2%", "Whether automation is trusted."),
                    ("Exploratory findings per session", "Tracked", "Whether sessions are productive."),
                    ("Time to reproduce", "< 10 minutes", "Whether evidence is actionable."),
                    ("Escaped interaction defects", "Decreasing", "Whether coverage matches risk."),
                ],
                failures=[
                    ("Dev-server testing", "Packaged paths differ", "Test the actual artifact."),
                    ("Brittle selectors", "Tests break on layout change", "Use accessible roles and labels."),
                    ("Scripted-only", "Nobody explores", "Add time-boxed charters."),
                    ("Single configuration", "One OS and scale", "Test the promised matrix or state the gap."),
                    ("Vague finding", "No steps or build", "Require reproduction and identity."),
                ],
                example=(
                    "A desktop release is tested on Linux at 100%, 125%, and 150% scale with "
                    "maximized, restored, compact, and narrow windows. The team verifies open, edit, "
                    "save, recover, run, and close, then explores keyboard-only navigation and a "
                    "missing language server."
                ),
                talos=(
                    "Talos's honest position is that static and automated checks pass while a "
                    "packaged GUI resize matrix and actual Windows/WebView2 execution remain "
                    "separate verification steps. The handbook records that gap instead of "
                    "treating a Linux build as proof of Windows behavior."
                ),
                questions=[
                    "Which journey would block release if it failed?",
                    "What is different about the packaged artifact?",
                    "Which configuration have we not actually tested?",
                ],
            ),
        ],
    },
]
