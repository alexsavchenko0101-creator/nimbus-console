import { createHash, randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { chmod, lstat, mkdir, open, readdir, realpath, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { containsProjectSecret } from './secret-scanner.mjs';

const EXCLUDED_DIRECTORIES = new Set([
  '.git', 'node_modules', 'dist', 'build', 'release', 'releases', 'staging',
  'coverage', 'vendor', '.turbo',
  '.venv', 'venv', 'target', 'pods', 'deriveddata', '.cache', '.pytest_cache',
  '__pycache__', '.mypy_cache', '.ruff_cache', '.next', '.parcel-cache',
  'storybook-static'
]);

const EXCLUDED_FILES = new Set(['.ds_store']);
const SAFE_ENV_TEMPLATES = new Set(['.env.example', '.env.sample', '.env.template']);
const PRIVATE_KEY_NAMES = new Set(['id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519']);
const LOCAL_LIMITS = Object.freeze({ maxFiles: 1_000, maxFileBytes: 4 * 1024 * 1024, maxTotalBytes: 64 * 1024 * 1024 });
const REMOTE_LIMITS = Object.freeze({ maxFiles: 500, maxFileBytes: 180 * 1024, maxTotalBytes: 1_500 * 1024 });
const EXTERNAL_STAGE_PREFIX = 'external-files/';
const HASH_PATTERN = /^[a-f0-9]{64}$/;
const NOFOLLOW = fsConstants.O_NOFOLLOW || 0;

function hash(data) {
  return createHash('sha256').update(data).digest('hex');
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) {
    const mebibytes = bytes / (1024 * 1024);
    return `${Number.isInteger(mebibytes) ? mebibytes : mebibytes.toFixed(1)} МиБ`;
  }
  return `${Math.round(bytes / 1024)} КиБ`;
}

function limitsForBaseline(baseline) {
  if (baseline?.sourceKind === 'remote') return REMOTE_LIMITS;
  if (baseline?.sourceKind === 'local') return LOCAL_LIMITS;
  throw new Error('В манифесте не указан тип исходного проекта.');
}

function limitsForBaselinePath(baseline, path) {
  if (baseline?.sourceKind === 'remote' && path.startsWith(EXTERNAL_STAGE_PREFIX)) return LOCAL_LIMITS;
  return limitsForBaseline(baseline);
}

function safeMode(mode) {
  return Number.isInteger(mode) ? mode & 0o777 : 0o644;
}

function pathIsInside(root, target) {
  const rel = relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function validateRelativePath(value, { allowSensitive = false } = {}) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096 || /[\0\r\n\\]/.test(value) || isAbsolute(value)) {
    throw new Error('Путь должен быть относительным путём внутри рабочего снимка.');
  }
  const segments = value.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) {
    throw new Error('Путь содержит недопустимый сегмент.');
  }
  const normalized = segments.join('/');
  if (normalized !== value) throw new Error('Путь должен быть нормализован.');
  if (!allowSensitive && isSensitivePath(normalized)) throw new Error('Путь к секретам и учётным данным исключён из рабочего снимка.');
  return normalized;
}

function isSensitivePath(value) {
  const segments = value.split('/');
  return segments.some(segment => {
    const lower = segment.toLowerCase();
    if (lower === '.env' || (lower.startsWith('.env.') && !SAFE_ENV_TEMPLATES.has(lower))) return true;
    if (['.ssh', '.aws', '.npmrc', '.pypirc', '.netrc'].includes(lower) || PRIVATE_KEY_NAMES.has(lower)) return true;
    if (/(?:private.?key|credential|secret)/i.test(segment)) return true;
    return /\.(?:pem|p12|pfx|key)$/i.test(segment);
  });
}

function shouldExcludeDirectory(name) {
  return EXCLUDED_DIRECTORIES.has(name.toLowerCase());
}

function shouldExcludeFile(path) {
  const name = path.split('/').at(-1);
  return EXCLUDED_FILES.has(name.toLowerCase()) || isSensitivePath(path);
}

function shouldExcludePath(path) {
  const segments = path.split('/');
  return isSensitivePath(path) || segments.some(segment => shouldExcludeDirectory(segment)) || shouldExcludeFile(path);
}

