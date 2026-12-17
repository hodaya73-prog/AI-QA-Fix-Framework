[English](getting-started.md) · [עברית](../he/getting-started.md)

# Getting started

> **Release Candidate.** The automated tests pass, but the full cycle has not yet run with a live model. Start with a synthetic project, never with client code. See [known limitations](known-limitations.md).

## Requirements

| What | Version used so far |
|---|---|
| Windows 10 | the only platform supported today |
| Node.js | 22.13+ or 23.5+ (developed on 24) |
| Git | 2.55 |
| GitHub CLI (`gh`) | 2.101, signed in on the owner account only |
| Claude Code | 2.1.304, installed for the agent account |

## 1. Look around without any account or model

```powershell
git clone https://github.com/OWNER/AI-QA-Fix-Framework.git
```
```powershell
cd AI-QA-Fix-Framework
```
```powershell
node --test "tests/*.test.mjs"
```

The tests use throw-away projects and stand-ins for the model and for GitHub. They start no AI and use no quota. They take several minutes.

## 2. Set up the isolation
Create the separate agent account and folders: [isolation setup](isolation-setup.md). Agents refuse to start in an account that holds publishing credentials.

## 3. Connect a project
Follow [project integration](project-integration.md).

## 4. Record the live checks
Agents will not start until a person has recorded three passing checks made with a real Claude Code: [live checks](live-checks.md).

## 5. Run the cycle
Follow the [operating guide](operating-guide.md).
