#!/usr/bin/env node
// Local metrics from run records. Cost is the agent cost only, never the product's own usage.
// node scripts/metrics.mjs --workspace <dir> --project <id>
import fs from 'node:fs';
import path from 'node:path';
import { main } from './lib/cli.mjs';
import { readJson } from './lib/io.mjs';

export function collect(runsDir) {
  const runs = fs.existsSync(runsDir) ? fs.readdirSync(runsDir).sort().map((id) => ({
    result: readJson(path.join(runsDir, id, 'result.json'), null),
    published: readJson(path.join(runsDir, id, 'publish.json'), []),
  })).filter((r) => r.result) : [];
  const results = runs.map((r) => r.result);
  const published = runs.flatMap((r) => r.published);
  const sum = (list, key) => list.reduce((s, r) => s + (r[key] || 0), 0);
  const tickets = published.filter((p) => p.kind === 'ticket');
  const prs = published.filter((p) => p.kind === 'pr');
  const verdicts = published.filter((p) => p.kind === 'verdict');
  const verified = tickets.filter((t) => t.classification === 'verified');
  const cost = (roles) => Number(sum(results.filter((r) => roles.includes(r.role)), 'costUsd').toFixed(4));
  return {
    runs: results.length,
    checksRun: sum(results, 'checksRun'),
    verifiedDefects: verified.length,
    suspicions: tickets.length - verified.length,
    bySeverity: verified.reduce((m, t) => ({ ...m, [t.severity]: (m[t.severity] || 0) + 1 }), {}),
    fixAttempts: results.filter((r) => r.role === 'fix').length,
    firstAttemptPullRequests: prs.filter((p) => p.attempt === 1).length,
    pullRequests: prs.length,
    failedVerifications: verdicts.filter((v) => v.result === 'fail').length,
    averageRunMinutes: results.length ? Number((sum(results, 'durationMs') / results.length / 60000).toFixed(2)) : 0,
    qaCostUsdEstimate: cost(['qa', 'verify']),
    fixCostUsdEstimate: cost(['fix']),
    notTracked: ['falsePositives (needs a person\'s triage decision)', 'regressions found outside verify runs'],
  };
}

main(import.meta.url, (args) => {
  if (!args.workspace || !args.project) throw new Error('usage: metrics.mjs --workspace <dir> --project <id>');
  console.log(JSON.stringify(collect(path.join(args.workspace, args.project, 'runs')), null, 2));
});
