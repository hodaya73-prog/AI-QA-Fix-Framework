> **SYNTHETIC EXAMPLE.** A tiny invented project. The model was replaced by a script and GitHub by a
> stand-in; the text below was produced by the real publisher code. It is not the work of an AI agent.

# Independent verification

## QA verification: pass

Commit `ed665f1e1695e67b9414642a91dd51b14ab6f4c4`, PR #100, order `20261217113730-verify-fe2cf8`.

- pass: shippingFee(50) returns 0 (E-001)



Check `boundary` (E-001, exit 0):

    import assert from 'node:assert';
    const { shippingFee } = await import(new URL('src/shipping.mjs', process.env.QA_WORKTREE_URL));
    assert.strictEqual(shippingFee(50), 0);
    

The evidence was reported by the agent environment and was not independently verified.

Merging waits for code review and a person's approval.
