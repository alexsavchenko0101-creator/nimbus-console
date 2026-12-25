import { describe, it } from 'node:test';
import assert from 'node:assert';
import { validateProject } from '../../../../services/project-service.mjs';

describe('Project Service', () => {
  const mockProfiles = [
    { id: 'profile-1', name: 'Server 1' }
  ];

  describe('validateProject', () => {
    it('should accept valid local project', () => {
      const input = {
        name: 'My Project',
        mode: 'local',
        path: '/Users/test/project'
      };

      const result = validateProject(input, mockProfiles);

      assert.strictEqual(result.name, 'My Project');
      assert.strictEqual(result.mode, 'local');
      assert.strictEqual(result.path, '/Users/test/project');
      assert.ok(result.id);
    });

    it('should accept valid remote project', () => {
      const input = {
        name: 'Remote Project',
        mode: 'remote',
        path: '/home/user/project',
        serverId: 'profile-1'
      };

      const result = validateProject(input, mockProfiles);

      assert.strictEqual(result.mode, 'remote');
      assert.strictEqual(result.serverId, 'profile-1');
    });

    it('should reject project without name', () => {
      const input = { name: '', mode: 'local', path: '/test' };

      assert.throws(() => {
        validateProject(input, mockProfiles);
      }, /Give this project a name/);
    });

    it('should reject local project with relative path', () => {
      const input = { name: 'Test', mode: 'local', path: 'relative/path' };

      assert.throws(() => {
        validateProject(input, mockProfiles);
      }, /absolute/i);
    });

    it('should reject remote project without serverId', () => {
      const input = { name: 'Test', mode: 'remote', path: '/test', serverId: '' };

      assert.throws(() => {
        validateProject(input, mockProfiles);
      }, /Choose a saved server/);
    });
  });
});
