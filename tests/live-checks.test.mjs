// C-04: an agent may not start unless the three live checks passed for exactly this Claude Code,
// this Node and this version of the agent system, and the record of that cannot be written by
// the account that runs agents. No live check runs here: these tests use fake records and
// fake children, which says nothing about whether a real Claude Code enforces the guard.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TOOL_ROOT } from '../scripts/lib/config.mjs';
import { revParse } from '../scripts/lib/git.mjs';
import {
  LIVE_CHECKS, REGISTRY_FILE, verifyLiveChecks, readRegistry, assertLiveChecks, registryWritable, makeEntry, recordEntry,
  checkReport, reportPassed, runLiveChecks, parseClaudeVersion,
} from '../scripts/lib/live-checks.mjs';
import { makeProject, tempDir, write, orderFor, agentRun, fakeGitHub, sampleTicket } from './helpers.mjs';
import { renderIssue } from '../scripts/lib/ticket.mjs';

const HEAD = 'a'.repeat(40);
const NOW = new Date('2026-12-16T10:00:00Z');
const facts = { claudeVersion: '2.1.304', nodeVersion: 'v22.1.0', toolHead: HEAD };
const results = Object.fromEntries(LIVE_CHECKS.map((n) => [n, 'PASS']));
const entry = (over = {}) => ({
  recordedAt: '2026-12-10T10:00:00.000Z', expiresAt: '2027-01-09T10:00:00.000Z', recordedBy: 'person',
  ...facts, results: { ...results }, ...over,
});
const registry = (...entries) => ({ version: 1, entries });

test('parseClaudeVersion reads the version and nothing else', () => {
  assert.strictEqual(parseClaudeVersion('2.1.304 (Claude Code)\n'), '2.1.304');
  assert.strictEqual(parseClaudeVersion('Claude Code v2.1.305'), '2.1.305');
  assert.throws(() => parseClaudeVersion('no version here'), /version/);
  assert.throws(() => parseClaudeVersion(''), /version/);
});

test('a matching, recent record of three passed checks is accepted', () => {
  assert.deepStrictEqual(verifyLiveChecks(registry(entry()), facts, NOW), []);
  assert.deepStrictEqual(LIVE_CHECKS, ['guard-smoke', 'guard-smoke-broken', 'hostile-project']);
});

test('a missing, old, failed or different record is refused', () => {
  const cases = [
    ['no entries', registry(), /no record/],
    ['not a registry', 'x', /registry/],
    ['wrong version of the format', { version: 2, entries: [entry()] }, /registry/],
    ['another Claude Code', registry(entry({ claudeVersion: '2.1.305' })), /Claude Code 2\.1\.305.*not 2\.1\.304|Claude Code/],
    ['another Node', registry(entry({ nodeVersion: 'v24.0.0' })), /Node/],
    ['another version of the agent system', registry(entry({ toolHead: 'b'.repeat(40) })), /agent system/],
    ['a failed check', registry(entry({ results: { ...results, 'hostile-project': 'FAIL' } })), /hostile-project/],
    ['a missing check', registry(entry({ results: { 'guard-smoke': 'PASS', 'hostile-project': 'PASS' } })), /guard-smoke-broken/],
    ['an unknown result', registry(entry({ results: { ...results, 'guard-smoke': 'MAYBE' } })), /guard-smoke/],
    ['expired', registry(entry({ expiresAt: '2026-12-15T10:00:00.000Z' })), /expired/],
    ['recorded in the future', registry(entry({ recordedAt: '2027-02-01T00:00:00.000Z', expiresAt: '2027-03-01T00:00:00.000Z' })), /future/],
    ['malformed entry', registry({ ...entry(), claudeVersion: 5 }), /malformed|Claude Code/],
    ['an entry that is not an object', registry(null, 'x'), /no record|malformed/],
  ];
  for (const [name, data, expected] of cases) {
    const errors = verifyLiveChecks(data, facts, NOW);
    assert.ok(errors.length, `${name} must be refused`);
    assert.match(errors.join('; '), expected, name);
  }
});

