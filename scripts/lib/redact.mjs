// Secret detection and redaction. Pattern based: it lowers risk and does not replace review.
import { clean } from './text.mjs';
const SECRETS = [
  ['github-token', /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/g],
  ['api-key', /sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|AKIA[0-9A-Z]{16}/g],
  ['slack-token', /xox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g],
  ['bearer', /Bearer\s+[A-Za-z0-9._~+/-]{16,}=*/g],
  ['jwt', /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g],
  ['assignment', /\b(password|passwd|secret|api[_-]?key|access[_-]?token)\b["']?\s*[:=]\s*["']?[A-Za-z0-9_\-/+]{8,}/gi],
];
const PERSONAL = [
  ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ['phone', /(?<!\d)(\+972[- ]?|0)5\d[- ]?\d{3}[- ]?\d{4}(?!\d)/g],
  ['card', /(?<!\d)(\d[ -]?){13,19}(?!\d)/g],
];

export function findSecrets(text) {
  return SECRETS.filter(([, re]) => new RegExp(re.source, re.flags).test(String(text))).map(([name]) => name);
}

export function redact(text) {
  let out = String(text);
  for (const [name, re] of [...SECRETS, ...PERSONAL]) out = out.replace(re, `[REDACTED:${name}]`);
  return out;
}

// Stops published text from pinging people, auto-closing issues, loading remote images,
// opening HTML or linking to other issues.
export function neutralise(text) {
  return clean(redact(text))
    .replace(/<(?=[A-Za-z/!?])/g, '&lt;')
    .replace(/!\[/g, '!​[')
    .replace(/~~~/g, "'''")
    .replace(/(^|[^\w`])@(?=[A-Za-z0-9])/g, '$1@​')
    .replace(/\b(close[sd]?|fix(e[sd])?|resolve[sd]?)(\s*:?\s*)(?=(#|[\w.-]+\/[\w.-]+#|https?:\/\/)\d*)/gi, '$1​$3')
    .replace(/#(?=\d)/g, '#​');
}
