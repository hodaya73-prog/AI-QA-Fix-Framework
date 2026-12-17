[English](agent-configuration.md) · [עברית](../../README.he.md)

# Agent configuration

## The agents

| | QA Agent | Fix Agent |
|---|---|---|
| Definition | `.claude/agents/qa-agent.md` | `.claude/agents/fix-agent.md` |
| Roles | `qa`, `verify` | `fix` |
| Tools | Read, Grep, Glob, Write, Bash | the same, plus Edit |
| May write to | its outbox only | its outbox, and the editable paths of the worktree |
| `agent-tool` verbs | `run`, `probe` | `run`, `probe`, `diff`, `commit` |

The definitions are loaded from the framework checkout at run time (`--agents`), not from the target project, so a project cannot change them.

## How an agent is started
`run-agent.mjs` starts Claude Code with `--restricted`, a fixed `--tools` list, `--strict-mcp-config`, `--disable-slash-commands`, `--permission-mode dontAsk`, a budget cap, and settings that install the guard hook (`templates/claude-settings.json`). Token, secret and credential variables are removed from the environment.

## Project configuration
Each target project has a `project-config.json`, kept by the owner and not inside the project.

| Field | Meaning |
|---|---|
| `projectId`, `repository`, `defaultBranch` | identity of the target |
| `agents.version` | the exact commit of this framework that may run |
| `commands` | named commands as argument arrays, never a shell string; `test` is required |
| `execution.isolation` | `node-permission` for Node projects without child processes; anything else is `external` |
| `rules` | paths of the business rules and the UX checklist inside the project |
| `paths.editable` | where the Fix Agent may write |
| `paths.tests`, `paths.protected`, `paths.testConfig` | test folders, untouchable files, files that decide which tests run |
| `approvers` | GitHub logins that may release a ticket |
| `limits` | attempts, minutes, budget, tool calls, command time, changed files and lines |
| `wip` | work in progress allowed |

The full shape is in `schemas/project-config.schema.json`. Check a file with:

```powershell
node scripts\validate.mjs path\to\project-config.json
```

`secretRefs`, `testingTools`, `environment.baseUrl`, `reports.dir` and `ai.traceDir` are validated for shape only; no code uses them yet. `ai.liveCallsAllowed` must be `false`.

## Changing the agents
Edit the definition, run the tests, commit, run the live checks again and set the new commit in `agents.version`. A prompt is guidance, not a security boundary: anything that must never happen belongs in the guard, the publisher or the operating system.
