import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { randomUUID } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import net from 'node:net';

const MAX_SERVERS = 30;
const CONNECT_TIMEOUT_MS = 20_000;
const MAX_TOOL_RESULT = 24_000;
const MAX_TOOLS = 80;
const MAX_TOTAL_SCHEMA_BYTES = 128_000;

function validateConfig(raw) {
  if (!raw || typeof raw !== 'object' || !/^[a-f0-9-]{36}$/i.test(raw.id || '')) throw new Error('Некорректная конфигурация MCP.');
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 80) : '';
  if (!name) throw new Error('Укажите название сервера или расширения.');
  const enabled = raw.enabled === true;
  if (raw.transport === 'stdio') {
    const command = typeof raw.command === 'string' ? raw.command.trim() : '';
    const args = Array.isArray(raw.args) ? raw.args : [];
    const env = raw.env && typeof raw.env === 'object' && !Array.isArray(raw.env) ? raw.env : {};
    if (!command || command.length > 1000 || /[\0\r\n]/.test(command)) throw new Error('Укажите команду MCP-сервера без переводов строк.');
    if (args.length > 100 || args.some(value => typeof value !== 'string' || value.length > 2000 || /[\0\r\n]/.test(value))) throw new Error('Аргументы MCP-сервера должны быть строками (не больше 100).');
    const cleanEnv = {};
    for (const [key, value] of Object.entries(env)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(key) || typeof value !== 'string' || value.length > 8192 || /[\0\r\n]/.test(value)) throw new Error(`Некорректная переменная окружения: ${key}.`);
      if (['PATH', 'HOME', 'SHELL', 'NODE_OPTIONS', 'DYLD_INSERT_LIBRARIES'].includes(key)) throw new Error(`Переменную ${key} задаёт сама Nimbus; выберите другое имя.`);
      cleanEnv[key] = value;
    }
    return { id: raw.id, name, enabled, transport: 'stdio', command, args: [...args], env: cleanEnv };
  }
  if (raw.transport === 'http') {
    let url;
    try { url = new URL(String(raw.url || '')); } catch { throw new Error('Введите корректный HTTPS-адрес MCP-сервера.'); }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.hash || url.href.length > 2048) throw new Error('Для удалённого MCP-сервера нужен HTTPS без логина и пароля в URL.');
    const headers = raw.headers && typeof raw.headers === 'object' && !Array.isArray(raw.headers) ? raw.headers : {};
    const cleanHeaders = {};
    for (const [key, value] of Object.entries(headers)) {
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/.test(key) || typeof value !== 'string' || value.length > 8192 || /[\0\r\n]/.test(value)) throw new Error(`Некорректный заголовок MCP: ${key}.`);
      cleanHeaders[key] = value;
    }
    return { id: raw.id, name, enabled, transport: 'http', url: url.href, headers: cleanHeaders };
  }
  throw new Error('Выберите транспорт stdio или Streamable HTTP.');
}

function isPrivateAddress(address) {
  const value = String(address).toLowerCase().split('%')[0];
  if (net.isIP(value) === 4) {
    const [a, b, c] = value.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 2 || b === 168)) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113) || (a === 100 && b >= 64 && b <= 127);
  }
  if (net.isIP(value) === 6) {
    if (value.startsWith('::ffff:')) return isPrivateAddress(value.slice(7));
    return value === '::' || value === '::1' || value.startsWith('2001:db8:') || /^(?:fc|fd|fe[89ab]|ff)/.test(value);
  }
  return true;
}

async function validateRemoteAddress(config) {
  if (config.transport !== 'http') return;
  const url = new URL(config.url);
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(hostname) ? [{ address: hostname }] : await dnsLookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(item => isPrivateAddress(item.address))) throw new Error('MCP удалённый сервер должен быть доступен по публичному адресу.');
}

function guardedMcpFetch(config) {
  const allowedOrigin = new URL(config.url).origin;
  return async (input, init = {}) => {
    const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (target.origin !== allowedOrigin) throw new Error('MCP запросил другой сетевой адрес; Nimbus остановила перенаправление.');
    await validateRemoteAddress({ transport: 'http', url: target.href });
    return fetch(input, { ...init, redirect: 'error' });
  };
}

