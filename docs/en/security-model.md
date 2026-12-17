[English](security-model.md) · [עברית](../../README.he.md)

# Security model

**This framework does not guarantee security.** It adds layers that narrow what an agent can do, and it keeps a person in front of every publication. Read [known limitations](known-limitations.md) before relying on it.

## Threats it is built for
- Instructions hidden in a ticket, a log or a source file (prompt injection).
- An agent that weakens a test so that a fix looks successful.
- A target project that tries to run its own programs or change the agents.
- An agent account that has been taken over and writes hostile output.

## Layers

| Layer | What it enforces | Where |
|---|---|---|
| Separate account | No GitHub credentials or SSH keys where agents run; checked before every run | `lib/isolation.mjs` |
| Restricted session | Fixed tool list, no project settings, no MCP, no slash commands | `lib/launcher.mjs` |
| Guard hook | Default deny on every tool call, by role and path; one exact command | `hooks/guard.mjs` |
| Agent tool | Only configured commands; a commit only after passing tests | `agent-tool.mjs` |
| Sandbox | Project code cannot read or write outside the run or start processes (Node Permission Model with extra patches) | `lib/sandbox.mjs` |
| Program lookup | A `git.exe` or `claude.exe` shipped inside a project is never run | `lib/programs.mjs` |
| Repository checks | Symbolic links and sensitive file names stop a run | `lib/repo-checks.mjs` |
| Pinned version | A changed framework blocks runs and publishing | `lib/integrity.mjs` |
| Publisher | A person at a terminal, repository allowlist, diff policy, secret patterns, duplicates; it cannot merge, close or approve | `publish.mjs` |

## Trust boundary
The publisher assumes the agent account is hostile. It reads outputs only through `lib/untrusted.mjs` (no links, size limits, control characters removed). It never runs Git inside the agent's repository. The bundle is inspected before Git touches it, unpacked in a throw-away repository with object checks and a time limit, and only the commit a person approved reaches the owner's clone.

## What evidence is worth
Every piece of evidence is produced in the agent account. A compromised account can forge it, so tickets, pull requests and verdicts state that the evidence was **not independently verified**. A person must read the check and the diff.

## Reporting a vulnerability
See the [security policy](../../SECURITY.md).
