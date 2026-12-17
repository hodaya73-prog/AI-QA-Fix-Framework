# scripts/

| Script | Who runs it |
|---|---|
| `onboard.mjs`, `validate.mjs`, `order.mjs`, `metrics.mjs` | a person |
| `run-agent.mjs` | a person, in the agent account |
| `preflight.mjs` | the agent account: shows whether a run may start, and starts nothing |
| `publish.mjs` | a person only |
| `live-checks.mjs` | `facts`: any account. `status` and `run`: the agent account (`run` starts a real Claude). `record`: a person, in the owner account. See [live checks](../docs/en/live-checks.md) |
| `agent-tool.mjs` | the agent (its only command) |
| `lib/` | the logic |

The checks (`lib/publish-core.mjs`, `lib/launcher.mjs`) are separate from the GitHub adapter (`lib/github.mjs`) and from the person's confirmation (`publish.mjs`).
