// GitHub adapter used only by scripts a person runs. There is deliberately no merge,
// no close, and no way to set agent-ready.
import { spawnSync } from 'node:child_process';
import { findProgram } from './programs.mjs';

export const LABELS = {
  'needs-triage': 'fbca04',
  'agent-ready': '0e8a16',
  'in-progress': '1d76db',
  'fixed-needs-review': '5319e7',
  'qa-failed': 'b60205',
  'qa-passed': '2ea44f',
};
const HUMAN_ONLY = 'agent-ready';

function runGh(args, input) {
  const r = spawnSync(findProgram('gh'), args, { input, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`gh failed: ${r.stderr.trim()}`);
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
}

export function createGitHub({ repository, allowlist, run = runGh }) {
  if (!allowlist.includes(repository)) throw new Error(`${repository} is not on the allowlist`);
  const root = `repos/${repository}`;
  const call = (method, route, body) =>
    run(['api', '--method', method, `${root}/${route}`, ...(body ? ['--input', '-'] : [])], body && JSON.stringify(body));
  const all = (route) => run(['api', '--paginate', '--slurp', `${root}/${route}`]).flat();
  const guardLabels = (labels) => {
    if (labels.some((l) => l === HUMAN_ONLY || !(l in LABELS))) throw new Error(`scripts may not set label(s): ${labels}`);
  };

  return {
    repository,
    issue: (n) => call('GET', `issues/${Number(n)}`),
    events: (n) => all(`issues/${Number(n)}/events?per_page=100`),
    listIssues: (query = 'state=all') => all(`issues?${query}&per_page=100`).filter((i) => !i.pull_request),
    lastEditedAt: (n) => {
      const [owner, name] = repository.split('/');
      const query = 'query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){lastEditedAt}}}';
      return run(['api', 'graphql', '-f', `query=${query}`, '-f', `o=${owner}`, '-f', `r=${name}`, '-F', `n=${Number(n)}`])
        .data.repository.issue.lastEditedAt;
    },
    createIssue: ({ title, body, labels }) => { guardLabels(labels); return call('POST', 'issues', { title, body, labels }); },
    comment: (n, body) => call('POST', `issues/${Number(n)}/comments`, { body }),
    addLabels: (n, labels) => { guardLabels(labels); return call('POST', `issues/${Number(n)}/labels`, { labels }); },
    removeLabel: (n, label) => {
      guardLabels([label]);
      try { call('DELETE', `issues/${Number(n)}/labels/${label}`); } catch (e) { if (!/404|not found/i.test(e.message)) throw e; }
    },
    createPr: ({ title, body, head, base }) => call('POST', 'pulls', { title, body, head, base }),
    pr: (n) => call('GET', `pulls/${Number(n)}`),
    ensureLabel: (name) => {
      if (!(name in LABELS)) throw new Error(`unknown label ${name}`);
      try { call('POST', 'labels', { name, color: LABELS[name] }); } catch (e) { if (!/already_exists|422/i.test(e.message)) throw e; }
    },
  };
}