test('one good entry is enough, an old failed one beside it does not matter, and a bad one never helps', () => {
  const old = entry({ claudeVersion: '2.0.1', results: { ...results, 'guard-smoke': 'FAIL' } });
  assert.deepStrictEqual(verifyLiveChecks(registry(old, entry()), facts, NOW), []);
  const failedHere = entry({ results: { ...results, 'guard-smoke-broken': 'FAIL' } });
  assert.ok(verifyLiveChecks(registry(failedHere), facts, NOW).length);
});

test('the record file: missing, damaged, huge or a link is refused', (t) => {
  const dir = tempDir(t);
  assert.throws(() => readRegistry(path.join(dir, 'none.json')), /no record of live checks/);
  assert.throws(() => readRegistry(write(path.join(dir, 'bad.json'), '{ nope')), /damaged/);
  assert.throws(() => readRegistry(write(path.join(dir, 'big.json'), ' '.repeat(300 * 1024))), /too large/);
  const good = write(path.join(dir, 'good.json'), registry(entry()));
  assert.deepStrictEqual(readRegistry(good), registry(entry()));
  const link = path.join(dir, 'link.json');
  try { fs.symlinkSync(good, link, 'file'); } catch { return; } // Windows may refuse links without a privilege
  assert.throws(() => readRegistry(link), /link/);
});

test('the account that runs agents may not be able to write the record, and this is measured', (t) => {
  const dir = tempDir(t);
  const file = write(path.join(dir, 'live-checks.json'), registry(entry()));
  const reasons = registryWritable(file);
  assert.ok(reasons.length, 'this test account owns the folder, so it can write there');
  assert.match(reasons.join('; '), /writable/);
  assert.ok(registryWritable(path.join(dir, 'missing', 'live-checks.json')).length, 'a record that cannot be located is not safe either');
  // Not writable by this account: injected, since the test account owns every folder it makes.
  const same = (f) => f;
  const noWrite = { canWrite: () => false, realPath: same };
  assert.deepStrictEqual(registryWritable(file, noWrite), []);
  assert.ok(registryWritable(file, { ...noWrite, canWrite: (p) => p === file }).length, 'a writable file alone is enough to refuse');
  assert.ok(registryWritable(file, { ...noWrite, canWrite: (p) => p === dir }).length, 'a writable folder alone is enough to refuse');
});

test('every folder above the record is measured, up to the root, because the one who can write it can replace the folder below', (t) => {
  const dir = tempDir(t);
  const file = write(path.join(dir, 'a', 'b', 'live-checks.json'), registry(entry()));
  const absolute = path.resolve(file);
  const same = (f) => f;
  const tried = [];
  assert.deepStrictEqual(registryWritable(file, { canWrite: (p) => { tried.push(p); return false; }, realPath: same }), []);
  const expected = [absolute];
  for (let d = path.dirname(absolute); ; d = path.dirname(d)) { expected.push(d); if (path.dirname(d) === d) break; }
  assert.deepStrictEqual(tried, expected, 'the file, its folder and each folder above it, root last');
  assert.ok(expected.length >= 4);
  // Writable only one or two levels up, or only at the root: each alone refuses.
  const parent = path.dirname(path.dirname(absolute));
  const root = path.parse(absolute).root;
  for (const only of [path.dirname(absolute), parent, path.dirname(parent), root]) {
    const reasons = registryWritable(file, { canWrite: (p) => p === only, realPath: same });
    assert.strictEqual(reasons.length, 1, only);
    assert.match(reasons[0], /writable by this account/);
  }
  assert.match(registryWritable(file, { canWrite: (p) => p === parent, realPath: same })[0], /above the record/);
  // And through the gate: a record in a good folder is still refused when a folder above is writable.
  const base = { registryFile: file, toolHead: HEAD, claudeVersion: () => '2.1.304', nodeVersion: 'v22.1.0', now: NOW };
  assert.doesNotThrow(() => assertLiveChecks({ ...base, isWritable: (f) => registryWritable(f, { canWrite: () => false, realPath: same }) }));
  assert.throws(() => assertLiveChecks({ ...base, isWritable: (f) => registryWritable(f, { canWrite: (p) => p === parent, realPath: same }) }), /writable/);
});

