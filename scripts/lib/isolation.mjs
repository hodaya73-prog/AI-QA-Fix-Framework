// Measures, instead of trusting a setting, whether this account can reach publishing
// credentials or change the agent system. Secrets found are never printed or kept.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findProgram } from './programs.mjs';

const run = (command, args, input) => {
  let program;
  try { program = findProgram(command); } catch { return { status: 127, stdout: '' }; }
  return spawnSync(program, args, {
    input, encoding: 'utf8', windowsHide: true, timeout: 15000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  });
};

// Every file and folder of the agent system, not only the two obvious targets: a writable
// library or a writable .git would be just as good to an attacker.
function writablePaths(toolRoot) {
  const found = [];
  const name = (p) => path.relative(toolRoot, p).split(path.sep).join('/') || '.';
  const open = (file) => {
    try { fs.closeSync(fs.openSync(file, 'r+')); found.push(name(file)); } catch { /* good */ }
  };
  const walk = (dir) => {
    const probe = path.join(dir, `.isolation-probe-${process.pid}`);
    try { fs.writeFileSync(probe, '', { flag: 'wx' }); fs.rmSync(probe); found.push(`${name(dir)}/`); } catch { /* good */ }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (!entry.isDirectory()) open(full);
      else if (!['.git', 'node_modules'].includes(entry.name)) walk(full);
    }
  };
  walk(toolRoot);
  for (const file of ['.git/HEAD', '.git/config']) open(path.join(toolRoot, file));
  return found;
}

// An SSH private key, or one loaded in an agent, is a way to push without gh or git credentials.
function sshKeys(home) {
  const dir = path.join(home, '.ssh');
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter((name) => {
    try {
      const head = fs.readFileSync(path.join(dir, name), 'utf8').slice(0, 200);
      return /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(head);
    } catch { return false; }
  });
}

export function probeIsolation(toolRoot, { home = os.homedir() } = {}) {
  const reasons = [];
  if (run('gh', ['auth', 'token']).status === 0) reasons.push('gh credentials are reachable');
  const fill = run('git', ['credential', 'fill'], 'protocol=https\nhost=github.com\n\n');
  if (/^password=./m.test(fill.stdout || '')) reasons.push('git credentials are reachable');
  if (sshKeys(home).length) reasons.push('an SSH private key is reachable');
  if (run('ssh-add', ['-l']).status === 0) reasons.push('an SSH agent holds keys');
  // A writable parent folder lets this account rename the agent system and plant another.
  const parent = path.dirname(toolRoot);
  const probe = path.join(parent, `.isolation-probe-${process.pid}`);
  try { fs.writeFileSync(probe, '', { flag: 'wx' }); fs.rmSync(probe); reasons.push(`the folder that holds the agent system is writable: ${parent}`); } catch { /* good */ }
  const writable = writablePaths(toolRoot);
  if (writable.length) reasons.push(`${writable.length} writable path(s) in the agent system: ${writable.slice(0, 8).join(', ')}`);
  return { isolated: reasons.length === 0, reasons };
}
