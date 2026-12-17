# hooks/

`guard.mjs` is a `PreToolUse` hook: it denies by default, and any failure blocks the call. The policy is in `scripts/lib/guard-core.mjs`.

It is one layer of several. See [the security model](../docs/en/security-model.md).
