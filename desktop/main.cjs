const { app, BrowserWindow, Menu, dialog, ipcMain, session, safeStorage, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { spawn, spawnSync } = require('node:child_process');
const { createServer } = require('node:net');
const { join, relative, sep } = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { chmod, access, readFile, writeFile, unlink, mkdir, stat, appendFile, open, rename, readdir, realpath } = require('node:fs/promises');
const { constants } = require('node:fs');

app.name = 'Nimbus Console';
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) app.quit();

let mainWindow = null;
let backendProcess = null;
let backendOrigin = null;
let isStopping = false;
let backendReady = false;
let authBrowserWindow = null;
let backendControlToken = null;
let sessionRefreshPromise = null;
let appUpdateCheckPromise = null;
let appUpdateAvailable = false;
let appUpdateDownloaded = false;
let appUpdateVersion = '';

// Встроенное обновление electron-updater отключено полностью для macOS
// из-за ошибок проверки подписи кода. Вместо этого используется ручная
// загрузка DMG через downloadNimbusUpdate.
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.allowPrerelease = false;

function supportsInAppUpdate() {
  // Встроенная установка отключена - только ручная загрузка DMG
  return false;
}

function sendAppUpdateEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('nimbus:app-update', payload);
}

autoUpdater.on('checking-for-update', () => sendAppUpdateEvent({ status: 'checking' }));
autoUpdater.on('update-available', info => {
  appUpdateAvailable = true;
  appUpdateDownloaded = false;
  appUpdateVersion = info?.version || '';
  sendAppUpdateEvent({ status: 'available', version: info?.version || '' });
});
autoUpdater.on('update-not-available', info => {
  appUpdateAvailable = false;
  appUpdateDownloaded = false;
  appUpdateVersion = info?.version || '';
  sendAppUpdateEvent({ status: 'not-available', version: info?.version || '' });
});
autoUpdater.on('download-progress', progress => sendAppUpdateEvent({
  status: 'downloading',
  percent: Number.isFinite(progress?.percent) ? Math.floor(progress.percent) : null,
  transferred: progress?.transferred || 0,
  total: progress?.total || 0
}));
autoUpdater.on('update-downloaded', info => {
  appUpdateDownloaded = true;
  sendAppUpdateEvent({ status: 'downloaded', version: info?.version || '' });
});
autoUpdater.on('error', error => {
  appUpdateDownloaded = false;
  sendAppUpdateEvent({ status: 'error', error: error?.message || 'Не удалось подготовить обновление.' });
});

function nimbusSessionPath() { return join(app.getPath('userData'), 'nimbus-session.bin'); }
function mcpServersPath() { return join(app.getPath('userData'), 'mcp-servers.bin'); }

function normalizeNimbusApiBase(value) {
  let parsed;
  try { parsed = new URL(String(value || '').trim()); } catch { throw new Error('Введите корректный адрес Nimbus API.'); }
  const isLocal = ['localhost', '127.0.0.1'].includes(parsed.hostname);
  if ((parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) || parsed.username || parsed.password || parsed.search || parsed.hash || !['', '/'].includes(parsed.pathname)) {
    throw new Error('Nimbus API должен иметь адрес вида https://api.example.com.');
  }
  return parsed.origin;
}

async function readNimbusSession() {
  if (!safeStorage.isEncryptionAvailable()) return null;
  try { return JSON.parse(safeStorage.decryptString(await readFile(nimbusSessionPath()))); }
  catch (error) { if (error.code !== 'ENOENT') console.error('Could not read encrypted Nimbus session.'); return null; }
}

async function writeNimbusSession(value) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Системное шифрование macOS недоступно.');
  if (!value) return unlink(nimbusSessionPath()).catch(error => { if (error.code !== 'ENOENT') throw error; });
  const encrypted = safeStorage.encryptString(JSON.stringify(value));
  await writeFile(nimbusSessionPath(), encrypted, { mode: 0o600 });
  await chmod(nimbusSessionPath(), 0o600);
}

