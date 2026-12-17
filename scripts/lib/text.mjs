// Text that comes from an agent is shown to a person and published. These characters
// can hide or rewrite what a reader sees (terminal escapes, direction overrides).
const HIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F‪-‮⁦-⁩]/g;

export const clean = (text) => String(text).replace(/\r\n?/g, '\n').replace(HIDDEN, '');
export const hasHidden = (text) => new RegExp(HIDDEN.source).test(String(text).replace(/\r/g, ''));

export function cleanDeep(value) {
  if (typeof value === 'string') return clean(value);
  if (Array.isArray(value)) return value.map(cleanDeep);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [clean(k), cleanDeep(v)]));
  return value;
}
