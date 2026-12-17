// Regressions for the pre-client gates C-06 (secrets in the repository) and C-07 (origin).
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { git } from '../scripts/lib/git.mjs';
import { publishPr } from '../scripts/lib/publish-core.mjs';
import { makeProject, makeConfig, fakeGitHub, orderFor, write } from './helpers.mjs';

const prepare = (p, extra) => orderFor(p, 'qa', { dryRun: true, ...extra });

function commit(p, files) {
  for (const file of files) write(path.join(p.repo, file), 'fake-value-for-tests\n');
  git(p.repo, ['add', '-A', '-f']);
  git(p.repo, ['commit', '-m', 'add']);
}

test('C-06: a repository holding a sensitive file is refused before anything is created', async (t) => {
  for (const file of ['.env', 'config/.ENV.local', 'deploy/prod.env', 'certs/server.key', 'keys/id_ed25519', 'secrets/db.json']) {
    await t.test(file, (t2) => {
      const p = makeProject(t2);
      commit(p, [file]);
      assert.throws(() => prepare(p, { dryRun: false }), (e) => /sensitive file/.test(e.message) && e.message.includes(file));
      assert.ok(!fs.existsSync(path.join(p.workspace, 'orders')), 'no order was recorded');
      assert.deepStrictEqual(fs.readdirSync(p.exchange), [], 'nothing was handed to the agent account');
    });
  }
});

test('C-06: the template file is allowed, and only the commit under test counts', (t) => {
  const p = makeProject(t);
  commit(p, ['.env.example', 'src/environment.mjs']);
  assert.ok(prepare(p).dryRun);
  commit(p, ['.env']);
  const withSecret = git(p.repo, ['rev-parse', 'HEAD']).trim();
  git(p.repo, ['rm', '-q', '.env']);
  git(p.repo, ['commit', '-m', 'remove']);
  assert.ok(prepare(p).dryRun);
  assert.throws(() => prepare(p, { ref: withSecret }), /sensitive file/);
});

function onGitHub(t) {
  const p = makeProject(t);
  p.config = makeConfig({ repository: 'owner/fixture' });
  write(p.configFile, p.config);
  write(path.join(p.workspace, 'allowlist.json'), { repositories: ['owner/fixture'] });
  p.origin = (url) => git(p.repo, ['remote', 'set-url', 'origin', url]);
  p.origin('https://github.com/owner/fixture.git');
  return p;
}

const REFUSED = /origin of .* is not/;

test('C-07: only the exact github.com forms of the allowed repository are accepted', (t) => {
  const p = onGitHub(t);
  for (const url of [
    'https://github.com/owner/fixture', 'https://github.com/Owner/Fixture.git/', 'https://someone@github.com/owner/fixture.git',
    'git@github.com:owner/fixture.git', 'ssh://git@github.com/owner/fixture.git',
  ]) {
    p.origin(url);
    assert.ok(prepare(p).dryRun, url);
  }
  for (const url of [
    'https://notgithub.com/owner/fixture', 'https://evil.example/github.com/owner/fixture', 'https://github.com.evil.example/owner/fixture',
    'https://evil.example/@github.com/owner/fixture', 'https://github.com:444/owner/fixture', 'http://github.com/owner/fixture',
    'git@evilgithub.com:owner/fixture', 'ssh://git@evil.example/github.com/owner/fixture', 'https://github.com/owner/fixture/extra',
    'https://github.com/owner/other', p.root,
  ]) {
    p.origin(url);
    assert.throws(() => prepare(p), REFUSED, url);
  }
});

test('C-07: every address git would actually push to is checked', (t) => {
  for (const [key, value] of [
    ['remote.origin.pushurl', 'https://evil.example/owner/fixture'],
    ['url.https://evil.example/.pushInsteadOf', 'https://github.com/'],
    ['url.https://evil.example/.insteadOf', 'https://github.com/'],
  ]) {
    const p = onGitHub(t);
    git(p.repo, ['config', key, value]);
    assert.throws(() => prepare(p), REFUSED, key);
  }
  const p = onGitHub(t);
  git(p.repo, ['remote', 'set-url', '--add', 'origin', 'https://evil.example/owner/fixture']);
  assert.throws(() => prepare(p), REFUSED, 'second url');
  git(p.repo, ['remote', 'remove', 'origin']);
  assert.throws(() => prepare(p), /no origin/);
});

test('C-07: a local fixture may not point at a server', (t) => {
  const p = makeProject(t);
  assert.ok(prepare(p).dryRun);
  git(p.repo, ['remote', 'set-url', 'origin', 'https://github.com/owner/fixture.git']);
  assert.throws(() => prepare(p), REFUSED);
  git(p.repo, ['remote', 'remove', 'origin']);
  assert.ok(prepare(p).dryRun);
});

test('C-07: the publisher checks the address again before it pushes', (t) => {
  const p = onGitHub(t);
  p.origin(path.join(p.root, 'origin.git'));
  const run = { order: { repoDir: p.repo, config: p.config, issue: 1 } };
  const head = git(p.repo, ['rev-parse', 'HEAD']).trim();
  assert.throws(() => publishPr(run, fakeGitHub(), { head, branch: 'fix/1-x' }), REFUSED);
  assert.strictEqual(git(path.join(p.root, 'origin.git'), ['branch', '--list', 'fix/*']), '');
});
