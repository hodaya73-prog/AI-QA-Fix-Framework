[English](architecture.md) · [עברית](../../README.he.md)

# Architecture

## The idea in one paragraph
Two AI agents do the work, and neither of them can publish it. The **QA Agent** tests a product against written rules and drafts tickets. The **Fix Agent** changes code for one ticket that a person has approved. Everything an agent produces is treated as untrusted input, and only a person turns it into a GitHub issue, a pull request or a merge.

## Two accounts

| Account | Holds | Runs |
|---|---|---|
| **Owner** (a person) | GitHub credentials, repository allowlist, order records, attempt counters | `order.mjs`, `publish.mjs`, `metrics.mjs`, `live-checks.mjs record` |
| **Agent** (a separate Windows user) | No GitHub credentials: only the order it was given | `preflight.mjs`, `run-agent.mjs`, `live-checks.mjs run` |

The agent-side code does not import the GitHub, publishing, ordering or untrusted-input modules. A test walks the import graph to keep it that way.

## The life of one run

```mermaid
sequenceDiagram
    autonumber
    actor P as Person (owner)
    participant O as order.mjs
    participant R as run-agent.mjs (agent account)
    participant A as Agent
    participant U as publish.mjs
    participant G as GitHub
    P->>O: order qa / fix / verify
    O-->>R: snapshot without history (git bundle) and order file
    R->>R: preflight: isolation, versions, pinned commit, live checks
    R->>A: start with restricted tools and a guard hook
    A-->>R: outbox files, one local commit, evidence
    P->>U: preview with --dry-run, read, confirm
    U->>U: treat everything as untrusted, rebuild the commit
    U->>G: issue, pull request or comment
```

## Components

| Path | Responsibility |
|---|---|
| `.claude/agents/` | The two agent definitions |
| `hooks/guard.mjs` | Allows or denies every tool call; default deny |
| `scripts/agent-tool.mjs` | The only command an agent can run: `run`, `probe`, `diff`, `commit` |
| `scripts/lib/launcher.mjs` | Builds a throw-away run folder and starts the agent |
| `scripts/lib/preflight.mjs` | Conditions checked before every run |
| `scripts/lib/publish-core.mjs` | Every check between agent output and GitHub |
| `scripts/lib/sandbox.mjs` | Runs project code under the Node Permission Model |
| `schemas/` | Shapes of configuration, ticket, evidence, verdict and reports |
| `templates/` | Files copied into a new project, and the texts the publisher fills in |

## Main design decisions

| Decision | Why |
|---|---|
| Agents hold no GitHub token | What an agent cannot reach, it cannot misuse |
| The publisher builds a **new** commit from the agent's files | No author, message, parent or reference chosen by an agent reaches GitHub |
| The agent gets a snapshot without history | Old commits may contain secrets |
| Project code runs sandboxed, and anything that cannot be sandboxed needs measured isolation | Fail closed |
| An agent can never change an existing test | A weakened test is a fake fix |
| The record of live checks has a fixed location | A run cannot be pointed at a friendlier record |
| No third-party npm packages | Less to trust; the tools needed are Node, Git, GitHub CLI and Claude Code |
