// OWNER SIDE. Everything that is checked between an agent's output and GitHub.
// The run folder belongs to the agent account, so nothing in it is believed: it is read
// through `untrusted.mjs`, the work is imported as git objects into the owner's own
// clone, and the published commit is built here from the files alone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TOOL_ROOT, readSchema } from './config.mjs';
import { validate } from './schema.mjs';
import { git, revParse, showFile, withTimeLimit } from './git.mjs';
import { checkBundle } from './bundle.mjs';
import { checkOrigin } from './origin.mjs';
import { checkDiff, changedFiles, isTestRunConfig } from './diff-policy.mjs';
import { canonical, isInside, matchesEntry } from './paths.mjs';
import { findSecrets, neutralise } from './redact.mjs';
import { clean } from './text.mjs';
import { treeProblem } from './repo-checks.mjs';
import { parseRules, checkTicket, renderIssue, fingerprint, fillTemplate, bullets, verifyApproval, parseIssueBody } from './ticket.mjs';
import { readJson, writeJson } from './io.mjs';
import { toolState } from './integrity.mjs';
import { openRun } from './untrusted.mjs';
import { readOrder } from './order.mjs';

const MAX_BUNDLE = 5 * 1024 * 1024;
const IMPORT_TIME_MS = 2 * 60 * 1000;
const FSCK = ['-c', 'fetch.fsckObjects=true', '-c', 'transfer.fsckObjects=true'];
const MAX_TICKETS = 20;
const MAX_EVIDENCE = 200;
const NOT_VERIFIED = 'The evidence was reported by the agent environment and was not independently verified.';

const recordsDir = (order, workspace) => path.join(workspace, order.config.projectId, 'runs', order.orderId);

function loadEvidence(files) {
  const names = files.list('evidence', MAX_EVIDENCE).filter((f) => /^E-\d{3}\.json$/.test(f)).sort();
  return names.map((name) => {
    const record = files.json(`evidence/${name}`, 96 * 1024);
    const errors = validate(record, readSchema('evidence'));
    if (errors.length) throw new Error(`evidence/${name}: ${errors.join('; ')}`);
    if (`${record.id}.json` !== name) throw new Error(`evidence/${name} has another id inside`);
    return record;
  });
}

export function loadRun({ workspace, orderId, runDir }, deps = {}) {
  const order = readOrder(workspace, orderId);
  const tool = (deps.toolState || toolState)(TOOL_ROOT);
  if (tool.dirty || tool.head !== order.toolHead) throw new Error('the agent system differs from the one the order was made for');
  const run = canonical(path.resolve(runDir));
  for (const owned of [TOOL_ROOT, order.repoDir, workspace]) {
    if (isInside(canonical(owned), run) || isInside(run, canonical(owned))) throw new Error('the run folder overlaps a folder of the owner');
  }
  const files = openRun(runDir);
  const result = files.json('result.json');
  if (!result || result.orderId !== orderId) throw new Error('not a finished run of this order');
  if (result.status === 'tampered') throw new Error('the agent system changed during this run; nothing may be published');
  return { order, files, result, evidence: loadEvidence(files), workspace };
}

const logFile = (run) => path.join(recordsDir(run.order, run.workspace), 'publish.json');
const published = (run) => readJson(logFile(run), []);
const record = (run, entry) => {
  const { result } = run;
  const number = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  writeJson(path.join(recordsDir(run.order, run.workspace), 'result.json'), {
    role: run.order.role, committed: result.committed === true, status: String(result.status).slice(0, 20),
    durationMs: number(result.durationMs), toolCalls: number(result.toolCalls), checksRun: run.evidence.length,
    costUsd: number(result.costUsd), turns: number(result.turns),
  });
  writeJson(logFile(run), [...published(run), { at: new Date().toISOString(), ...entry }]);
};

