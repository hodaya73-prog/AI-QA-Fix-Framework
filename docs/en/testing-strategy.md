[English](testing-strategy.md) · [עברית](../../README.he.md)

# Testing strategy

```powershell
node --test "tests/*.test.mjs"
```

## Three kinds of evidence, never mixed

| Kind | What it shows | Status |
|---|---|---|
| **Automated tests** with stand-ins for the model and GitHub | the gates around the agents behave as designed | pass |
| **Live checks** with a real Claude Code | the guard really blocks in that version | not run for this release |
| **Full cycle** with real models and real GitHub | the framework does useful work | not run |

A passing automated suite says nothing about how well an agent finds or fixes defects.

## What the suite covers

| File (`tests/*.test.mjs`) | Area |
|---|---|
| `pipeline` | the whole loop: ticket, approval, fix, verification, re-check |
| `trust`, `limits` | a hostile agent account; size, time and object limits |
| `guard`, `sandbox`, `launcher` | what a run may touch |
| `test-integrity` | an agent cannot weaken tests |
| `live-checks`, `preflight` | conditions before a run |
| `gates`, `review`, `tools`, `onboarding` | repository checks, review findings, utilities, connecting a project |

## History

![Automated tests per milestone](../../assets/test-history.svg)

Some earlier milestones ran a group of tests more than once, because test files imported another test file. The chart shows both numbers; for earlier milestones the unique count is derived from the recorded run count minus the known repeats. In this release every test runs once.

| Milestone | Executions | Unique tests |
|---|---|---|
| Agent core | 37 | 37 |
| Repository gates | 49 | 49 |
| Trust boundary | 68 | 62 |
| Review fixes | 74 | 68 |
| Test integrity | 82 | 75 |
| Live-check gate | 99 | 92 |
| Preflight | 109 | 102 |
| Import limits | 128 | 114 |
| Onboarding guide | 130 | 116 |
| This release | 116 | 116 |

## Contributing tests
Write the failing test first. A change to a protection needs a test that fails without it.
