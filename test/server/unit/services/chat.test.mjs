import { describe, it } from 'node:test';
import assert from 'node:assert';
import { getChatById, pushChatMessage, recoverChatReplies } from '../../../../services/chat-service.mjs';

describe('Chat Service', () => {
  describe('getChatById', () => {
    it('should find chat by id', () => {
      const chats = [
        { id: 'chat-1', title: 'Test 1' },
        { id: 'chat-2', title: 'Test 2' }
      ];
      const result = getChatById('chat-2', chats);
      assert.strictEqual(result.id, 'chat-2');
      assert.strictEqual(result.title, 'Test 2');
    });

    it('should return undefined if chat not found', () => {
      const chats = [{ id: 'chat-1', title: 'Test 1' }];
      const result = getChatById('nonexistent', chats);
      assert.strictEqual(result, undefined);
    });
  });

  describe('pushChatMessage', () => {
    it('should add message to chat', () => {
      const chat = { id: 'chat-1', messages: [] };
      const message = { id: 'msg-1', role: 'user', content: 'Hello' };

      pushChatMessage(chat, message);

      assert.strictEqual(chat.messages.length, 1);
      assert.strictEqual(chat.messages[0].id, 'msg-1');
      assert.ok(chat.updatedAt);
    });

    it('should limit messages to 500', () => {
      const chat = { id: 'chat-1', messages: Array(500).fill({ id: 'old' }) };
      const message = { id: 'new', role: 'user', content: 'Test' };

      pushChatMessage(chat, message);

      assert.strictEqual(chat.messages.length, 500);
      assert.strictEqual(chat.messages[499].id, 'new');
    });
  });

  describe('recoverChatReplies', () => {
    it('should return unchanged chat if no streaming messages', () => {
      const chat = {
        messages: [
          { id: 'msg-1', role: 'user', status: 'complete' }
        ]
      };
      const result = recoverChatReplies(chat, {});
      assert.strictEqual(result.messages[0].status, 'complete');
    });

    it('should mark streaming message as incomplete if no backup', () => {
      const chat = {
        messages: [
          { id: 'msg-1', role: 'assistant', status: 'streaming', content: 'partial' }
        ]
      };
      const result = recoverChatReplies(chat, {});
      assert.strictEqual(result.messages[0].status, 'incomplete');
    });
  });
});
