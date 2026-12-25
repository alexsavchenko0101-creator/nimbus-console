import { readFile, writeFile, mkdir, chmod, realpath, stat, readdir } from 'node:fs/promises';
import { resolve as resolvePath, relative as relativePath, isAbsolute, sep, dirname as pathDirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { logger } from '../config/logger.mjs';

// Validation helpers
function validName(value, max = 48) {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) return false;
  const stripped = value.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '');
  if (stripped.length === 0) return false;
  return !/[\0\r\n\t]/.test(value);
}

// Project validation
export function validateProject(input, profiles) {
  const project = {
    id: typeof input?.id === 'string' ? input.id : randomUUID(),
    mode: input?.mode === 'local' ? 'local' : 'remote',
    serverId: typeof input?.serverId === 'string' ? input.serverId : '',
    name: typeof input?.name === 'string' ? input.name.trim() : '',
    path: typeof input?.path === 'string' ? input.path.trim() : ''
  };
  if (!validName(project.name, 80)) throw new Error('Give this project a name.');
  if (project.mode === 'local') {
    if (!project.path || project.path.length > 1024 || /[\0\r\n]/.test(project.path) || !isAbsolute(project.path)) throw new Error('Choose an absolute folder path on this Mac.');
    project.path = resolvePath(project.path);
    project.serverId = '';
  } else {
    if (!profiles.some(profile => profile.id === project.serverId)) throw new Error('Choose a saved server for this project.');
    if (!project.path || project.path.length > 1024 || /[\0\r\n]/.test(project.path) || (project.path !== '~' && !project.path.startsWith('/') && !project.path.startsWith('~/'))) throw new Error('Choose an absolute folder path, ~, or one that starts with ~/.');
  }
  return project;
}

// Project CRUD
export async function readProjects(projectsFile) {
  try {
    const parsed = JSON.parse(await readFile(projectsFile, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error.code !== 'ENOENT') logger.error('Could not read projects', { error: error.message });
    return [];
  }
}

export async function saveProjects(projects, configDir, projectsFile) {
  await mkdir(configDir, { recursive: true, mode: 0o700 });
  await writeFile(projectsFile, JSON.stringify(projects, null, 2), { mode: 0o600 });
  await chmod(configDir, 0o700);
  await chmod(projectsFile, 0o600);
}

// File resolution with path traversal protection
export async function resolveProjectFile(rootPath, relative) {
  if (!relative || typeof relative !== 'string' || relative.length > 2048) throw new Error('Invalid file path.');
  if (/[\0\r\n]/.test(relative)) throw new Error('Invalid file path.');
  if (relative === '.' || relative === './') return { root: await realpath(rootPath), target: await realpath(rootPath) };

  const root = await realpath(rootPath);
  const candidate = resolvePath(root, relative);
  let target;
  try { target = await realpath(candidate); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const parentExists = await stat(pathDirname(candidate)).then(() => true).catch(() => false);
    if (!parentExists) throw new Error('Parent directory does not exist.', { cause: error });
    target = candidate;
  }

  const common = relativePath(root, target);
  if (common.startsWith('..') || isAbsolute(common)) {
    logger.warn('[Security] Path traversal attempt blocked', {
      path: relative,
      projectRoot: root
    });
    throw new Error('Path is outside the project directory.');
  }

  const segments = common.split(sep).filter(Boolean);
  const forbidden = new Set(['.git', '.DS_Store', 'node_modules', '.env', '.env.local', '.env.production', '.env.development', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml']);
  if (segments.some(segment => forbidden.has(segment))) throw new Error('This path is excluded from project access.');

  return { root, target };
}

// Background snapshot creation
export async function createBackgroundSnapshot(projectPath) {
  const root = await realpath(projectPath);
  const entries = await readdir(root, { withFileTypes: true, recursive: false });
  const files = [];
  for (const entry of entries) {
    if (entry.isFile() && !entry.name.startsWith('.')) {
      files.push({ name: entry.name, type: 'file' });
    } else if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
      files.push({ name: entry.name, type: 'directory' });
    }
  }
  return { root, files: files.slice(0, 100) };
}

export function getProjectById(id, projects) {
  return projects.find(project => project.id === id);
}
