// The preflight: everything that has to be true before an agent may run, checked in one place.
// Claude Code is never started here except to ask its version, and no live check runs.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TOOL_ROOT } from '../scripts/lib/config.mjs';
import { preflight, isolationCheck, nodeProblem, readNodeOnPath } from '../scripts/lib/preflight.mjs';
import { LIVE_CHECKS, REGISTRY_FILE } from '../scripts/lib/live-checks.mjs';
import { prepareRun } from '../scripts/lib/launcher.mjs';
import { makeProject, tempDir, write, orderFor, agentRun, testDeps, fakeGitHub, sampleTicket } from './helpers.mjs';
import { renderIssue } from '../scripts/lib/ticket.mjs';

const HEAD = 'a'.repeat(40);
const NAMES = ['node', 'claude', 'agent-system', 'live-checks'];
const good = (over = {}) => ({
  nodeVersion: 'v22.13.0', pathNodeVersion: () => 'v22.13.0', claudeVersion: () => '2.1.304', toolState: () => ({ head: HEAD, dirty: '' }),
  assertPinned: () => HEAD, assertLiveChecks: () => ({}), ...over,
});
const failed = (r) => r.checks.filter((c) => !c.ok).map((c) => c.name);
const detail = (r, name) => r.checks.find((c) => c.name === name).detail;
const order = { toolHead: HEAD, config: { agents: { version: 'v1.0.0' } } };

test('Node has to be new enough for the sandbox flag', () => {
  for (const v of ['v22.13.0', 'v22.20.1', 'v23.5.0', 'v24.0.0', 'v24.19.0', 'v26.1.0']) assert.strictEqual(nodeProblem(v), null, v);
  for (const v of ['v18.20.0', 'v20.19.0', 'v21.7.0', 'v22.12.0', 'v23.4.0']) assert.match(nodeProblem(v), /too old/, v);
  for (const v of ['22.13.0', 'v22', '', undefined, 'latest']) assert.match(nodeProblem(v), /not readable/, String(v));
});

test('the "node" in PATH, which runs the guard, has to be the same Node', () => {
  const other = preflight({ toolRoot: TOOL_ROOT }, good({ pathNodeVersion: () => 'v18.0.0' }));
  assert.deepStrictEqual(failed(other), ['node']);
  assert.match(detail(other, 'node'), /in PATH is v18\.0\.0/);
  const missing = preflight({ toolRoot: TOOL_ROOT }, good({ pathNodeVersion: () => { throw new Error('node was not found in PATH'); } }));
  assert.deepStrictEqual(failed(missing), ['node']);
  assert.match(readNodeOnPath(), /^v\d+\.\d+\.\d+$/);
  assert.throws(() => readNodeOnPath(() => ({ status: 1, stderr: 'broken' })), /node --version/);
});

test('with everything in order, every check passes and is named', () => {
  const r = preflight({ toolRoot: TOOL_ROOT }, good());
  assert.ok(r.ok);
  assert.deepStrictEqual(r.checks.map((c) => c.name), NAMES);
  assert.deepStrictEqual(r.facts, { claudeVersion: '2.1.304', nodeVersion: 'v22.13.0', toolHead: HEAD });
  assert.match(detail(r, 'agent-system'), /no order/);
  assert.ok(preflight({ toolRoot: TOOL_ROOT, order }, good()).ok);
});

