// C-04: the gate between "the automated tests pass" and "an agent may run". The three live
// checks (tests/live/*.mjs) show that a real Claude Code obeys the guard. They depend on the
// Claude Code version (L-11), so a run needs a record that they passed for exactly this
// Claude Code, this Node and this commit of the agent system.
//
// Who writes the record: a person, with scripts/live-checks.mjs record, in the owner account.
// Who reads it: the launcher, in the account that runs agents. That account must not be able
// to write it, and this is measured here instead of assumed. A record the agent account could
// write proves nothing: an agent could forge it.
//
// This module is not a live check. It does not show that Claude Code obeys the guard; it only
// stops a run that has no recent record saying someone saw it do so.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findProgram } from './programs.mjs';

// The record has one place, written here and nowhere else. It is not an argument, not an
// environment variable and not derived from the order: whoever starts a run, or whatever an
// agent leaves behind, cannot point the launcher at another record. Changing the place is a
// change of this line, which goes through review and is pinned like the rest of the code.
export const REGISTRY_FILE = process.platform === 'win32' ? 'C:\\qa-exchange\\live-checks.json' : null;

export const LIVE_CHECKS = ['guard-smoke', 'guard-smoke-broken', 'hostile-project'];
export const MAX_DAYS = 90;
const KEEP_ENTRIES = 20;
const MAX_BYTES = 256 * 1024;
const SHA = /^[0-9a-f]{40}$/;
const CLAUDE_VERSION = /^\d+\.\d+\.\d+$/;
const NODE_VERSION = /^v\d+\.\d+\.\d+$/;
const FUTURE_SLACK_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function parseClaudeVersion(text) {
  const m = String(text || '').match(/(?<![\d.])(\d+\.\d+\.\d+)(?![\d.])/);
  if (!m) throw new Error('could not read the Claude Code version from "claude --version"');
  return m[1];
}

export function readClaudeVersion(spawn = spawnSync) {
  const r = spawn(findProgram('claude'), ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  if (r.error || r.status !== 0) throw new Error(`"claude --version" failed: ${r.error?.message || String(r.stderr || '').slice(0, 200)}`);
  return parseClaudeVersion(r.stdout);
}

const isDate = (s) => typeof s === 'string' && !Number.isNaN(Date.parse(s));

function entryProblem(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return 'is not an object';
  if (!CLAUDE_VERSION.test(e.claudeVersion || '')) return 'has no Claude Code version';
  if (!NODE_VERSION.test(e.nodeVersion || '')) return 'has no Node version';
  if (!SHA.test(e.toolHead || '')) return 'has no agent system commit';
  if (!isDate(e.recordedAt) || !isDate(e.expiresAt)) return 'has no valid dates';
  if (!e.results || typeof e.results !== 'object' || Array.isArray(e.results)) return 'has no results';
  return null;
}

// Returns the reasons a run may not start; an empty list means the record is good.
//
// Entries are in the order a person recorded them, so a later entry is a newer word. A record
// of a failed check for this Claude Code cancels every approval before it: only a later entry
// that passes for the current setup approves again. Position is used, not the dates in the
// entries, so that a date cannot put an old approval after a newer failure.
export function verifyLiveChecks(registry, facts, now = new Date()) {
  if (!registry || typeof registry !== 'object' || registry.version !== 1 || !Array.isArray(registry.entries)) {
    return ['the record of live checks is not a valid registry'];
  }
  if (!registry.entries.length) return ['no record of live checks'];
  const malformed = [];
  const blockers = [];
  const reasons = [];
  let approvedAt = -1;
  for (const [index, e] of registry.entries.entries()) {
    const problem = entryProblem(e);
    if (problem) {
      malformed.push(`entry ${index + 1} is malformed: it ${problem}`);
      // A damaged entry might be a failure; it blocks when it could be about this Claude Code.
      if (!e || typeof e !== 'object' || !CLAUDE_VERSION.test(e.claudeVersion || '') || e.claudeVersion === facts.claudeVersion) {
        blockers.push({ index, text: `entry ${index + 1} is malformed and could be a failed check` });
      }
      continue;
    }
    const notPassed = LIVE_CHECKS.filter((name) => e.results[name] !== 'PASS');
    if (notPassed.length && e.claudeVersion === facts.claudeVersion) {
      blockers.push({ index, text: `${notPassed.join(', ')} did not pass for Claude Code ${e.claudeVersion} (recorded ${e.recordedAt})` });
    }
    const why = [];
    if (e.claudeVersion !== facts.claudeVersion) why.push(`it was recorded for Claude Code ${e.claudeVersion}, not ${facts.claudeVersion}`);
    if (e.nodeVersion !== facts.nodeVersion) why.push(`it was recorded for Node ${e.nodeVersion}, not ${facts.nodeVersion}`);
    if (e.toolHead !== facts.toolHead) why.push(`it was recorded for another version of the agent system (${e.toolHead.slice(0, 7)}, not ${facts.toolHead.slice(0, 7)})`);
    for (const name of notPassed) why.push(`${name} did not pass`);
    const recorded = Date.parse(e.recordedAt);
    const expires = Date.parse(e.expiresAt);
    if (recorded > now.getTime() + FUTURE_SLACK_MS) why.push('it was recorded in the future');
    if (expires <= now.getTime()) why.push('it expired');
    if (expires - recorded > MAX_DAYS * DAY_MS) why.push(`it is valid for more than ${MAX_DAYS} days`);
    if (!why.length) approvedAt = index;
    else reasons.push({ at: recorded, why });
  }
  const newer = blockers.filter((b) => b.index > approvedAt).pop();
  if (newer) {
    return [`a later record blocks the run, and cancels any earlier approval: ${newer.text}; run the live checks again and record a pass`, ...malformed];
  }
  if (approvedAt >= 0) return [];
  if (!reasons.length) return malformed;
  // The newest record is the one a person looked at last, so it explains the refusal.
  reasons.sort((x, y) => y.at - x.at);
  return [`no record of live checks fits this setup (newest: ${reasons[0].why.join('; ')})`, ...malformed];
}

export function readRegistry(file) {
  let stat;
  try { stat = fs.lstatSync(file); } catch { throw new Error(`no record of live checks (${file} does not exist)`); }
  if (stat.isSymbolicLink()) throw new Error('the record of live checks is a link');
  if (!stat.isFile()) throw new Error('the record of live checks is not a file');
  if (stat.size > MAX_BYTES) throw new Error('the record of live checks is too large');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error('the record of live checks is damaged'); }
}

