# CLAUDE.md — «project name»

## Scope
Change only what the ticket asks for. One ticket, one change.

## Before fixing
Reproduce the problem, collect evidence, and state the cause in two sentences.

## Requirements
Every ticket and feature has measurable completion criteria. A missing requirement is a question, not something to invent.

## Tests
Run the whole suite after every fix. Never weaken or skip a test.

## Review and rollback
Read every changed line before committing. Each fix has its own branch and restore point.

## Done means
- [ ] The acceptance criteria are met
- [ ] New and existing tests pass
- [ ] The diff was reviewed
- [ ] The fix is documented
- [ ] QA that did not write the fix verified it
- [ ] A person approved the merge
- [ ] The merged version was checked again
- [ ] A person, or an authorised QA role, closed the ticket

Merging is not deploying to production.

## Data
No real customer data and no secrets in code, tests or tickets.