async function syncNimbusSession(sessionValue) {
  if (!backendOrigin || !backendControlToken) return;
  const response = await fetch(`${backendOrigin}/api/internal/nimbus-session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Nimbus-Control': backendControlToken,
      'Origin': backendOrigin,
      'Host': new URL(backendOrigin).host
    },
    body: JSON.stringify(sessionValue ? { apiBase: normalizeNimbusApiBase(sessionValue.apiBase), accessToken: sessionValue.accessToken, user: sessionValue.user } : {}),
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error('Не удалось передать сессию локальному модулю Nimbus.');
}

async function refreshStoredNimbusSession(force = false) {
  if (sessionRefreshPromise) return sessionRefreshPromise;
  sessionRefreshPromise = (async () => {
    const saved = await readNimbusSession();
    if (!saved?.apiBase || !saved?.accessToken) return { status: 'signed_out' };
    const expiresAt = Date.parse(saved.expiresAt || '');
    if (!force && Number.isFinite(expiresAt) && expiresAt - Date.now() > 7 * 86400_000) return { status: 'not_due' };
    let response;
    try {
      response = await fetch(`${normalizeNimbusApiBase(saved.apiBase)}/v1/auth/refresh`, {
        method: 'POST', headers: { Authorization: `Bearer ${saved.accessToken}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(15_000)
      });
    } catch { return { status: 'offline' }; }
    if (response.status === 401) {
      await writeNimbusSession(null);
      await syncNimbusSession(null);
      return { status: 'signed_out' };
    }
    if (!response.ok) return { status: 'offline' };
    const payload = await response.json().catch(() => ({}));
    if (typeof payload.accessToken !== 'string' || payload.accessToken.length < 30 || !payload.user?.id) return { status: 'offline' };
    const refreshed = { apiBase: normalizeNimbusApiBase(saved.apiBase), accessToken: payload.accessToken, expiresAt: payload.expiresAt, user: payload.user };
    await writeNimbusSession(refreshed);
    await syncNimbusSession(refreshed);
    return { status: 'refreshed', user: payload.user };
  })().finally(() => { sessionRefreshPromise = null; });
  return sessionRefreshPromise;
}

function isTrustedUpdateUrl(parsed, filename, apiHostname = '') {
  const version = filename?.match(/^Nimbus-Console-(\d+\.\d+\.\d+)-arm64\.dmg$/i)?.[1];
  const githubAsset = Boolean(version)
    && parsed.hostname === 'github.com'
    && !parsed.search && !parsed.hash
    && parsed.pathname === `/alexsavchenko0101-creator/nimbus-console/releases/download/v${version}/${filename}`;
  const serverAsset = Boolean(version)
    && Boolean(apiHostname && parsed.hostname === apiHostname)
    && !parsed.search && !parsed.hash
    && parsed.pathname === `/releases/${filename}`;
  return githubAsset || serverAsset;
}

function isTrustedUpdateRedirect(parsed, source, apiHostname = '') {
  if (parsed.protocol !== 'https:') return false;
  if (source === 'server') return Boolean(apiHostname && parsed.hostname === apiHostname);
  return parsed.hostname === 'release-assets.githubusercontent.com'
    || parsed.hostname === 'objects.githubusercontent.com'
    || parsed.hostname === 'githubusercontent.com'
    || parsed.hostname.endsWith('.githubusercontent.com');
}