test('each missing thing fails its own check, and all of them are reported at once', () => {
  assert.deepStrictEqual(failed(preflight({ toolRoot: TOOL_ROOT }, good({ nodeVersion: 'v20.0.0' }))), ['node']);
  assert.deepStrictEqual(failed(preflight({ toolRoot: TOOL_ROOT }, good({ toolState: () => ({ head: HEAD, dirty: ' M hooks/guard.mjs' }) }))), ['agent-system']);
  const record = preflight({ toolRoot: TOOL_ROOT }, good({ assertLiveChecks: () => { throw new Error('no record of live checks'); } }));
  assert.deepStrictEqual(failed(record), ['live-checks']);
  assert.match(detail(record, 'live-checks'), /no record/);

  // Without a Claude Code version there is nothing to compare a record with: it is not waved through.
  let asked = 0;
  const noClaude = preflight({ toolRoot: TOOL_ROOT }, good({
    claudeVersion: () => { throw new Error('claude was not found in PATH'); }, assertLiveChecks: () => { asked += 1; },
  }));
  assert.deepStrictEqual(failed(noClaude), ['claude', 'live-checks']);
  assert.match(detail(noClaude, 'live-checks'), /not checked/);
  assert.strictEqual(asked, 0);

  const all = preflight({ toolRoot: TOOL_ROOT }, good({
    nodeVersion: 'v18.0.0', claudeVersion: () => { throw new Error('x'); }, toolState: () => { throw new Error('not a git repository'); },
  }));
  assert.ok(!all.ok);
  assert.deepStrictEqual(failed(all), NAMES);
});

test('for an order, the commit has to be the pinned one and the one the order was made for', () => {
  const unpinned = preflight({ toolRoot: TOOL_ROOT, order }, good({ assertPinned: () => { throw new Error('pinned version v1.0.0 does not exist in the agent system'); } }));
  assert.deepStrictEqual(failed(unpinned), ['agent-system', 'live-checks']);
  const other = preflight({ toolRoot: TOOL_ROOT, order }, good({ assertPinned: () => 'b'.repeat(40) }));
  assert.deepStrictEqual(failed(other), ['agent-system']);
  assert.match(detail(other, 'agent-system'), /not the version the order was made for/);
  let version = null;
  preflight({ toolRoot: TOOL_ROOT, order }, good({ assertPinned: (root, v) => { version = v; return HEAD; } }));
  assert.strictEqual(version, 'v1.0.0');
});

test('the record is compared with what preflight itself read, at the fixed place', (t) => {
  let asked = 0;
  let seen = null;
  preflight({ toolRoot: TOOL_ROOT }, good({
    claudeVersion: () => { asked += 1; return '2.1.304'; }, assertLiveChecks: (a) => { seen = a; },
  }));
  assert.strictEqual(seen.registryFile, REGISTRY_FILE);
  assert.strictEqual(seen.toolHead, HEAD);
  assert.strictEqual(seen.nodeVersion, 'v22.13.0');
  assert.strictEqual(seen.claudeVersion(), '2.1.304');
  assert.strictEqual(asked, 1, '"claude --version" is read once');

  // With the real gate: a record for these values passes, one for another Claude Code does not.
  const file = write(path.join(tempDir(t), 'live-checks.json'), {
    version: 1,
    entries: [{
      recordedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 864e5).toISOString(), recordedBy: 'person',
      claudeVersion: '2.1.304', nodeVersion: 'v22.13.0', toolHead: HEAD, results: Object.fromEntries(LIVE_CHECKS.map((n) => [n, 'PASS'])),
    }],
  });
  const real = good({ assertLiveChecks: undefined, live: { registryFile: file, isWritable: () => [] } });
  assert.ok(preflight({ toolRoot: TOOL_ROOT }, real).ok);
  const updated = preflight({ toolRoot: TOOL_ROOT }, { ...real, claudeVersion: () => '2.1.400' });
  assert.deepStrictEqual(failed(updated), ['live-checks']);
  assert.match(detail(updated, 'live-checks'), /Claude Code/);
});

test('isolation is its own check', () => {
  assert.ok(isolationCheck(TOOL_ROOT, { probeIsolation: () => ({ isolated: true, reasons: [] }) }).ok);
  const r = isolationCheck(TOOL_ROOT, { probeIsolation: () => ({ isolated: false, reasons: ['gh credentials are reachable', 'x'] }) });
  assert.ok(!r.ok);
  assert.match(r.detail, /gh credentials are reachable; x/);
  assert.ok(!isolationCheck(TOOL_ROOT, { probeIsolation: () => { throw new Error('probe broke'); } }).ok, 'a probe that fails is not a pass');
});

