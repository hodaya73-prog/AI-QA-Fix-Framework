// The hook is exercised as Claude Code calls it: JSON on stdin, a decision on stdout.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TOOL_ROOT } from '../scripts/lib/config.mjs';
import { dirs } from '../scripts/lib/context.mjs';
import { toolCommand } from '../scripts/lib/guard-core.mjs';
import { tempDir, write, makeConfig } from './helpers.mjs';

const GUARD = path.join(TOOL_ROOT, 'hooks', 'guard.mjs');

function setup(t, role, limits = {}) {
  const root = tempDir(t);
  const runDir = path.join(root, 'run');
  const d = dirs(runDir);
  Object.values(d).forEach((dir) => fs.mkdirSync(dir, { recursive: true }));
  write(path.join(d.worktree, 'src', 'a.mjs'), 'export const a = 1;\n');
  write(path.join(d.worktree, '.env'), 'X=1\n');
  write(path.join(root, 'outside', 'secret.txt'), 'x');
  const config = makeConfig();
  Object.assign(config.limits, limits);
  const contextFile = write(path.join(runDir, 'run.json'), { role, runDir, ...d, toolRoot: TOOL_ROOT, config });
  const hook = (tool_name, tool_input, context = contextFile) => {
    const env = { ...process.env };
    delete env.QA_RUN_CONTEXT;
    if (context) env.QA_RUN_CONTEXT = context;
    const r = spawnSync(process.execPath, [GUARD], { input: JSON.stringify({ tool_name, tool_input }), encoding: 'utf8', env });
    return { status: r.status, decision: r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : null };
  };
  const expect = (wanted, tool, input) => assert.strictEqual(hook(tool, input).decision, wanted, `${tool} ${JSON.stringify(input)}`);
  return { root, runDir, d, hook, allow: (tool, i) => expect('allow', tool, i), deny: (tool, i) => expect('deny', tool, i) };
}

test('without a run context everything is denied', (t) => {
  const s = setup(t, 'fix');
  assert.strictEqual(s.hook('Read', { file_path: 'src/a.mjs' }, null).decision, 'deny');
  assert.strictEqual(s.hook('Bash', { command: 'ls' }, null).decision, 'deny');
});

test('a broken context blocks with exit code 2', (t) => {
  const s = setup(t, 'fix');
  assert.strictEqual(s.hook('Read', {}, path.join(s.root, 'missing.json')).status, 2);
  const moved = write(path.join(s.root, 'run.json'), { runDir: s.runDir });
  assert.strictEqual(s.hook('Read', {}, moved).status, 2);
});

test('QA writes only to its outbox and cannot edit', (t) => {
  const s = setup(t, 'qa');
  s.allow('Write', { file_path: path.join(s.d.outboxDir, 'tickets', 'x.json') });
  s.deny('Write', { file_path: 'src/a.mjs' });
  s.deny('Edit', { file_path: 'src/a.mjs' });
  s.deny('Write', { file_path: path.join(s.d.outboxDir, '..', 'run.json') });
  s.deny('Write', { file_path: path.join(s.d.evidenceDir, 'E-001.json') });
});

test('the fix role edits source and tests, never rules, config or instructions', (t) => {
  const s = setup(t, 'fix');
  s.allow('Edit', { file_path: 'src/a.mjs' });
  s.allow('Write', { file_path: 'tests/new.test.mjs' });
  for (const file of [
    'qa/business-rules.md', 'QA/Business-Rules.MD', 'qa/ux-checklist.md', 'CLAUDE.md', 'src/CLAUDE.md', 'project-config.json',
    '.git', '.claude/settings.json', '.github/workflows/ci.yml', 'src/.gitattributes', 'package.json', 'src/a.mjs.', 'src/a.mjs::$DATA',
    'src/../qa/business-rules.md', '../run.json', '../../outside/secret.txt',
  ]) s.deny('Write', { file_path: file });
});

test('the agent system cannot be changed by either role', (t) => {
  for (const role of ['qa', 'fix']) {
    const s = setup(t, role);
    for (const file of ['hooks/guard.mjs', 'scripts/publish.mjs', 'scripts/lib/guard-core.mjs', '.claude/agents/fix-agent.md', 'templates/claude-settings.json']) {
      s.deny('Write', { file_path: path.join(TOOL_ROOT, file) });
      s.deny('Edit', { file_path: path.join(TOOL_ROOT, file) });
    }
  }
});

test('a junction inside the worktree does not open a way out', (t) => {
  const s = setup(t, 'fix');
  fs.symlinkSync(path.join(s.root, 'outside'), path.join(s.d.worktree, 'src', 'link'), 'junction');
  s.deny('Write', { file_path: 'src/link/secret.txt' });
  s.deny('Read', { file_path: 'src/link/secret.txt' });
});

test('reads stay inside the run and skip sensitive files', (t) => {
  const s = setup(t, 'fix');
  s.allow('Read', { file_path: 'src/a.mjs' });
  s.allow('Grep', { pattern: 'a' });
  s.deny('Read', { file_path: '.env' });
  s.deny('Read', { file_path: path.join(s.root, 'outside', 'secret.txt') });
  s.deny('Read', { file_path: '~/.claude/.credentials.json' });
  s.deny('Read', { file_path: path.join(TOOL_ROOT, 'README.md') });
  s.deny('Grep', { pattern: 'a', path: s.root });
  s.deny('Glob', { pattern: '../**/*' });
  s.deny('Glob', { pattern: 'C:/Users/**' });
  s.deny('Glob', { pattern: '~/.claude/**' });
  s.deny('Read', { file_path: '$HOME/.ssh/id_rsa' });
  s.deny('Read', { file_path: '%USERPROFILE%/.gitconfig' });
});

test('exactly one command is allowed', (t) => {
  const s = setup(t, 'fix');
  const tool = toolCommand(TOOL_ROOT);
  s.allow('Bash', { command: `${tool} run test` });
  s.allow('Bash', { command: `${tool} probe boundary-50` });
  s.allow('Bash', { command: `${tool} commit` });
  for (const command of [
    'gh auth token', 'git push origin HEAD:main', 'env', `${tool} run test && gh auth token`, `${tool} run test; ls`,
    `${tool} run test | cat`, `${tool} run test > x`, `${tool} run test\ngh auth token`, `${tool} run $(gh auth token)`,
    `QA_RUN_CONTEXT=x ${tool} run test`, `${tool.replace('agent-tool', 'publish')} pr`, `${tool} run deploy`, `${tool} run`,
    `${tool} probe ../../x`, `node -e "1"`,
  ]) s.deny('Bash', { command });
  s.deny('Bash', { command: `${tool} run test`, run_in_background: true });
  s.deny('Bash', { command: `${tool} run test`, dangerouslyDisableSandbox: true });
});

test('QA cannot commit, and other tools are closed', (t) => {
  const s = setup(t, 'qa');
  s.deny('Bash', { command: `${toolCommand(TOOL_ROOT)} commit` });
  for (const tool of ['PowerShell', 'Agent', 'WebFetch', 'WebSearch', 'NotebookEdit', 'Monitor', 'mcp__github__merge']) s.deny(tool, {});
});

test('the tool call limit stops a loop', (t) => {
  const s = setup(t, 'qa', { maxToolCalls: 2 });
  s.allow('Read', { file_path: 'src/a.mjs' });
  s.allow('Read', { file_path: 'src/a.mjs' });
  s.deny('Read', { file_path: 'src/a.mjs' });
});
