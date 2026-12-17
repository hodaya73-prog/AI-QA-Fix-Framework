// The run context is written by the launcher. Agents can read it and cannot write it.
import fs from 'node:fs';
import path from 'node:path';

export function loadContext(file) {
  if (!file) return null;
  const ctx = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (path.resolve(file) !== path.resolve(ctx.runDir, 'run.json')) throw new Error('run context is not in its run folder');
  return ctx;
}

export const dirs = (runDir) => ({
  worktree: path.join(runDir, 'worktree'),
  inputDir: path.join(runDir, 'input'),
  outboxDir: path.join(runDir, 'outbox'),
  evidenceDir: path.join(runDir, 'evidence'),
  tmpDir: path.join(runDir, 'tmp'),
  stateDir: path.join(runDir, 'state'),
});

export function logCall(ctx, entry) {
  const file = path.join(ctx.stateDir, 'calls.jsonl');
  fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

export function callCount(ctx) {
  try { return fs.readFileSync(path.join(ctx.stateDir, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).length; }
  catch { return 0; }
}
