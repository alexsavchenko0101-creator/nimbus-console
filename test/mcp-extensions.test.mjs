import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpExtensions } from '../mcp-extensions.mjs';
import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { z } from 'zod';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('connects to an MCP stdio server, lists its tool, calls it, and disconnects', async () => {
  const extensions = new McpExtensions();
  const id = randomUUID();
  await extensions.configure([{ id, name: 'Echo fixture', enabled: true, transport: 'stdio', command: process.execPath, args: [resolve(root, 'test/fixtures/mcp-echo.mjs')], env: {} }]);
  try {
    const status = await extensions.connect(id);
    assert.equal(status.connected, true);
    assert.equal(status.toolCount, 3);
    const tools = extensions.tools();
    assert.equal(new Set(tools.map(tool => tool.name)).size, 3);
    const [tool] = tools;
    assert.match(tool.name, /^mcp_[a-f0-9]{8}_echo$/);
    assert.match(await extensions.callTool(tool.name, { text: 'Nimbus' }), /echo:Nimbus/);
    await extensions.disconnect(id);
    assert.equal(extensions.tools().length, 0);
  } finally { await extensions.closeAll(); }
});

test('keeps unchanged MCP servers connected when the extension list changes', async () => {
  const extensions = new McpExtensions();
  const createConfig = name => ({ id: randomUUID(), name, enabled: true, transport: 'stdio', command: process.execPath, args: [resolve(root, 'test/fixtures/mcp-echo.mjs')], env: {} });
  const first = createConfig('First');
  const second = createConfig('Second');
  const third = createConfig('Third');
  try {
    await extensions.configure([first, second]);
    await extensions.connect(first.id);
    await extensions.connect(second.id);
    await extensions.configure([first, second, third]);
    assert.deepEqual(extensions.listServers().map(item => item.connected), [true, true, false]);
    assert.equal(extensions.tools().length, 6);
  } finally { await extensions.closeAll(); }
});

test('rejects remote plain HTTP and command environment overrides', async () => {
  const extensions = new McpExtensions();
  await assert.rejects(extensions.configure([{ id: randomUUID(), name: 'Insecure', enabled: true, transport: 'http', url: 'http://example.com/mcp' }]), /HTTPS/);
  await assert.rejects(extensions.configure([{ id: randomUUID(), name: 'Unsafe env', enabled: true, transport: 'stdio', command: process.execPath, args: [], env: { NODE_OPTIONS: '--require=/tmp/x' } }]), /сама Nimbus/);
});

test('connects to a local Streamable HTTP MCP server and calls a discovered tool', async t => {
  const httpServer = createServer(async (req, res) => {
    const requestServer = new McpServer({ name: 'nimbus-test-http', version: '1.0.0' });
    requestServer.registerTool('echo', { inputSchema: { text: z.string() } }, async ({ text }) => ({ content: [{ type: 'text', text: `http:${text}` }] }));
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await requestServer.connect(transport);
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = Object.fromEntries(Object.entries(req.headers).filter(([, value]) => typeof value === 'string'));
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const request = new Request(`http://127.0.0.1:${httpServer.address().port}${req.url}`, { method: req.method, headers, ...(body ? { body, duplex: 'half' } : {}) });
      const response = await transport.handleRequest(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(500); res.end();
    } finally { await transport.close().catch(() => {}); }
  });
  httpServer.listen(0, '127.0.0.1');
  await new Promise(resolve => httpServer.once('listening', resolve));
  const extensions = new McpExtensions();
  const id = randomUUID();
  t.after(async () => { await extensions.closeAll(); httpServer.closeAllConnections(); await new Promise(resolve => httpServer.close(resolve)); });
  await extensions.configure([{ id, name: 'HTTP fixture', enabled: true, transport: 'http', url: `http://127.0.0.1:${httpServer.address().port}/mcp`, headers: {} }]);
  const status = await extensions.connect(id);
  assert.equal(status.connected, true);
  assert.equal(status.toolCount, 1);
  const [tool] = extensions.tools();
  assert.equal(await extensions.callTool(tool.name, { text: 'Nimbus' }), 'http:Nimbus');
});
