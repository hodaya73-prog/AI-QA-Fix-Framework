#!/usr/bin/env node
// OWNER SIDE. The only path from agent output to GitHub. A person runs it and types "yes".
// node scripts/publish.mjs tickets --order <id> --run <dir> --workspace <owner dir> [--dry-run] [--allow-same-rule]
// node scripts/publish.mjs pr      --order <id> --run <dir> --workspace <owner dir> [--dry-run] [--allow-test-changes]
// node scripts/publish.mjs verdict --order <id> --run <dir> --workspace <owner dir> --pr <n> [--post-merge] [--dry-run]
// node scripts/publish.mjs stop    --order <id> --run <dir> --workspace <owner dir> [--dry-run]
// node scripts/publish.mjs release --order <id> --workspace <owner dir> [--refund]
// node scripts/publish.mjs labels  --config <file> --workspace <owner dir>
import readline from 'node:readline/promises';
import path from 'node:path';
import { main } from './lib/cli.mjs';
import { loadConfig } from './lib/config.mjs';
import { createGitHub, LABELS } from './lib/github.mjs';
import { readAllowlist, readOrder } from './lib/order.mjs';
import { clean } from './lib/text.mjs';
import * as core from './lib/publish-core.mjs';

async function confirm(question) {
  if (!process.stdin.isTTY) throw new Error('publishing needs a person at a terminal (use --dry-run to preview)');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} (type yes) `);
  rl.close();
  if (answer.trim() !== 'yes') throw new Error('cancelled; nothing was published');
}

// Everything printed below came from an agent or from GitHub, so it is cleaned first.
const show = (text) => console.log(clean(text));

main(import.meta.url, async (args) => {
  if (process.env.QA_RUN_CONTEXT) throw new Error('an agent may not publish');
  const command = args._[0];
  const workspace = args.workspace && path.resolve(args.workspace);

  if (command === 'labels') {
    const { config, errors } = loadConfig(args.config);
    if (errors.length) throw new Error(errors.join('\n'));
    const github = createGitHub({ repository: config.repository, allowlist: readAllowlist(workspace) });
    await confirm(`Create labels in ${config.repository}?`);
    Object.keys(LABELS).forEach((l) => github.ensureLabel(l));
    return console.log('labels ready');
  }

  if (!['tickets', 'pr', 'verdict', 'stop', 'release'].includes(command) || !args.order || !workspace || (command !== 'release' && !args.run)) {
    throw new Error('usage: publish.mjs tickets|pr|verdict|stop --order <id> --run <dir> --workspace <dir>  |  release --order <id> --workspace <dir>');
  }
  const order = readOrder(workspace, args.order);
  const github = createGitHub({ repository: order.config.repository, allowlist: readAllowlist(workspace) });
  const dryRun = Boolean(args.dryRun);

  if (command === 'release') {
    await confirm(`Release #${order.issue} (remove in-progress${args.refund ? ', give the attempt back' : ''})?`);
    core.release(order, workspace, github, { refund: Boolean(args.refund) });
    return console.log('released');
  }

  const run = core.loadRun({ workspace, orderId: args.order, runDir: args.run });

  if (command === 'tickets') {
    const plan = core.planTickets(run, github);
    for (const item of plan) {
      show(`\n=== ${item.file}`);
      if (item.errors.length) show(`REFUSED:\n- ${item.errors.join('\n- ')}`);
      else show(`${item.warning ? `WARNING: ${item.warning}\n` : ''}${item.issue.title}\n${item.issue.body}`);
    }
    if (dryRun) return undefined;
    await confirm(`Publish to ${github.repository}?`);
    return console.log(`created: ${core.publishTickets(run, github, plan, { allowSameRule: Boolean(args.allowSameRule) }).join(', ') || 'nothing'}`);
  }

  if (command === 'pr') {
    const plan = core.planPr(run, github, { allowTestChanges: Boolean(args.allowTestChanges) });
    show(`${plan.title}\nbranch ${plan.branch} -> ${plan.base}\n\n${plan.body}`);
    if (dryRun) return undefined;
    await confirm(`Push the branch and open a pull request in ${github.repository}?`);
    return console.log(`opened pull request #${core.publishPr(run, github, plan)}`);
  }

  if (command === 'verdict') {
    const plan = core.planVerdict(run, github, { pr: args.pr, postMerge: Boolean(args.postMerge) });
    show(plan.body);
    if (dryRun) return undefined;
    await confirm(`Post this verdict in ${github.repository}?`);
    core.publishVerdict(run, github, plan);
    return console.log('posted');
  }

  const body = core.planStop(run);
  show(body);
  if (dryRun) return undefined;
  await confirm(`Post this on #${order.issue}?`);
  github.comment(order.issue, body);
  return console.log('posted');
});
