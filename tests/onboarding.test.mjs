// A new project is connected the way docs/en/project-integration.md says: the templates are written, a
// person fills them, and the first order has to be accepted.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { onboard } from '../scripts/onboard.mjs';
import { git } from '../scripts/lib/git.mjs';
import { loadConfig, TOOL_ROOT } from '../scripts/lib/config.mjs';
import { createOrder } from '../scripts/lib/order.mjs';
import { rulesProblem } from '../scripts/lib/ticket.mjs';
import { tempDir, write } from './helpers.mjs';

const read = (file) => fs.readFileSync(file, 'utf8');

// Fills the fields of the rules only. The text that explains the file is left as it is,
// because nobody is asked to edit it.
function fillRules(text, heading) {
  const at = text.search(heading);
  assert.ok(at > 0, 'the template has a first rule');
  return text.slice(0, at) + text.slice(at).replace(/«[^»]*»/g, 'filled');
}

test('the filled templates of a new project are accepted by the first order', (t) => {
  const root = tempDir(t);
  const repo = path.join(root, 'repo');
  const workspace = path.join(root, 'ws');
  const exchange = path.join(root, 'exchange');
  const { written } = onboard(repo, workspace);
  assert.ok(written.some((f) => f.endsWith('connection-checklist.md')), 'the connection checklist is written');

  const rulesFile = path.join(repo, 'qa', 'business-rules.md');
  const uxFile = path.join(repo, 'qa', 'ux-checklist.md');
  write(rulesFile, fillRules(read(rulesFile), /^## R-/m));
  write(uxFile, fillRules(read(uxFile), /^- \*\*U-01/m));
  assert.strictEqual(rulesProblem(read(rulesFile)), null);
  assert.strictEqual(rulesProblem(read(uxFile)), null);

  const config = JSON.parse(read(path.join(repo, 'project-config.json')));
  Object.assign(config, { projectId: 'demo-project', repository: 'local/demo', stack: 'node', agents: { version: 'v0.0.0' }, approvers: ['owner'] });
  config.environment.description = 'synthetic data only';
  // The configuration belongs to the owner, not to the project.
  fs.rmSync(path.join(repo, 'project-config.json'));
  const configFile = write(path.join(root, 'config', 'project-config.json'), config);
  assert.deepStrictEqual(loadConfig(configFile).errors, []);

  write(path.join(repo, 'src', 'value.mjs'), 'export const value = 1;\n');
  write(path.join(repo, 'tests', 'value.test.mjs'), "import test from 'node:test';\ntest('value', () => {});\n");
  write(path.join(workspace, 'allowlist.json'), { repositories: ['local/demo'] });
  git(repo, ['init', '-q', '-b', 'main']);
  git(repo, ['config', 'user.name', 'fixture']);
  git(repo, ['config', 'user.email', 'fixture@localhost.invalid']);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', 'base']);

  const order = createOrder({ role: 'qa', configFile, repo, workspace, exchange }, { assertPinned: () => 'a'.repeat(40) });
  assert.ok(fs.existsSync(path.join(order.orderDir, 'order.json')));
  assert.ok(fs.existsSync(path.join(order.orderDir, 'source.bundle')));
});

// A guide that names a script or an option that does not exist is worse than no guide.
test('every command in the guides names a script, a subcommand and options that exist', () => {
  const guides = ['en/project-integration.md', 'en/operating-guide.md', 'en/prompts.md', 'en/live-checks.md', 'he/project-integration.md', 'he/operating-guide.md'];
  let commands = 0;
  for (const guide of guides) {
    for (const line of read(path.join(TOOL_ROOT, 'docs', guide)).split(/\r?\n/)) {
      const m = line.match(/scripts\\([\w-]+)\.mjs"?\s*(.*)$/);
      if (!m) continue;
      commands += 1;
      const file = path.join(TOOL_ROOT, 'scripts', `${m[1]}.mjs`);
      assert.ok(fs.existsSync(file), `${guide}: no script ${m[1]}.mjs`);
      const source = read(file);
      const rest = m[2].replace(/`.*$/, '');
      const sub = rest.match(/^([a-z]+)\b/)?.[1];
      if (sub) assert.ok(source.includes(sub), `${guide}: ${m[1]}.mjs has no "${sub}"`);
      for (const [, flag] of rest.matchAll(/(?:^|\s)--([a-z][a-z-]*)/g)) {
        const key = flag.replace(/-(\w)/g, (_, c) => c.toUpperCase());
        assert.ok(source.includes(`args.${key}`), `${guide}: ${m[1]}.mjs does not read --${flag}`);
      }
    }
  }
  assert.ok(commands > 15, `only ${commands} commands were found in the guides`);
});