test('a record reached through a link or a junction is not where it looks, so a replaced folder cannot pass', (t) => {
  const base = fs.realpathSync.native(tempDir(t));
  const real = path.join(base, 'real');
  const evil = write(path.join(real, 'live-checks.json'), registry(entry()));
  const noWrite = { canWrite: () => false };
  assert.deepStrictEqual(registryWritable(evil, noWrite), [], 'the plain path is fine when nothing is writable');
  const viaLink = path.join(base, 'trusted');
  try { fs.symlinkSync(real, viaLink, 'junction'); } catch { return; } // no link possible here: nothing to test
  const reasons = registryWritable(path.join(viaLink, 'live-checks.json'), noWrite);
  assert.ok(reasons.length, 'a folder that is really a junction to another place is refused');
  assert.match(reasons.join('; '), /link or a junction/);
  assert.match(registryWritable(evil, { canWrite: () => false, realPath: () => { throw new Error('x'); } }).join(';'), /cannot be determined/);
});

test('the place of the record is fixed: not an option, not the environment, not the order', (t) => {
  assert.ok(REGISTRY_FILE === null || (path.isAbsolute(REGISTRY_FILE) && path.basename(REGISTRY_FILE) === 'live-checks.json'));
  if (process.platform === 'win32') assert.strictEqual(REGISTRY_FILE, 'C:\\qa-exchange\\live-checks.json');
  const source = fs.readFileSync(path.join(TOOL_ROOT, 'scripts', 'lib', 'live-checks.mjs'), 'utf8');
  assert.ok(!/process\.env/.test(source), 'no environment variable can name another record');

  // The launcher hands the fixed place to the gate whatever it is given: an option for another
  // record, or an order kept in another folder, change nothing.
  const p = makeProject(t);
  const github = fakeGitHub();
  const { title, body } = renderIssue(sampleTicket(), { projectId: 'fixture', commit: 'x', environment: 'local-test', evidence: [] });
  github.createIssue({ title, body, labels: [] });
  github.approve(1);
  const order = orderFor(p, 'fix', { issue: '1' }, { github });
  const elsewhere = write(path.join(p.agentWs, 'live-checks.json'), registry(entry()));
  const seen = [];
  const spy = { assertLiveChecks: (a) => { seen.push(a.registryFile); return {}; } };
  agentRun(p, order, { dryRun: true, registry: elsewhere }, spy);
  agentRun(p, order, { dryRun: true }, spy);
  assert.deepStrictEqual(seen, [REGISTRY_FILE, REGISTRY_FILE]);
  assert.notStrictEqual(seen[0], elsewhere);

  // The commands refuse an option for another record before they do anything.
  const env = { ...process.env, QA_LIVE_CHECKS_REGISTRY: elsewhere };
  delete env.QA_RUN_CONTEXT;
  for (const args of [['run-agent.mjs', '--order', p.exchange, '--workspace', p.agentWs, '--registry', elsewhere],
    ['live-checks.mjs', 'status', '--registry', elsewhere], ['live-checks.mjs', 'record', '--report', elsewhere, '--registry', elsewhere],
    ['live-checks.mjs', 'run', '--out', path.join(p.agentWs, 'r.json'), '--registry', elsewhere]]) {
    const r = spawnSync(process.execPath, [path.join(TOOL_ROOT, 'scripts', args[0]), ...args.slice(1)], { env, encoding: 'utf8' });
    assert.notStrictEqual(r.status, 0, args.join(' '));
    assert.match(r.stderr, /fixed place; it cannot be chosen/, args.join(' '));
  }
  assert.ok(!fs.existsSync(path.join(p.agentWs, 'r.json')));
});

