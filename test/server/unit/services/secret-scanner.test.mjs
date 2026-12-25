import { test } from 'node:test';
import assert from 'node:assert/strict';
import { containsProjectSecret } from '../../../../services/secret-scanner.mjs';

test('detects common provider tokens, bearer values, JWTs, and token fields', () => {
  for (const value of [
    'sk-ant-api03-abcdefghijklmnopqrstuv',
    'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789',
    '{"access_token":"ya29.exampleOAuthSecretValue123"}',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.abcdefghijklmnop',
    'AWS_SECRET_ACCESS_KEY=abcdefghijklmnopqrstuvwx1234567890',
    'DATABASE_URL=postgres://admin:longpassword123@db.example.test/app',
    '{"accessToken":"sampleSecretValue123456"}',
    '{"clientSecret":"sampleSecretValue123456"}',
    '{"secret":"sampleSecretValue123456"}'
  ]) assert.equal(containsProjectSecret(value), true, value);
});

test('does not classify ordinary prose or common placeholders as credentials', () => {
  for (const value of [
    'The access token is stored in the credential manager.',
    'access_token=YOUR_TOKEN_HERE',
    'Use api_key: <your-api-key> in this documentation.',
    'const API_KEY = process.env.API_KEY;',
    'const clientSecret = process.env.CLIENT_SECRET;',
    'Nimbus Console source file read successfully.'
  ]) assert.equal(containsProjectSecret(value), false, value);
});