async function downloadNimbusUpdate(event, { url, filename, sha256 } = {}) {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может скачать обновление.');
  let parsed;
  try { parsed = new URL(String(url || '')); } catch { throw new Error('Некорректная ссылка на обновление.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !/^Nimbus-Console-\d+\.\d+\.\d+-arm64\.dmg$/i.test(filename || '')) throw new Error('Разрешена только проверенная HTTPS-ссылка на пакет Nimbus.');
  if (!/^[a-f0-9]{64}$/i.test(sha256 || '')) throw new Error('Издатель не предоставил контрольную сумму SHA-256 для проверки пакета.');
  const saved = await readNimbusSession();
  const apiHostname = saved?.apiBase ? new URL(normalizeNimbusApiBase(saved.apiBase)).hostname : '';
  if (!isTrustedUpdateUrl(parsed, filename, apiHostname)) throw new Error('Ссылка не ведёт к релизу Nimbus Console.');
  const source = parsed.hostname === apiHostname ? 'server' : 'github';
  const downloadsDir = app.getPath('downloads');
  await mkdir(downloadsDir, { recursive: true });
  const target = join(downloadsDir, filename);
  const temporary = join(downloadsDir, `.${filename}.${randomUUID()}.partial`);
  let handle;
  try {
    let currentUrl = parsed;
    let response;
    for (let redirectCount = 0; redirectCount <= 5; redirectCount++) {
      response = await fetch(currentUrl, { signal: AbortSignal.timeout(10 * 60_000), redirect: 'manual' });
      if (response.status < 300 || response.status >= 400) break;
      const location = response.headers.get('location');
      if (!location || redirectCount === 5) throw new Error('Источник обновления вернул некорректное перенаправление.');
      const nextUrl = new URL(location, currentUrl);
      if (!isTrustedUpdateRedirect(nextUrl, source, apiHostname)) throw new Error('Загрузка перенаправлена на недоверенный домен.');
      currentUrl = nextUrl;
    }
    if (!response?.ok || !response.body) throw new Error(`Сервер обновлений ответил с кодом ${response?.status || 'неизвестно'}.`);
    const total = Number(response.headers.get('content-length')) || 0;
    if (total > 1024 * 1024 * 1024) throw new Error('Пакет обновления превышает допустимый размер 1 ГБ.');
    let transferred = 0;
    const digest = createHash('sha256');
    handle = await open(temporary, 'wx', 0o600);
    for await (const value of response.body) {
      const chunk = Buffer.from(value);
      if (transferred + chunk.length > 1024 * 1024 * 1024) throw new Error('Пакет обновления превышает допустимый размер 1 ГБ.');
      digest.update(chunk);
      let offset = 0;
      while (offset < chunk.length) {
        const result = await handle.write(chunk, offset, chunk.length - offset);
        if (!result.bytesWritten) throw new Error('Не удалось записать пакет обновления на диск.');
        offset += result.bytesWritten;
      }
      transferred += chunk.length;
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('nimbus:update-progress', { transferred, total, percent: total ? Math.min(99, Math.floor(transferred / total * 100)) : null });
    }
    await handle.close(); handle = null;
    if (digest.digest('hex').toLowerCase() !== sha256.toLowerCase()) throw new Error('Контрольная сумма не совпала. Пакет удалён; скачайте его повторно.');
    await rename(temporary, target);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('nimbus:update-progress', { transferred, total: total || transferred, percent: 100, status: 'complete', path: target });
    return { path: target, filename };
  } catch (error) {
    try { await handle?.close(); } catch { /* Already closed. */ }
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

async function readMcpServers() {
  if (!safeStorage.isEncryptionAvailable()) return [];
  try {
    const value = JSON.parse(safeStorage.decryptString(await readFile(mcpServersPath())));
    return Array.isArray(value) ? value : [];
  } catch (error) { if (error.code !== 'ENOENT') console.error('Could not read encrypted MCP configuration.'); return []; }
}

async function syncMcpServers(configs, restore = false) {
  if (!backendOrigin || !backendControlToken) return;
  const response = await fetch(`${backendOrigin}/api/internal/mcp-config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Nimbus-Control': backendControlToken, Origin: backendOrigin, Host: new URL(backendOrigin).host },
    body: JSON.stringify({ servers: configs, restore }),
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || 'Не удалось подключить MCP-расширения.');
  }
  return response.json();
}

async function persistMcpServers(configs, restore = false) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Системное шифрование macOS недоступно.');
  const previous = await readMcpServers();
  const writeEncrypted = async value => {
    const encrypted = safeStorage.encryptString(JSON.stringify(value));
    await writeFile(mcpServersPath(), encrypted, { mode: 0o600 });
    await chmod(mcpServersPath(), 0o600);
  };
  await writeEncrypted(configs);
  try { return await syncMcpServers(configs, restore); }
  catch (error) {
    await writeEncrypted(previous);
    await syncMcpServers(previous).catch(() => {});
    throw error;
  }
}

async function submitNimbusCredentials(event, { apiBase, email, password, inviteCode, mode }) {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может войти в аккаунт.');
  const base = normalizeNimbusApiBase(apiBase);
  if (typeof email !== 'string' || email.length > 254 || typeof password !== 'string' || password.length > 1024) throw new Error('Проверьте email и пароль.');
  const action = mode === 'register' ? 'register' : 'login';
  let response;
  try {
    response = await fetch(`${base}/v1/auth/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, password, ...(action === 'register' ? { inviteCode } : {}) }),
      signal: AbortSignal.timeout(20_000)
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new Error('Nimbus API не ответил за 20 секунд. Проверьте интернет и повторите вход.');
    throw new Error('Не удалось подключиться к Nimbus API по защищённому соединению. Проверьте интернет и повторите вход.');
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Служба Nimbus ответила с кодом ${response.status}.`);
  if (typeof payload.accessToken !== 'string' || payload.accessToken.length < 30 || !payload.user?.id) throw new Error('Nimbus API вернул некорректную сессию.');
  const sessionValue = { apiBase: base, accessToken: payload.accessToken, expiresAt: payload.expiresAt, user: payload.user };
  await writeNimbusSession(sessionValue);
  await syncNimbusSession(sessionValue);
  return payload.user;
}

function findNodeForDevelopment() {
  if (process.env.NIMBUS_NODE_BINARY) return process.env.NIMBUS_NODE_BINARY;
  if (process.env.npm_node_execpath) return process.env.npm_node_execpath;
  const result = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['node'], { encoding: 'utf8' });
  const candidate = result.stdout?.trim().split(/\r?\n/)[0];
  return candidate || 'node';
}

function getBackendDirectory() {
  return app.isPackaged ? join(process.resourcesPath, 'backend') : join(__dirname, 'staging', 'backend');
}

function getNodeBinary() {
  return app.isPackaged ? join(process.resourcesPath, 'runtime', 'node') : findNodeForDevelopment();
}

function reservePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(error => error ? reject(error) : resolve(address.port));
    });
  });
}

async function waitForBackend(port) {
  const url = `http://127.0.0.1:${port}/api/health`;
  const deadline = Date.now() + 15_000;
  let lastError = 'Локальная служба не запустилась.';
  while (Date.now() < deadline) {
    if (backendProcess.exitCode !== null || backendProcess.signalCode !== null) {
      throw new Error(`Локальная служба завершилась с кодом ${backendProcess.exitCode ?? backendProcess.signalCode}.`);
    }
    try {
      const response = await fetch(url, { headers: { Origin: `http://127.0.0.1:${port}` }, signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
      lastError = `Локальная служба ответила с кодом ${response.status}.`;
    } catch (error) { lastError = error.message; }
    await new Promise(resolve => setTimeout(resolve, 180));
  }
  throw new Error(`${lastError} Проверьте права доступа и попробуйте перезапустить приложение.`);
}

function installAppMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Nimbus Console', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'Правка', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'Вид', submenu: [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Окно', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] }
  ]));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 980,
    minWidth: 920,
    minHeight: 680,
    show: false,
    title: 'Nimbus Console',
    backgroundColor: '#07090d',
    frame: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('page-title-updated', event => {
    event.preventDefault();
    mainWindow?.setTitle('Nimbus Console');
  });
  mainWindow.webContents.on('will-navigate', (event, target) => {
    if (target !== backendOrigin && !target.startsWith(`${backendOrigin}/`)) event.preventDefault();
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(backendOrigin);
}

function validAnthropicSignInUrl(value) {
  let parsed;
  try { parsed = new URL(String(value || '')); } catch { return null; }
  if (parsed.protocol !== 'https:' || !['claude.ai', 'console.anthropic.com', 'auth.anthropic.com'].includes(parsed.hostname)) return null;
  return parsed.href;
}

ipcMain.handle('nimbus:open-auth-browser', async (event, { url, socksPort, claudeProxyPort, claudeProxyUsername = '', claudeProxyPassword = '' } = {}) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может открыть вход Anthropic.');
  const safeUrl = validAnthropicSignInUrl(url);
  const port = socksPort == null ? null : Number(socksPort);
  const outboundPort = claudeProxyPort == null ? null : Number(claudeProxyPort);
  if (!safeUrl || (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) || (outboundPort !== null && (!Number.isInteger(outboundPort) || outboundPort < 1 || outboundPort > 65535)) || (outboundPort === null && port === null)) throw new Error('Нужны официальная ссылка Anthropic и активный SSH-туннель.');
  if (typeof claudeProxyUsername !== 'string' || claudeProxyUsername.length > 255 || /[\0\r\n]/.test(claudeProxyUsername)) throw new Error('Некорректный логин исходящего прокси.');
  if (typeof claudeProxyPassword !== 'string' || claudeProxyPassword.length > 1024 || /[\0\r\n]/.test(claudeProxyPassword)) throw new Error('Некорректный пароль исходящего прокси.');
  if (outboundPort !== null && claudeProxyUsername && !claudeProxyPassword) throw new Error('Введите пароль исходящего прокси.');
  if (outboundPort === null && (claudeProxyUsername || claudeProxyPassword)) throw new Error('Для исходящего прокси нужен активный SSH-туннель.');
  if (authBrowserWindow && !authBrowserWindow.isDestroyed()) authBrowserWindow.close();
  const partition = `nimbus-anthropic-${randomUUID()}`;
  const authSession = session.fromPartition(partition, { cache: false });
  if (outboundPort !== null) {
    await authSession.setProxy({ proxyRules: `http=127.0.0.1:${outboundPort};https=127.0.0.1:${outboundPort}`, proxyBypassRules: '' });
  } else {
    await authSession.setProxy({ proxyRules: `socks5://127.0.0.1:${port}`, proxyBypassRules: '' });
  }
  authBrowserWindow = new BrowserWindow({
    width: 760, height: 820, minWidth: 560, minHeight: 620,
    title: outboundPort !== null ? 'Вход Anthropic через прокси Nimbus' : 'Вход Anthropic через сервер Nimbus',
    parent: mainWindow,
    webPreferences: { partition, nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true }
  });
  if (outboundPort !== null) {
    authBrowserWindow.webContents.on('login', (loginEvent, responseDetails, authInfo, callback) => {
      if (!authInfo?.isProxy) return;
      loginEvent.preventDefault();
      const localProxyChallenge = authInfo.host === '127.0.0.1' && Number(authInfo.port) === outboundPort;
      if (localProxyChallenge && claudeProxyUsername && responseDetails.firstAuthAttempt) callback(claudeProxyUsername, claudeProxyPassword);
      else callback();
    });
  }
  authBrowserWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    try { if (new URL(target).protocol === 'https:') void authBrowserWindow?.loadURL(target); } catch { /* Refuse malformed popup targets. */ }
    return { action: 'deny' };
  });
  authBrowserWindow.webContents.on('will-navigate', (navigationEvent, target) => {
    try { if (new URL(target).protocol !== 'https:') navigationEvent.preventDefault(); }
    catch { navigationEvent.preventDefault(); }
  });
  authBrowserWindow.on('closed', () => {
    authBrowserWindow = null;
    void authSession.clearStorageData();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('nimbus:auth-browser-closed');
  });
  await authBrowserWindow.loadURL(safeUrl);
  return { ok: true };
});