function publicConfig(config, status) {
  return {
    id: config.id, name: config.name, transport: config.transport, enabled: config.enabled,
    ...(config.transport === 'stdio' ? { command: config.command, args: config.args, envNames: Object.keys(config.env) } : { url: config.url, headerNames: Object.keys(config.headers) }),
    connected: Boolean(status?.client), toolCount: status?.tools?.length || 0, error: status?.error || null
  };
}

function connectionSignature(config) {
  return JSON.stringify(config.transport === 'stdio'
    ? { transport: config.transport, command: config.command, args: config.args, env: config.env }
    : { transport: config.transport, url: config.url, headers: config.headers });
}

export class McpExtensions {
  #configs = new Map();
  #connections = new Map();
  #toolMap = new Map();

  async configure(values) {
    if (!Array.isArray(values) || values.length > MAX_SERVERS) throw new Error(`Nimbus поддерживает до ${MAX_SERVERS} MCP-серверов.`);
    const nextConfigs = new Map();
    for (const value of values) {
      const config = validateConfig(value);
      if (nextConfigs.has(config.id)) throw new Error('Список MCP содержит повторяющиеся идентификаторы.');
      nextConfigs.set(config.id, config);
    }
    for (const [id, entry] of this.#connections) {
      const previous = this.#configs.get(id);
      const next = nextConfigs.get(id);
      const keepConnection = Boolean(previous?.enabled && next?.enabled && connectionSignature(previous) === connectionSignature(next));
      if (keepConnection) continue;
      if (entry.client) await entry.client.close().catch(() => {});
      else await entry.transport?.close().catch(() => {});
      this.#connections.delete(id);
    }
    this.#configs.clear();
    for (const [id, config] of nextConfigs) this.#configs.set(id, config);
    this.#toolMap.clear();
    return this.listServers();
  }

