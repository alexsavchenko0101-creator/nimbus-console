import { chmodSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function preparePty(pty, platform, arch) {
  const dirs = [join(pty, 'prebuilds', `${platform}-${arch}`), join(pty, 'build', 'Release')];
  const findFile = name =>
    dirs.map(dir => join(dir, name)).find(path => statSync(path, { throwIfNoEntry: false })?.isFile());

  if (!findFile('pty.node')) {
    throw new Error(`Missing node-pty native module (pty.node) for ${platform}-${arch}.`);
  }

  // node-pty 1.1.0 uses forkpty directly on Linux and only builds spawn-helper on macOS.
  const helper = findFile('spawn-helper');
  if (helper) chmodSync(helper, 0o755);
  else if (platform === 'darwin') throw new Error(`Missing node-pty spawn-helper for ${platform}-${arch}.`);
}
