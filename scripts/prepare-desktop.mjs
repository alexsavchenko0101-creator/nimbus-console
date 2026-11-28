import { chmod, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const staging = join(root, 'desktop', 'staging');
const backend = join(staging, 'backend');
const runtime = join(staging, 'runtime');
const files = ['server.mjs', 'mcp-extensions.mjs', 'proxy-connector.mjs', 'remote-file-bridge.py', 'chat-bridge.py'];
const runtimeDependencies = ['@modelcontextprotocol/client', 'express', 'node-pty', 'ws'];

if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  throw new Error('Build the Mac app on Apple Silicon (darwin-arm64).');
}

await rm(staging, { recursive: true, force: true });
await mkdir(backend, { recursive: true });
await mkdir(runtime, { recursive: true });
for (const file of files) await copyFile(join(root, file), join(backend, file));
await (await import('node:fs/promises')).cp(join(root, 'dist'), join(backend, 'dist'), { recursive: true });

const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
const dependencies = Object.fromEntries(runtimeDependencies.map(name => {
  const entry = lock.packages[`node_modules/${name}`];
  if (!entry?.version) throw new Error(`Could not find the locked version for ${name}.`);
  return [name, entry.version];
}));
await writeFile(join(backend, 'package.json'), JSON.stringify({ name: 'nimbus-local-backend', private: true, type: 'module', dependencies }, null, 2));

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const install = spawnSync(npmCommand, ['install', '--omit=dev', '--no-audit', '--no-fund', '--package-lock=false'], { cwd: backend, stdio: 'inherit' });
if (install.error) throw install.error;
if (install.status !== 0) throw new Error(`Backend dependency install failed with exit code ${install.status}.`);

const bundledNode = join(runtime, 'node');
await copyFile(process.execPath, bundledNode);
await chmod(bundledNode, 0o755);
console.log(`Prepared the standalone Node runtime and backend in ${staging}.`);
