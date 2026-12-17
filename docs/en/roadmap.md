[English](roadmap.md) · [עברית](../../README.he.md)

# Roadmap

This is a direction, not a promise, and there are no dates.

## Next, in order
1. Decide how the agent account signs in to Claude.
2. Run and record the live checks.
3. Run one full cycle on a synthetic project and publish what happened, including failures.
4. Block the network for project code.

## Later
- npm, Playwright and browser tests under proven isolation.
- Read-only database checks, console and network capture.
- Automation with GitHub Actions and an isolated runner, only after the manual cycle is proven.
- Platforms other than Windows.

## Gates before a client project
Do not connect client code or data until all are closed. This is a procedure; the software does not enforce it.

| Gate | Requirement | Status |
|---|---|---|
| C-01 | network isolation for project code and probes | open |
| C-02 | separate identity and permissions, proven with a running agent | partly: built and tested without an agent |
| C-03 | an agent cannot weaken tests | partly: automated tests pass, not tried with a live agent |
| C-04 | live checks required before every run | mechanism built and tested; no record exists yet |
| C-05 | server-side protection of the main branch | open |
| C-06 | sensitive files in the repository | partly: by file name only |
| C-07 | only `github.com` as origin | closed |
| C-08 | an enforced token limit, or a decision that the other limits are enough | open |
| C-09 | a full cycle with real models and real GitHub | open |
