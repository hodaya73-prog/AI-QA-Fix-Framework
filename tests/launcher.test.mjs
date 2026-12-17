// Refusals before an agent may start, on both sides of the separation.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { git } from '../scripts/lib/git.mjs';
import { TOOL_ROOT, checkConfig } from '../scripts/lib/config.mjs';
import { executeRun, agentEnv } from '../scripts/lib/launcher.mjs';
import { readOrder } from '../scripts/lib/order.mjs';
import * as publish from '../scripts/lib/publish-core.mjs';
import { assertPinned } from '../scripts/lib/integrity.mjs';
import { renderIssue } from '../scripts/lib/ticket.mjs';
import { makeProject, makeConfig, fakeGitHub, sampleTicket, orderFor, agentRun, testDeps, write } from './helpers.mjs';

function approvedTicket(extra = {}) {
  const github = fakeGitHub();
  const { title, body } = renderIssue(sampleTicket(extra), { projectId: 'fixture', commit: 'abc', environment: 'local-test', evidence: [] });
  github.createIssue({ title, body, labels: ['needs-triage'] });
  github.approve(1);
  return github;
}

test('missing or unsafe configuration stops the order', (t) => {
  const p = makeProject(t);
  const broken = makeConfig();
  delete broken.commands;
  assert.match(checkConfig(broken).join(), /commands: missing/);
  assert.match(checkConfig(makeConfig({ projectId: '«id»' })).join(), /projectId/);
  assert.match(checkConfig(makeConfig({ environment: { name: 'local-test', passThroughEnv: ['GH_TOKEN'] } })).join(), /may never reach/);
  assert.match(checkConfig(makeConfig({ environment: { name: 'local-test', baseUrl: 'https://www.example.com' } })).join(), /baseUrl/);
  assert.match(checkConfig(makeConfig({ paths: { editable: ['.'], tests: ['tests/'] } })).join(), /whole repository/);
  write(p.configFile, broken);
  assert.throws(() => orderFor(p, 'qa'), /invalid configuration/);
});

test('placeholder or missing business rules stop the order', (t) => {
  const p = makeProject(t);
  write(path.join(p.repo, 'qa', 'business-rules.md'), '## R-001 — «name»\n');
  git(p.repo, ['commit', '-am', 'placeholders']);
  assert.throws(() => orderFor(p, 'qa'), /placeholders/);
});

test('repository allowlist and separate folders are required', (t) => {
  const p = makeProject(t);
  write(path.join(p.workspace, 'allowlist.json'), { repositories: ['someone/else'] });
  assert.throws(() => orderFor(p, 'qa'), /allowlist/);
  write(path.join(p.workspace, 'allowlist.json'), { repositories: ['local/fixture'] });
  assert.throws(() => orderFor(p, 'qa', { workspace: path.join(p.repo, 'ws') }), /separate folders/);
  assert.throws(() => orderFor(p, 'qa', { exchange: path.join(p.workspace, 'out') }), /separate folders/);
  const order = orderFor(p, 'qa');
  assert.throws(() => agentRun(p, order, { workspace: path.join(order.orderDir, 'ws') }), /separate folders/);
});

test('a changed or unpinned agent system stops the order', () => {
  assert.throws(() => assertPinned(TOOL_ROOT, 'v99.99.99'), /local changes|does not exist/);
});

test('commands that cannot be sandboxed need external isolation, which is measured on the agent side', (t) => {
  const p = makeProject(t);
  write(p.configFile, makeConfig({ commands: { test: ['npm', 'test'] } }));
  assert.throws(() => orderFor(p, 'qa'), /external/);
  write(p.configFile, makeConfig({ commands: { test: ['npm', 'test'] }, execution: { isolation: 'external' } }));
  const order = orderFor(p, 'qa');
  const probe = () => ({ isolated: false, reasons: ['gh credentials are reachable'] });
  assert.throws(() => agentRun(p, order, {}, { probeIsolation: probe }), /may not run agents/);
});

test('an account that could publish may not run agents, whatever the commands are', (t) => {
  const p = makeProject(t);
  const order = orderFor(p, 'qa');
  const probe = () => ({ isolated: false, reasons: ['gh credentials are reachable', 'git credentials are reachable'] });
  assert.throws(() => agentRun(p, order, {}, { probeIsolation: probe }), /gh credentials are reachable; git credentials/);
  assert.ok(!fs.existsSync(path.join(p.agentWs, 'fixture', 'runs')), 'nothing was created');
  assert.ok(agentRun(p, order, { dryRun: true }).dryRun);
});

