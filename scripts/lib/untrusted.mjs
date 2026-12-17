// The only way the publisher reads a folder that an agent could write. Everything in
// it is a claim: this module stops it from pointing at other files, being huge or
// carrying hidden characters. It does not make the content true.
import fs from 'node:fs';
import path from 'node:path';
import { cleanDeep } from './text.mjs';

const win = process.platform === 'win32';
const same = (a, b) => (win ? a.toLowerCase() === b.toLowerCase() : a === b);
export const MAX_JSON = 64 * 1024;
// Windows opens these names as devices, which can block a read for ever.
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(\..*)?$/i;

export function openRun(dir) {
  const root = path.resolve(dir);
  if (!fs.lstatSync(root).isDirectory()) throw new Error('the run folder is not a folder');
  if (!same(fs.realpathSync.native(root), root)) throw new Error('the run folder path goes through a link');

  // Every component must be a real file or folder: no symbolic link, no junction.
  // The run folder itself is checked again every time: the agent account owns its parent
  // and could swap the folder for a link after the first check.
  function locate(rel) {
    if (!same(fs.realpathSync.native(root), root)) throw new Error('the run folder path goes through a link');
    const parts = String(rel).split(/[\\/]/);
    if (parts.some((p) => !p || p === '.' || p === '..' || p.includes(':') || DEVICE.test(p) || /[. ]$/.test(p))) throw new Error(`unsafe path: ${rel}`);
    let current = root;
    for (const part of parts) {
      current = path.join(current, part);
      let stat;
      try { stat = fs.lstatSync(current, { bigint: true }); } catch { return null; }
      if (stat.isSymbolicLink()) throw new Error(`${rel} goes through a link`);
    }
    return current;
  }

  function read(rel, maxBytes = MAX_JSON) {
    const file = locate(rel);
    if (!file) return null;
    const fd = fs.openSync(file, 'r');
    try {
      const opened = fs.fstatSync(fd, { bigint: true });
      // The path is checked again after opening, so a swap in between is detected.
      const again = locate(rel);
      const now = again && fs.lstatSync(again, { bigint: true });
      if (!now || now.ino !== opened.ino || opened.ino === 0n) throw new Error(`${rel} changed while it was read`);
      // What was opened must be the file at this exact path, not one reached through a link.
      if (!same(fs.realpathSync.native(file), file)) throw new Error(`${rel} goes through a link`);
      if (!opened.isFile()) throw new Error(`${rel} is not a regular file`);
      if (opened.nlink > 1n) throw new Error(`${rel} is a hard link`);
      if (opened.size > BigInt(maxBytes)) throw new Error(`${rel} is larger than ${maxBytes} bytes`);
      const buffer = Buffer.alloc(Number(opened.size));
      let offset = 0;
      while (offset < buffer.length) {
        const n = fs.readSync(fd, buffer, offset, buffer.length - offset, offset);
        if (!n) break;
        offset += n;
      }
      if (offset !== buffer.length) throw new Error(`${rel} changed while it was read`);
      return buffer;
    } finally {
      fs.closeSync(fd);
    }
  }

  return {
    root,
    read,
    text: (rel, max) => read(rel, max)?.toString('utf8') ?? null,
    json(rel, max = MAX_JSON) {
      const buffer = read(rel, max);
      return buffer === null ? null : cleanDeep(JSON.parse(buffer.toString('utf8')));
    },
    list(rel, max = 200) {
      const dir = rel ? locate(rel) : root;
      if (!dir) return [];
      const names = fs.readdirSync(dir);
      if (names.length > max) throw new Error(`${rel || '.'} has more than ${max} entries`);
      return names;
    },
  };
}
