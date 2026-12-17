[English](operating-guide.md) · [עברית](../he/operating-guide.md)

# Operating guide

For a project that is already [connected](project-integration.md). **The full cycle has not yet run with a live model and real GitHub**, so run it on a synthetic project first, one step at a time.

## Who does what

| Owner account | Agent account | Only a person |
|---|---|---|
| `order.mjs`, `publish.mjs`, `live-checks.mjs record`, `metrics.mjs` | `preflight.mjs`, `run-agent.mjs`, `live-checks.mjs run` | label `agent-ready`, type `yes`, review, merge, close |

## Before each working day
Owner window: set the [variables](project-integration.md#variables-used-below) and update the project.

```powershell
git -C $repo pull --ff-only
```

The framework folder must stay clean, on the commit named in `agents.version`, while an order is open.

Agent window:

```powershell
$tool = 'C:\qa-tool\AI-QA-Fix-Framework'; $work = 'C:\qa-work'
```
```powershell
node $tool\scripts\preflight.mjs
```

Every line must say `OK`.

## 1. QA
Owner:

```powershell
node $tool\scripts\order.mjs qa --config $cfg --repo $repo --workspace $ws --exchange $ex
```

Note the order id. Agent account:

```powershell
$order = 'ORDER-ID'
```
```powershell
node $tool\scripts\run-agent.mjs --order C:\qa-exchange\$order --workspace $work
```

Owner: preview first, then publish.

```powershell
$order = 'ORDER-ID'; $run = "C:\qa-work\$id\runs\$order"
```
```powershell
node $tool\scripts\publish.mjs tickets --order $order --run $run --workspace $ws --dry-run
```
```powershell
node $tool\scripts\publish.mjs tickets --order $order --run $run --workspace $ws
```

A ticket about a rule that already has an open ticket is held back unless you add `--allow-same-rule`. Read `$run\outbox\qa-report.md` too, including what was **not** tested.

## 2. Human gate 1: triage
Read each issue and the check attached to it. Evidence shows that a check failed, not that it checked the right thing. To approve, add the `agent-ready` label on GitHub. Editing the issue afterwards cancels the approval.

## 3. Fix
Owner:

```powershell
node $tool\scripts\order.mjs fix --issue 12 --config $cfg --repo $repo --workspace $ws --exchange $ex
```

Run `run-agent.mjs` in the agent account as above. Then the owner previews:

```powershell
node $tool\scripts\publish.mjs pr --order $order --run $run --workspace $ws --dry-run
```

Read the whole diff before running any code the agent wrote. Then:

```powershell
node $tool\scripts\publish.mjs pr --order $order --run $run --workspace $ws
```

If it is refused because an existing test or the test configuration changed, read the change and add `--allow-test-changes` only if it is justified. A skipped test is refused with or without the flag.

## 4. Independent verification

```powershell
node $tool\scripts\order.mjs verify --issue 12 --pr 34 --config $cfg --repo $repo --workspace $ws --exchange $ex
```

Agent account: `run-agent.mjs`. Owner:

```powershell
node $tool\scripts\publish.mjs verdict --order $order --run $run --workspace $ws --pr 34
```

## 5. Human gate 2 and the re-check
Review and merge by hand on GitHub. Then run `git -C $repo pull --ff-only`, order `verify` again with the same `--issue` and `--pr` (it runs on the merge commit), run it, and publish:

```powershell
node $tool\scripts\publish.mjs verdict --order $order --run $run --workspace $ws --pr 34 --post-merge
```

A person closes the issue. Merging is not deploying.

## Release an order that never reached a pull request
`--refund` gives the attempt back; use it only if there was no real attempt.

```powershell
node $tool\scripts\publish.mjs release --order $order --workspace $ws
```

If the agent stopped and wrote a stop report:

```powershell
node $tool\scripts\publish.mjs stop --order $order --run $run --workspace $ws
```

## Upkeep
- After updating Claude Code, Node or the framework: run the tests, then the [live checks](live-checks.md) again. A record expires after 30 days by default.
- After publishing you may delete old order folders in the exchange folder (never `live-checks.json`).
- Metrics:

```powershell
node $tool\scripts\metrics.mjs --workspace $ws --project $id
```

When something fails: [troubleshooting](troubleshooting.md).
