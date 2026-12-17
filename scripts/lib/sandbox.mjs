// Runs project code (tests, probes). In node-permission mode the process cannot read or
// write outside the run, start processes, start workers or load native addons.
// It CAN still use the network: Node 24 does not restrict it.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findProgram } from './programs.mjs';
import { canonical, isInside } from './paths.mjs';
import { FORBIDDEN_ENV } from './config.mjs';

// Closes what the Permission Model leaves open; see sandbox-preload.cjs.
const PRELOAD = fileURLToPath(new URL('./sandbox-preload.cjs', import.meta.url));

const NODE_FLAGS = /^(--test|--test-name-pattern=[\w .-]+|--test-reporter=(spec|tap|dot))$/;

export function sandboxProblem(argv) {
  if (argv[0] !== 'node') return 'only "node" commands can run inside the permission sandbox';
  const bad = argv.slice(1).find((a) => a.startsWith('-') && !NODE_FLAGS.test(a));
  return bad ? `flag not allowed: ${bad}` : null;
}

export function runEnv(ctx, extra = {}) {
  const env = {};
  for (const key of ['SystemRoot', 'windir', 'PATH', 'Path', 'PATHEXT', 'ComSpec', 'LANG']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  for (const key of ['TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']) env[key] = ctx.tmpDir;
  Object.assign(env, ctx.config.environment.testEnv || {});
  for (const key of ctx.config.environment.passThroughEnv || []) {
    if (!FORBIDDEN_ENV.test(key) && process.env[key] !== undefined) env[key] = process.env[key];
  }
  return { ...env, ...extra };
}

export function buildArgs(ctx, argv, readExtra = []) {
  const problem = sandboxProblem(argv);
  if (problem) throw new Error(problem);
  const reads = [ctx.worktree, ctx.tmpDir, ...readExtra].map((p) => canonical(p));
  const worktree = canonical(ctx.worktree);
  for (const arg of argv.slice(1)) {
    if (!arg.startsWith('-') && path.isAbsolute(arg) && !reads.some((r) => isInside(r, canonical(arg)))) {
      throw new Error(`argument points outside the run: ${arg}`);
    }
  }
  return [
    '--permission',
    ...reads.map((p) => `--allow-fs-read=${p}`),
    `--allow-fs-write=${canonical(ctx.tmpDir)}`,
    `--allow-fs-read=${PRELOAD}`,
    `--require=${PRELOAD}`,
    '--no-experimental-sqlite',
    ...(argv.includes('--test') ? ['--test-isolation=none'] : []),
    ...argv.slice(1),
  ].map((a) => a.replace('{worktree}', worktree));
}

export function runProject(ctx, argv, { readExtra = [], env = {} } = {}) {
  const external = ctx.config.execution.isolation === 'external';
  if (external && !ctx.isolationVerified) throw new Error('external isolation was not verified for this run');
  const command = external ? findProgram(argv[0]) : process.execPath;
  const args = external ? argv.slice(1) : buildArgs(ctx, argv, readExtra);
  const started = Date.now();
  const r = spawnSync(command, args, {
    cwd: ctx.worktree, shell: false, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024,
    timeout: ctx.config.limits.commandTimeoutSeconds * 1000, env: runEnv(ctx, env),
  });
  const timedOut = r.error?.code === 'ETIMEDOUT';
  if (r.error && !timedOut) throw r.error;
  return {
    exitCode: timedOut ? 124 : r.status ?? 1,
    timedOut,
    durationMs: Date.now() - started,
    output: `${r.stdout || ''}${r.stderr || ''}`,
  };
}
