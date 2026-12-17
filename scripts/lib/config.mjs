import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './schema.mjs';
import { findSecrets } from './redact.mjs';

export const TOOL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const readSchema = (name) =>
  JSON.parse(fs.readFileSync(path.join(TOOL_ROOT, 'schemas', `${name}.schema.json`), 'utf8'));

// Credentials that no run may ever receive.
export const FORBIDDEN_ENV = /^(GH_|GITHUB_|GIT_|ANTHROPIC_|CLAUDE|NODE_OPTIONS$|SSH_)/i;

const relativeOk = (p) => !path.isAbsolute(p) && !/^[\\/]/.test(p) && !p.split(/[\\/]/).includes('..') && !/^[a-z]:/i.test(p);

export function checkConfig(config) {
  const errors = validate(config, readSchema('project-config'));
  if (errors.length) return errors;

  const walk = (v, at) => {
    if (typeof v === 'string') {
      if (/«[^»]*»|\bTODO\b/.test(v)) errors.push(`${at}: still a placeholder`);
      if (findSecrets(v).length) errors.push(`${at}: looks like a secret; store a reference (env name) instead`);
    } else if (v && typeof v === 'object') {
      for (const [k, sub] of Object.entries(v)) walk(sub, `${at}.${k}`);
    }
  };
  walk(config, '$');

  const paths = [...config.paths.editable, ...config.paths.tests, ...(config.paths.protected || []), ...(config.paths.testConfig || []),
    config.rules.businessRules, config.rules.uxChecklist, config.reports.dir];
  for (const p of paths) if (!relativeOk(p)) errors.push(`path "${p}" must be relative and stay inside its root`);
  if (config.paths.editable.some((p) => ['', '.', './', '/'].includes(p))) errors.push('paths.editable must not be the whole repository');

  for (const name of [...(config.environment.passThroughEnv || []), ...Object.keys(config.environment.testEnv || {})]) {
    if (FORBIDDEN_ENV.test(name)) errors.push(`environment variable ${name} may never reach a run`);
  }
  if (config.ai.liveCallsAllowed) errors.push('ai.liveCallsAllowed: paid model calls are not supported without separate approval');
  return errors;
}

export function loadConfig(file) {
  let config;
  try { config = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { return { errors: [`cannot read config: ${e.message}`] }; }
  return { config, errors: checkConfig(config) };
}
