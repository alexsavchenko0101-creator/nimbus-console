import { readFile, writeFile, mkdir, chmod, rename, unlink } from 'node:fs/promises';
import { logger } from '../config/logger.mjs';

// Recover chat replies from backup
export function recoverChatReplies(chat, backup) {
  if (!chat.messages?.some(message => message.status === 'streaming')) return chat;
  const saved = new Map(backup?.messages?.map(message => [message.id, message]));
  let restoredReply = false;
  chat.messages = chat.messages.map(message => {
    if (message.status !== 'streaming') return message;
    const copy = saved.get(message.id);
    if (copy?.role === 'assistant' && (copy.content || copy.attachments?.length || copy.status === 'complete') &&
        (!message.content || (typeof copy.content === 'string' && copy.content.startsWith(message.content)))) {
      restoredReply = true;
      message = { ...message, ...copy };
    }
    if (message.status !== 'streaming') return message;
    return { ...message, status: message.content ? 'incomplete' : 'error' };
  });
  if (restoredReply && backup.apiMessages?.length && chat.messages.length === backup.messages.length &&
      chat.messages.every((message, index) => message.id === backup.messages[index].id)) {
    chat.apiMessages = backup.apiMessages;
  }
  return chat;
}

// Read chat backup from local file
export async function readChatBackup(chatsFile) {
  try {
    const parsed = JSON.parse(await readFile(chatsFile, 'utf8'));
    return Array.isArray(parsed) ? parsed.filter(chat => chat && typeof chat.id === 'string' && Array.isArray(chat.messages)) : [];
  } catch (error) {
    if (error.code !== 'ENOENT') logger.error('Could not read local chats', { error: error.message });
    return [];
  }
}

// Schedule chat save to local file
export function createChatSaveScheduler() {
  const pending = new Map();
  const active = new Map();

  function save(chatsFile) {
    const { timer, configDir, chats } = pending.get(chatsFile);
    clearTimeout(timer);
    pending.delete(chatsFile);
    const write = (active.get(chatsFile) || Promise.resolve()).then(async () => {
      const temporary = chatsFile + '.tmp-' + process.pid;
      try {
        await mkdir(configDir, { recursive: true, mode: 0o700 });
        await chmod(configDir, 0o700);
        await writeFile(temporary, JSON.stringify(chats, null, 2), { mode: 0o600 });
        await rename(temporary, chatsFile);
      } catch (error) {
        await unlink(temporary).catch(() => {});
        logger.error('Could not save local chats', { error: error.message });
      }
    }).finally(() => {
      if (active.get(chatsFile) === write) active.delete(chatsFile);
    });
    active.set(chatsFile, write);
  }

  function scheduleChatSave(configDir, chatsFile, chats) {
    clearTimeout(pending.get(chatsFile)?.timer);
    const timer = setTimeout(() => save(chatsFile), 350);
    timer.unref();
    pending.set(chatsFile, { timer, configDir, chats });
  }

  scheduleChatSave.flush = async () => {
    for (const file of pending.keys()) save(file);
    await Promise.all(active.values());
  };
  return scheduleChatSave;
}

// Get chat by ID
export function getChatById(id, chats) {
  return chats.find(chat => chat.id === id);
}

// Push message to chat
export function pushChatMessage(chat, message) {
  if (!Array.isArray(chat.messages)) chat.messages = [];
  chat.messages.push(message);
  if (chat.messages.length > 500) chat.messages.splice(0, chat.messages.length - 500);
  chat.updatedAt = Date.now();
}

