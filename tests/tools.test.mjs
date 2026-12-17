import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { onboard } from '../scripts/onboard.mjs';
import { collect } from '../scripts/metrics.mjs';
import { loadConfig, TOOL_ROOT } from '../scripts/lib/config.mjs';
import { rulesProblem, parseRules } from '../scripts/lib/ticket.mjs';
import { findSecrets, redact } from '../scripts/lib/redact.mjs';
import { parseAgent } from '../scripts/lib/launcher.mjs';
import { tempDir, write } from './helpers.mjs';

test('onboarding never overwrites, and untouched files cannot be run', (t) => {
  const root = tempDir(t);
  const out = path.join(root, 'project');
  write(path.join(out, 'CLAUDE.md'), 'mine');
  const first = onboard(out, path.join(root, 'ws'));
  assert.ok(first.skipped.some((f) => f.endsWith('CLAUDE.md')));
  assert.strictEqual(fs.readFileSync(path.join(out, 'CLAUDE.md'), 'utf8'), 'mine');
  assert.match(loadConfig(path.join(out, 'project-config.json')).errors.join(), /projectId|placeholder|pattern/);
  assert.match(rulesProblem(fs.readFileSync(path.join(out, 'qa', 'business-rules.md'), 'utf8')), /placeholders/);
});

test('the UX template carries the eight baseline checks', () => {
  const text = fs.readFileSync(path.join(TOOL_ROOT, 'templates', 'ux-checklist.md'), 'utf8');
  const ids = [...parseRules(text).keys()];
  for (let i = 1; i <= 8; i += 1) assert.ok(ids.includes(`U-0${i}`), `U-0${i}`);
});

test('secrets and personal data are redacted', () => {
  const sample = `token ghp_${'a'.repeat(30)} mail someone@example.com phone 050-1234567`;
  assert.deepStrictEqual(findSecrets(sample), ['github-token']);
  assert.doesNotMatch(redact(sample), /ghp_a|someone@|1234567/);
});

test('agent definitions carry the intended tools', () => {
  assert.ok(!parseAgent('qa-agent').tools.includes('Edit'));
  assert.ok(parseAgent('fix-agent').tools.includes('Edit'));
  for (const name of ['qa-agent', 'fix-agent']) assert.ok(!parseAgent(name).tools.includes('PowerShell'));
});

test('metrics are computed from run records, QA and fix cost apart', (t) => {
  const runs = tempDir(t);
  write(path.join(runs, 'a', 'result.json'), { role: 'qa', checksRun: 3, durationMs: 60000, costUsd: 0.5 });
  write(path.join(runs, 'a', 'publish.json'), [{ kind: 'ticket', classification: 'verified', severity: 'high' }, { kind: 'ticket', classification: 'suspicion', severity: 'low' }]);
  write(path.join(runs, 'b', 'result.json'), { role: 'fix', checksRun: 4, durationMs: 120000, costUsd: 1 });
  write(path.join(runs, 'b', 'publish.json'), [{ kind: 'pr', attempt: 1 }]);
  const m = collect(runs);
  assert.deepStrictEqual([m.checksRun, m.verifiedDefects, m.suspicions, m.firstAttemptPullRequests], [7, 1, 1, 1]);
  assert.deepStrictEqual([m.qaCostUsdEstimate, m.fixCostUsdEstimate, m.averageRunMinutes], [0.5, 1, 1.5]);
});
