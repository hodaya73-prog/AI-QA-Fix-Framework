#!/usr/bin/env node
// OWNER SIDE, run by a person. Prepares one run for the agent account.
// node scripts/order.mjs qa|fix|verify --config <file> --repo <clone> --workspace <owner dir> --exchange <dir>
//   [--issue <n>] [--pr <n>] [--ref <commit>] [--dry-run]
import { main } from './lib/cli.mjs';
import { loadConfig } from './lib/config.mjs';
import { createGitHub } from './lib/github.mjs';
import { createOrder, readAllowlist, ROLES } from './lib/order.mjs';
import path from 'node:path';

main(import.meta.url, (args) => {
  if (process.env.QA_RUN_CONTEXT) throw new Error('an agent may not create orders');
  const role = args._[0];
  if (!ROLES.includes(role)) throw new Error('usage: order.mjs qa|fix|verify --config <file> --repo <clone> --workspace <dir> --exchange <dir>');
  const deps = {};
  if (role !== 'qa') {
    const { config, errors } = loadConfig(args.config);
    if (errors.length) throw new Error(`invalid configuration:\n- ${errors.join('\n- ')}`);
    deps.github = createGitHub({ repository: config.repository, allowlist: readAllowlist(path.resolve(args.workspace)) });
  }
  const result = createOrder({
    role, configFile: args.config, repo: args.repo, workspace: path.resolve(args.workspace), exchange: path.resolve(args.exchange),
    issue: args.issue, pr: args.pr, ref: args.ref, dryRun: Boolean(args.dryRun),
  }, deps);
  if (result.dryRun) return console.log(`all checks passed for ${role} on ${result.baseSha}; nothing was created`);
  console.log(`order ${result.orderId}\nfolder for the agent account: ${result.orderDir}`);
  return undefined;
});
