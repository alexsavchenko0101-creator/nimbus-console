const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nimbusDesktop', Object.freeze({
  platform: process.platform === 'darwin' ? 'mac' : process.platform === 'linux' ? 'linux' : 'other',
  arch: process.arch,
  openAuthBrowser: (url, socksPort, claudeProxyPort, claudeProxyUsername, claudeProxyPassword) => ipcRenderer.invoke('nimbus:open-auth-browser', { url, socksPort, claudeProxyPort, claudeProxyUsername, claudeProxyPassword }),
  closeAuthBrowser: () => ipcRenderer.invoke('nimbus:close-auth-browser'),
  onAuthBrowserClosed: callback => {
    const listener = () => callback();
    ipcRenderer.on('nimbus:auth-browser-closed', listener);
    return () => ipcRenderer.removeListener('nimbus:auth-browser-closed', listener);
  },
  selectProjectDirectory: () => ipcRenderer.invoke('nimbus:select-project-directory'),
  createProjectDirectory: name => ipcRenderer.invoke('nimbus:create-project-directory', name),
  readProjectDirectory: (projectPath, path) => ipcRenderer.invoke('nimbus:read-project-directory', { projectPath, path }),
  readProjectFile: (projectPath, path) => ipcRenderer.invoke('nimbus:read-project-file', { projectPath, path }),
  login: credentials => ipcRenderer.invoke('nimbus:login', credentials),
  register: credentials => ipcRenderer.invoke('nimbus:register', credentials),
  logout: () => ipcRenderer.invoke('nimbus:logout'),
  refreshSession: () => ipcRenderer.invoke('nimbus:refresh-session'),
  openExternal: url => ipcRenderer.invoke('nimbus:open-external', url),
  checkAppUpdate: () => ipcRenderer.invoke('nimbus:app-update-check'),
  downloadAppUpdate: () => ipcRenderer.invoke('nimbus:app-update-download'),
  installAppUpdate: () => ipcRenderer.invoke('nimbus:app-update-install'),
  onAppUpdateEvent: callback => {
    const listener = (_event, update) => callback(update);
    ipcRenderer.on('nimbus:app-update', listener);
    return () => ipcRenderer.removeListener('nimbus:app-update', listener);
  },
  downloadUpdate: details => ipcRenderer.invoke('nimbus:download-update', details),
  showUpdateDownload: filename => ipcRenderer.invoke('nimbus:show-update-download', filename),
  onUpdateDownloadProgress: callback => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('nimbus:update-progress', listener);
    return () => ipcRenderer.removeListener('nimbus:update-progress', listener);
  },
  openClaudeTerminal: (projectPath, model) => ipcRenderer.invoke('nimbus:open-claude-terminal', { projectPath, model }),
  listMcpServers: () => ipcRenderer.invoke('nimbus:mcp-list'),
  addMcpServer: server => ipcRenderer.invoke('nimbus:mcp-add', server),
  removeMcpServer: id => ipcRenderer.invoke('nimbus:mcp-remove', id),
  setMcpServerEnabled: (id, enabled) => ipcRenderer.invoke('nimbus:mcp-enable', { id, enabled }),
  connectMcpServer: id => ipcRenderer.invoke('nimbus:mcp-connect', id),
  disconnectMcpServer: id => ipcRenderer.invoke('nimbus:mcp-disconnect', id),
  windowMinimize: () => ipcRenderer.invoke('nimbus:window-minimize'),
  windowMaximize: () => ipcRenderer.invoke('nimbus:window-maximize'),
  windowClose: () => ipcRenderer.invoke('nimbus:window-close')
}));
