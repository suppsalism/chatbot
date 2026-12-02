#!/usr/bin/env node
/**
 * Verifies the published type declarations, the way a consumer meets them.
 * Run after `npm run build`.
 *
 * 1. tests/types/consumer.ts is compiled against the built package under each
 *    resolution mode a consumer might use — ESM and CommonJS under nodenext,
 *    bundler, and node10 — in a scratch project that installs this package by
 *    symlink, so `@suppsalismjs/chatbot` resolves through package.json exactly
 *    as it would from npm. That catches a declaration file the exports map
 *    cannot reach, which is how the types went missing before 3.1.1.
 *
 * 2. The names src/index.d.ts declares must match what the ESM and CommonJS
 *    bundles actually export, so the hand-written file cannot drift from the
 *    code in either direction.
 */
import { mkdtemp, mkdir, readFile, writeFile, symlink, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const pkg = require(path.join(root, 'package.json'));

const failures = [];

// --- 1. compile a consumer under every resolution mode ----------------------

const BASE = {
  strict: true,
  noEmit: true,
  skipLibCheck: false, // the point is to check our own declaration file
  target: ts.ScriptTarget.ES2022,
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  types: [],
};

const MODES = [
  {
    name: 'nodenext, ESM',
    file: 'consumer.mts',
    options: { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext },
  },
  {
    name: 'nodenext, CommonJS',
    file: 'consumer.cts',
    options: { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext },
  },
  {
    name: 'bundler',
    file: 'consumer.ts',
    options: { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler },
  },
  {
    name: 'node10',
    file: 'consumer.ts',
    options: { module: ts.ModuleKind.CommonJS, moduleResolution: ts.ModuleResolutionKind.Node10 },
  },
];

const consumer = await readFile(path.join(root, 'tests/types/consumer.ts'), 'utf8');
const scratch = await mkdtemp(path.join(tmpdir(), 'ss-chat-types-'));

try {
  // Installed the way npm would install it: node_modules/<name> → this package.
  const installed = path.join(scratch, 'node_modules', ...pkg.name.split('/'));
  await mkdir(path.dirname(installed), { recursive: true });
  await symlink(root, installed, 'dir');

  for (const mode of MODES) {
    const file = path.join(scratch, mode.file);
    await writeFile(file, consumer);

    const program = ts.createProgram([file], { ...BASE, ...mode.options });
    const diagnostics = ts.getPreEmitDiagnostics(program);

    if (diagnostics.length === 0) {
      console.log(`✓ types compile (${mode.name})`);
      continue;
    }

    const host = {
      getCanonicalFileName: (name) => name,
      getCurrentDirectory: () => scratch,
      getNewLine: () => '\n',
    };
    failures.push(`${mode.name}:\n${ts.formatDiagnostics(diagnostics, host).trim()}`);
  }
} finally {
  await rm(scratch, { recursive: true, force: true });
}

// --- 2. declared names = runtime exports ------------------------------------

const declaration = await readFile(path.join(root, 'src/index.d.ts'), 'utf8');
const declared = [...declaration.matchAll(/^export declare (?:function|const) (\w+)/gm)]
  .map((match) => match[1])
  .sort();

const bundles = {
  esm: Object.keys(await import(pathToFileURL(path.join(root, 'dist/chatbot.modern.js')).href)),
  cjs: Object.keys(require(path.join(root, 'dist/chatbot.cjs'))),
};

for (const [format, names] of Object.entries(bundles)) {
  const exported = [...names].sort();
  const missing = exported.filter((name) => !declared.includes(name));
  const extra = declared.filter((name) => !exported.includes(name));
  if (missing.length)
    failures.push(`${format} exports ${missing.join(', ')}, undeclared in src/index.d.ts`);
  if (extra.length)
    failures.push(`src/index.d.ts declares ${extra.join(', ')}, not exported by ${format}`);
}

if (failures.length > 0) {
  console.error('\n✗ types check failed:\n');
  for (const message of failures) console.error(`${message}\n`);
  process.exit(1);
}

console.log(`✓ declared exports match both bundles (${declared.join(', ')})`);