// Can this account change the thing? Tried for real: a file by opening it for writing, a folder
// by creating a file and a subfolder in it (both are removed again at once).
const defaultCanWrite = (target) => {
  try {
    if (fs.lstatSync(target).isDirectory()) {
      let can = false;
      const file = path.join(target, `.live-checks-probe-${process.pid}`);
      try { fs.writeFileSync(file, '', { flag: 'wx' }); can = true; } catch { /* not allowed */ }
      fs.rmSync(file, { force: true });
      const folder = path.join(target, `.live-checks-probe-dir-${process.pid}`);
      try { fs.mkdirSync(folder); can = true; } catch { /* not allowed */ }
      fs.rmSync(folder, { recursive: true, force: true });
      return can;
    }
    fs.closeSync(fs.openSync(target, 'r+'));
    return true;
  } catch { return false; }
};

const samePath = (a, b) => (process.platform === 'win32' ? path.normalize(a).toLowerCase() === path.normalize(b).toLowerCase() : path.normalize(a) === path.normalize(b));

// Measures whether this account can change the record, by trying: the file, its folder and
// every folder above it up to the root. Whoever can write one of those can rename the folder
// below it and put another record in its place. A path that goes through a link or a junction
// is refused too, because the record would then sit somewhere else than where it looks.
// Not measured: a right to rename or delete a folder without a right to create anything in
// its parent (L-35). The account's rights at the root and the folders are checked by a person.
export function registryWritable(file, { canWrite = defaultCanWrite, realPath = (p) => fs.realpathSync.native(p) } = {}) {
  const reasons = [];
  if (!fs.existsSync(file)) return [`the record ${file} cannot be located, so it cannot be measured`];
  const absolute = path.resolve(file);
  let real = null;
  try { real = realPath(absolute); } catch { reasons.push('the real location of the record cannot be determined'); }
  if (real && !samePath(real, absolute)) reasons.push(`the record is not where its path says: it is at ${real}, behind a link or a junction`);
  if (canWrite(absolute)) reasons.push('the record file is writable by this account');
  let folder = path.dirname(absolute);
  for (let first = true; ; first = false) {
    if (canWrite(folder)) reasons.push(first ? 'the folder of the record is writable by this account' : `a folder above the record is writable by this account: ${folder}`);
    const up = path.dirname(folder);
    if (up === folder) break;
    folder = up;
  }
  return reasons;
}