const text = (v) => neutralise(v).replace(/```/g, "'''");

export function planTickets(run, github) {
  const { order, files, evidence } = run;
  if (order.role !== 'qa') throw new Error('tickets come from a qa run');
  const read = (file) => showFile(order.repoDir, order.baseSha, file) || '';
  const rules = new Map([...parseRules(read(order.config.rules.businessRules)), ...parseRules(read(order.config.rules.uxChecklist))]);
  const existing = github ? github.listIssues('state=all') : [];
  const seen = new Set();
  const names = files.list('outbox/tickets', MAX_TICKETS).filter((f) => f.endsWith('.json')).sort();

  return names.map((file) => {
    if (!/^[\w.-]{1,80}$/.test(file)) return { file: '(invalid name)', errors: ['unsafe file name'] };
    let ticket;
    try { ticket = files.json(`outbox/tickets/${file}`); } catch (e) { return { file, errors: [`unreadable: ${clean(e.message).slice(0, 120)}`] }; }
    const errors = checkTicket(ticket, { rules, evidence, baseSha: order.snapshot });
    if (errors.length) return { file, errors };
    if (findSecrets(JSON.stringify(ticket)).length) return { file, errors: ['contains something that looks like a secret'] };
    const fp = fingerprint(order.config.projectId, ticket);
    const duplicate = existing.find((i) => i.body?.includes(`fp=${fp} `));
    const sameRule = ticket.rule && existing.find((i) => i.state === 'open' && i.body?.includes(` rule=${ticket.rule.id} -->`));
    if (duplicate || seen.has(fp)) return { file, errors: [`duplicate of ${duplicate ? `#${duplicate.number}` : 'another ticket in this run'}`] };
    seen.add(fp);
    const issue = renderIssue(ticket, {
      projectId: order.config.projectId, commit: order.baseSha, environment: order.config.environment.name, evidence,
    });
    return { file, errors: [], ticket, issue, warning: sameRule ? `open ticket #${sameRule.number} cites the same rule` : null };
  });
}

export function publishTickets(run, github, plan, { allowSameRule = false } = {}) {
  const created = [];
  for (const item of plan) {
    if (item.errors.length || (item.warning && !allowSameRule)) continue;
    const issue = github.createIssue({ ...item.issue, labels: ['needs-triage'] });
    record(run, { kind: 'ticket', issue: issue.number, severity: item.ticket.severity, classification: item.ticket.classification });
    created.push(issue.number);
  }
  return created;
}