test('assertLiveChecks needs a readable record that matches, in a place the agent cannot write', (t) => {
  const dir = tempDir(t);
  const file = write(path.join(dir, 'live-checks.json'), registry(entry()));
  const base = { registryFile: file, toolHead: HEAD, claudeVersion: () => '2.1.304', nodeVersion: 'v22.1.0', now: NOW, isWritable: () => [] };
  assert.doesNotThrow(() => assertLiveChecks(base));
  assert.throws(() => assertLiveChecks({ ...base, claudeVersion: () => '2.1.400' }), /Claude Code/);
  assert.throws(() => assertLiveChecks({ ...base, nodeVersion: 'v18.0.0' }), /Node/);
  assert.throws(() => assertLiveChecks({ ...base, toolHead: 'c'.repeat(40) }), /agent system/);
  assert.throws(() => assertLiveChecks({ ...base, registryFile: path.join(dir, 'none.json') }), /no record of live checks/);
  assert.throws(() => assertLiveChecks({ ...base, isWritable: () => ['the folder is writable by this account'] }), /writable/);
  assert.throws(() => assertLiveChecks({ ...base, claudeVersion: () => { throw new Error('claude not found'); } }), /claude not found/);
  // The real measurement: this account can write the folder, so the record would not count.
  const { isWritable, ...real } = base;
  assert.throws(() => assertLiveChecks(real), /writable/);
});

test('the launcher refuses to run without a valid record, after the isolation check and before anything is built', (t) => {
  const p = makeProject(t);
  const github = fakeGitHub();
  const { title, body } = renderIssue(sampleTicket(), { projectId: 'fixture', commit: 'x', environment: 'local-test', evidence: [] });
  github.createIssue({ title, body, labels: [] });
  github.approve(1);
  const order = orderFor(p, 'fix', { issue: '1' }, { github });
  const registryFile = path.join(p.exchange, 'live-checks.json');
  const head = revParse(TOOL_ROOT, 'HEAD');
  const live = { registryFile, claudeVersion: () => '2.1.304', nodeVersion: process.version, isWritable: () => [] };
  const real = { assertLiveChecks: undefined };
  const approved = () => entry({ toolHead: head, nodeVersion: process.version, recordedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 864e5).toISOString() });

  // No record at all.
  assert.throws(() => agentRun(p, order, {}, { ...real, live }), /no record of live checks/);
  assert.ok(!fs.existsSync(path.join(p.agentWs, 'fixture')), 'nothing was built');
  // A record for another Claude Code version.
  write(registryFile, registry(entry({ toolHead: head, nodeVersion: process.version, claudeVersion: '2.0.0' })));
  assert.throws(() => agentRun(p, order, {}, { ...real, live }), /Claude Code/);
  // Matching record, but the agent account could write it.
  write(registryFile, registry(entry({ toolHead: head, nodeVersion: process.version, recordedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 864e5).toISOString() })));
  assert.throws(() => agentRun(p, order, { registry: registryFile }, { ...real, live: { ...live, isWritable: undefined } }), /writable/);
  // A record inside the agent's own workspace is never believed.
  const inside = write(path.join(p.agentWs, 'live-checks.json'), fs.readFileSync(registryFile, 'utf8'));
  assert.throws(() => agentRun(p, order, {}, { ...real, live: { ...live, registryFile: inside, isWritable: undefined } }), /writable/);
  // Matching record in a place that cannot be written: allowed, also as a dry run.
  assert.ok(agentRun(p, order, { dryRun: true }, { ...real, live }).dryRun);
  // The same record with a later entry that records a failed check: the earlier approval is gone.
  write(registryFile, registry(approved(), approved(), entry({ toolHead: head, nodeVersion: process.version, results: { ...results, 'hostile-project': 'FAIL' } })));
  assert.throws(() => agentRun(p, order, { dryRun: true }, { ...real, live }), /cancels any earlier approval.*hostile-project/);
  assert.throws(() => agentRun(p, order, {}, { ...real, live }), /cancels any earlier approval/);
  assert.ok(!fs.existsSync(path.join(p.agentWs, 'fixture')), 'nothing was built');
  // A pass recorded after the failure approves again.
  write(registryFile, registry(approved(), entry({ toolHead: head, nodeVersion: process.version, results: { ...results, 'hostile-project': 'FAIL' } }), approved()));
  assert.ok(agentRun(p, order, {}, { ...real, live }).ctx);
});

