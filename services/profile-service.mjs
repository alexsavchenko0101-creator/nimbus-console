import { readFile, writeFile, mkdir, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { logger } from '../config/logger.mjs';

// Validation helpers
function validHost(host) {
  return typeof host === 'string' && host.length > 0 && host.length <= 255 && !/[\0\r\n]/.test(host);
}

function validName(value, max = 48) {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) return false;
  const stripped = value.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '');
  if (stripped.length === 0) return false;
  return !/[\0\r\n\t]/.test(value);
}

function validPort(value) {
  return Number.isInteger(value) && value >= 1 && value <= 65535;
}

export function proxyRequiresPassword(profile) {
  return profile.route !== 'direct' && Boolean(profile.proxyUsername);
}

export function validProxyPassword(profile, password) {
  if (!proxyRequiresPassword(profile)) return true;
  return typeof password === 'string' && password.length > 0 && password.length <= 1024 && !/[\0\r\n]/.test(password);
}

// Profile validation
export function validateProfile(input) {
  const profile = {
    id: typeof input?.id === 'string' ? input.id : randomUUID(),
    name: typeof input?.name === 'string' ? input.name.trim() : '',
    host: typeof input?.host === 'string' ? input.host.trim() : '',
    username: typeof input?.username === 'string' ? input.username.trim() : '',
    port: Number(input?.port || 22),
    identityFile: typeof input?.identityFile === 'string' ? input.identityFile.trim() : '',
    remoteDirectory: typeof input?.remoteDirectory === 'string' ? input.remoteDirectory.trim() : '~',
    route: ['http', 'https', 'socks5'].includes(input?.route) ? input.route : 'direct',
    proxyHost: typeof input?.proxyHost === 'string' ? input.proxyHost.trim() : '',
    proxyPort: Number(input?.proxyPort || 1080),
    proxyUsername: typeof input?.proxyUsername === 'string' ? input.proxyUsername.trim() : '',
    bastionUser: '', claudeProxy: '', claudeProxyUsername: '',
    claudeInstalled: Boolean(input?.claudeInstalled),
    claudeAuthenticated: Boolean(input?.claudeAuthenticated),
    claudeVersion: typeof input?.claudeVersion === 'string' ? input.claudeVersion.slice(0, 80) : ''
  };
  if (!validName(profile.name)) throw new Error('Give this server a short name.');
  if (!validHost(profile.host)) throw new Error('Enter a valid server hostname or IP address.');
  if (!validName(profile.username, 64) || !/^[a-zA-Z0-9._-]+$/.test(profile.username)) throw new Error('Enter a valid SSH username.');
  if (!validPort(profile.port)) throw new Error('SSH port must be between 1 and 65535.');
  if (profile.identityFile && (profile.identityFile.length > 500 || /[\0\r\n]/.test(profile.identityFile))) throw new Error('Invalid SSH key path.');
  if (profile.route !== 'direct') {
    if (!validHost(profile.proxyHost)) throw new Error('Enter a valid proxy hostname or IP address.');
    if (!validPort(profile.proxyPort)) throw new Error('Proxy port must be between 1 and 65535.');
    if (profile.proxyUsername.length > 255 || /[\0\r\n]/.test(profile.proxyUsername)) throw new Error('Invalid proxy username.');
  }
  if (profile.remoteDirectory && (profile.remoteDirectory.length > 1024 || /[\0\r\n]/.test(profile.remoteDirectory) || (profile.remoteDirectory !== '~' && !profile.remoteDirectory.startsWith('/') && !profile.remoteDirectory.startsWith('~/')))) throw new Error('Project path must be absolute, ~, or start with ~/.' );
  return profile;
}

// Profile CRUD
export async function readProfiles(profilesFile) {
  try {
    const parsed = JSON.parse(await readFile(profilesFile, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error.code !== 'ENOENT') logger.error('Could not read profiles', { error: error.message });
    return [];
  }
}

export async function saveProfiles(profiles, configDir, profilesFile) {
  await mkdir(configDir, { recursive: true, mode: 0o700 });
  await writeFile(profilesFile, JSON.stringify(profiles, null, 2), { mode: 0o600 });
  await chmod(configDir, 0o700);
  await chmod(profilesFile, 0o600);
}

// SSH utilities
export function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

export function expandHome(path, homedir) {
  return path.replace(/^~(?=\/)/, homedir);
}

export function remoteDirectoryCommand(path) {
  const value = path || '~';
  if (value === '~') return 'cd -- "$HOME"';
  if (value.startsWith('~/')) return `cd -- "$HOME"/${shellQuote(value.slice(2))}`;
  return `cd -- ${shellQuote(value)}`;
}

export function buildSshArgs(profile, processExecPath, dirname, homedir, { interactive = true, remoteCommand = null, dynamicForwardPort = null, verbose = false } = {}) {
  const args = [interactive ? '-tt' : '-T', '-p', String(profile.port), '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=3', '-o', 'StrictHostKeyChecking=accept-new'];
  if (interactive) args.push('-o', 'RequestTTY=force');
  if (dynamicForwardPort) args.push('-N', '-D', `127.0.0.1:${dynamicForwardPort}`, '-o', 'ExitOnForwardFailure=yes');
  if (verbose) args.push('-v');
  if (profile.identityFile) args.push('-i', expandHome(profile.identityFile, homedir), '-o', 'IdentitiesOnly=yes');
  if (profile.route === 'socks5' || profile.route === 'http' || profile.route === 'https') {
    if (profile.proxyUsername || profile.route === 'https') {
      const helper = join(dirname, 'proxy-connector.mjs');
      args.push('-o', `ProxyCommand=exec ${shellQuote(processExecPath)} ${shellQuote(helper)} ${profile.route} ${shellQuote(profile.proxyHost)} ${profile.proxyPort} ${shellQuote(profile.host)} ${profile.port}`);
    } else {
      const proxy = shellQuote(`${profile.proxyHost}:${profile.proxyPort}`);
      const mode = profile.route === 'socks5' ? '5' : 'connect';
      args.push('-o', `ProxyCommand=exec nc -X ${mode} -x ${proxy} %h %p`);
    }
  } else if (profile.route === 'bastion') {
    const bastion = profile.bastionUser ? `${profile.bastionUser}@${profile.proxyHost}` : profile.proxyHost;
    args.push('-J', `${bastion}:${profile.proxyPort}`);
  }
  const envVars = profile.claudeProxy
    ? `export HTTP_PROXY=${shellQuote(profile.claudeProxy)} HTTPS_PROXY=${shellQuote(profile.claudeProxy)} http_proxy=${shellQuote(profile.claudeProxy)} https_proxy=${shellQuote(profile.claudeProxy)}; `
    : '';
  const remoteShell = `${envVars}${remoteDirectoryCommand(profile.remoteDirectory)} || { printf 'Nimbus: cannot open remote directory\\n' >&2; exit 72; }; printf '\\033]0;NIMBUS_SSH_READY\\007'; exec "\${SHELL:-/bin/bash}" -il`;
  args.push(`${profile.username}@${profile.host}`);
  if (!dynamicForwardPort) args.push(remoteCommand || remoteShell);
  return args;
}

export function getProfileById(id, profiles) {
  return profiles.find(profile => profile.id === id);
}
