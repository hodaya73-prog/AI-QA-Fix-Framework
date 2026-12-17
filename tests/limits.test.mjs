// L-20: what an agent hands over is bounded in size and in time before and while git works on
// it. L-25: none of it stays in the owner's clone unless a person publishes it.
import test from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { git, withTimeLimit } from '../scripts/lib/git.mjs';
import { checkBundle, BUNDLE_LIMITS } from '../scripts/lib/bundle.mjs';
import { checkDiff } from '../scripts/lib/diff-policy.mjs';
import * as publish from '../scripts/lib/publish-core.mjs';
import { makeProject, fakeGitHub, sampleTicket, testDeps, tempDir, write, makeConfig, runRole, qaAct, fixAct } from './helpers.mjs';

const ID = ['-c', 'user.name=x', '-c', 'user.email=x@x.invalid'];
const commit = (repo, tree, parent, message = 'x') => git(repo, [...ID, 'commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message]).trim();

function fixed(t, project = makeProject(t)) {
  const github = fakeGitHub();
  const qa = runRole(project, github, 'qa', {}, qaAct({ good: sampleTicket() }));
  publish.publishTickets(qa.run, github, publish.planTickets(qa.run, github));
  github.approve(1);
  return { p: project, github, fix: runRole(project, github, 'fix', { issue: '1' }, fixAct()) };
}
const reload = (p, fix) => publish.loadRun({ workspace: p.workspace, orderId: fix.order.orderId, runDir: fix.ctx.runDir }, testDeps());

// What a taken-over agent account can do: hand over any commit on top of the snapshot.
function handOver(fix, tree) {
  const repo = fix.ctx.repoDir;
  git(repo, ['update-ref', 'refs/qa-export/head', commit(repo, tree, fix.ctx.baseSha)]);
  const bundle = path.join(fix.ctx.runDir, 'export', 'result.bundle');
  fs.rmSync(bundle);
  git(repo, ['bundle', 'create', bundle, 'refs/qa-export/head', `^${fix.ctx.baseSha}`]);
}
const blobOf = (repo, content) => git(repo, ['hash-object', '-w', '--stdin'], { input: content }).trim();
const treeWith = (repo, base, ...lines) => git(repo, ['mktree'], {
  input: [...git(repo, ['ls-tree', base]).split('\n').filter(Boolean), ...lines].join('\n') + '\n',
}).trim();

// A repository with one large file, and a second commit that adds a line to it.
function twoCommits(t, size) {
  const repo = tempDir(t);
  git(repo, ['init', '-q', '-b', 'main']);
  git(repo, ['config', 'core.autocrlf', 'false']);
  let text = '';
  while (text.length < size) text += `${crypto.randomBytes(24).toString('hex')}\n`;
  const save = (message) => {
    git(repo, ['add', '-A']);
    git(repo, [...ID, 'commit', '-q', '-m', message]);
    return git(repo, ['rev-parse', 'HEAD']).trim();
  };
  write(path.join(repo, 'big.txt'), text);
  const base = save('base');
  write(path.join(repo, 'big.txt'), `${text}one more line\n`);
  write(path.join(repo, 'other.txt'), 'small\n');
  save('more');
  const bundle = (...refs) => {
    const file = path.join(repo, '..', `${path.basename(repo)}.bundle`);
    git(repo, ['bundle', 'create', file, ...refs]);
    const bytes = fs.readFileSync(file);
    fs.rmSync(file);
    return bytes;
  };
  return { repo, base, bundle };
}

// A bundle written by hand, for what git itself would never write.
const objectHeader = (type, size) => {
  const bytes = [(type << 4) | (size % 16)];
  for (let rest = Math.floor(size / 16); rest; rest = Math.floor(rest / 128)) {
    bytes[bytes.length - 1] |= 0x80;
    bytes.push(rest % 128);
  }
  return Buffer.from(bytes);
};
const blobEntry = (declared, content) => Buffer.concat([objectHeader(3, declared), zlib.deflateSync(content)]);
const handMade = (entries, { count = entries.length, refs = 1, signature = '# v2 git bundle\n', after = Buffer.alloc(0) } = {}) => {
  const head = Buffer.alloc(12);
  head.write('PACK');
  head.writeUInt32BE(2, 4);
  head.writeUInt32BE(count, 8);
  const lines = Array.from({ length: refs }, (_, i) => `${'a'.repeat(40)} refs/qa-export/r${i}\n`).join('');
  return Buffer.concat([Buffer.from(`${signature}${lines}\n`), head, ...entries, after, Buffer.alloc(20)]);
};

test('bundle limits: real bundles from git are read to their last byte, deltas included', (t) => {
  const { bundle, base } = twoCommits(t, 200_000);
  const full = checkBundle(bundle('main'));
  assert.strictEqual(full.objects, 7, 'two commits, two trees and three files');
  const thin = checkBundle(bundle('main', `^${base}`));
  assert.ok(thin.deltas >= 1, 'the changed file is stored as a delta against a file that is not in the bundle');
  assert.ok(thin.totalBytes > 200_000, 'a delta is charged by what it produces, not by its own size');
});

test('bundle limits: a small file that produces a huge one is refused, also through a delta', (t) => {
  const zeros = blobEntry(20_000_000, Buffer.alloc(20_000_000));
  assert.ok(zeros.length < 100_000, 'the point of the attack: small on disk');
  assert.throws(() => checkBundle(handMade([zeros])), /larger than/);

  const { bundle, base } = twoCommits(t, BUNDLE_LIMITS.objectBytes + 1000);
  const thin = bundle('main', `^${base}`);
  assert.ok(thin.length < 100_000);
  assert.throws(() => checkBundle(thin), /larger than/);
});

test('bundle limits: total size, object count, references and dishonest sizes', () => {
  const one = blobEntry(1000, Buffer.alloc(1000, 65));
  assert.deepStrictEqual(checkBundle(handMade([one])), { objects: 1, deltas: 0, totalBytes: 1000 }, 'control: the hand-made form is read');
  assert.throws(() => checkBundle(handMade([one, one, one]), { ...BUNDLE_LIMITS, totalBytes: 2500 }), /unpacks to more than 2500/);
  assert.throws(() => checkBundle(handMade([one, one]), { ...BUNDLE_LIMITS, objects: 1 }), /2 objects, limit 1/);
  assert.throws(() => checkBundle(handMade([one], { count: 4_000_000 })), /objects, limit/);
  assert.throws(() => checkBundle(handMade([one], { refs: 40 })), /more than 32 references/);
  // Declares less than it holds: never inflated past what it declared.
  assert.throws(() => checkBundle(handMade([blobEntry(5, Buffer.alloc(30_000_000))])), /does not unpack to the size/);
  assert.throws(() => checkBundle(handMade([blobEntry(2000, Buffer.alloc(1000))])), /does not unpack to the size/);
});

test('bundle limits: every object is inflated with what it declared as the ceiling', (t) => {
  const inflate = t.mock.method(zlib, 'inflateSync');
  checkBundle(handMade([blobEntry(1000, Buffer.alloc(1000)), blobEntry(0, Buffer.alloc(0))]));
  assert.deepStrictEqual(inflate.mock.calls.map((c) => c.arguments[1].maxOutputLength), [1000, 1]);
});

test('bundle limits: anything that is not exactly a version 2 bundle is refused', () => {
  const one = blobEntry(3, Buffer.from('abc'));
  assert.throws(() => checkBundle(Buffer.from('not a bundle')), /version 2 git bundle/);
  assert.throws(() => checkBundle(handMade([one], { signature: '# v3 git bundle\n' })), /version 2 git bundle/);
  assert.throws(() => checkBundle(Buffer.from('# v2 git bundle\nabc refs/x\n')), /header does not end/);
  assert.throws(() => checkBundle(Buffer.from('# v2 git bundle\n\nnothing')), /no pack/);
  assert.throws(() => checkBundle(handMade([one], { count: 2 })), /ends in the middle|does not unpack/);
  assert.throws(() => checkBundle(handMade([one], { after: Buffer.from('extra') })), /data after the last object/);
  assert.throws(() => checkBundle(handMade([objectHeader(5, 1)])), /unknown object type/);
});

test('publisher: a bundle over the limits is refused before git sees it', (t) => {
  const { p, github, fix } = fixed(t);
  const repo = fix.ctx.repoDir;
  const big = blobOf(repo, Buffer.alloc(BUNDLE_LIMITS.objectBytes + 1, 65));
  handOver(fix, treeWith(repo, 'refs/qa-export/head', `100644 blob ${big}\tbig.txt`));
  assert.ok(fs.statSync(path.join(fix.ctx.runDir, 'export', 'result.bundle')).size < 100_000);
  assert.throws(() => publish.planPr(reload(p, fix), github), /bundle is not acceptable: .*larger than/);
});

test('publisher: a tiny tree that takes for ever to walk is stopped by the time limit', (t) => {
  const { p, github, fix } = fixed(t);
  const repo = fix.ctx.repoDir;
  // Ten folders that are the same folder, nine levels deep: a billion folders, ten small objects.
  let deep = git(repo, ['mktree'], { input: '' }).trim();
  for (let level = 0; level < 9; level += 1) {
    deep = git(repo, ['mktree'], { input: Array.from({ length: 10 }, (_, i) => `040000 tree ${deep}\td${i}`).join('\n') + '\n' }).trim();
  }
  handOver(fix, treeWith(repo, 'refs/qa-export/head', `040000 tree ${deep}\tdeep`));
  const started = Date.now();
  assert.throws(() => publish.planPr(reload(p, fix), github, { timeLimitMs: 15_000 }), /time limit/);
  assert.ok(Date.now() - started < 90_000, 'it was stopped, not waited for');
});

test('publisher: planning leaves nothing in the owner clone, publishing adds no reference, and no folder stays behind', (t) => {
  const { p, github, fix } = fixed(t);
  const temp = tempDir(t);
  const before = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR };
  t.after(() => Object.entries(before).forEach(([k, v]) => (v === undefined ? delete process.env[k] : (process.env[k] = v))));
  Object.assign(process.env, { TEMP: temp, TMP: temp, TMPDIR: temp });

  const refs = () => git(p.repo, ['for-each-ref', '--format=%(refname) %(objectname)']);
  const objects = () => git(p.repo, ['count-objects', '-v']);
  const [refsBefore, objectsBefore] = [refs(), objects()];
  const has = (sha) => { try { git(p.repo, ['cat-file', '-e', sha]); return true; } catch { return false; } };

  const plan = publish.planPr(reload(p, fix), github);
  assert.strictEqual(refs(), refsBefore);
  assert.strictEqual(objects(), objectsBefore);
  assert.ok(!has(plan.head), 'the planned commit is not in the owner clone');
  assert.deepStrictEqual(fs.readdirSync(temp), [], 'nothing is left of the quarantine');

  publish.publishPr(reload(p, fix), github, plan);
  assert.strictEqual(git(p.origin, ['rev-parse', plan.branch]).trim(), plan.head);
  assert.doesNotMatch(refs(), /refs\/qa-(import|export|publish|base)/);
  assert.deepStrictEqual(fs.readdirSync(temp), []);
});

test('publisher: a refused result leaves nothing in the owner clone', (t) => {
  const { p, github, fix } = fixed(t);
  const repo = fix.ctx.repoDir;
  const secret = blobOf(repo, `export const k = "ghp_${'a'.repeat(30)}";\n`);
  handOver(fix, treeWith(repo, 'refs/qa-export/head', `100644 blob ${secret}\tkey.mjs`));
  const state = () => git(p.repo, ['for-each-ref']) + git(p.repo, ['count-objects', '-v']);
  const before = state();
  assert.throws(() => publish.planPr(reload(p, fix), github), /diff refused/);
  assert.strictEqual(state(), before);
});

test('publisher: a shallow owner clone in a folder with Hebrew and spaces still works', (t) => {
  const p = makeProject(t);
  write(path.join(p.repo, 'README.md'), 'second commit\n');
  git(p.repo, ['add', '-A']);
  git(p.repo, ['commit', '-q', '-m', 'second']);
  git(p.repo, ['push', '-q', 'origin', 'main']);
  const shallow = path.join(p.root, 'shallow cöpy wïth a space');
  git(p.root, ['clone', '-q', '--depth', '1', '--branch', 'main', pathToFileURL(p.origin).href, shallow]);
  git(shallow, ['config', 'core.autocrlf', 'false']);
  git(shallow, ['remote', 'set-url', 'origin', p.origin]);
  assert.strictEqual(git(shallow, ['rev-parse', '--is-shallow-repository']).trim(), 'true');

  const { github, fix } = fixed(t, { ...p, repo: shallow });
  const plan = publish.planPr(fix.run, github);
  publish.publishPr(fix.run, github, plan);
  assert.strictEqual(git(p.origin, ['rev-parse', plan.branch]).trim(), plan.head);
});

test('diff policy: with too many files it stops there, before looking at each one', (t) => {
  const repo = tempDir(t);
  git(repo, ['init', '-q', '-b', 'main']);
  const config = makeConfig();
  const base = commit(repo, git(repo, ['mktree'], { input: '' }).trim());
  const blob = blobOf(repo, `export const k = "ghp_${'a'.repeat(30)}";\n`);
  const lines = Array.from({ length: config.limits.maxChangedFiles + 1 }, (_, i) => `100644 blob ${blob}\tf${i}.mjs`);
  const head = commit(repo, git(repo, ['mktree'], { input: `${lines.join('\n')}\n` }).trim(), base);
  assert.deepStrictEqual(checkDiff(repo, base, head, config), [`${lines.length} files changed, limit ${config.limits.maxChangedFiles}`]);
});

test('git: the time limit covers all calls inside it and ends with it', (t) => {
  const repo = tempDir(t);
  git(repo, ['init', '-q']);
  withTimeLimit(-1, () => assert.throws(() => git(repo, ['status']), /time limit/));
  // An inner limit cannot extend an outer one.
  withTimeLimit(-1, () => withTimeLimit(60_000, () => assert.throws(() => git(repo, ['status']), /time limit/)));
  assert.strictEqual(typeof git(repo, ['status']), 'string');
});
