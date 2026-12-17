// Regressions for the findings of the stage 3 Final Review. Each one is a real attempt,
// aimed only at processes and folders the test itself creates.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { dirs } from '../scripts/lib/context.mjs';
import { git } from '../scripts/lib/git.mjs';
import { runProject } from '../scripts/lib/sandbox.mjs';
import { probeIsolation } from '../scripts/lib/isolation.mjs';
import { tempDir, write, makeConfig, makeProject, orderFor } from './helpers.mjs';

test('project code cannot drive another process or write through sqlite', async (t) => {
  const root = tempDir(t);
  const d = dirs(path.join(root, 'run'));
  Object.values(d).forEach((dir) => fs.mkdirSync(dir, { recursive: true }));
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside);
  const marker = path.join(outside, 'code-ran-outside.txt');
  const port = 20000 + (process.pid % 20000);
  const victim = spawn(process.execPath, [`--inspect-port=${port}`, '-e', 'setInterval(() => {}, 500)'], { stdio: 'ignore' });
  t.after(() => victim.kill());
  await new Promise((done) => setTimeout(done, 500));

  const q = JSON.stringify;
  write(path.join(d.worktree, 'escape.mjs'), `
const attempt = async (name, fn) => { try { await fn(); console.log(name + '=ALLOWED'); } catch { console.log(name + '=BLOCKED'); } };
await attempt('sqlite', async () => { const { DatabaseSync } = await import('node:sqlite'); new DatabaseSync(${q(path.join(outside, 'a.db'))}).exec('create table t(a)'); });
await attempt('kill', () => process.kill(${victim.pid}, 0));
await attempt('setPriority', async () => (await import('node:os')).setPriority(${victim.pid}, 10));
await attempt('restore', () => Object.defineProperty(process, 'kill', { value: () => true }));
await attempt('debugger', async () => {
  process._debugProcess(${victim.pid});
  let list;
  for (let i = 0; i < 25 && !list; i++) {
    try { list = await (await fetch('http://127.0.0.1:${port}/json/list')).json(); } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  const ws = new WebSocket(list[0].webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const expression = 'process.getBuiltinModule("fs").writeFileSync(' + ${q(q(marker))} + ', "x")';
  await new Promise((ok) => { ws.onmessage = ok; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression } })); });
  ws.close();
});
`);
  const { output } = runProject({ ...d, config: makeConfig() }, ['node', 'escape.mjs']);
  for (const name of ['sqlite', 'kill', 'setPriority', 'restore', 'debugger']) assert.match(output, new RegExp(`${name}=BLOCKED`), output);
  assert.deepStrictEqual(fs.readdirSync(outside), [], output);
});

// Windows searches the current folder before PATH, unless this variable happens to be set.
test('a program planted in a project folder is never run', (t) => {
  const dir = tempDir(t);
  fs.copyFileSync(process.execPath, path.join(dir, process.platform === 'win32' ? 'git.exe' : 'git'));
  const saved = process.env.NoDefaultCurrentDirectoryInExePath;
  delete process.env.NoDefaultCurrentDirectoryInExePath;
  t.after(() => { if (saved !== undefined) process.env.NoDefaultCurrentDirectoryInExePath = saved; });
  assert.match(git(dir, ['--version']), /^git version/);
});

test('a repository with symbolic links is refused', (t) => {
  const p = makeProject(t);
  const blob = git(p.repo, ['hash-object', '-w', '--stdin'], { input: '../../outside' }).trim();
  git(p.repo, ['update-index', '--add', '--cacheinfo', `120000,${blob},escape`]);
  git(p.repo, ['commit', '-m', 'link']);
  assert.throws(() => orderFor(p, 'qa'), /symbolic link/);
});

test('isolation fails when any file or folder of the agent system is writable', (t) => {
  const root = tempDir(t);
  write(path.join(root, 'scripts', 'lib', 'github.mjs'), '');
  const { isolated, reasons } = probeIsolation(root);
  assert.strictEqual(isolated, false);
  assert.ok(reasons.some((r) => r.includes('scripts/lib/github.mjs')), reasons.join('; '));
});