test('only an approved, unchanged ticket becomes a fix order', (t) => {
  const p = makeProject(t);
  const run = (github) => orderFor(p, 'fix', { issue: '1', dryRun: true }, { github });

  assert.strictEqual(run(approvedTicket()).ticket.severity, 'high');

  const unlabelled = approvedTicket();
  unlabelled.removeLabel(1, 'agent-ready');
  assert.throws(() => run(unlabelled), /not labelled agent-ready/);

  const stranger = approvedTicket();
  stranger.state.events.get(1)[0].actor = { login: 'some-bot[bot]', type: 'Bot' };
  assert.throws(() => run(stranger), /not an approver/);

  const edited = approvedTicket();
  edited.state.edited.set(1, '2026-01-03T00:00:00Z');
  assert.throws(() => run(edited), /changed after approval/);

  assert.throws(() => run(approvedTicket({ classification: 'suspicion' })), /suspicion/);
});

test('WIP and attempt limits stop another fix order', (t) => {
  const p = makeProject(t);
  const run = (github) => orderFor(p, 'fix', { issue: '1', dryRun: true }, { github });
  const full = approvedTicket();
  full.createIssue({ title: 'other', body: '', labels: ['fixed-needs-review'] });
  assert.throws(() => run(full), /WIP limit/);
  write(path.join(p.workspace, 'fixture', 'state', 'attempts.json'), { 1: 3 });
  assert.throws(() => run(approvedTicket()), /3 attempts/);
});

test('attempts are counted by the owner and given back only by a person', (t) => {
  const p = makeProject(t);
  const github = approvedTicket();
  const order = orderFor(p, 'fix', { issue: '1' }, { github });
  const attempts = () => JSON.parse(fs.readFileSync(path.join(p.workspace, 'fixture', 'state', 'attempts.json'), 'utf8'));
  assert.strictEqual(attempts()[1], 1);
  assert.ok(github.issue(1).labels.includes('in-progress'));
  // A failed launch changes nothing by itself: the agent side has no say in the count.
  const deps = testDeps({ spawn: () => ({ status: 1, stdout: '', stderr: 'login expired' }) });
  const plan = agentRun(p, order, {}, deps);
  assert.strictEqual(executeRun(plan, deps).status, 'failed');
  assert.strictEqual(attempts()[1], 1);
  publish.release(readOrder(p.workspace, order.orderId), p.workspace, github, { refund: true });
  assert.strictEqual(attempts()[1], 0);
  assert.ok(!github.issue(1).labels.includes('in-progress'));
});

test('a fix run gets its own branch, a restore point and a clean environment', (t) => {
  const p = makeProject(t);
  const order = orderFor(p, 'fix', { issue: '1' }, { github: approvedTicket() });
  const plan = agentRun(p, order);
  assert.match(plan.ctx.branch, /^fix\/1-/);
  assert.strictEqual(git(p.repo, ['rev-parse', `refs/qa-restore/${order.orderId}`]).trim(), order.baseSha);
  assert.notStrictEqual(plan.ctx.baseSha, order.baseSha, 'the agent holds a snapshot with no history');
  assert.strictEqual(git(plan.ctx.repoDir, ['rev-list', '--count', '--all']).trim(), '1');
  for (const flag of ['--restricted', '--strict-mcp-config', 'dontAsk', '--max-budget-usd']) assert.ok(plan.args.includes(flag), flag);
  const settings = JSON.parse(fs.readFileSync(plan.args[plan.args.indexOf('--settings') + 1], 'utf8'));
  assert.match(settings.hooks.PreToolUse[0].hooks[0].command, /hooks\/guard\.mjs/);

  const env = agentEnv(plan.ctx.runDir, plan.contextFile, { PATH: 'x', GH_TOKEN: 't', GITHUB_TOKEN: 't', ANTHROPIC_API_KEY: 'k', NPM_TOKEN: 't', DB_PASSWORD: 'p', CLAUDECODE: '1' });
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'ANTHROPIC_API_KEY', 'NPM_TOKEN', 'DB_PASSWORD', 'CLAUDECODE']) assert.ok(!(name in env), name);
  assert.strictEqual(env.GIT_CONFIG_VALUE_0, '');
});

test('an order that was edited, or already ran, is refused', (t) => {
  const p = makeProject(t);
  const order = orderFor(p, 'qa');
  const file = path.join(order.orderDir, 'order.json');
  const original = fs.readFileSync(file, 'utf8');
  for (const [change, expected] of [
    [(o) => { o.role = 'fix'; }, /invalid order role/],
    [(o) => { o.snapshot = 'a'.repeat(40); }, /bundle is not the commit/],
    [(o) => { o.config.limits.maxBudgetUsd = 'free'; }, /invalid configuration/],
    [(o) => { o.orderId = '20200101000000-qa-aaaaaa'; }, /does not match its folder/],
  ]) {
    const edited = JSON.parse(original);
    change(edited);
    write(file, edited);
    assert.throws(() => agentRun(p, order), expected);
  }
  write(file, original);
  assert.ok(agentRun(p, order).ctx);
  assert.throws(() => agentRun(p, order), /already ran/);
});
