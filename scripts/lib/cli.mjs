import { pathToFileURL } from 'node:url';

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const key = a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase());
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else { out[key] = next; i += 1; }
  }
  return out;
}

export function main(metaUrl, fn) {
  if (metaUrl !== pathToFileURL(process.argv[1] || '').href) return;
  Promise.resolve().then(() => fn(parseArgs(process.argv.slice(2)))).catch((e) => {
    console.error(String(e.message).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, ''));
    process.exitCode = 1;
  });
}
