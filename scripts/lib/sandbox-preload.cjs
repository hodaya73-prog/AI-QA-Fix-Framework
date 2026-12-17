'use strict';
// Loaded into every sandboxed process before project code. Node 24's Permission Model
// does not cover these: _debugProcess starts a debugger in another process of the same
// user (code execution outside the sandbox), and kill/setPriority reach other processes.
// node:sqlite, which writes anywhere, is switched off by a flag in sandbox.mjs.
const os = require('node:os');

const lock = (object, key) => Object.defineProperty(object, key, {
  value: undefined, writable: false, configurable: false, enumerable: false,
});
for (const key of ['_debugProcess', '_debugEnd', '_kill', 'kill', 'execve']) lock(process, key);
lock(os, 'setPriority');
require('node:module').syncBuiltinESMExports();
