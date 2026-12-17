#!/usr/bin/env node
// node scripts/validate.mjs <project-config.json>
import { main } from './lib/cli.mjs';
import { loadConfig } from './lib/config.mjs';

main(import.meta.url, (args) => {
  if (!args._[0]) throw new Error('usage: validate.mjs <project-config.json>');
  const { errors } = loadConfig(args._[0]);
  if (errors.length) throw new Error(`invalid:\n- ${errors.join('\n- ')}`);
  console.log('valid');
});
