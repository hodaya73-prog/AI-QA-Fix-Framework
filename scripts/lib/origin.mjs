// The clone a run reads from and pushes to must be the repository on the allowlist.
import { git } from './git.mjs';

// Whole-address forms only: the host is exactly github.com and nothing may come before it.
const GITHUB = [
  /^https:\/\/(?:[a-z0-9-]+@)?github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i,
  /^git@github\.com:([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i,
  /^ssh:\/\/git@github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i,
];
const LOCAL_PATH = process.platform === 'win32' ? /^[a-z]:[\\/]/i : /^\/(?!\/)/;

const slugOf = (url) => GITHUB.map((form) => url.match(form)?.[1]).find(Boolean);
const lines = (text) => text.split(/\r?\n/).filter(Boolean);

export function checkOrigin(repo, repository) {
  const fixture = repository.startsWith('local/'); // test fixtures: a folder as origin, or none
  if (!lines(git(repo, ['remote'])).includes('origin')) {
    if (fixture) return;
    throw new Error(`${repo} has no origin remote`);
  }
  // git applies pushurl and insteadOf rewrites here, so these are the addresses really used.
  const urls = [[], ['--push']].flatMap((mode) => lines(git(repo, ['remote', 'get-url', ...mode, '--all', 'origin'])));
  const allowed = (url) => (fixture ? LOCAL_PATH.test(url) : slugOf(url)?.toLowerCase() === repository.toLowerCase());
  // The address is not echoed: it can carry a token.
  if (!urls.every(allowed)) throw new Error(`origin of ${repo} is not ${repository}`);
}
