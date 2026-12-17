// Default deny. Every tool call of an agent passes through decide().
import path from 'node:path';
import { canonical, isInside, isEditable, isSensitiveName, relKey, toPosix } from './paths.mjs';

const TOOLS = {
  qa: ['Read', 'Grep', 'Glob', 'Write', 'Bash'],
  verify: ['Read', 'Grep', 'Glob', 'Write', 'Bash'],
  fix: ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'Bash'],
};
const VERBS = {
  qa: ['run', 'probe'],
  verify: ['run', 'probe'],
  fix: ['run', 'probe', 'diff', 'commit'],
};

const deny = (reason) => ({ allow: false, reason });
const allow = (reason = 'within policy') => ({ allow: true, reason });

export const toolCommand = (toolRoot) => `node "${toPosix(path.join(toolRoot, 'scripts', 'agent-tool.mjs'))}"`;

function checkRead(ctx, target) {
  const file = canonical(target, ctx.worktree);
  const roots = [ctx.worktree, ctx.inputDir, ctx.outboxDir, ctx.evidenceDir].map((r) => canonical(r));
  const root = roots.find((r) => isInside(r, file));
  if (!root) return deny(`read outside the run folders: ${target}`);
  if (isSensitiveName(relKey(root, file))) return deny(`sensitive file: ${target}`);
  return allow();
}

function checkWrite(ctx, tool, target) {
  const file = canonical(target, ctx.worktree);
  if (isInside(canonical(ctx.toolRoot), file)) return deny('the agent system itself is read-only');
  const outbox = canonical(ctx.outboxDir);
  if (tool === 'Write' && isInside(outbox, file) && file !== outbox) return allow();
  if (ctx.role !== 'fix') return deny('this role may write only to its outbox');
  const worktree = canonical(ctx.worktree);
  if (!isInside(worktree, file)) return deny(`write outside the worktree: ${target}`);
  const rel = relKey(worktree, file);
  if (!isEditable(rel, ctx.config)) return deny(`protected or out of scope: ${rel}`);
  return allow();
}

function checkBash(ctx, input) {
  if (input.run_in_background || input.dangerouslyDisableSandbox) return deny('background or unsandboxed commands are not allowed');
  const command = String(input.command ?? '');
  const prefix = `${toolCommand(ctx.toolRoot)} `;
  if (!command.startsWith(prefix)) return deny(`only this command is allowed: ${prefix}<verb>`);
  const m = command.slice(prefix.length).match(/^(run|probe|diff|commit)(?: ([a-z0-9][a-z0-9-]{0,40}))?$/);
  if (!m) return deny('unexpected arguments');
  const [, verb, name] = m;
  if (!VERBS[ctx.role].includes(verb)) return deny(`${verb} is not available to the ${ctx.role} role`);
  if (['run', 'probe'].includes(verb) !== Boolean(name)) return deny(`wrong arguments for ${verb}`);
  if (verb === 'run' && !Object.hasOwn(ctx.config.commands, name)) return deny(`unknown command name: ${name}`);
  return allow();
}

export function decide(call, ctx) {
  const tool = call.tool_name;
  const input = call.tool_input || {};
  if (!TOOLS[ctx.role]?.includes(tool)) return deny(`tool ${tool} is not allowed for the ${ctx.role} role`);
  try {
    if (tool === 'Bash') return checkBash(ctx, input);
    if (tool === 'Read') return checkRead(ctx, input.file_path);
    if (tool === 'Write' || tool === 'Edit') return checkWrite(ctx, tool, input.file_path);
    // Grep and Glob
    for (const pattern of [input.glob, tool === 'Glob' ? input.pattern : undefined]) {
      if (pattern && (/(^|[\\/{,])\.\.([\\/},]|$)/.test(pattern) || /^([a-z]:|[\\/~$%])/i.test(pattern))) {
        return deny('search patterns must stay relative');
      }
    }
    return checkRead(ctx, input.path || ctx.worktree);
  } catch (e) {
    return deny(e.message);
  }
}
