---
description: Verify the current changes or specified slice against the spec, plan, and tests
---

Load the `verify-meeting-summary` skill and verify the current changes (or the slice/tasks named in `$ARGUMENTS`) against `spec/meeting-summary.spec.md` and `docs/implementation-plan.md`.

Run the checks that apply to the changed scope, inspect the diff for the hard rules in the skill and `AGENTS.md`, update plan checkboxes only with real evidence, and return a concise report covering: scope, commands run with results, acceptance evidence, issues found/fixed, and anything left unverified or blocked. Do not commit or push.
