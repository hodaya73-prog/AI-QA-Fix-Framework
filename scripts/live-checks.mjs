#!/usr/bin/env node
// C-04. Three commands, on two sides of the separation.
//   node scripts/live-checks.mjs facts                         any account: what a record has to match
//   node scripts/live-checks.mjs status                        agent account: would run-agent accept the record now?
//   node scripts/live-checks.mjs run --out <report file>       AGENT account: runs the three live checks (uses the Claude login and some quota)
//   node scripts/live-checks.mjs record --report <file> [--days 30]
//                                                              OWNER account: a person reads the report and records it
// The record is always `REGISTRY_FILE` (lib/live-checks.mjs); no command takes another place.
import readline from 'node:readline/promises';
import path from 'node:path';
import { main } from './lib/cli.mjs';
import { TOOL_ROOT } from './lib/config.mjs';
import { toolState } from './lib/integrity.mjs';
import { writeJson } from './lib/io.mjs';
import { clean } from './lib/text.mjs';
import {
  LIVE_CHECKS, MAX_DAYS, REGISTRY_FILE, readClaudeVersion, assertLiveChecks, runLiveChecks, checkReport, reportPassed, makeEntry, recordEntry, readCappedJson,
} from './lib/live-checks.mjs';

async function confirm(question) {
  if (!process.stdin.isTTY) throw new Error('recording live checks needs a person at a terminal');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} (type yes) `);
  rl.close();
  if (answer.trim() !== 'yes') throw new Error('cancelled; nothing was recorded');
}

function currentFacts() {
  const state = toolState(TOOL_ROOT);
  let claudeVersion = null;
  let claudeError = null;
  try { claudeVersion = readClaudeVersion(); } catch (e) { claudeError = e.message; }
  return { claudeVersion, claudeError, nodeVersion: process.version, toolHead: state.head, dirty: Boolean(state.dirty) };
}

main(import.meta.url, async (args) => {
  const command = args._[0];
  if (args.registry !== undefined) throw new Error('the record of live checks has a fixed place; it cannot be chosen');
  if (command === 'facts') return console.log(JSON.stringify(currentFacts(), null, 2));

  if (command === 'status') {
    const facts = assertLiveChecks({ registryFile: REGISTRY_FILE, toolHead: toolState(TOOL_ROOT).head });
    return console.log(`the record fits this setup: Claude Code ${facts.claudeVersion}, Node ${facts.nodeVersion}, agent system ${facts.toolHead.slice(0, 7)}`);
  }

  if (process.env.QA_RUN_CONTEXT) throw new Error('an agent may not run or record live checks');

  if (command === 'run') {
    if (!args.out) throw new Error('usage: live-checks.mjs run --out <report file>');
    const facts = currentFacts();
    if (facts.dirty) throw new Error('the agent system has local changes; a report is made for a clean, pinned commit');
    if (!facts.claudeVersion) throw new Error(facts.claudeError);
    const report = runLiveChecks({ toolRoot: TOOL_ROOT, facts: { claudeVersion: facts.claudeVersion, nodeVersion: facts.nodeVersion, toolHead: facts.toolHead } });
    writeJson(path.resolve(args.out), report);
    console.log(JSON.stringify(report.results, null, 2));
    if (!LIVE_CHECKS.every((n) => report.results[n] === 'PASS')) process.exitCode = 1;
    return undefined;
  }

  if (command === 'record') {
    if (!args.report) throw new Error('usage: live-checks.mjs record --report <file> [--days 30]');
    if (!REGISTRY_FILE) throw new Error('no fixed location of the record of live checks is defined for this platform');
    if (!process.stdin.isTTY) throw new Error('recording live checks needs a person at a terminal');
    const days = args.days === undefined ? 30 : Number(args.days);
    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new Error(`--days must be a whole number from 1 to ${MAX_DAYS}`);
    const state = toolState(TOOL_ROOT);
    if (state.dirty) throw new Error('the agent system here has local changes; record only for a clean, pinned commit');
    // The report was written by the account that runs agents, so it is a claim and only
    // its checked fields are shown.
    const report = readCappedJson(path.resolve(args.report));
    const errors = checkReport(report, state.head);
    if (errors.length) throw new Error(`the report is refused:\n- ${errors.join('\n- ')}`);
    console.log(clean([
      `Claude Code ${report.claudeVersion} (as reported by the agent account; not measured here)`,
      `Node ${report.nodeVersion}`, `agent system ${report.toolHead}`,
      ...LIVE_CHECKS.map((n) => `${n}: ${report.results[n]}`),
    ].join('\n')));
    if (reportPassed(report)) {
      await confirm(`Record these as passed for ${days} days in ${REGISTRY_FILE}?`);
    } else {
      console.log('NOT ALL CHECKS PASSED. Recording this cancels any earlier approval for this Claude Code until a newer report passes.');
      await confirm(`Record this FAILURE in ${REGISTRY_FILE}?`);
    }
    recordEntry(REGISTRY_FILE, makeEntry(report, { days }));
    return console.log(reportPassed(report) ? 'recorded: passed' : 'recorded: failed (earlier approvals for this Claude Code no longer count)');
  }

  throw new Error('usage: live-checks.mjs facts | status | run --out <file> | record --report <file> [--days 30]');
});
