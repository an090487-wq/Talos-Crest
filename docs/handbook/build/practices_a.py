"""Part II practices, domains 1-3: requirements, architecture, reliability."""

from __future__ import annotations

from practice_model import practice

CHAPTERS = [
    {
        "id": "requirements",
        "title": "Requirements and Specification",
        "deck": (
            "Most expensive defects are decisions made before code exists. These "
            "practices turn demand into evidence, keep stories small, quantify quality "
            "attributes, and give the domain one shared language."
        ),
        "practices": [
            practice(
                id="req-discovery",
                title="Requirements Discovery",
                deck="Replace guessed requirements with observed problems, named users, and explicit assumptions.",
                purpose=(
                    "Establish what problem is worth solving, for whom, under which constraints, "
                    "and how success will be recognized before committing engineering capacity."
                ),
                use=[
                    "A new product, workflow, or integration is proposed.",
                    "The request arrives as a solution ('add a button') without a stated problem.",
                    "The cost of building the wrong thing is high or the domain is unfamiliar.",
                    "Several stakeholders disagree about scope or priority.",
                ],
                avoid=[
                    "The change is a small, reversible fix with an obvious owner and acceptance test.",
                    "A production incident requires immediate mitigation; discover afterward.",
                    "A pure refactor with no behavior change needs a design note, not user research.",
                ],
                inputs=[
                    "Stakeholder and user list",
                    "Current workflow and workarounds",
                    "Support tickets, incidents, and usage evidence",
                    "Business, legal, and platform constraints",
                    "Known deadlines and dependencies",
                ],
                outputs=[
                    "Problem statement with evidence",
                    "Primary users and jobs to be done",
                    "Assumptions and open questions",
                    "Scope boundaries and non-goals",
                    "Success measures and decision log",
                ],
                steps=[
                    (
                        "Name the decision",
                        "Write the decision the discovery must support, the date it is needed, and the cost of deciding late. Discovery without a decision is tourism.",
                    ),
                    (
                        "Collect existing evidence",
                        "Read tickets, incident timelines, analytics, and current workarounds before interviewing anyone. Evidence first prevents interviews from becoming opinion collection.",
                    ),
                    (
                        "Interview for past behavior",
                        "Ask what users did last time the problem occurred, what it cost, and what they tried. Avoid asking whether they would like a proposed feature.",
                    ),
                    (
                        "Observe the work",
                        "Watch at least a few real tasks end to end, including handoffs and spreadsheets. The gap between described and actual process is where requirements hide.",
                    ),
                    (
                        "Map actors and context",
                        "Draw who provides input, who decides, who is affected, and which systems or regulations constrain the workflow. Mark every trust boundary.",
                    ),
                    (
                        "State assumptions explicitly",
                        "List beliefs that must be true for the proposal to work, rank them by risk, and choose the cheapest test for the riskiest ones.",
                    ),
                    (
                        "Write the problem statement",
                        "Use one page: situation, problem, affected users, evidence, constraints, non-goals, success signal, and the decision requested.",
                    ),
                    (
                        "Review and record",
                        "Walk the statement through with users and deliverers. Record what changed, what remains unknown, and who accepted the remaining risk.",
                    ),
                ],
                checklist=[
                    "The problem is stated without naming the preferred solution.",
                    "At least three pieces of evidence come from outside the delivery team.",
                    "Primary and secondary users are named, not generalized as 'users'.",
                    "Constraints include budget, timeline, platform, legal, and operational limits.",
                    "Non-goals are explicit enough to reject plausible scope additions.",
                    "The riskiest assumptions have a test, owner, and date.",
                    "Success is measurable without asking the team whether it feels done.",
                    "Open questions have owners and expiry dates.",
                    "The decision log names who decided and what was deferred.",
                    "Discovery findings are stored where future maintainers can find them.",
                ],
                metrics=[
                    ("Discovery cycle time", "5-15 working days", "Whether the team is learning fast enough to decide."),
                    ("Assumptions tested before build", "> 80% of high-risk", "Whether discovery changes decisions or only documents them."),
                    ("Requirements rework rate", "< 15% of stories", "Whether scope was understood before estimation."),
                    ("Stakeholder coverage", "All decision-makers interviewed", "Whether a late veto is likely."),
                    ("Open-question age", "< 10 working days", "Whether uncertainty is being retired or accumulated."),
                ],
                failures=[
                    ("Solution jumping", "A senior person arrived with a preferred design", "Separate problem validation from design review; require evidence before options."),
                    ("Proxy user", "The team interviewed sales or support instead of users", "Include at least three direct users and one edge-case user."),
                    ("Interview theatre", "Questions ask about hypothetical futures", "Ask for recent concrete episodes and artifacts."),
                    ("Analysis paralysis", "Discovery has no decision date", "Time-box it and record what will be decided with current evidence."),
                    ("Ignored constraint", "Legal, offline, or accessibility limits discovered late", "Add a constraint checklist to the first review."),
                ],
                example=(
                    "A team receives 'add cloud sync to the editor'. Interviews show that the real "
                    "problem is losing work when a laptop closes, and that many users work on "
                    "machines that never connect. The problem statement narrows to reliable local "
                    "recovery first, optional sync second. The riskiest assumption - that users want "
                    "accounts - is tested with ten interviews before any sync design starts."
                ),
                talos=(
                    "Talos Crest treats offline operation as a constraint, not a feature toggle. "
                    "A discovery for a new capability must state whether it works with networking "
                    "disabled and which local component provides the result. That single question "
                    "has rejected several attractive but dishonest ideas early."
                ),
                questions=[
                    "What decision will this discovery change, and when is it needed?",
                    "Which assumption would invalidate the whole proposal if it were false?",
                    "What did the user actually do last time, and what did it cost?",
                ],
            ),
            practice(
                id="req-stories",
                title="User Stories and Acceptance Criteria",
                deck="Make work small, vertical, and testable before it enters a sprint.",
                purpose=(
                    "Express a user-visible outcome, its boundaries, and the evidence that will "
                    "prove it works, so delivery can start without renegotiating meaning."
                ),
                use=[
                    "A validated problem is ready for incremental delivery.",
                    "Work must be split across people or iterations.",
                    "Acceptance is disputed or tested only by opinion.",
                ],
                avoid=[
                    "The work is an internal enabling task with no direct user outcome; use a job story or technical task with a definition of done.",
                    "The item is an incident mitigation; use an incident action with an owner and verification.",
                ],
                inputs=[
                    "Problem statement and user evidence",
                    "Domain terms and business rules",
                    "Constraints and non-goals",
                    "Known examples and edge cases",
                ],
                outputs=[
                    "Story statement and context",
                    "Acceptance criteria in examples",
                    "Explicit out-of-scope list",
                    "Test ideas and data needs",
                    "Size and dependency notes",
                ],
                steps=[
                    (
                        "Write the outcome",
                        "Use 'As a <user>, I want <capability>, so that <outcome>'. If the outcome cannot be observed, the story is not ready.",
                    ),
                    (
                        "Add context",
                        "State the trigger, preconditions, and the workflow before and after. A story without context invites the wrong implementation.",
                    ),
                    (
                        "Choose examples",
                        "Write three to seven concrete examples covering the normal case, a boundary, and a failure. Examples are the real specification.",
                    ),
                    (
                        "Turn examples into criteria",
                        "Express each as Given/When/Then or a checked rule. Keep them observable and independent of internal implementation.",
                    ),
                    (
                        "List exclusions",
                        "Name what this story will not do, especially adjacent behavior someone could reasonably assume.",
                    ),
                    (
                        "Slice vertically",
                        "Split by user-visible outcome or rule, not by layer. Each slice should be demonstrable and releasable behind a flag if needed.",
                    ),
                    (
                        "Review with delivery and testing",
                        "Walk the examples with the people who will build and verify them. Resolve ambiguity before estimation.",
                    ),
                ],
                checklist=[
                    "The story names a user and an observable outcome.",
                    "Preconditions and trigger are written down.",
                    "At least one boundary and one failure example exist.",
                    "Acceptance criteria avoid internal class or table names.",
                    "Out-of-scope behavior is explicit.",
                    "The story fits inside one iteration or is clearly split.",
                    "Test data and environment needs are identified.",
                    "Dependencies and feature-flag needs are recorded.",
                    "The definition of done is linked, not restated inconsistently.",
                    "A product owner can accept or reject it without asking the developer what happened.",
                ],
                metrics=[
                    ("Story cycle time", "Median < 4 days", "Whether slices are small enough to learn from."),
                    ("Acceptance criteria coverage", "100% of accepted stories", "Whether scope was agreed before build."),
                    ("Escaped defects per story", "< 0.3", "Whether examples covered real boundaries."),
                    ("Story reopen rate", "< 10%", "Whether acceptance was unambiguous."),
                    ("Slice size", "<= 3 person-days", "Whether work is being batched into mini-projects."),
                ],
                failures=[
                    ("Horizontal slices", "Stories split by database, API, and UI", "Split by user-visible rule or workflow step."),
                    ("Hidden criteria", "Acceptance lives in a reviewer's head", "Require written examples before estimation."),
                    ("Ticket, not story", "The text describes a task and no outcome", "Rewrite around the user-visible change."),
                    ("Giant story", "Everything is 'part of the feature'", "Find the smallest demonstrable outcome and defer the rest."),
                    ("Implementation-coupled criteria", "Criteria mention internal components", "Restate in observable behavior and data."),
                ],
                example=(
                    "Instead of 'build the save system', the team writes: 'As a writer, I want to "
                    "recover unsaved text after a crash, so that a closed lid does not destroy work.' "
                    "Examples cover a clean restart, a crash with two dirty tabs, and a file deleted "
                    "externally. The first slice restores text locally; cloud backup is explicitly out "
                    "of scope."
                ),
                talos=(
                    "Talos stories usually include a state matrix: maximized, restored, compact, and "
                    "narrow windows at 100%, 125%, and 150% scale. That matrix is part of acceptance "
                    "because a feature that works only in one layout is not done."
                ),
                questions=[
                    "What observable outcome does this story change?",
                    "Which boundary example is most likely to fail?",
                    "What is explicitly not included?",
                ],
            ),
            practice(
                id="req-prioritize",
                title="Prioritization and Trade-offs",
                deck="Rank work by explicit value, cost, risk, and opportunity cost instead of a single magic score.",
                purpose=(
                    "Make ordering decisions visible and reviewable so the team ships the most "
                    "important outcome first and can explain what was deferred and why."
                ),
                use=[
                    "Backlog demand exceeds capacity and choices must be made.",
                    "Stakeholders disagree on what comes next or what counts as urgent.",
                    "A proposed item competes with reliability, security, or migration work.",
                    "A roadmap needs a defensible cut line for a fixed date or budget.",
                ],
                avoid=[
                    "An incident or safety issue requires immediate action; stabilize first, then rank follow-up work.",
                    "Only one option is feasible due to a hard regulatory or contractual deadline.",
                    "The work is a tiny hygiene fix that fits inside normal maintenance capacity.",
                ],
                inputs=[
                    "Candidate items with problem statements",
                    "Effort ranges and dependency map",
                    "Value evidence and affected user counts",
                    "Risk, compliance, and operational exposure",
                    "Capacity, deadlines, and cost of delay",
                ],
                outputs=[
                    "Ranked backlog with rationale",
                    "Explicit trade-offs and non-goals",
                    "Decision record for deferred items",
                    "Time horizon and review date",
                    "Owners for top commitments",
                ],
                steps=[
                    (
                        "Define the decision frame",
                        "State the planning horizon, available capacity, and the constraint that forces a choice. Prioritization without a limit becomes a wish list.",
                    ),
                    (
                        "Make items comparable",
                        "Write each candidate as an outcome with evidence, rough cost, dependencies, and the risk of not doing it. Reject items that are still vague solutions.",
                    ),
                    (
                        "Score dimensions separately",
                        "Rate value, urgency, confidence, implementation cost, and operational risk on simple scales. Keep the dimensions visible; a single blended number hides disagreement.",
                    ),
                    (
                        "Compare opportunity cost",
                        "For every item promoted, name what will not be done in the same window. The trade-off is the real decision, not the score.",
                    ),
                    (
                        "Sequence by dependency and learning",
                        "Pull forward work that unlocks others or tests a risky assumption. A high-value item that depends on unknowns may need a discovery slice first.",
                    ),
                    (
                        "Check portfolio balance",
                        "Reserve capacity for defects, reliability, and maintenance. A roadmap with only features borrows from future delivery speed.",
                    ),
                    (
                        "Record and revisit",
                        "Publish the ranked list, the cut line, and the reasons. Revisit when evidence changes, not when the loudest voice asks again.",
                    ),
                ],
                checklist=[
                    "The planning horizon and capacity limit are explicit.",
                    "Every ranked item states a user or business outcome.",
                    "Value, cost, risk, and uncertainty are scored separately.",
                    "Dependencies and blockers are visible.",
                    "Each promoted item names a deferred alternative.",
                    "Reliability and maintenance work have explicit capacity.",
                    "High-uncertainty items include a validation step.",
                    "The decision and rationale are recorded.",
                    "Deferred items have a review date, not a silent graveyard.",
                    "Stakeholders can see why their request lost.",
                ],
                metrics=[
                    ("Planned-to-done ratio", "70-90% per cycle", "Whether commitments match real capacity."),
                    ("Emergency work share", "< 20% of capacity", "Whether prioritization is reactive."),
                    ("Lead time for top items", "Decreasing", "Whether the highest-value work is flowing."),
                    ("Deferred-item revisit rate", "100% on schedule", "Whether trade-offs stay visible."),
                    ("Stakeholder surprise rate", "< 10% of decisions", "Whether rationale is communicated early."),
                ],
                failures=[
                    ("Priority inflation", "Everything labeled P0", "Require a forced rank and a capacity cut line."),
                    ("Single-score theatre", "One formula hides assumptions", "Show dimension scores and the trade-off discussion."),
                    ("Loudest voice wins", "Ranking follows status", "Use evidence, cost of delay, and recorded rationale."),
                    ("Feature-only roadmap", "Maintenance never fits", "Reserve explicit capacity for reliability and debt."),
                    ("Stale backlog", "Old items never reconsidered", "Review deferred work on a fixed cadence."),
                ],
                example=(
                    "A team has capacity for two medium items. They compare crash recovery, a new "
                    "theme, and Git blame view. Recovery scores highest on risk and value because "
                    "it prevents data loss for all users; blame is deferred because it helps a "
                    "subset and depends on Git integration work already planned. The theme loses "
                    "to both, and the decision record names that trade-off."
                ),
                talos=(
                    "Talos prioritizes local correctness over attractive extras: saving, recovery, "
                    "and offline operation outrank cloud sync or plugin ecosystems. When a feature "
                    "needs network access, the ranking must show the user value and the fallback "
                    "path for disconnected use."
                ),
                questions=[
                    "What will not be done if this item is done now?",
                    "Which dimension is driving the rank: value, risk, or uncertainty?",
                    "What evidence would change this priority next review?",
                ],
            ),
            practice(
                id="req-nfr",
                title="Non-Functional Requirements",
                deck="Put numbers and scenarios on the qualities the product must keep while features change.",
                purpose=(
                    "Convert vague adjectives such as fast, secure, and reliable into measurable "
                    "scenarios with budgets, owners, and verification methods."
                ),
                use=[
                    "A system has users, data, or availability expectations.",
                    "A design choice trades latency, cost, safety, or operability.",
                    "A release must be accepted against more than functional behavior.",
                ],
                avoid=[
                    "A throwaway prototype with no users and no data; document the omission.",
                    "A local script whose failure has no meaningful consequence.",
                ],
                inputs=[
                    "User journeys and operational profile",
                    "Current performance and reliability data",
                    "Regulatory, contractual, and platform limits",
                    "Cost and capacity constraints",
                ],
                outputs=[
                    "Quality attribute scenarios",
                    "Budgets per journey or component",
                    "Verification method and frequency",
                    "Owners and escalation path",
                    "Known gaps and accepted risks",
                ],
                steps=[
                    (
                        "Choose the qualities that matter",
                        "Start from the journeys that would hurt most if degraded: performance, availability, recovery, security, accessibility, portability, maintainability, cost.",
                    ),
                    (
                        "Write scenarios",
                        "Use source, stimulus, environment, response, and measure. 'Under a 3x traffic spike, 95% of searches return in under 800 ms.'",
                    ),
                    (
                        "Set budgets",
                        "Allocate end-to-end targets to components and interactions. A page budget without a per-step allocation cannot guide design.",
                    ),
                    (
                        "Define the operational profile",
                        "State the expected load mix, data size, device classes, network conditions, and peak shapes. Averages hide the failures users feel.",
                    ),
                    (
                        "Choose verification",
                        "For each requirement, name the test, monitor, review, or drill that proves it. Unverifiable requirements are wishes.",
                    ),
                    (
                        "Record trade-offs",
                        "State what the target costs and what will be sacrificed if it is missed. Make the trade-off visible to decision-makers.",
                    ),
                    (
                        "Review at release",
                        "Check budgets against measurements, not estimates. Update targets only with evidence and an explicit decision.",
                    ),
                ],
                checklist=[
                    "Each requirement has a number, unit, and percentile.",
                    "The operational profile is stated, including peak and degradation cases.",
                    "Every requirement names a verification method.",
                    "Accessibility and recovery are included, not only speed.",
                    "Budgets are allocated to components or steps.",
                    "Owners exist for each quality attribute.",
                    "Accepted gaps are recorded with a date and decision-maker.",
                    "Targets are tested in CI or production monitoring, not only at launch.",
                    "Trade-offs and costs are visible.",
                    "Requirements are revisited when the architecture changes.",
                ],
                metrics=[
                    ("NFR coverage", "100% of critical journeys", "Whether quality is specified or assumed."),
                    ("Budget compliance", ">= 95% of releases", "Whether targets survive feature pressure."),
                    ("SLO attainment", "As defined per service", "Whether users actually receive the promised quality."),
                    ("Recovery drill success", "100% of scheduled drills", "Whether recovery exists outside documents."),
                    ("Accessibility defects", "Zero critical per release", "Whether inclusion is engineered or deferred."),
                ],
                failures=[
                    ("Adjective requirements", "'Fast' and 'secure' with no measure", "Rewrite as scenarios with thresholds and verification."),
                    ("Average-only targets", "Means hide tail latency", "Use p95/p99 and worst-case scenarios."),
                    ("No owner", "Everyone assumes someone monitors it", "Assign each quality attribute to a named role."),
                    ("Launch-only testing", "Load tested once before release", "Add continuous budgets and regression gates."),
                    ("Ignored operational profile", "Design assumes uniform traffic", "Model peaks, retries, and degraded modes explicitly."),
                ],
                example=(
                    "A desktop editor sets: cold start under 2.5 s on a four-year-old laptop; "
                    "keystroke-to-paint under 50 ms at p95 for a 10,000-line file; recovery of "
                    "unsaved buffers after a crash in under 5 s; zero network calls at startup; "
                    "and usable layout at 100%, 125%, and 150% scale. Each target has a test or "
                    "monitor and a release gate."
                ),
                talos=(
                    "Talos keeps editor font size separate from UI scale, so a non-functional "
                    "requirement about readable code does not accidentally resize the shell. "
                    "Performance budgets are expressed per interaction, not as one vague startup "
                    "number, because typing latency is what users notice."
                ),
                questions=[
                    "Which quality attribute would fail first under peak load?",
                    "How will this requirement be verified after release?",
                    "What is the cost of missing the target, and who accepts it?",
                ],
            ),
            practice(
                id="req-domain",
                title="Domain Modeling and Ubiquitous Language",
                deck="Give the business one vocabulary and make the model's invariants explicit.",
                purpose=(
                    "Reduce translation errors between users, product, and code by defining domain "
                    "terms, boundaries, and rules in one place that all artifacts reference."
                ),
                use=[
                    "Multiple roles use different words for the same concept.",
                    "Business rules are complex, regulated, or frequently disputed.",
                    "A system is being split into services or modules.",
                ],
                avoid=[
                    "A small utility with no domain-specific rules; a short glossary is enough.",
                    "A purely technical infrastructure component with no business semantics.",
                ],
                inputs=[
                    "User interviews and real documents",
                    "Existing reports, forms, and database names",
                    "Rules, exceptions, and regulatory text",
                    "Event history and current process maps",
                ],
                outputs=[
                    "Glossary with one preferred term per concept",
                    "Context map and boundaries",
                    "Invariants and lifecycle rules",
                    "Examples and counterexamples",
                    "Open naming conflicts",
                ],
                steps=[
                    (
                        "Collect the words",
                        "List nouns and verbs from interviews, forms, and code. Mark synonyms, overloaded terms, and words that mean different things to different teams.",
                    ),
                    (
                        "Define one preferred term",
                        "Write a one-sentence definition, a concrete example, and a counterexample. Record rejected synonyms so search can still find them.",
                    ),
                    (
                        "Find the boundaries",
                        "Group terms by the part of the business that owns them. A term with two owners is a boundary problem, not a glossary problem.",
                    ),
                    (
                        "State invariants",
                        "Write rules that must always hold, with the event or check that enforces each. Include temporal rules and exceptions.",
                    ),
                    (
                        "Model lifecycles",
                        "Describe how each core entity is created, changes, and retires. Most disputes are about transitions, not nouns.",
                    ),
                    (
                        "Test the model against examples",
                        "Walk real historical cases through the terms and rules. If the model cannot explain a known case, revise it.",
                    ),
                    (
                        "Publish and enforce",
                        "Use the terms in code, tests, UI, and docs. Add a review check for new synonyms and overloaded names.",
                    ),
                ],
                checklist=[
                    "Every core concept has one preferred term and a definition.",
                    "Rejected synonyms are recorded for searchability.",
                    "Each term names its owning context.",
                    "Invariants have an enforcement point.",
                    "Lifecycle transitions are documented.",
                    "Real historical cases fit the model.",
                    "Code, UI, and documentation use the same terms.",
                    "Ambiguous terms are flagged, not silently standardized.",
                    "The glossary has an owner and review cadence.",
                    "Cross-context translations are explicit.",
                ],
                metrics=[
                    ("Glossary coverage", "100% of core entities", "Whether the model is shared or tribal."),
                    ("Naming conflicts", "Decreasing per quarter", "Whether ambiguity is being retired."),
                    ("Model-related defects", "< 5% of total", "Whether terms and invariants are clear enough."),
                    ("Onboarding time", "Decreasing", "Whether the language is learnable."),
                    ("Cross-context translation defects", "Zero critical", "Whether boundaries are explicit."),
                ],
                failures=[
                    ("Glossary as dictionary", "Terms defined but never used in code", "Enforce terms in reviews and rename overloaded code."),
                    ("One global model", "Every team must use every term", "Split by bounded context and translate explicitly."),
                    ("Noun-only modeling", "Lifecycles and rules ignored", "Model events and state transitions."),
                    ("Political naming", "Terms chosen by seniority", "Choose the term that best explains real cases."),
                    ("Stale glossary", "No owner after launch", "Assign ownership and review with each domain change."),
                ],
                example=(
                    "A payments team uses 'customer', 'account', and 'billing party' "
                    "interchangeably. Modeling shows three distinct concepts with different "
                    "lifecycles and legal meaning. The glossary separates them, the API is renamed, "
                    "and a translation table maps the legacy database columns."
                ),
                talos=(
                    "Talos uses 'workspace', 'repository', 'project', and 'folder' deliberately. "
                    "A workspace is the opened directory; a repository is the Git top level, which "
                    "may be above the workspace. Source Control resolves paths relative to the "
                    "repository, not the workspace, because conflating the two caused real defects."
                ),
                questions=[
                    "Which word means different things to different teams?",
                    "Which invariant is enforced only by convention today?",
                    "Where does one context end and another begin?",
                ],
            ),
            practice(
                id="req-trace",
                title="Traceability and Change Control",
                deck="Link decisions, requirements, tests, and releases so scope can change without losing why.",
                purpose=(
                    "Keep a lightweight chain from problem to shipped behavior so impact is "
                    "visible, changes are reviewed deliberately, and delivery does not freeze "
                    "under the fear of unknown consequences."
                ),
                use=[
                    "Multiple stories, teams, or releases depend on the same requirement.",
                    "Regulated, safety, or customer-committed behavior needs evidence.",
                    "Scope changes arrive mid-delivery and impact must be assessed quickly.",
                    "Defects or incidents require finding which decision introduced a behavior.",
                ],
                avoid=[
                    "A tiny, isolated change with one commit and one obvious test; normal commit messages are enough.",
                    "A prototype that will be discarded and has no audit or maintenance need.",
                    "Traceability used as approval theater that blocks every small fix.",
                ],
                inputs=[
                    "Approved requirements and acceptance criteria",
                    "Decision records and design notes",
                    "Work items, commits, and pull requests",
                    "Test cases and release records",
                    "Change requests and impact questions",
                ],
                outputs=[
                    "Trace links across requirement, design, code, and test",
                    "Change request record with impact assessment",
                    "Updated scope, status, and rationale",
                    "Release notes tied to delivered behavior",
                    "Audit trail for accepted and rejected changes",
                ],
                steps=[
                    (
                        "Choose the trace units",
                        "Decide what must be linked: requirement, story, ADR, commit, test, and release. Trace only what you will use; excessive granularity becomes noise.",
                    ),
                    (
                        "Assign stable identifiers",
                        "Give each requirement and decision an ID that survives renames. Link work items and commits to that ID so history remains searchable.",
                    ),
                    (
                        "Link forward and backward",
                        "For each requirement, record the design and tests that satisfy it. For each test and commit, record the requirement or decision it supports.",
                    ),
                    (
                        "Assess proposed changes",
                        "When scope changes, identify affected requirements, interfaces, tests, data, and operational docs before accepting the work. Estimate impact, not just effort.",
                    ),
                    (
                        "Decide with explicit authority",
                        "Record who approved, rejected, or deferred the change, and what trade-off was accepted. Unowned changes become accidental scope.",
                    ),
                    (
                        "Update the chain",
                        "When behavior changes, update the linked tests, docs, and release notes in the same work. A broken chain is worse than no chain because it lies.",
                    ),
                    (
                        "Review trace health",
                        "Sample links during release reviews: can you walk from a shipped change to its requirement and evidence? Fix gaps while context is fresh.",
                    ),
                ],
                checklist=[
                    "Critical requirements have stable IDs.",
                    "Each requirement links to design or implementation evidence.",
                    "Each requirement links to verification evidence.",
                    "Commits or pull requests reference the relevant requirement or decision.",
                    "Change requests include impact on scope, tests, and risk.",
                    "Approvals and rejections are recorded with an owner.",
                    "Deferred changes have a revisit date.",
                    "Release notes map to delivered requirements or fixes.",
                    "Broken or missing links are repaired during review.",
                    "Traceability depth matches risk; low-risk work stays lightweight.",
                ],
                metrics=[
                    ("Requirement-to-test coverage", "100% of critical requirements", "Whether promised behavior is verified."),
                    ("Orphan change rate", "< 5% of commits", "Whether work can be explained later."),
                    ("Change assessment lead time", "< 1 day for routine changes", "Whether impact is understood quickly."),
                    ("Broken link count", "Zero at release", "Whether the trace is trustworthy."),
                    ("Scope change rework", "Decreasing per release", "Whether changes are evaluated before implementation."),
                ],
                failures=[
                    ("Traceability theatre", "Links exist but nobody uses them", "Review a sample during release and keep only useful links."),
                    ("Frozen scope", "All change treated as failure", "Use lightweight impact assessment and explicit decisions."),
                    ("ID churn", "Renamed items lose history", "Assign stable IDs and keep aliases."),
                    ("Late impact discovery", "Change accepted without test/doc review", "Require an impact checklist before approval."),
                    ("Broken chain", "Code changed, tests not updated", "Update links and evidence in the same pull request."),
                ],
                example=(
                    "A request arrives to change workspace restore behavior. The team traces the "
                    "original requirement to the session model, restore tests, and release note. "
                    "Impact analysis shows the change affects crash recovery and narrow-window "
                    "layout. They approve a smaller change, add two tests, and record the deferred "
                    "part as a follow-up with an owner."
                ),
                talos=(
                    "Talos links behavior changes to ADRs and focused tests, especially around "
                    "layout, Git path resolution, and session restore. A change request that "
                    "touches Tauri commands must also trace to the security boundary note, so a "
                    "convenience fix does not silently widen file access."
                ),
                questions=[
                    "Can we trace this shipped behavior back to the decision that requested it?",
                    "What tests and docs must change if this request is accepted?",
                    "Who has the authority to accept the trade-off?",
                ],
            ),
        ],
    },
    {
        # Keep this distinct from the Part I product chapter with the same
        # slug; duplicate ids collide in the TOC page map.
        "id": "practice-architecture",
        "title": "Architecture and Design",
        "deck": (
            "Architecture is the set of decisions that are expensive to reverse. These "
            "practices record decisions, choose boundaries, design interfaces, and evolve "
            "data without breaking the people who depend on it."
        ),
        "practices": [
            practice(
                id="arch-adr",
                title="Architecture Decision Records",
                deck="Write the decision, the alternatives, and the consequences while the context is still fresh.",
                purpose=(
                    "Preserve the reasoning behind structural choices so future maintainers can "
                    "distinguish a deliberate constraint from an accident."
                ),
                use=[
                    "A choice affects multiple teams, deployments, or years of maintenance.",
                    "A decision is controversial, costly to reverse, or likely to be questioned.",
                    "A constraint is discovered that changes what is possible.",
                ],
                avoid=[
                    "A local implementation detail that can be changed in an afternoon.",
                    "A decision that is already codified and uncontroversial; a code comment may suffice.",
                ],
                inputs=[
                    "Problem and forces",
                    "Options considered",
                    "Evidence and experiments",
                    "Constraints and stakeholders",
                ],
                outputs=[
                    "One-page decision record",
                    "Status and date",
                    "Consequences, including negative ones",
                    "Follow-up actions and review date",
                ],
                steps=[
                    (
                        "Name the decision",
                        "Write a title that states the choice, not the topic: 'Use SQLite for local Chronicle storage', not 'Database'.",
                    ),
                    (
                        "Describe the forces",
                        "List the requirements, constraints, and quality attributes that make this decision necessary.",
                    ),
                    (
                        "List real alternatives",
                        "Include the status quo and at least one option you rejected for a concrete reason. A single-option ADR is a justification, not a decision.",
                    ),
                    (
                        "State the decision",
                        "Use active voice and scope: what is chosen, where it applies, and what is explicitly excluded.",
                    ),
                    (
                        "Record consequences",
                        "List benefits, costs, new risks, migration needs, and what becomes harder. Honest negatives are the most valuable part.",
                    ),
                    (
                        "Set status and ownership",
                        "Mark proposed, accepted, superseded, or rejected, with a date and owner.",
                    ),
                    (
                        "Link and review",
                        "Link code, issues, and related ADRs. Revisit when an assumption changes, and supersede rather than rewrite history.",
                    ),
                ],
                checklist=[
                    "The title states the decision.",
                    "Context includes forces, not just background.",
                    "At least two alternatives are compared.",
                    "The status quo is considered.",
                    "Consequences include negative outcomes.",
                    "Scope and exclusions are explicit.",
                    "Status, date, and owner are recorded.",
                    "Related code and issues are linked.",
                    "A review trigger is defined.",
                    "Superseded records remain readable.",
                ],
                metrics=[
                    ("Decision latency", "Days, not months", "Whether the team can commit."),
                    ("ADR coverage", "All irreversible choices", "Whether reasoning is preserved."),
                    ("Superseded decisions documented", "100%", "Whether history is being rewritten."),
                    ("Time to answer 'why'", "< 10 minutes", "Whether records are findable and useful."),
                    ("Reversals with recorded rationale", "100%", "Whether learning is captured."),
                ],
                failures=[
                    ("Decision theatre", "ADR written after implementation to justify it", "Write before commitment, update after evidence."),
                    ("No alternatives", "Only the chosen option appears", "Require at least one rejected option with a reason."),
                    ("Hidden consequences", "Only benefits listed", "Add a costs and risks section."),
                    ("ADR sprawl", "Every variable gets a record", "Reserve ADRs for costly, cross-cutting choices."),
                    ("Immutable theatre", "Old records edited to look right", "Supersede with a new record and keep history."),
                ],
                example=(
                    "A team chooses a single CodeMirror host with one state per tab instead of "
                    "one editor instance per tab. The ADR records the memory and extension-state "
                    "benefits, the cost of explicit scroll restoration, and the trigger for "
                    "revisiting: if independent editor panes become a requirement."
                ),
                talos=(
                    "Talos records decisions such as Git CLI only, one editor host, local-only "
                    "Chronicle, and a generic LSP client. Those records explain why the product "
                    "refuses attractive shortcuts, such as reimplementing Git or bundling every "
                    "language server."
                ),
                questions=[
                    "What would make this decision wrong in a year?",
                    "Which alternative is most tempting, and why was it rejected?",
                    "Who needs to know about this decision, and how will they find it?",
                ],
            ),
            practice(
                id="arch-boundaries",
                title="System Decomposition and Boundaries",
                deck="Split systems where change, ownership, and failure naturally separate.",
                purpose=(
                    "Choose modules and services that can change independently, own their data, "
                    "and fail without taking the whole product down."
                ),
                use=[
                    "A system is growing beyond one team's ability to understand or deploy.",
                    "Different parts change at different rates or for different reasons.",
                    "A failure in one area repeatedly damages unrelated areas.",
                ],
                avoid=[
                    "A small product with one team and one deployment; premature boundaries add cost.",
                    "Splitting only because a technology is fashionable.",
                ],
                inputs=[
                    "Change history and team ownership",
                    "Data ownership and consistency needs",
                    "Failure domains and load patterns",
                    "Deployment and operational constraints",
                ],
                outputs=[
                    "Boundary map and responsibilities",
                    "Interface contracts",
                    "Data ownership table",
                    "Dependency direction rules",
                    "Migration sequence",
                ],
                steps=[
                    (
                        "Map change",
                        "Group capabilities by what changes together and who asks for the change. Boundaries that cut across every feature are wrong.",
                    ),
                    (
                        "Assign data ownership",
                        "Each entity has one writer. Shared writes create hidden coupling and distributed invariants.",
                    ),
                    (
                        "Choose failure domains",
                        "Decide what must survive when a component dies. A boundary that cannot isolate failure is only a code organization.",
                    ),
                    (
                        "Define interfaces",
                        "Specify inputs, outputs, errors, idempotency, and versioning. Keep the interface smaller than the implementation.",
                    ),
                    (
                        "Set dependency direction",
                        "Make dependencies point toward stable policy, not volatile detail. Reject cycles before they become architecture.",
                    ),
                    (
                        "Plan the migration",
                        "Move one capability at a time with a compatibility path and a rollback. Big-bang splits rarely survive contact with production.",
                    ),
                    (
                        "Review operationally",
                        "Check deploy, observe, debug, and recover for each boundary. A boundary you cannot operate is not real.",
                    ),
                ],
                checklist=[
                    "Each boundary has a single owner.",
                    "Each entity has one writer.",
                    "Interfaces are explicit and versioned.",
                    "Failure isolation is stated and tested.",
                    "Dependency direction has no cycles.",
                    "Shared libraries are deliberate, not accidental.",
                    "Deployment and rollback are independent.",
                    "Observability crosses the boundary.",
                    "Migration is incremental and reversible.",
                    "The split has a measurable benefit.",
                ],
                metrics=[
                    ("Cross-boundary changes", "Decreasing", "Whether boundaries match change patterns."),
                    ("Independent deploy frequency", "Increasing", "Whether teams are actually decoupled."),
                    ("Blast radius", "Bounded per failure", "Whether failure domains work."),
                    ("Interface breakage", "Zero unversioned", "Whether contracts are respected."),
                    ("Cycle count", "Zero", "Whether dependency direction is healthy."),
                ],
                failures=[
                    ("Distributed monolith", "Services share a database or deploy together", "Assign data ownership and independent releases."),
                    ("Boundary by layer", "UI, logic, and data split across teams", "Split by capability and change."),
                    ("Chatty interface", "Many fine-grained calls per action", "Design coarse, task-oriented contracts."),
                    ("Hidden coupling", "Shared tables or global state", "Make ownership and interfaces explicit."),
                    ("Premature split", "One team operates ten services", "Start with modules and split only with evidence."),
                ],
                example=(
                    "An editor is split into a shell, workspace scanner, Git adapter, runner, and "
                    "language-server transport. Each owns its processes and data. The editor can "
                    "still open and save files when Git or a language server fails, because those "
                    "boundaries isolate failure rather than only organizing code."
                ),
                talos=(
                    "Talos keeps the webview unprivileged and the Rust core privileged. That is a "
                    "security boundary first and a code boundary second. The renderer can fail and "
                    "reload without granting itself filesystem or process access."
                ),
                questions=[
                    "What changes together, and what only appears to?",
                    "Which data has more than one writer?",
                    "What still works when this component is down?",
                ],
            ),
            practice(
                id="arch-fitness",
                title="Architecture Fitness Functions",
                deck="Turn architectural invariants into automated checks that fail before drift becomes normal.",
                purpose=(
                    "Encode the rules that keep the architecture healthy as repeatable checks, "
                    "so boundaries, budgets, and offline guarantees survive day-to-day delivery "
                    "pressure."
                ),
                use=[
                    "An architectural rule matters but is currently enforced only by review memory.",
                    "A codebase is growing and dependency drift is likely.",
                    "Performance, security, or offline constraints have regressed before.",
                    "A migration requires temporary exceptions that must expire.",
                ],
                avoid=[
                    "The rule is vague and cannot be measured or asserted yet; define the decision first.",
                    "A one-off prototype has no maintenance horizon.",
                    "The check would be more expensive than the risk and no cheaper signal exists.",
                ],
                inputs=[
                    "Architectural decisions and invariants",
                    "Dependency graph and module boundaries",
                    "Performance and startup budgets",
                    "Security and offline requirements",
                    "CI pipeline and test harness",
                ],
                outputs=[
                    "Executable fitness checks in CI",
                    "Named owners and failure messages",
                    "Baseline thresholds and waiver rules",
                    "Trend reports for key structural metrics",
                    "Exception records with expiry dates",
                ],
                steps=[
                    (
                        "Select invariants worth guarding",
                        "Choose rules whose violation is costly or hard to notice: dependency direction, forbidden imports, startup time, bundle size, or no-network startup. Skip taste-only rules.",
                    ),
                    (
                        "Define a measurable assertion",
                        "Express each rule as pass/fail or a numeric threshold with a clear source of truth. A fitness function without a deterministic signal becomes debate.",
                    ),
                    (
                        "Place checks near the work",
                        "Run fast checks in local hooks or CI on every change; run heavier budget checks on scheduled or release pipelines. The check must run where it can stop drift.",
                    ),
                    (
                        "Make failures actionable",
                        "Report the violated rule, the offending module or metric, and the next step. A cryptic failure teaches nothing and will be bypassed.",
                    ),
                    (
                        "Manage exceptions explicitly",
                        "Allow waivers only with an owner, reason, and expiry date. Temporary migration holes are acceptable; permanent holes are architecture erosion.",
                    ),
                    (
                        "Track trends, not just passes",
                        "Record timings, dependency counts, and size budgets over time. A passing check can still hide a bad trend until the threshold is crossed.",
                    ),
                    (
                        "Review rules with decisions",
                        "When an ADR changes, update or retire its fitness checks. Stale checks enforce yesterday's architecture.",
                    ),
                ],
                checklist=[
                    "Each check maps to a named architectural decision or risk.",
                    "Assertions are deterministic and reproducible in CI.",
                    "Failure messages name the rule and the offending location.",
                    "Checks cover dependency, performance, or security boundaries as relevant.",
                    "Thresholds have baselines and documented rationale.",
                    "Exceptions require owner, reason, and expiry date.",
                    "Fast checks run on ordinary pull requests.",
                    "Heavy checks have a defined schedule and owner.",
                    "Trends are visible to the team.",
                    "Retired decisions have their checks removed or updated.",
                ],
                metrics=[
                    ("Architectural violation escape rate", "Zero to main", "Whether drift is caught before merge."),
                    ("Fitness check runtime", "< 10 min for PR checks", "Whether checks are cheap enough to keep."),
                    ("Waiver count", "Decreasing, none expired", "Whether exceptions are controlled."),
                    ("Budget regression detection time", "Same day", "Whether performance drift is visible quickly."),
                    ("False positive rate", "< 2%", "Whether developers trust the checks."),
                ],
                failures=[
                    ("Paper rule", "Decision exists but no check enforces it", "Automate the highest-risk invariants first."),
                    ("Noisy gate", "Flaky measurements block work", "Stabilize fixtures and separate trend checks from hard gates."),
                    ("Permanent waiver", "Temporary exception never removed", "Require expiry dates and review."),
                    ("Overfitted rule", "Check blocks valid evolution", "Tie rules to decisions and revisit when decisions change."),
                    ("Invisible trend", "Metric creeps toward limit", "Chart values over time, not only pass/fail."),
                ],
                example=(
                    "A team adds a CI check that fails if the renderer imports Tauri shell APIs "
                    "directly, and another that measures cold start on a reference build. When a "
                    "new feature adds a convenience import and increases startup by 400 ms, the "
                    "pull request fails with the violated boundary and the measured delta."
                ),
                talos=(
                    "Talos fitness functions should assert that the webview has no direct shell or "
                    "filesystem escape hatch, that startup stays within budget, and that core editor "
                    "actions make zero network calls. A check can also forbid Git path handling "
                    "outside the repository-root resolver."
                ),
                questions=[
                    "Which architectural rule would cause the most damage if it drifted silently?",
                    "Can this rule be checked deterministically on every change?",
                    "What is the owner and expiry for any current exception?",
                ],
            ),
            practice(
                id="arch-api",
                title="API Design and Versioning",
                deck="Design interfaces for the caller's task, then keep them compatible on purpose.",
                purpose=(
                    "Provide predictable, documented contracts that can evolve without breaking "
                    "clients or forcing synchronized releases."
                ),
                use=[
                    "Two components, teams, or organizations exchange data.",
                    "A public or long-lived internal interface exists.",
                    "Clients cannot be upgraded in lockstep.",
                ],
                avoid=[
                    "A private function inside one module with no external caller.",
                    "A short-lived experiment explicitly marked unstable.",
                ],
                inputs=[
                    "Caller journeys and error cases",
                    "Data model and ownership",
                    "Compatibility policy",
                    "Traffic, latency, and security constraints",
                ],
                outputs=[
                    "Contract with examples",
                    "Error taxonomy",
                    "Versioning and deprecation policy",
                    "Idempotency and pagination rules",
                    "Contract tests",
                ],
                steps=[
                    (
                        "Start from the task",
                        "Describe what the caller is trying to accomplish, not the internal entity layout. Task-oriented APIs age better than table-shaped ones.",
                    ),
                    (
                        "Define success and failure",
                        "Specify status codes or result kinds, error payloads, retries, and partial failure. Callers need to know what to do, not only what went wrong.",
                    ),
                    (
                        "Make writes safe",
                        "Use idempotency keys for retryable writes, define conflict behavior, and state whether operations are atomic.",
                    ),
                    (
                        "Bound responses",
                        "Add pagination, filtering, field selection, and maximum sizes. Unbounded responses become outages.",
                    ),
                    (
                        "Version deliberately",
                        "Prefer additive change. When a break is unavoidable, use a new version or a compatibility window with a migration guide.",
                    ),
                    (
                        "Document with examples",
                        "Include a minimal request, a full request, a failure, and a retry. Examples catch ambiguity that schemas miss.",
                    ),
                    (
                        "Test the contract",
                        "Run consumer-driven or schema tests in CI. A contract that is not tested drifts silently.",
                    ),
                ],
                checklist=[
                    "The contract is task-oriented and named consistently.",
                    "Error cases and retry semantics are documented.",
                    "Writes state idempotency and conflict behavior.",
                    "Responses are bounded and paginated.",
                    "Authentication and authorization are explicit.",
                    "Versioning policy and deprecation window exist.",
                    "Examples cover success, failure, and retry.",
                    "Contract tests run in CI.",
                    "Rate limits and quotas are visible.",
                    "Sensitive fields are classified.",
                ],
                metrics=[
                    ("Unversioned breaking changes", "Zero", "Whether compatibility is controlled."),
                    ("Contract test coverage", "100% of public operations", "Whether drift is caught."),
                    ("Client integration time", "Decreasing", "Whether the API is understandable."),
                    ("Error rate by class", "Within budget", "Whether failure semantics are usable."),
                    ("Deprecation completion", "100% by deadline", "Whether old versions actually retire."),
                ],
                failures=[
                    ("Entity-shaped API", "Database tables exposed directly", "Model caller tasks and hide storage."),
                    ("Breaking additive change", "A field changes meaning", "Version semantics; never reuse names."),
                    ("Unbounded list", "No pagination or limit", "Add cursor pagination and caps."),
                    ("Retry-unsafe writes", "Duplicate creates on retry", "Require idempotency keys."),
                    ("Documentation drift", "Examples not tested", "Generate or test examples in CI."),
                ],
                example=(
                    "A file API exposes 'read snapshot', 'write with expected revision', and "
                    "'list changes since cursor' instead of raw rows. Writes carry an idempotency "
                    "key and a revision, so retries and conflicts are explicit. A contract test "
                    "runs against both the client and server."
                ),
                talos=(
                    "Tauri commands are Talos's internal API. They validate paths in Rust, return "
                    "typed errors, and use events for streaming work. The webview never receives a "
                    "raw capability to read or execute anything; it receives a named operation "
                    "with validated inputs."
                ),
                questions=[
                    "What is the caller trying to accomplish?",
                    "What happens if this request is retried twice?",
                    "How will an old client behave after the next change?",
                ],
            ),
            practice(
                id="arch-data",
                title="Data Modeling and Schema Evolution",
                deck="Treat schemas as long-lived contracts and migrations as reversible production changes.",
                purpose=(
                    "Store data with explicit ownership, constraints, and a migration path that "
                    "keeps old and new code working during deployment."
                ),
                use=[
                    "Persistent data outlives a single release.",
                    "Multiple readers or writers exist.",
                    "A schema change must deploy without downtime.",
                ],
                avoid=[
                    "Ephemeral in-memory data with no compatibility requirement.",
                    "A disposable prototype whose data is explicitly discarded.",
                ],
                inputs=[
                    "Entities, relationships, and invariants",
                    "Access patterns and volume estimates",
                    "Retention and privacy rules",
                    "Deployment model and rollback plan",
                ],
                outputs=[
                    "Logical and physical schema",
                    "Constraints and indexes",
                    "Migration scripts",
                    "Compatibility and backfill plan",
                    "Retention and deletion rules",
                ],
                steps=[
                    (
                        "Model invariants first",
                        "State what must always be true, then choose keys, constraints, and transactions that enforce it. A schema without invariants is a spreadsheet.",
                    ),
                    (
                        "Design for access patterns",
                        "List the queries and writes the product needs, with expected volume and latency. Indexes follow access, not intuition.",
                    ),
                    (
                        "Choose identity and ownership",
                        "Define stable identifiers, natural versus surrogate keys, and which component may write each entity.",
                    ),
                    (
                        "Plan the migration",
                        "Use expand, backfill, switch, contract. Add new structures, fill them, move readers, then remove old ones after a safe window.",
                    ),
                    (
                        "Make migrations observable",
                        "Log progress, bound batch sizes, support resume, and measure lag. Long migrations fail operationally more often than logically.",
                    ),
                    (
                        "Protect privacy",
                        "Classify fields, minimize collection, define retention, and make deletion real. Sensitive data in logs or backups is still exposed.",
                    ),
                    (
                        "Test compatibility",
                        "Run old and new code against the migrated schema. Test rollback and a partially migrated state.",
                    ),
                ],
                checklist=[
                    "Invariants are enforced by constraints or transactions.",
                    "Every entity has one writer.",
                    "Indexes match real queries.",
                    "Migration uses expand/contract.",
                    "Backfill is bounded, resumable, and observable.",
                    "Old and new code coexist during rollout.",
                    "Rollback is tested, not assumed.",
                    "Retention and deletion are implemented.",
                    "Sensitive fields are classified and minimized.",
                    "Backups restore within the recovery target.",
                ],
                metrics=[
                    ("Migration duration", "Within deployment window", "Whether change is operationally safe."),
                    ("Failed migrations", "Zero data loss", "Whether rehearsals are adequate."),
                    ("Query latency by access pattern", "Within budget", "Whether indexes and model fit."),
                    ("Schema drift", "Zero unmanaged", "Whether environments match."),
                    ("Restore test success", "100% of drills", "Whether backups are real."),
                ],
                failures=[
                    ("Big-bang migration", "One irreversible step", "Use expand/contract with a rollback window."),
                    ("Missing constraint", "Application-only invariants", "Enforce critical rules in storage when possible."),
                    ("Index by guess", "No query evidence", "Measure access patterns and add indexes deliberately."),
                    ("Unbounded backfill", "Locks and timeouts", "Batch, throttle, resume, and monitor."),
                    ("Retention on paper", "Data kept forever", "Implement deletion and verify it."),
                ],
                example=(
                    "Renaming a column is done in four releases: add the new column and dual-write; "
                    "backfill in batches; switch reads and verify; stop writing the old column and "
                    "drop it after the compatibility window. Each step is independently reversible."
                ),
                talos=(
                    "Chronicle Phase 1 deliberately adds no schema and no new IPC surface. It reuses "
                    "existing observations, which keeps the migration surface at zero while still "
                    "delivering local error memory."
                ),
                questions=[
                    "Which invariant is enforced only by application code?",
                    "What does the system look like halfway through the migration?",
                    "Can we restore this data within the promised recovery time?",
                ],
            ),
            practice(
                id="arch-evolution",
                title="Evolutionary Architecture",
                deck="Design boundaries and migration paths so the system can change incrementally without a rewrite.",
                purpose=(
                    "Keep architecture adaptable by making change directions explicit, protecting "
                    "invariants with fitness checks, and planning reversible steps from the "
                    "current system to the next one."
                ),
                use=[
                    "The product will evolve over years and major rewrites are too risky.",
                    "A boundary or technology choice may need to change as evidence arrives.",
                    "Multiple teams need to deliver independently while the architecture shifts.",
                    "Legacy behavior must coexist with a new approach during migration.",
                ],
                avoid=[
                    "The system is disposable or has a fixed short lifetime.",
                    "A decision is already stable and low-cost to keep; do not add abstraction for its own sake.",
                    "The team lacks baseline tests and cannot safely make incremental change.",
                ],
                inputs=[
                    "Current architecture and dependency map",
                    "Known change vectors and business forecasts",
                    "Architectural decisions and fitness functions",
                    "Migration constraints and compatibility needs",
                    "Operational and delivery capacity",
                ],
                outputs=[
                    "Targeted evolution plan and guardrails",
                    "Versioned seams and compatibility contracts",
                    "Incremental migration steps with rollback points",
                    "Fitness checks for protected invariants",
                    "Retirement plan for legacy paths",
                ],
                steps=[
                    (
                        "Identify likely directions of change",
                        "Use incident history, roadmap pressure, and dependency pain to list where change is probable. Evolve toward real pressure, not speculative flexibility.",
                    ),
                    (
                        "Protect the invariants",
                        "State what must remain true during change: data ownership, security boundaries, offline behavior, or latency budgets. Encode them as tests and fitness functions.",
                    ),
                    (
                        "Create seams, not frameworks",
                        "Introduce narrow interfaces or adapters at the point of expected change. Avoid generic abstraction layers that add indirection without a known migration.",
                    ),
                    (
                        "Plan incremental migration",
                        "Break the change into small, reversible steps with compatibility windows. Each step should leave the system deployable and observable.",
                    ),
                    (
                        "Run old and new paths in parallel when needed",
                        "Use feature flags, dual writes, or shadow reads only for the migration window. Define the source of truth and the comparison signal.",
                    ),
                    (
                        "Remove legacy paths",
                        "Set a retirement date, monitor remaining usage, and delete old code once safe. Dead compatibility paths become accidental architecture.",
                    ),
                    (
                        "Record learning",
                        "Update ADRs, diagrams, and fitness checks after each migration step. Evolution without documentation recreates the same debate.",
                    ),
                ],
                checklist=[
                    "Expected change vectors are based on evidence.",
                    "Core invariants are explicit and protected by checks.",
                    "New seams have a concrete migration purpose.",
                    "Migration steps are incremental and reversible.",
                    "Compatibility windows and ownership are defined.",
                    "Parallel paths have a clear source of truth.",
                    "Legacy retirement has a date and removal criteria.",
                    "Observability covers both old and new paths during migration.",
                    "ADRs and diagrams are updated after each step.",
                    "The team can deliver features during the evolution.",
                ],
                metrics=[
                    ("Migration step lead time", "Days to weeks", "Whether evolution is incremental."),
                    ("Rollback success rate", "100% of rehearsed steps", "Whether changes are safe to reverse."),
                    ("Legacy path age", "Within planned window", "Whether temporary compatibility is being removed."),
                    ("Invariant violations during migration", "Zero", "Whether guardrails hold."),
                    ("Change cost trend", "Stable or decreasing", "Whether the architecture is becoming easier to evolve."),
                ],
                failures=[
                    ("Speculative abstraction", "Generic layers for imagined futures", "Add seams only at evidenced change points."),
                    ("Big-bang rewrite", "Replace everything at once", "Use strangler-style increments with rollback."),
                    ("Permanent compatibility", "Old path never removed", "Set retirement criteria and track usage."),
                    ("Unprotected invariant", "Migration breaks core guarantee", "Add fitness checks before moving code."),
                    ("Parallel-path confusion", "Two sources of truth", "Declare ownership and reconciliation rules."),
                ],
                example=(
                    "A single-process Git adapter needs to support background indexing. The team "
                    "introduces a narrow repository service interface, keeps the existing adapter "
                    "as the default, and moves one operation at a time behind the seam. A fitness "
                    "check asserts the renderer still has no direct Git process access, and the "
                    "old synchronous path is removed after telemetry shows no callers."
                ),
                talos=(
                    "Talos favors seams around privileged capabilities: file system, Git, LSP, and "
                    "terminal sessions already live behind Rust commands. That lets the product "
                    "evolve from one local implementation to another without teaching the webview "
                    "new powers or forcing a rewrite of the editor shell."
                ),
                questions=[
                    "Which change is likely enough to deserve a seam now?",
                    "What invariant must not break during the migration?",
                    "When will the legacy path be deleted?",
                ],
            ),
        ],
    },
    {
        "id": "reliability",
        "title": "Reliability and Performance",
        "deck": (
            "Speed and uptime are designed, not hoped for. These practices make failure "
            "explicit, set interaction budgets, profile before optimizing, and cache only "
            "what can be invalidated."
        ),
        "practices": [
            practice(
                id="rel-failure",
                title="Failure Design and Error Handling",
                deck="Decide how each dependency fails before it fails in production.",
                purpose=(
                    "Contain failure, preserve the most important user work, and give operators "
                    "enough information to act without guessing."
                ),
                use=[
                    "The system calls a network, disk, process, or shared service.",
                    "A partial failure could corrupt data or strand the user.",
                    "Retries, timeouts, or queues are involved.",
                ],
                avoid=[
                    "A pure function with no external dependency and no persisted state.",
                    "A prototype where failure is acceptable and clearly labeled.",
                ],
                inputs=[
                    "Dependency map and failure history",
                    "User-critical paths",
                    "Timeouts and retry budgets",
                    "Error taxonomy and support process",
                ],
                outputs=[
                    "Failure modes and user-visible behavior",
                    "Timeout, retry, and circuit policies",
                    "Error taxonomy and messages",
                    "Degraded modes",
                    "Recovery and cleanup plan",
                ],
                steps=[
                    (
                        "Map dependencies",
                        "List every network, file, process, clock, and shared resource. Mark which are required for startup, editing, saving, and recovery.",
                    ),
                    (
                        "Name the failure modes",
                        "For each dependency: unavailable, slow, returns bad data, partially succeeds, and fails repeatedly. Include the failure of the failure handler.",
                    ),
                    (
                        "Choose containment",
                        "Use timeouts, bounded retries with jitter, circuit breakers, bulkheads, and queues with dead-letter paths. Never retry an unsafe write blindly.",
                    ),
                    (
                        "Define degradation",
                        "State what remains usable. An editor should still edit and save locally when Git or a language server is down.",
                    ),
                    (
                        "Design error messages",
                        "Say what happened, what was preserved, what the user can do, and where the detail is. Do not expose a stack trace as the only message.",
                    ),
                    (
                        "Guarantee cleanup",
                        "Close processes, remove temporary files, release locks, and cancel timers on every path, including cancellation and crash.",
                    ),
                    (
                        "Exercise failure",
                        "Inject latency, kill dependencies, fill disks, and interrupt writes in tests. A failure path that is never run is a hypothesis.",
                    ),
                ],
                checklist=[
                    "Every dependency has a timeout.",
                    "Retries are bounded, jittered, and safe.",
                    "Unsafe writes are never blindly retried.",
                    "A circuit or bulkhead protects shared capacity.",
                    "User-critical work survives dependency failure.",
                    "Error messages state impact and next action.",
                    "Cleanup runs on success, failure, and cancellation.",
                    "Partial success is represented explicitly.",
                    "Failure injection is part of testing.",
                    "Operators can distinguish user error from system failure.",
                ],
                metrics=[
                    ("Error budget burn", "Within policy", "Whether reliability is being spent deliberately."),
                    ("Retry amplification", "< 2x", "Whether retries are making outages worse."),
                    ("Recovery success", "100% of drills", "Whether failure handling works."),
                    ("Orphaned processes/files", "Zero after exit", "Whether cleanup is complete."),
                    ("Time to diagnose", "Decreasing", "Whether error context is sufficient."),
                ],
                failures=[
                    ("Retry storm", "All clients retry immediately", "Add exponential backoff and jitter."),
                    ("Timeoutless call", "A hung dependency blocks forever", "Set deadlines at every boundary."),
                    ("Silent partial failure", "Half the write succeeded", "Model partial success and reconcile."),
                    ("Leaky cleanup", "Temp files and processes remain", "Centralize lifecycle and test cancellation."),
                    ("Stack trace as UX", "Raw exception shown to user", "Map to actionable messages with detail on demand."),
                ],
                example=(
                    "When a language server dies, the editor keeps syntax highlighting, local "
                    "diagnostics, and saving. The status line names the server and the reason. "
                    "The session is cleaned up, pending requests are rejected, and restarting the "
                    "file starts a fresh server without restarting the editor."
                ),
                talos=(
                    "Talos treats Git, language servers, terminals, and runs as optional "
                    "dependencies. Each has an explicit failure path, and the editor remains "
                    "usable. This is why a missing rust-analyzer produces honest status text "
                    "rather than a broken completion popup."
                ),
                questions=[
                    "What still works when this dependency is completely down?",
                    "Is this operation safe to retry automatically?",
                    "What will the user see, and what will the operator see?",
                ],
            ),
            practice(
                id="rel-resilience",
                title="Resilience Patterns and Recovery",
                deck="Contain dependency failure with bounded recovery patterns and state that can restart safely.",
                purpose=(
                    "Keep the system usable under partial failure by combining timeouts, bounded "
                    "retries, isolation, and degraded modes with restart-safe state and cleanup."
                ),
                use=[
                    "A workflow depends on processes, files, or services that can hang or fail.",
                    "A transient fault should recover automatically without duplicating work.",
                    "One failing component must not exhaust shared capacity.",
                    "Users need a safe degraded path when a dependency is unavailable.",
                ],
                avoid=[
                    "A pure local computation with no external dependency or persisted side effect.",
                    "A failure that requires human judgment before any automatic retry.",
                    "Masking a persistent defect with endless retries instead of surfacing it.",
                ],
                inputs=[
                    "Dependency failure modes and SLAs",
                    "Critical user journeys and fallback behavior",
                    "State ownership and idempotency rules",
                    "Timeout, retry, and capacity limits",
                    "Recovery and restart procedures",
                ],
                outputs=[
                    "Resilience policy per dependency",
                    "Timeout, backoff, and circuit settings",
                    "Degraded-mode behavior and user messaging",
                    "Restart and cleanup guarantees",
                    "Failure-injection test cases",
                ],
                steps=[
                    (
                        "Classify dependencies by criticality",
                        "Mark each dependency as required, degradable, or optional for each user journey. The classification decides whether to block, fall back, or hide the feature.",
                    ),
                    (
                        "Set deadlines and budgets",
                        "Apply timeouts at every call boundary and cap total retry time. A retry budget prevents a slow dependency from consuming the whole interaction.",
                    ),
                    (
                        "Choose safe recovery actions",
                        "Use retries with exponential backoff and jitter only for idempotent or deduplicated operations. Pair retries with circuit breakers so repeated failure stops traffic.",
                    ),
                    (
                        "Isolate capacity",
                        "Use bulkheads, worker pools, or queues so one dependency cannot starve others. Limit concurrency and queue depth to bound resource use.",
                    ),
                    (
                        "Design degraded behavior",
                        "Define the reduced capability, the user-visible status, and the recovery trigger. Degradation must preserve data and make the missing capability explicit.",
                    ),
                    (
                        "Make state restart-safe",
                        "Persist checkpoints, use idempotency keys, and record partial completion. On restart, reconcile or discard incomplete work deterministically.",
                    ),
                    (
                        "Verify with failure injection",
                        "Test hangs, crashes, duplicate delivery, and restart during recovery. Measure recovery time and confirm no orphaned work remains.",
                    ),
                ],
                checklist=[
                    "Every external call has an explicit timeout.",
                    "Retries are bounded and use backoff with jitter.",
                    "Non-idempotent writes have deduplication or idempotency keys.",
                    "Circuit breakers or equivalent guards protect repeated failures.",
                    "Bulkheads prevent one dependency from exhausting capacity.",
                    "Degraded modes preserve user-critical local work.",
                    "Restart resumes or safely discards partial state.",
                    "Cleanup runs on cancel, timeout, crash, and success.",
                    "Failure-injection tests cover hang, crash, and duplicate events.",
                    "Alerts distinguish transient recovery from persistent failure.",
                ],
                metrics=[
                    ("Recovery time objective", "Within journey target", "Whether users regain capability quickly enough."),
                    ("Successful automatic recovery rate", "> 95% of transient faults", "Whether resilience patterns absorb expected failures."),
                    ("Retry amplification factor", "< 2x baseline load", "Whether recovery is creating extra pressure."),
                    ("Orphaned work items", "Zero after restart", "Whether state and cleanup are safe."),
                    ("Degraded-mode correctness", "100% of critical scenarios", "Whether fallback preserves essential behavior."),
                ],
                failures=[
                    ("Unbounded retry", "Retries without deadline or jitter", "Cap attempts, add backoff with jitter, and circuit-break."),
                    ("Retrying unsafe writes", "Duplicate side effects on timeout", "Use idempotency keys and explicit conflict handling."),
                    ("Shared pool exhaustion", "One slow dependency blocks all work", "Isolate with bulkheads and per-dependency limits."),
                    ("Silent degradation", "Feature missing with no status", "Show explicit degraded state and recovery action."),
                    ("Unsafe restart", "Partial state replayed or lost", "Persist checkpoints and reconcile on startup."),
                ],
                example=(
                    "A language-server request times out after 2 seconds. The editor cancels the "
                    "request, shows 'completion unavailable', and keeps local syntax and save "
                    "working. A restart policy retries server startup with backoff; after three "
                    "failures the circuit opens and the UI offers a manual restart. Pending "
                    "requests are dropped with a clear status, so no orphaned response updates a "
                    "closed buffer."
                ),
                talos=(
                    "Talos applies resilience per dependency: Git, LSP, terminal, and run sessions "
                    "have independent lifecycles and cleanup. A hung language server must not block "
                    "typing or saving, and restart must leave no orphaned process or stale status "
                    "claim in the renderer."
                ),
                questions=[
                    "Which dependency can fail without blocking local editing or saving?",
                    "What proves a retried operation is safe after a timeout?",
                    "What state remains after a crash mid-recovery, and how is it reconciled?",
                ],
            ),
            practice(
                id="rel-budget",
                title="Performance Budgets",
                deck="Set interaction-level targets and treat regressions as defects.",
                purpose=(
                    "Keep the product responsive as features accumulate by allocating latency "
                    "and resource budgets to the interactions users actually perform."
                ),
                use=[
                    "Users interact with a UI, API, or data pipeline.",
                    "Response time affects adoption, cost, or safety.",
                    "Performance has regressed release over release.",
                ],
                avoid=[
                    "A batch job with no interactive deadline; use a throughput target instead.",
                    "A prototype explicitly exempt from production budgets.",
                ],
                inputs=[
                    "Critical user journeys",
                    "Current latency and resource measurements",
                    "Device and network profile",
                    "Business cost of delay",
                ],
                outputs=[
                    "Budget per interaction and percentile",
                    "Allocation to components",
                    "Measurement plan",
                    "Regression gates",
                    "Exception process",
                ],
                steps=[
                    (
                        "Choose the journeys",
                        "List the interactions where delay changes behavior: open, type, search, save, run, switch tab, resize.",
                    ),
                    (
                        "Measure the baseline",
                        "Collect p50, p95, and p99 on representative hardware and data sizes. Include cold and warm states.",
                    ),
                    (
                        "Set a user-centric budget",
                        "Derive the threshold from what feels instant or acceptable, then allocate portions to network, parsing, rendering, and storage.",
                    ),
                    (
                        "Instrument continuously",
                        "Add timing at boundaries and in synthetic checks. A budget measured only on a developer laptop is fiction.",
                    ),
                    (
                        "Gate regressions",
                        "Fail or flag CI when a budget is exceeded beyond noise. Include bundle size, startup, and memory where relevant.",
                    ),
                    (
                        "Diagnose before optimizing",
                        "Use profiles to find the dominant cost. Optimizing a 2% component while the 60% component grows is wasted effort.",
                    ),
                    (
                        "Review with product",
                        "When a budget cannot be met, present the trade-off explicitly: scope, hardware, or accepted delay.",
                    ),
                ],
                checklist=[
                    "Budgets are tied to named user journeys.",
                    "Percentiles include p95 and p99, not only averages.",
                    "Cold and warm paths are measured separately.",
                    "Representative hardware and data sizes are defined.",
                    "Component allocations exist.",
                    "CI or production monitoring enforces the budget.",
                    "Bundle and memory budgets exist where relevant.",
                    "Noise thresholds prevent flaky gates.",
                    "Exceptions are recorded with an owner and expiry.",
                    "Budgets are revisited after major architecture changes.",
                ],
                metrics=[
                    ("p95 interaction latency", "Within journey budget", "Whether typical users wait too long."),
                    ("p99 latency", "Within tail budget", "Whether outliers are contained."),
                    ("Startup time", "Within cold-start budget", "Whether first impression is acceptable."),
                    ("Bundle or binary size", "Within growth budget", "Whether delivery cost is controlled."),
                    ("Regression gate pass rate", "> 95%", "Whether the gate is trusted or ignored."),
                ],
                failures=[
                    ("Average-only measurement", "Means hide the slow tail", "Track percentiles and worst cases."),
                    ("Unrepresentative hardware", "Fast laptop, small data", "Test low-end devices and production-sized data."),
                    ("No ownership", "Budget exceeded with no action", "Assign an owner and a release consequence."),
                    ("Micro-optimization", "Polishing a minor path", "Profile end to end before changing code."),
                    ("Flaky gate", "Noise causes reruns", "Use statistical thresholds and stable fixtures."),
                ],
                example=(
                    "An editor sets 50 ms p95 from keystroke to paint for a 10,000-line file, "
                    "250 ms for tab switch, and 2.5 s cold start. Profiling shows syntax-tree "
                    "recomputation during typing dominates, so the team debounces it instead of "
                    "rewriting the renderer."
                ),
                talos=(
                    "Talos budgets typing separately from startup and from panel operations. UI "
                    "scale and editor font size are independent settings, so changing shell scale "
                    "does not silently alter the line height that the typing budget assumes."
                ),
                questions=[
                    "Which interaction would users abandon first if it slowed down?",
                    "Where is the p99 cost coming from?",
                    "What will block a regression from shipping?",
                ],
            ),
            practice(
                id="rel-load",
                title="Load and Capacity Testing",
                deck="Model realistic demand, find saturation points, and verify the system recovers after stress.",
                purpose=(
                    "Prove that performance and reliability targets hold under expected and peak "
                    "load, and that overload degrades predictably instead of corrupting state or "
                    "collapsing recovery."
                ),
                use=[
                    "A release changes throughput, concurrency, startup, or resource usage.",
                    "Capacity limits or scaling triggers are unknown or untested.",
                    "The system has failed under peak traffic, large workspaces, or batch spikes.",
                    "A performance budget exists but has only been measured on happy-path data.",
                ],
                avoid=[
                    "A tiny local change with no concurrency or performance impact; a focused benchmark is enough.",
                    "Production load testing without safeguards, rollback, or stakeholder approval.",
                    "Using synthetic numbers that do not resemble real usage patterns.",
                ],
                inputs=[
                    "Representative workloads and data sizes",
                    "Performance budgets and SLOs",
                    "Environment and hardware profile",
                    "Production traffic or usage traces",
                    "Failure and recovery criteria",
                ],
                outputs=[
                    "Load model and test scenarios",
                    "Capacity limits and saturation signals",
                    "Pass/fail report against budgets",
                    "Bottleneck list with evidence",
                    "Recovery and rollback observations",
                ],
                steps=[
                    (
                        "Model the workload",
                        "Define arrival rates, concurrency, data sizes, and hot paths from real usage. Include peaks, bursts, and background jobs, not only average steady state.",
                    ),
                    (
                        "Set acceptance targets",
                        "Tie scenarios to latency, throughput, error-rate, and resource budgets. Include a stop condition for unsafe saturation so the test does not damage the environment.",
                    ),
                    (
                        "Prepare a representative environment",
                        "Use hardware, data volume, and configuration close to the target environment. Record differences so results are not over-trusted.",
                    ),
                    (
                        "Execute ramp and soak scenarios",
                        "Run baseline, ramp, peak, and soak tests. Watch latency percentiles, queue depth, CPU, memory, file handles, and error classes as load increases.",
                    ),
                    (
                        "Find the limit",
                        "Increase load until a budget fails or saturation appears. Identify the first constrained resource and the user-visible symptom it causes.",
                    ),
                    (
                        "Test overload and recovery",
                        "Push past safe capacity, then reduce load. Verify shedding, backpressure, and recovery behavior, including cleanup of queued or partial work.",
                    ),
                    (
                        "Record limits and actions",
                        "Publish the safe operating range, bottlenecks, and follow-up fixes. Re-run after significant changes to confirm the limit moved in the right direction.",
                    ),
                ],
                checklist=[
                    "Workload model reflects real user behavior and data sizes.",
                    "Scenarios include baseline, peak, soak, and overload recovery.",
                    "Latency, errors, and resource metrics are captured together.",
                    "Stop conditions protect shared or production environments.",
                    "Representative environment differences are documented.",
                    "Saturation point and limiting resource are identified.",
                    "Recovery after overload is observed, not assumed.",
                    "Results are tied to explicit budgets or SLOs.",
                    "Bottlenecks have owners and follow-up actions.",
                    "The test is repeatable for regression comparison.",
                ],
                metrics=[
                    ("Throughput at budget", "Meets target workload", "How much useful work fits within latency and error limits."),
                    ("p95 latency under peak", "Within journey budget", "Whether users feel slowdown at expected peak."),
                    ("Error rate under load", "< defined threshold", "Whether overload causes controlled failure or collapse."),
                    ("Resource saturation point", "Known and documented", "Which limit will fail first."),
                    ("Recovery time after overload", "Within recovery target", "Whether the system returns to normal safely."),
                ],
                failures=[
                    ("Unrealistic workload", "Synthetic requests miss real hotspots", "Build scenarios from traces and representative data."),
                    ("Happy-path only", "No spike, soak, or recovery test", "Include ramp, peak, soak, and overload scenarios."),
                    ("Metric tunnel vision", "Throughput looks good while p99 collapses", "Evaluate latency, errors, and resources together."),
                    ("Unsafe test", "Load damages shared systems", "Use isolation, stop conditions, and approval."),
                    ("No follow-through", "Report filed, limit unknown in practice", "Track bottleneck fixes and rerun the scenario."),
                ],
                example=(
                    "Before a release, the team opens 200 medium repositories, switches tabs, runs "
                    "search, and triggers Git status refresh under a scripted workload. The p95 tab "
                    "switch stays under budget until 120 concurrent refreshes, where file-handle "
                    "saturation delays status updates. They cap refresh concurrency, retest, and "
                    "confirm the editor remains responsive and recovers after the burst."
                ),
                talos=(
                    "Talos load tests should use large local workspaces, rapid tab switching, "
                    "file-watch bursts, and parallel Git or LSP activity on representative laptops. "
                    "The pass condition is not just throughput; the editor must keep typing, save "
                    "safely, and recover after background work spikes without leaking processes."
                ),
                questions=[
                    "Which workload shape is most likely to break this release in real use?",
                    "What resource saturates first, and what does the user experience?",
                    "After overload stops, does the system recover without manual cleanup?",
                ],
            ),
            practice(
                id="rel-profile",
                title="Profiling and Optimization",
                deck="Measure the real path, find the dominant cost, change one thing, and prove the result.",
                purpose=(
                    "Improve performance with evidence, avoiding speculative rewrites that add "
                    "complexity without moving the user-visible metric."
                ),
                use=[
                    "A budget is missed or a user reports slowness.",
                    "A change introduces a suspected regression.",
                    "Capacity or cost must be reduced.",
                ],
                avoid=[
                    "The problem is already understood and the fix is trivial and verified.",
                    "The system is too unstable to measure; stabilize first.",
                ],
                inputs=[
                    "Reproducible scenario and data",
                    "Profiles, traces, and timing",
                    "Baseline metrics",
                    "Known constraints",
                ],
                outputs=[
                    "Dominant cost and evidence",
                    "Hypothesis and experiment",
                    "Before/after measurements",
                    "Regression protection",
                    "Decision record if architecture changes",
                ],
                steps=[
                    (
                        "Reproduce precisely",
                        "Record the exact scenario, data size, device, build, and state. A profile of a different path is a different problem.",
                    ),
                    (
                        "Measure end to end",
                        "Capture the user-visible metric and a trace across components. Local microbenchmarks can hide the real bottleneck.",
                    ),
                    (
                        "Find the dominant cost",
                        "Use sampling or instrumentation to rank time, allocations, I/O, and blocking. Prefer evidence over intuition.",
                    ),
                    (
                        "Form one hypothesis",
                        "State the expected improvement and the mechanism. If the hypothesis cannot be falsified, it is a guess.",
                    ),
                    (
                        "Change one variable",
                        "Apply the smallest change that tests the hypothesis. Avoid bundling unrelated optimizations.",
                    ),
                    (
                        "Verify and guard",
                        "Re-measure on the same scenario. Add a test, benchmark, or monitor that detects regression.",
                    ),
                    (
                        "Record the trade-off",
                        "Note complexity, memory, maintainability, and any new failure mode introduced by the optimization.",
                    ),
                ],
                checklist=[
                    "The scenario is reproducible and documented.",
                    "The baseline is measured on representative hardware.",
                    "A trace or profile covers the whole path.",
                    "The dominant cost is identified with evidence.",
                    "The hypothesis predicts a measurable change.",
                    "Only one variable changes at a time.",
                    "The improvement is verified on the original scenario.",
                    "A regression guard is added.",
                    "Complexity and trade-offs are recorded.",
                    "The change is reverted if it does not help.",
                ],
                metrics=[
                    ("Target metric improvement", "As hypothesized", "Whether the change addressed the real cost."),
                    ("Allocation or memory change", "Within budget", "Whether speed was bought with memory."),
                    ("Benchmark noise", "< 5%", "Whether results are trustworthy."),
                    ("Regression guard coverage", "100% of optimized paths", "Whether gains persist."),
                    ("Reverted experiments", "Tracked", "Whether the team is honest about failed ideas."),
                ],
                failures=[
                    ("Profile of the wrong path", "Cached or warm state", "Reproduce the user scenario exactly."),
                    ("Microbenchmark worship", "Synthetic loop, not real work", "Measure end to end and validate with the product."),
                    ("Bundled changes", "Several optimizations at once", "Isolate variables."),
                    ("No regression guard", "Gains erode next quarter", "Add automated measurement."),
                    ("Complexity without benefit", "Rewrite for a 2% gain", "Require a meaningful user-visible improvement."),
                ],
                example=(
                    "A workspace tree feels slow on large repositories. A trace shows most time "
                    "in repeated DOM measurement during refresh, not in filesystem scanning. "
                    "Coalescing refresh into one frame and virtualizing rows fixes the p95 without "
                    "touching the scanner."
                ),
                talos=(
                    "Talos avoids measuring CodeMirror during keystrokes. Layout measurement is "
                    "coalesced around panel, font, and resize changes. Profiling confirmed that "
                    "measurement, not parsing, dominated a class of typing jank."
                ),
                questions=[
                    "What is the single largest cost on the real path?",
                    "What result would falsify the optimization hypothesis?",
                    "How will this gain be protected next quarter?",
                ],
            ),
            practice(
                id="rel-cache",
                title="Caching Strategy",
                deck="Cache only what has an owner, a key, and a trustworthy invalidation rule.",
                purpose=(
                    "Reduce repeated work and latency without creating stale data, unbounded "
                    "memory, or correctness bugs that appear only under load."
                ),
                use=[
                    "The same expensive result is requested repeatedly.",
                    "The data tolerates bounded staleness.",
                    "A remote or disk dependency is slow or rate-limited.",
                ],
                avoid=[
                    "The data must always be exact and the cost of a miss is low.",
                    "No reliable invalidation signal exists and staleness is unacceptable.",
                ],
                inputs=[
                    "Read/write patterns and staleness tolerance",
                    "Cache key dimensions",
                    "Memory and storage limits",
                    "Invalidation events",
                ],
                outputs=[
                    "Cache layers and ownership",
                    "Key design and TTL policy",
                    "Invalidation and eviction rules",
                    "Stampede protection",
                    "Hit/miss and correctness metrics",
                ],
                steps=[
                    (
                        "Justify the cache",
                        "Name the repeated cost and the acceptable staleness. If either is unclear, do not cache yet.",
                    ),
                    (
                        "Design the key",
                        "Include every input that changes the result: user, workspace, version, locale, and relevant flags. A key that omits a dimension leaks data.",
                    ),
                    (
                        "Choose the layer",
                        "Use memory for tiny, hot, rebuildable data; disk for larger derived artifacts; HTTP or CDN caches only with explicit headers.",
                    ),
                    (
                        "Define invalidation",
                        "Prefer event-driven invalidation or versioned keys over blind TTLs. State what happens when the event is lost.",
                    ),
                    (
                        "Bound the cache",
                        "Set entry, byte, and age limits with eviction. An unbounded cache is a memory leak with good intentions.",
                    ),
                    (
                        "Protect the origin",
                        "Use request coalescing, stale-while-revalidate, or a short lock to prevent a stampede on expiry.",
                    ),
                    (
                        "Observe correctness",
                        "Track hit rate, latency, evictions, and stale reads. A high hit rate with wrong data is worse than a miss.",
                    ),
                ],
                checklist=[
                    "The cached cost and staleness tolerance are documented.",
                    "The key includes every result-changing input.",
                    "Sensitive data is not shared across users.",
                    "Invalidation is event-driven or versioned where possible.",
                    "TTL is a fallback, not the only strategy.",
                    "Entry and byte limits exist.",
                    "Eviction policy is defined.",
                    "Stampede protection exists.",
                    "Hit rate and stale-read incidents are monitored.",
                    "Disabling the cache leaves the system correct.",
                ],
                metrics=[
                    ("Hit rate", "As designed per layer", "Whether the cache earns its complexity."),
                    ("Origin load reduction", "Measured", "Whether capacity improves."),
                    ("Stale-read incidents", "Zero", "Whether invalidation is correct."),
                    ("Eviction rate", "Stable", "Whether sizing matches working set."),
                    ("Cache memory", "Within limit", "Whether growth is bounded."),
                ],
                failures=[
                    ("Key collision", "Missing tenant or version dimension", "Include all dimensions; test isolation."),
                    ("TTL-only invalidation", "Stale data after writes", "Publish invalidation events or version keys."),
                    ("Unbounded growth", "No eviction or size cap", "Set limits and monitor working set."),
                    ("Stampede", "Many misses at once", "Coalesce requests and add jitter."),
                    ("Caching errors", "Failures cached as success", "Cache negative results explicitly with short TTLs."),
                ],
                example=(
                    "A workspace index caches parsed file symbols keyed by path, content hash, "
                    "and parser version. A file save invalidates that path; a parser upgrade changes "
                    "the version key. Memory is capped, and a miss recomputes locally without a "
                    "network call."
                ),
                talos=(
                    "Talos caches language-server availability per path and clears it when the "
                    "configuration changes. The cache is small and rebuildable, so a wrong entry "
                    "causes a retry, not a persistent false claim."
                ),
                questions=[
                    "What exactly becomes stale if this cache is wrong?",
                    "Which input is missing from the key?",
                    "What bounds this cache when the workspace is huge?",
                ],
            ),
        ],
    },
]
