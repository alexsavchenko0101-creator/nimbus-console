import { describe, it } from 'node:test';
import assert from 'node:assert';
import { validateProfile, shellQuote } from '../../../../services/profile-service.mjs';

describe('Profile Service', () => {
  describe('validateProfile', () => {
    it('should accept valid profile', () => {
      const input = {
        name: 'Test Server',
        host: 'example.com',
        username: 'testuser',
        port: 22
      };

      const result = validateProfile(input);

      assert.strictEqual(result.name, 'Test Server');
      assert.strictEqual(result.host, 'example.com');
      assert.strictEqual(result.username, 'testuser');
      assert.strictEqual(result.port, 22);
      assert.ok(result.id);
    });

    it('should reject profile without name', () => {
      const input = { name: '', host: 'example.com', username: 'user' };

      assert.throws(() => {
        validateProfile(input);
      }, /Give this server a short name/);
    });

    it('should reject profile without host', () => {
      const input = { name: 'Test', host: '', username: 'user' };

      assert.throws(() => {
        validateProfile(input);
      }, /valid server hostname/);
    });

    it('should reject invalid username', () => {
      const input = { name: 'Test', host: 'example.com', username: 'user@invalid' };

      assert.throws(() => {
        validateProfile(input);
      }, /valid SSH username/);
    });

    it('should reject invalid port', () => {
      const input = { name: 'Test', host: 'example.com', username: 'user', port: 99999 };

      assert.throws(() => {
        validateProfile(input);
      }, /port must be/i);
    });
  });

  describe('shellQuote', () => {
    it('should wrap value in single quotes', () => {
      const result = shellQuote('test');
      assert.strictEqual(result, "'test'");
    });

    it('should escape single quotes correctly', () => {
      const result = shellQuote("it's");
      assert.strictEqual(result, "'it'\\''s'");
    });

    it('should handle empty string', () => {
      const result = shellQuote('');
      assert.strictEqual(result, "''");
    });

    it('should handle special characters', () => {
      const result = shellQuote('test $HOME');
      assert.strictEqual(result, "'test $HOME'");
    });
  });
});
