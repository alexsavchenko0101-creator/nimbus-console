import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';

const SYSTEM_READ_PATHS = [
  '/bin', '/sbin', '/usr', '/System', '/Library/Apple',
  '/Library/Developer/CommandLineTools', '/Applications/Xcode.app/Contents/Developer',
  '/opt/homebrew/bin', '/opt/homebrew/Cellar', '/opt/homebrew/opt', '/opt/homebrew/lib/node_modules',
  '/usr/local/bin', '/usr/local/Cellar', '/usr/local/opt', '/usr/local/lib/node_modules', '/dev'
];

function profilePath(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function rule(kind, path) {
  return `(${kind} (subpath "${profilePath(path)}"))`;
}

function commandProfile({ workspaceRoot, sourceRoot, fullAccess }) {
  const workspace = resolve(workspaceRoot);
  const source = resolve(sourceRoot || workspace);
  const lines = ['(version 1)', '(deny default)', '(import "system.sb")', '(allow process*)', '(allow sysctl-read)'];
  if (fullAccess) {
    lines.push(rule('allow file-read*', '/'));
    lines.push('(allow network-outbound)');
    lines.push('(allow mach-lookup)');
  } else {
    for (const path of SYSTEM_READ_PATHS) lines.push(rule('allow file-read*', path));
    lines.push(rule('allow file-read*', join(source, 'node_modules')));
    lines.push(rule('allow file-read*', dirname(process.execPath)));
    lines.push(rule('allow file-read*', workspace));
  }
  lines.push(rule('allow file-write*', workspace));
  lines.push(rule('allow file-write*', join(workspace, '.tmp')));
  lines.push('(allow file-write* (literal "/dev/null"))');
  for (const path of SYSTEM_READ_PATHS) lines.push(rule('allow file-read-metadata', path));
  lines.push(rule('allow file-read-metadata', join(source, 'node_modules')));
  lines.push(rule('allow file-read-metadata', dirname(process.execPath)));
  lines.push(rule('allow file-read-metadata', workspace));
  return `${lines.join('\n')}\n`;
}

function minimalEnvironment(workspaceRoot, accessMode) {
  const allowed = new Set(['PATH', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TERM', 'TMPDIR', 'USER', 'LOGNAME', 'SHELL', 'HOME']);
  const env = {};
  for (const key of allowed) if (typeof process.env[key] === 'string') env[key] = process.env[key];
  delete env.NIMBUS_CONTROL_TOKEN;
  if (accessMode !== 'full') {
    env.HOME = workspaceRoot;
    env.TMPDIR = join(workspaceRoot, '.tmp');
    const bins = [
      '/usr/bin', '/bin', '/usr/sbin', '/sbin', '/opt/homebrew/bin', '/usr/local/bin',
      dirname(process.execPath), join(workspaceRoot, 'node_modules', '.bin')
    ];
    env.PATH = [...new Set([...bins, ...(env.PATH || '').split(delimiter).filter(path => SYSTEM_READ_PATHS.some(root => path === root || path.startsWith(`${root}/`)))])].join(delimiter);
  }
  env.TMPDIR = join(workspaceRoot, '.tmp');
  env.NPM_CONFIG_CACHE = join(workspaceRoot, '.tmp', 'npm-cache');
  return env;
}

function signalSandboxProcessTree(child, signal) {
  if (!child?.pid) return;
  try { process.kill(-child.pid, signal); return true; }
  catch { try { return child.kill(signal); } catch { return false; } }
}

/**
 * Runs a shell command from a staged workspace under macOS Seatbelt. In the
 * default mode, the selected source project is read-only and the workspace is
 * the only writable tree; network access is denied. Full mode allows reads and
 * outbound network, while writes still stay staged inside the workspace.
 */
export async function runAgentCommand({ command, workspaceRoot, sourceRoot, accessMode = 'isolated', signal, timeoutMs = 300_000 }) {
  if (process.platform !== 'darwin') throw new Error('Безопасный запуск команд агентов поддерживается только в macOS.');
  if (typeof command !== 'string' || !command.trim() || command.length > 4_000 || command.includes('\0')) throw new Error('Команда должна содержать от 1 до 4 000 символов.');
  if (accessMode !== 'isolated' && accessMode !== 'full') throw new Error('Неизвестный режим доступа запуска.');
  const workspace = resolve(workspaceRoot);
  const controlDirectory = await mkdtemp(join(tmpdir(), 'nimbus-agent-sandbox-'));
  const profile = join(controlDirectory, 'profile.sb');
  const tempDirectory = join(workspace, '.tmp');
  let child;
  try {
    await mkdir(tempDirectory, { recursive: true, mode: 0o700 });
    await writeFile(profile, commandProfile({ workspaceRoot: workspace, sourceRoot, fullAccess: accessMode === 'full' }), { mode: 0o600, flag: 'wx' });
    const args = ['-f', profile, '/bin/zsh', '-f', '-c', command];
    const environment = minimalEnvironment(workspace, accessMode);
    child = spawn('/usr/bin/sandbox-exec', args, {
      cwd: workspace,
      env: environment,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
      windowsHide: true
    });
    const result = await new Promise((resolveResult, reject) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      let forceKillTimer;
      let terminationError = null;
      const append = (current, data, limit) => `${current}${data.toString('utf8')}`.slice(-limit);
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        if (error) reject(error);
        else resolveResult(value);
      };
      const terminate = () => {
        signalSandboxProcessTree(child, 'SIGTERM');
        if (!forceKillTimer) forceKillTimer = setTimeout(() => signalSandboxProcessTree(child, 'SIGKILL'), 1000);
      };
      const onAbort = () => { terminationError = Object.assign(new Error('Выполнение команды остановлено.'), { name: 'AbortError' }); terminate(); };
      const timer = setTimeout(() => { terminationError = new Error('Команда превысила лимит 5 минут.'); terminate(); }, timeoutMs);
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });
      child.stdout.on('data', data => { stdout = append(stdout, data, 20_000); });
      child.stderr.on('data', data => { stderr = append(stderr, data, 8_000); });
      child.once('error', error => { clearTimeout(forceKillTimer); finish(error); });
      child.once('close', code => {
        const remainingProcesses = signalSandboxProcessTree(child, 'SIGTERM');
        const complete = () => {
          clearTimeout(forceKillTimer);
          const output = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n[stderr]\n');
          if (terminationError) finish(terminationError);
          else finish(null, `Exit code: ${code ?? 'unknown'}\n${output || '(no output)'}`);
        };
        if (remainingProcesses) {
          clearTimeout(forceKillTimer);
          forceKillTimer = setTimeout(() => { signalSandboxProcessTree(child, 'SIGKILL'); complete(); }, 1000);
        }
        else complete();
      });
    });
    return result;
  } finally {
    await rm(controlDirectory, { recursive: true, force: true }).catch(() => {});
  }
}

export function createAgentCommandProfileForTest(options) {
  return commandProfile(options);
}