async function canonicalDirectory(input, { rejectSymlink = true } = {}) {
  if (typeof input !== 'string' || !input || !isAbsolute(input) || /[\0\r\n]/.test(input)) {
    throw new Error('Ожидался абсолютный путь к папке.');
  }
  const absolute = resolve(input);
  const info = await lstat(absolute);
  if (rejectSymlink && info.isSymbolicLink()) throw new Error('Папка рабочего снимка не может быть символьной ссылкой.');
  if (!info.isDirectory()) throw new Error('Указанный путь не является обычной папкой.');
  const canonical = await realpath(absolute);
  const canonicalInfo = await lstat(canonical);
  if (!canonicalInfo.isDirectory() || (rejectSymlink && canonicalInfo.isSymbolicLink())) throw new Error('Папка изменилась во время проверки.');
  return canonical;
}

async function canonicalWorkspaceTarget(input) {
  if (typeof input !== 'string' || !input || !isAbsolute(input) || /[\0\r\n]/.test(input)) {
    throw new Error('Ожидался абсолютный путь для рабочего снимка.');
  }
  const requested = resolve(input);
  const parent = await realpath(dirname(requested));
  const target = join(parent, basename(requested));
  try {
    await lstat(target);
    throw new Error('Папка рабочего снимка уже существует.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return target;
}

function assertBaseline(baseline) {
  if (!baseline || baseline.version !== 1 || typeof baseline.sourceRoot !== 'string' ||
      typeof baseline.workspaceRoot !== 'string' || !baseline.files || typeof baseline.files !== 'object' ||
      Array.isArray(baseline.files)) {
    throw new Error('Манифест рабочего снимка повреждён или имеет неподдерживаемый формат.');
  }
  limitsForBaseline(baseline);
  const fileEntries = Object.entries(baseline.files);
  const totals = new Map();
  for (const [path, entry] of fileEntries) {
    validateRelativePath(path);
    const limits = limitsForBaselinePath(baseline, path);
    const usage = totals.get(limits) || { files: 0, bytes: 0 };
    usage.files += 1;
    if (usage.files > limits.maxFiles) throw new Error(`Манифест рабочего снимка превышает лимит в ${limits.maxFiles} файлов.`);
    if (!entry || !HASH_PATTERN.test(entry.sha256) || !Number.isInteger(entry.mode) || entry.mode < 0 || entry.mode > 0o777 ||
        !Number.isInteger(entry.size) || entry.size < 0 || entry.size > limits.maxFileBytes || typeof entry.contentBase64 !== 'string') {
      throw new Error(`В манифесте некорректна запись ${path}.`);
    }
    usage.bytes += entry.size;
    if (usage.bytes > limits.maxTotalBytes) throw new Error(`Манифест рабочего снимка превышает лимит ${formatBytes(limits.maxTotalBytes)}.`);
    if (entry.contentBase64.length > Math.ceil(limits.maxFileBytes / 3) * 4) {
      throw new Error(`Закодированный файл ${path} превышает лимит ${formatBytes(limits.maxFileBytes)}.`);
    }
    const content = Buffer.from(entry.contentBase64, 'base64');
    if (content.toString('base64') !== entry.contentBase64 || content.length !== entry.size || hash(content) !== entry.sha256) {
      throw new Error(`Содержимое манифеста ${path} не совпадает с контрольной суммой.`);
    }
    totals.set(limits, usage);
  }
}

async function readRegularFile(root, relativePath, limits = LOCAL_LIMITS) {
  const safePath = validateRelativePath(relativePath);
  const target = resolve(root, ...safePath.split('/'));
  if (!pathIsInside(root, target) || target === root) throw new Error('Файл находится за пределами рабочего снимка.');
  let parent = root;
  for (const segment of safePath.split('/').slice(0, -1)) {
    parent = join(parent, segment);
    const parentInfo = await lstat(parent);
    if (parentInfo.isSymbolicLink() || !parentInfo.isDirectory()) throw new Error(`Путь содержит небезопасную папку: ${safePath}`);
  }
  const info = await lstat(target);
  if (info.isSymbolicLink()) throw new Error(`Символьная ссылка не допускается: ${safePath}`);
  if (!info.isFile()) throw new Error(`Ожидался обычный файл: ${safePath}`);
  if (info.size > limits.maxFileBytes) throw new Error(`Файл ${safePath} превышает лимит ${formatBytes(limits.maxFileBytes)}.`);
  const handle = await open(target, fsConstants.O_RDONLY | NOFOLLOW);
  try {
    const openedInfo = await handle.stat();
    if (!openedInfo.isFile()) throw new Error(`Ожидался обычный файл: ${safePath}`);
    if (openedInfo.size > limits.maxFileBytes) throw new Error(`Файл ${safePath} превышает лимит ${formatBytes(limits.maxFileBytes)}.`);
    const data = Buffer.alloc(Math.min(limits.maxFileBytes + 1, openedInfo.size + 1));
    let bytesReadTotal = 0;
    while (bytesReadTotal < data.length) {
      const { bytesRead } = await handle.read(data, bytesReadTotal, data.length - bytesReadTotal, bytesReadTotal);
      if (!bytesRead) break;
      bytesReadTotal += bytesRead;
    }
    if (bytesReadTotal > limits.maxFileBytes) throw new Error(`Файл ${safePath} превышает лимит ${formatBytes(limits.maxFileBytes)}.`);
    const finalInfo = await handle.stat();
    if (finalInfo.size !== bytesReadTotal || finalInfo.mtimeMs !== openedInfo.mtimeMs ||
        finalInfo.ctimeMs !== openedInfo.ctimeMs || finalInfo.ino !== openedInfo.ino) {
      throw new Error(`Файл ${safePath} изменился во время чтения.`);
    }
    const content = data.subarray(0, bytesReadTotal);
    return { data: content, mode: openedInfo.mode & 0o777 };
  } finally {
    await handle.close();
  }
}

async function visitFiles(root, { rejectSymlinks, onFile, limits = LOCAL_LIMITS, limitsForPath = () => limits, filterSecrets = false }) {
  const totals = new Map();
  async function visit(directory, prefix = '') {
    const directoryInfo = await lstat(directory);
    if (directoryInfo.isSymbolicLink()) {
      if (rejectSymlinks) throw new Error(`Рабочий снимок содержит символьную ссылку: ${prefix || '.'}`);
      return;
    }
    if (!directoryInfo.isDirectory()) throw new Error(`Ожидалась обычная папка: ${prefix || '.'}`);
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const safePath = validateRelativePath(relativePath, { allowSensitive: true });
      if (entry.isSymbolicLink()) {
        // Sandboxes may link dependencies back to the original project. Never follow it,
        // and keep it outside the reviewable result diff.
        if (entry.name.toLowerCase() === 'node_modules') continue;
        if (rejectSymlinks) throw new Error(`Рабочий снимок содержит символьную ссылку: ${safePath}`);
        continue;
      }
      if (entry.isDirectory()) {
        if (!shouldExcludePath(safePath)) await visit(join(directory, entry.name), safePath);
        continue;
      }
      if (entry.isFile() && !shouldExcludePath(safePath)) {
        const fileLimits = limitsForPath(safePath);
        const usage = totals.get(fileLimits) || { files: 0, bytes: 0 };
        if (usage.files >= fileLimits.maxFiles) throw new Error(`Снимок агента может содержать не более ${fileLimits.maxFiles} файлов.`);
        const file = await readRegularFile(root, safePath, fileLimits);
        if (containsProjectSecret(file.data.toString('utf8'))) {
          if (filterSecrets) continue;
          throw new Error(`Файл ${safePath} содержит данные, похожие на секрет. Его diff нельзя показать или применить.`);
        }
        usage.files += 1;
        usage.bytes += file.data.length;
        if (usage.bytes > fileLimits.maxTotalBytes) throw new Error(`Снимок агента превышает лимит ${formatBytes(fileLimits.maxTotalBytes)}.`);
        totals.set(fileLimits, usage);
        await onFile(safePath, file);
      }
    }
  }
  await visit(root);
}

async function walkFiles(root, { rejectSymlinks, limits = LOCAL_LIMITS, limitsForPath = () => limits }) {
  const files = new Map();
  await visitFiles(root, { rejectSymlinks, limits, limitsForPath, onFile: (path, file) => files.set(path, file) });
  return files;
}

/**
 * Creates one agent workspace by copying eligible regular files from `sourceRoot`.
 * Symlinks and sensitive/dependency/build/cache paths are omitted. Use a distinct
 * `workspaceRoot` per task for isolated agents, or the same run workspace for a
 * shared agent group. The returned baseline is JSON-serializable and must be kept
 * with the run until its diff is reviewed/applied. Local snapshots allow up to
 * 1,000 files, 4 MiB per file, and 64 MiB total.
 *
 * @param {string} sourceRoot Absolute project directory to snapshot.
 * @param {string} workspaceRoot Absolute, not-yet-existing destination directory.
 * @returns {Promise<{sourceRoot:string, workspaceRoot:string, baseline:object}>}
 */
export async function createAgentWorkspace(sourceRoot, workspaceRoot) {
  const source = await canonicalDirectory(sourceRoot);
  const workspace = await canonicalWorkspaceTarget(workspaceRoot);
  if (pathIsInside(source, workspace) || pathIsInside(workspace, source)) {
    throw new Error('Исходный проект и рабочий снимок не должны пересекаться.');
  }

  await mkdir(workspace, { recursive: false, mode: 0o700 });
  const baselineFiles = Object.create(null);
  let copied = false;
  try {
    await visitFiles(source, { rejectSymlinks: false, filterSecrets: true, onFile: async (path, file) => {
      const target = resolve(workspace, ...path.split('/'));
      if (!pathIsInside(workspace, target)) throw new Error(`Путь вышел за пределы рабочего снимка: ${path}`);
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      const mode = safeMode(file.mode);
      await writeFile(target, file.data, { flag: 'wx', mode });
      await chmod(target, mode);
      baselineFiles[path] = { sha256: hash(file.data), mode, size: file.data.length, contentBase64: file.data.toString('base64') };
    } });
    copied = true;
  } finally {
    if (!copied) await rm(workspace, { recursive: true, force: true }).catch(() => {});
  }

  const baseline = { version: 1, sourceKind: 'local', sourceRoot: source, workspaceRoot: workspace, files: baselineFiles };
  return { sourceRoot: source, workspaceRoot: workspace, baseline };
}

function safeWorkspaceComponent(value, label) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 128 ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value) || value === '.' || value === '..') {
    throw new Error(`${label} должен содержать только буквы, цифры, точку, дефис или подчёркивание.`);
  }
  return value;
}

