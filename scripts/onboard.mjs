#!/usr/bin/env node
// Writes starting files for a new project. Never overwrites and never touches GitHub.
// node scripts/onboard.mjs --out <new empty or project folder> --workspace <dir>
import fs from 'node:fs';
import path from 'node:path';
import { main } from './lib/cli.mjs';
import { TOOL_ROOT } from './lib/config.mjs';

const FILES = [
  ['project-config.json', 'project-config.json'],
  ['business-rules.md', 'qa/business-rules.md'],
  ['ux-checklist.md', 'qa/ux-checklist.md'],
  ['project-CLAUDE.md', 'CLAUDE.md'],
  ['feature.md', 'qa/feature-template.md'],
  // The owner's sheet: keep it beside the configuration, not in the project.
  ['connection-checklist.md', 'connection-checklist.md'],
];

export function onboard(out, workspace) {
  const written = [];
  const skipped = [];
  const copy = (from, to) => {
    if (fs.existsSync(to)) return skipped.push(to);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(TOOL_ROOT, 'templates', from), to);
    return written.push(to);
  };
  for (const [from, to] of FILES) copy(from, path.join(out, to));
  copy('allowlist.json', path.join(workspace, 'allowlist.json'));
  return { written, skipped };
}

main(import.meta.url, (args) => {
  if (!args.out || !args.workspace) throw new Error('usage: onboard.mjs --out <dir> --workspace <dir>');
  const { written, skipped } = onboard(path.resolve(args.out), path.resolve(args.workspace));
  console.log(`written:\n${written.join('\n') || '-'}\nkept as they were:\n${skipped.join('\n') || '-'}`);
  console.log('Next: fill every «placeholder», then run scripts/validate.mjs.');
});
