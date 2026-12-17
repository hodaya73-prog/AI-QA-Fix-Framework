// Git with repository hooks, fsmonitor and signing switched off, so that a run cannot
// plant code that later executes under the person's own account.
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { findProgram } from './programs.mjs';

const SAFE = [
  '-c', `core.hooksPath=${os.devNull}`,
  '-c', 'core.fsmonitor=false',
  '-c', 'commit.gpgsign=false',
  '-c', 'core.quotepath=false',
];

// Work on objects an agent made runs under one time limit for all its git calls together:
// a few small trees can take for ever to walk (L-20). Calls outside it are not limited.
let deadline = Infinity;
export function withTimeLimit(ms, use) {
  const before = deadline;
  deadline = Math.min(before, Date.now() + ms);
  try { return use(); } finally { deadline = before; }
}

export function git(cwd, args, { env = {}, input } = {}) {
  const left = deadline - Date.now();
  const tooSlow = () => new Error('the time limit for this import was reached and git was stopped');
  if (left <= 0) throw tooSlow();
  const r = spawnSync(findProgram('git'), [...SAFE, ...args], {
    cwd, input, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
    ...(left === Infinity ? {} : { timeout: left, killSignal: 'SIGKILL' }),
  });
  if (r.error?.code === 'ETIMEDOUT' && left !== Infinity) throw tooSlow();
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr.trim()}`);
  return r.stdout;
}

// Tree id of the working folder, computed in a private index; the real index is untouched.
export function treeHash(worktree, indexFile) {
  const env = { GIT_INDEX_FILE: indexFile };
  git(worktree, ['read-tree', 'HEAD'], { env });
  git(worktree, ['add', '-A'], { env });
  return git(worktree, ['write-tree'], { env }).trim();
}

export const revParse = (cwd, ref) => git(cwd, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]).trim();

export function showFile(cwd, sha, file) {
  try { return git(cwd, ['show', `${sha}:${file}`]); } catch { return null; }
}
