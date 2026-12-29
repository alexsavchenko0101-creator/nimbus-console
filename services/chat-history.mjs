import { getChatById, recoverChatReplies } from './chat-service.mjs';

function historyError(status, message) {
  return Object.assign(new Error(message), { status });
}

function localPage(chats, projectId, limit, cursor) {
  let after;
  if (cursor != null) {
    try {
      const bytes = Buffer.from(cursor, 'base64url');
      if (bytes.toString('base64url') !== cursor) throw new Error();
      after = JSON.parse(bytes.toString('utf8'));
      if (!Number.isSafeInteger(after.updatedAt) || typeof after.id !== 'string' || !after.id) throw new Error();
    } catch {
      throw historyError(400, 'Некорректный курсор списка чатов.');
    }
  }
  const matches = chats
    .filter(chat => !projectId || chat.projectId === projectId)
    .filter(chat => !after || chat.updatedAt < after.updatedAt || (chat.updatedAt === after.updatedAt && chat.id < after.id))
    .sort((a, b) => b.updatedAt - a.updatedAt || (a.id === b.id ? 0 : a.id > b.id ? -1 : 1));
  const rows = matches.slice(0, limit).map(({ id, projectId, profileId, title, model, permissionMode, remoteSessionId, createdAt, updatedAt }) =>
    ({ id, projectId, profileId, title, model, permissionMode, remoteSessionId, createdAt, updatedAt }));
  const hasMore = matches.length > limit;
  const last = rows.at(-1);
  const nextCursor = hasMore ? Buffer.from(JSON.stringify({ updatedAt: last.updatedAt, id: last.id })).toString('base64url') : null;
  return { chats: rows, nextCursor, hasMore };
}

export function createChatHistory({ context, readChats, sessions, pendingWrites, fetchImpl = fetch }) {
  // A disk backup has no freshness guarantee. Reuse cloud reads only for a short time.
  let freshUntil = new WeakMap();
  const loading = new Map();
  let offlineScope = null;

  function reset() {
    freshUntil = new WeakMap();
    loading.clear();
    offlineScope = null;
  }

  function markFresh(chat) {
    freshUntil.set(chat, Date.now() + 30_000);
  }

  function snapshot() {
    return { ...context(), cache: freshUntil };
  }

  function checkScope(source) {
    const current = context();
    if (source.cache !== freshUntil || source.scope !== current.scope || source.token !== current.token || source.base !== current.base) {
      throw historyError(401, 'Сессия Nimbus изменилась.');
    }
  }

  async function cloud(source, path) {
    let response;
    try {
      response = await fetchImpl(`${source.base}/v1/chats${path}`, {
        headers: { Authorization: `Bearer ${source.token}` }, signal: AbortSignal.timeout(10_000)
      });
    } catch {
      checkScope(source);
      throw historyError(503, 'Нет связи с Nimbus API.');
    }
    const data = await response.json().catch(() => null);
    checkScope(source);
    if (response.status === 401 || response.status === 403) reset();
    if (!response.ok) throw historyError(response.status, data?.error || 'Не удалось загрузить историю чатов.');
    if (!data) throw historyError(502, 'Некорректный ответ Nimbus.');
    return data;
  }

  async function page(query) {
    const source = snapshot();
    const requested = Number(query.limit);
    const limit = Number.isInteger(requested) && requested > 0 ? Math.min(requested, 100) : 50;
    const projectId = typeof query.projectId === 'string' ? query.projectId : '';
    const { cursor } = query;
    if (cursor != null && (typeof cursor !== 'string' || !/^[\w-]{1,512}$/.test(cursor))) {
      throw historyError(400, 'Некорректный курсор списка чатов.');
    }
    const useCloud = Boolean(source.base && source.token);
    const backupPage = offlineScope === source.scope && cursor?.startsWith('backup_');
    if (useCloud && !backupPage) {
      // The cloud cursor contains a PostgreSQL timestamp, not local epoch milliseconds.
      const params = new URLSearchParams({ limit: String(limit) });
      if (projectId) params.set('projectId', projectId);
      if (cursor) params.set('cursor', cursor);
      try {
        const result = await cloud(source, `?${params}`);
        offlineScope = null;
        return result;
      } catch (error) {
        // Never mix a partial cloud traversal with backup pages or mask access errors.
        if (cursor || !error.status || error.status < 500) throw error;
        offlineScope = source.scope;
      }
    }
    const chats = await readChats();
    checkScope(source);
    const result = localPage(chats, projectId, limit, backupPage ? cursor.slice('backup_'.length) : cursor);
    if (useCloud && result.nextCursor) result.nextCursor = 'backup_' + result.nextCursor;
    return result;
  }

  function liveChat(id, scope) {
    const session = sessions.get(id);
    if (session?.scope === scope && session.busy) return session.chat;
    const pending = pendingWrites.get(id);
    if (pending?.scope === scope) return pending.chat;
  }

  async function loadDetail(id, source) {
    const chats = await readChats();
    checkScope(source);
    const cached = getChatById(id, chats);
    if (!source.base || !source.token) return cached;
    const live = liveChat(id, source.scope);
    if (live) return live;
    if (freshUntil.get(cached) > Date.now()) return cached;
    const previousUpdate = cached?.updatedAt;
    const detail = await cloud(source, `/${encodeURIComponent(id)}`);
    if (detail.id !== id || !Array.isArray(detail.messages) || !Array.isArray(detail.apiMessages)) {
      throw historyError(502, 'Некорректный ответ Nimbus.');
    }
    const current = await readChats();
    checkScope(source);
    if (loading.get(id) !== source) return;
    const active = liveChat(id, source.scope);
    if (active) return active;
    const latest = getChatById(id, current);
    if (latest !== cached || latest?.updatedAt !== previousUpdate) return latest;
    const chat = recoverChatReplies(detail, cached);
    if (cached) current[current.indexOf(cached)] = chat;
    else current.unshift(chat);
    const session = sessions.get(id);
    if (session?.scope === source.scope) session.chat = chat;
    markFresh(chat);
    return chat;
  }

  async function detail(id, { allowBackup = false } = {}) {
    if (!/^[\w-]{1,128}$/.test(id)) throw historyError(400, 'Некорректный ID чата.');
    const source = snapshot();
    if (allowBackup && offlineScope === source.scope) {
      const chats = await readChats();
      checkScope(source);
      const cached = getChatById(id, chats);
      if (cached) return cached;
    }
    const previous = loading.get(id);
    if (previous?.scope === source.scope && previous.token === source.token && previous.base === source.base) return previous.request;
    const entry = { ...source };
    entry.request = loadDetail(id, entry).finally(() => {
      if (loading.get(id) === entry) loading.delete(id);
    });
    loading.set(id, entry);
    return entry.request;
  }

  function invalidate(id) {
    loading.delete(id);
  }

  return { page, detail, markFresh, invalidate, reset };
}
