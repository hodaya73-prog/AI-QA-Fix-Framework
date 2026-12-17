// Scope and test-integrity rules applied before a commit and again before publishing.
// The diff may come from an agent, so git is told not to run diff drivers and to treat
// file names literally.
import { git } from './git.mjs';
import { isEditable, isSensitiveName, matchesEntry } from './paths.mjs';
import { findSecrets } from './redact.mjs';
import { hasHidden } from './text.mjs';

const MAX_FILE_BYTES = 256 * 1024;

// A test that is skipped or narrowed never runs, so no person may be asked to approve it.
const SKIPPED = /\.(skip|only|todo)\s*\(|\b(skip|todo|only)\s*:|\b(xit|xdescribe|xtest|fit|fdescribe|ftest)\s*\(|@pytest\.mark\.(skip|xfail)|\bpytest\.(skip|xfail)\s*\(|@unittest\.skip|@Ignore\b/;

// Ways to make a test pass without testing anything. These are patterns on added lines, so they
// are a tripwire and not a proof: a person still has to read the test (L-30).
const WEAKENING = [
  [/\b(process|Deno)\.exit\s*\(|\bsys\.exit\s*\(|\bos\._exit\s*\(|\bos\.Exit\s*\(|\bSystem\.exit\s*\(|\bexit\s*\(\s*0\s*\)/, 'exits the test process'],
  [/^\s*return\s*;?\s*$|\b(if|else)\b.*\breturn\s*;?\s*$/, 'returns early'],
  [/\bassert(\.ok)?\s*\(\s*true\s*\)|\bexpect\s*\(\s*true\s*\)\s*\.\s*(toBe|toEqual|toBeTruthy)|^\s*assert\s+True\s*$|\bassertTrue\s*\(\s*True\s*\)/, 'has an assertion that cannot fail'],
  [/\b(it|test)\s*\(\s*(['"`]).*?\2\s*,\s*(async\s*)?(\(\s*\)|function\s*\(\s*\))\s*(=>)?\s*\{\s*\}\s*\)/, 'has an empty test'],
];

// What decides how, or which, tests run. A change here can make every test pass.
const RUN_CONFIG_NAMES = [
  /^package\.json$/, /^(jest|vitest|playwright|cypress|karma|babel|mocha|ava)\.config\.[a-z]+$/, /^\.(mocharc|babelrc|nycrc|c8rc)(\..+)?$/,
  /^(pytest|tox)\.ini$/, /^(setup\.cfg|pyproject\.toml|conftest\.py|noxfile\.py)$/, /^tsconfig(\..+)?\.json$/,
];
export const isTestRunConfig = (rel, config) =>
  RUN_CONFIG_NAMES.some((re) => re.test(rel.split('/').at(-1))) || (config.paths.testConfig || []).some((e) => matchesEntry(rel, e));
const DIFF = ['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-renames'];

export function changedFiles(worktree, base, target) {
  const parts = git(worktree, [...DIFF, '--name-status', '-z', base, target]).split('\0').filter(Boolean);
  const files = [];
  for (let i = 0; i < parts.length; i += 2) files.push({ status: parts[i], file: parts[i + 1] });
  return files;
}

function rawEntries(worktree, base, target) {
  const parts = git(worktree, [...DIFF, '--raw', '-z', '--abbrev=40', base, target]).split('\0').filter(Boolean);
  const entries = [];
  for (let i = 0; i < parts.length; i += 2) {
    const [, newMode, , newObject] = parts[i].slice(1).split(' ');
    entries.push({ newMode, newObject, file: parts[i + 1] });
  }
  return entries;
}

// Lines of one file's patch, without the header. A line that merely starts with "++"
// is still an added line.
function hunks(worktree, base, target, file) {
  const lines = git(worktree, [...DIFF, '-U0', base, target, '--', file]).split('\n');
  const start = lines.findIndex((l) => l.startsWith('@@'));
  const body = start < 0 ? [] : lines.slice(start);
  return {
    added: body.filter((l) => l.startsWith('+')).map((l) => l.slice(1)),
    removed: body.filter((l) => l.startsWith('-')).map((l) => l.slice(1)),
  };
}

// allowTestChanges: a person read the diff and approved changed tests. strict: the caller is an
// agent, which may never change an existing test or how tests are run, or add the patterns above;
// strict wins over allowTestChanges.
export function checkDiff(worktree, base, target, config, { allowTestChanges = false, strict = false } = {}) {
  const errors = [];
  const files = changedFiles(worktree, base, target);
  if (!files.length) return ['there is no change to commit'];
  const { maxChangedFiles, maxChangedLines } = config.limits;
  // Stop here: the checks below start git several times for every file.
  if (files.length > maxChangedFiles) return [`${files.length} files changed, limit ${maxChangedFiles}`];

  // numstat shows "-" for a binary file, which would count as zero lines.
  const stats = git(worktree, [...DIFF, '--numstat', '-z', base, target]).split('\0').filter(Boolean);
  let lines = 0;
  for (const entry of stats) {
    const [added, removed, ...name] = entry.split('\t');
    if (added === '-' || removed === '-') errors.push(`binary file: ${name.join('\t')}`);
    lines += (Number(added) || 0) + (Number(removed) || 0);
  }
  if (lines > maxChangedLines) errors.push(`${lines} lines changed, limit ${maxChangedLines}`);

  for (const { newMode, newObject, file } of rawEntries(worktree, base, target)) {
    if (['120000', '160000'].includes(newMode)) errors.push(`link or submodule: ${file}`);
    if (/^0+$/.test(newObject)) continue;
    if (Number(git(worktree, ['cat-file', '-s', newObject]).trim()) > MAX_FILE_BYTES) errors.push(`file larger than ${MAX_FILE_BYTES} bytes: ${file}`);
  }

  for (const { status, file } of files) {
    const rel = file.toLowerCase();
    if (!isEditable(rel, config)) errors.push(`out of scope or protected: ${file}`);
    if (isSensitiveName(rel)) errors.push(`sensitive file name: ${file}`);
    if (hasHidden(file)) errors.push(`hidden characters in a file name: ${file}`);
    const isTest = config.paths.tests.some((e) => matchesEntry(rel, e));
    const isRunConfig = isTestRunConfig(rel, config);
    const { added } = hunks(worktree, base, target, file);
    if (findSecrets(added.join('\n')).length) errors.push(`possible secret added in ${file}`);
    if (hasHidden(added.join('\n'))) errors.push(`hidden or direction-control characters added in ${file}`);
    if (isRunConfig) {
      if (strict) errors.push(`agents may not change test run configuration: ${file}`);
      else if (!allowTestChanges) errors.push(`test run configuration changed in ${file}; a person has to approve this`);
    }
    if (!isTest && !isRunConfig) continue;
    if (status === 'D') { if (isTest) errors.push(`test file deleted: ${file}`); continue; }
    if (added.some((l) => SKIPPED.test(l))) errors.push(`test skipped or narrowed in ${file}`);
    if (strict || !allowTestChanges) {
      for (const [pattern, what] of WEAKENING) {
        if (added.some((l) => pattern.test(l))) errors.push(`test ${what} in ${file}`);
      }
    }
    // Added lines alone can disable a test (an early return), so every change counts.
    // An agent never changes an existing test, whatever else the caller allows.
    if (isTest && status !== 'A') {
      if (strict) errors.push(`agents may not change an existing test: ${file}`);
      else if (!allowTestChanges) errors.push(`existing test file changed in ${file}; a person has to approve this`);
    }
  }
  return errors;
}
