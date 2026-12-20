---
description: Run a read-only spec and plan compliance review of current changes
agent: spec-reviewer
subagent: true
---

Review the current working tree changes (or the paths/scope in `$ARGUMENTS`) for compliance with `spec/meeting-summary.spec.md`, `docs/implementation-plan.md`, and `AGENTS.md`. Report must-fix findings first with file and line references, then suggestions. Do not edit files.
