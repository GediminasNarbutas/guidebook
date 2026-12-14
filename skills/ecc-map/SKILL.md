---
name: ecc-map
description: Load when an action may have an ECC skill or specialist agent, such as plan review in the browser, architecture, language review, security review, browser checks, verification, session save, or build-error fixing. One table from action to ECC name.
---

# ECC map

Find the action, use the named ECC part. Skills load with the Skill tool. Agents are spawned by the main session, with the model overridden to opus for any review (`guidebook:model-routing`).

Guidebook's own agents plan, code, run chores, review gates and analyse bugs. This table lists only what they do not cover.

| Action | Use | Kind |
|---|---|---|
| Architecture options and trade-offs | `ecc:architect` | agent |
| Architecture for one feature against existing code | `ecc:code-architect` | agent |
| Record an architecture decision | `ecc:architecture-decision-records` | skill |
| TDD guidance | `ecc:tdd-workflow` | skill |
| Test coverage by an extra pair of eyes | `ecc:tdd-guide` | agent |
| Review TypeScript or JavaScript | `ecc:typescript-reviewer` | agent |
| Review Python | `ecc:python-reviewer` | agent |
| Review Go | `ecc:go-reviewer` | agent |
| Review Rust | `ecc:rust-reviewer` | agent |
| Review Java or Kotlin | `ecc:java-reviewer`, `ecc:kotlin-reviewer` | agent |
| Review C++ or C# | `ecc:cpp-reviewer`, `ecc:csharp-reviewer` | agent |
| Review PHP, Ruby or Swift | `ecc:php-reviewer`, `ecc:ruby-reviewer`, `ecc:swift-reviewer` | agent |
| Review a UI framework | `ecc:react-reviewer`, `ecc:vue-reviewer`, `ecc:flutter-reviewer` | agent |
| Review a Python web framework | `ecc:django-reviewer`, `ecc:fastapi-reviewer` | agent |
| Review SQL, schema or migrations | `ecc:database-reviewer` | agent |
| Senior review of a whole pull request | `ecc:code-review` | command |
| Security review of a diff, at every gate | `ecc:security-reviewer` | agent |
| Security checklist while writing code | `ecc:security-review` | skill |
| End-to-end tests and browser journeys | `ecc:e2e-runner` | agent |
| Drive the running app and check the UI | `ecc:browser-qa` | skill |
| End-to-end test patterns | `ecc:e2e-testing` | skill |
| Verification loop before a gate | `ecc:verification-loop` | skill |
| Repository harness audit | `ecc:harness-audit` | command |
| Strategic compact at a phase boundary | `ecc:strategic-compact` | skill |
| Checkpoint after green checks | `ecc:checkpoint` | command |
| Save session state | `ecc:save-session` | command |
| Resume from a saved session | `ecc:resume-session` | command |
| Fix build or type errors, any stack | `ecc:build-fix` | command |
| Keep a reusable technique that is not a rule | `ecc:learn-eval` | command |
| Fix build errors in a known stack | `ecc:build-error-resolver`, `ecc:go-build-resolver`, `ecc:rust-build-resolver` | agent |

## Use
- `ecc:architect` is a second opinion the main session may request on a plan written by `guidebook:planner` before the owner approves it. It never replaces the planner.
- The `*-build-resolver` agents are used only when the build is broken and `guidebook:implementer` has failed on it twice. Then `guidebook:gate-reviewer` reviews the result as usual.
- Pick one reviewer per language touched, once per milestone, on the milestone diff.
- Any reviewer's HIGH or CRITICAL finding blocks. The main session merges the findings of all reviewers.
- `ecc:security-reviewer` runs at every gate beside `guidebook:gate-reviewer`, not only for security-relevant changes (`guidebook:model-routing`, Reviews).
- `ecc:code-review` is a technique the Fable senior reviewer loads inside `guidebook:gate-reviewer` on the open pull request (`guidebook:model-routing`, Reviews). It never stands in for the gate.
- No ECC planner and no generic code reviewer stands in for `guidebook:planner` or `guidebook:gate-reviewer`.
