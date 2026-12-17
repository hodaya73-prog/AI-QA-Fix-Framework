// Everything an agent produces is untrusted input. These tests play an agent account that
// has been taken over: it can write anything in its own folders and in the run folder.
// Each attack is aimed at the owner's side (the publisher), which holds the credentials.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { git } from '../scripts/lib/git.mjs';
import { TOOL_ROOT } from '../scripts/lib/config.mjs';
import { neutralise } from '../scripts/lib/redact.mjs';
import { checkDiff } from '../scripts/lib/diff-policy.mjs';
import * as publish from '../scripts/lib/publish-core.mjs';
import { execute } from '../scripts/agent-tool.mjs';
import { openRun } from '../scripts/lib/untrusted.mjs';
import { makeProject, fakeGitHub, sampleTicket, orderFor, testDeps, write, tempDir, runRole, qaAct, fixAct, inOutbox } from './helpers.mjs';

function fixed(t) {
  const p = makeProject(t);
  const github = fakeGitHub();
  const qa = runRole(p, github, 'qa', {}, qaAct({ good: sampleTicket() }));
  publish.publishTickets(qa.run, github, publish.planTickets(qa.run, github));
  github.approve(1);
  return { p, github, fix: runRole(p, github, 'fix', { issue: '1' }, fixAct()) };
}

// A taken-over agent account rewrites the commit it hands over.
function forge(fix, edit) {
  const repo = fix.ctx.repoDir;
  const env = { GIT_INDEX_FILE: path.join(fix.ctx.stateDir, 'forge-index') };
  const real = git(repo, ['rev-parse', 'refs/qa-export/head']).trim();
  git(repo, ['read-tree', real], { env });
  edit({ add: (mode, file, content) => {
    const blob = git(repo, ['hash-object', '-w', '--stdin'], { input: content }).trim();
    git(repo, ['update-index', '--add', '--cacheinfo', `${mode},${blob},${file}`], { env });
  }, parent: real });
  const tree = git(repo, ['write-tree'], { env }).trim();
  const forged = git(repo, ['-c', 'user.name=x', '-c', 'user.email=x@x.invalid', 'commit-tree', tree, '-p', fix.ctx.baseSha, '-m', 'forged']).trim();
  git(repo, ['update-ref', 'refs/qa-export/head', forged]);
  const bundle = path.join(fix.ctx.runDir, 'export', 'result.bundle');
  fs.rmSync(bundle);
  const refs = git(repo, ['for-each-ref', '--format=%(refname)', 'refs/qa-export']).split('\n').filter(Boolean);
  git(repo, ['bundle', 'create', bundle, ...refs, `^${fix.ctx.baseSha}`]);
  return forged;
}
const reload = (p, fix) => publish.loadRun({ workspace: p.workspace, orderId: fix.order.orderId, runDir: fix.ctx.runDir }, testDeps());

test('a changed commit from the agent account is refused: links, secrets, extra commits, hidden code', (t) => {
  const cases = [
    ['symbolic link', (f) => f.add('120000', 'src/link', '../../outside'), /symbolic link|link or submodule/],
    ['secret file', (f) => f.add('100644', 'src/.env', 'A=1\n'), /sensitive/],
    ['binary file', (f) => f.add('100644', 'src/blob.bin', Buffer.alloc(300000, 0)), /binary|larger than/],
    ['skip hidden behind ++', (f) => f.add('100644', 'tests/more.test.mjs', "let n = 0;\n++n; test.skip('x', () => {});\n"), /skipped or narrowed/],
    ['direction override', (f) => f.add('100644', 'src/rtl.mjs', 'export const x = 1; // ‮evil\n'), /hidden or direction/],
    ['a secret', (f) => f.add('100644', 'src/key.mjs', `export const k = "ghp_${'a'.repeat(30)}";\n`), /possible secret/],
    ['a new parent', (f) => f.add('100644', 'src/new.mjs', 'export {};\n'), /expected one commit/],
  ];
  for (const [name, edit, expected] of cases) {
    const { p, github, fix } = fixed(t);
    // the last case replaces the parent with the real head, which is two commits deep
    forge(fix, (f) => edit(f));
    if (name === 'a new parent') {
      const repo = fix.ctx.repoDir;
      const forged = git(repo, ['rev-parse', 'refs/qa-export/head']).trim();
      const tree = git(repo, ['rev-parse', `${forged}^{tree}`]).trim();
      const deeper = git(repo, ['-c', 'user.name=x', '-c', 'user.email=x@x.invalid', 'commit-tree', tree, '-p', forged, '-m', 'second']).trim();
      git(repo, ['update-ref', 'refs/qa-export/head', deeper]);
      const bundle = path.join(fix.ctx.runDir, 'export', 'result.bundle');
      fs.rmSync(bundle);
      git(repo, ['bundle', 'create', bundle, 'refs/qa-export/head', `^${fix.ctx.baseSha}`]);
    }
    assert.throws(() => publish.planPr(reload(p, fix), github), expected, name);
  }
});

