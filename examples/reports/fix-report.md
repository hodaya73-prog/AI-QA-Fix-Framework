> **SYNTHETIC EXAMPLE.** A tiny invented project. The model was replaced by a script and GitHub by a
> stand-in; the text below was produced by the real publisher code. It is not the work of an AI agent.

# Ship free at exactly 50 (#​1)

Refs #1 (approved by owner)

**Root cause (server):** The comparison used greater than. The rule includes 50.

**Changed**
- comparison in shippingFee

**Deliberately unchanged**
- fee amount

**Files**
- `src/shipping.mjs`
- `tests/boundary.test.mjs`

**Test first:** E-002 failed before the fix and E-003 passed after it; test files and test-run configuration did not change in between

**Restore point:** `ea91072cc6e829ce1ad5c39bc0f70db62a73186a`

The evidence was reported by the agent environment and was not independently verified.

Before merging: an independent QA run on commit `ed665f1e1695e67b9414642a91dd51b14ab6f4c4`, then code review and a person's approval.
