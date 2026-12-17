// Ticket validation, rendering and the human-approval check.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validate } from './schema.mjs';
import { readSchema, TOOL_ROOT } from './config.mjs';
import { neutralise } from './redact.mjs';

const RULE_LINE = /^\s*(?:#{1,6}\s*|[-*]\s*(?:\*\*)?|\|\s*(?:\*\*)?)([RU]-\d{2,3})\b/;
const squash = (s) => String(s).replace(/[*`_]/g, '').replace(/\s+/g, ' ').trim();

// Map of rule id -> the text of its own section.
export function parseRules(markdown) {
  const rules = new Map();
  let id = null;
  for (const line of String(markdown).split(/\r?\n/)) {
    const m = line.match(RULE_LINE);
    if (m) id = m[1];
    else if (/^#{1,2}\s/.test(line)) id = null;
    if (id) rules.set(id, `${rules.get(id) || ''}${line}\n`);
  }
  return rules;
}

export function rulesProblem(markdown) {
  if (markdown === null) return 'the file does not exist at this commit';
  if (/«[^»]*»|\bTODO\b/.test(markdown)) return 'the file still has placeholders';
  if (![...parseRules(markdown).keys()].some((k) => k.startsWith('R-') || k.startsWith('U-'))) return 'no numbered rules found';
  return null;
}

export function fingerprint(projectId, ticket) {
  const key = [projectId, ticket.rule?.id || '-', squash(ticket.title).toLowerCase()].join('|');
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);
}

// rules: Map from parseRules. evidence: records of the run that produced the ticket.
export function checkTicket(ticket, { rules, evidence, baseSha }) {
  const errors = validate(ticket, readSchema('ticket'));
  if (errors.length) return errors;
  if (ticket.rule) {
    const section = rules.get(ticket.rule.id);
    if (!section) errors.push(`rule ${ticket.rule.id} is not defined for this project`);
    else if (!squash(section).includes(squash(ticket.rule.quote))) errors.push(`the quote is not the text of ${ticket.rule.id}`);
  }
  if (ticket.classification !== 'verified') return errors;

  if (!ticket.rule) errors.push('a verified ticket must cite a written rule');
  const used = ticket.evidence.map((id) => evidence.find((e) => e.id === id));
  if (used.some((e) => !e)) errors.push('cites evidence that does not exist');
  const probes = used.filter((e) => e && (e.kind === 'probe' || e.kind === 'command'));
  const reproduced = probes.some((a) => probes.some((b) => a.id !== b.id && a.name === b.name
    && a.scriptHash === b.scriptHash && a.exitCode !== 0 && a.exitCode === b.exitCode
    && !a.timedOut && a.commit === baseSha && b.commit === baseSha && a.tree === b.tree));
  if (!reproduced) errors.push('no proof: the same failing check must be run twice on the tested commit');
  return errors;
}

const indent = (text) => String(text).split('\n').map((l) => `    ${l}`).join('\n');

const clean = (v) => {
  if (typeof v === 'string') return neutralise(v).replace(/```/g, "'''");
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, s]) => [k, clean(s)]));
  return v;
};

export const fillTemplate = (name, values) =>
  fs.readFileSync(path.join(TOOL_ROOT, 'templates', `${name}.md`), 'utf8')
    .replace(/\{\{(\w+)\}\}/g, (_, key) => {
      if (!(key in values)) throw new Error(`template ${name}: no value for ${key}`);
      return String(values[key]);
    });

export const bullets = (items) => (items.length ? items.map((i) => `- ${i}`).join('\n') : '- none');

export function renderIssue(ticket, { projectId, commit, environment, evidence }) {
  const t = clean(ticket);
  const data = { projectId, commit, ...t };
  const marker = `<!-- qa-ticket fp=${fingerprint(projectId, ticket)} rule=${ticket.rule?.id || '-'} -->`;
  const proof = ticket.evidence.map((id) => evidence.find((e) => e.id === id)).filter(Boolean)
    .map((e) => `${e.id} \`${e.name}\` exit ${e.exitCode}${e.script ? `\n\nCheck that was run:\n\n${indent(clean(e.script).slice(0, 1500))}` : ''}\n\nOutput:\n\n${indent(clean(e.output).slice(-1500))}`);
  const body = fillTemplate('agent-ready-ticket', {
    title: t.title, reason: t.reason, requiredBehavior: t.requiredBehavior,
    rule: t.rule ? `**${t.rule.id}**: ${t.rule.quote}` : 'No written rule. This is a question to clarify.',
    doneWhen: bullets(t.doneWhen), doNot: bullets(t.doNot), stopAndAsk: bullets(t.stopAndAsk), change: t.change,
    projectId, commit, environment: clean(environment), severity: t.severity, classification: t.classification,
    actual: t.actual, expected: t.expected, steps: bullets(t.steps),
    evidence: `${proof.join('\n\n') || 'none'}\n\nThe evidence was reported by the agent environment and was not independently verified.`,
  });
  const json = JSON.stringify(data, null, 2).replace(/`/g, '\\u0060').replace(/<!--/g, '\\u003c!--');
  return {
    title: `${t.classification === 'suspicion' ? '[suspicion] ' : ''}${t.title}`.slice(0, 200),
    body: `${marker}\n${body}\n\n\`\`\`json qa-ticket\n${json}\n\`\`\`\n`,
  };
}

export function parseIssueBody(body) {
  const blocks = [...String(body).matchAll(/^```json qa-ticket\r?\n([\s\S]*?)\r?\n```\s*$/gm)];
  if (!blocks.length) throw new Error('the issue has no ticket data block');
  return JSON.parse(blocks.at(-1)[1]);
}

// Only a person on the approvers list may release a ticket, and the text may not change afterwards.
export function verifyApproval(github, number, config) {
  const issue = github.issue(number);
  if (issue.pull_request) throw new Error(`#${number} is a pull request`);
  if (issue.state !== 'open') throw new Error(`#${number} is not open`);
  if (!issue.labels.some((l) => (l.name ?? l) === 'agent-ready')) throw new Error(`#${number} is not labelled agent-ready`);
  const events = github.events(number);
  const last = events.filter((e) => ['labeled', 'unlabeled'].includes(e.event) && e.label?.name === 'agent-ready').at(-1);
  if (!last || last.event !== 'labeled') throw new Error('cannot establish who approved the ticket');
  if (last.actor?.type !== 'User' || !config.approvers.includes(last.actor.login)) {
    throw new Error(`agent-ready was set by ${last.actor?.login}, who is not an approver`);
  }
  const approvedAt = Date.parse(last.created_at);
  const edited = github.lastEditedAt(number);
  const renamed = events.some((e) => e.event === 'renamed' && Date.parse(e.created_at) > approvedAt);
  if (renamed || (edited && Date.parse(edited) > approvedAt)) throw new Error('the ticket changed after approval; approve it again');

  const ticket = parseIssueBody(issue.body);
  const { projectId, commit, ...fields } = ticket;
  const errors = validate(fields, readSchema('ticket'));
  if (errors.length) throw new Error(`invalid ticket:\n- ${errors.join('\n- ')}`);
  if (projectId !== config.projectId) throw new Error('the ticket belongs to another project');
  if (fields.classification !== 'verified') throw new Error('a suspicion cannot be fixed before it is verified');
  return { ticket, approvedBy: last.actor.login, approvedAt: last.created_at };
}