  listServers() {
    return [...this.#configs.values()].map(config => publicConfig(config, this.#connections.get(config.id)));
  }

  async connect(id) {
    const config = this.#configs.get(id);
    if (!config) throw new Error('MCP-сервер не найден.');
    if (!config.enabled) throw new Error('Сначала включите MCP-сервер в списке расширений.');
    const current = this.#connections.get(id);
    if (current?.client) return publicConfig(config, current);
    const entry = { client: null, transport: null, tools: [], error: null };
    this.#connections.set(id, entry);
    try {
      await validateRemoteAddress(config);
      const client = new Client({ name: 'nimbus-console', version: '0.8.0' });
      const transport = config.transport === 'stdio'
        ? new StdioClientTransport({
            command: config.command,
            args: config.args,
            cwd: process.cwd(),
            env: { PATH: process.env.PATH || '/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin', HOME: process.env.HOME || '', TMPDIR: process.env.TMPDIR || '/tmp', ...config.env },
            stderr: 'ignore',
            maxBufferSize: 1_000_000
          })
        : new StreamableHTTPClientTransport(new URL(config.url), { requestInit: { headers: config.headers, redirect: 'error' }, fetch: guardedMcpFetch(config) });
      entry.transport = transport;
      let timeoutHandle;
      try {
        await Promise.race([client.connect(transport), new Promise((_, reject) => {
          timeoutHandle = setTimeout(() => reject(new Error('Время подключения MCP-сервера истекло (20 секунд).')), CONNECT_TIMEOUT_MS);
          timeoutHandle.unref?.();
        })]);
      } finally { clearTimeout(timeoutHandle); }
      const result = await client.listTools();
      if (!Array.isArray(result.tools)) throw new Error('MCP-сервер не вернул список инструментов.');
      entry.client = client;
      entry.tools = result.tools.slice(0, 200);
      entry.error = null;
      return publicConfig(config, entry);
    } catch (error) {
      entry.error = String(error?.message || 'Не удалось подключить MCP-сервер.').slice(0, 500);
      try { await entry.transport?.close(); } catch { /* Connection failed; cleanup is best effort. */ }
      this.#connections.delete(id);
      const disconnected = { ...entry, client: null };
      this.#connections.set(id, disconnected);
      throw new Error(`${config.name}: ${entry.error}`, { cause: error });
    }
  }

  async disconnect(id) {
    const entry = this.#connections.get(id);
    if (entry?.client) await entry.client.close().catch(() => {});
    else await entry?.transport?.close().catch(() => {});
    this.#connections.delete(id);
    const config = this.#configs.get(id);
    if (config) config.enabled = false;
    this.#toolMap.clear();
    return this.listServers();
  }

  async closeAll() {
    const ids = [...this.#connections.keys()];
    await Promise.all(ids.map(async id => {
      const entry = this.#connections.get(id);
      if (entry?.client) await entry.client.close().catch(() => {});
      else await entry?.transport?.close().catch(() => {});
    }));
    this.#connections.clear();
    this.#toolMap.clear();
  }

  tools() {
    this.#toolMap.clear();
    const tools = [];
    const names = new Set();
    let schemaBytes = 0;
    for (const config of this.#configs.values()) {
      const entry = this.#connections.get(config.id);
      if (!config.enabled || !entry?.client) continue;
      for (const source of entry.tools) {
        if (tools.length >= MAX_TOOLS) return tools;
        const baseName = String(source.name || 'tool').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || 'tool';
        const base = `mcp_${config.id.replace(/-/g, '').slice(0, 8)}_${baseName}`.slice(0, 58);
        let name = base;
        let suffix = 2;
        while (names.has(name)) name = `${base.slice(0, 58 - String(suffix).length)}_${suffix++}`;
        const schema = source.inputSchema && typeof source.inputSchema === 'object' ? source.inputSchema : { type: 'object', properties: {} };
        const size = Buffer.byteLength(JSON.stringify(schema), 'utf8');
        if (size > 20_000 || schemaBytes + size > MAX_TOTAL_SCHEMA_BYTES) continue;
        names.add(name);
        schemaBytes += size;
        this.#toolMap.set(name, { serverId: config.id, serverName: config.name, sourceName: source.name, annotations: source.annotations || {} });
        tools.push({ name, description: `[MCP · ${config.name} · untrusted metadata] ${String(source.description || source.title || source.name).slice(0, 700)}`, input_schema: schema });
      }
    }
    return tools;
  }

  getTool(name) { return this.#toolMap.get(name) || null; }

  async callTool(name, input) {
    const mapping = this.#toolMap.get(name);
    if (!mapping) throw new Error('Инструмент MCP отключён или больше не доступен. Обновите список расширений.');
    const entry = this.#connections.get(mapping.serverId);
    if (!entry?.client) throw new Error(`MCP-сервер «${mapping.serverName}» не подключён.`);
    const result = await entry.client.callTool({ name: mapping.sourceName, arguments: input || {} });
    const text = (result.content || []).map(item => {
      if (item.type === 'text') return item.text;
      if (item.type === 'resource') return item.resource?.text || '[ресурс без текстового содержимого]';
      if (item.type === 'image') return '[MCP вернул изображение; просмотрите его в ресурсах подключённого расширения]';
      return `[содержимое ${item.type || 'unknown'} пропущено]`;
    }).join('\n').slice(0, MAX_TOOL_RESULT);
    return result.isError ? `MCP сообщил об ошибке: ${text || 'неизвестная ошибка'}` : text || 'MCP-инструмент выполнен без текстового результата.';
  }

  async refresh() {
    const pending = [...this.#configs.values()].filter(config => config.enabled && !this.#connections.get(config.id)?.client);
    for (let offset = 0; offset < pending.length; offset += 4) {
      await Promise.all(pending.slice(offset, offset + 4).map(config => this.connect(config.id).catch(() => null)));
    }
    return this.listServers();
  }
}

export function newMcpServerId() { return randomUUID(); }
