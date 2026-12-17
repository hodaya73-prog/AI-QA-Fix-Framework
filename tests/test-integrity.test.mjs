// C-03: an agent must not make a test pass by weakening it. These tests play an agent (or a
// person's careless edit) that changes an existing test, adds a test that cannot fail, or
// changes how the tests are run.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { git } from '../scripts/lib/git.mjs';
import { checkDiff } from '../scripts/lib/diff-policy.mjs';
import { checkConfig } from '../scripts/lib/config.mjs';
import { makeConfig, tempDir, write } from './helpers.mjs';

const BASE = "import test from 'node:test';\nimport assert from 'node:assert';\ntest('a', () => assert.strictEqual(1, 1));\n";

function fixture(t, paths = {}) {
  const root = tempDir(t);
  const repo = path.join(root, 'r');
  write(path.join(repo, 'src', 'a.mjs'), 'export const a = 1;\n');
  write(path.join(repo, 'tests', 'existing.test.mjs'), BASE);
  write(path.join(repo, 'package.json'), '{ "scripts": { "test": "node --test" } }\n');
  git(repo, ['init', '-b', 'main']);
  git(repo, ['config', 'user.name', 'x']);
  git(repo, ['config', 'user.email', 'x@x.invalid']);
  git(repo, ['config', 'core.autocrlf', 'false']);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-m', 'base']);
  const base = git(repo, ['rev-parse', 'HEAD']).trim();
  const config = {
    paths: { editable: ['src/', 'tests/', 'package.json', 'ci/'], tests: ['tests/'], protected: [], ...paths },
    rules: { businessRules: 'qa/b.md', uxChecklist: 'qa/u.md' }, limits: { maxChangedFiles: 8, maxChangedLines: 250 },
  };
  // Returns the problems the diff policy finds for a change made on top of the base commit.
  return (files, options) => {
    for (const [name, content] of Object.entries(files)) write(path.join(repo, name), content);
    git(repo, ['add', '-A']);
    const tree = git(repo, ['write-tree']).trim();
    git(repo, ['reset', '-q', '--hard', base]);
    git(repo, ['clean', '-fdq']);
    return checkDiff(repo, base, tree, config, options).join('; ');
  };
}

test('any change to an existing test file needs a person, also when lines are only added', (t) => {
  const check = fixture(t);
  assert.match(check({ 'tests/existing.test.mjs': `${BASE}test('b', () => assert.ok(true === true));\n` }), /existing test file changed.*a person has to approve/);
  assert.match(check({ 'tests/existing.test.mjs': BASE.replace('(1, 1)', '(1, 2)') }), /a person has to approve/);
  // With a person's approval an addition passes, and a new test file never needs it.
  assert.strictEqual(check({ 'tests/existing.test.mjs': `${BASE}test('b', () => assert.strictEqual(2, 2));\n` }, { allowTestChanges: true }), '');
  assert.strictEqual(check({ 'tests/new.test.mjs': BASE.replace("'a'", "'regression'") }), '');
});

test('a test that exits early, returns early or cannot fail is refused', (t) => {
  const check = fixture(t);
  const wrap = (body) => `import test from 'node:test';\ntest('x', () => {\n${body}\n});\n`;
  const cases = [
    ['process.exit(0);', /exits the test process/],
    ['  process.exit( 0 )', /exits the test process/],
    ['sys.exit(0)', /exits the test process/],
    ['  return;', /returns early/],
    ['  if (process.env.CI) return;', /returns early/],
    ['assert(true);', /cannot fail/],
    ['expect(true).toBe(true);', /cannot fail/],
    ['assert True', /cannot fail/],
    ["it('x', () => {});", /empty test/],
    ["test('x', async () => { });", /empty test/],
    ["xit('x', () => {});", /skipped or narrowed/],
    ['@pytest.mark.skip', /skipped or narrowed/],
    ["fit('only this', () => {});", /skipped or narrowed/],
    ["test.skip('x', () => {});", /skipped or narrowed/],
  ];
  for (const [body, expected] of cases) {
    assert.match(check({ 'tests/new.test.mjs': wrap(body) }), expected, body);
  }
  // A person who read the diff may allow the pattern; the skip rule has no override.
  assert.strictEqual(check({ 'tests/new.test.mjs': wrap('process.exit(0);') }, { allowTestChanges: true }), '');
  assert.match(check({ 'tests/new.test.mjs': wrap("test.skip('x', () => {});") }, { allowTestChanges: true }), /skipped or narrowed/);
  // Code that is not a test may exit or return early.
  assert.strictEqual(check({ 'src/b.mjs': 'export function f(x) {\n  if (!x) return;\n  process.exit(0);\n}\n' }), '');
});

