import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import express from 'express';
import { createNimbusApi } from '../src/nimbus-api.mjs';

describe('Email verification requirement on protected endpoints', () => {
  let app;
  let server;
  let baseUrl;

  // Mock identity service
  const mockIdentity = {
    authenticate: async (token) => {
      if (token === 'owner-token') {
        return { id: 'owner-id', email: 'owner@test.com', role: 'owner', emailVerified: false };
      }
      if (token === 'member-verified-token') {
        return { id: 'member-verified-id', email: 'member@test.com', role: 'member', emailVerified: true, balance: { amountKopecks: 10000 } };
      }
      if (token === 'member-unverified-token') {
        return { id: 'member-unverified-id', email: 'unverified@test.com', role: 'member', emailVerified: false, balance: { amountKopecks: 10000 } };
      }
      return null;
    },
    reserveModelRequest: async (options) => {
      return { 
        reservationId: 'test-reservation-id',
        maxOutputTokens: 4096,
        maxKopecks: 1000
      };
    },
    reserveFixedModelRequest: async (options) => {
      return {
        reservationId: 'test-fixed-reservation-id',
        maxKopecks: 500
      };
    }
  };

  before(async () => {
    app = createNimbusApi({
      identity: mockIdentity,
      apinetKey: 'test-key',
      apinetOrigin: 'http://localhost:9999',
      modelRates: {
        'test-model': {
          inputKopecksPerMillion: 100,
          outputKopecksPerMillion: 200
        },
        'test-image-model': {
          imageKopecksPerImage: 50
        }
      }
    });

    server = app.listen(0);
    const address = server.address();
    baseUrl = `http://localhost:${address.port}`;
  });

  after(() => {
    server?.close();
  });

  it('owner bypasses email verification for /v1/models', async () => {
    const response = await fetch(`${baseUrl}/v1/models`, {
      headers: { 'Authorization': 'Bearer owner-token' }
    });
    
    // Should not get 403 (email verification block), may get 502 (APINET unavailable)
    assert.notStrictEqual(response.status, 403, 'Owner should bypass email verification');
  });

  it('verified member bypasses email verification for /v1/models', async () => {
    const response = await fetch(`${baseUrl}/v1/models`, {
      headers: { 'Authorization': 'Bearer member-verified-token' }
    });
    
    // Should not get 403 (email verification block), may get 502 (APINET unavailable)
    assert.notStrictEqual(response.status, 403, 'Verified member should bypass email verification');
  });

  it('unverified member cannot access /v1/models', async () => {
    const response = await fetch(`${baseUrl}/v1/models`, {
      headers: { 'Authorization': 'Bearer member-unverified-token' }
    });
    
    assert.strictEqual(response.status, 403, 'Unverified member should be blocked');
    
    const body = await response.json();
    assert.match(body.error, /Подтвердите email/, 'Error message should mention email verification');
  });

  it('unverified member cannot access /v1/images/models', async () => {
    const response = await fetch(`${baseUrl}/v1/images/models`, {
      headers: { 'Authorization': 'Bearer member-unverified-token' }
    });
    
    assert.strictEqual(response.status, 403, 'Unverified member should be blocked from image models');
  });

  it('verified member bypasses email verification for /v1/images/models', async () => {
    const response = await fetch(`${baseUrl}/v1/images/models`, {
      headers: { 'Authorization': 'Bearer member-verified-token' }
    });
    
    // Should not get 403 (email verification block), may get 502 (APINET unavailable)
    assert.notStrictEqual(response.status, 403, 'Verified member should bypass email verification');
  });

  it('unverified member cannot create background jobs', async () => {
    const response = await fetch(`${baseUrl}/v1/background-jobs`, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer member-unverified-token',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        type: 'test-job',
        payload: {}
      })
    });
    
    assert.strictEqual(response.status, 403, 'Unverified member should not create background jobs');
  });

  it('owner can create background jobs without email verification', async () => {
    const response = await fetch(`${baseUrl}/v1/background-jobs`, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer owner-token',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        type: 'test-job',
        payload: {}
      })
    });
    
    // Should fail with 503 because we don't have background jobs configured, not 403
    assert.notStrictEqual(response.status, 403, 'Owner should bypass email verification');
  });
});
