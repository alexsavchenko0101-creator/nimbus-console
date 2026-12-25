import { describe, it } from 'node:test';
import assert from 'node:assert';
import { signUserData, verifyUserSignature } from '../../../../services/auth-service.mjs';

describe('Auth Service', () => {
  const controlToken = 'test-secret-token';
  const userData = {
    id: '123e4567-e89b-12d3-a456-426614174000',
    email: 'test@example.com',
    role: 'user'
  };

  describe('signUserData', () => {
    it('should return HMAC signature for valid user data', () => {
      const signature = signUserData(userData, controlToken);
      assert.ok(signature);
      assert.strictEqual(typeof signature, 'string');
      assert.ok(signature.length > 0);
    });

    it('should return null if userData is missing', () => {
      const signature = signUserData(null, controlToken);
      assert.strictEqual(signature, null);
    });

    it('should return null if controlToken is missing', () => {
      const signature = signUserData(userData, null);
      assert.strictEqual(signature, null);
    });

    it('should return consistent signature for same input', () => {
      const sig1 = signUserData(userData, controlToken);
      const sig2 = signUserData(userData, controlToken);
      assert.strictEqual(sig1, sig2);
    });
  });

  describe('verifyUserSignature', () => {
    it('should accept valid signature', () => {
      const signature = signUserData(userData, controlToken);
      const isValid = verifyUserSignature(userData, signature, controlToken);
      assert.strictEqual(isValid, true);
    });

    it('should reject invalid signature', () => {
      const isValid = verifyUserSignature(userData, 'invalid-signature', controlToken);
      assert.strictEqual(isValid, false);
    });

    it('should reject signature with tampered data', () => {
      const signature = signUserData(userData, controlToken);
      const tamperedData = { ...userData, role: 'admin' };
      const isValid = verifyUserSignature(tamperedData, signature, controlToken);
      assert.strictEqual(isValid, false);
    });

    it('should return false if signature is not a string', () => {
      const isValid = verifyUserSignature(userData, null, controlToken);
      assert.strictEqual(isValid, false);
    });
  });
});
