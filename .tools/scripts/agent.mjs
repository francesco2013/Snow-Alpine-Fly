// Isolated build/serve helper for parallel work on the same src/ tree.
//   node .tools/scripts/agent.mjs build <name>
//   node .tools/scripts/agent.mjs serve <name> <port>
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [cmd, name, port] = process.argv.slice(2);
if (!cmd || !name) {
  console.error('usage: agent.mjs build|serve <name> [port]');
  process.exit(2);
}
const dir = path.join(root, '.tools/agents', name, 'dist');
fs.mkdirSync(dir, { recursive: true });
const link = path.join(dir, 'assets');
if (!fs.existsSync(link)) fs.symlinkSync(path.join(root, 'assets'), link, 'dir');

if (cmd === 'build') {
  const out = spawn(process.execPath, [path.join(root, 'build.mjs')], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ALPINE_OUT: dir },
  });
  out.on('exit', (code) => process.exit(code ?? 1));
} else if (cmd === 'serve') {
  fs.copyFileSync(path.join(root, 'server.js'), path.join(dir, 'serve.mjs'));
  const out = spawn(process.execPath, [path.join(dir, 'serve.mjs')], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, PORT: port || '4180' },
  });
  out.on('exit', (code) => process.exit(code ?? 1));
} else {
  console.error('unknown command', cmd);
  process.exit(2);
}
