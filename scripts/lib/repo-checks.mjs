// What may be in a commit before an agent works on it, or after an agent produced it.
import { git } from './git.mjs';
import { isSensitiveName } from './paths.mjs';
import { hasHidden } from './text.mjs';

export function listTree(repo, sha) {
  return git(repo, ['ls-tree', '-r', '-z', sha]).split('\0').filter(Boolean).map((entry) => {
    const [meta, file] = [entry.slice(0, entry.indexOf('\t')), entry.slice(entry.indexOf('\t') + 1)];
    const [mode, type, object] = meta.split(' ');
    return { mode, type, object, file };
  });
}

const reservedSegment = (s) => ['.git', '..', '.'].includes(s.toLowerCase()) || /^git~\d/i.test(s) || /[. ]$/.test(s) || s.includes(':');

export function treeProblem(repo, sha) {
  const entries = listTree(repo, sha);
  if (entries.some((e) => e.mode === '120000')) return 'the repository contains symbolic links, which the sandbox would follow';
  const bad = entries.filter((e) => e.file.split('/').some(reservedSegment) || hasHidden(e.file)).map((e) => e.file);
  if (bad.length) return `unsafe file names: ${bad.slice(0, 5).join(', ')}`;
  // Grep reads whole folders, so a secret committed to the repository would reach the model.
  const secrets = entries.map((e) => e.file).filter((f) => isSensitiveName(f));
  if (secrets.length) return `the repository contains ${secrets.length} sensitive file(s), remove them before a run: ${secrets.slice(0, 8).join(', ')}`;
  return null;
}