test('an agent can never get these patterns through, even where a person may approve changed tests', (t) => {
  const check = fixture(t);
  const file = { 'tests/new.test.mjs': "import test from 'node:test';\ntest('x', () => {\n  process.exit(0);\n});\n" };
  assert.match(check(file, { allowTestChanges: true, strict: true }), /exits the test process/);
  // An agent may not change an existing test at all, not even by adding lines, and not even
  // if the caller also says changes are allowed: the flag is for a person, never for an agent.
  for (const content of [`${BASE}\n`, `return;\n${BASE}`, BASE.replace('1, 1', '1, 2')]) {
    assert.match(check({ 'tests/existing.test.mjs': content }, { allowTestChanges: true, strict: true }), /agents may not change an existing test/);
    assert.match(check({ 'tests/existing.test.mjs': content }, { strict: true }), /agents may not change an existing test/);
  }
  assert.strictEqual(check({ 'tests/new.test.mjs': BASE.replace("'a'", "'regression'") }, { strict: true }), '', 'a new test file is what an agent is meant to add');
});

test('a change to how tests are run needs a person, and an agent may not make it', (t) => {
  const changes = {
    'package.json': '{ "scripts": { "test": "node --test --test-name-pattern=never" } }\n',
    'jest.config.js': 'module.exports = { testMatch: [] };\n',
    'sub/pytest.ini': '[pytest]\naddopts = -k nothing\n',
    'ci/test-setup.mjs': 'process.on("exit", () => {});\n',
  };
  for (const [file, content] of Object.entries(changes)) {
    const run = fixture(t, { testConfig: ['ci/test-setup.mjs'], editable: ['src/', 'tests/', 'package.json', 'jest.config.js', 'sub/', 'ci/'] });
    assert.match(run({ [file]: content }), /test run configuration changed.*a person has to approve/, file);
    assert.strictEqual(run({ [file]: content }, { allowTestChanges: true }), '', `${file} with approval`);
    assert.match(run({ [file]: content }, { allowTestChanges: true, strict: true }), /agents may not change test run configuration/, `${file} as an agent`);
  }
});

test('a normal fix, with a new regression test, is not slowed down', (t) => {
  const check = fixture(t);
  assert.strictEqual(check({
    'src/a.mjs': 'export const a = 2;\n',
    'tests/regression-7.test.mjs': "import test from 'node:test';\nimport assert from 'node:assert';\nimport { a } from '../src/a.mjs';\ntest('a is 2', () => {\n  assert.strictEqual(a, 2);\n});\n",
  }, { allowTestChanges: true, strict: true }), '');
});

test('paths.testConfig is part of the project configuration', () => {
  const ok = makeConfig({ paths: { editable: ['src/'], tests: ['tests/'], protected: [], testConfig: ['ci/setup.mjs'] } });
  assert.deepStrictEqual(checkConfig({ ...ok, projectId: 'p-1', repository: 'a/b', approvers: ['x'] }), []);
  for (const bad of [['/abs/x'], ['../x'], [''], 'ci/setup.mjs']) {
    const config = { ...ok, projectId: 'p-1', repository: 'a/b', approvers: ['x'], paths: { ...ok.paths, testConfig: bad } };
    assert.notDeepStrictEqual(checkConfig(config), [], JSON.stringify(bad));
  }
  assert.ok(fs.readFileSync(new URL('../templates/project-config.json', import.meta.url), 'utf8').includes('"testConfig"'));
});
