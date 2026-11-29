import test from 'node:test';
import assert from 'node:assert/strict';
import { createNimbusApi } from '../src/nimbus-api.mjs';

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]).toString('base64');

test('image model catalog and APINET image generations return raster payloads with model-specific request formats', async t => {
  const requests = [];
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url === 'https://apinet.test/v1/models') return new Response(JSON.stringify({ data: [
      { id: 'openai/gpt-image-1', display_name: 'GPT Image' },
      { id: 'black-forest-labs/FLUX.1-schnell', display_name: 'FLUX Schnell' }
    ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url === 'https://apinet.test/v1/images/generations') {
      requests.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ data: [{ b64_json: PNG }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return nativeFetch(input, init);
  };
  t.after(() => { globalThis.fetch = nativeFetch; });

  const charges = [];
  const identity = {
    authenticate: async token => token === 'test-session-token' ? { id: 'test-user', email: 'test@example.com', role: 'owner' } : null,
    getRole: async userId => userId === 'test-user' ? 'owner' : 'user',
    reserveFixedModelRequest: async request => { charges.push(request); return { allowed: true, balanceKopecks: 10000 }; },
    settleFixedModelRequest: async () => ({ chargedKopecks: 49 }),
    releaseModelRequest: async () => ({}),
    retainReservation: async () => ({})
  };
  const app = createNimbusApi({
    identity,
    apinetKey: 'test-apinet-secret',
    apinetOrigin: 'https://apinet.test',
    modelRates: {
      'openai/gpt-image-1': { imageKopecksPerImage: 49 },
      'black-forest-labs/FLUX.1-schnell': { imageKopecksPerImage: 49 }
    }
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const headers = { Authorization: 'Bearer test-session-token', 'Content-Type': 'application/json' };

  const catalogResponse = await nativeFetch(`${origin}/v1/images/models`, { headers: { Authorization: headers.Authorization } });
  assert.equal(catalogResponse.status, 200);
  const catalog = await catalogResponse.json();
  assert.equal(catalog.data.length, 2);
  assert.equal(catalog.data[0].imageKopecksPerImage, 49);

  const disabledJobs = await nativeFetch(`${origin}/v1/background-jobs`, { headers: { Authorization: headers.Authorization } });
  assert.equal(disabledJobs.status, 503);

  for (const [model, format] of [['openai/gpt-image-1', 'webp'], ['black-forest-labs/FLUX.1-schnell', 'png']]) {
    const response = await nativeFetch(`${origin}/v1/images/generations`, { method: 'POST', headers, body: JSON.stringify({ model, prompt: 'A small blue house', format }) });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.data[0].b64_json, PNG);
    assert.equal(payload.chargedKopecks, 49);
  }

  assert.equal(requests.length, 2);
  assert.equal(requests[0].output_format, 'webp');
  assert.equal(Object.hasOwn(requests[0], 'response_format'), false);
  assert.equal(requests[1].response_format, 'b64_json');
  assert.equal(requests[1].output_format, undefined);
  assert.equal(charges.length, 2);
  assert.ok(charges.every(charge => charge.amountKopecks === 49));
});