ipcMain.handle('nimbus:close-auth-browser', event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return { ok: false };
  authBrowserWindow?.close();
  authBrowserWindow = null;
  return { ok: true };
});

ipcMain.handle('nimbus:select-project-directory', async event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может выбрать папку проекта.');
  const result = await dialog.showOpenDialog(mainWindow, { title: 'Выберите папку проекта', properties: ['openDirectory'] });
  return result.canceled ? null : result.filePaths[0] || null;
});

ipcMain.handle('nimbus:create-project-directory', async (event, rawName) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может создать папку проекта.');
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name || name.length > 80 || name === '.' || name === '..' || /[\\/\0\r\n]/.test(name)) {
    throw new Error('Введите название папки без слешей.');
  }
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Выберите место для папки проекта',
    buttonLabel: 'Создать папку проекта',
    properties: ['openDirectory']
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const parent = result.filePaths[0];
  if (!(await stat(parent)).isDirectory()) throw new Error('Выбранное место не является папкой.');
  const projectPath = join(parent, name);
  try { await mkdir(projectPath); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('Папка с таким названием уже существует. Выберите её через «Открыть папку».');
    throw new Error(`Не удалось создать папку проекта: ${error.message}`);
  }
  return projectPath;
});

ipcMain.handle('nimbus:read-project-directory', async (event, { projectPath, path = '' } = {}) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может читать локальные файлы.');
  if (typeof projectPath !== 'string' || !projectPath.startsWith('/') || /[\0\r\n]/.test(projectPath)) throw new Error('Выберите локальный проект.');
  if (typeof path !== 'string' || path.length > 2048 || /[\0\r\n]/.test(path) || path.startsWith('/')) throw new Error('Используйте относительный путь внутри проекта.');

  const root = await realpath(projectPath);
  const target = join(root, path || '.');
  const resolved = await realpath(target).catch(() => null);

  if (!resolved || !resolved.startsWith(root + '/') && resolved !== root) {
    throw new Error('Путь находится вне проекта.');
  }

  const targetStat = await stat(resolved);
  if (!targetStat.isDirectory()) throw new Error('Путь не является папкой.');

  const entries = await readdir(resolved, { withFileTypes: true });
  const ignored = new Set(['.git', 'node_modules', '.next', 'dist', 'build', 'vendor', '.turbo', '__pycache__', '.venv', 'venv']);
  const result = [];

  const isSensitive = (name) => {
    return /^\.env(?:$|\.(?!example$|sample$|template$))/i.test(name)
      || /(?:private.?key|credential|secret)/i.test(name)
      || /\.(?:pem|p12|pfx|key)$/i.test(name)
      || ['.ssh', '.aws', '.npmrc', '.pypirc', '.netrc', 'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519'].includes(name.toLowerCase());
  };

  for (const entry of entries) {
    if (ignored.has(entry.name) || isSensitive(entry.name) || entry.isSymbolicLink() || (!entry.isDirectory() && !entry.isFile())) continue;
    result.push({
      name: entry.name,
      isDirectory: entry.isDirectory(),
      isHidden: entry.name.startsWith('.')
    });
    if (result.length >= 500) break;
  }

  result.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  });

  return result;
});