test('a tree with a .git entry is rejected by git itself when the work is imported', (t) => {
  const { p, github, fix } = fixed(t);
  const repo = fix.ctx.repoDir;
  const blob = git(repo, ['hash-object', '-w', '--stdin'], { input: 'x' }).trim();
  const tree = git(repo, ['mktree'], { input: `100644 blob ${blob}\t.git\n100644 blob ${blob}\tok.txt\n` }).trim();
  const sha = git(repo, ['-c', 'user.name=x', '-c', 'user.email=x@x.invalid', 'commit-tree', tree, '-p', fix.ctx.baseSha, '-m', 'x']).trim();
  git(repo, ['update-ref', 'refs/qa-export/head', sha]);
  const bundle = path.join(fix.ctx.runDir, 'export', 'result.bundle');
  fs.rmSync(bundle);
  git(repo, ['bundle', 'create', bundle, 'refs/qa-export/head', `^${fix.ctx.baseSha}`]);
  assert.throws(() => publish.planPr(reload(p, fix), github), /fsck|hasDotgit|\.git/);
});

test('forged evidence cannot make a failing fix look tested', (t) => {
  const { p, github, fix } = fixed(t);
  const dir = fix.ctx.evidenceDir;
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ ...record, tree: 'a'.repeat(40) }));
  }
  assert.throws(() => publish.planPr(reload(p, fix), github), /did not pass/);

  fs.writeFileSync(path.join(dir, 'E-001.json'), JSON.stringify({ id: 'E-001', kind: 'command', name: 'test', exitCode: -1, commit: 'x', tree: 'y', output: '' }));
  assert.throws(() => reload(p, fix), /evidence\/E-001\.json/);
  fs.writeFileSync(path.join(dir, 'E-001.json'), JSON.stringify({ id: 'E-009', kind: 'command', name: 'test', exitCode: 0, commit: 'a'.repeat(40), tree: 'a'.repeat(40), output: '' }));
  assert.throws(() => reload(p, fix), /another id/);
});

