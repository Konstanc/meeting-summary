---
description: Implement the next or specified Meeting Summary plan slice end-to-end
---

Read `AGENTS.md`, `spec/meeting-summary.spec.md`, and `docs/implementation-plan.md`. Implement the slice or task identified by `$ARGUMENTS` end-to-end.

If `$ARGUMENTS` is empty, choose the first incomplete slice in the plan whose dependencies are complete and state which one you selected. If the argument names a slice (for example `S2`) or task IDs, work only within that scope unless a dependency is missing.

Follow these rules:

1. Read the relevant spec sections, slice DoD, and linked decisions before editing. If the spec, plan, and request conflict, stop and report the conflict; do not silently guess.
2. Load the relevant skill before working: `summary-pipeline-guardrails` for summary/provider/cache/quota/prompt/parser work, `add-ai-provider` for provider integration work, and `verify-meeting-summary` before finishing.
3. Implement all tasks in the requested slice, including backend/frontend code, both `en` and `ru` strings, migrations, tests, and documentation updates required by the plan. Do not implement non-goals.
4. Use mock/stub AI in tests; never call real providers, add real keys, or require network access in tests.
5. Run the relevant typecheck, tests, and build commands. Fix failures before calling the slice complete.
6. Tick plan checkboxes only for fully completed and verified tasks, adding short evidence notes where useful. Report commands/results, files changed, acceptance evidence, and any remaining gaps or blockers. Do not commit or push unless the user asks.