ipcMain.handle('nimbus:read-project-file', async (event, { projectPath, path } = {}) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может читать локальные файлы.');
  if (typeof projectPath !== 'string' || !projectPath.startsWith('/') || /[\0\r\n]/.test(projectPath)) throw new Error('Выберите локальный проект.');
  if (typeof path !== 'string' || !path || path.length > 2048 || /[\0\r\n]/.test(path) || path.startsWith('/')) throw new Error('Используйте относительный путь внутри проекта.');

  const root = await realpath(projectPath);
  const target = join(root, path);
  const resolved = await realpath(target).catch(() => null);

  if (!resolved || !resolved.startsWith(root + '/') && resolved !== root) {
    throw new Error('Путь находится вне проекта.');
  }

  const targetStat = await stat(resolved);
  if (!targetStat.isFile()) throw new Error('Путь не является файлом.');

  const isSensitive = (name) => {
    return /^\.env(?:$|\.(?!example$|sample$|template$))/i.test(name)
      || /(?:private.?key|credential|secret)/i.test(name)
      || /\.(?:pem|p12|pfx|key)$/i.test(name)
      || ['.npmrc', '.pypirc', '.netrc', 'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519'].includes(name.toLowerCase());
  };

  if (relative(root, resolved).split(sep).some(isSensitive)) {
    throw new Error('Файл может содержать конфиденциальные данные и недоступен для чтения.');
  }

  if (targetStat.size > 10 * 1024 * 1024) {
    throw new Error('Файл слишком большой (максимум 10 МБ).');
  }

  const fileBuffer = await readFile(resolved);
  if (fileBuffer.includes(0)) throw new Error('Похоже, это бинарный файл. Его нельзя просмотреть как текст.');
  const content = fileBuffer.toString('utf8');
  return { content, size: targetStat.size, path };
});

