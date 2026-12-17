// Evidence ledger. Only agent-tool writes here; the guard blocks agents from doing so.
import fs from 'node:fs';
import path from 'node:path';

export function loadEvidence(evidenceDir) {
  if (!fs.existsSync(evidenceDir)) return [];
  return fs.readdirSync(evidenceDir)
    .filter((f) => /^E-\d{3}\.json$/.test(f)).sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(evidenceDir, f), 'utf8')));
}

export function saveEvidence(evidenceDir, record) {
  const id = `E-${String(loadEvidence(evidenceDir).length + 1).padStart(3, '0')}`;
  const full = { id, at: new Date().toISOString(), ...record };
  fs.writeFileSync(path.join(evidenceDir, `${id}.json`), JSON.stringify(full, null, 2), { flag: 'wx' });
  return full;
}
