// What has to be true before an agent may run, in one place: the account is isolated, Node can
// enforce the sandbox, Claude Code can be identified, the agent system is a clean (and, for an
// order, the pinned) commit, and a person has recorded that the live checks passed for exactly
// these. The launcher runs this before every run; scripts/preflight.mjs shows the same answers
// without starting anything. There is no option that skips a check.
import { spawnSync } from 'node:child_process';
import { findProgram } from './programs.mjs';
import { probeIsolation } from './isolation.mjs';
import { assertPinned, toolState } from './integrity.mjs';
import { assertLiveChecks, readClaudeVersion, REGISTRY_FILE } from './live-checks.mjs';

// The sandbox starts Node with --permission, which carries that name from 22.13.0 and 23.5.0
// (nodejs.org/api/permissions.html, history table).
export function nodeProblem(version) {
  const m = /^v(\d+)\.(\d+)\.\d+$/.exec(String(version || ''));
  if (!m) return `the Node version "${version}" is not readable`;
  const [major, minor] = [Number(m[1]), Number(m[2])];
  const enough = major > 23 || (major === 23 && minor >= 5) || (major === 22 && minor >= 13);
  return enough ? null : `Node ${version} is too old for the sandbox: 22.13.0, 23.5.0 or newer is needed`;
}

// The guard hook and the agent's one command start "node" from PATH, not the Node that runs
// the launcher. It is that Node which enforces, so it is asked too.
export function readNodeOnPath(spawn = spawnSync) {
  const r = spawn(findProgram('node'), ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  if (r.error || r.status !== 0) throw new Error(`"node --version" failed: ${r.error?.message || String(r.stderr || '').slice(0, 200)}`);
  return String(r.stdout).trim();
}

const check = (name, fn) => {
  try { return { name, ok: true, detail: fn() }; }
  catch (e) { return { name, ok: false, detail: String(e.message) }; }
};

// Separate from the rest so that the launcher can stop here, before it reads anything.
export function isolationCheck(toolRoot, deps = {}) {
  return check('isolation', () => {
    const { isolated, reasons } = (deps.probeIsolation || probeIsolation)(toolRoot);
    if (!isolated) throw new Error(reasons.join('; '));
    return 'this account cannot publish or change the agent system';
  });
}

// order: the order about to run, or null to check the machine alone. Every check is made and
// reported, so that one run of preflight shows everything that is missing.
export function preflight({ toolRoot, order = null }, deps = {}) {
  const nodeVersion = deps.nodeVersion || process.version;
  let claudeVersion = null;
  let toolHead = null;

  const checks = [
    check('node', () => {
      const problem = nodeProblem(nodeVersion);
      if (problem) throw new Error(problem);
      const onPath = (deps.pathNodeVersion || readNodeOnPath)();
      if (onPath !== nodeVersion) throw new Error(`the "node" in PATH is ${onPath}, but this process runs ${nodeVersion}; the guard and the sandbox start "node" from PATH`);
      return `Node ${nodeVersion}, also the "node" in PATH`;
    }),
    check('claude', () => {
      claudeVersion = (deps.claudeVersion || readClaudeVersion)();
      return `Claude Code ${claudeVersion}`;
    }),
    check('agent-system', () => {
      if (!order) {
        const state = (deps.toolState || toolState)(toolRoot);
        toolHead = state.head;
        if (state.dirty) throw new Error(`the agent system has local changes:\n${state.dirty}`);
        return `commit ${toolHead.slice(0, 7)}, no local changes (no order: the pinned version was not compared)`;
      }
      const head = (deps.assertPinned || assertPinned)(toolRoot, order.config.agents.version);
      toolHead = head;
      if (head !== order.toolHead) throw new Error('the agent system is not the version the order was made for');
      return `commit ${head.slice(0, 7)}, the version "${order.config.agents.version}" the order pins`;
    }),
  ];

  // C-04. The record is compared with the values read above, and has one fixed place.
  checks.push(check('live-checks', () => {
    if (!claudeVersion || !toolHead) throw new Error('not checked: the Claude Code version or the agent system commit is unknown');
    (deps.assertLiveChecks || assertLiveChecks)({
      registryFile: REGISTRY_FILE, toolHead, claudeVersion: () => claudeVersion, nodeVersion, ...deps.live,
    });
    return `a person recorded that the live checks passed for this setup (${REGISTRY_FILE})`;
  }));

  return { ok: checks.every((c) => c.ok), checks, facts: { claudeVersion, nodeVersion, toolHead } };
}