ipcMain.handle('nimbus:open-claude-terminal', async (event, { projectPath, model } = {}) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только Nimbus может открыть Claude Code.');
  if (typeof projectPath !== 'string' || !projectPath.startsWith('/') || /[\0\r\n]/.test(projectPath)) throw new Error('Выберите локальный проект.');
  if (!(await stat(projectPath)).isDirectory()) throw new Error('Папка проекта не найдена.');
  const sessionValue = await readNimbusSession();
  if (!sessionValue?.accessToken || !sessionValue?.apiBase) throw new Error('Войдите в аккаунт Nimbus.');
  const safeModel = typeof model === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(model) ? model : 'claude-sonnet-5-5';
  const quote = value => `'${String(value).replace(/'/g, `'\\''`)}'`;
  const script = `#!/bin/zsh\nexport PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"\nexport ANTHROPIC_BASE_URL=${quote(normalizeNimbusApiBase(sessionValue.apiBase))}\nexport ANTHROPIC_AUTH_TOKEN=${quote(sessionValue.accessToken)}\nexport ANTHROPIC_MODEL=${quote(safeModel)}\nexport ANTHROPIC_SMALL_FAST_MODEL=${quote(safeModel)}\nexport CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1\ncd -- ${quote(projectPath)} || exit 1\nrm -f -- "$0"\nif ! command -v claude >/dev/null; then echo 'Claude Code CLI не найден.'; echo 'Установите его один раз: npm install -g @anthropic-ai/claude-code'; echo 'Затем снова нажмите Terminal в Nimbus. Запросы пойдут через настроенный API Nimbus.'; exec zsh -l; fi\nexec claude\n`;
  const scriptPath = join(app.getPath('temp'), `nimbus-claude-${randomUUID()}.command`);
  await writeFile(scriptPath, script, { mode: 0o700 });
  await chmod(scriptPath, 0o700);
  const child = spawn('/usr/bin/open', ['-a', 'Terminal', scriptPath], { detached: true, stdio: 'ignore' });
  child.unref();
  return { ok: true };
});

