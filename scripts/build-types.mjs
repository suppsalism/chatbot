#!/usr/bin/env node
/**
 * Emits the package's type declarations: src/index.d.ts, copied to
 *
 *   dist/index.d.ts   — read as ESM types (the package is "type": "module")
 *   dist/index.d.cts  — read as CommonJS types, for consumers that resolve the
 *                       "require" condition
 *
 * The file is hand-written rather than generated. microbundle's own type
 * generation, given a JavaScript entry, emits only the entry's declaration —
 * a list of re-exports from files it never emits — so it is turned off in the
 * build scripts. `npm run check:types` guards this file against drift.
 */
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const source = path.join(root, 'src/index.d.ts');
const dist = path.join(root, 'dist');

await mkdir(dist, { recursive: true });
// Left behind by builds before 3.1.1, when microbundle still generated types.
await rm(path.join(dist, 'umd.d.ts'), { force: true });

for (const name of ['index.d.ts', 'index.d.cts']) {
  await copyFile(source, path.join(dist, name));
  console.log(`✓ dist/${name}`);
}
