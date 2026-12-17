// Disposable fixtures: a tiny product with one boundary bug, a workspace and a fake GitHub.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert';
import path from 'node:path';
import { execute } from '../scripts/agent-tool.mjs';
import * as publish from '../scripts/lib/publish-core.mjs';
import { git } from '../scripts/lib/git.mjs';
import { TOOL_ROOT } from '../scripts/lib/config.mjs';
import { toolState } from '../scripts/lib/integrity.mjs';
import { createOrder } from '../scripts/lib/order.mjs';
import { prepareRun, executeRun } from '../scripts/lib/launcher.mjs';

export const RULE = 'Orders of 50 or more ship free';
export const BUGGY = 'export const shippingFee = (total) => (total > 50 ? 0 : 7);\n';
export const FIXED = 'export const shippingFee = (total) => (total >= 50 ? 0 : 7);\n';
export const BASE_TEST = "import test from 'node:test';\nimport assert from 'node:assert';\nimport { shippingFee } from '../src/shipping.mjs';\ntest('large order ships free', () => assert.strictEqual(shippingFee(80), 0));\n";
export const BOUNDARY_TEST = "import test from 'node:test';\nimport assert from 'node:assert';\nimport { shippingFee } from '../src/shipping.mjs';\ntest('boundary 50', () => assert.strictEqual(shippingFee(50), 0));\n";
export const PROBE = "import assert from 'node:assert';\nconst { shippingFee } = await import(new URL('src/shipping.mjs', process.env.QA_WORKTREE_URL));\nassert.strictEqual(shippingFee(50), 0);\n";

export function tempDir(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'qa-agents-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text, null, 2));
  return file;
}

export function makeConfig(overrides = {}) {
  const config = JSON.parse(fs.readFileSync(path.join(TOOL_ROOT, 'templates', 'project-config.json'), 'utf8'));
  Object.assign(config, {
    projectId: 'fixture', repository: 'local/fixture', stack: 'node', agents: { version: 'v0.0.0' },
    environment: { name: 'local-test' }, approvers: ['owner'],
  }, overrides);
  return config;
}

export function makeProject(t) {
  const root = tempDir(t);
  const repo = path.join(root, 'repo');
  const origin = path.join(root, 'origin.git');
  const workspace = path.join(root, 'workspace'); // the owner's: orders, state, allowlist
  const exchange = path.join(root, 'exchange'); // what the agent account may read
  const agentWs = path.join(root, 'agent-workspace'); // what the agent account writes
  write(path.join(repo, 'src', 'shipping.mjs'), BUGGY);
  write(path.join(repo, 'tests', 'base.test.mjs'), BASE_TEST);
  write(path.join(repo, 'qa', 'business-rules.md'), `# Rules\n\n## R-12 — free shipping\n\n${RULE}\n`);
  write(path.join(repo, 'qa', 'ux-checklist.md'), '- **U-01** Every user action gets feedback.\n');
  write(path.join(repo, 'CLAUDE.md'), '# fixture\n');
  write(path.join(workspace, 'allowlist.json'), { repositories: ['local/fixture'] });
  const config = makeConfig();
  const configFile = write(path.join(root, 'project-config.json'), config);
  git(repo, ['init', '-b', 'main']);
  git(repo, ['config', 'user.name', 'fixture']);
  git(repo, ['config', 'user.email', 'fixture@localhost.invalid']);
  git(repo, ['config', 'core.autocrlf', 'false']);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-m', 'base']);
  git(root, ['init', '--bare', origin]);
  git(repo, ['remote', 'add', 'origin', origin]);
  git(repo, ['push', 'origin', 'main']);
  return { root, repo, origin, workspace, exchange, agentWs, config, configFile };
}

// The pin check is replaced in tests: the working copy of the system is being edited.
// The account running the tests holds credentials, so the isolation probe is replaced.
export const testDeps = (extra = {}) => ({
  assertPinned: () => toolState(TOOL_ROOT).head,
  toolState: () => ({ head: toolState(TOOL_ROOT).head, dirty: '' }),
  probeIsolation: () => ({ isolated: true, reasons: [] }),
  assertLiveChecks: () => ({}), // C-04 has its own tests (live-checks.test.mjs)
  claudeVersion: () => '2.1.304', // no test starts Claude Code, not even to ask its version
  ...extra,
});

export const orderFor = (p, role, extra = {}, deps = {}) =>
  createOrder({ role, configFile: p.configFile, repo: p.repo, workspace: p.workspace, exchange: p.exchange, ...extra }, testDeps(deps));

export const agentRun = (p, order, extra = {}, deps = {}) =>
  prepareRun({ orderDir: order.orderDir, workspace: p.agentWs, ...extra }, testDeps(deps));