ipcMain.handle('nimbus:login', (event, details) => submitNimbusCredentials(event, { ...details, mode: 'login' }));
ipcMain.handle('nimbus:register', (event, details) => submitNimbusCredentials(event, { ...details, mode: 'register' }));
ipcMain.handle('nimbus:mcp-list', async event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может читать MCP-конфигурацию.');
  if (!backendOrigin) return [];
  const response = await fetch(`${backendOrigin}/api/mcp/servers`, { headers: { Origin: backendOrigin, Host: new URL(backendOrigin).host }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error('Не удалось загрузить список подключаемых расширений.');
  return response.json();
});
ipcMain.handle('nimbus:mcp-add', async (event, config) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может добавлять MCP-серверы.');
  const configs = await readMcpServers();
  if (configs.length >= 30 || !config || typeof config.id !== 'string' || configs.some(item => item.id === config.id)) throw new Error('Достигнут лимит MCP-серверов или неверный идентификатор.');
  return persistMcpServers([...configs, config]);
});
ipcMain.handle('nimbus:mcp-remove', async (event, id) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || typeof id !== 'string') throw new Error('Некорректный запрос удаления MCP-сервера.');
  return persistMcpServers((await readMcpServers()).filter(item => item.id !== id));
});
ipcMain.handle('nimbus:mcp-enable', async (event, { id, enabled } = {}) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || typeof id !== 'string') throw new Error('Некорректный запрос изменения MCP-сервера.');
  const configs = await readMcpServers();
  const updated = configs.map(item => item.id === id ? { ...item, enabled: enabled === true } : item);
  if (!updated.some(item => item.id === id)) throw new Error('MCP-сервер не найден.');
  return persistMcpServers(updated);
});
ipcMain.handle('nimbus:mcp-connect', async (event, id) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || typeof id !== 'string') throw new Error('Некорректный запрос подключения MCP.');
  const configs = await readMcpServers();
  await persistMcpServers(configs.map(item => item.id === id ? { ...item, enabled: true } : item));
  const response = await fetch(`${backendOrigin}/api/mcp/servers/${encodeURIComponent(id)}/connect`, { method: 'POST', headers: { Origin: backendOrigin, Host: new URL(backendOrigin).host }, signal: AbortSignal.timeout(30_000) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Не удалось подключить MCP-сервер.');
  return payload;
});
ipcMain.handle('nimbus:mcp-disconnect', async (event, id) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || typeof id !== 'string') throw new Error('Некорректный запрос отключения MCP.');
  const configs = await readMcpServers();
  await persistMcpServers(configs.map(item => item.id === id ? { ...item, enabled: false } : item));
  const response = await fetch(`${backendOrigin}/api/mcp/servers/${encodeURIComponent(id)}/disconnect`, { method: 'POST', headers: { Origin: backendOrigin, Host: new URL(backendOrigin).host }, signal: AbortSignal.timeout(10_000) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Не удалось отключить MCP-сервер.');
  return payload;
});
ipcMain.handle('nimbus:logout', async event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может завершить сеанс.');
  const saved = await readNimbusSession();
  if (saved?.apiBase && saved?.accessToken) {
    try { await fetch(`${normalizeNimbusApiBase(saved.apiBase)}/v1/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${saved.accessToken}` }, signal: AbortSignal.timeout(5_000) }); }
    catch { /* Local sign-out still clears the encrypted session. */ }
  }
  await writeNimbusSession(null);
  await syncNimbusSession(null);
  return { ok: true };
});

ipcMain.handle('nimbus:refresh-session', async event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может обновить сессию.');
  return refreshStoredNimbusSession(true);
});

ipcMain.handle('nimbus:window-minimize', event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может управлять окном.');
  mainWindow.minimize();
  return { ok: true };
});

ipcMain.handle('nimbus:window-maximize', event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может управлять окном.');
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
  return { ok: true };
});

ipcMain.handle('nimbus:window-close', event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может управлять окном.');
  mainWindow.close();
  return { ok: true };
});

ipcMain.handle('nimbus:open-external', async (event, url) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может открывать ссылки.');
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Некорректный URL.'); }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('Разрешены только обычные HTTP(S)-ссылки.');
  await shell.openExternal(parsed.toString());
  return { ok: true };
});

ipcMain.handle('nimbus:app-update-check', async event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может проверять обновления.');
  if (!supportsInAppUpdate()) return { supported: false, reason: 'Установка обновлений доступна в установленной версии Nimbus для macOS.' };
  if (appUpdateDownloaded) return { supported: true, available: true, downloaded: true, version: appUpdateVersion };
  if (appUpdateCheckPromise) return appUpdateCheckPromise;
  appUpdateCheckPromise = (async () => {
    const result = await autoUpdater.checkForUpdates();
    appUpdateAvailable = result?.isUpdateAvailable === true;
    appUpdateVersion = result?.updateInfo?.version || '';
    return { supported: true, available: appUpdateAvailable, downloaded: appUpdateDownloaded, version: appUpdateVersion };
  })().finally(() => { appUpdateCheckPromise = null; });
  return appUpdateCheckPromise;
});

ipcMain.handle('nimbus:app-update-download', async event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может загружать обновления.');
  if (!supportsInAppUpdate()) throw new Error('Встроенное обновление доступно только в установленной версии Nimbus для macOS.');
  if (!appUpdateAvailable) throw new Error('Сначала проверьте наличие обновления.');
  if (appUpdateDownloaded) return { downloaded: true, version: appUpdateVersion };
  await autoUpdater.downloadUpdate();
  return { downloaded: appUpdateDownloaded, version: appUpdateVersion };
});

