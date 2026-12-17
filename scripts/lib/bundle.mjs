// OWNER SIDE. Reads the bundle an agent hands over, before git does, so that a small file
// cannot unfold into a huge one (L-20). Every object is inflated with a ceiling, and a
// delta is charged by the size of what it produces. Nothing is written anywhere.
import zlib from 'node:zlib';

export const BUNDLE_LIMITS = {
  refs: 32, // one fix commit and up to 20 evidence commits, with room to spare
  objects: 10000,
  objectBytes: 8 * 1024 * 1024,
  totalBytes: 64 * 1024 * 1024,
};
const SIGNATURE = '# v2 git bundle\n'; // what git writes for a SHA-1 repository
const MAX_HEADER = 16 * 1024;
const HASH = 20;
const DELTA = { offset: 6, ref: 7 };

const bad = (why) => new Error(`the bundle is not acceptable: ${why}`);

export function checkBundle(bytes, limits = BUNDLE_LIMITS) {
  if (bytes.subarray(0, SIGNATURE.length).toString('latin1') !== SIGNATURE) throw bad('not a version 2 git bundle');
  const end = bytes.subarray(0, MAX_HEADER).indexOf('\n\n');
  if (end < 0) throw bad('the header does not end');
  const lines = bytes.subarray(SIGNATURE.length, end + 1).toString('utf8').split('\n').filter(Boolean);
  if (lines.filter((l) => !l.startsWith('-')).length > limits.refs) throw bad(`more than ${limits.refs} references`);

  const pack = bytes.subarray(end + 2);
  if (pack.length < 12 + HASH || pack.subarray(0, 4).toString('latin1') !== 'PACK' || ![2, 3].includes(pack.readUInt32BE(4))) {
    throw bad('no pack after the header');
  }
  const count = pack.readUInt32BE(8);
  if (count > limits.objects) throw bad(`${count} objects, limit ${limits.objects}`);

  const body = pack.subarray(0, pack.length - HASH);
  let at = 12;
  const byte = () => {
    if (at >= body.length) throw bad('it ends in the middle of an object');
    return body[at++];
  };
  // Little-endian base-128 number, as in object headers and delta headers.
  const number = (next, start, factor) => {
    let value = start;
    let scale = factor;
    for (let c = 0x80, i = 0; c & 0x80; i += 1) {
      if (i === 8) throw bad('a size is too long');
      c = next();
      value += (c & 0x7f) * scale;
      scale *= 128;
    }
    return value;
  };

  let total = 0;
  let deltas = 0;
  for (let n = 0; n < count; n += 1) {
    const first = byte();
    const type = (first >> 4) & 7;
    if (type === 0 || type === 5) throw bad('unknown object type');
    const size = first & 0x80 ? number(byte, first & 0x0f, 16) : first & 0x0f;
    if (type === DELTA.ref) at += HASH;
    if (type === DELTA.offset) for (let c = 0x80, i = 0; c & 0x80; i += 1) {
      if (i === 8) throw bad('a delta offset is too long');
      c = byte();
    }
    if (size > limits.objectBytes) throw bad(`an object is larger than ${limits.objectBytes} bytes`);

    let data;
    try {
      data = zlib.inflateSync(body.subarray(at), { info: true, maxOutputLength: Math.max(size, 1) });
    } catch {
      throw bad('an object does not unpack to the size it declares');
    }
    if (data.buffer.length !== size) throw bad('an object does not unpack to the size it declares');
    at += data.engine.bytesWritten;

    let produced = size;
    if (type === DELTA.offset || type === DELTA.ref) {
      deltas += 1;
      let read = 0;
      const next = () => {
        if (read >= data.buffer.length) throw bad('a delta is cut short');
        return data.buffer[read++];
      };
      number(next, 0, 1); // size of the base
      produced = number(next, 0, 1);
      if (produced > limits.objectBytes) throw bad(`an object is larger than ${limits.objectBytes} bytes`);
    }
    // What was inflated and what a delta produces both cost memory and time.
    total += Math.max(size, produced);
    if (total > limits.totalBytes) throw bad(`it unpacks to more than ${limits.totalBytes} bytes`);
  }
  if (at !== body.length) throw bad('there is data after the last object');
  return { objects: count, deltas, totalBytes: total };
}
