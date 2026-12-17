[English](known-limitations.md) · [עברית](../../README.he.md)

# Known limitations

The `L-` and `C-` ids are referred to from comments in the code.

## Not yet proven
- No agent has run with a live model. The full cycle with real GitHub has not run.
- Label events and edit times on real GitHub, the `maxTurns` limit, and quota use per run are unverified.
- `external` isolation with real child processes is unverified.
- Permissions on the agent folders have to be verified on each machine.

## Security

| Id | Limitation |
|---|---|
| L-13 | **The network is open.** Sandboxed code can reach the internet and local services. A Node process with an open debugger on the same machine would be a way out of the sandbox |
| L-03 | The Node Permission Model is not a full security boundary against malicious code |
| L-11 | Blocking behaviour depends on the Claude Code version; repeat the live checks after every update |
| L-20 | Import limits are fixed in code (bundle size, object count and size, a 2-minute Git time limit) |
| L-23 | Evidence comes from the agent account and can be forged by a compromised one |
| L-25 | Agent objects are inspected in a throw-away repository; only an approved commit enters the owner's clone |
| L-30 | Detection of weakened tests is pattern based and does not catch every form. A person reads the test and the diff |
| L-35 | Writability of the record of live checks is measured by trying to create files, not by reading access rules |
| — | Sensitive files are recognised by name, not by content; redaction of secrets and personal data is pattern based |
| — | No separate token budget is enforced; the money cap is Claude Code's own estimate |
| — | Server-side branch protection for private repositories may require a paid GitHub plan |

## Scope

| Id | Limitation |
|---|---|
| L-16 | npm scripts, Playwright and browsers are not supported |
| L-14 | No database checks, no console or network capture, no testing of a site without its code |
| L-36 | Windows only; the record of live checks has a fixed `C:\` path |
| L-40 | SHA-256 repositories are not supported; a legitimate change above the limits is refused |
| L-41 | `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and `CLAUDE_CODE_OAUTH_TOKEN` are removed from the agent's environment, so only a sign-in stored in the agent account's profile can reach the agent. That path has not been tried |
