#!/usr/bin/env node
// PreToolUse hook. It is the only thing that grants a tool call: under dontAsk,
// a missing, crashing or slow guard leaves writes and commands denied.
import fs from 'node:fs';

function answer(decision, reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason },
  }));
}

try {
  const { decide } = await import('../scripts/lib/guard-core.mjs');
  const { loadContext, logCall, callCount } = await import('../scripts/lib/context.mjs');
  const call = JSON.parse(fs.readFileSync(0, 'utf8'));
  const ctx = loadContext(process.env.QA_RUN_CONTEXT);
  if (!ctx) {
    answer('deny', 'No run context. These agents run only through scripts/run-agent.mjs.');
  } else {
    const limit = ctx.config.limits.maxToolCalls;
    const result = callCount(ctx) >= limit
      ? { allow: false, reason: `tool call limit (${limit}) reached; stop and report` }
      : decide(call, ctx);
    logCall(ctx, { tool: call.tool_name, allow: result.allow, reason: result.reason });
    answer(result.allow ? 'allow' : 'deny', result.reason);
  }
} catch (e) {
  process.stderr.write(`guard error, call blocked: ${e.message}`);
  process.exit(2);
}
