[English](README.md) · [עברית](README.he.md)

![AI QA & Fix Framework](assets/banner.svg)

![Status](assets/badge-status.svg) ![Automated tests](assets/badge-tests.svg) ![Node](assets/badge-node.svg) ![Platform](assets/badge-platform.svg) ![License](assets/badge-license.svg)

**Two AI agents test and fix software. A person decides what gets published.**
Reusable QA and bug-fixing agents built on Claude Code, with automated tests, security guardrails and human-in-the-loop approval.

> [!IMPORTANT]
> **Release Candidate, not production ready.** The automated tests pass with a stand-in for the model and for GitHub. **No agent has yet run with a live model**, and no full cycle has run against real GitHub. Do not use it on client code. See [what is proven and what is not](#what-is-proven-and-what-is-not).

<p align="center">
  <a href="https://github.com/hodaya73-prog/AI-QA-Fix-Framework/releases/tag/demo-video-v1">
    <img src="assets/demo-video-preview.png" alt="Demo video: AI QA & Fix Framework, Release Candidate" width="720">
  </a>
</p>

**Demo video (1:49, English, with music):** [watch on the release page](https://github.com/hodaya73-prog/AI-QA-Fix-Framework/releases/tag/demo-video-v1) · [download the MP4](https://github.com/hodaya73-prog/AI-QA-Fix-Framework/releases/download/demo-video-v1/AI-QA-Fix-Framework-demo.mp4) (11.9 MB). The worked example in the video is a synthetic illustration that uses a stand-in for the model. It is not a live run.

## Why it exists
AI can find and fix defects quickly. The risk is everything around that speed: a "fix" that weakens a test, a claim without proof, an instruction hidden in a ticket, a change published without anyone reading it.

This framework puts a process around the agents:

| Business need | How it is answered |
|---|---|
| Know that a reported defect is real | A verified defect needs a written rule and a check that failed twice; anything less is labelled a suspicion |
| Stay in control | Nothing reaches GitHub until a person previews it and types `yes` |
| Protect the test suite | An agent cannot change an existing test |
| Keep credentials away from AI | Agents run in a separate account that holds none |
| Keep a trail | Orders, evidence and results are recorded for every run |

## The two agents

| | QA Agent | Fix Agent |
|---|---|---|
| Job | find and prove defects; verify fixes | repair one approved ticket |
| Writes | tickets and a report | a failing test, the smallest fix, one local commit |
| Cannot | change product code | push, merge, close, or touch protected files |

![Who is responsible for what](assets/responsibility.svg)

## Architecture

```mermaid
flowchart LR
    subgraph owner["Owner account (a person)"]
        O[order.mjs]
        P[publish.mjs]
    end
    subgraph agent["Agent account (no GitHub credentials)"]
        R[run-agent.mjs] --> A{{QA or Fix Agent}}
        A --> G[[guard hook]]
        G --> T[agent-tool: run, probe, diff, commit]
        T --> S[(sandboxed project copy)]
    end
    O -- "snapshot without history" --> R
    A -- "untrusted output" --> P
    P -- "after a typed yes" --> GH[(GitHub)]
    classDef navy fill:#0B1F3A,stroke:#2DD4BF,color:#FFFFFF
    classDef teal fill:#2DD4BF,stroke:#0B1F3A,color:#0B1F3A
    class O,P,R,T,S,GH navy
    class A,G teal
```

Details: [architecture](docs/en/architecture.md).

## From defect to verified fix

```mermaid
flowchart TD
    Q[QA Agent tests against written rules] --> T[Ticket with evidence]
    T --> H1{Person approves?}
    H1 -- no --> X[Nothing happens]
    H1 -- "yes: label agent-ready" --> F[Fix Agent: reproduce, failing test, smallest fix]
    F --> PR[Person previews and opens a pull request]
    PR --> V[QA Agent verifies the exact commit]
    V -- fail --> F
    V -- pass --> H2{Person reviews and merges}
    H2 --> RC[QA Agent re-checks the merged commit]
    RC --> C[Person closes the ticket]
    classDef agent fill:#0B1F3A,stroke:#2DD4BF,color:#FFFFFF
    classDef human fill:#FFFFFF,stroke:#0F9488,color:#0B1F3A,stroke-width:3px
    class Q,T,F,V,RC agent
    class H1,H2,PR,C human
```

## Layers of protection

```mermaid
flowchart TB
    L1[Separate account without credentials] --> L2[Restricted Claude Code session]
    L2 --> L3[Guard hook: default deny on every tool call]
    L3 --> L4[Sandboxed project code]
    L4 --> L5[Publisher treats all output as untrusted]
    L5 --> L6{{A person previews, approves and merges}}
    classDef layer fill:#0B1F3A,stroke:#2DD4BF,color:#FFFFFF
    classDef human fill:#2DD4BF,stroke:#0B1F3A,color:#0B1F3A
    class L1,L2,L3,L4,L5 layer
    class L6 human
```

These layers narrow what an agent can do. They do not make it safe by guarantee: the network is still open and evidence from the agent account can be forged. See the [security model](docs/en/security-model.md).

## Capabilities
- Order, run and publish as three separate steps, with a preview of everything.
- Tickets, pull requests and verdicts that carry their evidence and say it was not independently verified.
- A test-first rule for fixes, and detection of skipped, weakened or deleted tests.
- Limits on attempts, time, tool calls, changed files and lines.
- Preflight checks and a time-limited record of live checks before any agent starts.
- Per-project configuration, business rules and UX checklist from templates.
- No third-party npm packages.

## What it produces
Synthetic examples, generated by the real publisher code from an invented project (the model and GitHub were stand-ins):
[ticket](examples/reports/ticket.md) · [fix report](examples/reports/fix-report.md) · [verification](examples/reports/verification.md) · [QA report (hand-written illustration)](examples/reports/qa-report.md) · [sample project](examples/sample-project/)

Real output of this release, with machine-specific details removed:

![Test run](assets/screenshots/tests.svg)

![Preflight refusing an account that is not isolated](assets/screenshots/preflight.svg)

![Checking a connection without starting an agent](assets/screenshots/order-dry-run.svg)

## Where it could be used
**Illustrations only. None of these has been run.** Today a project must be Node, tested with `node --test`, without child processes.

| Project | Example rule to test | Example of what the loop would handle |
|---|---|---|
| Shop pricing module | "Orders of 50 or more ship free" | a boundary error at exactly 50 |
| Booking validation API | "A booking cannot end before it starts" | an accepted impossible date range |
| Permissions library | "A viewer can never delete" | a missing check on one path |

## Connect a new project
1. Create the [isolated agent account](docs/en/isolation-setup.md).
2. Run `scripts/onboard.mjs` and write the business rules: [project integration](docs/en/project-integration.md).
3. Record the [live checks](docs/en/live-checks.md).
4. Run the cycle: [operating guide](docs/en/operating-guide.md).

Try it first without any account or model:

```powershell
node --test "tests/*.test.mjs"
```

## What is proven and what is not

| Area | State |
|---|---|
| Built | the two agent definitions, order / run / publish, guard, sandbox, preflight, live-check gate, onboarding |
| Automated tests | **116 unique tests**, each run once, all passing on Windows 10 with Node 24 |
| Simulated in those tests | the model, GitHub, the account isolation probe, the live-check record, the Claude Code version |
| Not run | live checks, any live agent, the full cycle on real GitHub, `external` isolation with real processes |
| Needed before client use | every [gate](docs/en/roadmap.md#gates-before-a-client-project) closed, among them network isolation and server-side branch protection |

![Automated tests per milestone](assets/test-history.svg)

Earlier milestones counted some tests more than once; the chart separates executions from unique tests. Unique counts before this release are derived from the recorded run counts minus the known repeats.

Full list: [known limitations](docs/en/known-limitations.md).

## Technology
Claude Code (subagents, hooks) · Node.js and its Permission Model · Git bundles · GitHub CLI · JSON Schema · Windows accounts and file permissions

## Repository layout
```text
.claude/agents/   agent definitions
hooks/            guard hook
scripts/          order, run, publish, preflight, live checks
schemas/          data contracts
templates/        files for a new project and published texts
tests/            automated tests
examples/         synthetic project and outputs
docs/en, docs/he  documentation
assets/           diagrams and images
```

## Documentation
| | |
|---|---|
| Start | [Getting started](docs/en/getting-started.md) · [Project integration](docs/en/project-integration.md) · [Operating guide](docs/en/operating-guide.md) · [Prompts](docs/en/prompts.md) |
| Design | [Architecture](docs/en/architecture.md) · [Agent configuration](docs/en/agent-configuration.md) · [Security model](docs/en/security-model.md) · [Isolation setup](docs/en/isolation-setup.md) · [Live checks](docs/en/live-checks.md) |
| Quality | [Testing strategy](docs/en/testing-strategy.md) · [Troubleshooting](docs/en/troubleshooting.md) · [Known limitations](docs/en/known-limitations.md) · [Roadmap](docs/en/roadmap.md) |
| Project | [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) · [Changelog](CHANGELOG.md) · [License](LICENSE) |

## About

**Hodaya Kakun | sAImplicity**
*AI Implementation & Business Automation Specialist*
[GitHub portfolio](https://github.com/hodaya73-prog)

This framework was designed and directed by its author and **developed with Claude Code**. It is an independent project, not affiliated with or endorsed by Anthropic.

Licensed under [Apache-2.0](LICENSE).