export function fakeGitHub(seed = {}) {
  const state = { issues: new Map(), events: new Map(), comments: [], prs: new Map(), edited: new Map(), next: 1, ...seed };
  const api = {
    repository: 'local/fixture',
    state,
    issue: (n) => state.issues.get(Number(n)),
    events: (n) => state.events.get(Number(n)) || [],
    listIssues: (query = 'state=all') => [...state.issues.values()].filter((i) => {
      const label = query.match(/labels=([\w-]+)/)?.[1];
      return (!label || i.labels.includes(label)) && (!query.includes('state=open') || i.state === 'open');
    }),
    lastEditedAt: (n) => state.edited.get(Number(n)) || null,
    createIssue: ({ title, body, labels }) => {
      const issue = { number: state.next++, title, body, labels: [...labels], state: 'open' };
      state.issues.set(issue.number, issue);
      return issue;
    },
    comment: (n, body) => state.comments.push({ n: Number(n), body }),
    addLabels: (n, labels) => state.issues.get(Number(n)).labels.push(...labels),
    removeLabel: (n, label) => { const i = state.issues.get(Number(n)); i.labels = i.labels.filter((l) => l !== label); },
    createPr: (pr) => { const number = 100 + state.prs.size; state.prs.set(number, { number, ...pr }); return { number }; },
    pr: (n) => state.prs.get(Number(n)),
  };
  // What a person does on GitHub: label an issue.
  api.approve = (n, login = 'owner') => {
    state.issues.get(n).labels.push('agent-ready');
    state.events.set(n, [{ event: 'labeled', label: { name: 'agent-ready' }, actor: { login, type: 'User' }, created_at: '2026-01-02T00:00:00Z' }]);
  };
  return api;
}

export const sampleTicket = (extra = {}) => ({
  title: 'Ship free at exactly 50',
  reason: 'A customer at the boundary pays a fee they should not.',
  requiredBehavior: 'An order of 50 pays no shipping.',
  rule: { id: 'R-12', quote: RULE },
  doneWhen: ['shippingFee(50) returns 0'],
  doNot: ['Change the fee amount'],
  stopAndAsk: ['The rule and the code comments disagree'],
  change: 'Include 50 in the free-shipping range',
  severity: 'high',
  classification: 'verified',
  actual: 'shippingFee(50) returns 7',
  expected: 'shippingFee(50) returns 0',
  steps: ['Call shippingFee(50)'],
  evidence: ['E-001', 'E-002'],
  ...extra,
});

// The owner orders a run, the agent account runs it (`act` stands in for the model, and
// no GitHub is passed to that side at all), and the owner loads the result.
export function runRole(p, github, role, extra, act) {
  const order = orderFor(p, role, extra, { github });
  const deps = testDeps({ spawn: () => { act(plan.ctx); return { status: 0, stdout: '{"result":"ok","total_cost_usd":0,"num_turns":1}' }; } });
  const plan = agentRun(p, order, {}, deps);
  const result = executeRun(plan, deps);
  const run = publish.loadRun({ workspace: p.workspace, orderId: order.orderId, runDir: plan.ctx.runDir }, deps);
  return { ctx: plan.ctx, order, result, run };
}

export const inOutbox = (ctx, file, content) => write(path.join(ctx.outboxDir, file), content);
export const source = (ctx, text) => write(path.join(ctx.worktree, 'src', 'shipping.mjs'), text);

export function qaAct(tickets) {
  return (ctx) => {
    inOutbox(ctx, 'tests/boundary.mjs', PROBE);
    execute(ctx, 'probe', 'boundary');
    execute(ctx, 'probe', 'boundary');
    for (const [name, ticket] of Object.entries(tickets)) inOutbox(ctx, `tickets/${name}.json`, ticket);
    inOutbox(ctx, 'qa-report.md', '# report\n');
  };
}

export function fixAct(after = () => {}) {
  return (ctx) => {
    execute(ctx, 'run', 'test');
    write(path.join(ctx.worktree, 'tests', 'boundary.test.mjs'), BOUNDARY_TEST);
    assert.match(execute(ctx, 'run', 'test'), /exit 1/);
    assert.throws(() => execute(ctx, 'commit'), /commit-message|ENOENT/);
    inOutbox(ctx, 'commit-message.txt', 'Include 50 in free shipping\n\nFixes #1');
    assert.throws(() => execute(ctx, 'commit'), /has not passed/);
    source(ctx, FIXED);
    assert.match(execute(ctx, 'run', 'test'), /exit 0/);
    after(ctx);
    inOutbox(ctx, 'fix-report.json', {
      layer: 'server', rootCause: 'The comparison used greater than. The rule includes 50.',
      changed: ['comparison in shippingFee'], notChanged: ['fee amount'], limitations: [],
    });
    execute(ctx, 'commit');
  };
}
