import { createHmac } from 'node:crypto';
import { join } from 'node:path';
import { mkdir, rename, access, chmod } from 'node:fs/promises';
import { homedir } from 'node:os';

const BASE_CONFIG_DIR = process.env.CLAUDE_REMOTE_CONFIG_DIR || join(homedir(), '.config', 'claude-remote-console');

// User data signature helpers
export function signUserData(userData, controlToken) {
  if (!userData || !controlToken) return null;
  const payload = JSON.stringify({ id: userData.id, email: userData.email, role: userData.role });
  return createHmac('sha256', controlToken).update(payload).digest('hex');
}

export function verifyUserSignature(userData, signature, controlToken) {
  if (!userData || !signature || typeof signature !== 'string' || !controlToken) return false;
  const expected = signUserData(userData, controlToken);
  return expected && signature === expected;
}

// Account scope management - returns new config paths
export async function setAccountScope(userId = '', currentScopeId) {
  const safeId = typeof userId === 'string' && /^[a-f0-9-]{36}$/i.test(userId) ? userId.toLowerCase() : 'guest';
  if (currentScopeId === safeId) return { changed: false, scopeId: currentScopeId };

  const accountsDir = join(BASE_CONFIG_DIR, 'accounts');
  const nextDir = join(accountsDir, safeId);
  await mkdir(nextDir, { recursive: true, mode: 0o700 });
  await chmod(accountsDir, 0o700).catch(() => {});

  if (safeId !== 'guest') {
    const targetHasData = await Promise.all(['profiles.json', 'projects.json', 'chats.json'].map(file =>
      access(join(nextDir, file)).then(() => true).catch(() => false)
    ));
    const legacyHasData = await Promise.all(['profiles.json', 'projects.json', 'chats.json'].map(file =>
      access(join(BASE_CONFIG_DIR, file)).then(() => true).catch(() => false)
    ));

    if (!targetHasData.some(Boolean) && currentScopeId === 'guest' && legacyHasData.some(Boolean)) {
      for (const file of ['profiles.json', 'projects.json', 'chats.json']) {
        try { await rename(join(BASE_CONFIG_DIR, file), join(nextDir, file)); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    }
  }

  return {
    changed: true,
    scopeId: safeId,
    configDir: nextDir,
    profilesFile: join(nextDir, 'profiles.json'),
    projectsFile: join(nextDir, 'projects.json'),
    chatsFile: join(nextDir, 'chats.json')
  };
}

// Close all workspace processes when account changes
export function closeUserWorkspaceProcesses(sessions, chatSessions, setupSessions, authProxySessions, toolApprovalWaiters) {
  for (const record of sessions.values()) {
    clearTimeout(record.detachTimer);
    try { record.ws?.close(1000, 'Nimbus account changed'); } catch { /* Socket is already closed. */ }
    try { record.child?.kill(); } catch { /* Process is already closed. */ }
    sessions.delete(record.id);
  }
  for (const record of chatSessions.values()) {
    clearTimeout(record.detachTimer);
    try { record.abortController?.abort(); } catch { /* Model request is already complete. */ }
    try { record.child?.kill(); } catch { /* Process is already closed. */ }
    try { record.ws?.close(1000, 'Nimbus account changed'); } catch { /* Socket is already closed. */ }
    chatSessions.delete(record.id);
  }
  for (const record of setupSessions) { try { record.child?.kill(); } catch { /* Process is already closed. */ } }
  for (const record of authProxySessions) { try { record.child?.kill(); } catch { /* Process is already closed. */ } }
  setupSessions.clear();
  authProxySessions.clear();
  toolApprovalWaiters.clear();
}
