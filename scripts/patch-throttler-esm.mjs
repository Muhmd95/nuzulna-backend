import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { rolldown } from 'rolldown';

const throttlerDir = path.resolve('node_modules/@nestjs/throttler');
const throttlerPkgPath = path.join(throttlerDir, 'package.json');
const throttlerEntryPath = path.join(throttlerDir, 'dist/index.js');
const throttlerEsmPath = path.join(throttlerDir, 'dist/index.mjs');

if (!existsSync(throttlerPkgPath) || !existsSync(throttlerEntryPath)) {
  console.log('@nestjs/throttler not found; skipping ESM wrapper generation.');
  process.exit(0);
}

const require = createRequire(import.meta.url);
const cjsMod = require(throttlerEntryPath);
const namedExports = Object.keys(cjsMod).filter(
  (key) =>
    /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) &&
    key !== '__esModule' &&
    key !== 'default',
);

const EXTERNALS = [
  '@nestjs/common',
  '@nestjs/core',
  'async_hooks',
  'node:async_hooks',
  'crypto',
  'node:crypto',
  'net',
  'node:net',
];

const bundle = await rolldown({
  input: throttlerEntryPath,
  platform: 'node',
  external: EXTERNALS,
});

const { output } = await bundle.generate({ format: 'esm' });
let code = output[0].code;

const preamble = [
  "import * as __ext_nestjs_common from '@nestjs/common';",
  "import * as __ext_nestjs_core from '@nestjs/core';",
  "import * as __ext_async_hooks from 'node:async_hooks';",
  "import * as __ext_crypto from 'node:crypto';",
  "import * as __ext_net from 'node:net';",
  'const __require = (id) => {',
  '  switch (id) {',
  "    case '@nestjs/common': return __ext_nestjs_common;",
  "    case '@nestjs/core': return __ext_nestjs_core;",
  "    case 'async_hooks':",
  "    case 'node:async_hooks': return __ext_async_hooks;",
  "    case 'crypto':",
  "    case 'node:crypto': return __ext_crypto;",
  "    case 'net':",
  "    case 'node:net': return __ext_net;",
  "    default: throw new Error('Unexpected external require in @nestjs/throttler ESM wrapper: ' + id);",
  '  }',
  '};',
].join('\n');

if (!code.includes('import { createRequire } from "node:module";')) {
  throw new Error('Expected createRequire import in rolldown output.');
}
code = code.replace('import { createRequire } from "node:module";', preamble);

const requireLinePattern =
  /^var __require = .*createRequire\(import\.meta\.url\).*;\r?\n/m;
if (!requireLinePattern.test(code)) {
  throw new Error('Expected __require declaration in rolldown output.');
}
code = code.replace(requireLinePattern, '');

const defaultExportPattern = /export default (require_dist\(\));\r?\nexport \{\};\r?\n?$/;
if (!defaultExportPattern.test(code)) {
  throw new Error('Expected trailing default export in rolldown output.');
}
code = code.replace(
  defaultExportPattern,
  [
    'const __throttler = require_dist();',
    'export default __throttler;',
    `export const { ${namedExports.join(', ')} } = __throttler;`,
    '',
  ].join('\n'),
);

if (code.includes('createRequire')) {
  throw new Error('createRequire still present in generated @nestjs/throttler ESM.');
}

writeFileSync(throttlerEsmPath, code, 'utf8');

const pkg = JSON.parse(readFileSync(throttlerPkgPath, 'utf8'));
pkg.exports = {
  '.': {
    types: './dist/index.d.ts',
    import: './dist/index.mjs',
    require: './dist/index.js',
  },
  './package.json': './package.json',
  './*': './*',
};
writeFileSync(throttlerPkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

console.log(
  `Generated pure ESM wrapper for @nestjs/throttler (${namedExports.length} exports).`,
);
