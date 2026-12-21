#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const python = resolve(root, '.venv/bin/python');
const apiPort = process.env.API_PORT || '8000';
const webPort = process.env.PORT || '3000';

const children = [];
let shuttingDown = false;

function run(name, command, args, env) {
  const child = spawn(command, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const prefix = (line) => `[${name}] ${line}`;
  child.stdout.on('data', (chunk) => process.stdout.write(chunk.toString().replace(/^/gm, prefix)));
  child.stderr.on('data', (chunk) => process.stderr.write(chunk.toString().replace(/^/gm, prefix)));
  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`[${name}] exited (${signal || code})`);
      shutdown(code ?? 1);
    }
  });
  children.push(child);
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 400);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

if (!existsSync(python)) {
  console.error('Python venv not found at .venv. Create it and install requirements.txt first.');
  process.exit(1);
}

run(
  'api',
  python,
  ['-m', 'uvicorn', 'backend.main:app', '--host', '127.0.0.1', '--port', apiPort],
  {}
);
run(
  'web',
  'npx',
  ['next', 'dev', '-H', '0.0.0.0', '-p', webPort],
  { NEXT_PUBLIC_DEV_API: '1', API_PORT: apiPort }
);
