// The agent system must be the pinned version and must not change during a run.
import { git, revParse } from './git.mjs';

export function toolState(toolRoot) {
  return {
    head: revParse(toolRoot, 'HEAD'),
    dirty: git(toolRoot, ['status', '--porcelain', '--untracked-files=all']).trim(),
  };
}

export function assertPinned(toolRoot, version) {
  const state = toolState(toolRoot);
  if (state.dirty) throw new Error(`the agent system has local changes:\n${state.dirty}`);
  let wanted;
  try { wanted = revParse(toolRoot, version); }
  catch { throw new Error(`pinned version "${version}" does not exist in the agent system`); }
  if (wanted !== state.head) throw new Error(`pinned version ${version} is not the checked out version (${state.head.slice(0, 7)})`);
  return state.head;
}
