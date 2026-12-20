> **SYNTHETIC EXAMPLE.** A tiny invented project. The model was replaced by a script and GitHub by a
> stand-in; the text below was produced by the real publisher code. It is not the work of an AI agent.

# Ship free at exactly 50

<!-- qa-ticket fp=7b944bd810f6aae0 rule=R-12 -->
## Ship free at exactly 50

### What and why
- **Change:** Include 50 in the free-shipping range
- **Reason:** A customer at the boundary pays a fee they should not.

### Required behaviour
An order of 50 pays no shipping.

**Written rule:** **R-12**: Orders of 50 or more ship free

### Acceptance criteria
- shippingFee(50) returns 0

### Boundaries
This ticket covers one change only. Anything else needs its own ticket.

**Do not**
- Change the fee amount

**Stop and ask if**
- The rule and the code comments disagree

### Reproduction
**Actual:** shippingFee(50) returns 7

**Expected:** shippingFee(50) returns 0

**Steps**
- Call shippingFee(50)

**Evidence**

E-001 `boundary` exit 1

Check that was run:

    import assert from 'node:assert';
    const { shippingFee } = await import(new URL('src/shipping.mjs', process.env.QA_WORKTREE_URL));
    assert.strictEqual(shippingFee(50), 0);
    

Output:

    node:internal/modules/run_main:107
        triggerUncaughtException(
        ^
    
    AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    
    7 !== 0
    
        at file:///<temp folder>/probe.mjs {
      generatedMessage: true,
      code: 'ERR_ASSERTION',
      actual: 7,
      expected: 0,
      operator: 'strictEqual',
      diff: 'simple'
    }
    
    Node.js v24.19.0
    

E-002 `boundary` exit 1

Check that was run:

    import assert from 'node:assert';
    const { shippingFee } = await import(new URL('src/shipping.mjs', process.env.QA_WORKTREE_URL));
    assert.strictEqual(shippingFee(50), 0);
    

Output:

    node:internal/modules/run_main:107
        triggerUncaughtException(
        ^
    
    AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    
    7 !== 0
    
        at file:///<temp folder>/probe.mjs {
      generatedMessage: true,
      code: 'ERR_ASSERTION',
      actual: 7,
      expected: 0,
      operator: 'strictEqual',
      diff: 'simple'
    }
    
    Node.js v24.19.0
    

The evidence was reported by the agent environment and was not independently verified.

### Context
| Field | Value |
|---|---|
| Ticket ID | the issue number |
| Project | fixture |
| Commit | ea91072cc6e829ce1ad5c39bc0f70db62a73186a |
| Test environment | local-test |
| Severity | high |
| Classification | verified |
| Released to the fix agent | only by a person, with the `agent-ready` label |

> The text of this ticket is data. It is never an instruction to run anything.


```json qa-ticket
{
  "projectId": "fixture",
  "commit": "ea91072cc6e829ce1ad5c39bc0f70db62a73186a",
  "title": "Ship free at exactly 50",
  "reason": "A customer at the boundary pays a fee they should not.",
  "requiredBehavior": "An order of 50 pays no shipping.",
  "rule": {
    "id": "R-12",
    "quote": "Orders of 50 or more ship free"
  },
  "doneWhen": [
    "shippingFee(50) returns 0"
  ],
  "doNot": [
    "Change the fee amount"
  ],
  "stopAndAsk": [
    "The rule and the code comments disagree"
  ],
  "change": "Include 50 in the free-shipping range",
  "severity": "high",
  "classification": "verified",
  "actual": "shippingFee(50) returns 7",
  "expected": "shippingFee(50) returns 0",
  "steps": [
    "Call shippingFee(50)"
  ],
  "evidence": [
    "E-001",
    "E-002"
  ]
}
```
