# Project connection checklist

Fill this in before the first order, and keep it on the owner's side, next to `project-config.json`. It is not part of the project's code, and it holds no secrets. Every step is explained in `docs/en/project-integration.md`.

A "no" in the technical fit or the approvals stops the connection.

## Details

| Field | Value |
|---|---|
| Project name | |
| `projectId` (lower-case letters, digits, hyphens) | |
| GitHub repository (`owner/name`) | |
| Default branch | |
| Owner's clone | |
| Configuration file | |
| Commit of the agent system (`agents.version`) | |
| Who approves tickets (`approvers`) | |

## Approvals

- [ ] The owner of the project approved access to the code. Who and when:
- [ ] Tests run on synthetic data only, with no customer data and no production system.
- [ ] Client project: every gate C-01 to C-09 in `docs/en/roadmap.md` is closed. Otherwise do not connect.
- [ ] Budget and quota approved. On what basis:

## Technical fit

- [ ] The test command is `node` without child processes, or there is a proven `external` isolation.
- [ ] No npm packages, browser, Playwright or database are needed (not supported today).
- [ ] The repository has no symbolic links.
- [ ] No sensitive files (`.env`, keys, a `secrets` folder) are committed, and no secrets inside ordinary files (that part is not checked automatically).
- [ ] The `origin` address of the clone is exactly the GitHub repository.

## Rules

- [ ] `qa/business-rules.md` is filled in, approved by the product owner and committed.
- [ ] `qa/ux-checklist.md` is filled in (or line U-09 is deleted) and committed.
- [ ] `paths.editable`, `paths.tests`, `paths.protected` and `paths.testConfig` match the project's layout.

## Before the first run

- [ ] `validate.mjs` passed.
- [ ] The repository is in `allowlist.json`.
- [ ] The labels exist (`publish.mjs labels`).
- [ ] `order.mjs qa --dry-run` passed.
- [ ] `preflight.mjs` passed in the agent account.