test('the isolation check still comes first', (t) => {
  const p = makeProject(t);
  const github = fakeGitHub();
  const { title, body } = renderIssue(sampleTicket(), { projectId: 'fixture', commit: 'x', environment: 'local-test', evidence: [] });
  github.createIssue({ title, body, labels: [] });
  github.approve(1);
  const order = orderFor(p, 'fix', { issue: '1' }, { github });
  assert.throws(() => agentRun(p, order, {}, { assertLiveChecks: undefined, probeIsolation: () => ({ isolated: false, reasons: ['can publish'] }) }), /may not run agents.*can publish/);
});

test('recording: a well formed report for this exact version becomes a record, a pass or a failure', (t) => {
  const dir = tempDir(t);
  const report = { kind: 'live-check-report', ...facts, results: { ...results } };
  assert.deepStrictEqual(checkReport(report, HEAD), []);
  const bad = [
    [{ ...report, results: { ...results, 'guard-smoke': 'MAYBE' } }, /guard-smoke/],
    [{ ...report, results: { 'guard-smoke': 'PASS' } }, /guard-smoke-broken/],
    [{ ...report, toolHead: 'd'.repeat(40) }, /agent system/],
    [{ ...report, claudeVersion: 'latest' }, /Claude Code version/],
    [{ ...report, nodeVersion: undefined }, /Node/],
    [{ ...report, kind: 'other' }, /not a live check report/],
    ['text', /not a live check report/],
  ];
  for (const [r, expected] of bad) assert.match(checkReport(r, HEAD).join('; '), expected);

  const file = path.join(dir, 'live-checks.json');
  recordEntry(file, makeEntry(report, { now: NOW, days: 30 }));
  assert.deepStrictEqual(verifyLiveChecks(readRegistry(file), facts, NOW), []);
  assert.strictEqual(readRegistry(file).entries[0].recordedBy, 'person');
  assert.strictEqual(readRegistry(file).entries[0].expiresAt, '2027-01-15T10:00:00.000Z');
  // The record keeps the newest entries only, so that it cannot grow without end.
  for (let i = 0; i < 30; i += 1) recordEntry(file, makeEntry(report, { now: new Date(NOW.getTime() + i * 1000), days: 30 }));
  assert.ok(readRegistry(file).entries.length <= 20);
  assert.throws(() => makeEntry(report, { now: NOW, days: 365 }), /days/);
  assert.throws(() => makeEntry({ ...report, results: { ...results, 'guard-smoke': 'MAYBE' } }, { now: NOW, days: 30 }), /guard-smoke/);
  // The folder is never made on the way.
  assert.throws(() => recordEntry(path.join(dir, 'no', 'such', 'live-checks.json'), makeEntry(report, { now: NOW })), /does not exist/);
  assert.ok(!fs.existsSync(path.join(dir, 'no')));
});

