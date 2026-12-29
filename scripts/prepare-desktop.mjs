import { chmod, cp, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preparePty } from './prepare-pty.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const staging = join(root, 'desktop', 'staging');
const backend = join(staging, 'backend');
const runtime = join(staging, 'runtime');
const linuxTargetIndex = process.argv.indexOf('--linux');
const targetPlatform = linuxTargetIndex >= 0 ? 'linux' : 'darwin';
const targetArch = linuxTargetIndex >= 0 ? process.argv[linuxTargetIndex + 1] : 'arm64';
if (targetPlatform === 'linux' && !['x64', 'arm64'].includes(targetArch)) {
  throw new Error('Linux builds require an explicit x64 or arm64 target.');
}
if (process.platform !== targetPlatform || process.arch !== targetArch) {
  throw new Error(`Build ${targetPlatform}-${targetArch} on a matching native host (current: ${process.platform}-${process.arch}).`);
}
const files = ['server.mjs', 'mcp-extensions.mjs', 'proxy-connector.mjs', 'remote-file-bridge.py', 'chat-bridge.py'];
const directories = ['config', 'middleware', 'services', 'schemas', 'resources'];

await rm(staging, { recursive: true, force: true });
await mkdir(backend, { recursive: true });
await mkdir(runtime, { recursive: true });
for (const file of files) await copyFile(join(root, file), join(backend, file));
for (const dir of [...directories, 'dist']) {
  await cp(join(root, dir), join(backend, dir), {
    recursive: true,
    filter: path => !['node_modules', 'nimbus-api'].includes(basename(path)) && !basename(path).startsWith('.env')
  });
}

// Keep transitive runtime dependencies identical to the tested lockfile.
const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
const rootManifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const manifest = { ...lock.packages[''], ...(rootManifest.overrides ? { overrides: rootManifest.overrides } : {}), private: true, type: 'module' };
await writeFile(join(backend, 'package.json'), JSON.stringify(manifest, null, 2));
await copyFile(join(root, 'package-lock.json'), join(backend, 'package-lock.json'));
const install = spawnSync('npm', ['ci', '--omit=dev', '--prefer-offline', '--no-audit', '--no-fund'], { cwd: backend, stdio: 'inherit' });
if (install.error) throw install.error;
if (install.status !== 0) throw new Error(`Backend dependency install failed with exit code ${install.status}.`);

const bundledNode = join(runtime, 'node');
const pty = join(backend, 'node_modules', 'node-pty');
preparePty(pty, targetPlatform, targetArch);
if (targetPlatform === 'darwin') {
  for (const dir of ['third_party', 'deps', 'prebuilds/win32-arm64', 'prebuilds/win32-x64', 'prebuilds/darwin-x64']) {
    await rm(join(pty, dir), { recursive: true, force: true });
  }
  const archs = spawnSync('lipo', ['-archs', process.execPath], { encoding: 'utf8' });
  if (archs.stdout?.trim().split(/\s+/).length > 1) {
    const thin = spawnSync('lipo', [process.execPath, '-thin', 'arm64', '-output', bundledNode]);
    if (thin.status !== 0) throw new Error('Failed to extract arm64 Node runtime.');
  } else {
    await copyFile(process.execPath, bundledNode);
  }
} else {
  await copyFile(process.execPath, bundledNode);
}
await chmod(bundledNode, 0o755);
process.stdout.write(`Prepared the standalone Node runtime and backend in ${staging}.\n`);
