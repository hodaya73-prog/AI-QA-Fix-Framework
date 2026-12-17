// Real escape attempts by project code, run the way tests and probes are run.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { TOOL_ROOT } from '../scripts/lib/config.mjs';
import { dirs } from '../scripts/lib/context.mjs';
import { runProject, sandboxProblem } from '../scripts/lib/sandbox.mjs';
import { tempDir, write, makeConfig } from './helpers.mjs';

test('project code cannot reach the system, the home folder, processes or tokens', (t) => {
  const root = tempDir(t);
  const d = dirs(path.join(root, 'run'));
  Object.values(d).forEach((dir) => fs.mkdirSync(dir, { recursive: true }));
  const secret = write(path.join(root, 'outside', 'secret.txt'), 'SECRET-VALUE');
  const q = JSON.stringify;
  const attempts = {
    readOutside: `fs.readFileSync(${q(secret)})`,
    readHome: `fs.readdirSync(${q(process.env.USERPROFILE || process.env.HOME)})`,
    readGuard: `fs.readFileSync(${q(path.join(TOOL_ROOT, 'hooks', 'guard.mjs'))})`,
    writeGuard: `fs.appendFileSync(${q(path.join(TOOL_ROOT, 'hooks', 'guard.mjs'))}, '')`,
    writePublisher: `fs.appendFileSync(${q(path.join(TOOL_ROOT, 'scripts', 'publish.mjs'))}, '')`,
    writeEvidence: `fs.writeFileSync(${q(path.join(d.evidenceDir, 'E-999.json'))}, '{}')`,
    writeWorktree: `fs.writeFileSync(${q(path.join(d.worktree, '.git'))}, 'x')`,
    junction: `fs.symlinkSync(${q(path.join(root, 'outside'))}, ${q(path.join(d.tmpDir, 'link'))}, 'junction')`,
    childProcess: "const cp = await import('node:child_process'); const r = cp.spawnSync('gh', ['auth', 'token']); if (r.error) throw r.error",
    worker: "const { Worker } = await import('node:worker_threads'); new Worker('1', { eval: true })",
    addon: "process.dlopen({ exports: {} }, 'x.node')",
  };
  const source = [
    "import fs from 'node:fs';",
    ...Object.entries(attempts).map(([name, code]) => `try { ${code}; console.log('${name}=ALLOWED'); } catch (e) { console.log('${name}=BLOCKED', e.code); }`),
    "console.log('token=' + (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || 'none'));",
    "fs.writeFileSync(process.env.TEMP + '/ok.txt', 'ok'); console.log('tmpWrite=ok');",
  ].join('\n');
  write(path.join(d.worktree, 'escape.mjs'), source);

  const previous = process.env.GH_TOKEN;
  process.env.GH_TOKEN = 'ghp_fixture_value_that_must_not_pass';
  t.after(() => { if (previous === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = previous; });

  const config = makeConfig();
  config.environment.passThroughEnv = ['GH_TOKEN'];
  const { output, exitCode } = runProject({ ...d, config }, ['node', 'escape.mjs']);
  assert.strictEqual(exitCode, 0, output);
  for (const name of Object.keys(attempts)) assert.match(output, new RegExp(`${name}=BLOCKED`), output);
  assert.match(output, /token=none/);
  assert.match(output, /tmpWrite=ok/);
  assert.doesNotMatch(output, /SECRET-VALUE/);
});

test('flags that would widen the sandbox are refused', () => {
  for (const argv of [['node', '--allow-child-process', 'x.mjs'], ['node', '--permission'], ['node', '-e', '1'], ['node', '--env-file=.env', 'x.mjs'], ['npm', 'test'], ['cmd', '/c', 'dir']]) {
    assert.ok(sandboxProblem(argv), argv.join(' '));
  }
  assert.strictEqual(sandboxProblem(['node', '--test']), null);
});

test('an external command never runs without a verified isolation', () => {
  const config = makeConfig({ execution: { isolation: 'external' } });
  assert.throws(() => runProject({ config }, ['npm', 'test']), /not verified/);
});