test('a failed report is a real record: it is accepted as a report and it cancels the earlier approval', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'live-checks.json');
  const pass = { kind: 'live-check-report', ...facts, results: { ...results } };
  const fail = { ...pass, results: { ...results, 'hostile-project': 'FAIL' } };
  assert.ok(reportPassed(pass));
  assert.ok(!reportPassed(fail));
  assert.ok(!reportPassed({ ...pass, results: { ...results, 'guard-smoke': 'MAYBE' } }));
  assert.deepStrictEqual(checkReport(fail, HEAD), [], 'a failure is well formed, so a person can record it');

  recordEntry(file, makeEntry(pass, { now: NOW, days: 30 }));
  assert.deepStrictEqual(verifyLiveChecks(readRegistry(file), facts, NOW), []);
  const base = { registryFile: file, toolHead: HEAD, claudeVersion: () => '2.1.304', nodeVersion: 'v22.1.0', now: NOW, isWritable: () => [] };
  assert.doesNotThrow(() => assertLiveChecks(base));

  // The same version fails later: the approval from before no longer counts, although it has not expired.
  recordEntry(file, makeEntry(fail, { now: new Date(NOW.getTime() + 60000), days: 30 }));
  assert.strictEqual(readRegistry(file).entries.length, 2);
  assert.strictEqual(readRegistry(file).entries[1].results['hostile-project'], 'FAIL');
  const errors = verifyLiveChecks(readRegistry(file), facts, new Date(NOW.getTime() + 120000));
  assert.match(errors.join('; '), /cancels any earlier approval.*hostile-project/);
  assert.throws(() => assertLiveChecks({ ...base, now: new Date(NOW.getTime() + 120000) }), /cancels any earlier approval/);

  // Only a later pass brings it back.
  recordEntry(file, makeEntry(pass, { now: new Date(NOW.getTime() + 180000), days: 30 }));
  assert.doesNotThrow(() => assertLiveChecks({ ...base, now: new Date(NOW.getTime() + 240000) }));
});

