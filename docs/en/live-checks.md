[English](live-checks.md) · [עברית](../../README.he.md)

# Live checks

The automated tests use a stand-in for the model. Before an agent may start, three checks must pass with a **real** Claude Code, and a person must record the result.

> These checks have not been run for this release.

A record is valid only for the same Claude Code version, Node version and framework commit. It is kept at a fixed path, `C:\qa-exchange\live-checks.json`; no option or environment variable moves it.

| Step | Where | Command | What it does |
|---|---|---|---|
| 1 | agent account | `node scripts\live-checks.mjs facts` | prints the versions and commit; no sign-in needed |
| 2 | agent account | `node scripts\live-checks.mjs run --out C:\qa-work\live-report.json` | runs the three checks; uses your Claude quota |
| 3 | owner, terminal | `node scripts\live-checks.mjs record --report C:\qa-work\live-report.json` | shows the report and asks for `yes`; valid 30 days (`--days`, up to 90) |
| 4 | agent account | `node scripts\live-checks.mjs status` | tells whether a run would accept the record now |

A failed report can be recorded too. It then cancels every earlier approval for that Claude Code version, so an old success cannot hide a new failure.

## What a record does not prove
That blocking works at this moment (it is a past run), or that the reported version is true (the launcher reads the version again at run time).
