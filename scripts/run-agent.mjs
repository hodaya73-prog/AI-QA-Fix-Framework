#!/usr/bin/env node
// AGENT SIDE. Run in the account that has no publishing credentials; it refuses otherwise.
// node scripts/run-agent.mjs --order <order folder> --workspace <agent dir> [--model <name>] [--dry-run]
// Refuses to start without a record, written by a person, that the live checks passed for this setup (C-04).
// The record has a fixed place; there is no option to name another one.
import { main } from './lib/cli.mjs';
import { prepareRun, executeRun } from './lib/launcher.mjs';

main(import.meta.url, (args) => {
  if (process.env.QA_RUN_CONTEXT) throw new Error('an agent may not start agents');
  if (args.registry !== undefined) throw new Error('the record of live checks has a fixed place; it cannot be chosen');
  const plan = prepareRun({ orderDir: args.order, workspace: args.workspace, model: args.model, dryRun: Boolean(args.dryRun) });
  if (plan.dryRun) return console.log(`all checks passed for order ${plan.order.orderId}; nothing was started`);
  console.log(`run folder: ${plan.ctx.runDir}`);
  const result = executeRun(plan);
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== 'finished') process.exitCode = 1;
  return undefined;
});