test('nothing in the run folder can point the publisher at another file', (t) => {
  const p = makeProject(t);
  const github = fakeGitHub();
  const outside = path.join(p.root, 'owner-private');
  write(path.join(outside, 'x.json'), sampleTicket({ classification: 'suspicion', evidence: [], actual: 'OWNER-PRIVATE-DATA-123' }));

  // A junction in place of the tickets folder.
  const qa = runRole(p, github, 'qa', {}, (ctx) => {
    fs.rmdirSync(path.join(ctx.outboxDir, 'tickets'));
    fs.symlinkSync(outside, path.join(ctx.outboxDir, 'tickets'), 'junction');
  });
  assert.throws(() => publish.planTickets(qa.run, github), /link/);

  // A hard link to a file of the owner, and a file that is far too large.
  const ok = runRole(p, github, 'qa', {}, (ctx) => {
    fs.linkSync(path.join(outside, 'x.json'), path.join(ctx.outboxDir, 'tickets', 'linked.json'));
    write(path.join(ctx.outboxDir, 'tickets', 'huge.json'), { pad: 'x'.repeat(200000) });
    write(path.join(ctx.outboxDir, 'tickets', 'bad name!.json'), {});
  });
  const plan = publish.planTickets(ok.run, github);
  const byFile = Object.fromEntries(plan.map((i) => [i.file, i.errors.join()]));
  assert.match(byFile['linked.json'], /hard link/);
  assert.match(byFile['huge.json'], /larger than/);
  assert.match(byFile['(invalid name)'], /unsafe file name/);
  assert.doesNotMatch(JSON.stringify(plan), /OWNER-PRIVATE-DATA-123/);

  // Too many files.
  const many = runRole(p, github, 'qa', {}, (ctx) => {
    for (let i = 0; i < 25; i += 1) write(path.join(ctx.outboxDir, 'tickets', `t${i}.json`), {});
  });
  assert.throws(() => publish.planTickets(many.run, github), /more than 20/);

  // The run folder itself may not be, or contain, a folder of the owner.
  const deps = testDeps();
  assert.throws(() => publish.loadRun({ workspace: p.workspace, orderId: ok.order.orderId, runDir: p.repo }, deps), /overlaps/);
  assert.throws(() => publish.loadRun({ workspace: p.workspace, orderId: ok.order.orderId, runDir: p.root }, deps), /overlaps/);
  assert.throws(() => publish.loadRun({ workspace: p.workspace, orderId: many.order.orderId, runDir: ok.ctx.runDir }, deps), /not a finished run of this order/);
  assert.throws(() => publish.loadRun({ workspace: p.workspace, orderId: '../../x', runDir: ok.ctx.runDir }, deps), /invalid order id/);
});

test('the publisher needs nothing from run.json, and never runs git inside the agent repository', (t) => {
  const { p, github, fix } = fixed(t);
  fs.rmSync(path.join(fix.ctx.runDir, 'run.json'));
  // Planted in the agent's repository: run by any plain `git status` there.
  const marker = path.join(p.root, 'ran-as-publisher.txt');
  const planted = `node -e "require('fs').writeFileSync(process.argv[1],'x')" "${marker.replaceAll('\\', '/')}"`;
  for (const [key, value] of [['core.fsmonitor', planted], ['core.sshCommand', planted], ['credential.helper', `!${planted}`], ['core.pager', planted]]) {
    git(fix.ctx.repoDir, [key === 'core.fsmonitor' ? '-c' : '-c', 'core.hooksPath=x', 'config', key, value]);
  }
  write(path.join(fix.ctx.repoDir, 'hooks', 'pre-push'), `#!/bin/sh\necho x > "${marker}"\n`);

  const plan = publish.planPr(reload(p, fix), github);
  publish.publishPr(reload(p, fix), github, plan);
  assert.ok(!fs.existsSync(marker), 'nothing from the agent repository ran in the owner account');
  // Control: the same planted config does run when git is used inside that repository.
  spawnSync('git', ['status'], { cwd: fix.ctx.repoDir, windowsHide: true });
  assert.ok(fs.existsSync(marker), 'the plant works, so the check above means something');
});

test('the order that was approved is the one that is published', (t) => {
  const { p, github, fix } = fixed(t);
  const issue = github.issue(1);
  issue.body = issue.body.replaceAll('Ship free at exactly 50', 'Delete the shipping fee entirely');
  assert.throws(() => publish.planPr(reload(p, fix), github), /ticket changed after the fix was ordered/);

  // The agent account may edit its copy of the order; the owner's record is separate.
  const { p: q, github: g2, fix: f2 } = fixed(t);
  const copy = path.join(q.exchange, f2.order.orderId, 'order.json');
  write(copy, { ...JSON.parse(fs.readFileSync(copy, 'utf8')), issue: 99, role: 'verify' });
  assert.ok(publish.planPr(reload(q, f2), g2).head);
});