ipcMain.handle('nimbus:app-update-install', event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Только окно Nimbus может устанавливать обновления.');
  if (!supportsInAppUpdate()) throw new Error('Встроенная установка доступна только в установленной версии Nimbus для macOS.');
  if (!appUpdateDownloaded) throw new Error('Сначала загрузите обновление.');
  autoUpdater.quitAndInstall(false, true);
  return { ok: true };
});

ipcMain.handle('nimbus:download-update', (event, details) => downloadNimbusUpdate(event, details));
ipcMain.handle('nimbus:show-update-download', async (event, value) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || typeof value !== 'string') throw new Error('Некорректный запрос файла обновления.');
  const downloadsDir = app.getPath('downloads');
  const target = join(downloadsDir, value);
  if (target !== join(downloadsDir, value.split(/[\\/]/).pop()) || !value.split(/[\\/]/).pop()?.match(/^[a-zA-Z0-9._-]{1,120}\.(dmg|zip|AppImage)$/i)) throw new Error('Путь к файлу обновления некорректен.');
  await access(target);
  shell.showItemInFolder(target);
  return { ok: true };
});

async function startBackend() {
  const backendDirectory = getBackendDirectory();
  const nodeBinary = getNodeBinary();
  const serverEntry = join(backendDirectory, 'server.mjs');
  await access(serverEntry, constants.R_OK);
  if (app.isPackaged) await access(nodeBinary, constants.X_OK);
  const port = await reservePort();
  backendOrigin = `http://127.0.0.1:${port}`;
  backendControlToken = randomUUID();
  backendProcess = spawn(nodeBinary, [serverEntry], {
    cwd: backendDirectory,
    env: { ...process.env, NODE_ENV: 'production', NIMBUS_LOG_DIR: app.getPath('logs'), PORT: String(port), NIMBUS_CONTROL_TOKEN: backendControlToken },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  const backendLogPath = join(app.getPath('userData'), 'local-service.log');
  for (const stream of [backendProcess.stdout, backendProcess.stderr]) stream?.on('data', chunk => { void appendFile(backendLogPath, chunk).catch(() => {}); });
  backendProcess.once('error', error => {
    if (!isStopping) dialog.showErrorBox('Nimbus Console не запустился', error.message);
  });
  backendProcess.once('exit', (code, signal) => {
    if (!isStopping && backendReady) {
      dialog.showErrorBox('Локальная служба Nimbus остановилась', `Код завершения: ${code ?? signal ?? 'неизвестен'}.`);
      app.quit();
    }
  });
  await waitForBackend(port);
  let savedSession = await readNimbusSession();
  if (savedSession?.apiBase && savedSession?.accessToken) {
    let refreshResult;
    try { refreshResult = await refreshStoredNimbusSession(); }
    catch (error) { console.error('Could not refresh Nimbus session on startup:', error.message); }
    if (refreshResult?.status === 'signed_out') savedSession = null;
    else savedSession = await readNimbusSession() || savedSession;
    try { if (savedSession) await syncNimbusSession(savedSession); }
    catch (error) { console.error('Could not restore Nimbus session in the local service:', error.message); }
  }
  try { await syncMcpServers(await readMcpServers(), true); } catch (error) { console.error('Could not restore MCP configuration in local service:', error.message); }
}

function stopBackend() {
  if (!backendProcess || backendProcess.exitCode !== null || backendProcess.signalCode !== null) return Promise.resolve();
  const child = backendProcess;
  return new Promise(resolve => {
    const timeout = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 5000);
    child.once('exit', () => { clearTimeout(timeout); resolve(); });
    child.kill('SIGTERM');
  });
}

app.on('second-instance', () => {
  if (!mainWindow && backendReady && !isStopping) return createWindow();
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  installAppMenu();
  try {
    await unlink(join(app.getPath('userData'), 'apinet-key.bin')).catch(error => { if (error.code !== 'ENOENT') console.error('Could not remove retired local APINET credential.'); });
    await startBackend();
    if (isStopping) return;
    backendReady = true;
    createWindow();
    const sessionTimer = setInterval(() => { void refreshStoredNimbusSession().catch(error => console.error('Nimbus session refresh failed:', error.message)); }, 12 * 60 * 60 * 1000);
    sessionTimer.unref?.();
  } catch (error) {
    dialog.showErrorBox('Nimbus Console не запустился', error.message);
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && backendReady && !isStopping) createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', event => {
  if (isStopping) return;
  isStopping = true;
  authBrowserWindow?.close();
  if (!backendProcess || backendProcess.exitCode !== null || backendProcess.signalCode !== null) return;
  event.preventDefault();
  stopBackend().finally(() => app.quit());
});
