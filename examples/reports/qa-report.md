> **SYNTHETIC EXAMPLE, written by hand.** It shows the shape of the report the QA Agent is asked to
> write (`templates/qa-report.md`). No agent wrote it and these checks are illustrations, not results.

# QA report

- Project / commit / environment: sample-project / `<commit>` / local test
- Rules and checklist items covered: R-12, U-01

## Results
| Check | Rule | Result | Evidence |
|---|---|---|---|
| order of 80 ships free | R-12 | pass | E-001 |
| order of 50 ships free | R-12 | **fail** | E-002, E-003 |
| order of 49 pays 7 | R-12 | pass | E-004 |

## Verified defects (by severity)
- **High:** an order of exactly 50 is charged 7. Reproduced twice.

## Suspicions and missing requirements
- R-12 does not say what happens with a discounted total. Which amount counts?

## Not tested, and why
- U-01: the sample has no user interface.

## Counts
Checks run: 4. Verified defects: 1. Suspicions: 0. Open questions: 1.

## Environment left clean
The run used a disposable copy of the commit. Nothing was created outside it.
