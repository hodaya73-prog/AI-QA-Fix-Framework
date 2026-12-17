[English](troubleshooting.md) · [עברית](../../README.he.md)

# Troubleshooting

## Framework

| Message or state | What to do |
|---|---|
| `this account may not run agents` | the account holds credentials or can write to the framework; run in the agent account |
| `preflight failed` | fix the line marked `FAIL`; no flag skips it |
| `status: failed` or `timeout` | read `summary` in `result.json`; release a fix order, then order again |
| `status: tampered` | do not publish; find what changed in the framework folder and repeat the live checks |
| `diff refused` | do not work around it; fix the ticket or the configuration and order again |
| `the bundle is not acceptable` or a time limit | the output exceeds a limit; inspect what the agent produced |
| `WIP limit` | finish or close the open ticket |
| `order ... already ran` | an order runs once; create a new one |

After three attempts on one ticket, stop and look at it with a person.

## When the product under test uses AI
Before concluding that the model is at fault:
1. Did the needed information reach the model, or was it cut off?
2. Was the context correct and current?
3. Do the instructions push the model to guess?
4. Does the answer contradict what it was given?
5. Only then: is it a model problem?

Keep a redacted trace of each call in tests (model, instructions, context, question, output, truncation, token counts). Keep exact checks separate from quality judgements, and repeat non-deterministic ones. A confident wrong answer is a defect even without an error message.
