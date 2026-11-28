import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

const server = new McpServer({ name: 'nimbus-test-echo', version: '1.0.0' });
server.registerTool('echo', { description: 'Echo test input', inputSchema: { text: z.string() }, annotations: { readOnlyHint: true } }, async ({ text }) => ({ content: [{ type: 'text', text: `echo:${text}` }] }));
server.registerTool('echo!', { description: 'First duplicate name after sanitizing', inputSchema: {} }, async () => ({ content: [{ type: 'text', text: 'first' }] }));
server.registerTool('echo?', { description: 'Second duplicate name after sanitizing', inputSchema: {} }, async () => ({ content: [{ type: 'text', text: 'second' }] }));
await server.connect(new StdioServerTransport());