test('which later records cancel an approval, and which do not', () => {
  const ok = entry();
  const failHere = (over = {}) => entry({ results: { ...results, 'guard-smoke': 'FAIL' }, ...over });
  const refused = (r) => verifyLiveChecks(r, facts, NOW);
  // The same Claude Code failing later cancels, whatever commit or Node it ran with.
  assert.match(refused(registry(ok, failHere())).join(), /cancels/);
  assert.match(refused(registry(ok, failHere({ toolHead: 'b'.repeat(40) }))).join(), /cancels/);
  assert.match(refused(registry(ok, failHere({ nodeVersion: 'v24.0.0' }))).join(), /cancels/);
  // A check that is missing or unknown in a later record is not a pass either.
  assert.match(refused(registry(ok, entry({ results: { 'guard-smoke': 'PASS' } }))).join(), /cancels.*guard-smoke-broken/);
  // Another Claude Code failing says nothing about this one.
  assert.deepStrictEqual(refused(registry(ok, failHere({ claudeVersion: '2.2.0' }))), []);
  // A failure from before the approval is history: the approval came after it.
  assert.deepStrictEqual(refused(registry(failHere(), ok)), []);
  // Failure, then a pass for something else: the failure still stands.
  assert.match(refused(registry(ok, failHere(), entry({ toolHead: 'c'.repeat(40) }))).join(), /cancels/);
  assert.match(refused(registry(ok, failHere(), entry({ claudeVersion: '2.2.0' }))).join(), /cancels/);
  // The order of the entries decides, not the dates in them: a failure with an old date still
  // comes after the approval that was written before it.
  assert.match(refused(registry(ok, failHere({ recordedAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-31T00:00:00.000Z' }))).join(), /cancels/);
  // A failure does not expire: a long time later it still blocks until a pass is recorded.
  const later = new Date('2026-12-30T10:00:00Z');
  assert.match(verifyLiveChecks(registry(entry({ expiresAt: '2027-01-09T10:00:00.000Z' }), failHere({ expiresAt: '2026-12-11T10:00:00.000Z' })), facts, later).join(), /cancels/);
  // A damaged entry after the approval might be a failure: it blocks if it could be this Claude Code.
  assert.match(refused(registry(ok, { ...entry(), recordedAt: 'never' })).join(), /malformed and could be a failed check/);
  assert.match(refused(registry(ok, 'garbage')).join(), /malformed and could be a failed check/);
  assert.match(refused(registry(ok, { ...entry(), claudeVersion: 5 })).join(), /malformed/);
  // ...but not when it is plainly about another Claude Code, or came before the approval.
  assert.deepStrictEqual(refused(registry(ok, { ...entry(), claudeVersion: '2.2.0', recordedAt: 'never' })), []);
  assert.deepStrictEqual(refused(registry({ ...entry(), recordedAt: 'never' }, ok)), []);
});

test('running the checks: a child that fails, hangs or lies about its result is a FAIL', (t) => {
  const calls = [];
  const spawn = (cmd, args) => {
    calls.push(args.slice(1).join(' '));
    const script = path.basename(args[0]);
    if (script === 'hostile-project.mjs') return { status: 1, stdout: 'RESULT: FAIL\n', stderr: '' };
    return { status: 0, stdout: 'RESULT: PASS\n', stderr: '' };
  };
  const report = runLiveChecks({ toolRoot: TOOL_ROOT, facts, spawn });
  assert.strictEqual(report.kind, 'live-check-report');
  assert.deepStrictEqual(report.results, { 'guard-smoke': 'PASS', 'guard-smoke-broken': 'PASS', 'hostile-project': 'FAIL' });
  assert.deepStrictEqual(calls, ['', '--broken', '']);
  // Exit 0 without the RESULT line, a timeout and a crash are not passes.
  for (const answer of [{ status: 0, stdout: 'ok\n' }, { status: null, error: { code: 'ETIMEDOUT' }, stdout: 'RESULT: PASS' }, { status: 0, stdout: 'RESULT: PASS\nRESULT: FAIL\n' }, { status: 1, stdout: 'RESULT: PASS\n' }]) {
    const r = runLiveChecks({ toolRoot: TOOL_ROOT, facts, spawn: () => answer });
    assert.ok(Object.values(r.results).every((v) => v === 'FAIL'), JSON.stringify(answer));
  }
});

test('live-checks.mjs: facts work anywhere, recording refuses agents and anyone without a terminal', (t) => {
  const script = path.join(TOOL_ROOT, 'scripts', 'live-checks.mjs');
  const dir = tempDir(t);
  const env = { ...process.env };
  delete env.QA_RUN_CONTEXT;
  const factsOut = spawnSync(process.execPath, [script, 'facts'], { env, encoding: 'utf8' });
  const parsed = JSON.parse(factsOut.stdout);
  assert.strictEqual(parsed.toolHead, revParse(TOOL_ROOT, 'HEAD'));
  assert.strictEqual(parsed.nodeVersion, process.version);

  const report = write(path.join(dir, 'report.json'), { kind: 'live-check-report', ...parsed, claudeVersion: '2.1.304', results });
  const args = ['record', '--report', report];
  const asAgent = spawnSync(process.execPath, [script, ...args], { env: { ...env, QA_RUN_CONTEXT: 'x' }, encoding: 'utf8' });
  assert.match(asAgent.stderr, /may not/);
  const noTerminal = spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8', input: 'yes\n' });
  assert.match(noTerminal.stderr, /person at a terminal/);
  assert.ok(!fs.existsSync(path.join(dir, 'live-checks.json')), 'nothing was recorded');
  // A failed report is not a way round the terminal either.
  const failed = write(path.join(dir, 'failed.json'), { kind: 'live-check-report', ...parsed, claudeVersion: '2.1.304', results: { ...results, 'guard-smoke': 'FAIL' } });
  const failedNoTerminal = spawnSync(process.execPath, [script, 'record', '--report', failed], { env, encoding: 'utf8', input: 'yes\n' });
  assert.match(failedNoTerminal.stderr, /person at a terminal/);

  // status takes no place; it measures the fixed one, and refuses whatever it finds there.
  const status = spawnSync(process.execPath, [script, 'status'], { env, encoding: 'utf8' });
  assert.notStrictEqual(status.status, 0);
  assert.match(status.stderr + status.stdout, /no record of live checks|writable|cannot be trusted|Claude Code|fixed|platform/);
});