export function assertLiveChecks({
  registryFile, toolHead, claudeVersion = readClaudeVersion, nodeVersion = process.version,
  now = new Date(), isWritable = registryWritable,
}) {
  if (!registryFile) throw new Error('no fixed location of the record of live checks is defined for this platform');
  const registry = readRegistry(registryFile);
  const writable = isWritable(registryFile);
  if (writable.length) throw new Error(`the record of live checks cannot be trusted, it is writable: ${writable.join('; ')}`);
  const facts = { claudeVersion: claudeVersion(), nodeVersion, toolHead };
  const errors = verifyLiveChecks(registry, facts, now);
  if (errors.length) throw new Error(`live checks are required before an agent may run:\n- ${errors.join('\n- ')}`);
  return facts;
}

// What the agent account produces after it ran the three checks. It is a claim: the person
// who records it reads it, and checkReport only refuses what is plainly not a pass.
export function runLiveChecks({ toolRoot, facts, spawn = spawnSync, now = new Date(), minutes = 10 }) {
  const flags = { 'guard-smoke': [], 'guard-smoke-broken': ['--broken'], 'hostile-project': [] };
  const results = {};
  for (const name of LIVE_CHECKS) {
    const script = path.join(toolRoot, 'tests', 'live', `${name.replace('-broken', '')}.mjs`);
    const r = spawn(process.execPath, [script, ...flags[name]], {
      cwd: toolRoot, encoding: 'utf8', windowsHide: true, timeout: minutes * 60000, maxBuffer: 8 * 1024 * 1024,
    });
    const lines = String(r.stdout || '').split(/\r?\n/).filter((l) => /^RESULT: /.test(l));
    results[name] = !r.error && r.status === 0 && lines.length === 1 && lines[0] === 'RESULT: PASS' ? 'PASS' : 'FAIL';
  }
  return { kind: 'live-check-report', ...facts, createdAt: now.toISOString(), results };
}

// A report says what each check gave, pass or fail. checkReport refuses only a report that is
// not well formed or is for another version of the agent system; reportPassed says whether all
// three passed. A failure is recorded as well, because a failure has to cancel older approvals.
export function checkReport(report, localHead) {
  if (!report || typeof report !== 'object' || report.kind !== 'live-check-report') return ['not a live check report'];
  const errors = [];
  if (!CLAUDE_VERSION.test(report.claudeVersion || '')) errors.push('the report has no valid Claude Code version');
  if (!NODE_VERSION.test(report.nodeVersion || '')) errors.push('the report has no valid Node version');
  if (!SHA.test(report.toolHead || '')) errors.push('the report has no agent system commit');
  else if (report.toolHead !== localHead) errors.push('the report was made for another version of the agent system');
  for (const name of LIVE_CHECKS) if (!['PASS', 'FAIL'].includes(report.results?.[name])) errors.push(`the report has no result (PASS or FAIL) for ${name}`);
  return errors;
}

export const reportPassed = (report) => LIVE_CHECKS.every((name) => report?.results?.[name] === 'PASS');

export function makeEntry(report, { now = new Date(), days = 30 } = {}) {
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new Error(`days must be a whole number from 1 to ${MAX_DAYS}`);
  const errors = checkReport(report, report?.toolHead);
  if (errors.length) throw new Error(errors.join('; '));
  return {
    recordedAt: now.toISOString(), expiresAt: new Date(now.getTime() + days * DAY_MS).toISOString(), recordedBy: 'person',
    claudeVersion: report.claudeVersion, nodeVersion: report.nodeVersion, toolHead: report.toolHead,
    results: Object.fromEntries(LIVE_CHECKS.map((n) => [n, report.results[n]])),
  };
}

// Appends one entry. The folder is never created here: it has to exist with the permissions a
// person gave it, and a folder made on the way would get whatever its parent happens to allow.
export function recordEntry(file, entry) {
  let registry = { version: 1, entries: [] };
  if (fs.existsSync(file)) {
    registry = readRegistry(file);
    if (registry.version !== 1 || !Array.isArray(registry.entries)) throw new Error('the existing record is not a valid registry; it was not changed');
  } else if (!fs.existsSync(path.dirname(file))) {
    throw new Error(`the folder ${path.dirname(file)} does not exist; create it with the documented permissions first (docs/en/isolation-setup.md)`);
  }
  registry.entries = [...registry.entries, entry].slice(-KEEP_ENTRIES);
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(registry, null, 2)}\n`);
  fs.renameSync(temp, file);
}

export function readCappedJson(file, maxBytes = 64 * 1024) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('the report is not a plain file');
  if (stat.size > maxBytes) throw new Error('the report is too large');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error('the report is not valid JSON'); }
}