test('text from an agent cannot hide, link, ping, load or close anything', (t) => {
  const p = makeProject(t);
  const github = fakeGitHub();
  const qa = runRole(p, github, 'qa', {}, (ctx) => {
    inOutbox(ctx, 'tickets/hostile.json', sampleTicket({
      classification: 'suspicion', evidence: [], title: 'A suspicious thing in the shipping code',
      actual: 'x \u001b[2J\u001b[1;1H fake ‮evil‬ ![t](https://evil.example/p.png?d=1) <img src=x> <details> @bob fixes #12 closes owner/repo#7 #34\n~~~\nhidden',
    }));
  });
  const [item] = publish.planTickets(qa.run, github);
  assert.deepStrictEqual(item.errors, []);
  const out = `${item.issue.title}\n${item.issue.body}`;
  assert.doesNotMatch(out, /[\u001b‪-‮⁦-⁩]/);
  assert.doesNotMatch(out, /!\[|<img|<details|(^|\s)@bob|fixes #12|closes owner|#34|~~~/);
});

test('neutralising does not damage ordinary text', () => {
  assert.strictEqual(neutralise('shippingFee(50) returns 0 <= 50'), 'shippingFee(50) returns 0 <= 50');
  assert.match(neutralise('a < b and 3 > 2'), /a < b and 3 > 2/);
  assert.strictEqual(neutralise('line one\r\nline two'), 'line one\nline two');
});

test('the diff policy treats the diff as data', (t) => {
  const root = tempDir(t);
  const repo = path.join(root, 'r');
  write(path.join(repo, 'src', 'a.mjs'), 'export const a = 1;\n');
  write(path.join(repo, 'tests', 't.test.mjs'), 'export {};\n');
  git(repo, ['init', '-b', 'main']);
  git(repo, ['config', 'user.name', 'x']);
  git(repo, ['config', 'user.email', 'x@x.invalid']);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-m', 'base']);
  const base = git(repo, ['rev-parse', 'HEAD']).trim();
  const config = { paths: { editable: ['src/', 'tests/'], tests: ['tests/'], protected: [] }, rules: { businessRules: 'qa/b.md', uxChecklist: 'qa/u.md' }, limits: { maxChangedFiles: 8, maxChangedLines: 250 } };
  const check = (files) => {
    for (const [name, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
      fs.writeFileSync(path.join(repo, name), content);
    }
    git(repo, ['add', '-A']);
    const tree = git(repo, ['write-tree']).trim();
    git(repo, ['reset', '-q']);
    for (const name of Object.keys(files)) fs.rmSync(path.join(repo, name), { force: true });
    return checkDiff(repo, base, tree, config).join('; ');
  };
  assert.match(check({ 'tests/x.test.mjs': "++n; test.skip('x', () => {});\n" }), /skipped or narrowed/);
  assert.match(check({ 'src/b.bin': Buffer.alloc(100, 0) }), /binary/);
  assert.match(check({ 'src/.env': 'A=1\n' }), /sensitive/);
  assert.match(check({ 'src/b.mjs': 'a‮b\n' }), /hidden or direction/);
  assert.match(check({ 'src/‮file.mjs': 'x\n' }), /hidden characters in a file name/);
  assert.strictEqual(check({ 'src/b.mjs': 'export const b = 2;\n' }), '');
  // A file name with glob characters is only a file name: without literal pathspecs the
  // patch of "a[b].mjs" would be empty and the secret in it would not be seen.
  assert.match(check({ 'src/a[b].mjs': `export const k = "ghp_${'a'.repeat(30)}";\n` }), /possible secret/);
});

test('the agent side has no way to reach GitHub, and the separation is a property of the code', () => {
  const entries = ['scripts/run-agent.mjs', 'scripts/agent-tool.mjs', 'hooks/guard.mjs', 'scripts/lib/launcher.mjs'];
  const seen = new Set();
  const visit = (file) => {
    const full = path.join(TOOL_ROOT, file);
    if (seen.has(full)) return;
    seen.add(full);
    const source = fs.readFileSync(full, 'utf8');
    for (const [, spec] of source.matchAll(/(?:from|import\()\s*['"](\.[^'"]+)['"]/g)) visit(path.relative(TOOL_ROOT, path.resolve(path.dirname(full), spec)));
  };
  entries.forEach(visit);
  const names = [...seen].map((f) => path.basename(f));
  for (const forbidden of ['github.mjs', 'publish-core.mjs', 'order.mjs', 'untrusted.mjs', 'ticket.mjs']) {
    assert.ok(!names.includes(forbidden), `${forbidden} is reachable from the agent side`);
  }
  // Only the isolation probe may even name gh, and it does so to check that it is NOT usable.
  for (const file of [...seen].filter((f) => !f.endsWith('isolation.mjs'))) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /['"]gh['"]|findProgram\('gh'\)/, file);
  // And the owner side may not be started by an agent.
  for (const script of ['order.mjs', 'publish.mjs']) {
    const r = spawnSync(process.execPath, [path.join(TOOL_ROOT, 'scripts', script), 'qa'], { env: { ...process.env, QA_RUN_CONTEXT: 'x' }, encoding: 'utf8' });
    assert.match(r.stderr, /may not/);
  }
});

test('an order folder carries no history and no credentials', (t) => {
  const p = makeProject(t);
  write(path.join(p.repo, 'src', 'old.mjs'), 'export const SECRETLIKE = "from-history";\n');
  git(p.repo, ['add', '-A']);
  git(p.repo, ['commit', '-m', 'old']);
  git(p.repo, ['rm', '-q', 'src/old.mjs']);
  git(p.repo, ['commit', '-m', 'removed']);
  const order = orderFor(p, 'qa');
  const bundle = fs.readFileSync(path.join(order.orderDir, 'source.bundle'));
  assert.ok(bundle.length < 20000);
  const plan = testDeps();
  const repo = path.join(tempDir(t), 'check');
  git(path.dirname(repo), ['init', '-q', repo]);
  git(repo, ['fetch', '-q', path.join(order.orderDir, 'source.bundle'), `refs/qa-order/${order.orderId}:refs/heads/base`]);
  assert.strictEqual(git(repo, ['rev-list', '--count', 'base']).trim(), '1');
  assert.strictEqual(git(repo, ['log', '--all', '-S', 'from-history', '--oneline']).trim(), '');
  const text = fs.readdirSync(order.orderDir).map((f) => (f.endsWith('.json') ? fs.readFileSync(path.join(order.orderDir, f), 'utf8') : '')).join('');
  assert.doesNotMatch(text, /repoDir|ghp_|gho_|Bearer/);
  assert.ok(plan);
});

// ---- Final Security Review of PR #4: findings and the residual risk, as executable checks ----

test('review: the run folder itself cannot be swapped for a link after it was opened', (t) => {
  const root = tempDir(t);
  const run = path.join(root, 'run');
  const elsewhere = path.join(root, 'elsewhere');
  write(path.join(run, 'result.json'), { orderId: 'x' });
  write(path.join(elsewhere, 'result.json'), { orderId: 'from-somewhere-else' });
  const files = openRun(run);
  assert.deepStrictEqual(files.json('result.json'), { orderId: 'x' });
  fs.renameSync(run, path.join(root, 'moved'));
  fs.symlinkSync(elsewhere, run, 'junction');
  assert.throws(() => files.json('result.json'), /link/);
  assert.throws(() => files.text('result.json'), /link/);
});

test('review: a file swapped for a link, or for another file, while it is read is refused', (t) => {
  const root = tempDir(t);
  const run = path.join(root, 'run');
  const outside = path.join(root, 'outside.json');
  // A folder is swapped for a junction (file symbolic links need a privilege this account lacks).
  write(path.join(run, 'sub', 'a.json'), { v: 1 });
  write(path.join(root, 'other', 'a.json'), { v: 'OTHER FOLDER' });
  write(outside, { v: 'OUTSIDE' });
  const files = openRun(run);
  const realOpen = fs.openSync;
  fs.openSync = (file, ...rest) => {
    if (String(file).endsWith(path.join('sub', 'a.json'))) {
      fs.rmSync(path.join(run, 'sub'), { recursive: true });
      fs.symlinkSync(path.join(root, 'other'), path.join(run, 'sub'), 'junction');
    }
    return realOpen(file, ...rest);
  };
  try {
    assert.throws(() => files.json('sub/a.json'), /link|changed while/);
  } finally {
    fs.openSync = realOpen;
  }
  write(path.join(run, 'b.json'), { v: 2 });
  fs.openSync = (file, ...rest) => {
    if (String(file).endsWith('b.json')) { fs.rmSync(file); fs.linkSync(outside, file); }
    return realOpen(file, ...rest);
  };
  try {
    assert.throws(() => files.json('b.json'), /hard link|changed while/);
  } finally {
    fs.openSync = realOpen;
  }
});

test('review: device names and odd names are never opened', (t) => {
  const run = path.join(tempDir(t), 'run');
  write(path.join(run, 'x.json'), {});
  const files = openRun(run);
  for (const name of ['CON', 'nul.json', 'COM1', 'lpt2.txt', 'aux.', 'name ', 'a:b', '..', '']) {
    assert.throws(() => files.read(name), /unsafe path/, name);
  }
});

test('review: a file name cannot rewrite the pull request text', (t) => {
  const p = makeProject(t);
  const github = fakeGitHub();
  const qa = runRole(p, github, 'qa', {}, qaAct({ good: sampleTicket() }));
  publish.publishTickets(qa.run, github, publish.planTickets(qa.run, github));
  github.approve(1);
  const nasty = 'a` @victim fixes #7 ![x](y) `b.mjs';
  const fix = runRole(p, github, 'fix', { issue: '1' }, fixAct((ctx) => {
    write(path.join(ctx.worktree, 'src', nasty), 'export const x = 1;\n');
    execute(ctx, 'run', 'test');
  }));
  const plan = publish.planPr(fix.run, github);
  assert.match(plan.body, /a' /, 'the file is listed');
  assert.doesNotMatch(plan.body, /(^|[\s`])@victim|fixes #7|!\[x\]/);
});

test('review: the approval is checked again after the person said yes', (t) => {
  const { p, github, fix } = fixed(t);
  const plan = publish.planPr(reload(p, fix), github);
  github.issue(1).body = github.issue(1).body.replaceAll('Ship free at exactly 50', 'Delete everything');
  assert.throws(() => publish.publishPr(reload(p, fix), github, plan), /ticket changed/);
  assert.strictEqual(github.state.prs.size, 0, 'no pull request was opened');
  assert.throws(() => git(p.origin, ['rev-parse', plan.branch]), /./, 'nothing was pushed');
});

// Evidence is produced in the agent account, so a taken-over account can write any evidence.
// This test pins what the system does about it: it cannot tell, and it says so everywhere.
test('residual risk: forged evidence is accepted by the checks, and every output says it is unverified', (t) => {
  const { p, github, fix } = fixed(t);
  const forged = forge(fix, (f) => f.add('100644', 'src/extra.mjs', 'export const extra = 1;\n'));
  const tree = git(fix.ctx.repoDir, ['rev-parse', `${forged}^{tree}`]).trim();
  fs.writeFileSync(path.join(fix.ctx.evidenceDir, 'E-099.json'), JSON.stringify({
    id: 'E-099', kind: 'command', name: 'test', exitCode: 0, commit: fix.ctx.baseSha, tree, output: 'tests 3 pass 3',
  }));
  const report = path.join(fix.ctx.outboxDir, 'fix-report.json');
  fs.writeFileSync(report, JSON.stringify({ ...JSON.parse(fs.readFileSync(report, 'utf8')), tddException: 'forged on purpose' }));
  const plan = publish.planPr(reload(p, fix), github);
  assert.match(plan.body, /not independently verified/);
  assert.match(plan.fixReport, /not independently verified/);

  const verify = runRole(p, github, 'verify', { issue: '1', ref: 'main' }, (ctx) => {
    for (const name of fs.readdirSync(ctx.evidenceDir)) fs.rmSync(path.join(ctx.evidenceDir, name));
    fs.writeFileSync(path.join(ctx.evidenceDir, 'E-001.json'), JSON.stringify({
      id: 'E-001', kind: 'command', name: 'test', exitCode: 0, commit: ctx.baseSha, tree: 'a'.repeat(40), output: 'forged',
    }));
    inOutbox(ctx, 'verdict.json', { result: 'pass', criteria: [{ text: 'shippingFee(50) returns 0', result: 'pass', evidence: ['E-001'] }] });
  });
  github.state.prs.set(7, { head: { sha: verify.order.baseSha }, merged: false });
  const verdict = publish.planVerdict(verify.run, github, { pr: 7 });
  assert.match(verdict.body, /not independently verified/);
});
