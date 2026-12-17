// Windows looks for a program in the current folder before PATH, so "git" started inside
// a project folder could run a git.exe that the project brought with it. Every program is
// therefore started by its full path, taken from absolute PATH entries only.
import fs from 'node:fs';
import path from 'node:path';

const win = process.platform === 'win32';
const absolute = (dir) => (win ? /^[a-z]:[\\/]/i.test(dir) : path.isAbsolute(dir));

export function findProgram(name, searchPath = process.env.PATH || process.env.Path || '') {
  for (const entry of searchPath.split(path.delimiter)) {
    const dir = entry.replace(/^"|"$/g, '');
    if (!absolute(dir)) continue;
    const file = path.join(dir, win ? `${name}.exe` : name);
    if (fs.existsSync(file)) return file;
  }
  throw new Error(`${name} was not found in PATH`);
}
