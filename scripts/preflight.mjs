#!/usr/bin/env node
// AGENT SIDE. Shows whether this account could run an agent now, and starts nothing.
// node scripts/preflight.mjs [--order <order folder>]
// The same checks run inside run-agent before every run (lib/preflight.mjs). With --order, the
// agent system is also compared with the version the order pins.
import path from 'node:path';
import { main } from './lib/cli.mjs';
import { TOOL_ROOT } from './lib/config.mjs';
import { readOrder } from './lib/launcher.mjs';
import { isolationCheck, preflight } from './lib/preflight.mjs';
import { clean } from './lib/text.mjs';

main(import.meta.url, (args) => {
  if (args.registry !== undefined) throw new Error('the record of live checks has a fixed place; it cannot be chosen');
  if (args.order === true) throw new Error('usage: preflight.mjs [--order <order folder>]');
  const order = args.order === undefined ? null : readOrder(path.resolve(args.order));
  const checks = [isolationCheck(TOOL_ROOT), ...preflight({ toolRoot: TOOL_ROOT, order }).checks];
  for (const c of checks) console.log(clean(`${c.ok ? 'OK  ' : 'FAIL'} ${c.name}: ${c.detail}`));
  const failed = checks.filter((c) => !c.ok).length;
  console.log(failed ? `preflight failed: ${failed} of ${checks.length} checks` : 'preflight passed; nothing was started');
  if (failed) process.exitCode = 1;
});