// Save chat turn to cloud
export function saveChatTurn(record, accountScopeId, nimbusApiBase, nimbusAccessToken, nimbusUser, pendingChatWrites, starting = false) {
  if (record.scope !== accountScopeId) return;
  if (!nimbusApiBase || !nimbusAccessToken || !nimbusUser) return;

  const { chat, scope } = record;
  const url = `${nimbusApiBase}/v1/chats/${chat.id}`;
  const headers = { Authorization: `Bearer ${nimbusAccessToken}`, 'Content-Type': 'application/json' };
  const body = JSON.stringify({
    ...(starting ? { title: chat.title, model: chat.model, permissionMode: chat.permissionMode } : {}),
    messages: chat.messages,
    apiMessages: chat.apiMessages,
    remoteSessionId: chat.remoteSessionId
  });

  const previous = pendingChatWrites.get(chat.id)?.done;
  const done = Promise.resolve(previous).then(async () => {
    const response = await fetch(url, { method: 'PUT', headers, body, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  }).catch(error => logger.error('Could not sync chat', { chatId: chat.id, error: error.message })).finally(() => {
    if (pendingChatWrites.get(chat.id)?.done === done) pendingChatWrites.delete(chat.id);
  });

  pendingChatWrites.set(chat.id, { scope, chat, done });
}

// Migrate local chats to cloud
export async function migrateLocalChatsToCloud(chatsFile, nimbusApiBase, nimbusAccessToken) {
  if (!nimbusApiBase || !nimbusAccessToken) return { migrated: 0, skipped: 0 };

  try {
    let localChats = [];
    try {
      const parsed = JSON.parse(await readFile(chatsFile, 'utf8'));
      localChats = Array.isArray(parsed) ? parsed.filter(item => item && typeof item.id === 'string') : [];
    } catch (error) {
      if (error.code !== 'ENOENT') logger.error('Could not read local chats for migration', { error: error.message });
      return { migrated: 0, skipped: 0 };
    }

    if (localChats.length === 0) return { migrated: 0, skipped: 0 };

    const cloudChatIds = new Set();
    const seenCursors = new Set();
    let cursor = null;
    do {
      const params = new URLSearchParams({ limit: '100' });
      if (cursor) params.set('cursor', cursor);
      const response = await fetch(`${nimbusApiBase}/v1/chats?${params}`, {
        headers: { 'Authorization': `Bearer ${nimbusAccessToken}` },
        signal: AbortSignal.timeout(15_000)
      });
      if (!response.ok) {
        logger.error('Failed to fetch cloud chats for migration', { status: response.status });
        return { migrated: 0, skipped: 0 };
      }
      const cloudData = await response.json();
      if (!Array.isArray(cloudData.chats)) throw new Error('Invalid cloud chat list.');
      for (const chat of cloudData.chats) cloudChatIds.add(chat.id);
      if (localChats.every(chat => cloudChatIds.has(chat.id))) break;
      cursor = cloudData.hasMore ? cloudData.nextCursor : null;
      if (cloudData.hasMore && (typeof cursor !== 'string' || !cursor || seenCursors.has(cursor))) {
        throw new Error('Invalid cloud chat pagination cursor.');
      }
      seenCursors.add(cursor);
    } while (cursor);

    let migrated = 0;
    let skipped = 0;

    for (const chat of localChats) {
      if (cloudChatIds.has(chat.id)) {
        skipped++;
        continue;
      }

      try {
        const createResponse = await fetch(`${nimbusApiBase}/v1/chats`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${nimbusAccessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            projectId: chat.projectId || null,
            profileId: chat.profileId || null,
            model: chat.model || 'claude-sonnet-5-5'
          }),
          signal: AbortSignal.timeout(10_000)
        });

        if (!createResponse.ok) {
          logger.error('Failed to create chat in cloud', { chatId: chat.id, status: createResponse.status });
          continue;
        }

        const createdChat = await createResponse.json();

        const updateResponse = await fetch(`${nimbusApiBase}/v1/chats/${createdChat.id}`, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${nimbusAccessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            title: chat.title || 'Новый чат',
            model: chat.model || 'claude-sonnet-5-5',
            permissionMode: chat.permissionMode || 'auto',
            messages: chat.messages || [],
            apiMessages: chat.apiMessages || [],
            remoteSessionId: chat.remoteSessionId || null
          }),
          signal: AbortSignal.timeout(15_000)
        });

        if (updateResponse.ok) {
          migrated++;
          logger.info('Migrated chat to cloud', { chatId: chat.id, title: chat.title });
        }
      } catch (error) {
        logger.error('Failed to migrate chat', { chatId: chat.id, error: error.message });
      }
    }

    logger.info('Chat migration complete', { migrated, skipped });
    return { migrated, skipped };
  } catch (error) {
    logger.error('Chat migration error', { error: error.message });
    return { migrated: 0, skipped: 0 };
  }
}
