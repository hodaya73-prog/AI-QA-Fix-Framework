#!/usr/bin/env node
// The only command agents may run. Verbs: run <name>, probe <name>, diff, commit.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadContext } from './lib/context.mjs';
import { git, treeHash } from './lib/git.mjs';
import { runProject } from './lib/sandbox.mjs';
import { loadEvidence, saveEvidence } from './lib/evidence.mjs';
import { checkDiff } from './lib/diff-policy.mjs';
import { redact, neutralise } from './lib/redact.mjs';
import { canonical, isInside } from './lib/paths.mjs';

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const currentTree = (ctx) => treeHash(ctx.worktree, path.join(ctx.stateDir, 'tmp-index'));

// A planted .git file could redirect git to hooks or config chosen by the agent.
function assertGitLink(ctx) {
  const now = sha256(fs.readFileSync(path.join(ctx.worktree, '.git'), 'utf8'));
  if (now !== ctx.gitLinkHash) throw new Error('worktree .git link was changed; run aborted');
}

function record(ctx, kind, name, result, extra = {}) {
  const output = redact(result.output).slice(-20000);
  const saved = saveEvidence(ctx.evidenceDir, {
    kind, name, exitCode: result.exitCode, timedOut: result.timedOut, durationMs: result.durationMs,
    commit: ctx.baseSha, tree: currentTree(ctx), output, ...extra,
  });
  return `evidence ${saved.id} | exit ${saved.exitCode}\n${output.slice(-6000)}`;
}

export function execute(ctx, verb, name) {
  assertGitLink(ctx);
  if (verb === 'run') {
    const argv = ctx.config.commands[name];
    if (!argv) throw new Error(`unknown command: ${name}`);
    return record(ctx, 'command', name, runProject(ctx, argv));
  }
  if (verb === 'probe') {
    const testsDir = path.join(ctx.outboxDir, 'tests');
    const script = canonical(path.join(testsDir, `${name}.mjs`));
    if (!isInside(canonical(ctx.outboxDir), script)) throw new Error('probe must live in the outbox');
    const source = fs.readFileSync(script, 'utf8');
    const result = runProject(ctx, ['node', script], {
      readExtra: [testsDir],
      env: { QA_WORKTREE: ctx.worktree, QA_WORKTREE_URL: `${pathToFileURL(ctx.worktree).href}/` },
    });
    return record(ctx, 'probe', name, result, { scriptHash: sha256(source), script: redact(source).slice(0, 8000) });
  }
  if (verb === 'diff') {
    return redact(git(ctx.worktree, ['diff', ctx.baseSha, currentTree(ctx)])) || '(no changes)';
  }
  if (verb === 'commit') {
    if (ctx.role !== 'fix') throw new Error('only the fix role commits');
    const messageFile = path.join(ctx.outboxDir, 'commit-message.txt');
    const message = neutralise(fs.readFileSync(messageFile, 'utf8')).trim().slice(0, 600);
    if (!message) throw new Error('outbox/commit-message.txt is empty');
    const tree = currentTree(ctx);
    const errors = checkDiff(ctx.worktree, ctx.baseSha, tree, ctx.config, { strict: true });
    if (errors.length) throw new Error(`commit refused:\n- ${errors.join('\n- ')}`);
    const green = loadEvidence(ctx.evidenceDir).some((e) => e.name === 'test' && e.kind === 'command' && e.exitCode === 0 && e.tree === tree);
    if (!green) throw new Error('commit refused: "run test" has not passed on exactly this code');
    git(ctx.worktree, ['add', '-A']);
    git(ctx.worktree, ['-c', 'user.name=qa-fix-agent', '-c', 'user.email=agent@localhost.invalid',
      'commit', '--no-verify', '-F', '-'], { input: `${message}\n\nRefs #${ctx.ticket}\n` });
    return `committed ${git(ctx.worktree, ['rev-parse', 'HEAD']).trim()}`;
  }
  throw new Error(`unknown verb: ${verb}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const ctx = loadContext(process.env.QA_RUN_CONTEXT);
    if (!ctx) throw new Error('no run context; use scripts/run-agent.mjs');
    console.log(execute(ctx, process.argv[2], process.argv[3]));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