/**
 * Creates a staged workspace from a filtered file snapshot obtained over SSH.
 * It enforces remote project bounds: at most 500 input files, 180 KiB per
 * included file, and 1,500 KiB total. Sensitive and generated paths are skipped.
 * Nimbus may add separately staged `external-files/**` text entries to this
 * baseline; those entries use the local 1,000-file, 4 MiB/file, and 64 MiB total
 * workspace limits. `runId` and `workspaceName` are single safe path components.
 * The caller should retain the returned baseline and use
 * prepareAgentWorkspaceChangesFromFiles() after re-reading selected original
 * files over the SSH bridge.
 *
 * @param {Array<{path:string,content:string,mode?:number}>} files Remote project file snapshot.
 * @param {string} runId Safe run identifier.
 * @param {string} workspaceName Safe task/workspace name.
 * @returns {Promise<{root:string,workspaceRoot:string,baseline:object,fileCount:number,bytes:number}>}
 */
export async function createAgentWorkspaceFromFiles(files, runId, workspaceName, { workspaceBase } = {}) {
  const safeRunId = safeWorkspaceComponent(runId, 'Идентификатор запуска');
  const safeName = safeWorkspaceComponent(workspaceName, 'Имя рабочего снимка');
  if (!Array.isArray(files) || files.length > REMOTE_LIMITS.maxFiles) throw new Error('Удалённый снимок может содержать не более 500 файлов.');

  const selectedFiles = new Map();
  const seenPaths = new Set();
  let bytes = 0;
  for (const item of files) {
    if (!item || typeof item.path !== 'string' || typeof item.content !== 'string') throw new Error('Каждый файл снимка должен содержать путь и текстовое содержимое.');
    const path = validateRelativePath(item.path, { allowSensitive: true });
    if (path === 'external-files' || path.startsWith(EXTERNAL_STAGE_PREFIX)) {
      throw new Error('Путь external-files зарезервирован для внешних staged-файлов Nimbus.');
    }
    if (seenPaths.has(path)) throw new Error(`Путь повторяется в снимке: ${path}`);
    seenPaths.add(path);
    if (shouldExcludePath(path)) continue;
    if (Buffer.byteLength(item.content, 'utf8') > REMOTE_LIMITS.maxFileBytes) throw new Error(`Файл ${path} превышает лимит ${formatBytes(REMOTE_LIMITS.maxFileBytes)}.`);
    const data = Buffer.from(item.content, 'utf8');
    if (data.length > REMOTE_LIMITS.maxFileBytes) throw new Error(`Файл ${path} превышает лимит ${formatBytes(REMOTE_LIMITS.maxFileBytes)}.`);
    if (containsProjectSecret(item.content)) continue;
    bytes += data.length;
    if (bytes > REMOTE_LIMITS.maxTotalBytes) throw new Error(`Удалённый снимок превышает лимит ${formatBytes(REMOTE_LIMITS.maxTotalBytes)}.`);
    selectedFiles.set(path, { data, mode: safeMode(item.mode) });
  }

  const base = workspaceBase ? resolve(workspaceBase) : join(await realpath(tmpdir()), 'nimbus-agent-workspaces');
  await mkdir(base, { recursive: true, mode: 0o700 });
  const baseInfo = await lstat(base);
  if (baseInfo.isSymbolicLink() || !baseInfo.isDirectory()) throw new Error('Папка снимков агентов должна быть обычной папкой.');
  const safeBase = await realpath(base);
  const runRoot = join(safeBase, safeRunId);
  try { await mkdir(runRoot, { recursive: false, mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const safeRunRoot = await canonicalDirectory(runRoot);
  await chmod(safeBase, 0o700);
  await chmod(safeRunRoot, 0o700);
  const target = await canonicalWorkspaceTarget(join(runRoot, safeName));
  if (!pathIsInside(safeBase, target) || !pathIsInside(safeBase, safeRunRoot)) throw new Error('Рабочая папка вышла за пределы хранилища снимков.');
  await mkdir(target, { recursive: false, mode: 0o700 });
  const baselineFiles = Object.create(null);
  let copied = false;
  try {
    for (const [path, file] of selectedFiles) {
      const { data, mode } = file;
      const destination = resolve(target, ...path.split('/'));
      if (!pathIsInside(target, destination)) throw new Error(`Путь вышел за пределы рабочего снимка: ${path}`);
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
      await writeFile(destination, data, { flag: 'wx', mode });
      await chmod(destination, mode);
      baselineFiles[path] = { sha256: hash(data), mode, size: data.length, contentBase64: data.toString('base64') };
    }
    copied = true;
  } finally {
    if (!copied) await rm(target, { recursive: true, force: true }).catch(() => {});
  }
  const sourceRoot = `remote-snapshot://${safeRunId}/${safeName}`;
  const baseline = { version: 1, sourceKind: 'remote', sourceRoot, workspaceRoot: target, files: baselineFiles };
  return { root: target, workspaceRoot: target, baseline, fileCount: selectedFiles.size, bytes };
}

/**
 * Compares an agent workspace with its run-start baseline. Records contain base64
 * file contents for additions/changes so callers can persist/review the diff.
 * Deleted files have `contentBase64: null`.
 *
 * @param {string} workspaceRoot Absolute agent workspace directory.
 * @param {object} baseline JSON-serializable result from createAgentWorkspace.
 * @returns {Promise<Array<{path:string,status:'added'|'modified'|'deleted',beforeSha256:string|null,afterSha256:string|null,mode:number|null,contentBase64:string|null}>>}
 */
export async function collectAgentWorkspaceDiff(workspaceRoot, baseline) {
  assertBaseline(baseline);
  const workspace = await canonicalDirectory(workspaceRoot);
  if (workspace !== baseline.workspaceRoot) throw new Error('Рабочая папка не совпадает с манифестом запуска.');

  const currentFiles = await walkFiles(workspace, {
    rejectSymlinks: true,
    limits: limitsForBaseline(baseline),
    limitsForPath: path => limitsForBaselinePath(baseline, path)
  });
  for (const [path, file] of currentFiles) {
    if (containsProjectSecret(file.data.toString('utf8'))) throw new Error(`Файл ${path} содержит данные, похожие на секрет. Его diff нельзя показать или применить.`);
  }
  const paths = new Set([...Object.keys(baseline.files), ...currentFiles.keys()]);
  const diff = [];
  for (const path of [...paths].sort()) {
    const previous = Object.hasOwn(baseline.files, path) ? baseline.files[path] : undefined;
    const current = currentFiles.get(path);
    const afterSha256 = current ? hash(current.data) : null;
    if (!previous && current) {
      diff.push({ path, status: 'added', beforeSha256: null, afterSha256, mode: safeMode(current.mode), contentBase64: current.data.toString('base64') });
    } else if (previous && !current) {
      diff.push({ path, status: 'deleted', beforeSha256: previous.sha256, afterSha256: null, mode: null, contentBase64: null });
    } else if (previous && current && (previous.sha256 !== afterSha256 || previous.mode !== current.mode)) {
      diff.push({ path, status: 'modified', beforeSha256: previous.sha256, afterSha256, mode: safeMode(current.mode), contentBase64: current.data.toString('base64') });
    }
  }
  return diff;
}

async function inspectSourceFile(sourceRoot, relativePath) {
  const path = validateRelativePath(relativePath);
  const target = resolve(sourceRoot, ...path.split('/'));
  if (!pathIsInside(sourceRoot, target) || target === sourceRoot) throw new Error('Файл находится за пределами исходного проекта.');
  let current = sourceRoot;
  const segments = path.split('/');
  for (let index = 0; index < segments.length; index++) {
    current = join(current, segments[index]);
    let info;
    try { info = await lstat(current); }
    catch (error) {
      if (error.code === 'ENOENT') return { exists: false };
      throw error;
    }
    if (info.isSymbolicLink()) throw new Error(`Путь содержит символьную ссылку: ${path}`);
    if (index < segments.length - 1) {
      if (!info.isDirectory()) throw new Error(`Родитель пути не является папкой: ${path}`);
    } else {
      if (!info.isFile()) throw new Error(`Ожидался обычный файл: ${path}`);
      const file = await readRegularFile(sourceRoot, path);
      return { exists: true, sha256: hash(file.data), mode: file.mode };
    }
  }
  return { exists: false };
}

async function ensureSafeParentDirectories(root, relativePath) {
  const segments = relativePath.split('/').slice(0, -1);
  let current = root;
  for (const segment of segments) {
    current = join(current, segment);
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(`Небезопасная папка назначения: ${relativePath}`);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await mkdir(current, { mode: 0o755 });
    }
  }
}

async function atomicWriteFile(target, data, mode, beforeCommit) {
  const temporary = join(dirname(target), `.nimbus-agent-${randomUUID()}.tmp`);
  let handle;
  try {
    handle = await open(temporary, 'wx', safeMode(mode));
    await handle.writeFile(data);
    await handle.sync();
    await handle.close();
    handle = null;
    await chmod(temporary, safeMode(mode));
    await beforeCommit?.();
    await rename(temporary, target);
  } catch (error) {
    await handle?.close().catch(() => {});
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

async function verifyAgentWorkspaceChanges(sourceRoot, workspaceRoot, baseline, selectedPaths) {
  assertBaseline(baseline);
  if (baseline.sourceKind === 'remote') throw new Error('Для удалённого снимка используйте prepareAgentWorkspaceChangesFromFiles().');
  const limits = limitsForBaseline(baseline);
  if (!Array.isArray(selectedPaths) || selectedPaths.length > limits.maxFiles * 2 || selectedPaths.some(path => typeof path !== 'string')) {
    throw new Error('Выберите список относительных путей для применения.');
  }
  const source = await canonicalDirectory(sourceRoot);
  const workspace = await canonicalDirectory(workspaceRoot);
  if (source !== baseline.sourceRoot || workspace !== baseline.workspaceRoot) throw new Error('Папки не совпадают с манифестом запуска.');
  if (new Set(selectedPaths).size !== selectedPaths.length) throw new Error('Список выбранных путей содержит повторы.');
  const selected = selectedPaths.map(validateRelativePath);
  if (!selected.length) return { source, workspace, selected, changes: [] };

  const diff = await collectAgentWorkspaceDiff(workspace, baseline);
  const changes = new Map(diff.map(item => [item.path, item]));
  for (const path of selected) {
    if (!changes.has(path)) throw new Error(`Для пути ${path} нет изменений для применения.`);
  }

  // Preflight every selected file first so a conflict never leaves an earlier path applied.
  for (const path of selected) {
    const original = Object.hasOwn(baseline.files, path) ? baseline.files[path] : undefined;
    const current = await inspectSourceFile(source, path);
    if (!original && current.exists) throw new Error(`Конфликт ${path}: файл появился после создания снимка.`);
    if (original && (!current.exists || current.sha256 !== original.sha256 || current.mode !== original.mode)) {
      throw new Error(`Конфликт ${path}: исходный файл изменился после создания снимка.`);
    }
  }

  return { source, workspace, selected, changes: selected.map(path => changes.get(path)) };
}

/**
 * Performs the local, read-only portion of applying selected workspace changes.
 * It verifies that each path still matches the run-start source preimage and
 * returns only selected changes. Call this for every workspace group before
 * invoking applyAgentWorkspaceChanges() for any group.
 *
 * @param {string} sourceRoot Absolute original project directory.
 * @param {string} workspaceRoot Absolute agent workspace directory.
 * @param {object} baseline JSON-serializable result from createAgentWorkspace.
 * @param {string[]} selectedPaths Changed relative paths explicitly chosen by the user.
 * @returns {Promise<{changes:Array<object>}>} Verified selected diff records; no files are written.
 */
export async function preflightAgentWorkspaceChanges(sourceRoot, workspaceRoot, baseline, selectedPaths) {
  const { changes } = await verifyAgentWorkspaceChanges(sourceRoot, workspaceRoot, baseline, selectedPaths);
  return { changes };
}

/**
 * Applies only selected changed paths. It repeats preflight, then rechecks each
 * source immediately before atomic replacement/deletion. The function rejects
 * symlinks, sensitive paths, stale source files, and paths absent from the diff.
 *
 * @param {string} sourceRoot Absolute original project directory.
 * @param {string} workspaceRoot Absolute agent workspace directory.
 * @param {object} baseline JSON-serializable result from createAgentWorkspace.
 * @param {string[]} selectedPaths Changed relative paths explicitly chosen by the user.
 * @returns {Promise<{appliedPaths:string[]}>}
 */
export async function applyAgentWorkspaceChanges(sourceRoot, workspaceRoot, baseline, selectedPaths, onApplied) {
  const { source, selected, changes } = await verifyAgentWorkspaceChanges(sourceRoot, workspaceRoot, baseline, selectedPaths);
  if (!selected.length) return { appliedPaths: [] };

  const appliedPaths = [];
  for (const change of changes) {
    const path = change.path;
    const target = resolve(source, ...path.split('/'));
    await ensureSafeParentDirectories(source, path);
    // Re-check immediately before replacing/unlinking in case another writer raced preflight.
    const original = Object.hasOwn(baseline.files, path) ? baseline.files[path] : undefined;
    const current = await inspectSourceFile(source, path);
    if (!original && current.exists) throw new Error(`Конфликт ${path}: файл появился перед применением.`);
    if (original && (!current.exists || current.sha256 !== original.sha256 || current.mode !== original.mode)) {
      throw new Error(`Конфликт ${path}: исходный файл изменился перед применением.`);
    }
    if (change.status === 'deleted') {
      await unlink(target);
    } else {
      const content = Buffer.from(change.contentBase64 || '', 'base64');
      if (hash(content) !== change.afterSha256) throw new Error(`Diff для ${path} повреждён.`);
      await atomicWriteFile(target, content, change.mode ?? original?.mode ?? 0o644, async () => {
        const latest = await inspectSourceFile(source, path);
        if (!original && latest.exists) throw new Error(`Конфликт ${path}: файл появился перед заменой.`);
        if (original && (!latest.exists || latest.sha256 !== original.sha256 || latest.mode !== original.mode)) {
          throw new Error(`Конфликт ${path}: исходный файл изменился перед заменой.`);
        }
      });
    }
    appliedPaths.push(path);
    await onApplied?.(path);
  }

  return { appliedPaths };
}

/**
 * Validates selected staged changes against fresh original files re-read from a
 * remote server. It performs no network writes; the caller applies the returned
 * records through its existing SSH bridge only after review/approval.
 * `currentFiles` must include one entry for every selected path. An entry with
 * `{path, exists:false}` represents a confirmed missing remote file; an existing
 * file uses `{path, content}`. This makes additions distinguishable from read errors.
 *
 * @param {Array<{path:string,content?:string,exists?:boolean}>} currentFiles Fresh SSH reads for selected original paths.
 * @param {string} workspaceRoot Absolute staged workspace path.
 * @param {object} baseline Result from createAgentWorkspaceFromFiles.
 * @param {string[]} selectedPaths Changed paths chosen by the user.
 * @returns {Promise<{changes:Array<object>}>} Selected verified changes ready for the bridge.
 */
export async function prepareAgentWorkspaceChangesFromFiles(currentFiles, workspaceRoot, baseline, selectedPaths) {
  assertBaseline(baseline);
  if (baseline.sourceKind !== 'remote') throw new Error('Ожидался манифест удалённого рабочего снимка.');
  if (!Array.isArray(currentFiles) || currentFiles.length > LOCAL_LIMITS.maxFiles + REMOTE_LIMITS.maxFiles ||
      !Array.isArray(selectedPaths) || selectedPaths.length > 2 * (LOCAL_LIMITS.maxFiles + REMOTE_LIMITS.maxFiles) ||
      selectedPaths.some(path => typeof path !== 'string')) {
    throw new Error('Передайте перечитанные файлы и список выбранных путей.');
  }
  const workspace = await canonicalDirectory(workspaceRoot);
  if (workspace !== baseline.workspaceRoot) throw new Error('Рабочая папка не совпадает с манифестом запуска.');
  if (new Set(selectedPaths).size !== selectedPaths.length) throw new Error('Список выбранных путей содержит повторы.');
  const selected = selectedPaths.map(validateRelativePath);
  const selectedCounts = new Map();
  for (const path of selected) {
    const limits = limitsForBaselinePath(baseline, path);
    const count = (selectedCounts.get(limits) || 0) + 1;
    if (count > limits.maxFiles * 2) throw new Error(`Для выбранных путей превышен лимит ${limits.maxFiles * 2}.`);
    selectedCounts.set(limits, count);
  }
  const fresh = new Map();
  const totals = new Map();
  for (const item of currentFiles) {
    if (!item || typeof item.path !== 'string') throw new Error('Перечитанный файл должен содержать путь.');
    const path = validateRelativePath(item.path);
    if (fresh.has(path)) throw new Error(`Перечитанный путь повторяется: ${path}`);
    const limits = limitsForBaselinePath(baseline, path);
    const usage = totals.get(limits) || { files: 0, bytes: 0 };
    usage.files += 1;
    if (usage.files > limits.maxFiles) throw new Error(`Перечитанный снимок может содержать не более ${limits.maxFiles} файлов.`);
    if (item.exists === false) fresh.set(path, { exists: false });
    else if (typeof item.content === 'string') {
      const bytes = Buffer.byteLength(item.content, 'utf8');
      if (bytes > limits.maxFileBytes) throw new Error(`Перечитанный файл ${path} превышает лимит ${formatBytes(limits.maxFileBytes)}.`);
      usage.bytes += bytes;
      if (usage.bytes > limits.maxTotalBytes) throw new Error(`Перечитанные файлы превышают лимит ${formatBytes(limits.maxTotalBytes)}.`);
      fresh.set(path, { exists: true, sha256: hash(Buffer.from(item.content, 'utf8')), mode: safeMode(item.mode) });
    }
    else throw new Error(`Не удалось подтвердить наличие удалённого файла ${path}.`);
    totals.set(limits, usage);
  }
  for (const path of selected) {
    if (!fresh.has(path)) throw new Error(`Перед применением нужно повторно прочитать удалённый файл ${path}.`);
  }

  const diff = await collectAgentWorkspaceDiff(workspace, baseline);
  const changes = new Map(diff.map(item => [item.path, item]));
  const result = [];
  for (const path of selected) {
    const change = changes.get(path);
    if (!change) throw new Error(`Для пути ${path} нет изменений для применения.`);
    const expected = Object.hasOwn(baseline.files, path) ? baseline.files[path] : undefined;
    const current = fresh.get(path);
    if (!expected && current.exists) throw new Error(`Конфликт ${path}: удалённый файл появился после создания снимка.`);
    if (expected && (!current.exists || current.sha256 !== expected.sha256 || current.mode !== expected.mode)) {
      throw new Error(`Конфликт ${path}: удалённый файл изменился после создания снимка.`);
    }
    result.push(change);
  }
  return { changes: result };
}