function inTempDir(use) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-import-'));
  try { return use(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// The agent's work is unpacked into a throw-away repository that only reads the owner's
// objects. Nothing of it reaches the owner's clone unless a person publishes it (L-25).
// Nothing is checked out and no hook runs.
function inQuarantine(run, use) {
  const { order, files } = run;
  const bytes = files.read('export/result.bundle', MAX_BUNDLE);
  if (!bytes) throw new Error('the run exported no result');
  checkBundle(bytes);
  return inTempDir((dir) => {
    const bundle = path.join(dir, 'result.bundle');
    fs.writeFileSync(bundle, bytes);
    const repo = path.join(dir, 'repo.git');
    git(dir, ['init', '-q', '--bare', repo]);
    const ownerPath = (name) => git(order.repoDir, ['rev-parse', '--path-format=absolute', '--git-path', name]).trim();
    fs.mkdirSync(path.join(repo, 'objects', 'info'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'objects', 'info', 'alternates'), `${ownerPath('objects')}\n`);
    // git accepts a bundle only if what it builds on is reachable from a reference.
    git(repo, ['update-ref', 'refs/qa-base/snapshot', order.snapshot]);
    git(repo, ['update-ref', 'refs/qa-base/base', order.baseSha]);
    git(repo, [...FSCK, 'fetch', '--no-tags', '--no-write-fetch-head', bundle, '+refs/qa-export/*:refs/qa-export/*']);
    return use(repo, dir);
  });
}

export function planPr(run, github, { allowTestChanges = false, timeLimitMs = IMPORT_TIME_MS } = {}) {
  const { order } = run;
  if (order.role !== 'fix') throw new Error('a pull request comes from a fix run');
  if (published(run).some((r) => r.kind === 'pr')) throw new Error('a pull request was already opened for this order');
  const { config } = order;
  const branch = `fix/${order.issue}-${order.orderId}`;
  if (branch === config.defaultBranch) throw new Error('refusing to push this branch');

  // The approval is checked again, and the text must be what the fix was ordered for.
  const approval = verifyApproval(github, order.issue, config);
  if (JSON.stringify(approval.ticket) !== JSON.stringify(order.ticket)) throw new Error('the ticket changed after the fix was ordered');

  return withTimeLimit(timeLimitMs, () => inQuarantine(run, (repo, dir) => {
    const prepared = checkFix(run, repo, approval, { allowTestChanges, branch });
    // Only the commit built here leaves the quarantine, as bytes that publishPr delivers.
    git(repo, ['update-ref', 'refs/qa-publish/head', prepared.head]);
    const pack = path.join(dir, 'publish.bundle');
    git(repo, ['bundle', 'create', pack, 'refs/qa-publish/head', `^${order.baseSha}`]);
    return { ...prepared, pack: fs.readFileSync(pack) };
  }));
}

function checkFix(run, repoDir, approval, { allowTestChanges, branch }) {
  const { order, files, result, evidence } = run;
  const { config } = order;
  const ref = 'refs/qa-export';
  const claimed = revParse(repoDir, `${ref}/head`);
  const [, ...parents] = git(repoDir, ['rev-list', '--parents', '-n', '1', claimed]).trim().split(' ');
  if (parents.length !== 1 || parents[0] !== order.snapshot) throw new Error('expected one commit on top of the ordered snapshot');
  const problem = treeProblem(repoDir, claimed);
  if (problem) throw new Error(`the fix tree is not acceptable: ${problem}`);

  // A new commit with the agent's files and nothing else of the agent's: no author,
  // message, date or extra header of its own reaches GitHub.
  const tree = git(repoDir, ['rev-parse', `${claimed}^{tree}`]).trim();
  const head = git(repoDir, ['-c', 'user.name=qa-fix-agent', '-c', 'user.email=agent@localhost.invalid',
    'commit-tree', tree, '-p', order.baseSha, '-m', `${text(approval.ticket.title).slice(0, 120)}\n\nRefs #${order.issue} (approved by ${order.approvedBy})\n`]).trim();

  const errors = checkDiff(repoDir, order.baseSha, head, config, { allowTestChanges });
  if (errors.length) throw new Error(`diff refused:\n- ${errors.map(clean).join('\n- ')}`);

  const reportErrors = [];
  const report = files.json('outbox/fix-report.json');
  if (!report) throw new Error('outbox/fix-report.json is missing');
  reportErrors.push(...validate(report, readSchema('fix-report')));
  if (reportErrors.length) throw new Error(`outbox/fix-report.json:\n- ${reportErrors.join('\n- ')}`);

  const tests = evidence.filter((e) => e.kind === 'command' && e.name === 'test' && e.commit === order.snapshot);
  const green = tests.find((e) => e.exitCode === 0 && e.tree === tree);
  if (!green) throw new Error('the tests did not pass on the committed code');
  const onlyTests = (e) => {
    let evidenceTree;
    try { evidenceTree = git(repoDir, ['rev-parse', `${ref}/evidence/${e.id}^{tree}`]).trim(); } catch { return false; }
    if (evidenceTree !== e.tree) return false;
    const changed = changedFiles(repoDir, order.baseSha, e.tree);
    return changed.length > 0 && changed.every(({ file }) => config.paths.tests.some((t) => matchesEntry(file.toLowerCase(), t)));
  };
  const red = tests.find((e) => e.exitCode !== 0 && !e.timedOut && e.id < green.id && onlyTests(e));
  if (!red && !report.tddException?.trim()) throw new Error('no failing test before the fix, and no written reason');

  // The test that failed has to be the test that passed: nothing that decides which tests run, or
  // what they check, may change between the failing run and the passing one. This compares file
  // contents; that the runs happened as reported is still the agent's word (L-23, L-30).
  const touched = red ? changedFiles(repoDir, red.tree, green.tree)
    .filter(({ file }) => config.paths.tests.some((e) => matchesEntry(file.toLowerCase(), e)) || isTestRunConfig(file.toLowerCase(), config)) : [];
  if (touched.length && !allowTestChanges) {
    throw new Error(`the test that failed is not the test that passed: ${touched.map((f) => clean(f.file)).join(', ')} changed between ${red.id} and ${green.id}`);
  }

  const values = {
    issue: order.issue, approvedBy: order.approvedBy, commit: head, restorePoint: order.baseSha, attempt: order.attempt,
    layer: report.layer, rootCause: text(report.rootCause), changed: bullets(report.changed.map(text)),
    notChanged: bullets(report.notChanged.map(text)), limitations: bullets(report.limitations.map(text)),
    tdd: red
      ? `${red.id} failed before the fix and ${green.id} passed after it; ${touched.length ? 'test files or test-run configuration changed in between, and a person approved it' : 'test files and test-run configuration did not change in between'}`
      : `Exception: ${text(report.tddException)}`,
    files: bullets(changedFiles(repoDir, order.baseSha, head).map((f) => `\`${text(f.file).replaceAll('`', "'")}\``)),
    checks: bullets(evidence.map((e) => `${e.id} \`${e.name}\` exit ${e.exitCode}`)),
    cost: typeof result.costUsd === 'number' ? `$${result.costUsd} (Claude Code estimate)` : 'not measured',
    notVerified: NOT_VERIFIED,
  };
  return {
    head, branch, base: config.defaultBranch,
    title: text(`${approval.ticket.title} (#${order.issue})`).slice(0, 200),
    body: fillTemplate('pull-request', values),
    fixReport: fillTemplate('fix-report', values),
  };
}

export function publishPr(run, github, plan) {
  const { order } = run;
  checkOrigin(order.repoDir, order.config.repository);
  // A person read the plan and said yes; the approval and the text must still be the same.
  const approval = verifyApproval(github, order.issue, order.config);
  if (JSON.stringify(approval.ticket) !== JSON.stringify(order.ticket)) throw new Error('the ticket changed after the fix was ordered');
  // The one commit a person approved is added to the owner's clone, with no reference.
  inTempDir((dir) => {
    const pack = path.join(dir, 'publish.bundle');
    fs.writeFileSync(pack, plan.pack);
    git(order.repoDir, [...FSCK, 'fetch', '--no-tags', '--no-write-fetch-head', pack, 'refs/qa-publish/head']);
  });
  git(order.repoDir, ['push', 'origin', `${plan.head}:refs/heads/${plan.branch}`]);
  const pr = github.createPr({ title: plan.title, body: plan.body, head: plan.branch, base: plan.base });
  github.comment(order.issue, plan.fixReport);
  github.removeLabel(order.issue, 'in-progress');
  github.addLabels(order.issue, ['fixed-needs-review']);
  record(run, { kind: 'pr', issue: order.issue, pr: pr.number, head: plan.head, attempt: order.attempt });
  return pr.number;
}

export function planVerdict(run, github, { pr, postMerge = false }) {
  const { order, files, evidence } = run;
  if (order.role !== 'verify') throw new Error('a verdict comes from an independent verify run');
  if (published(run).some((r) => r.kind === 'verdict')) throw new Error('a verdict was already posted for this order');
  const pull = github.pr(pr);
  if (postMerge) {
    if (!pull.merged) throw new Error(`#${pr} is not merged`);
    if (pull.merge_commit_sha !== order.baseSha) throw new Error('the re-check did not run on the merged commit');
  } else if (pull.head.sha !== order.baseSha) {
    throw new Error('the verification did not run on the commit under review');
  }
  const verdict = files.json('outbox/verdict.json');
  if (!verdict) throw new Error('outbox/verdict.json is missing');
  const problems = validate(verdict, readSchema('verdict'));
  if (problems.length) throw new Error(`outbox/verdict.json:\n- ${problems.join('\n- ')}`);
  const ticket = parseIssueBody(github.issue(order.issue).body);
  const proven = (ids) => ids.length > 0 && ids.every((id) => evidence.some((e) => e.id === id && e.exitCode === 0 && e.commit === order.snapshot));
  if (verdict.result === 'pass') {
    if (verdict.criteria.length < ticket.doneWhen.length) throw new Error('not every Done When criterion was checked');
    if (verdict.criteria.some((c) => c.result !== 'pass' || !proven(c.evidence))) throw new Error('a pass needs passing evidence for every criterion');
    if (!evidence.some((e) => e.kind === 'command' && e.name === 'test' && e.exitCode === 0)) throw new Error('a pass needs a passing regression run');
  }
  const body = [
    `## QA ${postMerge ? 're-check after merge' : 'verification'}: ${verdict.result}`,
    `Commit \`${order.baseSha}\`, PR #${Number(pr)}, order \`${order.orderId}\`.`,
    bullets(verdict.criteria.map((c) => `${c.result}: ${text(c.text)} (${c.evidence.join(', ') || 'no evidence'})`)),
    text(verdict.notes || ''),
    ...[...new Set(verdict.criteria.flatMap((c) => c.evidence))].map((id) => evidence.find((e) => e.id === id)).filter((e) => e?.script)
      .map((e) => `Check \`${e.name}\` (${e.id}, exit ${e.exitCode}):\n\n${text(e.script).slice(0, 800).split('\n').map((l) => `    ${l}`).join('\n')}`),
    NOT_VERIFIED,
    postMerge ? 'A person closes the ticket.' : "Merging waits for code review and a person's approval.",
  ].join('\n\n');
  return { result: verdict.result, body, pr: Number(pr) };
}

export function publishVerdict(run, github, plan) {
  const n = run.order.issue;
  const [add, remove] = plan.result === 'pass' ? ['qa-passed', 'qa-failed'] : ['qa-failed', 'qa-passed'];
  github.comment(n, plan.body);
  github.removeLabel(n, remove);
  if (plan.result === 'fail') github.removeLabel(n, 'fixed-needs-review');
  github.addLabels(n, [add]);
  record(run, { kind: 'verdict', issue: n, pr: plan.pr, result: plan.result });
}

export function planStop(run) {
  const report = run.files.json('outbox/stop-report.json');
  if (!report) throw new Error('outbox/stop-report.json is missing');
  const errors = validate(report, readSchema('stop-report'));
  if (errors.length) throw new Error(`outbox/stop-report.json:\n- ${errors.join('\n- ')}`);
  return [
    '## Fix stopped',
    bullets(report.causes.map((c) => `${text(c.cause)} | evidence: ${text(c.evidence)}`)),
    `Minimal reproducing input: ${text(report.minimalInput)}`,
    bullets(report.facts.map(text)),
    NOT_VERIFIED,
    'Suggestion: a new, clean session. Waiting for a person to approve.',
  ].join('\n\n');
}

// A person ends an order: the label is removed and, if the run never really started, the
// attempt is given back. The agent's own claim is never used for this.
export function release(order, workspace, github, { refund = false } = {}) {
  if (order.role !== 'fix') throw new Error('only a fix order holds a label');
  github.removeLabel(order.issue, 'in-progress');
  if (refund) {
    const file = path.join(workspace, order.config.projectId, 'state', 'attempts.json');
    const attempts = readJson(file, {});
    attempts[order.issue] = Math.max(0, (attempts[order.issue] || 0) - 1);
    writeJson(file, attempts);
  }
}

export { recordsDir };