const fixture = (t) => {
  const p = makeProject(t);
  const github = fakeGitHub();
  const { title, body } = renderIssue(sampleTicket(), { projectId: 'fixture', commit: 'x', environment: 'local-test', evidence: [] });
  github.createIssue({ title, body, labels: [] });
  github.approve(1);
  return { p, order: orderFor(p, 'fix', { issue: '1' }, { github }) };
};

test('every run goes through the preflight, and a failure stops it before anything is built', (t) => {
  const { p, order: made } = fixture(t);
  const nothing = () => assert.ok(!fs.existsSync(path.join(p.agentWs, 'fixture')), 'nothing was built');
  const cases = [
    [{ nodeVersion: 'v20.0.0' }, /preflight failed[\s\S]*- node: .*too old/],
    [{ claudeVersion: () => { throw new Error('claude was not found in PATH'); } }, /- claude: claude was not found/],
    [{ assertPinned: () => { throw new Error('the agent system has local changes'); } }, /- agent-system: the agent system has local changes/],
    [{ assertLiveChecks: () => { throw new Error('no record of live checks'); } }, /- live-checks: no record/],
    [{ probeIsolation: () => ({ isolated: false, reasons: ['can publish'] }) }, /may not run agents: can publish/],
  ];
  for (const [deps, expected] of cases) {
    for (const extra of [{}, { dryRun: true }]) assert.throws(() => agentRun(p, made, extra, deps), expected);
    nothing();
  }
  assert.throws(() => agentRun(p, made, {}, { nodeVersion: 'v20.0.0', assertLiveChecks: () => { throw new Error('no record'); } }), /- node:[\s\S]*- live-checks: no record/);
  nothing();
  assert.ok(agentRun(p, made).ctx, 'and with everything in order the run is prepared');
});

test('an account that is not isolated is stopped before the order is read or anything else is asked', (t) => {
  const dir = tempDir(t);
  const none = path.join(dir, 'none');
  let asked = 0;
  const deps = testDeps({ probeIsolation: () => ({ isolated: false, reasons: ['can publish'] }), claudeVersion: () => { asked += 1; return '2.1.304'; } });
  assert.throws(() => prepareRun({ orderDir: none, workspace: path.join(dir, 'ws') }, deps), /may not run agents/);
  assert.strictEqual(asked, 0);
  // The manual separation check (D1) relies on this order: an isolated account gets as far as the order.
  assert.throws(() => prepareRun({ orderDir: none, workspace: path.join(dir, 'ws') }, testDeps()), /has no order\.json/);
});

test('preflight.mjs reports every check, starts nothing and takes no other record', (t) => {
  const script = path.join(TOOL_ROOT, 'scripts', 'preflight.mjs');
  const home = tempDir(t);
  // The probe inside must not reach the credentials of whoever runs the tests.
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, GH_CONFIG_DIR: path.join(home, 'gh'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: write(path.join(home, 'gitconfig'), ''),
  };
  for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'QA_RUN_CONTEXT']) delete env[key];
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' });

  const r = run();
  const lines = r.stdout.split(/\r?\n/).filter((l) => /^(OK {2}|FAIL) /.test(l));
  assert.deepStrictEqual(lines.map((l) => l.slice(5).split(':')[0]), ['isolation', ...NAMES], r.stdout + r.stderr);
  const failures = lines.filter((l) => l.startsWith('FAIL')).length;
  assert.strictEqual(r.status, failures ? 1 : 0);
  assert.match(r.stdout, failures ? /preflight failed: \d of 5 checks/ : /preflight passed; nothing was started/);

  assert.match(run('--registry', path.join(home, 'r.json')).stderr, /fixed place; it cannot be chosen/);
  assert.match(run('--order').stderr, /usage: preflight\.mjs/);
  const missing = run('--order', path.join(home, 'none'));
  assert.match(missing.stderr, /has no order\.json/);
  assert.strictEqual(missing.status, 1);
});
