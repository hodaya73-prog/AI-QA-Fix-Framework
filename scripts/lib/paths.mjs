// Path canonicalisation used by every containment check. Fails closed: throws on odd forms.
import fs from 'node:fs';
import path from 'node:path';

const win = process.platform === 'win32';

function lexists(p) {
  try { fs.lstatSync(p); return true; } catch { return false; }
}

export function canonical(input, base = process.cwd()) {
  if (typeof input !== 'string' || !input || input.includes('\0')) throw new Error('invalid path');
  // Tools may expand these to places outside the run, so they are never accepted.
  if (/^[~$%]/.test(input)) throw new Error("home or variable shorthand in path");
  let p = input;
  if (win) {
    if (/^[\\/]{2}/.test(p)) throw new Error('UNC or device path');
    const msys = p.match(/^\/([a-zA-Z])(\/.*)?$/);
    if (msys) p = `${msys[1]}:${msys[2] || '/'}`;
  }
  const abs = path.resolve(base, p);
  if (win) {
    for (const seg of abs.slice(path.parse(abs).root.length).split(path.sep)) {
      if (seg.includes(':')) throw new Error('alternate data stream');
      if (/[. ]$/.test(seg)) throw new Error('segment ends with dot or space');
    }
  }
  let head = abs;
  const tail = [];
  while (!lexists(head)) {
    const parent = path.dirname(head);
    if (parent === head) break;
    tail.unshift(path.basename(head));
    head = parent;
  }
  // realpath throws on a dangling link, which is what we want.
  return path.join(fs.realpathSync.native(head), ...tail);
}

export function isInside(parent, child) {
  const a = win ? parent.toLowerCase() : parent;
  const b = win ? child.toLowerCase() : child;
  const rel = path.relative(a, b);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

export const toPosix = (p) => p.split(path.sep).join('/');

// Repo-relative path, lower-cased so that rules cannot be dodged by letter case.
export const relKey = (root, target) => toPosix(path.relative(root, target)).toLowerCase();

// "src/" matches the folder; "a.md" matches that file only.
export function matchesEntry(rel, entry) {
  const e = entry.toLowerCase().replace(/^\.\//, '');
  return e.endsWith('/') ? rel === e.slice(0, -1) || rel.startsWith(e) : rel === e;
}

const ALWAYS_PROTECTED_SEGMENTS = new Set(['.git', '.github', '.claude']);
const ALWAYS_PROTECTED_NAMES = new Set([
  'claude.md', 'claude.local.md', 'project-config.json', '.gitattributes', '.gitmodules', '.gitignore',
  'business-rules.md', 'ux-checklist.md', '.mcp.json',
]);

export function isProtected(rel, config) {
  const segments = rel.toLowerCase().split('/');
  if (segments.some((s) => ALWAYS_PROTECTED_SEGMENTS.has(s) || /~\d/.test(s))) return true;
  if (ALWAYS_PROTECTED_NAMES.has(segments.at(-1))) return true;
  const extra = [...(config.paths.protected || []), config.rules.businessRules, config.rules.uxChecklist];
  return extra.some((entry) => matchesEntry(rel.toLowerCase(), entry));
}

export const isEditable = (rel, config) =>
  !isProtected(rel, config) && config.paths.editable.some((e) => matchesEntry(rel.toLowerCase(), e));

export function isSensitiveName(rel) {
  const name = rel.toLowerCase().split('/').at(-1);
  if (name === '.env.example') return false;
  return /^\.env(\..*)?$/.test(name) || /\.(env|pem|key|pfx|p12)$/.test(name) || /^id_(rsa|dsa|ecdsa|ed25519)$/.test(name)
    || rel.toLowerCase().split('/').some((s) => s === 'secrets' || s === '.git');
}
