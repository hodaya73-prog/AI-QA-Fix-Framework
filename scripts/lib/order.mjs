// OWNER SIDE. Everything that needs GitHub happens here, in the account that holds the
// credentials. The agent account receives an order folder and nothing else: no
// credentials, no history of the project, no repository it could write back to.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { TOOL_ROOT, loadConfig } from './config.mjs';
import { git, revParse, showFile } from './git.mjs';
import { canonical, isInside } from './paths.mjs';
import { checkOrigin } from './origin.mjs';
import { treeProblem } from './repo-checks.mjs';
import { assertPinned } from './integrity.mjs';
import { sandboxProblem } from './sandbox.mjs';
import { parseIssueBody, rulesProblem, verifyApproval } from './ticket.mjs';
import { readJson, writeJson } from './io.mjs';

export const ROLES = ['qa', 'verify', 'fix'];
export const ORDER_ID = /^\d{14}-(qa|verify|fix)-[0-9a-f]{6}$/;

export function readAllowlist(workspace) {
  const list = readJson(path.join(workspace, 'allowlist.json'), null);
  if (!Array.isArray(list?.repositories)) throw new Error(`missing ${path.join(workspace, 'allowlist.json')}`);
  return list.repositories;
}

export const orderFile = (workspace, orderId) => {
  if (!ORDER_ID.test(orderId || '')) throw new Error('invalid order id');
  return path.join(workspace, 'orders', `${orderId}.json`);
};

export function readOrder(workspace, orderId) {
  const order = readJson(orderFile(workspace, orderId), null);
  if (!order) throw new Error(`no order ${orderId} in this workspace`);
  return order;
}

function checkWip(github, config) {
  for (const [label, limit] of [['in-progress', config.wip.inProgress], ['fixed-needs-review', config.wip.review]]) {
    const open = github.listIssues(`state=open&labels=${label}`);
    if (open.length >= limit) throw new Error(`WIP limit: ${open.length} ticket(s) ${label}, limit ${limit}`);
  }
}

function resolveCommit(repo, ref) {
  try { return revParse(repo, ref); } catch { /* not here yet: ask the remote */ }
  git(repo, ['fetch', '--no-tags', 'origin', ref]);
  return revParse(repo, 'FETCH_HEAD');
}

export function createOrder(opts, deps = {}) {
  const { role, configFile, repo, workspace, exchange, issue, pr, dryRun = false } = opts;
  if (!ROLES.includes(role)) throw new Error('role must be qa, verify or fix');
  if (!configFile || !repo || !workspace || !exchange) throw new Error('--config, --repo, --workspace and --exchange are required');
  if (role !== 'qa' && !issue) throw new Error(`${role} needs --issue`);

  const { config, errors } = loadConfig(configFile);
  if (errors.length) throw new Error(`invalid configuration:\n- ${errors.join('\n- ')}`);
  const toolHead = (deps.assertPinned || assertPinned)(TOOL_ROOT, config.agents.version);

  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(exchange, { recursive: true });
  const roots = [TOOL_ROOT, repo, workspace, exchange].map((p) => canonical(path.resolve(p)));
  for (const a of roots) for (const b of roots) {
    if (a !== b && isInside(a, b)) throw new Error('the agent system, the project clone, the workspace and the exchange folder must be separate folders');
  }
  const [, repoDir, workDir, exchangeDir] = roots;
  if (!readAllowlist(workDir).includes(config.repository)) throw new Error(`${config.repository} is not on the allowlist`);
  checkOrigin(repoDir, config.repository);

  const needsExternal = Object.values(config.commands).map(sandboxProblem).find(Boolean);
  if (needsExternal && config.execution.isolation !== 'external') {
    throw new Error(`a command cannot run in the sandbox (${needsExternal}); it needs execution.isolation "external"`);
  }

  let ticket = null;
  let approvedBy = null;
  let ref = opts.ref;
  if (role !== 'qa') {
    if (!deps.github) throw new Error('a GitHub adapter is required');
    if (role === 'verify' && !ref && pr) {
      const pull = deps.github.pr(pr);
      ref = pull.merged ? pull.merge_commit_sha : pull.head.sha;
    }
  }
  const baseSha = resolveCommit(repoDir, ref || 'HEAD');
  const problem = treeProblem(repoDir, baseSha);
  if (problem) throw new Error(problem);
  for (const file of [config.rules.businessRules, config.rules.uxChecklist]) {
    const bad = rulesProblem(showFile(repoDir, baseSha, file));
    if (bad) throw new Error(`${file}: ${bad}`);
  }

  const stateFile = path.join(workDir, config.projectId, 'state', 'attempts.json');
  const attempts = readJson(stateFile, {});
  if (role === 'fix') {
    const approval = verifyApproval(deps.github, issue, config);
    ticket = approval.ticket;
    approvedBy = approval.approvedBy;
    if ((attempts[issue] || 0) >= config.limits.maxAttempts) {
      throw new Error(`#${issue} already had ${attempts[issue]} attempts; stop and review with a person`);
    }
    checkWip(deps.github, config);
  } else if (role === 'verify') {
    ticket = parseIssueBody(deps.github.issue(issue).body);
  }
  if (dryRun) return { dryRun: true, config, baseSha, ticket };

  const orderId = `${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${role}-${crypto.randomBytes(3).toString('hex')}`;
  // The agent gets the files of the commit and none of its history.
  const tree = git(repoDir, ['rev-parse', `${baseSha}^{tree}`]).trim();
  const snapshot = git(repoDir, ['-c', 'user.name=qa-order', '-c', 'user.email=order@localhost.invalid',
    'commit-tree', tree, '-m', `snapshot for ${orderId}`]).trim();
  git(repoDir, ['update-ref', `refs/qa-order/${orderId}`, snapshot]);
  git(repoDir, ['update-ref', `refs/qa-restore/${orderId}`, baseSha]);

  const orderDir = path.join(exchangeDir, orderId);
  fs.mkdirSync(orderDir, { recursive: true });
  git(repoDir, ['bundle', 'create', path.join(orderDir, 'source.bundle'), `refs/qa-order/${orderId}`]);

  const forAgent = { orderId, role, issue: issue ? Number(issue) : null, toolHead, snapshot, tree, config, ticket, approvedBy,
    attempt: role === 'fix' ? (attempts[issue] || 0) + 1 : null };
  writeJson(path.join(orderDir, 'order.json'), forAgent);
  // The record the publisher trusts. It lives where the agent account cannot write.
  writeJson(orderFile(workDir, orderId), { ...forAgent, baseSha, repoDir, pr: pr ? Number(pr) : null, createdAt: new Date().toISOString() });

  if (role === 'fix') {
    attempts[issue] = forAgent.attempt;
    writeJson(stateFile, attempts);
    deps.github.addLabels(issue, ['in-progress']);
  }
  return { orderId, orderDir, baseSha, snapshot };
}
